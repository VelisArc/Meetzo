import { NextRequest, NextResponse } from "next/server";
import { sendEmailOTP } from "@/lib/auth";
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
    const ipLimit = await rateLimit({ key: `auth_email_send_${ip}`, maxRequests: 10, windowMs: 3600_000, failClosed: true });
    if (!ipLimit.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const body = await req.json().catch(() => null) as { email?: unknown; reset?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const isReset = body?.reset === true;

    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: "Invalid email" }, { status: 400 });
    }

    const rl = await rateLimit({ key: `auth_email_send_${email}`, maxRequests: 5, windowMs: 3600_000, failClosed: true });
    if (!rl.allowed) {
      return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
    }

    const result = await sendEmailOTP(email);
    if (!result.success) {
      return NextResponse.json({ error: result.error || "Failed to send code" }, { status: 500 });
    }

    return NextResponse.json({ ok: true, delivered: "email" });
  } catch (err) {
    console.error("Auth email send error:", err);
    return NextResponse.json({ error: "Failed to send code" }, { status: 500 });
  }
}