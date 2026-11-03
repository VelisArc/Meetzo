// Meetzo Cloudflare Worker — single API backend for D1 + R2
// Run locally: npx wrangler dev cloudflare/api/worker.ts
// Deploy:      npx wrangler deploy cloudflare/api/worker.ts

export interface Env {
  FIREBASE_PROJECT_ID: string;
  INTERNAL_SECRET: string;
  R2_PUBLIC_URL: string;
  ADMIN_UIDS: string;
  DB: D1Database;
  PHOTOS: R2Bucket;
  // Web Push (VAPID). PUBLIC_KEY = base64url uncompressed point (65 bytes),
  // PRIVATE_KEY = base64url raw d (32 bytes) — the node web-push format.
  VAPID_PUBLIC_KEY: string;
  VAPID_PRIVATE_KEY: string;
  // Optional Telegram Bot API token. When present, matches made on web/app
  // also notify the user's Telegram chat. Keep it as a Worker secret.
  TELEGRAM_BOT_TOKEN?: string;
  // Admin analytics: D1 has no SQL surface for its own file size, so the
  // database id + a Cloudflare API token are used for a best-effort probe.
  CLOUDFLARE_ACCOUNT_ID?: string;
  D1_DATABASE_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  // Chat edge base URL used to wipe Durable Object history on account
  // deletion (D1 rows alone are not the whole conversation store).
  CHAT_PURGE_URL?: string;
}

// ── Country validation (server-side guarantee) ─────────────────────────────
// `profiles.location` is a COUNTRY field. The client validates, but only the
// server can guarantee it: without this check a city name ("Jhalda") lands in
// location and pollutes discovery filters + the admin country lists forever.
const COUNTRY_SET = new Set<string>([
  "Afghanistan","Albania","Algeria","Andorra","Angola","Argentina","Armenia",
  "Australia","Austria","Azerbaijan","Bahamas","Bahrain","Bangladesh",
  "Barbados","Belarus","Belgium","Belize","Benin","Bhutan","Bolivia",
  "Bosnia and Herzegovina","Botswana","Brazil","Brunei","Bulgaria",
  "Burkina Faso","Burundi","Cambodia","Cameroon","Canada",
  "Central African Republic","Chad","Chile","China","Colombia","Comoros",
  "Congo","Costa Rica","Croatia","Cuba","Cyprus","Czech Republic","Denmark",
  "Djibouti","Dominica","Dominican Republic","East Timor","Ecuador","Egypt",
  "El Salvador","Equatorial Guinea","Eritrea","Estonia","Ethiopia","Fiji",
  "Finland","France","Gabon","Gambia","Georgia","Germany","Ghana","Greece",
  "Grenada","Guatemala","Guinea","Guinea-Bissau","Guyana","Haiti","Honduras",
  "Hungary","Iceland","India","Indonesia","Iran","Iraq","Ireland","Israel",
  "Italy","Ivory Coast","Jamaica","Japan","Jordan","Kazakhstan","Kenya",
  "Kiribati","Kosovo","Kuwait","Kyrgyzstan","Laos","Latvia","Lebanon",
  "Lesotho","Liberia","Libya","Liechtenstein","Lithuania","Luxembourg",
  "Madagascar","Malawi","Malaysia","Maldives","Mali","Malta",
  "Marshall Islands","Mauritania","Mauritius","Mexico","Micronesia",
  "Moldova","Monaco","Mongolia","Montenegro","Morocco","Mozambique",
  "Myanmar","Namibia","Nauru","Nepal","Netherlands","New Zealand","Nicaragua",
  "Niger","Nigeria","North Korea","North Macedonia","Norway","Oman",
  "Pakistan","Palau","Palestine","Panama","Papua New Guinea","Paraguay",
  "Peru","Philippines","Poland","Portugal","Qatar","Romania","Russia",
  "Rwanda","Saint Kitts and Nevis","Saint Lucia",
  "Saint Vincent and the Grenadines","Samoa","San Marino",
  "Sao Tome and Principe","Saudi Arabia","Senegal","Serbia","Seychelles",
  "Sierra Leone","Singapore","Slovakia","Slovenia","Solomon Islands",
  "Somalia","South Africa","South Korea","South Sudan","Spain","Sri Lanka",
  "Sudan","Suriname","Sweden","Switzerland","Syria","Taiwan","Tajikistan",
  "Tanzania","Thailand","Togo","Tonga","Trinidad and Tobago","Tunisia",
  "Turkey","Turkmenistan","Tuvalu","Uganda","Ukraine","United Arab Emirates",
  "United Kingdom","United States","Uruguay","Uzbekistan","Vanuatu",
  "Vatican City","Venezuela","Vietnam","Yemen","Zambia","Zimbabwe",
]);

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

const ALLOWED_ORIGINS = [
  "https://meetzo.online",
  "https://www.meetzo.online",
  "http://localhost:3000",
  "http://localhost:3001",
  "http://localhost",
  "https://localhost",
  "capacitor://localhost",
  "ionic://localhost",
];

// Free tier gets 3 matches per calendar month; premium is unlimited.
const FREE_MATCHES_PER_MONTH = 3;
// Free tier gets 10 normal likes per day (resets daily); premium is unlimited.
const FREE_DAILY_LIKES = 10;
// Free tier gets 7 Super Likes per week (strictly non-accumulating, no rollover); premium has 5/week or VIP.
// Weekly Super Like grant for paid members (Super Likes are Premium-only).
const PAID_WEEKLY_SUPER_LIKES = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Hardening layer — structured logging, request plumbing, validation helpers
// ---------------------------------------------------------------------------

function nowIso(): string {
  return new Date().toISOString();
}

// Structured JSON logs (one line per event) so Workers Logs stay queryable.
function logJson(level: "info" | "warn" | "error", event: string, fields: Record<string, unknown> = {}): void {
  try {
    console.log(JSON.stringify({ level, event, ts: nowIso(), ...fields }));
  } catch { /* logging must never throw */ }
}

// Constant-time string comparison for shared secrets.
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Clamp a user-supplied limit: NaN/undefined/garbage → default; clamp to [1, max].
function clampLimit(raw: string | null, def: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return def;
  return Math.max(1, Math.min(Math.trunc(n), max));
}

class BadRequest extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// Read a JSON body with an explicit byte budget and a content-type check.
// content-length is advisory only — the parsed buffer is hard-capped.
async function readJson(request: Request, maxBytes = 1_000_000): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new BadRequest("Content-Type must be application/json", 415);
  }
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BadRequest("Payload too large", 413);
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new BadRequest("Payload too large", 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new BadRequest("Invalid JSON body", 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BadRequest("Invalid JSON body", 400);
  }
  return parsed as Record<string, unknown>;
}

// Read a JSON body with an explicit byte budget. Unlike readJson it does not
// force Content-Type (several internal clients send text/plain) but it still
// hard-caps the buffer, so no route can be fed an unbounded payload.
async function boundedJson(request: Request, maxBytes = 256_000): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BadRequest("Payload too large", 413);
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) throw new BadRequest("Payload too large", 413);
  if (buf.byteLength === 0) throw new BadRequest("Invalid JSON body", 400);
  try {
    return JSON.parse(new TextDecoder().decode(buf));
  } catch {
    throw new BadRequest("Invalid JSON body", 400);
  }
}

// Photo uploads: sniff magic bytes so a client-declared Content-Type can never
// be used to store arbitrary content on the public R2 bucket.
function sniffImageType(buf: ArrayBuffer): { ext: string; contentType: string } | null {
  const b = new Uint8Array(buf.slice(0, 16));
  const startsWith = (...sig: number[]) => sig.every((v, i) => b[i] === v);
  if (startsWith(0xff, 0xd8, 0xff)) return { ext: "jpg", contentType: "image/jpeg" };
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { ext: "png", contentType: "image/png" };
  if (startsWith(0x47, 0x49, 0x46, 0x38, 0x37, 0x61)) return { ext: "gif", contentType: "image/gif" };
  if (startsWith(0x47, 0x49, 0x46, 0x38, 0x39, 0x61)) return { ext: "gif", contentType: "image/gif" };
  // WebP: "RIFF" <size> "WEBP"
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { ext: "webp", contentType: "image/webp" };
  }
  return null;
}

// Public photo URLs may only point at platform-controlled hosts (own R2
// bucket or the site itself) — no arbitrary third-party image hosting.
function isAllowedPhotoUrl(value: unknown, env: Env): value is string {
  if (typeof value !== "string" || !value) return false;
  if (value.length > 2048 || !value.startsWith("https://")) return false;
  let r2Host = "";
  try {
    const fallback = "https://pub-7bb9da87a52a46ff9b058c9269ee2d6b.r2.dev";
    r2Host = new URL(env.R2_PUBLIC_URL || fallback).hostname;
  } catch { /* ignore */ }
  try {
    const host = new URL(value).hostname;
    return (
      host === "meetzo.online" ||
      host === "www.meetzo.online" ||
      host === r2Host
    );
  } catch { return false; }
}

function monthStartIso(): string {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

// Resets a free user's daily likes quota (10 likes per day, resets every calendar day).
async function resetDailyLikesIfDue(db: D1Database, uid: string): Promise<void> {
  const row = await db.prepare("SELECT daily_likes_reset FROM profiles WHERE uid = ?").bind(uid).first<{ daily_likes_reset: string | null }>();
  const today = new Date().toISOString().slice(0, 10);
  const resetDate = row?.daily_likes_reset ? row.daily_likes_reset.slice(0, 10) : "";
  if (today !== resetDate) {
    await db.prepare("UPDATE profiles SET likes_remaining = ?, daily_likes_reset = ? WHERE uid = ?")
      .bind(FREE_DAILY_LIKES, new Date().toISOString(), uid).run();
  }
}

// Resets the weekly Super Like quota on a rolling 7-day cycle. Paid members
// get PAID_WEEKLY_SUPER_LIKES (5) every week; free accounts always stay at 0 —
// Super Likes are a Premium-only feature. Strictly non-accumulating (never
// rolls over or adds up).
async function resetWeeklySuperLikesIfDue(db: D1Database, uid: string): Promise<void> {
  const row = await db.prepare("SELECT plan_tier, premium_status, premium_expires_at, super_likes_remaining, super_likes_reset FROM profiles WHERE uid = ?").bind(uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null; super_likes_remaining: number | null; super_likes_reset: string | null }>();
  if (!row) return;
  const resetAt = row.super_likes_reset ? new Date(row.super_likes_reset).getTime() : 0;
  const now = Date.now();
  if (!resetAt || now - resetAt >= WEEK_MS) {
    // Lapsed plans get no weekly grant, and a reset must never wipe Super
    // Like top-up packs the user paid for.
    const grant = isPremiumActive(row) ? PAID_WEEKLY_SUPER_LIKES : 0;
    const next = Math.max(row.super_likes_remaining ?? 0, grant);
    await db.prepare("UPDATE profiles SET super_likes_remaining = ?, super_likes_reset = ? WHERE uid = ?")
      .bind(next, new Date().toISOString(), uid).run();
  }
}

type QuotaColumn = "likes_remaining" | "super_likes_remaining";

/**
 * Atomically reserves one unit of a quota. Two concurrent swipes can no longer
 * both pass a SELECT check and overspend: only the statement whose
 * `COALESCE(col, 0) > 0` still holds decrements.
 */
async function claimQuota(db: D1Database, uid: string, column: QuotaColumn): Promise<boolean> {
  const res = await db.prepare(
    `UPDATE profiles SET ${column} = COALESCE(${column}, 0) - 1 WHERE uid = ? AND COALESCE(${column}, 0) > 0`
  ).bind(uid).run();
  return Boolean(res.meta.changes);
}

async function refundQuota(db: D1Database, uid: string, column: QuotaColumn): Promise<void> {
  await db.prepare(`UPDATE profiles SET ${column} = COALESCE(${column}, 0) + 1 WHERE uid = ?`).bind(uid).run();
}

async function readQuota(db: D1Database, uid: string, column: QuotaColumn): Promise<number> {
  const row = await db.prepare(`SELECT ${column} AS v FROM profiles WHERE uid = ?`).bind(uid).first<{ v: number | null }>();
  return Math.max(0, row?.v ?? 0);
}

// Single source of truth for "does this user currently hold premium".
// Checks tier + status + EXPIRY so lapsed subscriptions stop working.
function isPremiumActive(row: { plan_tier?: string | null; premium_status?: string | null; premium_expires_at?: string | null } | null | undefined): boolean {
  if (!row || row.plan_tier === "free" || row.premium_status !== "active") return false;
  if (row.premium_expires_at) {
    const exp = new Date(row.premium_expires_at).getTime();
    if (!Number.isFinite(exp) || exp <= Date.now()) return false;
  }
  return true;
}

// Sliding-window rate limiter backed by the rate_limits table.
// Atomic upsert: a single statement rolls the window and counts, so
// concurrent bursts cannot overshoot. Fails open (with a log) so a D1
// hiccup never blocks legitimate traffic.
async function checkRateLimit(db: D1Database, key: string, max: number, windowSeconds: number): Promise<boolean> {
  try {
    const nowStamp = nowIso();
    const cutoff = new Date(Date.now() - windowSeconds * 1000).toISOString();
    await db.prepare(
      `INSERT INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END`
    ).bind(key, nowStamp, cutoff, cutoff, nowStamp).run();
    const r = await db.prepare("SELECT count, window_start FROM rate_limits WHERE key = ?").bind(key)
      .first<{ count: number; window_start: string }>();
    if (!r) return true;
    if (r.window_start <= cutoff) return true; // window just rolled over
    return r.count <= max;
  } catch (e) {
    logJson("warn", "rate_limit_error", { key: key.slice(0, 80), err: String(e) });
    return true; // availability must not block legitimate traffic
  }
}

// Escape LIKE wildcards in user input so % and _ match literally.
function escapeLike(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

// Boost counts only while its expiry is in the future.
function isBoostActive(row: { boost_active?: number | null; boost_expires_at?: string | null } | null | undefined): boolean {
  if (!row?.boost_active) return false;
  if (!row.boost_expires_at) return true;
  const exp = new Date(row.boost_expires_at).getTime();
  return Number.isFinite(exp) && exp > Date.now();
}

// Atomically consumes one unit of the user's monthly free-match quota.
// The conditional UPDATE is the enforcer: under concurrency exactly one
// racer gets changes > 0 for the last slot. Returns true when a slot was
// consumed (or the user is premium).
async function consumeFreeMatchQuota(db: D1Database, uid: string, isPremium: boolean): Promise<boolean> {
  if (isPremium) return true;
  const monthStart = monthStartIso();
  const nowStamp = nowIso();
  // 1) Window rollover: the stored reset marker predates this month.
  const rolled = await db.prepare(
    `UPDATE profiles SET matches_used_month = 1, matches_reset_at = ?
     WHERE uid = ? AND (matches_reset_at IS NULL OR matches_reset_at < ?)`
  ).bind(nowStamp, uid, monthStart).run();
  if ((rolled.meta.changes ?? 0) > 0) return true;
  // 2) Within the window: consume one slot only while below the cap.
  const bumped = await db.prepare(
    `UPDATE profiles SET matches_used_month = COALESCE(matches_used_month, 0) + 1
     WHERE uid = ? AND COALESCE(matches_used_month, 0) < ?`
  ).bind(uid, FREE_MATCHES_PER_MONTH).run();
  return (bumped.meta.changes ?? 0) > 0;
}

// Atomic quota read: how many of this month's free matches the user has
// already consumed (mirrors the reset rule in consumeFreeMatchQuota).
async function freeMatchesUsedThisMonth(db: D1Database, uid: string): Promise<number> {
  const row = await db.prepare("SELECT matches_used_month, matches_reset_at FROM profiles WHERE uid = ?").bind(uid)
    .first<{ matches_used_month: number | null; matches_reset_at: string | null }>();
  if (!row) return 0;
  if (!row.matches_reset_at || row.matches_reset_at < monthStartIso()) return 0;
  return row.matches_used_month ?? 0;
}

// Creates the match row for a mutual like. The free monthly cap is enforced
// by an atomic quota UPDATE before the insert, so parallel swipes cannot
// overshoot it (the old check-after-insert pattern could).
async function tryCreateMatch(env: Env, authUid: string, targetUid: string, isPremium: boolean): Promise<boolean> {
  const [u1, u2] = [authUid, targetUid].sort();
  const matchId = `${u1}_${u2}`;
  // Already matched (double tap / concurrent swipes): never charge the free
  // monthly quota twice for the same pair.
  const existing = await env.DB.prepare("SELECT 1 AS x FROM matches WHERE id = ?").bind(matchId).first();
  if (existing) return true;
  if (!(await consumeFreeMatchQuota(env.DB, authUid, isPremium))) return false;
  const stamp = nowIso();
  // A brand-new match has no messages yet → no unread state. Marking both
  // users unread pushed fresh matches into "Conversations" with a fake
  // "new message" preview instead of the New Matches row.
  const ins = await env.DB.prepare(
    "INSERT OR IGNORE INTO matches (id, users, created_at, unread_by) VALUES (?, ?, ?, ?)"
  ).bind(matchId, JSON.stringify([u1, u2]), stamp, "[]").run();
  if (!ins.meta.changes) {
    // Lost a concurrency race — refund the quota unit consumed above.
    await env.DB.prepare("UPDATE profiles SET matches_used_month = MAX(0, COALESCE(matches_used_month, 0) - 1) WHERE uid = ?").bind(authUid).run();
    return true;
  }
  // Dual-write the participants index (backfilled in migration 0017) so match
  // lookups no longer need a json_each full-table scan.
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO match_participants (uid, match_id) VALUES (?, ?)").bind(u1, matchId),
      env.DB.prepare("INSERT OR IGNORE INTO match_participants (uid, match_id) VALUES (?, ?)").bind(u2, matchId),
    ]);
  } catch (e) {
    logJson("warn", "match_participants_write_failed", { matchId, err: String(e) });
  }
  return true;
}

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  // Vercel preview deployments of this project (meetzo-<hash>-<team>). The
  // project label must begin with "meetzo"; a bare `includes("meetzo")` check
  // also matched unrelated projects such as "evil-meetzo-clone".
  try {
    const host = new URL(origin).hostname;
    if (/^meetzo(?:-[a-z0-9-]+)?\.vercel\.app$/.test(host)) return true;
  } catch { /* not a URL */ }
  return false;
}

function corsHeaders(origin: string | null): Record<string, string> {
  // Bearer-token auth only (the client never sends cookies), so credentials
  // must stay off: a wildcarded ACAO + Allow-Credentials would let any allowed
  // host read cookie-authenticated responses if that ever changes.
  if (origin && isAllowedOrigin(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Internal-Secret, x-internal-secret, Accept, Origin, X-Requested-With, Cache-Control",
      "Access-Control-Max-Age": "86400",
      "Vary": "Origin",
    };
  }
  return {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Internal-Secret, x-internal-secret",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200, origin: string | null = null): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(origin),
    },
  });
}

function err(message: string, status = 400, origin: string | null = null): Response {
  return json({ error: message }, status, origin);
}

// ---------------------------------------------------------------------------
// Firebase ID token verification — local RS256 verify using Google JWKS,
// with Google tokeninfo fallback. No external dependency for normal operation.
// ---------------------------------------------------------------------------

let googleJwks: { keys: Map<string, CryptoKey>; ts: number } | null = null;
const JWKS_TTL = 3600_000;

async function getJwkKey(kid: string): Promise<CryptoKey | null> {
  if (googleJwks && Date.now() - googleJwks.ts < JWKS_TTL) {
    const k = googleJwks.keys.get(kid);
    if (k) return k;
  }
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeout = controller ? setTimeout(() => controller.abort(), 4000) : null;
    const res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", {
      signal: controller?.signal,
    });
    if (timeout) clearTimeout(timeout);
    if (!res.ok) return null;
    const data = (await res.json()) as { keys: Array<{ kid: string; kty: string; n: string; e: string; alg: string }> };
    const keys = new Map<string, CryptoKey>();
    for (const jwk of data.keys) {
      try {
        const key = await crypto.subtle.importKey(
          "jwk",
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig" },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          true,
          ["verify"]
        );
        keys.set(jwk.kid, key);
      } catch { /* skip bad key */ }
    }
    googleJwks = { keys, ts: Date.now() };
    return keys.get(kid) ?? null;
  } catch {
    return null;
  }
}

function b64UrlDecode(b64url: string): Uint8Array<ArrayBuffer> {
  let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface VerifiedToken {
  uid: string;
  email?: string;
}

async function verifyFirebaseToken(token: string, projectId: string): Promise<VerifiedToken | null> {
  // Primary: local RS256 signature verification (no external call per request)
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s) return null;
    const header = JSON.parse(new TextDecoder().decode(b64UrlDecode(h))) as { kid?: string; alg?: string };
    if (header.alg !== "RS256" || !header.kid) return null;
    const key = await getJwkKey(header.kid);
    if (!key) return null;
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, b64UrlDecode(s), new TextEncoder().encode(`${h}.${p}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64UrlDecode(p))) as { aud?: string; sub?: string; exp?: number; iat?: number; email?: string; iss?: string };
    if (payload.aud !== projectId || !payload.sub) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (payload.exp && payload.exp * 1000 < Date.now()) return null;
    if (payload.iat && payload.iat * 1000 > Date.now() + 60000) return null; // reject future-issued tokens
    return { uid: payload.sub, email: payload.email };
  } catch {
    // Fallback: Google tokeninfo
    try {
      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timeout = controller ? setTimeout(() => controller.abort(), 4000) : null;
      const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${token}`, {
        signal: controller?.signal,
      });
      if (timeout) clearTimeout(timeout);
      if (!res.ok) return null;
      const data = (await res.json()) as { aud?: string; sub?: string; email?: string };
      if (data.aud !== projectId || !data.sub) return null;
      return { uid: data.sub, email: data.email };
    } catch {
      return null;
    }
  }
}

// Short-lived ban cache: one D1 read per uid per minute instead of one per
// authenticated request. A ban takes effect within 60s on existing isolates.
const banCache = new Map<string, { banned: boolean; at: number }>();
async function isAccountBanned(env: Env, uid: string): Promise<boolean> {
  const cached = banCache.get(uid);
  if (cached && Date.now() - cached.at < 60_000) return cached.banned;
  let banned = false;
  try {
    const row = await env.DB.prepare("SELECT moderation_status FROM profiles WHERE uid = ?")
      .bind(uid).first<{ moderation_status: string | null }>();
    banned = row?.moderation_status === "banned";
  } catch {
    // Fail open on a DB hiccup — availability beats a false ban.
    return false;
  }
  if (banCache.size > 5000) banCache.clear();
  banCache.set(uid, { banned, at: Date.now() });
  return banned;
}

async function requireAuth(
  request: Request,
  env: Env,
  opts: { allowBanned?: boolean } = {}
): Promise<{ uid: string; origin: string; email?: string } | Response> {
  const origin = request.headers.get("origin") || "*";
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!token) {
    console.error("No auth token provided");
    return err("Unauthorized — no token", 401, origin);
  }
  const verified = await verifyFirebaseToken(token, env.FIREBASE_PROJECT_ID);
  if (!verified) {
    console.error("Token verification failed");
    return err("Invalid token", 401, origin);
  }
  if (!opts.allowBanned && (await isAccountBanned(env, verified.uid))) {
    return err("Account suspended — contact support or file an appeal.", 403, origin);
  }
  return { uid: verified.uid, email: verified.email, origin };
}

// Admin routes accept ONLY a verified Firebase identity that holds a console
// role: env-listed owners (ADMIN_UIDS) plus D1-granted admins / managers /
// viewers. INTERNAL_SECRET is a machine-to-machine credential shared with
// multiple internal callers (Vercel routes, chat worker) and must never
// grant admin.
type AdminRole = "owner" | "admin" | "manager" | "viewer";

const ROLE_RANK: Record<AdminRole, number> = { viewer: 1, manager: 2, admin: 3, owner: 4 };

let adminRolesTableReady = false;
async function ensureAdminRolesTable(env: Env): Promise<void> {
  if (adminRolesTableReady) return;
  try {
    await env.DB.prepare(
      `CREATE TABLE IF NOT EXISTS admin_roles (
         uid TEXT PRIMARY KEY,
         role TEXT NOT NULL,
         email TEXT,
         granted_by TEXT,
         granted_at TEXT,
         updated_at TEXT
       )`
    ).run();
    adminRolesTableReady = true;
  } catch (e) {
    console.warn("admin_roles table unavailable:", e);
  }
}

function envOwnerUids(env: Env): string[] {
  return (env.ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean);
}

async function getAdminRole(env: Env, uid: string): Promise<AdminRole | null> {
  if (envOwnerUids(env).includes(uid)) return "owner";
  try {
    await ensureAdminRolesTable(env);
    const row = await env.DB.prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(uid).first<{ role: string }>();
    const role = row?.role as AdminRole | undefined;
    if (role && role in ROLE_RANK) return role;
  } catch {
    // Table missing / DB hiccup: no granted role (fail closed).
  }
  return null;
}

async function requireRole(request: Request, env: Env, minRank: number): Promise<{ uid: string; origin: string; role: AdminRole } | Response> {
  const auth = await requireAuth(request, env);
  if (auth instanceof Response) return auth;
  const role = await getAdminRole(env, auth.uid);
  if (!role || ROLE_RANK[role] < minRank) return err("Forbidden — insufficient admin role", 403, auth.origin);
  return { uid: auth.uid, origin: auth.origin, role };
}

// Any console role (viewer+): read-only endpoints.
const requireAdmin = (request: Request, env: Env) => requireRole(request, env, 1);
// Moderation mutations (manager+): reports, appeals, feedback, bans, verifications.
const requireModerator = (request: Request, env: Env) => requireRole(request, env, 2);
// Team & access management (owner only).
const requireOwner = (request: Request, env: Env) => requireRole(request, env, 4);

/**
 * Console roles at `admin` and above may see account PII (email, push
 * credentials, Telegram handles). Viewers and managers get operational data
 * only so a read-only/limited console account cannot exfiltrate contact
 * details or hijack a user's push subscription.
 */
function adminSeesSensitive(role: AdminRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK.admin;
}

// ---------------------------------------------------------------------------
// Web Push (VAPID JWT + aes128gcm payload encryption, WebCrypto only)
// ---------------------------------------------------------------------------

function b64urlEncode(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecodeRaw(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function requireInternal(request: Request, env: Env): boolean {
  const secret = request.headers.get("x-internal-secret");
  return Boolean(secret && env.INTERNAL_SECRET && safeEqual(secret, env.INTERNAL_SECRET));
}

async function notifyTelegramMatch(env: Env, uidA: string, uidB: string, isSuperLike = false): Promise<void> {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return;

  try {
    const profiles = await env.DB.prepare(
      "SELECT uid, full_name, telegram_username, telegram_visible FROM profiles WHERE uid IN (?, ?)"
    ).bind(uidA, uidB).all<{ uid: string; full_name: string | null; telegram_username: string | null; telegram_visible: number | null }>();
    const byUid = new Map(rows(profiles).map((p) => [p.uid, p]));
    const chatByUid = new Map<string, number>();
    // Resolve the two owners explicitly so malformed state never blocks the match.
    const links = await env.DB.prepare(
      "SELECT p.uid, s.state FROM profiles p JOIN telegram_state s ON s.telegram_id = p.telegram_id WHERE p.uid IN (?, ?)"
    ).bind(uidA, uidB).all<{ uid: string; state: string }>();
    for (const link of rows(links)) {
      try {
        // Respect /logout: a chat that explicitly logged out must never get
        // match pages, even if a stale profile link still exists.
        const state = JSON.parse(link.state) as { chatId?: number; loggedOut?: boolean };
        if (typeof state.chatId === "number" && state.loggedOut !== true) chatByUid.set(link.uid, state.chatId);
      } catch { /* ignore malformed state */ }
    }

    const send = async (chatId: number, recipientUid: string, senderUid: string) => {
      const recipient = byUid.get(recipientUid);
      const sender = byUid.get(senderUid);
      const senderName = sender?.full_name || "Someone";
      const recipientLink = sender?.telegram_visible !== 0 && sender?.telegram_username
        ? `https://t.me/${sender.telegram_username}`
        : "They have not enabled direct Telegram contact.";
      const text = `${isSuperLike ? "⭐ " : ""}It's a match!\n\n${senderName} liked you back.\n\nDirect contact: ${recipientLink}\n\nYou can also open your Meetzo web/app chat.`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      try {
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chatId, text }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    };

    const chatA = chatByUid.get(uidA);
    const chatB = chatByUid.get(uidB);
    if (chatA) await send(chatA, uidA, uidB);
    if (chatB) await send(chatB, uidB, uidA);
  } catch (error) {
    // Match creation must never fail because Telegram is unavailable.
    console.error("Telegram match notification failed", error);
  }
}


async function hkdf(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm as unknown as BufferSource, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as unknown as BufferSource, info: info as unknown as BufferSource }, key, length * 8);
  return new Uint8Array(bits);
}

interface VapidKeys { publicKey: string; privateKey: CryptoKey }

async function importVapidKeys(env: Env): Promise<VapidKeys | null> {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null;
  try {
    const pub = b64urlDecodeRaw(env.VAPID_PUBLIC_KEY);
    if (pub.length !== 65 || pub[0] !== 4) return null;
    const x = b64urlEncode(pub.slice(1, 33));
    const y = b64urlEncode(pub.slice(33, 65));
    const privateKey = await crypto.subtle.importKey(
      "jwk", { kty: "EC", crv: "P-256", x, y, d: env.VAPID_PRIVATE_KEY },
      { name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]
    );
    return { publicKey: env.VAPID_PUBLIC_KEY, privateKey };
  } catch {
    return null;
  }
}

async function signVapidJwt(privateKey: CryptoKey, audience: string): Promise<string> {
  const header = b64urlEncode(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const now = Math.floor(Date.now() / 1000);
  const payload = b64urlEncode(JSON.stringify({ aud: audience, exp: now + 12 * 60 * 60, sub: "mailto:no-reply@meetzo.online" }));
  const input = `${header}.${payload}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, new TextEncoder().encode(input));
  return `${input}.${b64urlEncode(new Uint8Array(sig))}`;
}

async function encryptPushPayload(plaintext: string, p256dh: string, authSecret: string): Promise<Uint8Array> {
  const clientPub = b64urlDecodeRaw(p256dh);
  const auth = b64urlDecodeRaw(authSecret);
  const ecdh = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const clientKey = await crypto.subtle.importKey(
    "jwk",
    { kty: "EC", crv: "P-256", x: b64urlEncode(clientPub.slice(1, 33)), y: b64urlEncode(clientPub.slice(33, 65)) },
    { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, ecdh.privateKey, 256));

  const ephemeralPub = new Uint8Array(await crypto.subtle.exportKey("raw", ecdh.publicKey));

  const prkInfo = new Uint8Array(13 + 1 + 65 + 65);
  prkInfo.set(new TextEncoder().encode("WebPush: info\0"), 0);
  prkInfo.set(clientPub, 14);
  prkInfo.set(ephemeralPub, 14 + 65);

  const ikm = await hkdf(shared, auth, prkInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cekInfo = new TextEncoder().encode("Content-Encoding: aes128gcm\0");
  const nonceInfo = new TextEncoder().encode("Content-Encoding: nonce\0");
  
  const cek = await hkdf(ikm, salt, cekInfo, 16);
  const nonce = await hkdf(ikm, salt, nonceInfo, 12);


  const rs = 4096;
  const header = new Uint8Array(16 + 4 + 1 + ephemeralPub.length);
  header.set(salt, 0);
  header.set([(rs >> 24) & 0xff, (rs >> 16) & 0xff, (rs >> 8) & 0xff, rs & 0xff], 16);
  header.set([ephemeralPub.length], 20);
  header.set(ephemeralPub, 21);

  const pt = new TextEncoder().encode(plaintext);
  const pad = (16 - ((pt.length + 1) % 16)) % 16;
  const padded = new Uint8Array(pt.length + 1 + pad);
  padded.set(pt, 0);
  padded[pt.length] = 2;

  const aesKey = await crypto.subtle.importKey("raw", cek as unknown as BufferSource, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as unknown as BufferSource, additionalData: header as unknown as BufferSource, tagLength: 128 }, aesKey, padded));
  const body = new Uint8Array(header.length + ciphertext.length);
  body.set(header, 0);
  body.set(ciphertext, header.length);
  return body;
}

interface PushSubscriptionLike { endpoint: string; keys: { p256dh: string; auth: string } }

// Only real Web Push services may be contacted with a stored subscription.
// `push_subscription` is user-writable, so without this an account could point
// it at internal/metadata hosts and turn the sender into an SSRF proxy.
function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:") return false;
    const h = u.hostname;
    return h === "fcm.googleapis.com"
      || h === "android.googleapis.com"
      || h === "web.push.apple.com"
      || h.endsWith(".push.services.mozilla.com")
      || h.endsWith(".notify.windows.com")
      || h.endsWith(".wns.windows.com");
  } catch {
    return false;
  }
}

// Returns 200 on success, 404/410 when the subscription is dead, 0 on failure.
async function sendWebPush(env: Env, sub: PushSubscriptionLike, title: string, body: string, url: string): Promise<number> {
  try {
    if (!isAllowedPushEndpoint(sub?.endpoint)) return 0;
    const keys = await importVapidKeys(env);
    if (!keys) return 0;
    const aud = new URL(sub.endpoint).origin;
    const jwt = await signVapidJwt(keys.privateKey, aud);
    const payload = await encryptPushPayload(JSON.stringify({ title, body, data: { url } }), sub.keys.p256dh, sub.keys.auth);
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        Authorization: `vapid t=${jwt}, k=${keys.publicKey}`,
        TTL: "86400",
        "Content-Encoding": "aes128gcm",
      },
      body: payload as unknown as BodyInit,
    });
    return res.status;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// D1 helpers
// ---------------------------------------------------------------------------

function row<T = Record<string, unknown>>(result: D1Result<T> | null | undefined): T | null {
  return result?.results?.[0] ?? null;
}

function rows<T = Record<string, unknown>>(result: D1Result<T> | null | undefined): T[] {
  return result?.results || [];
}

// ---------------------------------------------------------------------------
// Profile helpers
// ---------------------------------------------------------------------------

interface ProfileRow {
  uid: string; email: string | null; full_name: string | null; age: number | null;
  gender: string | null; looking_for: string | null; age_min: number | null; age_max: number | null;
  bio: string | null; location: string | null; city: string | null;
  latitude: number | null; longitude: number | null; height: number | null;
  occupation: string | null; education: string | null;
  interests: string | null; photos: string | null;
  verified: string | null; verified_photo_url: string | null;
  incognito: number | null; referral_code: string | null; referred_by: string | null;
  fcm_token: string | null; push_subscription: string | null;
  smoking: string | null; drinking: string | null; exercise: string | null;
  diet: string | null; chronotype: string | null; kids: string | null;
  politics: string | null; religion: string | null; ethnicity: string | null;
  languages: string | null; zodiac: string | null; favorites: string | null;
  verified_photo: number | null; plan_tier: string | null;
  premium_status: string | null; premium_expires_at: string | null;
  boost_active: number | null; boost_expires_at: string | null;
  moderation_status: string | null; likes_remaining: number | null;
  daily_likes_reset: string | null;
  super_likes_remaining: number | null; super_likes_reset: string | null;
  compliments_remaining: number | null;
  public_key: string | null; last_seen_at: string | null;
  created_at: string | null; updated_at: string | null;
  locale: string | null; notification_prefs: string | null;
  icebreaker_question: string | null; icebreaker_answer: string | null;
  telegram_id: string | null; telegram_username: string | null;
  telegram_visible: number | null;
}

function parseJsonArray(val: string | null): string[] {
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

// Whitelist of columns that exist in the D1 `profiles` table. Any other key
// (distance_km, derived fields, unknown keys) is dropped on write.
const PROFILE_COLUMNS = new Set([
  "uid", "email", "full_name", "age", "gender", "looking_for", "age_min",
  "age_max", "bio", "location", "city", "latitude", "longitude", "height",
  "occupation", "education", "interests", "photos", "verified",
  "verified_photo_url", "incognito", "referral_code", "referred_by",
  "fcm_token", "push_subscription", "smoking", "drinking", "exercise",
  "diet", "chronotype", "kids", "politics", "religion", "ethnicity",
  "languages", "zodiac", "favorites", "verified_photo", "plan_tier",
  "premium_status", "premium_expires_at", "boost_active", "boost_expires_at",
  "moderation_status", "likes_remaining", "daily_likes_reset",
  "super_likes_remaining", "super_likes_reset", "compliments_remaining", "public_key",
  "last_seen_at", "created_at", "updated_at", "locale", "notification_prefs",
  "icebreaker_question", "icebreaker_answer",
  "telegram_id", "telegram_username", "telegram_visible",
]);

// Protected fields that can ONLY be written by backend billing, admin, or internal operations.
// referred_by is server-set by /api/referral/apply (one-use) — never user-writable.
const FORBIDDEN_PROFILE_WRITE_COLUMNS = new Set([
  "plan_tier",
  "premium_status",
  "premium_expires_at",
  "boost_active",
  "boost_expires_at",
  "moderation_status",
  "likes_remaining",
  "daily_likes_reset",
  "super_likes_remaining",
  "super_likes_reset",
  "compliments_remaining",
  "verified",
  "referred_by",
  "email",
  "created_at",
  "updated_at",
  // last_seen_at stays forbidden for direct writes; the POST handler
  // server-stamps it via the lastSeenAt heartbeat special case.
  "last_seen_at",
]);

function mapProfile(r: ProfileRow, isOwnerOrAdmin = true) {
  // Public payloads must not advertise an expired subscription. Owners keep the
  // raw tier/status so the billing UI can show "renew"; everyone else only sees
  // premium when the entitlement is still active right now.
  const publicPremium = isPremiumActive(r);
  return {
    uid: r.uid,
    email: isOwnerOrAdmin ? r.email : null,
    fullName: r.full_name ?? "",
    age: r.age,
    gender: r.gender,
    lookingFor: r.looking_for ?? "everyone",
    ageMin: r.age_min ?? 18,
    ageMax: r.age_max ?? 60,
    bio: r.bio ?? "",
    location: r.location ?? "",
    city: r.city ?? "",
    // Strangers get fuzzed coordinates (~1km grid): exact GPS is only for
    // the owner. Relative distance is still computed from exact values.
    latitude: isOwnerOrAdmin ? r.latitude : (typeof r.latitude === "number" ? Math.round(r.latitude * 100) / 100 : r.latitude),
    longitude: isOwnerOrAdmin ? r.longitude : (typeof r.longitude === "number" ? Math.round(r.longitude * 100) / 100 : r.longitude),
    height: r.height,
    occupation: r.occupation ?? "",
    education: r.education ?? "",
    interests: parseJsonArray(r.interests),
    photos: parseJsonArray(r.photos),
    verified: r.verified ?? "unverified",
    verifiedPhotoUrl: isOwnerOrAdmin ? r.verified_photo_url : null,
    incognito: isOwnerOrAdmin ? (isPremiumActive(r) && Boolean(r.incognito)) : false,
    referralCode: isOwnerOrAdmin ? r.referral_code : null,
    referredBy: isOwnerOrAdmin ? r.referred_by : null,
    fcmToken: isOwnerOrAdmin ? r.fcm_token : null,
    pushSubscription: isOwnerOrAdmin ? r.push_subscription : null,
    smoking: r.smoking ?? "prefer_not_to_say",
    drinking: r.drinking ?? "prefer_not_to_say",
    exercise: r.exercise ?? "sometimes",
    diet: r.diet ?? "omnivore",
    chronotype: r.chronotype ?? "unsure",
    kids: r.kids ?? "not_sure",
    politics: r.politics ?? "not_political",
    religion: r.religion ?? "prefer_not_to_say",
    ethnicity: r.ethnicity ?? "prefer_not_to_say",
    languages: parseJsonArray(r.languages),
    zodiac: r.zodiac ?? "aries",
    favorites: parseJsonArray(r.favorites),
    verifiedPhoto: Boolean(r.verified_photo),
    planTier: isOwnerOrAdmin || publicPremium ? (r.plan_tier ?? "free") : "free",
    premiumStatus: isOwnerOrAdmin ? (r.premium_status ?? "inactive") : (publicPremium ? "active" : "inactive"),
    premiumExpiresAt: isOwnerOrAdmin ? r.premium_expires_at : null,
    boostActive: isBoostActive(r),
    boostExpiresAt: r.boost_expires_at ?? null,
    moderationStatus: isOwnerOrAdmin ? (r.moderation_status ?? "clear") : "clear",
    likesRemaining: isOwnerOrAdmin ? (r.likes_remaining ?? FREE_DAILY_LIKES) : null,
    dailyLikesReset: isOwnerOrAdmin ? r.daily_likes_reset : null,
    superLikesRemaining: isOwnerOrAdmin ? (r.super_likes_remaining ?? (isPremiumActive(r) ? PAID_WEEKLY_SUPER_LIKES : 0)) : null,
    superLikesReset: isOwnerOrAdmin ? r.super_likes_reset : null,
    complimentsRemaining: isOwnerOrAdmin ? (r.compliments_remaining ?? 0) : null,
    distanceKm: null as number | null,
    publicKey: r.public_key,
    lastSeenAt: r.last_seen_at,
    createdAt: r.created_at ?? new Date().toISOString(),
    updatedAt: r.updated_at ?? new Date().toISOString(),
    locale: isOwnerOrAdmin ? r.locale : null,
    notificationPrefs: isOwnerOrAdmin && r.notification_prefs ? (() => { try { return JSON.parse(r.notification_prefs); } catch { return null; } })() : null,
    icebreakerQuestion: r.icebreaker_question,
    icebreakerAnswer: r.icebreaker_answer,
    // Telegram link is private: only the owner sees it. Strangers never get
    // it from discover/profile reads — matches receive it through the bot
    // after mutual like (via /api/internal/telegram-contact).
    telegramId: isOwnerOrAdmin ? r.telegram_id : null,
    telegramUsername: isOwnerOrAdmin ? r.telegram_username : null,
    telegramVisible: isOwnerOrAdmin ? Boolean(r.telegram_visible ?? 1) : false,
  };
}

/**
 * Console view of a profile. Operational fields stay visible to every console
 * role, but contact/PII fields are trimmed unless the viewer is admin+.
 */
function mapProfileForConsole(r: ProfileRow, role: AdminRole) {
  const mapped = mapProfile(r, true);
  if (!adminSeesSensitive(role)) {
    mapped.email = null;
    mapped.fcmToken = null;
    mapped.pushSubscription = null;
    mapped.telegramId = null;
    mapped.telegramUsername = null;
    mapped.telegramVisible = false;
  }
  return mapped;
}

// ---------------------------------------------------------------------------
// Haversine distance
// ---------------------------------------------------------------------------

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

// ---------------------------------------------------------------------------
// Traffic analytics (admin "Analytics" tab)
// ---------------------------------------------------------------------------
// One row per API request, written fire-and-forget after the response is
// built. Analytics must never add latency or fail a request, so every error
// is swallowed. Health probes and CORS preflights are skipped — they are
// monitoring noise, not product traffic.
function recordTraffic(
  request: Request,
  env: Env,
  ctx: { waitUntil?: (p: Promise<unknown>) => void },
  status: number,
  ms: number,
): void {
  try {
    if (request.method === "OPTIONS") return;
    const path = new URL(request.url).pathname;
    if (path === "/" || path === "/health" || path === "/api/health" || path === "/api/health/deep" || path.startsWith("/health/")) return;
    const task = env.DB.prepare(
      "INSERT INTO traffic_log (method, path, status, country, ms, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
      .bind(
        request.method,
        path.slice(0, 120),
        status,
        (request.headers.get("CF-IPCountry") || "").slice(0, 8) || null,
        Math.max(0, Math.min(Math.round(ms), 600_000)),
        new Date().toISOString(),
      )
      .run()
      .catch(() => { /* analytics is best-effort */ });
    try {
      ctx?.waitUntil?.(task);
    } catch {
      /* no execution context (local dev) — the insert still runs */
    }
  } catch {
    /* never fail traffic because of analytics */
  }
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

/**
 * Purges every row owned by (or referencing) a uid, then the R2 photos.
 * Shared by the authenticated DELETE /api/account route and the internal
 * endpoint the web app uses so account deletion stays correct even when the
 * client crashes mid-flow. Safe to call twice.
 */
/**
 * Best-effort wipe of per-conversation Durable Object history. D1 rows alone
 * are not the whole conversation store, so unmatch/block/account deletion
 * must all call this.
 */
async function purgeChatHistory(env: Env, matchIds: string[]): Promise<void> {
  const ids = matchIds.filter(Boolean).slice(0, 500);
  if (!ids.length) return;
  const chatBase = (env.CHAT_PURGE_URL || "https://meetzo-chat-edge.gamermanoj1432.workers.dev").replace(/\/+$/, "");
  try {
    await fetch(`${chatBase}/internal/purge`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": env.INTERNAL_SECRET },
      body: JSON.stringify({ matchIds: ids }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (e) {
    logJson("warn", "chat_history_purge_failed", { count: ids.length, err: String(e) });
  }
}

async function purgeAccountData(env: Env, uid: string): Promise<void> {
  // Collect conversation ids first: the per-match Durable Objects hold the
  // authoritative chat history and must be wiped as well, not just D1 rows.
  let chatMatchIds: string[] = [];
  try {
    const rs = await env.DB.prepare(
      "SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)"
    ).bind(uid).all<{ id: string }>();
    chatMatchIds = rows(rs).map((r) => String(r.id)).filter(Boolean);
  } catch { /* schema missing — nothing to purge remotely */ }

  let telegramId: string | null = null;
  try {
    const prof = await env.DB.prepare("SELECT telegram_id FROM profiles WHERE uid = ?")
      .bind(uid).first<{ telegram_id: string | null }>();
    telegramId = prof?.telegram_id ?? null;
  } catch { /* column/table missing */ }

  await env.DB.batch([
    env.DB.prepare("DELETE FROM messages WHERE match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?))").bind(uid),
    env.DB.prepare("DELETE FROM messages WHERE sender_uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM likes WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM swipes WHERE swiper_uid = ? OR target_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM profile_views WHERE viewer_uid = ? OR target_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM compliments WHERE from_uid = ? OR to_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM login_logs WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM events WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM rate_limits WHERE key LIKE ?").bind(`%${uid}`),
    env.DB.prepare("DELETE FROM otps WHERE email IN (SELECT email FROM profiles WHERE uid = ?)").bind(uid),
    env.DB.prepare("DELETE FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(uid, uid),
    env.DB.prepare("DELETE FROM match_participants WHERE uid = ?").bind(uid),
    // The partner's participant row for every conversation we are deleting
    // must go too, otherwise their match list keeps a dangling entry.
    env.DB.prepare("DELETE FROM match_participants WHERE match_id IN (SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?))").bind(uid),
    env.DB.prepare("DELETE FROM feedback WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM payments WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM payment_fulfillments WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM appeals WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM admin_roles WHERE uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM email_log WHERE sender_uid = ?").bind(uid),
    env.DB.prepare("DELETE FROM matches WHERE EXISTS (SELECT 1 FROM json_each(users) WHERE value = ?)").bind(uid),
    env.DB.prepare("DELETE FROM profiles WHERE uid = ?").bind(uid),
  ]);

  // Telegram rows are keyed by the numeric Telegram id (plus PII/token drafts
  // in telegram_state), so they need the id captured before the profile row.
  if (telegramId) {
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM telegram_state WHERE telegram_id = ?").bind(telegramId),
        env.DB.prepare("DELETE FROM telegram_group_joins WHERE user_id = ?").bind(telegramId),
        env.DB.prepare("DELETE FROM telegram_group_admins WHERE user_id = ?").bind(telegramId),
      ]);
    } catch (e) {
      logJson("warn", "account_telegram_cleanup_failed", { uid, err: String(e) });
    }
  }

  // Best-effort: wipe the Durable Object message store for these matches.
  if (chatMatchIds.length) await purgeChatHistory(env, chatMatchIds);

  // Photo cleanup is best-effort: a missing R2 object must never keep the
  // account alive.
  try {
    const listed = await env.PHOTOS.list({ prefix: `${uid}/` });
    if (listed.objects.length) {
      await env.PHOTOS.delete(listed.objects.map((o) => o.key));
    }
  } catch (e) {
    logJson("warn", "account_r2_cleanup_failed", { uid, err: String(e) });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: { waitUntil?: (p: Promise<unknown>) => void } = {}): Promise<Response> {
    // Observability wrapper: attaches a correlation id and logs one
    // structured line per request (route, status, latency).
    const startedAt = Date.now();
    const requestId = crypto.randomUUID().slice(0, 8);
    const route = `${request.method} ${new URL(request.url).pathname}`;
    try {
      const response = await this.handleRequest(request, env, ctx);
      const ms = Date.now() - startedAt;
      logJson("info", "request", { requestId, route, status: response.status, ms });
      recordTraffic(request, env, ctx, response.status, ms);
      return response;
    } catch (e) {
      logJson("error", "request_failed", { requestId, route, err: e instanceof Error ? e.message : String(e), ms: Date.now() - startedAt });
      throw e;
    }
  },

  async handleRequest(request: Request, env: Env, ctx: { waitUntil?: (p: Promise<unknown>) => void } = {}): Promise<Response> {
    // Genuine CORS preflight: only answer OPTIONS when the browser asks for
    // access-control-request-method (prevents cache poisoning on plain GETs).
    if (request.method === "OPTIONS") {
      const acrMethod = request.headers.get("access-control-request-method");
      if (!acrMethod) return new Response(null, { status: 405 });
      return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    const origin = request.headers.get("origin");
    const requestId = crypto.randomUUID().slice(0, 8);

    // Fire-and-forget work (Telegram notifications, R2 cleanup) must never add
    // latency to the response.
    const background = (task: Promise<unknown>, label: string) => {
      void task.catch((e) => logJson("warn", "background_task_failed", { requestId, label, err: String(e) }));
      try {
        ctx?.waitUntil?.(task);
      } catch (e) {
        logJson("warn", "wait_unavailable", { requestId, label, err: String(e) });
      }
    };

    try {
      // ── Health check ──────────────────────────────────────────────────
      if (method === "GET" && (path === "/health" || path === "/")) {
        return json({ ok: true, service: "meetzo-api", version: "2.18.0" }, 200, origin);
      }

      // ── Profiles ──────────────────────────────────────────────────────
      if (method === "GET" && (path === "/api/profile" || path === "/api/profile/public")) {
        const targetUid = url.searchParams.get("uid");
        // Banned accounts may still read their own profile (moderation status)
        // and delete/appeal; every action route below stays blocked.
        const auth = await requireAuth(request, env, { allowBanned: true });
        // If unauthenticated but a targetUid is provided, allow public profile viewing for share links
        if (auth instanceof Response) {
          if (targetUid) {
            // Public share links must never expose a banned or incognito
            // profile. Discovery already filters on moderation_status; this
            // closes the direct-link bypass.
            const pubRow = await env.DB.prepare(
              "SELECT * FROM profiles WHERE uid = ? AND incognito = 0 AND moderation_status = 'clear'"
            ).bind(targetUid).first<ProfileRow>();
            return pubRow ? json(mapProfile(pubRow, false), 200, origin) : err("Profile not found", 404, origin);
          }
          return auth;
        }

        const effectiveUid = targetUid || auth.uid;
        const isOwner = effectiveUid === auth.uid;
        if (isOwner) {
          // Reset daily likes and weekly super likes for non-premium users
          const profile = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
          if (!isPremiumActive(profile)) {
            await resetDailyLikesIfDue(env.DB, auth.uid);
            await resetWeeklySuperLikesIfDue(env.DB, auth.uid);
            // A lapsed subscription must not keep the 99999 unlimited sentinel
            // granted while premium was active — but earned/referral likes
            // (a handful per referral) must survive the clamp.
            await env.DB.prepare("UPDATE profiles SET likes_remaining = ? WHERE uid = ? AND likes_remaining >= ?")
              .bind(FREE_DAILY_LIKES, auth.uid, 99999).run();
          }
        }
        const r = await env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(effectiveUid).first<ProfileRow>();
        if (!r) return err("Profile not found", 404, origin);
        if (!isOwner) {
          // Incognito profiles and blocked pairs are private even for signed-in
          // viewers; only the owner (or admin) may read them.
          const isAdmin = envOwnerUids(env).includes(auth.uid);
          if (!isAdmin && r.incognito) return err("Profile not found", 404, origin);
          // A suspended account's profile is not viewable by other users even
          // when they know the uid. The owner still receives their own row so
          // the moderation banner and appeal flow keep working.
          if (!isAdmin && r.moderation_status === "banned") return err("Profile not found", 404, origin);
          if (!isAdmin) {
            const blocked = await env.DB.prepare(
              "SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1"
            ).bind(auth.uid, effectiveUid, effectiveUid, auth.uid).first();
            if (blocked) return err("Profile not found", 404, origin);
          }
        }
        return json(mapProfile(r, isOwner), 200, origin);
      }

      if (method === "POST" && path === "/api/profile") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        // Coarse pre-read guard: presence heartbeats fire every 30 s
        // (~120/h per open client) — the strict edit budget below only
        // applies to real profile edits.
        if (!(await checkRateLimit(env.DB, `profile-post:${auth.uid}`, 600, 3600))) {
          return err("Too many profile updates. Please try again later.", 429, origin);
        }
        let body: Record<string, unknown>;
        try {
          // Generous budget: up to 9 base64 photos ride inside this payload.
          body = await readJson(request, 10_000_000);
        } catch (e) {
          if (e instanceof BadRequest) return err(e.message, e.status, origin);
          logJson("warn", "profile_body_read_failed", { uid: auth.uid, err: String(e) });
          return err("Invalid request body", 400, origin);
        }
        // Heartbeat-only writes (presence) skip the strict edit budget so
        // "Last seen …" keeps refreshing while clients stay open.
        const bodyKeys = Object.keys(body);
        const isHeartbeatOnly = bodyKeys.length > 0 && bodyKeys.every((k) => k === "lastSeenAt");
        if (!isHeartbeatOnly && !(await checkRateLimit(env.DB, `profile-write:${auth.uid}`, 10, 3600))) {
          return err("Too many profile updates. Please try again later.", 429, origin);
        }
        const snake: Record<string, unknown> = {};
        // referral_code is one-time: it can only be set when currently empty.
        const existingCodeRow = await env.DB.prepare("SELECT referral_code FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referral_code: string | null }>().catch(() => null);
        for (const [k, v] of Object.entries(body)) {
          const sk = k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
          if (v === undefined) continue;
          // Push credentials must be clearable on sign-out: otherwise the next
          // account on a shared device keeps receiving the previous user's
          // notification previews.
          if (v === null) {
            if (sk === "push_subscription" || sk === "fcm_token") snake[sk] = null;
            continue;
          }
          // Presence heartbeat: stamp SERVER time (never the client-supplied
          // value) — the only writer of this protected column.
          if (sk === "last_seen_at") {
            snake[sk] = nowIso();
            continue;
          }
          // Disallow write to protected columns or unknown keys
          if (!PROFILE_COLUMNS.has(sk) || FORBIDDEN_PROFILE_WRITE_COLUMNS.has(sk)) continue;
          // `location` is a COUNTRY field: only real countries may be written,
          // otherwise a city name pollutes discovery filters and admin lists.
          if (sk === "location") {
            if (typeof v !== "string" || !COUNTRY_SET.has(v.trim())) {
              logJson("warn", "profile_invalid_location", {
                uid: auth.uid,
                value: typeof v === "string" ? v.slice(0, 40) : typeof v,
              });
              continue;
            }
            snake[sk] = v.trim();
            continue;
          }
          if (sk === "verified" && v === "verified") continue; // Users cannot self-verify
          if (sk === "push_subscription") {
            // Never store a subscription the push sender would refuse (or
            // that points anywhere other than a real push service).
            if (typeof v !== "string" || v.length > 4000) continue;
            try {
              const s = JSON.parse(v) as PushSubscriptionLike;
              if (!s?.endpoint || !isAllowedPushEndpoint(s.endpoint)
                  || typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") continue;
            } catch { continue; }
            snake[sk] = v;
            continue;
          }
          if (sk === "fcm_token") {
            if (typeof v !== "string" || v.length > 4096) continue;
            snake[sk] = v;
            continue;
          }
          if (sk === "referral_code") {
            if (existingCodeRow?.referral_code) continue; // already set — immutable
            if (typeof v !== "string" || !/^[A-Z0-9]{4,16}$/.test(v.trim().toUpperCase())) continue;
            snake[sk] = v.trim().toUpperCase();
            continue;
          }
          // Numeric fields: strict type + range validation.
          if (["age", "age_min", "age_max", "height"].includes(sk)) {
            const n = typeof v === "number" ? v : Number(v);
            if (!Number.isFinite(n)) continue;
            if (sk === "age" && (n < 18 || n > 100)) continue;
            if ((sk === "age_min" || sk === "age_max") && (n < 18 || n > 100)) continue;
            if (sk === "height" && (n < 50 || n > 300)) continue;
            snake[sk] = Math.round(n);
            continue;
          }
          if (sk === "latitude" || sk === "longitude") {
            const n = typeof v === "number" ? v : Number(v);
            if (!Number.isFinite(n)) continue;
            if (sk === "latitude" && (n < -90 || n > 90)) continue;
            if (sk === "longitude" && (n < -180 || n > 180)) continue;
            snake[sk] = n;
            continue;
          }

          if (sk === "photos" && Array.isArray(v)) {
            const finalPhotos: string[] = [];
            for (const p of (v as unknown[]).slice(0, 9)) {
              if (typeof p !== "string") continue;
              if (p.startsWith("https://")) {
                // Only platform-controlled hosts: no third-party hotlinking.
                if (isAllowedPhotoUrl(p, env)) finalPhotos.push(p);
              } else if (p.startsWith("data:")) {
                try {
                  const parts = p.split(",");
                  const b64 = parts[1];
                  if (!b64 || b64.length > 2_000_000) continue;
                  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
                  // Trust the bytes, never the declared MIME type.
                  const sniffed = sniffImageType(bin.buffer as ArrayBuffer);
                  if (!sniffed) continue;
                  const key = `${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${sniffed.ext}`;
                  await env.PHOTOS.put(key, bin, {
                    httpMetadata: { contentType: sniffed.contentType },
                    customMetadata: { uid: auth.uid, uploadedAt: nowIso() },
                  });
                  const baseUrl = (env.R2_PUBLIC_URL || "https://pub-7bb9da87a52a46ff9b058c9269ee2d6b.r2.dev").replace(/\/+$/, "");
                  finalPhotos.push(`${baseUrl}/${key}`);
                } catch (b64Err) {
                  logJson("warn", "photo_autoupload_failed", { uid: auth.uid, err: String(b64Err) });
                }
              }
            }
            snake[sk] = JSON.stringify(finalPhotos);
          } else if (sk === "verified_photo_url" && typeof v === "string" && (v.startsWith("data:") || v.startsWith("blob:"))) {
            continue;
          } else if (["interests", "languages", "favorites"].includes(sk) && Array.isArray(v)) {
            // Capped: max 30 items, 60 chars each.
            const clean = (v as unknown[]).filter((x) => typeof x === "string").map((x) => (x as string).trim().slice(0, 60)).filter(Boolean).slice(0, 30);
            snake[sk] = JSON.stringify(clean);
          } else if (sk === "notification_prefs" && typeof v === "object" && v !== null) {
            const entries = Object.entries(v as Record<string, unknown>).filter(([k2, v2]) => typeof k2 === "string" && k2.length <= 40 && typeof v2 === "boolean").slice(0, 20);
            snake[sk] = JSON.stringify(Object.fromEntries(entries));
          } else if (typeof v === "boolean") {
            snake[sk] = v ? 1 : 0;
          } else if (sk === "public_key") {
            // E2EE: every device publishes its own RSA public key, stored as
            // either a legacy single base64 string or a JSON array of device
            // keys. The generic 1000-char cap would truncate multi-device
            // arrays and corrupt the key list, so validate here instead.
            if (typeof v === "string" && v.length <= 4000) {
              if (v.startsWith("[")) {
                try {
                  const list = JSON.parse(v) as unknown;
                  if (
                    Array.isArray(list) &&
                    list.length > 0 &&
                    list.length <= 4 &&
                    list.every((k) => typeof k === "string" && k.length > 0 && k.length <= 1000)
                  ) {
                    snake[sk] = JSON.stringify(Array.from(new Set(list)));
                  }
                } catch {
                  // Ignore malformed key lists instead of storing broken JSON.
                }
              } else {
                snake[sk] = v;
              }
            }
          } else if (typeof v === "string") {
            snake[sk] = v.substring(0, 1000); // Cap string fields at 1000 characters for safety
          } else {
            // Unsupported value type for a scalar column — skip rather than
            // letting D1 throw a type error and 500 the whole request.
            logJson("warn", "profile_field_type_skipped", { uid: auth.uid, field: sk });
          }
        }
        snake.uid = auth.uid;
        // Email is identity, not profile data: it comes from the verified
        // token, never from the request body.
        if (auth.email) snake.email = auth.email;
        snake.updated_at = nowIso();
        if (!snake.created_at) snake.created_at = snake.updated_at;

        // One Telegram identity may be linked to only one Meetzo account.
        if (typeof snake.telegram_id === "string" && snake.telegram_id.trim()) {
          const linked = await env.DB.prepare(
            "SELECT uid FROM profiles WHERE telegram_id = ? AND uid != ? LIMIT 1"
          ).bind(snake.telegram_id.trim(), auth.uid).first<{ uid: string }>();
          if (linked) return err("Telegram account is already linked to another Meetzo account", 409, origin);
        }

        // Incognito is a premium-only feature: silently force it off for
        // non-premium accounts instead of leaking the setting.
        if (snake.incognito) {
          const tier = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
          if (!isPremiumActive(tier)) snake.incognito = 0;
        }

        const existing = await env.DB.prepare("SELECT uid, email FROM profiles WHERE uid = ?").bind(auth.uid).first<{ uid: string; email: string | null }>();
        if (!existing) {
          if (snake.likes_remaining === undefined) snake.likes_remaining = FREE_DAILY_LIKES;
          if (snake.daily_likes_reset === undefined) snake.daily_likes_reset = nowIso();
          if (snake.super_likes_remaining === undefined) snake.super_likes_remaining = 0; // Super Likes are Premium-only
          if (snake.super_likes_reset === undefined) snake.super_likes_reset = nowIso();
        }

        // Atomic upsert keyed on the token's uid. created_at is preserved on
        // update, updated_at refreshes. Column names come from the whitelist
        // mapping above, never from raw client keys.
        const cols = Object.keys(snake);
        const sets = cols.filter((k) => k !== "uid").map((k) => `${k} = excluded.${k}`);
        try {
          await env.DB.prepare(
            `INSERT INTO profiles (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})
             ON CONFLICT(uid) DO UPDATE SET
               ${sets.join(", ")},
               created_at = profiles.created_at,
               updated_at = excluded.updated_at`
          ).bind(...cols.map((k) => snake[k])).run();
        } catch (writeErr) {
          logJson("error", "profile_upsert_failed", { uid: auth.uid, err: String(writeErr) });
          return err("Could not save profile", 500, origin);
        }
        const saved = await env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<ProfileRow>();
        return saved ? json(mapProfile(saved, true), 200, origin) : err("Could not save profile", 500, origin);
      }

      // ── Photo Upload to R2 ───────────────────────────────────────────
      if (method === "POST" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `photo:${auth.uid}`, 30, 3600))) {
          return err("Too many uploads. Please try again later.", 429, origin);
        }

        const declaredType = request.headers.get("content-type") || "";
        if (!declaredType.startsWith("image/")) {
          return err("Content-Type must be an image type", 415, origin);
        }
        const body = await request.arrayBuffer();

        if (body.byteLength === 0) return err("Empty file", 400, origin);
        if (body.byteLength > 15_000_000) return err("File exceeds 15MB limit", 413, origin);

        // Trust the bytes, never the declared Content-Type: this bucket is
        // public, so the stored type is exactly what browsers will render.
        const sniffed = sniffImageType(body);
        if (!sniffed) return err("Invalid file type", 400, origin);

        const key = `${auth.uid}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${sniffed.ext}`;
        await env.PHOTOS.put(key, body, {
          httpMetadata: { contentType: sniffed.contentType },
          customMetadata: { uid: auth.uid, uploadedAt: nowIso() },
        });

        const baseUrl = (env.R2_PUBLIC_URL || "https://pub-7bb9da87a52a46ff9b058c9269ee2d6b.r2.dev").replace(/\/+$/, "");
        const photoUrl = `${baseUrl}/${key}`;

        return json({ ok: true, url: photoUrl, key }, 200, origin);
      }

      // Stream photos through the authenticated API for reliable downloads.
      // Public R2/CDN responses can omit or rewrite content metadata in mobile
      // WebViews, which makes an otherwise valid image download as a corrupt
      // file. The object remains stored in R2; this endpoint only normalizes
      // the response headers and never exposes directory listings.
      if (method === "GET" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;

        let key = url.searchParams.get("key") || "";
        if (key.startsWith("http")) {
          key = decodeURIComponent(new URL(key).pathname).replace(/^\//, "");
        }
        if (!key || key.includes("..") || !/^[^/]+\/[^/]+$/.test(key)) {
          return err("Invalid photo key", 400, origin);
        }

        const object = await env.PHOTOS.get(key);
        if (!object) return err("Photo not found", 404, origin);
        const contentType = object.httpMetadata?.contentType?.startsWith("image/")
          ? object.httpMetadata.contentType
          : "image/jpeg";
        const filename = key.split("/").pop() || "meetzo-photo.jpg";
        return new Response(object.body, {
          headers: {
            ...corsHeaders(origin),
            "Content-Type": contentType,
            "Content-Length": String(object.size),
            "Content-Disposition": `attachment; filename="${filename.replace(/[^a-z0-9._-]/gi, "_")}"`,
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
          },
        });
      }

      // ── Discovery ─────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/discover") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `discover:${auth.uid}`, 120, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }
        const limit = clampLimit(url.searchParams.get("limit"), 20, 50);

        // Bounded scratch sets: a heavy user must not turn every discover call
        // into an unbounded memory fetch. 2000 swipes / 1000 blocks is far
        // above the pagination the UI consumes.
        const swiped = rows<{ target_uid: string }>(await env.DB.prepare("SELECT target_uid FROM swipes WHERE swiper_uid = ? ORDER BY id DESC LIMIT 2000").bind(auth.uid).all());
        const swipedIds = new Set(swiped.map((s) => s.target_uid));
        swipedIds.add(auth.uid);

        // Blocked users are invisible in both directions.
        const [blockedByMe, blockedMe] = await Promise.all([
          env.DB.prepare("SELECT blocked_uid FROM blocks WHERE blocker_uid = ? LIMIT 1000").bind(auth.uid).all<{ blocked_uid: string }>(),
          env.DB.prepare("SELECT blocker_uid FROM blocks WHERE blocked_uid = ? LIMIT 1000").bind(auth.uid).all<{ blocker_uid: string }>(),
        ]);
        const blockedIds = new Set<string>([
          ...rows(blockedByMe).map((r) => r.blocked_uid),
          ...rows(blockedMe).map((r) => r.blocker_uid),
        ]);

        const me = await env.DB.prepare("SELECT latitude, longitude, plan_tier, premium_status, premium_expires_at, boost_active, boost_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first<{ latitude: number | null; longitude: number | null; plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null; boost_active: number | null; boost_expires_at: string | null }>();
        const myLat = me?.latitude, myLon = me?.longitude;
        const discoverPremium = isPremiumActive(me);

        let query = `SELECT * FROM profiles
          WHERE moderation_status = 'clear' AND incognito = 0 AND age IS NOT NULL
            AND age >= 18 AND age <= 100
            AND uid != ?
            AND uid NOT IN (SELECT target_uid FROM swipes WHERE swiper_uid = ?)
            AND uid NOT IN (SELECT blocked_uid FROM blocks WHERE blocker_uid = ?)
            AND uid NOT IN (SELECT blocker_uid FROM blocks WHERE blocked_uid = ?)
            AND photos IS NOT NULL AND TRIM(photos) NOT IN ('', '[]')
            AND full_name IS NOT NULL AND TRIM(full_name) != ''
            AND LOWER(TRIM(full_name)) NOT IN ('new user','user','unknown','anonymous','test','test user','demo','demo user')
            AND location IS NOT NULL AND TRIM(location) != ''`;
        // Filters that used to run AFTER LIMIT could empty an active user's
        // deck forever (all limit*3 scanned rows already swiped). The exclusions
        // and completeness checks now run inside SQL, before the limit.
        const params: unknown[] = [auth.uid, auth.uid, auth.uid, auth.uid];

        const gender = url.searchParams.get("gender");
        if (gender && gender !== "everyone") { query += " AND gender = ?"; params.push(gender); }
        const country = url.searchParams.get("country");
        if (country) { query += " AND location LIKE ? ESCAPE '\\'"; params.push(`%${escapeLike(country)}%`); }
        const countries = url.searchParams.get("countries");
        // Worldwide / multi-country search is premium-only: strip for free users.
        if (countries && discoverPremium) {
          const list = countries.split(",").map((c) => c.trim()).filter(Boolean).slice(0, 20);
          if (list.length > 0) {
            query += ` AND (${list.map(() => "location LIKE ? ESCAPE '\\'").join(" OR ")})`;
            for (const c of list) params.push(`%${escapeLike(c)}%`);
          }
        }
        const minAge = url.searchParams.get("minAge");
        if (minAge) { const n = parseInt(minAge, 10); if (Number.isFinite(n)) { query += " AND age >= ?"; params.push(n); } }
        const maxAge = url.searchParams.get("maxAge");
        if (maxAge) { const n = parseInt(maxAge, 10); if (Number.isFinite(n)) { query += " AND age <= ?"; params.push(n); } }
        const verifiedOnly = url.searchParams.get("verifiedOnly");
        if (verifiedOnly === "true") { query += " AND verified = 'verified'"; }
        const education = url.searchParams.get("education");
        if (education) { query += " AND education LIKE ? ESCAPE '\\'"; params.push(`%${escapeLike(education)}%`); }

        const preferences = url.searchParams.get("preferences");
        if (preferences) {
          // preferences is a comma-separated list like "kids:dont_want_kids,smoking:no"
          const prefs = preferences.split(",").map((p) => p.trim()).filter(Boolean);
          const prefsByCategory = new Map<string, string[]>();
          
          for (const p of prefs) {
            const [category, value] = p.split(":");
            if (category && value) {
              // Ensure we only query valid columns to prevent SQL injection or bad queries
              const validColumns = ["smoking", "drinking", "exercise", "kids", "education", "religion", "politics", "diet", "chronotype", "zodiac", "ethnicity", "languages"];
              if (validColumns.includes(category)) {
                if (!prefsByCategory.has(category)) prefsByCategory.set(category, []);
                prefsByCategory.get(category)!.push(value);
              }
            }
          }

          for (const [category, values] of Array.from(prefsByCategory.entries())) {
            if (values.length === 0) continue;
            if (category === "education") {
              // education is free text on profiles — the two filter buckets map
              // to pattern matches instead of an exact IN list.
              const clauses: string[] = [];
              for (const v of values) {
                if (v === "university") clauses.push("(education IS NOT NULL AND TRIM(education) != '')");
                else if (v === "graduate") clauses.push("(LOWER(education) LIKE '%master%' OR LOWER(education) LIKE '%phd%' OR LOWER(education) LIKE '%doctor%' OR LOWER(education) LIKE '%mba%' OR LOWER(education) LIKE '%graduate%' OR LOWER(education) LIKE '%postgrad%')");
              }
              if (clauses.length > 0) query += ` AND (${clauses.join(" OR ")})`;
            } else if (category === "languages") {
              // languages is a JSON array stored as text — substring match on
              // the quoted value keeps "hindi" from matching "hindi_x".
              query += ` AND (${values.map(() => "LOWER(languages) LIKE ?").join(" OR ")})`;
              for (const v of values) params.push(`%"${v.toLowerCase()}"%`);
            } else {
              query += ` AND ${category} IN (${values.map(() => "?").join(", ")})`;
              params.push(...values);
            }
          }
        }

        query += " ORDER BY last_seen_at DESC NULLS LAST LIMIT ?";
        params.push(limit * 3);

        const result = rows<ProfileRow>(await env.DB.prepare(query).bind(...params).all());
        const PLACEHOLDER = new Set(["new user", "user", "unknown", "anonymous", "test", "test user", "demo", "demo user"]);

        let profiles = result
          .filter((p) => !swipedIds.has(p.uid) && !blockedIds.has(p.uid) && (p.photos ? parseJsonArray(p.photos).length > 0 : false))
          .filter((p) => {
            const name = (p.full_name || "").trim();
            if (!name || PLACEHOLDER.has(name.toLowerCase())) return false;
            if (!p.location || !p.location.trim()) return false;
            if (p.age == null || p.age < 18 || p.age > 100) return false;
            return true;
          })
          .map((p) => {
            const mapped = mapProfile(p, false);
            if (myLat != null && myLon != null && p.latitude != null && p.longitude != null) {
              mapped.distanceKm = haversineKm(myLat, myLon, p.latitude, p.longitude);
            }
            return mapped;
          });

        const maxDistRaw = url.searchParams.get("maxDistanceKm");
        // Free plan is nearby-only up to 200 km (matches the app paywall).
        const maxDistParsed = maxDistRaw ? parseInt(maxDistRaw, 10) : NaN;
        const maxDist = maxDistRaw && Number.isFinite(maxDistParsed)
          ? (discoverPremium ? maxDistParsed : Math.min(maxDistParsed || 200, 200))
          : null;
        if (maxDist) {
          profiles = profiles.filter((p) => p.distanceKm == null || p.distanceKm <= maxDist);
        }
        profiles.sort((a, b) => {
          const boost = ((b.boostActive && (!b.boostExpiresAt || b.boostExpiresAt > new Date().toISOString())) ? 1 : 0) - ((a.boostActive && (!a.boostExpiresAt || a.boostExpiresAt > new Date().toISOString())) ? 1 : 0);
          if (boost !== 0) return boost;
          // Premium profiles get priority placement (promised by the plan).
          const aPremium = a.planTier !== "free" && a.premiumStatus === "active" ? 1 : 0;
          const bPremium = b.planTier !== "free" && b.premiumStatus === "active" ? 1 : 0;
          if (aPremium !== bPremium) return bPremium - aPremium;
          if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
          return 0;
        });

        // Deduplicate cards by identity so no duplicates appear. Emails are no
        // longer used here: mapProfile strips them for strangers, and uid-level
        // dedupe already happens via the swipes/blocks sets above.
        const seenIdentities = new Set<string>();
        const uniqueProfiles: typeof profiles = [];
        for (const p of profiles) {
          const ident = `${p.fullName?.toLowerCase()}_${p.age}_${p.location?.toLowerCase()}`;
          if (seenIdentities.has(ident)) continue;
          seenIdentities.add(ident);
          uniqueProfiles.push(p);
        }

        return json(uniqueProfiles.slice(0, limit), 200, origin);
      }

      // ── Daily picks (algorithm): scored, seeded by uid+date ───────────
      if (method === "GET" && path === "/api/discover/daily-picks") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `daily-picks:${auth.uid}`, 30, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }
        const date = new Date().toISOString().slice(0, 10);
        const seed = `${auth.uid}|${date}`;
        const candidates = rows<ProfileRow>(await env.DB.prepare(
          `SELECT * FROM profiles
           WHERE moderation_status = 'clear' AND incognito = 0 AND age BETWEEN 18 AND 100
             AND uid != ?
             AND uid NOT IN (SELECT target_uid FROM swipes WHERE swiper_uid = ?)
             AND uid NOT IN (SELECT blocked_uid FROM blocks WHERE blocker_uid = ?)
             AND uid NOT IN (SELECT blocker_uid FROM blocks WHERE blocked_uid = ?)
             AND photos IS NOT NULL AND TRIM(photos) NOT IN ('', '[]')
             AND full_name IS NOT NULL AND TRIM(full_name) != ''
           ORDER BY last_seen_at DESC NULLS LAST LIMIT 400`
        ).bind(auth.uid, auth.uid, auth.uid, auth.uid).all());

        const now = Date.now();
        const scored = candidates
          .filter((p) => p.photos && parseJsonArray(p.photos).length > 0)
          .map((p) => {
            let score = 0;
            if (isBoostActive(p)) score += 100;
            if (isPremiumActive(p)) score += 40;
            if (p.verified === "verified") score += 20;
            const seen = p.last_seen_at ? now - new Date(p.last_seen_at).getTime() : Infinity;
            if (seen <= 6 * 3600_000) score += 30;
            else if (seen <= 24 * 3600_000) score += 20;
            else if (seen <= 7 * 24 * 3600_000) score += 10;
            const photos = p.photos ? parseJsonArray(p.photos).length : 0;
            score += Math.min(photos, 6) * 2;
            const completeness = [p.full_name, p.bio, p.occupation, p.education, p.looking_for].filter((v) => v && v.trim()).length * 4;
            score += completeness;
            // Deterministic jitter so picks rotate daily, not by request.
            let h = 0;
            const key = seed + p.uid;
            for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
            score += (h % 21) - 10;
            return { p, score };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, 10)
          .map(({ p }) => mapProfile(p, false));
        return json({ date, picks: scored }, 200, origin);
      }

      // ── Swipe ─────────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/swipe") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        let body: { targetUid?: string; action?: string };
        try {
          body = await readJson(request, 65_536) as { targetUid?: string; action?: string };
        } catch (e) {
          if (e instanceof BadRequest) return err(e.message, e.status, origin);
          return err("Invalid request body", 400, origin);
        }
        if (!body.targetUid || !body.action) return err("targetUid and action required", 400, origin);
        if (body.targetUid === auth.uid) return err("You cannot swipe on yourself", 400, origin);
        if (!(await checkRateLimit(env.DB, `swipe:${auth.uid}`, 120, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }

        if (!["like", "super_like", "pass"].includes(body.action)) {
          return err("Invalid action", 400, origin);
        }

        // Blocked users can't be swiped in either direction.
        const blocked = await env.DB.prepare(
          "SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1"
        ).bind(auth.uid, body.targetUid, body.targetUid, auth.uid).first();
        if (blocked) return err("Cannot interact with this user", 403, origin);

        // The target must be a real, visible, complete profile: likes and
        // super likes must never reach a banned or deleted user.
        if (body.action !== "pass") {
          const target = await env.DB.prepare(
            "SELECT moderation_status, age FROM profiles WHERE uid = ?"
          ).bind(body.targetUid).first<{ moderation_status: string | null; age: number | null }>();
          if (!target || target.moderation_status !== "clear" || target.age == null) {
            return err("This profile is not available", 410, origin);
          }
        }

        let isPremium = false;
        const tier = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
        isPremium = isPremiumActive(tier);

        // Quotas are reserved atomically BEFORE writing the swipe. A plain
        // SELECT pre-check let two simultaneous swipes both spend the last
        // like/super like; the claim below can only succeed if a unit remains.
        const quotaColumn: QuotaColumn | null =
          body.action === "super_like" ? "super_likes_remaining"
            : body.action === "like" && !isPremium ? "likes_remaining"
              : null;
        let quotaReserved = false;
        if (quotaColumn === "super_likes_remaining") {
          await resetWeeklySuperLikesIfDue(env.DB, auth.uid);
        } else if (quotaColumn === "likes_remaining") {
          await resetDailyLikesIfDue(env.DB, auth.uid);
        }
        if (quotaColumn) {
          quotaReserved = await claimQuota(env.DB, auth.uid, quotaColumn);
          if (!quotaReserved) {
            if (quotaColumn === "super_likes_remaining") {
              return json({
                error: isPremium
                  ? "No Super Likes left this week. They refresh weekly — or grab a Super Like pack in the store."
                  : "No Super Likes left. Grab a Super Like pack or upgrade to Premium for 5 every week.",
                superLikesRemaining: 0,
              }, 403, origin);
            }
            return err("You're out of daily likes. Resets tomorrow or upgrade to Meetzo Premium for unlimited likes.", 403, origin);
          }
        }

        // Monthly free match cap: free users get 3 matches per calendar month.
        if (body.action === "like" || body.action === "super_like") {
          const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
          if (reciprocal && !isPremium) {
            const used = await freeMatchesUsedThisMonth(env.DB, auth.uid);
            if (used >= FREE_MATCHES_PER_MONTH) {
              if (quotaReserved && quotaColumn) await refundQuota(env.DB, auth.uid, quotaColumn);
              return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
            }
          }
        }

        const swipeWrite = await env.DB.prepare("INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at) VALUES (?, ?, ?, ?)").bind(auth.uid, body.targetUid, body.action, new Date().toISOString()).run();

        // A retried request (lost response / double tap) must not charge the
        // daily-like or super-like quota twice. The unique (swiper, target)
        // index makes the first write authoritative; later writes are no-ops.
        if (!swipeWrite.meta.changes) {
          // Duplicate request: give back the quota unit reserved above.
          if (quotaReserved && quotaColumn) await refundQuota(env.DB, auth.uid, quotaColumn);
          const pairId = [auth.uid, body.targetUid].sort().join("_");
          const [existingMatch, balances] = await Promise.all([
            env.DB.prepare("SELECT 1 AS x FROM matches WHERE id = ?").bind(pairId).first(),
            env.DB.prepare("SELECT likes_remaining, super_likes_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ likes_remaining: number | null; super_likes_remaining: number | null }>(),
          ]);
          return json({
            matched: Boolean(existingMatch),
            ...(body.action === "super_like"
              ? { superLikesRemaining: balances?.super_likes_remaining ?? 0 }
              : isPremium ? {} : { likesRemaining: balances?.likes_remaining ?? null }),
            duplicate: true,
          }, 200, origin);
        }

        let matched = false;
        let likesRemaining: number | null = null;
        let superLikesRemaining: number | null = null;
        if (body.action === "like" || body.action === "super_like") {
          await env.DB.prepare("INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at) VALUES (?, ?, ?, ?)").bind(auth.uid, body.targetUid, body.action === "super_like" ? 1 : 0, new Date().toISOString()).run();

          const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
          if (reciprocal) {
            matched = await tryCreateMatch(env, auth.uid, body.targetUid, isPremium);
            if (!matched) {
              await env.DB.batch([
                env.DB.prepare("DELETE FROM likes WHERE from_uid = ? AND to_uid = ?").bind(auth.uid, body.targetUid),
                env.DB.prepare("DELETE FROM swipes WHERE swiper_uid = ? AND target_uid = ? AND action = ?").bind(auth.uid, body.targetUid, body.action),
              ]);
              if (quotaReserved && quotaColumn) await refundQuota(env.DB, auth.uid, quotaColumn);
              return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
            }
            await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
            background(notifyTelegramMatch(env, auth.uid, body.targetUid, body.action === "super_like"), "telegram-match");
          }

          // The unit was already reserved before the swipe was written.
          if (body.action === "super_like") {
            superLikesRemaining = await readQuota(env.DB, auth.uid, "super_likes_remaining");
          } else if (!isPremium) {
            likesRemaining = await readQuota(env.DB, auth.uid, "likes_remaining");
          }
        }

        return json({
          matched,
          ...(likesRemaining !== null ? { likesRemaining } : {}),
          ...(superLikesRemaining !== null ? { superLikesRemaining } : {}),
        }, 200, origin);
      }

      // ── Compliments (super like + free-text note) ─────────────────────
      if (method === "POST" && path === "/api/compliment") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `compliment:${auth.uid}`, 60, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }
        const body = (await boundedJson(request)) as { targetUid?: string; text?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return err("targetUid required", 400, origin);
        const text = (body.text || "").trim().slice(0, 160);
        if (!text) return err("Compliment text required", 400, origin);

        const blocked = await env.DB.prepare(
          "SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1"
        ).bind(auth.uid, body.targetUid, body.targetUid, auth.uid).first();
        if (blocked) return err("Cannot interact with this user", 403, origin);

        // Compliments carry a like: never deliver one to a banned / deleted /
        // incomplete account.
        const targetProfile = await env.DB.prepare(
          "SELECT moderation_status, age FROM profiles WHERE uid = ?"
        ).bind(body.targetUid).first<{ moderation_status: string | null; age: number | null }>();
        if (!targetProfile || targetProfile.moderation_status !== "clear" || targetProfile.age == null) {
          return err("This profile is not available", 410, origin);
        }

        const tier = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at, compliments_remaining FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null; compliments_remaining: number | null }>();
        const premium = isPremiumActive(tier);

        // Monthly free match cap applies whenever this compliment would create
        // a match — regardless of credit balance (credits buy the message, not
        // cap exemptions).
        const reciprocalPre = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
        if (reciprocalPre && !premium) {
          const usedMatches = await freeMatchesUsedThisMonth(env.DB, auth.uid);
          if (usedMatches >= FREE_MATCHES_PER_MONTH) {
            return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
          }
        }

        let usedCredit = false;
        let dailyLikeReserved = false;
        if ((tier?.compliments_remaining ?? 0) > 0) {
          const spent = await env.DB.prepare("UPDATE profiles SET compliments_remaining = compliments_remaining - 1 WHERE uid = ? AND compliments_remaining > 0").bind(auth.uid).run();
          if (spent.meta.changes) usedCredit = true;
        }
        if (!usedCredit) {
          if (!premium) {
            const today = new Date().toISOString().slice(0, 10);
            const used = await env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ? AND action = 'super_like' AND created_at >= ?").bind(auth.uid, today).first<{ c: number }>();
            if ((used?.c || 0) >= 1) return err("Upgrade to premium for unlimited super likes", 403, origin);

            // A compliment consumes one daily like (same quota as swiping).
            // Reserve it atomically so parallel requests cannot overspend.
            await resetDailyLikesIfDue(env.DB, auth.uid);
            dailyLikeReserved = await claimQuota(env.DB, auth.uid, "likes_remaining");
            if (!dailyLikeReserved) {
              return err("You're out of daily likes. Come back tomorrow or upgrade for unlimited likes.", 403, origin);
            }
          }
        }

        const nowIso = new Date().toISOString();
        const id = `c_${auth.uid.slice(0, 6)}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        await env.DB.prepare("INSERT INTO compliments (id, from_uid, to_uid, text, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, auth.uid, body.targetUid, text, nowIso).run();
        await env.DB.prepare("INSERT OR IGNORE INTO swipes (swiper_uid, target_uid, action, created_at) VALUES (?, ?, 'super_like', ?)").bind(auth.uid, body.targetUid, nowIso).run();
        await env.DB.prepare("INSERT OR IGNORE INTO likes (from_uid, to_uid, is_super_like, created_at) VALUES (?, ?, 1, ?)").bind(auth.uid, body.targetUid, nowIso).run();

        let matched = false;
        const reciprocal = await env.DB.prepare("SELECT id FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(body.targetUid, auth.uid).first();
        if (reciprocal) {
          matched = await tryCreateMatch(env, auth.uid, body.targetUid, premium);
          if (!matched) {
            // Roll back the compliment, swipe, like and the spent credit so a
            // rejected match never silently consumes a paid compliment.
            await env.DB.batch([
              env.DB.prepare("DELETE FROM compliments WHERE id = ?").bind(id),
              env.DB.prepare("DELETE FROM swipes WHERE swiper_uid = ? AND target_uid = ? AND action = 'super_like'").bind(auth.uid, body.targetUid),
              env.DB.prepare("DELETE FROM likes WHERE from_uid = ? AND to_uid = ?").bind(auth.uid, body.targetUid),
            ]);
            if (usedCredit) {
              await env.DB.prepare("UPDATE profiles SET compliments_remaining = COALESCE(compliments_remaining, 0) + 1 WHERE uid = ?").bind(auth.uid).run();
            }
            if (dailyLikeReserved) await refundQuota(env.DB, auth.uid, "likes_remaining");
            return err("Monthly free match limit reached. Upgrade for unlimited matches", 403, origin);
          }
          // Same as swipe: consume both like rows so no stale accept stays.
          await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
          background(notifyTelegramMatch(env, auth.uid, body.targetUid, true), "telegram-compliment-match");
        }
        let likesRemaining: number | null = null;
        if (dailyLikeReserved) {
          likesRemaining = await readQuota(env.DB, auth.uid, "likes_remaining");
        }
        return json({ matched, id, ...(likesRemaining !== null ? { likesRemaining } : {}) }, 200, origin);
      }

      if (method === "GET" && path === "/api/compliments") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare(
          "SELECT * FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC LIMIT 100"
        ).bind(auth.uid, auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({
          id: r.id, fromUid: r.from_uid, toUid: r.to_uid,
          text: r.text, createdAt: r.created_at,
          sent: r.from_uid === auth.uid,
        })), 200, origin);
      }

      // ── Matches ───────────────────────────────────────────────────────
      if (method === "GET" && path === "/api/matches") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const blocked = rows(await env.DB.prepare("SELECT blocked_uid FROM blocks WHERE blocker_uid = ?").bind(auth.uid).all());
        const blockedIds = new Set(blocked.map((b) => String(b.blocked_uid)));
        // Pagination: optional cursor. Default bound (500) is far above the
        // historical "return everything" behaviour; ?before= walks history.
        const limit = clampLimit(url.searchParams.get("limit"), 500, 1000);
        const before = url.searchParams.get("before");
        const params: unknown[] = [auth.uid];
        let cursorSql = "";
        if (before) { cursorSql = " AND COALESCE(m.last_message_at, m.created_at) < ?"; params.push(before); }
        params.push(limit);
        const result = rows(await env.DB.prepare(
          `SELECT m.* FROM matches m JOIN match_participants p ON p.match_id = m.id WHERE p.uid = ?${cursorSql}
           ORDER BY COALESCE(m.last_message_at, m.created_at) DESC, m.id DESC LIMIT ?`
        ).bind(...params).all());
        // Super-like origin: likes rows persist after a match. Bounded scan:
        // the highlight is cosmetic, so a very old super like falling outside
        // the newest 1000 rows must never trigger an unbounded table scan.
        const superRows = rows(await env.DB.prepare(
          "SELECT from_uid, to_uid FROM likes WHERE is_super_like = 1 AND (from_uid = ? OR to_uid = ?) ORDER BY created_at DESC LIMIT 1000"
        ).bind(auth.uid, auth.uid).all());
        const superPairs = new Set(superRows.map((r) => `${r.from_uid}|${r.to_uid}`));
        const mapped = result
          .map((r: Record<string, unknown>) => {
            // A malformed users column must not 500 the whole match list.
            const users = parseJsonArray(r.users as string | null);
            return {
              id: r.id, users, createdAt: r.created_at,
              lastMessageAt: r.last_message_at, lastMessage: r.last_message,
              unreadBy: parseJsonArray(r.unread_by as string), hiddenBy: parseJsonArray(r.hidden_by as string),
              partner: users.find((u) => u !== auth.uid) ?? null,
              viaSuperLike: superPairs.has(`${users[0]}|${users[1]}`) || superPairs.has(`${users[1]}|${users[0]}`),
            };
          })
          .filter((m) => m.partner && !blockedIds.has(m.partner) && !(m.hiddenBy as string[]).includes(auth.uid));
        return json(mapped, 200, origin);
      }

      if (method === "POST" && path.startsWith("/api/match/") && path.endsWith("/unmatch")) {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const matchId = path.replace(/^\/api\/match\//, "").replace(/\/unmatch$/, "");
        if (!matchId) return err("matchId required", 400, origin);
        const match = await env.DB.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
        if (match) {
          // Only a participant can dissolve the match.
          const users = parseJsonArray(match.users);
          if (!users.includes(auth.uid)) return err("Forbidden", 403, origin);
          // Hard-delete the match and BOTH directions of likes so both sides
          // can like each other again after unmatching (one like per user at
          // a time is enforced by the likes rows — the activity lists and
          // the accept/like buttons follow them).
          await env.DB.batch([
            env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(matchId),
            env.DB.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(matchId),
            env.DB.prepare("DELETE FROM messages WHERE match_id = ?").bind(matchId),
          ]);
          if (users.length === 2) {
            await env.DB.batch([
              env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(users[0], users[1], users[1], users[0]),
              // Clear swipes too: the unique (swiper, target) index otherwise
              // makes every future like a no-op, so the pair could never match
              // again after unmatching despite the copy promising they can.
              env.DB.prepare("DELETE FROM swipes WHERE (swiper_uid = ? AND target_uid = ?) OR (swiper_uid = ? AND target_uid = ?)").bind(users[0], users[1], users[1], users[0]),
            ]);
          }
          await purgeChatHistory(env, [matchId]);
        }
        return json({ ok: true }, 200, origin);
      }

      if (method === "POST" && path.startsWith("/api/match/") && path.endsWith("/read")) {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const matchId = path.replace(/^\/api\/match\//, "").replace(/\/read$/, "");
        if (!matchId) return err("matchId required", 400, origin);
        const match = await env.DB.prepare("SELECT users, unread_by FROM matches WHERE id = ?").bind(matchId).first<{ users: string; unread_by: string | null }>();
        if (match && !parseJsonArray(match.users).includes(auth.uid)) return err("Forbidden", 403, origin);
        if (match) {
          // Atomic clear: computed inside SQLite from the CURRENT value, so
          // concurrent readers don't clobber each other's unread entries.
          await env.DB.prepare(
            `UPDATE matches SET unread_by = (
               SELECT json_group_array(value) FROM json_each(matches.unread_by) WHERE value != ?
             ) WHERE id = ?`
          ).bind(auth.uid, matchId).run();
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Blocks ────────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/block") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await boundedJson(request)) as { targetUid?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return err("Invalid target", 400, origin);
        await env.DB.prepare("INSERT OR IGNORE INTO blocks (blocker_uid, blocked_uid, created_at) VALUES (?, ?, ?)").bind(auth.uid, body.targetUid, new Date().toISOString()).run();
        const [u1, u2] = [auth.uid, body.targetUid].sort();
        await env.DB.batch([
          env.DB.prepare("DELETE FROM matches WHERE id = ?").bind(`${u1}_${u2}`),
          env.DB.prepare("DELETE FROM match_participants WHERE match_id = ?").bind(`${u1}_${u2}`),
          env.DB.prepare("DELETE FROM messages WHERE match_id = ?").bind(`${u1}_${u2}`),
          // Unblocking later must allow a fresh like in both directions.
          env.DB.prepare("DELETE FROM swipes WHERE (swiper_uid = ? AND target_uid = ?) OR (swiper_uid = ? AND target_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid),
        ]);
        await env.DB.prepare("DELETE FROM likes WHERE (from_uid = ? AND to_uid = ?) OR (from_uid = ? AND to_uid = ?)").bind(auth.uid, body.targetUid, body.targetUid, auth.uid).run();
        await purgeChatHistory(env, [`${u1}_${u2}`]);
        return json({ ok: true }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/block") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const targetUid = url.searchParams.get("targetUid");
        if (!targetUid) return err("targetUid required", 400, origin);
        await env.DB.prepare("DELETE FROM blocks WHERE blocker_uid = ? AND blocked_uid = ?").bind(auth.uid, targetUid).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/blocked") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare("SELECT b.blocked_uid AS uid, p.full_name AS fullName, p.photos AS photos, b.created_at FROM blocks b LEFT JOIN profiles p ON p.uid = b.blocked_uid WHERE b.blocker_uid = ? ORDER BY b.created_at DESC").bind(auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({
          uid: r.uid, fullName: r.fullName ?? "Deleted user", photo: parseJsonArray(String(r.photos ?? "[]"))[0] ?? null, blockedAt: r.created_at,
        })), 200, origin);
      }

      // ── Referrals ─────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/referral/apply") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const body = (await boundedJson(request)) as { code?: string };
        const code = (body.code || "").trim().toUpperCase();
        if (!code) return err("Referral code required", 400, origin);

        const me = await env.DB.prepare("SELECT referral_code, referred_by FROM profiles WHERE uid = ?").bind(auth.uid).first<{ referral_code: string | null; referred_by: string | null }>();
        if (me?.referred_by) {
          return err("You have already used a referral code", 400, origin);
        }
        if (me?.referral_code === code) {
          return err("You cannot use your own referral code", 400, origin);
        }

        const referrer = await env.DB.prepare("SELECT uid FROM profiles WHERE referral_code = ?").bind(code).first<{ uid: string }>();
        if (!referrer || referrer.uid === auth.uid) {
          return err("Invalid referral code", 404, origin);
        }

        // Anti-farming: the referee must have a real, complete profile
        // (no empty Sybil accounts), and each referrer is capped at 100
        // successful referrals per calendar month.
        const referee = await env.DB.prepare("SELECT age, photos, location FROM profiles WHERE uid = ?").bind(auth.uid).first<{ age: number | null; photos: string | null; location: string | null }>();
        if (!referee || referee.age == null || !referee.location || !parseJsonArray(referee.photos).length) {
          return err("Complete your profile (age, photo, location) before applying a referral code", 400, origin);
        }
        const refCount = await env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE referred_by = ? AND created_at >= ?").bind(referrer.uid, monthStartIso()).first<{ c: number }>();
        if ((refCount?.c || 0) >= 100) {
          return err("This referral code has reached its monthly limit", 400, origin);
        }

        // Claim the referral atomically: parallel requests all saw
        // referred_by = NULL, so only the UPDATE that still finds NULL may
        // credit the referrer (otherwise N requests farm N × 5 likes).
        const claim = await env.DB.prepare(
          "UPDATE profiles SET referred_by = ?, likes_remaining = COALESCE(likes_remaining, 10) + 5, updated_at = ? WHERE uid = ? AND referred_by IS NULL"
        ).bind(referrer.uid, new Date().toISOString(), auth.uid).run();
        if (!claim.meta.changes) {
          return err("You have already used a referral code", 400, origin);
        }
        await env.DB.prepare("UPDATE profiles SET likes_remaining = COALESCE(likes_remaining, 10) + 5, updated_at = ? WHERE uid = ?")
          .bind(new Date().toISOString(), referrer.uid).run();

        return json({ ok: true, bonusLikes: 5 }, 200, origin);
      }

      if (method === "GET" && path === "/api/referral/stats") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const r = await env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE referred_by = ?").bind(auth.uid).first<{ c: number }>();
        const count = r?.c || 0;
        return json({ referralsCount: count, likesEarned: count * 5 }, 200, origin);
      }

      // ── Likes (who liked me) ──────────────────────────────────────────
      // Premium sees all likers; free users see them only while they still
      // have free matches left this month (mirrors the app's blur paywall).
      if (method === "GET" && path === "/api/likes") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const tier = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(auth.uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
        if (!isPremiumActive(tier)) {
          const used = await freeMatchesUsedThisMonth(env.DB, auth.uid);
          if (used >= FREE_MATCHES_PER_MONTH) {
            return err("Upgrade to premium to see who liked you", 403, origin);
          }
        }
        // One row per from_uid (latest wins) so the same profile can never
        // appear twice in "who liked you" — legacy duplicates included.
        // Blocked pairs and non-visible (banned/removed) accounts never show.
        const limit = clampLimit(url.searchParams.get("limit"), 500, 2000);
        const result = rows(await env.DB.prepare(
          "SELECT l.* FROM likes l " +
          "JOIN profiles p ON p.uid = l.from_uid AND p.moderation_status = 'clear' " +
          "WHERE l.id IN (SELECT MAX(id) FROM likes WHERE to_uid = ? AND from_uid != ? GROUP BY from_uid) " +
          "AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid = ? AND b.blocked_uid = l.from_uid) OR (b.blocker_uid = l.from_uid AND b.blocked_uid = ?)) " +
          "ORDER BY l.created_at DESC LIMIT ?"
        ).bind(auth.uid, auth.uid, auth.uid, auth.uid, limit).all());
        return json(result.map((r: Record<string, unknown>) => ({
          id: r.id, fromUid: r.from_uid, toUid: r.to_uid,
          createdAt: r.created_at, isSuperLike: Boolean(r.is_super_like),
        })), 200, origin);
      }

      // ── Like state for a single target (drives accept/like buttons) ──
      if (method === "GET" && path === "/api/like-state") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const targetUid = url.searchParams.get("targetUid") || "";
        if (!targetUid || targetUid === auth.uid) return json({ iLiked: false, likedMe: false }, 200, origin);
        const [mine, theirs] = await Promise.all([
          env.DB.prepare("SELECT 1 AS x FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(auth.uid, targetUid).first(),
          env.DB.prepare("SELECT 1 AS x FROM likes WHERE from_uid = ? AND to_uid = ? LIMIT 1").bind(targetUid, auth.uid).first(),
        ]);
        return json({ iLiked: Boolean(mine), likedMe: Boolean(theirs) }, 200, origin);
      }

      // ── Profile views ─────────────────────────────────────────────────
      if (method === "POST" && path === "/api/profile-view") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `view:${auth.uid}`, 120, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }
        const body = (await boundedJson(request)) as { targetUid?: string };
        if (!body.targetUid || body.targetUid === auth.uid) return json({ ok: true }, 200, origin);

        const viewer = await env.DB.prepare("SELECT incognito FROM profiles WHERE uid = ?").bind(auth.uid).first<{ incognito: number | null }>();
        if (viewer?.incognito) return json({ ok: true }, 200, origin);

        await env.DB.prepare("INSERT OR REPLACE INTO profile_views (viewer_uid, target_uid, viewed_at) VALUES (?, ?, ?)").bind(auth.uid, body.targetUid, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/profile-views") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const result = rows(await env.DB.prepare("SELECT viewer_uid, viewed_at FROM profile_views WHERE target_uid = ? AND viewer_uid != ? ORDER BY viewed_at DESC LIMIT 50").bind(auth.uid, auth.uid).all());
        return json(result.map((r: Record<string, unknown>) => ({ viewerUid: r.viewer_uid, viewedAt: r.viewed_at })), 200, origin);
      }

      if (method === "DELETE" && path === "/api/profile-views") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        await env.DB.prepare("DELETE FROM profile_views WHERE target_uid = ?").bind(auth.uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Reports ───────────────────────────────────────────────────────
      if (method === "POST" && path === "/api/report") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        if (!(await checkRateLimit(env.DB, `report:${auth.uid}`, 30, 60))) {
          return err("Too many reports. Please slow down.", 429, origin);
        }
        const body = (await boundedJson(request)) as { reportedUid?: string; reason?: string; details?: string };
        const reportedUid = (body.reportedUid || "").trim();
        const reason = (body.reason || "").trim();
        const details = (body.details || "").trim();
        if (!reportedUid || !reason) return err("reportedUid and reason required", 400, origin);
        if (reportedUid === auth.uid) return err("You cannot report yourself", 400, origin);
        if (reason.length > 120 || details.length > 2000) return err("Report text is too long", 400, origin);
        const target = await env.DB.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(reportedUid).first();
        if (!target) return err("Profile not found", 404, origin);
        const duplicate = await env.DB.prepare("SELECT id FROM reports WHERE reporter_uid = ? AND reported_uid = ? AND status IN ('open', 'reviewing') LIMIT 1").bind(auth.uid, reportedUid).first();
        if (duplicate) return err("You already have an open report for this profile", 409, origin);
        await env.DB.prepare("INSERT INTO reports (reporter_uid, reported_uid, reason, details) VALUES (?, ?, ?, ?)").bind(auth.uid, reportedUid, reason, details).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Account deletion ──────────────────────────────────────────────
      if (method === "DELETE" && path === "/api/account") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        const uid = auth.uid;

        // Every delete runs in ONE batch, messages-by-match before the match
        // rows vanish, and the profile row goes last: a failure mid-way can
        // never leave a half-deleted account or orphan rows.
        await purgeAccountData(env, uid);

        logJson("info", "account_deleted", { uid });
        return json({ ok: true }, 200, origin);
      }

      // ── Photo delete ──────────────────────────────────────────────────
      if (method === "DELETE" && path === "/api/photo") {
        const auth = await requireAuth(request, env);
        if (auth instanceof Response) return auth;
        let key = url.searchParams.get("key") || "";
        // Accept both a full R2 public URL and a bare key
        if (key.startsWith("http")) {
          key = decodeURIComponent(new URL(key).pathname).replace(/^\//, "");
        }
        if (!key || !key.startsWith(`${auth.uid}/`)) return err("Invalid key", 400, origin);
        await env.PHOTOS.delete(key);
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: plan tier (for chat worker, no auth needed) ─────────
      if (method === "GET" && path.startsWith("/api/internal/plan-tier/")) {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?").bind(uid).first<{ plan_tier: string | null; premium_status: string | null; premium_expires_at: string | null }>();
        return json({ tier: isPremiumActive(r) ? r!.plan_tier : "free" }, 200, origin);
      }

      // ── Internal: touch match (for chat worker, no auth needed) ───────
      if (method === "POST" && path === "/api/internal/touch-match") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { matchId?: string; targetUid?: string; lastMessage?: string };
        if (!body.matchId) return err("matchId required", 400, origin);

        const now = new Date().toISOString();
        const lastMsg = typeof body.lastMessage === "string" ? body.lastMessage.slice(0, 250) : null;

        if (body.targetUid) {
          // Atomic unread bookkeeping: json_insert appends the recipient only
          // when not already present, so parallel messages can't drop an
          // entry the way a read-modify-write can.
          if (lastMsg) {
            await env.DB.prepare(
              `UPDATE matches SET last_message_at = ?, last_message = ?, unread_by = (
                 CASE WHEN EXISTS (
                   SELECT 1 FROM json_each(matches.unread_by) WHERE value = ?
                 ) THEN matches.unread_by ELSE json_insert(COALESCE(matches.unread_by, '[]'), '$[#]', ?) END
               ) WHERE id = ?`
            ).bind(now, lastMsg, body.targetUid, body.targetUid, body.matchId).run();
          } else {
            await env.DB.prepare(
              `UPDATE matches SET last_message_at = ?, unread_by = (
                 CASE WHEN EXISTS (
                   SELECT 1 FROM json_each(matches.unread_by) WHERE value = ?
                 ) THEN matches.unread_by ELSE json_insert(COALESCE(matches.unread_by, '[]'), '$[#]', ?) END
               ) WHERE id = ?`
            ).bind(now, body.targetUid, body.targetUid, body.matchId).run();
          }
        } else {
          if (lastMsg) {
            await env.DB.prepare("UPDATE matches SET last_message_at = ?, last_message = ? WHERE id = ?")
              .bind(now, lastMsg, body.matchId).run();
          } else {
            await env.DB.prepare("UPDATE matches SET last_message_at = ? WHERE id = ?").bind(now, body.matchId).run();
          }
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: minimal identity lookup (push sender) ───────────────
      if (method === "GET" && path === "/api/internal/profile-name") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = url.searchParams.get("uid") || "";
        if (!uid) return err("uid required", 400, origin);
        const row = await env.DB.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(uid).first<{ full_name: string | null }>();
        return json({ name: row?.full_name || "" }, 200, origin);
      }

      // ── Internal: full account purge (used by the web delete route) ──
      if (method === "DELETE" && path.startsWith("/api/internal/account/")) {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = decodeURIComponent(path.slice("/api/internal/account/".length));
        if (!uid) return err("uid required", 400, origin);
        await purgeAccountData(env, uid);
        logJson("info", "account_deleted_internal", { uid });
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: push subscription lookup (for web push sender) ───────
      if (method === "GET" && path.startsWith("/api/internal/push-subscription/")) {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT push_subscription, fcm_token, notification_prefs, locale FROM profiles WHERE uid = ?").bind(uid).first<{ push_subscription: string | null; fcm_token: string | null; notification_prefs: string | null; locale: string | null }>();
        let prefs: Record<string, boolean> | null = null;
        try { prefs = r?.notification_prefs ? JSON.parse(r.notification_prefs) : null; } catch { prefs = null; }
        return json({ pushSubscription: r?.push_subscription || null, fcmToken: r?.fcm_token || null, notificationPrefs: prefs, locale: r?.locale || null }, 200, origin);
      }

      if (method === "DELETE" && path.startsWith("/api/internal/push-subscription/")) {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = path.split("/").pop();
        if (!uid) return err("uid required", 400, origin);
        // kind=fcm clears only the stale native token; the web subscription
        // may still be valid (and vice versa).
        if (url.searchParams.get("kind") === "fcm") {
          await env.DB.prepare("UPDATE profiles SET fcm_token = NULL WHERE uid = ?").bind(uid).run();
        } else {
          await env.DB.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(uid).run();
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: email OTP storage (for Vercel API routes) ──────────
      if (method === "POST" && path === "/api/internal/otp") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { email?: string; codeHash?: string; expiresAt?: string };
        const email = (body.email || "").trim().toLowerCase();
        if (!email || !body.codeHash || !body.expiresAt) return err("email, codeHash and expiresAt required", 400, origin);
        await env.DB.prepare(
          "INSERT INTO otps (email, code_hash, purpose, expires_at, attempts) VALUES (?, ?, 'delete', ?, 0) " +
          "ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, purpose = excluded.purpose, expires_at = excluded.expires_at, attempts = 0"
        ).bind(email, body.codeHash, body.expiresAt).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/otp") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        const r = await env.DB.prepare("SELECT code_hash, expires_at, attempts FROM otps WHERE email = ?").bind(email).first<{ code_hash: string; expires_at: string; attempts: number }>();
        if (!r) return json({ found: false }, 200, origin);
        return json({ found: true, codeHash: r.code_hash, expiresAt: r.expires_at, attempts: r.attempts }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/otp/attempts") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        await env.DB.prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
        return json({ ok: true }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/otp") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const email = (url.searchParams.get("email") || "").trim().toLowerCase();
        if (!email) return err("email required", 400, origin);
        await env.DB.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: Telegram chat-bot state + identity ───────────────────
      // All of these require the shared INTERNAL_SECRET. The Next.js bot
      // route is the only caller.

      // Resolve a Meetzo profile from a Telegram user id (owner view, so the
      // bot can read/write the user's own account with their ID token).
      if (method === "GET" && path === "/api/internal/telegram-profile") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const telegramId = (url.searchParams.get("telegramId") || "").trim();
        if (!telegramId) return err("telegramId required", 400, origin);
        const r = await env.DB.prepare("SELECT * FROM profiles WHERE telegram_id = ?").bind(telegramId).first<ProfileRow>();
        if (!r) return json({ found: false }, 200, origin);
        return json({ found: true, profile: mapProfile(r, true) }, 200, origin);
      }

      // Reveal a match partner's Telegram contact. The bot calls this ONLY
      // after confirming a mutual match exists, and only when the partner
      // opted in (telegram_visible = 1).
      if (method === "GET" && path === "/api/internal/telegram-contact") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const r = await env.DB.prepare("SELECT telegram_id, telegram_username, telegram_visible, full_name FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null; telegram_username: string | null; telegram_visible: number | null; full_name: string | null }>();
        if (!r?.telegram_id) return json({ found: false }, 200, origin);
        return json({
          found: true,
          telegramId: r.telegram_id,
          telegramUsername: r.telegram_username,
          visible: Boolean(r.telegram_visible ?? 1),
          displayName: r.full_name ?? "",
        }, 200, origin);
      }

      // Clear a stale Telegram link from every account except one. Used
      // when the owner of a Telegram id proves email ownership (OTP) of
      // another account and moves the link — one Telegram id, one account.
      // Without exceptUid this is a full disconnect (bot /logout): the link
      // is cleared on every account so the match + chat notification paths
      // can never resolve this chat again.
      if (method === "POST" && path === "/api/internal/telegram-unlink") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { telegramId?: string; exceptUid?: string };
        const telegramId = (body.telegramId || "").trim();
        const exceptUid = (body.exceptUid || "").trim();
        if (!telegramId) return err("telegramId required", 400, origin);
        if (exceptUid) {
          await env.DB.prepare("UPDATE profiles SET telegram_id = NULL, telegram_username = NULL, telegram_visible = 1 WHERE telegram_id = ? AND uid != ?").bind(telegramId, exceptUid).run();
        } else {
          await env.DB.prepare("UPDATE profiles SET telegram_id = NULL, telegram_username = NULL, telegram_visible = 1 WHERE telegram_id = ?").bind(telegramId).run();
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: offline in-bot chat queue ─────────────────────────
      // A match partner who never opened the bot still gets every message:
      // the bot stores them here and flushes on their next bot open.
      if (method === "POST" && path === "/api/internal/telegram-queue") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as {
          matchId?: string; senderUid?: string; senderName?: string; recipientUid?: string;
          senderChatId?: number; messageId?: number; text?: string; hasPhoto?: boolean;
        };
        const matchId = (body.matchId || "").trim();
        const senderUid = (body.senderUid || "").trim();
        const recipientUid = (body.recipientUid || "").trim();
        if (!matchId || !senderUid || !recipientUid) return err("matchId, senderUid and recipientUid required", 400, origin);
        const pending = await env.DB.prepare(
          "SELECT COUNT(*) AS c FROM telegram_messages WHERE match_id = ? AND delivered = 0"
        ).bind(matchId).first<{ c: number }>();
        if ((pending?.c || 0) >= 50) return err("Inbox full — they need to open the bot to receive more", 429, origin);
        const r = await env.DB.prepare(
          "INSERT INTO telegram_messages (match_id, sender_uid, sender_name, recipient_uid, sender_chat_id, message_id, text, has_photo) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).bind(
          matchId, senderUid, (body.senderName || "").slice(0, 60), recipientUid,
          body.senderChatId ?? null, body.messageId ?? null,
          (body.text || "").slice(0, 2000), body.hasPhoto ? 1 : 0,
        ).run();
        return json({ ok: true, id: r.meta.last_row_id }, 200, origin);
      }

      if (method === "GET" && path === "/api/internal/telegram-pending") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const result = rows(await env.DB.prepare(
          "SELECT id, match_id, sender_uid, sender_name, sender_chat_id, message_id, text, has_photo, created_at FROM telegram_messages WHERE recipient_uid = ? AND delivered = 0 ORDER BY id ASC LIMIT 50"
        ).bind(uid).all());
        return json(result.map((m: Record<string, unknown>) => ({
          id: m.id, matchId: m.match_id, senderUid: m.sender_uid, senderName: m.sender_name,
          senderChatId: m.sender_chat_id, messageId: m.message_id, text: m.text,
          hasPhoto: Boolean(m.has_photo), createdAt: m.created_at,
        })), 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-pending/delivered") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { ids?: number[] };
        const ids = Array.isArray(body.ids) ? body.ids.filter((n) => Number.isSafeInteger(n)).slice(0, 50) : [];
        if (!ids.length) return json({ ok: true, cleared: 0 }, 200, origin);
        const placeholders = ids.map(() => "?").join(", ");
        const r = await env.DB.prepare(`UPDATE telegram_messages SET delivered = 1 WHERE id IN (${placeholders})`).bind(...ids).run();
        return json({ ok: true, cleared: r.meta.changes || 0 }, 200, origin);
      }

      // Resolve a Telegram chat target for cross-surface notifications.
      // Returns the bot chat id (if the user opened the bot) plus an
      // optional display name for the actor. Never exposes message content.
      if (method === "GET" && path === "/api/internal/notify-chat") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = (url.searchParams.get("uid") || "").trim();
        const sender = (url.searchParams.get("sender") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        const prof = await env.DB.prepare("SELECT telegram_id FROM profiles WHERE uid = ?").bind(uid).first<{ telegram_id: string | null }>();
        let chatId: number | null = null;
        if (prof?.telegram_id) {
          const st = await env.DB.prepare("SELECT state FROM telegram_state WHERE telegram_id = ?").bind(prof.telegram_id).first<{ state: string }>();
          if (st) {
            try {
              // /logout must silence "sent you a message" pages too.
              const parsed = JSON.parse(st.state) as { chatId?: number; loggedOut?: boolean };
              if (typeof parsed.chatId === "number" && parsed.loggedOut !== true) chatId = parsed.chatId;
            } catch { /* ignore malformed state */ }
          }
        }
        let senderName = "Someone";
        if (sender) {
          const sp = await env.DB.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(sender).first<{ full_name: string | null }>();
          if (sp?.full_name) senderName = sp.full_name;
        }
        return json({ chatId, senderName }, 200, origin);
      }

      // Internal: Telegram dating bot state (dating-only, groups removed)
      // Durable per-user conversation state for the chat bot.
      if (method === "GET" && path === "/api/internal/telegram-state") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const telegramId = (url.searchParams.get("telegramId") || "").trim();
        if (!telegramId) return err("telegramId required", 400, origin);
        const r = await env.DB.prepare("SELECT state FROM telegram_state WHERE telegram_id = ?").bind(telegramId).first<{ state: string }>();
        if (!r) return json({ found: false }, 200, origin);
        let state: Record<string, unknown> = {};
        try { state = JSON.parse(r.state) as Record<string, unknown>; } catch { /* corrupted -> fresh */ }
        return json({ found: true, state }, 200, origin);
      }

      if (method === "POST" && path === "/api/internal/telegram-state") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { telegramId?: string; state?: unknown };
        const telegramId = (body.telegramId || "").trim();
        if (!telegramId || typeof body.state !== "object" || body.state === null) return err("telegramId and state required", 400, origin);
        const serialized = JSON.stringify(body.state).slice(0, 20000);
        await env.DB.prepare(
          "INSERT INTO telegram_state (telegram_id, state, updated_at) VALUES (?, ?, ?) " +
          "ON CONFLICT(telegram_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at"
        ).bind(telegramId, serialized, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: sliding-window rate limit (for Vercel API routes) ────
      if (method === "POST" && path === "/api/internal/rate-limit") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const body = (await boundedJson(request)) as { key?: string; max?: number; windowSeconds?: number };
        const key = (body.key || "").toString().slice(0, 200);
        const max = Math.max(1, Number(body.max) || 1);
        const windowSeconds = Math.max(1, Number(body.windowSeconds) || 60);
        if (!key) return err("key required", 400, origin);
        // Reuse the single atomic UPSERT instead of SELECT-then-UPDATE, which
        // let parallel requests all observe the same count and overshoot.
        const allowed = await checkRateLimit(env.DB, key, max, windowSeconds);
        const r = await env.DB.prepare("SELECT count, window_start FROM rate_limits WHERE key = ?").bind(key)
          .first<{ count: number; window_start: string }>();
        const startMs = r?.window_start ? Date.parse(r.window_start.includes("T") ? r.window_start : `${r.window_start.replace(" ", "T")}Z`) : Date.now();
        return json({
          allowed,
          remaining: allowed ? Math.max(0, max - (r?.count ?? 1)) : 0,
          resetAt: startMs + windowSeconds * 1000,
        }, 200, origin);
      }

      // ── Internal: send a web push (for chat worker / Vercel routes) ────
      if (method === "POST" && path === "/api/internal/push-send") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await boundedJson(request)) as { uid?: string; title?: string; body?: string; url?: string; type?: string };
        if (!body.uid) return err("uid required", 400, origin);
        const prof = await env.DB.prepare("SELECT push_subscription, notification_prefs FROM profiles WHERE uid = ?").bind(body.uid).first<{ push_subscription: string | null; notification_prefs: string | null }>();
        if (!prof?.push_subscription) return json({ ok: true, skipped: "no-subscription" }, 200, origin);
        const prefs = prof.notification_prefs ? (() => { try { return JSON.parse(prof.notification_prefs) as Record<string, boolean>; } catch { return {} as Record<string, boolean>; } })() : {};
        const type = body.type || "general";
        if (prefs[type] === false) return json({ ok: true, skipped: "prefs" }, 200, origin);
        let sub: PushSubscriptionLike;
        try {
          sub = JSON.parse(prof.push_subscription) as PushSubscriptionLike;
        } catch {
          await env.DB.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(body.uid).run();
          return json({ ok: true, skipped: "invalid-subscription" }, 200, origin);
        }
        const status = await sendWebPush(env, sub, body.title || "Meetzo", body.body || "", body.url || "/");
        if (status === 404 || status === 410) {
          await env.DB.prepare("UPDATE profiles SET push_subscription = NULL WHERE uid = ?").bind(body.uid).run();
        }
        return json({ ok: true, status }, 200, origin);
      }

      // ── Internal: blocked check (for chat worker) ──────────────────────
      if (method === "GET" && path === "/api/internal/block-check") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const a = url.searchParams.get("a");
        const b = url.searchParams.get("b");
        if (!a || !b) return err("a and b required", 400, origin);
        const r = await env.DB.prepare("SELECT 1 AS x FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1").bind(a, b, b, a).first();
        return json({ blocked: Boolean(r) }, 200, origin);
      }

      // ── Appeal (banned users / support requests) ──────────────────────
      // Kept open (banned users may still need it) but IP rate-limited.
      if (method === "POST" && path === "/api/appeal") {
        const ipKey = request.headers.get("CF-Connecting-IP") || "unknown";
        if (!(await checkRateLimit(env.DB, `appeal:${ipKey}`, 5, 3600))) {
          return err("Too many appeals. Please try again later.", 429, origin);
        }
        const body = (await boundedJson(request)) as { email?: string; reason?: string; details?: string };
        const authResult = await requireAuth(request, env, { allowBanned: true }).catch(() => null);
        const authUser = authResult && !(authResult instanceof Response) ? authResult : null;
        const profile = authUser ? await env.DB.prepare("SELECT email FROM profiles WHERE uid = ?").bind(authUser.uid).first<{ email: string | null }>() : null;
        const email = (body.email || profile?.email || "").trim().toLowerCase();
        const reason = (body.reason || "").toString().trim();
        const details = (body.details || "").toString().trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("A valid email is required", 400, origin);
        if (reason.length < 10 || reason.length > 2000 || details.length > 4000) return err("Appeal text is outside the allowed length", 400, origin);
        await env.DB.prepare("INSERT INTO appeals (id, uid, email, reason, details, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)")
          .bind(crypto.randomUUID(), authUser?.uid || null, email, reason, details, new Date().toISOString(), new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Data export (GDPR-style; messages excluded — E2E encrypted) ───
      if (method === "GET" && path === "/api/export") {
        const auth = await requireAuth(request, env, { allowBanned: true });
        if (auth instanceof Response) return auth;
        const [profile, matches, likes, views, reports, payments, blocks, compliments, referrals, logins, feedback, appeals, telegramMessages] = await Promise.all([
          env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<ProfileRow>(),
          env.DB.prepare("SELECT m.* FROM matches m JOIN match_participants p ON p.match_id = m.id WHERE p.uid = ?").bind(auth.uid).all(),
          env.DB.prepare("SELECT * FROM likes WHERE from_uid = ? OR to_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM profile_views WHERE viewer_uid = ? OR target_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM payments WHERE uid = ?").bind(auth.uid).all(),
          env.DB.prepare("SELECT * FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT * FROM compliments WHERE from_uid = ? OR to_uid = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT uid, full_name, referral_code, referred_by, created_at FROM profiles WHERE uid = ? OR referred_by = ?").bind(auth.uid, auth.uid).all(),
          env.DB.prepare("SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 200").bind(auth.uid).all(),
          env.DB.prepare("SELECT subject, message, status, admin_reply, created_at FROM feedback WHERE uid = ?").bind(auth.uid).all(),
          env.DB.prepare("SELECT reason, details, status, admin_reply, created_at FROM appeals WHERE uid = ?").bind(auth.uid).all(),
          env.DB.prepare("SELECT sender_uid, recipient_uid, text, created_at FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ?").bind(auth.uid, auth.uid).all(),
        ]);
        return json({
          exportedAt: new Date().toISOString(),
          profile: profile ? mapProfile(profile) : null,
          matches: rows(matches),
          likes: rows(likes),
          profileViews: rows(views),
          reports: rows(reports),
          payments: rows(payments),
          blocks: rows(blocks),
          compliments: rows(compliments),
          referrals: rows(referrals),
          loginLogs: rows(logins),
          feedback: rows(feedback),
          appeals: rows(appeals),
          telegramMessages: rows(telegramMessages),
          note: "Chat history is not included in this export.",
        }, 200, origin);
      }

      // ── Analytics events (auth required + rate-limited) ─────────────
      if (method === "POST" && path === "/api/events") {
        const body = (await boundedJson(request)) as { name?: string; page?: string; locale?: string; uid?: string; data?: Record<string, unknown> };
        let uid: string;
        if (requireInternal(request, env)) {
          // Server-to-server (Vercel route) call: the shared secret stands in
          // for the Firebase token and the body carries the acting uid.
          uid = (body.uid || "").toString().slice(0, 128);
          if (!uid) return err("uid required", 400, origin);
        } else {
          const auth = await requireAuth(request, env);
          if (auth instanceof Response) return auth;
          uid = auth.uid;
        }
        if (!(await checkRateLimit(env.DB, `events:${uid}`, 120, 60))) {
          return err("Too many requests. Please slow down.", 429, origin);
        }
        const name = (body.name || "").toString().slice(0, 100);
        if (!name) return err("name required", 400, origin);
        await env.DB.prepare("INSERT INTO events (name, uid, page, locale, data, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(name, uid, body.page?.slice(0, 100) || null, body.locale?.slice(0, 10) || null, body.data ? JSON.stringify(body.data).slice(0, 2000) : null, new Date().toISOString()).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Login activity log ────────────────────────────────────────────
      // IP/country come from Cloudflare headers (client-supplied values ignored).
      if (method === "POST" && path === "/api/login-log") {
        const body = (await boundedJson(request)) as { device?: string; ip?: string; country?: string; uid?: string };
        let uid: string;
        if (requireInternal(request, env)) {
          uid = (body.uid || "").toString().slice(0, 128);
          if (!uid) return err("uid required", 400, origin);
        } else {
          const auth = await requireAuth(request, env);
          if (auth instanceof Response) return auth;
          uid = auth.uid;
        }
        const realIp = request.headers.get("CF-Connecting-IP") || null;
        const realCountry = request.headers.get("CF-IPCountry") || body.country?.slice(0, 64) || null;
        await env.DB.prepare("INSERT INTO login_logs (uid, device, ip, country, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(uid, body.device?.slice(0, 200) || null, realIp, realCountry, new Date().toISOString()).run();
        const [recent, prof] = await Promise.all([
          env.DB.prepare("SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC LIMIT 10").bind(uid).all(),
          env.DB.prepare("SELECT locale, email FROM profiles WHERE uid = ?").bind(uid).first<{ locale: string | null; email: string | null }>(),
        ]);
        return json({ ok: true, locale: prof?.locale || null, email: prof?.email || null, recent: rows(recent) }, 200, origin);
      }

      // ── Feedback (user-facing) ────────────────────────────────────────
      if (method === "POST" && path === "/api/feedback") {
        const auth = await requireAuth(request, env, { allowBanned: true });
        if (auth instanceof Response) return auth;
        const body = (await boundedJson(request)) as { subject?: string; message?: string; imageUrl?: string };
        const subject = (body.subject || "").toString().trim().slice(0, 200);
        const message = (body.message || "").toString().trim().slice(0, 5000);
        if (!message) return err("message required", 400, origin);
        const prof = await env.DB.prepare("SELECT email, full_name FROM profiles WHERE uid = ?").bind(auth.uid).first<{ email: string | null; full_name: string | null }>();
        const id = crypto.randomUUID();
        await env.DB.prepare(
          "INSERT INTO feedback (id, uid, email, subject, message, image_url, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)"
        ).bind(id, auth.uid, prof?.email || null, subject, message, body.imageUrl?.startsWith("https://") ? body.imageUrl.slice(0, 2000) : null, new Date().toISOString()).run();
        return json({ ok: true, id }, 200, origin);
      }



      // ── Admin: full user report card (details + history) ─────────────
      if (method === "GET" && path === "/api/admin/user-detail") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const uid = url.searchParams.get("uid") || "";
        if (!uid) return err("uid required", 400, origin);

        const safeAll = async (p: D1PreparedStatement) => {
          try {
            return await p.all();
          } catch {
            return { results: [], success: true, meta: {} } as unknown as D1Result<unknown>;
          }
        };

        const [prof, swipes, likes, views, matches, compliments, reports, feedback, payments, appeals, messages, logins] = await Promise.all([
          env.DB.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<ProfileRow>().catch(() => null),
          safeAll(env.DB.prepare("SELECT action, target_uid, created_at FROM swipes WHERE swiper_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT from_uid, is_super_like, created_at FROM likes WHERE to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT viewer_uid, viewed_at FROM profile_views WHERE target_uid = ? ORDER BY viewed_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT users, created_at FROM matches WHERE users LIKE ? ORDER BY created_at DESC LIMIT 20").bind(`%"${uid}"%`)),
          safeAll(env.DB.prepare("SELECT from_uid, to_uid, text, created_at FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid, uid)),
          safeAll(env.DB.prepare("SELECT reporter_uid, reason, details, status, created_at FROM reports WHERE reported_uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT subject, message, status, created_at FROM feedback WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT plan_id, plan_name, amount, status, created_at, paid_at FROM payments WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT reason, details, status, admin_reply, action, created_at FROM appeals WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(uid)),
          safeAll(env.DB.prepare("SELECT sender_uid, timestamp FROM messages WHERE sender_uid = ? ORDER BY timestamp DESC LIMIT 20").bind(uid)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM login_logs WHERE uid = ?").bind(uid).first<{ c: number }>().catch(() => null),
        ]);

        const count = (r: D1Result<unknown> | null | undefined) => rows(r).length;
        return json({
          profile: prof ? mapProfileForConsole(prof, auth.role) : null,
          stats: {
            swipesGiven: count(swipes),
            likesReceived: count(likes),
            viewsReceived: count(views),
            matches: count(matches),
            compliments: count(compliments),
            reportsAgainst: count(reports),
            feedbackCount: count(feedback),
            paymentsCount: count(payments),
            appealsCount: count(appeals),
            messagesSent: count(messages),
            logins: logins?.c || 0,
          },
          recent: {
            swipes: rows(swipes),
            likes: rows(likes),
            views: rows(views),
            matches: rows(matches),
            compliments: rows(compliments),
            reports: rows(reports),
            feedback: rows(feedback),
            payments: rows(payments),
            appeals: rows(appeals),
            messages: rows(messages),
          },
        }, 200, origin);
      }

      // ── Admin: check (lightweight runtime gate for the admin UI) ──────
      if (method === "GET" && path === "/api/admin/check") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        return json({ admin: true, role: auth.role }, 200, origin);
      }

      // ── Admin: stats ──────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/stats") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const today = new Date().toISOString().slice(0, 10);
        const [users, newToday, matches, messages, openReports, openFeedback, feedback, openAppeals, revenue] = await Promise.all([
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE created_at >= ?").bind(today).first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM matches").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM messages").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM feedback WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM feedback").first<{ c: number }>(),
          env.DB.prepare("SELECT COUNT(*) AS c FROM appeals WHERE status = 'open'").first<{ c: number }>(),
          env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE status IN ('captured', 'authorized')").first<{ s: number }>(),
        ]);
        return json({
          users: users?.c || 0,
          newToday: newToday?.c || 0,
          matches: matches?.c || 0,
          messages: messages?.c || 0,
          openReports: openReports?.c || 0,
          openFeedback: openFeedback?.c || 0,
          totalFeedback: feedback?.c || 0,
          openAppeals: openAppeals?.c || 0,
          totalRevenue: revenue?.s || 0,
        }, 200, origin);
      }

      // ── Admin: analytics ecosystem ────────────────────────────────────
      // Read-only aggregate snapshot for the Analytics tab: traffic,
      // users, engagement, storage and live connection health.
      if (method === "GET" && path === "/api/admin/analytics") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;

        const nowMs = Date.now();
        const iso = (ms: number) => new Date(ms).toISOString();
        const since = (days: number) => iso(nowMs - days * 86_400_000);
        const dayStart = iso(nowMs - (nowMs % 86_400_000));

        const count = (r: D1Result | undefined, key = "c"): number => {
          const row = r?.results?.[0] as Record<string, unknown> | undefined;
          return Number(row?.[key] ?? 0) || 0;
        };
        const groups = (r: D1Result | undefined, keyName: string): Array<{ name: string; count: number }> =>
          (r?.results || []).map((row) => {
            const rec = row as Record<string, unknown>;
            return { name: String(rec[keyName] ?? "unknown"), count: Number(rec.c ?? 0) || 0 };
          });

        // Traffic — one batched round trip for every aggregate. Rows are
        // written by recordTraffic() so created_at is always ISO-8601.
        const tr = await env.DB.batch([
          env.DB.prepare("SELECT COUNT(*) AS c FROM traffic_log WHERE created_at >= ?").bind(since(1)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM traffic_log WHERE created_at >= ?").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM traffic_log WHERE created_at >= ?").bind(since(30)),
          env.DB.prepare("SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS c, SUM(CASE WHEN status >= 400 THEN 1 ELSE 0 END) AS errors FROM traffic_log WHERE created_at >= ? GROUP BY day ORDER BY day").bind(since(14)),
          env.DB.prepare("SELECT substr(created_at, 12, 2) AS hour, COUNT(*) AS c FROM traffic_log WHERE created_at >= ? GROUP BY hour ORDER BY hour").bind(since(1)),
          env.DB.prepare("SELECT path, COUNT(*) AS c FROM traffic_log WHERE created_at >= ? GROUP BY path ORDER BY c DESC LIMIT 10").bind(since(7)),
          env.DB.prepare("SELECT CASE WHEN status < 300 THEN '2xx' WHEN status < 400 THEN '3xx' WHEN status < 500 THEN '4xx' ELSE '5xx' END AS cls, COUNT(*) AS c FROM traffic_log WHERE created_at >= ? GROUP BY cls").bind(since(7)),
          env.DB.prepare("SELECT country, COUNT(*) AS c FROM traffic_log WHERE created_at >= ? AND country IS NOT NULL AND country != '' GROUP BY country ORDER BY c DESC LIMIT 8").bind(since(7)),
          env.DB.prepare("SELECT COALESCE(AVG(ms), 0) AS avg, COALESCE(MAX(ms), 0) AS max FROM traffic_log WHERE created_at >= ?").bind(since(1)),
        ]);

        // Zero-filled 14-day series (UTC) for the bar chart.
        const byDay = new Map<string, { total: number; errors: number }>();
        for (const row of (tr[3].results || []) as Array<{ day: string; c: number; errors: number }>) {
          byDay.set(row.day, { total: Number(row.c) || 0, errors: Number(row.errors) || 0 });
        }
        const daily: Array<{ day: string; total: number; errors: number }> = [];
        for (let i = 13; i >= 0; i--) {
          const day = iso(nowMs - i * 86_400_000).slice(0, 10);
          const hit = byDay.get(day);
          daily.push({ day, total: hit?.total || 0, errors: hit?.errors || 0 });
        }

        // Zero-filled 24-hour series (UTC).
        const byHour = new Map<string, number>();
        for (const row of (tr[4].results || []) as Array<{ hour: string; c: number }>) {
          byHour.set(row.hour, Number(row.c) || 0);
        }
        const hourly: Array<{ hour: string; total: number }> = [];
        for (let i = 23; i >= 0; i--) {
          const hour = iso(nowMs - i * 3_600_000).slice(11, 13);
          hourly.push({ hour, total: byHour.get(hour) || 0 });
        }

        const statusClasses: Record<string, number> = { "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 };
        for (const row of (tr[6].results || []) as Array<{ cls: string; c: number }>) {
          if (row.cls in statusClasses) statusClasses[row.cls] = Number(row.c) || 0;
        }

        // Users — created_at / last_seen_at may be ISO or SQLite datetime(),
        // so normalize both sides before comparing.
        const ur = await env.DB.batch([
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime(?)").bind(dayStart),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime(?)").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(created_at) >= datetime(?)").bind(since(30)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime(?)").bind(since(1)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime(?)").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE datetime(last_seen_at) >= datetime(?)").bind(iso(nowMs - 5 * 60_000)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE plan_tier IS NOT NULL AND plan_tier != 'free' AND premium_status = 'active'"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE verified = 'verified'"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE moderation_status = 'banned'"),
          env.DB.prepare("SELECT gender, COUNT(*) AS c FROM profiles WHERE gender IS NOT NULL AND gender != '' GROUP BY gender ORDER BY c DESC"),
          env.DB.prepare("SELECT location, COUNT(*) AS c FROM profiles WHERE location IS NOT NULL AND location != '' GROUP BY location ORDER BY c DESC LIMIT 8"),
        ]);

        // Engagement.
        const er = await env.DB.batch([
          env.DB.prepare("SELECT COUNT(*) AS c FROM swipes"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime(?)").bind(since(1)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM swipes WHERE datetime(created_at) >= datetime(?)").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM likes WHERE is_super_like = 1"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM matches"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM matches WHERE datetime(created_at) >= datetime(?)").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profile_views"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profile_views WHERE datetime(viewed_at) >= datetime(?)").bind(since(7)),
          env.DB.prepare("SELECT COUNT(*) AS c FROM compliments"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM reports"),
          env.DB.prepare("SELECT COALESCE(SUM(amount), 0) AS s FROM payments WHERE status IN ('captured', 'authorized')"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM messages"),
        ]);

        // R2 bucket usage — paginate the listing (caps at 20k objects).
        let r2Objects = 0;
        let r2Bytes = 0;
        try {
          let cursor: string | undefined;
          for (let page = 0; page < 20; page++) {
            const listing = await env.PHOTOS.list(cursor ? { limit: 1000, cursor } : { limit: 1000 });
            for (const obj of listing.objects) {
              r2Objects += 1;
              r2Bytes += obj.size;
            }
            if (!listing.truncated) break;
            cursor = listing.cursor;
            if (!cursor) break;
          }
        } catch {
          /* bucket listing unavailable — keep zeros */
        }

        // Telegram bot identity (live getMe) + queue counters.
        const tgConfigured = Boolean(env.TELEGRAM_BOT_TOKEN);
        let botUsername: string | null = null;
        if (tgConfigured) {
          try {
            const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`, { signal: AbortSignal.timeout(4000) });
            const j = (await res.json()) as { ok?: boolean; result?: { username?: string } };
            if (j?.ok && j.result?.username) botUsername = j.result.username;
          } catch {
            /* timeout / network */
          }
        }
        const tgr = await env.DB.batch([
          env.DB.prepare("SELECT COUNT(*) AS c FROM telegram_groups"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM profiles WHERE telegram_id IS NOT NULL"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM telegram_messages"),
          env.DB.prepare("SELECT COUNT(*) AS c FROM telegram_messages WHERE delivered = 0"),
        ]);

        // D1 database size + table count via the Cloudflare API (D1 has no SQL
        // surface for its own file size). Best-effort — when the token secret
        // is absent the fields stay null and the console marks them untracked.
        let d1Bytes: number | null = null;
        let d1Tables: number | null = null;
        if (env.CLOUDFLARE_API_TOKEN && env.D1_DATABASE_ID && env.CLOUDFLARE_ACCOUNT_ID) {
          try {
            const probe = await fetch(
              `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}`,
              { headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` }, signal: AbortSignal.timeout(5000) }
            );
            if (probe.ok) {
              const j = (await probe.json()) as { result?: { file_size?: number; num_tables?: number } };
              const size = Number(j.result?.file_size);
              const tables = Number(j.result?.num_tables);
              if (Number.isFinite(size)) d1Bytes = size;
              if (Number.isFinite(tables)) d1Tables = tables;
            }
          } catch {
            /* probe failed — keep nulls */
          }
        }

        const avgRow = (tr[8].results?.[0] || {}) as { avg?: number; max?: number };

        return json({
          generatedAt: new Date().toISOString(),
          traffic: {
            last24h: count(tr[0]),
            last7d: count(tr[1]),
            last30d: count(tr[2]),
            daily,
            hourly,
            topPaths: (tr[5].results || []).map((row) => {
              const rec = row as Record<string, unknown>;
              return { path: String(rec.path ?? ""), count: Number(rec.c ?? 0) || 0 };
            }),
            statusClasses,
            countries: groups(tr[7], "country"),
            avgMs: Math.round(Number(avgRow.avg || 0)),
            maxMs: Math.round(Number(avgRow.max || 0)),
          },
          users: {
            total: count(ur[0]),
            newToday: count(ur[1]),
            new7d: count(ur[2]),
            new30d: count(ur[3]),
            active24h: count(ur[4]),
            active7d: count(ur[5]),
            onlineNow: count(ur[6]),
            premium: count(ur[7]),
            verified: count(ur[8]),
            banned: count(ur[9]),
            byGender: groups(ur[10], "gender"),
            byCountry: groups(ur[11], "location"),
          },
          engagement: {
            swipesTotal: count(er[0]),
            swipes24h: count(er[1]),
            swipes7d: count(er[2]),
            superLikes: count(er[3]),
            matchesTotal: count(er[4]),
            matches7d: count(er[5]),
            profileViewsTotal: count(er[6]),
            profileViews7d: count(er[7]),
            compliments: count(er[8]),
            reports: count(er[9]),
            revenue: Number((er[10].results?.[0] as { s?: number } | undefined)?.s || 0),
            messages: count(er[11]),
          },
          storage: {
            r2Objects,
            r2Bytes,
            d1Bytes,
            d1Tables,
            d1Tracked: Boolean(env.CLOUDFLARE_API_TOKEN && env.D1_DATABASE_ID),
            // Free-tier ceilings so the console can show "used / available".
            limits: { d1FreeBytes: 5 * 1024 * 1024 * 1024, r2FreeBytes: 10 * 1024 * 1024 * 1024 },
          },
          telegram: {
            configured: tgConfigured,
            botUsername,
            groups: count(tgr[0]),
            linkedUsers: count(tgr[1]),
            queued: count(tgr[2]),
            undelivered: count(tgr[3]),
          },
          connections: [
            { id: "d1", name: "Cloudflare D1", detail: "meetzo-db", connected: true },
            { id: "r2", name: "Cloudflare R2", detail: "meetzo-photos", connected: true },
            { id: "firebase", name: "Firebase Auth", detail: env.FIREBASE_PROJECT_ID || "not configured", connected: Boolean(env.FIREBASE_PROJECT_ID) },
            { id: "telegram", name: "Telegram Bot", detail: botUsername ? `@${botUsername}` : (tgConfigured ? "token configured" : "not configured"), connected: tgConfigured },
            { id: "push", name: "Web Push (VAPID)", detail: "browser notifications", connected: Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) },
            { id: "internal", name: "Internal API bridge", detail: "worker-to-worker", connected: Boolean(env.INTERNAL_SECRET) },
          ],
        }, 200, origin);
      }

      // ── Admin: reports ────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/reports") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM reports ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/report/")) {
        const auth = await requireModerator(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await boundedJson(request)) as { status?: string; adminUid?: string };
        const s = body.status;
        if (!id || !s || !["open", "reviewing", "resolved", "dismissed"].includes(s)) return err("invalid status", 400, origin);
        // Audit identity always comes from the verified caller, never the body.
        await env.DB.prepare("UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?")
          .bind(s, s === "open" ? null : new Date().toISOString(), s === "open" ? null : auth.uid, id).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Admin: profiles / user moderation ─────────────────────────────
      if (method === "GET" && path === "/api/admin/profiles") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const limit = clampLimit(url.searchParams.get("limit"), 100, 1000);
        const offset = Math.max(Number(url.searchParams.get("offset")) || 0, 0);
        const search = (url.searchParams.get("search") || "").trim().slice(0, 64);
        let query = "SELECT * FROM profiles";
        const vals: unknown[] = [];
        if (search) {
          // LIKE wildcards are escaped so % and _ match literally.
          query += " WHERE full_name LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR uid LIKE ? ESCAPE '\\'";
          const like = `%${escapeLike(search)}%`;
          vals.push(like, like, like);
        }
        query += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
        vals.push(limit, offset);
        const r = await env.DB.prepare(query).bind(...vals).all<ProfileRow>();
        return json(rows(r).map((p) => mapProfileForConsole(p, auth.role)), 200, origin);
      }

      // ── Admin: payments (revenue overview) ────────────────────────────
      if (method === "GET" && path === "/api/admin/payments") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
        const [total, month, recent] = await Promise.all([
          env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('captured', 'authorized') THEN amount WHEN status IN ('refunded', 'partially_refunded') THEN -ABS(amount) ELSE 0 END), 0) AS s, SUM(CASE WHEN status IN ('captured', 'authorized') THEN 1 ELSE 0 END) AS c FROM payments WHERE status IN ('captured', 'authorized', 'refunded', 'partially_refunded')").first<{ s: number; c: number }>(),
          env.DB.prepare("SELECT COALESCE(SUM(CASE WHEN status IN ('captured', 'authorized') THEN amount WHEN status IN ('refunded', 'partially_refunded') THEN -ABS(amount) ELSE 0 END), 0) AS s, SUM(CASE WHEN status IN ('captured', 'authorized') THEN 1 ELSE 0 END) AS c FROM payments WHERE status IN ('captured', 'authorized', 'refunded', 'partially_refunded') AND paid_at >= ?").bind(monthStart).first<{ s: number; c: number }>(),
          env.DB.prepare("SELECT * FROM payments ORDER BY created_at DESC LIMIT ?").bind(clampLimit(url.searchParams.get("limit"), 50, 500)).all<Record<string, unknown>>(),
        ]);
        return json({
          totalRevenue: total?.s || 0,
          totalPayments: total?.c || 0,
          monthRevenue: month?.s || 0,
          monthPayments: month?.c || 0,
          recent: rows(recent),
        }, 200, origin);
      }

      // ── Admin: appeals ────────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/appeals") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM appeals ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/appeal/")) {
        const auth = await requireModerator(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await boundedJson(request)) as { status?: string; adminReply?: string; action?: string };
        if (!id || !body.status || !["open", "resolved", "dismissed"].includes(body.status)) return err("invalid status", 400, origin);
        await env.DB.prepare("UPDATE appeals SET status = ?, admin_reply = ?, action = ?, resolved_at = ?, updated_at = ? WHERE id = ?")
          .bind(body.status, body.adminReply || null, body.action || null, new Date().toISOString(), new Date().toISOString(), id).run();
        if (body.action === "unban") {
          await env.DB.prepare("UPDATE profiles SET moderation_status = 'clear', updated_at = ? WHERE uid = (SELECT uid FROM appeals WHERE id = ?)").bind(new Date().toISOString(), id).run();
        }
        return json({ ok: true }, 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/user/")) {
        const auth = await requireModerator(request, env);
        if (auth instanceof Response) return auth;
        const uid = path.split("/").pop();
        const body = (await boundedJson(request)) as { moderationStatus?: string; verified?: string };
        const updates: string[] = [];
        const vals: unknown[] = [];
        if (body.moderationStatus && ["clear", "warned", "banned"].includes(body.moderationStatus)) {
          updates.push("moderation_status = ?"); vals.push(body.moderationStatus);
        }
        if (body.verified && ["unverified", "pending", "verified", "rejected"].includes(body.verified)) {
          updates.push("verified = ?"); vals.push(body.verified);
        }
        if (!uid || updates.length === 0) return err("no valid updates", 400, origin);
        updates.push("updated_at = ?"); vals.push(new Date().toISOString());
        await env.DB.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...vals, uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Admin: feedback ───────────────────────────────────────────────
      if (method === "GET" && path === "/api/admin/feedback") {
        const auth = await requireAdmin(request, env);
        if (auth instanceof Response) return auth;
        const status = url.searchParams.get("status");
        const where = status && status !== "all" ? "WHERE status = ?" : "";
        const r = await env.DB.prepare(`SELECT * FROM feedback ${where} ORDER BY created_at DESC LIMIT 200`).bind(...(status && status !== "all" ? [status] : [])).all();
        return json(rows(r), 200, origin);
      }

      if (method === "PATCH" && path.startsWith("/api/admin/feedback/")) {
        const auth = await requireModerator(request, env);
        if (auth instanceof Response) return auth;
        const id = path.split("/").pop();
        const body = (await boundedJson(request)) as { status?: string; adminReply?: string };
        if (!id || !body.status || !["open", "replied", "dismissed"].includes(body.status)) return err("invalid status", 400, origin);
        await env.DB.prepare("UPDATE feedback SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?")
          .bind(body.status, body.adminReply || null, new Date().toISOString(), id).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Admin: team & access control (owner-only) ─────────────────────
      // Granular console access. Owners come from the environment; admins,
      // managers and viewers are granted here and enforced on every admin
      // route above (viewer = read-only, manager = moderation, admin = full
      // console except team management).
      if (method === "GET" && path === "/api/admin/team") {
        const auth = await requireOwner(request, env);
        if (auth instanceof Response) return auth;
        await ensureAdminRolesTable(env);
        const members = await env.DB.prepare(
          "SELECT uid, role, email, granted_by, granted_at, updated_at FROM admin_roles ORDER BY granted_at DESC"
        ).all().catch(() => ({ results: [] }) as unknown as D1Result<unknown>);
        return json({ owners: envOwnerUids(env), members: rows(members) }, 200, origin);
      }

      if (method === "PUT" && path === "/api/admin/team") {
        const auth = await requireOwner(request, env);
        if (auth instanceof Response) return auth;
        const body = (await boundedJson(request).catch(() => null)) as { uid?: string; email?: string; role?: string } | null;
        const uid = (body?.uid || "").trim();
        const email = (body?.email || "").trim().toLowerCase().slice(0, 254) || null;
        const role = (body?.role || "").trim();
        if (!uid || uid.length > 128) return err("uid required", 400, origin);
        if (!["admin", "manager", "viewer"].includes(role)) return err("role must be admin, manager or viewer", 400, origin);
        if (envOwnerUids(env).includes(uid)) return err("This user is already an env-configured owner", 400, origin);
        await ensureAdminRolesTable(env);
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO admin_roles (uid, role, email, granted_by, granted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(uid) DO UPDATE SET role = excluded.role, email = COALESCE(excluded.email, admin_roles.email), updated_at = excluded.updated_at`
        ).bind(uid, role, email, auth.uid, now, now).run();
        return json({ ok: true, uid, role }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/admin/team") {
        const auth = await requireOwner(request, env);
        if (auth instanceof Response) return auth;
        const uid = (url.searchParams.get("uid") || "").trim();
        if (!uid) return err("uid required", 400, origin);
        if (envOwnerUids(env).includes(uid)) return err("Owner access comes from the environment and cannot be removed here", 400, origin);
        await ensureAdminRolesTable(env);
        await env.DB.prepare("DELETE FROM admin_roles WHERE uid = ?").bind(uid).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: fulfill premium activation ─────────────────────────
      if (method === "POST" && path === "/api/internal/user/premium") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await boundedJson(request)) as {
          uid?: string;
          planTier?: string;
          expiresAt?: string;
          likesRemaining?: number;
          superLikesRemaining?: number;
          minSuperLikes?: number;
          addSuperLikes?: number;
          addCompliments?: number;
          superLikesReset?: string;
          boostActive?: boolean;
          boostExpiresAt?: string;
          addBoostHours?: number;
          extendDays?: number;
          // Deactivation guard: skip when the account has since moved to a
          // different (newer) plan, e.g. a late EXPIRATION for last week's tier.
          onlyIfPlanTier?: string;
        };
        if (!body.uid) return err("uid required", 400, origin);

        // Only known subscription tiers can be granted — free-form strings
        // (e.g. from payment webhooks) must never become premium. "free" is
        // accepted so refunds/cancellations can clear a stale paid tier.
        const KNOWN_TIERS = new Set(["free", "premium_weekly", "premium_monthly", "premium_yearly"]);
        if (body.planTier && !KNOWN_TIERS.has(body.planTier)) {
          return err("Unknown plan tier", 400, origin);
        }

        // Defaults for backward compatibility with billing webhook
        const now = new Date();
        if (body.planTier && body.expiresAt === undefined) {
          const d = new Date(now);
          d.setDate(d.getDate() + 30);
          body.expiresAt = d.toISOString();
        }
        if (body.planTier && body.likesRemaining === undefined) {
          body.likesRemaining = 99999;
        }

        const updates: string[] = ["updated_at = ?"];
        const vals: unknown[] = [now.toISOString()];

        if (body.onlyIfPlanTier && body.expiresAt === "" && !body.planTier) {
          const current = await env.DB.prepare("SELECT plan_tier FROM profiles WHERE uid = ?").bind(body.uid).first<{ plan_tier: string | null }>();
          if (current?.plan_tier !== body.onlyIfPlanTier) {
            return json({ ok: true, skipped: "tier_mismatch" }, 200, origin);
          }
        }

        if (body.planTier) { updates.push("plan_tier = ?"); vals.push(body.planTier); }
        if (body.expiresAt !== undefined) {
          updates.push("premium_expires_at = ?"); vals.push(body.expiresAt);
          updates.push("premium_status = ?"); vals.push(body.expiresAt ? "active" : "inactive");
        }
        // Revocation (empty expiry, no explicit tier) must also clear the paid
        // tier — otherwise profiles keep plan_tier = premium_* forever and any
        // client that only looks at the tier still shows premium UI. It must
        // also drop the stored likes allowance: premium is granted with
        // likes_remaining = 99999, and a lapsed subscriber must not keep that
        // unlimited quota until the next daily reset. Super Like top-up packs
        // are left untouched (money the user actually paid decides those).
        if (body.expiresAt === "" && !body.planTier) {
          updates.push("plan_tier = ?"); vals.push("free");
          if (body.likesRemaining === undefined) {
            updates.push("likes_remaining = ?"); vals.push(FREE_DAILY_LIKES);
          }
        }
        if (body.likesRemaining !== undefined) { updates.push("likes_remaining = ?"); vals.push(body.likesRemaining); }
        if (body.superLikesRemaining !== undefined) { updates.push("super_likes_remaining = ?"); vals.push(body.superLikesRemaining); }
        if (typeof body.minSuperLikes === "number" && body.minSuperLikes >= 0) {
          // Plan renewals grant a baseline without wiping separately purchased
          // super-like packs.
          updates.push("super_likes_remaining = MAX(COALESCE(super_likes_remaining, 0), ?)");
          vals.push(Math.floor(body.minSuperLikes));
        }
        if (body.addSuperLikes !== undefined) { updates.push("super_likes_remaining = MAX(0, COALESCE(super_likes_remaining, 0) + ?)"); vals.push(body.addSuperLikes); }
        if (body.addCompliments !== undefined) { updates.push("compliments_remaining = MAX(0, COALESCE(compliments_remaining, 0) + ?)"); vals.push(body.addCompliments); }
        if (body.superLikesReset !== undefined) { updates.push("super_likes_reset = ?"); vals.push(body.superLikesReset); }
        if (body.boostActive !== undefined) { updates.push("boost_active = ?"); vals.push(body.boostActive ? 1 : 0); }
        if (body.boostExpiresAt !== undefined) { updates.push("boost_expires_at = ?"); vals.push(body.boostExpiresAt); }
        if (typeof body.addBoostHours === "number" && body.addBoostHours > 0) {
          // Stack on top of an existing active boost instead of overwriting
          // the remaining paid time.
          const hours = Math.min(Math.floor(body.addBoostHours), 24 * 365);
          updates.push("boost_active = 1");
          updates.push("boost_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', MAX(COALESCE(strftime('%s', boost_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')");
          vals.push(hours * 3600);
        }
        if (typeof body.extendDays === "number" && body.extendDays > 0) {
          // Renewals stack: a user who pays before the current term ends keeps
          // the remaining days instead of losing them to a fresh window.
          const days = Math.min(Math.floor(body.extendDays), 3650);
          updates.push("premium_expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', MAX(COALESCE(strftime('%s', premium_expires_at), 0), strftime('%s', 'now')) + ?, 'unixepoch')");
          updates.push("premium_status = 'active'");
          vals.push(days * 86400);
        }

        vals.push(body.uid);
        await env.DB.prepare(`UPDATE profiles SET ${updates.join(", ")} WHERE uid = ?`).bind(...vals).run();
        // Renewal callers need the authoritative stacked expiry for their UI.
        if (typeof body.extendDays === "number" && body.extendDays > 0) {
          const row = await env.DB.prepare("SELECT premium_expires_at FROM profiles WHERE uid = ?").bind(body.uid).first<{ premium_expires_at: string | null }>();
          return json({ ok: true, expiresAt: row?.premium_expires_at || null }, 200, origin);
        }
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: record payment order for admin dashboard ───────────
      if (method === "POST" && path === "/api/internal/payment") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await boundedJson(request)) as {
          id?: string;
          uid?: string;
          orderId?: string;
          rzpPaymentId?: string;
          amount?: number;
          currency?: string;
          planId?: string;
          planName?: string;
          status?: string;
        };
        if (!body.uid || !body.amount) return err("uid and amount required", 400, origin);
        const paymentId = body.id || `${body.orderId || "ord"}_${Date.now()}`;
        const now = new Date().toISOString();
        await env.DB.prepare(
`INSERT INTO payments (id, uid, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              rzp_payment_id = excluded.rzp_payment_id, amount = excluded.amount, currency = excluded.currency,
              status = excluded.status, paid_at = excluded.paid_at`
        ).bind(
          paymentId,
          body.uid,
          body.orderId || null,
          body.rzpPaymentId || null,
          body.amount,
          body.currency || "INR",
          body.planId || null,
          body.planName || null,
          body.status || "captured",
          now,
          body.status === "captured" || body.status === "refunded" || body.status === "partially_refunded" ? now : null
        ).run();
        return json({ ok: true }, 200, origin);
      }


      // ── Internal: payment fulfilment claim (idempotency) ─────────────
      // Razorpay delivers a capture through both verify-payment and the
      // webhook. The first caller wins the claim; the second one skips
      // fulfilment instead of extending premium twice.
      if (method === "POST" && path === "/api/internal/payment/claim") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const body = (await boundedJson(request).catch(() => ({}))) as {
          paymentId?: string;
          uid?: string;
          planId?: string;
        };
        const paymentId = (body.paymentId || "").trim();
        const uid = (body.uid || "").trim();
        if (!paymentId || !uid) return err("paymentId and uid required", 400, origin);
        const result = await env.DB.prepare(
          "INSERT OR IGNORE INTO payment_fulfillments (payment_id, uid, plan_id, created_at) VALUES (?, ?, ?, ?)"
        ).bind(paymentId, uid, body.planId || null, nowIso()).run();
        const claimed = Number(result.meta?.changes || 0) > 0;
        return json({ ok: true, claimed }, 200, origin);
      }

      if (method === "DELETE" && path === "/api/internal/payment/claim") {
        if (!requireInternal(request, env)) return err("Unauthorized internal request", 401, origin);
        const paymentId = (url.searchParams.get("paymentId") || "").trim();
        if (!paymentId) return err("paymentId required", 400, origin);
        await env.DB.prepare("DELETE FROM payment_fulfillments WHERE payment_id = ?").bind(paymentId).run();
        return json({ ok: true }, 200, origin);
      }

      // ── Internal: match-access (used by chat worker) ─────────────────
      // Checks whether a given uid is a participant of matchId. When targetUid
      // is supplied it must be the OTHER participant (blocks cross-user spam).
      if (method === "GET" && path === "/api/internal/match-access") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const matchId = url.searchParams.get("matchId") || "";
        const uid = url.searchParams.get("uid") || "";
        const targetUid = url.searchParams.get("targetUid") || "";
        if (!matchId || !uid) return json({ allowed: false }, 200, origin);
        try {
          // Banned accounts lose chat access immediately (the client keeps its
          // socket, so this check must run per send, not only at handshake).
          const prof = await env.DB.prepare("SELECT moderation_status FROM profiles WHERE uid = ?")
            .bind(uid).first<{ moderation_status: string | null }>();
          if (prof?.moderation_status === "banned") return json({ allowed: false, banned: true }, 200, origin);
          const row = await env.DB.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
          if (!row) return json({ allowed: false }, 200, origin);
          const users: string[] = JSON.parse(row.users || "[]");
          if (!users.includes(uid)) return json({ allowed: false }, 200, origin);
          if (targetUid && (!users.includes(targetUid) || targetUid === uid)) return json({ allowed: false }, 200, origin);
          return json({ allowed: true }, 200, origin);
        } catch {
          return json({ allowed: false }, 200, origin);
        }
      }

      // ── Internal: account status (chat handshake ban gate) ───────────
      if (method === "GET" && path === "/api/internal/account-status") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = url.searchParams.get("uid") || "";
        if (!uid) return err("uid required", 400, origin);
        const row = await env.DB.prepare("SELECT moderation_status FROM profiles WHERE uid = ?")
          .bind(uid).first<{ moderation_status: string | null }>();
        return json({ banned: row?.moderation_status === "banned" }, 200, origin);
      }

      // ── Internal: match partners (used by chat worker for presence) ───
      // Returns the uids this user has matches with (capped), so realtime
      // presence is only ever shared with actual match partners.
      if (method === "GET" && path === "/api/internal/match-partners") {
        if (!requireInternal(request, env)) return err("Forbidden", 403, origin);
        const uid = url.searchParams.get("uid") || "";
        if (!uid) return json({ partners: [] }, 200, origin);
        try {
          const result = rows(await env.DB.prepare("SELECT m.users FROM matches m JOIN match_participants p ON p.match_id = m.id WHERE p.uid = ? LIMIT 500").bind(uid).all());
          const partners = new Set<string>();
          for (const r of result as Array<{ users: string }>) {
            try {
              for (const u of JSON.parse(r.users || "[]") as string[]) {
                if (u && u !== uid) partners.add(u);
              }
            } catch { /* skip malformed */ }
          }
          return json({ partners: Array.from(partners) }, 200, origin);
        } catch {
          return json({ partners: [] }, 200, origin);
        }
      }

      // ── Health ────────────────────────────────────────────────────────
      // Deep health: verifies both bindings. Used by deploys and uptime checks.
      if (method === "GET" && (path === "/api/health" || path === "/health/deep")) {
        const checks: Record<string, string> = {};
        let ok = true;
        try {
          await env.DB.prepare("SELECT 1 AS ok").first();
          checks.d1 = "ok";
        } catch (e) {
          ok = false;
          checks.d1 = `error: ${String(e)}`;
        }
        try {
          await env.PHOTOS.head("__health_probe__");
          checks.r2 = "ok";
        } catch (e) {
          ok = false;
          checks.r2 = `error: ${String(e)}`;
        }
        return json({ ok, service: "meetzo-api", version: "2.18.0", timestamp: nowIso(), checks }, ok ? 200 : 503, origin);
      }

      return err("Not found", 404, origin);
    } catch (e) {
      if (e instanceof BadRequest) return err(e.message, e.status, origin);
      const msg = e instanceof Error ? e.message : String(e);
      const stack = e instanceof Error ? (e.stack || "") : "";
      logJson("error", "unhandled_error", { method, path, err: msg, stack });
      return err("Internal error", 500, origin);
    }
  },

  // Retention sweeps for append-only D1 tables. Runs on the cron trigger
  // configured in wrangler.toml. Every statement is safe to re-run.
  async scheduled(_event: unknown, env: Env): Promise<void> {
    const now = nowIso();
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    try {
      const jobs: Array<[string, string, string | number]> = [
        ["rate_limits", "DELETE FROM rate_limits WHERE window_start < ?", daysAgo(2)],
        ["traffic_log", "DELETE FROM traffic_log WHERE created_at < ?", daysAgo(30)],
        ["otps", "DELETE FROM otps WHERE expires_at < ?", now],
        ["events", "DELETE FROM events WHERE created_at < ?", daysAgo(90)],
        ["login_logs", "DELETE FROM login_logs WHERE created_at < ?", daysAgo(180)],
        ["telegram_messages", "DELETE FROM telegram_messages WHERE delivered = 1 AND created_at < ?", daysAgo(14)],
      ];
      const results: Record<string, number> = {};
      const failed: string[] = [];
      for (const [name, sql, param] of jobs) {
        // One broken statement must not skip the rest of the sweep.
        try {
          const r = await env.DB.prepare(sql).bind(param).run();
          results[name] = r.meta.changes ?? 0;
        } catch (e) {
          results[name] = -1;
          failed.push(name);
          logJson("warn", "retention_job_failed", { job: name, err: String(e) });
        }
      }
      logJson("info", "retention_sweep", { ...results, failed: failed.length });
    } catch (e) {
      logJson("error", "retention_sweep_failed", { err: String(e) });
    }
  },
};
