import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/server/rateLimit";
import { deleteAccountDataInternal } from "@/lib/server/workerInternal";
import { corsPreflight } from "@/lib/server/cors";
import { verifyOtpProof } from "@/lib/otpProof";
import { verifyAccessToken } from "@/lib/auth";

// Deletes the whole account in a safe order, server-side:
//   1. verify the caller's JWT token,
//   2. purge D1 rows + R2 photos through the worker's internal secret,
//   3. (no Firebase auth record to delete - we use JWT sessions)

export const runtime = "nodejs";

const APP_NAME = "account-delete";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `account_delete_${ip}`, maxRequests: 3, windowMs: 3600000, failClosed: true });
  if (!ipLimit.allowed) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }

  if (!API_URL || !INTERNAL_SECRET) {
    return NextResponse.json({ error: "Backend not configured" }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Verify JWT token
  const payload = await verifyAccessToken(token);
  if (!payload) {
    return NextResponse.json({ error: "Invalid or expired token" }, { status: 401 });
  }

  try {
    // A live session alone is not enough to erase an account: prove control
    // of the account email with the OTP proof minted by /api/otp/verify.
    const body = (await req.json().catch(() => null)) as { email?: unknown; proof?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email !== (payload.email || "").trim().toLowerCase() || !verifyOtpProof(email, body?.proof)) {
      return NextResponse.json(
        { error: "Verify the code sent to your account email before deleting." },
        { status: 401 }
      );
    }

    // 1. Data first: if this fails nothing has been removed from Firebase,
    //    so the same token can be used to retry.
    const purged = await deleteAccountDataInternal(payload.uid);
    if (!purged) {
      return NextResponse.json({ error: "Could not delete account data. Please retry." }, { status: 502 });
    }

    // 2. No Firebase auth record to delete - we use JWT sessions

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Account delete error:", err);
    return NextResponse.json({ error: "Could not delete your account. Please retry." }, { status: 500 });
  }
}