import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/server/cors";
import {
  claimPaymentFulfillment,
  releasePaymentFulfillment,
} from "@/lib/server/workerInternal";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";
// Webhook secret from RevenueCat dashboard (Project Settings → Integrations → Webhooks).
// https://www.revenuecat.com/docs/integrations/webhooks#authorization-header
const REVENUECAT_WEBHOOK_SECRET = process.env.REVENUECAT_WEBHOOK_SECRET || "";

const KNOWN_SUBSCRIPTION_TIERS = new Set(["premium_weekly", "premium_monthly", "premium_yearly"]);
// Optional guard so sandbox deliveries cannot mint production premium.
const REVENUECAT_ENVIRONMENT = process.env.REVENUECAT_ENVIRONMENT || "";

async function setPremiumInactive(uid: string): Promise<void> {
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured.");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({ uid, expiresAt: "" }),
  });
  if (!res.ok) throw new Error(`Premium deactivation failed (HTTP ${res.status}).`);
}

export async function POST(req: NextRequest) {
  // Fail closed: without the shared secret configured, no webhook can mint premium.
  if (!REVENUECAT_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "RevenueCat webhook is not configured." }, { status: 503 });
  }
  const auth = req.headers.get("authorization") || "";
  if (auth !== `Bearer ${REVENUECAT_WEBHOOK_SECRET}`) {
    return NextResponse.json({ error: "Invalid webhook authorization" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const event = body?.event;

    if (!event || !event.app_user_id) {
      return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
    }

    const uid = event.app_user_id;
    const type = event.type;
    const productId = event.product_id;

    // Sandbox traffic must not grant (or revoke) production entitlements.
    if (REVENUECAT_ENVIRONMENT && event.environment && event.environment !== REVENUECAT_ENVIRONMENT) {
      return NextResponse.json({ success: true, ignored: "environment_mismatch" });
    }

    // Real revocation only: CANCELLATION just disables auto-renew — the
    // subscription stays active until EXPIRATION, so revoking it here would
    // cut off a paying user early.
    if (type === "EXPIRATION" || type === "BILLING_ISSUE") {
      try {
        await setPremiumInactive(uid);
      } catch (err) {
        console.error("RevenueCat deactivation failed:", err);
        return NextResponse.json({ error: "Deactivation failed" }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    // RevenueCat event types for new purchases and renewals
    if (type === "INITIAL_PURCHASE" || type === "RENEWAL" || type === "NON_RENEWING_PURCHASE" || type === "PRODUCT_CHANGE") {
      // Only known subscription tiers — free-form product ids never become premium.
      if (productId && KNOWN_SUBSCRIPTION_TIERS.has(productId)) {
        const expiresAt = event.expiration_at_ms
          ? new Date(event.expiration_at_ms).toISOString()
          : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

        // RevenueCat retries deliveries; claim the event so a retry cannot
        // extend the subscription a second time.
        const eventKey = String(
          event.id ||
            `${uid}_${productId}_${event.purchased_at_ms || event.expiration_at_ms || ""}`
        );
        const claim = eventKey
          ? await claimPaymentFulfillment({ paymentId: eventKey, uid, planId: productId })
          : null;
        if (claim === false) return NextResponse.json({ success: true });
        // Ledger unreachable: fail and let RevenueCat retry instead of
        // granting the same renewal twice.
        if (claim === null) {
          return NextResponse.json({ error: "Ledger unavailable" }, { status: 503 });
        }

        try {
          const res = await fetch(`${API_URL}/api/internal/user/premium`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-internal-secret": INTERNAL_SECRET,
            },
            body: JSON.stringify({
              uid,
              planTier: productId,
              expiresAt,
              likesRemaining: 99999,
              minSuperLikes: 5,
              superLikesReset: new Date().toISOString(),
              paymentId: event.id,
            }),
          });
          if (!res.ok) throw new Error(`Premium sync failed (HTTP ${res.status}).`);
        } catch (err) {
          await releasePaymentFulfillment(eventKey);
          throw err;
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("RevenueCat Webhook error:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
