import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { rateLimit } from "@/lib/server/rateLimit";
import { deleteAccountDataInternal } from "@/lib/server/workerInternal";
import { corsPreflight } from "@/lib/server/cors";
import { verifyOtpProof } from "@/lib/otpProof";

// Deletes the whole account in a safe order, server-side:
//   1. verify the caller's Firebase ID token,
//   2. purge D1 rows + R2 photos through the worker's internal secret,
//   3. delete the Firebase auth record.
// Doing it here (instead of in the client) means a closed tab or a failed
// first step can never leave a half-deleted account — the user can simply
// retry, and every step is idempotent.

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

  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!serviceAccount) {
    // Pretending to delete while the auth record survives is worse than
    // failing: the account would silently come back on the next sign-in.
    return NextResponse.json(
      { error: "Account deletion is temporarily unavailable. Please contact support." },
      { status: 503 }
    );
  }
  if (!API_URL || !INTERNAL_SECRET) {
    return NextResponse.json({ error: "Backend not configured" }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const adminAuth = await getAdminAuth(APP_NAME);
    const decoded = await adminAuth.verifyIdToken(idToken);

    // A live session alone is not enough to erase an account: prove control
    // of the account email with the OTP proof minted by /api/otp/verify.
    const body = (await req.json().catch(() => null)) as { email?: unknown; proof?: unknown } | null;
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!email || email !== (decoded.email || "").trim().toLowerCase() || !verifyOtpProof(email, body?.proof)) {
      return NextResponse.json(
        { error: "Verify the code sent to your account email before deleting." },
        { status: 401 }
      );
    }

    // 1. Data first: if this fails nothing has been removed from Firebase,
    //    so the same token can be used to retry.
    const purged = await deleteAccountDataInternal(decoded.uid);
    if (!purged) {
      return NextResponse.json({ error: "Could not delete account data. Please retry." }, { status: 502 });
    }

    // 2. Auth record last. Missing user is fine (already deleted).
    try {
      await adminAuth.deleteUser(decoded.uid);
    } catch (delErr: unknown) {
      const code = (delErr as { code?: string })?.code;
      if (code !== "auth/user-not-found") throw delErr;
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Account delete error:", err);
    return NextResponse.json({ error: "Could not delete your account. Please retry." }, { status: 500 });
  }
}
