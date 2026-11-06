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

/**
 * Columns that describe a *choice* the member has to make for themselves.
 *
 * The profiles table still carries legacy `DEFAULT` clauses for these
 * (looking_for 'everyone', age_min 18, age_max 60, smoking/drinking
 * 'prefer_not_to_say', exercise 'sometimes', diet 'omnivore', chronotype
 * 'unsure', kids 'not_sure', politics 'not_political', religion/ethnicity
 * 'prefer_not_to_say', zodiac 'aries'). SQLite applies a DEFAULT to every
 * column an INSERT omits, so a brand-new account was born with a personality
 * nobody picked — and the onboarding form showed those values pre-selected,
 * so people just tapped through and the app stored them as real answers.
 *
 * SQLite cannot drop a column default without rebuilding the table, so every
 * account-creation INSERT lists these columns explicitly with NULL. "Not
 * answered yet" stays honest, and the clients can require a genuine pick.
 */
export const PROFILE_UNSET_CHOICE_COLUMNS =
  "looking_for, age_min, age_max, smoking, drinking, exercise, diet, chronotype, kids, politics, religion, ethnicity, zodiac";

/** One NULL per entry in {@link PROFILE_UNSET_CHOICE_COLUMNS}. */
export const PROFILE_UNSET_CHOICE_VALUES =
  "NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL";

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
  // The chat-key backup has its own endpoint, which validates the shape and
  // rate-limits writes. Keeping it out of the generic profile write path means
  // an ordinary profile save can never stuff an arbitrary blob into it.
  "e2ee_key_backup",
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

/**
 * SQLite's `datetime()` writes `YYYY-MM-DD HH:MM:SS` with no timezone marker.
 * `new Date()` reads that form as *local* time, so every expiry written by
 * billing (`datetime(...,'unixepoch')`) was shifted by the server's UTC offset
 * — premium ended early or late depending on where the VM ran. Parse the SQL
 * form explicitly as UTC; ISO strings already declare their zone.
 */
export function parseDbTimestamp(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !value.trim()) return NaN;
  const raw = value.trim();
  const sqlForm = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw);
  if (!sqlForm) return new Date(raw).getTime();
  const iso = raw.replace(" ", "T");
  // Add the missing seconds only when the string ends at HH:MM.
  return new Date(/:\d{2}:\d{2}(?:\.\d+)?$/.test(iso) ? `${iso}Z` : `${iso}:00Z`).getTime();
}

function isPremiumActive(row: { plan_tier?: string | null; premium_status?: string | null; premium_expires_at?: string | null } | null): boolean {
  if (!row) return false;
  if (row.premium_status !== "active" || !row.premium_expires_at) return false;
  const expiresAt = parseDbTimestamp(row.premium_expires_at);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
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
