import Razorpay from "razorpay";
import crypto from "crypto";
import { PLANS_BY_ID } from "./plans";
import { _seedProfileCache } from "./database";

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
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

async function updateProfilePremium(uid: string, planId: string, expiresAt: string, paymentId?: string): Promise<void> {
  const nowIso = new Date().toISOString();

  if (API_URL && INTERNAL_SECRET) {
    try {
      await fetch(`${API_URL}/api/internal/user/premium`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": INTERNAL_SECRET,
        },
        body: JSON.stringify({
          uid,
          planTier: planId,
          expiresAt,
          likesRemaining: 99999,
          superLikesRemaining: 5,
          superLikesReset: nowIso,
          paymentId,
        }),
      });
    } catch (err) {
      console.warn("Failed to sync remote worker profile premium:", err);
    }
  }

  _seedProfileCache({
    uid,
    planTier: planId as never,
    premiumStatus: "active",
    premiumExpiresAt: expiresAt,
    likesRemaining: 99999,
    superLikesRemaining: 5,
    superLikesReset: nowIso,
    updatedAt: nowIso,
  } as never);
}

async function fulfillConsumablePack(uid: string, planId: string): Promise<void> {
  const plan = PLANS_BY_ID[planId];
  if (!plan || !plan.consumableCredits) return;

  const updates: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };

  if (plan.consumableCredits.boosts) {
    const boostDurationHours = plan.consumableCredits.boosts * 24;
    updates.boostActive = true;
    updates.boostExpiresAt = new Date(Date.now() + boostDurationHours * 60 * 60 * 1000).toISOString();
  }

  const addSuperLikes = plan.consumableCredits.superLikes ?? 0;
  const addCompliments = plan.consumableCredits.compliments ?? 0;

  if (API_URL && INTERNAL_SECRET) {
    try {
      await fetch(`${API_URL}/api/internal/user/premium`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": INTERNAL_SECRET,
        },
        body: JSON.stringify({
          uid,
          boostActive: updates.boostActive,
          boostExpiresAt: updates.boostExpiresAt,
          addSuperLikes,
          addCompliments,
        }),
      });
    } catch (err) {
      console.warn("Failed to sync remote worker consumable pack:", err);
    }
  }

  _seedProfileCache({
    uid,
    ...updates,
  } as never);
}

export async function activatePremiumForOrder(orderId: string, paymentId: string): Promise<ActivatedPlanResult> {
  const razorpay = getRazorpayServer();
  const order = (await razorpay.orders.fetch(orderId)) as {
    id?: string;
    amount?: number;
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

  if (plan.type === "consumable") {
    await fulfillConsumablePack(uid, planId);
    return { uid, planId, expiresAt: new Date().toISOString() };
  }

  const durationDays = plan.durationDays ?? 30;
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + durationDays);
  const expiresAtIso = expiresAt.toISOString();

  await updateProfilePremium(uid, planId, expiresAtIso, paymentId);
  return { uid, planId, expiresAt: expiresAtIso };
}

// Revokes premium after a refund, chargeback, or cancellation.
// Sets an empty expiry so the worker flips premium_status to inactive.
export async function deactivatePremiumForOrder(uid: string, paymentId?: string): Promise<void> {
  const nowIso = new Date().toISOString();
  if (API_URL && INTERNAL_SECRET) {
    try {
      await fetch(`${API_URL}/api/internal/user/premium`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": INTERNAL_SECRET,
        },
        body: JSON.stringify({ uid, expiresAt: "", paymentId }),
      });
    } catch (err) {
      console.warn("Failed to sync remote worker premium deactivation:", err);
    }
  }
  _seedProfileCache({
    uid,
    planTier: "free" as never,
    premiumStatus: "inactive",
    premiumExpiresAt: "",
    updatedAt: nowIso,
  } as never);
}
