import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { rateLimit } from "@/lib/server/rateLimit";
import { getOtp, incrementOtpAttempts, deleteOtp } from "@/lib/server/otpStore";
import { mintOtpProof } from "@/lib/otpProof";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_SECRET = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
const MAX_ATTEMPTS = 5;

function hashCode(code: string): string {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
}

// Constant-time comparison so response timing cannot be used to guess the code.
function hashMatches(code: string, expected: string): boolean {
  const actual = Buffer.from(hashCode(code), "hex");
  const stored = Buffer.from(expected || "", "hex");
  if (actual.length !== stored.length) return false;
  return crypto.timingSafeEqual(actual, stored);
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, x-forwarded-for",
    },
  });
}

export async function POST(req: NextRequest) {
  const corsHeaders = { "Access-Control-Allow-Origin": "*" };
  try {
    if (!OTP_SECRET) {
      return NextResponse.json({ error: "OTP service is not configured." }, { status: 503, headers: corsHeaders });
    }
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `otp_verify_ip_${ip}`, maxRequests: 30, windowMs: 3600000, failClosed: true });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429, headers: corsHeaders });
    }

    const body = (await req.json().catch(() => null)) as { email?: unknown; code?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const code = typeof body?.code === "string" ? body.code.trim() : "";

    if (!email || email.length > 254 || !EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: corsHeaders });
    }

    const otp = await getOtp(email);
    if (!otp) return NextResponse.json({ error: "No code was requested for this email" }, { status: 400, headers: corsHeaders });
    if (new Date(otp.expires_at).getTime() < Date.now()) {
      await deleteOtp(email);
      return NextResponse.json({ error: "Code expired. Request a new one." }, { status: 400, headers: corsHeaders });
    }
    if (otp.attempts >= MAX_ATTEMPTS) {
      await deleteOtp(email);
      return NextResponse.json({ error: "Too many attempts. Request a new code." }, { status: 429, headers: corsHeaders });
    }

    if (!hashMatches(code, otp.code_hash)) {
      await incrementOtpAttempts(email);
      return NextResponse.json({ error: "Incorrect code" }, { status: 400, headers: corsHeaders });
    }

    await deleteOtp(email);
    // Short-lived signed proof: the client presents it to /api/otp/token,
    // which refuses to mint a Firebase custom token without it.
    return NextResponse.json({ ok: true, proof: mintOtpProof(email) }, { headers: corsHeaders });
  } catch (err) {
    console.error("OTP verify error:", err);
    return NextResponse.json({ error: "Verification failed" }, { status: 500, headers: corsHeaders });
  }
}






