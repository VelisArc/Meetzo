import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";
import { verifyAccessToken } from "@/lib/auth";

export const runtime = "nodejs";

export async function OPTIONS() {
  return corsPreflight("GET, OPTIONS");
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `export_${ip}`, maxRequests: 10, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const payload = await verifyAccessToken(token);
  if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const uid = payload.uid;

  if (!API_URL) return NextResponse.json({ error: "Backend not configured" }, { status: 503 });

  try {
    const res = await fetch(`${API_URL}/api/export`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Export failed" }, { status: res.status });
    }
    const data = (await res.json()) as unknown;
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="meetzo-data-${uid.slice(0, 8)}.json"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}