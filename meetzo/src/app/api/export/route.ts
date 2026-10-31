import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";

export const runtime = "nodejs";

export async function OPTIONS() {
  return corsPreflight("GET, OPTIONS");
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const APP_NAME = "export";

export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `export_${ip}`, maxRequests: 10, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let uid: string;
  try {
    const adminAuth = await getAdminAuth(APP_NAME);
    uid = (await adminAuth.verifyIdToken(idToken)).uid;
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!API_URL) return NextResponse.json({ error: "Backend not configured" }, { status: 503 });

  try {
    const res = await fetch(`${API_URL}/api/export`, {
      headers: { authorization: `Bearer ${idToken}` },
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




