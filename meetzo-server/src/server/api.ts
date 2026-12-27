import { ACCOUNT_RETENTION_DAYS, SELF_REACTIVATION_DAYS } from "./accountDeletionTimeline.js";
import { parseStoryVideoEdits, renderStoryVideo, StoryRendererBusy } from "./storyVideo.js";
import { bodyLimit } from "hono/body-limit";
import { Context } from "hono";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { getDB, getPhotos, json, err, corsHeaders, checkRateLimit, requireInternal, clientIp, type D1DatabaseAdapter } from "./env.js";
import { getAdminRole, configuredOwnerUids } from "./adminAccess.js";
import { handleAccountExport } from "./accountExport.js";
import { recordAccountActivity } from "./activityLog.js";
import { discoveryPreferenceFilters } from "./discoveryPreferences.js";
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";
import { deleteAccountMedia } from "./accountMedia.js";
import { isAccountErasureHeld } from "./legalHoldAccess.js";
import { isLegacyVerificationOnly, isProfilePhotoReferenced, ownedProfilePhotoKey, profilePhotoCleanupJob } from "./profileMediaCleanup.js";
import { isCanonicalStorageKey, isPrivateStorageNamespace } from "../shared/storageKeys.js";
import { loadPublicPromptAnswers } from "./profilePromptAnswers.js";
import { config } from "../config.js";
import { nowIso, monthStartIso, parseDbTimestamp, PROFILE_COLUMNS, FORBIDDEN_PROFILE_WRITE_COLUMNS, COUNTRY_SET, countryFromLocation, cityFromProfileLocation, isPremiumActive, FREE_DAILY_LIKES, FREE_MONTHLY_MATCHES, PREMIUM_WEEKLY_SUPER_LIKES, DAILY_RESET_MS, WEEKLY_RESET_MS, verifyOtpProof } from "../shared/common.js";
import { handleE2eeKeyBackup } from "./e2eeBackup.js";
import {
  handleReferralApply as referralApply,
  handleReferralStats as referralStats,
  handleReferralProgram,
  handleReferralTrialAck,
  maybeQualifyReferralsForUser,
  decideReferral,
  retainFraudSignalsOnDelete,
  sendWelcomeTrialNotification,
} from "./referral.js";
import { rankCandidates, dataFloorAlpha, boostIsActive, type RankedCandidate, type ViewerProfile } from "./matchRank.js";
import { loadProfileStats, type ProfileStats } from "./stats.js";
import { recordEmailBroadcast } from "./observe.js";
import { revokeLiveSessions } from "./chat.js";
import { dispatchOrQueuePushNotification, dispatchPush } from "./pushDispatch.js";
import { registerOwnedPushDevice, registerLegacyPushToken } from "./pushDeviceOwnership.js";
import { recordGamificationActivity } from "./gamification.js";
import { createNotification } from "./notifications.js";
import { emitWebhookEvent } from "./webhookDeliveries.js";
import {
  ADMIN_ROLES,
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_DEFINITIONS,
  ensureDefaultTemplates,
  getAllSettings,
  getSettingsSection,
  hasPermission,
  isPermissionKey,
  isSettingsKey,
  listCoupons,
  recordAudit,
  resolvePermissions,
  sanitizeBrandingSettings,
  sanitizeBusinessSettings,
  sanitizeConsoleDefaults,
  saveSettingsSection,
  type AdminCoupon,
  type AdminRole,
  type BrandingSettings,
  type BusinessSettings,
  type ConsoleDefaults,
  type EmailTemplate,
  type PermissionKey,
} from "./adminEcosystem.js";
import { PLANS_BY_ID } from "../shared/billingPlans.js";
import { sendTransactionalEmail } from "./mailer.js";
import { recordSpotlightImpressions, recordSpotlightTap } from "./relationshipDepth.js";
import { createMatchWithinMonthlyLimit } from "./matchQuota.js";
import {
  createRazorpayRefund,
  fetchLiveRefundedTotal,
  recordPayment,
  revokePlanEntitlements,
  claimEntitlementRevocation,
  releaseEntitlementRevocation,
  type RevocationDetails,
} from "./billing.js";

// Type helper for Hono context with our env
type AppContext = Context<{
  Variables: {
    user?: { uid: string; email?: string };
  };
}>;

// ---------------------------------------------------------------------------
// Auth helpers
// ---------------------------------------------------------------------------

function getAuthUser(c: AppContext): { uid: string; email?: string } | null {
  // Set by requireUser middleware
  return c.get("user") || null;
}

function apiTimestamp(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const parsed = parseDbTimestamp(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/**
 * Shared abuse guard for write endpoints that had no limit at all. Returns a
 * ready-to-send 429 when the bucket is full, or null to continue. Limits are
 * kept generous for real users and tight where the cost of junk rows is high.
 */
/**
 * Like notifications are delivered inline when possible and durably queued
 * after a provider outage. Push failure never rolls back the recorded swipe.
 */
function notifyLikePush(targetUid: string, fromUid: string, isSuperLike: boolean): void {
  void dispatchOrQueuePushNotification({ toUid: targetUid, fromUid, kind: isSuperLike ? "superlike" : "like" }).catch((error) => {
    const code = error instanceof Error ? error.name : "unknown";
    console.warn("[like_push_unavailable]", { uid: targetUid, code });
  });
  // The push is transient; the inbox row is what survives a dismissed banner.
  // Push is disabled here because the call above already owns delivery.
  void (async () => {
    const actor = await getDB().prepare("SELECT full_name FROM profiles WHERE uid=?").bind(fromUid)
      .first<{ full_name: string | null }>();
    const name = actor?.full_name?.trim() || "Someone";
    await createNotification({
      uid: targetUid,
      category: "social",
      kind: isSuperLike ? "super_like" : "like",
      title: isSuperLike ? `${name} sent you a Super Like` : `${name} liked you`,
      body: isSuperLike ? "A Super Like puts you at the top of their deck." : "Like them back to start a conversation.",
      url: "/activity",
      actorUid: fromUid,
      entityType: "like",
      entityId: fromUid,
      dedupeKey: `like:${fromUid}:${targetUid}`,
      push: false,
    });
  })().catch(() => {});
}

/**
 * Send at most one incoming-like email per recipient per UTC calendar day.
 * The unique database claim is taken before contacting the provider so
 * concurrent likes and retries cannot produce duplicate messages. A mail
 * provider outage never rolls back a like or delays the API response.
 */
async function notifyDailyMatchRequestEmail(db: ReturnType<typeof getDB>, recipientUid: string): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;
  try {
    const recipient = await db.prepare("SELECT email FROM profiles WHERE uid = ?")
      .bind(recipientUid).first<{ email: string | null }>();
    const email = recipient?.email?.trim();
    if (!email || !email.includes("@")) return;

    const now = nowIso();
    const utcDay = now.slice(0, 10);
    const claim = await db.prepare(
      `INSERT OR IGNORE INTO match_request_email_daily (recipient_uid, utc_day, claimed_at)
       VALUES (?, ?, ?)`
    ).bind(recipientUid, utcDay, now).run();
    if (Number(claim?.meta?.changes ?? 0) === 0) return;

    // Keep only a short audit window; the composite primary key still enforces
    // today's at-most-once rule under parallel requests.
    await db.prepare("DELETE FROM match_request_email_daily WHERE utc_day < date('now', '-90 days')").run().catch(() => {});
    const sent = await sendTransactionalEmail({
      to: email,
      subject: "You received a Meetzo match request",
      heading: "A new match request is waiting",
      paragraphs: [
        "Someone sent you a match request on Meetzo. Open the app to review it.",
        "To keep your inbox calm, Meetzo sends at most one match-request email per day.",
      ],
    });
    if (!sent) console.warn("[mailer] daily match request email was not accepted by the provider");
  } catch (error) {
    console.warn("[mailer] daily match request email failed:", error instanceof Error ? error.message : error);
  }
}

async function enforceLimit(
  scope: string,
  identity: string,
  max: number,
  windowMs: number,
  origin: string | null,
  message = "Too many requests. Please slow down.",
): Promise<Response | null> {
  const rl = await checkRateLimit(getDB(), `${scope}:${identity}`, max, windowMs, false);
  if (rl.allowed) return null;
  return err(message, 429, origin);
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

const PROFILE_JSON_FIELDS = ["interests", "photos", "languages", "favorites"] as const;

/**
 * Google sign-in hands us the account avatar at 96 px (`=s96-c`), the size the
 * SDK asks for in the ID token. Rendering that on a full-height deck card looks
 * like a failed load. The same URL serves any size, so ask for a deck-sized
 * square instead of storing/displaying the thumbnail.
 */
function upgradeGoogleAvatar(url: string): string {
  if (!/^https:\/\/lh\d\.googleusercontent\.com\//i.test(url)) return url;
  return url.replace(/=s\d+(-c)?/i, "=s512-c");
}

/** Ceiling for chat attachments (photo, voice note, short clip). */
const MAX_CHAT_UPLOAD_BYTES = 10_000_000;

/**
 * Parsed `?limit=` / `?offset=` for a listing route.
 *
 * `parseInt("abc")` is NaN, `Math.min/Math.max` propagate NaN, and a NaN bound
 * reaches `LIMIT ?` — better-sqlite3 then throws "datatype mismatch", so a typo
 * in a URL or a crawler probing `?limit=abc` answered a 500 instead of the list.
 */
function pageParams(url: URL, defaultLimit: number, maxLimit: number): { limit: number; offset: number } {
  // Number(null) is 0, so converting before checking for a missing parameter
  // silently overrode every default with a limit of one. An empty value ("")
  // has the same problem — treat both as "not supplied".
  const numericParam = (value: string | null, fallback: number): number => {
    if (value === null || value.trim() === "") return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
  };
  const limit = Math.min(Math.max(numericParam(url.searchParams.get("limit"), defaultLimit), 1), maxLimit);
  const offset = Math.max(numericParam(url.searchParams.get("offset"), 0), 0);
  return { limit, offset };
}

/**
 * Ask the chat process to drop a thread: the `messages` rows and its live
 * in-memory conversation buffer.
 *
 * Unmatch and block removed `matches`/`match_participants` but left the message
 * rows behind. Match ids are deterministic (`uidA_uidB`), so unmatching,
 * re-matching and reopening the thread brought the old conversation back — and
 * the still-connected sockets kept serving it from their cache.
 */
async function purgeChatThreads(matchIds: string[]): Promise<void> {
  const ids = matchIds.filter(Boolean);
  if (ids.length === 0) return;
  try {
    await fetch(`${config.internalApiUrl}/internal/purge`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({ matchIds: ids }),
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    /* the chat process purges on its own; a failed call must not fail the unmatch */
  }
}

/**
 * Maps a raw D1/SQLite profile row to the client's `UserProfile` shape.
 * Sensitive contact/credential columns are only exposed to the owner (or a
 * console admin) — other users get the public profile only, so an unauthenticated
 * share link can never leak email, push tokens, Telegram link or moderation state.
 */
export function mapProfileRow(row: Record<string, any>, isOwnerOrAdmin: boolean) {
  const locationVisibility = row.privacy_location_visibility;
  const profileCountry = locationVisibility === "hidden" ? "" : countryFromLocation(row.location);
  let notificationPrefs: Record<string, unknown> | null = null;
  if (isOwnerOrAdmin && row.notification_prefs) {
    try {
      notificationPrefs = JSON.parse(row.notification_prefs);
    } catch {
      notificationPrefs = null;
    }
  }
  const base: Record<string, any> = {
    uid: row.uid,
    fullName: row.full_name ?? "",
    age: row.age ?? null,
    gender: row.gender ?? null,
    lookingFor: row.looking_for ?? null,
    ageMin: row.age_min ?? null,
    ageMax: row.age_max ?? null,
    bio: row.bio ?? "",
    // `location` is the country field used by onboarding and the profile
    // editor. Returning `row.city` here made the country selector reopen with
    // the member's city selected, then silently rejected that city on save.
    location: profileCountry,
    city: locationVisibility === "city" || !locationVisibility ? cityFromProfileLocation(row.city, row.location) : "",
    // Country is location data too; do not return it when the member hides
    // their location. Approximate visibility intentionally exposes country only.
    country: profileCountry,
    // Exact coordinates are used in the ranker for distance calculation, but
    // they are never returned in another member's profile payload.
    latitude: isOwnerOrAdmin ? row.latitude ?? null : null,
    longitude: isOwnerOrAdmin ? row.longitude ?? null : null,
    height: row.height ?? null,
    occupation: row.occupation ?? "",
    education: row.education ?? "",
    verified: row.verified ?? "unverified",
    // The verification selfie is private evidence, not a profile photo. It was
    // emitted on every public profile and every discover row, so any signed-in
    // (or anonymous share-link) caller could download another member's selfie
    // from `/photos/<key>`. Owner and console admin only.
    verifiedPhotoUrl: isOwnerOrAdmin && typeof row.verified_photo_url === "string"
      ? row.verified_photo_url.startsWith("verification-selfies/") || ownedProfilePhotoKey(row.verified_photo_url, String(row.uid))
        ? `/api/profile/verification-photo?uid=${encodeURIComponent(String(row.uid))}` : row.verified_photo_url
      : null,
    incognito: isOwnerOrAdmin ? Boolean(row.incognito) : false,
    incognitoRaw: row.incognito,
    referralCode: isOwnerOrAdmin ? row.referral_code ?? null : null,
    referredBy: isOwnerOrAdmin ? row.referred_by ?? null : null,
    // Lifestyle answers come back exactly as stored. Substituting
    // "prefer_not_to_say"/"omnivore"/"aries" here made an unanswered question
    // look like an answer the member had given, which then round-tripped back
    // into the profile editor as a pre-selected option. `null` means "never
    // asked or never answered", and the clients show an empty choice for it.
    smoking: row.smoking ?? null,
    drinking: row.drinking ?? null,
    exercise: row.exercise ?? null,
    diet: row.diet ?? null,
    chronotype: row.chronotype ?? null,
    kids: row.kids ?? null,
    politics: row.politics ?? null,
    religion: row.religion ?? null,
    ethnicity: row.ethnicity ?? null,
    zodiac: row.zodiac ?? null,
    verifiedPhoto: Boolean(row.verified_photo),
    voiceIntroUrl: row.voice_intro_url ?? null,
    voiceIntroMime: row.voice_intro_mime ?? null,
    planTier: row.plan_tier ?? "free",
    premiumStatus: row.premium_status ?? "inactive",
    premiumExpiresAt: isOwnerOrAdmin ? apiTimestamp(row.premium_expires_at) : null,
    boostActive: isOwnerOrAdmin ? boostIsActive(row) : false,
    boostExpiresAt: isOwnerOrAdmin ? apiTimestamp(row.boost_expires_at) : null,
    moderationStatus: isOwnerOrAdmin ? (row.moderation_status ?? "clear") : "clear",
    likesRemaining: isOwnerOrAdmin ? (row.likes_remaining ?? FREE_DAILY_LIKES) : null,
    dailyLikesReset: isOwnerOrAdmin ? row.daily_likes_reset ?? null : null,
    superLikesRemaining: isOwnerOrAdmin ? (row.super_likes_remaining ?? (isPremiumActive(row) ? PREMIUM_WEEKLY_SUPER_LIKES : 0)) : null,
    superLikesReset: isOwnerOrAdmin ? row.super_likes_reset ?? null : null,
    complimentsRemaining: isOwnerOrAdmin ? (row.compliments_remaining ?? 0) : null,
    distanceKm: null,
    lastSeenAt: row.last_seen_at ?? null,
    locale: isOwnerOrAdmin ? row.locale ?? null : null,
    notificationPrefs,
    icebreakerQuestion: row.icebreaker_question ?? null,
    icebreakerAnswer: row.icebreaker_answer ?? null,
    // Derived field, not a column: the published prompt answers for this
    // profile, loaded by the caller through `loadPublicPromptAnswers` and folded
    // onto the row before it reaches the mapper. It is read-only by contract —
    // answers are written through PUT /api/profile/prompts, never through the
    // profile save route — which the type-contract audit documents as
    // server-owned.
    promptAnswers: Array.isArray(row.promptAnswers) ? row.promptAnswers : [],
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };

  for (const field of PROFILE_JSON_FIELDS) base[field] = parseJsonArray(row[field]);
  base.photos = ((base.photos as string[]) || []).map(upgradeGoogleAvatar);
  for (const field of ["email", "fcmToken", "pushSubscription", "telegramId", "telegramUsername", "telegramVisible", "deletionRequestedAt", "deletionScheduledAt"] as const) {
    if (isOwnerOrAdmin) base[field] = row[field.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`)] ?? null;
  }
  if (isOwnerOrAdmin) base.telegramVisible = Boolean(row.telegram_visible ?? 1);
  // The client expects snake_case column names for raw writes to be normalized;
  // `incognitoRaw` is stripped below once the visibility gate has run.
  delete base.incognitoRaw;
  return base;
}

// ---------------------------------------------------------------------------
// Consumable quota resets (likes / Super Likes)
// ---------------------------------------------------------------------------

interface QuotaRow {
  plan_tier: string | null;
  premium_status: string | null;
  premium_expires_at: string | null;
  likes_remaining: number | null;
  super_likes_remaining: number | null;
  daily_likes_reset: string | null;
  super_likes_reset: string | null;
}

/**
 * Brings one profile's consumable quotas up to date, once per window.
 *
 * The two inline blocks this replaces were both wrong in the user's favour and
 * in the paying user's disfavour:
 *   * the free-tier branch refilled Super Likes on EVERY profile read, with no
 *     seven-day window at all, so a free account effectively had unlimited
 *     Super Likes — while the deck and the plan copy say Super Likes are paid;
 *   * every reset required an existing timestamp, so a profile whose
 *     `daily_likes_reset` was still NULL (any account that had never burned a
 *     day of likes) could never refill, and Premium — whose top-up lived inside
 *     the `!premium` branch — never received the 5 weekly Super Likes it buys.
 */
async function ensureQuotaResets(db: ReturnType<typeof getDB>, uid: string): Promise<void> {
  const row = await db.prepare(
    `SELECT plan_tier, premium_status, premium_expires_at, likes_remaining,
            super_likes_remaining, daily_likes_reset, super_likes_reset
     FROM profiles WHERE uid = ?`
  ).bind(uid).first<QuotaRow>();
  if (!row) return;

  const now = Date.now();
  // A missing timestamp means "never reset", so the first read grants the
  // allowance instead of locking the account out of it forever.
  const due = (stamp: string | null, windowMs: number): boolean => {
    if (!stamp) return true;
    const at = parseDbTimestamp(stamp);
    return !Number.isFinite(at) || now - at >= windowMs;
  };

  if (isPremiumActive(row)) {
    if (due(row.super_likes_reset, WEEKLY_RESET_MS)) {
      // MAX keeps Super Likes bought in a top-up pack on top of the allowance.
      await db.prepare(
        `UPDATE profiles
            SET super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?),
                super_likes_reset = ?
          WHERE uid = ?`
      ).bind(PREMIUM_WEEKLY_SUPER_LIKES, nowIso(), uid).run();
    }
    return;
  }

  // Revoke Premium's unlimited-like sentinel as soon as its entitlement ends.
  // Waiting for the next daily reset left an expired trial with free unlimited
  // likes for the remainder of the current quota window.
  const expiredUnlimitedLikes = Number(row.likes_remaining ?? 0) >= 99999;
  if (due(row.daily_likes_reset, DAILY_RESET_MS) || expiredUnlimitedLikes) {
    // Refill to the free floor without confiscating paid extras: referral
    // bonuses and pack credits sit in the same balance, and the old plain
    // assignment wiped them every morning. The 99999 marker is Premium's
    // "unlimited" sentinel — if Premium has lapsed, reset it to the free
    // allowance instead of leaving an unlimited free tier behind.
    await db.prepare(
      `UPDATE profiles
          SET likes_remaining = CASE
                WHEN COALESCE(likes_remaining, 0) >= 99999 THEN ?
                WHEN COALESCE(likes_remaining, 0) < ? THEN ?
                ELSE likes_remaining
              END,
              daily_likes_reset = ?
        WHERE uid = ?`
    ).bind(FREE_DAILY_LIKES, FREE_DAILY_LIKES, FREE_DAILY_LIKES, nowIso(), uid).run();
  }

  // Free accounts are never topped up for Super Likes; packs are the only
  // source, and fulfilment already credits them directly.
}

// ---------------------------------------------------------------------------
// /api/profile (GET, POST)
// ---------------------------------------------------------------------------
export async function handleProfile(c: AppContext): Promise<Response> {
  const method = c.req.method;
  const url = new URL(c.req.url);
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "GET") {
    const targetUid = url.searchParams.get("uid");
    const auth = getAuthUser(c);

    if (!auth) {
      if (!targetUid) return err("Unauthorized", 401, origin);
      // Reachable without a session on purpose: this is what a shared profile
      // link looks like before anybody signs in. Two things keep it honest — the
      // query only returns a clear, non-incognito row, and the answer goes
      // through the public shape, so no credential, quota, plan or contact column
      // can leave the process. There is no uid to count against, so the ceiling
      // is per network rather than per member.
      const limited = await enforceLimit(
        "public-profile",
        clientIp(c),
        60,
        3_600_000,
        origin,
        "Too many profiles viewed from this network. Please try again later."
      );
      if (limited) return limited;
      const row = await db.prepare(
        "SELECT * FROM profiles WHERE uid = ? AND incognito = 0 AND moderation_status = 'clear'"
      ).bind(targetUid).first();
      if (!row) return err("Profile not found", 404, origin);
      const visibility = await db.prepare("SELECT location_visibility FROM user_privacy_preferences WHERE uid = ?")
        .bind(targetUid).first<{ location_visibility: string }>();
      row.privacy_location_visibility = visibility?.location_visibility || "city";
      const shape = mapProfileRow(row, false);
      // mapProfileRow answers "what another member may see", which is wider
      // than what a stranger on a share link may see. The public view renders
      // none of these, and every one of them is a reason not to hand a profile
      // to an anonymous reader: raw coordinates (not the coarse city), presence
      // (last seen), and the account timeline.
      for (const field of [
        "latitude", "longitude", "lastSeenAt", "createdAt", "updatedAt",
      ]) delete shape[field];
      const promptAnswers = (await loadPublicPromptAnswers([targetUid])).get(targetUid) || [];
      // Folded onto the row so the mapper emits it; the spread below is kept
      // for compatibility with callers that read `promptAnswers` directly.
      (row as Record<string, unknown>).promptAnswers = promptAnswers;
      const mapped = mapProfileRow(row, false);
      for (const field of [
        "latitude", "longitude", "lastSeenAt", "createdAt", "updatedAt",
      ]) delete mapped[field];
      return json({ ...mapped, promptAnswers }, 200, origin);
    }

    // Refill daily likes (free) / weekly Super Likes (Premium) once per window.
    await ensureQuotaResets(db, auth.uid);

    const effectiveUid = targetUid || auth.uid;
    const isOwner = effectiveUid === auth.uid;
    const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(effectiveUid).first();

    if (!row) return err("Profile not found", 404, origin);
    if (!isOwner) {
      const visibility = await db.prepare("SELECT location_visibility FROM user_privacy_preferences WHERE uid = ?")
        .bind(effectiveUid).first<{ location_visibility: string }>();
      (row as Record<string, unknown>).privacy_location_visibility = visibility?.location_visibility || "city";
    }
    if (!isOwner) {
      // A suspended account's profile is not viewable by other users even when
      // they know the uid. The owner still receives their own row so the
      // moderation banner and appeal flow keep working.
      if (row.incognito || row.moderation_status === "banned") return err("Profile not found", 404, origin);
      const blocked = await db.prepare(`
        SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
      `).bind(auth.uid, effectiveUid, effectiveUid, auth.uid).first();
      if (blocked) return err("Profile not found", 404, origin);
    }
    const promptAnswers = (await loadPublicPromptAnswers([effectiveUid])).get(effectiveUid) || [];
    (row as Record<string, unknown>).promptAnswers = promptAnswers;
    return json({ ...mapProfileRow(row, isOwner), promptAnswers }, 200, origin);
  }

  if (method === "POST") {
    const auth = getAuthUser(c);
    if (!auth) return err("Unauthorized", 401, origin);

    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return err("Invalid request body", 400, origin);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return err("Invalid request body", 400, origin);
    }

    // Presence heartbeats (last seen, locale, push token) are not profile
    // edits. They used to share the 10/hour write quota, so every client
    // started receiving 429 after five minutes online. Give volatile writes
    // their own generous bucket and leave real edits rate-limited.
    const VOLATILE_PROFILE_FIELDS = new Set([
      "last_seen_at",
      "locale",
      "fcm_token",
      "push_subscription",
    ]);
    const bodyKeys = Object.keys(body).map((k) => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`));
    const isPresenceOnly = bodyKeys.length > 0 && bodyKeys.every((k) => VOLATILE_PROFILE_FIELDS.has(k));

    const rl = isPresenceOnly
      ? await checkRateLimit(db, `profile-presence:${auth.uid}`, 600, 3600_000)
      : await checkRateLimit(db, `profile-write:${auth.uid}`, 60, 3600_000);
    if (!rl.allowed) return err("Too many profile updates", 429, origin);

    const existingCodeRow = await db.prepare(
      "SELECT referral_code, plan_tier, premium_status, premium_expires_at, age_min, age_max, photos, verified_photo_url FROM profiles WHERE uid = ?"
    ).bind(auth.uid).first<{
      referral_code: string | null;
      plan_tier: string | null;
      premium_status: string | null;
      premium_expires_at: string | null;
      age_min: number | null;
      age_max: number | null;
      photos: string | null;
      verified_photo_url: string | null;
    }>();

    const submitted = new Map(
      Object.entries(body).map(([key, value]) => [key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`), value]),
    );
    for (const field of ["age", "age_min", "age_max"] as const) {
      const value = submitted.get(field);
      if (value === undefined || value === null) continue;
      if (typeof value !== "number" || !Number.isInteger(value) || value < 18 || value > 60) {
        const label = field === "age" ? "Age" : "Age preferences";
        return err(`${label} must be an integer between 18 and 60`, 400, origin);
      }
    }
    const nextAgeMin = submitted.get("age_min") ?? existingCodeRow?.age_min ?? null;
    const nextAgeMax = submitted.get("age_max") ?? existingCodeRow?.age_max ?? null;
    if (typeof nextAgeMin === "number" && typeof nextAgeMax === "number" && nextAgeMin > nextAgeMax) {
      return err("Minimum age cannot be greater than maximum age", 400, origin);
    }

    const setupAlreadyComplete = await isProfileSetupComplete(auth.uid);
    const updates: string[] = [];
    const params: unknown[] = [];

    for (const [k, v] of Object.entries(body)) {
      const sk = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
      if (v === undefined) continue;

      if (v === null) {
        if (sk === "push_subscription" || sk === "fcm_token") {
          updates.push(`${sk} = NULL`);
        }
        continue;
      }

      if (sk === "last_seen_at") {
        updates.push(`${sk} = ?`);
        params.push(nowIso());
        continue;
      }

      // Incognito (invisible browsing) is a Premium entitlement. The clients
      // hide the control for free accounts, but a direct POST could still set
      // it and vanish from every deck without paying. Coerce to 0/1 as well:
      // the string "false" is truthy.
      if (sk === "incognito") {
        if (!setupAlreadyComplete || !isPremiumActive(existingCodeRow)) continue;
        updates.push("incognito = ?");
        params.push(v === true || v === 1 || v === "1" || v === "true" ? 1 : 0);
        continue;
      }

      if (!PROFILE_COLUMNS.has(sk) || FORBIDDEN_PROFILE_WRITE_COLUMNS.has(sk)) continue;

      // The client sends these as JS arrays/objects. better-sqlite3 only binds
      // primitives, so binding them raw threw and every profile save that
      // touched photos/interests/languages/notification prefs failed with 500.
      if (sk === "interests" || sk === "photos" || sk === "languages" || sk === "favorites") {
        if (!Array.isArray(v)) continue;
        const values = v.filter((item): item is string => typeof item === "string" && item.length > 0 && item.length < 2000).slice(0, 30);
        updates.push(`${sk} = ?`);
        params.push(JSON.stringify(values));
        continue;
      }

      if (sk === "notification_prefs") {
        if (typeof v !== "object" || v === null || Array.isArray(v)) continue;
        const prefs: Record<string, unknown> = {};
        const entries = Object.entries(v as Record<string, unknown>);
        if (entries.length > 30) return c.json({ error: "Invalid notification preferences" }, 400, corsHeaders(origin));
        for (const [key, value] of entries) {
          if (key !== "quietHours") {
            if (/^[a-z][a-zA-Z0-9_]{0,39}$/.test(key) && typeof value === "boolean") prefs[key] = value;
            continue;
          }
          if (!value || typeof value !== "object" || Array.isArray(value)) {
            return c.json({ error: "Invalid quiet hours" }, 400, corsHeaders(origin));
          }
          const quiet = value as Record<string, unknown>;
          const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
          const timeZone = typeof quiet.timeZone === "string" ? quiet.timeZone.trim() : "";
          if (typeof quiet.enabled !== "boolean" || typeof quiet.start !== "string" || !timePattern.test(quiet.start) ||
            typeof quiet.end !== "string" || !timePattern.test(quiet.end) ||
            (quiet.enabled && quiet.start === quiet.end) || !timeZone || timeZone.length > 64) {
            return c.json({ error: "Invalid quiet hours" }, 400, corsHeaders(origin));
          }
          try {
            new Intl.DateTimeFormat("en-US", { timeZone }).format(new Date());
          } catch {
            return c.json({ error: "Invalid quiet-hours time zone" }, 400, corsHeaders(origin));
          }
          prefs.quietHours = { enabled: quiet.enabled, start: quiet.start, end: quiet.end, timeZone };
        }
        updates.push(`${sk} = ?`);
        params.push(JSON.stringify(prefs));
        continue;
      }

      if (sk === "location") {
        if (typeof v !== "string") continue;
        const value = v.trim().slice(0, 120);
        // The canonical DB contract stores country in `location` and city in
        // `city`. Older clients may send "City, Country"; accept that legacy
        // shape but persist only its validated country so it cannot pollute
        // filters or reopen the editor with a city selected as a country.
        const country = countryFromLocation(value);
        if (!country) continue;
        updates.push(`${sk} = ?`);
        params.push(country);
        continue;
      }

      // Verification state is admin-owned. The owner may only push their own
      // account into the review queue after uploading a selfie — granting or
      // clearing the badge has to stay with /api/admin moderation, otherwise
      // anyone could self-verify by POSTing `verified: "verified"`.
      if (sk === "verified") {
        if (!setupAlreadyComplete || v !== "pending") continue;
        updates.push(`${sk} = ?`);
        params.push("pending");
        continue;
      }

      if (sk === "verified_photo_url") {
        // Verification evidence is submitted through the authenticated upload route.
        continue;
      }
      if (sk === "push_subscription") {
        if (typeof v !== "string" || v.length > 4000) continue;
        let subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
        try {
          const s = JSON.parse(v);
          if (typeof s?.endpoint !== "string" || !isAllowedWebPushEndpoint(s.endpoint) ||
            typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") continue;
          subscription = s;
        } catch { continue; }
        await registerLegacyPushToken(auth.uid, "web", JSON.stringify(subscription), subscription.endpoint);
        continue;
      }

      if (sk === "fcm_token") {
        if (typeof v !== "string" || v.length < 20 || v.length > 4096 || /\s/.test(v)) continue;
        await registerLegacyPushToken(auth.uid, "fcm", v, v);
        continue;
      }

      if (sk === "referral_code") {
        if (existingCodeRow?.referral_code) continue;
        if (typeof v !== "string" || !/^[A-Z0-9]{4,16}$/.test(v.trim().toUpperCase())) continue;
        const code = v.trim().toUpperCase();
        // A code identifies exactly one inviter. Without this check a member
        // could claim someone else's code before they minted it, splitting the
        // referral between two rows that the apply lookup can only pick one of.
        const codeTaken = await db.prepare(
          "SELECT uid FROM profiles WHERE referral_code = ? AND uid != ? LIMIT 1"
        ).bind(code, auth.uid).first();
        if (codeTaken) continue;
        updates.push(`${sk} = ?`);
        params.push(code);
        continue;
      }

      updates.push(`${sk} = ?`);
      params.push(v);
    }

    updates.push("updated_at = ?");
    params.push(nowIso());
    params.push(auth.uid);

    const changedFields = [...new Set(updates
      .map((statement) => statement.split(" = ")[0])
      .filter((field) => field !== "updated_at" && !VOLATILE_PROFILE_FIELDS.has(field)))];
    if (updates.length > 1) {
      const mediaChanged = updates.some((item) => item.startsWith("photos =") || item.startsWith("verified_photo_url ="));
      const oldMedia = mediaChanged && existingCodeRow ? [
        ...parseJsonArray(existingCodeRow.photos), existingCodeRow.verified_photo_url,
      ] : [];
      const nextPhotos = updates.some((item) => item.startsWith("photos ="))
        ? submitted.get("photos") : parseJsonArray(existingCodeRow?.photos ?? null);
      const nextVerified = updates.some((item) => item.startsWith("verified_photo_url ="))
        ? submitted.get("verified_photo_url") : existingCodeRow?.verified_photo_url;
      const retained = new Set([...(Array.isArray(nextPhotos) ? nextPhotos : []), nextVerified]
        .map((value) => ownedProfilePhotoKey(value, auth.uid)).filter((key): key is string => !!key));
      const keys = [...new Set(oldMedia.map((value) => ownedProfilePhotoKey(value, auth.uid))
        .filter((key): key is string => !!key && !retained.has(key)))];
      const stamp = nowIso();
      await db.batch([
        db.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params),
        ...keys.map((key) => profilePhotoCleanupJob(key, stamp)),
      ]);
    }

    const saved = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first();
    if (saved && changedFields.length) {
      await recordAccountActivity(auth.uid, "profile_update")
        .catch((error) => console.warn("Account activity could not be recorded:", error instanceof Error ? error.name : "unknown"));
      await emitWebhookEvent("profile.updated", {
        uid: auth.uid,
        fields: changedFields,
        updatedAt: String(saved.updated_at || nowIso()),
      }, [auth.uid], `profile.updated:${auth.uid}:${String(saved.updated_at || "")}:${changedFields.join(",")}`)
        .catch((error) => console.warn("profile webhook could not be queued:", error instanceof Error ? error.name : "unknown"));
    }
    // Finishing the profile is the invitee's half of a referral. Re-run the
    // rules here so a pending invite moves to qualified (and may unlock the
    // referrer's month) without waiting for either side to reopen the card.
    if (bodyKeys.some((k) => ["full_name", "age", "gender", "photos"].includes(k))) {
      await maybeQualifyReferralsForUser(db, auth.uid);
      if (await isProfileSetupComplete(auth.uid)) {
        void sendWelcomeTrialNotification(auth.uid);
      }
    }
    return saved ? json(mapProfileRow(saved, true), 200, origin) : err("Could not save profile", 500, origin);
  }

  return c.json({ error: "Method not allowed" }, 405);
}

/** Register or remove the current installation's push target. The raw token
 * never leaves the authenticated request/DB boundary and is never returned. */
export async function handlePushDevices(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const db = getDB();
  const limited = await enforceLimit("push-device", auth.uid, 30, 60 * 60_000, origin);
  if (limited) return limited;

  if (c.req.method === "GET") {
    const rows = await db.prepare(
      "SELECT id,kind,platform,created_at,updated_at,last_seen_at FROM push_devices WHERE uid=? ORDER BY last_seen_at DESC LIMIT 25"
    ).bind(auth.uid).all<{ id: string; kind: string; platform: string; created_at: string; updated_at: string; last_seen_at: string }>();
    // Tokens are never returned — the list exists so a member can see and
    // revoke installations, not to leak credentials at rest.
    return c.json({ devices: rows.results || [] }, 200, corsHeaders(origin));
  }

  if (c.req.method === "POST") {
    const body = await c.req.json().catch(() => null) as { kind?: unknown; platform?: unknown; token?: unknown } | null;
    const kind = body?.kind;
    const platform = body?.platform;
    const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
    if ((kind !== "web" && kind !== "fcm") ||
      (platform !== "web" && platform !== "android" && platform !== "ios") ||
      !rawToken || rawToken.length > 12_000 ||
      (kind === "web" && platform !== "web") ||
      (kind === "fcm" && platform === "web")) {
      return err("Invalid push device", 400, origin);
    }

    let token = rawToken;
    let tokenIdentity = rawToken;
    if (kind === "web") {
      try {
        const subscription = JSON.parse(rawToken) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
        if (typeof subscription.endpoint !== "string" || !isAllowedWebPushEndpoint(subscription.endpoint) ||
          typeof subscription.keys?.p256dh !== "string" || typeof subscription.keys?.auth !== "string") {
          return err("Invalid web push subscription", 400, origin);
        }
        token = JSON.stringify(subscription);
        tokenIdentity = subscription.endpoint;
      } catch {
        return err("Invalid web push subscription", 400, origin);
      }
    } else if (rawToken.length < 20 || /\s/.test(rawToken)) {
      return err("Invalid FCM registration token", 400, origin);
    }

    const tokenHash = crypto.createHash("sha256").update(`${auth.uid}\0${kind}\0${tokenIdentity}`).digest("hex");
    const stamp = nowIso();
    await registerOwnedPushDevice({ uid: auth.uid, id: tokenHash, kind, platform, token, identity: tokenIdentity, stamp });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (c.req.method === "DELETE") {
    const body = await c.req.json().catch(() => null) as { kind?: unknown; token?: unknown } | null;
    const kind = body?.kind;
    const rawToken = typeof body?.token === "string" ? body.token.trim() : "";
    if ((kind !== "web" && kind !== "fcm") || !rawToken || rawToken.length > 12_000) {
      return err("Invalid push device", 400, origin);
    }
    let tokenIdentity = rawToken;
    if (kind === "web") {
      try {
        const subscription = JSON.parse(rawToken) as { endpoint?: unknown };
        if (typeof subscription.endpoint !== "string" || !isAllowedWebPushEndpoint(subscription.endpoint)) {
          return err("Invalid web push subscription", 400, origin);
        }
        tokenIdentity = subscription.endpoint;
      } catch {
        return err("Invalid web push subscription", 400, origin);
      }
    }
    const tokenHash = crypto.createHash("sha256").update(`${auth.uid}\0${kind}\0${tokenIdentity}`).digest("hex");
    const cleanup = [db.prepare("DELETE FROM push_devices WHERE uid=? AND kind=? AND token_hash=?")
      .bind(auth.uid, kind, tokenHash)];
    if (kind === "fcm") cleanup.push(db.prepare("UPDATE profiles SET fcm_token=NULL WHERE uid=? AND fcm_token=?").bind(auth.uid, rawToken));
    else cleanup.push(db.prepare(`UPDATE profiles SET push_subscription=NULL WHERE uid=? AND
      (CASE WHEN json_valid(push_subscription) THEN json_extract(push_subscription,'$.endpoint') END)=?`).bind(auth.uid, tokenIdentity));
    await db.batch(cleanup);
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return err("Method not allowed", 405, origin);
}

function isAllowedWebPushEndpoint(raw: string): boolean {
  try {
    const endpoint = new URL(raw);
    const host = endpoint.hostname.toLowerCase();
    const provider = host === "fcm.googleapis.com" || host === "web.push.apple.com" ||
      host === "push.services.mozilla.com" || host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".notify.windows.com");
    return endpoint.protocol === "https:" && !endpoint.username && !endpoint.password &&
      (!endpoint.port || endpoint.port === "443") && provider;
  } catch {
    return false;
  }
}

/** Revoke one of the caller's push registrations by its opaque id. */
export async function handlePushDeviceById(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  if (c.req.method !== "DELETE") return err("Method not allowed", 405, origin);
  const id = c.req.param("id");
  if (!/^[a-f0-9]{64}$/.test(id)) return err("Device not found.", 404, origin);
  const result = await getDB().prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(auth.uid, id).run();
  return Number(result.meta?.changes ?? 0) === 1 ? c.json({ ok: true }, 200, corsHeaders(origin)) : err("Device not found.", 404, origin);
}

/**
 * Member-facing push verification. Sends the caller a test notification to
 * every installation of this account and reports per-kind totals. Prefs and
 * quiet hours are deliberately bypassed for kind=test — the member asked to
 * verify this device on purpose.
 */
export async function handlePushTest(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const limited = await enforceLimit("push-test", auth.uid, 10, 60 * 60_000, origin);
  if (limited) return limited;
  const result = await dispatchPush({ toUid: auth.uid, kind: "test" });
  return c.json(result, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/photo (POST, GET, DELETE)
// ---------------------------------------------------------------------------

/**
 * Public origin for stored media. `PUBLIC_API_URL` is the API origin itself,
 * so the origin has to be parsed out of it — a previous `replace("/api", "")`
 * cut the characters out of the *hostname* instead and produced
 * `https:.meetzo.online/photos/...`, a URL browsers treat as relative, so every
 * uploaded photo 404'd against the web app's own origin.
 */
function photoBaseUrl(): string {
  try {
    return new URL(config.publicApiUrl).origin;
  } catch {
    return "https://api.meetzo.online";
  }
}

export function photoUrlFor(key: string): string {
  return `${photoBaseUrl()}/photos/${key}`;
}

export function resolvePublicMediaUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed.slice(0, 1000);
  if (trimmed.startsWith("/")) return `${photoBaseUrl()}${trimmed}`.slice(0, 1000);
  return null;
}

/**
 * Storage key behind a photo URL (or a bare key).
 *
 * Profiles store absolute URLs (`…/photos/<uid>/<file>`), so stripping the file
 * name alone pointed at `<photosDir>/<file>` — a path that never exists. Account
 * deletion therefore left every image of a deleted user on disk.
 */
export function photoKeyFromRef(ref: string): string {
  const raw = String(ref || "").trim();
  if (!raw) return "";
  let key = raw;
  const marker = "/photos/";
  const at = key.indexOf(marker);
  if (at !== -1) key = key.slice(at + marker.length);
  try {
    key = decodeURIComponent(key);
  } catch {
    /* leave the raw segment */
  }
  return key.replace(/^\/+/, "").split("?")[0].split("#")[0];
}

export async function handlePhoto(c: AppContext): Promise<Response> {
  const method = c.req.method;
  const url = new URL(c.req.url);
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);

  const db = getDB();
  const photos = getPhotos();

  if (method === "POST") {
    const rl = await checkRateLimit(db, `photo:${auth.uid}`, 30, 3600_000);
    if (!rl.allowed) return err("Too many uploads", 429, origin);

    const contentType = c.req.header("content-type") || "";
    if (!contentType.startsWith("image/")) return err("Content-Type must be an image type", 415, origin);
    if (Number(c.req.header("content-length") || 0) > 15_000_000) return err("File exceeds 15MB limit", 413, origin);

    const arrayBuffer = await c.req.arrayBuffer();
    if (arrayBuffer.byteLength === 0) return err("Empty file", 400, origin);
    if (arrayBuffer.byteLength > 15_000_000) return err("File exceeds 15MB limit", 413, origin);

    // Sniff image type
    const buf = Buffer.from(arrayBuffer);
    let ext: string;
    let mime: string;
    if (buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) { ext = "png"; mime = "image/png"; }
    else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) { ext = "jpg"; mime = "image/jpeg"; }
    else if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") { ext = "webp"; mime = "image/webp"; }
    else if (["GIF87a", "GIF89a"].includes(buf.toString("ascii", 0, 6))) { ext = "gif"; mime = "image/gif"; }
    else return err("Unsupported image format", 415, origin);

    const key = `${auth.uid}/${Date.now()}_${crypto.randomBytes(16).toString("hex")}.${ext}`;
    await photos.put(key, buf, { httpMetadata: { contentType: mime }, customMetadata: { uid: auth.uid, uploadedAt: nowIso() } });

    return json({ ok: true, url: photoUrlFor(key), key }, 200, origin);
  }

  if (method === "GET") {
    const key = url.searchParams.get("key") || "";
    if (!isCanonicalStorageKey(key)) return err("Invalid key", 400, origin);
    if (isPrivateStorageNamespace(key) || await isLegacyVerificationOnly(key)) return err("Photo not found", 404, origin);

    const object = await photos.get(key);
    if (!object || object.customMetadata?.private === "true" || object.customMetadata?.mediaKind === "story-video" || object.customMetadata?.mediaKind === "story-private-image") {
      return err("Photo not found", 404, origin);
    }

    return new Response(object.body, {
      headers: {
        ...corsHeaders(origin),
        "Content-Type": object.httpMetadata?.contentType || "image/jpeg",
        "Content-Length": String(object.size),
        "Content-Disposition": `attachment; filename="${path.basename(key)}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (method === "DELETE") {
    const key = ownedProfilePhotoKey(url.searchParams.get("key"), auth.uid);
    if (!key) return err("Invalid key", 400, origin);
    if (await isProfilePhotoReferenced(key)) return err("Remove this photo from the profile first", 409, origin);
    await db.batch([profilePhotoCleanupJob(key, nowIso())]);
    return json({ ok: true, queued: true }, 202, origin);
  }

  return c.json({ error: "Method not allowed" }, 405);
}

/** Story media is separated from public profile photos so story images and
 * videos can only be read through the audience checked proxy. */
export async function handleStoryVideoUpload(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);

  const db = getDB();
  const limited = await checkRateLimit(db, `story-video:${auth.uid}`, 20, 60 * 60_000);
  if (!limited.allowed) return err("Too many story video uploads. Try again later.", 429, origin);

  const mime = (c.req.header("content-type") || "").split(";")[0].trim().toLowerCase();
  const isVideo = mime === "video/mp4" || mime === "video/quicktime" || mime === "video/webm" || mime === "video/3gpp";
  const isPrivateImage = mime === "image/jpeg" || mime === "image/jpg" || mime === "image/png" || mime === "image/webp" || mime === "image/gif";
  if (!isVideo && !isPrivateImage) {
    return err("Upload an MP4, MOV, or WebM video, or a JPEG, PNG, WebP, or GIF story image.", 415, origin);
  }
  const sizeLimit = isVideo ? 45_000_000 : 15_000_000;
  if (Number(c.req.header("content-length") ?? 0) > sizeLimit) return err("Story media is too large", 413, origin);
  let bytes: Buffer = Buffer.from(await c.req.arrayBuffer());
  if (bytes.length < 12) return err(isVideo ? "The video file is empty or incomplete." : "The image file is empty or incomplete.", 400, origin);
  if (bytes.length > sizeLimit) return err(isVideo ? "Story videos must be 45 MB or smaller." : "Story images must be 15 MB or smaller.", 413, origin);

  let extension: string;
  let contentType: string;
  let poster: Buffer | null = null;
  if (isVideo) {
    const isIsoBmff = bytes.toString("ascii", 4, 8) === "ftyp";
    const isWebm = bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3;
    if (!isIsoBmff && !isWebm) return err("The video file format is not supported.", 415, origin);
    const edits = parseStoryVideoEdits(c.req.query());
    if (edits === false) return err("Invalid video edits.", 400, origin);
    try {
      const rendered = await renderStoryVideo(bytes, edits || { start: 0, end: 62, muted: false, look: "original" });
      bytes = rendered.video;
      poster = rendered.poster;
      extension = "mp4";
      contentType = "video/mp4";
    } catch (error) {
      if (error instanceof StoryRendererBusy) {
        return c.json({ error: "The video renderer is busy. Try again shortly." }, 503, { ...corsHeaders(origin), "Retry-After": "10" });
      }
      return err("Video could not be processed. Try a shorter clip or retry in a moment.", 422, origin);
    }
  } else if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    extension = "jpg";
    contentType = "image/jpeg";
  } else if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    extension = "png";
    contentType = "image/png";
  } else if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") {
    extension = "webp";
    contentType = "image/webp";
  } else if (bytes.toString("ascii", 0, 6) === "GIF87a" || bytes.toString("ascii", 0, 6) === "GIF89a") {
    extension = "gif";
    contentType = "image/gif";
  } else {
    return err("The image file format is not supported.", 415, origin);
  }
  const key = `${auth.uid}/stories/${Date.now()}_${crypto.randomBytes(16).toString("hex")}.${extension}`;
  const thumbnailKey = poster ? key.replace(/\.mp4$/, ".poster.jpg") : "";
  const storage = getPhotos();
  try {
    if (poster) await storage.put(thumbnailKey, poster, {
      httpMetadata: { contentType: "image/jpeg" },
      customMetadata: { uid: auth.uid, mediaKind: "story-private-image", uploadedAt: nowIso() },
    });
    await storage.put(key, bytes, {
      httpMetadata: { contentType },
      customMetadata: { uid: auth.uid, mediaKind: isVideo ? "story-video" : "story-private-image", uploadedAt: nowIso(),
        ...(thumbnailKey ? { thumbnailKey } : {}) },
    });
  } catch (error) {
    await storage.delete(thumbnailKey ? [key, thumbnailKey] : key).catch(() => {});
    throw error;
  }
  return json({ ok: true, url: photoUrlFor(key), thumbnailUrl: thumbnailKey ? photoUrlFor(thumbnailKey) : null, key, mimeType: contentType }, 201, origin);
}

/** Public voice/video introductions are opt-in profile media, stored apart
 * from chat attachments. Only the owner can replace/remove an intro; other
 * profiles receive the media URL but never the storage key metadata. */
export async function handleVerificationPhoto(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  const origin = c.req.header("origin");
  if (!auth) return err("Unauthorized", 401, origin);
  const db = getDB();
  if (c.req.method === "GET") {
    const uid = new URL(c.req.url).searchParams.get("uid") || auth.uid;
    if (uid !== auth.uid) {
      const admin = await requirePermission(c, "users.moderate");
      if (admin instanceof Response) return admin;
    }
    const row = await db.prepare("SELECT verified_photo_url FROM profiles WHERE uid=?").bind(uid)
      .first<{ verified_photo_url: string | null }>();
    let key = row?.verified_photo_url || "";
    const legacyKey = ownedProfilePhotoKey(key, uid);
    if (legacyKey) {
      const legacy = await getPhotos().get(legacyKey);
      if (!legacy) return err("Photo not found", 404, origin);
      const extension = legacyKey.split(".").pop();
      const privateKey = `verification-selfies/${uid}/${crypto.randomUUID()}.${extension}`;
      await getPhotos().put(privateKey, new Uint8Array(await legacy.arrayBuffer()), {
        httpMetadata: { contentType: legacy.httpMetadata?.contentType }, customMetadata: { private: "true" },
      });
      try {
        const results = await db.batch([
          db.prepare("UPDATE profiles SET verified_photo_url=? WHERE uid=? AND verified_photo_url=?")
            .bind(privateKey, uid, key),
          profilePhotoCleanupJob(legacyKey, nowIso()),
        ]);
        if (Number(results[0].meta?.changes) !== 1) {
          await getPhotos().delete(privateKey);
          return err("Photo changed. Refresh and retry.", 409, origin);
        }
      } catch (error) {
        await getPhotos().delete(privateKey).catch(() => {});
        throw error;
      }
      key = privateKey;
      // The queued job retries if immediate deletion fails.
      if (!(await isProfilePhotoReferenced(legacyKey))) await getPhotos().delete(legacyKey).catch(() => {});
    }
    if (!key.startsWith(`verification-selfies/${uid}/`)) return err("Photo not found", 404, origin);
    const object = await getPhotos().get(key);
    if (!object) return err("Photo not found", 404, origin);
    return new Response(object.body, { headers: { ...corsHeaders(origin),
      "Content-Type": object.httpMetadata?.contentType || "application/octet-stream",
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  }
  if (c.req.method !== "POST") return err("Method not allowed", 405, origin);
  if (!(await isProfileSetupComplete(auth.uid))) return err("Complete your profile first", 409, origin);
  const limit = await checkRateLimit(db, `verification-photo:${auth.uid}`, 5, 86_400_000, true);
  if (!limit.allowed) return err("Verification upload limit reached", 429, origin);
  if (Number(c.req.header("content-length") || 0) > 15_000_000) return err("Photo too large", 413, origin);
  const bytes = Buffer.from(await c.req.arrayBuffer());
  if (bytes.length > 15_000_000) return err("Photo too large", 413, origin);
  const format = bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? ["png", "image/png"] :
    bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? ["jpg", "image/jpeg"] :
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" ? ["webp", "image/webp"] : null;
  if (!format || bytes.length < 32) return err("Unsupported image", 415, origin);
  const row = await db.prepare("SELECT verified_photo_url FROM profiles WHERE uid=?").bind(auth.uid)
    .first<{ verified_photo_url: string | null }>();
  if (!row) return err("Profile not found", 404, origin);
  const key = `verification-selfies/${auth.uid}/${crypto.randomUUID()}.${format[0]}`;
  await getPhotos().put(key, bytes, { httpMetadata: { contentType: format[1] }, customMetadata: { private: "true" } });
  const stamp = nowIso();
  try {
    const old = row.verified_photo_url || "";
    const results = await db.batch([
      db.prepare("UPDATE profiles SET verified_photo_url=?,verified='pending',updated_at=? WHERE uid=? AND verified_photo_url IS ?")
        .bind(key, stamp, auth.uid, row.verified_photo_url),
      ...(old.startsWith(`verification-selfies/${auth.uid}/`) ? [profilePhotoCleanupJob(old, stamp)] : []),
    ]);
    if (Number(results[0].meta?.changes) !== 1) {
      await getPhotos().delete(key);
      return err("Verification changed. Refresh and retry.", 409, origin);
    }
  } catch (error) {
    await getPhotos().delete(key).catch(() => {});
    throw error;
  }
  return json({ ok: true, verifiedPhotoUrl: `/api/profile/verification-photo?uid=${encodeURIComponent(auth.uid)}`, verified: "pending" }, 201, origin);
}

export async function handleVoiceIntro(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  const origin = c.req.header("origin");
  if (!auth) return err("Unauthorized", 401, origin);
  const db = getDB();
  const row = await db.prepare("SELECT voice_intro_url FROM profiles WHERE uid=?").bind(auth.uid).first<{ voice_intro_url: string | null }>();
  if (!row) return err("Profile not found", 404, origin);
  const oldUrl = row.voice_intro_url;
  const oldKey = oldUrl?.split("/photos/")[1] || "";
  const cleanupKey = oldKey.startsWith(`voice-intros/${auth.uid}/`) ? oldKey : "";
  const cleanup = (stamp: string) => db.prepare(`INSERT OR IGNORE INTO durable_jobs
    (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
    SELECT ?,'media_delete',?,'queued',0,10,?,?,? WHERE changes()=1`)
    .bind(`media-delete:${crypto.createHash("sha256").update(cleanupKey).digest("hex")}`,
      JSON.stringify({ key: cleanupKey }), stamp, stamp, stamp);
  if (c.req.method === "DELETE") {
    const stamp = nowIso();
    const results = await db.batch([
      db.prepare("UPDATE profiles SET voice_intro_url=NULL,voice_intro_mime=NULL,voice_intro_updated_at=NULL,updated_at=? WHERE uid=? AND voice_intro_url IS ?")
        .bind(stamp, auth.uid, oldUrl),
      ...(cleanupKey ? [cleanup(stamp)] : []),
    ]);
    if (Number(results[0].meta?.changes) !== 1) return err("Introduction changed. Refresh and try again.", 409, origin);
    return json({ ok: true }, 200, origin);
  }
  if (c.req.method !== "POST") return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
  const limited = await checkRateLimit(db, `voice-intro:${auth.uid}`, 5, 24 * 60 * 60_000, true);
  if (!limited.allowed) return err("Voice introduction update limit reached.", 429, origin);
  let file: File | null = null;
  try {
    const form = await c.req.formData();
    const candidate = form.get("file");
    if (candidate && typeof candidate === "object" && "arrayBuffer" in candidate) file = candidate as File;
  } catch { return err("Upload a voice or short video introduction.", 400, origin); }
  if (!file || file.size < 1024 || file.size > 12_000_000) return err("Introduction must be between 1 KB and 12 MB.", 413, origin);
  const mime = file.type.toLowerCase().split(";")[0];
  const extensions: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "video/webm": "webm", "video/mp4": "mp4" };
  const extension = extensions[mime];
  if (!extension) return err("Use WebM, OGG, MP4, or MP3 audio/video.", 415, origin);
  const bytes = Buffer.from(await file.arrayBuffer());
  const key = `voice-intros/${auth.uid}/${crypto.randomUUID()}.${extension}`;
  await getPhotos().put(key, bytes, { httpMetadata: { contentType: mime }, customMetadata: { uid: auth.uid, kind: "profile_voice_intro", uploadedAt: nowIso() } });
  const stamp = nowIso();
  try {
    const results = await db.batch([
      db.prepare("UPDATE profiles SET voice_intro_url=?,voice_intro_mime=?,voice_intro_updated_at=?,updated_at=? WHERE uid=? AND voice_intro_url IS ?")
        .bind(photoUrlFor(key), mime, stamp, stamp, auth.uid, oldUrl),
      ...(cleanupKey ? [cleanup(stamp)] : []),
    ]);
    if (Number(results[0].meta?.changes) !== 1) {
      await getPhotos().delete(key);
      return err("Introduction changed. Refresh and try again.", 409, origin);
    }
  } catch (error) {
    await getPhotos().delete(key).catch(() => {});
    throw error;
  }
  return json({ ok: true, url: photoUrlFor(key) }, 201, origin);
}

// ---------------------------------------------------------------------------
// /photos/<key> — public read of stored media
// ---------------------------------------------------------------------------
/**
 * Serves the files whose URLs `photoUrlFor()` hands to clients. The previous
 * `serveStatic({ root: config.photosDir })` resolved `<photosDir>/photos/<key>`
 * — one directory too deep — so every photo 404'd even though the bytes were on
 * disk. Keys go through the bucket adapter, which rejects `..` and absolute
 * paths, so nothing outside the photo root can be read.
 */
const PHOTO_VIDEO_OPEN_RANGE_CHUNK_BYTES = 2 * 1024 * 1024;

function normalizeMediaEtag(raw: unknown): string | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  return `"${raw.trim().replace(/^W\//i, "").replace(/^"|"$/g, "")}"`;
}

function mediaEtagMatches(header: string | undefined, etag: string | undefined): boolean {
  if (!header || !etag) return false;
  const trimmed = header.trim();
  if (trimmed === "*") return true;
  return trimmed.split(",").some((candidate) => normalizeMediaEtag(candidate) === etag);
}

export async function handlePhotoServe(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  let key = "";
  try {
    key = decodeURIComponent(c.req.path.replace(/^\/photos\/?/, ""));
  } catch {
    return err("Invalid photo key", 400, origin);
  }
  if (!isCanonicalStorageKey(key) || isPrivateStorageNamespace(key)) return err("Photo not found", 404, origin);
  if (await isLegacyVerificationOnly(key)) return err("Photo not found", 404, origin);

  let head: {
    size?: number;
    httpEtag?: string;
    httpMetadata?: { contentType?: string };
    customMetadata?: Record<string, string>;
  } | null = null;
  try {
    head = await getPhotos().head(key);
  } catch {
    return err("Photo not found", 404, origin);
  }
  if (!head || head.customMetadata?.private === "true" || head.customMetadata?.mediaKind === "story-video" || head.customMetadata?.mediaKind === "story-private-image") {
    return err("Photo not found", 404, origin);
  }

  const etag = normalizeMediaEtag(head.httpEtag);
  if (mediaEtagMatches(c.req.header("if-none-match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ...corsHeaders(origin),
        "Cache-Control": "public, max-age=31536000, immutable",
        Vary: "Origin, Range",
        ...(etag ? { ETag: etag } : {}),
      },
    });
  }

  const contentType = head.httpMetadata?.contentType || "application/octet-stream";
  const isVideo = contentType.toLowerCase().startsWith("video/");
  const ifRange = c.req.header("if-range");
  const rangeAllowed = !ifRange || (etag ? normalizeMediaEtag(ifRange) === etag : false);
  const rangeHeader = rangeAllowed ? c.req.header("range") : undefined;
  const isHead = c.req.method === "HEAD";

  let object: {
    body: ReadableStream | null;
    size?: number;
    httpEtag?: string;
    range?: { start: number; end: number };
    rangeNotSatisfiable?: boolean;
    httpMetadata?: { contentType?: string };
    customMetadata?: Record<string, string>;
  } | null = null;
  try {
    object = await getPhotos().get(key, {
      range: rangeHeader,
      maxRangeBytes: isVideo ? PHOTO_VIDEO_OPEN_RANGE_CHUNK_BYTES : undefined,
      headOnly: isHead,
    });
  } catch {
    return err("Photo not found", 404, origin);
  }
  if (!object) return err("Photo not found", 404, origin);

  const objectEtag = normalizeMediaEtag(object.httpEtag) || etag;
  const headers: Record<string, string> = {
    ...corsHeaders(origin),
    Vary: "Origin, Range",
    "Content-Type": object.httpMetadata?.contentType || contentType,
    "Content-Disposition": `inline; filename="${path.basename(key).replace(/"/g, "")}"`,
    // Upload names are unique per file, so a stored object never changes.
    "Cache-Control": "public, max-age=31536000, immutable",
    "Cross-Origin-Resource-Policy": "cross-origin",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    ...(objectEtag ? { ETag: objectEtag } : {}),
  };
  if (object.rangeNotSatisfiable) {
    headers["Content-Range"] = `bytes */${object.size}`;
    return new Response(null, { status: 416, headers });
  }
  if (object.range) {
    const { start, end } = object.range;
    headers["Content-Range"] = `bytes ${start}-${end}/${object.size}`;
    headers["Content-Length"] = String(end - start + 1);
    return new Response(isHead ? null : object.body, { status: 206, headers });
  }
  if (typeof object.size === "number") headers["Content-Length"] = String(object.size);

  return new Response(isHead ? null : object.body, { status: 200, headers });
}

// ---------------------------------------------------------------------------
// /api/chat/upload (POST)
// ---------------------------------------------------------------------------
export async function handleChatUpload(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);

  // Chat media writes 10 MB blobs into the shared photos bucket; without a
  // quota any signed-in account can fill the disk one request at a time.
  const rl = await checkRateLimit(getDB(), `chat-upload:${auth.uid}`, 60, 3_600_000);
  if (!rl.allowed) return err("Too many uploads — try again later.", 429, origin);

  const photos = getPhotos();

  // `formData()` throws when the body is JSON/base64 rather than multipart, and
  // the old catch-all turned that into a 500 "Upload failed" — the clients had
  // no way to tell a malformed request from a broken bucket.
  const contentType = c.req.header("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return err("Send the file as multipart/form-data with a `file` field", 400, origin);
  }

  let file: File | null = null;
  try {
    const formData = await c.req.formData();
    file = formData.get("file") as File | null;
  } catch {
    return err("Malformed upload body", 400, origin);
  }
  if (!file || typeof file.size !== "number" || file.size === 0) return err("No file provided", 400, origin);
  if (file.size > MAX_CHAT_UPLOAD_BYTES) return err("File too large (max 10 MB)", 413, origin);

  try {
    const buf = Buffer.from(await file.arrayBuffer());
    // Unknown bytes keep the family the client declared: a voice note recorded
    // without a recognizable header used to be stored as `<key>.jpg`, so the
    // player and the download attribute both believed it was a photo.
    const declared = String(file.type || "").toLowerCase();
    let ext = declared.startsWith("audio/") ? "m4a" : declared.startsWith("video/") ? "mp4" : declared.startsWith("image/") ? "jpg" : "bin";
    let mime = declared || "application/octet-stream";
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) { ext = "png"; mime = "image/png"; }
    else if (buf[0] === 0xFF && buf[1] === 0xD8) { ext = "jpg"; mime = "image/jpeg"; }
    else if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) { ext = "gif"; mime = "image/gif"; }
    else if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf.slice(8, 12).toString("latin1") === "WEBP") { ext = "webp"; mime = "image/webp"; }
    else if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) { ext = "mp3"; mime = "audio/mpeg"; }
    else if (buf.slice(4, 8).toString("latin1") === "ftyp") { ext = "mp4"; mime = "video/mp4"; }
    // Voice notes arrive as audio/webm (MediaRecorder); sniff the EBML header so
    // the stored content-type matches what the player asks for.
    else if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      ext = "webm";
      mime = declared.includes("video") ? "video/webm" : "audio/webm";
    }
    // OGG/Opus is what several Android recorders emit.
    else if (buf.slice(0, 4).toString("latin1") === "OggS") { ext = "ogg"; mime = "audio/ogg"; }

    const key = `chat/${auth.uid}/${Date.now()}_${crypto.randomBytes(16).toString("hex")}.${ext}`;
    await photos.put(key, buf, { httpMetadata: { contentType: mime } });

    return json({ ok: true, url: photoUrlFor(key), key, size: buf.length, contentType: mime }, 200, origin);
  } catch (error) {
    console.error("chat upload failed:", error);
    return err("Upload failed", 500, origin);
  }
}

// ---------------------------------------------------------------------------
// /api/discover (GET) + /api/discover/daily-picks (GET)
// ---------------------------------------------------------------------------

interface DiscoverViewer {
  gender: string | null;
  looking_for: string | null;
  age_min: number | null;
  age_max: number | null;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  plan_tier: string | null;
  premium_status: string | null;
  premium_expires_at: string | null;
}

/** Columns a FilterSheet preference tag (`column:value`) may target. */
/** Escapes `%`/`_` so user-supplied text cannot widen a LIKE pattern. */
function likeEscape(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (v: number) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

/**
 * Builds the WHERE clause shared by the deck and daily picks.
 *
 * Who a member is looking for and their age range are PROFILE settings, so
 * the deck is read off `me` rather than typed into the session filter sheet.
 * The params below are the override path: the Telegram bridge sends them from
 * its own /filters command, and app builds shipped before this change still
 * send the values the old sheet held. When a param is absent, the stored
 * profile is the fallback.
 */
function buildDiscoverFilters(url: URL, me: DiscoverViewer, uid: string): {
  conditions: string[];
  params: unknown[];
} {
  const conditions: string[] = [
    "p.uid != ?",
    "p.age >= 18",
    "p.incognito = 0",
    "p.moderation_status = 'clear'",
    "COALESCE((SELECT discoverable FROM user_privacy_preferences WHERE uid = p.uid), 1) = 1",
    // Dating Pause: a member on a break is hidden from new discovery until
    // the pause ends or expires. Existing matches and chats are unaffected.
    "NOT EXISTS (SELECT 1 FROM dating_pauses dp WHERE dp.uid = p.uid AND dp.status = 'active' AND dp.ends_at > ?)",
  ];
  const params: unknown[] = [uid, new Date().toISOString()];

  // A profile is not active until every onboarding step has written its field,
  // so an incomplete account must never be suggested — that is the same test
  // the clients apply before they stop showing the onboarding modal
  // (AuthProvider: name, age, gender, location and at least one photo). The
  // photo-less row in particular used to be reachable through a "With photos"
  // filter; members should not have to filter out people who were never active.
  conditions.push(
    "p.full_name IS NOT NULL AND LOWER(TRIM(p.full_name)) NOT IN ('', 'new user')",
    "p.age IS NOT NULL",
    "p.gender IS NOT NULL",
    "TRIM(COALESCE(p.location, '')) != ''",
    "COALESCE(p.photos, '[]') NOT IN ('', '[]')",
    "p.deletion_scheduled_at IS NULL",
  );

  const requestedGender = (url.searchParams.get("gender") || "").trim();
  // "everyone" / "all" means *no gender restriction*, not an unknown value:
  // reading it as unrecognised and falling through to the profile's
  // looking_for would make such a request a silent no-op.
  const gender = requestedGender === "everyone" || requestedGender === "all"
    ? null
    : ["woman", "man", "non_binary"].includes(requestedGender)
      ? requestedGender
      : me.looking_for && me.looking_for !== "everyone"
        ? me.looking_for
        : null;
  if (gender) {
    conditions.push("p.gender = ?");
    params.push(gender);
  }

  const num = (key: string): number | null => {
    const raw = url.searchParams.get(key);
    if (raw === null || raw.trim() === "") return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };

  const minAge = num("minAge") ?? me.age_min;
  const maxAge = num("maxAge") ?? me.age_max;
  if (typeof minAge === "number" && typeof maxAge === "number") {
    conditions.push("p.age BETWEEN ? AND ?");
    params.push(minAge, maxAge);
  }

  if (url.searchParams.get("verifiedOnly") === "true") {
    conditions.push("p.verified = 'verified'");
  }

  // Activity: real data, not a stored preference. A profile seen in the last
  // seven days is what the member means by "recently active".
  if (url.searchParams.get("activeRecently") === "true") {
    conditions.push("p.last_seen_at IS NOT NULL AND datetime(p.last_seen_at) >= datetime('now', '-7 day')");
  }

  // Height is nullable, so both ends are only applied when the caller sent
  // them — the sheet sends them only once the range is narrower than "any".
  const clampHeight = (value: number): number => Math.min(250, Math.max(100, Math.round(value)));
  const heightMin = num("heightMin");
  const heightMax = num("heightMax");
  if (heightMin !== null && heightMax !== null && heightMin <= heightMax) {
    conditions.push("p.height BETWEEN ? AND ?");
    params.push(clampHeight(heightMin), clampHeight(heightMax));
  } else if (heightMin !== null) {
    conditions.push("p.height >= ?");
    params.push(clampHeight(heightMin));
  } else if (heightMax !== null) {
    conditions.push("p.height <= ?");
    params.push(clampHeight(heightMax));
  }

  // Interests are a JSON array of labels ("Travel", "Music", …). Exact
  // membership is asked of json_each rather than LIKE, so a label containing
  // % or _ cannot widen the match.
  const interestTags = (url.searchParams.get("interests") || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 20);
  if (interestTags.length > 0) {
    conditions.push(`json_valid(p.interests) AND EXISTS (SELECT 1 FROM json_each(p.interests) WHERE json_each.value IN (${interestTags.map(() => "?").join(", ")}))`);
    params.push(...interestTags);
  }

  // No `hasPhotos` branch: completed profiles always carry a photo (see the
  // active-profile conditions above), so the old "hide photo-less profiles"
  // param became a no-op. Builds that still send it get the same deck.

  const education = (url.searchParams.get("education") || "").trim();
  if (education) {
    conditions.push("p.education = ?");
    params.push(education);
  }

  // `country`/`countries` live inside `location`, which handleProfile stores
  // either as a bare country or as "City, Country". A substring LIKE
  // cross-selected unrelated countries (filtering "Guinea" also returned
  // "Equatorial Guinea" and "Papua New Guinea"), so match the country part
  // exactly: whole value, or the suffix after the last comma.
  // Country filtering is opt-in for all tiers; worldwide discovery is the
  // default when neither `country` nor `countries` is provided.
  const countries = Array.from(
    new Set(
      [
        (url.searchParams.get("country") || "").trim(),
        ...(url.searchParams.get("countries") || "").split(",").map((v) => v.trim()),
      ].filter(Boolean)
    )
  ).slice(0, 20);
  if (countries.length > 0) {
    conditions.push("COALESCE((SELECT location_visibility FROM user_privacy_preferences WHERE uid=p.uid),'city') != 'hidden'");
    const perCountry = countries.map(() => "(p.location = ? OR p.location LIKE ? ESCAPE '\\' OR p.location LIKE ? ESCAPE '\\')").join(" OR ");
    conditions.push(`(${perCountry})`);
    for (const country of countries) {
      const escaped = likeEscape(country);
      params.push(country, `%, ${escaped}`, `%,${escaped}`);
    }
  }

  // Preferences: OR within one column, AND across columns.
  const preferences = discoveryPreferenceFilters(url.searchParams.get("preferences") || "");
  conditions.push(...preferences.clauses);
  params.push(...preferences.params);

  // Exclude already swiped and blocked (either direction).
  conditions.push("p.uid NOT IN (SELECT target_uid FROM swipes WHERE swiper_uid = ?)");
  params.push(uid);
  conditions.push("p.uid NOT IN (SELECT blocked_uid FROM blocks WHERE blocker_uid = ?)");
  params.push(uid);
  conditions.push("p.uid NOT IN (SELECT blocker_uid FROM blocks WHERE blocked_uid = ?)");
  params.push(uid);

  // Apply distance before the ranking pool limit so nearby candidates cannot
  // be displaced by more recently active profiles outside the radius.
  const rawDistance = num("maxDistanceKm");
  const maxDistanceKm = rawDistance && rawDistance > 0 && rawDistance < 20000 ? rawDistance : null;
  if (maxDistanceKm !== null) {
    if (me.latitude === null || me.longitude === null) conditions.push("0=1");
    else {
      const latitudeDelta = maxDistanceKm / 111.19;
      conditions.push("p.latitude BETWEEN ? AND ? AND COALESCE((SELECT location_visibility FROM user_privacy_preferences WHERE uid=p.uid),'city') = 'city' AND geo_distance_km(p.latitude,p.longitude,?,?) <= ?");
      params.push(me.latitude - latitudeDelta, me.latitude + latitudeDelta, me.latitude, me.longitude, maxDistanceKm);
    }
  }

  return { conditions, params };
}

function mapDiscoverRow(row: Record<string, unknown>, me: DiscoverViewer) {
  const profile = mapProfileRow(row as Record<string, any>, false);
  // Boost is no longer a sort key; the ranker reserves slots for it. The flag
  // still has to reach the client, which shows the badge and the "boosted"
  // hint in the deck.
  profile.boostActive = boostIsActive(row);
  profile.spotlightActive = Number(row.spotlight_active || 0) === 1;
  profile.incognito = false;
  const lat = row.latitude as number | null;
  const lon = row.longitude as number | null;
  if (
    row.privacy_location_visibility === "city" &&
    typeof me.latitude === "number" && typeof me.longitude === "number" &&
    typeof lat === "number" && typeof lon === "number"
  ) {
    profile.distanceKm = haversineKm(me.latitude, me.longitude, lat, lon);
  }
  return profile;
}

// ---------------------------------------------------------------------------
// Ranking: retrieve → rerank.
//
// SQL still owns the hard filters (gender, age, country, distance, already
// swiped, blocked, incognito, moderation) because those are rules. What it no
// longer owns is *order*: the window it returns is scored in memory by
// rankCandidates(), which is the only place that can combine a viewer's own
// statistics with each candidate's. Two-stage retrieval then re-ranking is the
// standard shape for this, and it keeps discovery from becoming a full table
// scan as the pool grows.
// ---------------------------------------------------------------------------

/** Rows pulled before re-ranking. A few hundred microseconds to score. */
const DISCOVER_CANDIDATE_POOL = 400;

const rankNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const rankStr = (v: unknown): string => (typeof v === "string" ? v : v === null || v === undefined ? "" : String(v));

/** The viewer's own side of the model: what they present, and what they want. */
async function loadViewerProfile(uid: string): Promise<ViewerProfile | null> {
  const row = await getDB().prepare(`
    select age, latitude, longitude, bio, occupation, education, city, height,
           interests, photos, verified, smoking, drinking, exercise, diet,
           chronotype, kids, politics, religion
    from profiles where uid = ?
  `).bind(uid).first<Record<string, unknown>>();
  if (!row) return null;
  return {
    uid,
    age: rankNum(row.age),
    latitude: rankNum(row.latitude),
    longitude: rankNum(row.longitude),
    bio: rankStr(row.bio),
    occupation: rankStr(row.occupation),
    education: rankStr(row.education),
    city: rankStr(row.city),
    height: rankNum(row.height),
    interests: parseJsonArray(row.interests as string | null),
    photos: parseJsonArray(row.photos as string | null),
    verified: rankStr(row.verified),
    smoking: rankStr(row.smoking),
    drinking: rankStr(row.drinking),
    exercise: rankStr(row.exercise),
    diet: rankStr(row.diet),
    chronotype: rankStr(row.chronotype),
    kids: rankStr(row.kids),
    politics: rankStr(row.politics),
    religion: rankStr(row.religion),
  };
}

/**
 * Who liked this viewer and has not been answered yet.
 *
 * The exclusion of people the viewer already swiped on matters: without it a
 * like from last week stays pinned at the top of the deck forever, and the deck
 * fills with questions that have already been answered.
 */
async function loadLikedMeSets(uid: string): Promise<{ liked: Set<string>; superLiked: Set<string> }> {
  const db = getDB();
  const swipeRows = await db.prepare(`
    select swiper_uid, action from swipes
    where target_uid = ?
      and action in ('like', 'super_like')
      and swiper_uid not in (select target_uid from swipes where swiper_uid = ?)
  `).bind(uid, uid).all<{ swiper_uid: string; action: string }>();

  const likeRows = await db.prepare(`
    select from_uid as swiper_uid, max(is_super_like) as is_super from likes
    where to_uid = ?
      and from_uid not in (select target_uid from swipes where swiper_uid = ?)
    group by from_uid
  `).bind(uid, uid).all<{ swiper_uid: string; is_super: number }>();

  const liked = new Set<string>();
  const superLiked = new Set<string>();
  for (const r of swipeRows.results || []) {
    if (r.action === "super_like") superLiked.add(r.swiper_uid);
    else liked.add(r.swiper_uid);
  }
  for (const r of likeRows.results || []) {
    if (Number(r.is_super) === 1) superLiked.add(r.swiper_uid);
    else liked.add(r.swiper_uid);
  }
  // A super like is also a like; the pin only needs the stronger label.
  for (const uid2 of superLiked) liked.delete(uid2);
  return { liked, superLiked };
}

async function loadPoolSwipeCount(): Promise<number> {
  const row = await getDB().prepare("select count(*) as n from swipes").first<{ n: number }>();
  return Number(row?.n) || 0;
}

/**
 * Scores the filtered window for one viewer.
 *
 * Returns the ranked list plus the blend factor and pool size, which the
 * handlers publish as `X-Discover-Rank` — the only way to see, from outside a
 * request, whether the model is actually driving the deck or still being
 * blended down to recency because the pool has no signal.
 */
async function buildRankedPool(
  me: DiscoverViewer,
  uid: string,
  conditions: string[],
  params: unknown[],
): Promise<{ ranked: RankedCandidate[]; alpha: number; pool: number }> {
  const db = getDB();

  const rows = await db.prepare(`
    SELECT p.*,
           COALESCE((SELECT location_visibility FROM user_privacy_preferences WHERE uid = p.uid), 'city') AS privacy_location_visibility
    FROM profiles p
    WHERE ${conditions.join(" AND ")}
    ORDER BY p.last_seen_at DESC
    LIMIT ?
  `).bind(...params, DISCOVER_CANDIDATE_POOL).all<Record<string, unknown>>();

  let candidates = rows.results || [];

  // Tag currently active Spotlight sessions before ranking so the ranker can
  // place them in its disclosed reserved slot. Discovery must not reorder its
  // output after ranking, or the ranker’s one-slot limit and diversity rules
  // are silently bypassed.
  const candidateUids = [...new Set(candidates.map((row) => String(row.uid || "")).filter(Boolean))];
  if (candidateUids.length) {
    try {
      const activeSpotlights = await db.prepare(`
        SELECT id, uid FROM spotlight_sessions
        WHERE status='active' AND ends_at>? AND uid IN (${candidateUids.map(() => "?").join(",")})
        ORDER BY started_at, id
      `).bind(new Date().toISOString(), ...candidateUids).all<{ id: string; uid: string }>();
      const sessions = new Map((activeSpotlights.results || []).map((row) => [row.uid, row.id]));
      candidates = candidates.map((row) => {
        const sessionId = sessions.get(String(row.uid || ""));
        return sessionId ? { ...row, spotlight_active: 1, spotlight_session_id: sessionId } : row;
      });
    } catch {
      // An unapplied relationship migration must not block the discovery deck.
    }
  }

  // Each input is optional in the worst case. A missing profile_stats table —
  // migration not applied yet, or a read that fails — must degrade the deck to
  // neutral priors, not turn every discovery request into a 500. The old
  // ordering is still recoverable from the data floor, which is exactly what
  // alpha = 0 produces.
  let stats = new Map<string, ProfileStats>();
  let liked = { liked: new Set<string>(), superLiked: new Set<string>() };
  let poolSwipes = 0;
  let viewer: ViewerProfile | null = null;
  try {
    [viewer, stats, liked, poolSwipes] = await Promise.all([
      loadViewerProfile(uid),
      loadProfileStats(db),
      loadLikedMeSets(uid),
      loadPoolSwipeCount(),
    ]);
  } catch (err) {
    console.warn(
      "[discover] ranking inputs unavailable, scoring against neutral priors:",
      err instanceof Error ? err.message : err,
    );
  }

  // No viewer row means no model input at all — the deck is empty anyway, so
  // the neutral shape is only a guard against a profile deleted mid-request.
  const viewerProfile: ViewerProfile = viewer || {
    uid, age: null, latitude: me.latitude, longitude: me.longitude, bio: "",
    occupation: "", education: "", city: "", height: null, interests: [], photos: [],
    verified: "", smoking: "", drinking: "", exercise: "", diet: "", chronotype: "",
    kids: "", politics: "", religion: "",
  };

  let feedback = new Map<string, "useful" | "not_useful">();
  try {
    const feedbackRows = await db.prepare("SELECT target_uid,feedback FROM compatibility_feedback WHERE uid=? LIMIT 5000")
      .bind(uid).all<{ target_uid: string; feedback: "useful" | "not_useful" }>();
    feedback = new Map((feedbackRows.results || []).map((row) => [row.target_uid, row.feedback]));
  } catch {
    // Feedback is an optional ranking signal; an unmigrated database keeps
    // the normal matching model rather than failing discovery.
  }

  // Public profile answers are a small, consented fit signal. Fetch the
  // viewer and candidate answers in one batch so this never becomes an N+1
  // query as the discovery pool grows.
  const promptAnswers = await loadPublicPromptAnswers([uid, ...candidateUids]);
  viewerProfile.profileAnswers = (promptAnswers.get(uid) || []).map((answer) => ({
    promptId: answer.promptId,
    answer: answer.answerText,
    weight: answer.weight,
  }));
  candidates = candidates.map((row) => ({
    ...row,
    _profile_prompt_answers: (promptAnswers.get(String(row.uid || "")) || []).map((answer) => ({
      promptId: answer.promptId,
      answer: answer.answerText,
      weight: answer.weight,
    })),
  }));

  const ranked = rankCandidates({
    viewer: viewerProfile,
    viewerStats: stats.get(uid) ?? null,
    candidates: candidates.map((row) => ({ row, stats: stats.get(String(row.uid ?? "")) ?? null })),
    likedMe: liked.liked,
    superLikedMe: liked.superLiked,
    poolSwipes,
    feedback,
  });

  return { ranked, alpha: dataFloorAlpha(poolSwipes, candidates.length), pool: candidates.length };
}

const rankHeader = (info: { alpha: number; pool: number }): Record<string, string> => ({
  "X-Discover-Rank": `alpha=${info.alpha.toFixed(3)};pool=${info.pool}`,
});

export async function handleDiscover(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rl = await checkRateLimit(db, `discover:${auth.uid}`, 120, 60_000);
  if (!rl.allowed) return c.json({ error: "Too many requests" }, 429, { ...corsHeaders(origin), "Retry-After": "60" });

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 20, 50);

  const me = await db.prepare(
    "SELECT gender, looking_for, age_min, age_max, location, latitude, longitude, plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?"
  ).bind(auth.uid).first<DiscoverViewer>();

  if (!me) return c.json([], 200, corsHeaders(origin));

  const { conditions, params } = buildDiscoverFilters(url, me, auth.uid);
  const rankedPool = await buildRankedPool(me, auth.uid, conditions, params);
  const ranked = rankedPool.ranked;
  const { alpha, pool } = rankedPool;

  // The clients read this endpoint as a bare array (`as UserProfile[]`).
  const page = ranked.slice(offset, offset + limit);
  const profiles = page.map((item) => mapDiscoverRow(item.row, me));
  const promptAnswers = await loadPublicPromptAnswers(profiles.map((profile) => profile.uid));
  await recordSpotlightImpressions(page, auth.uid);
  return c.json(
    profiles.map((profile) => ({ ...profile, promptAnswers: promptAnswers.get(profile.uid) || [] })),
    200,
    { ...corsHeaders(origin), ...rankHeader({ alpha, pool }) },
  );
}

export async function handleDailyPicks(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rl = await checkRateLimit(db, `daily-picks:${auth.uid}`, 60, 60_000);
  if (!rl.allowed) return c.json({ error: "Too many requests" }, 429, { ...corsHeaders(origin), "Retry-After": "60" });

  const url = new URL(c.req.url);
  const { limit } = pageParams(url, 10, 50);
  const date = new Date().toISOString().slice(0, 10);

  const me = await db.prepare(
    "SELECT gender, looking_for, age_min, age_max, location, latitude, longitude, plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?"
  ).bind(auth.uid).first<DiscoverViewer>();

  if (!me) return c.json({ date, picks: [] }, 200, corsHeaders(origin));

  const { conditions, params } = buildDiscoverFilters(url, me, auth.uid);
  const rankedPool = await buildRankedPool(me, auth.uid, conditions, params);
  const ranked = rankedPool.ranked;
  const { alpha, pool } = rankedPool;

  // Liked-me pinning and the reserved boost slots are the ranker's job now, so
  // the daily slate is simply the head of the same list — the two surfaces
  // cannot disagree about who a viewer should see first. This also closes a
  // hole the old version had: daily-picks built its SQL from the same filter
  // conditions but never applied the `maxDistanceKm` bound in JS, so a viewer
  // with a distance limit got picks from anywhere on the planet.
  const profiles = ranked.slice(0, limit).map((item) => mapDiscoverRow(item.row, me));
  const promptAnswers = await loadPublicPromptAnswers(profiles.map((profile) => profile.uid));
  const picks = profiles.map((profile) => ({ ...profile, promptAnswers: promptAnswers.get(profile.uid) || [] }));
  await recordSpotlightImpressions(ranked.slice(0, limit), auth.uid);

  return c.json({ date, picks }, 200, { ...corsHeaders(origin), ...rankHeader({ alpha, pool }) });
}

// ---------------------------------------------------------------------------
// /api/swipe (POST)
// ---------------------------------------------------------------------------
export async function handleSwipe(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rl = await checkRateLimit(db, `swipe:${auth.uid}`, 200, 3600_000);
  if (!rl.allowed) return c.json({ error: "Too many swipes" }, 429, { ...corsHeaders(origin), "Retry-After": "60" });

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string; action?: "like" | "pass" | "super_like" | "superlike" };
  const targetUid = body.targetUid;
  const rawAction = body.action;
  const action = rawAction === "superlike" ? "super_like" : rawAction;

  if (!targetUid || !action || !["like", "pass", "super_like"].includes(action)) {
    return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));
  }

  if (targetUid === auth.uid) return c.json({ error: "Cannot swipe yourself" }, 400, corsHeaders(origin));

  // A banned or suspended account cannot act on anyone. Without this check it
  // could still like a person, who then saw a dead "Match" button in Activity.
  const meRow = await db.prepare("SELECT moderation_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ moderation_status: string | null }>();
  if (!meRow || (meRow.moderation_status ?? "clear") !== "clear") {
    return c.json({ error: "Your account is under review and cannot swipe right now." }, 403, corsHeaders(origin));
  }
  if (!(await isProfileSetupComplete(auth.uid))) {
    return c.json(profileIncompletePayload(), 403, corsHeaders(origin));
  }

  // Check if target exists and not blocked
  const target = await db.prepare("SELECT uid FROM profiles WHERE uid = ? AND incognito = 0 AND moderation_status = 'clear'").bind(targetUid).first();
  if (!target) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const blocked = await db.prepare(`
    SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid).first();
  if (blocked) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const now = nowIso();
  const isSuperLike = action === "super_like";

  // A pair can only be liked once: the `likes` write below is INSERT OR IGNORE,
  // so a retried request recorded nothing new yet still took another slice off
  // the daily like balance. Claim the like row now — INSERT OR IGNORE is the
  // atomic arbiter, so a double-tapped or retried swipe can never be charged
  // twice for the same pair. If the quota check below refuses, the claim is
  // rolled back so a refused swipe records nothing.
  const existingSwipe = await db.prepare(
    "SELECT action FROM swipes WHERE swiper_uid = ? AND target_uid = ?"
  ).bind(auth.uid, targetUid).first<{ action: string }>();
  const alreadySuperLiked = existingSwipe?.action === "super_like";
  const isLikeAction = action === "like" || isSuperLike;
  let isNewLike = false;
  if (isLikeAction) {
    const likeClaim = await db.prepare(
      `INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at)
       VALUES (?, ?, ?, ?)`
    ).bind(auth.uid, targetUid, isSuperLike ? 1 : 0, now).run();
    isNewLike = Number(likeClaim?.meta?.changes ?? 0) > 0;
  }
  const rollbackLikeClaim = async () => {
    if (isLikeAction && isNewLike) {
      await db.prepare("DELETE FROM likes WHERE from_uid = ? AND to_uid = ? AND created_at = ?")
        .bind(auth.uid, targetUid, now).run().catch(() => {});
    }
  };
  // A Super Like sent on someone this account already liked is an *upgrade*:
  // it used to ride in for free while rewriting the swipe to `super_like`, so
  // the recipient got the 3.5x pin and the sender paid nothing. Charge it.
  const spendsQuota = isSuperLike ? !alreadySuperLiked : (action === "like" && isNewLike);

  // Refill allowances for the window that elapsed, then spend atomically.
  // The old code read the balance, wrote the swipe, then decremented — ten
  // parallel requests all saw the same last like and all succeeded. A
  // conditional UPDATE is the only claim that cannot be raced.
  let quota: QuotaRow | undefined;
  let chargedSuperLike = false;
  if (spendsQuota) {
    await ensureQuotaResets(db, auth.uid);
    quota = await db.prepare(
      `SELECT plan_tier, premium_status, premium_expires_at, likes_remaining,
              super_likes_remaining, daily_likes_reset, super_likes_reset
         FROM profiles WHERE uid = ?`
    ).bind(auth.uid).first<QuotaRow>();

    const premium = isPremiumActive(quota);
    // Super Likes are finite on every tier — Premium buys five a week, it does
    // not make them unlimited. Only the daily like balance is unlimited, and
    // that is the `likes_remaining = 99999` marker Premium carries.
    //
    // A refusal carries the live counters so a deck can correct its optimistic
    // copy instead of going on showing "9 likes left" after being refused.
    if (isSuperLike) {
      const spend = await db.prepare(
        `UPDATE profiles
            SET super_likes_remaining = COALESCE(super_likes_remaining, 0) - 1
          WHERE uid = ? AND COALESCE(super_likes_remaining, 0) > 0`
      ).bind(auth.uid).run();
      if (Number(spend?.meta?.changes ?? 0) === 0) {
        await rollbackLikeClaim();
        return c.json({
          error: "No super likes remaining",
          code: "no_super_likes",
          likesRemaining: Number(quota?.likes_remaining ?? 0),
          superLikesRemaining: 0,
        }, 429, corsHeaders(origin));
      }
      chargedSuperLike = true;
    } else if (!premium) {
      const spend = await db.prepare(
        `UPDATE profiles
            SET likes_remaining = COALESCE(likes_remaining, 0) - 1
          WHERE uid = ? AND COALESCE(likes_remaining, 0) > 0`
      ).bind(auth.uid).run();
      if (Number(spend?.meta?.changes ?? 0) === 0) {
        await rollbackLikeClaim();
        return c.json({
          error: "Daily likes exhausted",
          code: "daily_likes_exhausted",
          likesRemaining: 0,
          superLikesRemaining: Number(quota?.super_likes_remaining ?? 0),
        }, 429, corsHeaders(origin));
      }
    }
  }

  // Record the swipe. The pair is unique, so a like that follows a pass upgrades
  // the ledger row rather than being silently dropped; a pass after a like never
  // downgrades it.
  await db.prepare(`
    INSERT INTO swipes (swiper_uid, target_uid, action, created_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(swiper_uid, target_uid) DO UPDATE
      SET action = excluded.action, created_at = excluded.created_at
    WHERE swipes.action = 'pass' OR excluded.action = 'super_like'
  `).bind(auth.uid, targetUid, action, now).run();

  // Close the most recent AI recommendation impression so future model
  // training can use the exact feature snapshot shown before this action.
  await db.prepare(`
    UPDATE match_recommendations
    SET acted_at = ?, action = ?
    WHERE id = (
      SELECT id FROM match_recommendations
      WHERE uid = ? AND recommended_uid = ? AND action IS NULL
      ORDER BY datetime(shown_at) DESC, datetime(created_at) DESC
      LIMIT 1
    )
      AND EXISTS (
        SELECT 1 FROM swipes ledger
        WHERE ledger.swiper_uid = ? AND ledger.target_uid = ?
          AND ledger.action = ? AND ledger.created_at = ?
      )
  `).bind(now, action, auth.uid, targetUid, auth.uid, targetUid, action, now).run().catch((error) => {
    console.warn("matching recommendation action could not be recorded:", error instanceof Error ? error.name : "unknown");
  });

  let match = false;
  let matchId = "";
  let mutualMatch = false;
  let monthlyMatchLimitReached = false;
  const spentSuperLike = chargedSuperLike;

  if (action === "like" || isSuperLike) {
    // The like row was already claimed before the quota spend (or before
    // this point, for free likes). Only a paid super-like upgrade of an
    // existing plain like still needs the badge flipped.
    if (isSuperLike && !isNewLike) {
      await db.prepare("UPDATE likes SET is_super_like = 1 WHERE from_uid = ? AND to_uid = ?")
        .bind(auth.uid, targetUid).run();
    }

    // Check for mutual like
    const mutual = await db.prepare("SELECT 1 FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(targetUid, auth.uid).first();
    mutualMatch = Boolean(mutual);
    if (mutual) {
      // Create match
      const uids = [auth.uid, targetUid].sort();
      matchId = `${uids[0]}_${uids[1]}`;
      const existing = await db.prepare("SELECT 1 FROM matches WHERE id = ?").bind(matchId).first();
      if (!existing) {
        match = await createMatchWithinMonthlyLimit(auth.uid, targetUid, matchId, JSON.stringify(uids), now);
        monthlyMatchLimitReached = !match;
        if (match) {
          // Both members get a durable card; only the other member gets a push
          // because the liker already sees the match modal in this response.
          void Promise.all([
            createNotification({
              uid: targetUid,
              category: "match",
              kind: "match_created",
              title: "It's a match!",
              body: "You both liked each other. Start the conversation.",
              url: `/chat?match=${matchId}`,
              actorUid: auth.uid,
              entityType: "match",
              entityId: matchId,
              dedupeKey: `match:${matchId}:${targetUid}`,
              priority: 4,
              metadata: { matchId },
            }),
            createNotification({
              uid: auth.uid,
              category: "match",
              kind: "match_created",
              title: "It's a match!",
              body: "You both liked each other. Start the conversation.",
              url: `/chat?match=${matchId}`,
              actorUid: targetUid,
              entityType: "match",
              entityId: matchId,
              dedupeKey: `match:${matchId}:${auth.uid}`,
              priority: 4,
              push: false,
              metadata: { matchId },
            }),
          ]).catch(() => {});
        }
      }
    }

    // Notify the recipient of a one-sided like. A mutual like is already the
    // match moment (and both clients fire that push), so do not send both.
    if ((isNewLike || chargedSuperLike) && !mutual) notifyLikePush(targetUid, auth.uid, isSuperLike);
    if (isNewLike || chargedSuperLike) void notifyDailyMatchRequestEmail(db, targetUid);
  }

  if (monthlyMatchLimitReached) {
    return c.json({
      error: "Free match limit reached for this month. Upgrade to Premium for unlimited matches.",
      code: "free_match_limit",
      monthlyMatchesLimit: FREE_MONTHLY_MATCHES,
    }, 429, corsHeaders(origin));
  }

  // The deck reads `matched` (to open the match modal and play the sound) plus
  // the live quota counters; returning only `match` left both apps showing
  // "no match" even when one had just been created. `match` is kept as an alias.
  const remaining = await db
    .prepare("SELECT likes_remaining, super_likes_remaining FROM profiles WHERE uid = ?")
    .bind(auth.uid)
    .first<{ likes_remaining: number | null; super_likes_remaining: number | null }>();

  const progression: Promise<void>[] = [];
  if (isNewLike) progression.push(recordGamificationActivity(auth.uid, "like_sent", `like:${targetUid}`));
  if (match) {
    progression.push(recordGamificationActivity(auth.uid, "match_made", matchId));
    progression.push(recordGamificationActivity(targetUid, "match_made", matchId));
  }
  if (mutualMatch) {
    // A retried swipe also heals an event enqueue interrupted after the match
    // commit; source_event_id makes the fan-out idempotent per subscription.
    await emitWebhookEvent("match.created", { matchId, userIds: [auth.uid, targetUid].sort(), createdAt: now }, [auth.uid, targetUid], `match.created:${matchId}`)
      .catch((error) => console.warn("match webhook could not be queued:", error instanceof Error ? error.name : "unknown"));
  }
  if (progression.length) await Promise.all(progression).catch((error) => console.error("gamification swipe update failed:", error));
  if (isNewLike || chargedSuperLike) {
    await recordAccountActivity(auth.uid, "swipe")
      .catch((error) => console.warn("Account activity could not be recorded:", error instanceof Error ? error.name : "unknown"));
  }
  if (match && mutualMatch && (isNewLike || chargedSuperLike)) {
    await Promise.all([recordAccountActivity(auth.uid, "match"), recordAccountActivity(targetUid, "match")])
      .catch((error) => console.warn("Match activity could not be recorded:", error instanceof Error ? error.name : "unknown"));
  }

  return c.json({
    matched: match,
    match,
    matchId,
    spentSuperLike,
    likesRemaining: Number(remaining?.likes_remaining ?? 0),
    superLikesRemaining: Number(remaining?.super_likes_remaining ?? 0),
  }, 200, corsHeaders(origin));
}

const SWIPE_REWIND_WINDOW_MS = 15 * 60_000;
const FREE_DAILY_REWINDS = 1;

type RecentSwipe = { id: number; target_uid: string; action: string; created_at: string };

async function latestSwipe(uid: string): Promise<RecentSwipe | null> {
  return getDB().prepare(
    "SELECT id, target_uid, action, created_at FROM swipes WHERE swiper_uid=? ORDER BY created_at DESC, target_uid DESC LIMIT 1",
  ).bind(uid).first<RecentSwipe>();
}

function isRecentSwipe(row: RecentSwipe | null): row is RecentSwipe {
  if (!row) return false;
  const age = Date.now() - parseDbTimestamp(row.created_at);
  return Number.isFinite(age) && age >= 0 && age <= SWIPE_REWIND_WINDOW_MS;
}

async function canRewindTarget(uid: string, targetUid: string): Promise<boolean> {
  const row = await getDB().prepare(`
    SELECT 1
    FROM profiles owner
    JOIN profiles target ON target.uid=?
    WHERE owner.uid=? AND owner.moderation_status='clear'
      AND target.incognito=0 AND target.moderation_status='clear'
      AND NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE (b.blocker_uid=? AND b.blocked_uid=target.uid)
           OR (b.blocker_uid=target.uid AND b.blocked_uid=?)
      )
    LIMIT 1
  `).bind(targetUid, uid, uid, uid).first();
  return Boolean(row);
}

async function dailyRewindsUsed(uid: string, utcDay: string): Promise<number> {
  const row = await getDB().prepare(
    "SELECT rewinds FROM swipe_rewind_usage WHERE uid=? AND utc_day=?",
  ).bind(uid, utcDay).first<{ rewinds: number }>();
  return Math.max(0, Number(row?.rewinds || 0));
}

/** Share rewind availability across sessions and devices without exposing other swipe history. */
export async function handleSwipeRewindState(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized", code: "unauthorized" }, 401);

  const db = getDB();
  const rate = await checkRateLimit(db, `swipe-rewind-state:${auth.uid}`, 120, 60_000, true);
  if (!rate.allowed) return c.json({ error: "Too many requests", code: "rewind_rate_limited" }, 429, { "Cache-Control": "no-store" });

  const account = await db.prepare(
    "SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid=? AND moderation_status='clear'",
  ).bind(auth.uid).first<QuotaRow>();
  const premium = isPremiumActive(account);
  const utcDay = new Date().toISOString().slice(0, 10);
  const [latest, used] = await Promise.all([
    latestSwipe(auth.uid),
    dailyRewindsUsed(auth.uid, utcDay),
  ]);
  const recentPass = latest?.action === "pass" && isRecentSwipe(latest);
  const targetAvailable = recentPass && await canRewindTarget(auth.uid, latest.target_uid);
  const canRewind = Boolean(account && targetAvailable && (premium || used < FREE_DAILY_REWINDS));
  const expiresAt = recentPass
    ? new Date(parseDbTimestamp(latest.created_at) + SWIPE_REWIND_WINDOW_MS).toISOString()
    : null;
  return c.json({
    canRewind,
    targetUid: canRewind && latest ? latest.target_uid : null,
    expiresAt,
    remaining: premium ? null : canRewind ? FREE_DAILY_REWINDS - used : 0,
    premium,
  }, 200, { "Cache-Control": "no-store" });
}

/** Undo the viewer's most recent pass without touching likes or match state. */
export async function handleSwipeRewind(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized", code: "unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();
  if (!(await isProfileSetupComplete(auth.uid))) {
    return c.json(profileIncompletePayload(), 403, corsHeaders(origin));
  }
  const abuseLimit = await checkRateLimit(db, `swipe-rewind:${auth.uid}`, 40, 60 * 60_000, true);
  if (!abuseLimit.allowed) {
    return c.json({ error: "Too many rewind requests. Try again later.", code: "rewind_rate_limited" }, 429, {
      ...corsHeaders(origin),
      "Retry-After": String(Math.max(1, Math.ceil((abuseLimit.resetAt - Date.now()) / 1000))),
    });
  }

  const body = await c.req.json().catch(() => ({})) as { targetUid?: unknown };
  const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
  if (!targetUid || targetUid.length > 128 || targetUid === auth.uid) {
    return c.json({ error: "Invalid profile.", code: "invalid_target" }, 400, corsHeaders(origin));
  }

  const latest = await latestSwipe(auth.uid);
  if (!latest || latest.target_uid !== targetUid || latest.action !== "pass" || !isRecentSwipe(latest)) {
    return c.json({ error: "Only a recent pass can be undone.", code: "rewind_not_latest_pass" }, 409, corsHeaders(origin));
  }

  const target = await db.prepare(
    "SELECT uid FROM profiles WHERE uid=? AND incognito=0 AND moderation_status='clear'"
  ).bind(targetUid).first();
  if (!target) return c.json({ error: "This profile is no longer available.", code: "rewind_profile_unavailable" }, 409, corsHeaders(origin));

  const blocked = await db.prepare(
    "SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1"
  ).bind(auth.uid, targetUid, targetUid, auth.uid).first();
  if (blocked) return c.json({ error: "This profile is no longer available.", code: "rewind_profile_unavailable" }, 409, corsHeaders(origin));

  const account = await db.prepare(
    "SELECT plan_tier, premium_status, premium_expires_at, moderation_status FROM profiles WHERE uid=?"
  ).bind(auth.uid).first<QuotaRow & { moderation_status: string | null }>();
  if (!account || (account.moderation_status ?? "clear") !== "clear") {
    return c.json({ error: "Your account cannot rewind swipes right now.", code: "rewind_account_unavailable" }, 403, corsHeaders(origin));
  }

  // The daily limit uses an account row rather than a rate-limit attempt:
  // declined or stale requests never consume the member's free rewind.
  const premium = isPremiumActive(account);
  const now = nowIso();
  const utcDay = now.slice(0, 10);
  if (!premium && await dailyRewindsUsed(auth.uid, utcDay) >= FREE_DAILY_REWINDS) {
    return c.json({
      error: "Free rewind is unavailable. Premium includes unlimited rewinds.",
      code: "rewind_limit_reached",
    }, 429, corsHeaders(origin));
  }

  // Delete the latest pass and claim its allowance in the same transaction.
  // Requiring the exact swipe id makes retries/concurrent devices idempotent.
  const freeDeleteGuard = premium ? "" : `
    AND NOT EXISTS (SELECT 1 FROM swipe_rewind_usage WHERE uid=? AND utc_day=? AND rewinds>=?)
  `;
  const deleteBindings: unknown[] = [
    latest.id, auth.uid, targetUid, auth.uid, auth.uid, targetUid,
    auth.uid, targetUid, targetUid, auth.uid,
  ];
  if (!premium) deleteBindings.push(auth.uid, utcDay, FREE_DAILY_REWINDS);
  const freeUpsertGuard = premium ? "" : `
        AND (swipe_rewind_usage.utc_day <> excluded.utc_day OR swipe_rewind_usage.rewinds < ?)
  `;
  const usageBindings: unknown[] = [auth.uid, utcDay, latest.id, now, auth.uid, latest.id];
  if (!premium) usageBindings.push(FREE_DAILY_REWINDS);

  const results = await db.batch([
    db.prepare(`
      DELETE FROM swipes
      WHERE id=? AND swiper_uid=? AND target_uid=? AND action='pass'
        AND id=(SELECT current.id FROM swipes current WHERE current.swiper_uid=? ORDER BY current.created_at DESC, current.target_uid DESC LIMIT 1)
        AND julianday(swipes.created_at)>=julianday('now','-15 minutes')
        AND EXISTS (SELECT 1 FROM profiles owner WHERE owner.uid=? AND owner.moderation_status='clear')
        AND EXISTS (SELECT 1 FROM profiles target WHERE target.uid=? AND target.incognito=0 AND target.moderation_status='clear')
        AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?))
        ${freeDeleteGuard}
    `).bind(...deleteBindings),
    db.prepare(`
      INSERT INTO swipe_rewind_usage (uid, utc_day, rewinds, last_swipe_id, updated_at)
      SELECT ?, ?, 1, ?, ?
      WHERE EXISTS (SELECT 1 FROM profiles WHERE uid=?)
        AND NOT EXISTS (SELECT 1 FROM swipes WHERE id=?)
      ON CONFLICT(uid) DO UPDATE SET
        utc_day=excluded.utc_day,
        rewinds=CASE WHEN swipe_rewind_usage.utc_day=excluded.utc_day THEN swipe_rewind_usage.rewinds+1 ELSE 1 END,
        last_swipe_id=excluded.last_swipe_id,
        updated_at=excluded.updated_at
      WHERE swipe_rewind_usage.last_swipe_id <> excluded.last_swipe_id
        ${freeUpsertGuard}
    `).bind(...usageBindings),
    db.prepare(`
      INSERT OR IGNORE INTO swipe_rewind_usage_log
        (id, uid, source_uid, source_swipe_id, reason, is_premium, consumed, created_at)
      SELECT ?, ?, ?, ?, 'manual', ?, 1, ?
      WHERE NOT EXISTS (SELECT 1 FROM swipes WHERE id = ?)
    `).bind(crypto.randomUUID(), auth.uid, targetUid, String(latest.id), premium ? 1 : 0, now, latest.id),
    db.prepare(`
      UPDATE match_recommendations
      SET action = 'ignored', acted_at = ?
      WHERE id = (
        SELECT id FROM match_recommendations
        WHERE uid = ? AND recommended_uid = ? AND action = 'pass'
        ORDER BY datetime(acted_at) DESC
        LIMIT 1
      )
      AND EXISTS (
        SELECT 1 FROM swipe_rewind_usage_log
        WHERE uid = ? AND source_swipe_id = ? AND reason = 'manual'
      )
    `).bind(now, auth.uid, targetUid, auth.uid, String(latest.id)),
  ]);
  const removed = Number(results[0]?.meta?.changes || 0);
  const claimed = Number(results[1]?.meta?.changes || 0);
  if (removed !== 1 || claimed !== 1) {
    const used = await dailyRewindsUsed(auth.uid, utcDay);
    if (!premium && used >= FREE_DAILY_REWINDS) {
      return c.json({ error: "Free rewind is unavailable. Premium includes unlimited rewinds.", code: "rewind_limit_reached" }, 429, corsHeaders(origin));
    }
    return c.json({ error: "Only a recent pass can be undone.", code: "rewind_not_latest_pass" }, 409, corsHeaders(origin));
  }

  return c.json({ ok: true, targetUid }, 200, { ...corsHeaders(origin), "Cache-Control": "no-store" });
}

// ---------------------------------------------------------------------------
// /api/compliment (POST)
// ---------------------------------------------------------------------------
export async function handleCompliment(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  // Both apps post `{ targetUid, text }`; the older `message` key is still
  // accepted. Reading only `message` made every compliment fail with 400.
  const body = await c.req.json().catch(() => ({})) as { targetUid?: string; text?: string; message?: string };
  const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
  const rawText = typeof body.text === "string" ? body.text : typeof body.message === "string" ? body.message : "";
  const message = rawText.trim().slice(0, 500);

  if (!targetUid || !message) return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));
  if (targetUid === auth.uid) return c.json({ error: "Cannot compliment yourself" }, 400, corsHeaders(origin));

  const meRow = await db.prepare("SELECT moderation_status FROM profiles WHERE uid = ?").bind(auth.uid).first<{ moderation_status: string | null }>();
  if (!meRow || (meRow.moderation_status ?? "clear") !== "clear") {
    return c.json({ error: "Your account is under review and cannot send compliments right now." }, 403, corsHeaders(origin));
  }
  if (!(await isProfileSetupComplete(auth.uid))) {
    return c.json(profileIncompletePayload(), 403, corsHeaders(origin));
  }

  const rl = await checkRateLimit(db, `compliment:${auth.uid}`, 20, 3_600_000);
  if (!rl.allowed) return c.json({ error: "Too many compliments" }, 429, { ...corsHeaders(origin), "Retry-After": "3600" });

  const target = await db
    .prepare("SELECT uid FROM profiles WHERE uid = ? AND moderation_status = 'clear'")
    .bind(targetUid)
    .first<{ uid: string }>();
  if (!target) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const blocked = await db.prepare(`
    SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid).first();
  // A block is private: answer exactly like a missing profile so the blocked
  // person cannot infer that they were blocked by a different status code.
  if (blocked) return c.json({ error: "User not found" }, 404, corsHeaders(origin));

  const profile = await db.prepare("SELECT compliments_remaining, plan_tier, premium_status, premium_expires_at, likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first();
  const premium = isPremiumActive(profile);

  // Claim the compliment atomically. Two requests used to read the same last
  // credit and both insert, so a free account could send without limit.
  let complimentsRemaining = Number(profile?.compliments_remaining ?? 0);
  if (!premium) {
    const spend = await db.prepare(
      `UPDATE profiles
          SET compliments_remaining = COALESCE(compliments_remaining, 0) - 1
        WHERE uid = ? AND COALESCE(compliments_remaining, 0) > 0`
    ).bind(auth.uid).run();
    if (Number(spend?.meta?.changes ?? 0) === 0) {
      return c.json({ error: "No compliments remaining", code: "no_compliments" }, 429, corsHeaders(origin));
    }
    complimentsRemaining = Math.max(0, complimentsRemaining - 1);
  }

  const id = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO compliments (id, from_uid, to_uid, text, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(id, auth.uid, targetUid, message, nowIso()).run();

  // A compliment is its own quota'd gesture — it does not spend a like, so no
  // match can result. The clients read these keys unconditionally.
  return c.json({
    ok: true,
    id,
    matched: false,
    likesRemaining: Number(profile?.likes_remaining ?? 0),
    complimentsRemaining,
  }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/compliments (GET)
// ---------------------------------------------------------------------------
export async function handleGetCompliments(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const res = await db.prepare(`
    SELECT c.id, c.from_uid, c.to_uid, c.text, c.created_at
    FROM compliments c
    JOIN profiles pf ON pf.uid = c.from_uid AND pf.moderation_status = 'clear'
    WHERE c.to_uid = ? OR c.from_uid = ?
    ORDER BY c.created_at DESC
    LIMIT 100
  `).bind(auth.uid, auth.uid).all<{
    id: string;
    from_uid: string;
    to_uid: string;
    text: string;
    created_at: string;
  }>();

  const blocks = await db.prepare(
    "SELECT blocker_uid, blocked_uid FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?"
  ).bind(auth.uid, auth.uid).all<{ blocker_uid: string; blocked_uid: string }>();
  const blockedUids = new Set<string>();
  for (const row of blocks.results || []) {
    blockedUids.add(row.blocker_uid === auth.uid ? row.blocked_uid : row.blocker_uid);
  }

  const compliments = (res.results || [])
    .filter((r) => !blockedUids.has(r.from_uid === auth.uid ? r.to_uid : r.from_uid))
    .map((r) => ({
    id: String(r.id),
    fromUid: r.from_uid,
    toUid: r.to_uid,
    text: r.text,
    message: r.text,
    content: r.text,
    createdAt: r.created_at,
    sent: r.from_uid === auth.uid,
  }));

  return c.json(compliments, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/messages/read (POST)
// ---------------------------------------------------------------------------
export async function handleMessagesRead(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();
  const body = (await c.req.json().catch(() => ({}))) as { matchId?: string };
  // Two client shapes: POST /api/messages/read { matchId } and
  // POST /api/match/:id/read (no body).
  const matchId = body.matchId || c.req.param("id");
  if (!matchId) return c.json({ error: "Missing matchId" }, 400, corsHeaders(origin));

  try {
    // Membership check: an arbitrary match id must not let a signed-in user
    // flip unread_by for a pair they are not part of.
    const row = await db.prepare(
      `SELECT m.unread_by FROM matches m
       WHERE m.id = ? AND EXISTS (SELECT 1 FROM match_participants mp WHERE mp.match_id = m.id AND mp.uid = ?)`
    ).bind(matchId, auth.uid).first<{ unread_by: string }>();
    if (row?.unread_by) {
      let unreadList: string[] = [];
      try { unreadList = JSON.parse(row.unread_by); } catch {}
      if (Array.isArray(unreadList) && unreadList.includes(auth.uid)) {
        unreadList = unreadList.filter((u) => u !== auth.uid);
        await db.prepare("UPDATE matches SET unread_by = ? WHERE id = ?").bind(JSON.stringify(unreadList), matchId).run();
      }
    }
  } catch (err) {
    console.error("handleMessagesRead error:", err);
  }

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/matches (GET)
// ---------------------------------------------------------------------------
export async function handleMatches(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const rows = await db.prepare(`
    SELECT m.id, m.users, m.created_at, m.last_message_at, m.last_message, m.unread_by, m.hidden_by
    FROM matches m
    JOIN match_participants mp ON mp.match_id = m.id
    WHERE mp.uid = ?
    ORDER BY COALESCE(m.last_message_at, m.created_at) DESC
  `).bind(auth.uid).all<{
    id: string; users: string; created_at: string; last_message_at: string | null;
    last_message: string | null; unread_by: string; hidden_by: string;
  }>();

  // The clients read a bare array of camelCase matches. `partner` is the other
  // participant's uid: the Telegram bot addresses matches by partner (relay,
  // `/chat` list, pending-message delivery), and without it every lookup missed,
  // which made the bot report "This match has ended" and discard queued offline
  // messages as stale.
  // `hidden_by` is a JSON array. Filtering it with LIKE matched substrings
  // (a uid that happens to contain another) instead of array membership, so the
  // check is done on the parsed value here.
  return c.json((rows.results || [])
    .filter((m) => !parseJsonArray(m.hidden_by).includes(auth.uid))
    .map((m) => {
    const users = parseJsonArray(m.users);
    const partner = users.find((u) => u !== auth.uid) || users[0] || "";
    return {
      id: m.id,
      users,
      partner,
      partnerUid: partner,
      createdAt: m.created_at,
      lastMessageAt: m.last_message_at ?? null,
      lastMessage: m.last_message ?? null,
      unreadBy: parseJsonArray(m.unread_by),
      hiddenBy: parseJsonArray(m.hidden_by),
    };
  }), 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/match/:id/unmatch (POST)
// ---------------------------------------------------------------------------
export async function handleUnmatch(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const matchId = c.req.param("id");
  if (!matchId) return c.json({ error: "matchId required" }, 400, corsHeaders(origin));

  const db = getDB();
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return c.json({ error: "Match not found" }, 404, corsHeaders(origin));

  let users: string[];
  try {
    const parsed: unknown = JSON.parse(match.users);
    if (!Array.isArray(parsed)) throw new Error("unexpected shape");
    users = parsed;
  } catch {
    return c.json({ error: "Match data is corrupted. Please contact support." }, 500, corsHeaders(origin));
  }
  if (!users.includes(auth.uid)) return c.json({ error: "Not your match" }, 403, corsHeaders(origin));

  const otherUid = users.find((u) => u !== auth.uid) || "";

  await db.batch([
    db.prepare("DELETE FROM matches WHERE id = ?").bind(matchId),
    db.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId),
    db.prepare("DELETE FROM messages WHERE match_id = ?").bind(matchId),
  ]);
  await db.prepare("DELETE FROM story_close_friends WHERE (owner_uid = ? AND friend_uid = ?) OR (owner_uid = ? AND friend_uid = ?)")
    .bind(auth.uid, otherUid, otherUid, auth.uid).run().catch(() => {});
  await db.prepare(
    "UPDATE date_safety_plans SET status = CASE WHEN status = 'planned' THEN 'cancelled' ELSE status END, share_token_hash = NULL, updated_at = ? WHERE match_id = ? AND status != 'cancelled'"
  ).bind(nowIso(), matchId).run().catch(() => {});
  await purgeChatThreads([matchId]);

  // Keep the label. The match row is gone, but "this pair ended" is the
  // strongest negative signal the deck has, and without a row to hold it the
  // pair was scored exactly like one whose conversation is still running —
  // the like stayed on both sides and kept counting as evidence.
  //
  // Never fatal: a missing table (the migration not applied yet) must not
  // stop a member from unmatching.
  await db.prepare(
    "INSERT OR IGNORE INTO unmatch_events (from_uid, to_uid, created_at) VALUES (?, ?, ?)"
  ).bind(auth.uid, otherUid, nowIso()).run().catch(() => {});

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/block (POST, DELETE, GET)
// ---------------------------------------------------------------------------
export async function handleBlock(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const method = c.req.method;
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { targetUid?: string };
    const targetUid = body.targetUid;
    if (!targetUid || targetUid === auth.uid) return c.json({ error: "Invalid target" }, 400, corsHeaders(origin));

    await db.prepare(`
      INSERT OR IGNORE INTO blocks (blocker_uid, blocked_uid, created_at)
      VALUES (?, ?, ?)
    `).bind(auth.uid, targetUid, nowIso()).run();

    // Also unmatch if matched
    const uids = [auth.uid, targetUid].sort();
    const matchId = `${uids[0]}_${uids[1]}`;
    await db.batch([
      db.prepare("DELETE FROM matches WHERE id = ?").bind(matchId),
      db.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId),
      db.prepare("DELETE FROM messages WHERE match_id = ?").bind(matchId),
    ]);
    await db.prepare("DELETE FROM story_close_friends WHERE (owner_uid = ? AND friend_uid = ?) OR (owner_uid = ? AND friend_uid = ?)")
      .bind(auth.uid, targetUid, targetUid, auth.uid).run().catch(() => {});
    await db.prepare(
      "UPDATE date_safety_plans SET status = CASE WHEN status = 'planned' THEN 'cancelled' ELSE status END, share_token_hash = NULL, updated_at = ? WHERE match_id = ? AND status != 'cancelled'"
    ).bind(nowIso(), matchId).run().catch(() => {});
    await purgeChatThreads([matchId]);

    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (method === "DELETE") {
    const url = new URL(c.req.url);
    const targetUid = url.searchParams.get("targetUid");
    if (!targetUid) return c.json({ error: "targetUid required" }, 400, corsHeaders(origin));

    await db.prepare("DELETE FROM blocks WHERE blocker_uid = ? AND blocked_uid = ?").bind(auth.uid, targetUid).run();
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (method === "GET") {
    const rows = await db.prepare(`
      SELECT p.uid, p.full_name, p.photos, b.created_at
      FROM blocks b JOIN profiles p ON p.uid = b.blocked_uid
      WHERE b.blocker_uid = ?
      ORDER BY b.created_at DESC
    `).bind(auth.uid).all<{ uid: string; full_name: string; photos: string; created_at: string }>();
    return c.json((rows.results || []).map((r) => {
      const photos = parseJsonArray(r.photos);
      return {
        uid: r.uid,
        fullName: r.full_name ?? "",
        photo: photos[0] ?? null,
        blockedAt: r.created_at,
      };
    }), 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/referral/apply (POST) & /api/referral/stats (GET)
// ---------------------------------------------------------------------------
export async function handleReferralApply(c: AppContext): Promise<Response> {
  return referralApply(c);
}

export async function handleReferralStats(c: AppContext): Promise<Response> {
  return referralStats(c);
}

// ---------------------------------------------------------------------------
// /api/likes (GET) & /api/like-state (GET)
// ---------------------------------------------------------------------------
export async function handleLikes(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const url = new URL(c.req.url);
  const type = url.searchParams.get("type") || "received"; // received | sent

  // Moderation-cleared profiles only: a banned member must not keep showing up
  // in Activity with a dead Match button. Blocks are removed below in JS.
  const rows = await db.prepare(type === "sent"
    ? `SELECT l.id, l.from_uid, l.to_uid, l.is_super_like, l.created_at
       FROM likes l JOIN profiles p ON p.uid = l.to_uid
       WHERE l.from_uid = ? AND p.moderation_status = 'clear'
       ORDER BY l.created_at DESC LIMIT 100`
    : `SELECT l.id, l.from_uid, l.to_uid, l.is_super_like, l.created_at
       FROM likes l JOIN profiles p ON p.uid = l.from_uid
       WHERE l.to_uid = ? AND p.moderation_status = 'clear'
       ORDER BY l.created_at DESC LIMIT 100`
  ).bind(auth.uid).all<{
    id: number; from_uid: string; to_uid: string; is_super_like: number; created_at: string;
  }>();

  let list = rows.results || [];

  if (type !== "sent") {
    // The Activity list is an action queue (Pass / Match buttons), so a like
    // must leave it once it has been answered. It used to never leave: a
    // mutual like created the match, yet the card kept offering "Match"
    // forever — and reappeared after every reload because the server kept
    // returning the row.
    const [swiped, matched] = await Promise.all([
      db.prepare("SELECT target_uid FROM swipes WHERE swiper_uid = ?").bind(auth.uid).all<{ target_uid: string }>(),
      db.prepare("SELECT users FROM matches WHERE users LIKE ?").bind(`%"${auth.uid}"%`).all<{ users: string }>(),
    ]);

    const answered = new Set((swiped.results || []).map((s) => s.target_uid));
    for (const row of matched.results || []) {
      try {
        const pair = JSON.parse(row.users);
        if (Array.isArray(pair)) {
          for (const uid of pair) if (typeof uid === "string" && uid !== auth.uid) answered.add(uid);
        }
      } catch {
        /* legacy row shape — ignore */
      }
    }

    list = list.filter((l) => !answered.has(l.from_uid));
  }

  // Blocking is bidirectional: neither side should see the other in Activity.
  const blocks = await db.prepare(
    "SELECT blocker_uid, blocked_uid FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?"
  ).bind(auth.uid, auth.uid).all<{ blocker_uid: string; blocked_uid: string }>();
  const blockedUids = new Set<string>();
  for (const row of blocks.results || []) {
    blockedUids.add(row.blocker_uid === auth.uid ? row.blocked_uid : row.blocker_uid);
  }
  if (blockedUids.size > 0) {
    list = list.filter((l) => !blockedUids.has(type === "sent" ? l.to_uid : l.from_uid));
  }

  return c.json(list.map((l) => ({
    id: l.id,
    fromUid: l.from_uid,
    toUid: l.to_uid,
    createdAt: l.created_at,
    isSuperLike: Boolean(l.is_super_like),
  })), 200, corsHeaders(origin));
}

export async function handleLikeState(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const url = new URL(c.req.url);
  const targetUid = url.searchParams.get("targetUid");
  if (!targetUid) return c.json({ error: "targetUid required" }, 400, corsHeaders(origin));

  const rows = await db.prepare(
    "SELECT from_uid, to_uid, is_super_like FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)"
  ).bind(auth.uid, targetUid, targetUid, auth.uid).all<{ from_uid: string; to_uid: string; is_super_like: number }>();

  // Both directions are separate rows, so a mutual like must report both flags.
  const list = rows.results || [];
  const mine = list.find((r) => r.from_uid === auth.uid);
  const theirs = list.find((r) => r.to_uid === auth.uid);
  return c.json({
    iLiked: Boolean(mine),
    likedMe: Boolean(theirs),
    superLike: Boolean(mine?.is_super_like || theirs?.is_super_like),
  }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/profile-view (POST), /api/profile-views (GET, DELETE)
// ---------------------------------------------------------------------------
export async function handleProfileView(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { targetUid?: string };
  const targetUid = body.targetUid;
  if (!targetUid || targetUid === auth.uid) return c.json({ error: "Invalid target" }, 400, corsHeaders(origin));

  const limited = await enforceLimit("profile-view", auth.uid, 600, 3600_000, origin);
  if (limited) return limited;

  await db.prepare(`
    INSERT OR REPLACE INTO profile_views (viewer_uid, target_uid, viewed_at)
    VALUES (?, ?, ?)
  `).bind(auth.uid, targetUid, nowIso()).run();

  // Only a real profile open counts as a spotlight tap; deck refreshes and
  // repeated fetches are collapsed to one tap per viewer/session/day.
  void recordSpotlightTap(targetUid, auth.uid).catch(() => {});

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleProfileViews(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const method = c.req.method;
  const origin = c.req.header("origin");
  const db = getDB();

  if (method === "GET") {
    const rows = await db.prepare(`
      SELECT p.uid, v.viewed_at
      FROM profile_views v JOIN profiles p ON p.uid = v.viewer_uid
      WHERE v.target_uid = ?
      ORDER BY v.viewed_at DESC LIMIT 100
    `).bind(auth.uid).all<{ uid: string; viewed_at: string }>();
    return c.json((rows.results || []).map((r) => ({
      viewerUid: r.uid,
      viewedAt: r.viewed_at,
    })), 200, corsHeaders(origin));
  }

  if (method === "DELETE") {
    await db.prepare("DELETE FROM profile_views WHERE target_uid = ?").bind(auth.uid).run();
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// Date safety plans: private to the owner; a user-triggered share link exposes
// only the time, venue label and check-in state, and expires after the date.
// ---------------------------------------------------------------------------
interface DateSafetyPlanRow {
  id: string;
  owner_uid: string;
  match_id: string;
  partner_uid: string;
  scheduled_at: string;
  venue_label: string;
  status: "planned" | "checked_in" | "cancelled";
  checked_in_at: string | null;
  share_expires_at: string | null;
  created_at: string;
  updated_at: string;
}

function mintDatePlanShareToken(): { token: string; hash: string } {
  const token = crypto.randomBytes(32).toString("base64url");
  return { token, hash: crypto.createHash("sha256").update(token).digest("hex") };
}

function datePlanStatus(row: Pick<DateSafetyPlanRow, "status" | "scheduled_at">): string {
  const checkInDueAt = Date.parse(row.scheduled_at) + 2 * 60 * 60_000;
  return row.status === "planned" && checkInDueAt < Date.now() ? "overdue" : row.status;
}

export async function handleDateSafetyPlans(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);
  const origin = c.req.header("origin");
  const db = getDB();

  if (c.req.method === "GET") {
    const params = new URL(c.req.url).searchParams;
    const requestedMatchId = params.get("matchId");
    const matchId = requestedMatchId === null ? null : requestedMatchId.trim();
    if (matchId !== null && !/^[A-Za-z0-9_-]{1,128}$/.test(matchId)) {
      return c.json({ error: "Invalid match" }, 400, corsHeaders(origin));
    }
    const rows = matchId
      ? await db.prepare(
        `SELECT id, owner_uid, match_id, partner_uid, scheduled_at, venue_label,
                status, checked_in_at, share_expires_at, created_at, updated_at
         FROM date_safety_plans WHERE owner_uid = ? AND match_id = ?
         ORDER BY scheduled_at DESC LIMIT 20`
      ).bind(auth.uid, matchId).all<DateSafetyPlanRow>()
      : await db.prepare(
        `SELECT id, owner_uid, match_id, partner_uid, scheduled_at, venue_label,
                status, checked_in_at, share_expires_at, created_at, updated_at
         FROM date_safety_plans WHERE owner_uid = ?
         ORDER BY scheduled_at DESC LIMIT 100`
      ).bind(auth.uid).all<DateSafetyPlanRow>();
    return c.json((rows.results || []).map((row) => ({
      id: row.id,
      matchId: row.match_id,
      scheduledAt: row.scheduled_at,
      venueLabel: row.venue_label,
      status: datePlanStatus(row),
      checkedInAt: row.checked_in_at,
      shareExpiresAt: row.share_expires_at,
      createdAt: row.created_at,
    })), 200, corsHeaders(origin));
  }

  if (c.req.method !== "POST") return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
  const limited = await enforceLimit("date-safety-plan", auth.uid, 10, 24 * 3600_000, origin);
  if (limited) return limited;

  const body = await c.req.json().catch(() => ({})) as { matchId?: unknown; scheduledAt?: unknown; venueLabel?: unknown };
  const matchId = typeof body.matchId === "string" ? body.matchId : "";
  const scheduledMs = typeof body.scheduledAt === "string" ? Date.parse(body.scheduledAt) : NaN;
  const now = Date.now();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(matchId)
      || !Number.isFinite(scheduledMs)
      || scheduledMs < now + 5 * 60_000
      || scheduledMs > now + 90 * 24 * 60 * 60_000) {
    return c.json({ error: "Choose a date between five minutes and 90 days from now." }, 400, corsHeaders(origin));
  }

  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  let pair: unknown;
  try { pair = match?.users ? JSON.parse(match.users) : null; } catch { pair = null; }
  if (!Array.isArray(pair) || pair.length !== 2 || !pair.includes(auth.uid)) {
    return c.json({ error: "A current match is required to create a date plan." }, 403, corsHeaders(origin));
  }
  const partnerUid = pair.find((uid) => uid !== auth.uid);
  if (typeof partnerUid !== "string") return c.json({ error: "Invalid match" }, 400, corsHeaders(origin));

  const venueLabel = typeof body.venueLabel === "string" ? body.venueLabel.trim().slice(0, 160) : "";
  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const scheduledAt = new Date(scheduledMs).toISOString();
  const shareExpiresAt = new Date(scheduledMs + 24 * 60 * 60_000).toISOString();
  const share = mintDatePlanShareToken();
  try {
    await db.prepare(
      `INSERT INTO date_safety_plans
         (id, owner_uid, match_id, partner_uid, scheduled_at, venue_label, status,
          share_token_hash, share_expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'planned', ?, ?, ?, ?)`
    ).bind(id, auth.uid, matchId, partnerUid, scheduledAt, venueLabel, share.hash, shareExpiresAt, createdAt, createdAt).run();
  } catch (error) {
    console.error("date safety plan insert failed:", error);
    return c.json({ error: "Could not save the date plan." }, 503, corsHeaders(origin));
  }

  return c.json({
    plan: { id, matchId, scheduledAt, venueLabel, status: "planned", checkedInAt: null, shareExpiresAt, createdAt },
    shareToken: share.token,
  }, 201, corsHeaders(origin));
}

export async function handleDateSafetyPlanAction(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);
  const origin = c.req.header("origin");
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return c.json({ error: "Date plan not found." }, 404, corsHeaders(origin));
  const action = c.req.param("action");
  if (!["check-in", "cancel", "share"].includes(action)) return c.json({ error: "Invalid action." }, 400, corsHeaders(origin));
  const limited = await enforceLimit(`date-safety-${action}`, auth.uid, 30, 24 * 3600_000, origin);
  if (limited) return limited;

  const db = getDB();
  const row = await db.prepare(
    `SELECT id, owner_uid, match_id, partner_uid, scheduled_at, venue_label,
            status, checked_in_at, share_expires_at, created_at, updated_at
     FROM date_safety_plans WHERE id = ? AND owner_uid = ?`
  ).bind(id, auth.uid).first<DateSafetyPlanRow>();
  if (!row) return c.json({ error: "Date plan not found." }, 404, corsHeaders(origin));
  if (action === "share") {
    if (row.status === "cancelled" || !row.share_expires_at || Date.parse(row.share_expires_at) <= Date.now()) {
      return c.json({ error: "This date plan can no longer be shared." }, 410, corsHeaders(origin));
    }
    const share = mintDatePlanShareToken();
    await db.prepare("UPDATE date_safety_plans SET share_token_hash = ?, updated_at = ? WHERE id = ? AND owner_uid = ?")
      .bind(share.hash, nowIso(), id, auth.uid).run();
    return c.json({ shareToken: share.token, shareExpiresAt: row.share_expires_at }, 200, corsHeaders(origin));
  }

  const nextStatus = action === "check-in" ? "checked_in" : "cancelled";
  const checkedInAt = action === "check-in" ? nowIso() : null;
  const result = await db.prepare(
    `UPDATE date_safety_plans SET status = ?, checked_in_at = ?,
       share_token_hash = CASE WHEN ? = 'cancelled' THEN NULL ELSE share_token_hash END,
       updated_at = ? WHERE id = ? AND owner_uid = ? AND status = 'planned'`
  ).bind(nextStatus, checkedInAt, nextStatus, nowIso(), id, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) {
    const latest = await db.prepare("SELECT status, checked_in_at FROM date_safety_plans WHERE id = ? AND owner_uid = ?")
      .bind(id, auth.uid).first<{ status: string; checked_in_at: string | null }>();
    if (action === "check-in" && latest?.status === "checked_in") {
      return c.json({ ok: true, status: latest.status, checkedInAt: latest.checked_in_at }, 200, corsHeaders(origin));
    }
    return c.json({ error: "This date plan has already ended." }, 409, corsHeaders(origin));
  }
  return c.json({ ok: true, status: nextStatus, checkedInAt }, 200, corsHeaders(origin));
}

export async function handlePublicDateSafetyPlan(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const token = new URL(c.req.url).searchParams.get("token") || "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return c.json({ error: "This share link is invalid or expired." }, 404, corsHeaders(origin));
  const db = getDB();
  const limit = await checkRateLimit(db, `date-plan-share:${clientIp(c)}`, 120, 60 * 60_000, true);
  if (limit) return c.json({ error: "Too many requests. Try again later." }, 429, corsHeaders(origin));
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const row = await db.prepare(
    `SELECT scheduled_at, venue_label, status, checked_in_at, share_expires_at
     FROM date_safety_plans WHERE share_token_hash = ? AND share_expires_at > ? AND status != 'cancelled' LIMIT 1`
  ).bind(hash, nowIso()).first<Pick<DateSafetyPlanRow, "scheduled_at" | "venue_label" | "status" | "checked_in_at" | "share_expires_at">>();
  if (row) {
    return c.json({
      kind: "date_safety",
      scheduledAt: row.scheduled_at,
      venueLabel: row.venue_label,
      status: datePlanStatus(row),
      checkedInAt: row.checked_in_at,
      expiresAt: row.share_expires_at,
    }, 200, { ...corsHeaders(origin), "Cache-Control": "no-store, private" });
  }

  const wellnessPlan = await db.prepare(
    `SELECT title, description, venue_url, custom_safety_items, share_expires_at
     FROM wellness_plans
     WHERE share_token_hash = ? AND share_expires_at > ? AND status = 'active'
     LIMIT 1`
  ).bind(hash, nowIso()).first<{
    title: string;
    description: string | null;
    venue_url: string | null;
    custom_safety_items: string | null;
    share_expires_at: string;
  }>();
  if (!wellnessPlan) return c.json({ error: "This share link is invalid or expired." }, 404, corsHeaders(origin));

  let customSafetyItems: string[] = [];
  try {
    const parsed: unknown = JSON.parse(wellnessPlan.custom_safety_items || "[]");
    if (Array.isArray(parsed)) customSafetyItems = parsed.filter((item): item is string => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 200));
  } catch { /* An invalid legacy list does not prevent sharing the plan itself. */ }
  const venueUrl = wellnessPlan.venue_url && /^https?:\/\//i.test(wellnessPlan.venue_url) ? wellnessPlan.venue_url : null;
  return c.json({
    kind: "wellness",
    title: wellnessPlan.title,
    description: wellnessPlan.description,
    venueUrl,
    customSafetyItems,
    status: "planned",
    expiresAt: wellnessPlan.share_expires_at,
  }, 200, { ...corsHeaders(origin), "Cache-Control": "no-store, private" });
}

// ---------------------------------------------------------------------------
// /api/report (POST)
// ---------------------------------------------------------------------------
export async function handleReport(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const limited = await enforceLimit("report", auth.uid, 20, 24 * 3600_000, origin, "Too many reports today. Please try again tomorrow.");
  if (limited) return limited;

  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as {
    targetUid?: string;
    reportedUid?: string;
    reason?: string;
    details?: string;
  };
  // Web/mobile send `reportedUid`; older callers used `targetUid`.
  const targetUid = body.targetUid || body.reportedUid;
  const reason = body.reason?.slice(0, 200);
  const details = body.details?.slice(0, 2000);

  if (!targetUid || !reason) return c.json({ error: "Invalid request" }, 400, corsHeaders(origin));

  await db.prepare(`
    INSERT INTO reports (reporter_uid, reported_uid, reason, details, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(auth.uid, targetUid, reason, details, nowIso()).run();
  // Reports create reviewable trust signals, never automatic account actions.
  // The case queue can prioritize repeat signals, while a human decision and
  // the appeal path remain the only route to an account-level action.
  if (targetUid !== auth.uid) {
    try {
      const normalizedReason = String(reason).toLowerCase();
      const signalCode = normalizedReason.includes("underage") ? "underage_report"
        : normalizedReason.includes("scam") || normalizedReason.includes("fraud") ? "scam_report"
        : normalizedReason.includes("threat") || normalizedReason.includes("harass") ? "safety_report"
        : "member_report";
      const open = await db.prepare("SELECT COUNT(*) AS count FROM reports WHERE reported_uid=? AND status='open'")
        .bind(targetUid).first<{ count: number }>();
      const severity = Math.min(5, signalCode === "underage_report" ? 5 : signalCode === "safety_report" ? 4 : 2 + Math.floor(Number(open?.count || 1) / 3));
      const detailsDigest = crypto.createHash("sha256").update(String(details || "")).digest("hex");
      await db.prepare("INSERT INTO moderation_signals(id,uid,source,signal_code,severity,evidence_hash,status,created_at) VALUES(?,?,'report',?,?,?,'open',?)")
        .bind(crypto.randomUUID(), targetUid, signalCode, severity, detailsDigest, nowIso()).run();
    } catch (error) {
      // Preserve report submission if the signal table is unavailable during a
      // rolling migration; the original report still reaches the review queue.
      console.warn("report trust signal could not be recorded:", error instanceof Error ? error.message : String(error));
    }
  }

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/appeal (POST) - public endpoint, goes to worker
// ---------------------------------------------------------------------------
export async function handleAppeal(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  const origin = c.req.header("origin");
  const body = await c.req.json().catch(() => ({})) as {
    reason?: string;
    details?: string;
    email?: string;
  };

  const reason = (body.reason || "").trim().slice(0, 500);
  const details = (body.details || "").trim().slice(0, 5000);
  if (!reason) return c.json({ error: "Reason required" }, 400, corsHeaders(origin));

  // The endpoint used to return `{ ok: true }` without persisting anything, so
  // no appeal ever reached the admin console.
  const email = auth?.email || body.email?.trim().slice(0, 320) || "unknown";

  // Anonymous and unlimited until now: anyone could POST here forever and grow
  // the appeals table without a single account.
  if (!auth) {
    const ipLimit = await enforceLimit("appeal-ip", clientIp(c), 8, 6 * 3600_000, origin, "Too many appeals from this network. Please try again later.");
    if (ipLimit) return ipLimit;
    const emailLimit = await enforceLimit("appeal-email", email, 5, 24 * 3600_000, origin, "Too many appeals for this address. Please try again tomorrow.");
    if (emailLimit) return emailLimit;
  }

  const db = getDB();
  await db.prepare(`
    INSERT INTO appeals (id, uid, email, reason, details, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'open', ?, ?)
  `).bind(crypto.randomUUID(), auth?.uid ?? null, email, reason, details, nowIso(), nowIso()).run();

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/export (GET)
// ---------------------------------------------------------------------------
export async function handleExport(c: AppContext): Promise<Response> {
  return handleAccountExport(c);
}

// ---------------------------------------------------------------------------
// /api/events (POST)
// ---------------------------------------------------------------------------
export async function handleEvents(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  // Events are fire-and-forget, accept even without auth
  const body = await c.req.json().catch(() => ({})) as {
    name?: string;
    page?: string;
    locale?: string;
    data?: Record<string, unknown>;
    events?: Array<{ name?: string; page?: string; locale?: string; data?: Record<string, unknown> }>;
  };

  // A queue in the client flushes several events per request, so a session that
  // swipes fifty profiles costs one POST instead of fifty.
  const incoming = Array.isArray(body.events) && body.events.length > 0
    ? body.events.slice(0, 50)
    : [body];

  const identity = auth?.uid || null;
  const db = getDB();
  const rl = await checkRateLimit(db, `events:${identity || clientIp(c)}`, identity ? 600 : 120, 3_600_000);
  if (!rl.allowed) return c.json({ ok: true, throttled: true });

  const rows: unknown[][] = [];
  for (const event of incoming) {
    const name = typeof event?.name === "string" ? event.name.trim().slice(0, 60) : "";
    // Event names end up in charts and in the ranker's feature list; anything
    // with punctuation or a space in it is a client bug or an attempt to
    // smuggle a payload through the name column.
    if (!name || !/^[a-z0-9][a-z0-9_.:-]*$/i.test(name)) continue;
    const page = typeof event.page === "string" ? event.page.trim().slice(0, 120) : null;
    const locale = typeof event.locale === "string" ? event.locale.trim().slice(0, 12) : null;
    let payload = "{}";
    try {
      payload = JSON.stringify(event.data || {}).slice(0, 2000);
    } catch {
      payload = "{}";
    }
    rows.push([identity, name, page, locale, payload, nowIso()]);
  }

  if (rows.length === 0) return c.json({ ok: true, stored: 0 });

  const values = rows.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
  await db.prepare(`INSERT INTO events (uid, name, page, locale, data, created_at) VALUES ${values}`)
    .bind(...rows.flat()).run();

  return c.json({ ok: true, stored: rows.length });
}

// ---------------------------------------------------------------------------
// /api/login-log (POST)
// ---------------------------------------------------------------------------
/**
 * Refines the device label of the login that was just recorded.
 *
 * The row itself is inserted by `recordLogin` when the session is minted, so a
 * client that knows its own make ("Android 15 · Meetzo 2.24.0") can pass it
 * here; it no longer creates the history. The endpoint used to be the only
 * writer, called from a Next.js route that cannot run on the Cloudflare Pages
 * export, which is why `login_logs` sat at zero rows while the security tab and
 * the admin country chart read them.
 */
export async function handleLoginLog(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as { device?: string };
  const device = body.device?.trim().slice(0, 200);

  if (device) {
    await db.prepare(
      `UPDATE login_logs SET device = ?
       WHERE id = (SELECT id FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 1)`
    ).bind(device, auth.uid).run();
  }

  // Return recent for new-device detection
  const recent = await db.prepare("SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 2").bind(auth.uid).all();
  return c.json({ ok: true, recent: recent.results || [] }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/feedback (POST)
// ---------------------------------------------------------------------------
export async function handleFeedback(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  const origin = c.req.header("origin");
  // Feedback can be anonymous (the `feedback.uid` column is NOT NULL, so use a
  // sentinel instead of null — this previously made every anonymous submit 500).
  const body = await c.req.json().catch(() => ({})) as {
    subject?: string;
    message?: string;
    imageUrl?: string;
    category?: string;
    email?: string;
    rating?: unknown;
    sourceScreen?: string;
    name?: string;
  };
  if (!body.message || !body.message.trim()) return c.json({ error: "Message required" }, 400, corsHeaders(origin));

  const contactEmail = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (contactEmail.length > 254 || (contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail))) {
    return c.json({ error: "Enter a valid email address." }, 400, corsHeaders(origin));
  }
  const category = (body.category || "general").trim().toLowerCase().slice(0, 48) || "general";
  const subject = (body.subject || (category !== "general" ? category : "Feedback")).trim().slice(0, 200);
  if (!auth && subject.toLowerCase().startsWith("support:") && !contactEmail) {
    return c.json({ error: "Enter an email address so support can reply." }, 400, corsHeaders(origin));
  }

  const rawRating = Number(body.rating);
  const rating = Number.isFinite(rawRating) && rawRating >= 1 && rawRating <= 5 ? Math.round(rawRating) : null;
  const platform = (c.req.header("x-meetzo-platform") || "web").trim().slice(0, 40);
  const appVersion = (c.req.header("x-app-version") || "").trim().slice(0, 40) || null;
  const deviceInfo = (c.req.header("x-device-info") || c.req.header("user-agent") || "").trim().slice(0, 180) || null;
  const sourceScreen = typeof body.sourceScreen === "string" ? body.sourceScreen.trim().slice(0, 80) : null;
  const priority = category === "bug" || category === "safety" || (rating !== null && rating <= 2) ? "high" : "normal";

  const limited = await enforceLimit("feedback", auth?.uid || clientIp(c), 10, 24 * 3600_000, origin, "Too many messages today. Please try again tomorrow.");
  if (limited) return limited;

  const db = getDB();
  let senderName = typeof body.name === "string" ? body.name.trim().slice(0, 80) : null;
  let profileEmail: string | null = null;
  if (auth?.uid) {
    const profile = await db
      .prepare("SELECT full_name, email FROM profiles WHERE uid = ?")
      .bind(auth.uid)
      .first<{ full_name: string | null; email: string | null }>();
    if (profile?.full_name) senderName = profile.full_name;
    if (profile?.email) profileEmail = profile.email;
  }

  const stamp = nowIso();
  await db.prepare(`
    INSERT INTO feedback (
      id, uid, email, sender_name, subject, message, image_url,
      category, rating, platform, app_version, device_info, source_screen, priority,
      status, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
  `).bind(
    crypto.randomUUID(),
    auth?.uid || "anonymous",
    auth?.email || profileEmail || contactEmail || null,
    senderName || null,
    subject,
    body.message.trim().slice(0, 5000),
    body.imageUrl?.slice(0, 2000) || null,
    category,
    rating,
    platform,
    appVersion,
    deviceInfo,
    sourceScreen,
    priority,
    stamp,
    stamp,
  ).run();

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/account (DELETE / POST /api/account/delete) — 180-day deletion request with 30-day self-reactivation
// ---------------------------------------------------------------------------
export const ACCOUNT_DELETION_GRACE_DAYS = ACCOUNT_RETENTION_DAYS;

export async function handleAccountDelete(c: AppContext): Promise<Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();

  let reason: string | null = null;
  if (c.req.method === "POST") {
    const body = (await c.req.json().catch(() => ({}))) as { proof?: unknown; reason?: unknown };
    const email = String(auth.email || "").trim().toLowerCase();
    if (!email || !verifyOtpProof(email, body?.proof)) {
      return c.json(
        { error: "Confirm with the code emailed to you before requesting account deletion." },
        403,
        corsHeaders(origin),
      );
    }
    if (typeof body?.reason === "string" && body.reason.trim()) {
      reason = body.reason.trim().slice(0, 500);
    }
  }

  const now = nowIso();
  const scheduledFor = new Date(Date.now() + ACCOUNT_DELETION_GRACE_DAYS * 86_400_000).toISOString();
  const requestId = crypto.randomUUID();
  const email = String(auth.email || "").trim().toLowerCase() || null;

  try {
    await db.batch([
      db.prepare(`
        UPDATE profiles
        SET deletion_requested_at = ?,
            deletion_scheduled_at = ?,
            token_version = COALESCE(token_version, 0) + 1,
            updated_at = ?
        WHERE uid = ?
      `).bind(now, scheduledFor, now, auth.uid),
      db.prepare(`
        INSERT INTO account_deletion_requests
          (id, uid, email, reason, status, requested_at, scheduled_for, cancelled_at, executed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'pending', ?, ?, NULL, NULL, ?, ?)
        ON CONFLICT(uid) DO UPDATE SET
          email = COALESCE(excluded.email, account_deletion_requests.email),
          reason = COALESCE(excluded.reason, account_deletion_requests.reason),
          status = 'pending',
          requested_at = excluded.requested_at,
          scheduled_for = excluded.scheduled_for,
          cancelled_at = NULL,
          executed_at = NULL,
          updated_at = excluded.updated_at
      `).bind(requestId, auth.uid, email, reason, now, scheduledFor, now, now),
      db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE uid = ? AND revoked_at IS NULL").bind(now, auth.uid),
    ]);
  } catch (error) {
    console.error("handleAccountDelete schedule error:", error);
    return c.json({ error: "Could not submit account deletion request" }, 500, corsHeaders(origin));
  }

  void createNotification({
    uid: auth.uid,
    category: "safety",
    kind: "company_deletion_scheduled",
    title: "Account Deletion Scheduled",
    body: `Your account is hidden from Meetzo and scheduled for permanent deletion on ${scheduledFor.slice(0, 10)}. Sign in within 30 days to reactivate. After that, contact support before the deletion date.`,
    url: "/settings",
    dedupeKey: `deletion-scheduled:${auth.uid}:${scheduledFor.slice(0, 10)}`,
    priority: 5,
    metadata: {
      official: true,
      highlight: true,
      badge: "Meetzo Official",
      accent: "amber",
      scheduledFor,
      graceDays: SELF_REACTIVATION_DAYS,
      retentionDays: ACCOUNT_DELETION_GRACE_DAYS,
    },
  }).catch(() => {});

  revokeLiveSessions([auth.uid], "account_pending_deletion");

  return c.json(
    {
      ok: true,
      scheduledDeletion: true,
      graceDays: SELF_REACTIVATION_DAYS,
      retentionDays: ACCOUNT_DELETION_GRACE_DAYS,
      deletionRequestedAt: now,
      deletionScheduledAt: scheduledFor,
    },
    200,
    corsHeaders(origin),
  );
}

/**
 * Permanently erases all media and database records for a member once their
 * 180-day deletion retention period has expired (or immediately when executed by
 * scheduled cleanup).
 */
export async function executePermanentAccountDeletion(
  db: D1DatabaseAdapter,
  targetUid: string,
): Promise<{ ok: boolean; erasedObjects: number; chatMatchIds?: string[]; status?: number; error?: string }> {
  const uid = String(targetUid || "").trim();
  if (!uid) return { ok: false, erasedObjects: 0, status: 400, error: "Invalid uid" };
  try {
    if (isAccountErasureHeld(uid)) return { ok: false, erasedObjects: 0, status: 409, error: "Account erasure is on hold." };
  } catch {
    return { ok: false, erasedObjects: 0, status: 503, error: "Could not check account holds. Please retry." };
  }

  // Remove uploaded objects before their database references. On storage
  // failure keep the account intact so the cleanup worker can retry safely.
  let erasedObjects = 0;
  try {
    erasedObjects = await deleteAccountMedia(uid);
  } catch (error) {
    console.error("executePermanentAccountDeletion media cleanup failed:", error instanceof Error ? error.name : "unknown");
    return { ok: false, erasedObjects: 0, status: 503, error: "Could not delete account media. Please retry." };
  }

  // One reward per handset has to survive account deletion, or delete-and-
  // recreate would reset it. Only a one-way device digest is kept, with no uid.
  await retainFraudSignalsOnDelete(db, uid);

  // An unlinkable stand-in for the person. Nothing that survives the
  // deletion may still carry their uid.
  const erasedUid = `erased:${crypto.createHash("sha256").update(uid).digest("hex").slice(0, 24)}`;
  let erasedMatchIds: string[] = [];
  try {
    // Capture the matches before the delete: the live chat process caches each
    // thread in memory, and without a purge it keeps replaying the erased
    // person's messages to the other participant.
    const matchRows = await db
      .prepare("SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)")
      .bind(uid)
      .all<{ id: string }>();
    erasedMatchIds = (matchRows.results || []).map((row) => row.id);

    await db.batch([
      // These records can belong to a match even when the erased member was
      // not the original caller or the person who enabled disappearing mode.
      // Remove them while the match row is still available to the subqueries.
      db.prepare("DELETE FROM call_metrics WHERE caller_uid = ? OR callee_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid, uid),
      db.prepare("DELETE FROM disappearing_messages_config WHERE enabled_by_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM video_call_recordings WHERE initiator_uid = ? OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(video_call_recordings.participant_uids_json) THEN video_call_recordings.participant_uids_json ELSE '[]' END) member WHERE member.type='text' AND member.value=?) OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(video_call_recordings.consent_given_json) THEN video_call_recordings.consent_given_json ELSE '[]' END) member WHERE member.type='text' AND member.value=?) OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid, uid, uid),
      // Remove message children before their messages. Replies have enforced
      // foreign keys; the other records must not outlive an erased thread.
      // Additional ecosystem tables holding account identifiers
      db.prepare("DELETE FROM account_deletion_requests WHERE uid = ?").bind(uid),
      db.prepare("UPDATE error_events SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM ab_metrics WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM ab_test_assignments WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM accessibility_profiles WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM account_analytics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM account_recovery_methods WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM activity_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM activity_feed WHERE actor_uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM activity_log WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM activity_rsvps WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM admin_users WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_coach_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_coach_preferences WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM ai_coach_sessions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM analytics_buffer WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM api_applications WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM api_usage WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM api_usage_metrics WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM app_performance_metrics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM app_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM authority_reports WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM brand_deals WHERE creator_uid = ? OR brand_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM breakup_support WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM call_history_summary WHERE uid = ? OR last_call_with_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM call_invites WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM call_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM call_quality_metrics WHERE uid = ? OR participant_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM call_recordings WHERE initiator_uid = ?").bind(uid),
      db.prepare("DELETE FROM call_sessions WHERE initiator_uid = ?").bind(uid),
      db.prepare("DELETE FROM call_signals WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM calls WHERE caller_uid = ? OR callee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM catfish_detections WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM centrality_scores WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM checkin_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM churn_predictions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_activities WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_memberships WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM circle_post_likes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_event_registrations WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM virtual_rooms WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_event_attendees WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM cm_actions WHERE target_uid = ? OR moderator_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM cm_authority_reports WHERE target_uid = ?").bind(uid),
      db.prepare("DELETE FROM cm_cases WHERE content_uid = ? OR reporter_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM coach_profiles WHERE user_uid = ?").bind(uid),
      db.prepare("DELETE FROM coach_session_feedback WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM coaching_activities WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM coaching_plans WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM comments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM commissions WHERE creator_uid = ? OR client_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM community_circles WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM community_connections WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_post_likes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_comments WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_posts WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_invitations WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM community_group_members WHERE uid = ? OR group_id IN (SELECT id FROM community_groups WHERE owner_uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM community_groups WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM compatibility_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM compatibility_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM compliance_records WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM conflict_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM connection_compatibility_reports WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM connection_conversation_checkins WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM connection_ghosting_nudges WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM connection_readiness_assessments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM connection_values_quizzes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM connections WHERE user1_uid = ? OR user2_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM content_moderation WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM content WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM content_likes WHERE user_uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM content_saves WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM content_shares WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM conversation_analyses WHERE uid = ? OR match_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM relationship_couple_invitations WHERE requester_uid = ? OR invitee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM relationship_couple_health_assessments WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM relationship_couple_conflict_events WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM relationship_couple_intimacy_checkins WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM relationship_couple_goals WHERE created_by = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM relationship_couple_checkin_sessions WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM relationship_couple_insights WHERE uid = ? OR couple_id IN (SELECT id FROM couples WHERE uid_a = ? OR uid_b = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM couples WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM coupon_redemptions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM coupon_usage WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM creator_analytics_cache WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM creator_analytics_snapshots WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM creator_content WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM creator_payouts WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM creator_profile_views WHERE creator_uid = ? OR viewer_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM creator_profiles WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM creator_revenue WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM creator_sessions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM creator_service_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM crisis_alerts WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM currency_transactions WHERE uid = ? OR related_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM custom_dashboards WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM data_subject_requests WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM date_check_ins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM date_debriefs WHERE owner_uid = ? OR partner_uid = ? OR uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM date_prep_plans WHERE user_uid = ? OR match_uid = ? OR uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM dating_coach_sessions WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM dating_concierges WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM developer_accounts WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM device_fingerprints WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM device_security_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM device_sync_states WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM digital_good_purchases WHERE buyer_uid = ? OR creator_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM digital_goods WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM emergency_alerts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM engagement_predictions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM event_attendees WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM event_sessions WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_ambassadors WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_group_chat_members WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_group_message_reads WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_group_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_group_poll_votes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_moderation_audit WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_moderation_queue WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_notification_digests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_notification_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_notifications WHERE uid = ? OR actor_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM expansion_push_devices WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_referrals WHERE referrer_uid = ? OR referred_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM expansion_referral_codes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_referral_rewards WHERE referrer_uid = ?").bind(uid),
      db.prepare("DELETE FROM expansion_user_moderation_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feature_usage WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_algorithm_signals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_collections WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_comment_reactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_items WHERE uid = ? OR source_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM feed_post_bookmarks WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_post_comments WHERE author_uid = ? OR deleted_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM feed_post_reactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_post_shares WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_post_views WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_posts WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_posts_fts WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feed_reports WHERE reporter_uid = ? OR resolved_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM flag_overrides WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM follows WHERE follower_uid = ? OR following_uid = ? OR target_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM fraud_signals WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM friend_connections WHERE requester_uid = ? OR addressee_uid = ? OR uid = ? OR friend_uid = ?").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM free_monthly_match_usage WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM friend_recommendations WHERE user_uid = ? OR target_uid = ? OR recommended_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM funnel_results WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM gamification_badges WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM gamification_events WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM generated_content WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM group_activities WHERE organizer_uid = ? OR host_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM group_chat_bans WHERE uid = ? OR banned_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM group_chat_call_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_calls WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_invites WHERE inviter_uid = ? OR invitee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM group_chat_links WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_media WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_members WHERE uid = ? OR invited_by_uid = ? OR inviter_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM group_chat_message_reactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_message_replies WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_messages WHERE sender_uid = ? OR deleted_by_uid = ? OR pinned_by_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM group_chat_messages_fts WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_poll_votes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_polls WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chat_reports WHERE reported_uid = ? OR reporter_uid = ? OR resolved_by_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM realtime_collab_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM group_chats WHERE creator_uid = ? OR owner_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM group_members WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM hashtag_follows WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM identity_verifications WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM in_app_notifications WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM intimacy_checkins WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM invoices WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM lifetime_value_predictions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM local_guide_applications WHERE uid = ? OR verified_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM local_guide_bookings WHERE traveler_uid = ?").bind(uid),
      db.prepare("DELETE FROM location_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM location_shares WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ltv_predictions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM marketplace_installs WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM marketplace_reviews WHERE buyer_uid = ? OR seller_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM marketplace_orders WHERE buyer_uid = ? OR seller_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM marketplace_listings WHERE seller_uid = ?").bind(uid),
      db.prepare("DELETE FROM marketplace_products WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM match_analyses WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM match_outcomes WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM match_predictions WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM match_quality_signals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM match_recommendations WHERE uid = ? OR recommended_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM match_success_predictions WHERE user1_uid = ? OR user2_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM mentorship_sessions WHERE mentor_uid = ? OR mentee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM message_analyses WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM message_insights WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM message_playbacks WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM mobile_engagement_score WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM mobile_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM moderation_appeals WHERE appellant_uid = ? OR reviewer_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM moderation_cases WHERE content_uid = ? OR reporter_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM moderation_queue WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM moderation_reports WHERE reporter_uid = ? OR reported_uid = ? OR reviewer_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM moderation_results WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM moderation_warnings WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM mood_entries WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM notification_digest_emails WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM notification_digest_scan_state WHERE last_uid = ?").bind(uid),
      db.prepare("DELETE FROM notification_digests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM oauth_auth_codes WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM oauth_tokens WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM payment_methods WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM pending_sync_changes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM personality_assessments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM personality_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM personality_matches WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM poll_votes WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM predictive_insights WHERE target_uid = ?").bind(uid),
      db.prepare("DELETE FROM predictive_signals WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM presence_config WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM presence_subscriptions WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM private_messages WHERE from_uid = ? OR to_uid = ? OR creator_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM profile_analyses WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM profile_reviews WHERE user_uid = ? OR reviewed_uid = ? OR uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM slow_dating_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM push_notifications_scheduled WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM recovery_tokens WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_insights WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_two_factor WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM two_factor_challenges WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_subscriptions WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM wallets WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_predictions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM safety_analyses WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_safety_profiles WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM safety_escalations WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM recommendation_feedback WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM safety_settings WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_plans WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_experiment_assignments WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_2fa WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM screen_time WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM relationship_health_assessments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM reel_comments WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM reel_likes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM reel_views WHERE viewer_uid = ?").bind(uid),
      db.prepare("DELETE FROM reels WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM relationship_advice WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM relationship_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM relationship_predictions WHERE uid = ? OR match_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM revenue_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM risk_alerts WHERE user_uid = ?").bind(uid),
      db.prepare("DELETE FROM safe_meetings WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM safety_alerts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_audit_log WHERE user_uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_badges WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_checkins WHERE user_uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_incidents WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM safety_reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM safety_risk_factors WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_score_history WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM safety_scores WHERE user_uid = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM sandboxes WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM security_challenges WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM security_events WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM slow_queries WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM smart_date_plan_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM smart_date_plans WHERE initiator_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM smart_date_ratings WHERE rater_uid = ? OR rated_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM smart_date_safety_check_ins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM social_activities WHERE user_uid = ? OR actor_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM social_circles WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM social_connections WHERE follower_uid = ? OR following_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM social_graph_edges WHERE source_uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM social_graph_stats WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM social_links WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM social_proof_signals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM social_recommendations WHERE uid = ? OR recommended_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM spotlight_features WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM spotlight_placements WHERE profile_uid = ?").bind(uid),
      db.prepare("DELETE FROM story_highlight_views WHERE viewer_uid = ?").bind(uid),
      db.prepare("DELETE FROM streaks WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM stream_chat WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM stream_viewers WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM subscribers WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM subscriptions WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM suspicious_activities WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM swipe_feedback WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM time_capsule_events WHERE actor_uid = ?").bind(uid),
      db.prepare("DELETE FROM time_capsules WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM tips WHERE fan_uid = ? OR creator_uid = ? OR uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM topic_follows WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM transactions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM translation_usage WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM travel_event_rsvps WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_events WHERE organizer_uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_group_members WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_groups WHERE creator_uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_match_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_matches WHERE local_uid = ? OR visitor_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM travel_mode_analytics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_plan_companions WHERE companion_uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_plans WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_recommendation_reviews WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_recommendation_saves WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_recommendations WHERE author_uid = ? OR verified_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM travel_safety_alerts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_safety_checkins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_trip_checkins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM travel_trips WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM turn_credentials WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_battle_passes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_boosts WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_challenges WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_currency WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_currency_balances WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_embeddings WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_integrations WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_interests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_inventory WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_levels WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_metrics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_prediction_profiles WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_presence WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_profile_vectors WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_quests WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_reward_redemptions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_risk_profiles WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_tournaments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_translation_glossary WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM user_translation_preferences WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM video_call_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM video_calls WHERE caller_uid = ? OR callee_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM users WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM verification_badges WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM verification_requests WHERE user_id = ? OR uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM verifications WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM video_date_feedback WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM video_dates WHERE initiator_uid = ?").bind(uid),
      db.prepare("DELETE FROM video_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_transactions WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM voice_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM voice_video_settings WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM xp_log WHERE user_id = ?").bind(uid),
      db.prepare("DELETE FROM message_replies WHERE sender_uid = ? OR user_id = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid, uid),
      db.prepare("DELETE FROM message_reactions WHERE uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)))").bind(uid, uid, uid),
      db.prepare("DELETE FROM message_read_receipts WHERE uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)))").bind(uid, uid, uid),
      db.prepare("DELETE FROM message_edits WHERE edited_by_uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)))").bind(uid, uid, uid),
      db.prepare("DELETE FROM message_mentions WHERE mentioned_uid = ? OR mentioned_by_uid = ? OR message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)))").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM voice_message_metadata WHERE message_id IN (SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)))").bind(uid, uid),
      db.prepare("DELETE FROM pinned_messages WHERE pinned_by_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM match_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?)").bind(uid),
      db.prepare("DELETE FROM matches WHERE user1_uid = ? OR user2_uid = ? OR uid_a = ? OR uid_b = ? OR matched_uid = ? OR uid = ?").bind(uid, uid, uid, uid, uid, uid),
      db.prepare("DELETE FROM swipes WHERE swiper_uid = ? OR target_uid = ? OR uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM swipe_rewind_usage WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM likes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM compliments WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM profile_views WHERE viewer_uid = ? OR target_uid = ? OR profile_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM login_logs WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM events WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM admin_roles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM feedback WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM appeals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM date_safety_plans WHERE owner_uid = ? OR partner_uid = ? OR user_id = ? OR uid = ?").bind(uid, uid, uid, uid),
      // Meetup plans and notifications are private member data. Remove the
      // account's copies, scrub its actor identity from other inboxes and keep
      // already-published community venues while unlinking their creator.
      db.prepare("DELETE FROM meetup_proposal_reminders WHERE uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM meetup_feedback WHERE uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM meetup_proposal_revisions WHERE actor_uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ? OR last_actor_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM meetup_availability WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM meetup_venue_favorites WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM meetup_calendar_tokens WHERE uid = ?").bind(uid),
      db.prepare("UPDATE meetup_proposals SET last_actor_uid = ? WHERE last_actor_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE meetup_venues SET created_by_uid = ? WHERE created_by_uid = ? AND status = 'published'").bind(erasedUid, uid),
      db.prepare("DELETE FROM meetup_venues WHERE created_by_uid = ?").bind(uid),
      // Couple spaces are shared with another member. Deleting the account ends
      // and removes the shared space so no half-orphaned relationship data is
      // left behind, including the partner's copies of its children.
      db.prepare("DELETE FROM couple_reminders WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_prompt_answers WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_checkins WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      // Couple Pulse is shared relationship data. Remove the deterministic
      // actions and both members' weekly check-ins before the parent space so
      // the purge is complete even when foreign-key enforcement is disabled.
      db.prepare("DELETE FROM couple_pulse_actions WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid),
      db.prepare("DELETE FROM couple_pulse_checkins WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_goals WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_memories WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_milestones WHERE created_by_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_activity WHERE actor_uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_ranking_opt_in WHERE uid = ? OR space_id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM couple_spaces WHERE id IN (SELECT space_id FROM couple_members WHERE uid = ?)").bind(uid),
      db.prepare("DELETE FROM couple_members WHERE uid = ? OR space_id NOT IN (SELECT id FROM couple_spaces)").bind(uid),
      db.prepare("DELETE FROM couple_calendar_tokens WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM notifications WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("UPDATE notifications SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM notification_preferences WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("UPDATE notification_broadcasts SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM match_request_email_daily WHERE recipient_uid = ?").bind(uid),
      db.prepare("DELETE FROM referrals WHERE referrer_uid = ? OR referred_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM referral_rewards WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM profile_devices WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM push_devices WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM mobile_devices WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM account_activity WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM profile_exports WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_sessions WHERE uid = ?").bind(uid),
      // Relationship-depth data contains member-authored prompts, access
      // grants, impressions, and private-media audit rows. Remove identifiable
      // actor records first, then the account-owned parent rows.
      db.prepare("UPDATE prompt_answer_flags SET reporter_uid = ? WHERE reporter_uid = ?").bind(null, uid),
      db.prepare("DELETE FROM profile_prompt_answers WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM photo_album_access_log WHERE actor_uid=? OR album_id IN (SELECT id FROM photo_albums WHERE uid=?)").bind(uid, uid),
      db.prepare("DELETE FROM photo_album_grants WHERE owner_uid=? OR grantee_uid=? OR album_id IN (SELECT id FROM photo_albums WHERE uid=?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM photo_album_items WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM photo_albums WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM icebreaker_uses WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM icebreaker_feedback WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM spotlight_exposures WHERE viewer_uid=? OR session_id IN (SELECT id FROM spotlight_sessions WHERE uid=?)").bind(uid, uid),
      db.prepare("DELETE FROM spotlight_taps WHERE viewer_uid=? OR session_id IN (SELECT id FROM spotlight_sessions WHERE uid=?)").bind(uid, uid),
      db.prepare("DELETE FROM spotlight_daily WHERE uid=?").bind(uid),
      db.prepare("DELETE FROM spotlight_sessions WHERE uid=?").bind(uid),
      // Ecosystem and privacy tables added in 2.31. Every one of them that
      // stores a Meetzo uid has to go (or become unlinkable) with the account;
      // otherwise deleting the profile leaves a trail behind. Support messages
      // go first because the ticket rows they point at are deleted next.
      db.prepare("DELETE FROM support_ticket_messages WHERE author_uid = ? OR ticket_id IN (SELECT id FROM support_tickets WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM support_tickets WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM event_interest_votes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM event_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM event_rsvps WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM speed_date_votes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM speed_date_rounds WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM speed_date_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_members WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM compatibility_feedback WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM experiment_assignments WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM experiment_events WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM profile_verification_requests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM scheduled_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_privacy_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM saved_profiles WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM trusted_contacts WHERE owner_uid = ? OR uid = ? OR contact_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM dating_pause_notices WHERE uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM dating_pause_current WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM dating_pauses WHERE uid = ?").bind(uid),
      // Feature tables keep user-owned content, safety data, credentials and
      // analytics. Remove it with the account; remove children before owners.
      db.prepare("DELETE FROM chat_folder_members WHERE folder_id IN (SELECT id FROM chat_folders WHERE uid = ?) OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM chat_folders WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM chat_themes WHERE uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM chat_exports WHERE uid = ? OR match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid),
      db.prepare("DELETE FROM ai_profile_analyses WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_conversation_starters WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_content_moderation WHERE uid = ? OR reviewer_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM ai_notification_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_photo_analyses WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_personality_assessments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_coaching_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ai_match_predictions WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM ai_compatibility_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM compatibility_analyses WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM question_match_scores WHERE uid_a = ? OR uid_b = ?").bind(uid, uid),
      db.prepare("DELETE FROM gamification_activity_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM advanced_match_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM discovery_feed_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_match_answers WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_personality_results WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM video_speed_dating_participants WHERE uid = ? OR event_id IN (SELECT id FROM video_speed_dating_events WHERE host_uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM video_speed_dating_rounds WHERE uid_a = ? OR uid_b = ? OR event_id IN (SELECT id FROM video_speed_dating_events WHERE host_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM video_speed_dating_events WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM video_profile_likes WHERE uid = ? OR video_id IN (SELECT id FROM video_profiles WHERE uid = ?)").bind(uid, uid),
      db.prepare("DELETE FROM video_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM story_views WHERE viewer_uid = ? OR author_uid = ? OR story_id IN (SELECT id FROM stories WHERE uid = ? OR author_uid = ?)").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM story_replies WHERE sender_uid = ? OR author_uid = ? OR story_id IN (SELECT id FROM stories WHERE uid = ? OR author_uid = ?)").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM story_highlights WHERE uid = ? OR author_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM stories WHERE uid = ? OR author_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM story_close_friends WHERE owner_uid = ? OR friend_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM live_stream_chat WHERE sender_uid = ? OR uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM live_stream_gifts WHERE sender_uid = ? OR recipient_uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM live_stream_viewers WHERE viewer_uid = ? OR uid = ? OR stream_id IN (SELECT id FROM live_streams WHERE host_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM live_streams WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM user_achievements WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_challenge_progress WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_streaks WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_badges WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_wallets WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM wallet_transactions WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_purchases WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM leaderboard_entries WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_claimed_rewards WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_season_progress WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_virtual_gift_inventory WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_safety_interactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_safety_scores WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM date_checkins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM date_location_shares WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM emergency_contacts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM sos_alerts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM background_checks WHERE uid = ? OR paid_by_uid = ? OR user_id = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM consent_records WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM retention_trigger_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM retention_jurisdictions WHERE uid = ?").bind(uid),
      // Data Governance: the member's consent ledger, denormalized preferences,
      // DSAR requests and their communications, and export jobs all go with the
      // account. The compliance audit trail is retained for regulatory review
      // but detached with the same unlinkable stand-in as the other ledgers.
      db.prepare("DELETE FROM consent_history WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM consent_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM dsar_communications WHERE sender_uid = ? OR recipient_uid = ? OR dsar_id IN (SELECT id FROM dsar_requests WHERE uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM dsar_requests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM data_export_jobs WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM legal_hold_entities WHERE entity_type = 'user' AND entity_id = ?").bind(uid),
      db.prepare("UPDATE processing_register SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE compliance_audit_log SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE compliance_audit_log SET target_uid = ? WHERE target_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM safety_pattern_alerts WHERE target_uid = ? OR source_uid = ? OR assigned_moderator_uid = ?").bind(uid, uid, uid),
      db.prepare("DELETE FROM video_verifications WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM api_keys WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM admin_api_keys WHERE owner_uid = ?").bind(uid),
      db.prepare("UPDATE admin_api_keys SET created_by = ? WHERE created_by = ?").bind(erasedUid, uid),
      db.prepare("UPDATE admin_api_keys SET revoked_by = ? WHERE revoked_by = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM webhook_deliveries WHERE subscription_id IN (SELECT id FROM webhook_subscriptions WHERE uid = ?)").bind(uid),
      db.prepare("DELETE FROM webhook_subscriptions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM third_party_integrations WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM oauth_authorization_codes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM oauth_access_tokens WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM developer_applications WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM analytics_events WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM feature_flag_evaluations WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM segment_memberships WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_lifecycle_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM admin_dashboard_layouts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_accessibility_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM content_accessibility_metadata WHERE uid = ? OR reviewed_by_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_inclusive_language_feedback WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM accessibility_training_records WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM query_performance_logs WHERE uid = ?").bind(uid),
      db.prepare("UPDATE accessibility_audits SET conducted_by_uid = ? WHERE conducted_by_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE accessibility_issues SET assigned_to_uid = ? WHERE assigned_to_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE accessibility_issues SET fixed_by_uid = ? WHERE fixed_by_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM asset_optimization_jobs WHERE requested_by_uid = ?").bind(uid),
      db.prepare("DELETE FROM at_compatibility_tests WHERE tested_by_uid = ?").bind(uid),
      db.prepare("UPDATE community_moderation_queue SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM date_plan_checkins WHERE checked_by_uid = ? OR plan_id IN (SELECT id FROM date_plans WHERE host_uid = ? OR target_uid = ?)").bind(uid, uid, uid),
      db.prepare("DELETE FROM group_match_invitations WHERE inviter_uid = ? OR invitee_uid = ? OR group_match_id IN (SELECT id FROM group_matches WHERE initiator_uid = ? OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(group_matches.member_uids_json) THEN group_matches.member_uids_json ELSE '[]' END) member WHERE member.type='text' AND member.value=?))").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM group_matches WHERE initiator_uid = ? OR EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(group_matches.member_uids_json) THEN group_matches.member_uids_json ELSE '[]' END) member WHERE member.type='text' AND member.value=?)").bind(uid, uid),
      db.prepare("DELETE FROM mentorship_requests WHERE mentor_uid = ? OR mentee_uid = ?").bind(uid, uid),
      db.prepare("UPDATE moderation_actions SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE moderation_actions SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE profile_verification_requests SET reviewer_uid = ? WHERE reviewer_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM profile_stats WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM swipe_rewind_usage_log WHERE uid = ? OR source_uid = ?").bind(uid, uid),
      db.prepare("UPDATE video_verifications SET moderator_uid = ? WHERE moderator_uid = ?").bind(erasedUid, uid),
      // Later ecosystem modules use their own tables for account-linked data.
      // Keep every uid-bearing row in the same erasure pass as the core data.
      db.prepare("UPDATE admin_audit_log SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE email_log SET sender_uid = ? WHERE sender_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE payu_orders SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE admin_audit_log_extended SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      db.prepare("DELETE FROM advanced_search_sessions WHERE uid = ? OR clicked_result_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM ai_conversation_suggestions WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM ai_matching_signals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM album_access_audit WHERE owner_uid = ? OR accessor_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM api_health_metrics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM app_subscriptions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_event_rsvps WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_comments WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_post_reactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_posts WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM circle_events WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM community_members WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM community_post_likes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM community_post_reactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM community_posts WHERE author_uid = ?").bind(uid),
      db.prepare("DELETE FROM content_recommendation_logs WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM data_export_requests WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM data_exports WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM date_plans WHERE host_uid = ? OR target_uid = ? OR user_id = ? OR uid_a = ? OR uid_b = ? OR planner_uid = ?").bind(uid, uid, uid, uid, uid, uid),
      db.prepare("DELETE FROM event_checkins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM ecosystem_events WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM event_message_backups WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM feature_flag_evaluation_log WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM gift_inventories WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM gift_inventory WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM gift_transactions WHERE sender_uid = ? OR recipient_uid = ? OR from_uid = ? OR to_uid = ?").bind(uid, uid, uid, uid),
      db.prepare("DELETE FROM gift_transfers WHERE sender_uid = ? OR receiver_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM group_challenge_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM loyalty_achievements WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM loyalty_balances WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM loyalty_transactions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM match_analytics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM match_feedback WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM match_improvement_logs WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM mentor_profiles WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM mood_checkins WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM notification_preferences_advanced WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM platform_experiment_assignments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM priority_match_requests WHERE uid = ? OR target_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM profile_analytics WHERE uid = ? OR viewer_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM profile_backup_tokens WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM profile_completeness_scores WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM profile_mutes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM rate_limit_usage WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM relationship_health WHERE uid = ? OR partner_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM saved_search_filters WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM sent_gifts WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM spotlight_analytics WHERE viewer_uid = ? OR profile_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM trust_scores WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_activity_log WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_engagement_metrics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_matching_experiments WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_matching_preferences WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_preferences WHERE uid = ? OR user_id = ?").bind(uid, uid),
      db.prepare("DELETE FROM user_settings WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_session_analytics WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_wellness_plans WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_wellness_progress WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_event_participants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_event_sessions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_event_waitlist WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_events WHERE host_uid = ?").bind(uid),
      db.prepare("DELETE FROM virtual_gift_transactions WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM virtual_gifts_sent WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM wellness_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM wellness_plans WHERE uid = ?").bind(uid),
      db.prepare("UPDATE admin_feature_flags SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE platform_flag_changes SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      // Communities, events and speed-date sessions outlive the host: keeping
      // them is better than deleting other members' history, so the owner is
      // replaced by the same unlinkable stand-in used for the ledgers.
      db.prepare("UPDATE circles SET owner_uid = ? WHERE owner_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE community_events SET host_uid = ? WHERE host_uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE speed_date_sessions SET host_uid = ? WHERE host_uid = ?").bind(erasedUid, uid),
      // Trust-and-safety rows are retained for aggregate review, but the uid
      // is detached so the signal cannot be tied back to the deleted person.
      db.prepare("UPDATE moderation_signals SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE moderation_audit SET actor_uid = ? WHERE actor_uid = ?").bind(erasedUid, uid),
      // The payment ledger is kept for accounting, tax and chargeback defence,
      // but the row is detached from the person: the uid becomes an unlinkable
      // digest of itself, so nothing in `payments` still points at a name,
      // mailbox or profile.
      db.prepare("UPDATE payments SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      // The fulfilment ledger and the refund requests point at the same person
      // and are kept for the same reasons, so they are detached the same way.
      // Detaching only `payments` left the uid recoverable from these two.
      db.prepare("UPDATE payment_fulfillments SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE refund_requests SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      // Pair data goes with the swipes and the likes it sits beside.
      db.prepare("DELETE FROM unmatch_events WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
      // The Telegram bridge kept the person's messages and their display name.
      db.prepare("DELETE FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
      db.prepare("DELETE FROM telegram_group_joins WHERE user_id IN (SELECT telegram_id FROM profiles WHERE uid = ? AND telegram_id IS NOT NULL)").bind(uid),
      db.prepare("DELETE FROM telegram_group_admins WHERE user_id IN (SELECT telegram_id FROM profiles WHERE uid = ? AND telegram_id IS NOT NULL)").bind(uid),
      db.prepare("DELETE FROM telegram_state WHERE telegram_id IN (SELECT telegram_id FROM profiles WHERE uid = ? AND telegram_id IS NOT NULL)").bind(uid),
      db.prepare("UPDATE telegram_group_bans SET by_uid = ? WHERE by_uid = ?").bind(erasedUid, uid),
      // An outstanding native OAuth handoff could otherwise issue a session
      // after the profile has been erased. Delete its one-use codes with it.
      db.prepare("DELETE FROM google_oauth_handoffs WHERE uid = ?").bind(uid),
      // Mobile offline sync, realtime collaboration and the remaining
      // expansion tables. Personal rows are deleted; audit/log rows are
      // detached with the same unlinkable stand-in as the other ledgers.
      db.prepare("DELETE FROM collaboration_messages WHERE sender_uid = ?").bind(uid),
      db.prepare("DELETE FROM collaboration_rooms WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM device_registry WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM local_versions WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM offline_entities WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM offline_entity_changes WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM offline_operation_receipts WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM offline_conflict_proposals WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM sync_operations WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM sync_operation_feed WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM sync_client_state WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM sync_entity_versions WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM sync_write_context WHERE owner_uid = ?").bind(uid),
      db.prepare("DELETE FROM member_coach_insights WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM subscription_billing_sources WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM subscription_billing_grants WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM subscription_billing_reviews WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM search_index WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM user_safety_settings WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM webhook_deliveries WHERE webhook_id IN (SELECT id FROM webhooks WHERE uid = ?)").bind(uid),
      db.prepare("DELETE FROM webhooks WHERE uid = ?").bind(uid),
      db.prepare("DELETE FROM accessibility_profiles WHERE uid = ?").bind(uid),
      db.prepare("UPDATE accessibility_audits SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE accessibility_metrics SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE content_moderation_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE ml_inference_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare("UPDATE voice_command_logs SET uid = ? WHERE uid = ?").bind(erasedUid, uid),
      db.prepare(`DELETE FROM durable_jobs WHERE kind='billing_notification'
        AND json_extract(CASE WHEN json_valid(payload_json) THEN payload_json ELSE '{}' END,'$.toUid')=?`).bind(uid),
      db.prepare("DELETE FROM profiles WHERE uid = ?").bind(uid),
    ]);
  } catch (error) {
    console.error("handleAccountDelete error:", error);
    return { ok: false, erasedObjects, status: 500, error: "Could not delete account" };
  }

  // The Telegram bot keeps a state per chat: the linked account, a token for
  // it, and the onboarding draft (name, city, photos, bio). All of that
  // belongs to the person who asked for their data to be erased, and the
  // account link points at a profile that no longer exists — so the state
  // goes back to "nothing linked".
  try {
    const telegramStates = await db
      .prepare("SELECT telegram_id FROM telegram_state WHERE state LIKE ?")
      .bind(`%"${uid}"%`)
      .all<{ telegram_id: string }>();
    for (const row of telegramStates.results || []) {
      await db
        .prepare("UPDATE telegram_state SET state = ?, updated_at = ? WHERE telegram_id = ?")
        .bind(JSON.stringify({ step: "idle" }), nowIso(), row.telegram_id)
        .run();
    }
  } catch (error) {
    console.warn(
      "handleAccountDelete telegram state cleanup failed:",
      error instanceof Error ? error.message : error,
    );
  }

  await purgeChatThreads(erasedMatchIds);
  // The erased person's own sockets: without this their still-open chat
  // connection keeps receiving partner messages for the life of the process.
  revokeLiveSessions([uid], "account_deleted");

  return { ok: true, erasedObjects, chatMatchIds: erasedMatchIds };
}


let deletionSweepCursor: { scheduled_for: string; uid: string } | null = null;
export async function processDueAccountDeletions(nowMs = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const stamp = new Date(nowMs).toISOString();
  try {
    const cursor = deletionSweepCursor;
    const due = await db.prepare(`SELECT uid,scheduled_for FROM account_deletion_requests
      WHERE status='pending' AND datetime(scheduled_for)<=datetime(?)
        AND (? IS NULL OR scheduled_for>? OR (scheduled_for=? AND uid>?))
      ORDER BY scheduled_for,uid LIMIT 25`)
      .bind(stamp, cursor?.scheduled_for ?? null, cursor?.scheduled_for ?? null,
        cursor?.scheduled_for ?? null, cursor?.uid ?? "").all<{ uid: string; scheduled_for: string }>();
    // Held requests remain pending. Advance the cursor so they cannot starve
    // later requests, then wrap around to revisit them on a subsequent sweep.
    const rows = due.results || [];
    deletionSweepCursor = rows.length === 25 ? rows[rows.length - 1] : null;
    let count = 0;
    let degraded = false;
    for (const row of rows) {
      const res = await executePermanentAccountDeletion(db, row.uid);
      if (res.ok) count++;
      else if (res.status !== 409) degraded = true;
    }
    return { count, degraded };
  } catch (error) {
    console.warn("[account_deletion_sweep]", error instanceof Error ? error.name : "unknown");
    return { count: 0, degraded: true };
  }
}

// ---------------------------------------------------------------------------
// /api/admin/* (admin-only routes)
// ---------------------------------------------------------------------------
/**
 * Uids configured through ADMIN_UIDS are the console owners. Read dynamically
 * via `configuredOwnerUids()` from `adminAccess.ts` so rotated env/tests sync.
 */

async function requireAdmin(c: AppContext): Promise<{ uid: string; role: string } | Response> {
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  // Resolves the live role for sessions and the key's effective role (live
  // role capped by the key's declared role) for admin API key requests.
  const role = await getAdminRole(auth.uid);
  if (!role) return c.json({ error: "Forbidden" }, 403);

  return { uid: auth.uid, role };
}

/**
 * Moderation rights. Migration 0017 defines `manager` as the moderation role
 * ("manager = moderation"), so a granted manager must be able to act on reports,
 * appeals and user status — only viewers are read-only. Team management stays
 * admin/owner-only via its own check in handleAdminTeam.
 */
function canManage(role: string): boolean {
  return role === "owner" || role === "admin" || role === "manager";
}

/**
 * Granting/revoke console access. Deliberately narrower than `canManage`: a
 * moderation manager must not be able to promote themselves or others.
 */
function canManageTeam(role: string): boolean {
  return role === "owner" || role === "admin";
}

/**
 * Granular gate for the console ecosystem. The role passed here is the one the
 * API resolved for the caller; the permission matrix lives in admin_permissions
 * (overrides) over DEFAULT_ROLE_PERMISSIONS, and the owner is always allowed.
 */
export async function requirePermission(
  c: AppContext,
  permission: PermissionKey,
): Promise<{ uid: string; role: string } | Response> {
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;
  const allowed = await hasPermission(getDB(), result.role, permission);
  if (!allowed) {
    return c.json({ error: "Insufficient permissions", permission }, 403, corsHeaders(c.req.header("origin")));
  }
  return result;
}

export async function handleAdminCheck(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;
  return c.json({ admin: true, role: result.role }, 200, corsHeaders(origin));
}

export async function handleAdminStats(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "overview.view");
  if (result instanceof Response) return result;

  const db = getDB();
  const counts = await db.batch([
    db.prepare("SELECT COUNT(*) AS c FROM profiles"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM matches"),
    db.prepare("SELECT COUNT(*) AS c FROM messages"),
    db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS c FROM feedback WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS c FROM feedback"),
    db.prepare("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COALESCE(SUM(CASE WHEN (status IN ('captured','partially_refunded','refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS c FROM payments WHERE status IN ('captured','partially_refunded','refunded') OR amount < 0"),
  ]);

  const n = (i: number): number => Number(counts[i].results?.[0]?.c ?? 0);

  // `users`/`newToday`/`openReports` etc. are what the admin dashboards read;
  // the older `usersTotal`/`usersToday` keys are kept for the Next.js probes.
  return c.json({
    users: n(0),
    newToday: n(1),
    matches: n(3),
    messages: n(4),
    openReports: n(5),
    openFeedback: n(6),
    totalFeedback: n(7),
    usersTotal: n(0),
    usersToday: n(1),
    usersWeek: n(2),
    matchesTotal: n(3),
    swipesToday: n(8),
    revenueTotal: n(9),
  }, 200, corsHeaders(origin));
}

export async function handleAdminAnalytics(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "analytics.view");
  if (result instanceof Response) return result;

  const db = getDB();
  const count = async (sql: string, ...args: unknown[]): Promise<number> => {
    try {
      const row = await db.prepare(sql).bind(...args).first<{ c: number }>();
      return Number(row?.c ?? 0);
    } catch {
      return 0;
    }
  };
  const all = async <T>(sql: string, ...args: unknown[]): Promise<T[]> => {
    try {
      const rows = await db.prepare(sql).bind(...args).all<T>();
      return rows.results || [];
    } catch {
      return [];
    }
  };

  const [daily, hourly, topPaths, statusRows, countries, msRow] = await Promise.all([
    all<{ day: string; total: number; errors: number }>(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS total,
              SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors
       FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-30 day')
       GROUP BY day ORDER BY day`,
    ),
    all<{ hour: string; total: number }>(
      `SELECT substr(created_at, 1, 13) AS hour, COUNT(*) AS total
       FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-24 hour')
       GROUP BY hour ORDER BY hour`,
    ),
    all<{ path: string; count: number }>(
      `SELECT path, COUNT(*) AS count FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-7 day')
       GROUP BY path ORDER BY count DESC LIMIT 10`,
    ),
    all<{ klass: number; c: number }>(
      `SELECT status / 100 AS klass, COUNT(*) AS c FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-7 day')
       GROUP BY klass`,
    ),
    all<{ name: string; count: number }>(
      `SELECT COALESCE(country, 'unknown') AS name, COUNT(*) AS count FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-30 day')
       GROUP BY country ORDER BY count DESC LIMIT 10`,
    ),
    db.prepare(
      `SELECT COALESCE(AVG(ms), 0) AS avg, COALESCE(MAX(ms), 0) AS max FROM traffic_log
       WHERE datetime(created_at) >= datetime('now', '-7 day')`,
    ).first<{ avg: number; max: number }>().catch(() => null),
  ]);

  const statusClasses: Record<string, number> = { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 };
  for (const row of statusRows) {
    const key = `${row.klass}xx`;
    if (key in statusClasses) statusClasses[key] = Number(row.c);
  }

  const [
    usersTotal, usersToday, users7d, users30d, active24h, active7d, onlineNow,
    premium, verified, banned, swipesTotal, swipes24h, swipes7d, superLikes,
    matchesTotal, matches7d, viewsTotal, views7d, compliments, reports,
    revenue, messages,
  ] = await Promise.all([
    count("SELECT COUNT(*) AS c FROM profiles"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-30 day')"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime('now', '-1 day')"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime('now', '-7 day')"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime('now', '-5 minute')"),
    count(`SELECT COUNT(*) AS c FROM profiles
           WHERE plan_tier != 'free' AND premium_status = 'active'
             AND (premium_expires_at IS NULL OR datetime(premium_expires_at) > datetime('now'))`),
    count("SELECT COUNT(*) AS c FROM profiles WHERE verified = 'verified'"),
    count("SELECT COUNT(*) AS c FROM profiles WHERE moderation_status = 'banned'"),
    count("SELECT COUNT(*) AS c FROM swipes"),
    count("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    count("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    count("SELECT COUNT(*) AS c FROM likes WHERE is_super_like = 1"),
    count("SELECT COUNT(*) AS c FROM matches"),
    count("SELECT COUNT(*) AS c FROM matches WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    count("SELECT COUNT(*) AS c FROM profile_views"),
    count("SELECT COUNT(*) AS c FROM profile_views WHERE datetime(viewed_at) >= datetime('now', '-7 day')"),
    count("SELECT COUNT(*) AS c FROM compliments"),
    count("SELECT COUNT(*) AS c FROM reports"),
    count("SELECT COALESCE(SUM(CASE WHEN (status IN ('captured','partially_refunded','refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS c FROM payments WHERE status IN ('captured','partially_refunded','refunded') OR amount < 0"),
    count("SELECT COUNT(*) AS c FROM messages"),
  ]);

  const [byGender, byCountry] = await Promise.all([
    all<{ name: string; count: number }>(
      `SELECT COALESCE(gender, 'unknown') AS name, COUNT(*) AS count
       FROM profiles GROUP BY gender ORDER BY count DESC`,
    ),
    all<{ name: string; count: number }>(
      `SELECT COALESCE(country, 'unknown') AS name, COUNT(*) AS count
       FROM login_logs GROUP BY country ORDER BY count DESC LIMIT 10`,
    ),
  ]);

  let r2Objects = 0;
  let r2Bytes = 0;
  try {
    // Photos are stored as `<photosDir>/<uid>/<file>` and
    // `<photosDir>/chat/<uid>/<file>`, so a top-level scan counted the user
    // *directories* (0 files, directory sizes) and the console always reported
    // an empty media bucket.
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === ".meta") continue;
        const child = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(child);
        } else if (entry.isFile()) {
          r2Objects += 1;
          r2Bytes += fs.statSync(child).size;
          if (r2Objects >= 100_000) return;
        }
      }
    };
    walk(config.photosDir);
  } catch {
    // photos directory may not exist yet
  }
  let d1Bytes: number | null = null;
  let d1Tables: number | null = null;
  try {
    d1Bytes = fs.statSync(config.dbPath).size;
    const t = await db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'").first<{ c: number }>();
    d1Tables = Number(t?.c ?? 0);
  } catch {
    d1Bytes = null;
  }

  const telegramGroups = await count("SELECT COUNT(*) AS c FROM telegram_groups");
  const telegramLinked = await count("SELECT COUNT(*) AS c FROM profiles WHERE telegram_id IS NOT NULL AND telegram_id != ''");

  return c.json({
    generatedAt: nowIso(),
    traffic: {
      last24h: await count("SELECT COUNT(*) AS c FROM traffic_log WHERE datetime(created_at) >= datetime('now', '-1 day')"),
      last7d: await count("SELECT COUNT(*) AS c FROM traffic_log WHERE datetime(created_at) >= datetime('now', '-7 day')"),
      last30d: await count("SELECT COUNT(*) AS c FROM traffic_log WHERE datetime(created_at) >= datetime('now', '-30 day')"),
      daily,
      hourly,
      topPaths,
      statusClasses,
      countries,
      avgMs: Math.round(Number(msRow?.avg ?? 0)),
      maxMs: Number(msRow?.max ?? 0),
    },
    users: {
      total: usersTotal,
      newToday: usersToday,
      new7d: users7d,
      new30d: users30d,
      active24h,
      active7d,
      onlineNow,
      premium,
      verified,
      banned,
      byGender,
      byCountry,
    },
    engagement: {
      swipesTotal,
      swipes24h,
      swipes7d,
      superLikes,
      matchesTotal,
      matches7d,
      profileViewsTotal: viewsTotal,
      profileViews7d: views7d,
      compliments,
      reports,
      revenue,
      messages,
    },
    storage: {
      r2Objects,
      r2Bytes,
      d1Bytes,
      d1Tables,
    },
    telegram: {
      configured: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      botUsername: process.env.TELEGRAM_BOT_USERNAME || null,
      groups: telegramGroups,
      linkedUsers: telegramLinked,
      queued: 0,
      undelivered: 0,
    },
    connections: [
      { id: "api", name: "API server", detail: "Hono / Node", connected: true },
      { id: "db", name: "SQLite", detail: `${d1Tables ?? 0} tables`, connected: d1Bytes !== null },
      { id: "chat", name: "Chat WebSocket", detail: "ws server", connected: true },
      { id: "resend", name: "Resend email", detail: process.env.RESEND_FROM || "not configured", connected: Boolean(process.env.RESEND_API_KEY) },
      { id: "razorpay", name: "Razorpay", detail: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "not configured", connected: Boolean(process.env.RAZORPAY_KEY_SECRET) },
      { id: "push", name: "Web Push", detail: process.env.VAPID_SUBJECT || "browser notifications", connected: Boolean(process.env.WEB_PUSH_PRIVATE_KEY) },
    ],
  }, 200, corsHeaders(origin));
}

export async function handleAdminProfiles(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "users.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 100, 1000);
  const search = (url.searchParams.get("search") || "").trim();

  const db = getDB();
  const where = search ? "WHERE full_name LIKE ? OR email LIKE ? OR city LIKE ? OR uid = ?" : "";
  const params: unknown[] = search
    ? [`%${search}%`, `%${search}%`, `%${search}%`, search]
    : [];
  const rows = await db.prepare(`
    SELECT * FROM profiles
    ${where}
    ORDER BY created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all<Record<string, unknown>>();

  // Admin views consume the same camelCase shape as the rest of the API.
  return c.json((rows.results || []).map((row) => mapProfileRow(row as Record<string, any>, true)), 200, corsHeaders(origin));
}

export async function handleAdminUserDetail(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "users.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const uid = url.searchParams.get("uid");
  if (!uid) return c.json({ error: "uid required" }, 400, corsHeaders(origin));

  const db = getDB();
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!profile) return c.json({ error: "Profile not found" }, 404, corsHeaders(origin));

  const matches = await db.prepare("SELECT * FROM matches WHERE users LIKE ?").bind(`%"${uid}"%`).all();
  // Rows are capped at 50 for the drawer; the stat uses its own COUNT.
  const [paymentsRows, paymentsCountRow] = await Promise.all([
    db.prepare("SELECT * FROM payments WHERE uid = ? ORDER BY created_at DESC LIMIT 50").bind(uid).all(),
    db.prepare("SELECT COUNT(*) AS c FROM payments WHERE uid = ?").bind(uid).first<{ c: number }>(),
  ]);
  const refundAgg = await db.prepare(
    "SELECT refund_of, COALESCE(-SUM(amount), 0) AS s FROM payments WHERE uid = ? AND refund_of IS NOT NULL AND refund_of <> '' GROUP BY refund_of"
  ).bind(uid).all<{ refund_of: string; s: number }>();
  const refundedByOriginal = new Map<string, number>();
  for (const entry of refundAgg.results || []) {
    refundedByOriginal.set(String(entry.refund_of), Number(entry.s) || 0);
  }
  const payments = {
    results: (paymentsRows.results || []).map((row) => {
      const record = row as Record<string, unknown>;
      const originalId = String(record.rzp_payment_id || "");
      return { ...record, refundedAmount: originalId ? refundedByOriginal.get(originalId) ?? 0 : 0 };
    }),
  };

  const [swipesGiven, likesReceived, viewsReceived, complimentsReceived, reportsAgainst, feedbackCount, appealsCount, messagesSent, logins] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM likes WHERE to_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM profile_views WHERE target_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM compliments WHERE to_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM reports WHERE reported_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM feedback WHERE uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM appeals WHERE uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM messages WHERE sender_uid = ?").bind(uid).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM login_logs WHERE uid = ?").bind(uid).first<{ c: number }>(),
  ]);

  const recentSwipes = await db.prepare("SELECT action, target_uid, created_at FROM swipes WHERE swiper_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentLikes = await db.prepare("SELECT from_uid, is_super_like, created_at FROM likes WHERE to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentViews = await db.prepare("SELECT viewer_uid, viewed_at FROM profile_views WHERE target_uid = ? ORDER BY viewed_at DESC LIMIT 20").bind(uid).all();
  const recentCompliments = await db.prepare("SELECT from_uid, to_uid, text, created_at FROM compliments WHERE to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentReports = await db.prepare("SELECT reporter_uid, reason, details, status, created_at FROM reports WHERE reported_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentFeedback = await db.prepare("SELECT subject, message, status, created_at FROM feedback WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentAppeals = await db.prepare("SELECT reason, details, status, admin_reply, action, created_at FROM appeals WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid).all();
  const recentMessages = await db.prepare("SELECT sender_uid, timestamp FROM messages WHERE sender_uid = ? ORDER BY timestamp DESC LIMIT 20").bind(uid).all();

  return c.json({
    profile: mapProfileRow(profile as Record<string, any>, true),
    matches: matches.results,
    payments: payments.results,
    stats: {
      swipesGiven: Number(swipesGiven?.c ?? 0),
      likesReceived: Number(likesReceived?.c ?? 0),
      viewsReceived: Number(viewsReceived?.c ?? 0),
      matches: (matches.results || []).length,
      compliments: Number(complimentsReceived?.c ?? 0),
      reportsAgainst: Number(reportsAgainst?.c ?? 0),
      feedbackCount: Number(feedbackCount?.c ?? 0),
      paymentsCount: Number(paymentsCountRow?.c ?? 0),
      appealsCount: Number(appealsCount?.c ?? 0),
      messagesSent: Number(messagesSent?.c ?? 0),
      logins: Number(logins?.c ?? 0),
    },
    recent: {
      swipes: recentSwipes.results || [],
      likes: recentLikes.results || [],
      views: recentViews.results || [],
      matches: matches.results || [],
      compliments: recentCompliments.results || [],
      reports: recentReports.results || [],
      feedback: recentFeedback.results || [],
      payments: payments.results || [],
      appeals: recentAppeals.results || [],
      messages: recentMessages.results || [],
    },
  }, 200, corsHeaders(origin));
}

export async function handleAdminPayments(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "payments.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 100, 500);
  const status = (url.searchParams.get("status") || "all").trim();
  const plan = (url.searchParams.get("plan") || "all").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const from = (url.searchParams.get("from") || "").trim();
  const to = (url.searchParams.get("to") || "").trim();

  const where: string[] = [];
  const params: unknown[] = [];
  if (status !== "all") { where.push("status = ?"); params.push(status); }
  if (plan !== "all") { where.push("plan_id = ?"); params.push(plan); }
  if (q) {
    where.push("(uid = ? OR order_id LIKE ? OR plan_id LIKE ? OR rzp_payment_id LIKE ? OR provider LIKE ?)");
    params.push(q, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (from) { where.push("datetime(created_at) >= datetime(?)"); params.push(from); }
  if (to) { where.push("datetime(created_at) <= datetime(?)"); params.push(to); }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const db = getDB();
  const [totals, month, filtered, rows, refundAgg, refundTotals] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) AS c,
             COALESCE(SUM(CASE WHEN (status IN ('captured', 'partially_refunded', 'refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS s
      FROM payments
      WHERE status IN ('captured', 'partially_refunded', 'refunded') OR amount < 0
    `).first<{ c: number; s: number }>(),
    db.prepare(`
      SELECT COUNT(*) AS c,
             COALESCE(SUM(CASE WHEN (status IN ('captured', 'partially_refunded', 'refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS s
      FROM payments
      WHERE datetime(created_at) >= datetime(?, 'start of month')
        AND (status IN ('captured', 'partially_refunded', 'refunded') OR amount < 0)
    `).bind(nowIso()).first<{ c: number; s: number }>(),
    db.prepare(`
      SELECT COUNT(*) AS c, COALESCE(SUM(CASE WHEN (status IN ('captured', 'partially_refunded', 'refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS s
      FROM payments ${whereSql}
    `).bind(...params).first<{ c: number; s: number }>(),
    db.prepare(`
      SELECT * FROM payments ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).bind(...params, limit, offset).all(),
    // How much each original charge has been refunded (sum of negative rows
    // pointing back at it). The console shows it next to every payment so an
    // admin can see a ₹0-remaining refund before issuing another one.
    db.prepare(`
      SELECT refund_of, COALESCE(-SUM(amount), 0) AS s
      FROM payments
      WHERE refund_of IS NOT NULL AND refund_of <> ''
      GROUP BY refund_of
    `).all<{ refund_of: string; s: number }>(),
    db.prepare(`
      SELECT COUNT(*) AS c, COALESCE(-SUM(amount), 0) AS s
      FROM payments WHERE amount < 0
    `).first<{ c: number; s: number }>(),
  ]);

  const refundedByOriginal = new Map<string, number>(
    (refundAgg.results || []).map((entry) => [String(entry.refund_of), Number(entry.s) || 0]),
  );
  const withRefunds = (rows.results || []).map((row) => {
    const record = row as Record<string, unknown>;
    const originalId = String(record.rzp_payment_id || "");
    return {
      ...record,
      refundedAmount: originalId ? refundedByOriginal.get(originalId) ?? 0 : 0,
    };
  });

  return c.json({
    totalRevenue: Number(totals?.s ?? 0),
    totalPayments: Number(totals?.c ?? 0),
    monthRevenue: Number(month?.s ?? 0),
    monthPayments: Number(month?.c ?? 0),
    filteredRevenue: Number(filtered?.s ?? 0),
    filteredCount: Number(filtered?.c ?? 0),
    refundCount: Number(refundTotals?.c ?? 0),
    refundedTotal: Number(refundTotals?.s ?? 0),
    recent: withRefunds,
  }, 200, corsHeaders(origin));
}

async function ledgerAndLiveRefunded(
  db: ReturnType<typeof getDB>,
  rzpPaymentId: string,
): Promise<number> {
  const ledgerRow = await db
    .prepare("SELECT COALESCE(-SUM(amount), 0) AS s FROM payments WHERE refund_of = ?")
    .bind(rzpPaymentId)
    .first<{ s: number }>();
  const ledgerRefunded = Number(ledgerRow?.s ?? 0);
  const liveRefunded = await fetchLiveRefundedTotal(rzpPaymentId);
  return Math.max(ledgerRefunded, liveRefunded ?? 0);
}

function describeRevocation(details: RevocationDetails): string {
  if (details.skipped) return `clawback skipped (${details.skipped})`;
  const parts: string[] = [];
  if (details.subscriptionRevoked) parts.push("subscription adjusted");
  if (details.superLikesRemoved > 0) parts.push(`superLikes-${details.superLikesRemoved}`);
  if (details.complimentsRemoved > 0) parts.push(`compliments-${details.complimentsRemoved}`);
  if (details.boostSecondsRemoved >= 3600) parts.push(`boost-${Math.round(details.boostSecondsRemoved / 3600)}h`);
  else if (details.boostSecondsRemoved > 0) parts.push("boost cleared");
  return parts.length > 0 ? `revoked: ${parts.join(", ")}` : "nothing to revoke";
}

interface AdminPaymentRow {
  id: string;
  uid: string;
  order_id?: string | null;
  rzp_payment_id?: string | null;
  amount: number;
  currency?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
  status: string;
  provider?: string | null;
  refund_reason?: string | null;
  entitlement_revoked?: number | null;
}

type RefundExecution =
  | {
      ok: true;
      refundId: string;
      refundStatus: string;
      refundedAmount: number;
      refundedTotal: number;
      remainingRefundable: number;
      fullyRefunded: boolean;
      revoked: RevocationDetails | null;
      revokedSummary: string;
      entitlementRevoked: boolean;
    }
  | { ok: false; status: 400 | 502; error: string };

// The one way a refund moves: Razorpay API → negative ledger row → original
// charge stops counting as captured → entitlement clawback (subscription on
// full refund, consumables on any refund). Both the console action and the
// member-request approval call this; neither re-implements it.
async function executeRazorpayRefund(
  db: ReturnType<typeof getDB>,
  row: AdminPaymentRow,
  opts: {
    /** Paise; omit to refund everything that remains. */
    amount?: number;
    reason: string;
    revoke: "auto" | "always" | "never";
    actorUid: string;
    actorRole: string | null;
    source: "console" | "member_request";
  },
): Promise<RefundExecution> {
  const rowAmount = Number(row.amount ?? 0);
  const orderId = String(row.order_id || "");
  const rzpPaymentId = String(row.rzp_payment_id || "");
  const reason = opts.reason;
  const revokeMode = opts.revoke;

  // How much has already gone back? Prefer Razorpay (the source of truth)
  // and never let it read below our own ledger rows.
  const alreadyRefunded = await ledgerAndLiveRefunded(db, rzpPaymentId);
  const remaining = Math.max(0, rowAmount - alreadyRefunded);
  if (remaining <= 0) {
    return { ok: false, status: 400, error: "This payment is already fully refunded." };
  }

  const requested = typeof opts.amount === "number" && Number.isFinite(opts.amount)
    ? Math.floor(opts.amount)
    : remaining;
  if (requested <= 0 || requested > remaining) {
    return { ok: false, status: 400, error: `Amount must be between 1 and ${remaining} paise (₹${(remaining / 100).toFixed(2)} remaining).` };
  }

  // Claim the refund slot before any money moves. A stale claim (older than
  // 10 minutes — the process died mid-refund) is treated as expired so a
  // legitimate retry is never blocked forever.
  const claim = await db
    .prepare(
      `UPDATE payments SET refund_claim_at = datetime('now')
       WHERE id = ? AND (refund_claim_at IS NULL OR refund_claim_at < datetime('now', '-10 minutes'))`
    )
    .bind(row.id)
    .run();
  if (claim.meta?.changes !== 1) {
    return { ok: false, status: 400, error: "A refund for this payment is already in progress. Try again in a few minutes." };
  }

  try {
    return await executeRazorpayRefundClaimed(db, row, opts, {
      rowAmount, orderId, rzpPaymentId, reason, revokeMode,
      alreadyRefunded, requested,
    });
  } finally {
    await db.prepare("UPDATE payments SET refund_claim_at = NULL WHERE id = ?").bind(row.id).run().catch(() => {});
  }
}

interface RefundClaimContext {
  rowAmount: number;
  orderId: string;
  rzpPaymentId: string;
  reason: string;
  revokeMode: "auto" | "always" | "never";
  alreadyRefunded: number;
  requested: number;
}

async function executeRazorpayRefundClaimed(
  db: ReturnType<typeof getDB>,
  row: AdminPaymentRow,
  opts: {
    amount?: number;
    reason: string;
    revoke: "auto" | "always" | "never";
    actorUid: string;
    actorRole: string | null;
    source: "console" | "member_request";
  },
  ctx: RefundClaimContext,
): Promise<RefundExecution> {
  const { rowAmount, orderId, rzpPaymentId, reason, revokeMode, alreadyRefunded, requested } = ctx;

  let refund: { id: string; status: string };
  try {
    refund = await createRazorpayRefund(rzpPaymentId, requested, {
      order_id: orderId,
      plan_id: String(row.plan_id || ""),
      reason: reason || (opts.source === "member_request" ? "member_request" : "admin_refund"),
      admin_uid: opts.actorUid,
    });
  } catch (e) {
    const gateway = e as { error?: { description?: string }; message?: string };
    const detail = gateway?.error?.description || gateway?.message || "unknown gateway error";
    return { ok: false, status: 502, error: `Razorpay refund failed: ${detail}` };
  }

  const planId = String(row.plan_id || "");
  const newTotal = alreadyRefunded + requested;
  const fullyRefunded = newTotal >= rowAmount;
  const alreadyRevoked = Number(row.entitlement_revoked) === 1;

  try {
    await recordPayment({
      uid: String(row.uid),
      orderId,
      rzpPaymentId: refund.id,
      amount: -requested,
      currency: String(row.currency || "INR"),
      planId,
      planName: String(row.plan_name || planId),
      status: fullyRefunded ? "refunded" : "partially_refunded",
      provider: "razorpay",
      refundOf: rzpPaymentId,
      refundReason: reason || null,
    });
  } catch (e) {
    console.error("[admin] refund ledger write failed:", e instanceof Error ? e.message : e);
  }
  // The charge stops counting as captured once money goes back.
  await db.prepare("UPDATE payments SET status = ? WHERE id = ?")
    .bind(fullyRefunded ? "refunded" : "partially_refunded", row.id)
    .run();

  // Claw back the purchase. Subscriptions only on a FULL refund (or when the
  // admin forces it); consumable packs for any refund. The entitlement_revoked
  // flag on the original row keeps this action — and the webhook it triggers —
  // from ever taking the same credits twice.
  const plan = planId ? PLANS_BY_ID[planId] : undefined;
  const isSubscription = plan?.type === "subscription";
  let revocation: RevocationDetails | null = null;
  let clawbackError: string | null = null;
  if (!alreadyRevoked && plan && revokeMode !== "never") {
    const shouldRevoke = revokeMode === "always" || (isSubscription ? fullyRefunded : true);
    if (shouldRevoke && (await claimEntitlementRevocation(row.id))) {
      try {
        revocation = await revokePlanEntitlements(String(row.uid), planId, {
          force: revokeMode === "always",
          paymentRowId: row.id,
        });
        if (revocation.skipped) await releaseEntitlementRevocation(row.id);
      } catch (e) {
        // The money is already back with the member; never 500 the response.
        // Release the claim so a retry (or the refund webhook) can claw back.
        await releaseEntitlementRevocation(row.id);
        console.error("[admin] entitlement clawback failed:", e instanceof Error ? e.message : e);
        clawbackError = e instanceof Error ? e.message : String(e);
      }
    }
  }

  const revokedSummary = clawbackError
    ? `clawback FAILED (${clawbackError}) — reconcile manually`
    : revocation ? describeRevocation(revocation) : alreadyRevoked ? "already revoked" : "kept (partial subscription refund)";
  const entitlementRevoked = alreadyRevoked || (revocation
    ? revocation.subscriptionRevoked
      || revocation.superLikesRemoved > 0
      || revocation.complimentsRemoved > 0
      || revocation.boostSecondsRemoved > 0
    : false);

  await recordAudit(db, {
    actorUid: opts.actorUid,
    actorRole: opts.actorRole,
    action: opts.source === "member_request" ? "refund.request.approved" : "payment.refund",
    targetType: "payment",
    targetId: row.id,
    detail: `Refunded ${requested} paise (${fullyRefunded ? "full" : "partial"}, total ${newTotal}/${rowAmount}) for ${planId || "unknown plan"} · uid ${row.uid}${reason ? ` · ${reason}` : ""} · ${revokedSummary}`,
  });

  return {
    ok: true,
    refundId: refund.id,
    refundStatus: refund.status,
    refundedAmount: requested,
    refundedTotal: newTotal,
    remainingRefundable: Math.max(0, rowAmount - newTotal),
    fullyRefunded,
    revoked: revocation,
    revokedSummary,
    entitlementRevoked,
  };
}

// /api/admin/payments/refund (POST) — issue a refund through Razorpay and
// take back what the purchase granted. Money out and access back, one action.
export async function handleAdminPaymentRefund(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "payments.refund");
  if (result instanceof Response) return result;

  const body = await c.req.json().catch(() => ({})) as {
    paymentRowId?: string;
    amount?: number;
    reason?: string;
    revoke?: "auto" | "always" | "never";
  };
  const rowId = typeof body.paymentRowId === "string" ? body.paymentRowId.trim() : "";
  if (!rowId) return c.json({ error: "paymentRowId required" }, 400, corsHeaders(origin));

  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  const revokeMode = body.revoke === "always" || body.revoke === "never" ? body.revoke : "auto";

  const db = getDB();
  const row = await db.prepare("SELECT * FROM payments WHERE id = ?").bind(rowId).first<AdminPaymentRow>();
  if (!row) return c.json({ error: "Payment not found." }, 404, corsHeaders(origin));

  const rowAmount = Number(row.amount ?? 0);
  if (!(rowAmount > 0)) {
    return c.json({ error: "This row is a refund entry. Refunds must target the original charge." }, 400, corsHeaders(origin));
  }
  const orderId = String(row.order_id || "");
  const rzpPaymentId = String(row.rzp_payment_id || "");
  if (!orderId || !rzpPaymentId) {
    return c.json({ error: "Payment has no provider reference." }, 400, corsHeaders(origin));
  }
  const provider = String(row.provider || "razorpay");
  if (provider !== "razorpay") {
    return c.json({
      error: `This is a ${provider} payment: issue the refund in the ${provider === "payu" ? "PayU" : "store"} dashboard, then use “Revoke purchase” here to take the access back.`,
    }, 400, corsHeaders(origin));
  }

  const execution = await executeRazorpayRefund(db, row, {
    amount: typeof body.amount === "number" ? body.amount : undefined,
    reason,
    revoke: revokeMode,
    actorUid: result.uid,
    actorRole: result.role,
    source: "console",
  });
  if (execution.ok === false) {
    return c.json({ error: execution.error }, execution.status, corsHeaders(origin));
  }
  return c.json({ ok: true, ...execution }, 200, corsHeaders(origin));
}

// /api/admin/payments/revoke (POST) — take back a purchase without moving
// money (e.g. the refund was issued in the Razorpay/PayU dashboard, by the
// store, via a chargeback, or the purchase was granted by mistake).
export async function handleAdminPaymentRevoke(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "payments.refund");
  if (result instanceof Response) return result;

  const body = await c.req.json().catch(() => ({})) as { paymentRowId?: string; force?: boolean };
  const rowId = typeof body.paymentRowId === "string" ? body.paymentRowId.trim() : "";
  if (!rowId) return c.json({ error: "paymentRowId required" }, 400, corsHeaders(origin));

  const db = getDB();
  const row = await db.prepare("SELECT * FROM payments WHERE id = ?").bind(rowId).first<AdminPaymentRow>();
  if (!row) return c.json({ error: "Payment not found." }, 404, corsHeaders(origin));
  if (!(Number(row.amount ?? 0) > 0)) {
    return c.json({ error: "This row is a refund entry; there is no purchase to revoke." }, 400, corsHeaders(origin));
  }
  const planId = String(row.plan_id || "");
  if (!planId || !PLANS_BY_ID[planId]) {
    return c.json({ error: "This purchase has no known plan, so there is nothing tracked to take back." }, 400, corsHeaders(origin));
  }
  if (Number(row.entitlement_revoked) === 1) {
    return c.json({ ok: true, alreadyRevoked: true, revoked: null, revokedSummary: "already revoked", entitlementRevoked: true }, 200, corsHeaders(origin));
  }

  // Claim first so two concurrent revokes can never double-subtract
  // consumable credits; release on a no-op so a later retry can proceed.
  if (!(await claimEntitlementRevocation(row.id))) {
    return c.json({ ok: true, alreadyRevoked: true, revoked: null, revokedSummary: "already revoked", entitlementRevoked: true }, 200, corsHeaders(origin));
  }
  let revocation: RevocationDetails;
  try {
    revocation = await revokePlanEntitlements(String(row.uid), planId, {
      force: body.force === true,
      paymentRowId: row.id,
    });
  } catch (e) {
    await releaseEntitlementRevocation(row.id);
    console.error("[admin] manual revoke failed:", e instanceof Error ? e.message : e);
    return c.json({ error: "Revoke failed — entitlements were left unchanged. Try again." }, 502, corsHeaders(origin));
  }
  const didWork = !revocation.skipped && (revocation.subscriptionRevoked
    || revocation.superLikesRemoved > 0
    || revocation.complimentsRemoved > 0
    || revocation.boostSecondsRemoved > 0);
  if (!didWork) {
    await releaseEntitlementRevocation(row.id);
  }

  const revokedSummary = describeRevocation(revocation);
  await recordAudit(db, {
    actorUid: result.uid,
    actorRole: result.role,
    action: "payment.revoke",
    targetType: "payment",
    targetId: row.id,
    detail: `Revoked purchase ${planId} for uid ${row.uid}${body.force === true ? " (forced)" : ""} · ${revokedSummary}`,
  });

  return c.json({ ok: true, revoked: revocation, revokedSummary, entitlementRevoked: didWork }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// Member purchase history + refund requests
// ---------------------------------------------------------------------------

interface RefundRequestRow {
  id: string;
  uid: string;
  payment_id: string;
  plan_id?: string | null;
  provider?: string | null;
  amount: number;
  currency?: string | null;
  reason: string;
  status: string;
  admin_note?: string | null;
  decided_by?: string | null;
  decided_at?: string | null;
  refund_ledger_id?: string | null;
  created_at: string;
  updated_at: string;
}

/** Legacy rows predate the provider column and are Razorpay. */
function isRazorpayProvider(provider: string | null | undefined): boolean {
  const p = String(provider || "").trim().toLowerCase();
  return p === "" || p === "razorpay";
}

function mapMemberPayment(
  row: AdminPaymentRow & { refund_of?: string | null; refund_reason?: string | null; created_at: string; paid_at?: string | null },
  refundedAmount: number,
  request: RefundRequestRow | null,
): Record<string, unknown> {
  const isCharge = Number(row.amount) > 0;
  const remaining = isCharge ? Math.max(0, row.amount - refundedAmount) : 0;
  const provider = String(row.provider || "razorpay");
  return {
    id: row.id,
    planId: row.plan_id || null,
    planName: row.plan_name || row.plan_id || null,
    amount: row.amount,
    currency: row.currency || "INR",
    provider,
    status: row.status,
    createdAt: apiTimestamp(row.created_at) ?? row.created_at,
    paidAt: apiTimestamp(row.paid_at) ?? row.paid_at ?? null,
    refundOf: row.refund_of || null,
    refundReason: row.refund_reason || null,
    refundedAmount,
    remainingRefundable: remaining,
    entitlementRevoked: Number(row.entitlement_revoked) === 1,
    refundRequest: request
      ? {
          id: request.id,
          status: request.status,
          adminNote: request.admin_note || null,
          createdAt: apiTimestamp(request.created_at) ?? request.created_at,
          decidedAt: request.decided_at ? (apiTimestamp(request.decided_at) ?? request.decided_at) : null,
        }
      : null,
    canRequestRefund: isCharge && isRazorpayProvider(provider) && remaining > 0 && request?.status !== "pending",
    needsStoreRefund: isCharge && !isRazorpayProvider(provider),
  };
}

/** GET /api/billing/history — the signed-in member's own purchase + refund ledger. */
export async function handleBillingHistory(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const db = getDB();
  const [rows, refunds, requests] = await Promise.all([
    db.prepare("SELECT * FROM payments WHERE uid = ? ORDER BY created_at DESC LIMIT 100").bind(auth.uid).all<AdminPaymentRow & { refund_of?: string | null; refund_reason?: string | null; created_at: string; paid_at?: string | null }>(),
    db.prepare("SELECT refund_of, COALESCE(-SUM(amount), 0) AS s FROM payments WHERE uid = ? AND refund_of IS NOT NULL AND refund_of <> '' GROUP BY refund_of").bind(auth.uid).all<{ refund_of: string; s: number }>(),
    db.prepare("SELECT * FROM refund_requests WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<RefundRequestRow>(),
  ]);
  const refundedByOriginal = new Map<string, number>(
    (refunds.results || []).map((entry) => [String(entry.refund_of), Number(entry.s) || 0]),
  );
  // Newest request per payment wins (rows are ordered DESC).
  const requestByPayment = new Map<string, RefundRequestRow>();
  for (const request of requests.results || []) {
    if (!requestByPayment.has(request.payment_id)) requestByPayment.set(request.payment_id, request);
  }
  const purchases = (rows.results || []).map((row) =>
    mapMemberPayment(
      row,
      row.rzp_payment_id ? refundedByOriginal.get(String(row.rzp_payment_id)) ?? 0 : 0,
      requestByPayment.get(row.id) ?? null,
    ),
  );
  return c.json({ purchases }, 200, corsHeaders(origin));
}

/** POST /api/billing/refund-request — member files a refund request. */
export async function handleRefundRequestCreate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const body = await c.req.json().catch(() => ({})) as { paymentId?: string; reason?: string };
  const paymentRowId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!paymentRowId) return c.json({ error: "paymentId required" }, 400, corsHeaders(origin));
  if (reason.length < 8) return c.json({ error: "Give us a reason — a few words at least." }, 400, corsHeaders(origin));

  const db = getDB();
  const rl = await checkRateLimit(db, `refund_request:${auth.uid}`, 5, 86_400_000, true);
  if (!rl.allowed) return c.json({ error: "Too many refund requests. Please write to support instead." }, 429, corsHeaders(origin));

  const row = await db.prepare("SELECT * FROM payments WHERE id = ? AND uid = ?").bind(paymentRowId, auth.uid).first<AdminPaymentRow>();
  if (!row) return c.json({ error: "Purchase not found." }, 404, corsHeaders(origin));
  const rowAmount = Number(row.amount ?? 0);
  if (!(rowAmount > 0)) return c.json({ error: "Refund entries can't be refunded." }, 400, corsHeaders(origin));
  if (!isRazorpayProvider(row.provider)) {
    return c.json({
      error: row.provider === "payu"
        ? "This was paid through PayU — write to support with your receipt and we'll refund it manually."
        : "This was bought on the app store — request the refund there; we cannot move store money.",
    }, 400, corsHeaders(origin));
  }
  const already = await ledgerAndLiveRefunded(db, String(row.rzp_payment_id || ""));
  if (rowAmount - already <= 0) return c.json({ error: "This purchase is already fully refunded." }, 400, corsHeaders(origin));
  const openRequest = await db.prepare("SELECT id FROM refund_requests WHERE payment_id = ? AND status = 'pending'").bind(row.id).first<{ id: string }>();
  if (openRequest) return c.json({ error: "A refund request for this purchase is already pending." }, 409, corsHeaders(origin));

  const id = `rrq_${crypto.randomUUID()}`;
  const now = nowIso();
  await db.prepare(
    `INSERT INTO refund_requests (id, uid, payment_id, plan_id, provider, amount, currency, reason, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
  ).bind(id, auth.uid, row.id, row.plan_id || "", row.provider || "razorpay", rowAmount, row.currency || "INR", reason, now, now).run();

  // Tell the ops team — best effort, never blocks the member.
  try {
    const adminRows = await db.prepare("SELECT DISTINCT email FROM admin_roles WHERE email IS NOT NULL AND email <> '' LIMIT 5").all<{ email: string }>();
    const envUids = (process.env.ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 5);
    const envRows = envUids.length
      ? await db.prepare(`SELECT email FROM profiles WHERE uid IN (${envUids.map(() => "?").join(",")}) AND email IS NOT NULL AND email <> ''`).bind(...envUids).all<{ email: string }>()
      : { results: [] as Array<{ email: string }> };
    const recipients = [...new Set([
      ...(adminRows.results || []).map((r) => r.email),
      ...(envRows.results || []).map((r) => r.email),
    ])].slice(0, 5);
    const planLabel = String(row.plan_name || row.plan_id || "a purchase");
    for (const to of recipients) {
      void sendTransactionalEmail({
        to,
        subject: "Refund request waiting in Meetzo",
        heading: "New refund request",
        paragraphs: [
          `Member ${auth.uid.slice(0, 10)}… asked for a refund on ${planLabel} (₹${(rowAmount / 100).toFixed(2)}).`,
          `Reason: ${reason}`,
          "Review it in the console: Admin → Refund requests.",
        ],
      });
    }
  } catch (e) {
    console.warn("[refund] admin notification failed:", e instanceof Error ? e.message : e);
  }

  return c.json({ ok: true, request: { id, status: "pending", createdAt: now } }, 200, corsHeaders(origin));
}

/** POST /api/billing/refund-request/cancel — member withdraws a pending request. */
export async function handleRefundRequestCancel(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));
  const body = await c.req.json().catch(() => ({})) as { id?: string };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return c.json({ error: "id required" }, 400, corsHeaders(origin));
  const db = getDB();
  const r = await db.prepare("UPDATE refund_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND uid = ? AND status = 'pending'")
    .bind(nowIso(), id, auth.uid)
    .run();
  if (Number(r.meta?.changes ?? 0) === 0) {
    return c.json({ error: "Only your own pending request can be cancelled." }, 409, corsHeaders(origin));
  }
  return c.json({ ok: true }, 200, corsHeaders(origin));
}

// /api/admin/refund-requests (GET) — member refund requests, oldest queue first.
export async function handleAdminRefundRequests(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "payments.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 25, 100);
  const status = (url.searchParams.get("status") || "pending").trim();

  const where: string[] = [];
  const params: unknown[] = [];
  if (status !== "all") { where.push("r.status = ?"); params.push(status); }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const db = getDB();
  const [rows, totalRow, pendingRow] = await Promise.all([
    db.prepare(`
      SELECT r.*, p.status AS payment_status, p.rzp_payment_id AS rzp_payment_id, p.plan_name AS payment_plan_name,
             COALESCE((SELECT -SUM(a.amount) FROM payments a WHERE a.refund_of = p.rzp_payment_id), 0) AS payment_refunded
      FROM refund_requests r
      LEFT JOIN payments p ON p.id = r.payment_id
      ${whereSql}
      ORDER BY CASE WHEN r.status = 'pending' THEN 0 ELSE 1 END, r.created_at ASC
      LIMIT ? OFFSET ?
    `).bind(...params, limit, offset).all<Record<string, unknown>>(),
    db.prepare(`SELECT COUNT(*) AS c FROM refund_requests r ${whereSql}`).bind(...params).first<{ c: number }>(),
    db.prepare("SELECT COUNT(*) AS c FROM refund_requests WHERE status = 'pending'").first<{ c: number }>(),
  ]);

  const items = (rows.results || []).map((row) => ({
    id: String(row.id),
    uid: String(row.uid),
    paymentId: String(row.payment_id),
    planId: row.plan_id || row.payment_plan_name || null,
    provider: row.provider || "razorpay",
    amount: Number(row.amount ?? 0),
    currency: row.currency || "INR",
    reason: String(row.reason || ""),
    status: String(row.status),
    adminNote: row.admin_note || null,
    createdAt: apiTimestamp(row.created_at) ?? row.created_at,
    decidedAt: row.decided_at ? (apiTimestamp(row.decided_at) ?? row.decided_at) : null,
    decidedBy: row.decided_by || null,
    refundLedgerId: row.refund_ledger_id || null,
    paymentStatus: row.payment_status || null,
    refundedAmount: Number(row.payment_refunded ?? 0),
  }));
  return c.json({ items, total: Number(totalRow?.c ?? 0), pendingCount: Number(pendingRow?.c ?? 0) }, 200, corsHeaders(origin));
}

// /api/admin/refund-requests/:id/decision (POST) — approve (auto-refund +
// clawback) or decline, with the member emailed either way.
export async function handleAdminRefundRequestDecision(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "payments.refund");
  if (result instanceof Response) return result;

  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as {
    decision?: string;
    note?: string;
    revoke?: "auto" | "always" | "never";
  };
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
  const revokeMode = body.revoke === "always" || body.revoke === "never" ? body.revoke : "auto";
  const decision = (body.decision || "").trim();
  if (!id) return c.json({ error: "id required" }, 400, corsHeaders(origin));
  if (decision !== "approve" && decision !== "decline") {
    return c.json({ error: "decision must be approve or decline" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const request = await db.prepare("SELECT * FROM refund_requests WHERE id = ?").bind(id).first<RefundRequestRow>();
  if (!request) return c.json({ error: "Refund request not found." }, 404, corsHeaders(origin));
  if (request.status !== "pending") {
    return c.json({ error: `Already ${request.status}.` }, 409, corsHeaders(origin));
  }

  const member = await db.prepare("SELECT email FROM profiles WHERE uid = ?").bind(request.uid).first<{ email?: string | null }>();
  const memberEmail = String(member?.email || "").trim();
  const planLabel = String(request.plan_id || "your purchase");

  if (decision === "decline") {
    await db.prepare("UPDATE refund_requests SET status = 'declined', admin_note = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?")
      .bind(note || null, result.uid, nowIso(), nowIso(), id)
      .run();
    await recordAudit(db, {
      actorUid: result.uid,
      actorRole: result.role,
      action: "refund.request.declined",
      targetType: "refund_request",
      targetId: id,
      detail: `Declined refund request for ${planLabel} · uid ${request.uid}${note ? ` · ${note}` : ""}`,
    });
    if (memberEmail) {
      void sendTransactionalEmail({
        to: memberEmail,
        subject: "About your Meetzo refund request",
        heading: "Refund request declined",
        paragraphs: [
          `We could not approve your refund request for ${planLabel}.`,
          ...(note ? [`Reason: ${note}`] : []),
          "If this seems wrong, reply from the app: Settings → Help → Feedback.",
        ],
      });
    }
    return c.json({ ok: true, status: "declined" }, 200, corsHeaders(origin));
  }

  const payment = await db.prepare("SELECT * FROM payments WHERE id = ?").bind(request.payment_id).first<AdminPaymentRow>();
  if (!payment) return c.json({ error: "The original payment row no longer exists." }, 410, corsHeaders(origin));
  if (!(Number(payment.amount ?? 0) > 0)) return c.json({ error: "The original payment is a refund entry." }, 400, corsHeaders(origin));
  if (!isRazorpayProvider(payment.provider)) {
    return c.json({ error: `Paid through ${payment.provider} — refund it in that dashboard, then use “Revoke purchase”.` }, 400, corsHeaders(origin));
  }

  const execution = await executeRazorpayRefund(db, payment, {
    reason: `member request: ${String(request.reason).slice(0, 300)}`,
    revoke: revokeMode,
    actorUid: result.uid,
    actorRole: result.role,
    source: "member_request",
  });
  if (execution.ok === false) {
    return c.json({ error: execution.error }, execution.status, corsHeaders(origin));
  }
  await db.prepare("UPDATE refund_requests SET status = 'approved', admin_note = ?, decided_by = ?, decided_at = ?, refund_ledger_id = ?, updated_at = ? WHERE id = ?")
    .bind(note || null, result.uid, nowIso(), execution.refundId, nowIso(), id)
    .run();
  if (memberEmail) {
    void sendTransactionalEmail({
      to: memberEmail,
      subject: "Your Meetzo refund is on the way",
      heading: "Refund approved",
      paragraphs: [
        `Your refund of ₹${(execution.refundedAmount / 100).toFixed(2)} for ${planLabel} has been sent to the original payment method.`,
        "Banks usually take 5–7 business days to reflect it.",
        ...(execution.entitlementRevoked ? ["The purchased access has been removed from your account."] : []),
      ],
    });
  }
  return c.json({ ok: true, status: "approved", ...execution }, 200, corsHeaders(origin));
}

export async function handleAdminReports(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "reports.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 100, 500);
  const status = (url.searchParams.get("status") || "all").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const from = (url.searchParams.get("from") || "").trim();
  const to = (url.searchParams.get("to") || "").trim();
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && status !== "all") { clauses.push("r.status = ?"); params.push(status); }
  if (q) {
    clauses.push("(r.reason LIKE ? OR r.details LIKE ? OR r.reported_uid = ? OR r.reporter_uid = ? OR p2.full_name LIKE ? OR p1.full_name LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, q, q, `%${q}%`, `%${q}%`);
  }
  if (from) { clauses.push("datetime(r.created_at) >= datetime(?)"); params.push(from); }
  if (to) { clauses.push("datetime(r.created_at) <= datetime(?)"); params.push(to); }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";

  const db = getDB();
  const rows = await db.prepare(`
    SELECT r.*, p1.full_name as reporter_name, p2.full_name as reported_name
    FROM reports r
    LEFT JOIN profiles p1 ON p1.uid = r.reporter_uid
    LEFT JOIN profiles p2 ON p2.uid = r.reported_uid
    ${where}
    ORDER BY r.created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();

  // Admin tables read bare arrays (the previous `{ reports }` wrapper made
  // every row disappear in the console).
  return c.json(rows.results || [], 200, corsHeaders(origin));
}

export async function handleAdminAppeals(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "appeals.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 100, 500);
  const status = (url.searchParams.get("status") || "all").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const from = (url.searchParams.get("from") || "").trim();
  const to = (url.searchParams.get("to") || "").trim();
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && status !== "all") { clauses.push("a.status = ?"); params.push(status); }
  if (q) {
    clauses.push("(a.reason LIKE ? OR a.details LIKE ? OR a.email LIKE ? OR a.uid = ? OR p.full_name LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q, `%${q}%`);
  }
  if (from) { clauses.push("datetime(a.created_at) >= datetime(?)"); params.push(from); }
  if (to) { clauses.push("datetime(a.created_at) <= datetime(?)"); params.push(to); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const db = getDB();
  const rows = await db.prepare(`
    SELECT a.*, p.full_name, p.email
    FROM appeals a LEFT JOIN profiles p ON p.uid = a.uid
    ${where}
    ORDER BY a.created_at DESC
    LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();

  return c.json(rows.results || [], 200, corsHeaders(origin));
}

export async function handleAdminFeedback(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "feedback.view");
  if (result instanceof Response) return result;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 100, 500);
  const status = (url.searchParams.get("status") || "all").trim();
  const category = (url.searchParams.get("category") || "all").trim().toLowerCase();
  const uidFilter = (url.searchParams.get("uid") || "").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const from = (url.searchParams.get("from") || "").trim();
  const to = (url.searchParams.get("to") || "").trim();
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && status !== "all") { clauses.push("f.status = ?"); params.push(status); }
  if (category && category !== "all") { clauses.push("LOWER(COALESCE(f.category, 'general')) = ?"); params.push(category); }
  if (uidFilter) { clauses.push("f.uid = ?"); params.push(uidFilter); }
  if (q) {
    clauses.push("(f.subject LIKE ? OR f.message LIKE ? OR f.email LIKE ? OR f.sender_name LIKE ? OR f.uid = ? OR p.full_name LIKE ? OR p.email LIKE ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, q, `%${q}%`, `%${q}%`);
  }
  if (from) { clauses.push("datetime(f.created_at) >= datetime(?)"); params.push(from); }
  if (to) { clauses.push("datetime(f.created_at) <= datetime(?)"); params.push(to); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const db = getDB();
  const rows = await db.prepare(`
    SELECT
      f.*,
      COALESCE(NULLIF(TRIM(p.full_name), ''), NULLIF(TRIM(f.sender_name), '')) AS full_name,
      COALESCE(NULLIF(TRIM(p.email), ''), NULLIF(TRIM(f.email), '')) AS email,
      COALESCE(NULLIF(TRIM(p.full_name), ''), NULLIF(TRIM(f.sender_name), ''), NULLIF(TRIM(f.email), ''), f.uid) AS sender_display,
      p.photos AS sender_photos,
      p.location AS sender_location,
      p.plan_tier AS sender_plan_tier,
      p.verified AS sender_verified,
      p.age AS sender_age,
      p.gender AS sender_gender,
      p.created_at AS sender_joined_at,
      (SELECT COUNT(*) FROM feedback f2 WHERE f2.uid = f.uid AND f.uid != 'anonymous') AS sender_total_feedback
    FROM feedback f LEFT JOIN profiles p ON p.uid = f.uid
    ${where}
    ORDER BY CASE WHEN f.status = 'open' AND f.priority = 'high' THEN 0 WHEN f.status = 'open' THEN 1 ELSE 2 END,
             f.created_at DESC LIMIT ? OFFSET ?
  `).bind(...params, limit, offset).all();

  return c.json(rows.results || [], 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// Admin mutation routes (the console calls these to moderate and triage)
// ---------------------------------------------------------------------------

export async function handleAdminReportUpdate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "reports.manage");
  if (result instanceof Response) return result;

  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { status?: string };
  const status = (body.status || "").trim();
  if (!id || !["open", "reviewing", "resolved", "dismissed"].includes(status)) {
    return c.json({ error: "Invalid report status" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const closed = status === "resolved" || status === "dismissed" ? nowIso() : null;
  await db.prepare(`
    UPDATE reports
    SET status = ?, resolved_at = CASE WHEN ? IS NULL THEN resolved_at ELSE ? END, resolved_by = ?
    WHERE id = ?
  `).bind(status, closed, closed, result.uid, id).run();

  await recordAudit(getDB(), {
    actorUid: result.uid,
    actorRole: result.role,
    action: "report.status",
    targetType: "report",
    targetId: id,
    detail: `Report #${id} → ${status}`,
  });

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleAdminUserUpdate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const uid = c.req.param("uid");
  const body = await c.req.json().catch(() => ({})) as { moderationStatus?: string; verified?: string };
  if (!uid) return c.json({ error: "uid required" }, 400, corsHeaders(origin));

  // A custom matrix can grant moderation and verification separately: the
  // capability checked depends on which field the request actually changes.
  const db = getDB();
  if (body.moderationStatus !== undefined && !(await hasPermission(db, result.role, "users.moderate"))) {
    return c.json({ error: "Insufficient permissions", permission: "users.moderate" }, 403, corsHeaders(origin));
  }
  if (body.verified !== undefined && !(await hasPermission(db, result.role, "verifications.manage"))) {
    return c.json({ error: "Insufficient permissions", permission: "verifications.manage" }, 403, corsHeaders(origin));
  }

  const updates: string[] = [];
  const params: unknown[] = [];
  if (body.moderationStatus !== undefined) {
    if (!["clear", "warned", "banned"].includes(body.moderationStatus)) {
      return c.json({ error: "Invalid moderation status" }, 400, corsHeaders(origin));
    }
    updates.push("moderation_status = ?");
    params.push(body.moderationStatus);
  }
  if (body.verified !== undefined) {
    if (!["unverified", "pending", "verified", "rejected"].includes(body.verified)) {
      return c.json({ error: "Invalid verification status" }, 400, corsHeaders(origin));
    }
    updates.push("verified = ?");
    params.push(body.verified);
  }
  if (updates.length === 0) return c.json({ error: "Nothing to update" }, 400, corsHeaders(origin));

  updates.push("updated_at = ?");
  params.push(nowIso(), uid);

  const updated = await db.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();
  if (!Number(updated.meta?.changes)) return c.json({ error: "Account not found" }, 404, corsHeaders(origin));
  if (body.moderationStatus === "banned") revokeLiveSessions([uid], "account_suspended");
  await recordAudit(db, {
    actorUid: result.uid,
    actorRole: result.role,
    action: "user.update",
    targetType: "profile",
    targetId: uid,
    detail: [body.moderationStatus ? `moderation=${body.moderationStatus}` : "", body.verified ? `verified=${body.verified}` : ""]
      .filter(Boolean)
      .join(" · "),
  });
  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleAdminUserDelete(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;

  const db = getDB();
  if (!(await hasPermission(db, result.role, "users.moderate"))) {
    return c.json({ error: "Insufficient permissions", permission: "users.moderate" }, 403, corsHeaders(origin));
  }

  const uid = (c.req.param("uid") || "").trim();
  if (!uid) return c.json({ error: "uid required" }, 400, corsHeaders(origin));
  if (configuredOwnerUids().has(uid)) {
    return c.json({ error: "Owner accounts configured via ADMIN_UIDS cannot be deleted." }, 403, corsHeaders(origin));
  }
  if (uid === result.uid) {
    return c.json({ error: "You cannot delete your own active admin account from the console." }, 400, corsHeaders(origin));
  }

  const target = await db
    .prepare("SELECT uid, email, full_name, deletion_scheduled_at FROM profiles WHERE uid = ?")
    .bind(uid)
    .first<{ uid: string; email: string | null; full_name: string | null; deletion_scheduled_at: string | null }>();
  if (!target) {
    return c.json({ error: "Account not found" }, 404, corsHeaders(origin));
  }

  const body = (await c.req.json().catch(() => ({}))) as { mode?: string; reason?: string };
  const modeParam = (new URL(c.req.url).searchParams.get("mode") || body.mode || "permanent").trim();
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 240) : "admin_manual_action";

  if (modeParam === "schedule_180d" || modeParam === "schedule_7d") {
    const requestedAt = nowIso();
    const scheduledAt = new Date(Date.now() + ACCOUNT_DELETION_GRACE_DAYS * 24 * 60 * 60 * 1000).toISOString();
    revokeLiveSessions([uid], "account_deletion_scheduled");
    await db.prepare(`
      UPDATE profiles
      SET deletion_requested_at = ?, deletion_scheduled_at = ?, token_version = COALESCE(token_version, 0) + 1, updated_at = ?
      WHERE uid = ?
    `).bind(requestedAt, scheduledAt, requestedAt, uid).run();
    await db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE uid = ? AND revoked_at IS NULL").bind(requestedAt, uid).run();
    const requestId = `del_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
    await db.prepare(`
      INSERT INTO account_deletion_requests
        (id, uid, email, reason, status, requested_at, scheduled_for, cancelled_at, executed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?, NULL, NULL, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        email = COALESCE(excluded.email, account_deletion_requests.email),
        reason = COALESCE(excluded.reason, account_deletion_requests.reason),
        status = 'pending',
        requested_at = excluded.requested_at,
        scheduled_for = excluded.scheduled_for,
        cancelled_at = NULL,
        executed_at = NULL,
        updated_at = excluded.updated_at
    `).bind(requestId, uid, target.email || null, reason, requestedAt, scheduledAt, requestedAt, requestedAt).run();
    await createNotification({
      uid,
      category: "safety",
      kind: "company_deletion_scheduled",
      title: "Account Deletion Scheduled",
      body: "An administrator scheduled your account for deletion. You can reactivate within 30 days by signing in, or contact support before permanent erasure.",
      url: "/auth",
      dedupeKey: `deletion-scheduled:${uid}:${requestedAt}`,
      priority: 5,
      metadata: { official: true, highlight: true, badge: "Meetzo Official", accent: "amber", scheduledAt },
    }).catch(() => {});
    await recordAudit(db, {
      actorUid: result.uid,
      actorRole: result.role,
      action: "user.delete_scheduled",
      targetType: "profile",
      targetId: uid,
      detail: `Scheduled 180d deletion (${target.email || target.full_name || uid}) · ${reason}`,
    });
    return c.json({ ok: true, mode: "schedule_180d", scheduledAt }, 200, corsHeaders(origin));
  }

  if (modeParam === "cancel_deletion") {
    const deadline = Date.parse(String(target.deletion_scheduled_at));
    if (!Number.isFinite(deadline) || Date.now() >= deadline) return c.json({ error: "The deletion deadline has passed." }, 410, corsHeaders(origin));
    const now = nowIso();
    await db.prepare(`
      UPDATE profiles
      SET deletion_requested_at = NULL, deletion_scheduled_at = NULL, updated_at = ?
      WHERE uid = ?
    `).bind(now, uid).run();
    await db.prepare(`
      UPDATE account_deletion_requests
      SET status = 'cancelled', cancelled_at = ?, updated_at = ?
      WHERE uid = ? AND status = 'pending'
    `).bind(now, now, uid).run();
    await createNotification({
      uid,
      category: "system",
      kind: "company_reactivated",
      title: "Account Reactivated",
      body: "Your pending deletion request has been cancelled and profile access is restored.",
      url: "/settings",
      dedupeKey: `account-reactivated:${uid}:${now}`,
      priority: 5,
      metadata: { official: true, highlight: true, badge: "Meetzo Official", accent: "emerald" },
    }).catch(() => {});
    await recordAudit(db, {
      actorUid: result.uid,
      actorRole: result.role,
      action: "user.delete_cancelled",
      targetType: "profile",
      targetId: uid,
      detail: `Cancelled scheduled deletion for ${target.email || target.full_name || uid}`,
    });
    return c.json({ ok: true, mode: "cancel_deletion" }, 200, corsHeaders(origin));
  }

  try {
    if (isAccountErasureHeld(uid)) return c.json({ error: "Account erasure is on hold." }, 409, corsHeaders(origin));
  } catch {
    return c.json({ error: "Could not check account holds. Please retry." }, 503, corsHeaders(origin));
  }
  revokeLiveSessions([uid], "account_deleted");
  const purged = await executePermanentAccountDeletion(db, uid);
  if (!purged.ok) {
    const errStatus = purged.status === 409 ? 409 : purged.status === 503 ? 503 : 500;
    return c.json({ error: purged.error || "Could not permanently delete account" }, errStatus, corsHeaders(origin));
  }
  await recordAudit(db, {
    actorUid: result.uid,
    actorRole: result.role,
    action: "user.delete_permanent",
    targetType: "profile",
    targetId: uid,
    detail: `Permanently deleted ${target.email || target.full_name || uid} · erasedObjects=${purged.erasedObjects} · ${reason}`,
  });
  return c.json({ ok: true, mode: "permanent", erasedObjects: purged.erasedObjects }, 200, corsHeaders(origin));
}

export async function handleAdminTeam(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requireAdmin(c);
  if (result instanceof Response) return result;
  const db = getDB();
  const method = c.req.method;
  // Reading the team requires team.view; granting or revoking requires
  // team.manage. The matrix defaults preserve the old owner/admin-only rule
  // for writes while letting a manager see who else has access.
  const needed: PermissionKey = method === "GET" ? "team.view" : "team.manage";
  if (!(await hasPermission(db, result.role, needed))) {
    return c.json({ error: "Insufficient permissions", permission: needed }, 403, corsHeaders(origin));
  }

  if (method === "GET") {
    const rows = await db.prepare(`
      SELECT uid, role, email, granted_by, granted_at, updated_at
      FROM admin_roles ORDER BY granted_at
    `).all();
    return c.json({ owners: [...configuredOwnerUids()], members: rows.results || [] }, 200, corsHeaders(origin));
  }

  if (method === "PUT") {
    const body = await c.req.json().catch(() => ({})) as { uid?: string; role?: string; email?: string };
    const uid = (body.uid || "").trim();
    const role = (body.role || "").trim();
    if (!uid || !["admin", "manager", "viewer"].includes(role)) {
      return c.json({ error: "uid and a valid role are required" }, 400, corsHeaders(origin));
    }
    if (configuredOwnerUids().has(uid)) {
      return c.json({ error: "Owners are configured through ADMIN_UIDS" }, 400, corsHeaders(origin));
    }
    const account = await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(uid).first();
    if (!account) {
      return c.json({ error: "No Meetzo account uses this UID. The person must sign up first." }, 400, corsHeaders(origin));
    }
    await db.prepare(`
      INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        role = excluded.role,
        email = COALESCE(excluded.email, admin_roles.email),
        updated_at = excluded.updated_at
    `).bind(uid, role, body.email ?? null, result.uid, nowIso(), nowIso()).run();
    await recordAudit(db, {
      actorUid: result.uid, actorRole: result.role, action: "team.grant",
      targetType: "admin_role", targetId: uid, detail: `role=${role}${body.email ? ` · ${body.email}` : ""}`,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (method === "DELETE") {
    const url = new URL(c.req.url);
    const uid = (url.searchParams.get("uid") || c.req.param("uid") || "").trim();
    if (!uid) return c.json({ error: "uid required" }, 400, corsHeaders(origin));
    if (configuredOwnerUids().has(uid)) return c.json({ error: "Cannot remove an owner" }, 400, corsHeaders(origin));
    await db.prepare("DELETE FROM admin_roles WHERE uid = ?").bind(uid).run();
    await recordAudit(db, {
      actorUid: result.uid, actorRole: result.role, action: "team.revoke",
      targetType: "admin_role", targetId: uid,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

export async function handleAdminAppealUpdate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "appeals.manage");
  if (result instanceof Response) return result;

  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { status?: string; adminReply?: string; action?: string };
  const status = (body.status || "").trim();
  if (!id || !["open", "resolved", "dismissed"].includes(status)) {
    return c.json({ error: "Invalid appeal status" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const appeal = await db.prepare("SELECT uid FROM appeals WHERE id = ?").bind(id).first<{ uid: string | null }>();
  if (!appeal) return c.json({ error: "Appeal not found" }, 404, corsHeaders(origin));

  const closed = status === "resolved" || status === "dismissed" ? nowIso() : null;
  await db.prepare(`
    UPDATE appeals
    SET status = ?, admin_reply = ?, action = ?, updated_at = ?,
        resolved_at = CASE WHEN ? IS NULL THEN resolved_at ELSE ? END
    WHERE id = ?
  `).bind(status, body.adminReply?.slice(0, 2000) ?? null, body.action?.slice(0, 40) ?? null, nowIso(), closed, closed, id).run();

  // Resolving an appeal with an explicit action also applies it to the account.
  if (appeal.uid && (body.action === "unban" || body.action === "ban")) {
    await db.prepare("UPDATE profiles SET moderation_status = ?, updated_at = ? WHERE uid = ?")
      .bind(body.action === "unban" ? "clear" : "banned", nowIso(), appeal.uid).run();
    if (body.action === "ban") revokeLiveSessions([appeal.uid], "account_suspended");
  }

  await recordAudit(db, {
    actorUid: result.uid,
    actorRole: result.role,
    action: "appeal.update",
    targetType: "appeal",
    targetId: id,
    detail: `${status}${body.action ? ` · ${body.action}` : ""}${body.adminReply ? " · reply sent" : ""}`,
  });

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleAdminFeedbackUpdate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "feedback.manage");
  if (result instanceof Response) return result;

  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { status?: string; adminReply?: string };
  const status = (body.status || "").trim();
  if (!id || !["open", "replied", "dismissed"].includes(status)) {
    return c.json({ error: "Invalid feedback status" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const existing = await db.prepare("SELECT uid, subject FROM feedback WHERE id = ?").bind(id).first<{ uid: string; subject: string | null }>();
  await db.prepare(`
    UPDATE feedback SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?
  `).bind(status, body.adminReply?.slice(0, 2000) ?? null, nowIso(), id).run();

  if (status === "replied" && body.adminReply?.trim() && existing?.uid && existing.uid !== "anonymous") {
    void createNotification({
      uid: existing.uid,
      category: "system",
      kind: "company_feedback_reply",
      title: `Reply from Meetzo Team: ${(existing.subject || "Feedback").slice(0, 80)}`,
      body: body.adminReply.trim().slice(0, 800),
      url: "/notifications",
      dedupeKey: `feedback-reply:${id}:${Date.now()}`,
      priority: 5,
      metadata: {
        official: true,
        highlight: true,
        badge: "Meetzo Official",
        accent: "emerald",
        feedbackId: id,
      },
    }).catch(() => {});
  }

  await recordAudit(db, {
    actorUid: result.uid,
    actorRole: result.role,
    action: "feedback.update",
    targetType: "feedback",
    targetId: id,
    detail: `${status}${body.adminReply ? " · reply sent" : ""}`,
  });

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleAdminIntegrations(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "analytics.view");
  if (result instanceof Response) return result;

  const db = getDB();
  let users: number | null = null;
  try {
    const row = await db.prepare("SELECT COUNT(*) AS c FROM profiles").first<{ c: number }>();
    users = Number(row?.c ?? 0);
  } catch {
    users = null;
  }

  let chat: { ok?: boolean; sockets?: number; onlineUsers?: number; maxSockets?: number } | null = null;
  if (config.internalSecret) {
    try {
      const res = await fetch(`${config.internalApiUrl}/internal/stats`, {
        headers: { "x-internal-secret": config.internalSecret },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) chat = (await res.json().catch(() => null)) as typeof chat;
    } catch {
      chat = null;
    }
  }

  let d1: { fileSize: number | null; numTables: number | null } | null = null;
  try {
    const t = await db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'").first<{ c: number }>();
    d1 = { fileSize: fs.statSync(config.dbPath).size, numTables: Number(t?.c ?? 0) };
  } catch {
    d1 = null;
  }

  const services = [
    { id: "resend", name: "Resend (email / OTP)", connected: Boolean(process.env.RESEND_API_KEY), detail: process.env.RESEND_FROM || "not configured" },
    { id: "razorpay", name: "Razorpay payments", connected: Boolean(process.env.RAZORPAY_KEY_SECRET && process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID), detail: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || "not configured" },
    { id: "razorpay_webhook", name: "Razorpay webhook", connected: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET), detail: "server-side payment verification" },
    { id: "revenuecat", name: "RevenueCat webhook", connected: Boolean(process.env.REVENUECAT_WEBHOOK_SECRET), detail: "Play Store / App Store billing" },
    { id: "telegram_webhook", name: "Telegram webhook", connected: Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_WEBHOOK_SECRET), detail: "bot updates" },
    { id: "push", name: "Web Push (VAPID)", connected: Boolean(process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY && process.env.WEB_PUSH_PRIVATE_KEY), detail: process.env.VAPID_SUBJECT || "browser notifications" },
    { id: "chat", name: "Chat WebSocket", connected: Boolean(chat?.ok), detail: chat?.ok ? `${chat.sockets ?? 0} live sockets · ${chat.onlineUsers ?? 0} online` : "unreachable" },
  ];

  return c.json({
    version: process.env.APP_VERSION || "unknown",
    role: result.role,
    firebase: { users, projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "" },
    chat,
    d1,
    services,
  }, 200, corsHeaders(origin));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function handleAdminEmail(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const result = await requirePermission(c, "email.send");
  if (result instanceof Response) return result;

  const db = getDB();
  const business = await getSettingsSection<BusinessSettings>(db, "business");
  const branding = await getSettingsSection<BrandingSettings>(db, "branding");
  const rl = await checkRateLimit(db, `admin-email:${result.uid}`, business.broadcastDailyLimit, 3_600_000);
  if (!rl.allowed) return c.json({ error: "Too many broadcasts. Try again later." }, 429, { ...corsHeaders(origin), "Retry-After": "3600" });

  const body = await c.req.json().catch(() => ({})) as { uids?: string[]; emails?: string[]; subject?: string; message?: string };
  const uids = Array.isArray(body.uids)
    ? body.uids.filter((u): u is string => typeof u === "string" && u.length > 0 && u.length <= 128).slice(0, 10_000)
    : [];
  // Cap the ad-hoc recipient list too, not just the uid cohort — an
  // unauthenticated-fan-out class mistake otherwise ends at the Resend bill.
  const customEmails = Array.isArray(body.emails)
    ? body.emails.map((e) => (e || "").trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)).slice(0, 1_000)
    : [];
  const subject = (body.subject || "").trim().slice(0, 200);
  const message = (body.message || "").trim().slice(0, 10_000);
  if ((uids.length === 0 && customEmails.length === 0) || !subject || !message) {
    return c.json({ error: "uids or emails, subject and message required" }, 400, corsHeaders(origin));
  }

  const resendKey = process.env.RESEND_API_KEY || "";
  if (!resendKey) return c.json({ error: "Resend not configured (RESEND_API_KEY missing)" }, 500, corsHeaders(origin));
  const from = process.env.RESEND_FROM || "Meetzo <no-reply@meetzo.online>";

  const resolved = new Map<string, string>();
  const namesByEmail = new Map<string, string>();
  for (let i = 0; i < uids.length; i += 500) {
    const chunk = uids.slice(i, i + 500);
    try {
      const rows = await db.prepare(
        `SELECT uid, email, full_name FROM profiles WHERE uid IN (${chunk.map(() => "?").join(", ")})`
      ).bind(...chunk).all<{ uid: string; email: string | null; full_name: string | null }>();
      for (const row of rows.results || []) {
        if (row.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
          resolved.set(row.uid, row.email);
          if (row.full_name) namesByEmail.set(row.email.toLowerCase(), row.full_name);
        }
      }
    } catch {
      // skip unresolved chunk
    }
  }

  const emails = Array.from(new Set([...customEmails, ...resolved.values()]));
  if (emails.length === 0) {
    return c.json({ error: "No valid recipient emails found (selected users may not have an email stored yet)" }, 400, corsHeaders(origin));
  }

  const accent = /^#[0-9a-fA-F]{6}$/.test(branding.accentColor) ? branding.accentColor : "#e11d48";
  const logo = branding.logoUrl
    ? `<img src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.productName)}" style="max-height:44px;margin:0 0 16px" />`
    : "";
  const footer = branding.emailFooter || `— ${branding.productName} Team`;
  const today = new Date().toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

  // Resolve {{variables}} per recipient. Templates are written once; the name,
  // address, product and footer are filled in privately for each delivery.
  const merge = (text: string, name: string, email: string): string =>
    text
      .replace(/\{\{\s*name\s*\}\}/gi, name)
      .replace(/\{\{\s*email\s*\}\}/gi, email)
      .replace(/\{\{\s*product\s*\}\}/gi, branding.productName)
      .replace(/\{\{\s*date\s*\}\}/gi, today)
      .replace(/\{\{\s*support\s*\}\}/gi, branding.supportEmail)
      .replace(/\{\{\s*footer\s*\}\}/gi, footer);

  const renderFor = (to: string): { subject: string; html: string } => {
    const name = namesByEmail.get(to.toLowerCase()) || to.split("@")[0] || "there";
    const personalSubject = merge(subject, name, to);
    const personalBody = merge(message, name, to);
    return {
      subject: personalSubject,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;background:#fff8f0;border-radius:16px">
    ${logo}
    <h2 style="color:${accent};margin:0 0 12px">${escapeHtml(personalSubject)}</h2>
    <p style="color:#333;line-height:1.6;white-space:pre-wrap">${escapeHtml(personalBody)}</p>
    <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
    <p style="color:#999;font-size:12px;margin:0">${escapeHtml(footer)}</p>
  </div>`,
    };
  };

  const BATCH_SIZE = 100;
  let totalSent = 0;
  const errors: string[] = [];

  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const chunk = emails.slice(i, i + BATCH_SIZE);
    try {
      const res = chunk.length === 1
        ? await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
            signal: AbortSignal.timeout(15_000),
            body: JSON.stringify({ from, to: chunk[0], ...renderFor(chunk[0]) }),
          })
        : await fetch("https://api.resend.com/emails/batch", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${resendKey}` },
            signal: AbortSignal.timeout(15_000),
            body: JSON.stringify(chunk.map((to) => ({ from, to, ...renderFor(to) }))),
          });

      if (res.ok) {
        totalSent += chunk.length;
      } else {
        const detail = await res.text().catch(() => "");
        errors.push(detail.slice(0, 200) || `HTTP ${res.status}`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : "send failed");
    }
  }

  if (totalSent > 0) {
    // The audit trail the Email tab shows. Before this, a broadcast left no
    // trace at all: `email_log` had no writer, so "who have we mailed" was
    // unanswerable after the tab was closed.
    void recordEmailBroadcast({
      senderUid: String(result.uid),
      subject,
      body: message,
      recipients: totalSent,
    }).catch((err) => {
      console.warn("[admin] email log failed:", err instanceof Error ? err.message : err);
    });
  }

  await recordAudit(db, {
    actorUid: String(result.uid),
    actorRole: result.role,
    action: "email.broadcast",
    targetType: "broadcast",
    targetId: null,
    detail: `“${subject}”Â → ${totalSent}/${emails.length} delivered`,
  });

  return c.json({
    ok: totalSent > 0,
    sent: totalSent,
    failed: emails.length - totalSent,
    error: totalSent === 0 ? (errors[0] || "No emails sent") : undefined,
  }, totalSent > 0 ? 200 : 500, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// /api/admin/email-log (GET)
// ---------------------------------------------------------------------------
/** Recent outbound broadcasts, newest first, for the admin Email tab. */
export async function handleAdminEmailLog(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "email.send");
  if (guard instanceof Response) return guard;

  const db = getDB();
  const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), 100);
  const rows = await db
    .prepare(
      `SELECT e.id, e.sender_uid, e.subject, e.recipient_count, e.sent_at, p.full_name AS sender_name
       FROM email_log e LEFT JOIN profiles p ON p.uid = e.sender_uid
       ORDER BY e.sent_at DESC LIMIT ?`,
    )
    .bind(limit)
    .all<{ id: string; sender_uid: string | null; subject: string; recipient_count: number; sent_at: string; sender_name: string | null }>();

  return c.json({
    emails: (rows.results || []).map((row) => ({
      id: row.id,
      senderUid: row.sender_uid,
      senderName: row.sender_name || (row.sender_uid || "").slice(0, 8) || "unknown",
      subject: row.subject,
      recipients: Number(row.recipient_count || 0),
      sentAt: row.sent_at,
    })),
  }, 200, corsHeaders(origin));
}

// ---------------------------------------------------------------------------
// Admin ecosystem — overview, rich member list, settings, permissions,
// templates, audit and coupons.
// ---------------------------------------------------------------------------

/** One call that fills the whole overview page: KPIs, queues and activity. */
export async function handleAdminOverview(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "overview.view");
  if (guard instanceof Response) return guard;

  const db = getDB();
  const counts = await db.batch([
    db.prepare("SELECT COUNT(*) AS c FROM profiles"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime('now', '-7 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime('now', '-5 minute')"),
    db.prepare(`SELECT COUNT(*) AS c FROM profiles
                WHERE plan_tier != 'free' AND premium_status = 'active'
                  AND (premium_expires_at IS NULL OR datetime(premium_expires_at) > datetime('now'))`),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE verified = 'verified'"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE moderation_status = 'banned'"),
    db.prepare("SELECT COUNT(*) AS c FROM matches"),
    db.prepare("SELECT COUNT(*) AS c FROM messages"),
    db.prepare("SELECT COALESCE(SUM(CASE WHEN (status IN ('captured','partially_refunded','refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS c FROM payments WHERE (status IN ('captured','partially_refunded','refunded') OR amount < 0) AND datetime(created_at) >= datetime('now', '-1 day')"),
    db.prepare("SELECT COALESCE(SUM(CASE WHEN (status IN ('captured','partially_refunded','refunded') AND amount > 0) OR amount < 0 THEN amount ELSE 0 END), 0) AS c FROM payments WHERE (status IN ('captured','partially_refunded','refunded') OR amount < 0) AND datetime(created_at) >= datetime(?, 'start of month')").bind(nowIso()),
    db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS c FROM appeals WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS c FROM feedback WHERE status = 'open'"),
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE verified = 'pending'"),
    db.prepare("SELECT COUNT(*) AS c FROM reports"),
    db.prepare("SELECT COUNT(*) AS c FROM feedback"),
    // The referral ledger is its own queue: an invite held for review means a
    // real member is waiting on a decision, so it belongs in the attention
    // counts next to reports and appeals.
    db.prepare("SELECT COUNT(*) AS c FROM referrals WHERE status = 'review'"),
    db.prepare("SELECT COUNT(*) AS c FROM referrals"),
    db.prepare("SELECT COUNT(*) AS c FROM refund_requests WHERE status = 'pending'"),
  ]);
  const n = (i: number): number => Number(counts[i].results?.[0]?.c ?? 0);

  const [recentUsers, recentReports, recentPayments, recentAppeals, recentFeedback, recentVerifications] = await Promise.all([
    db.prepare("SELECT * FROM profiles ORDER BY created_at DESC LIMIT 8").all<Record<string, unknown>>(),
    db.prepare(`SELECT r.*, p1.full_name AS reporter_name, p2.full_name AS reported_name
                FROM reports r
                LEFT JOIN profiles p1 ON p1.uid = r.reporter_uid
                LEFT JOIN profiles p2 ON p2.uid = r.reported_uid
                ORDER BY r.created_at DESC LIMIT 8`).all(),
    db.prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT 8").all(),
    db.prepare(`SELECT a.*, p.full_name FROM appeals a LEFT JOIN profiles p ON p.uid = a.uid
                ORDER BY a.created_at DESC LIMIT 8`).all(),
    db.prepare(`SELECT f.*, p.full_name FROM feedback f LEFT JOIN profiles p ON p.uid = f.uid
                ORDER BY f.created_at DESC LIMIT 8`).all(),
    db.prepare("SELECT * FROM profiles WHERE verified = 'pending' ORDER BY updated_at DESC LIMIT 8").all<Record<string, unknown>>(),
  ]);

  let d1Bytes: number | null = null;
  let d1Tables: number | null = null;
  try {
    d1Bytes = fs.statSync(config.dbPath).size;
    const tableRow = await db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type = 'table'").first<{ c: number }>();
    d1Tables = Number(tableRow?.c ?? 0);
  } catch {
    d1Bytes = null;
  }

  const channels = await db.batch([
    db.prepare("SELECT COUNT(*) AS c FROM profiles WHERE telegram_id IS NOT NULL AND telegram_id != ''"),
    db.prepare("SELECT COUNT(*) AS c FROM telegram_groups"),
    db.prepare("SELECT COUNT(*) AS c FROM email_log"),
  ]);
  const cn = (i: number): number => Number(channels[i].results?.[0]?.c ?? 0);

  const safeCount = async (sql: string, ...params: unknown[]): Promise<number> => {
    try {
      const row = await db.prepare(sql).bind(...params).first<{ c: number }>();
      return Number(row?.c ?? 0);
    } catch {
      return 0;
    }
  };

  const nowStamp = nowIso();
  const [
    promptFlags,
    openDsars,
    overdueDsars,
    deadJobs,
    activeCoupleSpaces,
    activeSpotlights,
    activeLegalHolds,
    activeVenues,
    totalCreators,
  ] = await Promise.all([
    safeCount("SELECT COUNT(*) AS c FROM prompt_answer_flags WHERE status = 'open'"),
    safeCount("SELECT COUNT(*) AS c FROM dsar_requests WHERE status IN ('submitted','verified','in_progress','escalated')"),
    safeCount("SELECT COUNT(*) AS c FROM dsar_requests WHERE sla_deadline < ? AND status NOT IN ('completed','rejected','withdrawn')", nowStamp),
    safeCount("SELECT COUNT(*) AS c FROM durable_jobs WHERE status = 'dead'"),
    safeCount("SELECT COUNT(*) AS c FROM couple_spaces WHERE status = 'active'"),
    safeCount("SELECT COUNT(*) AS c FROM spotlight_sessions WHERE status = 'active' AND ends_at > ?", nowStamp),
    safeCount("SELECT COUNT(*) AS c FROM legal_holds WHERE status = 'active'"),
    safeCount("SELECT COUNT(*) AS c FROM meetup_venues WHERE active = 1"),
    safeCount("SELECT COUNT(*) AS c FROM creator_profiles"),
  ]);

  return c.json({
    generatedAt: nowStamp,
    stats: {
      users: n(0), newToday: n(1), new7d: n(2), active24h: n(3), onlineNow: n(4),
      premium: n(5), verified: n(6), banned: n(7), matches: n(8), messages: n(9),
      revenueToday: n(10), revenueMonth: n(11),
      openReports: n(12), openAppeals: n(13), openFeedback: n(14), pendingVerifications: n(15),
      totalReports: n(16), totalFeedback: n(17),
      openReferrals: n(18), totalReferrals: n(19),
      openRefundRequests: n(20),
    },
    queues: {
      verifications: n(15),
      reports: n(12),
      appeals: n(13),
      feedback: n(14),
      referrals: n(18),
      refundRequests: n(20),
      promptFlags,
      openDsars,
      overdueDsars,
      deadJobs,
    },
    ecosystem: {
      activeCoupleSpaces,
      activeSpotlights,
      activeLegalHolds,
      activeVenues,
      totalCreators,
    },
    channels: { telegramLinked: cn(0), telegramGroups: cn(1), broadcasts: cn(2) },
    storage: { d1Bytes, d1Tables },
    recent: {
      users: (recentUsers.results || []).map((row) => mapProfileRow(row, true)),
      reports: recentReports.results || [],
      payments: recentPayments.results || [],
      appeals: recentAppeals.results || [],
      feedback: recentFeedback.results || [],
      verifications: (recentVerifications.results || []).map((row) => mapProfileRow(row, true)),
    },
  }, 200, corsHeaders(origin));
}

/** Member directory with server-side filters, sorting and a real total. */
export async function handleAdminUsers(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "users.view");
  if (guard instanceof Response) return guard;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 50, 500);
  const q = (url.searchParams.get("q") || "").trim();
  const status = (url.searchParams.get("status") || "all").trim();
  const gender = (url.searchParams.get("gender") || "all").trim();
  const plan = (url.searchParams.get("plan") || "all").trim();
  const country = (url.searchParams.get("country") || "").trim();
  const sort = (url.searchParams.get("sort") || "newest").trim();

  const where: string[] = [];
  const params: unknown[] = [];
  if (q) {
    where.push("(full_name LIKE ? OR email LIKE ? OR city LIKE ? OR location LIKE ? OR uid = ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, q);
  }
  if (gender !== "all") {
    where.push("gender = ?");
    params.push(gender);
  }
  if (plan === "premium") where.push("plan_tier != 'free'");
  if (plan === "free") where.push("plan_tier = 'free'");
  if (plan !== "all" && plan !== "premium" && plan !== "free") {
    where.push("plan_tier = ?");
    params.push(plan);
  }
  if (country) {
    where.push("(location = ? OR location LIKE ?)");
    params.push(country, `%, ${country}`);
  }
  switch (status) {
    case "banned": where.push("moderation_status = 'banned'"); break;
    case "warned": where.push("moderation_status = 'warned'"); break;
    case "verified": where.push("verified = 'verified'"); break;
    case "unverified": where.push("verified != 'verified'"); break;
    case "pending": where.push("verified = 'pending'"); break;
    case "dead":
      where.push("(last_seen_at IS NULL OR datetime(last_seen_at) < datetime('now', '-30 day'))");
      break;
    case "active":
      where.push("datetime(last_seen_at) >= datetime('now', '-30 day')");
      break;
    case "incomplete":
      where.push(`(full_name IS NULL OR full_name = '' OR full_name = 'New User'
                   OR age IS NULL OR gender IS NULL
                   OR location IS NULL OR location = ''
                   OR photos IS NULL OR photos = '[]'
                   OR languages IS NULL OR languages = '[]')`);
      break;
    case "badloc": {
      const countryNames = [...COUNTRY_SET];
      where.push(`(location IS NULL OR TRIM(location) = '' OR location NOT IN (${countryNames.map(() => "?").join(",")}))`);
      params.push(...countryNames);
      break;
    }
    default: break;
  }

  const orderSql =
    sort === "oldest" ? "created_at ASC"
    : sort === "name" ? "full_name COLLATE NOCASE ASC"
    : sort === "last_seen" ? "last_seen_at DESC"
    : "created_at DESC";

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const db = getDB();
  const [rows, totalRow] = await Promise.all([
    db.prepare(`SELECT * FROM profiles ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
      .bind(...params, limit, offset)
      .all<Record<string, unknown>>(),
    db.prepare(`SELECT COUNT(*) AS c FROM profiles ${whereSql}`).bind(...params).first<{ c: number }>(),
  ]);

  return c.json({
    rows: (rows.results || []).map((row) => mapProfileRow(row, true)),
    total: Number(totalRow?.c ?? 0),
    limit,
    offset,
  }, 200, corsHeaders(origin));
}

/** Business, branding and console defaults, plus the caller's matrix. */
export async function handleAdminSettings(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "settings.view");
  if (guard instanceof Response) return guard;

  const db = getDB();

  if (c.req.method === "GET") {
    const [settings, permissions, resolvedAll] = await Promise.all([
      getAllSettings(db),
      resolvePermissions(db, guard.role),
      Promise.all(
        (["admin", "manager", "viewer"] as AdminRole[]).map(async (role) => [role, await resolvePermissions(db, role)] as const),
      ),
    ]);
    return c.json({
      settings,
      permissions,
      definitions: PERMISSION_DEFINITIONS,
      defaults: DEFAULT_ROLE_PERMISSIONS,
      matrix: Object.fromEntries(resolvedAll),
      can: {
        manage: await hasPermission(db, guard.role, "settings.manage"),
        branding: await hasPermission(db, guard.role, "branding.manage"),
        permissions: await hasPermission(db, guard.role, "permissions.manage"),
        coupons: await hasPermission(db, guard.role, "coupons.manage"),
        templates: await hasPermission(db, guard.role, "email.templates"),
      },
      version: process.env.APP_VERSION || "unknown",
    }, 200, corsHeaders(origin));
  }

  if (c.req.method === "PUT") {
    const body = await c.req.json().catch(() => ({})) as {
      section?: string;
      value?: unknown;
      business?: Partial<BusinessSettings>;
      branding?: Partial<BrandingSettings>;
      console?: Partial<ConsoleDefaults>;
    };
    const sections: Array<{ key: "business" | "branding" | "console"; value: unknown; permission: PermissionKey }> = [];
    if (body.section) {
      if (!isSettingsKey(body.section)) return c.json({ error: "Unknown settings section" }, 400, corsHeaders(origin));
      const permission: PermissionKey =
        body.section === "branding" ? "branding.manage" : "settings.manage";
      sections.push({ key: body.section, value: body.value, permission });
    }
    if (body.business) sections.push({ key: "business", value: body.business, permission: "settings.manage" });
    if (body.branding) sections.push({ key: "branding", value: body.branding, permission: "branding.manage" });
    if (body.console) sections.push({ key: "console", value: body.console, permission: "settings.manage" });
    if (sections.length === 0) return c.json({ error: "Nothing to update" }, 400, corsHeaders(origin));

    for (const section of sections) {
      if (!(await hasPermission(db, guard.role, section.permission))) {
        return c.json({ error: "Insufficient permissions", permission: section.permission }, 403, corsHeaders(origin));
      }
    }

    for (const section of sections) {
      if (section.key === "business") {
        await saveSettingsSection(db, "business", sanitizeBusinessSettings(section.value as Partial<BusinessSettings>), guard.uid);
      } else if (section.key === "branding") {
        await saveSettingsSection(db, "branding", sanitizeBrandingSettings(section.value as Partial<BrandingSettings>), guard.uid);
      } else {
        await saveSettingsSection(db, "console", sanitizeConsoleDefaults(section.value as Partial<ConsoleDefaults>), guard.uid);
      }
    }

    await recordAudit(db, {
      actorUid: guard.uid,
      actorRole: guard.role,
      action: "settings.update",
      targetType: "settings",
      targetId: sections.map((s) => s.key).join(","),
      detail: `Updated ${sections.map((s) => s.key).join(", ")} settings`,
    });

    return c.json({ ok: true, settings: await getAllSettings(db) }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

/** Permission matrix: read for the team page, write for the matrix editor. */
export async function handleAdminPermissions(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();

  if (c.req.method === "GET") {
    const guard = await requirePermission(c, "team.view");
    if (guard instanceof Response) return guard;
    const roles: AdminRole[] = ["admin", "manager", "viewer"];
    const resolved = Object.fromEntries(
      await Promise.all(roles.map(async (role) => [role, await resolvePermissions(db, role)] as const)),
    );
    let overrides: Array<{ role: string; permission: string; allowed: number; updated_at: string }> = [];
    try {
      const rows = await db.prepare("SELECT role, permission, allowed, updated_at FROM admin_permissions ORDER BY role, permission").all();
      overrides = (rows.results || []) as typeof overrides;
    } catch {
      overrides = [];
    }
    return c.json({
      definitions: PERMISSION_DEFINITIONS,
      defaults: Object.fromEntries(roles.map((role) => [role, DEFAULT_ROLE_PERMISSIONS[role]])),
      matrix: resolved,
      overrides,
      owner: DEFAULT_ROLE_PERMISSIONS.owner,
    }, 200, corsHeaders(origin));
  }

  if (c.req.method === "PUT") {
    const guard = await requirePermission(c, "permissions.manage");
    if (guard instanceof Response) return guard;
    const body = await c.req.json().catch(() => ({})) as {
      role?: string;
      permission?: string;
      allowed?: boolean;
      matrix?: Record<string, Record<string, boolean>>;
    };
    const writes: Array<{ role: string; permission: string; allowed: boolean }> = [];
    if (body.role && body.permission) {
      writes.push({ role: body.role, permission: body.permission, allowed: Boolean(body.allowed) });
    }
    if (body.matrix) {
      for (const [role, perms] of Object.entries(body.matrix)) {
        for (const [permission, allowed] of Object.entries(perms || {})) {
          writes.push({ role, permission, allowed: Boolean(allowed) });
        }
      }
    }
    if (writes.length === 0) return c.json({ error: "Nothing to update" }, 400, corsHeaders(origin));

    for (const write of writes) {
      if (!ADMIN_ROLES.includes(write.role as AdminRole) || write.role === "owner") {
        return c.json({ error: "The owner role cannot be changed" }, 400, corsHeaders(origin));
      }
      if (!isPermissionKey(write.permission)) {
        return c.json({ error: `Unknown permission: ${write.permission}` }, 400, corsHeaders(origin));
      }
    }

    for (const write of writes) {
      await db.prepare(`
        INSERT INTO admin_permissions (role, permission, allowed, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(role, permission) DO UPDATE SET
          allowed = excluded.allowed,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at
      `).bind(write.role, write.permission, write.allowed ? 1 : 0, guard.uid, nowIso()).run();
    }

    await recordAudit(db, {
      actorUid: guard.uid,
      actorRole: guard.role,
      action: "permissions.update",
      targetType: "permission_matrix",
      detail: writes.map((w) => `${w.role}.${w.permission}=${w.allowed}`).join(", "),
    });

    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

/** Reusable broadcast templates. */
export async function handleAdminTemplates(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "email.templates");
  if (guard instanceof Response) return guard;
  const db = getDB();
  await ensureDefaultTemplates(db);

  if (c.req.method === "GET") {
    const rows = await db.prepare("SELECT * FROM admin_email_templates ORDER BY category, name").all<Record<string, unknown>>();
    const templates: EmailTemplate[] = (rows.results || []).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      category: String(row.category),
      subject: String(row.subject),
      body: String(row.body),
      createdBy: (row.created_by as string | null) ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    }));
    return c.json({ templates }, 200, corsHeaders(origin));
  }

  if (c.req.method === "POST") {
    const body = await c.req.json().catch(() => ({})) as {
      name?: string; category?: string; subject?: string; body?: string;
    };
    const name = (body.name || "").trim().slice(0, 120);
    const subject = (body.subject || "").trim().slice(0, 200);
    const text = (body.body || "").trim().slice(0, 20000);
    const category = (body.category || "broadcast").trim().slice(0, 40) || "broadcast";
    if (!name || !subject || !text) {
      return c.json({ error: "name, subject and body are required" }, 400, corsHeaders(origin));
    }
    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO admin_email_templates (id, name, category, subject, body, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, name, category, subject, text, guard.uid, nowIso(), nowIso()).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "template.create",
      targetType: "email_template", targetId: id, detail: name,
    });
    return c.json({ ok: true, id }, 200, corsHeaders(origin));
  }

  if (c.req.method === "PUT") {
    const body = await c.req.json().catch(() => ({})) as {
      id?: string; name?: string; category?: string; subject?: string; body?: string;
    };
    if (!body.id) return c.json({ error: "id required" }, 400, corsHeaders(origin));
    const existing = await db.prepare("SELECT * FROM admin_email_templates WHERE id = ?").bind(body.id).first<Record<string, unknown>>();
    if (!existing) return c.json({ error: "Template not found" }, 404, corsHeaders(origin));
    const name = (body.name ?? String(existing.name)).trim().slice(0, 120);
    const subject = (body.subject ?? String(existing.subject)).trim().slice(0, 200);
    const text = (body.body ?? String(existing.body)).trim().slice(0, 20000);
    const category = (body.category ?? String(existing.category)).trim().slice(0, 40) || "broadcast";
    if (!name || !subject || !text) {
      return c.json({ error: "name, subject and body are required" }, 400, corsHeaders(origin));
    }
    await db.prepare(`
      UPDATE admin_email_templates SET name = ?, category = ?, subject = ?, body = ?, updated_at = ?
      WHERE id = ?
    `).bind(name, category, subject, text, nowIso(), body.id).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "template.update",
      targetType: "email_template", targetId: body.id, detail: name,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (c.req.method === "DELETE") {
    const url = new URL(c.req.url);
    const id = (url.searchParams.get("id") || "").trim();
    if (!id) return c.json({ error: "id required" }, 400, corsHeaders(origin));
    await db.prepare("DELETE FROM admin_email_templates WHERE id = ?").bind(id).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "template.delete",
      targetType: "email_template", targetId: id,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

/** Paged, searchable admin audit trail. */
export async function handleAdminAudit(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const guard = await requirePermission(c, "audit.view");
  if (guard instanceof Response) return guard;

  const url = new URL(c.req.url);
  const { limit, offset } = pageParams(url, 50, 200);
  const q = (url.searchParams.get("q") || "").trim();
  const action = (url.searchParams.get("action") || "").trim();
  const actor = (url.searchParams.get("actor") || "").trim();
  const from = (url.searchParams.get("from") || "").trim();
  const to = (url.searchParams.get("to") || "").trim();

  const where: string[] = [];
  const params: unknown[] = [];
  if (q) {
    where.push("(a.action LIKE ? OR a.detail LIKE ? OR a.target_id LIKE ? OR a.actor_uid = ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, q);
  }
  if (action && action !== "all") {
    where.push("a.action = ?");
    params.push(action);
  }
  if (actor) {
    where.push("a.actor_uid = ?");
    params.push(actor);
  }
  if (from) { where.push("datetime(a.created_at) >= datetime(?)"); params.push(from); }
  if (to) { where.push("datetime(a.created_at) <= datetime(?)"); params.push(to); }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const db = getDB();
  const [rows, total, actions] = await Promise.all([
    db.prepare(`
      SELECT a.*, p.full_name AS actor_name, p.photos AS actor_photos
      FROM admin_audit_log a LEFT JOIN profiles p ON p.uid = a.actor_uid
      ${whereSql}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT ? OFFSET ?
    `).bind(...params, limit, offset).all(),
    db.prepare(`SELECT COUNT(*) AS c FROM admin_audit_log a ${whereSql}`).bind(...params).first<{ c: number }>(),
    db.prepare("SELECT DISTINCT action FROM admin_audit_log ORDER BY action").all<{ action: string }>(),
  ]);

  return c.json({
    entries: rows.results || [],
    total: Number(total?.c ?? 0),
    limit,
    offset,
    actions: (actions.results || []).map((row) => row.action),
  }, 200, corsHeaders(origin));
}

function sanitizeCouponInput(input: Partial<AdminCoupon>): { ok: boolean; coupon?: AdminCoupon; error?: string } {
  const code = String(input.code || "").trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,32}$/.test(code)) {
    return { ok: false, error: "Code must be 3–32 characters: A–Z, 0–9, _ or -" };
  }
  const discountPercent = Math.round(Number(input.discountPercent));
  if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 100) {
    return { ok: false, error: "Discount must be between 1 and 100 percent" };
  }
  const minAmountPaise = input.minAmountPaise == null || input.minAmountPaise === undefined
    ? null
    : Math.max(0, Math.round(Number(input.minAmountPaise)));
  const planTypes = Array.isArray(input.planTypes)
    ? input.planTypes.filter((v): v is "subscription" | "consumable" => v === "subscription" || v === "consumable")
    : null;
  const expiresAt = input.expiresAt ? String(input.expiresAt).slice(0, 40) : null;
  return {
    ok: true,
    coupon: {
      code,
      discountPercent,
      description: String(input.description || "").slice(0, 300),
      minAmountPaise,
      planTypes: planTypes && planTypes.length > 0 ? planTypes : null,
      expiresAt,
      active: input.active !== false,
      createdAt: "",
      updatedAt: "",
    },
  };
}

/** Coupon catalogue. Reading is part of the payments surface. */
export async function handleAdminCoupons(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();

  if (c.req.method === "GET") {
    const guard = await requirePermission(c, "payments.view");
    if (guard instanceof Response) return guard;
    return c.json({ coupons: await listCoupons(db) }, 200, corsHeaders(origin));
  }

  const guard = await requirePermission(c, "coupons.manage");
  if (guard instanceof Response) return guard;

  if (c.req.method === "POST") {
    const body = await c.req.json().catch(() => ({})) as Partial<AdminCoupon>;
    const parsed = sanitizeCouponInput(body);
    if (!parsed.ok || !parsed.coupon) return c.json({ error: parsed.error || "Invalid coupon" }, 400, corsHeaders(origin));
    const coupon = parsed.coupon;
    const existing = await db.prepare("SELECT code FROM admin_coupons WHERE code = ?").bind(coupon.code).first();
    if (existing) return c.json({ error: "A coupon with this code already exists" }, 409, corsHeaders(origin));
    await db.prepare(`
      INSERT INTO admin_coupons
        (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      coupon.code, coupon.discountPercent, coupon.description, coupon.minAmountPaise,
      coupon.planTypes ? JSON.stringify(coupon.planTypes) : null,
      coupon.expiresAt, coupon.active ? 1 : 0, guard.uid, nowIso(), nowIso(),
    ).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "coupon.create",
      targetType: "coupon", targetId: coupon.code, detail: `${coupon.discountPercent}% off`,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (c.req.method === "PUT") {
    const body = await c.req.json().catch(() => ({})) as Partial<AdminCoupon> & { originalCode?: string };
    const originalCode = String(body.originalCode || body.code || "").trim().toUpperCase();
    if (!originalCode) return c.json({ error: "code required" }, 400, corsHeaders(origin));
    const existing = await db.prepare("SELECT code FROM admin_coupons WHERE code = ?").bind(originalCode).first();
    if (!existing) return c.json({ error: "Coupon not found" }, 404, corsHeaders(origin));
    const parsed = sanitizeCouponInput({ ...body, code: body.code || originalCode });
    if (!parsed.ok || !parsed.coupon) return c.json({ error: parsed.error || "Invalid coupon" }, 400, corsHeaders(origin));
    const coupon = parsed.coupon;
    if (coupon.code !== originalCode) {
      const clash = await db.prepare("SELECT code FROM admin_coupons WHERE code = ?").bind(coupon.code).first();
      if (clash) return c.json({ error: "A coupon with this code already exists" }, 409, corsHeaders(origin));
    }
    await db.prepare(`
      UPDATE admin_coupons SET
        code = ?, discount_percent = ?, description = ?, min_amount_paise = ?,
        plan_types = ?, expires_at = ?, active = ?, updated_at = ?
      WHERE code = ?
    `).bind(
      coupon.code, coupon.discountPercent, coupon.description, coupon.minAmountPaise,
      coupon.planTypes ? JSON.stringify(coupon.planTypes) : null,
      coupon.expiresAt, coupon.active ? 1 : 0, nowIso(), originalCode,
    ).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "coupon.update",
      targetType: "coupon", targetId: coupon.code, detail: `${coupon.discountPercent}% off · ${coupon.active ? "active" : "paused"}`,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  if (c.req.method === "DELETE") {
    const url = new URL(c.req.url);
    const code = (url.searchParams.get("code") || "").trim().toUpperCase();
    if (!code) return c.json({ error: "code required" }, 400, corsHeaders(origin));
    await db.prepare("DELETE FROM admin_coupons WHERE code = ?").bind(code).run();
    await recordAudit(db, {
      actorUid: guard.uid, actorRole: guard.role, action: "coupon.delete",
      targetType: "coupon", targetId: code,
    });
    return c.json({ ok: true }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Method not allowed" }, 405, corsHeaders(origin));
}

/**
 * Public client configuration: only what a client may safely know. Used by the
 * announcement banner and by checkout to hide premium when it is switched off.
 */
export async function handlePublicConfig(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();
  const [business, branding] = await Promise.all([
    getSettingsSection<BusinessSettings>(db, "business"),
    getSettingsSection<BrandingSettings>(db, "branding"),
  ]);
  const announcement = business.announcement;
  const expired = announcement.expiresAt ? new Date(announcement.expiresAt).getTime() < Date.now() : false;
  return c.json({
    productName: branding.productName,
    supportEmail: branding.supportEmail,
    accentColor: branding.accentColor,
    logoUrl: branding.logoUrl,
    signupOpen: business.signupOpen,
    premiumEnabled: business.premiumEnabled,
    maintenanceMode: business.maintenanceMode,
    announcement: announcement.enabled && !expired
      ? { text: announcement.text, level: announcement.level, link: announcement.link, expiresAt: announcement.expiresAt }
      : null,
  }, 200, corsHeaders(origin));
}

/**
 * GET /api/admin/referrals — who invited whom, with the signals that decided
 * it. PATCH /api/admin/referrals/:id — approve or reject an invite held for
 * review. The audit log records every manual decision.
 */
export async function handleAdminReferrals(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();

  if (c.req.method === "PATCH") {
    const guard = await requirePermission(c, "users.moderate");
    if (guard instanceof Response) return guard;
    const id = c.req.param("id") || "";
    const body = await c.req.json().catch(() => ({})) as { decision?: string; reason?: string };
    const decision = body.decision === "qualified" ? "qualified" : body.decision === "rejected" ? "rejected" : null;
    if (!id || !decision) return err("decision must be qualified or rejected", 400, origin);
    // The row keeps a machine reason the clients can translate; a moderator's
    // free-text note goes to the audit entry below, where a human reads it.
    // Writing the note into referrals.reason used to make the ledger's reason
    // column hold prose that no client could map to a label.
    const note = (body.reason || "").trim().slice(0, 200);
    const result = await decideReferral(db, id, decision, "manual_rejection");
    if (!result.ok) {
      return result.status === "already_attributed"
        ? err("This member already has another accepted referral", 409, origin)
        : err("Referral not found", 404, origin);
    }
    await recordAudit(db, {
      actorUid: guard.uid,
      actorRole: guard.role,
      action: decision === "qualified" ? "referral.approve" : "referral.reject",
      targetType: "referral",
      targetId: id,
      detail: note ? `${decision}: ${note}` : decision,
    });
    return json({ ok: true, status: result.status, rewardGranted: Boolean(result.rewardGranted) }, 200, origin);
  }

  const guard = await requirePermission(c, "users.view");
  if (guard instanceof Response) return guard;

  const url = new URL(c.req.url);
  const status = (url.searchParams.get("status") || "").trim();
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);

  const where: string[] = [];
  const params: unknown[] = [];
  if (status) {
    where.push("r.status = ?");
    params.push(status);
  }
  if (q) {
    // One box for the three things a moderator actually has in front of them:
    // the code on a screenshot, the referrer, the invitee.
    const like = `%${q}%`;
    where.push("(r.code LIKE ? OR rp.full_name LIKE ? OR rp.email LIKE ? OR ip.full_name LIKE ? OR ip.email LIKE ?)");
    params.push(like, like, like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  // The count has to join the same profiles: `q` filters on their names, and a
  // count that skipped the joins would fail with "no such column: rp.full_name".
  const profileJoins = `LEFT JOIN profiles rp ON rp.uid = r.referrer_uid
                        LEFT JOIN profiles ip ON ip.uid = r.referred_uid`;

  const [rows, total, counts, rewards] = await Promise.all([
    db.prepare(
      `SELECT r.id, r.referrer_uid, r.referred_uid, r.code, r.status, r.reason,
              r.risk_score, r.risk_flags, r.platform, r.created_at, r.qualified_at,
              r.rejected_at, r.reward_id,
              rp.full_name AS referrer_name, rp.email AS referrer_email,
              ip.full_name AS invitee_name, ip.email AS invitee_email,
              rw.expires_at AS reward_expires_at, rw.seen_at AS reward_seen_at
       FROM referrals r
       ${profileJoins}
       LEFT JOIN referral_rewards rw ON rw.uid = r.referrer_uid AND rw.kind = 'trial_2_invites'
       ${whereSql}
       ORDER BY r.created_at DESC LIMIT ? OFFSET ?`
    ).bind(...params, limit, offset).all(),
    db.prepare(`SELECT COUNT(*) AS c FROM referrals r ${profileJoins} ${whereSql}`).bind(...params).first<{ c: number }>(),
    db.prepare("SELECT status, COUNT(*) AS c FROM referrals GROUP BY status").all<{ status: string; c: number }>(),
    db.prepare(
      "SELECT COUNT(*) AS c, SUM(CASE WHEN julianday(expires_at) > julianday('now') THEN 1 ELSE 0 END) AS active FROM referral_rewards WHERE kind = 'trial_2_invites'"
    ).first<{ c: number; active: number }>(),
  ]);

  return json({
    total: Number(total?.c ?? 0),
    counts: Object.fromEntries((counts.results || []).map((row) => [row.status, Number(row.c)])),
    rewards: { granted: Number(rewards?.c ?? 0), active: Number(rewards?.active ?? 0) },
    items: (rows.results || []).map((row: Record<string, unknown>) => ({
      ...row,
      created_at: apiTimestamp(row.created_at),
      qualified_at: apiTimestamp(row.qualified_at),
      rejected_at: apiTimestamp(row.rejected_at),
      reward_expires_at: apiTimestamp(row.reward_expires_at),
      risk_flags: (() => {
        try { return JSON.parse(String(row.risk_flags || "[]")); } catch { return []; }
      })(),
    })),
  }, 200, origin);
}

// ---------------------------------------------------------------------------
// GET /api/enterprise/profile-completeness
// ---------------------------------------------------------------------------
// Android's Profile screen ("Profile Strength") calls this. It previously
// only existed in the unregistered enterpriseFeatures.ts module, so the
// shipped app always got a 404 and the strength bar never rendered. The
// response shape satisfies the Android CompletenessResponse contract
// ({percentage, score, missingFields, suggestions}) plus breakdown detail.
async function handleProfileCompleteness(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const auth = getAuthUser(c);
  if (!auth) return err("Unauthorized", 401, origin);
  const db = getDB();
  const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!row) return err("Profile not found", 404, origin);

  const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const jsonCount = (v: unknown): number => {
    try {
      const parsed: unknown = JSON.parse(String(v || "[]"));
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  };
  const promptRow = await db.prepare(
    "SELECT COUNT(*) AS c FROM profile_prompt_answers WHERE uid = ?"
  ).bind(auth.uid).first<{ c: number }>().catch(() => null);

  const breakdown: Record<string, boolean> = {
    bio: text(row.bio).length >= 20,
    age: typeof row.age === "number" && row.age >= 18,
    gender: text(row.gender).length > 0,
    location: text(row.city).length > 0 || text(row.location).length > 0,
    height: typeof row.height === "number",
    occupation: text(row.occupation).length > 0,
    education: text(row.education).length > 0,
    interests: jsonCount(row.interests) >= 3,
    photos: jsonCount(row.photos) >= 1,
    verified: String(row.verified || "") === "verified",
    looking_for: text(row.looking_for).length > 0,
    age_preference: typeof row.age_min === "number" && typeof row.age_max === "number",
    lifestyle:
      ["smoking", "drinking", "exercise", "diet", "kids", "politics", "religion", "ethnicity", "zodiac"]
        .every((field) => text(row[field]).length > 0),
    prompt_answers: Number(promptRow?.c || 0) > 0,
    voice_intro: text(row.voice_intro_url).length > 0,
  };

  const entries = Object.entries(breakdown);
  const filled = entries.filter(([, done]) => done).length;
  const total = entries.length;
  const percentage = Math.round((filled / total) * 100);
  const missingFields = entries.filter(([, done]) => !done).map(([field]) => field);
  const tips: Record<string, string> = {
    bio: "Add a bio of at least 20 characters",
    age: "Add your age",
    gender: "Add your gender",
    location: "Add your city",
    height: "Add your height",
    occupation: "Add your occupation",
    education: "Add your education",
    interests: "Pick at least 3 interests",
    photos: "Add at least one photo",
    verified: "Verify your profile",
    looking_for: "Choose who you're looking for",
    age_preference: "Set your age preference",
    lifestyle: "Complete your lifestyle preferences",
    prompt_answers: "Answer at least one profile prompt",
    voice_intro: "Record a short voice intro",
  };
  const suggestions = missingFields.map((field) => tips[field]).filter(Boolean);

  await db.prepare(`
    INSERT INTO profile_completeness_scores (uid, completeness_score, filled_fields, total_fields, last_calculated)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      completeness_score = excluded.completeness_score,
      filled_fields = excluded.filled_fields,
      total_fields = excluded.total_fields,
      last_calculated = excluded.last_calculated
  `).bind(auth.uid, percentage, filled, total, nowIso()).run().catch(() => null);

  return json({ percentage, score: percentage, filled, total, missingFields, suggestions, breakdown }, 200, origin);
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------
export function registerApiRoutes(app: any): void {
  // Auth-gated
  app.get("/api/profile", handleProfile);
  app.post("/api/profile", handleProfile);
  app.get("/api/enterprise/profile-completeness", handleProfileCompleteness);
  app.post("/api/push/devices", handlePushDevices);
  app.delete("/api/push/devices", handlePushDevices);
  app.get("/api/push/devices", handlePushDevices);
  app.delete("/api/push/devices/:id", handlePushDeviceById);
  app.post("/api/push/test", handlePushTest);
  app.post("/api/profile/voice-intro", handleVoiceIntro);
  app.get("/api/profile/verification-photo", handleVerificationPhoto);
  app.post("/api/profile/verification-photo", bodyLimit({ maxSize: 15_000_000, onError: (c) => c.json({ error: "Photo too large" }, 413) }), handleVerificationPhoto);
  app.delete("/api/profile/voice-intro", handleVoiceIntro);
  // Read-only legacy recovery for old encrypted chats. New clients have no
  // key generation or backup-upload path.
  app.get("/api/profile/e2ee-key-backup", handleE2eeKeyBackup);
  app.post("/api/photo", bodyLimit({ maxSize: 15_000_000, onError: (c) => c.json({ error: "File exceeds 15MB limit" }, 413) }), handlePhoto);
  app.post("/api/story-media", bodyLimit({
    maxSize: 45_000_000, onError: (c) => c.json({ error: "Story media must be 45 MB or smaller." }, 413),
  }), handleStoryVideoUpload);
  app.get("/api/photo", handlePhoto);
  app.delete("/api/photo", handlePhoto);
  app.get("/api/discover", handleDiscover);
  app.get("/api/discover/daily-picks", handleDailyPicks);
  app.post("/api/swipe", handleSwipe);
  app.get("/api/swipe/rewind-state", handleSwipeRewindState);
  app.post("/api/swipe/rewind", handleSwipeRewind);
  app.post("/api/compliment", handleCompliment);
  app.get("/api/compliments", handleGetCompliments);
  app.get("/api/compliment", handleGetCompliments);
  app.get("/api/matches", handleMatches);
  // Private shortlist actions are mounted in savedProfiles.ts.
  app.post("/api/messages/read", handleMessagesRead);
  app.post("/api/match/:id/read", handleMessagesRead);
  app.delete("/api/account", handleAccountDelete);
  // Email-confirmed deletion, used by the app's Settings screen
  // (/api/otp/send → /api/otp/verify → this route with the returned proof).
  app.post("/api/account/delete", handleAccountDelete);
  app.post("/api/chat/upload", handleChatUpload);
  app.post("/api/match/:id/unmatch", handleUnmatch);
  app.post("/api/block", handleBlock);
  app.delete("/api/block", handleBlock);
  app.get("/api/blocked", handleBlock);
  app.post("/api/referral/apply", handleReferralApply);
  app.get("/api/referral/stats", handleReferralStats);
  // App-only trial program. The handler answers 404 to browsers on purpose.
  app.get("/api/referral/program", handleReferralProgram);
  app.post("/api/referral/trial/ack", handleReferralTrialAck);
  app.get("/api/likes", handleLikes);
  app.get("/api/like-state", handleLikeState);
  app.post("/api/profile-view", handleProfileView);
  app.get("/api/profile-views", handleProfileViews);
  app.delete("/api/profile-views", handleProfileViews);
  app.get("/api/safety/date-plans", handleDateSafetyPlans);
  app.post("/api/safety/date-plans", handleDateSafetyPlans);
  app.post("/api/safety/date-plans/:id/:action", handleDateSafetyPlanAction);
  app.get("/api/safety/date-plan-share", handlePublicDateSafetyPlan);
  app.post("/api/report", handleReport);
  app.post("/api/appeal", handleAppeal);
  app.get("/api/export", handleExport);
  app.post("/api/events", handleEvents);
  app.post("/api/login-log", handleLoginLog);
  app.post("/api/feedback", handleFeedback);

  // Admin
  // Public configuration (announcement banner / premium switch)
  app.get("/api/public/config", handlePublicConfig);

  app.get("/api/admin/check", handleAdminCheck);
  app.get("/api/admin/stats", handleAdminStats);
  app.get("/api/admin/overview", handleAdminOverview);
  app.get("/api/admin/analytics", handleAdminAnalytics);
  app.get("/api/admin/users", handleAdminUsers);
  app.get("/api/admin/profiles", handleAdminProfiles);
  app.get("/api/admin/user-detail", handleAdminUserDetail);
  app.get("/api/admin/payments", handleAdminPayments);
  app.post("/api/admin/payments/refund", handleAdminPaymentRefund);
  app.post("/api/admin/payments/revoke", handleAdminPaymentRevoke);
  app.get("/api/admin/refund-requests", handleAdminRefundRequests);
  app.post("/api/admin/refund-requests/:id/decision", handleAdminRefundRequestDecision);
  app.get("/api/billing/history", handleBillingHistory);
  app.post("/api/billing/refund-request", handleRefundRequestCreate);
  app.post("/api/billing/refund-request/cancel", handleRefundRequestCancel);
  app.get("/api/admin/reports", handleAdminReports);
  app.get("/api/admin/appeals", handleAdminAppeals);
  app.get("/api/admin/feedback", handleAdminFeedback);
  app.get("/api/admin/integrations", handleAdminIntegrations);
  app.post("/api/admin/email", handleAdminEmail);
  app.get("/api/admin/email-log", handleAdminEmailLog);
  app.patch("/api/admin/report/:id", handleAdminReportUpdate);
  app.patch("/api/admin/user/:uid", handleAdminUserUpdate);
  app.delete("/api/admin/user/:uid", handleAdminUserDelete);
  app.get("/api/admin/team", handleAdminTeam);
  app.put("/api/admin/team", handleAdminTeam);
  app.delete("/api/admin/team", handleAdminTeam);
  app.patch("/api/admin/appeal/:id", handleAdminAppealUpdate);
  app.patch("/api/admin/feedback/:id", handleAdminFeedbackUpdate);

  // Console ecosystem
  app.get("/api/admin/settings", handleAdminSettings);
  app.put("/api/admin/settings", handleAdminSettings);
  app.get("/api/admin/permissions", handleAdminPermissions);
  app.put("/api/admin/permissions", handleAdminPermissions);
  app.get("/api/admin/templates", handleAdminTemplates);
  app.post("/api/admin/templates", handleAdminTemplates);
  app.put("/api/admin/templates", handleAdminTemplates);
  app.delete("/api/admin/templates", handleAdminTemplates);
  app.get("/api/admin/audit", handleAdminAudit);
  app.get("/api/admin/referrals", handleAdminReferrals);
  app.patch("/api/admin/referrals/:id", handleAdminReferrals);

  app.get("/api/admin/coupons", handleAdminCoupons);
  app.post("/api/admin/coupons", handleAdminCoupons);
  app.put("/api/admin/coupons", handleAdminCoupons);
  app.delete("/api/admin/coupons", handleAdminCoupons);
}


