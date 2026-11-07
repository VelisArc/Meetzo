import Razorpay from "razorpay";
import crypto from "crypto";
import { PLANS_BY_ID } from "./plans";
import { _seedProfileCache } from "./database";
import {
  claimPaymentFulfillment,
  releasePaymentFulfillment,
} from "./server/workerInternal";

const KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "";
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";

export function isRazorpayConfigured(): boolean {
  return Boolean(KEY_ID && KEY_SECRET);
}

export function isWebhookConfigured(): boolean {
  return Boolean(WEBHOOK_SECRET);
}

export function getRazorpayServer(): Razorpay {
  if (!isRazorpayConfigured()) {
    throw new Error("Razorpay server credentials are not configured.");
  }
  return new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
}

function safeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
  if (!KEY_SECRET) return false;
  const body = `${orderId}|${paymentId}`;
  const expected = crypto.createHmac("sha256", KEY_SECRET).update(body).digest("hex");
  return safeEqual(expected, signature);
}

export function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  if (!WEBHOOK_SECRET) return false;
  const expected = crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
}

export interface ActivatedPlanResult {
  uid: string;
  planId: string;
  expiresAt: string;
  /** Amount actually charged (paise), after any coupon discount. */
  amount?: number;
  currency?: string;
  /** True when another path (webhook / verify route) already fulfilled it. */
  alreadyFulfilled?: boolean;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

async function updateProfilePremium(uid: string, planId: string, durationDays: number, paymentId?: string): Promise<string> {
  const nowIso = new Date().toISOString();

  // The worker/D1 is the source of truth. `_seedProfileCache` only touches
  // this process's memory, so swallowing a failed sync here would report a
  // successful purchase while the user stays on the free plan.
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured (NEXT_PUBLIC_API_URL / INTERNAL_SECRET).");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({
      uid,
      planTier: planId,
      // Stack on the remaining term instead of resetting it: an early renewal
      // must never shorten the subscription the user already paid for.
      extendDays: durationDays,
      likesRemaining: 99999,
      // Baseline weekly allowance — never a hard overwrite, so super-like
      // packs bought separately survive a renewal.
      minSuperLikes: 5,
      superLikesReset: nowIso,
      paymentId,
      // Yearly plans include one 24-hour profile boost per term. The worker
      // stacks it onto any remaining boost time instead of overwriting it.
      ...(planId === "premium_yearly" ? { addBoostHours: 24 } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Premium sync failed (HTTP ${res.status}).`);
  }

  const data = (await res.json().catch(() => null)) as { expiresAt?: string | null } | null;
  const finalExpiresAt =
    data?.expiresAt || new Date(Date.now() + durationDays * 86_400_000).toISOString();

  _seedProfileCache({
    uid,
    planTier: planId as never,
    premiumStatus: "active",
    premiumExpiresAt: finalExpiresAt,
    likesRemaining: 99999,
    updatedAt: nowIso,
  } as never);

  return finalExpiresAt;
}

async function fulfillConsumablePack(uid: string, planId: string): Promise<void> {
  const plan = PLANS_BY_ID[planId];
  if (!plan || !plan.consumableCredits) return;

  const updates: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  const boostHours = plan.consumableCredits.boosts ? plan.consumableCredits.boosts * 24 : 0;
  if (boostHours > 0) {
    updates.boostActive = true;
    updates.boostExpiresAt = new Date(Date.now() + boostHours * 60 * 60 * 1000).toISOString();
  }

  const addSuperLikes = plan.consumableCredits.superLikes ?? 0;
  const addCompliments = plan.consumableCredits.compliments ?? 0;

  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured (NEXT_PUBLIC_API_URL / INTERNAL_SECRET).");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({
      uid,
      // Stack bought boost time onto any remaining active boost instead of
      // overwriting it with a fresh window.
      ...(boostHours > 0 ? { addBoostHours: boostHours } : {}),
      addSuperLikes,
      addCompliments,
    }),
  });
  if (!res.ok) {
    throw new Error(`Consumable sync failed (HTTP ${res.status}).`);
  }

  _seedProfileCache({
    uid,
    ...updates,
  } as never);
}

// Removes the credits a consumable pack granted. The VM API implements the
// same rule for refunds received there; this mirrors it for the Next.js
// route so both channels behave identically.
export async function clawbackConsumablePack(uid: string, planId: string): Promise<void> {
  const plan = PLANS_BY_ID[planId];
  if (!plan || !plan.consumableCredits) return;
  const boostHours = (plan.consumableCredits.boosts ?? 0) * 24;
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured (NEXT_PUBLIC_API_URL / INTERNAL_SECRET).");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({
      uid,
      removeSuperLikes: plan.consumableCredits.superLikes ?? 0,
      removeCompliments: plan.consumableCredits.compliments ?? 0,
      ...(boostHours > 0 ? { removeBoostHours: boostHours } : {}),
    }),
  });
  if (!res.ok) {
    throw new Error(`Consumable clawback failed (HTTP ${res.status}).`);
  }
}

export async function activatePremiumForOrder(orderId: string, paymentId: string): Promise<ActivatedPlanResult> {
  const razorpay = getRazorpayServer();
  const order = (await razorpay.orders.fetch(orderId)) as {
    id?: string;
    amount?: number;
    currency?: string;
    status?: string;
    notes?: { uid?: string; planId?: string; couponCode?: string; discountPercent?: string };
  };

  const uid = order?.notes?.uid;
  const planId = order?.notes?.planId;

  if (!uid || !planId) throw new Error("Order is missing account/plan metadata.");
  const plan = PLANS_BY_ID[planId];
  if (!plan) throw new Error("Unknown plan.");

  if (order.status !== "paid") {
    throw new Error("Order has not been paid.");
  }

  const payment = (await razorpay.payments.fetch(paymentId)) as {
    id?: string;
    order_id?: string;
    status?: string;
  };
  if (payment.id !== paymentId || payment.order_id !== orderId || payment.status !== "captured") {
    throw new Error("Payment is not captured for this order.");
  }

  // Idempotency gate: verify-payment and the webhook can both process the
  // same capture. Only the first caller may grant the plan. If the ledger is
  // unreachable we cannot tell — fail closed and let Razorpay retry, rather
  // than granting the same payment twice.
  const claim = await claimPaymentFulfillment({ paymentId, uid, planId });
  if (claim === null) {
    throw new Error("Payment ledger unavailable — retry shortly.");
  }
  if (claim === false) {
    return {
      uid,
      planId,
      expiresAt: "",
      amount: order.amount,
      currency: order.currency,
      alreadyFulfilled: true,
    };
  }

  try {
    if (plan.type === "consumable") {
      await fulfillConsumablePack(uid, planId);
      return {
        uid,
        planId,
        expiresAt: new Date().toISOString(),
        amount: order.amount,
        currency: order.currency,
      };
    }

    const durationDays = plan.durationDays ?? 30;
    const expiresAtIso = await updateProfilePremium(uid, planId, durationDays, paymentId);

    return {
      uid,
      planId,
      expiresAt: expiresAtIso,
      amount: order.amount,
      currency: order.currency,
    };
  } catch (err) {
    // Release the claim so a webhook retry can fulfil after a transient
    // backend failure; otherwise the user would pay and never get premium.
    if (claim === true) await releasePaymentFulfillment(paymentId);
    throw err;
  }
}

// Revokes premium after a refund, chargeback, or cancellation.
// Sets an empty expiry so the worker flips premium_status to inactive. When
// the plan tier is known, a late refund/expiry for an older purchase cannot
// wipe a newer active plan.
export async function deactivatePremiumForOrder(uid: string, paymentId?: string, planTier?: string): Promise<void> {
  const nowIso = new Date().toISOString();
  if (!API_URL || !INTERNAL_SECRET) {
    throw new Error("Billing backend is not configured (NEXT_PUBLIC_API_URL / INTERNAL_SECRET).");
  }
  const res = await fetch(`${API_URL}/api/internal/user/premium`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": INTERNAL_SECRET,
    },
    body: JSON.stringify({ uid, expiresAt: "", paymentId, ...(planTier ? { onlyIfPlanTier: planTier } : {}) }),
  });
  if (!res.ok) {
    throw new Error(`Premium deactivation failed (HTTP ${res.status}).`);
  }
  const data = (await res.json().catch(() => ({}))) as { skipped?: string };
  if (data.skipped) return;
  _seedProfileCache({
    uid,
    planTier: "free" as never,
    premiumStatus: "inactive",
    premiumExpiresAt: "",
    updatedAt: nowIso,
  } as never);
}
