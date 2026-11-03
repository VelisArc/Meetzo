import { NextRequest, NextResponse } from "next/server";
import { verifyAccessToken, refreshSession } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("access_token")?.value;

  if (accessToken) {
    const payload = await verifyAccessToken(accessToken);
    if (payload) {
      return NextResponse.json({ accessToken });
    }
  }

  // Try to refresh
  const tokens = await refreshSession();
  if (tokens) {
    return NextResponse.json({ accessToken: tokens.accessToken });
  }

  return NextResponse.json({ accessToken: null }, { status: 401 });
}