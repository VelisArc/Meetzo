import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/server/rateLimit";

export const runtime = "nodejs";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `appeal_${ip}`, maxRequests: 3, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { email?: unknown; reason?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
  }
  if (reason.length < 10 || reason.length > 2000) {
    return NextResponse.json({ error: "Appeal must be between 10 and 2000 characters" }, { status: 400 });
  }

  if (!API_URL) return NextResponse.json({ error: "Backend not configured" }, { status: 503 });

  try {
    const authHeader = req.headers.get("authorization") || "";
    const res = await fetch(`${API_URL}/api/appeal`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authHeader ? { authorization: authHeader } : {}),
      },
      body: JSON.stringify({ email, reason }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean };
    if (!res.ok || !data.ok) {
      return NextResponse.json({ error: "Could not submit appeal" }, { status: res.status });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Could not submit appeal" }, { status: 500 });
  }
}




