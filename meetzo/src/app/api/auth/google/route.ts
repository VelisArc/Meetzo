import { NextRequest, NextResponse } from "next/server";
import { getGoogleAuthUrl } from "@/lib/auth";

export async function GET(req: NextRequest) {
  const state = req.nextUrl.searchParams.get("state") || crypto.randomUUID();
  const authUrl = getGoogleAuthUrl(state);

  // Store state in session/cookie for verification
  const res = NextResponse.redirect(authUrl);
  res.cookies.set("oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600, // 10 minutes
    path: "/",
  });

  return res;
}