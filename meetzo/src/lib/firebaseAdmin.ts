// Shared lazy Firebase Admin initializer for API routes.
// Each route uses its own named app so they never collide, and a failed
// init (bad service account JSON) clears the cached promise so the next
// request can retry.

import type { App } from "firebase-admin/app";

const adminAppPromises = new Map<string, Promise<App>>();

async function initializeAdminApp(serviceAccount: string, appName: string): Promise<App> {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;
  let credentials;
  try {
    credentials = typeof serviceAccount === "object" ? serviceAccount : JSON.parse(serviceAccount);
  } catch {
    try {
      credentials = JSON.parse(Buffer.from(serviceAccount, "base64").toString("utf-8"));
    } catch {
      throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT format");
    }
  }
  if (credentials && typeof credentials === "object" && typeof credentials.private_key === "string") {
    credentials.private_key = credentials.private_key.replace(/\\n/g, "\n");
  }
  return initializeApp({ credential: cert(credentials) }, appName);
}

export function getAdminApp(appName: string): Promise<App> {
  const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (!serviceAccount) {
    return Promise.reject(new Error("FIREBASE_SERVICE_ACCOUNT is not configured"));
  }
  let promise = adminAppPromises.get(appName);
  if (!promise) {
    promise = initializeAdminApp(serviceAccount, appName).catch((err) => {
      adminAppPromises.delete(appName);
      throw err;
    });
    adminAppPromises.set(appName, promise);
  }
  return promise;
}

export async function getAdminAuth(appName: string) {
  const adminApp = await getAdminApp(appName);
  const { getAuth } = await import("firebase-admin/auth");
  return getAuth(adminApp);
}

export async function getAdminMessaging(appName: string) {
  const adminApp = await getAdminApp(appName);
  const { getMessaging } = await import("firebase-admin/messaging");
  return getMessaging(adminApp);
}
