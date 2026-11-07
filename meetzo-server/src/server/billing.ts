import crypto from "node:crypto";
import Razorpay from "razorpay";
import type { Context, Hono } from "hono";
import { getDB, checkRateLimit, json, err, clientIp, type AppVariables } from "./env.js";
import { PLANS_BY_ID, isValidPlanId } from "../shared/billingPlans.js";
import {
  payUHash,
  payURequestHash,
  payUSafeField,
  verifyPayUResponseHash,
} from "../shared/payuSignature.js";
import { calculateDiscountedAmount } from "../shared/coupons.js";
import { FREE_DAILY_LIKES, PREMIUM_WEEKLY_SUPER_LIKES, nowIso } from "../shared/common.js";
import { getSettingsSection, validateCouponFromDb, type BusinessSettings } from "./adminEcosystem.js";

// ---------------------------------------------------------------------------
// Razorpay billing on the VM.
//
// The web client is a static export hosted on Cloudflare Pages, so the Next.js
// route handlers under meetzo-web/src/app/api/billing are not reachable in
// production. These routes are the production implementation: same contracts,
// same idempotency ledger, but backed by the VM SQLite database.
// ---------------------------------------------------------------------------

type AppContext = Context<{ Variables: AppVariables }>;

const KEY_ID = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID || "";
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";
const PAYU_KEY = process.env.PAYU_MERCHANT_KEY || "";
const PAYU_SALT = process.env.PAYU_MERCHANT_SALT || "";
const PAYU_ENV = (process.env.PAYU_ENV || "test").trim().toLowerCase();
const PAYU_LOCALES = new Set([
  "en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh",
  "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur",
]);

const MAX_FIELD_LENGTH = 256;

interface RazorpayOrder {
  id?: string;
  amount?: number;
  currency?: string;
  status?: string;
  notes?: Record<string, string>;
}

interface RazorpayPayment {
  id?: string;
  order_id?: string;
  amount?: number;
  amount_refunded?: number;
  currency?: string;
  status?: string;
  notes?: Record<string, string>;
}

interface ResolvedPayment extends RazorpayPayment {
  uid?: string;
  planId?: string;
  amount: number;
  currency: string;
}

function isRazorpayConfigured(): boolean {
  return Boolean(KEY_ID && KEY_SECRET);
}

function isWebhookConfigured(): boolean {
  return Boolean(WEBHOOK_SECRET);
}

function getRazorpay(): Razorpay {
  if (!isRazorpayConfigured()) {
    throw new Error("Razorpay server credentials are not configured.");
  }
  return new Razorpay({ key_id: KEY_ID, key_secret: KEY_SECRET });
}

function safeEqualHex(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
  if (!KEY_SECRET) return false;
  const expected = crypto.createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqualHex(expected, signature);
}

function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  if (!WEBHOOK_SECRET) return false;
  const expected = crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}

function str(value: unknown, max = MAX_FIELD_LENGTH): string {
  return typeof value === "string" && value.length <= max ? value.trim() : "";
}

// ---------------------------------------------------------------------------
// Ledger helpers
// ---------------------------------------------------------------------------

/** Returns true when this caller owns fulfilment for the payment. */
async function claimPayment(paymentId: string, uid: string, planId: string): Promise<boolean> {
  const r = await getDB()
    .prepare(
      `INSERT OR IGNORE INTO payment_fulfillments (payment_id, uid, plan_id, created_at)
       VALUES (?, ?, ?, datetime('now'))`
    )
    .bind(paymentId, uid, planId)
    .run();
  return (r.meta?.changes ?? 0) > 0;
}

async function releasePayment(paymentId: string): Promise<void> {
  await getDB().prepare("DELETE FROM payment_fulfillments WHERE payment_id = ?").bind(paymentId).run();
}

/** Atomically claim the right to claw back a payment's entitlements.
 *  Returns true only for the caller that flipped entitlement_revoked 0 → 1,
 *  so a webhook and an admin refund racing each other can never both subtract
 *  the same consumable credits. Callers that end up doing no revocation
 *  (or fail) should call releaseEntitlementRevocation so a retry can proceed. */
export async function claimEntitlementRevocation(paymentRowId: string): Promise<boolean> {
  const r = await getDB()
    .prepare("UPDATE payments SET entitlement_revoked = 1 WHERE id = ? AND entitlement_revoked = 0")
    .bind(paymentRowId)
    .run();
  return (r.meta?.changes ?? 0) === 1;
}

export async function releaseEntitlementRevocation(paymentRowId: string): Promise<void> {
  await getDB()
    .prepare("UPDATE payments SET entitlement_revoked = 0 WHERE id = ?")
    .bind(paymentRowId)
    .run()
    .catch(() => {});
}

export async function recordPayment(input: {
  uid: string;
  orderId: string;
  rzpPaymentId?: string;
  provider?: string;
  amount: number;
  currency?: string;
  planId?: string;
  planName?: string;
  status: string;
  /** rzp_payment_id of the payment a refund row reverses. */
  refundOf?: string | null;
  /** Free-text reason captured for refund rows. */
  refundReason?: string | null;
}): Promise<"inserted" | "updated"> {
  const now = new Date().toISOString();
  const id = `${input.orderId}_${input.rzpPaymentId || "pending"}`;
  const db = getDB();
  // The id is deterministic, so the ON CONFLICT path is how a webhook redelivery
  // and the admin refund action converge on one row. Callers that apply
  // non-idempotent side effects (entitlement clawbacks) must only act on
  // "inserted".
  const existed = await db.prepare("SELECT 1 FROM payments WHERE id = ?").bind(id).first();
  await db
    .prepare(
      `INSERT INTO payments
         (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at, provider, refund_of, refund_reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         uid = excluded.uid,
         order_id = excluded.order_id,
         rzp_payment_id = excluded.rzp_payment_id,
         amount = excluded.amount,
         currency = excluded.currency,
         plan_id = excluded.plan_id,
         plan_name = excluded.plan_name,
         status = excluded.status,
         provider = excluded.provider,
         refund_of = COALESCE(excluded.refund_of, payments.refund_of),
         refund_reason = COALESCE(excluded.refund_reason, payments.refund_reason),
         paid_at = COALESCE(excluded.paid_at, payments.paid_at)`
    )
    .bind(
      id,
      input.uid,
      input.orderId,
      input.rzpPaymentId || "",
      input.amount,
      input.currency || "INR",
      input.planId || "",
      input.planName || input.planId || "",
      input.status,
      now,
      input.status === "captured" || input.status === "partially_refunded" ? now : null,
      input.provider || "razorpay",
      input.refundOf || null,
      input.refundReason || null
    )
    .run();
  return existed ? "updated" : "inserted";
}

/**
 * Grants a paid plan. Subscriptions stack onto any remaining term (never
 * shorten a renewal); consumable packs add credits.
 */
async function applyPlan(uid: string, planId: string, _paymentId: string): Promise<{ expiresAt: string }> {
  const plan = PLANS_BY_ID[planId];
  if (!plan) throw new Error("Unknown plan.");

  const db = getDB();
  const now = new Date().toISOString();

  if (plan.type === "consumable") {
    const credits = plan.consumableCredits || {};
    const boostHours = (credits.boosts ?? 0) * 24;
    const sets: string[] = ["updated_at = ?"];
    const params: unknown[] = [now];

    if (boostHours > 0) {
      sets.push("boost_active = 1");
      sets.push(
        "boost_expires_at = datetime(MAX(COALESCE(strftime('%s', boost_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')"
      );
      params.push(boostHours * 3600);
    }
    if (credits.superLikes) {
      sets.push("super_likes_remaining = COALESCE(super_likes_remaining, 0) + ?");
      params.push(credits.superLikes);
    }
    if (credits.compliments) {
      sets.push("compliments_remaining = COALESCE(compliments_remaining, 0) + ?");
      params.push(credits.compliments);
    }

    params.push(uid);
    await db.prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE uid = ?`).bind(...params).run();
    return { expiresAt: now };
  }

  const durationDays = plan.durationDays ?? 30;
  const sets: string[] = [
    "plan_tier = ?",
    "premium_status = 'active'",
    // MAX(expiry, now) keeps an early renewal from shortening an active term
    // and stops an expired term from shortening a fresh purchase.
    "premium_expires_at = datetime(MAX(COALESCE(strftime('%s', premium_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')",
    "likes_remaining = 99999",
    // Premium floor: never throw away Super Likes bought in a top-up pack.
    "super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?)",
    "super_likes_reset = ?",
    "updated_at = ?",
  ];
  const params: unknown[] = [planId, durationDays * 86400, PREMIUM_WEEKLY_SUPER_LIKES, now, now];

  if (planId === "premium_yearly") {
    sets.push("boost_active = 1");
    sets.push(
      "boost_expires_at = datetime(MAX(COALESCE(strftime('%s', boost_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')"
    );
    params.push(24 * 3600);
  }

  params.push(uid);
  await db.prepare(`UPDATE profiles SET ${sets.join(", ")} WHERE uid = ?`).bind(...params).run();

  const row = await db
    .prepare("SELECT premium_expires_at FROM profiles WHERE uid = ?")
    .bind(uid)
    .first<{ premium_expires_at: string }>();
  return { expiresAt: row?.premium_expires_at || "" };
}

// ---------------------------------------------------------------------------
// Entitlement clawback
//
// A refund reverses the transaction; this is where the purchased goods go
// back. Subscription purchases are reset only when the account is still on
// the plan that was refunded (pass force to take back a differently-tiered
// account as well). Consumable packs (Super Likes / Compliments / Boost) have
// no term to overwrite, so the credits granted by that pack are removed,
// floored at zero. This is the ONE implementation every path uses — webhook,
// admin-initiated refund and the manual console action — so the outcome can
// never drift between channels.
// ---------------------------------------------------------------------------

export interface RevocationDetails {
  planId: string;
  planType: string;
  subscriptionRevoked: boolean;
  superLikesRemoved: number;
  complimentsRemoved: number;
  boostSecondsRemoved: number;
  skipped?: string;
}

function parseDbTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  // D1/SQLite writes "YYYY-MM-DD HH:MM:SS" (UTC) while ISO strings carry a T.
  const normalized = text.includes("T") ? text : `${text.replace(" ", "T")}Z`;
  const time = new Date(normalized).getTime();
  return Number.isFinite(time) ? time : null;
}

export async function revokePlanEntitlements(
  uid: string,
  planId: string,
  opts: { force?: boolean } = {},
): Promise<RevocationDetails> {
  const db = getDB();
  const now = new Date().toISOString();
  const plan = planId ? PLANS_BY_ID[planId] : undefined;
  const details: RevocationDetails = {
    planId,
    planType: plan?.type || "unknown",
    subscriptionRevoked: false,
    superLikesRemoved: 0,
    complimentsRemoved: 0,
    boostSecondsRemoved: 0,
  };
  if (!plan) {
    details.skipped = "unknown_plan";
    return details;
  }

  const profile = await db
    .prepare(
      `SELECT plan_tier, premium_expires_at, super_likes_remaining, compliments_remaining, boost_active, boost_expires_at
         FROM profiles WHERE uid = ?`
    )
    .bind(uid)
    .first<{
      plan_tier: string | null;
      premium_expires_at: string | null;
      super_likes_remaining: number | null;
      compliments_remaining: number | null;
      boost_active: number | null;
      boost_expires_at: string | null;
    }>();
  if (!profile) {
    details.skipped = "unknown_uid";
    return details;
  }

  if (plan.type === "subscription") {
    if (!opts.force && profile.plan_tier !== planId) {
      // A different plan is active now (e.g. Razorpay renewal made after this
      // purchase, or a currency-store subscription). Don't wipe it.
      details.skipped = "different_active_plan";
      return details;
    }
    // Same semantics as the API's internal deactivation: free tier, inactive
    // status, no expiry, daily allowance, no boost. The old webhook path only
    // flipped premium_status while the account kept plan_tier, likes_remaining
    // 99999 and its badge.
    await db
      .prepare(
        `UPDATE profiles
            SET plan_tier = 'free',
                premium_status = 'inactive',
                premium_expires_at = NULL,
                likes_remaining = ?,
                boost_active = 0,
                boost_expires_at = NULL,
                updated_at = ?
          WHERE uid = ?`
      )
      .bind(FREE_DAILY_LIKES, now, uid)
      .run();
    details.subscriptionRevoked = true;
    return details;
  }

  // Consumable pack: remove exactly the credits this pack granted (floored at
  // zero, so a refunded-then-rebought pack keeps the new credits' share intact
  // as best as a simple subtraction can).
  const credits = plan.consumableCredits || {};
  const removeLikes = credits.superLikes ?? 0;
  const removeCompliments = credits.compliments ?? 0;
  const boostSeconds = (credits.boosts ?? 0) * 24 * 3600;

  if (removeLikes > 0) {
    const current = Math.max(0, Number(profile.super_likes_remaining ?? 0));
    details.superLikesRemoved = Math.min(current, removeLikes);
    await db
      .prepare("UPDATE profiles SET super_likes_remaining = MAX(0, COALESCE(super_likes_remaining, 0) - ?), updated_at = ? WHERE uid = ?")
      .bind(removeLikes, now, uid)
      .run();
  }
  if (removeCompliments > 0) {
    const current = Math.max(0, Number(profile.compliments_remaining ?? 0));
    details.complimentsRemoved = Math.min(current, removeCompliments);
    await db
      .prepare("UPDATE profiles SET compliments_remaining = MAX(0, COALESCE(compliments_remaining, 0) - ?), updated_at = ? WHERE uid = ?")
      .bind(removeCompliments, now, uid)
      .run();
  }
  if (boostSeconds > 0) {
    const expiryMs = parseDbTimestamp(profile.boost_expires_at);
    const remainingSeconds = expiryMs ? Math.max(0, Math.floor((expiryMs - Date.now()) / 1000)) : 0;
    details.boostSecondsRemoved = Math.min(remainingSeconds, boostSeconds);
    if (expiryMs && remainingSeconds > boostSeconds) {
      // Boost outlasts this pack's share: shorten by the pack's hours.
      await db
        .prepare("UPDATE profiles SET boost_expires_at = datetime(COALESCE(strftime('%s', boost_expires_at), strftime('%s','now')) - ?, 'unixepoch'), updated_at = ? WHERE uid = ?")
        .bind(boostSeconds, now, uid)
        .run();
    } else {
      // The boost time came from this pack and nothing else.
      await db
        .prepare("UPDATE profiles SET boost_active = 0, boost_expires_at = NULL, updated_at = ? WHERE uid = ?")
        .bind(now, uid)
        .run();
    }
  }
  return details;
}



/** Admin-facing: issue a Razorpay refund and return the gateway's refund. */
export async function createRazorpayRefund(
  paymentId: string,
  amount: number,
  notes: Record<string, string>,
): Promise<{ id: string; status: string }> {
  if (!isRazorpayConfigured()) {
    throw new Error("Razorpay server credentials are not configured.");
  }
  const refund = (await getRazorpay().payments.refund(paymentId, {
    amount,
    notes,
  })) as { id?: string; status?: string };
  return { id: refund.id || `rfnd_${Date.now()}`, status: refund.status || "processed" };
}

/** Admin-facing: Razorpay's own cumulative amount_refunded (the source of
 * truth for how much is still refundable). Null when the gateway is
 * unreachable or unconfigured — callers then fall back to the ledger. */
export async function fetchLiveRefundedTotal(paymentId: string): Promise<number | null> {
  if (!isRazorpayConfigured()) return null;
  try {
    const payment = (await getRazorpay().payments.fetch(paymentId)) as { amount_refunded?: number };
    return typeof payment.amount_refunded === "number" ? payment.amount_refunded : 0;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

export async function handleCreateOrder(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  if (!isRazorpayConfigured()) {
    return err("Razorpay billing is not configured on the server.", 503, origin);
  }

  const user = c.get("user");
  if (!user) return err("Unauthorized access. Please log in again.", 401, origin);

  const body = (await c.req.json().catch(() => null)) as
    | { planId?: unknown; uid?: unknown; couponCode?: unknown }
    | null;
  const planId = str(body?.planId);
  const requestedUid = str(body?.uid);
  const couponCode = str(body?.couponCode);

  if (requestedUid && requestedUid !== user.uid) {
    return err("Account mismatch.", 403, origin);
  }
  if (!isValidPlanId(planId)) return err("Invalid plan.", 400, origin);
  const business = await getSettingsSection<BusinessSettings>(getDB(), "business");
  if (!business.premiumEnabled) {
    return err("Purchases are paused for a moment. Please try again later.", 503, origin);
  }

  const rl = await checkRateLimit(getDB(), `billing_create_${user.uid}`, 10, 3_600_000, true);
  if (!rl.allowed) return err("Too many requests. Try again later.", 429, origin);

  try {
    const plan = PLANS_BY_ID[planId];
    const baseAmount = plan.amount;
    let finalAmount = baseAmount;
    let appliedDiscount = 0;
    let validCouponCode = "";

    if (couponCode) {
      const couponCheck = await validateCouponFromDb(getDB(), couponCode, plan.type, baseAmount);
      if (!couponCheck.valid || !couponCheck.discountPercent) {
        return err(couponCheck.error || "This promo code is no longer valid.", 400, origin);
      }
      appliedDiscount = couponCheck.discountPercent;
      validCouponCode = couponCheck.code || couponCode;
      finalAmount = calculateDiscountedAmount(baseAmount, appliedDiscount);
    }

    const razorpay = getRazorpay();
    const receipt = `meetzo_${user.uid}_${Date.now()}`.slice(0, 40);
    const notes: Record<string, string> = { uid: user.uid, planId };
    if (validCouponCode) notes.couponCode = validCouponCode;
    if (appliedDiscount) notes.discountPercent = String(appliedDiscount);

    const order = (await razorpay.orders.create({
      amount: finalAmount,
      currency: "INR",
      receipt,
      notes,
    })) as RazorpayOrder;

    return json(
      {
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        discountPercent: appliedDiscount,
        couponCode: validCouponCode,
      },
      200,
      origin
    );
  } catch (e) {
    console.error("Create order error:", e);
    // The raw SDK/config error goes to the log, not to the client: it names the
    // gateway and its misconfiguration, which is operator information.
    console.error("order creation failed:", e instanceof Error ? e.stack || e.message : e);
    return err("Payment is temporarily unavailable. Please try again shortly.", 500, origin);
  }
}

export async function handleVerifyPayment(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  if (!isRazorpayConfigured()) {
    return err("Razorpay billing is not configured on the server.", 503, origin);
  }

  const user = c.get("user");
  if (!user) return err("Unauthorized access. Please log in again.", 401, origin);

  const body = (await c.req.json().catch(() => null)) as
    | {
        razorpay_order_id?: unknown;
        razorpay_payment_id?: unknown;
        razorpay_signature?: unknown;
        uid?: unknown;
        planId?: unknown;
      }
    | null;

  const orderId = str(body?.razorpay_order_id);
  const paymentId = str(body?.razorpay_payment_id);
  const signature = str(body?.razorpay_signature);
  const requestedUid = str(body?.uid);
  const requestedPlanId = str(body?.planId);

  if (!orderId || !paymentId || !signature || !isValidPlanId(requestedPlanId)) {
    return err("Missing or invalid fields", 400, origin);
  }
  if (requestedUid && requestedUid !== user.uid) {
    return err("Account mismatch.", 403, origin);
  }

  const rl = await checkRateLimit(getDB(), `verify_payment_${user.uid}`, 20, 3_600_000, true);
  if (!rl.allowed) return err("Too many attempts. Try again later.", 429, origin);

  if (!verifyPaymentSignature(orderId, paymentId, signature)) {
    return err("Invalid payment signature", 400, origin);
  }

  try {
    const razorpay = getRazorpay();
    const order = (await razorpay.orders.fetch(orderId)) as RazorpayOrder;
    const orderUid = order.notes?.uid || "";
    const orderPlanId = order.notes?.planId || "";

    if (orderUid !== user.uid) {
      return err("Payment does not match the request", 403, origin);
    }
    if (!orderPlanId || !isValidPlanId(orderPlanId)) {
      throw new Error("Order is missing account/plan metadata.");
    }
    if (order.status !== "paid") {
      throw new Error("Order has not been paid.");
    }

    const payment = (await razorpay.payments.fetch(paymentId)) as RazorpayPayment;
    if (payment.id !== paymentId || payment.order_id !== orderId || payment.status !== "captured") {
      throw new Error("Payment is not captured for this order.");
    }

    // Idempotency: verify-payment and the webhook can both process the same
    // capture. Only the first caller grants the plan.
    const claimed = await claimPayment(paymentId, user.uid, orderPlanId);
    if (!claimed) {
      return json({ success: true, alreadyFulfilled: true }, 200, origin);
    }

    try {
      // Ledger first, entitlement second: recordPayment is idempotent, so a
      // failure that releases the claim lets a retry converge on one row.
      // applyPlan is not idempotent — running it first would double the term
      // if the ledger write then failed.
      await recordPayment({
        uid: user.uid,
        orderId,
        rzpPaymentId: paymentId,
        amount: order.amount ?? payment.amount ?? 0,
        currency: order.currency || payment.currency || "INR",
        planId: orderPlanId,
        planName: orderPlanId,
        status: "captured",
      });
      await applyPlan(user.uid, orderPlanId, paymentId);
    } catch (e) {
      // Let a webhook retry fulfil after a transient write failure.
      await releasePayment(paymentId).catch(() => {});
      throw e;
    }

    if (orderPlanId !== requestedPlanId) {
      return json(
        { error: "Payment does not match the requested plan", planId: orderPlanId },
        409,
        origin
      );
    }

    return json({ success: true }, 200, origin);
  } catch (e) {
    console.error("Verify payment error:", e);
    console.error("payment verification failed:", e instanceof Error ? e.stack || e.message : e);
    return err("Could not verify that payment. Please contact support if you were charged.", 500, origin);
  }
}

// ---------------------------------------------------------------------------
// PayU Hosted Checkout
// ---------------------------------------------------------------------------

interface PayUOrderRow {
  txnid: string;
  uid: string;
  plan_id: string;
  amount_paise: number;
  discount_percent: number;
  coupon_code: string;
  locale: string;
  status: string;
  mihpayid: string;
}

interface PayUTransaction {
  txnid?: string;
  mihpayid?: string;
  status?: string;
  unmappedstatus?: string;
  amt?: string | number;
  amount?: string | number;
  transaction_amount?: string | number;
}

function isPayUConfigured(): boolean {
  return Boolean(PAYU_KEY && PAYU_SALT && (PAYU_ENV === "test" || PAYU_ENV === "live"));
}

function payUPaymentUrl(): string {
  return PAYU_ENV === "live"
    ? "https://secure.payu.in/_payment"
    : "https://test.payu.in/_payment";
}

function payUVerifyUrl(): string {
  return PAYU_ENV === "live"
    ? "https://info.payu.in/merchant/postservice.php?form=2"
    : "https://test.payu.in/merchant/postservice.php?form=2";
}

function payUReturnUrl(): string {
  const api = (process.env.PUBLIC_API_URL || process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, "");
  return `${api}/api/billing/payu/return`;
}

function payUClientReturnUrl(locale: string, result: "success" | "failed" | "pending" | "unavailable"): string {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
  const safeLocale = PAYU_LOCALES.has(locale) ? locale : "en";
  const url = new URL(`${site}/${safeLocale}/premium`);
  url.searchParams.set("payu", result);
  return url.toString();
}

async function verifyPayUTransaction(txnid: string): Promise<PayUTransaction | null> {
  const hash = payUHash(`${PAYU_KEY}|verify_payment|${txnid}|${PAYU_SALT}`);
  const body = new URLSearchParams({ key: PAYU_KEY, command: "verify_payment", var1: txnid, hash });
  const response = await fetch(payUVerifyUrl(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`PayU verification returned HTTP ${response.status}`);
  const result = await response.json() as {
    status?: number;
    transaction_details?: Record<string, PayUTransaction>;
  };
  if (Number(result.status) !== 1) return null;
  return result.transaction_details?.[txnid] || null;
}

function payUTransactionOutcome(transaction: PayUTransaction | null, order: PayUOrderRow): "success" | "failed" | "pending" {
  if (!transaction || transaction.txnid !== order.txnid) return "pending";
  const amount = Number(transaction.amt ?? transaction.transaction_amount ?? transaction.amount);
  if (!Number.isFinite(amount) || Math.round(amount * 100) !== Number(order.amount_paise)) return "pending";
  const status = (transaction.status || "").toLowerCase();
  const unmapped = (transaction.unmappedstatus || "").toLowerCase();
  if (status === "success" && unmapped === "captured") return "success";
  if (status === "failure" || ["failed", "bounced", "dropped", "usercancelled", "autorefund"].includes(unmapped)) return "failed";
  return "pending";
}

async function readPayUForm(c: AppContext): Promise<Record<string, string> | null> {
  const raw = await c.req.text();
  if (raw.length > 32_768) return null;
  const params = new URLSearchParams(raw);
  const fields: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key.length <= 50 && value.length <= 4096) fields[key] = value;
  });
  return fields;
}

export async function handlePayUCreateOrder(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  if (!isPayUConfigured()) return err("PayU Hosted Checkout is not configured on the server.", 503, origin);

  const user = c.get("user");
  if (!user) return err("Unauthorized access. Please log in again.", 401, origin);
  const body = await c.req.json().catch(() => null) as { planId?: unknown; couponCode?: unknown; locale?: unknown; phone?: unknown } | null;
  const planId = str(body?.planId);
  const couponCode = str(body?.couponCode, 64).toUpperCase();
  const locale = str(body?.locale, 8);
  const email = payUSafeField(str(user.email || "", 160), 160);
  // PayU's hosted checkout treats phone as a mandatory parameter and rejects
  // the request without it. It is not part of the hash, but a missing value
  // fails at the gateway after the user has already chosen a payment method.
  const phone = payUSafeField(str(body?.phone, 20), 20).replace(/\D/g, "");
  if (!isValidPlanId(planId)) return err("Invalid plan.", 400, origin);
  if (!email || !email.includes("@")) return err("A valid account email is required for checkout.", 400, origin);
  // Dial code + national number must fit E.164 (max 15 digits). The old
  // 10-digit floor silently rejected shorter national numbers abroad.
  if (!/^\d{7,15}$/.test(phone)) return err("Enter a valid mobile number for PayU checkout.", 400, origin);

  const business = await getSettingsSection<BusinessSettings>(getDB(), "business");
  if (!business.premiumEnabled) return err("Purchases are paused for a moment. Please try again later.", 503, origin);
  const rl = await checkRateLimit(getDB(), `payu_create_${user.uid}`, 8, 3_600_000, true);
  if (!rl.allowed) return err("Too many payment attempts. Try again later.", 429, origin);

  try {
    const plan = PLANS_BY_ID[planId];
    let finalAmount = plan.amount;
    let appliedDiscount = 0;
    let validCouponCode = "";
    if (couponCode) {
      const coupon = await validateCouponFromDb(getDB(), couponCode, plan.type, plan.amount);
      if (!coupon.valid || !coupon.discountPercent) return err(coupon.error || "This promo code is no longer valid.", 400, origin);
      appliedDiscount = coupon.discountPercent;
      validCouponCode = coupon.code || couponCode;
      finalAmount = calculateDiscountedAmount(plan.amount, appliedDiscount);
    }

    const txnid = `MZ${Date.now().toString(36)}${crypto.randomBytes(7).toString("hex")}`.slice(0, 25);
    const localeSafe = PAYU_LOCALES.has(locale) ? locale : "en";
    const now = nowIso();
    await getDB().prepare(
      `INSERT INTO payu_orders (txnid, uid, plan_id, amount_paise, discount_percent, coupon_code, locale, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(txnid, user.uid, planId, finalAmount, appliedDiscount, validCouponCode, localeSafe, now, now).run();

    const name = payUSafeField(email.split("@")[0], 80) || "Meetzo member";
    const amount = (finalAmount / 100).toFixed(2);
    const fields: Record<string, string> = {
      key: PAYU_KEY,
      txnid,
      amount,
      productinfo: payUSafeField(`Meetzo ${plan.id}`, 100),
      firstname: name,
      email,
      phone,
      surl: payUReturnUrl(),
      furl: payUReturnUrl(),
      udf1: payUSafeField(user.uid, 255),
      udf2: planId,
      udf3: localeSafe,
      udf4: "",
      udf5: "",
      service_provider: "payu_paisa",
    };
    fields.hash = payURequestHash(fields, PAYU_SALT);
    return json({ action: payUPaymentUrl(), fields, amount: finalAmount, currency: "INR", discountPercent: appliedDiscount }, 200, origin);
  } catch (e) {
    console.error("PayU order creation failed:", e instanceof Error ? e.message : "unknown error");
    return err("PayU checkout could not be started. Please try again shortly.", 500, origin);
  }
}

async function processPayUResponse(fields: Record<string, string>): Promise<{ result: "success" | "failed" | "pending"; locale: string }> {
  const txnid = str(fields.txnid, 25);
  if (!txnid || fields.key !== PAYU_KEY || !verifyPayUResponseHash(fields, PAYU_SALT)) return { result: "pending", locale: "en" };
  const order = await getDB().prepare("SELECT * FROM payu_orders WHERE txnid = ?").bind(txnid).first<PayUOrderRow>();
  if (!order || Math.round(Number(fields.amount) * 100) !== Number(order.amount_paise)) return { result: "pending", locale: order?.locale || "en" };
  if (order.status === "captured") return { result: "success", locale: order.locale };
  if (fields.udf1 !== order.uid || fields.udf2 !== order.plan_id || (fields.udf3 && fields.udf3 !== order.locale)) {
    return { result: "pending", locale: order.locale };
  }

  const transaction = await verifyPayUTransaction(txnid);
  const result = payUTransactionOutcome(transaction, order);
  const now = nowIso();
  const payUId = str(transaction?.mihpayid || fields.mihpayid || txnid, 100);
  if (result === "success") {
    const paymentId = `payu:${payUId}`;
    const claimed = await claimPayment(paymentId, order.uid, order.plan_id);
    if (claimed) {
      try {
        // Ledger first, entitlement second (see handleVerifyPayment): a retry
        // after a transient failure re-runs both exactly once.
        await recordPayment({
          uid: order.uid,
          orderId: `payu_${txnid}`,
          rzpPaymentId: paymentId,
          provider: "payu",
          amount: Number(order.amount_paise),
          currency: "INR",
          planId: order.plan_id,
          planName: order.plan_id,
          status: "captured",
        });
        await applyPlan(order.uid, order.plan_id, paymentId);
      } catch (e) {
        await releasePayment(paymentId).catch(() => {});
        throw e;
      }
    }
    await getDB().prepare(
      "UPDATE payu_orders SET status = 'captured', mihpayid = ?, updated_at = ? WHERE txnid = ?"
    ).bind(payUId, now, txnid).run();
    return { result, locale: order.locale };
  }

  await getDB().prepare(
    `UPDATE payu_orders SET status = ?, mihpayid = ?, updated_at = ?
     WHERE txnid = ? AND status <> 'captured'`
  ).bind(result, payUId, now, txnid).run();
  if (result === "failed") {
    await recordPayment({
      uid: order.uid,
      orderId: `payu_${txnid}`,
      rzpPaymentId: `payu:${payUId}`,
      provider: "payu",
      amount: Number(order.amount_paise),
      currency: "INR",
      planId: order.plan_id,
      planName: order.plan_id,
      status: "failed",
    });
  }
  return { result, locale: order.locale };
}

export async function handlePayUReturn(c: AppContext): Promise<Response> {
  let locale = "en";
  let result: "success" | "failed" | "pending" | "unavailable" = "pending";
  if (!isPayUConfigured()) return c.redirect(payUClientReturnUrl(locale, "unavailable"), 303);
  try {
    const fields = await readPayUForm(c);
    if (fields) {
      const processed = await processPayUResponse(fields);
      locale = processed.locale;
      result = processed.result;
    }
  } catch (e) {
    console.error("PayU return processing failed:", e instanceof Error ? e.message : "unknown error");
  }
  return c.redirect(payUClientReturnUrl(locale, result), 303);
}

export async function handlePayUWebhook(c: AppContext): Promise<Response> {
  if (!isPayUConfigured()) return err("PayU webhook is not configured.", 503);
  const fields = await readPayUForm(c);
  if (!fields || !fields.txnid) return err("Invalid PayU payment webhook.", 400);
  try {
    const result = await processPayUResponse(fields);
    return json({ ok: true, status: result.result });
  } catch (e) {
    console.error("PayU webhook processing failed:", e instanceof Error ? e.message : "unknown error");
    return err("PayU webhook processing failed.", 500);
  }
}

export async function handleValidateCoupon(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  const body = (await c.req.json().catch(() => null)) as { code?: string; planId?: string } | null;
  const code = (body?.code || "").trim();
  const planId = (body?.planId || "").trim();

  if (!code) return err("Please provide a coupon code.", 400, origin);

  // Public endpoint: without a ceiling this is a free oracle for guessing
  // which promotional codes are live.
  const rl = await checkRateLimit(getDB(), `coupon:${clientIp(c)}`, 30, 10 * 60_000, false);
  if (!rl.allowed) return err("Too many coupon attempts. Please try again in a few minutes.", 429, origin);

  const plan = planId ? PLANS_BY_ID[planId] : undefined;
  const result = await validateCouponFromDb(getDB(), code, plan?.type, plan?.amount);

  if (!result.valid) {
    return json({ valid: false, error: result.error || "Invalid coupon." }, 200, origin);
  }

  let discountedAmountPaise: number | undefined;
  let baseAmountPaise: number | undefined;
  if (plan) {
    baseAmountPaise = plan.amount;
    discountedAmountPaise = calculateDiscountedAmount(plan.amount, result.discountPercent || 0);
  }

  return json(
    {
      valid: true,
      code: result.code,
      discountPercent: result.discountPercent,
      description: result.description,
      baseAmountPaise,
      discountedAmountPaise,
    },
    200,
    origin
  );
}

// ---------------------------------------------------------------------------
// Webhook (server-to-server, signature verified — no JWT)
// ---------------------------------------------------------------------------

async function resolvePayment(paymentId: string, known?: RazorpayPayment): Promise<ResolvedPayment> {
  const razorpay = getRazorpay();
  const payment = (known?.order_id ? known : ((await razorpay.payments.fetch(paymentId)) as RazorpayPayment)) || {};

  let uid = payment.notes?.uid || "";
  let planId = payment.notes?.planId || "";
  let amount = payment.amount || 0;
  let currency = payment.currency || "INR";
  const orderId = payment.order_id || "";

  if ((!uid || !planId) && orderId) {
    const order = (await razorpay.orders.fetch(orderId)) as RazorpayOrder;
    uid = uid || order?.notes?.uid || "";
    planId = planId || order?.notes?.planId || "";
    amount = amount || order?.amount || 0;
    currency = currency || order?.currency || "INR";
  }

  return { ...payment, order_id: orderId, uid, planId, amount, currency };
}

interface RazorpayWebhookEvent {
  event?: string;
  payload?: {
    payment?: { entity?: RazorpayPayment };
    refund?: {
      entity?: {
        id?: string;
        payment_id?: string;
        amount?: number;
        status?: string;
      };
    };
  };
}

export async function handleBillingWebhook(c: AppContext): Promise<Response> {
  if (!isRazorpayConfigured() || !isWebhookConfigured()) {
    return err("Webhook billing is not configured.", 503);
  }

  try {
    const rawBody = await c.req.text();
    const signature = c.req.header("x-razorpay-signature") || c.req.header("X-Razorpay-Signature") || "";

    if (!verifyWebhookSignature(rawBody, signature)) {
      return err("Invalid webhook signature", 400);
    }

    let event: RazorpayWebhookEvent;
    try {
      event = JSON.parse(rawBody) as RazorpayWebhookEvent;
    } catch {
      return json({ ok: true });
    }

    const paymentEntity = event.payload?.payment?.entity;
    const refundEntity = event.payload?.refund?.entity;

    // Successful capture: grant the plan.
    if (event.event === "payment.captured" && paymentEntity?.order_id && paymentEntity?.id) {
      try {
        const resolved = await resolvePayment(paymentEntity.id, paymentEntity);
        if (!resolved.uid || !resolved.planId) throw new Error("Payment is missing order metadata.");

        const claimed = await claimPayment(paymentEntity.id, resolved.uid, resolved.planId);
        if (claimed) {
          await applyPlan(resolved.uid, resolved.planId, paymentEntity.id);
          await recordPayment({
            uid: resolved.uid,
            orderId: paymentEntity.order_id,
            rzpPaymentId: paymentEntity.id,
            amount: resolved.amount,
            currency: resolved.currency,
            planId: resolved.planId,
            planName: resolved.planId,
            status: "captured",
          });
        }
      } catch (e) {
        console.error("Webhook activation failed:", e);
        // Release the claim so Razorpay's redelivery can fulfil the purchase
        // instead of short-circuiting on claimed === false forever.
        await releasePayment(paymentEntity.id).catch(() => {});
        return err("Activation failed", 500);
      }
      return json({ ok: true });
    }

    // Manual-capture accounts: capture, then wait for payment.captured.
    if (event.event === "payment.authorized" && paymentEntity?.id) {
      if (!paymentEntity.amount || !paymentEntity.currency) {
        return err("Missing amount/currency", 400);
      }
      try {
        await getRazorpay().payments.capture(
          paymentEntity.id,
          paymentEntity.amount,
          paymentEntity.currency
        );
      } catch (e) {
        console.warn("Authorized payment capture skipped:", e instanceof Error ? e.message : e);
      }
      return json({ ok: true });
    }

    // Failed attempt: record only, never revoke an active plan.
    if (event.event === "payment.failed" && paymentEntity?.id) {
      const uid = paymentEntity.notes?.uid || "";
      const planId = paymentEntity.notes?.planId || "";
      if (uid && planId && paymentEntity.order_id) {
        try {
          await recordPayment({
            uid,
            orderId: paymentEntity.order_id,
            rzpPaymentId: paymentEntity.id,
            amount: paymentEntity.amount || 0,
            currency: paymentEntity.currency || "INR",
            planId,
            planName: planId,
            status: "failed",
          });
        } catch (e) {
          console.error("Failed payment record error:", e);
        }
      }
      return json({ ok: true });
    }

    // Refunds: record a negative ledger row; revoke what was purchased.
    if (
      (event.event === "refund.processed" || event.event === "refund.created") &&
      refundEntity?.payment_id
    ) {
      let payment: ResolvedPayment;
      try {
        payment = await resolvePayment(refundEntity.payment_id, paymentEntity);
      } catch (e) {
        console.error("Refund resolve failed:", e);
        return err("Refund resolve failed", 500);
      }

      const plan = payment.planId ? PLANS_BY_ID[payment.planId] : undefined;
      const refundedTotal =
        typeof payment.amount_refunded === "number" && payment.amount_refunded > 0
          ? payment.amount_refunded
          : refundEntity.amount || 0;
      const fullyRefunded = payment.amount > 0 && refundedTotal >= payment.amount;
      const processed = event.event === "refund.processed";

      if (payment.uid && payment.planId && payment.order_id && processed) {
        const refundAmount = Math.abs(refundEntity.amount || 0) || 0;
        try {
          await recordPayment({
            uid: payment.uid,
            orderId: payment.order_id,
            rzpPaymentId: refundEntity.id || `${refundEntity.payment_id}_refund`,
            amount: -refundAmount,
            currency: payment.currency || "INR",
            planId: payment.planId,
            planName: payment.planId,
            status: fullyRefunded ? "refunded" : "partially_refunded",
            refundOf: refundEntity.payment_id,
          });
        } catch (e) {
          console.error("Refund record error:", e);
        }
        // The original purchase row stops counting as captured revenue the
        // moment any money goes back — the ledger no longer overstates it.
        try {
          await getDB()
            .prepare("UPDATE payments SET status = ? WHERE order_id = ? AND rzp_payment_id = ? AND amount > 0")
            .bind(fullyRefunded ? "refunded" : "partially_refunded", payment.order_id, refundEntity.payment_id)
            .run();
        } catch (e) {
          console.error("Refund status flip error:", e);
        }

        // Claw back what was bought. The `entitlement_revoked` flag on the
        // original row makes this idempotent across webhook redeliveries and
        // the admin-initiated refund path, which records its own ledger row
        // before this webhook ever arrives.
        const original = await getDB()
          .prepare("SELECT id, entitlement_revoked FROM payments WHERE order_id = ? AND rzp_payment_id = ? AND amount > 0")
          .bind(payment.order_id, refundEntity.payment_id)
          .first<{ id: string; entitlement_revoked: number | null }>();
        const alreadyRevoked = original ? Number(original.entitlement_revoked) === 1 : false;
        if (original && !alreadyRevoked) {
          const isSubscription = plan?.type === "subscription";
          // Subscriptions: only on a full refund. Consumable packs: any refund.
          const shouldRevoke = isSubscription ? fullyRefunded : true;
          if (shouldRevoke && (await claimEntitlementRevocation(original.id))) {
            try {
              const revocation = await revokePlanEntitlements(payment.uid, payment.planId);
              // Nothing was actually clawed back (e.g. a different plan is
              // active now) — hand the claim back so a later refund can retry.
              if (revocation.skipped) await releaseEntitlementRevocation(original.id);
            } catch (e) {
              await releaseEntitlementRevocation(original.id);
              console.error("Webhook entitlement clawback failed:", e);
              return err("Entitlement clawback failed", 500);
            }
          }
        }
      }
      return json({ ok: true });
    }

    return json({ ok: true });
  } catch (e) {
    console.error("Webhook error:", e);
    return err("Webhook failed", 500);
  }
}

// ---------------------------------------------------------------------------
// RevenueCat (Google Play / App Store) webhook
//
// The mobile app sells premium through RevenueCat, but until now nothing on the
// API consumed those events: a Play purchase moved money and granted no
// entitlement. This route is the missing link — same plan catalogue, same
// ledger, same activation logic as the Razorpay path.
//
// Contract (RevenueCat server webhook):
//   POST { "event": { id, type, app_user_id, product_identifier,
//                     expiration_date | expiration_at_ms, price, currency,
//                     environment, ... } }
//   Header  X-RevenueCat-Webhook-Signature: v1=<hex hmac-sha256 of the raw body>
//           or, for the legacy dashboard toggle, Authorization: Bearer <secret>
// Secret  REVENUECAT_WEBHOOK_SECRET (project settings → Webhooks → Integrate)
// Mapping REVENUECAT_PLANS maps the store product id to a Meetzo plan id, e.g.
//   {"meetzo_premium_monthly":"premium_monthly","meetzo_boost_pack":"boost_pack"}
// Without a mapping the event is acknowledged and ignored, so RevenueCat does
// not retry forever while the catalogue is being worked out.
// ---------------------------------------------------------------------------

const RC_SECRET = process.env.REVENUECAT_WEBHOOK_SECRET || "";
const RC_ALLOW_SANDBOX = process.env.REVENUECAT_ALLOW_SANDBOX === "true";

interface RevenueCatEventBody {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  product_identifier?: string;
  environment?: string;
  price?: number;
  currency?: string;
  expiration_date?: string;
  expiration_at_ms?: number;
  purchase_date_ms?: number;
  is_restor?: boolean;
}

const RC_GRANTING_EVENTS = new Set([
  "INITIAL_PURCHASE",
  "RENEWAL",
  "NON_RENEWING_PURCHASE",
  "PRODUCT_PURCHASE",
  "RECURRING_PURCHASE",
  "TRIAL_STARTED",
  // CUSTOMER_INFO_UPDATE deliberately excluded: RevenueCat emits it for
  // subscriber-attribute and transfer changes that carry a product id but no
  // purchase. Granting a term on it created paid access with no payment.
]);

const RC_REVOKING_EVENTS = new Set(["EXPIRATION", "REFUND"]);

function rcPlanMap(): Record<string, string> {
  const raw = (process.env.REVENUECAT_PLANS || "").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, string | { planId?: string }>;
    const out: Record<string, string> = {};
    for (const [product, value] of Object.entries(parsed)) {
      const planId = typeof value === "string" ? value : value?.planId;
      if (planId) out[product] = planId;
    }
    return out;
  } catch {
    // Also accept the compact "store_product:plan_id,other:plan" form.
    const out: Record<string, string> = {};
    for (const pair of raw.split(",")) {
      const [product, planId] = pair.split(":").map((s) => s.trim());
      if (product && planId) out[product] = planId;
    }
    return out;
  }
}

function verifyRevenueCatSignature(rawBody: string, header: string): boolean {
  if (!RC_SECRET) return false;
  const provided = (header || "").replace(/^v1=/, "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;
  const expected = crypto.createHmac("sha256", RC_SECRET).update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * RevenueCat ships two delivery authentications for the same integration: the
 * newer HMAC header, and the older "webhook URL secret" sent as
 * `Authorization: Bearer <secret>`. Accept either, because which one arrives
 * depends on a dashboard toggle that is invisible from here — rejecting the
 * legacy form would silently drop every purchase for whoever configured it the
 * other way.
 */
function verifyRevenueCatBearer(header: string): boolean {
  if (!RC_SECRET) return false;
  const provided = (header || "").replace(/^Bearer\s+/i, "").trim();
  if (!provided) return false;
  const a = Buffer.from(RC_SECRET, "utf8");
  const b = Buffer.from(provided, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function rcExpiryIso(event: RevenueCatEventBody): string | null {
  if (typeof event.expiration_at_ms === "number" && event.expiration_at_ms > 0) {
    return new Date(event.expiration_at_ms).toISOString();
  }
  if (event.expiration_date) {
    const parsed = new Date(event.expiration_date);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  return null;
}

/**
 * Ledger row keyed by the RevenueCat event id. recordPayment() builds its own
 * id from the Razorpay order, which would never collide with the id this
 * webhook deduplicates on, so store events get their own insert.
 */
async function rcLedger(
  id: string,
  input: { uid: string; productId: string; planId: string; amount: number; currency: string; status: string },
): Promise<void> {
  const now = new Date().toISOString();
  await getDB()
    .prepare(
      `INSERT INTO payments
         (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at, provider)
       VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, 'revenuecat')
       ON CONFLICT(id) DO UPDATE SET
         status = excluded.status,
         provider = excluded.provider,
         plan_id = excluded.plan_id,
         plan_name = excluded.plan_name`
    )
    .bind(
      id,
      input.uid,
      `rc:${input.productId}`,
      input.amount,
      input.currency || "USD",
      input.planId,
      input.productId || input.planId,
      input.status,
      now,
      input.status === "captured" ? now : null,
    )
    .run();
}

export async function handleRevenueCatWebhook(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;

  if (!RC_SECRET) {
    console.warn("[revenuecat] webhook called but REVENUECAT_WEBHOOK_SECRET is not set");
    return err("RevenueCat billing is not configured on the server.", 503, origin);
  }

  const rawBody = await c.req.text();
  const signed = verifyRevenueCatSignature(rawBody, c.req.header("x-revenuecat-webhook-signature") || "");
  const bearerOk = verifyRevenueCatBearer(c.req.header("authorization") || "");
  if (!signed && !bearerOk) {
    return err("Invalid webhook credentials", 401, origin);
  }

  let payload: { event?: RevenueCatEventBody };
  try {
    payload = JSON.parse(rawBody) as { event?: RevenueCatEventBody };
  } catch {
    return json({ ok: true });
  }

  const event = payload.event || {};
  const uid = (event.app_user_id || event.original_app_user_id || "").trim();
  const type = (event.type || "").toUpperCase();

  if (!uid || !type) return json({ ok: true });

  if (event.environment === "Sandbox" && !RC_ALLOW_SANDBOX) {
    return json({ ok: true, skipped: "sandbox" });
  }

  // RevenueCat retries a non-2xx delivery, so the event id is the ledger key.
  // Claim it *before* granting: two concurrent deliveries both passed the old
  // SELECT-then-grant check and applied the term twice (or doubled credits).
  // INSERT OR IGNORE is the atomic test — one delivery wins, the rest skip.
  const ledgerId = `rc_${event.id || `${type}_${uid}`}`;
  const db = getDB();
  const product = (event.product_identifier || "").trim();
  const planId = rcPlanMap()[product] || "";

  const claim = await db
    .prepare(
      `INSERT OR IGNORE INTO payments
         (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at)
       VALUES (?, ?, ?, '', 0, ?, ?, ?, 'pending', ?, NULL)`
    )
    .bind(ledgerId, uid, `rc:${product}`, event.currency || "USD", planId, product || planId, nowIso())
    .run();
  if (Number(claim?.meta?.changes ?? 0) === 0) {
    return json({ ok: true, skipped: "already_processed" });
  }

  try {
    if (RC_GRANTING_EVENTS.has(type)) {
      if (!planId || !PLANS_BY_ID[planId]) {
        console.warn("[revenuecat] no plan mapping for product", { product, uid, type, ledgerId });
        return json({ ok: true, skipped: "unmapped_product", product });
      }
      const profile = await db
        .prepare("SELECT uid, premium_expires_at FROM profiles WHERE uid = ?")
        .bind(uid)
        .first<{ uid: string; premium_expires_at: string | null }>();
      if (!profile) {
        console.warn("[revenuecat] purchase for an unknown uid", { uid, product, ledgerId });
        return json({ ok: true, skipped: "unknown_uid" });
      }
      const previousExpiry = profile.premium_expires_at || "";

      await applyPlan(uid, planId, ledgerId);

      // The store owns this subscription's term, so its expiry wins over the
      // catalogue's placeholder duration that applyPlan just added (a two-day
      // trial must not silently become thirty days). It is still floored at the
      // expiry the subscriber already had, because that may have been paid for
      // through Razorpay on the web and no webhook here is allowed to shorten
      // somebody's paid access.
      const expiry = rcExpiryIso(event);
      if (expiry) {
        const targetIso = previousExpiry && new Date(previousExpiry).getTime() > new Date(expiry).getTime()
          ? previousExpiry
          : expiry;
        await db
          .prepare("UPDATE profiles SET premium_expires_at = ?, premium_status = 'active' WHERE uid = ?")
          .bind(targetIso, uid)
          .run();
      }

      await rcLedger(ledgerId, {
        uid,
        productId: product,
        planId,
        amount: Math.round(Number(event.price || 0) * 100),
        currency: event.currency || "USD",
        status: "captured",
      });
      return json({ ok: true, granted: planId, uid });
    }

    if (RC_REVOKING_EVENTS.has(type)) {
      // A refund of a Super Like pack must not cancel the annual subscription
      // bought on the web. Only a subscription product can revoke premium, and
      // only when it is the plan currently active on this account.
      const revokedPlan = planId ? PLANS_BY_ID[planId] : undefined;
      if (!revokedPlan || revokedPlan.type !== "subscription") {
        await rcLedger(ledgerId, {
          uid,
          productId: product,
          planId: planId || product,
          amount: 0,
          currency: event.currency || "USD",
          status: type === "REFUND" ? "refunded" : "expired",
        });
        return json({ ok: true, skipped: "non_subscription_revocation", product });
      }

      const profile = await db
        .prepare("SELECT plan_tier, premium_expires_at FROM profiles WHERE uid = ?")
        .bind(uid)
        .first<{ plan_tier: string | null; premium_expires_at: string | null }>();
      if (!profile) return json({ ok: true, skipped: "unknown_uid" });

      const expiry = rcExpiryIso(event);
      if (type === "EXPIRATION" && expiry && new Date(expiry).getTime() > Date.now()) {
        // Renewed already; this expiration event is stale.
        return json({ ok: true, skipped: "expiry_in_future" });
      }
      if (profile.plan_tier !== planId) {
        // Another plan (web Razorpay or a different store subscription) is what
        // the account is actually on; this revocation belongs to a plan that is
        // no longer active. Do not wipe unrelated paid access.
        return json({ ok: true, skipped: "different_active_plan", active: profile.plan_tier });
      }
      if (
        profile.premium_expires_at &&
        expiry &&
        new Date(profile.premium_expires_at).getTime() > new Date(expiry).getTime() + 60 * 60_000
      ) {
        // The account holds a longer term than this store says it sold (for
        // example a Razorpay renewal). Leave the longer term in place.
        return json({ ok: true, skipped: "longer_term_active" });
      }

      // Back on the free plan, with the free daily allowance — the same
      // semantics as the API's internal deactivation, so web and store agree.
      await db
        .prepare(
          `UPDATE profiles
              SET plan_tier = 'free', premium_status = 'inactive', premium_expires_at = NULL,
                  likes_remaining = ?, boost_active = 0, boost_expires_at = NULL, updated_at = ?
            WHERE uid = ?`
        )
        .bind(FREE_DAILY_LIKES, new Date().toISOString(), uid)
        .run();
      await rcLedger(ledgerId, {
        uid,
        productId: product,
        planId: planId || product,
        amount: 0,
        currency: event.currency || "USD",
        status: type === "REFUND" ? "refunded" : "expired",
      });
      return json({ ok: true, revoked: type, uid });
    }

    if (type === "CANCELLATION") {
      // Auto-renew off: access continues until the paid term ends, so nothing
      // changes here beyond the ledger row.
      await rcLedger(ledgerId, {
        uid,
        productId: product,
        planId: planId || product,
        amount: 0,
        currency: event.currency || "USD",
        status: "cancelled",
      });
      return json({ ok: true, noted: "cancellation" });
    }

    return json({ ok: true, ignored: type });
  } catch (e) {
    console.error("[revenuecat] webhook handling failed:", e instanceof Error ? e.message : e);
    return err("RevenueCat webhook handling failed", 500, origin);
  }
}

export function registerBillingRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/billing/providers", (c) => json({
    razorpay: isRazorpayConfigured(),
    payu: isPayUConfigured(),
  }, 200, c.req.header("origin") || null));
  app.post("/api/billing/create-order", handleCreateOrder);
  app.post("/api/billing/verify-payment", handleVerifyPayment);
  app.post("/api/billing/payu/create-order", handlePayUCreateOrder);
  app.post("/api/billing/payu/return", handlePayUReturn);
  app.post("/api/billing/payu/webhook", handlePayUWebhook);
  app.post("/api/billing/validate-coupon", handleValidateCoupon);
  app.post("/api/billing/webhook", handleBillingWebhook);
  app.post("/api/billing/revenuecat/webhook", handleRevenueCatWebhook);
}
