import { canSelfReactivate, SELF_REACTIVATION_DAYS, DAY_MS } from "./accountDeletionTimeline.js";
import { MiddlewareHandler, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import crypto from "node:crypto";
import { verifyAccessToken, verifyRefreshToken, createAccessToken, createRefreshToken } from "./jwt.js";
import { getDB, corsHeaders, checkRateLimit, clientIp as trustedClientIp } from "./env.js";
import { recordLogin } from "./observe.js";
import { recordAccountActivity } from "./activityLog.js";
import { revokeLiveSessions, revokeLiveDeviceSessions } from "./chat.js";
import { accountAllowsSession, accountPendingDeletion, accountRestricted, readSessionAccount } from "./accountAccess.js";
import { hashPassword, verifyPassword, validatePasswordStrength, burnPasswordCheck } from "./passwords.js";
import { verifyGoogleIssuedIdToken } from "../firebase/googleIdToken.js";
import { createNotification } from "./notifications.js";
import { executePermanentAccountDeletion } from "./api.js";
import { nowIso, safeEqual, mintOtpProof, FREE_DAILY_LIKES, FREE_WEEKLY_SUPER_LIKES, PROFILE_UNSET_CHOICE_COLUMNS, PROFILE_UNSET_CHOICE_VALUES } from "../shared/common.js";
import type { AppVariables } from "./env.js";
import { getSettingsSection, type BusinessSettings } from "./adminEcosystem.js";
import { renderMeetzoEmailHtml } from "./emailTemplate.js";
import { runWithAdminApiKey } from "./adminKeyContext.js";
import { authenticateAdminApiKeyRequest, recordAdminApiKeyRequest } from "./adminApiKeys.js";
import {
  consumeTwoFactorChallenge,
  createTwoFactorChallenge,
  isSecondFactorFailure,
  isTwoFactorEnabled,
  peekTwoFactorChallenge,
  recordSecurityEvent,
  requestMetaOf,
  verifySecondFactor,
} from "./accountSecurity.js";

export interface AuthUser {
  uid: string;
  email: string;
  provider: "email" | "google";
}

type AppContext = Context<{ Variables: AppVariables }>;

type AuthRatePolicy = { max: number; windowMs: number; globalMax?: number; globalWindowMs?: number };

const AUTH_RATE_POLICIES: Record<string, AuthRatePolicy> = {
  "/api/auth/email/send": { max: 10, windowMs: 15 * 60_000 },
  "/api/auth/email/verify": { max: 60, windowMs: 15 * 60_000 },
  "/api/auth/password/login": { max: 30, windowMs: 15 * 60_000, globalMax: 300, globalWindowMs: 60_000 },
  "/api/auth/2fa/login": { max: 30, windowMs: 15 * 60_000, globalMax: 300, globalWindowMs: 60_000 },
  "/api/auth/sessions": { max: 60, windowMs: 60_000 },
  "/api/auth/sessions/revoke-others": { max: 20, windowMs: 60_000 },
  "/api/auth/password/reset": { max: 30, windowMs: 15 * 60_000 },
  "/api/auth/password/change": { max: 20, windowMs: 60 * 60_000 },
  "/api/auth/google": { max: 30, windowMs: 60_000 },
  "/api/auth/google/callback": { max: 30, windowMs: 60_000, globalMax: 120, globalWindowMs: 60_000 },
  "/api/auth/google/native": { max: 60, windowMs: 60_000, globalMax: 600, globalWindowMs: 60_000 },
  "/api/auth/google/exchange": { max: 30, windowMs: 60_000 },
  "/api/auth/token": { max: 120, windowMs: 60_000 },
  "/api/auth/me": { max: 120, windowMs: 60_000 },
  "/api/auth/signout": { max: 30, windowMs: 60_000 },
  "/api/otp/send": { max: 10, windowMs: 60 * 60_000 },
  "/api/otp/verify": { max: 20, windowMs: 60 * 60_000 },
};

const AUTH_DEFAULT_RATE_POLICY: AuthRatePolicy = { max: 60, windowMs: 60_000 };

function retryAfterHeader(resetAt: number): Record<string, string> {
  return { "Retry-After": String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))) };
}

/** Fail-closed network/global caps for every authentication route, before its handler parses or verifies input. */
export const authAbuseGuard: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  if (c.req.method === "OPTIONS") return next();
  const policy = AUTH_RATE_POLICIES[c.req.path] || AUTH_DEFAULT_RATE_POLICY;
  const db = getDB();
  const ipRate = await checkRateLimit(
    db,
    `auth-ip:${c.req.method}:${c.req.path}:${clientIpOf(c)}`,
    policy.max,
    policy.windowMs,
    true,
  );
  if (!ipRate.allowed) {
    return c.json(
      { error: "Too many authentication requests. Please wait and try again." },
      429,
      { ...corsHeaders(c.req.header("origin") || null), ...retryAfterHeader(ipRate.resetAt) },
    );
  }

  if (policy.globalMax && policy.globalWindowMs) {
    const globalRate = await checkRateLimit(
      db,
      `auth-global:${c.req.method}:${c.req.path}`,
      policy.globalMax,
      policy.globalWindowMs,
      true,
    );
    if (!globalRate.allowed) {
      return c.json(
        { error: "Sign-in is temporarily busy. Please try again shortly." },
        429,
        { ...corsHeaders(c.req.header("origin") || null), ...retryAfterHeader(globalRate.resetAt) },
      );
    }
  }

  await next();
};

function configuredPositiveLimit(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isSafeInteger(raw) && raw > 0 && raw <= 1_000_000 ? raw : fallback;
}

/** New registrations can be paused from the admin console. */
async function registrationsOpen(): Promise<boolean> {
  try {
    const business = await getSettingsSection<BusinessSettings>(getDB(), "business");
    return business.signupOpen;
  } catch {
    return true;
  }
}

const OTP_SECRET = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "dev-otp-secret";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
// Extra accepted audiences for native Google ID tokens — comma-separated.
// The native Credential Manager token is minted for the web client ID that
// lives inside the app's Firebase/Google project (google-services.json,
// client_type 3), which is usually a different project than the website's
// GOOGLE_CLIENT_ID. List it here so native sign-in verifies against
// Google's certificates instead of needing a Firebase session.
const GOOGLE_ADDITIONAL_CLIENT_IDS = (process.env.GOOGLE_ADDITIONAL_CLIENT_IDS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GOOGLE_REDIRECT_URI =
  process.env.GOOGLE_REDIRECT_URI || "https://api.meetzo.online/api/auth/google/callback";

function hashCode(code: string): string {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
}

function hashGoogleHandoffCode(code: string): string {
  return crypto.createHash("sha256").update(code).digest("hex");
}

function googlePkceChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

/** Validates and consumes a one-time code, incrementing failed attempts.
 *  `purpose` binds the code to the flow that requested it: a reset code cannot
 *  sign you in, and a sign-in code cannot reset a password or overwrite one. */
async function consumeOtp(
  db: any,
  email: string,
  code: string,
  purpose: "login" | "reset"
): Promise<{ ok: boolean; status?: number; error?: string }> {
  const otp = (await db
    .prepare("SELECT code_hash, expires_at, attempts, purpose FROM otps WHERE email = ?")
    .bind(email)
    .first()) as { code_hash: string; expires_at: string; attempts: number; purpose: string | null } | null;

  if (!otp) {
    return { ok: false, status: 400, error: "No verification code requested or code expired" };
  }
  // A deletion code proves intent to erase the account, not intent to sign in.
  // Consuming it here would let a delete confirmation double as a login (and,
  // for a profile with a password, as a password overwrite).
  if (otp.purpose === "delete") {
    return { ok: false, status: 400, error: "Request a sign-in code and try again." };
  }
  if (otp.purpose !== purpose) {
    return {
      ok: false,
      status: 400,
      error: purpose === "reset" ? "Request a password-reset code and try again." : "Request a sign-in code and try again.",
    };
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
    return { ok: false, status: 400, error: "Verification code expired" };
  }
  // Atomically increment and read the counter in one statement: N concurrent
  // guesses each read attempts=4 without this, sailing past the 5-try lock.
  const bumped = (await db
    .prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ? RETURNING attempts")
    .bind(email)
    .first()) as { attempts: number } | null;
  const failedAttempts = Number(bumped?.attempts ?? otp.attempts + 1);
  if (failedAttempts > 5) {
    return { ok: false, status: 429, error: "Too many failed attempts. Request a new code." };
  }
  if (!safeEqual(hashCode(code), otp.code_hash)) {
    return { ok: false, status: 400, error: "Incorrect verification code" };
  }

  await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
  return { ok: true };
}

function inferSessionMeta(c: AppContext): {
  ua: string;
  platform: string;
  appVersion: string;
  deviceInfo: string;
  ip: string;
} {
  const ua = (c.req.header("user-agent") || "").slice(0, 300);
  const rawPlatform = (c.req.header("x-platform") || "").trim().toLowerCase();
  let platform = rawPlatform || "web";
  if (!rawPlatform) {
    if (/android|okhttp|meetzo-android/i.test(ua)) platform = "android";
    else if (/iphone|ipad|ios/i.test(ua)) platform = "ios";
  }
  const appVersion = (c.req.header("x-app-version") || (platform === "web" ? "web" : "unknown")).slice(0, 48);
  const deviceInfo = (c.req.header("x-device-name") || ua || `${platform} client`).slice(0, 200);
  const ip = clientIpOf(c).slice(0, 64);
  return { ua, platform, appVersion, deviceInfo, ip };
}

async function createOrTouchSession(c: AppContext, uid: string, existingSid?: string): Promise<string> {
  const sid = existingSid || crypto.randomUUID();
  const now = nowIso();
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
  const meta = inferSessionMeta(c);
  const db = getDB();
  try {
    if (existingSid) {
      const updated = await db
        .prepare("UPDATE user_sessions SET last_activity = ?, last_seen_at = ?, expires_at = ? WHERE id = ? AND uid = ? AND revoked_at IS NULL")
        .bind(now, now, expiresAt, sid, uid)
        .run();
      if (Number(updated.meta?.changes ?? 0) > 0) return sid;
    }
    await db
      .prepare(
        `INSERT INTO user_sessions (id, uid, device_info, ip_address, user_agent, started_at, last_activity, expires_at, platform, app_version, created_at, last_seen_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .bind(sid, uid, meta.deviceInfo, meta.ip, meta.ua, now, now, expiresAt, meta.platform, meta.appVersion, now, now)
      .run();
  } catch (err) {
    console.warn("[auth] user_sessions write failed:", err instanceof Error ? err.message : err);
    throw err;
  }
  return sid;
}

function sessionToken(c: AppContext): string {
  const authorization = c.req.header("authorization") || "";
  return authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : getCookie(c, "access_token") || "";
}

function suspendedAccount(c: AppContext, status: 401 | 403): Response {
  deleteCookie(c, "access_token", { path: "/" });
  deleteCookie(c, "refresh_token", { path: "/" });
  return c.json({ error: "This account is suspended.", reason: "account_suspended", user: null, accessToken: null },
    status, corsHeaders(c.req.header("origin")));
}

function createReactivationToken(uid: string, ver: number, purpose: "reactivate" | "reactivation_support" = "reactivate"): string {
  if (process.env.NODE_ENV === "production" && !process.env.OTP_SECRET && !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error("A signing secret is required for account reactivation.");
  }
  const payload = Buffer.from(
    JSON.stringify({ uid, ver, exp: Date.now() + 15 * 60_000, p: purpose }),
    "utf8",
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", OTP_SECRET).update(`reactivate:${payload}`).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyReactivationToken(token: string, purpose: "reactivate" | "reactivation_support" = "reactivate"): { uid: string; ver: number } | null {
  if (process.env.NODE_ENV === "production" && !process.env.OTP_SECRET && !process.env.RAZORPAY_KEY_SECRET) return null;
  const parts = String(token || "").split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = crypto.createHmac("sha256", OTP_SECRET).update(`reactivate:${payload}`).digest("base64url");
  if (!safeEqual(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: unknown; ver?: unknown; exp?: unknown; p?: unknown;
    };
    if (data.p !== purpose || typeof data.uid !== "string" || typeof data.exp !== "number") return null;
    if (Date.now() > data.exp) return null;
    return { uid: data.uid, ver: Number(data.ver ?? 0) };
  } catch {
    return null;
  }
}

async function pendingDeletionGate(
  c: AppContext,
  account: ReturnType<typeof readSessionAccount>,
  status: 401 | 403 | 410 = 403,
): Promise<Response | null> {
  if (!account || !accountPendingDeletion(account)) return null;
  deleteCookie(c, "access_token", { path: "/" });
  deleteCookie(c, "refresh_token", { path: "/" });
  const origin = c.req.header("origin");
  const scheduledMs = Date.parse(String(account.deletion_scheduled_at));
  if (Number.isFinite(scheduledMs) && scheduledMs <= Date.now()) {
    await executePermanentAccountDeletion(getDB(), account.uid).catch(() => {});
    return c.json(
      {
        error: "This account was permanently deleted after the 180-day retention period.",
        reason: "account_deleted",
        user: null,
        accessToken: null,
      },
      410,
      corsHeaders(origin),
    );
  }
  const requestedMs = Date.parse(String(account.deletion_requested_at));
  if (!canSelfReactivate(account.deletion_requested_at)) return c.json({
    error: "Contact customer support to reactivate before permanent deletion.",
    reason: "support_reactivation_required", requiresSupport: true,
    supportToken: createReactivationToken(account.uid, Number(account.token_version ?? 0), "reactivation_support"),
    deletionScheduledAt: account.deletion_scheduled_at,
  }, 403, corsHeaders(origin));
  const daysRemaining = Number.isFinite(scheduledMs)
    ? Math.max(1, Math.ceil((requestedMs + SELF_REACTIVATION_DAYS * DAY_MS - Date.now()) / 86_400_000))
    : 7;
  const reactivationToken = createReactivationToken(account.uid, Number(account.token_version ?? 0));
  return c.json(
    {
      error: "This account is scheduled for deletion. Activate your account within 30 days to restore profile access.",
      reason: "account_pending_deletion",
      requiresReactivation: true,
      reactivationToken,
      deletionRequestedAt: account.deletion_requested_at,
      deletionScheduledAt: account.deletion_scheduled_at,
      daysRemaining,
      email: account.email,
      user: null,
      accessToken: null,
    },
    status,
    corsHeaders(origin),
  );
}

/** Sets the httpOnly session cookies and returns the API user payload. */
async function issueSession(c: AppContext, profile: Record<string, any>, expectedVersion?: number): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = String(profile.uid);
  const email = String(profile.email || "");
  const provider = "email" as const;
  const account = readSessionAccount(uid);
  if (accountRestricted(account)) return suspendedAccount(c, 403);
  const pendingGate = await pendingDeletionGate(c, account, 403);
  if (pendingGate) return pendingGate;
  if (!account) return c.json({ error: "Account no longer exists" }, 401, corsHeaders(origin));
  const ver = Number(account.token_version ?? 0);
  if (expectedVersion !== undefined && ver !== expectedVersion) {
    return c.json({ error: "Sign-in expired. Please sign in again." }, 401, corsHeaders(origin));
  }
  const sid = await createOrTouchSession(c, uid);
  const accessToken = createAccessToken({ uid, email, provider, ver, sid });
  const refreshToken = createRefreshToken(uid, ver, 30 * 24 * 60 * 60, sid);
  const secure = process.env.NODE_ENV === "production";

  // The session is the event worth recording. Doing it here — rather than
  // waiting for a client to POST /api/login-log afterwards — is what makes the
  // device history and the new-device alert exist for every sign-in path,
  // including the native app, whose only login-log caller used to be a Vercel
  // route that Cloudflare Pages serves as a 404.
  void recordLogin(c, uid, email).catch((err) => {
    console.warn("[auth] login log failed:", err instanceof Error ? err.message : err);
  });

  setCookie(c, "access_token", accessToken, {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: "/",
    maxAge: 15 * 60,
  });
  setCookie(c, "refresh_token", refreshToken, {
    httpOnly: true,
    secure,
    sameSite: "Lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });

  let picture: string | undefined;
  try {
    const photos = JSON.parse(profile.photos || "[]");
    if (Array.isArray(photos) && photos.length > 0) picture = photos[0];
  } catch {
    /* ignore malformed photo JSON */
  }

  const user = {
    uid,
    email,
    name: profile.full_name || "New User",
    picture,
    provider,
    emailVerified: true,
    // Clients read this from `user` (the same shape `/api/auth/me` and the
    // native Google route return). It used to sit only at the top level, so a
    // fresh sign-in lost the fact that the account has a password and the
    // settings screen offered "set password" instead of "change password".
    hasPassword: Boolean(profile.password_hash),
    createdAt: profile.created_at || nowIso(),
  };

  return c.json(
    { ok: true, user, accessToken, refreshToken, hasPassword: Boolean(profile.password_hash) },
    200,
    corsHeaders(origin)
  );
}

/** Verify a JWT bearer token or cookie for routes that require authentication. */
export const requireUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  // A route-level `requireUser` nested behind the global one must not
  // re-authenticate (or re-record usage for) an already-authenticated admin key.
  if (c.get("adminApiKey")) {
    await next();
    return;
  }

  // Admin console API keys (`mz_adm_...`) authenticate via Authorization bearer
  // or `X-API-Key` and take precedence over any session credential on the
  // request. The key's effective role is visible to every admin guard through
  // AsyncLocalStorage for the duration of the downstream chain.
  const adminKeyResult = await authenticateAdminApiKeyRequest(c);
  if (adminKeyResult instanceof Response) return adminKeyResult;
  if (adminKeyResult) {
    const { context } = adminKeyResult;
    c.set("user", { uid: context.ownerUid, email: context.ownerEmail, provider: "admin_api_key" });
    c.set("adminApiKey", context);
    try {
      await runWithAdminApiKey(context, async () => {
        await next();
      });
    } finally {
      await recordAdminApiKeyRequest(c, context);
    }
    return;
  }

  const token = sessionToken(c);
  const payload = token && token.length <= 8192 ? await verifyAccessToken(token) : null;
  if (payload) {
    const account = readSessionAccount(payload.uid, payload.sid);
    if (accountRestricted(account)) return suspendedAccount(c, 401);
    const pendingGate = await pendingDeletionGate(c, account, 403);
    if (pendingGate) return pendingGate;
    if (!accountAllowsSession(account, payload.ver, payload.sid)) return c.json({ error: "Unauthorized" }, 401);
    c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider, ver: payload.ver, sid: payload.sid });
    await next();
    return;
  }

  const refreshToken = getCookie(c, "refresh_token");
  const refreshed = refreshToken ? await verifyRefreshToken(refreshToken) : null;
  if (refreshed) {
    const account = readSessionAccount(refreshed.uid, refreshed.sid);
    if (accountRestricted(account)) return suspendedAccount(c, 401);
    const pendingGate = await pendingDeletionGate(c, account, 403);
    if (pendingGate) return pendingGate;
    if (accountAllowsSession(account, refreshed.ver, refreshed.sid)) {
      const sid = refreshed.sid ? await createOrTouchSession(c, account.uid, refreshed.sid) : undefined;
      const newAccessToken = createAccessToken({ uid: account.uid, email: account.email, ver: refreshed.ver, sid });
      setCookie(c, "access_token", newAccessToken, {
        httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "Lax", path: "/", maxAge: 15 * 60,
      });
      c.set("user", { uid: account.uid, email: account.email, provider: "email", ver: refreshed.ver, sid });
      await next();
      return;
    }
  }

  return c.json({ error: "Unauthorized" }, 401);
};

export const optionalUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const token = sessionToken(c);
  const payload = token && token.length <= 8192 ? await verifyAccessToken(token) : null;
  if (payload && accountAllowsSession(readSessionAccount(payload.uid, payload.sid), payload.ver, payload.sid)) {
    c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider, ver: payload.ver, sid: payload.sid });
  }
  await next();
};

export const cookieAuth: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const token = getCookie(c, "access_token");
  const payload = token ? await verifyAccessToken(token) : null;
  if (payload && accountAllowsSession(readSessionAccount(payload.uid, payload.sid), payload.ver, payload.sid)) {
    c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider, ver: payload.ver, sid: payload.sid });
  }
  await next();
};

// ---------------------------------------------------------------------------
// Route Handlers
// ---------------------------------------------------------------------------

export async function handleEmailSend(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { email?: string; reset?: unknown; signup?: unknown };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const isReset = body.reset === true;
  const isSignup = body.signup === true;

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: "Invalid email" }, 400, corsHeaders(origin));
  }

  const db = getDB();

  // Charge the source-IP budget (middleware) and per-mailbox cooldown/caps before
  // any account lookup so attackers cannot enumerate accounts via rate limits or
  // flood a single inbox (for example, a public support/Play Store address).
  // All limits fail closed if SQLite cannot enforce them.
  const cooldown = await checkRateLimit(db, `otp-cooldown:${email}`, 1, 60_000, true);
  if (!cooldown.allowed) {
    return c.json(
      { error: "Please wait a minute before requesting another verification code." },
      429,
      { ...corsHeaders(origin), ...retryAfterHeader(cooldown.resetAt) },
    );
  }

  if (isReset) {
    const [resetHour, resetDay] = await Promise.all([
      checkRateLimit(db, `otp-reset-hour:${email}`, 3, 60 * 60_000, true),
      checkRateLimit(db, `otp-reset-day:${email}`, 5, 24 * 60 * 60_000, true),
    ]);
    if (!resetHour.allowed || !resetDay.allowed) {
      const resetAt = Math.max(resetHour.resetAt, resetDay.resetAt);
      return c.json(
        { error: "Too many password reset codes requested. Please try again later." },
        429,
        { ...corsHeaders(origin), ...retryAfterHeader(resetAt) },
      );
    }

    const target = await db
      .prepare("SELECT uid, moderation_status FROM profiles WHERE lower(email) = ?")
      .bind(email)
      .first<{ uid: string; moderation_status: string | null }>();
    if (!target || target.moderation_status === "banned") {
      // Never send password-reset emails for missing or banned accounts, never
      // store a dangling reset OTP, and never burn the global email budget.
      // Return the identical 200 payload to prevent account enumeration.
      console.warn(`[auth-otp] Suppressed reset OTP (${target ? "banned" : "no-account"})`);
      return c.json({ ok: true, delivered: "email", purpose: "reset" }, 200, corsHeaders(origin));
    }
  } else {
    const [emailLimit, emailDailyLimit] = await Promise.all([
      checkRateLimit(db, `otp-send:${email}`, 3, 15 * 60_000, true),
      checkRateLimit(db, `otp-send-day:${email}`, 10, 24 * 60 * 60_000, true),
    ]);
    if (!emailLimit.allowed || !emailDailyLimit.allowed) {
      const resetAt = Math.max(emailLimit.resetAt, emailDailyLimit.resetAt);
      return c.json(
        { error: "Too many verification codes requested. Please try again later." },
        429,
        { ...corsHeaders(origin), ...retryAfterHeader(resetAt) },
      );
    }
  }

  // A create-account attempt for an existing email must not be allowed to
  // overwrite that account's password. Send them to sign-in (or reset) instead.
  if (isSignup && !isReset) {
    const existing = await db
      .prepare("SELECT uid FROM profiles WHERE lower(email) = ?")
      .bind(email)
      .first<{ uid: string }>();
    if (existing) {
      return c.json(
        { error: "An account with this email already exists. Please sign in instead." },
        409,
        corsHeaders(origin)
      );
    }
  }

  // A fixed global budget caps provider spend even when an attacker rotates
  // mailbox addresses and source IPs. Charged only after account checks so
  // non-existent reset targets cannot drain delivery capacity for real users.
  const [hourlyBudget, dailyBudget] = await Promise.all([
    checkRateLimit(db, "auth-otp-global-hour", configuredPositiveLimit("AUTH_OTP_GLOBAL_PER_HOUR", 120), 60 * 60_000, true),
    checkRateLimit(db, "auth-otp-global-day", configuredPositiveLimit("AUTH_OTP_GLOBAL_PER_DAY", 500), 24 * 60 * 60_000, true),
  ]);
  if (!hourlyBudget.allowed || !dailyBudget.allowed) {
    const resetAt = Math.max(hourlyBudget.resetAt, dailyBudget.resetAt);
    return c.json(
      { error: "Verification email limit reached. Please try again later." },
      429,
      { ...corsHeaders(origin), ...retryAfterHeader(resetAt) },
    );
  }

  // `crypto.randomInt`, not `Math.random`: the code is a 10-minute login
  // credential and Math.random is a predictable PRNG.
  const code = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const codeHash = hashCode(code);

  await db
    .prepare(
      `INSERT INTO otps (email, code_hash, expires_at, attempts, purpose)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(email) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         purpose = excluded.purpose`
    )
    .bind(email, codeHash, expiresAt, isReset ? "reset" : "login")
    .run();

  const cleanupInsertedOtp = () =>
    db.prepare("DELETE FROM otps WHERE email = ? AND code_hash = ?").bind(email, codeHash).run().catch(() => {});

  const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
  const OTP_FROM_EMAIL = process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>";

  if (RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: OTP_FROM_EMAIL,
          to: [email],
          subject: isReset ? "Reset your Meetzo password" : "Your Meetzo verification code",
          html: renderMeetzoEmailHtml({
            title: isReset ? "Reset your Meetzo password" : "Your Meetzo verification code",
            subtitle: isReset ? "Use this code to choose a new password. It expires in 10 minutes." : "Use this code to sign in to Meetzo. It expires in 10 minutes.",
            bodyHtml: `<div style="font-size:32px;font-weight:800;letter-spacing:8px;background:#fff1f2;color:#9f1239;border:1px solid #fecdd3;border-radius:14px;padding:18px;text-align:center">${code}</div><p style="color:#64748b;font-size:13px;margin-top:16px">If you didn't request this, you can safely ignore this email.</p>`,
            footerNote: "Meetzo Account Verification · Never share this 6-digit code.",
          }),
        }),
      });

      if (!res.ok) {
        await cleanupInsertedOtp();
        const detail = await res.text().catch(() => "");
        console.error(`Resend send failed (HTTP ${res.status}): ${detail.slice(0, 500)}`);
        return c.json(
          { error: "Could not send the verification email. Please try again shortly." },
          502,
          corsHeaders(origin)
        );
      }
    } catch (err) {
      await cleanupInsertedOtp();
      console.error("Resend send error:", err);
      return c.json(
        { error: "Could not send the verification email. Please try again shortly." },
        502,
        corsHeaders(origin)
      );
    }
  } else if (process.env.OTP_DEV_LOG === "true" || process.env.NODE_ENV !== "production") {
    // Explicit opt-in for private/self-hosted setups: the code is written to
    // the server log instead of being emailed. Never enable this on a public
    // instance — it lets anyone with log access sign in as any user.
    console.log(`[DEV OTP] Code for ${email}: ${code}`);
  } else {
    await cleanupInsertedOtp();
    console.error("RESEND_API_KEY is not configured — refusing to pretend an OTP email was sent.");
    return c.json(
      { error: "Email delivery is not configured. Please contact support." },
      503,
      corsHeaders(origin)
    );
  }

  return c.json({ ok: true, delivered: "email", purpose: isReset ? "reset" : "login" }, 200, corsHeaders(origin));
}

export async function handleEmailVerify(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
    fullName?: string;
    password?: string;
  };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
    return c.json({ error: "Invalid email or verification code" }, 400, corsHeaders(origin));
  }

  // Validate before consuming the code so a weak password does not waste it.
  if (password) {
    const passwordError = validatePasswordStrength(password);
    if (passwordError) {
      return c.json({ error: passwordError }, 400, corsHeaders(origin));
    }
  }

  const db = getDB();
  const verificationLimit = await checkRateLimit(db, `otp-verify:${email}`, 10, 15 * 60_000, true);
  if (!verificationLimit.allowed) {
    return c.json(
      { error: "Too many verification attempts. Request a new code later." },
      429,
      { ...corsHeaders(origin), ...retryAfterHeader(verificationLimit.resetAt) },
    );
  }
  const otpCheck = await consumeOtp(db, email, code, "login");
  if (!otpCheck.ok) {
    return c.json({ error: otpCheck.error }, (otpCheck.status || 400) as 400 | 429, corsHeaders(origin));
  }

  const now = nowIso();
  const passwordHash = password ? await hashPassword(password) : null;

  let profile = await db
    .prepare("SELECT * FROM profiles WHERE lower(email) = ?")
    .bind(email)
    .first<Record<string, any>>();

  const requestedName = (typeof body.fullName === "string" ? body.fullName : "").trim().slice(0, 80);

  if (!profile) {
    if (!(await registrationsOpen())) {
      return c.json({ error: "New sign-ups are paused right now. Please try again later." }, 403, corsHeaders(origin));
    }
    const uid = crypto.randomUUID();
    const fullName = requestedName || null;
    let isNewUser = false;
    if (passwordHash) {
      const ins = await db
        .prepare(
          `INSERT INTO profiles (uid, email, full_name, created_at, updated_at, verified, password_hash, password_updated_at,
                                 likes_remaining, daily_likes_reset, super_likes_remaining, ${PROFILE_UNSET_CHOICE_COLUMNS})
           SELECT ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, ?, ?, ${PROFILE_UNSET_CHOICE_VALUES}
           WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE lower(email) = ?)`
        )
        .bind(uid, email, fullName, now, now, passwordHash, now, FREE_DAILY_LIKES, now, FREE_WEEKLY_SUPER_LIKES, email)
        .run();
      isNewUser = Number(ins.meta?.changes ?? 0) === 1;
    } else {
      const ins = await db
        .prepare(
          `INSERT INTO profiles (uid, email, full_name, created_at, updated_at, verified,
                                 likes_remaining, daily_likes_reset, super_likes_remaining, ${PROFILE_UNSET_CHOICE_COLUMNS})
           SELECT ?, ?, ?, ?, ?, 'unverified', ?, ?, ?, ${PROFILE_UNSET_CHOICE_VALUES}
           WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE lower(email) = ?)`
        )
        .bind(uid, email, fullName, now, now, FREE_DAILY_LIKES, now, FREE_WEEKLY_SUPER_LIKES, email)
        .run();
      isNewUser = Number(ins.meta?.changes ?? 0) === 1;
    }
    profile = await db
      .prepare("SELECT * FROM profiles WHERE lower(email) = ?")
      .bind(email)
      .first<Record<string, any>>();
    void isNewUser;
  } else if (passwordHash) {
    // Signing in with an OTP is also a trusted recovery channel: a user who
    // controls the mailbox may set or replace their password here.
    await db
      .prepare("UPDATE profiles SET password_hash = ?, password_updated_at = ?, updated_at = ? WHERE uid = ?")
      .bind(passwordHash, now, now, profile.uid)
      .run();
    profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(profile.uid).first<Record<string, any>>();
  }

  if (
    profile &&
    requestedName &&
    requestedName !== profile.full_name &&
    (!profile.full_name || profile.full_name === "New User")
  ) {
    // Keep the name collected at sign-up instead of discarding it because the
    // row already existed (created earlier by the mobile app or by Google).
    await db
      .prepare("UPDATE profiles SET full_name = ?, updated_at = ? WHERE uid = ?")
      .bind(requestedName, now, profile.uid)
      .run();
    profile = { ...profile, full_name: requestedName, updated_at: now };
  }

  if (!profile) {
    return c.json({ error: "Could not load your account" }, 500, corsHeaders(origin));
  }

  return issueSession(c, profile);
}

// ---------------------------------------------------------------------------
// Email + password sign-in
// ---------------------------------------------------------------------------

export async function handlePasswordLogin(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    identifier?: string;
    password?: string;
  };
  const rawIdentifier = typeof body.identifier === "string"
    ? body.identifier
    : typeof body.email === "string" ? body.email : "";
  const identifier = rawIdentifier.trim();
  const password = typeof body.password === "string" ? body.password : "";

  if (!identifier || !password || identifier.length > 254 || password.length > 128) {
    return c.json({ error: "Email and password are required." }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const normalized = identifier.toLowerCase();
  const rate = await checkRateLimit(db, `pwd-login:${normalized}`, 10, 15 * 60_000, true);
  if (!rate.allowed) {
    return c.json({ error: "Too many attempts. Try again later." }, 429, corsHeaders(origin));
  }

  const byEmail = normalized.includes("@");
  const profile = byEmail
    ? await db.prepare("SELECT * FROM profiles WHERE lower(email) = ?").bind(normalized).first<Record<string, any>>()
    : await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(identifier).first<Record<string, any>>();

  // Same generic message and comparable timing for unknown accounts and
  // accounts that only use Google/OTP, to avoid account enumeration.
  if (!profile?.password_hash) {
    await burnPasswordCheck(password);
    return c.json({ error: "Invalid email or password." }, 401, corsHeaders(origin));
  }

  const valid = await verifyPassword(password, profile.password_hash);
  if (!valid) {
    return c.json({ error: "Invalid email or password." }, 401, corsHeaders(origin));
  }

  if (await isTwoFactorEnabled(String(profile.uid))) {
    const challenge = await createTwoFactorChallenge(String(profile.uid), Number(profile.token_version ?? 0));
    return c.json(
      {
        twoFactorRequired: true,
        challenge: challenge.id,
        expiresInSeconds: challenge.expiresInSeconds,
      },
      200,
      corsHeaders(origin)
    );
  }

  return issueSession(c, profile, Number(profile.token_version ?? 0));
}

/** Completes password login when TOTP two-factor authentication is enabled. */
export async function handleTwoFactorLogin(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as {
    challenge?: unknown;
    code?: unknown;
  };
  const challengeId = typeof body.challenge === "string" ? body.challenge.trim() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";

  if (!challengeId || challengeId.length > 128 || !code || code.length > 64) {
    return c.json({ error: "Verification code and challenge are required." }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const pending = await peekTwoFactorChallenge(challengeId);
  if (!pending || pending.purpose !== "password_login") {
    return c.json({ error: "Two-factor challenge expired. Sign in again." }, 401, corsHeaders(origin));
  }

  const rate = await checkRateLimit(db, `2fa-login:${pending.uid}`, 20, 15 * 60_000, true);
  if (!rate.allowed) {
    return c.json({ error: "Too many attempts. Try again later." }, 429, corsHeaders(origin));
  }

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(pending.uid).first<Record<string, any>>();
  if (!profile || Number(profile.token_version ?? 0) !== pending.tokenVer) {
    return c.json({ error: "Two-factor challenge expired. Sign in again." }, 401, corsHeaders(origin));
  }

  const verification = await verifySecondFactor(pending.uid, code);
  if (isSecondFactorFailure(verification)) {
    await recordSecurityEvent(pending.uid, "two_factor_failed", requestMetaOf(c), { context: "password_login" });
    return c.json(
      {
        error: verification.error,
        ...(verification.lockedUntil ? { lockedUntil: verification.lockedUntil } : {}),
      },
      verification.status as 400 | 401 | 409 | 429,
      corsHeaders(origin)
    );
  }

  const consumed = await consumeTwoFactorChallenge(pending.id);
  if (!consumed) {
    return c.json({ error: "Two-factor challenge expired. Sign in again." }, 401, corsHeaders(origin));
  }

  await recordSecurityEvent(pending.uid, "two_factor_login", requestMetaOf(c), { via: verification.via });
  return issueSession(c, profile, pending.tokenVer);
}

// ---------------------------------------------------------------------------
// Forgot password: email OTP + new password
// ---------------------------------------------------------------------------

export async function handlePasswordReset(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
    password?: string;
  };
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) {
    return c.json({ error: "Invalid email or verification code" }, 400, corsHeaders(origin));
  }
  const passwordError = validatePasswordStrength(password);
  if (passwordError) {
    return c.json({ error: passwordError }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const rate = await checkRateLimit(db, `pwd-reset:${email}`, 10, 60 * 60_000, true);
  if (!rate.allowed) {
    return c.json({ error: "Too many attempts. Try again later." }, 429, corsHeaders(origin));
  }

  const otpCheck = await consumeOtp(db, email, code, "reset");
  if (!otpCheck.ok) {
    return c.json({ error: otpCheck.error }, (otpCheck.status || 400) as 400 | 429, corsHeaders(origin));
  }

  const existing = await db
    .prepare("SELECT * FROM profiles WHERE lower(email) = ?")
    .bind(email)
    .first<Record<string, any>>();
  if (!existing) {
    return c.json({ error: "No account found for this email." }, 404, corsHeaders(origin));
  }
  if (existing.moderation_status === "banned") {
    return c.json({ error: "This account has been suspended. Please contact support." }, 403, corsHeaders(origin));
  }

  const now = nowIso();
  const passwordHash = await hashPassword(password);
  await db
    .prepare(
      `UPDATE profiles
          SET password_hash = ?, password_updated_at = ?, updated_at = ?,
              token_version = COALESCE(token_version, 0) + 1
        WHERE uid = ?`
    )
    .bind(passwordHash, now, now, existing.uid)
    .run();

  await db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE uid = ? AND revoked_at IS NULL").bind(now, existing.uid).run().catch(() => {});

  // Every other device of this account is now holding a dead token pair; drop
  // its live chat socket too, or it keeps streaming until it reconnects.
  revokeLiveSessions([existing.uid]);

  const profile = await db
    .prepare("SELECT * FROM profiles WHERE uid = ?")
    .bind(existing.uid)
    .first<Record<string, any>>();
  return issueSession(c, profile || existing);
}

/** Changes the password of the signed-in user (settings → change password). */
export async function handlePasswordChange(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) {
    return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    currentPassword?: string;
    newPassword?: string;
  };
  const current = typeof body.currentPassword === "string" ? body.currentPassword : "";
  const next = typeof body.newPassword === "string" ? body.newPassword : "";

  const passwordError = validatePasswordStrength(next);
  if (passwordError) {
    return c.json({ error: passwordError }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const rate = await checkRateLimit(db, `pwd-change:${user.uid}`, 10, 60 * 60_000, true);
  if (!rate.allowed) {
    return c.json({ error: "Too many attempts. Try again later." }, 429, corsHeaders(origin));
  }

  const profile = await db
    .prepare("SELECT * FROM profiles WHERE uid = ?")
    .bind(user.uid)
    .first<Record<string, any>>();
  if (!profile) {
    return c.json({ error: "Account not found" }, 404, corsHeaders(origin));
  }

  // Accounts created with Google or OTP-only have no password yet; they may
  // set one from settings. Accounts with a password must prove possession.
  if (profile.password_hash) {
    if (!current) {
      return c.json({ error: "Enter your current password." }, 400, corsHeaders(origin));
    }
    const valid = await verifyPassword(current, profile.password_hash);
    if (!valid) {
      return c.json({ error: "Current password is incorrect.", code: "wrong_password" }, 401, corsHeaders(origin));
    }
  }

  const now = nowIso();
  const passwordHash = await hashPassword(next);
  // Changing the password is a recovery action: every token issued against the
  // old credential must stop working. The current device gets a fresh pair in
  // this response (and in its cookies), so the person who made the change
  // stays signed in while every other session is revoked.
  const nextVer = Number(profile.token_version ?? 0) + 1;
  await db
    .prepare(
      `UPDATE profiles
          SET password_hash = ?, password_updated_at = ?, updated_at = ?, token_version = ?
        WHERE uid = ?`
    )
    .bind(passwordHash, now, now, nextVer, user.uid)
    .run();

  await db.prepare("UPDATE user_sessions SET revoked_at = ? WHERE uid = ? AND revoked_at IS NULL").bind(now, user.uid).run().catch(() => {});
  await recordSecurityEvent(user.uid, "password_changed", requestMetaOf(c));

  // Same reason as the reset path: a socket authorized before this change is
  // still open on devices whose tokens just died. The device making the change
  // reconnects immediately with the pair returned below.
  revokeLiveSessions([user.uid]);

  const sid = await createOrTouchSession(c, user.uid);
  const accessToken = createAccessToken({ uid: user.uid, email: user.email, ver: nextVer, sid });
  const refreshToken = createRefreshToken(user.uid, nextVer, 30 * 24 * 60 * 60, sid);
  setCookie(c, "access_token", accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 15 * 60,
  });
  setCookie(c, "refresh_token", refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });

  return c.json({ ok: true, accessToken, refreshToken }, 200, corsHeaders(origin));
}

export async function handleAuthMe(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  let user = c.get("user");

  if (!user) {
    const token = sessionToken(c);
    const payload = token && token.length <= 8192 ? await verifyAccessToken(token) : null;
    if (payload) {
      const account = readSessionAccount(payload.uid, payload.sid);
      if (accountRestricted(account)) return suspendedAccount(c, 401);
      if (accountAllowsSession(account, payload.ver, payload.sid)) {
        user = { uid: payload.uid, email: payload.email, provider: payload.provider, ver: payload.ver, sid: payload.sid };
      }
    }
  }

  if (!user) {
    const refreshToken = getCookie(c, "refresh_token");
    const refreshed = refreshToken ? await verifyRefreshToken(refreshToken) : null;
    if (refreshed) {
      const account = readSessionAccount(refreshed.uid, refreshed.sid);
      if (accountRestricted(account)) return suspendedAccount(c, 401);
      if (accountAllowsSession(account, refreshed.ver, refreshed.sid)) {
        const sid = refreshed.sid ? await createOrTouchSession(c, account.uid, refreshed.sid) : undefined;
        user = { uid: account.uid, email: account.email, provider: "email", ver: refreshed.ver, sid };
        const newAccess = createAccessToken({ uid: account.uid, email: account.email, ver: refreshed.ver, sid });
        setCookie(c, "access_token", newAccess, {
          httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "Lax", path: "/", maxAge: 15 * 60,
        });
      }
    }
  }

  if (!user) {
    return c.json({ user: null }, 401, corsHeaders(origin));
  }

  if (accountRestricted(readSessionAccount(user.uid, user.sid))) return suspendedAccount(c, 401);
  const meAccount = readSessionAccount(user.uid, user.sid);
  const mePendingGate = await pendingDeletionGate(c, meAccount, 403);
  if (mePendingGate) return mePendingGate;
  const db = getDB();
  const profile = await db.prepare("SELECT uid, email, full_name, photos, created_at, password_hash, token_version FROM profiles WHERE uid = ?").bind(user.uid).first<Record<string, any>>();

  // The account behind this session no longer exists (deleted, or deleted and
  // re-created under a different uid). Answering 200 here kept the apps signed
  // in as a phantom user until the access token expired; 401 makes them drop the
  // session and show the sign-in screen immediately.
  if (!profile) {
    deleteCookie(c, "access_token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    return c.json({ user: null, reason: "account_not_found" }, 401, corsHeaders(origin));
  }

  // Kept as a second line of defence: optionalUser already enforces the token
  // version, but /api/auth/me answers `user: null` + clears cookies rather than
  // relying solely on the middleware never setting a stale user.
  if (
    typeof user.ver === "number" &&
    Number(profile.token_version ?? 0) !== user.ver
  ) {
    deleteCookie(c, "access_token", { path: "/" });
    deleteCookie(c, "refresh_token", { path: "/" });
    return c.json({ user: null, reason: "session_revoked" }, 401, corsHeaders(origin));
  }

  let picture: string | undefined;
  if (profile?.photos) {
    try {
      const photos = JSON.parse(profile.photos);
      if (Array.isArray(photos) && photos.length > 0) picture = photos[0];
    } catch { /* ignored */ }
  }

  return c.json(
    {
      user: {
        uid: user.uid,
        email: user.email || profile?.email || "",
        name: profile?.full_name || "",
        picture,
        emailVerified: true,
        provider: user.provider || "email",
        hasPassword: Boolean(profile?.password_hash),
        createdAt: profile?.created_at || nowIso(),
      },
    },
    200,
    corsHeaders(origin)
  );
}

export async function handleAuthToken(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const token = sessionToken(c);
  const payload = token && token.length <= 8192 ? await verifyAccessToken(token) : null;
  let accessToken: string | null = null;
  if (payload) {
    const account = readSessionAccount(payload.uid, payload.sid);
    if (accountRestricted(account)) return suspendedAccount(c, 401);
    const pendingGate = await pendingDeletionGate(c, account, 403);
    if (pendingGate) return pendingGate;
    if (accountAllowsSession(account, payload.ver, payload.sid)) accessToken = token;
  }

  if (!accessToken) {
    // Native clients cannot rely on the httpOnly refresh cookie, so they send
    // the refresh token in the body (POST) or `x-refresh-token` header.
    let bodyRefreshToken = "";
    if (c.req.method === "POST") {
      const body = await c.req.json().catch(() => ({})) as { refreshToken?: unknown };
      if (typeof body.refreshToken === "string") bodyRefreshToken = body.refreshToken;
    }
    const refreshToken = c.req.header("x-refresh-token")
      || bodyRefreshToken
      || getCookie(c, "refresh_token");

    if (refreshToken) {
      const refreshed = await verifyRefreshToken(refreshToken);
      if (refreshed) {
        const db = getDB();
        const profile = readSessionAccount(refreshed.uid, refreshed.sid);
        if (accountRestricted(profile)) return suspendedAccount(c, 401);
        const pendingGate = await pendingDeletionGate(c, profile, 403);
        if (pendingGate) return pendingGate;
        if (accountAllowsSession(profile, refreshed.ver, refreshed.sid)) {
          const accountRate = await checkRateLimit(db, `auth-refresh-account:${profile.uid}`, 120, 60_000, true);
          if (!accountRate.allowed) {
            return c.json(
              { error: "Too many session refreshes. Please retry shortly." },
              429,
              { ...corsHeaders(origin), ...retryAfterHeader(accountRate.resetAt) },
            );
          }
          const sid = refreshed.sid ? await createOrTouchSession(c, profile.uid, refreshed.sid) : undefined;
          const newAccessToken = createAccessToken({ uid: profile.uid, email: profile.email, ver: refreshed.ver, ...(sid ? { sid } : {}) });
          const newRefreshToken = createRefreshToken(profile.uid, refreshed.ver, 30 * 24 * 60 * 60, sid);
          setCookie(c, "access_token", newAccessToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "Lax",
            path: "/",
            maxAge: 15 * 60,
          });
          setCookie(c, "refresh_token", newRefreshToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "Lax",
            path: "/",
            maxAge: 30 * 24 * 60 * 60,
          });
          return c.json({ accessToken: newAccessToken, refreshToken: newRefreshToken }, 200, corsHeaders(origin));
        }
      }
      return c.json({ accessToken: null }, 401, corsHeaders(origin));
    }
  }

  if (!accessToken) {
    return c.json({ accessToken: null }, 401, corsHeaders(origin));
  }

  return c.json({ accessToken }, 200, corsHeaders(origin));
}

export async function handleAuthSignout(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const authHeader = c.req.header("authorization") || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length).trim()
    : (getCookie(c, "access_token") || "");

  const access = token ? await verifyAccessToken(token) : null;
  const refreshToken = c.req.header("x-refresh-token") || getCookie(c, "refresh_token");
  // An expired access token is normal on logout. The valid refresh token
  // identifies the same device session so that it can still be revoked.
  const session = access?.sid ? access : refreshToken ? await verifyRefreshToken(refreshToken) : null;
  if (session?.sid) {
    try {
      const revoked = await getDB()
        .prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND uid = ? AND revoked_at IS NULL")
        .bind(nowIso(), session.sid, session.uid)
        .run();
      if (Number(revoked?.meta?.changes ?? 0) > 0) {
        await recordAccountActivity(session.uid, "logout").catch(() => {});
      }
    } catch {
      // Do not claim successful revocation; keep the cookies for a retry.
      return c.json({ error: "Could not revoke the session. Please retry." }, 503, corsHeaders(origin));
    }
  }
  deleteCookie(c, "access_token", { path: "/" });
  deleteCookie(c, "refresh_token", { path: "/" });
  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleGoogle(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    // Redirecting to Google with an empty client_id shows a confusing Google
    // error page; report the real deployment problem instead.
    return c.json({ error: "Google sign-in is not configured." }, 503, corsHeaders(origin));
  }

  const state = crypto.randomBytes(16).toString("hex");
  const nativeHandoff = c.req.query("native") === "1";
  const codeChallenge = c.req.query("code_challenge") || "";
  if (nativeHandoff && !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) {
    return c.json({ error: "Google sign-in could not be started. Please try again." }, 400, corsHeaders(origin));
  }

  // Keep the state in an httpOnly cookie so the callback can prove the flow
  // started on this domain (OAuth login CSRF protection).
  setCookie(c, "oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 10 * 60,
  });
  if (nativeHandoff) {
    setCookie(c, "oauth_native", "1", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 10 * 60,
    });
    setCookie(c, "oauth_pkce", codeChallenge, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 10 * 60,
    });
  } else {
    deleteCookie(c, "oauth_native", { path: "/" });
    deleteCookie(c, "oauth_pkce", { path: "/" });
  }

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  });

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

  // The web client navigates the whole window here, so return a real redirect
  // instead of JSON (which would render as a blank page).
  const accept = c.req.header("accept") || "";
  if (accept.includes("application/json")) {
    return c.json({ url }, 200, corsHeaders(origin));
  }
  return c.redirect(url);
}

export async function handleGoogleNative(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { idToken?: unknown; fullName?: unknown };
  const idToken = typeof body.idToken === "string" ? body.idToken : "";

  if (!idToken) {
    return c.json({ error: "Google credential required" }, 400, corsHeaders(origin));
  }

  let decoded;
  try {
    decoded = await verifyGoogleIssuedIdToken(idToken, { clientId: GOOGLE_CLIENT_ID, clientIds: GOOGLE_ADDITIONAL_CLIENT_IDS });
  } catch {
    return c.json({ error: "Invalid Google credential" }, 401, corsHeaders(origin));
  }
  const email = (decoded.email || "").trim().toLowerCase();
  if (!email || decoded.email_verified === false) {
    return c.json({ error: "Google account email is not verified" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const accountRate = await checkRateLimit(db, `google-native-account:${email}`, 10, 15 * 60_000, true);
  if (!accountRate.allowed) {
    return c.json(
      { error: "Too many sign-in attempts for this account. Please wait and try again." },
      429,
      { ...corsHeaders(origin), ...retryAfterHeader(accountRate.resetAt) },
    );
  }
  const now = nowIso();
  let profile = await db.prepare("SELECT * FROM profiles WHERE lower(email) = ?").bind(email).first<Record<string, any>>();

  if (!profile) {
    if (!(await registrationsOpen())) {
      return c.json({ error: "New sign-ups are paused right now. Please try again later." }, 403, corsHeaders(origin));
    }
    // A Google ID token identifies the account with `sub`; `uid` only exists on
    // Firebase-minted tokens. Reading just `uid` made every native sign-up fall
    // through to a fresh random uuid.
    const uid = decoded.uid || decoded.sub || crypto.randomUUID();
    // A Google token carries a display name and an avatar, and both used to be
    // copied straight into the new profile. The result: someone signing up
    // with a Gmail account "had" a name they never typed and a profile photo
    // that was really their Google picture, and onboarding presented them as
    // already answered. Only a name the client explicitly submitted (typed in
    // the sign-up form) is stored; photos always start empty and the member
    // adds them in the photo step.
    const name = (typeof body.fullName === "string" ? body.fullName : "").trim().slice(0, 80) || null;
    const photos = "[]";
    const ins = await db.prepare(
      `INSERT INTO profiles (uid, email, full_name, photos, provider, created_at, updated_at, verified,
                             likes_remaining, daily_likes_reset, super_likes_remaining, ${PROFILE_UNSET_CHOICE_COLUMNS})
       SELECT ?, ?, ?, ?, 'google', ?, ?, 'unverified', ?, ?, ?, ${PROFILE_UNSET_CHOICE_VALUES}
       WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE lower(email) = ?)`
    ).bind(uid, email, name, photos, now, now, FREE_DAILY_LIKES, now, FREE_WEEKLY_SUPER_LIKES, email).run();
    profile = await db.prepare("SELECT * FROM profiles WHERE lower(email) = ?").bind(email).first<Record<string, any>>();
    void ins;
  } else if (profile.provider !== "google") {
    // Link the existing email account to Google without changing its uid.
    await db.prepare("UPDATE profiles SET provider = 'google', updated_at = ? WHERE uid = ?").bind(now, profile.uid).run();
    profile.provider = "google";
  }

  if (!profile) {
    return c.json({ error: "Could not create account" }, 500, corsHeaders(origin));
  }

  const googleAccount = readSessionAccount(String(profile.uid));
  if (accountRestricted(googleAccount)) return suspendedAccount(c, 403);
  const pendingGate = await pendingDeletionGate(c, googleAccount, 403);
  if (pendingGate) return pendingGate;
  if (!googleAccount) return c.json({ error: "Account no longer exists" }, 401, corsHeaders(origin));
  const googleVer = Number(googleAccount.token_version ?? 0);
  const sid = await createOrTouchSession(c, String(profile.uid));
  const accessToken = createAccessToken({ uid: profile.uid, email, provider: "google", ver: googleVer, sid });
  const refreshToken = createRefreshToken(profile.uid, googleVer, 30 * 24 * 60 * 60, sid);

  void recordLogin(c, String(profile.uid), email).catch(() => {});

  let picture: string | undefined;
  try {
    const photos = profile.photos ? JSON.parse(profile.photos) : [];
    if (Array.isArray(photos) && photos[0]) picture = photos[0];
  } catch { /* ignore malformed photo json */ }

  const user = {
    uid: profile.uid,
    email,
    name: profile.full_name || "Meetzo User",
    picture,
    emailVerified: true,
    provider: "google",
    hasPassword: Boolean(profile.password_hash),
    createdAt: profile.created_at || now,
  };

  return c.json({ ok: true, user, accessToken, refreshToken }, 200, corsHeaders(origin));
}

/** Exchanges a short-lived, one-use browser OAuth handoff for the app session. */
export async function handleGoogleNativeExchange(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();
  const rate = await checkRateLimit(db, `google-handoff-ip:${clientIpOf(c)}`, 30, 60_000, true);
  if (!rate.allowed) {
    return c.json({ error: "Too many sign-in attempts. Please wait and try again." }, 429, corsHeaders(origin));
  }

  const body = (await c.req.json().catch(() => ({}))) as { code?: unknown; codeVerifier?: unknown };
  const code = typeof body.code === "string" ? body.code : "";
  const codeVerifier = typeof body.codeVerifier === "string" ? body.codeVerifier : "";
  if (!/^[A-Za-z0-9_-]{40,50}$/.test(code)) {
    return c.json({ error: "Google sign-in link is invalid or expired. Please try again." }, 400, corsHeaders(origin));
  }
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier)) {
    return c.json({ error: "Google sign-in could not be verified. Please try again." }, 400, corsHeaders(origin));
  }

  const now = Date.now();
  const codeHash = hashGoogleHandoffCode(code);
  const proof = await db.prepare(
    "SELECT code_challenge FROM google_oauth_handoffs WHERE code_hash = ? AND expires_at > ? AND consumed_at IS NULL"
  ).bind(codeHash, now).first<{ code_challenge: string }>();
  if (!proof?.code_challenge || !safeEqual(googlePkceChallenge(codeVerifier), proof.code_challenge)) {
    return c.json({ error: "Google sign-in link is invalid or expired. Please try again." }, 400, corsHeaders(origin));
  }
  const handoff = await db.prepare(
    `UPDATE google_oauth_handoffs
     SET consumed_at = ?
     WHERE code_hash = ? AND code_challenge = ? AND expires_at > ? AND consumed_at IS NULL
     RETURNING uid`
  ).bind(now, codeHash, proof.code_challenge, now).first<{ uid: string }>();
  if (!handoff?.uid) {
    return c.json({ error: "Google sign-in link is invalid, expired, or already used. Please try again." }, 400, corsHeaders(origin));
  }

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(handoff.uid).first<Record<string, any>>();
  if (!profile || profile.provider !== "google") {
    return c.json({ error: "Google account could not be loaded. Please try again." }, 401, corsHeaders(origin));
  }

  const email = String(profile.email || "").trim().toLowerCase();
  if (!email) return c.json({ error: "Google account has no email address." }, 401, corsHeaders(origin));
  const googleAccount = readSessionAccount(handoff.uid);
  if (accountRestricted(googleAccount)) return suspendedAccount(c, 403);
  const pendingGate = await pendingDeletionGate(c, googleAccount, 403);
  if (pendingGate) return pendingGate;
  if (!googleAccount) return c.json({ error: "Account no longer exists" }, 401, corsHeaders(origin));
  const version = Number(googleAccount.token_version ?? 0);
  const sid = await createOrTouchSession(c, handoff.uid);
  const accessToken = createAccessToken({ uid: handoff.uid, email, provider: "google", ver: version, sid });
  const refreshToken = createRefreshToken(handoff.uid, version, 30 * 24 * 60 * 60, sid);
  void recordLogin(c, handoff.uid, email).catch(() => {});
  let picture: string | undefined;
  try {
    const photos = profile.photos ? JSON.parse(profile.photos) : [];
    if (Array.isArray(photos) && photos[0]) picture = photos[0];
  } catch { /* ignore malformed photo json */ }

  const user = {
    uid: handoff.uid,
    email,
    name: profile.full_name || "Meetzo User",
    picture,
    emailVerified: true,
    provider: "google",
    hasPassword: Boolean(profile.password_hash),
    createdAt: profile.created_at || nowIso(),
  };
  return c.json({ ok: true, user, accessToken, refreshToken }, 200, corsHeaders(origin));
}

const NATIVE_AUTH_SCHEME = "online.meetzo.app";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&": return "&amp;";
      case "<": return "&lt;";
      case ">": return "&gt;";
      case '"': return "&quot;";
      default: return "&#39;";
    }
  });
}

/**
 * Ends a native OAuth flow in the system browser.
 *
 * Chrome drops a 302 to a custom scheme (and often ignores a script-issued
 * navigation too), so the app never received `appUrlOpen` and the sign-in died
 * on Google's page. A real page keeps the automatic attempt but also gives the
 * person a link they can tap, which is a user gesture Chrome always honours.
 */
function nativeHandoffPage(target: string, heading: string, detail: string): Response {
  const href = escapeHtml(target);
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(heading)} · Meetzo</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  html, body { min-height: 100%; }
  body {
    margin: 0; min-height: 100vh;
    display: flex; align-items: center; justify-content: center;
    padding: 32px 24px;
    background: radial-gradient(circle at 50% 0%, #2a1747 0%, #0b0b12 62%);
    color: #f4f1ff;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  main { width: 100%; max-width: 400px; text-align: center; }
  .badge {
    width: 72px; height: 72px; margin: 0 auto 24px;
    display: flex; align-items: center; justify-content: center;
    border-radius: 22px;
    background: linear-gradient(135deg, #ff5f87 0%, #a855f7 100%);
    font-size: 34px; font-weight: 800; color: #fff;
    box-shadow: 0 16px 40px rgba(168, 85, 247, .35);
  }
  h1 { margin: 0 0 12px; font-size: 25px; line-height: 1.25; letter-spacing: -0.02em; }
  p { margin: 0 0 28px; font-size: 15px; line-height: 1.6; color: #b9b3cc; }
  .button {
    display: block; width: 100%; padding: 17px 24px;
    border-radius: 999px;
    background: linear-gradient(135deg, #ff5f87 0%, #a855f7 100%);
    color: #fff; font-size: 16px; font-weight: 700; text-decoration: none;
    box-shadow: 0 12px 30px rgba(255, 95, 135, .28);
  }
  .button:active { transform: scale(.985); }
  .hint { margin: 20px 0 0; font-size: 13px; line-height: 1.5; color: #7d7691; }
</style>
</head>
<body>
<main>
  <div class="badge" aria-hidden="true">M</div>
  <h1>${escapeHtml(heading)}</h1>
  <p>${escapeHtml(detail)}</p>
  <a class="button" id="open-app" href="${href}">Open Meetzo</a>
  <p class="hint" id="handoff-hint">If Meetzo doesn't open on its own, tap the button above.</p>
  <noscript><p class="hint">Tap the button above to return to Meetzo.</p></noscript>
</main>
<script>
  (function () {
    var link = document.getElementById("open-app");
    var target = link && link.getAttribute("href");
    var attempted = false;
    function openApp() {
      if (attempted || !target) return;
      attempted = true;
      window.location.replace(target);
    }
    // Best effort: Chrome may require a user gesture for a custom scheme, in
    // which case the button stays as the reliable way back into the app.
    window.setTimeout(openApp, 150);
    if (link) {
      link.addEventListener("click", function () {
        var hint = document.getElementById("handoff-hint");
        window.setTimeout(function () {
          if (hint) hint.textContent = "Still here? Make sure Meetzo is installed, then tap again.";
        }, 1200);
      });
    }
  })();
</script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      // Inline style/script are the whole page; nothing else may load.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

const NATIVE_FAILURE_DETAIL: Record<string, string> = {
  google_failed: "Google sign-in didn't complete. Return to Meetzo and try again.",
  google_state: "This sign-in link expired or was already used. Return to Meetzo and start again.",
  google_unverified: "Google hasn't verified the email on that account. Try a different Google account.",
  signups_paused: "New sign-ups are paused right now. Please try again later.",
};

export async function handleGoogleCallback(c: AppContext): Promise<Response> {
  const code = c.req.query("code");
  const state = c.req.query("state") || "";
  const expectedState = getCookie(c, "oauth_state") || "";
  const nativeHandoff = getCookie(c, "oauth_native") === "1";
  const codeChallenge = getCookie(c, "oauth_pkce") || "";

  deleteCookie(c, "oauth_state", { path: "/" });
  deleteCookie(c, "oauth_native", { path: "/" });
  deleteCookie(c, "oauth_pkce", { path: "/" });

  // This handler is reached by a top-level browser navigation, so a JSON body
  // is a dead end for the person: they see raw `{"error":…}` and have no way
  // back. Send every failure to the sign-in page with a code it can explain.
  const fail = (reason: string) => {
    if (nativeHandoff) {
      return nativeHandoffPage(
        `${NATIVE_AUTH_SCHEME}://auth/callback?error=${encodeURIComponent(reason)}`,
        "Google sign-in didn't finish",
        NATIVE_FAILURE_DETAIL[reason] || NATIVE_FAILURE_DETAIL.google_failed
      );
    }
    const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
    return c.redirect(`${site}/auth?error=${encodeURIComponent(reason)}`);
  };

  if (!code || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return fail("google_failed");
  }

  // Reject a callback that did not originate from a flow we started.
  if (!expectedState || !state || !safeEqual(state, expectedState)) {
    return fail("google_state");
  }

  try {
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      code,
      redirect_uri: GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: params.toString(),
    });

    if (!tokenRes.ok) {
      return fail("google_failed");
    }

    const tokenData = (await tokenRes.json()) as { access_token: string };
    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10_000),
    });

    if (!userRes.ok) {
      return fail("google_failed");
    }

    const googleUser = (await userRes.json()) as {
      id: string;
      email: string;
      name?: string;
      picture?: string;
      verified_email?: boolean;
    };

    // An unverified address on a Google identity must not unlock the Meetzo
    // account that already owns that address. The native token path already
    // rejects `email_verified === false`; the redirect callback did not, so a
    // Google profile carrying a victim's unverified email could sign in as
    // them. Fail closed only on an explicit false (older responses omit it).
    if (googleUser.verified_email === false) {
      return fail("google_unverified");
    }

    const db = getDB();
    // Emails are identifiers: compare and store them normalised, otherwise
    // "User@gmail.com" from Google and "user@gmail.com" from an OTP signup
    // would create two accounts for the same person.
    const googleEmail = (typeof googleUser.email === "string" ? googleUser.email : "").trim().toLowerCase();
    if (!googleEmail || googleEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(googleEmail)) {
      return fail("google_failed");
    }
    const accountRate = await checkRateLimit(db, `google-callback-account:${googleEmail}`, 10, 15 * 60_000, true);
    if (!accountRate.allowed) return fail("google_failed");
    let profile = await db
      .prepare("SELECT * FROM profiles WHERE lower(email) = ?")
      .bind(googleEmail)
      .first<Record<string, any>>();

    if (!profile) {
      if (!(await registrationsOpen())) {
        const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
        return fail("signups_paused");
      }
      const uid = crypto.randomUUID();
      const now = nowIso();
      // Same rule as the token sign-in above: the Google display name and
      // avatar are identity-provider data, not answers to Meetzo's profile
      // questions, so the row starts empty and onboarding asks.
      const ins = await db
        .prepare(
          `INSERT INTO profiles (uid, email, full_name, photos, provider, created_at, updated_at, verified,
                                 likes_remaining, daily_likes_reset, super_likes_remaining, ${PROFILE_UNSET_CHOICE_COLUMNS})
           SELECT ?, ?, NULL, ?, 'google', ?, ?, 'unverified', ?, ?, ?, ${PROFILE_UNSET_CHOICE_VALUES}
           WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE lower(email) = ?)`
        )
        .bind(uid, googleEmail, "[]", now, now, FREE_DAILY_LIKES, now, FREE_WEEKLY_SUPER_LIKES, googleEmail)
        .run();

      profile = await db
        .prepare("SELECT * FROM profiles WHERE lower(email) = ?")
        .bind(googleEmail)
        .first<Record<string, any>>();
      void ins;
    }

    if (!profile?.uid) return fail("google_failed");
    const uid = String(profile.uid);
    const googleAccount = readSessionAccount(uid);
    if (accountRestricted(googleAccount)) return fail("account_suspended");
    if (!googleAccount) return fail("google_failed");
    if (accountPendingDeletion(googleAccount)) {
      const scheduledMs = Date.parse(String(googleAccount.deletion_scheduled_at));
      if (Number.isFinite(scheduledMs) && scheduledMs <= Date.now()) {
        await executePermanentAccountDeletion(db, uid).catch(() => {});
        return fail("account_deleted");
      }
      const requestedMs = Date.parse(String(googleAccount.deletion_requested_at));
      if (!canSelfReactivate(googleAccount.deletion_requested_at)) {
        const supportToken = createReactivationToken(uid, Number(googleAccount.token_version ?? 0), "reactivation_support");
        const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
        return c.redirect(`${site}/en/auth#supportReactivate=${encodeURIComponent(supportToken)}`);
      }
      if (nativeHandoff) return fail("account_pending_deletion");
      if (!nativeHandoff) {
        const reactToken = createReactivationToken(uid, Number(googleAccount.token_version ?? 0));
        const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online").replace(/\/+$/, "");
        const target = `${site}/en/auth?reactivate=${encodeURIComponent(reactToken)}&until=${encodeURIComponent(String(googleAccount.deletion_scheduled_at || ""))}&selfUntil=${encodeURIComponent(new Date(requestedMs + SELF_REACTIVATION_DAYS * DAY_MS).toISOString())}&email=${encodeURIComponent(googleEmail)}`;
        return c.redirect(target);
      }
    }
    const googleVer = Number(googleAccount.token_version ?? 0);
    const sid = nativeHandoff ? undefined : await createOrTouchSession(c, uid);
    const accessToken = createAccessToken({ uid, email: googleEmail, provider: "google", ver: googleVer, ...(sid ? { sid } : {}) });
    const refreshToken = createRefreshToken(uid, googleVer, 30 * 24 * 60 * 60, sid);

    if (!nativeHandoff) void recordLogin(c, uid, googleEmail).catch(() => {});

    if (nativeHandoff) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return fail("google_state");
      const handoffCode = crypto.randomBytes(32).toString("base64url");
      const nowMs = Date.now();
      await db.prepare("DELETE FROM google_oauth_handoffs WHERE expires_at <= ? OR consumed_at IS NOT NULL").bind(nowMs).run();
      await db.prepare(
        "INSERT INTO google_oauth_handoffs (code_hash, uid, code_challenge, expires_at) VALUES (?, ?, ?, ?)"
      ).bind(hashGoogleHandoffCode(handoffCode), uid, codeChallenge, nowMs + 2 * 60_000).run();
      return nativeHandoffPage(
        `${NATIVE_AUTH_SCHEME}://auth/callback?meetzo_oauth_code=${encodeURIComponent(handoffCode)}`,
        "Almost there",
        "Open Meetzo to finish signing in. This link can only be used once."
      );
    }

    setCookie(c, "access_token", accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 15 * 60,
    });

    setCookie(c, "refresh_token", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });

    return c.redirect(process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online");
  } catch (err) {
    console.error("Google callback error:", err);
    return fail("google_failed");
  }
}

// ---------------------------------------------------------------------------
// Destructive-action confirmation (account deletion)
//
// Both apps ask for "email me a code, then delete my account": the settings
// screen posts /api/otp/send, /api/otp/verify and /api/account/delete. Those
// three routes only ever existed as Next.js handlers, so from the API — which is
// what both clients actually talk to in production — the flow 404'd and nobody
// could delete their account from the app. That is a hard requirement under the
// DPDP Act and the app-store account-deletion rule, not a nice-to-have.
// ---------------------------------------------------------------------------

const DELETE_PURPOSE = "delete";

/** Emails a single-use code that authorizes deleting the signed-in account. */
export async function handleDeleteOtpSend(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const db = getDB();
  const row = await db
    .prepare("SELECT email FROM profiles WHERE uid = ?")
    .bind(user.uid)
    .first<{ email: string | null }>();
  const email = String(row?.email || user.email || "").trim().toLowerCase();
  if (!email) return c.json({ error: "No email on this account to confirm with." }, 400, corsHeaders(origin));

  const cooldown = await checkRateLimit(db, `otp-cooldown:${email}`, 1, 60_000, true);
  if (!cooldown.allowed) {
    return c.json(
      { error: "Please wait a minute before requesting another verification code." },
      429,
      { ...corsHeaders(origin), ...retryAfterHeader(cooldown.resetAt) },
    );
  }

  const [mailboxLimit, ipLimit] = await Promise.all([
    checkRateLimit(db, `otp-delete:${email}`, 5, 60 * 60_000, true),
    checkRateLimit(db, `otp-delete-ip:${clientIpOf(c)}`, 10, 60 * 60_000, true),
  ]);
  if (!ipLimit.allowed || !mailboxLimit.allowed) {
    const resetAt = Math.max(ipLimit.resetAt, mailboxLimit.resetAt);
    return c.json({ error: "Too many requests. Please try again later." }, 429, { ...corsHeaders(origin), ...retryAfterHeader(resetAt) });
  }

  const [hourlyBudget, dailyBudget] = await Promise.all([
    checkRateLimit(db, "auth-otp-global-hour", configuredPositiveLimit("AUTH_OTP_GLOBAL_PER_HOUR", 120), 60 * 60_000, true),
    checkRateLimit(db, "auth-otp-global-day", configuredPositiveLimit("AUTH_OTP_GLOBAL_PER_DAY", 500), 24 * 60 * 60_000, true),
  ]);
  if (!hourlyBudget.allowed || !dailyBudget.allowed) {
    const resetAt = Math.max(hourlyBudget.resetAt, dailyBudget.resetAt);
    return c.json({ error: "Verification email limit reached. Please try again later." }, 429, { ...corsHeaders(origin), ...retryAfterHeader(resetAt) });
  }

  const code = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const codeHash = hashCode(code);
  await db
    .prepare(
      `INSERT INTO otps (email, code_hash, expires_at, attempts, purpose)
       VALUES (?, ?, ?, 0, 'delete')
       ON CONFLICT(email) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0,
         purpose = excluded.purpose`
    )
    .bind(email, codeHash, expiresAt)
    .run();

  const cleanupDeleteOtp = () =>
    db.prepare("DELETE FROM otps WHERE email = ? AND code_hash = ?").bind(email, codeHash).run().catch(() => {});

  const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
  const OTP_FROM_EMAIL = process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>";
  if (RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          from: OTP_FROM_EMAIL,
          to: [email],
          subject: "Confirm scheduling your Meetzo account deletion",
          html: renderMeetzoEmailHtml({
            title: "Confirm account deletion request",
            subtitle: "Enter this 6-digit code to schedule your account for deletion (180-day retention period).",
            bodyHtml: `<div style="font-size:32px;font-weight:800;letter-spacing:8px;background:#fffbeb;color:#92400e;border:1px solid #fde68a;border-radius:14px;padding:18px;text-align:center">${code}</div><p style="color:#64748b;font-size:13px;margin-top:16px">Your profile will be hidden right away, and you can sign back in within 30 days to reactivate. After 30 days, contact support before day 180, when data is permanently deleted. If you didn't request this, do not share or enter this code.</p>`,
            footerNote: "Meetzo Account Security · 180-day deletion timeline.",
          }),
        }),
      });
      if (!res.ok) {
        await cleanupDeleteOtp();
        console.error(`Resend delete-code send failed (HTTP ${res.status}): ${(await res.text().catch(() => "")).slice(0, 300)}`);
        return c.json({ error: "Could not send the confirmation email. Please try again shortly." }, 502, corsHeaders(origin));
      }
    } catch (err) {
      await cleanupDeleteOtp();
      console.error("Resend delete-code send error:", err);
      return c.json({ error: "Could not send the confirmation email. Please try again shortly." }, 502, corsHeaders(origin));
    }
  } else if (process.env.OTP_DEV_LOG === "true" || process.env.NODE_ENV !== "production") {
    console.log(`[DEV OTP] Delete code for ${email}: ${code}`);
  } else {
    await cleanupDeleteOtp();
    return c.json({ error: "Email delivery is not configured. Please contact support." }, 503, corsHeaders(origin));
  }

  return c.json({ ok: true, delivered: "email", purpose: DELETE_PURPOSE }, 200, corsHeaders(origin));
}

/** Verifies the deletion code and returns the short-lived proof token. */
export async function handleDeleteOtpVerify(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const body = (await c.req.json().catch(() => ({}))) as { code?: string; email?: string };
  const code = String(body.code || "").trim();
  if (!/^\d{6}$/.test(code)) return c.json({ error: "Enter the 6-digit code from your email." }, 400, corsHeaders(origin));

  const db = getDB();
  const row = await db.prepare("SELECT email FROM profiles WHERE uid = ?").bind(user.uid).first<{ email: string | null }>();
  const email = String(row?.email || user.email || "").trim().toLowerCase();
  if (!email) return c.json({ error: "No email on this account to confirm with." }, 400, corsHeaders(origin));

  const limit = await checkRateLimit(db, `otp-delete-verify:${email}`, 8, 60 * 60_000, true);
  if (!limit.allowed) return c.json({ error: "Too many attempts. Request a new code." }, 429, corsHeaders(origin));

  const otp = await db
    .prepare("SELECT code_hash, expires_at, attempts, purpose FROM otps WHERE email = ?")
    .bind(email)
    .first<{ code_hash: string; expires_at: string; attempts: number; purpose: string | null }>();

  if (!otp || otp.purpose !== DELETE_PURPOSE) {
    return c.json({ error: "No confirmation code requested. Send a new code." }, 400, corsHeaders(origin));
  }
  if (new Date(otp.expires_at).getTime() < Date.now()) {
    await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
    return c.json({ error: "Confirmation code expired. Send a new one." }, 400, corsHeaders(origin));
  }
  const bumped = (await db
    .prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ? RETURNING attempts")
    .bind(email)
    .first()) as { attempts: number } | null;
  const failedAttempts = Number(bumped?.attempts ?? otp.attempts + 1);
  if (failedAttempts > 5) {
    return c.json({ error: "Too many wrong attempts. Send a new code." }, 429, corsHeaders(origin));
  }
  if (!safeEqual(hashCode(code), otp.code_hash)) {
    return c.json({ error: "Incorrect code." }, 400, corsHeaders(origin));
  }

  // Single use: consuming the row means the same code can never authorize twice.
  await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
  return c.json({ ok: true, proof: mintOtpProof(email), expiresInMinutes: 5 }, 200, corsHeaders(origin));
}

function clientIpOf(c: AppContext): string {
  return trustedClientIp(c);
}

// ---------------------------------------------------------------------------
// Active device session inventory & selective revocation
// ---------------------------------------------------------------------------

/** Lists active device sessions for the signed-in user. */
export async function handleListAuthSessions(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const now = nowIso();
  const rows = await getDB()
    .prepare(
      `SELECT id, device_info, platform, app_version, started_at, last_seen_at, last_activity, expires_at
         FROM user_sessions
        WHERE uid = ?
          AND revoked_at IS NULL
          AND (expires_at IS NULL OR expires_at > ?)
        ORDER BY COALESCE(last_seen_at, last_activity, started_at) DESC
        LIMIT 50`
    )
    .bind(user.uid, now)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));

  const sessions = (rows.results || []).map((row) => ({
    id: String(row.id),
    deviceInfo: String(row.device_info || "Meetzo session"),
    platform: String(row.platform || "web"),
    appVersion: String(row.app_version || "unknown"),
    startedAt: row.started_at ? String(row.started_at) : null,
    lastActiveAt: row.last_seen_at
      ? String(row.last_seen_at)
      : row.last_activity ? String(row.last_activity) : null,
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    isCurrent: Boolean(user.sid && String(row.id) === user.sid),
  }));

  return c.json(
    { sessions, canManageOtherSessions: Boolean(user.sid) },
    200,
    corsHeaders(origin)
  );
}

/** Revokes a single non-current device session owned by the signed-in user. */
export async function handleRevokeSessionById(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const sessionId = (c.req.param("id") || "").trim();
  if (!sessionId || sessionId.length > 128) {
    return c.json({ error: "Session ID is required." }, 400, corsHeaders(origin));
  }
  if (user.sid && sessionId === user.sid) {
    return c.json({ error: "Use sign out to end your current session." }, 400, corsHeaders(origin));
  }

  const now = nowIso();
  const res = await getDB()
    .prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND uid = ? AND revoked_at IS NULL")
    .bind(now, sessionId, user.uid)
    .run();

  if (Number(res.meta?.changes ?? 0) === 0) {
    return c.json({ error: "Session not found." }, 404, corsHeaders(origin));
  }

  revokeLiveDeviceSessions(user.uid, sessionId);
  await recordSecurityEvent(user.uid, "session_revoked", requestMetaOf(c), { sessionId });
  return c.json({ ok: true, id: sessionId }, 200, corsHeaders(origin));
}

/** Revokes every active device session except the caller's current session. */
export async function handleRevokeOtherSessions(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const user = c.get("user");
  if (!user) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));
  if (!user.sid) {
    return c.json({ error: "Sign in again on this device before signing out other devices." }, 409, corsHeaders(origin));
  }

  const now = nowIso();
  const res = await getDB()
    .prepare("UPDATE user_sessions SET revoked_at = ? WHERE uid = ? AND id != ? AND revoked_at IS NULL")
    .bind(now, user.uid, user.sid)
    .run();

  revokeLiveDeviceSessions(user.uid, undefined, user.sid);

  await recordSecurityEvent(user.uid, "sessions_revoked", requestMetaOf(c), {
    scope: "others",
    revokedCount: Number(res.meta?.changes ?? 0),
  });
  return c.json({ ok: true, revokedCount: Number(res.meta?.changes ?? 0) }, 200, corsHeaders(origin));
}

/** Open a support ticket using a short-lived, purpose-limited sign-in proof. */
export async function handleReactivationSupport(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { supportToken?: unknown };
  const token = typeof body.supportToken === "string" && body.supportToken.length <= 2048 ? body.supportToken : "";
  const verified = verifyReactivationToken(token, "reactivation_support");
  if (!verified) return c.json({ error: "Sign in again to request support." }, 401, corsHeaders(origin));
  const db = getDB();
  const rate = await checkRateLimit(db, `reactivation-support:${verified.uid}`, 5, 86_400_000, true);
  if (!rate.allowed) return c.json({ error: "Request limit reached. Please try again later." }, 429, corsHeaders(origin));

  const result = db.raw.transaction(() => {
    const account = db.raw.prepare(`SELECT token_version, deletion_requested_at, deletion_scheduled_at
      FROM profiles WHERE uid = ?`).get(verified.uid) as {
        token_version: number | null; deletion_requested_at: string | null; deletion_scheduled_at: string | null;
      } | undefined;
    const deadline = Date.parse(String(account?.deletion_scheduled_at));
    const requested = Date.parse(String(account?.deletion_requested_at));
    if (!account || Number(account.token_version ?? 0) !== verified.ver ||
        !Number.isFinite(requested) || requested > Date.now() || canSelfReactivate(account.deletion_requested_at) ||
        !Number.isFinite(deadline) || deadline <= Date.now()) return null;
    const subject = "Account reactivation request";
    const existing = db.raw.prepare(`SELECT id FROM support_tickets WHERE uid = ? AND category = 'account'
      AND subject = ? AND status IN ('open','waiting_user','waiting_support') ORDER BY created_at DESC LIMIT 1`)
      .get(verified.uid, subject) as { id: string } | undefined;
    if (existing) return { id: existing.id, existing: true };
    const id = crypto.randomUUID();
    const stamp = nowIso();
    db.raw.prepare(`INSERT INTO support_tickets (id,uid,category,subject,status,priority,created_at,updated_at)
      VALUES (?,?,'account',?,'open','high',?,?)`).run(id, verified.uid, subject, stamp, stamp);
    db.raw.prepare(`INSERT INTO support_ticket_messages
      (id,ticket_id,author_uid,author_role,message,attachments_json,created_at) VALUES (?,?,?,'member',?,'[]',?)`)
      .run(crypto.randomUUID(), id, verified.uid,
        `Member requested account reactivation after the self-service window. Scheduled deletion: ${account.deletion_scheduled_at}.`, stamp);
    return { id, existing: false };
  })();
  if (!result) return c.json({ error: "This account is no longer eligible for a support request." }, 409, corsHeaders(origin));
  return c.json({ ok: true, ticketId: result.id, existing: result.existing }, result.existing ? 200 : 201, corsHeaders(origin));
}

/**
 * Reactivates a pending-deletion account within its self-service window,
 * cancels the deletion request, and issues a fresh session.
 */
export async function handleAccountReactivate(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { reactivationToken?: unknown };
  const token = typeof body.reactivationToken === "string" ? body.reactivationToken.trim() : "";
  const verified = verifyReactivationToken(token);
  if (!verified) {
    return c.json(
      { error: "Reactivation session expired. Sign in again to reactivate your account." },
      401,
      corsHeaders(origin),
    );
  }

  const db = getDB();
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(verified.uid).first<Record<string, any>>();
  if (!profile) {
    return c.json({ error: "Account not found." }, 404, corsHeaders(origin));
  }
  if (Number(profile.token_version ?? 0) !== verified.ver) {
    return c.json({ error: "Reactivation token is no longer valid. Please sign in again." }, 401, corsHeaders(origin));
  }

  const scheduledMs = profile.deletion_scheduled_at ? Date.parse(String(profile.deletion_scheduled_at)) : NaN;
  if (Number.isFinite(scheduledMs) && scheduledMs <= Date.now()) {
    await executePermanentAccountDeletion(db, verified.uid).catch(() => {});
    return c.json(
      { error: "The 180-day retention period has expired and your account has been permanently deleted." },
      410,
      corsHeaders(origin),
    );
  }

  if (!canSelfReactivate(profile.deletion_requested_at)) return c.json({ error: "Contact customer support to reactivate before permanent deletion.", reason: "support_reactivation_required" }, 403, corsHeaders(origin));
  const now = nowIso();
  await db.batch([
    db.prepare(`
      UPDATE profiles
      SET deletion_requested_at = NULL,
          deletion_scheduled_at = NULL,
          updated_at = ?
      WHERE uid = ?
    `).bind(now, verified.uid),
    db.prepare(`
      UPDATE account_deletion_requests
      SET status = 'cancelled',
          cancelled_at = ?,
          updated_at = ?
      WHERE uid = ? AND status = 'pending'
    `).bind(now, now, verified.uid),
  ]);

  void createNotification({
    uid: verified.uid,
    category: "safety",
    kind: "company_account_reactivated",
    title: "Account Reactivated — Deletion Cancelled",
    body: "Welcome back! Your account deletion request was cancelled and your full Meetzo profile has been restored.",
    url: "/profile",
    dedupeKey: `account-reactivated:${verified.uid}:${now.slice(0, 16)}`,
    priority: 5,
    metadata: {
      official: true,
      highlight: true,
      badge: "Meetzo Official",
      accent: "emerald",
    },
  }).catch(() => {});

  const refreshed = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(verified.uid).first<Record<string, any>>();
  return issueSession(c, refreshed || profile);
}
