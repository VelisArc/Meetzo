// ---------------------------------------------------------------------------
// Observation: login history, traffic log, email audit, retention.
//
// Every table this module writes is read by a real surface (the security tab,
// the admin Analytics tab, the admin Email tab). They were empty in production
// because their only writer used to be the Cloudflare worker / Vercel route
// that the static Cloudflare Pages export cannot run — a request to
// meetzo.online/api/... answers 404, so the write silently never happened and
// the dashboards below it reported zeros forever. Writing them here, at the
// moment the event actually occurs, is the only place that exists in every
// deployment.
//
// Nothing in this module may fail a user-facing request: every entry point is
// fire-and-forget and swallows its own errors. An analytics row is worth less
// than the login behind it.
// ---------------------------------------------------------------------------

import type { Context } from "hono";
import { getDB, type D1DatabaseAdapter, checkRateLimit, clientIp as trustedClientIp } from "./env.js";
import { nowIso } from "../shared/common.js";
import { refreshProfileStatsQuietly } from "./stats.js";
import { recordCapturedError } from "./errorTracker.js";
import { renderMeetzoEmailHtml } from "./emailTemplate.js";
import { recordAccountActivity } from "./activityLog.js";
import type { AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;

const RETENTION = {
  trafficDays: 30,
  loginDays: 180,
  eventDays: 180,
  emailLogDays: 365,
};
const MAX_TRAFFIC_BUFFER_ROWS = 5_000;

// ---------------------------------------------------------------------------
// Request metadata
// ---------------------------------------------------------------------------

export interface RequestMeta {
  ip: string;
  country: string;
  device: string;
}

/** One sign-in, as recorded in `login_logs`. */
export interface LoginEventInput extends RequestMeta {
  uid: string;
  emailHint?: string;
  createdAt?: string;
}

/**
 * The visitor's real IP. nginx appends the socket address to the
 * `X-Forwarded-For` that Cloudflare already set, so the *first* entry is the
 * client and the last is our own edge — taking the last one logs the proxy.
 */
function clientIp(c: AppContext): string {
  return trustedClientIp(c);
}

/** Cloudflare sets CF-IPCountry on every request it proxies. */
function country(c: AppContext): string {
  const raw = c.req.header("cf-ipcountry") || c.req.header("x-vercel-ip-country") || "";
  return /^[A-Z]{2}$/.test(raw) ? raw : "";
}

/**
 * Device label. A client may describe itself precisely with `x-device-info`
 * (e.g. "Android 14 · Meetzo 2.23.1"); otherwise fall back to the User-Agent,
 * which is what a browser sends and enough to tell two machines apart.
 */
function deviceLabel(c: AppContext): string {
  const declared = c.req.header("x-device-info")?.trim();
  if (declared) return declared.slice(0, 200);
  const ua = c.req.header("user-agent")?.trim() || "";
  return (ua || "Unknown device").slice(0, 200);
}

export function requestMeta(c: AppContext): RequestMeta {
  return { ip: clientIp(c), country: country(c), device: deviceLabel(c) };
}

// ---------------------------------------------------------------------------
// login_logs + the new-device alert
// ---------------------------------------------------------------------------

// The alert used to be built in a Next.js route handler that only ever ran on
// Vercel. The translations move with it; the body stays English because that is
// what the shipped template said.
const NEW_DEVICE_SUBJECTS: Record<string, string> = {
  hi: "नया डिवाइस साइन-इन — Meetzo",
  ta: "புதிய சாதன உள்நுழைவு — Meetzo",
  te: "కొత్త పరికర సైన్-ఇన్ — Meetzo",
  bn: "নতুন ডিভাইস সাইন-ইন — Meetzo",
  mr: "नवीन डिव्हाइस साइन-इन — Meetzo",
  gu: "નવો ડિવાઇસ સાઇન-ઇન — Meetzo",
  kn: "ಹೊಸ ಸಾಧನ ಸೈನ್-ಇನ್ — Meetzo",
  ml: "പുതിയ ഉപകരണ സൈൻ-ഇൻ — Meetzo",
  pa: "ਨਵਾਂ ਡਿਵਾਈਸ ਸਾਈਨ-ਇਨ — Meetzo",
  ar: "تسجيل دخول من جهاز جديد — Meetzo",
  ur: "نئے ڈیوائس سائن ان — Meetzo",
  es: "Inicio de sesión en un dispositivo nuevo — Meetzo",
  pt: "Novo dispositivo conectado — Meetzo",
  fr: "Connexion depuis un nouvel appareil — Meetzo",
  de: "Anmeldung von einem neuen Gerät — Meetzo",
  ru: "Вход с нового устройства — Meetzo",
  zh: "新设备登录 — Meetzo",
  ja: "新しいデバイスでのサインイン — Meetzo",
  ko: "새 기기 로그인 — Meetzo",
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * The DB-level half of the login log, split out so a test can drive it with an
 * in-memory database instead of a fabricated HTTP context.
 */
export async function recordLoginEvent(
  db: D1DatabaseAdapter,
  input: LoginEventInput,
): Promise<{ logged: boolean; alertDue: boolean }> {
  const createdAt = input.createdAt || nowIso();
  await db
    .prepare("INSERT INTO login_logs (uid, device, ip, country, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(input.uid, input.device, input.ip, input.country, createdAt)
    .run();

  const account = await db
    .prepare("SELECT email, locale FROM profiles WHERE uid = ?")
    .bind(input.uid)
    .first<{ email: string | null; locale: string | null }>();

  const email = (input.emailHint || account?.email || "").trim();
  if (!email) return { logged: true, alertDue: false };

  // Seen before on this exact device+IP → not new. Requires one *earlier* row,
  // so the very first login of a fresh account never cries wolf.
  const seen = await db
    .prepare(
      `SELECT 1 AS hit FROM login_logs
       WHERE uid = ? AND device = ? AND ip = ? AND created_at < ?
         AND datetime(created_at) >= datetime('now', ?)
       LIMIT 1`,
    )
    .bind(input.uid, input.device, input.ip, createdAt, `-${RETENTION.loginDays} day`)
    .first<{ hit: number }>();
  if (seen) return { logged: true, alertDue: false };

  const prior = await db
    .prepare("SELECT 1 AS hit FROM login_logs WHERE uid = ? AND created_at < ? LIMIT 1")
    .bind(input.uid, createdAt)
    .first<{ hit: number }>();
  if (!prior) return { logged: true, alertDue: false };

  // Bound both per-account notifications and aggregate provider spend. A user
  // rotating devices/IPs cannot create an unbounded stream of paid email sends.
  const [accountAlertLimit, globalAlertLimit] = await Promise.all([
    checkRateLimit(db, `new-device-alert-account:${input.uid}`, 3, 24 * 60 * 60_000, true),
    checkRateLimit(db, "new-device-alert-global-hour", 120, 60 * 60_000, true),
  ]);
  if (!accountAlertLimit.allowed || !globalAlertLimit.allowed) {
    return { logged: true, alertDue: false };
  }

  void sendNewDeviceAlert(email, account?.locale || "", {
    device: input.device,
    ip: input.ip,
    country: input.country,
  }).catch(() => {
    /* best-effort: a failed alert must not undo a good login */
  });

  return { logged: true, alertDue: true };
}

/** Records a successful sign-in taken from the live request. */
export async function recordLogin(c: AppContext, uid: string, emailHint?: string): Promise<void> {
  const meta = requestMeta(c);
  await recordLoginEvent(getDB(), { uid, emailHint, ...meta });
  await recordAccountActivity(uid, "login").catch(() => {});
}

async function sendNewDeviceAlert(email: string, locale: string, meta: RequestMeta): Promise<void> {
  const key = process.env.RESEND_API_KEY || "";
  if (!key) return;

  const from = process.env.OTP_FROM_EMAIL || process.env.RESEND_FROM || "Meetzo <no-reply@meetzo.online>";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://meetzo.online";
  const safeLocale = /^[a-z]{2}(?:-[A-Z]{2})?$/.test(locale) ? locale : "en";
  const subject = NEW_DEVICE_SUBJECTS[locale] || "New device sign-in — Meetzo";
  const resetLink = escapeHtml(`${appUrl}/${safeLocale}/auth?reset=1&email=${encodeURIComponent(email)}`);

  const deviceLine = meta.device ? `<tr><td style="padding:6px 0;color:#64748b;width:88px"><strong>Device</strong></td><td style="padding:6px 0;color:#0f172a">${escapeHtml(meta.device)}</td></tr>` : "";
  const ipLine = meta.ip ? `<tr><td style="padding:6px 0;color:#64748b"><strong>IP</strong></td><td style="padding:6px 0;color:#0f172a">${escapeHtml(meta.ip)}</td></tr>` : "";
  const countryLine = meta.country ? `<tr><td style="padding:6px 0;color:#64748b"><strong>Country</strong></td><td style="padding:6px 0;color:#0f172a">${escapeHtml(meta.country)}</td></tr>` : "";
  const timeLine = `<tr><td style="padding:6px 0;color:#64748b"><strong>Time</strong></td><td style="padding:6px 0;color:#0f172a">${nowIso()}</td></tr>`;

  const html = renderMeetzoEmailHtml({
    title: subject,
    subtitle: "Account security notification",
    bodyHtml: `
      <p style="margin:0 0 12px">We noticed a new sign-in to your Meetzo account.</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px 16px;font-size:13px">
        ${deviceLine}${ipLine}${countryLine}${timeLine}
      </table>
      <p style="margin:14px 0 0">If this was you, no action is needed. If you do not recognize this sign-in, reset your password right away.</p>
    `,
    ctaLabel: "Reset Password",
    ctaUrl: resetLink,
    footerNote: "Meetzo Security Alert · Keep your account safe.",
  });

  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8_000),
    body: JSON.stringify({
      from,
      to: [email],
      subject,
      html,
    }),
  }).catch((err) => {
    console.warn("[observe] new-device alert failed:", err instanceof Error ? err.message : err);
  });
}

// ---------------------------------------------------------------------------
// traffic_log — the admin Analytics tab
// ---------------------------------------------------------------------------

export interface TrafficRow {
  method: string;
  path: string;
  status: number;
  country: string;
  ms: number;
  created_at: string;
}

let buffer: TrafficRow[] = [];
let flushTimer: NodeJS.Timeout | null = null;
let flushing = false;

/**
 * Paths collapse to their route shape (`/api/profile/<uid>` → `/api/profile/:id`)
 * so the top-paths chart aggregates per endpoint instead of per user, and a
 * scraper cannot inflate the table with a million distinct URLs.
 */
export function normalizeTrafficPath(path: string): string {
  const segments = path
    .split("/")
    .map((segment) => {
      if (!segment) return segment;
      if (/^\d+$/.test(segment)) return ":id";
      if (/^[a-f0-9-]{16,}$/i.test(segment)) return ":id";
      return segment;
    })
    .join("/");
  return segments.slice(0, 120);
}

/** Noise that would otherwise dominate the chart and buy nothing. */
function skipTraffic(path: string, method: string): boolean {
  if (method === "OPTIONS") return true;
  if (path === "/health" || path === "/ready" || path === "/api/health" || path === "/") return true;
  if (path === "/api/health/analytics") return true;
  if (path.startsWith("/photos/")) return true;
  if (path.startsWith("/api/internal/")) return true;
  if (path.startsWith("/internal/")) return true;
  return false;
}

/** Queues one request row. Exported so the batching is testable. */
export function queueTraffic(row: TrafficRow): void {
  if (buffer.length >= MAX_TRAFFIC_BUFFER_ROWS) return;
  buffer.push(row);
  if (buffer.length >= 200) {
    void flushTraffic();
    return;
  }
  // A low-traffic instance still has to show its requests within a page view,
  // so a short timer backs the batch threshold.
  if (!flushTimer) {
    flushTimer = setInterval(() => void flushTraffic(), 3_000);
    flushTimer.unref?.();
  }
}

export async function flushTraffic(db: D1DatabaseAdapter = getDB()): Promise<void> {
  if (flushing || buffer.length === 0) return;
  flushing = true;
  const rows = buffer;
  buffer = [];
  try {
    const values = rows.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
    const params = rows.flatMap((r) => [r.method, r.path, r.status, r.country, r.ms, r.created_at]);
    await db
      .prepare(`INSERT INTO traffic_log (method, path, status, country, ms, created_at) VALUES ${values}`)
      .bind(...params)
      .run();
  } catch (err) {
    // Losing a few hundred analytics rows is not worth dropping the WAL open
    // handle or spamming the log on every subsequent request.
    console.warn("[observe] traffic flush failed:", err instanceof Error ? err.message : err);
  } finally {
    flushing = false;
  }
}

/** Records one API request. Registered first so `ms` covers the whole handler. */
export async function trafficLogger(c: AppContext, next: () => Promise<void>): Promise<void> {
  const startedAt = Date.now();
  await next();
  const path = c.req.path;
  if (skipTraffic(path, c.req.method)) return;
  const normalizedPath = normalizeTrafficPath(path);
  const status = c.res.status;
  queueTraffic({
    method: c.req.method,
    path: normalizedPath,
    status,
    country: country(c),
    ms: Date.now() - startedAt,
    created_at: nowIso(),
  });
  if (status >= 400 && !c.get("errorCaptured" as never)) {
    let errorDetail = `HTTP ${status} on ${c.req.method} ${normalizedPath}`;
    try {
      const cloned = c.res.clone();
      const ct = cloned.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        const body = (await cloned.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
        if (typeof body?.error === "string" && body.error.trim()) errorDetail = body.error.trim();
        else if (typeof body?.message === "string" && body.message.trim()) errorDetail = body.message.trim();
      }
    } catch { /* ignore body read failures */ }
    const user = c.get("user");
    void recordCapturedError({
      level: status >= 500 ? "error" : "warn",
      source: "server",
      errorName: `HTTP_${status}`,
      message: errorDetail,
      httpMethod: c.req.method,
      httpPath: normalizedPath,
      httpStatus: status,
      uid: user?.uid || null,
      platform: c.req.header("x-meetzo-platform") || null,
      appVersion: c.req.header("x-app-version") || null,
      deviceInfo: deviceLabel(c),
    });
  }
}

// ---------------------------------------------------------------------------
// email_log — audit of outbound mail
// ---------------------------------------------------------------------------

/**
 * Records a broadcast so the admin console can answer "who did we mail, and
 * how many of them got it". `body` holds the message text, not the recipient
 * list: the list is reconstructible from the selection, the wording is not.
 */
export async function recordEmailBroadcast(
  input: {
    senderUid: string;
    subject: string;
    body: string;
    recipients: number;
  },
  db: D1DatabaseAdapter = getDB(),
): Promise<void> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  await db
    .prepare(
      `INSERT INTO email_log (id, sender_uid, subject, body, recipient_count, sent_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, input.senderUid, input.subject, input.body.slice(0, 5000), input.recipients, nowIso())
    .run();
}

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------

export async function runRetentionSweep(db: D1DatabaseAdapter = getDB()): Promise<{ traffic: number; logins: number; events: number; rateLimits: number }> {
  const results = await Promise.all([
    db.prepare("DELETE FROM traffic_log WHERE datetime(created_at) <= datetime('now', ?)")
      .bind(`-${RETENTION.trafficDays} day`).run(),
    db.prepare("DELETE FROM login_logs WHERE datetime(created_at) <= datetime('now', ?)")
      .bind(`-${RETENTION.loginDays} day`).run(),
    db.prepare("DELETE FROM events WHERE datetime(created_at) <= datetime('now', ?)")
      .bind(`-${RETENTION.eventDays} day`).run(),
    db.prepare("DELETE FROM email_log WHERE datetime(sent_at) <= datetime('now', ?)")
      .bind(`-${RETENTION.emailLogDays} day`).run(),
    // rate_limits is keyed per uid/ip/email and never expires on its own: one
    // row per distinct key forever. Rows whose window has closed are dead.
    db.prepare("DELETE FROM rate_limits WHERE CAST(window_start AS INTEGER) + window_seconds * 1000 < ?")
      .bind(Date.now()).run(),
  ]);
  // Enforce the 90-day retention window on admin API key daily aggregates without
  // failing minimal test schemas that have not migrated table 0152.
  await db.prepare("DELETE FROM admin_api_key_usage_daily WHERE usage_date < date('now', '-90 days')").run().catch(() => {});
  const [traffic, logins, events, emails, rateLimits] = results;
  void emails;
  return {
    traffic: Number(traffic.meta?.changes ?? 0),
    logins: Number(logins.meta?.changes ?? 0),
    events: Number(events.meta?.changes ?? 0),
    rateLimits: Number(rateLimits.meta?.changes ?? 0),
  };
}

let maintenanceTimer: NodeJS.Timeout | null = null;

/**
 * Boot-time prune plus an hourly one. These tables only grow otherwise, and on
 * the free tier the SQLite file lives on the same small disk as the photos.
 *
 * The hourly tick also rebuilds `profile_stats`. The ranker reads aggregate
 * counters, not raw events, and until now those counters were only refreshed
 * when the process started — on a box that stays up for weeks, the deck would
 * have kept scoring everyone against the statistics of the last deploy.
 */
export function startMaintenance(): void {
  if (maintenanceTimer) return;
  void runRetentionSweep().catch(() => {});
  // The first stats build of a boot already happens in index.ts.
  maintenanceTimer = setInterval(() => {
    void runRetentionSweep().catch(() => {});
    // Deliberately not awaited by the tick: the table is derived data, so a
    // slow or failed rebuild must never look like an outage.
    void refreshProfileStatsQuietly(getDB());
  }, 60 * 60 * 1000);
  maintenanceTimer.unref?.();
}

export async function stopMaintenance(): Promise<void> {
  if (maintenanceTimer) clearInterval(maintenanceTimer);
  maintenanceTimer = null;
  await flushTraffic().catch(() => {});
}
