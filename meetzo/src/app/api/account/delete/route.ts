import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebaseAdmin";
import { rateLimit } from "@/lib/server/rateLimit";

// Permanently deletes the Firebase auth user.
// The D1 profile data / R2 photos are removed by the client (deleteAccountData)
// via the Cloudflare Worker API before this call — the Firebase auth record
// must be removed server-side, since the client SDK cannot delete users.

const APP_NAME = "account-delete";
const corsHeaders = { "Access-Control-Allow-Origin": "*" };

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
    },
  });
}

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `account_delete_${ip}`, maxRequests: 3, windowMs: 3600000, failClosed: true });
  if (!ipLimit.allowed) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429, headers: corsHeaders });
  }

  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!serviceAccount) {
    // If Firebase Admin is not configured on this environment, database data was already wiped
    return NextResponse.json({ ok: true, note: "admin auth deletion unconfigured" }, { headers: corsHeaders });
  }
  try {
    const authHeader = req.headers.get("authorization") || "";
    const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
    if (!idToken) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }

    const adminAuth = await getAdminAuth(APP_NAME);
    const decoded = await adminAuth.verifyIdToken(idToken);
    try {
      await adminAuth.deleteUser(decoded.uid);
    } catch (delErr: unknown) {
      const code = (delErr as { code?: string })?.code;
      if (code !== "auth/user-not-found") {
        throw delErr;
      }
    }

    return NextResponse.json({ ok: true }, { headers: corsHeaders });
  } catch (err) {
    console.error("Account delete error:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ error: "Could not delete your auth account", detail: message }, { status: 500, headers: corsHeaders });
  }
}

