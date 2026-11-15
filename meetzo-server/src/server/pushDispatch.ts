import { getDB } from "./env.js";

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
}

export interface PushDispatchResult {
  ok: true;
  skipped?: string;
  deliveredFcm: boolean;
  deliveredWeb: boolean;
  deliveredFcmCount: number;
  deliveredWebCount: number;
  deviceCount: number;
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
    return { title: "It's a match! 💕", body: `${safeName} liked you too. Say hi now!`, data: { url: `${prefix}/matches` } };
  }
  if (kind === "superlike") {
    return { title: "Someone super liked you", body: `${safeName} sent you a Super Like.`, data: { url: `${prefix}/activity` } };
  }
  if (kind === "like") {
    return { title: "New like", body: `${safeName} liked your profile.`, data: { url: `${prefix}/activity` } };
  }
  if (kind === "safety_checkin") {
    const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}&safetyPlan=1` : `${prefix}/matches`;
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
  if (!toUid) return { ok: true, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0 };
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

  if (!row) return { ok: true, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0 };
  const devices = await db.prepare("SELECT id,kind,token FROM push_devices WHERE uid=? ORDER BY last_seen_at DESC")
    .bind(toUid).all<{ id: string; kind: "web" | "fcm"; token: string }>();
  const rows = devices.results || [];
  const fcmTargets = new Map<string, { id: string | null; token: string }>();
  const webTargets = new Map<string, { id: string | null; token: string }>();
  for (const device of rows) {
    (device.kind === "fcm" ? fcmTargets : webTargets).set(device.token, { id: device.id, token: device.token });
  }
  if (row.fcm_token && !fcmTargets.has(row.fcm_token)) fcmTargets.set(row.fcm_token, { id: null, token: row.fcm_token });
  if (row.push_subscription && !webTargets.has(row.push_subscription)) webTargets.set(row.push_subscription, { id: null, token: row.push_subscription });
  if (fcmTargets.size === 0 && webTargets.size === 0) {
    return { ok: true, skipped: "no subscription", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: 0 };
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
    if (prefs[prefKey] === false) {
      return { ok: true, skipped: "recipient opted out", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: fcmTargets.size + webTargets.size };
    }
    if (isWithinQuietHours(prefs) && kind !== "safety_checkin") {
      return { ok: true, skipped: "quiet hours", deliveredFcm: false, deliveredWeb: false, deliveredFcmCount: 0, deliveredWebCount: 0, deviceCount: fcmTargets.size + webTargets.size };
    }
  }

  // Prefer the sender's real profile name over a client-supplied one.
  let name = typeof input.name === "string" ? input.name : "";
  if (fromUid) {
    const sender = await db.prepare("SELECT full_name FROM profiles WHERE uid = ?")
      .bind(fromUid).first<{ full_name: string | null }>();
    if (sender?.full_name) name = sender.full_name;
  }

  const title = typeof input.title === "string" && input.title
    ? input.title
    : buildPushNotification(kind, name, matchId || undefined, row.locale).title;
  const text = typeof input.body === "string" && input.body
    ? input.body
    : buildPushNotification(kind, name, matchId || undefined, row.locale).body;
  const url = typeof input.url === "string" && input.url
    ? input.url
    : buildPushNotification(kind, name, matchId || undefined, row.locale).data.url;

  // Native delivery first: the FCM HTTP v1 call goes out through firebase-admin.
  let deliveredFcmCount = 0;
  if (fcmTargets.size > 0) {
    let firebaseAdmin: typeof import("../firebase/firebaseAdmin.js") | null = null;
    try { firebaseAdmin = await import("../firebase/firebaseAdmin.js"); }
    catch (fcmErr: unknown) { console.warn("[fcm_push_unavailable]", { uid: toUid, err: String(fcmErr) }); }
    if (firebaseAdmin) for (const target of fcmTargets.values()) {
      try {
        const result = await firebaseAdmin.sendPush({
          token: target.token,
          notification: { title, body: text },
          data: { url, kind, matchId, fromUid },
          android: { priority: "high", notification: { channelId: "meetzo-messages", sound: "default" } },
          apns: { payload: { aps: { sound: "default", contentAvailable: true } } },
        });
        if (result.ok) {
          deliveredFcmCount += 1;
        } else {
          if (result.stale) {
            if (target.id) await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(toUid, target.id).run();
            else await db.prepare("UPDATE profiles SET fcm_token = NULL WHERE uid=? AND fcm_token=?").bind(toUid, target.token).run();
          }
          console.warn("[fcm_push_failed]", { uid: toUid, err: result.error });
        }
      } catch (fcmErr: unknown) {
        console.warn("[fcm_push_failed]", { uid: toUid, err: String(fcmErr) });
      }
    }
  }

  const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "";
  const VAPID_PRIVATE_KEY = process.env.WEB_PUSH_PRIVATE_KEY || "";
  const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:no-reply@meetzo.online";
  let deliveredWebCount = 0;
  if (webTargets.size > 0 && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    let webpush: Pick<typeof import("web-push"), "setVapidDetails" | "sendNotification"> | null = null;
    try {
      webpush = (await import("web-push")).default as Pick<typeof import("web-push"), "setVapidDetails" | "sendNotification">;
      webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    } catch (pushErr: unknown) {
      console.warn("[web_push_unavailable]", { uid: toUid, err: String(pushErr) });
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
        await webpush.sendNotification(sub as never, JSON.stringify({ title, body: text, data: { url } }));
        deliveredWebCount += 1;
      } catch (pushErr: unknown) {
        const statusCode = (pushErr as { statusCode?: number }).statusCode;
        if (statusCode === 404 || statusCode === 410 || statusCode === 403) {
          if (target.id) await db.prepare("DELETE FROM push_devices WHERE uid=? AND id=?").bind(toUid, target.id).run();
          else await db.prepare("UPDATE profiles SET push_subscription=NULL WHERE uid=? AND push_subscription=?").bind(toUid, target.token).run();
          console.warn("[web_push_cleared]", { uid: toUid, statusCode, reason: statusCode === 403 ? "vapid_auth" : "gone" });
        } else {
          console.warn("[web_push_failed]", { uid: toUid, statusCode: statusCode ?? null, err: String(pushErr) });
        }
      }
    }
  }
  return {
    ok: true,
    deliveredFcm: deliveredFcmCount > 0,
    deliveredWeb: deliveredWebCount > 0,
    deliveredFcmCount,
    deliveredWebCount,
    deviceCount: fcmTargets.size + webTargets.size,
  };
}
