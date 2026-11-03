import type { UserProfile } from "@/types/profile";

export const PROFILE_LIMITS = {
  FULL_NAME_MAX: 80,
  BIO_MAX: 500,
  PHOTOS_MAX: 6,
  INTERESTS_MAX: 50,
  LANGUAGES_MAX: 20,
  FAVORITES_MAX: 30,
  OCCUPATION_MAX: 100,
  EDUCATION_MAX: 100,
  LOCATION_MAX: 120,
  CITY_MAX: 80,
  URL_MAX: 2048,
  HEIGHT_MIN: 50,
  HEIGHT_MAX: 300,
  AGE_MIN: 18,
  AGE_MAX: 120,
} as const;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function clampString(value: unknown, max: number): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed.length > max) return trimmed.slice(0, max);
  return trimmed;
}

export function sanitizeProfileUpdate(updates: Partial<UserProfile>): Partial<UserProfile> {
  const out: Record<string, unknown> = {};

  if ("fullName" in updates) {
    const v = clampString(updates.fullName, PROFILE_LIMITS.FULL_NAME_MAX);
    if (v !== undefined) out.fullName = v;
  }
  if ("bio" in updates) {
    const v = clampString(updates.bio, PROFILE_LIMITS.BIO_MAX);
    out.bio = v === undefined ? "" : v;
  }
  if ("occupation" in updates) {
    const v = clampString(updates.occupation, PROFILE_LIMITS.OCCUPATION_MAX);
    out.occupation = v === undefined ? "" : v;
  }
  if ("education" in updates) {
    const v = clampString(updates.education, PROFILE_LIMITS.EDUCATION_MAX);
    out.education = v === undefined ? "" : v;
  }
  if ("location" in updates) {
    const v = clampString(updates.location, PROFILE_LIMITS.LOCATION_MAX);
    out.location = v === undefined ? "" : v;
  }
  if ("city" in updates) {
    const v = clampString(updates.city, PROFILE_LIMITS.CITY_MAX);
    out.city = v === undefined ? "" : v;
  }
  if ("height" in updates) {
    const n = updates.height;
    if (n === null) { out.height = null; }
    else if (typeof n === "number" && !Number.isNaN(n) && n >= PROFILE_LIMITS.HEIGHT_MIN && n <= PROFILE_LIMITS.HEIGHT_MAX) {
      out.height = Math.round(n);
    }
  }
  if ("age" in updates) {
    const n = updates.age;
    if (n === null) { out.age = null; }
    else if (typeof n === "number" && !Number.isNaN(n) && n >= PROFILE_LIMITS.AGE_MIN && n <= PROFILE_LIMITS.AGE_MAX) {
      out.age = Math.round(n);
    }
  }
  if ("ageMin" in updates) {
    const n = updates.ageMin;
    if (n === null) { out.ageMin = null; }
    else if (typeof n === "number" && !Number.isNaN(n) && n >= PROFILE_LIMITS.AGE_MIN && n <= PROFILE_LIMITS.AGE_MAX) {
      out.ageMin = Math.round(n);
    }
  }
  if ("ageMax" in updates) {
    const n = updates.ageMax;
    if (n === null) { out.ageMax = null; }
    else if (typeof n === "number" && !Number.isNaN(n) && n >= PROFILE_LIMITS.AGE_MIN && n <= PROFILE_LIMITS.AGE_MAX) {
      out.ageMax = Math.round(n);
    }
  }
  if ("photos" in updates) {
    if (isStringArray(updates.photos)) {
      out.photos = updates.photos.slice(0, PROFILE_LIMITS.PHOTOS_MAX);
    }
  }
  if ("interests" in updates) {
    if (isStringArray(updates.interests)) {
      out.interests = updates.interests.slice(0, PROFILE_LIMITS.INTERESTS_MAX);
    }
  }
  if ("languages" in updates) {
    if (isStringArray(updates.languages)) {
      out.languages = updates.languages.slice(0, PROFILE_LIMITS.LANGUAGES_MAX);
    }
  }
  if ("favorites" in updates) {
    if (isStringArray(updates.favorites)) {
      out.favorites = updates.favorites.slice(0, PROFILE_LIMITS.FAVORITES_MAX);
    }
  }

  for (const key of [
    "gender", "lookingFor", "smoking", "drinking", "exercise", "diet",
    "chronotype", "kids", "politics", "religion", "ethnicity", "zodiac",
    "verified", "planTier", "premiumStatus", "premiumExpiresAt", "boostActive",
    "boostExpiresAt", "moderationStatus", "likesRemaining", "dailyLikesReset",
    "referralCode", "referredBy",
  ] as const) {
    if (key in updates && updates[key] !== undefined) {
      out[key] = updates[key];
    }
  }

  if ("incognito" in updates) {
    if (typeof updates.incognito === "boolean") out.incognito = updates.incognito;
  }
  if ("lastSeenAt" in updates) {
    // Online-status heartbeat — accept any parseable timestamp only.
    const v = updates.lastSeenAt;
    if (typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v))) {
      out.lastSeenAt = v;
    }
  }
  if ("verifiedPhotoUrl" in updates) {
    const v = updates.verifiedPhotoUrl;
    if (v === null) out.verifiedPhotoUrl = null;
    else {
      const s = clampString(v, PROFILE_LIMITS.URL_MAX);
      if (s && /^https:\/\//i.test(s)) out.verifiedPhotoUrl = s;
    }
  }
  if ("pushSubscription" in updates) {
    const s = clampString(updates.pushSubscription, PROFILE_LIMITS.URL_MAX);
    // Must be a JSON push subscription object, not arbitrary text.
    if (s) {
      try {
        const parsed = JSON.parse(s) as { endpoint?: unknown };
        if (typeof parsed.endpoint === "string" && parsed.endpoint.startsWith("https://")) {
          out.pushSubscription = s;
        }
      } catch { /* not valid JSON — drop it */ }
    }
  }

  if ("latitude" in updates) out.latitude = typeof updates.latitude === "number" ? updates.latitude : null;
  if ("longitude" in updates) out.longitude = typeof updates.longitude === "number" ? updates.longitude : null;

  return out as Partial<UserProfile>;
}
