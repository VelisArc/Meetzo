import crypto from "node:crypto";
import {
  getDB,
  json,
  err,
  corsHeaders,
  clientIp,
  checkRateLimit,
  type AppContext,
  type D1DatabaseAdapter,
} from "./env.js";
import { config } from "../config.js";
import {
  nowIso,
  parseDbTimestamp,
  PREMIUM_WEEKLY_SUPER_LIKES,
} from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";

/**
 * Referral trial — two verified friends unlock 7 days of Premium.
 *
 * The offer is deliberately app-only: the program endpoint answers 404 unless
 * the request carries a native platform header, and only invites applied from
 * the app can count. A code applied on the website keeps its old bonus-likes
 * behaviour and is recorded as `legacy` so it never mints a premium month.
 *
 * Anti-abuse is a ledger, not a single check. Every attempt is stored with:
 *   - a one-way digest of the invitee's mailbox and IP,
 *   - the device ids seen for both accounts,
 *   - the account's age, provider and profile completeness,
 *   - a reason code and risk flags that the console can review.
 *
 * Hard rules reject outright (same mailbox, same device, a device already tied
 * to another account, disposable mailboxes, accounts that are not new, banned
 * accounts, invite bursts). Softer signals raise the score; a complete profile
 * with a high score is held for review instead of counted. A reward is granted
 * at most once per account and, through a device-digest flag that survives
 * account deletion, at most once per physical device.
 */

export const REFERRAL_THRESHOLD = 2;
/** Welcome likes granted to BOTH sides when an invite sticks (the copy across
 *  the apps has always promised +5). Was a literal 3 — a real under-delivery. */
export const WELCOME_BONUS_LIKES = 5;
export const TRIAL_DAYS = 7;
const REWARD_KIND = "trial_2_invites";
const NEW_ACCOUNT_DAYS = 7;
const INVITE_WINDOW_LIMIT = 8;
const REVIEW_SCORE = 35;
const DEVICE_FLAG_DAYS = 365;
const APP_PLATFORMS = new Set(["android", "ios"]);
const MAX_DEVICE_ID = 128;

/** Send SQLite timestamps to clients with an explicit UTC offset. */
function apiTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const parsed = parseDbTimestamp(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

// Small, maintained-by-hand list. Google sign-in cannot use these domains, so
// this mostly catches email+password accounts created with throwaway mail.
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com",
  "33mail.com", "anonbox.net", "burnermail.io", "byom.de",
  "discard.email", "discardmail.com", "dispostable.com",
  "dropmail.me", "emailondeck.com", "fakeinbox.com", "fakemail.net",
  "getairmail.com", "getnada.com", "guerrillamail.biz", "guerrillamail.com",
  "guerrillamail.de", "guerrillamail.info", "guerrillamail.net",
  "guerrillamail.org", "harakirimail.com", "inboxbear.com", "incognitomail.org",
  "jetable.org", "mailcatch.com", "maildrop.cc", "mailinator.com",
  "mailnesia.com", "mailnull.com", "mintemail.com", "moakt.com",
  "mohmal.com", "mytemp.email", "sharklasers.com", "spam4.me",
  "spamgourmet.com", "temp-mail.io", "temp-mail.org", "tempmail.com",
  "tempmail.dev", "tempmail.net", "tempmailo.com", "tempinbox.com",
  "throwawaymail.com", "trashmail.com", "trashmail.de", "yopmail.com",
]);

type Platform = "android" | "ios" | "web";

interface ProfileSignalRow {
  uid: string;
  email: string | null;
  email_canonical: string | null;
  full_name: string | null;
  age: number | null;
  gender: string | null;
  photos: string | null;
  provider: string | null;
  created_at: string | null;
  moderation_status: string | null;
  last_device_id: string | null;
  last_ip_hash: string | null;
  last_platform: string | null;
  plan_tier: string | null;
  premium_status: string | null;
  premium_expires_at: string | null;
  referred_by: string | null;
}

interface ReferralRow {
  id: string;
  referrer_uid: string;
  referred_uid: string;
  code: string;
  status: string;
  reason: string | null;
  risk_score: number;
  risk_flags: string | null;
  invitee_email_hash: string | null;
  invitee_device_id: string | null;
  invitee_ip_hash: string | null;
  referrer_device_id: string | null;
  referrer_ip_hash: string | null;
  platform: string | null;
  created_at: string;
  updated_at: string;
  qualified_at: string | null;
  rejected_at: string | null;
  reward_id: string | null;
}

interface Evaluation {
  status: "pending" | "qualified" | "review" | "rejected";
  reason: string | null;
  score: number;
  flags: string[];
  deviceId: string | null;
  ipHash: string | null;
  emailHash: string | null;
}

interface RewardRow {
  id: string;
  uid: string;
  kind: string;
  threshold: number;
  granted_at: string;
  expires_at: string;
  seen_at: string | null;
}

function currentUid(c: AppContext): string | null {
  const user = c.get("user") as { uid?: string } | undefined;
  return user?.uid || null;
}

/**
 * HMAC rather than a bare hash: a raw SHA-256 of an email address is a
 * dictionary lookup away from the address itself. The key is server-only and
 * never leaves the process.
 */
function digest(value: string): string {
  const key = config.internalSecret || "meetzo-referral-dev";
  return crypto.createHmac("sha256", key).update(value).digest("hex").slice(0, 32);
}

function canonicalEmail(email: string | null | undefined): string {
  const raw = String(email || "").trim().toLowerCase();
  if (!raw) return "";
  const at = raw.lastIndexOf("@");
  if (at <= 0) return raw;
  const domain = raw.slice(at + 1);
  if (domain !== "gmail.com" && domain !== "googlemail.com") return raw;
  let local = raw.slice(0, at).split("+")[0].replace(/\./g, "");
  if (!local) local = "unknown";
  return `${local}@gmail.com`;
}

function emailDomain(email: string | null | undefined): string {
  const raw = String(email || "").trim().toLowerCase();
  const at = raw.lastIndexOf("@");
  return at > 0 ? raw.slice(at + 1) : "";
}

function maskName(name: string | null | undefined): string | null {
  const value = String(name || "").trim();
  if (!value) return null;
  const parts = value.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 24);
  const initial = parts[parts.length - 1]?.[0] || "";
  return `${parts[0].slice(0, 20)} ${initial.toUpperCase()}.`;
}

function parsePhotos(value: string | null): string[] {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === "string" && p.length > 0) : [];
  } catch {
    return [];
  }
}

function parseFlags(value: string | null): string[] {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((f): f is string => typeof f === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The origins a native app request can come from.
 *
 * iOS loads from `capacitor://localhost`, Android from `https://localhost`.
 * The localhost development origins are here too, because the Capacitor app
 * in development loads the dev server directly and the referral offer has to
 * work there as well.
 */
const NATIVE_ORIGINS = new Set([
  "capacitor://localhost",
  "ionic://localhost",
  "https://localhost",
  "http://localhost",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
]);

/**
 * The native app origin of a request, or null when it did not come from one.
 *
 * A browser cannot choose its own Origin: the header is set by the browser
 * to the page's real origin. That is what makes it worth trusting where a
 * custom header is not.
 */
function nativeOriginOf(c: AppContext): string | null {
  const origin = (c.req.header("origin") || "").trim().toLowerCase();
  if (origin && NATIVE_ORIGINS.has(origin)) return origin;

  // Some WebViews omit Origin on a request they consider same-site. The
  // referer is the page they came from, and a page cannot forge its own
  // referer either.
  const referer = (c.req.header("referer") || "").trim().toLowerCase();
  if (referer) {
    try {
      const parsed = new URL(referer);
      const refererOrigin = parsed.origin.toLowerCase();
      if (NATIVE_ORIGINS.has(refererOrigin)) return refererOrigin;
    } catch {
      /* not a URL */
    }
  }
  return null;
}

/**
 * Which platform a request came from.
 *
 * The platform used to be the `x-meetzo-platform` header and nothing else.
 * That header is a *claim*: any browser can set it, the server's CORS
 * allows it, and it decided two things — whether the referral programme
 * answers at all, and whether an applied invite mints the Premium month the
 * offer reserves for the app. A member could set the header from the website
 * and take the reward the app-only rule exists to withhold, and the fraud
 * ledger recorded "android" for it, so the evidence was corrupted too.
 *
 * The header still says which native platform it is; the origin is what
 * corroborates that the request came from an app at all.
 */
export function requestPlatform(c: AppContext): Platform {
  const raw = (c.req.header("x-meetzo-platform") || "").trim().toLowerCase();
  if (raw !== "android" && raw !== "ios") return "web";
  if (!nativeOriginOf(c)) {
    console.warn(
      "[referral] a platform claim with no native origin - treating it as web:",
      raw,
      c.req.header("origin") || "(no origin)",
    );
    return "web";
  }
  return raw;
}

function requestDeviceId(c: AppContext): string | null {
  const raw = (c.req.header("x-meetzo-device-id") || "").trim();
  if (!raw || raw.length < 8 || raw.length > MAX_DEVICE_ID) return null;
  return /^[A-Za-z0-9._:-]+$/.test(raw) ? raw : null;
}

function requestIpHash(c: AppContext): string {
  const ip = clientIp(c).trim();
  return ip ? digest(`ip:${ip}`) : "";
}

export function isAppRequest(c: AppContext): boolean {
  return APP_PLATFORMS.has(requestPlatform(c));
}

/** Records the caller's latest device/IP without touching the profile editor's
 *  updated_at (a share-card view is not a profile edit). */
async function recordSignals(db: D1DatabaseAdapter, uid: string, c: AppContext): Promise<{ deviceId: string | null; ipHash: string }> {
  const platform = requestPlatform(c);
  const deviceId = requestDeviceId(c);
  const ipHash = requestIpHash(c);
  try {
    if (deviceId) {
      await db.prepare(
        "UPDATE profiles SET last_device_id = ?, last_ip_hash = ?, last_platform = ? WHERE uid = ?"
      ).bind(deviceId, ipHash, platform, uid).run();
      const now = nowIso();
      await db.prepare(
        `INSERT INTO profile_devices (uid, device_id, platform, first_seen, last_seen)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(uid, device_id) DO UPDATE SET last_seen = excluded.last_seen, platform = excluded.platform`
      ).bind(uid, deviceId, platform, now, now).run();
    } else {
      await db.prepare("UPDATE profiles SET last_ip_hash = ?, last_platform = ? WHERE uid = ?")
        .bind(ipHash, platform, uid).run();
    }
  } catch (error) {
    // Signals are best-effort; a failure must not block the member's page.
    console.warn("[referral] signal write failed:", error instanceof Error ? error.message : error);
  }
  return { deviceId, ipHash };
}

async function latestDeviceFor(db: D1DatabaseAdapter, uid: string): Promise<string | null> {
  const row = await db.prepare(
    "SELECT device_id FROM profile_devices WHERE uid = ? ORDER BY last_seen DESC LIMIT 1"
  ).bind(uid).first<{ device_id: string }>();
  return row?.device_id || null;
}

async function getProfileSignal(db: D1DatabaseAdapter, uid: string): Promise<ProfileSignalRow | null> {
  return db.prepare(
    `SELECT uid, email, email_canonical, full_name, age, gender, photos, provider,
            created_at, moderation_status, last_device_id, last_ip_hash, last_platform,
            plan_tier, premium_status, premium_expires_at, referred_by
     FROM profiles WHERE uid = ?`
  ).bind(uid).first<ProfileSignalRow>();
}

async function ensureCanonical(db: D1DatabaseAdapter, row: ProfileSignalRow): Promise<string> {
  const canonical = row.email_canonical || canonicalEmail(row.email);
  if (canonical && canonical !== row.email_canonical) {
    try {
      await db.prepare("UPDATE profiles SET email_canonical = ? WHERE uid = ?").bind(canonical, row.uid).run();
    } catch {
      // The trigger normally owns this column; a manual fallback is optional.
    }
  }
  return canonical;
}

function profileAgeDays(createdAt: string | null): number {
  const ms = parseDbTimestamp(createdAt);
  if (!Number.isFinite(ms)) return Number.POSITIVE_INFINITY;
  return (Date.now() - ms) / 86_400_000;
}

function isProfileComplete(row: ProfileSignalRow | null): boolean {
  if (!row) return false;
  const name = String(row.full_name || "").trim();
  const age = Number(row.age);
  return (
    name.length >= 2 &&
    Number.isFinite(age) &&
    age >= 18 &&
    age <= 60 &&
    Boolean(String(row.gender || "").trim()) &&
    parsePhotos(row.photos).length >= 1
  );
}

function isClear(row: ProfileSignalRow | null): boolean {
  return Boolean(row) && (row?.moderation_status ?? "clear") === "clear";
}

/**
 * Runs every rule and returns the status this invite deserves right now.
 * Calling it again for a `pending` row is how a finished profile moves the
 * invite forward; it is idempotent for the terminal statuses.
 */
async function evaluateInvite(db: D1DatabaseAdapter, referral: ReferralRow): Promise<Evaluation> {
  const flags: string[] = [];
  let score = 0;
  let hardReason: string | null = null;

  const invitee = await getProfileSignal(db, referral.referred_uid);
  const referrer = await getProfileSignal(db, referral.referrer_uid);

  if (!invitee || !referrer) {
    return {
      status: "rejected",
      reason: "account_missing",
      score: 100,
      flags: ["account_missing"],
      deviceId: null,
      ipHash: null,
      emailHash: null,
    };
  }

  const inviteeCanonical = await ensureCanonical(db, invitee);
  const referrerCanonical = await ensureCanonical(db, referrer);

  if (referral.referred_uid === referral.referrer_uid) {
    hardReason = "self_referral";
  }

  // A banned/suspended account cannot hand out or receive a reward.
  if (!isClear(referrer)) {
    hardReason = hardReason || "referrer_restricted";
  }
  if (!isClear(invitee)) {
    hardReason = hardReason || "invitee_restricted";
  }

  // Same mailbox, including Gmail dots and +tags.
  if (inviteeCanonical && inviteeCanonical === referrerCanonical) {
    flags.push("same_email");
    score += 100;
    hardReason = hardReason || "same_email";
  }

  // The same canonical mailbox already belongs to another account: one person
  // with several accounts.
  if (inviteeCanonical) {
    const duplicate = await db.prepare(
      "SELECT uid FROM profiles WHERE email_canonical = ? AND uid != ? LIMIT 1"
    ).bind(inviteeCanonical, invitee.uid).first<{ uid: string }>();
    if (duplicate) {
      flags.push("duplicate_email");
      score += 100;
      hardReason = hardReason || "duplicate_email";
    }
  }

  const domain = emailDomain(invitee.email);
  if (domain && DISPOSABLE_DOMAINS.has(domain)) {
    flags.push("disposable_email");
    score += 100;
    hardReason = hardReason || "disposable_email";
  }

  // Only accounts that are still new can be an acquisition. Comparing against
  // the invite time (not the referrer's own age) keeps a member's own account
  // age irrelevant.
  if (profileAgeDays(invitee.created_at) > NEW_ACCOUNT_DAYS) {
    flags.push("not_new_account");
    score += 70;
    hardReason = hardReason || "not_new_account";
  }

  // Device checks. The invitee's device comes from this request; the referrer
  // device is whatever their own app last reported. Any other account already
  // on that device is the multi-Gmail-on-one-phone pattern.
  const inviteeDevice = referral.invitee_device_id || requestDeviceIdFromRow(invitee);
  const referrerDevice = referrer.last_device_id || (await latestDeviceFor(db, referrer.uid)) || referral.referrer_device_id;

  if (inviteeDevice && referrerDevice && inviteeDevice === referrerDevice) {
    flags.push("same_device");
    score += 100;
    hardReason = hardReason || "same_device";
  }

  if (inviteeDevice) {
    const reused = await db.prepare(
      "SELECT uid FROM profile_devices WHERE device_id = ? AND uid != ? LIMIT 1"
    ).bind(inviteeDevice, invitee.uid).first<{ uid: string }>();
    if (reused) {
      flags.push("device_reused");
      score += 90;
      hardReason = hardReason || "device_reused";
    }
    const flagged = await db.prepare(
      "SELECT device_hash FROM referral_device_flags WHERE device_hash = ? AND expires_at > ? LIMIT 1"
    ).bind(digest(`device:${inviteeDevice}`), nowIso()).first();
    if (flagged) {
      flags.push("device_flagged");
      score += 90;
      hardReason = hardReason || "device_flagged";
    }
  }

  // Same network is a flag, not a rejection: friends and families share Wi-Fi.
  if (referral.invitee_ip_hash && referrer.last_ip_hash && referral.invitee_ip_hash === referrer.last_ip_hash) {
    flags.push("same_network");
    score += 25;
  }

  // Email+password accounts cost nothing to create; Google accounts cost a
  // verified Google identity. The provider is a soft signal on purpose.
  if ((invitee.provider || "email") !== "google") {
    flags.push("password_account");
    score += 10;
  }

  const burst = await db.prepare(
    "SELECT COUNT(*) AS c FROM referrals WHERE referrer_uid = ? AND created_at >= ?"
  ).bind(referrer.uid, new Date(Date.now() - 86_400_000).toISOString()).first<{ c: number }>();
  if (Number(burst?.c ?? 0) >= INVITE_WINDOW_LIMIT) {
    flags.push("invite_burst");
    score += 60;
    hardReason = hardReason || "invite_burst";
  }

  const base = {
    score,
    flags,
    deviceId: inviteeDevice,
    ipHash: referral.invitee_ip_hash,
    emailHash: referral.invitee_email_hash,
  };

  if (hardReason) {
    return { ...base, status: "rejected", reason: hardReason };
  }
  if (!isProfileComplete(invitee)) {
    return { ...base, status: "pending", reason: "profile_incomplete" };
  }
  if (score >= REVIEW_SCORE) {
    return { ...base, status: "review", reason: "manual_review" };
  }
  return { ...base, status: "qualified", reason: null };
}

function requestDeviceIdFromRow(row: ProfileSignalRow): string | null {
  return row.last_device_id || null;
}

async function persistEvaluation(db: D1DatabaseAdapter, referral: ReferralRow, result: Evaluation): Promise<void> {
  const now = nowIso();
  const qualifiedAt = result.status === "qualified" ? (referral.qualified_at || now) : referral.qualified_at;
  const rejectedAt = result.status === "rejected" ? (referral.rejected_at || now) : referral.rejected_at;
  await db.prepare(
    `UPDATE referrals
     SET status = ?, reason = ?, risk_score = ?, risk_flags = ?,
         invitee_device_id = COALESCE(?, invitee_device_id),
         invitee_ip_hash = COALESCE(?, invitee_ip_hash),
         invitee_email_hash = COALESCE(?, invitee_email_hash),
         qualified_at = ?, rejected_at = ?, updated_at = ?
     WHERE id = ?`
  ).bind(
    result.status,
    result.reason,
    result.score,
    JSON.stringify(result.flags),
    result.deviceId,
    result.ipHash,
    result.emailHash,
    qualifiedAt,
    rejectedAt,
    now,
    referral.id,
  ).run();
}

async function rewardRow(db: D1DatabaseAdapter, uid: string): Promise<RewardRow | null> {
  return db.prepare(
    "SELECT * FROM referral_rewards WHERE uid = ? AND kind = ?"
  ).bind(uid, REWARD_KIND).first<RewardRow>();
}

async function markRewardBlocked(db: D1DatabaseAdapter, referrerUid: string, reason: string): Promise<void> {
  const now = nowIso();
  await db.prepare(
    `UPDATE referrals SET status = 'review', reason = ?, updated_at = ?
     WHERE referrer_uid = ? AND status = 'qualified'`
  ).bind(reason, now, referrerUid).run();
}

/**
 * Grants the trial once, when the second invite is qualified. The reward insert
 * carries a one-off grant token; the profile update only runs if that exact
 * token is present, so two concurrent qualifications cannot stack two months.
 *
 * `granted` answers the question the clients actually ask — "did this action
 * unlock the month?" — and is false when the account already had its reward.
 * Reporting `Boolean(reward)` made every later qualification claim a grant.
 */
export interface RewardGrant {
  reward: RewardRow | null;
  granted: boolean;
}

export async function maybeGrantReward(db: D1DatabaseAdapter, referrerUid: string): Promise<RewardGrant> {
  const existing = await rewardRow(db, referrerUid);
  if (existing) return { reward: existing, granted: false };

  const countRow = await db.prepare(
    "SELECT COUNT(*) AS c FROM referrals WHERE referrer_uid = ? AND status = 'qualified'"
  ).bind(referrerUid).first<{ c: number }>();
  if (Number(countRow?.c ?? 0) < REFERRAL_THRESHOLD) return { reward: null, granted: false };

  const referrer = await getProfileSignal(db, referrerUid);
  if (!referrer || !isClear(referrer)) return { reward: null, granted: false };

  const device = referrer.last_device_id || (await latestDeviceFor(db, referrerUid));
  if (device) {
    const flagged = await db.prepare(
      "SELECT reason FROM referral_device_flags WHERE device_hash = ? AND expires_at > ? LIMIT 1"
    ).bind(digest(`device:${device}`), nowIso()).first<{ reason: string }>();
    if (flagged) {
      await markRewardBlocked(db, referrerUid, "device_flagged");
      return { reward: null, granted: false };
    }
    // Another rewarded account already exists on this handset.
    const sibling = await db.prepare(
      `SELECT r.uid FROM referral_rewards r
       JOIN profile_devices d ON d.uid = r.uid
       WHERE r.kind = ? AND r.uid != ? AND d.device_id = ? LIMIT 1`
    ).bind(REWARD_KIND, referrerUid, device).first<{ uid: string }>();
    if (sibling) {
      await markRewardBlocked(db, referrerUid, "device_reused");
      return { reward: null, granted: false };
    }
  }

  const rewardId = crypto.randomUUID();
  const now = nowIso();
  const fallbackExpiry = new Date(Date.now() + TRIAL_DAYS * 86_400_000).toISOString();

  // The reward insert carries this attempt's id; the profile update only runs
  // when that exact id exists, so two concurrent qualifications cannot stack
  // two months, and a reward that already existed grants nothing.
  await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO referral_rewards (id, uid, kind, threshold, granted_at, expires_at, seen_at)
       SELECT ?, ?, ?, ?, ?, ?, NULL
       WHERE EXISTS (SELECT 1 FROM profiles WHERE uid = ?)
         AND NOT EXISTS (SELECT 1 FROM referral_rewards WHERE uid = ? AND kind = ?)`
    ).bind(rewardId, referrerUid, REWARD_KIND, REFERRAL_THRESHOLD, now, fallbackExpiry, referrerUid, referrerUid, REWARD_KIND),
    db.prepare(
      `UPDATE profiles
       SET plan_tier = 'premium_monthly',
           premium_status = 'active',
           premium_expires_at = datetime(MAX(COALESCE(strftime('%s', premium_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch'),
           likes_remaining = ?,
           super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?),
           super_likes_reset = ?,
           updated_at = ?
       WHERE uid = ?
         AND EXISTS (SELECT 1 FROM referral_rewards WHERE id = ? AND uid = ? AND kind = ?)`
    ).bind(TRIAL_DAYS * 86_400, 99999, PREMIUM_WEEKLY_SUPER_LIKES, now, now, referrerUid, rewardId, referrerUid, REWARD_KIND),
    db.prepare(
      `UPDATE referral_rewards
       SET expires_at = COALESCE((SELECT premium_expires_at FROM profiles WHERE uid = ?), expires_at)
       WHERE uid = ? AND kind = ? AND id = ?`
    ).bind(referrerUid, referrerUid, REWARD_KIND, rewardId),
  ]);

  // Point the counted invites at the reward that actually exists. A concurrent
  // grant may have won the insert, in which case this is that reward's id.
  const finalReward = await rewardRow(db, referrerUid);
  if (finalReward) {
    await db.prepare(
      "UPDATE referrals SET reward_id = ?, updated_at = ? WHERE referrer_uid = ? AND status = 'qualified'"
    ).bind(finalReward.id, now, referrerUid).run();
  }

  // Seed the device digests now, so deleting the account cannot reset the
  // one-reward-per-device rule. Only digests are kept, never the uid.
  const expiry = new Date(Date.now() + DEVICE_FLAG_DAYS * 86_400_000).toISOString();
  const devices = await db.prepare(
    "SELECT device_id FROM profile_devices WHERE uid = ?"
  ).bind(referrerUid).all<{ device_id: string }>();
  const deviceIds = new Set<string>((devices.results || []).map((r) => r.device_id));
  if (device) deviceIds.add(device);
  for (const id of deviceIds) {
    if (!id) continue;
    await db.prepare(
      `INSERT INTO referral_device_flags (device_hash, reason, flagged_at, expires_at)
       VALUES (?, 'reward_granted', ?, ?)
       ON CONFLICT(device_hash) DO UPDATE SET expires_at = excluded.expires_at`
    ).bind(digest(`device:${id}`), now, expiry).run();
  }

  const granted = await rewardRow(db, referrerUid);
  if (granted) {
    void createNotification({
      uid: referrerUid,
      category: "billing",
      kind: "company_trial_unlocked",
      title: `7-Day Meetzo Premium Unlocked!`,
      body: `Two verified friends joined with your invite code. Enjoy ${TRIAL_DAYS} days of Unlimited Likes, Super Likes, and all Premium features free.`,
      url: "/referral",
      dedupeKey: `referral-trial-unlocked:${referrerUid}`,
      priority: 5,
      metadata: {
        official: true,
        highlight: true,
        badge: "Meetzo Official",
        accent: "emerald",
        trialDays: TRIAL_DAYS,
        expiresAt: granted.expires_at,
      },
    }).catch(() => {});
  }
  return { reward: granted, granted: Boolean(granted) };
}

/**
 * Sends a highlighted company welcome notification to every new member
 * introducing the 7-day Free Premium Trial via 2 verified friend invites.
 */
export async function sendWelcomeTrialNotification(uid: string): Promise<void> {
  if (!uid) return;
  await createNotification({
    uid,
    category: "system",
    kind: "company_trial_offer",
    title: `Unlock a ${TRIAL_DAYS}-Day Free Premium Trial`,
    body: `Welcome to Meetzo! Invite ${REFERRAL_THRESHOLD} friends in the app and once both complete their profiles, we unlock ${TRIAL_DAYS} days of Meetzo Premium completely free.`,
    url: "/referral",
    dedupeKey: `welcome-free-trial:${uid}`,
    priority: 5,
    metadata: {
      official: true,
      highlight: true,
      badge: "Meetzo Official",
      accent: "gold",
      trialDays: TRIAL_DAYS,
      requiredFriends: REFERRAL_THRESHOLD,
    },
  }).catch(() => {});
}

/**
 * Re-checks a referrer's pending invites and then the reward threshold. This is
 * called after the invitee saves a profile and whenever the referrer opens the
 * program, so a missed write cannot leave a finished invite stuck forever.
 */
export async function reconcileReferrer(db: D1DatabaseAdapter, referrerUid: string): Promise<RewardRow | null> {
  const rows = await db.prepare(
    `SELECT * FROM referrals
     WHERE referrer_uid = ? AND status IN ('pending', 'review')
     ORDER BY created_at ASC LIMIT 20`
  ).bind(referrerUid).all<ReferralRow>();
  for (const row of rows.results || []) {
    // A review is a human decision; re-evaluating it would quietly clear it.
    if (row.status === "review") continue;
    const result = await evaluateInvite(db, row);
    if (result.status !== row.status || result.reason !== row.reason) {
      await persistEvaluation(db, row, result);
    }
  }
  const grant = await maybeGrantReward(db, referrerUid);
  return grant.reward;
}

/** Called from the profile save path: the invitee may have just finished
 *  onboarding. Only the invitee's own referrer needs a re-check. */
export async function maybeQualifyReferralsForUser(db: D1DatabaseAdapter, uid: string): Promise<void> {
  const row = await db.prepare(
    "SELECT referrer_uid FROM referrals WHERE referred_uid = ? AND status = 'pending' LIMIT 1"
  ).bind(uid).first<{ referrer_uid: string }>();
  if (!row) return;
  try {
    await reconcileReferrer(db, row.referrer_uid);
  } catch (error) {
    console.warn("[referral] qualification failed:", error instanceof Error ? error.message : error);
  }
}

function publicReason(reason: string | null): string | null {
  switch (reason) {
    case "profile_incomplete": return "profile_incomplete";
    case "same_device": return "same_device";
    case "device_reused":
    case "device_flagged": return "device_reused";
    case "same_email":
    case "duplicate_email": return "duplicate_email";
    case "disposable_email": return "disposable_email";
    case "not_new_account": return "not_new_account";
    case "invite_burst": return "invite_burst";
    case "manual_review": return "manual_review";
    case "referrer_restricted":
    case "invitee_restricted":
    case "account_missing": return "account_restricted";
    case null: return null;
    default: return "unverified";
  }
}

function inviteStatus(row: ReferralRow): string {
  if (row.status === "legacy") return "legacy";
  return row.status;
}

async function programPayload(db: D1DatabaseAdapter, uid: string): Promise<Record<string, unknown>> {
  const reward = await rewardRow(db, uid);
  const [rows, aggregate] = await Promise.all([
    db.prepare(
      `SELECT r.*, p.full_name, p.photos
       FROM referrals r LEFT JOIN profiles p ON p.uid = r.referred_uid
       WHERE r.referrer_uid = ? ORDER BY r.created_at DESC LIMIT 50`
    ).bind(uid).all<ReferralRow & { full_name: string | null; photos: string | null }>(),
    db.prepare(
      "SELECT status, COUNT(*) AS c FROM referrals WHERE referrer_uid = ? GROUP BY status"
    ).bind(uid).all<{ status: string; c: number }>(),
  ]);
  const counts = new Map((aggregate.results || []).map((row) => [row.status, Number(row.c)]));

  const invites = (rows.results || []).map((row) => ({
    id: row.id,
    referredUid: row.referred_uid,
    name: maskName(row.full_name),
    photo: parsePhotos(row.photos)[0] || null,
    status: inviteStatus(row),
    reason: row.status === "rejected" || row.status === "review" ? publicReason(row.reason) : null,
    risk: row.risk_score > 0 ? row.risk_score : 0,
    flags: parseFlags(row.risk_flags),
    platform: row.platform,
    invitedAt: apiTimestamp(row.created_at),
    qualifiedAt: apiTimestamp(row.qualified_at),
  }));

  const qualified = counts.get("qualified") || 0;
  const pending = counts.get("pending") || 0;
  const review = counts.get("review") || 0;
  const rewardExpiry = reward ? parseDbTimestamp(reward.expires_at) : NaN;

  return {
    enabled: true,
    code: null, // filled by the handler from the profile row
    threshold: REFERRAL_THRESHOLD,
    qualified,
    pending,
    review,
    remaining: Math.max(0, REFERRAL_THRESHOLD - qualified),
    invites,
    reward: reward
      ? {
          granted: true,
          grantedAt: apiTimestamp(reward.granted_at),
          expiresAt: apiTimestamp(reward.expires_at),
          seen: Boolean(reward.seen_at),
          active: Number.isFinite(rewardExpiry) && rewardExpiry > Date.now(),
          days: TRIAL_DAYS,
        }
      : { granted: false, active: false, seen: false, days: TRIAL_DAYS },
  };
}

/**
 * Server-side minting so an invite code always exists on the row that the
 * invitee's apply will search. The client used to mint it during a profile
 * save; if that save was rate-limited the card could show a code the server
 * had never stored.
 */
async function ensuredReferralCode(db: D1DatabaseAdapter, uid: string, existing: string | null): Promise<string | null> {
  let current = existing;
  if (!current) {
    const row = await db.prepare("SELECT referral_code FROM profiles WHERE uid = ?").bind(uid).first<{ referral_code: string | null }>();
    current = row?.referral_code || null;
  }
  if (current) {
    const clash = await db.prepare("SELECT uid FROM profiles WHERE referral_code = ? AND uid != ? LIMIT 1").bind(current, uid).first();
    if (!clash) return current;
    // A duplicate from the old client-side mint: replace it below.
  }

  const base = uid.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8).toUpperCase() || "MEETZO";
  for (let attempt = 0; attempt < 6; attempt++) {
    const code = attempt === 0 ? base : `${base.slice(0, 6)}${crypto.randomInt(10, 100)}`;
    const taken = await db.prepare("SELECT uid FROM profiles WHERE referral_code = ? AND uid != ? LIMIT 1").bind(code, uid).first();
    if (taken) continue;
    await db.prepare(
      "UPDATE profiles SET referral_code = ?, updated_at = ? WHERE uid = ?"
    ).bind(code, nowIso(), uid).run();
    // Another request may have minted concurrently; return what the row holds
    // only if it is still collision-free.
    const stored = await db.prepare("SELECT referral_code FROM profiles WHERE uid = ?").bind(uid).first<{ referral_code: string | null }>();
    const settled = stored?.referral_code || code;
    const clash = await db.prepare("SELECT uid FROM profiles WHERE referral_code = ? AND uid != ? LIMIT 1").bind(settled, uid).first();
    if (!clash) return settled;
  }
  const row = await db.prepare("SELECT referral_code FROM profiles WHERE uid = ?").bind(uid).first<{ referral_code: string | null }>();
  return row?.referral_code || null;
}

/**
 * GET /api/referral/program — app-only. The website intentionally gets 404:
 * the offer is taken through the app, and a browser has no device id to make
 * the fairness rules meaningful.
 */
export async function handleReferralProgram(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = currentUid(c);
  if (!uid) return err("Unauthorized", 401, origin);
  if (!isAppRequest(c)) return err("Not found", 404, origin);

  const db = getDB();
  const limited = await checkRateLimit(db, `referral-program:${uid}`, 120, 3600_000);
  if (!limited.allowed) return err("Too many requests. Please slow down.", 429, origin);

  await recordSignals(db, uid, c);
  const profileComplete = await isProfileSetupComplete(uid);
  if (profileComplete) {
    try {
      await reconcileReferrer(db, uid);
    } catch (error) {
      console.warn("[referral] program reconcile failed:", error instanceof Error ? error.message : error);
    }
  }

  const profile = await db.prepare(
    "SELECT referral_code, plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?"
  ).bind(uid).first<{ referral_code: string | null; plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
  if (!profile) return err("Profile not found", 404, origin);

  const code = profileComplete ? await ensuredReferralCode(db, uid, profile.referral_code) : (profile.referral_code || null);
  const payload = await programPayload(db, uid);
  payload.code = code;
  payload.profileComplete = profileComplete;
  // The premium page also needs to know whether the member is Premium for a
  // reason other than this trial (a paid term or an admin grant).
  payload.membership = {
    planTier: profile.plan_tier || "free",
    status: profile.premium_status || "inactive",
    expiresAt: apiTimestamp(profile.premium_expires_at),
  };
  return json(payload, 200, origin);
}

/** POST /api/referral/trial/ack — marks the congratulations card as seen. */
export async function handleReferralTrialAck(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = currentUid(c);
  if (!uid) return err("Unauthorized", 401, origin);
  if (!isAppRequest(c)) return err("Not found", 404, origin);
  if (!(await isProfileSetupComplete(uid))) return c.json(profileIncompletePayload(), 403, corsHeaders(origin));

  const db = getDB();
  const limited = await checkRateLimit(db, `referral-ack:${uid}`, 20, 3600_000);
  if (!limited.allowed) return err("Too many requests. Please slow down.", 429, origin);

  await db.prepare(
    "UPDATE referral_rewards SET seen_at = ? WHERE uid = ? AND kind = ? AND seen_at IS NULL"
  ).bind(nowIso(), uid, REWARD_KIND).run();
  return json({ ok: true }, 200, origin);
}

/** Legacy website behaviour: a code still grants the small likes bonus. It is
 *  recorded so the console can see the relationship, but it never counts. */
async function applyLegacyReferral(c: AppContext, code: string): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = currentUid(c)!;
  const db = getDB();

  const existing = await db.prepare("SELECT referred_by FROM profiles WHERE uid = ?").bind(uid).first<{ referred_by: string | null }>();
  if (existing?.referred_by) return err("Already applied a referral code", 400, origin);

  const referrer = await db.prepare(
    "SELECT uid FROM profiles WHERE referral_code = ? AND uid != ?"
  ).bind(code, uid).first<{ uid: string }>();
  if (!referrer) return err("Invalid referral code", 404, origin);

  const now = nowIso();
  const referralId = crypto.randomUUID();
  await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO referrals
       (id, referrer_uid, referred_uid, code, status, reason, risk_flags, platform, created_at, updated_at)
       SELECT ?, ?, ?, ?, 'legacy', 'web_apply', '[]', 'web', ?, ?
       WHERE EXISTS (SELECT 1 FROM profiles WHERE uid = ? AND (referred_by IS NULL OR trim(referred_by) = ''))`
    ).bind(referralId, referrer.uid, uid, code, now, now, uid),
    db.prepare(
      `UPDATE profiles
       SET referred_by = ?, likes_remaining = COALESCE(likes_remaining, 0) + ?, updated_at = ?
       WHERE uid = ? AND (referred_by IS NULL OR trim(referred_by) = '')
         AND EXISTS (SELECT 1 FROM referrals WHERE id = ? AND referred_uid = ? AND status = 'legacy')`
    ).bind(code, WELCOME_BONUS_LIKES, now, uid, referralId, uid),
    db.prepare(
      `UPDATE profiles
       SET likes_remaining = COALESCE(likes_remaining, 0) + ?, updated_at = ?
       WHERE uid = ? AND EXISTS (SELECT 1 FROM referrals WHERE id = ? AND status = 'legacy')`
    ).bind(WELCOME_BONUS_LIKES, now, referrer.uid, referralId),
  ]);

  const applied = await db.prepare("SELECT referred_by FROM profiles WHERE uid = ?").bind(uid).first<{ referred_by: string | null }>();
  if (String(applied?.referred_by || "").toUpperCase() !== code) {
    return err("Already applied a referral code", 400, origin);
  }

  return json({ ok: true, bonus: WELCOME_BONUS_LIKES, legacy: true }, 200, origin);
}

/**
 * POST /api/referral/apply.
 * App callers enter the trial pipeline; web callers keep the old likes bonus.
 */
export async function handleReferralApply(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = currentUid(c);
  if (!uid) return err("Unauthorized", 401, origin);
  if (!(await isProfileSetupComplete(uid))) return c.json(profileIncompletePayload(), 403, corsHeaders(origin));

  const body = await c.req.json().catch(() => ({})) as { code?: string };
  const code = String(body.code || "").trim().toUpperCase();
  if (!code) return err("Code required", 400, origin);

  const db = getDB();
  const limited = await checkRateLimit(db, `referral-apply:${uid}`, 12, 86_400_000);
  if (!limited.allowed) return err("Too many attempts. Please try again later.", 429, origin);

  if (!isAppRequest(c)) return applyLegacyReferral(c, code);

  const platform = requestPlatform(c);
  const intent = await recordSignals(db, uid, c);

  const self = await getProfileSignal(db, uid);
  if (!self) return err("Profile not found", 404, origin);

  if (self.referred_by) {
    if (String(self.referred_by).toUpperCase() === code) {
      const existingRow = await db.prepare(
        "SELECT * FROM referrals WHERE referred_uid = ? AND status <> 'rejected' ORDER BY created_at DESC LIMIT 1"
      ).bind(uid).first<ReferralRow>();
      return json({
        ok: true,
        already: true,
        status: existingRow?.status || "pending",
        reason: existingRow ? publicReason(existingRow.reason) : null,
      }, 200, origin);
    }
    return err("Already applied a referral code", 400, origin);
  }

  const referrer = await db.prepare(
    "SELECT uid FROM profiles WHERE referral_code = ? AND uid != ?"
  ).bind(code, uid).first<{ uid: string }>();
  if (!referrer) return err("Invalid referral code", 404, origin);

  const referrerSignal = await getProfileSignal(db, referrer.uid);
  if (!referrerSignal) return err("Invalid referral code", 404, origin);

  const canonical = await ensureCanonical(db, self);
  const now = nowIso();
  const row: ReferralRow = {
    id: crypto.randomUUID(),
    referrer_uid: referrer.uid,
    referred_uid: uid,
    code,
    status: "pending",
    reason: null,
    risk_score: 0,
    risk_flags: "[]",
    invitee_email_hash: canonical ? digest(`email:${canonical}`) : null,
    invitee_device_id: intent.deviceId || (await latestDeviceFor(db, uid)),
    invitee_ip_hash: intent.ipHash || null,
    referrer_device_id: referrerSignal.last_device_id,
    referrer_ip_hash: referrerSignal.last_ip_hash,
    platform,
    created_at: now,
    updated_at: now,
    qualified_at: null,
    rejected_at: null,
    reward_id: null,
  };

  const evaluation = await evaluateInvite(db, row);
  row.status = evaluation.status;
  row.reason = evaluation.reason;
  row.risk_score = evaluation.score;
  row.risk_flags = JSON.stringify(evaluation.flags);
  row.invitee_device_id = evaluation.deviceId || row.invitee_device_id;
  row.qualified_at = evaluation.status === "qualified" ? now : null;
  row.rejected_at = evaluation.status === "rejected" ? now : null;

  try {
    const statements = [db.prepare(
      `INSERT INTO referrals
       (id, referrer_uid, referred_uid, code, status, reason, risk_score, risk_flags,
        invitee_email_hash, invitee_device_id, invitee_ip_hash, referrer_device_id,
        referrer_ip_hash, platform, created_at, updated_at, qualified_at, rejected_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM profiles WHERE uid = ? AND (referred_by IS NULL OR trim(referred_by) = '')
       )`
    ).bind(
      row.id, row.referrer_uid, row.referred_uid, row.code, row.status, row.reason,
      row.risk_score, row.risk_flags, row.invitee_email_hash, row.invitee_device_id,
      row.invitee_ip_hash, row.referrer_device_id, row.referrer_ip_hash, row.platform,
      row.created_at, row.updated_at, row.qualified_at, row.rejected_at, uid,
    )];
    if (evaluation.status !== "rejected") {
      statements.push(db.prepare(
        `UPDATE profiles
         SET referred_by = ?, likes_remaining = COALESCE(likes_remaining, 0) + ?, updated_at = ?
         WHERE uid = ? AND (referred_by IS NULL OR trim(referred_by) = '')
           AND EXISTS (SELECT 1 FROM referrals WHERE id = ? AND referred_uid = ?)`
      ).bind(code, WELCOME_BONUS_LIKES, now, uid, row.id, uid));
    }
    const results = await db.batch(statements);
    if (Number(results[0]?.meta?.changes || 0) === 0) {
      const existing = await db.prepare(
        "SELECT * FROM referrals WHERE referred_uid = ? AND status <> 'rejected' ORDER BY created_at DESC LIMIT 1"
      ).bind(uid).first<ReferralRow>();
      if (existing) {
        return json({ ok: true, already: true, status: existing.status, reason: publicReason(existing.reason) }, 200, origin);
      }
      return err("Already applied a referral code", 400, origin);
    }
  } catch (error) {
    // Only one non-rejected attribution can win. Rejected attempts remain in
    // the ledger and may retry with a different valid invite code.
    const raced = await db.prepare(
      "SELECT * FROM referrals WHERE referred_uid = ? AND status <> 'rejected' ORDER BY created_at DESC LIMIT 1"
    ).bind(uid).first<ReferralRow>();
    if (raced) {
      return json({ ok: true, already: true, status: raced.status, reason: publicReason(raced.reason) }, 200, origin);
    }
    throw error;
  }

  // Attribution and three welcome likes were committed with the ledger row;
  // the referrer's reward is the month, not likes.

  // `granted` is false when this invite did not unlock anything — the account
  // already had its trial, or the threshold is not reached yet.
  const grant = evaluation.status === "qualified"
    ? await maybeGrantReward(db, referrer.uid)
    : { reward: null, granted: false };

  return json({
    ok: true,
    status: evaluation.status,
    reason: publicReason(evaluation.reason),
    qualified: evaluation.status === "qualified",
    threshold: REFERRAL_THRESHOLD,
    rewardGranted: grant.granted,
    bonus: evaluation.status === "rejected" ? 0 : WELCOME_BONUS_LIKES,
  }, 200, origin);
}

/** GET /api/referral/stats — kept for old clients and Telegram. The new
 *  program endpoint is the shape the app uses. */
export async function handleReferralStats(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = currentUid(c);
  if (!uid) return err("Unauthorized", 401, origin);

  const db = getDB();
  const row = await db.prepare(
    "SELECT referral_code, likes_remaining FROM profiles WHERE uid = ?"
  ).bind(uid).first<{ referral_code: string | null; likes_remaining: number | null }>();
  const referrals = await db.prepare(
    "SELECT COUNT(*) AS c FROM profiles WHERE referred_by = ?"
  ).bind(row?.referral_code || "").first<{ c: number }>();
  const qualifiedRow = await db.prepare(
    "SELECT COUNT(*) AS c FROM referrals WHERE referrer_uid = ? AND status = 'qualified'"
  ).bind(uid).first<{ c: number }>();
  const reward = await rewardRow(db, uid);

  const referralsCount = Number(referrals?.c ?? 0);
  return json({
    code: row?.referral_code ?? null,
    referralsCount,
    likesEarned: referralsCount * WELCOME_BONUS_LIKES,
    referrals: referralsCount,
    bonusLikes: row?.likes_remaining || 0,
    // New fields; old clients ignore them.
    qualifiedCount: Number(qualifiedRow?.c ?? 0),
    threshold: REFERRAL_THRESHOLD,
    trialActive: Boolean(reward && parseDbTimestamp(reward.expires_at) > Date.now()),
    trialExpiresAt: apiTimestamp(reward?.expires_at),
  }, 200, origin);
}

/**
 * Console decision for an invite held for review. Approving counts the invite
 * and re-checks the reward threshold; rejecting closes it for good.
 */
export async function decideReferral(
  db: D1DatabaseAdapter,
  id: string,
  decision: "qualified" | "rejected",
  reason?: string,
): Promise<{ ok: boolean; status?: string; referrerUid?: string; reward?: RewardRow | null; rewardGranted?: boolean }> {
  const row = await db.prepare("SELECT * FROM referrals WHERE id = ?").bind(id).first<ReferralRow>();
  if (!row) return { ok: false };
  const now = nowIso();
  if (decision === "qualified") {
    const otherAttribution = await db.prepare(
      "SELECT id FROM referrals WHERE referred_uid = ? AND id != ? AND status <> 'rejected' LIMIT 1"
    ).bind(row.referred_uid, id).first<{ id: string }>();
    if (otherAttribution) return { ok: false, status: "already_attributed" };
    await db.prepare(
      `UPDATE referrals SET status = 'qualified', reason = NULL, qualified_at = ?, rejected_at = NULL, updated_at = ?
       WHERE id = ?`
    ).bind(now, now, id).run();
    const grant = await maybeGrantReward(db, row.referrer_uid);
    return { ok: true, status: "qualified", referrerUid: row.referrer_uid, reward: grant.reward, rewardGranted: grant.granted };
  }
  await db.prepare(
    `UPDATE referrals SET status = 'rejected', reason = ?, rejected_at = ?, updated_at = ?
     WHERE id = ?`
  ).bind(reason || "manual_rejection", now, now, id).run();
  return { ok: true, status: "rejected", referrerUid: row.referrer_uid };
}

/** Free helper used by the account-deletion path: device digests survive the
 *  person, so deleting an account cannot reset the one-reward-per-device rule. */
export async function retainFraudSignalsOnDelete(db: D1DatabaseAdapter, uid: string): Promise<void> {
  try {
    // An account that never took part in the program leaves nothing to retain.
    // Only a granted reward or a real invite relationship makes the device
    // digest worth keeping; otherwise an ordinary member could delete and
    // rejoin and find themselves permanently blocked from the offer.
    const rewarded = await db.prepare("SELECT 1 FROM referral_rewards WHERE uid = ? LIMIT 1").bind(uid).first();
    const invited = await db.prepare(
      "SELECT 1 FROM referrals WHERE referrer_uid = ? OR referred_uid = ? LIMIT 1"
    ).bind(uid, uid).first();
    if (!rewarded && !invited) return;

    const devices = await db.prepare("SELECT device_id FROM profile_devices WHERE uid = ?").bind(uid).all<{ device_id: string }>();
    const expiry = new Date(Date.now() + DEVICE_FLAG_DAYS * 86_400_000).toISOString();
    const now = nowIso();
    for (const row of devices.results || []) {
      if (!row.device_id) continue;
      await db.prepare(
        `INSERT INTO referral_device_flags (device_hash, reason, flagged_at, expires_at)
         VALUES (?, 'account_deleted_with_referral_history', ?, ?)
         ON CONFLICT(device_hash) DO UPDATE SET expires_at = excluded.expires_at`
      ).bind(digest(`device:${row.device_id}`), now, expiry).run();
    }
  } catch (error) {
    console.warn("[referral] fraud signal retention failed:", error instanceof Error ? error.message : error);
  }
}
