import { NextRequest, NextResponse } from "next/server";
import { verifyEmailOTP, verifyOTPProof, createTokenPair, setAuthCookies } from "@/lib/auth";
import { findUserByEmail, createUser } from "@/lib/auth";
import { rateLimit } from "@/lib/server/rateLimit";

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, x-forwarded-for",
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `auth_email_verify_${ip}`, maxRequests: 30, windowMs: 3600_000, failClosed: true });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const body = await req.json().catch(() => null) as { email?: unknown; code?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body?.code === "string" ? body.code.trim() : "";

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const rl = await rateLimit({ key: `auth_email_verify_${email}`, maxRequests: 10, windowMs: 3600_000, failClosed: true });
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many attempts. Try again later." }, { status: 429 });
    }

    const result = await verifyEmailOTP(email, code);
    if (!result.success) {
      return NextResponse.json({ error: result.error || "Verification failed" }, { status: 400 });
    }

    // Verify the OTP proof
    if (!result.proof || !await verifyOTPProof(email, result.proof)) {
      return NextResponse.json({ error: "Invalid verification" }, { status: 400 });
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

    // Create token pair
    const tokens = await createTokenPair(user);

    // Set httpOnly cookies
    await setAuthCookies(tokens.accessToken, tokens.refreshToken);

    return NextResponse.json({ ok: true, user });
  } catch (err) {
    console.error("Auth email verify error:", err);
    return NextResponse.json({ error: "Verification failed" }, { status: 500 });
  }
}