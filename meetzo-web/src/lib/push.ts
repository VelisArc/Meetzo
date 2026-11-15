import { registerPushDevice, unregisterPushDevice } from "@/lib/database";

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
  } catch {
    // Notifications are best-effort — never block the app on failure.
  }
}
