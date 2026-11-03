import { NextRequest, NextResponse } from "next/server";
import { verifyOtpProof } from "@/lib/otpProof";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";
import { findUserByEmail, createUser, createTokenPair, setAuthCookies } from "@/lib/auth";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

// Mints a JWT access/refresh token pair for OTP login.
// The caller must present the signed proof returned by /api/otp/verify,
// so only someone who actually received and entered the code can sign in.

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `otp_token_ip_${ip}`, maxRequests: 30, windowMs: 3600000, failClosed: true });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const body = (await req.json().catch(() => null)) as { email?: unknown; proof?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const proof = body?.proof;
    if (!email || email.length > 254) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400 });
    }
    if (!verifyOtpProof(email, proof)) {
      return NextResponse.json({ error: "Verification required. Request and enter a code first." }, { status: 401 });
    }

    // Find or create user
    let user = await findUserByEmail(email);
    if (!user) {
      user = await createUser({
        uid: crypto.randomUUID(),
        email,
        emailVerified: true,
        provider: "email",
      });
    }

    // Create JWT token pair
    const tokens = await createTokenPair(user);

    // Set httpOnly cookies
    await setAuthCookies(tokens.accessToken, tokens.refreshToken);

    return NextResponse.json({ ok: true, user });
  } catch (err) {
    console.error("OTP token error:", err);
    return NextResponse.json({ error: "Could not sign you in" }, { status: 500 });
  }
}