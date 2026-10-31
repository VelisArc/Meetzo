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
      targetUid = (await adminAuth.getUserByEmail(email)).uid;
    } catch (lookupErr) {
      // Only a genuine "user not found" may create an account. A transient
      // lookup failure must never mint a token for a fabricated UID — that
      // would silently give the visitor a second, empty account.
      const code = (lookupErr as { code?: string }).code;
      if (code && code !== "auth/user-not-found") {
        console.error("OTP token lookup failed:", lookupErr);
        return NextResponse.json({ error: "Could not sign you in" }, { status: 500 });
      }
      try {
        targetUid = (await adminAuth.createUser({
          email,
          emailVerified: true,
        })).uid;
      } catch (createErr) {
        // Race: the account may have been created between lookup and create.
        try {
          targetUid = (await adminAuth.getUserByEmail(email)).uid;
        } catch {
          console.error("OTP token create failed:", createErr);
          return NextResponse.json({ error: "Could not sign you in" }, { status: 500 });
        }
      }
    }
    if (!targetUid) {
      return NextResponse.json({ error: "Could not sign you in" }, { status: 500 });
    }
    const token = await adminAuth.createCustomToken(targetUid, { via: "otp" });
    return NextResponse.json({ ok: true, token });
  } catch (err) {
    console.error("OTP token error:", err);
    return NextResponse.json({ error: "Could not sign you in" }, { status: 500 });
  }
}






