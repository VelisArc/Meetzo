import { NextRequest, NextResponse } from "next/server";
import webpush from "web-push";
import { rateLimit } from "@/lib/server/rateLimit";
import { getAdminAuth, getAdminMessaging } from "@/lib/firebaseAdmin";
import { corsPreflight } from "@/lib/server/cors";

export const runtime = "nodejs";

export async function OPTIONS() {
  return corsPreflight("POST, OPTIONS");
}

const APP_NAME = "push-sender";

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
}

interface StoredSubscription {
  endpoint: string;
  keys?: { p256dh?: string; auth?: string };
}

function buildNotification(kind: string, name: string, matchId?: string): { title: string; body: string; data: { url: string } } {
  const safeName = (name || "Someone").slice(0, 40);
  if (kind === "match") {
    return { title: "It's a match! 💕", body: `${safeName} liked you too. Say hi now!`, data: { url: "/matches" } };
  }
  const url = matchId ? `/chat?match=${encodeURIComponent(matchId)}` : "/chat";
  return { title: "Meetzo", body: `${safeName} sent you a message.`, data: { url } };
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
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

  const body = (await req.json().catch(() => ({}))) as PushRequest;

  if (isInternalCall) {
    // Server-to-server call bypasses Firebase Auth
    fromUid = "backend";
  } else {
    if (!idToken) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
      const adminAuth = await getAdminAuth(APP_NAME);
      const decoded = await adminAuth.verifyIdToken(idToken);
      fromUid = decoded.uid;
    } catch {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const toUid = typeof body.toUid === "string" ? body.toUid.trim() : "";
  const kind = typeof body.kind === "string" ? body.kind.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const matchId = typeof body.matchId === "string" ? body.matchId.trim() : "";

  if (!toUid || toUid === fromUid) {
    return NextResponse.json({ error: "toUid is required" }, { status: 400 });
  }

  if (!API_URL || !INTERNAL_SECRET) {
    return NextResponse.json({ ok: true, skipped: "backend api unconfigured" });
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
    });
    if (!subRes.ok) {
      return NextResponse.json({ ok: true, skipped: "subscription lookup failed" });
    }
    const subData = (await subRes.json()) as { pushSubscription?: string | null; fcmToken?: string | null; notificationPrefs?: Record<string, boolean> | null };

    // Respect the recipient's notification toggles (matches / messages).
    if (subData.notificationPrefs) {
      const prefKey = kind === "match" ? "matches" : "messages";
      if (subData.notificationPrefs[prefKey] === false) {
        return NextResponse.json({ ok: true, skipped: "recipient opted out" });
      }
    }

    if (!subData.pushSubscription && !subData.fcmToken) {
      return NextResponse.json({ ok: true, skipped: "no subscription" });
    }

    const { title, body: msgBody, data } = buildNotification(kind, name, matchId);
    let deliveredToFcm = false;
    let deliveredToWeb = false;

    // Send FCM (Native Android/iOS)
    if (subData.fcmToken) {
      try {
        const messaging = await getAdminMessaging(APP_NAME);
        await messaging.send({
          token: subData.fcmToken,
          notification: { title, body: msgBody },
          data,
          android: {
            priority: "high",
            notification: {
              channelId: "meetzo-messages",
              sound: "default",
            },
          },
        });
        deliveredToFcm = true;
      } catch (err) {
        console.error("FCM push send error:", err);
      }
    }

    // Send Web Push (Browsers/PWAs)
    if (subData.pushSubscription && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
      let sub: StoredSubscription | null = null;
      try {
        sub = JSON.parse(subData.pushSubscription) as StoredSubscription;
      } catch { /* invalid */ }
      
      if (sub?.endpoint) {
        webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
        try {
          await webpush.sendNotification(sub as never, JSON.stringify({ title, body: msgBody, data }));
          deliveredToWeb = true;
        } catch (err) {
          const statusCode = (err as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            // Clear expired web subscription
            fetch(`${API_URL}/api/internal/push-subscription/${encodeURIComponent(toUid)}`, {
              method: "DELETE",
              headers: { "x-internal-secret": INTERNAL_SECRET },
            }).catch(() => {});
          } else {
            console.error("WebPush error:", err);
          }
        }
      }
    }

    return NextResponse.json({ ok: true, deliveredFcm: deliveredToFcm, deliveredWeb: deliveredToWeb });
  } catch (err) {
    console.error("Push send error:", err);
    return NextResponse.json({ error: "Push send failed" }, { status: 500 });
  }
}





