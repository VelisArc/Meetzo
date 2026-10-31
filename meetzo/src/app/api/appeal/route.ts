import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";

export const runtime = "nodejs";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `appeal_${ip}`, maxRequests: 3, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });

  const body = (await req.json().catch(() => null)) as { email?: unknown; reason?: unknown; details?: unknown } | null;
  const email = typeof body?.email === "string" ? body.email.trim() : "";
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  const details = typeof body?.details === "string" ? body.details.trim() : "";
  const authHeader = req.headers.get("authorization") || "";

  if (reason.length < 10 || reason.length > 2000 || details.length > 4000) {
    return NextResponse.json({ error: "Appeal text is outside the allowed length" }, { status: 400 });
  }
  if (!email && !authHeader) {
    return NextResponse.json({ error: "Sign in or provide a valid email" }, { status: 400 });
  }

  if (!API_URL) return NextResponse.json({ error: "Backend not configured" }, { status: 503 });

  try {
    const res = await fetch(`${API_URL}/api/appeal`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(authHeader ? { authorization: authHeader } : {}),
      },
      body: JSON.stringify({ email, reason, details }),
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


