// Shared lazy Firebase Admin initializer for API routes.
//
// Meetzo has more than one Firebase project in the wild: the APKs already
// installed on users' phones were built against the original
// `google-services.json`, while a rebuilt release can point at a different
// project. A Google ID token is only verifiable by the project that issued it,
// and an FCM registration token is only sendable by the project that owns the
// app, so a single service account makes one of the two cohorts fail.
//
// Therefore:
//   FIREBASE_SERVICE_ACCOUNT        primary project (push + new builds)
//   FIREBASE_SERVICE_ACCOUNT_EXTRA  optional legacy project(s), tried after the
//                                   primary. Accepts a JSON array of account
//                                   objects, a JSON array of base64 strings, or
//                                   a single object / base64 blob.
//
// Each route uses its own named app so they never collide, and a failed init
// (bad service account JSON) clears the cached promise so the next request can
// retry.

import type { App } from "firebase-admin/app";

type ServiceAccount = Record<string, unknown>;

function parseAccount(raw: string): ServiceAccount | null {
  const text = raw.trim();
  if (!text) return null;
  let credentials: unknown;
  try {
    credentials = JSON.parse(text);
  } catch {
    try {
      credentials = JSON.parse(Buffer.from(text, "base64").toString("utf-8"));
    } catch {
      return null;
    }
  }
  if (!credentials || typeof credentials !== "object") return null;
  const account = credentials as ServiceAccount;
  // Env files and systemd drop-in files store the PEM newlines as literal \n.
  if (typeof account.private_key === "string") {
    account.private_key = account.private_key.replace(/\\n/g, "\n");
  }
  return account;
}

function collectAccounts(): ServiceAccount[] {
  const accounts: ServiceAccount[] = [];
  const push = (value: string) => {
    const parsed = parseAccount(value);
    if (parsed) accounts.push(parsed);
  };

  const primary = process.env.FIREBASE_SERVICE_ACCOUNT || "";
  if (primary) {
    // A JSON array is allowed in the primary variable too, so one secret can
    // carry the whole migration set.
    try {
      const asJson = JSON.parse(primary.trim());
      if (Array.isArray(asJson)) {
        for (const item of asJson) {
          if (typeof item === "string") push(item);
          else if (item && typeof item === "object") {
            const account = item as ServiceAccount;
            if (typeof account.private_key === "string") {
              account.private_key = account.private_key.replace(/\\n/g, "\n");
            }
            accounts.push(account);
          }
        }
      } else {
        push(primary);
      }
    } catch {
      push(primary);
    }
  }

  const extra = process.env.FIREBASE_SERVICE_ACCOUNT_EXTRA || "";
  if (extra) {
    try {
      const asJson = JSON.parse(extra.trim());
      if (Array.isArray(asJson)) {
        for (const item of asJson) {
          if (typeof item === "string") push(item);
          else if (item && typeof item === "object") accounts.push(item as ServiceAccount);
        }
      } else {
        push(extra);
      }
    } catch {
      // Base64 blobs concatenated with a delimiter is a common copy-paste
      // accident when several keys are pasted into one line.
      for (const part of extra.split(/\s+/)) push(part);
    }
  }

  // De-duplicate on project_id so the same key pasted twice is not
  // initialised (and rate-limited) twice.
  const seen = new Set<string>();
  return accounts.filter((account) => {
    const id = String(account.project_id || account.private_key_id || "");
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

const adminAppPromises = new Map<string, Promise<App>>();

/**
 * Project ids the server is currently able to authenticate against, in the
 * order they are tried. Handy for `/api/internal/*` diagnostics when the mobile
 * apps are mid-migration between Firebase projects.
 */
export function configuredFirebaseProjects(): string[] {
  return collectAccounts().map((account) => String(account.project_id || "(unknown project)"));
}

async function initializeAdminApp(account: ServiceAccount, appName: string): Promise<App> {
  const { initializeApp, cert, getApps } = await import("firebase-admin/app");
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;
  return initializeApp({ credential: cert(account as never), projectId: String(account.project_id || "") || undefined }, appName);
}

function getAppPromise(appName: string, account: ServiceAccount): Promise<App> {
  const key = `${appName}::${String(account.project_id || "")}`;
  let promise = adminAppPromises.get(key);
  if (!promise) {
    promise = initializeAdminApp(account, key).catch((err) => {
      adminAppPromises.delete(key);
      throw err;
    });
    adminAppPromises.set(key, promise);
  }
  return promise;
}

export function getAdminApp(appName: string): Promise<App> {
  const accounts = collectAccounts();
  if (!accounts.length) {
    return Promise.reject(new Error("FIREBASE_SERVICE_ACCOUNT is not configured"));
  }
  return getAppPromise(appName, accounts[0]!);
}

async function getAdminApps(appName: string): Promise<App[]> {
  const accounts = collectAccounts();
  if (!accounts.length) throw new Error("FIREBASE_SERVICE_ACCOUNT is not configured");
  const apps: App[] = [];
  for (const account of accounts) {
    try {
      apps.push(await getAppPromise(appName, account));
    } catch (err) {
      console.warn(`[firebase] skipped project ${String(account.project_id || "?")}:`, err instanceof Error ? err.message : err);
    }
  }
  if (!apps.length) throw new Error("No usable Firebase service account configured");
  return apps;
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

// ---------------------------------------------------------------------------
// Token verification across every configured project
// ---------------------------------------------------------------------------

export interface VerifiedIdToken {
  uid: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
  picture?: string;
  aud: string;
  iss: string;
  sub?: string;
  project?: string;
  [key: string]: unknown;
}

export class FirebaseNotConfigured extends Error {
  constructor() {
    super("FIREBASE_SERVICE_ACCOUNT is not configured");
    this.name = "FirebaseNotConfigured";
  }
}

export class InvalidIdToken extends Error {
  constructor(detail: string) {
    super(`Invalid Google ID token: ${detail}`);
    this.name = "InvalidIdToken";
  }
}

export async function verifyGoogleIdToken(idToken: string, appName = "verify", checkRevoked = false): Promise<VerifiedIdToken> {
  const accounts = collectAccounts();
  if (!accounts.length) throw new FirebaseNotConfigured();

  const { getAuth } = await import("firebase-admin/auth");
  let lastError = "no project could verify this token";

  for (const account of accounts) {
    let app: App;
    try {
      app = await getAppPromise(appName, account);
    } catch {
      continue;
    }
    try {
      const decoded = (await getAuth(app).verifyIdToken(idToken, checkRevoked)) as VerifiedIdToken;
      decoded.project = String(account.project_id || "");
      return decoded;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Anything other than "this token came from another project" is a real
      // rejection (expired, malformed, revoked) — no point trying the rest.
      if (!/issuer|audience|project|kid|invalid-app|signature/i.test(lastError)) {
        throw new InvalidIdToken(lastError);
      }
    }
  }

  throw new InvalidIdToken(lastError);
}

// ---------------------------------------------------------------------------
// Push delivery across every configured project
// ---------------------------------------------------------------------------

export interface PushSendResult {
  ok: boolean;
  /** Filled when ok: the Firebase project that accepted the send. */
  project?: string;
  /** Filled when !ok: the token can be dropped, because no configured project recognises it. */
  stale?: boolean;
  /** Filled when !ok: the last FCM error code seen. */
  error?: string;
}

/**
 * Send one FCM message, trying each configured Firebase project in order.
 * Returns the project that accepted the send, or a typed failure so the caller
 * only clears a registration token when *every* project agrees it is gone —
 * a token that is unknown to the legacy project is perfectly valid for the new
 * one (and vice versa).
 */
export async function sendPush(
  message: Record<string, unknown>,
  appName = "push-send",
): Promise<PushSendResult> {
  const accounts = collectAccounts();
  if (!accounts.length) return { ok: false, stale: false, error: "FIREBASE_SERVICE_ACCOUNT is not configured" };

  const { getMessaging } = await import("firebase-admin/messaging");
  let staleCount = 0;
  let attempted = 0;
  let lastError = "";

  for (const account of accounts) {
    let app: App;
    try {
      app = await getAppPromise(appName, account);
    } catch {
      continue;
    }
    attempted += 1;
    try {
      await getMessaging(app).send(message as never);
      return { ok: true, project: String(account.project_id || "") };
    } catch (err) {
      const info = (err as { errorInfo?: { code?: string }; code?: string })?.errorInfo;
      const errCode = (err as { code?: string })?.code || info?.code || "";
      lastError = errCode || (err instanceof Error ? err.message : String(err));
      const norm = `${errCode} ${lastError}`;
      if (
        errCode === "messaging/registration-token-not-registered" ||
        errCode === "messaging/invalid-registration-token" ||
        /\b(not[-_ ]?registered|unregistered|invalid[-_ ]registration[-_ ]token|requested entity was not found)\b/i.test(norm)
      ) {
        staleCount += 1;
      }
    }
  }

  return {
    ok: false,
    // Only clear the stored token when every project that could send agrees it
    // is gone; a token unknown to the legacy project is still valid for the new
    // one (and vice versa).
    stale: attempted > 0 && attempted === accounts.length && staleCount === attempted,
    error: lastError || "no Firebase project could send this message",
  };
}
