import { NextRequest, NextResponse } from "next/server";
import webpush from "web-push";
import { rateLimit } from "@/lib/server/rateLimit";
import { getAdminAuth, getAdminMessaging } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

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
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const ipLimit = await rateLimit({ key: `push_${ip}`, maxRequests: 50, windowMs: 3600000 });
  if (!ipLimit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });

  const authHeader = req.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  const reqInternalSecret = req.headers.get("x-internal-secret");
  
  let fromUid: string = "";
  
  const body = (await req.json().catch(() => ({}))) as PushRequest;

  if (reqInternalSecret && reqInternalSecret === INTERNAL_SECRET) {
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

  try {
    const subRes = await fetch(`${API_URL}/api/internal/push-subscription/${encodeURIComponent(toUid)}`, {
      headers: { "x-internal-secret": INTERNAL_SECRET },
    });
    if (!subRes.ok) {
      return NextResponse.json({ ok: true, skipped: "subscription lookup failed" });
    }
    const subData = (await subRes.json()) as { pushSubscription?: string | null; fcmToken?: string | null };
    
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
              clickAction: "OPEN_ACTIVITY",
            },
          },
        });
        deliveredToFcm = true;
      } catch (err) {
        console.error("FCM push error:", err);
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





