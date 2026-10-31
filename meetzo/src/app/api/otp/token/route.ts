import { NextRequest, NextResponse } from "next/server";
import { verifyOtpProof } from "@/lib/otpProof";
import { rateLimit } from "@/lib/server/rateLimit";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { corsPreflight } from "@/lib/server/cors";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

// Mints a Firebase custom token for OTP login.
// Requires FIREBASE_SERVICE_ACCOUNT (JSON) — feature is disabled without it.
// The caller must present the signed proof returned by /api/otp/verify,
// so only someone who actually received and entered the code can sign in.

const APP_NAME = "otp-login";

export async function POST(req: NextRequest) {
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!serviceAccount) {
    return NextResponse.json({ error: "OTP login is not configured on this deployment." }, { status: 503 });
  }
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

    const adminAuth = await getAdminAuth(APP_NAME);
    let targetUid = "";
    try {
      const existingUser = await adminAuth.getUserByEmail(email);
      if (existingUser?.uid) {
        targetUid = existingUser.uid;
      }
    } catch {
      try {
        const newUser = await adminAuth.createUser({
          email,
          emailVerified: true,
        });
        targetUid = newUser.uid;
      } catch (createErr) {
        console.warn("Could not create Firebase user by email, fallback to email as UID:", createErr);
        targetUid = email;
      }
    }
    const token = await adminAuth.createCustomToken(targetUid, { via: "otp" });
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    console.error("OTP token error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: "Could not sign you in", detail: message }, { status: 500 });
  }
}






