// Shared VM config: JWT auth, OTP proof, coupon, billing, and internal helpers
// Ported from meetzo-web/src/lib/... internals.

import * as crypto from "node:crypto";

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

export const FREE_MONTHLY_MATCHES = 1;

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

/** Parse a JSON-encoded string array, tolerating null/invalid values. */
export function parseJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map((item) => String(item)) : [];
  } catch {
    return [];
  }
}

/** Parse a JSON-encoded value as a string array, tolerating any input type. */
export function safeJsonArray(value: unknown): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/** Parse a JSON-encoded value as an object, tolerating any input type. */
export function safeJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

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
  "last_seen_at", "locale", "notification_prefs", "icebreaker_question",
  "icebreaker_answer",
]);

const FORBIDDEN_PROFILE_WRITE_COLUMNS = new Set([
  "uid", "email", "created_at", "updated_at", "moderation_status",
  // Retained only for decrypting old chat rows during client-side migration.
  "public_key",
  "plan_tier", "premium_status", "premium_expires_at", "boost_active",
  "boost_expires_at", "likes_remaining", "daily_likes_reset",
  "super_likes_remaining", "super_likes_reset", "compliments_remaining",
  // `referral_code`, `verified` and `verified_photo_url` are writable by the
  // owner too, each under a narrow rule inside handleProfile: a code is minted
  // client-side and stored once, `verified` may only move to "pending" when a
  // selfie is uploaded, and the selfie URL is the owner's own upload. Blocking
  // them outright made the referral system and photo verification dead code —
  // no profile ever got a code, and the admin pending queue was always empty.
  "referred_by", "verified_photo",
  "password_hash", "password_updated_at",
  // Historical chat-key backup data is read-only; never accept writes through
  // the generic profile path.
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

const COUNTRY_NAME_BY_KEY = new Map(
  Array.from(COUNTRY_SET, (country) => [country.normalize("NFKC").trim().toLocaleLowerCase("en-US"), country] as const),
);
const GEOCODER_COUNTRY_ALIASES = new Map([
  ["czechia", "Czech Republic"],
  ["côte d'ivoire", "Ivory Coast"],
  ["côte d’ivoire", "Ivory Coast"],
  ["republic of korea", "South Korea"],
  ["timor-leste", "East Timor"],
  ["türkiye", "Turkey"],
  ["united states of america", "United States"],
  ["holy see", "Vatican City"],
]);

function canonicalCountryName(value: unknown): string {
  if (typeof value !== "string") return "";
  const key = value.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
  return COUNTRY_NAME_BY_KEY.get(key) || GEOCODER_COUNTRY_ALIASES.get(key) || "";
}

/** Return only a validated, canonical country label from a stored location. */
export function countryFromLocation(location: unknown): string {
  const raw = typeof location === "string" ? location.normalize("NFKC").trim() : "";
  if (!raw) return "";
  const tail = raw.includes(",") ? raw.slice(raw.lastIndexOf(",") + 1) : raw;
  return canonicalCountryName(tail);
}

/**
 * Read a city from the separate city/location fields, including legacy rows
 * that stored "City, Country" in location. Country-only and duplicated city
 * values are normalized out before they reach clients.
 */
export function cityFromProfileLocation(cityValue: unknown, locationValue: unknown): string {
  for (const value of [cityValue, locationValue]) {
    if (typeof value !== "string") continue;
    const raw = value.normalize("NFKC").trim();
    if (!raw) continue;

    const parts = raw.split(",").map((part) => part.trim().replace(/\s+/g, " ")).filter(Boolean);
    if (parts.length > 1 && canonicalCountryName(parts[parts.length - 1])) parts.pop();

    const uniqueParts: string[] = [];
    for (const part of parts) {
      const previous = uniqueParts[uniqueParts.length - 1];
      if (!previous || previous.toLocaleLowerCase("en-US") !== part.toLocaleLowerCase("en-US")) {
        uniqueParts.push(part);
      }
    }
    if (uniqueParts.length === 1 && canonicalCountryName(uniqueParts[0])) continue;
    if (uniqueParts.length) return uniqueParts.join(", ");
  }
  return "";
}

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
// Coupons
//
// The catalogue lives in the database: the admin console creates, changes,
// pauses and deletes coupons, and the billing path reads that table. There
// used to be a second, hard-coded copy of the same catalogue here as well as
// one in shared/coupons.ts, and nothing imported this one - it could only
// ever drift. The one catalogue that still exists is a fallback for the case
// the database cannot answer at all: the admin_coupons table is missing,
// because the migration has not run.
//
// Only the amount arithmetic lives here, because it is pure and both the
// server and the client need it.
// ---------------------------------------------------------------------------

export function calculateDiscountedAmount(baseAmountPaise: number, discountPercent: number): number {
  if (discountPercent <= 0) return baseAmountPaise;
  const multiplier = Math.max(0, 1 - discountPercent / 100);
  return Math.round(baseAmountPaise * multiplier);
}
