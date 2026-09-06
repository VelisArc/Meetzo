import { updateProfile } from "@/lib/database";
import { PushNotifications } from "@capacitor/push-notifications";
import { Capacitor } from "@capacitor/core";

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
  if (typeof window === "undefined") return;

  try {
    if (Capacitor.isNativePlatform()) {
      // Setup Native FCM Push Notifications for Android/iOS
      let permStatus = await PushNotifications.checkPermissions();
      
      if (permStatus.receive === "prompt") {
        permStatus = await PushNotifications.requestPermissions();
      }
      
      if (permStatus.receive !== "granted") {
        return; // User denied native permissions
      }

      await PushNotifications.register();

      // Save FCM token to profile
      PushNotifications.addListener("registration", (token) => {
        updateProfile(uid, { fcmToken: token.value }).catch(() => {});
      });

      // Handle notification received while app is in foreground
      PushNotifications.addListener("pushNotificationReceived", (notification) => {
        // On Android, foreground notifications don't show by default.
        // Display a local notification so the user sees it.
        PushNotifications.createChannel({
          id: "meetzo-messages",
          name: "Messages",
          description: "Chat message notifications",
          importance: 4, // HIGH
          visibility: 1, // PUBLIC
          sound: "default",
          vibration: true,
        }).then(() => {
          PushNotifications.schedule({
            notifications: [{
              title: notification.title || "Meetzo",
              body: notification.body || "You have a new message",
              id: Math.floor(Math.random() * 100000),
              channelId: "meetzo-messages",
              extra: notification.data,
            }],
          });
        }).catch(() => {});
      });

      // Handle notification tap (app opened from notification)
      PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
        const data = action.notification.data;
        if (data?.url && typeof window !== "undefined") {
          window.location.href = data.url;
        }
      });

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
