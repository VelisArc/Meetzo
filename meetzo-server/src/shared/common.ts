// Shared VM config: JWT auth, OTP proof, coupon, billing, and internal helpers
// Ported from meetzo-web/src/lib/... internals.

import crypto from "node:crypto";

export const FREE_DAILY_LIKES = 10;

/**
 * Free accounts hold no weekly Super Likes. Super Likes are a paid gesture:
 * Premium carries a weekly allowance (`PREMIUM_WEEKLY_SUPER_LIKES`) and
 * top-up packs work for free accounts too — which is exactly what the deck
 * gating and the plan copy ("Buy a pack or unlock Premium") promise. This
 * used to be 1, and the reset paths refilled it on every profile read rather
 * than once a week, so free accounts effectively had unlimited Super Likes
 * while the clients believed they had none.
 */
export const FREE_WEEKLY_SUPER_LIKES = 0;

/** Premium weekly allowance, matching the `planFeatures.superLikesWeekly` copy. */
export const PREMIUM_WEEKLY_SUPER_LIKES = 5;

export const DAILY_RESET_MS = 24 * 60 * 60 * 1000;
export const WEEKLY_RESET_MS = 7 * DAILY_RESET_MS;

export const FREE_MONTHLY_MATCHES = 3;

export function nowIso(): string {
  return new Date().toISOString();
}

export function monthStartIso(): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function escapeLike(s: string): string {
  return s.replace(/[%_\\]/g, (m) => `\\${m}`);
}

export function b64urlEncode(input: string | Uint8Array): string {
  const buf = Buffer.from(input);
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecodeRaw(s: string): Uint8Array {
  let b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  return new Uint8Array(Buffer.from(b64, "base64"));
}

// ---------------------------------------------------------------------------
// Profile columns & validation (ported from worker.ts)
// ---------------------------------------------------------------------------

const PROFILE_COLUMNS = new Set([
  "full_name", "age", "gender", "looking_for", "age_min", "age_max",
  "bio", "location", "city", "latitude", "longitude", "height", "occupation",
  "education", "interests", "photos", "verified", "verified_photo_url",
  "incognito", "referral_code", "referred_by", "fcm_token", "push_subscription",
  "smoking", "drinking", "exercise", "diet", "chronotype", "kids", "politics",
  "religion", "ethnicity", "languages", "zodiac", "favorites", "verified_photo",
  "plan_tier", "premium_status", "premium_expires_at", "boost_active",
  "boost_expires_at", "moderation_status", "likes_remaining", "daily_likes_reset",
  "super_likes_remaining", "super_likes_reset", "compliments_remaining",
  "public_key", "last_seen_at", "locale", "notification_prefs", "icebreaker_question",
  "icebreaker_answer",
]);

const FORBIDDEN_PROFILE_WRITE_COLUMNS = new Set([
  "uid", "email", "created_at", "updated_at", "moderation_status",
  "plan_tier", "premium_status", "premium_expires_at", "boost_active",
  "boost_expires_at", "likes_remaining", "daily_likes_reset",
  "super_likes_remaining", "super_likes_reset", "compliments_remaining",
  // `public_key` is intentionally writable by the owner: E2EE key publication
  // goes through POST /api/profile and the client needs it to persist.
  //
  // `referral_code`, `verified` and `verified_photo_url` are writable by the
  // owner too, each under a narrow rule inside handleProfile: a code is minted
  // client-side and stored once, `verified` may only move to "pending" when a
  // selfie is uploaded, and the selfie URL is the owner's own upload. Blocking
  // them outright made the referral system and photo verification dead code —
  // no profile ever got a code, and the admin pending queue was always empty.
  "referred_by", "verified_photo",
  "password_hash", "password_updated_at",
]);

const COUNTRY_SET = new Set([
  "Afghanistan","Albania","Algeria","Andorra","Angola","Argentina","Armenia",
  "Australia","Austria","Azerbaijan","Bahamas","Bahrain","Bangladesh",
  "Barbados","Belarus","Belgium","Belize","Benin","Bhutan","Bolivia",
  "Bosnia and Herzegovina","Botswana","Brazil","Brunei","Bulgaria",
  "Burkina Faso","Burundi","Cambodia","Cameroon","Canada",
  "Central African Republic","Chad","Chile","China","Colombia","Comoros",
  "Congo","Costa Rica","Croatia","Cuba","Cyprus","Czech Republic","Denmark",
  "Djibouti","Dominica","Dominican Republic","East Timor","Ecuador","Egypt",
  "El Salvador","Equatorial Guinea","Eritrea","Estonia","Ethiopia","Fiji",
  "Finland","France","Gabon","Gambia","Georgia","Germany","Ghana","Greece",
  "Grenada","Guatemala","Guinea","Guinea-Bissau","Guyana","Haiti","Honduras",
  "Hungary","Iceland","India","Indonesia","Iran","Iraq","Ireland","Israel",
  "Italy","Ivory Coast","Jamaica","Japan","Jordan","Kazakhstan","Kenya",
  "Kiribati","Kosovo","Kuwait","Kyrgyzstan","Laos","Latvia","Lebanon",
  "Lesotho","Liberia","Libya","Liechtenstein","Lithuania","Luxembourg",
  "Madagascar","Malawi","Malaysia","Maldives","Mali","Malta",
  "Marshall Islands","Mauritania","Mauritius","Mexico","Micronesia",
  "Moldova","Monaco","Mongolia","Montenegro","Morocco","Mozambique",
  "Myanmar","Namibia","Nauru","Nepal","Netherlands","New Zealand","Nicaragua",
  "Niger","Nigeria","North Korea","North Macedonia","Norway","Oman",
  "Pakistan","Palau","Palestine","Panama","Papua New Guinea","Paraguay",
  "Peru","Philippines","Poland","Portugal","Qatar","Romania","Russia",
  "Rwanda","Saint Kitts and Nevis","Saint Lucia",
  "Saint Vincent and the Grenadines","Samoa","San Marino",
  "Sao Tome and Principe","Saudi Arabia","Senegal","Serbia","Seychelles",
  "Sierra Leone","Singapore","Slovakia","Slovenia","Solomon Islands",
  "Somalia","South Africa","South Korea","South Sudan","Spain","Sri Lanka",
  "Sudan","Suriname","Sweden","Switzerland","Syria","Taiwan","Tajikistan",
  "Tanzania","Thailand","Togo","Tonga","Trinidad and Tobago","Tunisia",
  "Turkey","Turkmenistan","Tuvalu","Uganda","Ukraine","United Arab Emirates",
  "United Kingdom","United States","Uruguay","Uzbekistan","Vanuatu",
  "Vatican City","Venezuela","Vietnam","Yemen","Zambia","Zimbabwe",
]);

function isPremiumActive(row: { plan_tier?: string | null; premium_status?: string | null; premium_expires_at?: string | null } | null): boolean {
  if (!row) return false;
  if (row.premium_status === "active" && row.premium_expires_at && new Date(row.premium_expires_at) > new Date()) return true;
  return false;
}

export { PROFILE_COLUMNS, FORBIDDEN_PROFILE_WRITE_COLUMNS, COUNTRY_SET, isPremiumActive };

// ---------------------------------------------------------------------------
// OTP proof (ported from meetzo-web/src/lib/otpProof.ts)
// ---------------------------------------------------------------------------

const PROOF_TTL_MS = 5 * 60 * 1000;

function getOtpSecret(): string {
  const secret = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET;
  if (!secret) throw new Error("OTP_SECRET or RAZORPAY_KEY_SECRET must be configured");
  return secret;
}

function sign(email: string, expiresAt: number): string {
  const payload = `otp:${email}:${expiresAt}`;
  return crypto.createHmac("sha256", getOtpSecret()).update(payload).digest("base64url");
}

export function mintOtpProof(email: string): string {
  const expiresAt = Date.now() + PROOF_TTL_MS;
  return `${expiresAt}.${sign(email, expiresAt)}`;
}

export function verifyOtpProof(email: string, proof: unknown): boolean {
  if (typeof proof !== "string" || !proof || proof.length > 512) return false;
  const separator = proof.indexOf(".");
  if (separator <= 0) return false;
  const expiresAtStr = proof.slice(0, separator);
  const signature = proof.slice(separator + 1);
  if (!/^\d{1,15}$/.test(expiresAtStr)) return false;
  const expiresAt = Number(expiresAtStr);
  if (expiresAt < Date.now() || expiresAt > Date.now() + PROOF_TTL_MS + 60_000) return false;
  return safeEqual(sign(email, expiresAt), signature);
}

// ---------------------------------------------------------------------------
// Coupons (ported from meetzo-web/src/lib/coupons.ts)
// ---------------------------------------------------------------------------

export interface Coupon {
  code: string;
  discountPercent: number;
  description: string;
  minAmountPaise?: number;
  applicablePlanTypes?: ("subscription" | "consumable")[];
  expiresAt?: string;
  active: boolean;
}

export const VALID_COUPONS: Record<string, Coupon> = {
  WELCOME2026: {
    code: "WELCOME2026",
    discountPercent: 20,
    description: "20% off on all plans and packs",
    expiresAt: "2026-12-31T23:59:59.000Z",
    active: true,
  },
};

export interface CouponValidationResult {
  valid: boolean;
  code?: string;
  discountPercent?: number;
  description?: string;
  error?: string;
}

export function validateCoupon(
  code: string,
  planType?: "subscription" | "consumable",
  amountPaise?: number,
): CouponValidationResult {
  const normalized = (code || "").trim().toUpperCase();
  if (!normalized) return { valid: false, error: "Please enter a promo code." };

  const coupon = VALID_COUPONS[normalized];
  if (!coupon || !coupon.active) return { valid: false, error: "Invalid or expired promo code." };

  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) {
    return { valid: false, error: "This promo code has expired." };
  }

  if (planType && coupon.applicablePlanTypes && !coupon.applicablePlanTypes.includes(planType)) {
    return { valid: false, error: "This promo code is only valid for subscriptions." };
  }

  if (
    typeof amountPaise === "number" &&
    typeof coupon.minAmountPaise === "number" &&
    amountPaise < coupon.minAmountPaise
  ) {
    return {
      valid: false,
      error: `This promo code requires a minimum purchase of ₹${Math.ceil(coupon.minAmountPaise / 100)}.`,
    };
  }

  return {
    valid: true,
    code: coupon.code,
    discountPercent: coupon.discountPercent,
    description: coupon.description,
  };
}

export function calculateDiscountedAmount(baseAmountPaise: number, discountPercent: number): number {
  if (discountPercent <= 0) return baseAmountPaise;
  const multiplier = Math.max(0, 1 - discountPercent / 100);
  return Math.round(baseAmountPaise * multiplier);
}

// ---------------------------------------------------------------------------
// Plans (ported from meetzo-web/src/lib/plans.ts)
// ---------------------------------------------------------------------------

export interface BillingPlan {
  id: string;
  label: string;
  nameKey: string;
  price: string;
  period: string;
  periodKey: string;
  amount: number;
  type: "subscription" | "consumable";
  features: string[];
  featureKeys: string[];
  popular?: boolean;
  savings?: string;
  savingsKey?: string;
  durationDays?: number;
  consumableCredits?: {
    superLikes?: number;
    boosts?: number;
    compliments?: number;
  };
}

export const SUBSCRIPTION_PLANS: BillingPlan[] = [
  { id: "premium_weekly", label: "Weekly", nameKey: "premium.weekly", price: "₹69", period: "week", periodKey: "premium.period.week", amount: 6900, type: "subscription", features: ["Unlimited likes", "5 super likes/week", "Read receipts", "No ads"], featureKeys: ["premium.feature.unlimitedLikes", "premium.feature.superLikes", "premium.feature.readReceipts", "premium.feature.noAds"], durationDays: 7 },
  { id: "premium_monthly", label: "Monthly", nameKey: "premium.monthly", price: "₹199", period: "month", periodKey: "premium.period.month", amount: 19900, type: "subscription", features: ["Unlimited likes", "5 super likes/week", "Read receipts", "No ads", "1 boost/month"], featureKeys: ["premium.feature.unlimitedLikes", "premium.feature.superLikes", "premium.feature.readReceipts", "premium.feature.noAds", "premium.feature.boost"], popular: true, savings: "28%", savingsKey: "premium.save.28", durationDays: 30 },
  { id: "premium_yearly", label: "Yearly", nameKey: "premium.yearly", price: "₹999", period: "year", periodKey: "premium.period.year", amount: 99900, type: "subscription", features: ["Unlimited likes", "5 super likes/week", "Read receipts", "No ads", "12 boosts/year", "Priority support"], featureKeys: ["premium.feature.unlimitedLikes", "premium.feature.superLikes", "premium.feature.readReceipts", "premium.feature.noAds", "premium.feature.boostYearly", "premium.feature.priority"], savings: "58%", savingsKey: "premium.save.58", durationDays: 365 },
];

export const CONSUMABLE_PACKS: BillingPlan[] = [
  { id: "super_likes_5", label: "5 Super Likes", nameKey: "pack.superLikes5", price: "₹49", period: "pack", periodKey: "pack.period", amount: 4900, type: "consumable", features: ["5 super likes"], featureKeys: ["pack.feature.superLikes5"], consumableCredits: { superLikes: 5 } },
  { id: "super_likes_15", label: "15 Super Likes", nameKey: "pack.superLikes15", price: "₹99", period: "pack", periodKey: "pack.period", amount: 9900, type: "consumable", features: ["15 super likes"], featureKeys: ["pack.feature.superLikes15"], consumableCredits: { superLikes: 15 } },
  { id: "boost_1", label: "1 Boost", nameKey: "pack.boost1", price: "₹29", period: "pack", periodKey: "pack.period", amount: 2900, type: "consumable", features: ["1 profile boost (24h)"], featureKeys: ["pack.feature.boost1"], consumableCredits: { boosts: 1 } },
  { id: "compliments_5", label: "5 Compliments", nameKey: "pack.compliments5", price: "₹39", period: "pack", periodKey: "pack.period", amount: 3900, type: "consumable", features: ["5 compliments"], featureKeys: ["pack.feature.compliments5"], consumableCredits: { compliments: 5 } },
];

export const PLANS_BY_ID: Record<string, BillingPlan> = {};
for (const p of [...SUBSCRIPTION_PLANS, ...CONSUMABLE_PACKS]) PLANS_BY_ID[p.id] = p;

export function isValidPlanId(id: string): boolean {
  return id in PLANS_BY_ID;
}

export function getPlanAmountCents(id: string): number | null {
  return PLANS_BY_ID[id]?.amount ?? null;
}