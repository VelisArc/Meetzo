import { Context, MiddlewareHandler } from "hono";
import { isIP } from "node:net";
import { createHash } from "node:crypto";
import { createD1Database, type D1DatabaseAdapter } from "../db/d1.js";
import { createR2Bucket } from "../storage/r2.js";
import { config, ensureDataDirs } from "../config.js";
import { safeEqual } from "../shared/common.js";
import type { AdminApiKeyContext } from "./adminKeyContext.js";

export type { D1DatabaseAdapter };

/** Variables shared by every Hono route in this server. */
export interface AppVariables {
  /** `ver` is the token version the access token was minted with. Routes that
   *  authenticate outside `requireUser` need it to notice a revoked session. */
  user?: { uid: string; email?: string; provider?: string; ver?: number; sid?: string };
  INTERNAL_SECRET?: string;
  /** Set by the developer-platform API-key middleware. */
  apiKey?: APIKey | DeveloperApiKeyContext;
  /** Set by `requireUser` when the request authenticated with an admin API key. */
  adminApiKey?: AdminApiKeyContext;
  rateLimit?: RateLimitInfo;
}

export interface APIKey {
  id: string;
  application_id: string;
  name: string;
  prefix: string;
  keyHash: string;
  scopes: string[];
  rateLimit?: RateLimitConfig;
  allowedIPs?: string[];
  allowedDomains?: string[];
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string;
  isActive: boolean;
}

export interface DeveloperApiKeyContext {
  id: string;
  uid: string;
  name: string;
  prefix: string;
  scopes: string[];
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
}

export interface RateLimitConfig {
  requests: number;
  window: string;
}

export interface RateLimitInfo {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number | string;
}

export type AppContext = Context<{ Variables: AppVariables }>;

export interface Env {
  DB: D1Database;
  PHOTOS: R2BucketAdapter;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  batch<T = Record<string, any>>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
  close(): void;
  raw: any;
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, any>>(colName?: string): Promise<T | null>;
  all<T = Record<string, any>>(...values: unknown[]): Promise<D1Result<T>>;
  run<T = Record<string, any>>(...values: unknown[]): Promise<D1Result<T>>;
  runSync(): D1Result;
}

export interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta: {
    duration?: number;
    changes?: number;
    last_row_id?: number;
    rows_read?: number;
    rows_written?: number;
    size_after?: number;
  };
  /** Map over results array, preserving the result structure */
  map<U>(fn: (item: T) => U): D1Result<U>;
  /** Get first result, or null */
  first(): T | null;
  /** Iterate over results */
  [Symbol.iterator](): Iterator<T>;
}

export interface R2BucketAdapter {
  put(key: string, value: unknown, options?: unknown): Promise<unknown>;
  get(key: string, options?: { range?: string; maxRangeBytes?: number; headOnly?: boolean }): Promise<any | null>;
  head(key: string): Promise<any | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: unknown): Promise<{ objects: any[]; truncated: boolean; cursor?: string }>;
}

// Global singletons
let d1Handle: { d1: D1DatabaseAdapter; close: () => void } | null = null;
let photosBucket: R2BucketAdapter | null = null;

export function getDB(): D1DatabaseAdapter {
  if (!d1Handle) {
    // Route modules can open the database while the entrypoint is still
    // evaluating imports, before its startup routine has created these dirs.
    ensureDataDirs();
    d1Handle = createD1Database(config.dbPath);
  }
  return d1Handle.d1;
}

export function getPhotos(): R2BucketAdapter {
  if (!photosBucket) {
    photosBucket = createR2Bucket(config.photosDir);
  }
  return photosBucket;
}

export function closeDB(): void {
  if (d1Handle) {
    d1Handle.close();
    d1Handle = null;
  }
}

export async function initEnv(): Promise<Env> {
  const DB = getDB();
  const PHOTOS = getPhotos();
  return { DB, PHOTOS };
}

// CORS helpers
const DEFAULT_CORS_ORIGINS = [
  "https://meetzo.online",
  "https://www.meetzo.online",
  // Capacitor WebViews (iOS uses capacitor://, Android uses https://localhost).
  "capacitor://localhost",
  "ionic://localhost",
  "https://localhost",
  // Local development.
  "http://localhost",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost:5173",
  "http://localhost:8080",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3001",
  "http://127.0.0.1:8080",
];

// Vercel preview URLs are intentionally not trusted implicitly; add the exact
// preview origin to CORS_ALLOWED_ORIGINS when testing one.

export function isOriginAllowed(origin: string | null | undefined): boolean {
  if (!origin) return false;
  const value = origin.trim().toLowerCase();
  if (config.corsAllowedOrigins.includes("*")) return true;
  if (DEFAULT_CORS_ORIGINS.includes(value)) return true;
  return config.corsAllowedOrigins.some((allowed) => allowed.toLowerCase() === value);
}

/**
 * Request headers the API accepts. There is exactly one list: Hono's `cors()`
 * middleware answers the preflight from its own copy, and a header missing
 * there is rejected before the real request is ever sent — so maintaining the
 * list twice is how `x-refresh-token` worked on the response and still failed
 * from the browser/WebView.
 */
export const ALLOWED_HEADERS = [
  "Content-Type",
  "Authorization",
  "x-forwarded-for",
  "Accept",
  "Origin",
  "X-Requested-With",
  "Cache-Control",
  "X-Internal-Secret",
  "x-internal-secret",
  // Native (cookie-less WebView) clients refresh with this header.
  "x-refresh-token",
  // Optional self-description attached to a sign-in ("Android 15 · Meetzo
  // 2.24.0"). Without it the login log falls back to the User-Agent.
  "x-device-info",
  // App-only surfaces (the referral trial) read the native platform and a
  // stable per-install id from these. They are not a security boundary on
  // their own; the server also checks account, mailbox and device history.
  "x-meetzo-platform",
  "x-meetzo-device-id",
  // Admin console API keys (`mz_adm_...`); also accepted as a Bearer token.
  "X-API-Key",
];

export const ALLOWED_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

export const EXPOSED_HEADERS = [
  "Accept-Ranges",
  "Content-Range",
  "Content-Length",
  "ETag",
  "Retry-After",
];

export function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": ALLOWED_METHODS.join(", "),
    "Access-Control-Allow-Headers": ALLOWED_HEADERS.join(", "),
    "Access-Control-Expose-Headers": EXPOSED_HEADERS.join(", "),
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };

  // Never emit "*" here: credentialed requests reject a wildcard origin.
  // Echo only an allowlisted origin instead.
  if (isOriginAllowed(origin)) {
    headers["Access-Control-Allow-Origin"] = origin!.trim();
  }

  return headers;
}

// Two call styles are supported:
//   json(data, status?, origin?)        - legacy across the original server
//   json(c, data, status?)              - used by the generated feature modules
// The second form exists because those modules previously assumed a Hono-style
// helper. Detecting the Context keeps every caller working without a mass edit
// while preserving CORS by echoing the request Origin when a Context is given.
export function json<T>(data: T, status?: number, origin?: string | null): Response;
export function json<T>(c: Context, data: T, status?: number): Response;
export function json<T>(a: T | Context, b?: number | T, c?: number | string | null): Response {
  if (a && typeof (a as Context).newResponse === "function" && (a as Context).req) {
    const ctx = a as Context;
    const data = b as T;
    const status = typeof c === "number" ? c : 200;
    const origin = ctx.req.header("origin") ?? null;
    return new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
    });
  }
  const data = a as T;
  const status = typeof b === "number" ? b : 200;
  const origin = typeof c === "string" ? c : null;
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...corsHeaders(origin) },
  });
}

export function err(message: string, status = 400, origin: string | null = null): Response {
  return json({ error: message }, status, origin);
}

// Auth & internal secret
export function requireInternal(c: Context): boolean {
  const expected = (c.get as unknown as (key: string) => string | undefined)("INTERNAL_SECRET") || "";
  if (!expected) return false;
  const provided = c.req.header("x-internal-secret") || c.req.header("X-Internal-Secret") || "";
  return safeEqual(provided, expected);
}

export const injectInternalSecret: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  c.set("INTERNAL_SECRET", config.internalSecret);
  await next();
};

/**
 * Client IP normalized by the trusted edge. Production Nginx accepts
 * CF-Connecting-IP only from Cloudflare's published network ranges and then
 * overwrites X-Real-IP before the request reaches this process. The validated
 * address is used for abuse buckets and audit metadata, never authorization.
 */
export function clientIp(c: { req: { header(name: string): string | undefined } }): string {
  // Nginx overwrites this after validating the Cloudflare peer and rejects
  // direct-origin requests, so a caller cannot choose this bucket.
  const realIp = c.req.header("x-real-ip") || c.req.header("cf-connecting-ip") || c.req.header("true-client-ip");
  if (realIp) {
    const candidate = realIp.trim().replace(/^\[|\]$/g, "");
    if (candidate.length <= 64 && isIP(candidate)) return candidate.toLowerCase();
  }
  const forwarded = c.req.header("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    const candidate = first?.replace(/^\[|\]$/g, "");
    if (candidate && candidate.length <= 64 && isIP(candidate)) return candidate.toLowerCase();
  }
  return "unknown";
}

// Rate limit (local in-memory fallback)
const localRl = new Map<string, { count: number; resetAt: number }>();
let lastRlCleanup = 0;
const MAX_LOCAL_RATE_LIMIT_KEYS = 10_000;

async function recordUserRateLimitUsage(
  db: D1Database,
  key: string,
  max: number,
  requests: number,
  windowStart: number,
  resetAt: number,
): Promise<void> {
  const separator = key.lastIndexOf(":");
  if (separator <= 0) return;
  const uid = key.slice(separator + 1);
  const scope = key.slice(0, separator).slice(0, 80);
  // Rate-limit keys for account features end in the authenticated account UID.
  // Email, IP, provider tokens, and global buckets are deliberately excluded.
  if (!/^[A-Za-z0-9_-]{20,128}$/.test(uid) || !scope) return;

  const id = createHash("sha256").update(`rate-limit-usage:${uid}:${scope}`).digest("hex");
  const stamp = new Date().toISOString();
  await db.prepare(`
    INSERT INTO rate_limit_usage
      (id, uid, scope, identifier, window_start, requests, limit_value, remaining, last_reset, created_at, updated_at)
    VALUES (?, ?, ?, 'account', ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      window_start=excluded.window_start,
      requests=excluded.requests,
      limit_value=excluded.limit_value,
      remaining=excluded.remaining,
      last_reset=excluded.last_reset,
      updated_at=excluded.updated_at
  `).bind(
    id,
    uid,
    scope,
    new Date(windowStart).toISOString(),
    requests,
    max,
    Math.max(0, max - requests),
    new Date(resetAt).toISOString(),
    stamp,
    stamp,
  ).run();
}

function cleanupRl() {
  const now = Date.now();
  if (now - lastRlCleanup < 5 * 60 * 1000) return;
  lastRlCleanup = now;
  for (const [key, entry] of localRl.entries()) {
    if (entry.resetAt <= now) localRl.delete(key);
  }
}

export async function checkRateLimit(
  db: D1Database,
  key: string,
  max: number,
  windowMs: number,
  failClosed = false,
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  // Store only a fixed-size digest. Callers sometimes include an email or UID,
  // and rate-limit rows should neither expose those identifiers nor grow with
  // attacker-controlled key length.
  const storageKey = createHash("sha256").update(key).digest("hex");
  const startedAt = Date.now();
  const windowSec = Math.ceil(windowMs / 1000);
  try {
    const r = await db.prepare(`
      INSERT INTO rate_limits (key, count, window_start, window_seconds)
      VALUES (?, 1, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        count = CASE
          WHEN window_start + window_seconds * 1000 < ? THEN 1
          ELSE count + 1
        END,
        window_start = CASE
          WHEN window_start + window_seconds * 1000 < ? THEN ?
          ELSE window_start
        END,
        window_seconds = ?
      RETURNING count, window_start
    `).bind(storageKey, startedAt, windowSec, startedAt, startedAt, startedAt, windowSec).first<{ count: number; window_start: number }>();

    if (r) {
      const remaining = Math.max(0, max - r.count);
      // `rate_limits.window_start` has TEXT affinity (created in 0001_init.sql),
      // so the adapter hands back a string. Adding to it concatenated instead of
      // summing, which turned `Retry-After` into a ~1.7e15 number on every
      // throttled login and OTP request.
      const windowStart = Number(r.window_start);
      const resetAt = (Number.isFinite(windowStart) ? windowStart : startedAt) + windowSec * 1000;
      try {
        await recordUserRateLimitUsage(db, key, max, r.count, Number.isFinite(windowStart) ? windowStart : startedAt, resetAt);
      } catch {
        // Usage dashboards are best-effort and must never affect rate limiting.
      }
      return {
        allowed: r.count <= max,
        remaining,
        resetAt,
      };
    }
  } catch {
    // The D1 write failed. Rate limiting protects the password and OTP endpoints
    // from credential stuffing, so those callers ask for fail-closed behaviour:
    // deny rather than silently falling back to a per-process counter that an
    // attacker's next request (different worker) will happily reset.
    if (failClosed) {
      return { allowed: false, remaining: 0, resetAt: Date.now() + windowMs };
    }
    // fall through to local
  }

  cleanupRl();
  const now = Date.now();
  const entry = localRl.get(storageKey);
  if (!entry || entry.resetAt <= now) {
    if (localRl.size >= MAX_LOCAL_RATE_LIMIT_KEYS) {
      const oldest = localRl.keys().next().value;
      if (oldest !== undefined) localRl.delete(oldest);
    }
    localRl.set(storageKey, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1, resetAt: now + windowMs };
  }
  if (entry.count >= max) {
    return { allowed: false, remaining: 0, resetAt: entry.resetAt };
  }
  entry.count++;
  return { allowed: true, remaining: max - entry.count, resetAt: entry.resetAt };
}
