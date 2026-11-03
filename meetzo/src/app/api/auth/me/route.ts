import { NextRequest, NextResponse } from "next/server";
import { verifyAccessToken } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("access_token")?.value;
  if (!accessToken) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  const payload = await verifyAccessToken(accessToken);
  if (!payload) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  // Fetch user from database
  const internalApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
  const internalSecret = process.env.INTERNAL_SECRET || "";

  try {
    const res = await fetch(`${internalApiUrl}/api/internal/user/by-uid?uid=${encodeURIComponent(payload.uid)}`, {
      headers: { "x-internal-secret": internalSecret },
    });
    if (!res.ok) return NextResponse.json({ user: null }, { status: 401 });
    const user = await res.json();
    return NextResponse.json({ user });
  } catch {
    return NextResponse.json({ user: null }, { status: 500 });
  }
}