// Meetzo API & Integrations Module
// GraphQL, Webhooks, Third-party integrations, Developer platform, OpenAPI

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type RateLimitInfo } from "./env.js";
import { nowIso } from "../shared/common.js";
import { parseWebhookUrl } from "./webhookDeliveries.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

function normalizeRetryPolicy(value: unknown): { max_retries: number; backoff_multiplier: number; initial_delay_ms: number } | null {
  if (value === undefined || value === null) return { max_retries: 5, backoff_multiplier: 2, initial_delay_ms: 1000 };
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const max_retries = input.max_retries === undefined ? 5 : Number(input.max_retries);
  const backoff_multiplier = input.backoff_multiplier === undefined ? 2 : Number(input.backoff_multiplier);
  const initial_delay_ms = input.initial_delay_ms === undefined ? 1000 : Number(input.initial_delay_ms);
  if (!Number.isInteger(max_retries) || max_retries < 1 || max_retries > 5
    || !Number.isFinite(backoff_multiplier) || backoff_multiplier < 1 || backoff_multiplier > 2
    || !Number.isInteger(initial_delay_ms) || initial_delay_ms < 100 || initial_delay_ms > 10_000) return null;
  return { max_retries, backoff_multiplier, initial_delay_ms };
}

// ---------------------------------------------------------------------------
// Developer API Keys (public /api/v1 surface)
// See DEVELOPER_API.md / API_KEYS.md for the contract. Keys are stored as
// SHA-256 hashes, scoped, rate limited and usable only on /api/v1/*.
// Keys can never be used as application sessions.
// ---------------------------------------------------------------------------

const API_KEY_PREFIX = "mz_live_";
const API_KEY_SCOPES = new Set(["profile:read", "activity:read"]);
const EXPIRY_OPTIONS_DAYS = new Set([30, 90, 180, 365]);
const MAX_ACTIVE_KEYS = 10;
const MAX_KEYS_CREATED_PER_DAY = 10;
const FREE_RATE_LIMIT_PER_MINUTE = 60;
const FREE_RATE_LIMIT_PER_DAY = 10_000;

const sha256hex = (value: string): string => crypto.createHash("sha256").update(value).digest("hex");

function safeJsonArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  if (typeof value !== "string") return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export type DeveloperApiKeyContext = {
  id: string;
  uid: string;
  name: string;
  prefix: string;
  scopes: string[];
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
};

// In-memory sliding counters. They complement the DB-backed daily aggregates in
// developer_api_usage_daily; they are intentionally per-process, matching the
// best-effort nature of rate limiting documented for replicas.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function consumeRateLimit(keyId: string, limit: number, windowMs: number, bucketKind: string): { allowed: boolean; remaining: number; resetAt: number } {
  const now = Date.now();
  const bucketKey = `${bucketKind}:${keyId}:${Math.floor(now / windowMs)}`;
  const resetAt = (Math.floor(now / windowMs) + 1) * windowMs;
  const bucket = rateBuckets.get(bucketKey) ?? { count: 0, resetAt };
  bucket.count += 1;
  bucket.resetAt = resetAt;
  rateBuckets.set(bucketKey, bucket);
  // Opportunistic cleanup to bound memory usage.
  if (rateBuckets.size > 10_000) {
    for (const [k, v] of rateBuckets) if (v.resetAt <= now) rateBuckets.delete(k);
  }
  return { allowed: bucket.count <= limit, remaining: Math.max(0, limit - bucket.count), resetAt };
}

const API_V1_ENDPOINTS = new Set(["/api/v1/me", "/api/v1/me/activity", "/api/v1/openapi.json"]);
function apiV1EndpointTemplate(pathname: string): string | null {
  if (API_V1_ENDPOINTS.has(pathname)) return pathname;
  return null;
}

function requiredScopeFor(pathname: string): string | null {
  if (pathname === "/api/v1/me") return "profile:read";
  if (pathname === "/api/v1/me/activity") return "activity:read";
  return null; // openapi.json requires any valid key, no scope
}

async function recordApiKeyUsage(keyId: string, endpoint: string, statusCode: number): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const now = nowIso();
    await getDB().prepare(
      `INSERT INTO developer_api_usage_daily (key_id, usage_date, endpoint, status_code, request_count, last_request_at)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(key_id, usage_date, endpoint, status_code)
       DO UPDATE SET request_count = request_count + 1, last_request_at = excluded.last_request_at`
    ).bind(keyId, day, endpoint, statusCode, now).run();
  } catch {
    // Usage telemetry must never break an API request.
  }
}

/** Hono middleware guarding /api/v1/* behind developer API keys. */
export async function authenticateDeveloperApiKey(c: Ctx, next: () => Promise<void>): Promise<Response | void> {
  const authorization = c.req.header("authorization") || "";
  const match = /^Bearer\s+(mz_live_[a-f0-9]{64})$/.exec(authorization.trim());
  if (!match) return err("Missing or malformed developer API key. Use 'Authorization: Bearer mz_live_…'", 401);
  const rawKey = match[1];
  const keyHash = sha256hex(rawKey);

  const row = await getDB().prepare(
    "SELECT id, uid, name, key_prefix, scopes_json, rate_limit_per_minute, rate_limit_per_day, is_active, expires_at FROM api_keys WHERE key_hash = ?"
  ).bind(keyHash).first<{ id: string; uid: string; name: string; key_prefix: string; scopes_json: string; rate_limit_per_minute: number; rate_limit_per_day: number; is_active: number; expires_at: string | null }>();

  if (!row || !row.is_active) return err("Invalid API key", 401);
  if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return err("API key has expired", 401);

  const scopes = safeJsonArray(row.scopes_json);
  const minute = consumeRateLimit(row.id, row.rate_limit_per_minute, 60_000, "m");
  const day = consumeRateLimit(row.id, row.rate_limit_per_day, 24 * 60 * 60 * 1000, "d");
  const resetSeconds = Math.ceil(minute.resetAt / 1000);
  // Note: headers set via c.header() before returning a raw `new Response` are
  // dropped by Hono, so every exit path stamps the final Response directly.
  const stampRateLimitHeaders = (res: Response): Response => {
    res.headers.set("X-RateLimit-Limit", String(row.rate_limit_per_minute));
    res.headers.set("X-RateLimit-Remaining", String(minute.remaining));
    res.headers.set("X-RateLimit-Reset", String(resetSeconds));
    res.headers.set("X-RateLimit-Daily-Limit", String(row.rate_limit_per_day));
    res.headers.set("X-RateLimit-Daily-Remaining", String(day.remaining));
    return res;
  };
  if (!minute.allowed || !day.allowed) {
    const retryAfter = Math.max(1, Math.ceil(((day.allowed ? minute.resetAt : day.resetAt) - Date.now()) / 1000));
    const res = stampRateLimitHeaders(json({ error: "Rate limit exceeded", retryAfter }, 429));
    res.headers.set("Retry-After", String(retryAfter));
    await recordApiKeyUsage(row.id, apiV1EndpointTemplate(new URL(c.req.url).pathname) ?? "/api/v1/unknown", 429);
    return res;
  }

  const pathname = new URL(c.req.url).pathname;
  const requiredScope = requiredScopeFor(pathname);
  if (requiredScope && !scopes.includes(requiredScope)) {
    return stampRateLimitHeaders(err(`Missing required scope: ${requiredScope}`, 403));
  }

  c.set("apiKey", { id: row.id, uid: row.uid, name: row.name, prefix: row.key_prefix, scopes, rateLimitPerMinute: row.rate_limit_per_minute, rateLimitPerDay: row.rate_limit_per_day } satisfies DeveloperApiKeyContext);
  c.set("rateLimit", { allowed: true, remaining: minute.remaining, resetAt: new Date(minute.resetAt).toISOString(), limit: row.rate_limit_per_minute } satisfies RateLimitInfo);

  try {
    await next();
  } finally {
    const endpoint = apiV1EndpointTemplate(pathname);
    if (endpoint) await recordApiKeyUsage(row.id, endpoint, c.res?.status ?? 200);
    // Best-effort last-used timestamp; never block the response on it.
    getDB().prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(nowIso(), row.id).run().catch(() => {});
    try {
      if (c.res) stampRateLimitHeaders(c.res);
    } catch {
      // Never let header decoration break the response.
    }
  }
}

export async function handleCreateApiKey(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { name?: unknown; scopes?: unknown; expiresInDays?: unknown };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 3 || name.length > 100) return err("name must be between 3 and 100 characters", 400);

  let scopes = body.scopes;
  if (scopes === undefined) scopes = ["profile:read"];
  if (!Array.isArray(scopes) || scopes.length === 0 || scopes.length > API_KEY_SCOPES.size
    || scopes.some((s) => typeof s !== "string" || !API_KEY_SCOPES.has(s))
    || new Set(scopes).size !== scopes.length) {
    return err("scopes must be a unique list containing only: profile:read, activity:read", 400);
  }
  const scopeList = scopes as string[];

  const expiresInDays = body.expiresInDays === undefined ? 365 : Number(body.expiresInDays);
  if (!Number.isInteger(expiresInDays) || !EXPIRY_OPTIONS_DAYS.has(expiresInDays)) {
    return err("expiresInDays must be one of 30, 90, 180, 365", 400);
  }

  const db = getDB();
  const activeCount = await db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE uid = ? AND is_active = 1").bind(auth.uid).first<{ n: number }>();
  if (Number(activeCount?.n ?? 0) >= MAX_ACTIVE_KEYS) return err(`You can have at most ${MAX_ACTIVE_KEYS} active API keys`, 409);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const createdToday = await db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE uid = ? AND created_at >= ?").bind(auth.uid, since).first<{ n: number }>();
  if (Number(createdToday?.n ?? 0) >= MAX_KEYS_CREATED_PER_DAY) return err(`You can create at most ${MAX_KEYS_CREATED_PER_DAY} API keys per day`, 429);

  const rawKey = API_KEY_PREFIX + crypto.randomBytes(32).toString("hex");
  const id = crypto.randomUUID();
  const prefix = rawKey.slice(0, 16);
  const createdAt = nowIso();
  const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000).toISOString();

  await db.prepare(`
    INSERT INTO api_keys (id, uid, name, key_hash, key_prefix, scopes_json, rate_limit_per_minute, rate_limit_per_day, is_active, last_used_at, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?, ?)
  `).bind(id, auth.uid, name, sha256hex(rawKey), prefix, JSON.stringify(scopeList), FREE_RATE_LIMIT_PER_MINUTE, FREE_RATE_LIMIT_PER_DAY, expiresAt, createdAt, createdAt).run();

  return json({
    key: {
      id, name, prefix, scopes: scopeList,
      rateLimitPerMinute: FREE_RATE_LIMIT_PER_MINUTE, rateLimitPerDay: FREE_RATE_LIMIT_PER_DAY,
      isActive: true, lastUsedAt: null, expiresAt, createdAt,
    },
    rawKey,
  }, 201);
}

export async function handleGetApiKeys(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const keys = await getDB().prepare("SELECT id, name, key_prefix, scopes_json, rate_limit_per_minute, rate_limit_per_day, is_active, last_used_at, expires_at, created_at FROM api_keys WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({
    keys: (keys.results || []).map(k => ({
      id: String(k.id),
      name: String(k.name),
      prefix: String(k.key_prefix),
      scopes: safeJsonArray(k.scopes_json),
      rateLimitPerMinute: Number(k.rate_limit_per_minute ?? FREE_RATE_LIMIT_PER_MINUTE),
      rateLimitPerDay: Number(k.rate_limit_per_day ?? FREE_RATE_LIMIT_PER_DAY),
      isActive: !!Number(k.is_active),
      lastUsedAt: (k.last_used_at as string | null) ?? null,
      expiresAt: (k.expires_at as string | null) ?? null,
      createdAt: String(k.created_at),
    })),
  });
}

export async function handleRevokeAllApiKeys(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const result = await getDB().prepare("UPDATE api_keys SET is_active = 0, updated_at = ? WHERE uid = ? AND is_active = 1").bind(nowIso(), auth.uid).run();
  return json({ ok: true, revoked: Number(result.meta?.changes ?? 0) });
}

export async function handleGetApiKeyUsage(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const keyId = c.req.param("keyId");
  const requestedDays = Number(c.req.query("days") || "30");
  if (![7, 30, 90].includes(requestedDays)) return err("days must be one of 7, 30, 90", 400);

  const db = getDB();
  const owned = await db.prepare("SELECT id FROM api_keys WHERE id = ? AND uid = ?").bind(keyId, auth.uid).first<{ id: string }>();
  if (!owned) return err("API key not found", 404);

  const since = new Date(Date.now() - (requestedDays - 1) * 86_400_000).toISOString().slice(0, 10);
  const rows = await db.prepare(
    `SELECT usage_date, endpoint, status_code, SUM(request_count) AS requests, MAX(last_request_at) AS last_request_at
     FROM developer_api_usage_daily WHERE key_id = ? AND usage_date >= ?
     GROUP BY usage_date, endpoint, status_code`
  ).bind(keyId, since).all<{ usage_date: string; endpoint: string; status_code: number; requests: number; last_request_at: string }>();

  type Measures = { requests: number; successful: number; rateLimited: number; clientErrors: number; serverErrors: number };
  const empty = (): Measures => ({ requests: 0, successful: 0, rateLimited: 0, clientErrors: 0, serverErrors: 0 });
  const addTo = (m: Measures, status: number, count: number) => {
    m.requests += count;
    if (status === 429) m.rateLimited += count;
    else if (status >= 500) m.serverErrors += count;
    else if (status >= 400) m.clientErrors += count;
    else m.successful += count;
  };

  const totals = empty();
  const dailyMap = new Map<string, Measures>();
  const endpointMap = new Map<string, Measures>();
  let lastRequestedAt: string | null = null;

  for (const row of rows.results || []) {
    const count = Number(row.requests) || 0;
    const status = Number(row.status_code);
    addTo(totals, status, count);
    const daily = dailyMap.get(row.usage_date) ?? empty(); addTo(daily, status, count); dailyMap.set(row.usage_date, daily);
    const ep = endpointMap.get(row.endpoint) ?? empty(); addTo(ep, status, count); endpointMap.set(row.endpoint, ep);
    if (row.last_request_at && (!lastRequestedAt || row.last_request_at > lastRequestedAt)) lastRequestedAt = row.last_request_at;
  }

  const daily = [...dailyMap.entries()].map(([date, m]) => ({ date, ...m })).sort((a, b) => a.date.localeCompare(b.date));
  const endpoints = [...endpointMap.entries()].map(([endpoint, m]) => ({ endpoint, ...m })).sort((a, b) => b.requests - a.requests);

  return json({ keyId, days: requestedDays, retentionDays: 90, lastRequestedAt, totals, daily, endpoints });
}

export async function handleRevokeApiKey(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const keyId = c.req.param("keyId");

  const result = await getDB().prepare("UPDATE api_keys SET is_active = 0, updated_at = ? WHERE id = ? AND uid = ?").bind(nowIso(), keyId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("API key not found", 404);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Webhook Subscriptions
// ---------------------------------------------------------------------------

export async function handleCreateWebhookSubscription(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const limited = await checkRateLimit(getDB(), `webhook:create:${auth.uid}`, 20, 60 * 60_000);
  if (!limited.allowed) return err("Too many webhook changes. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as { url?: string; events?: string[]; retryPolicy?: Record<string, unknown> };
  const { url, events, retryPolicy } = body;

  if (!Array.isArray(events) || events.length === 0 || events.length > 50 || events.some((event) => typeof event !== "string") || new Set(events).size !== events.length) return err("A unique list of 1-50 events is required", 400);
  const parsedUrl = parseWebhookUrl(url);
  if (!parsedUrl) return err("URL must be a public HTTPS endpoint on port 443 without credentials", 400);
  const safeRetryPolicy = normalizeRetryPolicy(retryPolicy);
  if (!safeRetryPolicy) return err("Invalid webhook retry policy", 400);

  // Validate events exist
  const validEvents = await getDB().prepare(`SELECT key FROM event_types WHERE key IN (${events.map(() => '?').join(',')}) AND is_public = 1`).bind(...events).all<{ key: string }>();
  if (validEvents.results?.length !== events.length) return err("Some events are invalid or not public", 400);

  const secret = crypto.randomBytes(32).toString('hex');
  const id = crypto.randomUUID();
  const createdAt = nowIso();

  const created = await getDB().prepare(`
    INSERT INTO webhook_subscriptions (id, uid, url, secret, events_json, retry_policy_json, created_at, updated_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM webhook_subscriptions WHERE uid = ?) < 20
  `).bind(id, auth.uid, parsedUrl.toString(), secret, JSON.stringify(events), JSON.stringify(safeRetryPolicy), createdAt, createdAt, auth.uid).run();
  if (Number(created.meta?.changes ?? 0) !== 1) return err("A maximum of 20 webhook subscriptions is allowed", 409);

  return json({ webhook: { id, url: parsedUrl.toString(), secret, events, createdAt } }, 201);
}

export async function handleGetWebhookSubscriptions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const subscriptions = await getDB().prepare("SELECT id, url, events_json, retry_policy_json, is_active, failure_count, last_failure_at, last_success_at, created_at FROM webhook_subscriptions WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({ subscriptions: (subscriptions.results || []).map(s => ({ ...s, events: JSON.parse(s.events_json as string), retryPolicy: JSON.parse(s.retry_policy_json as string) })) });
}

export async function handleUpdateWebhookSubscription(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const limited = await checkRateLimit(getDB(), `webhook:update:${auth.uid}`, 60, 60 * 60_000);
  if (!limited.allowed) return err("Too many webhook changes. Try again later.", 429);

  const subscriptionId = c.req.param("subscriptionId");
  const body = await c.req.json().catch(() => ({})) as { url?: string; events?: string[]; isActive?: boolean; retryPolicy?: Record<string, unknown> };

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.url !== undefined) {
    const parsedUrl = parseWebhookUrl(body.url);
    if (!parsedUrl) return err("URL must be a public HTTPS endpoint on port 443 without credentials", 400);
    updates.push("url = ?"); params.push(parsedUrl.toString());
  }
  if (body.events !== undefined) {
    if (!Array.isArray(body.events) || body.events.length === 0 || body.events.length > 50 || body.events.some((event) => typeof event !== "string") || new Set(body.events).size !== body.events.length) return err("A unique list of 1-50 events is required", 400);
    const validEvents = await getDB().prepare(`SELECT key FROM event_types WHERE key IN (${body.events.map(() => '?').join(',')}) AND is_public = 1`).bind(...body.events).all<{ key: string }>();
    if (validEvents.results?.length !== body.events.length) return err("Some events are invalid", 400);
    updates.push("events_json = ?"); params.push(JSON.stringify(body.events));
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") return err("isActive must be a boolean", 400);
    updates.push("is_active = ?"); params.push(body.isActive ? 1 : 0);
  }
  if (body.retryPolicy !== undefined) {
    const safeRetryPolicy = normalizeRetryPolicy(body.retryPolicy);
    if (!safeRetryPolicy) return err("Invalid webhook retry policy", 400);
    updates.push("retry_policy_json = ?"); params.push(JSON.stringify(safeRetryPolicy));
  }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(subscriptionId);
  params.push(auth.uid);

  const result = await getDB().prepare(`UPDATE webhook_subscriptions SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Subscription not found", 404);
  if (body.isActive === false) {
    await getDB().prepare(`
      UPDATE webhook_deliveries SET status = 'abandoned', last_error = 'Subscription disabled', next_retry_at = NULL
      WHERE subscription_id = ? AND status IN ('pending','retrying') AND claimed_at IS NULL
    `).bind(subscriptionId).run();
  }

  return json({ ok: true });
}

export async function handleDeleteWebhookSubscription(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const subscriptionId = c.req.param("subscriptionId");

  const db = getDB();
  const result = await db.batch([
    db.prepare("DELETE FROM webhook_deliveries WHERE subscription_id IN (SELECT id FROM webhook_subscriptions WHERE id = ? AND uid = ?)").bind(subscriptionId, auth.uid),
    db.prepare("DELETE FROM webhook_subscriptions WHERE id = ? AND uid = ?").bind(subscriptionId, auth.uid),
  ]).then((rows) => rows[1]);
  if (Number(result.meta?.changes ?? 0) === 0) return err("Subscription not found", 404);

  return json({ ok: true });
}

export async function handleGetWebhookDeliveries(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const subscriptionId = c.req.query("subscription_id");
  const requestedLimit = Number(c.req.query("limit") || 50);
  const limit = Number.isInteger(requestedLimit) ? Math.min(100, Math.max(1, requestedLimit)) : 50;
  const status = c.req.query("status");
  const eventType = c.req.query("event_type");
  const before = c.req.query("before");
  if (status && !["pending", "delivered", "failed", "retrying", "abandoned"].includes(status)) return err("Invalid delivery status", 400);

  let sql = `SELECT id, subscription_id, event_type, payload_json, response_status, response_body, attempt,
    status, next_retry_at, delivered_at, created_at, last_error
    FROM webhook_deliveries WHERE subscription_id IN (SELECT id FROM webhook_subscriptions WHERE uid = ?)`;
  const params: unknown[] = [auth.uid];

  if (subscriptionId) { sql += " AND subscription_id = ?"; params.push(subscriptionId); }
  if (status) { sql += " AND status = ?"; params.push(status); }
  if (eventType) { sql += " AND event_type = ?"; params.push(eventType); }
  if (before) {
    const cursor = await getDB().prepare(`
      SELECT d.created_at, d.id FROM webhook_deliveries d
      JOIN webhook_subscriptions s ON s.id = d.subscription_id
      WHERE d.id = ? AND s.uid = ?
    `).bind(before, auth.uid).first<{ created_at: string; id: string }>();
    if (!cursor) return err("Invalid delivery cursor", 400);
    sql += " AND (created_at < ? OR (created_at = ? AND id < ?))";
    params.push(cursor.created_at, cursor.created_at, cursor.id);
  }

  sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
  params.push(limit + 1);

  const deliveries = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();
  const rows = deliveries.results || [];
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  return json({
    deliveries: page.map(d => ({ ...d, payload: JSON.parse(d.payload_json as string) })),
    nextCursor: hasMore && page.length ? page[page.length - 1].id : null,
  });
}

export async function handleRetryWebhookDelivery(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const deliveryId = c.req.param("deliveryId");
  const limited = await checkRateLimit(getDB(), `webhook:retry:${auth.uid}`, 30, 60 * 60_000);
  if (!limited.allowed) return err("Too many webhook retry requests. Try again later.", 429);
  const row = await getDB().prepare(`
    SELECT d.status, s.id AS subscription_id, s.is_active
    FROM webhook_deliveries d JOIN webhook_subscriptions s ON s.id = d.subscription_id
    WHERE d.id = ? AND s.uid = ?
  `).bind(deliveryId, auth.uid).first<{ status: string; subscription_id: string; is_active: number }>();
  if (!row) return err("Delivery not found", 404);
  if (!row.is_active) return err("Enable the webhook subscription before retrying", 409);
  if (row.status !== "abandoned" && row.status !== "failed") return err("Only abandoned deliveries can be retried", 409);
  const queuedAt = nowIso();
  const result = await getDB().prepare(`
    UPDATE webhook_deliveries SET status = 'pending', attempt = 0, next_retry_at = ?, delivered_at = NULL,
      response_status = NULL, response_body = NULL, last_error = NULL, claimed_at = NULL, claim_token = NULL
    WHERE id = ? AND subscription_id = ? AND status IN ('abandoned','failed')
  `).bind(queuedAt, deliveryId, row.subscription_id).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return err("Delivery changed before it could be retried", 409);
  return c.json({ ok: true, deliveryId, status: "pending" }, 202);
}

export async function handleRotateWebhookSecret(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const subscriptionId = c.req.param("subscriptionId");
  const rawBody = await c.req.text();
  let body: { graceSeconds?: unknown };
  try {
    const parsed: unknown = rawBody ? JSON.parse(rawBody) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return err("Invalid rotation options", 400);
    body = parsed as { graceSeconds?: unknown };
  } catch {
    return err("Invalid rotation options", 400);
  }
  const graceSeconds = body.graceSeconds ?? 0;
  if (typeof graceSeconds !== "number" || !Number.isInteger(graceSeconds) || graceSeconds < 0 || graceSeconds > 86400) {
    return err("graceSeconds must be an integer between 0 and 86400", 400);
  }
  const limited = await checkRateLimit(getDB(), `webhook:rotate:${auth.uid}`, 5, 24 * 60 * 60_000);
  if (!limited.allowed) return err("Secret rotation limit reached. Try again tomorrow.", 429);
  const secret = crypto.randomBytes(32).toString("hex");
  const rotatedAt = nowIso();
  const graceExpiresAt = graceSeconds ? new Date(Date.now() + graceSeconds * 1000).toISOString() : null;
  const result = await getDB().prepare(`UPDATE webhook_subscriptions
    SET previous_secret = CASE WHEN ? IS NOT NULL THEN secret ELSE NULL END,
      previous_secret_expires_at = ?, secret = ?, updated_at = ?
    WHERE id = ? AND uid = ? AND (? IS NULL OR previous_secret_expires_at IS NULL OR previous_secret_expires_at <= ?)`)
    .bind(graceExpiresAt, graceExpiresAt, secret, rotatedAt, subscriptionId, auth.uid, graceExpiresAt, rotatedAt).run();
  if (Number(result.meta?.changes ?? 0) === 0) {
    const existing = await getDB().prepare("SELECT id FROM webhook_subscriptions WHERE id = ? AND uid = ?")
      .bind(subscriptionId, auth.uid).first();
    return existing ? err("A signing key overlap is already active", 409) : err("Subscription not found", 404);
  }
  return json({ id: subscriptionId, secret, rotatedAt, graceExpiresAt });
}

export async function handleTestWebhookSubscription(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const subscriptionId = c.req.param("subscriptionId");
  const limited = await checkRateLimit(getDB(), `webhook:test:${auth.uid}`, 10, 60 * 60_000);
  if (!limited.allowed) return err("Too many webhook test deliveries. Try again later.", 429);
  const subscription = await getDB().prepare("SELECT id, is_active FROM webhook_subscriptions WHERE id = ? AND uid = ?")
    .bind(subscriptionId, auth.uid).first<{ id: string; is_active: number }>();
  if (!subscription) return err("Subscription not found", 404);
  if (!subscription.is_active) return err("Enable the webhook subscription before testing it", 409);

  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const payload = { id, type: "webhook.test", createdAt, data: { subscriptionId } };
  await getDB().prepare(`
    INSERT INTO webhook_deliveries
      (id, subscription_id, event_type, payload_json, attempt, status, next_retry_at, created_at, source_event_id)
    VALUES (?, ?, 'webhook.test', ?, 0, 'pending', ?, ?, ?)
  `).bind(id, subscriptionId, JSON.stringify(payload), createdAt, createdAt, `webhook.test:${id}`).run();
  return c.json({ ok: true, deliveryId: id, status: "pending" }, 202);
}

// ---------------------------------------------------------------------------
// Event Types Registry
// ---------------------------------------------------------------------------

export async function handleGetEventTypes(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const publicOnly = c.req.query("public_only") !== "false";

  let sql = "SELECT * FROM event_types WHERE 1=1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (publicOnly) { sql += " AND is_public = 1"; }

  sql += " ORDER BY category, key";

  const eventTypes = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ eventTypes: (eventTypes.results || []).map(e => ({ ...e, payloadSchema: JSON.parse(e.payload_schema_json as string) })) });
}

// ---------------------------------------------------------------------------
// Third-Party Integrations (OAuth)
// ---------------------------------------------------------------------------

export async function handleGetIntegrations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const integrations = await getDB().prepare("SELECT id, provider, provider_user_id, scopes_json, sync_enabled, sync_frequency, last_sync_at, last_sync_status, last_sync_error, is_active, created_at FROM third_party_integrations WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({ integrations: (integrations.results || []).map(i => ({ ...i, scopes: JSON.parse(i.scopes_json as string) })) });
}

export async function handleInitiateOAuth(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("External OAuth providers are not configured", 503);
}

export async function handleOAuthCallback(c: Ctx): Promise<Response> {
  return err("OAuth provider exchange is not configured", 503);
}

export async function handleDisconnectIntegration(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const integrationId = c.req.param("integrationId");

  const result = await getDB().prepare("UPDATE third_party_integrations SET is_active = 0, updated_at = ? WHERE id = ? AND uid = ?").bind(nowIso(), integrationId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Integration not found", 404);

  return json({ ok: true });
}

export async function handleSyncIntegration(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Provider synchronization is not configured", 503);
}

// ---------------------------------------------------------------------------
// Developer Applications (OAuth Clients)
// ---------------------------------------------------------------------------

export async function handleCreateDeveloperApp(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { name: string; description?: string; websiteUrl?: string; privacyPolicyUrl?: string; termsOfServiceUrl?: string; logoUrl?: string; redirectUris: string[]; scopes: string[] };
  const { name, description, websiteUrl, privacyPolicyUrl, termsOfServiceUrl, logoUrl, redirectUris, scopes } = body;

  if (!name || !redirectUris?.length || !scopes?.length) return err("name, redirectUris, and scopes required", 400);

  // Validate redirect URIs
  for (const uri of redirectUris) {
    try { new URL(uri); } catch { return err(`Invalid redirect URI: ${uri}`, 400); }
  }

  const clientId = `meetzo_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const clientSecret = crypto.randomBytes(32).toString('hex');
  const clientSecretHash = crypto.createHash('sha256').update(clientSecret).digest('hex');

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO developer_applications (id, owner_uid, name, description, website_url, privacy_policy_url, terms_of_service_url, logo_url, redirect_uris_json, client_id, client_secret_hash, scopes_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'development', ?, ?)
  `).bind(id, auth.uid, name, description || '', websiteUrl || '', privacyPolicyUrl || '', termsOfServiceUrl || '', logoUrl || '', JSON.stringify(redirectUris), clientId, clientSecretHash, JSON.stringify(scopes), createdAt, createdAt).run();

  return json({ app: { id, clientId, clientSecret, name, redirectUris, scopes, status: 'development', createdAt } });
}

export async function handleGetDeveloperApps(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const apps = await getDB().prepare("SELECT * FROM developer_applications WHERE owner_uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({ apps: (apps.results || []).map(a => ({ ...a, redirectUris: JSON.parse(a.redirect_uris_json as string), scopes: JSON.parse(a.scopes_json as string) })) });
}

// ---------------------------------------------------------------------------
// API Specification (OpenAPI)
// ---------------------------------------------------------------------------

export async function handleGetApiSpec(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const version = c.req.query("version") || "latest";

  let spec: Record<string, unknown>;
  if (version === "latest") {
    const specRecord = await getDB().prepare("SELECT spec_json FROM api_spec_versions WHERE is_published = 1 AND is_deprecated = 0 ORDER BY published_at DESC LIMIT 1").first<{ spec_json: string }>();
    if (!specRecord) return err("No published spec found", 404);
    spec = JSON.parse(specRecord.spec_json);
  } else {
    const specRecord = await getDB().prepare("SELECT spec_json FROM api_spec_versions WHERE version = ?").bind(version).first<{ spec_json: string }>();
    if (!specRecord) return err("Spec version not found", 404);
    spec = JSON.parse(specRecord.spec_json);
  }

  return json(spec);
}

// ---------------------------------------------------------------------------
// SDK Releases
// ---------------------------------------------------------------------------

export async function handleGetSdkReleases(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const platform = c.req.query("platform");

  let sql = "SELECT * FROM sdk_releases WHERE is_deprecated = 0";
  const params: unknown[] = [];

  if (platform) { sql += " AND platform = ?"; params.push(platform); }

  sql += " ORDER BY platform, release_date DESC";

  const releases = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ sdkReleases: releases.results || [] });
}

// ---------------------------------------------------------------------------
// Public /api/v1 endpoints (developer API key authenticated)
// ---------------------------------------------------------------------------

const apiKeyFromRequest = (c: Ctx): DeveloperApiKeyContext | null => {
  const key = c.get("apiKey");
  if (key && "uid" in key) return key as DeveloperApiKeyContext;
  return null;
};

export async function handleDeveloperApiMe(c: Ctx): Promise<Response> {
  const apiKey = apiKeyFromRequest(c);
  if (!apiKey) return err("Unauthorized", 401);

  const row = await getDB().prepare(
    "SELECT uid, full_name, bio, city, location, interests, photos, created_at, updated_at FROM profiles WHERE uid = ?"
  ).bind(apiKey.uid).first<{ uid: string; full_name: string | null; bio: string | null; city: string | null; location: string | null; interests: string | null; photos: string | null; created_at: string | null; updated_at: string | null }>();
  if (!row) return err("Profile not found", 404);

  const locationParts = String(row.location || "").split(",").map((part) => part.trim()).filter(Boolean);
  const country = locationParts.length ? locationParts[locationParts.length - 1] : null;

  // Deliberately excludes email, phone, date of birth, exact coordinates and billing data.
  const profile = {
    uid: row.uid,
    name: row.full_name,
    fullName: row.full_name,
    bio: row.bio,
    city: row.city,
    country,
    interests: safeJsonArray(row.interests),
    photos: safeJsonArray(row.photos),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
  return json({ user: { uid: row.uid }, profile });
}

export async function handleDeveloperApiActivity(c: Ctx): Promise<Response> {
  const apiKey = apiKeyFromRequest(c);
  if (!apiKey) return err("Unauthorized", 401);

  const limitRaw = Number(c.req.query("limit") ?? "50");
  const limit = Number.isInteger(limitRaw) ? Math.min(100, Math.max(1, limitRaw)) : 50;
  const action = c.req.query("action")?.trim();
  if (action && action.length > 100) return err("action must be 100 characters or fewer", 400);
  const before = c.req.query("before")?.trim();

  let sql = "SELECT id, action, entity_type, created_at FROM user_activity_log WHERE uid = ?";
  const params: unknown[] = [apiKey.uid];
  if (action) { sql += " AND action = ?"; params.push(action); }
  if (before) {
    const sep = before.indexOf("|");
    const cursorDate = sep === -1 ? before : before.slice(0, sep);
    const cursorId = sep === -1 ? "" : before.slice(sep + 1);
    if (!cursorDate) return err("Invalid cursor", 400);
    sql += " AND (created_at < ? OR (created_at = ? AND id < ?))";
    params.push(cursorDate, cursorDate, cursorId);
  }
  sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
  params.push(limit + 1);

  const result = await getDB().prepare(sql).bind(...params).all<{ id: string; action: string; entity_type: string | null; created_at: string }>();
  const rows = result.results || [];
  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return json({
    activities: page.map((row) => ({ action: row.action, entityType: row.entity_type ?? null, createdAt: row.created_at })),
    nextCursor: hasMore && last ? `${last.created_at}|${last.id}` : null,
  });
}

export async function handleDeveloperApiOpenApi(c: Ctx): Promise<Response> {
  const apiKey = apiKeyFromRequest(c);
  if (!apiKey) return err("Unauthorized", 401);

  const spec = {
    openapi: "3.0.3",
    info: {
      title: "Meetzo Developer API",
      version: "1.0.0",
      description: "Read-only, versioned developer API. Requires a developer API key sent as `Authorization: Bearer mz_live_…`. Keys cannot be used as application sessions.",
    },
    servers: [{ url: "https://api.meetzo.online" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "mz_live_<64 hex chars>" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/api/v1/me": {
        get: {
          summary: "Authenticated member's limited profile",
          operationId: "getMe",
          "x-required-scope": "profile:read",
          responses: {
            "200": { description: "The member's public profile view (never includes email, phone, date of birth, exact coordinates or billing data)." },
            "401": { description: "Missing, invalid, expired or revoked API key." },
            "403": { description: "Missing required scope." },
            "429": { description: "Rate limit exceeded." },
          },
        },
      },
      "/api/v1/me/activity": {
        get: {
          summary: "Authenticated member's recent activity",
          operationId: "listMyActivity",
          "x-required-scope": "activity:read",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 50 } },
            { name: "action", in: "query", schema: { type: "string" }, description: "Filter by action, e.g. profile.updated" },
            { name: "before", in: "query", schema: { type: "string" }, description: "Opaque cursor from a previous response's nextCursor" },
          ],
          responses: {
            "200": { description: "Cursor-paginated activity feed (action, entity type, timestamp only)." },
            "401": { description: "Missing, invalid, expired or revoked API key." },
            "403": { description: "Missing required scope." },
            "429": { description: "Rate limit exceeded." },
          },
        },
      },
      "/api/v1/openapi.json": {
        get: {
          summary: "This OpenAPI document",
          operationId: "getOpenApiSpec",
          responses: { "200": { description: "The OpenAPI specification." } },
        },
      },
    },
  };
  return json(spec);
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerApiIntegrationsRoutes(app: any): void {
  // Developer API (/api/v1/*): authenticated by API key, never by session.
  app.use("/api/v1/*", authenticateDeveloperApiKey);
  app.get("/api/v1/me", handleDeveloperApiMe);
  app.get("/api/v1/me/activity", handleDeveloperApiActivity);
  app.get("/api/v1/openapi.json", handleDeveloperApiOpenApi);

  // API Keys
  app.post("/api/integrations/api-keys", handleCreateApiKey);
  app.get("/api/integrations/api-keys", handleGetApiKeys);
  app.post("/api/integrations/api-keys/revoke-all", handleRevokeAllApiKeys);
  app.get("/api/integrations/api-keys/:keyId/usage", handleGetApiKeyUsage);
  app.delete("/api/integrations/api-keys/:keyId", handleRevokeApiKey);

  // Webhooks
  app.post("/api/integrations/webhooks", handleCreateWebhookSubscription);
  app.get("/api/integrations/webhooks", handleGetWebhookSubscriptions);
  app.post("/api/integrations/webhooks/:subscriptionId/test", handleTestWebhookSubscription);
  app.post("/api/integrations/webhooks/:subscriptionId/rotate-secret", handleRotateWebhookSecret);
  app.put("/api/integrations/webhooks/:subscriptionId", handleUpdateWebhookSubscription);
  app.delete("/api/integrations/webhooks/:subscriptionId", handleDeleteWebhookSubscription);
  app.get("/api/integrations/webhooks/deliveries", handleGetWebhookDeliveries);
  app.post("/api/integrations/webhooks/deliveries/:deliveryId/retry", handleRetryWebhookDelivery);

  // Event Types
  app.get("/api/integrations/events", handleGetEventTypes);

  // Third-Party Integrations
  app.get("/api/integrations", handleGetIntegrations);
  app.get("/api/integrations/oauth/callback", handleOAuthCallback);
  app.get("/api/integrations/oauth/:provider", handleInitiateOAuth);
  app.delete("/api/integrations/:integrationId", handleDisconnectIntegration);
  app.post("/api/integrations/:integrationId/sync", handleSyncIntegration);

  // Developer Apps
  app.post("/api/integrations/developer-apps", handleCreateDeveloperApp);
  app.get("/api/integrations/developer-apps", handleGetDeveloperApps);

  // API Spec
  app.get("/api/integrations/spec", handleGetApiSpec);

  // SDK Releases
  app.get("/api/integrations/sdks", handleGetSdkReleases);
}
