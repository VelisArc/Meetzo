import crypto from "node:crypto";
import { getDB } from "./env.js";
import { isPushTargetOwned } from "./pushDeviceOwnership.js";

/**
 * In-process push delivery shared by the internal server-to-server route, the
 * durable-job worker (event notifications, scheduled reminders) and the
 * member-facing test endpoint. One code path decides targets, resolves stale
 * installations, and honours notification preferences and quiet hours.
 */

export interface PushDispatchInput {
  toUid: string;
  /** chat / match / like / superlike / promotion / event / safety_checkin / test … */
  kind: string;
  matchId?: string;
  fromUid?: string;
  /** Sender name fallback — a fromUid always wins. */
  name?: string;
  title?: string;
  body?: string;
  url?: string;
  /** Retry scope; populated by the worker after a partial provider failure. */
  targetDeviceIds?: string[];
  retryLegacyKinds?: Array<"web" | "fcm">;
  /** The notification worker has checked the category's current preferences. */
  categoryPreferencesChecked?: boolean;
  /** Extra string key/value pairs merged into the push payload delivered to devices. */
  extraData?: Record<string, string>;
}

export interface PushDispatchResult {
  ok: true;
  /** At least one registered provider target failed for a retryable reason. */
  retryable: boolean;
  skipped?: string;
  /** Quiet-hour deliveries can be retried at this instant without consuming an attempt. */
  deferUntil?: string;
  deliveredFcm: boolean;
  deliveredWeb: boolean;
  deliveredFcmCount: number;
  deliveredWebCount: number;
  deviceCount: number;
  retryDeviceIds: string[];
  retryLegacyKinds: Array<"web" | "fcm">;
}

export type PushNotifyPayload = Pick<PushDispatchInput, "toUid" | "kind" | "matchId" | "fromUid" | "name" | "title" | "body" | "url" | "targetDeviceIds" | "retryLegacyKinds" | "extraData">;

/** Persist a notification when an immediate provider call cannot be completed. */
export async function enqueuePushNotification(input: PushNotifyPayload, jobId: string = crypto.randomUUID(), runAt?: string): Promise<void> {
  const stamp = new Date().toISOString();
  await getDB().prepare(`INSERT OR IGNORE INTO durable_jobs(id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
    VALUES(?,'push_notify',?,'queued',0,5,?,?,?)`)
    .bind(jobId, JSON.stringify(input), runAt || stamp, stamp, stamp).run();
}

/** Deliver immediately, then fall back to the durable queue on provider errors. */
export async function dispatchOrQueuePushNotification(input: PushNotifyPayload): Promise<PushDispatchResult & { queued?: boolean }> {
  let result: PushDispatchResult;
  try {
    result = await dispatchPush(input);
  } catch (error) {
    await enqueuePushNotification(input);
    const code = error instanceof Error ? error.name : "unknown";
    console.warn("[push_delivery_queued]", { uid: input.toUid, code });
    return { ok: true, retryable: true, queued: true, deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0, retryDeviceIds: input.targetDeviceIds || [], retryLegacyKinds: input.retryLegacyKinds || [] };
  }
  if (result.deferUntil) {
    await enqueuePushNotification(input, crypto.randomUUID(), result.deferUntil);
    return { ...result, queued: true };
  }
  if (!result.retryable) return result;
  await enqueuePushNotification({ ...input, targetDeviceIds: result.retryDeviceIds, retryLegacyKinds: result.retryLegacyKinds });
  return { ...result, queued: true };
}

interface StoredSubscription {
  endpoint: string;
  keys?: { p256dh?: string; auth?: string };
}

// Must match next-intl's routing.locales so deep links land in the right language.
const SUPPORTED_LOCALES = new Set([
  "en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh",
  "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur",
]);

export function buildPushNotification(
  kind: string,
  name: string,
  matchId: string | undefined,
  locale?: string | null,
): { title: string; body: string; data: { url: string } } {
  const safeName = (name || "Someone").slice(0, 40);
  const prefix = locale && SUPPORTED_LOCALES.has(locale) ? `/${locale}` : "";
  if (kind === "match") {
    const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}` : `${prefix}/chat`;
    return { title: "It's a match! 💕", body: `${safeName} liked you too. Say hi now!`, data: { url } };
  }
  if (kind === "superlike") {
    return { title: "Someone super liked you", body: `${safeName} sent you a Super Like.`, data: { url: `${prefix}/activity` } };
  }
  if (kind === "like") {
    return { title: "New like", body: `${safeName} liked your profile.`, data: { url: `${prefix}/activity` } };
  }
  if (kind === "safety_checkin") {
    const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}&safetyPlan=1` : `${prefix}/chat`;
    return { title: "Date safety check-in", body: "Let someone you trust know you are safe.", data: { url } };
  }
  if (kind === "event") {
    return { title: "Community event", body: "An event you joined was updated.", data: { url: `${prefix}/events` } };
  }
  if (kind === "test") {
    return { title: "Meetzo test", body: "Push notifications are working on this device.", data: { url: `${prefix}/privacy/controls` } };
  }
  const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}` : `${prefix}/chat`;
  return { title: "Meetzo", body: `${safeName} sent you a message.`, data: { url } };
}

function clockMinutes(value: unknown): number | null {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function isWithinQuietHours(prefs: Record<string, unknown> | null, now = new Date()): boolean {
  const quiet = prefs?.quietHours;
  if (!quiet || typeof quiet !== "object" || Array.isArray(quiet)) return false;
  const settings = quiet as Record<string, unknown>;
  if (settings.enabled !== true) return false;
  const start = clockMinutes(settings.start);
  const end = clockMinutes(settings.end);
  const timeZone = typeof settings.timeZone === "string" ? settings.timeZone : "";
  if (start === null || end === null || start === end || !timeZone || timeZone.length > 64) return false;

  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return false;
    const current = hour * 60 + minute;
    return start < end ? current >= start && current < end : current >= start || current < end;
  } catch {
    // Malformed historic preferences must not suppress a user's notifications.
    return false;
  }
}

const quietEndCache = new Map<string, string>();

/** Find the next permitted minute in the recipient's time zone, including DST changes. */
export function nextPushDeliveryTime(prefs: Record<string, unknown> | null, now = new Date()): string | null {
  const quiet = prefs?.quietHours;
  if (!quiet || typeof quiet !== "object" || Array.isArray(quiet)) return null;
  const settings = quiet as Record<string, unknown>;
  const start = clockMinutes(settings.start), end = clockMinutes(settings.end);
  if (settings.enabled !== true || start === null || end === null || start === end || typeof settings.timeZone !== "string") return null;
  const cacheKey = JSON.stringify([settings.timeZone, start, end, Math.floor(now.getTime() / 60_000)]);
  const cached = quietEndCache.get(cacheKey);
  if (cached) return cached;
  try {
    const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: settings.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    const isQuiet = (date: Date) => {
      const parts = formatter.formatToParts(date);
      const minute = Number(parts.find((part) => part.type === "hour")?.value) * 60 + Number(parts.find((part) => part.type === "minute")?.value);
      return start < end ? minute >= start && minute < end : minute >= start || minute < end;
    };
    if (!isQuiet(now)) return null;
    const firstMinute = Math.floor(now.getTime() / 60_000) * 60_000 + 60_000;
    for (let i = 0; i < 26 * 60; i++) {
      const candidate = new Date(firstMinute + i * 60_000);
      if (!isQuiet(candidate)) {
        const result = candidate.toISOString();
        if (quietEndCache.size >= 512) quietEndCache.clear();
        quietEndCache.set(cacheKey, result);
        return result;
      }
    }
  } catch { /* Invalid historical time zone. */ }
  return null;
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

function safePushPath(value: string | undefined, fallback: string): string {
  const path = typeof value === "string" ? value.trim() : "";
  return path.startsWith("/") && !path.startsWith("//") && !/[\\\u0000-\u001f]/.test(path) && path.length <= 2048
    ? path
    : fallback;
}

const prefKeyFor = (kind: string): string =>
  kind === "match" ? "matches"
    : kind === "like" ? "likes"
      : kind === "superlike" ? "superLikes"
        : kind === "boost" ? "boosts"
          : kind === "promotion" ? "promotions"
            : kind === "event" ? "events"
              : kind === "safety_checkin" ? "messages"
                : "messages";

/**
 * Delivers to every registered installation (per-installation rows first, then
 * the legacy single value on the profile for pre-2.31 clients). `kind === "test"`
 * bypasses the preference and quiet-hour gates — the member asked to verify
 * this device on purpose.
 */
export async function dispatchPush(input: PushDispatchInput): Promise<PushDispatchResult> {
  const toUid = String(input.toUid || "").trim();
  if (!toUid) return { ok: true, retryable: false, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0, retryDeviceIds: [], retryLegacyKinds: [] };
  const kind = typeof input.kind === "string" && input.kind ? input.kind : "chat";
  const matchId = typeof input.matchId === "string" ? input.matchId : "";
  const fromUid = typeof input.fromUid === "string" ? input.fromUid : "";

  const db = getDB();
  const row = await db.prepare(
    "SELECT push_subscription, fcm_token, notification_prefs, locale FROM profiles WHERE uid = ?"
  ).bind(toUid).first<{
    push_subscription: string | null;
    fcm_token: string | null;
    notification_prefs: string | null;
    locale: string | null;
  }>();

  if (!row) return { ok: true, retryable: false, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0, retryDeviceIds: [], retryLegacyKinds: [] };
  const devices = await db.prepare("SELECT id,kind,token FROM push_devices WHERE uid=? ORDER BY last_seen_at DESC")
    .bind(toUid).all<{ id: string; kind: "web" | "fcm"; token: string }>();
  const rows = devices.results || [];
  const targetDeviceIds = new Set((input.targetDeviceIds || []).filter((id) => /^[a-f0-9]{64}$/.test(id)));
  const retryLegacyKinds = new Set(input.retryLegacyKinds || []);
  const scopedRetry = input.targetDeviceIds !== undefined || input.retryLegacyKinds !== undefined;
  const fcmTargets = new Map<string, { id: string | null; token: string }>();
  const webTargets = new Map<string, { id: string | null; token: string }>();
  for (const device of rows) {
    if (scopedRetry && !targetDeviceIds.has(device.id)) continue;
    (device.kind === "fcm" ? fcmTargets : webTargets).set(device.token, { id: device.id, token: device.token });
  }
  if (row.fcm_token && !fcmTargets.has(row.fcm_token) && (!scopedRetry || retryLegacyKinds.has("fcm"))) fcmTargets.set(row.fcm_token, { id: null, token: row.fcm_token });
  if (row.push_subscription && !webTargets.has(row.push_subscription) && (!scopedRetry || retryLegacyKinds.has("web"))) webTargets.set(row.push_subscription, { id: null, token: row.push_subscription });
  if (fcmTargets.size === 0 && webTargets.size === 0) {
    return { ok: true, retryable: false, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0, retryDeviceIds: [], retryLegacyKinds: [] };
  }

  let prefs: Record<string, unknown> | null = null;
  try {
    prefs = row.notification_prefs ? JSON.parse(row.notification_prefs) as Record<string, unknown> : null;
  } catch {
    prefs = null;
  }
  // Respect the recipient's notification toggles (matches / messages / events…).
  // The test kind is a member-requested verification and is never suppressed.
  if (prefs && kind !== "test") {
    const prefKey = prefKeyFor(kind);
    if (!input.categoryPreferencesChecked && prefs[prefKey] === false) {
      return { ok: true, retryable: false, skipped: "recipient opted out", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: fcmTargets.size + webTargets.size, retryDeviceIds: [], retryLegacyKinds: [] };
    }
    if (isWithinQuietHours(prefs) && kind !== "safety_checkin") {
      return { ok: true, retryable: false, skipped: "quiet hours", deferUntil: nextPushDeliveryTime(prefs) || undefined, deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: fcmTargets.size + webTargets.size, retryDeviceIds: [], retryLegacyKinds: [] };
    }
  }

  // Prefer the sender's real profile name over a client-supplied one.
  let name = typeof input.name === "string" ? input.name : "";
  if (fromUid) {
    const sender = await db.prepare("SELECT full_name FROM profiles WHERE uid = ?")
      .bind(fromUid).first<{ full_name: string | null }>();
    if (sender?.full_name) name = sender.full_name;
  }

  const defaults = buildPushNotification(kind, name, matchId || undefined, row.locale);
  const title = (typeof input.title === "string" && input.title.trim() ? input.title.trim() : defaults.title).slice(0, 120);
  const text = (typeof input.body === "string" && input.body.trim() ? input.body.trim() : defaults.body).slice(0, 1000);
  const url = safePushPath(input.url, defaults.data.url);
  const extraData = input.extraData && typeof input.extraData === "object" ? input.extraData : {};

  // Native delivery first: the FCM HTTP v1 call goes out through firebase-admin.
  let deliveredFcmCount = 0;
  let retryable = false;
  const retryDeviceIds = new Set<string>();
  const rememberRetry = (kind: "web" | "fcm", target: { id: string | null }) => {
    if (target.id) retryDeviceIds.add(target.id);
    else retryLegacyKinds.add(kind);
    retryable = true;
  };
  if (fcmTargets.size > 0) {
    let firebaseAdmin: typeof import("../firebase/firebaseAdmin.js") | null = null;
    try { firebaseAdmin = await import("../firebase/firebaseAdmin.js"); }
    catch (fcmErr: unknown) { for (const target of fcmTargets.values()) rememberRetry("fcm", target); console.warn("[fcm_push_unavailable]", { uid: toUid, err: String(fcmErr) }); }
    if (!firebaseAdmin) for (const target of fcmTargets.values()) rememberRetry("fcm", target);
    if (firebaseAdmin) for (const target of fcmTargets.values()) {
      try {
        if (!(await isPushTargetOwned(toUid, "fcm", target.id, target.token))) continue;
        const result = await firebaseAdmin.sendPush({
          token: target.token,
          notification: { title, body: text },
          data: { url, kind, matchId, fromUid, ...extraData },
          android: { priority: "high", notification: { channelId: "meetzo_default", sound: "default" } },
          apns: { payload: { aps: { sound: "default", contentAvailable: true } } },
        });
        if (result.ok) {
          deliveredFcmCount += 1;
        } else {
          if (result.stale) {
            if (target.id) await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(toUid, target.id).run();
            else await db.prepare("UPDATE profiles SET fcm_token = NULL WHERE uid=? AND fcm_token=?").bind(toUid, target.token).run();
          } else rememberRetry("fcm", target);
          console.warn("[fcm_push_failed]", { uid: toUid, err: result.error });
        }
      } catch (fcmErr: unknown) {
        rememberRetry("fcm", target);
        console.warn("[fcm_push_failed]", { uid: toUid, err: String(fcmErr) });
      }
    }
  }

  const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "";
  const VAPID_PRIVATE_KEY = process.env.WEB_PUSH_PRIVATE_KEY || "";
  const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:no-reply@meetzo.online";
  let deliveredWebCount = 0;
  if (webTargets.size > 0 && (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY)) {
    for (const target of webTargets.values()) rememberRetry("web", target);
  }
  if (webTargets.size > 0 && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    let webpush: Pick<typeof import("web-push"), "setVapidDetails" | "sendNotification"> | null = null;
    try {
      webpush = (await import("web-push")).default as Pick<typeof import("web-push"), "setVapidDetails" | "sendNotification">;
      webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    } catch (pushErr: unknown) {
      webpush = null;
      for (const target of webTargets.values()) rememberRetry("web", target);
      console.warn("[web_push_unavailable]", { uid: toUid });
    }
    if (webpush) for (const target of webTargets.values()) {
      let sub: StoredSubscription | null = null;
      try { sub = JSON.parse(target.token) as StoredSubscription; } catch { /* remove malformed endpoint below */ }
      if (!sub?.endpoint || !isAllowedWebPushEndpoint(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) {
        if (target.id) await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(toUid, target.id).run();
        else await db.prepare("UPDATE profiles SET push_subscription=NULL WHERE uid=? AND push_subscription=?").bind(toUid, target.token).run();
        continue;
      }
      try {
        if (!(await isPushTargetOwned(toUid, "web", target.id, target.token))) continue;
        await webpush.sendNotification(sub as never, JSON.stringify({ title, body: text, data: { url, ...extraData } }), { timeout: 15_000 });
        deliveredWebCount += 1;
      } catch (pushErr: unknown) {
        const statusCode = (pushErr as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410) {
          if (target.id) await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(toUid, target.id).run();
          else await db.prepare("UPDATE profiles SET push_subscription=NULL WHERE uid=? AND push_subscription=?").bind(toUid, target.token).run();
          console.warn("[web_push_cleared]", { uid: toUid, statusCode, reason: "gone" });
        } else {
          // In particular, retain subscriptions on 403: a rotated or
          // misconfigured VAPID key is recoverable after configuration repair.
          rememberRetry("web", target);
          console.warn("[web_push_failed]", { uid: toUid, statusCode: statusCode ?? null });
        }
      }
    }
  }
  return {
    ok: true,
    retryable,
    deliveredFcm: deliveredFcmCount > 0,
    deliveredWeb: deliveredWebCount > 0,
    deliveredFcmCount,
    deliveredWebCount,
    deviceCount: fcmTargets.size + webTargets.size,
    retryDeviceIds: [...retryDeviceIds],
    retryLegacyKinds: [...retryLegacyKinds],
  };
}
