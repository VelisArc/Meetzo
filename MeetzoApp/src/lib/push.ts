import { updateProfile } from "@/lib/database";
import { PushNotifications } from "@capacitor/push-notifications";
import { Capacitor } from "@capacitor/core";
import { playSound } from "@/lib/sound";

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

export async function registerForPushNotifications(uid: string): Promise<void> {
  if (typeof window === "undefined" || !uid) return;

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

      PushNotifications.addListener("registration", (token) => {
        console.log("[Push] FCM registration success, token len:", token?.value?.length || 0);
        if (token?.value) {
          updateProfile(uid, { fcmToken: token.value })
            .then(() => console.log("[Push] fcmToken successfully synced to profile!"))
            .catch((err) => console.error("[Push] Failed to sync fcmToken:", err));
        }
      });

      PushNotifications.addListener("registrationError", (err) => {
        console.error("[Push] FCM registration error:", err);
      });

      PushNotifications.addListener("pushNotificationReceived", (notification) => {
        console.log("[Push] Notification received in app:", notification);
        playSound("message_send");
      });

      PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        console.log("[Push] Notification tapped:", action);
        const url = action.notification.data?.url;
        if (url && typeof window !== "undefined") {
          window.location.href = url;
        }
      });

      // 3. Request permissions & register
      let permStatus = await PushNotifications.checkPermissions();
      if (permStatus.receive === "prompt") {
        permStatus = await PushNotifications.requestPermissions();
      }

      if (permStatus.receive === "granted") {
        await PushNotifications.register();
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
    await updateProfile(uid, { pushSubscription: json }).catch(() => {});
  } catch {
    // Notifications are best-effort
  }
}
