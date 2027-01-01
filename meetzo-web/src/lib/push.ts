import { registerPushDevice, unregisterPushDevice } from "@/lib/database";
import { decodeVapidPublicKey, isDifferentApplicationKey } from "./pushKey";

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY || "";
const lastSyncedByUid = new Map<string, string>();

export function resetPushRegistration(): void {
  lastSyncedByUid.clear();
}

export async function unregisterForPushNotifications(uid: string): Promise<void> {
  if (!uid || typeof window === "undefined") return;
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      await unregisterPushDevice("web", JSON.stringify(subscription.toJSON())).catch(() => {});
      await subscription.unsubscribe();
    }
  } catch { /* best effort during sign-out */ }
  lastSyncedByUid.delete(uid);
}

export async function registerForPushNotifications(uid: string): Promise<void> {
  if (typeof window === "undefined" || !VAPID_PUBLIC_KEY) return;
  try {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    if (Notification.permission === "denied") return;

    const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;

    if (Notification.permission === "default") {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return;
    }

    const applicationServerKey = decodeVapidPublicKey(VAPID_PUBLIC_KEY);
    // Validate the new P-256 point before removing a working subscription.
    await crypto.subtle.importKey("raw", applicationServerKey as unknown as BufferSource,
      { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    let subscription = await registration.pushManager.getSubscription();
    let replaced: string | null = null;
    if (subscription && isDifferentApplicationKey(subscription.options.applicationServerKey, applicationServerKey)) {
      replaced = JSON.stringify(subscription.toJSON());
      if (!(await subscription.unsubscribe())) return;
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      });
    }

    const json = JSON.stringify(subscription.toJSON());
    if (lastSyncedByUid.get(uid) !== json) {
      await registerPushDevice("web", json, "web");
      lastSyncedByUid.set(uid, json);
    }
    if (replaced && replaced !== json) await unregisterPushDevice("web", replaced).catch(() => {});
  } catch {
    // Notifications are best-effort — never block the app on failure.
  }
}
