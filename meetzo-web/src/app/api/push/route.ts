import { NextRequest, NextResponse } from "next/server";
import webpush from "web-push";
import { rateLimit } from "@/lib/server/rateLimit";
import { corsPreflight } from "@/lib/server/cors";
import { getProfileName } from "@/lib/server/workerInternal";
import { verifyAccessToken } from "@/lib/auth";

export const runtime = "nodejs";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "";
const VAPID_PRIVATE_KEY = process.env.WEB_PUSH_PRIVATE_KEY || "";
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || "mailto:no-reply@meetzo.online";
const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const INTERNAL_SECRET = process.env.INTERNAL_SECRET || "";

interface PushRequest {
  toUid?: unknown;
  kind?: unknown;
  name?: unknown;
  matchId?: unknown;
  fromUid?: unknown;
}

interface StoredSubscription {
  endpoint: string;
  keys?: { p256dh?: string; auth?: string };
}

function isWithinQuietHours(prefs: Record<string, unknown>, now = new Date()): boolean {
  const quiet = prefs.quietHours;
  if (!quiet || typeof quiet !== "object" || Array.isArray(quiet)) return false;
  const value = quiet as { enabled?: unknown; start?: unknown; end?: unknown; timeZone?: unknown };
  if (value.enabled !== true || typeof value.start !== "string" || typeof value.end !== "string" || typeof value.timeZone !== "string") return false;
  const parseMinutes = (time: string) => {
    const match = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(time);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const start = parseMinutes(value.start);
  const end = parseMinutes(value.end);
  if (start === null || end === null || start === end) return false;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: value.timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((part) => part.type === "hour")?.value);
    const minute = Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
    const current = hour * 60 + minute;
    return start < end ? current >= start && current < end : current >= start || current < end;
  } catch {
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

// Must match next-intl's routing.locales. Notifications deep-link straight
// into the localized route: the native static export only emits /<locale>/…
// pages (its WebView has no middleware to add the prefix).
const SUPPORTED_LOCALES = new Set([
  "en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh",
  "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur",
]);

function buildNotification(
  kind: string,
  name: string,
  matchId?: string,
  locale?: string | null
): { title: string; body: string; data: { url: string } } {
  const safeName = (name || "Someone").slice(0, 40);
  const prefix = locale && SUPPORTED_LOCALES.has(locale) ? `/${locale}` : "";
  if (kind === "match") {
    const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}` : `${prefix}/chat`;
    return { title: "It's a match! 💕", body: `${safeName} liked you too. Say hi now!`, data: { url } };
  }
  const url = matchId ? `${prefix}/chat?match=${encodeURIComponent(matchId)}` : `${prefix}/chat`;
  return { title: "Meetzo", body: `${safeName} sent you a message.`, data: { url } };
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const reqInternalSecret = req.headers.get("x-internal-secret");
  const isInternalCall = Boolean(INTERNAL_SECRET) && reqInternalSecret === INTERNAL_SECRET;

  // The chat worker calls this route server-to-server from a single
  // Cloudflare IP. Rate-limiting it by IP would silence every push after the
  // first 50 messages in an hour, so only user-originated calls are limited.
  if (!isInternalCall) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipLimit = await rateLimit({ key: `push_${ip}`, maxRequests: 50, windowMs: 3600000 });
    if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  let fromUid: string = "";
  // Trusted sender uid used to resolve the display name server-side.
  let senderUid = "";
  // Untrusted display name supplied by the caller (only a fallback).
  let fallbackName = "";

  const body = (await req.json().catch(() => ({}))) as PushRequest;

  if (isInternalCall) {
    // Server-to-server call bypasses JWT Auth. The chat worker passes
    // the real sender uid so the notification can show a trustworthy name.
    fromUid = "backend";
    const claimedSender = typeof body.fromUid === "string" ? body.fromUid.trim() : "";
    if (claimedSender) senderUid = claimedSender;
  } else {
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const payload = await verifyAccessToken(token);
    if (!payload) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    fromUid = payload.uid;
    senderUid = payload.uid;
  }

  const toUid = typeof body.toUid === "string" ? body.toUid.trim() : "";
  const kind = typeof body.kind === "string" ? body.kind.trim() : "";
  fallbackName = typeof body.name === "string" ? body.name.trim() : "";
  const matchId = typeof body.matchId === "string" ? body.matchId.trim() : "";

  if (!toUid || toUid === fromUid) {
    return NextResponse.json({ error: "toUid is required" }, { status: 400 });
  }

  if (!API_URL || !INTERNAL_SECRET) {
    return NextResponse.json({ error: "Push backend is not configured" }, { status: 503 });
  }

  // A signed-in user may only nudge their actual match — never arbitrary
  // accounts with forged "match" notifications.
  if (fromUid !== "backend") {
    // Match ids are deterministic (sorted uid pair), so a freshly matched
    // client can prove the relationship even before it has fetched the row.
    const effectiveMatchId = matchId || [fromUid, toUid].sort().join("_");
    try {
      const q = new URLSearchParams({ matchId: effectiveMatchId, uid: fromUid, targetUid: toUid });
      const access = await fetch(`${API_URL}/api/internal/match-access?${q.toString()}`, {
        headers: { "x-internal-secret": INTERNAL_SECRET },
        signal: AbortSignal.timeout(8_000),
      });
      const data = (await access.json().catch(() => null)) as { allowed?: boolean } | null;
      if (!data?.allowed) return NextResponse.json({ error: "Not your match" }, { status: 403 });
    } catch {
      return NextResponse.json({ error: "Could not verify match" }, { status: 502 });
    }
  }

  try {
    const subRes = await fetch(`${API_URL}/api/internal/push-subscription/${encodeURIComponent(toUid)}`, {
      headers: { "x-internal-secret": INTERNAL_SECRET },
      signal: AbortSignal.timeout(8_000),
    });
    if (!subRes.ok) {
      return NextResponse.json({ ok: true, skipped: "subscription lookup failed" });
    }
    const subData = (await subRes.json()) as {
      pushSubscription?: string | null;
      fcmToken?: string | null;
      pushDevices?: Array<{ id: string; kind: "web" | "fcm"; token: string }>;
      notificationPrefs?: Record<string, unknown> | null;
      locale?: string | null;
    };

    // Respect the recipient's notification toggles (matches / messages).
    if (subData.notificationPrefs) {
      const prefKey = kind === "match"
        ? "matches"
        : kind === "like"
          ? "likes"
          : kind === "superlike"
            ? "superLikes"
            : "messages";
      if (subData.notificationPrefs[prefKey] === false) {
        return NextResponse.json({ ok: true, skipped: "recipient opted out" });
      }
      if (isWithinQuietHours(subData.notificationPrefs)) {
        return NextResponse.json({ ok: true, skipped: "quiet hours" });
      }
    }

    const webTargets = new Map<string, { id: string | null; token: string }>();
    for (const device of subData.pushDevices || []) {
      if (device.kind === "web" && device.id && device.token) webTargets.set(device.token, { id: device.id, token: device.token });
    }
    if (subData.pushSubscription && !webTargets.has(subData.pushSubscription)) {
      webTargets.set(subData.pushSubscription, { id: null, token: subData.pushSubscription });
    }
    if (webTargets.size === 0 && !subData.fcmToken && !(subData.pushDevices || []).some((device) => device.kind === "fcm")) {
      return NextResponse.json({ ok: true, skipped: "no subscription" });
    }

    // Prefer the sender's real profile name; never trust a client-supplied
    // one when the sender identity is known.
    let name = fallbackName;
    if (senderUid) {
      const resolved = await getProfileName(senderUid);
      if (resolved) name = resolved;
    }

    const { title, body: msgBody, data } = buildNotification(kind, name, matchId, subData.locale);
    // FCM (Firebase Cloud Messaging) is no longer supported without Firebase
    // Admin SDK, so native delivery is reported as false rather than faked.
    const deliveredToFcm = false;

    // FCM (Firebase Cloud Messaging) is no longer supported without Firebase Admin SDK.
    // If you need FCM, you'll need to initialize firebase-admin separately.
    if (subData.fcmToken) {
      console.warn("FCM token present but Firebase Admin SDK not initialized. Skipping FCM push.");
    }

    // Send Web Push (Browsers/PWAs)
    let deliveredWebCount = 0;
    if (webTargets.size > 0 && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
      webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
      for (const target of webTargets.values()) {
        let sub: StoredSubscription | null = null;
        try { sub = JSON.parse(target.token) as StoredSubscription; } catch { /* invalid */ }
        if (!sub?.endpoint || !isAllowedWebPushEndpoint(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) continue;
        try {
          await webpush.sendNotification(sub as never, JSON.stringify({ title, body: msgBody, data }));
          deliveredWebCount += 1;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 403 || statusCode === 404 || statusCode === 410) {
            const query = target.id ? `?deviceId=${encodeURIComponent(target.id)}` : "?kind=web";
            fetch(`${API_URL}/api/internal/push-subscription/${encodeURIComponent(toUid)}${query}`, {
              method: "DELETE",
              headers: { "x-internal-secret": INTERNAL_SECRET },
            }).catch(() => {});
          } else {
            console.error("WebPush error:", err);
          }
        }
      }
    }

    return NextResponse.json({ ok: true, deliveredFcm: deliveredToFcm, deliveredWeb: deliveredWebCount > 0, deliveredWebCount });
  } catch (err) {
    console.error("Push send error:", err);
    return NextResponse.json({ error: "Push send failed" }, { status: 500 });
  }
}
