import { registerPushDevice, unregisterPushDevice } from "@/lib/database";
import { PushNotifications } from "@capacitor/push-notifications";
import { Capacitor } from "@capacitor/core";
import { playSound } from "@/lib/sound";
import { localizePath } from "@/lib/localePref";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

let isPushRegisteredForUid: string | null = null;
const lastSyncedByUid = new Map<string, string>();

/** Clears per-account guards on sign-out so the next user still registers. */
export function resetPushRegistration(): void {
  isPushRegisteredForUid = null;
  lastSyncedByUid.clear();
  if (Capacitor.isNativePlatform()) {
    void PushNotifications.removeAllListeners().catch(() => {});
  }
}

export async function unregisterForPushNotifications(uid: string): Promise<void> {
  if (!uid || typeof window === "undefined") return;
  if (Capacitor.isNativePlatform()) {
    const key = `meetzo_fcm_${uid}`;
    let token: string | null;
    try { token = window.localStorage.getItem(key); } catch { return; }
    if (!token) return;
    try {
      await unregisterPushDevice("fcm", token);
      window.localStorage.removeItem(key);
      lastSyncedByUid.delete(uid);
    } catch {
      // Retain the local token so the registration can be reconciled at next login.
    }
    return;
  }
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await unregisterPushDevice("web", JSON.stringify(subscription.toJSON())).catch(() => {});
      await subscription.unsubscribe();
    }
  } catch { /* best effort during sign-out */ }
}

export async function registerForPushNotifications(uid: string): Promise<void> {
  if (typeof window === "undefined" || !uid) return;
  if (isPushRegisteredForUid === uid) return;

  try {
    if (Capacitor.isNativePlatform()) {
      // 1. Create Android Notification Channel for messages
      try {
        await PushNotifications.createChannel({
          id: "meetzo-messages",
          name: "Messages & Matches",
          description: "Notifications for new messages and matches on Meetzo",
          importance: 5, // High / Max
          visibility: 1, // Public
          sound: "default",
          vibration: true,
          lights: true,
          lightColor: "#E11D48",
        });
      } catch {
        // Channel creation might already exist or not supported on iOS
      }

      // 2. Attach listeners BEFORE registering
      await PushNotifications.removeAllListeners();

      void PushNotifications.addListener("registration", (token) => {
        if (token?.value) {
          const storedTokenKey = `meetzo_fcm_${uid}`;
          if (token.value === lastSyncedByUid.get(uid)) return;
          registerPushDevice("fcm", token.value, Capacitor.getPlatform() === "ios" ? "ios" : "android")
            .then(() => {
              lastSyncedByUid.set(uid, token.value);
              if (typeof window !== "undefined") {
                localStorage.setItem(storedTokenKey, token.value);
              }
            })
            .catch((err) => console.warn("[Push] FCM token sync skipped or throttled:", err?.message || err));
        }
      }).catch((err) => console.warn("[Push] registration listener failed:", err?.message || err));

      void PushNotifications.addListener("registrationError", (err) => {
        console.error("[Push] FCM registration error:", err);
      }).catch((err) => console.warn("[Push] registrationError listener failed:", err?.message || err));

      void PushNotifications.addListener("pushNotificationReceived", (_notification) => {
        playSound("message_send");
      }).catch((err) => console.warn("[Push] received listener failed:", err?.message || err));

      void PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        const raw = typeof action.notification.data?.url === "string" ? action.notification.data.url.trim() : "";
        if (!raw || typeof window === "undefined") return;
        // Deeplink payloads come from the backend over the wire; only same-origin
        // app paths are honoured — an https link to another origin (or any
        // non-http(s) scheme) never gets navigated.
        try {
          const target = new URL(localizePath(raw), window.location.origin);
          if (target.origin !== window.location.origin) return;
          const path = target.pathname.endsWith("/")
            ? target.pathname
            : `${target.pathname}/`;
          // Native push deep links must reload the WebView route, not run
          // the Next router (which does not exist outside the React tree).
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = `${target.origin}${path}${target.search}${target.hash}`;
        } catch {
          // Unparseable payload: ignore rather than navigate somewhere odd.
        }
      }).catch((err) => console.warn("[Push] action listener failed:", err?.message || err));

      // 3. Request permissions & register
      let permStatus = await PushNotifications.checkPermissions();
      if (permStatus.receive === "prompt") {
        permStatus = await PushNotifications.requestPermissions();
      }

      if (permStatus.receive === "granted") {
        await PushNotifications.register();
        // Only mark as done once registration was actually requested; a denied
        // permission must be retryable from Settings.
        isPushRegisteredForUid = uid;
      }
      return;
    }

    // Web Push fallback
    if (!VAPID_PUBLIC_KEY || !("serviceWorker" in navigator) || !("PushManager" in window)) return;
    if (Notification.permission === "denied") return;

    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;

    if (Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return;
    }

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as unknown as BufferSource,
      });
    }

    const json = JSON.stringify(subscription.toJSON());
    if (lastSyncedByUid.get(uid) !== json) {
      await registerPushDevice("web", json, "web");
      lastSyncedByUid.set(uid, json);
    }
    isPushRegisteredForUid = uid;
  } catch {
    // Notifications are best-effort; allow a later retry (e.g. after the
    // user grants permission in system settings).
    isPushRegisteredForUid = null;
  }
}
