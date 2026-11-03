import { NextRequest, NextResponse } from "next/server";
import crypto, { randomInt } from "crypto";
import { rateLimit } from "@/lib/server/rateLimit";
import { saveOtp } from "@/lib/server/otpStore";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_SECRET = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";

function hashCode(code: string): string {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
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
    const ipLimit = await rateLimit({ key: `otp_send_ip_${ip}`, maxRequests: 10, windowMs: 3600_000, failClosed: true });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429, headers: corsHeaders });
    }

    const body = (await req.json().catch(() => null)) as { email?: unknown; uid?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400, headers: corsHeaders });
    }

    const rl = await rateLimit({ key: `otp_send_${email}`, maxRequests: 5, windowMs: 3600_000, failClosed: true });
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429, headers: corsHeaders });
    }

    // Without an email provider we cannot deliver the code. Reporting
    // "ok" here would send the user to an OTP screen that can never succeed.
    if (!RESEND_API_KEY) {
      return NextResponse.json(
        { error: "Email delivery is not configured. Please try again later." },
        { status: 503, headers: corsHeaders }
      );
    }

    const code = String(randomInt(100000, 1000000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    // Send first, store only after the provider accepts the message. A code
    // the user never received must not linger in the OTP table.
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>",
          to: [email],
          subject: "Your Meetzo verification code",
          html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
              <h2 style="margin:0 0 12px">Your Meetzo verification code</h2>
              <p style="color:#555">Use this code to complete your action in Meetzo. It expires in 10 minutes.</p>
              <div style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f5f5f5;border-radius:12px;padding:16px;text-align:center">${code}</div>
              <p style="color:#999;font-size:12px;margin-top:16px">If you didn't request this, you can safely ignore this email.</p>
            </div>`,
        }),
      });
      if (!res.ok) {
        console.error("OTP email rejected:", res.status, await res.text().catch(() => ""));
        return NextResponse.json(
          { error: "Could not send the verification email. Please try again." },
          { status: 502, headers: corsHeaders }
        );
      }
    } catch (sendErr) {
      console.error("OTP email request failed:", sendErr);
      return NextResponse.json(
        { error: "Could not send the verification email. Please try again." },
        { status: 502, headers: corsHeaders }
      );
    }

    await saveOtp(email, hashCode(code), expiresAt);

    return NextResponse.json(
      { ok: true, delivered: "email" },
      { headers: corsHeaders }
    );
  } catch (err) {
    console.error("OTP send error:", err);
    return NextResponse.json(
      { error: "Failed to send code" },
      { status: 500, headers: { "Access-Control-Allow-Origin": "*" } }
    );
  }
}
