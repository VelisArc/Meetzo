// Meetzo API & Integrations Module
// GraphQL, Webhooks, Third-party integrations, Developer platform, OpenAPI

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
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
// API Keys Management
// ---------------------------------------------------------------------------

export async function handleCreateApiKey(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  // Key management without API-key authentication on protected routes would
  // create credentials that can never be used, which is misleading and unsafe.
  return err("API-key authentication is not enabled on this API", 503);
}

export async function handleGetApiKeys(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const keys = await getDB().prepare("SELECT id, name, key_prefix, scopes_json, rate_limit_per_minute, rate_limit_per_day, is_active, last_used_at, expires_at, created_at FROM api_keys WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({ apiKeys: (keys.results || []).map(k => ({ ...k, scopes: JSON.parse(k.scopes_json as string) })) });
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
  const limited = await checkRateLimit(getDB(), `webhook:rotate:${auth.uid}`, 5, 24 * 60 * 60_000);
  if (!limited.allowed) return err("Secret rotation limit reached. Try again tomorrow.", 429);
  const secret = crypto.randomBytes(32).toString("hex");
  const result = await getDB().prepare("UPDATE webhook_subscriptions SET secret = ?, updated_at = ? WHERE id = ? AND uid = ?")
    .bind(secret, nowIso(), subscriptionId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Subscription not found", 404);
  return json({ id: subscriptionId, secret, rotatedAt: nowIso() });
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
// Register Routes
// ---------------------------------------------------------------------------

export function registerApiIntegrationsRoutes(app: any): void {
  // API Keys
  app.post("/api/integrations/api-keys", handleCreateApiKey);
  app.get("/api/integrations/api-keys", handleGetApiKeys);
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
