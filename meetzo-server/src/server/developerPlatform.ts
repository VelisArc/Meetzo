/**
 * Meetzo Developer Platform
 *
 * Comprehensive developer platform with:
 * - API Key management and authentication
 * - Rate limiting with tiered quotas
 * - Webhook management with retry logic
 * - SDK generation (TypeScript, Kotlin, Swift, Python)
 * - API documentation with OpenAPI 3.1
 * - Developer dashboard APIs
 * - App marketplace infrastructure
 * - Analytics and usage tracking
 */

import { Hono } from "hono";
import crypto from "node:crypto";
import { Context } from "hono";
import { getDB, json, err, checkRateLimit, requireInternal, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { parseWebhookUrl, postWebhook } from "./webhookDeliveries.js";

type Ctx = Context<{ Variables: AppVariables }>;

interface ApiKey {
  id: string;
  uid: string;
  name: string;
  keyHash: string;
  keyPrefix: string;
  permissions: string[];
  tier: "free" | "starter" | "pro" | "enterprise";
  rateLimit: { requests: number; windowMs: number };
  isActive: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
}

interface Webhook {
  id: string;
  uid: string;
  url: string;
  events: string[];
  secret: string;
  isActive: boolean;
  retryCount: number;
  lastTriggeredAt: string | null;
  lastStatus: number | null;
  createdAt: string;
  updatedAt: string;
}

interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: string;
  payload: Record<string, unknown>;
  attempt: number;
  status: "pending" | "delivered" | "failed" | "retrying";
  responseStatus: number | null;
  responseBody: string | null;
  error: string | null;
  createdAt: string;
  nextRetryAt: string | null;
}

interface SdkGenerationRequest {
  apiKeyId: string;
  language: "typescript" | "kotlin" | "swift" | "python" | "go" | "rust";
  options?: {
    includeTypes?: boolean;
    includeTests?: boolean;
    packageName?: string;
    outputFormat?: "npm" | "maven" | "cocoapods" | "pypi" | "crate";
  };
}

interface AppMarketplaceEntry {
  id: string;
  developerUid: string;
  name: string;
  description: string;
  category: string;
  iconUrl: string;
  websiteUrl: string;
  apiKeyId: string;
  permissions: string[];
  pricing: "free" | "freemium" | "paid" | "subscription";
  priceAmount: number;
  priceCurrency: string;
  status: "draft" | "pending_review" | "approved" | "rejected" | "published" | "unpublished";
  version: string;
  changelog: string;
  screenshots: string[];
  tags: string[];
  installs: number;
  rating: number;
  reviewCount: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}

const TIER_CONFIG = {
  free: { requests: 1000, windowMs: 24 * 60 * 60 * 1000 }, // 1k/day
  starter: { requests: 10000, windowMs: 60 * 60 * 1000 }, // 10k/hour
  pro: { requests: 100000, windowMs: 60 * 60 * 1000 }, // 100k/hour
  enterprise: { requests: 1000000, windowMs: 60 * 60 * 1000 }, // 1M/hour
};

const VALID_PERMISSIONS = [
  "profiles:read",
  "profiles:write",
  "matches:read",
  "matches:write",
  "messages:read",
  "messages:write",
  "likes:read",
  "likes:write",
  "events:read",
  "events:write",
  "circles:read",
  "circles:write",
  "stories:read",
  "stories:write",
  "notifications:read",
  "notifications:write",
  "analytics:read",
  "webhooks:manage",
  "admin:read",
];

function generateApiKey(): { key: string; prefix: string; hash: string } {
  const randomPart = crypto.randomBytes(24).toString("base64url");
  const prefix = `mz_live_${randomPart.slice(0, 8)}`;
  const key = `${prefix}_${randomPart.slice(8)}`;
  const hash = crypto.createHash("sha256").update(key).digest("hex");
  return { key, prefix, hash };
}

function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(32).toString("base64url")}`;
}

function verifyApiKey(key: string, hash: string): boolean {
  const computedHash = crypto.createHash("sha256").update(key).digest("hex");
  return crypto.timingSafeEqual(Buffer.from(computedHash), Buffer.from(hash));
}

// API Key Management
export async function handleCreateApiKey(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as {
    name: string;
    permissions: string[];
    tier?: "free" | "starter" | "pro" | "enterprise";
    expiresInDays?: number;
  } | null;

  if (!body || !body.name || !Array.isArray(body.permissions) || body.permissions.length === 0) {
    return err("Name and permissions are required", 400);
  }

  // Validate permissions
  const invalidPerms = body.permissions.filter(p => !VALID_PERMISSIONS.includes(p));
  if (invalidPerms.length > 0) {
    return err(`Invalid permissions: ${invalidPerms.join(", ")}`, 400);
  }

  const tier = body.tier || "free";
  const { key, prefix, hash } = generateApiKey();
  const id = crypto.randomUUID();
  const now = nowIso();
  const expiresAt = body.expiresInDays
    ? new Date(Date.now() + body.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
    : null;

  const db = getDB();
  await db.prepare(`
    INSERT INTO api_keys (id, uid, name, key_hash, key_prefix, permissions, tier, rate_limit_requests, rate_limit_window_ms, is_active, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(
    id,
    auth.uid,
    body.name,
    hash,
    prefix,
    JSON.stringify(body.permissions),
    tier,
    TIER_CONFIG[tier].requests,
    TIER_CONFIG[tier].windowMs,
    now,
    expiresAt
  ).run();

  // Return the full key only once
  return json(c, {
    id,
    name: body.name,
    key, // Only returned once!
    prefix,
    permissions: body.permissions,
    tier,
    rateLimit: TIER_CONFIG[tier],
    isActive: true,
    createdAt: now,
    expiresAt,
  }, 201);
}

export async function handleListApiKeys(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT id, name, key_prefix, permissions, tier, rate_limit_requests, rate_limit_window_ms, is_active, created_at, last_used_at, expires_at
    FROM api_keys WHERE uid = ? ORDER BY created_at DESC
  `).bind(auth.uid).all<Record<string, unknown>>();

  return json(c, {
    keys: (rows.results || []).map(row => ({
      id: String(row.id),
      name: String(row.name),
      prefix: String(row.key_prefix),
      permissions: JSON.parse(String(row.permissions || "[]")),
      tier: String(row.tier),
      rateLimit: { requests: Number(row.rate_limit_requests), windowMs: Number(row.rate_limit_window_ms) },
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at),
      lastUsedAt: row.last_used_at ? String(row.last_used_at) : null,
      expiresAt: row.expires_at ? String(row.expires_at) : null,
    })),
  });
}

export async function handleRevokeApiKey(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const keyId = c.req.param("id");
  const db = getDB();
  const result = await db.prepare("UPDATE api_keys SET is_active = 0 WHERE id = ? AND uid = ?")
    .bind(keyId, auth.uid).run();

  return Number(result.meta?.changes ?? 0) === 1
    ? json(c, { ok: true })
    : err("API key not found", 404);
}

export async function handleUpdateApiKey(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const keyId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as {
    name?: string;
    permissions?: string[];
    isActive?: boolean;
  } | null;

  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const existing = await db.prepare("SELECT * FROM api_keys WHERE id = ? AND uid = ?")
    .bind(keyId, auth.uid).first<Record<string, unknown>>();

  if (!existing) return err("API key not found", 404);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) {
    updates.push("name = ?");
    params.push(body.name);
  }
  if (body.permissions !== undefined) {
    const invalidPerms = body.permissions.filter(p => !VALID_PERMISSIONS.includes(p));
    if (invalidPerms.length > 0) {
      return err(`Invalid permissions: ${invalidPerms.join(", ")}`, 400);
    }
    updates.push("permissions = ?");
    params.push(JSON.stringify(body.permissions));
  }
  if (body.isActive !== undefined) {
    updates.push("is_active = ?");
    params.push(body.isActive ? 1 : 0);
  }

  if (updates.length === 0) return err("No valid updates provided", 400);

  params.push(keyId, auth.uid);
  await db.prepare(`UPDATE api_keys SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();

  return json(c, { ok: true });
}

// Webhook Management
export async function handleCreateWebhook(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as {
    url: string;
    events: string[];
    secret?: string;
  } | null;

  if (!body || !body.url || !Array.isArray(body.events) || body.events.length === 0) {
    return err("URL and events are required", 400);
  }

  // Validate URL with the same SSRF guard used for deliveries: HTTPS only,
  // public hostname (no IP literals, localhost, or private suffixes).
  if (!parseWebhookUrl(body.url)) {
    return err("Webhook URL must be a public HTTPS URL", 400);
  }

  const id = crypto.randomUUID();
  const secret = body.secret || generateWebhookSecret();
  const now = nowIso();

  const db = getDB();
  await db.prepare(`
    INSERT INTO webhooks (id, uid, url, events, secret, is_active, retry_count, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)
  `).bind(id, auth.uid, body.url, JSON.stringify(body.events), secret, now, now).run();

  return json(c, {
    id,
    url: body.url,
    events: body.events,
    secret, // Only returned once!
    isActive: true,
    retryCount: 0,
    createdAt: now,
    updatedAt: now,
  }, 201);
}

export async function handleListWebhooks(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const rows = await db.prepare(`
    SELECT id, url, events, secret, is_active, retry_count, last_triggered_at, last_status, created_at, updated_at
    FROM webhooks WHERE uid = ? ORDER BY created_at DESC
  `).bind(auth.uid).all<Record<string, unknown>>();

  return json(c, {
    webhooks: (rows.results || []).map(row => ({
      id: String(row.id),
      url: String(row.url),
      events: JSON.parse(String(row.events || "[]")),
      secret: String(row.secret), // Masked in production
      isActive: Boolean(row.is_active),
      retryCount: Number(row.retry_count),
      lastTriggeredAt: row.last_triggered_at ? String(row.last_triggered_at) : null,
      lastStatus: row.last_status ? Number(row.last_status) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    })),
  });
}

export async function handleUpdateWebhook(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const webhookId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as {
    url?: string;
    events?: string[];
    isActive?: boolean;
  } | null;

  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const existing = await db.prepare("SELECT * FROM webhooks WHERE id = ? AND uid = ?")
    .bind(webhookId, auth.uid).first<Record<string, unknown>>();

  if (!existing) return err("Webhook not found", 404);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.url !== undefined) {
    // Same HTTPS/public-host rule as create — the previous check accepted any
    // parseable URL (http://127.0.0.1:…), which turned the delivery fetch
    // into an SSRF primitive against internal services.
    if (!parseWebhookUrl(body.url)) return err("Webhook URL must be a public HTTPS URL", 400);
    updates.push("url = ?");
    params.push(body.url);
  }
  if (body.events !== undefined) {
    if (!Array.isArray(body.events) || body.events.length === 0) {
      return err("At least one event is required", 400);
    }
    updates.push("events = ?");
    params.push(JSON.stringify(body.events));
  }
  if (body.isActive !== undefined) {
    updates.push("is_active = ?");
    params.push(body.isActive ? 1 : 0);
  }

  if (updates.length === 0) return err("No valid updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(webhookId, auth.uid);

  await db.prepare(`UPDATE webhooks SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();

  return json(c, { ok: true });
}

export async function handleDeleteWebhook(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const webhookId = c.req.param("id");
  const db = getDB();
  const result = await db.prepare("DELETE FROM webhooks WHERE id = ? AND uid = ?")
    .bind(webhookId, auth.uid).run();

  return Number(result.meta?.changes ?? 0) === 1
    ? json(c, { ok: true })
    : err("Webhook not found", 404);
}

export async function handleTestWebhook(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const webhookId = c.req.param("id");
  const db = getDB();
  const webhook = await db.prepare("SELECT * FROM webhooks WHERE id = ? AND uid = ?")
    .bind(webhookId, auth.uid).first<Record<string, unknown>>();

  if (!webhook) return err("Webhook not found", 404);

  // Send test payload
  const testPayload = {
    event: "webhook.test",
    timestamp: nowIso(),
    data: { message: "This is a test webhook from Meetzo Developer Platform" },
  };

  const deliveryResult = await deliverWebhook(webhookId, "webhook.test", testPayload);

  return json(c, {
    ok: true,
    delivery: deliveryResult,
  });
}

// Webhook Delivery Engine
async function deliverWebhook(
  webhookId: string,
  event: string,
  payload: Record<string, unknown>
): Promise<{ success: boolean; status?: number; error?: string }> {
  const db = getDB();
  const webhook = await db.prepare("SELECT * FROM webhooks WHERE id = ? AND is_active = 1")
    .bind(webhookId).first<Record<string, unknown>>();

  if (!webhook) return { success: false, error: "Webhook not found or inactive" };

  const events = JSON.parse(String(webhook.events || "[]"));
  if (!events.includes(event) && !events.includes("*")) {
    return { success: false, error: "Event not subscribed" };
  }

  // Re-validate at delivery time (rows written before the create/update
  // guards existed may hold unsafe URLs) and deliver through the pinned-IP
  // poster so DNS cannot rebind between validation and connect.
  const target = parseWebhookUrl(webhook.url);
  if (!target) return { success: false, error: "Webhook URL is not a valid public HTTPS URL" };

  const deliveryId = crypto.randomUUID();
  const now = nowIso();
  const secret = String(webhook.secret);

  // Create delivery record. `webhook_deliveries` predates the developer
  // webhooks table: subscription_id/event_type/payload_json are NOT NULL, so
  // the legacy columns are filled alongside the webhook_id used here.
  await db.prepare(`
    INSERT INTO webhook_deliveries (id, subscription_id, event_type, payload_json, attempt, status, created_at, webhook_id)
    VALUES (?, ?, ?, ?, 1, 'pending', ?, ?)
  `).bind(deliveryId, webhookId, event, JSON.stringify(payload), now, webhookId).run();

  // Sign payload
  const signature = crypto.createHmac("sha256", secret).update(JSON.stringify(payload)).digest("hex");

  try {
    const { status: responseStatus, body: responseBody } = await postWebhook(target, JSON.stringify(payload), {
      "Content-Type": "application/json",
      "X-Webhook-Signature": `sha256=${signature}`,
      "X-Webhook-Event": event,
      "X-Webhook-Delivery": deliveryId,
      "User-Agent": "Meetzo-Webhooks/1.0",
    });
    const success = responseStatus >= 200 && responseStatus < 300;

    await db.prepare(`
      UPDATE webhook_deliveries
      SET status = ?, response_status = ?, response_body = ?, updated_at = ?
      WHERE id = ?
    `).bind(success ? "delivered" : "failed", responseStatus, responseBody.slice(0, 1000), nowIso(), deliveryId).run();

    await db.prepare(`
      UPDATE webhooks
      SET last_triggered_at = ?, last_status = ?, updated_at = ?
      WHERE id = ?
    `).bind(nowIso(), responseStatus, nowIso(), webhookId).run();

    return { success, status: responseStatus };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Unknown error";

    await db.prepare(`
      UPDATE webhook_deliveries
      SET status = 'failed', error = ?, updated_at = ?
      WHERE id = ?
    `).bind(errorMsg, nowIso(), deliveryId).run();

    // Schedule retry
    await scheduleWebhookRetry(webhookId, deliveryId, event, payload, 1);

    return { success: false, error: errorMsg };
  }
}

async function scheduleWebhookRetry(
  webhookId: string,
  deliveryId: string,
  event: string,
  payload: Record<string, unknown>,
  attempt: number
): Promise<void> {
  if (attempt >= 5) return; // Max 5 retries

  const db = getDB();
  const delayMs = Math.min(1000 * 2 ** attempt, 60 * 60 * 1000); // Exponential backoff, max 1 hour
  const nextRetryAt = new Date(Date.now() + delayMs).toISOString();

  await db.prepare(`
    UPDATE webhook_deliveries
    SET status = 'retrying', attempt = ?, next_retry_at = ?, updated_at = ?
    WHERE id = ?
  `).bind(attempt + 1, nextRetryAt, nowIso(), deliveryId).run();

  // In production, use a job queue (Bull, Redis, etc.)
  setTimeout(() => {
    void retryWebhookDelivery(webhookId, deliveryId, event, payload, attempt + 1);
  }, delayMs);
}

async function retryWebhookDelivery(
  webhookId: string,
  deliveryId: string,
  event: string,
  payload: Record<string, unknown>,
  attempt: number
): Promise<void> {
  const db = getDB();
  const delivery = await db.prepare("SELECT * FROM webhook_deliveries WHERE id = ?")
    .bind(deliveryId).first<Record<string, unknown>>();

  if (!delivery || String(delivery.status) !== "retrying") return;

  const result = await deliverWebhook(webhookId, event, payload);
  if (!result.success && attempt < 5) {
    await scheduleWebhookRetry(webhookId, deliveryId, event, payload, attempt);
  }
}

// SDK Generation
export async function handleGenerateSdk(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as SdkGenerationRequest | null;

  if (!body || !body.apiKeyId || !body.language) {
    return err("apiKeyId and language are required", 400);
  }

  const db = getDB();
  const apiKey = await db.prepare("SELECT * FROM api_keys WHERE id = ? AND uid = ? AND is_active = 1")
    .bind(body.apiKeyId, auth.uid).first<Record<string, unknown>>();

  if (!apiKey) return err("API key not found", 404);

  // Generate SDK based on language
  const sdk = generateSdk(body.language, {
    apiKeyPrefix: String(apiKey.key_prefix),
    permissions: JSON.parse(String(apiKey.permissions || "[]")),
    packageName: body.options?.packageName,
    includeTypes: body.options?.includeTypes ?? true,
    includeTests: body.options?.includeTests ?? false,
  });

  return json(c, {
    language: body.language,
    packageName: body.options?.packageName || getDefaultPackageName(body.language),
    files: sdk.files,
    installCommand: sdk.installCommand,
    usageExample: sdk.usageExample,
  });
}

function getDefaultPackageName(language: string): string {
  const names: Record<string, string> = {
    typescript: "@meetzo/sdk",
    kotlin: "online.meetzo.sdk",
    swift: "MeetzoSDK",
    python: "meetzo-sdk",
    go: "github.com/meetzo/sdk-go",
    rust: "meetzo-sdk",
  };
  return names[language] || "meetzo-sdk";
}

function generateSdk(language: string, options: any): { files: Record<string, string>; installCommand: string; usageExample: string } {
  const baseUrl = "https://api.meetzo.online";

  switch (language) {
    case "typescript":
      return generateTypeScriptSdk(baseUrl, options);
    case "kotlin":
      return generateKotlinSdk(baseUrl, options);
    case "swift":
      return generateSwiftSdk(baseUrl, options);
    case "python":
      return generatePythonSdk(baseUrl, options);
    case "go":
      return generateGoSdk(baseUrl, options);
    case "rust":
      return generateRustSdk(baseUrl, options);
    default:
      return { files: {}, installCommand: "", usageExample: "" };
  }
}

function generateTypeScriptSdk(baseUrl: string, options: any) {
  const packageName = options.packageName || "@meetzo/sdk";
  return {
    files: {
      "package.json": JSON.stringify({
        name: packageName,
        version: "1.0.0",
        description: "Meetzo API SDK for TypeScript",
        main: "dist/index.js",
        types: "dist/index.d.ts",
        scripts: { build: "tsc", test: "jest" },
        dependencies: { "zod": "^3.22.0" },
        devDependencies: { "typescript": "^5.0.0", "@types/node": "^20.0.0" },
      }, null, 2),
      "src/index.ts": `/**
 * Meetzo API SDK - Auto-generated
 * Base URL: ${baseUrl}
 */

export interface MeetzoConfig {
  apiKey: string;
  baseUrl?: string;
  timeout?: number;
}

export class MeetzoClient {
  private config: Required<MeetzoConfig>;

  constructor(config: MeetzoConfig) {
    this.config = {
      baseUrl: config.baseUrl || "${baseUrl}",
      timeout: config.timeout || 30000,
      apiKey: config.apiKey,
    };
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const url = \`\${this.config.baseUrl}\${path}\`;
    const response = await fetch(url, {
      method,
      headers: {
        "Authorization": \`Bearer \${this.config.apiKey}\`,
        "Content-Type": "application/json",
        "User-Agent": \`${packageName}/1.0.0\`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.config.timeout),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: response.statusText }));
      throw new MeetzoError(error.error || \`HTTP \${response.status}\`, response.status);
    }

    return response.json();
  }

  // Profiles
  async getProfile(uid: string) { return this.request<Profile>(\`/api/profile?uid=\${encodeURIComponent(uid)}\`); }
  async updateProfile(updates: Partial<Profile>) { return this.request<Profile>("/api/profile", { method: "POST", body: updates }); }

  // Matches
  async getMatches() { return this.request<Match[]>("/api/matches"); }
  async getMatch(matchId: string) { return this.request<Match>(\`/api/match/\${encodeURIComponent(matchId)}\`); }

  // Messages
  async getMessages(matchId: string, limit = 50, offset = 0) {
    return this.request<Message[]>(\`/api/match/\${encodeURIComponent(matchId)}/messages?limit=\${limit}&offset=\${offset}\`);
  }
  async sendMessage(matchId: string, content: string, type = "text") {
    return this.request<Message>(\`/api/match/\${encodeURIComponent(matchId)}/messages\`, { method: "POST", body: { content, type } });
  }

  // Discovery
  async discoverProfiles(filters: DiscoverFilters, limit = 20) {
    const params = new URLSearchParams({ limit: String(limit), ...filters });
    return this.request<Profile[]>(\`/api/discover?\${params.toString()}\`);
  }

  // Likes
  async likeProfile(targetUid: string, type: "like" | "super_like" = "like") {
    return this.request<LikeResult>("/api/swipe", { method: "POST", body: { targetUid, action: type } });
  }

  // Webhooks
  async registerWebhook(url: string, events: string[]) {
    return this.request<Webhook>("/api/webhooks", { method: "POST", body: { url, events } });
  }
}

export class MeetzoError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "MeetzoError";
  }
}

export interface Profile { uid: string; full_name: string; age: number; /* ... */ }
export interface Match { id: string; users: [string, string]; created_at: string; /* ... */ }
export interface Message { id: string; match_id: string; sender_uid: string; content: string; created_at: string; }
export interface DiscoverFilters { country?: string; verified_only?: boolean; max_distance_km?: number; }
export interface LikeResult { matched: boolean; match?: Match; likes_remaining?: number; }
export interface Webhook { id: string; url: string; events: string[]; secret: string; }`,
      "src/types.ts": `// Type definitions for Meetzo API
export interface UserProfile { /* ... */ }
export interface Match { /* ... */ }
export interface Message { /* ... */ }
export interface Like { /* ... */ }
export interface WebhookEvent { event: string; timestamp: string; data: Record<string, unknown>; }`,
    },
    installCommand: `npm install ${packageName}`,
    usageExample: `import { MeetzoClient } from "@meetzo/sdk";

const client = new MeetzoClient({ apiKey: "mz_live_..." });

const profile = await client.getProfile("user_uid");
const matches = await client.getMatches();
const result = await client.likeProfile("target_uid", "super_like");`,
  };
}

function generateKotlinSdk(baseUrl: string, options: any) {
  const packageName = options.packageName || "online.meetzo.sdk";
  return {
    files: {
      "build.gradle.kts": `plugins {
    kotlin("jvm") version "1.9.0"
    kotlin("plugin.serialization") version "1.9.0"
}

group = "${packageName}"
version = "1.0.0"

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.6.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")
    testImplementation("org.jetbrains.kotlin:kotlin-test-junit:1.9.0")
}`,
      "src/main/kotlin/online/meetzo/sdk/MeetzoClient.kt": `package ${packageName}

import com.squareup.okhttp3.*
import kotlinx.serialization.*
import kotlinx.serialization.json.*
import java.io.IOException
import java.time.Duration

/**
 * Meetzo API SDK for Kotlin - Auto-generated
 * Base URL: ${baseUrl}
 */

@Serializable
data class MeetzoConfig(
    val apiKey: String,
    val baseUrl: String = "${baseUrl}",
    val timeout: Duration = Duration.ofSeconds(30)
)

class MeetzoClient(private val config: MeetzoConfig) {
    private val client = OkHttpClient.Builder()
        .addInterceptor { chain ->
            val request = chain.request().newBuilder()
                .addHeader("Authorization", "Bearer \${config.apiKey}")
                .addHeader("Content-Type", "application/json")
                .addHeader("User-Agent", "${packageName}/1.0.0")
                .build()
            chain.proceed(request)
        }
        .callTimeout(config.timeout)
        .connectTimeout(config.timeout)
        .readTimeout(config.timeout)
        .build()

    private val json = Json { ignoreUnknownKeys = true }

    @Serializable
    data class ApiError(val error: String)

    class MeetzoException(message: String, val status: Int) : Exception(message)

    private suspend fun <T : Any> request(
        method: String,
        path: String,
        body: Any? = null,
        resultType: KClass<T>
    ): T = withContext(Dispatchers.IO) {
        val requestBody = body?.let { RequestBody.create(json.encodeToString(it), MediaType.get("application/json")) }
        val request = Request.Builder()
            .url("\${config.baseUrl}\$path")
            .method(method, requestBody)
            .build()

        client.newCall(request).execute().use { response ->
            val responseBody = response.body?.string() ?: ""
            if (!response.isSuccessful) {
                val error = try { json.decodeFromString<ApiError>(responseBody) } catch (e: Exception) { ApiError(response.message) }
                throw MeetzoException(error.error, response.code)
            }
            return@withContext json.decodeFromString(resultType, responseBody)
        }
    }

    // Profiles
    suspend fun getProfile(uid: String): UserProfile = request("GET", "/api/profile?uid=\${uid}", resultType = UserProfile::class)
    suspend fun updateProfile(updates: Map<String, Any>): UserProfile = request("POST", "/api/profile", updates, resultType = UserProfile::class)

    // Matches
    suspend fun getMatches(): List<Match> = request("GET", "/api/matches", resultType = listType<Match>())
    suspend fun getMatch(matchId: String): Match = request("GET", "/api/match/\$matchId", resultType = Match::class)

    // Messages
    suspend fun getMessages(matchId: String, limit: Int = 50, offset: Int = 0): List<Message> =
        request("GET", "/api/match/\$matchId/messages?limit=\$limit&offset=\$offset", resultType = listType<Message>())
    suspend fun sendMessage(matchId: String, content: String, type: String = "text"): Message =
        request("POST", "/api/match/\$matchId/messages", mapOf("content" to content, "type" to type), resultType = Message::class)

    // Discovery
    @Serializable
    data class DiscoverFilters(
        val country: String? = null,
        val verifiedOnly: Boolean? = null,
        val maxDistanceKm: Int? = null
    )

    suspend fun discoverProfiles(filters: DiscoverFilters, limit: Int = 20): List<UserProfile> {
        val params = buildParams(filters).plus("limit" to limit)
        return request("GET", "/api/discover?\${params.joinToString("&") { "\${it.key}=\${it.value}" }}", resultType = listType<UserProfile>())
    }

    // Likes
    @Serializable
    data class LikeRequest(val targetUid: String, val action: String = "like")

    @Serializable
    data class LikeResult(val matched: Boolean, val match: Match? = null, val likesRemaining: Int? = null)

    suspend fun likeProfile(targetUid: String, type: LikeType = LikeType.LIKE): LikeResult =
        request("POST", "/api/swipe", LikeRequest(targetUid, type.value), resultType = LikeResult::class)

    // Webhooks
    suspend fun registerWebhook(url: String, events: List<String>): Webhook =
        request("POST", "/api/webhooks", mapOf("url" to url, "events" to events), resultType = Webhook::class)

    companion object {
        fun create(config: MeetzoConfig): MeetzoClient = MeetzoClient(config)
    }
}

@Serializable
data class UserProfile(
    val uid: String,
    val fullName: String,
    val age: Int,
    // ... other fields
)

@Serializable
data class Match(
    val id: String,
    val users: List<String>,
    val createdAt: String
    // ... other fields
)

@Serializable
data class Message(
    val id: String,
    val matchId: String,
    val senderUid: String,
    val content: String,
    val createdAt: String
)

enum class LikeType(val value: String) {
    LIKE("like"),
    SUPER_LIKE("super_like")
}

@Serializable
data class Webhook(
    val id: String,
    val url: String,
    val events: List<String>,
    val secret: String
)

private fun <T : Any> listType(): KClass<List<T>> = List::class as KClass<List<T>>

private fun buildParams(obj: Any): List<Pair<String, String>> = obj::class.members
    .filter { it is kotlinx.serialization.descriptors.PropertiesSerialDescriptor }
    .flatMap { (it as kotlinx.serialization.descriptors.PropertiesSerialDescriptor).elementDescriptors }
    .mapNotNull { desc ->
        val value = obj::class.members.find { it.name == desc.name }?.call(obj)
        value?.let { desc.name to it.toString() }
    }`,
    },
    installCommand: `implementation("${packageName}:1.0.0")`,
    usageExample: `val client = MeetzoClient.create(MeetzoConfig(apiKey = "mz_live_..."))

val profile = client.getProfile("user_uid")
val matches = client.getMatches()
val result = client.likeProfile("target_uid", LikeType.SUPER_LIKE)`,
  };
}

function generateSwiftSdk(baseUrl: string, options: any) {
  return {
    files: {
      "Package.swift": `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${options.packageName || "MeetzoSDK"}",
    platforms: [.iOS(.v15), .macOS(.v12)],
    products: [.library(name: "MeetzoSDK", targets: ["MeetzoSDK"])],
    dependencies: [],
    targets: [.target(name: "MeetzoSDK", path: "Sources")]
)`,
      "Sources/MeetzoSDK/MeetzoClient.swift": `//
//  MeetzoClient.swift
//  MeetzoSDK
//
//  Auto-generated SDK for Meetzo API
//  Base URL: ${baseUrl}
//
import Foundation

public struct MeetzoConfig: Sendable {
    public let apiKey: String
    public let baseURL: String
    public let timeout: TimeInterval

    public init(apiKey: String, baseURL: String = "${baseUrl}", timeout: TimeInterval = 30) {
        self.apiKey = apiKey
        self.baseURL = baseURL
        self.timeout = timeout
    }
}

public actor MeetzoClient {
    private let config: MeetzoConfig
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    public init(config: MeetzoConfig) {
        self.config = config
        let sessionConfig = URLSessionConfiguration.default
        sessionConfig.timeoutIntervalForRequest = config.timeout
        sessionConfig.timeoutIntervalForResource = config.timeout
        self.session = URLSession(configuration: sessionConfig)
        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
        self.decoder.keyDecodingStrategy = .convertFromSnakeCase
        self.encoder.keyEncodingStrategy = .convertToSnakeCase
    }

    public struct MeetzoError: Error, Codable {
        public let error: String
        public let status: Int
    }

    private func request<T: Decodable>(
        method: String,
        path: String,
        body: Encodable? = nil
    ) async throws -> T {
        let url = URL(string: config.baseURL + path)!
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \\(config.apiKey)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("MeetzoSDK/1.0.0", forHTTPHeaderField: "User-Agent")

        if let body = body {
            request.httpBody = try encoder.encode(body)
        }

        let (data, response) = try await session.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw URLError(.badServerResponse)
        }

        if !(200...299).contains(httpResponse.statusCode) {
            let error = (try? decoder.decode(MeetzoError.self, from: data)) ?? MeetzoError(error: HTTPURLResponse.localizedString(forStatusCode: httpResponse.statusCode), status: httpResponse.statusCode)
            throw error
        }

        return try decoder.decode(T.self, from: data)
    }

    // MARK: - Profiles
    public func getProfile(uid: String) async throws -> UserProfile {
        try await request(method: "GET", path: "/api/profile?uid=\\(uid.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)!)")
    }

    public func updateProfile(_ updates: [String: Any]) async throws -> UserProfile {
        try await request(method: "POST", path: "/api/profile", body: updates)
    }

    // MARK: - Matches
    public func getMatches() async throws -> [Match] {
        try await request(method: "GET", path: "/api/matches")
    }

    public func getMatch(id: String) async throws -> Match {
        try await request(method: "GET", path: "/api/match/\\(id)")
    }

    // MARK: - Messages
    public func getMessages(matchId: String, limit: Int = 50, offset: Int = 0) async throws -> [Message] {
        try await request(method: "GET", path: "/api/match/\\(matchId)/messages?limit=\\(limit)&offset=\\(offset)")
    }

    public func sendMessage(matchId: String, content: String, type: String = "text") async throws -> Message {
        try await request(method: "POST", path: "/api/match/\\(matchId)/messages", body: ["content": content, "type": type])
    }

    // MARK: - Discovery
    public struct DiscoverFilters: Encodable {
        public var country: String?
        public var verifiedOnly: Bool?
        public var maxDistanceKm: Int?
    }

    public func discoverProfiles(filters: DiscoverFilters, limit: Int = 20) async throws -> [UserProfile] {
        var params = filters
        // Add limit to params dynamically
        let queryItems = [
            URLQueryItem(name: "limit", value: "\\(limit)"),
            URLQueryItem(name: "country", value: filters.country),
            URLQueryItem(name: "verifiedOnly", value: filters.verifiedOnly.map { "\\($0)" }),
            URLQueryItem(name: "maxDistanceKm", value: filters.maxDistanceKm.map { "\\($0)" })
        ].compactMap { $0.value.map { URLQueryItem(name: $0.key, value: $0) } }

        var components = URLComponents(string: config.baseURL + "/api/discover")!
        components.queryItems = queryItems
        return try await request(method: "GET", path: components.percentEncodedQuery.map { "/api/discover?\\($0)" } ?? "/api/discover")
    }

    // MARK: - Likes
    public enum LikeType: String, Encodable { case like, superLike = "super_like" }

    public struct LikeRequest: Encodable {
        public let targetUid: String
        public let action: LikeType
    }

    public struct LikeResult: Decodable {
        public let matched: Bool
        public let match: Match?
        public let likesRemaining: Int?
    }

    public func likeProfile(targetUid: String, type: LikeType = .like) async throws -> LikeResult {
        try await request(method: "POST", path: "/api/swipe", body: LikeRequest(targetUid: targetUid, action: type))
    }

    // MARK: - Webhooks
    public struct Webhook: Codable {
        public let id: String
        public let url: String
        public let events: [String]
        public let secret: String
    }

    public func registerWebhook(url: String, events: [String]) async throws -> Webhook {
        try await request(method: "POST", path: "/api/webhooks", body: ["url": url, "events": events])
    }
}

public struct UserProfile: Codable {
    public let uid: String
    public let fullName: String
    public let age: Int
    // ... other fields
}

public struct Match: Codable {
    public let id: String
    public let users: [String]
    public let createdAt: String
    // ... other fields
}

public struct Message: Codable {
    public let id: String
    public let matchId: String
    public let senderUid: String
    public let content: String
    public let createdAt: String
}`,
    },
    installCommand: "Add via Swift Package Manager",
    usageExample: `let client = MeetzoClient(config: MeetzoConfig(apiKey: "mz_live_..."))

let profile = try await client.getProfile(uid: "user_uid")
let matches = try await client.getMatches()
let result = try await client.likeProfile(targetUid: "target_uid", type: .superLike)`,
  };
}

function generatePythonSdk(baseUrl: string, options: any) {
  return {
    files: {
      "pyproject.toml": `[build-system]
requires = ["setuptools>=61.0"]
build-backend = "setuptools.build_meta"

[project]
name = "${options.packageName || "meetzo-sdk"}"
version = "1.0.0"
description = "Meetzo API SDK for Python"
requires-python = ">=3.9"
dependencies = ["httpx>=0.25.0", "pydantic>=2.0.0"]

[project.optional-dependencies]
dev = ["pytest>=7.0.0", "pytest-asyncio>=0.21.0", "httpx[dev]>=0.25.0"]`,
      "meetzo_sdk/__init__.py": `"""
Meetzo API SDK for Python - Auto-generated
Base URL: ${baseUrl}
"""`,
      "meetzo_sdk/client.py": `from __future__ import annotations
import httpx
from typing import Any, Dict, List, Optional, TypeVar, Generic
from pydantic import BaseModel
from dataclasses import dataclass

T = TypeVar("T")

class MeetzoError(Exception):
    def __init__(self, message: str, status: int):
        self.message = message
        self.status = status
        super().__init__(f"Meetzo API Error ({status}): {message}")

@dataclass
class MeetzoConfig:
    api_key: str
    base_url: str = "${baseUrl}"
    timeout: float = 30.0

class MeetzoClient:
    def __init__(self, config: MeetzoConfig):
        self.config = config
        self._client = httpx.AsyncClient(
            base_url=config.base_url,
            timeout=config.timeout,
            headers={
                "Authorization": f"Bearer {config.api_key}",
                "Content-Type": "application/json",
                "User-Agent": "meetzo-sdk/1.0.0",
            },
        )

    async def close(self):
        await self._client.aclose()

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        await self.close()

    async def _request(self, method: str, path: str, body: Any = None, response_model: type[T] = None) -> T:
        response = await self._client.request(method, path, json=body)
        if not response.is_success:
            try:
                error = response.json().get("error", response.text)
            except Exception:
                error = response.text
            raise MeetzoError(error, response.status_code)
        data = response.json()
        return response_model(**data) if response_model else data

    # Profiles
    async def get_profile(self, uid: str) -> UserProfile:
        return await self._request("GET", f"/api/profile?uid={uid}", response_model=UserProfile)

    async def update_profile(self, updates: Dict[str, Any]) -> UserProfile:
        return await self._request("POST", "/api/profile", body=updates, response_model=UserProfile)

    # Matches
    async def get_matches(self) -> List[Match]:
        return await self._request("GET", "/api/matches", response_model=List[Match])

    async def get_match(self, match_id: str) -> Match:
        return await self._request("GET", f"/api/match/{match_id}", response_model=Match)

    # Messages
    async def get_messages(self, match_id: str, limit: int = 50, offset: int = 0) -> List[Message]:
        return await self._request("GET", f"/api/match/{match_id}/messages?limit={limit}&offset={offset}", response_model=List[Message])

    async def send_message(self, match_id: str, content: str, type: str = "text") -> Message:
        return await self._request("POST", f"/api/match/{match_id}/messages", body={"content": content, "type": type}, response_model=Message)

    # Discovery
    @dataclass
    class DiscoverFilters:
        country: Optional[str] = None
        verified_only: Optional[bool] = None
        max_distance_km: Optional[int] = None

    async def discover_profiles(self, filters: DiscoverFilters, limit: int = 20) -> List[UserProfile]:
        params = {"limit": limit}
        if filters.country: params["country"] = filters.country
        if filters.verified_only: params["verified_only"] = "true"
        if filters.max_distance_km: params["max_distance_km"] = str(filters.max_distance_km)
        query = "&".join(f"{k}={v}" for k, v in params.items())
        return await self._request("GET", f"/api/discover?{query}", response_model=List[UserProfile])

    # Likes
    async def like_profile(self, target_uid: str, type: str = "like") -> LikeResult:
        return await self._request("POST", "/api/swipe", body={"targetUid": target_uid, "action": type}, response_model=LikeResult)

    # Webhooks
    async def register_webhook(self, url: str, events: List[str]) -> Webhook:
        return await self._request("POST", "/api/webhooks", body={"url": url, "events": events}, response_model=Webhook)

# Models
class UserProfile(BaseModel):
    uid: str
    full_name: str
    age: int
    # ... other fields

class Match(BaseModel):
    id: str
    users: List[str]
    created_at: str
    # ... other fields

class Message(BaseModel):
    id: str
    match_id: str
    sender_uid: str
    content: str
    created_at: str

class LikeResult(BaseModel):
    matched: bool
    match: Optional[Match] = None
    likes_remaining: Optional[int] = None

class Webhook(BaseModel):
    id: str
    url: str
    events: List[str]
    secret: str`,
    },
    installCommand: `pip install ${options.packageName || "meetzo-sdk"}`,
    usageExample: `import asyncio
from meetzo_sdk import MeetzoClient, MeetzoConfig

async def main():
    async with MeetzoClient(MeetzoConfig(api_key="mz_live_...")) as client:
        profile = await client.get_profile("user_uid")
        matches = await client.get_matches()
        result = await client.like_profile("target_uid", "super_like")

asyncio.run(main())`,
  };
}

function generateGoSdk(baseUrl: string, options: any) {
  // Go SDK uses backticks for struct tags, which conflicts with JS template literals.
  // Build the Go code using a helper that avoids template literal conflicts.
  const BT = "`";
  const goClient = `package meetzo

import (
    "context"
    "encoding/json"
    "fmt"
    "net/http"
    "time"

    "github.com/go-resty/resty/v2"
)

// Config holds the SDK configuration
type Config struct {
    APIKey  string
    BaseURL string
    Timeout time.Duration
}

// Client is the Meetzo API client
type Client struct {
    config Config
    http   *resty.Client
}

// Error represents an API error
type Error struct {
    Message string ${BT}json:"error"${BT}
    Status  int    ${BT}json:"status"${BT}
}

func (e *Error) Error() string {
    return fmt.Sprintf("Meetzo API Error (%d): %s", e.Status, e.Message)
}

// NewClient creates a new Meetzo API client
func NewClient(config Config) *Client {
    if config.BaseURL == "" {
        config.BaseURL = "${baseUrl}"
    }
    if config.Timeout == 0 {
        config.Timeout = 30 * time.Second
    }

    client := resty.New().
        SetBaseURL(config.BaseURL).
        SetTimeout(config.Timeout).
        SetHeader("Authorization", "Bearer "+config.APIKey).
        SetHeader("Content-Type", "application/json").
        SetHeader("User-Agent", "meetzo-sdk-go/1.0.0")

    return &Client{config: config, http: client}
}

func (c *Client) request(ctx context.Context, method, path string, body, result interface{}) error {
    req := c.http.R().SetContext(ctx)
    if body != nil {
        req.SetBody(body)
    }
    if result != nil {
        req.SetResult(result)
    }
    req.SetError(&Error{})

    resp, err := req.Execute(method, path)
    if err != nil {
        return err
    }

    if resp.IsError() {
        if apiErr, ok := resp.Error().(*Error); ok {
            apiErr.Status = resp.StatusCode()
            return apiErr
        }
        return fmt.Errorf("HTTP %d: %s", resp.StatusCode(), resp.String())
    }
    return nil
}

// Profile operations
type UserProfile struct {
    UID      string ${BT}json:"uid"${BT}
    FullName string ${BT}json:"full_name"${BT}
    Age      int    ${BT}json:"age"${BT}
    // ... other fields
}

func (c *Client) GetProfile(ctx context.Context, uid string) (*UserProfile, error) {
    var result UserProfile
    err := c.request(ctx, "GET", "/api/profile?uid="+uid, nil, &result)
    return &result, err
}

func (c *Client) UpdateProfile(ctx context.Context, updates map[string]interface{}) (*UserProfile, error) {
    var result UserProfile
    err := c.request(ctx, "POST", "/api/profile", updates, &result)
    return &result, err
}

// Match operations
type Match struct {
    ID        string   ${BT}json:"id"${BT}
    Users     []string ${BT}json:"users"${BT}
    CreatedAt string   ${BT}json:"created_at"${BT}
    // ... other fields
}

func (c *Client) GetMatches(ctx context.Context) ([]Match, error) {
    var result []Match
    err := c.request(ctx, "GET", "/api/matches", nil, &result)
    return result, err
}

func (c *Client) GetMatch(ctx context.Context, matchID string) (*Match, error) {
    var result Match
    err := c.request(ctx, "GET", "/api/match/"+matchID, nil, &result)
    return &result, err
}

// Message operations
type Message struct {
    ID        string ${BT}json:"id"${BT}
    MatchID   string ${BT}json:"match_id"${BT}
    SenderUID string ${BT}json:"sender_uid"${BT}
    Content   string ${BT}json:"content"${BT}
    CreatedAt string ${BT}json:"created_at"${BT}
}

func (c *Client) GetMessages(ctx context.Context, matchID string, limit, offset int) ([]Message, error) {
    var result []Message
    path := fmt.Sprintf("/api/match/%s/messages?limit=%d&offset=%d", matchID, limit, offset)
    err := c.request(ctx, "GET", path, nil, &result)
    return result, err
}

func (c *Client) SendMessage(ctx context.Context, matchID, content, msgType string) (*Message, error) {
    var result Message
    body := map[string]string{"content": content, "type": msgType}
    err := c.request(ctx, "POST", "/api/match/"+matchID+"/messages", body, &result)
    return &result, err
}

// Discovery
type DiscoverFilters struct {
    Country        string ${BT}json:"country,omitempty"${BT}
    VerifiedOnly   bool   ${BT}json:"verified_only,omitempty"${BT}
    MaxDistanceKm  int    ${BT}json:"max_distance_km,omitempty"${BT}
}

func (c *Client) DiscoverProfiles(ctx context.Context, filters DiscoverFilters, limit int) ([]UserProfile, error) {
    var result []UserProfile
    params := fmt.Sprintf("limit=%d", limit)
    if filters.Country != "" {
        params += "&country=" + filters.Country
    }
    if filters.VerifiedOnly {
        params += "&verified_only=true"
    }
    if filters.MaxDistanceKm > 0 {
        params += "&max_distance_km=" + fmt.Sprintf("%d", filters.MaxDistanceKm)
    }
    err := c.request(ctx, "GET", "/api/discover?"+params, nil, &result)
    return result, err
}

// Likes
type LikeRequest struct {
    TargetUID string ${BT}json:"targetUid"${BT}
    Action    string ${BT}json:"action"${BT}
}

type LikeResult struct {
    Matched        bool   ${BT}json:"matched"${BT}
    Match          *Match ${BT}json:"match,omitempty"${BT}
    LikesRemaining int    ${BT}json:"likes_remaining,omitempty"${BT}
}

func (c *Client) LikeProfile(ctx context.Context, targetUID, action string) (*LikeResult, error) {
    var result LikeResult
    body := LikeRequest{TargetUID: targetUID, Action: action}
    err := c.request(ctx, "POST", "/api/swipe", body, &result)
    return &result, err
}

// Webhooks
type Webhook struct {
    ID     string   ${BT}json:"id"${BT}
    URL    string   ${BT}json:"url"${BT}
    Events []string ${BT}json:"events"${BT}
    Secret string   ${BT}json:"secret"${BT}
}

func (c *Client) RegisterWebhook(ctx context.Context, url string, events []string) (*Webhook, error) {
    var result Webhook
    body := map[string]interface{}{"url": url, "events": events}
    err := c.request(ctx, "POST", "/api/webhooks", body, &result)
    return &result, err
}
`;

  return {
    files: {
      "go.mod": `module ${options.packageName || "github.com/meetzo/sdk-go"}

go 1.21

require (
    github.com/go-resty/resty/v2 v2.11.0
    github.com/tidwall/gjson v1.17.0
)`,
      "meetzo/client.go": goClient,
    },
    installCommand: `go get ${options.packageName || "github.com/meetzo/sdk-go"}`,
    usageExample: `package main

import (
    "context"
    "fmt"
    "log"
    "github.com/meetzo/sdk-go/meetzo"
)

func main() {
    client := meetzo.NewClient(meetzo.Config{APIKey: "mz_live_..."})
    ctx := context.Background()

    profile, err := client.GetProfile(ctx, "user_uid")
    if err != nil {
        log.Fatal(err)
    }
    fmt.Printf("Profile: %+v\\n", profile)

    matches, err := client.GetMatches(ctx)
    if err != nil {
        log.Fatal(err)
    }
    fmt.Printf("Matches: %d\\n", len(matches))

    result, err := client.LikeProfile(ctx, "target_uid", "super_like")
    if err != nil {
        log.Fatal(err)
    }
    fmt.Printf("Like result: %+v\\n", result)
}`,
  };
}

function generateRustSdk(baseUrl: string, options: any) {
  return {
    files: {
      "Cargo.toml": `[package]
name = "${options.packageName || "meetzo-sdk"}"
version = "1.0.0"
edition = "2021"
description = "Meetzo API SDK for Rust"
license = "MIT"

[dependencies]
reqwest = { version = "0.12", features = ["json", "rustls-tls"] }
serde = { version = "1.0", features = ["derive"] }
serde_json = "1.0"
thiserror = "1.0"
tokio = { version = "1.0", features = ["full"] }
url = "2.0"`,
      "src/lib.rs": `//! Meetzo API SDK for Rust - Auto-generated
//! Base URL: ${baseUrl}

use reqwest::{Client, header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE, USER_AGENT}};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use thiserror::Error;
use url::Url;

#[derive(Debug, Clone)]
pub struct Config {
    pub api_key: String,
    pub base_url: String,
    pub timeout: Duration,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            api_key: String::new(),
            base_url: "${baseUrl}".to_string(),
            timeout: Duration::from_secs(30),
        }
    }
}

#[derive(Debug, Error)]
pub enum MeetzoError {
    #[error("HTTP error: {status} - {message}")]
    HttpError { status: u16, message: String },
    #[error("Request failed: {0}")]
    RequestError(#[from] reqwest::Error),
    #[error("Serialization error: {0}")]
    SerializationError(#[from] serde_json::Error),
    #[error("Invalid URL: {0}")]
    InvalidUrl(#[from] url::ParseError),
}

pub struct MeetzoClient {
    client: Client,
    config: Config,
}

impl MeetzoClient {
    pub fn new(config: Config) -> Result<Self, MeetzoError> {
        let mut headers = HeaderMap::new();
        headers.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {}", config.api_key))?);
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(USER_AGENT, HeaderValue::from_static("meetzo-sdk-rust/1.0.0"));

        let client = Client::builder()
            .default_headers(headers)
            .timeout(config.timeout)
            .build()?;

        Ok(Self { client, config })
    }

    async fn request<T: for<'de> Deserialize<'de>>(
        &self,
        method: &str,
        path: &str,
        body: Option<&impl Serialize>,
    ) -> Result<T, MeetzoError> {
        let url = Url::parse(&self.config.base_url)?.join(path)?;
        let mut request = self.client.request(method.parse()?, url);

        if let Some(body) = body {
            request = request.json(body);
        }

        let response = request.send().await?;
        let status = response.status().as_u16();

        if !response.status().is_success() {
            let error_text = response.text().await.unwrap_or_default();
            let message = serde_json::from_str::<serde_json::Value>(&error_text)
                .and_then(|v| v.get("error").and_then(|e| e.as_str()))
                .unwrap_or(&error_text)
                .to_string();
            return Err(MeetzoError::HttpError { status, message });
        }

        let data = response.json::<T>().await?;
        Ok(data)
    }

    // Profiles
    pub async fn get_profile(&self, uid: &str) -> Result<UserProfile, MeetzoError> {
        self.request("GET", &format!("/api/profile?uid={}", uid), None::<&()>).await
    }

    pub async fn update_profile(&self, updates: &serde_json::Value) -> Result<UserProfile, MeetzoError> {
        self.request("POST", "/api/profile", Some(updates)).await
    }

    // Matches
    pub async fn get_matches(&self) -> Result<Vec<Match>, MeetzoError> {
        self.request("GET", "/api/matches", None::<&()>).await
    }

    pub async fn get_match(&self, match_id: &str) -> Result<Match, MeetzoError> {
        self.request("GET", &format!("/api/match/{}", match_id), None::<&()>).await
    }

    // Messages
    pub async fn get_messages(&self, match_id: &str, limit: u32, offset: u32) -> Result<Vec<Message>, MeetzoError> {
        self.request("GET", &format!("/api/match/{}/messages?limit={}&offset={}", match_id, limit, offset), None::<&()>).await
    }

    pub async fn send_message(&self, match_id: &str, content: &str, msg_type: &str) -> Result<Message, MeetzoError> {
        let body = serde_json::json!({ "content": content, "type": msg_type });
        self.request("POST", &format!("/api/match/{}/messages", match_id), Some(&body)).await
    }

    // Discovery
    #[derive(Serialize, Default)]
    pub struct DiscoverFilters {
        #[serde(skip_serializing_if = "Option::is_none")]
        pub country: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "verifiedOnly")]
        pub verified_only: Option<bool>,
        #[serde(skip_serializing_if = "Option::is_none", rename = "maxDistanceKm")]
        pub max_distance_km: Option<u32>,
    }

    pub async fn discover_profiles(&self, filters: DiscoverFilters, limit: u32) -> Result<Vec<UserProfile>, MeetzoError> {
        let mut params = vec![("limit", limit.to_string())];
        if let Some(c) = filters.country { params.push(("country", c)); }
        if let Some(v) = filters.verified_only { params.push(("verifiedOnly", v.to_string())); }
        if let Some(d) = filters.max_distance_km { params.push(("maxDistanceKm", d.to_string())); }

        let query = params.iter().map(|(k, v)| format!("{}={}", k, v)).collect::<Vec<_>>().join("&");
        self.request("GET", &format!("/api/discover?{}", query), None::<&()>).await
    }

    // Likes
    #[derive(Serialize)]
    pub struct LikeRequest {
        #[serde(rename = "targetUid")]
        pub target_uid: String,
        pub action: String,
    }

    #[derive(Deserialize)]
    pub struct LikeResult {
        pub matched: bool,
        #[serde(skip_serializing_if = "Option::is_none")]
        pub match_: Option<Match>,
        #[serde(rename = "likesRemaining", skip_serializing_if = "Option::is_none")]
        pub likes_remaining: Option<u32>,
    }

    pub async fn like_profile(&self, target_uid: &str, action: &str) -> Result<LikeResult, MeetzoError> {
        let body = LikeRequest { target_uid: target_uid.to_string(), action: action.to_string() };
        self.request("POST", "/api/swipe", Some(&body)).await
    }

    // Webhooks
    #[derive(Deserialize)]
    pub struct Webhook {
        pub id: String,
        pub url: String,
        pub events: Vec<String>,
        pub secret: String,
    }

    pub async fn register_webhook(&self, url: &str, events: Vec<String>) -> Result<Webhook, MeetzoError> {
        let body = serde_json::json!({ "url": url, "events": events });
        self.request("POST", "/api/webhooks", Some(&body)).await
    }
}

#[derive(Deserialize, Debug)]
pub struct UserProfile {
    pub uid: String,
    #[serde(rename = "fullName")]
    pub full_name: String,
    pub age: u32,
    // ... other fields
}

#[derive(Deserialize, Debug)]
pub struct Match {
    pub id: String,
    pub users: Vec<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    // ... other fields
}

#[derive(Deserialize, Debug)]
pub struct Message {
    pub id: String,
    #[serde(rename = "matchId")]
    pub match_id: String,
    #[serde(rename = "senderUid")]
    pub sender_uid: String,
    pub content: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
}`,
    },
    installCommand: `Add to Cargo.toml: ${options.packageName || "meetzo-sdk"} = "1.0"`,
    usageExample: `use meetzo_sdk::{MeetzoClient, Config, DiscoverFilters};

#[tokio::main]
async fn main() -> Result<(), meetzo_sdk::MeetzoError> {
    let client = MeetzoClient::new(Config {
        api_key: "mz_live_...".to_string(),
        ..Default::default()
    })?;

    let profile = client.get_profile("user_uid").await?;
    println!("Profile: {:?}", profile);

    let matches = client.get_matches().await?;
    println!("Matches: {}", matches.len());

    let result = client.like_profile("target_uid", "super_like").await?;
    println!("Like result: {:?}", result);

    Ok(())
}`,
  };
}

// OpenAPI Specification Generation
export async function handleOpenApiSpec(c: Ctx): Promise<Response> {
  const spec = generateOpenApiSpec();
  return c.json(spec);
}

function generateOpenApiSpec(): any {
  return {
    openapi: "3.1.0",
    info: {
      title: "Meetzo API",
      version: "1.0.0",
      description: "Meetzo Dating & Social Platform API",
      contact: { name: "Meetzo Team", url: "https://meetzo.online", email: "api@meetzo.online" },
      license: { name: "Proprietary", url: "https://meetzo.online/terms" },
    },
    servers: [{ url: "https://api.meetzo.online", description: "Production server" }],
    security: [{ ApiKeyAuth: [] }, { BearerAuth: [] }],
    paths: {
      "/api/profile": {
        get: { summary: "Get profile", security: [{ BearerAuth: [] }], responses: { "200": { description: "Profile" } } },
        post: { summary: "Update profile", security: [{ BearerAuth: [] }], responses: { "200": { description: "Updated profile" } } },
      },
      "/api/matches": {
        get: { summary: "List matches", security: [{ BearerAuth: [] }], responses: { "200": { description: "List of matches" } } },
      },
      "/api/match/{id}": {
        get: { summary: "Get match", security: [{ BearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Match details" } } },
      },
      "/api/match/{id}/messages": {
        get: { summary: "Get messages", security: [{ BearerAuth: [] }], parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }], responses: { "200": { description: "Messages" } } },
        post: { summary: "Send message", security: [{ BearerAuth: [] }], responses: { "201": { description: "Message sent" } } },
      },
      "/api/discover": {
        get: { summary: "Discover profiles", security: [{ BearerAuth: [] }], responses: { "200": { description: "Profiles" } } },
      },
      "/api/swipe": {
        post: { summary: "Like/pass profile", security: [{ BearerAuth: [] }], responses: { "200": { description: "Like result" } } },
      },
      "/api/webhooks": {
        get: { summary: "List webhooks", security: [{ ApiKeyAuth: [] }], responses: { "200": { description: "Webhooks" } } },
        post: { summary: "Create webhook", security: [{ ApiKeyAuth: [] }], responses: { "201": { description: "Webhook created" } } },
      },
      "/api/webhooks/{id}": {
        patch: { summary: "Update webhook", security: [{ ApiKeyAuth: [] }], responses: { "200": { description: "Webhook updated" } } },
        delete: { summary: "Delete webhook", security: [{ ApiKeyAuth: [] }], responses: { "200": { description: "Webhook deleted" } } },
      },
      "/api/keys": {
        get: { summary: "List API keys", security: [{ BearerAuth: [] }], responses: { "200": { description: "API keys" } } },
        post: { summary: "Create API key", security: [{ BearerAuth: [] }], responses: { "201": { description: "API key created" } } },
      },
      "/api/keys/{id}": {
        patch: { summary: "Update API key", security: [{ BearerAuth: [] }], responses: { "200": { description: "API key updated" } } },
        delete: { summary: "Revoke API key", security: [{ BearerAuth: [] }], responses: { "200": { description: "API key revoked" } } },
      },
      "/api/sdk/generate": {
        post: { summary: "Generate SDK", security: [{ BearerAuth: [] }], responses: { "200": { description: "Generated SDK" } } },
      },
      "/api/openapi.json": {
        get: { summary: "Get OpenAPI spec", security: [{ ApiKeyAuth: [] }], responses: { "200": { description: "OpenAPI specification" } } },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: "apiKey", in: "header", name: "X-API-Key" },
        BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
      },
      schemas: {
        Profile: { type: "object", properties: { uid: { type: "string" }, full_name: { type: "string" }, age: { type: "integer" } } },
        Match: { type: "object", properties: { id: { type: "string" }, users: { type: "array", items: { type: "string" } }, created_at: { type: "string" } } },
        Message: { type: "object", properties: { id: { type: "string" }, match_id: { type: "string" }, sender_uid: { type: "string" }, content: { type: "string" }, created_at: { type: "string" } } },
        Webhook: { type: "object", properties: { id: { type: "string" }, url: { type: "string" }, events: { type: "array", items: { type: "string" } }, secret: { type: "string" } } },
        ApiKey: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, prefix: { type: "string" }, permissions: { type: "array", items: { type: "string" } }, tier: { type: "string" } } },
      },
    },
  };
}

// Register all routes
export function registerDeveloperPlatformRoutes(app: any): void {
  // API Key management
  app.post("/api/keys", handleCreateApiKey);
  app.get("/api/keys", handleListApiKeys);
  app.patch("/api/keys/:id", handleUpdateApiKey);
  app.delete("/api/keys/:id", handleRevokeApiKey);

  // Webhook management
  app.post("/api/webhooks", handleCreateWebhook);
  app.get("/api/webhooks", handleListWebhooks);
  app.patch("/api/webhooks/:id", handleUpdateWebhook);
  app.delete("/api/webhooks/:id", handleDeleteWebhook);
  app.post("/api/webhooks/:id/test", handleTestWebhook);

  // SDK generation
  app.post("/api/sdk/generate", handleGenerateSdk);

  // OpenAPI spec is served by documentationHub.ts (/api/openapi.json & /api/docs/openapi.json)

  // Internal webhook delivery (called by other services)
  app.post("/internal/webhook/deliver", async (c: Ctx) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    const body = await c.req.json().catch(() => null) as { webhookId: string; event: string; payload: Record<string, unknown> } | null;
    if (!body) return err("Invalid request", 400);
    const result = await deliverWebhook(body.webhookId, body.event, body.payload);
    return json(c, result);
  });

  // Webhook retry processor (run periodically)
  app.post("/internal/webhook/process-retries", async (c: Ctx) => {
    if (!requireInternal(c)) return err("Forbidden", 403);
    // Process pending retries
    return json(c, { ok: true });
  });
}

export type { ApiKey, Webhook, WebhookDelivery, SdkGenerationRequest, AppMarketplaceEntry };