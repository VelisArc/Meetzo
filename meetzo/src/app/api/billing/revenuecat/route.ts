import { NextRequest, NextResponse } from "next/server";
import { corsPreflight } from "@/lib/server/cors";
import { PLANS_BY_ID } from "@/lib/plans";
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

// Credits bought through the store use the same plan ids as the Razorpay
// checkout. RevenueCat reports them as NON_RENEWING_PURCHASE.
async function addStoreConsumable(uid: string, planId: string, direction: 1 | -1 = 1): Promise<void> {
  const plan = PLANS_BY_ID[planId];
  if (!plan || plan.type !== "consumable" || !plan.consumableCredits) {
    throw new Error(`Unknown consumable ${planId}.`);
  }
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured.");
  }
  const credits = plan.consumableCredits;
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({
      uid,
      ...(credits.superLikes ? { addSuperLikes: direction * credits.superLikes } : {}),
      ...(credits.compliments ? { addCompliments: direction * credits.compliments } : {}),
      // Boost time cannot be clawed back once it has started; only grant it.
      ...(direction > 0 && credits.boosts ? { addBoostHours: credits.boosts * 24 } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Consumable sync failed (HTTP ${res.status}).`);
}

async function setPremiumInactive(uid: string, planTier?: string): Promise<void> {
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured.");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({ uid, expiresAt: "", ...(planTier ? { onlyIfPlanTier: planTier } : {}) }),
  });
  if (!res.ok) throw new Error(`Premium deactivation failed (HTTP ${res.status}).`);
}

async function setPremiumActive(
  uid: string,
  planTier: string,
  expiresAt: string,
  paymentId?: string
): Promise<void> {
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured.");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({
      uid,
      planTier,
      expiresAt,
      likesRemaining: 99999,
      minSuperLikes: 5,
      superLikesReset: new Date().toISOString(),
      ...(paymentId ? { paymentId } : {}),
      ...(planTier === "premium_yearly" ? { addBoostHours: 24 } : {}),
    }),
  });
  if (!res.ok) throw new Error(`Premium sync failed (HTTP ${res.status}).`);
}

function expirationFromEvent(event: { expiration_at_ms?: number | null }): string {
  return event.expiration_at_ms
    ? new Date(event.expiration_at_ms).toISOString()
    : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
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

    if (!event) {
      return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
    }

    const type = event.type;
    const productId = event.product_id;

    // Sandbox traffic must never grant (or revoke) production entitlements.
    // Fail closed: a missing environment is treated as production, so a
    // sandbox event without the field cannot mint premium either.
    const expectedEnvironment = REVENUECAT_ENVIRONMENT || "PRODUCTION";
    if (event.environment !== expectedEnvironment) {
      return NextResponse.json({ success: true, ignored: "environment_mismatch" });
    }

    // Restores move a subscription from one app user id to another. RevenueCat
    // sends TRANSFER without `app_user_id`, so this must run before the usual
    // payload check; otherwise every transfer is rejected and retried forever,
    // leaving the old account premium and the restored account empty.
    if (type === "TRANSFER") {
      const from = Array.isArray(event.transferred_from)
        ? event.transferred_from.filter((v: unknown): v is string => typeof v === "string" && v.length > 0)
        : [];
      const to = Array.isArray(event.transferred_to)
        ? event.transferred_to.filter((v: unknown): v is string => typeof v === "string" && v.length > 0)
        : [];
      if (from.length === 0 || to.length === 0) {
        return NextResponse.json({ success: true, ignored: "invalid_transfer" });
      }
      // Transfers only apply to subscriptions; consumable credits stay with
      // the account that spent the money.
      if (!productId || !KNOWN_SUBSCRIPTION_TIERS.has(productId)) {
        return NextResponse.json({ success: true, ignored: "non_subscription_transfer" });
      }
      const eventKey = String(
        event.id || `transfer_${to[0]}_${productId}_${event.transferred_at_ms || ""}`
      );
      const claim = await claimPaymentFulfillment({ paymentId: eventKey, uid: to[0], planId: productId });
      if (claim === false) return NextResponse.json({ success: true });
      if (claim === null) {
        return NextResponse.json({ error: "Ledger unavailable" }, { status: 503 });
      }
      try {
        for (const oldUid of from) {
          await setPremiumInactive(oldUid, productId);
        }
        const expiresAt = expirationFromEvent(event);
        for (const newUid of to) {
          await setPremiumActive(newUid, productId, expiresAt);
        }
      } catch (err) {
        await releasePaymentFulfillment(eventKey);
        console.error("RevenueCat transfer handling failed:", err);
        return NextResponse.json({ error: "Transfer sync failed" }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    if (!event.app_user_id) {
      return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });
    }

    const uid = event.app_user_id;

    // Real revocation only: CANCELLATION just disables auto-renew — the
    // subscription stays active until EXPIRATION. BILLING_ISSUE also keeps
    // access: stores grant a grace period, and the EXPIRATION event arrives
    // when that grace actually ends.
    if (type === "EXPIRATION") {
      try {
        // Guard by product so a late expiry for an old tier cannot wipe a
        // newer active plan.
        await setPremiumInactive(uid, productId);
      } catch (err) {
        console.error("RevenueCat deactivation failed:", err);
        return NextResponse.json({ error: "Deactivation failed" }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    // Store refund: revoke the subscription or claw back consumable credits.
    // Ledger-claimed so RevenueCat retries cannot reverse twice.
    if (type === "REFUND" && productId) {
      const eventKey = String(
        event.id || `${uid}_${productId}_refund_${event.purchased_at_ms || event.expiration_at_ms || ""}`
      );
      const claim = await claimPaymentFulfillment({ paymentId: eventKey, uid, planId: productId });
      if (claim === false) return NextResponse.json({ success: true });
      if (claim === null) {
        return NextResponse.json({ error: "Ledger unavailable" }, { status: 503 });
      }
      try {
        if (PLANS_BY_ID[productId]?.type === "consumable") {
          await addStoreConsumable(uid, productId, -1);
        } else if (KNOWN_SUBSCRIPTION_TIERS.has(productId)) {
          await setPremiumInactive(uid, productId);
        }
      } catch (err) {
        await releasePaymentFulfillment(eventKey);
        console.error("RevenueCat refund handling failed:", err);
        return NextResponse.json({ error: "Refund sync failed" }, { status: 500 });
      }
      return NextResponse.json({ success: true });
    }

    const isSubscriptionEvent =
      type === "INITIAL_PURCHASE" ||
      type === "RENEWAL" ||
      type === "PRODUCT_CHANGE" ||
      type === "UNCANCELLATION" ||
      type === "SUBSCRIPTION_EXTENDED";
    const isConsumable = Boolean(productId && PLANS_BY_ID[productId]?.type === "consumable");

    if ((isSubscriptionEvent && productId && KNOWN_SUBSCRIPTION_TIERS.has(productId)) || (type === "NON_RENEWING_PURCHASE" && isConsumable)) {
      // RevenueCat retries deliveries; claim the event so a retry cannot
      // extend a subscription or add credits a second time.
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
        if (isConsumable) {
          await addStoreConsumable(uid, productId);
        } else {
          await setPremiumActive(uid, productId, expirationFromEvent(event));
        }
      } catch (err) {
        await releasePaymentFulfillment(eventKey);
        throw err;
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("RevenueCat Webhook error:", err);
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}
