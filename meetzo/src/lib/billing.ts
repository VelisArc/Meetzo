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

async function updateProfilePremium(uid: string, planId: string, expiresAt: string): Promise<void> {
  const nowIso = new Date().toISOString();
  if (API_URL && INTERNAL_SECRET) {
    try {
      const res = await fetch(`${API_URL}/api/internal/user/premium`, {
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
        }),
      });
      if (!res.ok) {
        console.error("D1 updateProfilePremium failed:", res.status);
      }
    } catch (e) {
      console.error("Failed to update premium in D1:", e);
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

  const addSuperLikes = plan.consumableCredits.superLikes;
  if (addSuperLikes) {
    // Note: We can't know the exact remaining count on the client without a fetch,
    // so we skip updating the local cache optimally, but we still pass it to D1.
    updates.superLikesRemaining = addSuperLikes; 
  }

  const addCompliments = plan.consumableCredits.compliments;
  if (addCompliments) {
    updates.complimentsRemaining = addCompliments;
  }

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
    } catch (e) {
      console.error("Failed to fulfill consumable in D1:", e);
    }
  }

  _seedProfileCache({
    uid,
    ...updates,
  } as never);
}

export async function activatePremiumForOrder(orderId: string): Promise<ActivatedPlanResult> {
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

  if (order.status !== "paid" && order.status !== "attempted") {
    throw new Error("Order has not been paid.");
  }

  if (plan.type === "consumable") {
    await fulfillConsumablePack(uid, planId);
    return { uid, planId, expiresAt: new Date().toISOString() };
  }

  const durationDays = plan.durationDays ?? 30;
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + durationDays);
  const expiresAtIso = expiresAt.toISOString();

  await updateProfilePremium(uid, planId, expiresAtIso);
  return { uid, planId, expiresAt: expiresAtIso };
}
