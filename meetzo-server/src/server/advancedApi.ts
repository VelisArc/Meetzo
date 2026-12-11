/**
 * Advanced API Routes Module
 * 
 * This module consolidates and extends API functionality for advanced features.
 * It provides enhanced endpoints for ecosystem operations, analytics, and integrations.
 */

import crypto from "node:crypto";
import { Context } from "hono";
import { getDB, err, json, checkRateLimit, requireInternal, clientIp } from "./env.js";
import { nowIso } from "../shared/common.js";
import type { AppVariables } from "./env.js";

// ---------------------------------------------------------------------------
// Types for Advanced API
// ---------------------------------------------------------------------------

export type APIIntegration = {
  id: string;
  name: string;
  type: "webhook" | "api-key" | "oauth" | "graphql";
  endpoint?: string;
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  scopes?: string[];
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
  permissionScope: string[];
};

export type APIUsage = {
  id: string;
  integrationId?: string;
  uid?: string;
  endpoint: string;
  method: string;
  statusCode: number;
  latencyMs: number;
  timestamp: string;
  userAgent?: string;
  ip?: string;
};

export type FeatureFlag = {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  targeting: {
    users?: string[];
    cohorts?: string[];
    devices?: string[];
  };
  startDate?: string;
  endDate?: string;
  percentage?: number;
  conditions?: FeatureCondition[];
  createdAt: string;
  updatedAt: string;
};

export type FeatureCondition = {
  field: string;
  operator: "equals" | "contains" | "greater_than" | "less_than" | "exists";
  value: unknown;
};

export type Experiment = {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  variants: ExperimentVariant[];
  targeting?: {
    users?: string[];
    cohorts?: string[];
  };
  startDate: string;
  endDate?: string;
  metrics: ExperimentMetrics;
  createdAt: string;
  updatedAt: string;
};

export type ExperimentVariant = {
  id: string;
  name: string;
  weight: number;
  config?: Record<string, unknown>;
};

export type ExperimentMetrics = {
  primaryMetric: string;
  secondaryMetrics: string[];
  sampleSize: number;
};

export type IntegrationEndpoint = {
  id: string;
  integrationId: string;
  path: string;
  method: string;
  handler: string;
  rateLimit?: number;
  timeoutMs?: number;
};

// ---------------------------------------------------------------------------
// API Key Management
// ---------------------------------------------------------------------------

export async function generateApiKey(name: string, scopes: string[], uid?: string): Promise<{ apiKey: string; keyId: string }> {
  const db = getDB();
  // CSPRNG only: Math.random() output is predictable from observed keys,
  // which would let an attacker reconstruct adjacent API key material.
  const keyId = `key_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const apiKey = `${keyId}_${crypto.randomBytes(24).toString("hex")}`;
  const hash = crypto.createHash('sha256').update(apiKey).digest('hex');
  
  await db.prepare(`
    INSERT INTO api_keys (id, name, key_hash, scopes, uid, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(keyId, name, hash, JSON.stringify(scopes), uid || null, nowIso()).run();

  return { apiKey, keyId };
}

export async function rotateApiKey(keyId: string): Promise<{ apiKey: string } | null> {
  const db = getDB();
  
  const existing = await db.prepare("SELECT * FROM api_keys WHERE id = ?").bind(keyId).first();
  if (!existing) return null;

  const newKeyId = `key_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const newApiKey = `${newKeyId}_${crypto.randomBytes(24).toString("hex")}`;
  const hash = crypto.createHash('sha256').update(newApiKey).digest('hex');
  
  await db.prepare(`
    UPDATE api_keys 
    SET id = ?, key_hash = ?, rotated_at = ?
    WHERE id = ?
  `).bind(newKeyId, hash, nowIso(), keyId).run();

  return { apiKey: newApiKey };
}

export async function revokeApiKey(keyId: string): Promise<boolean> {
  const db = getDB();
  const result = await db.prepare("DELETE FROM api_keys WHERE id = ?").bind(keyId).run();
  return Number(result.meta?.changes ?? 0) > 0;
}

export async function listApiKeys(uid: string): Promise<APIIntegration[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT id, name, scopes, active, created_at, last_used_at
    FROM api_keys WHERE uid = ?
  `).bind(uid).all<{
    id: string;
    name: string;
    scopes: string;
    active: number;
    created_at: string;
    last_used_at: string | null;
  }>();

  return (rows.results || []).map(row => ({
    id: row.id,
    name: row.name,
    type: "api-key",
    scopes: row.scopes ? JSON.parse(row.scopes) : [],
    active: row.active === 1,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at || undefined,
    permissionScope: row.scopes ? JSON.parse(row.scopes) : []
  }));
}

// ---------------------------------------------------------------------------
// Feature Flags
// ---------------------------------------------------------------------------

export async function getFeatureFlags(keys?: string[]): Promise<FeatureFlag[]> {
  const db = getDB();
  
  if (keys && keys.length > 0) {
    const rows = await db.prepare(`
      SELECT id, name, key, enabled, targeted_users, 
             start_date, end_date,
             percentage, conditions, created_at, updated_at
      FROM feature_flags WHERE key IN (${keys.map(() => '?').join(',')})
    `).bind(...keys).all();
    
    return (rows.results || []).map(row => ({
      id: row.id,
      name: row.name,
      key: row.key,
      enabled: row.enabled === 1,
      targeting: row.targeted_users ? JSON.parse(row.targeted_users) : undefined,
      startDate: row.start_date || undefined,
      endDate: row.end_date || undefined,
      percentage: row.percentage,
      conditions: row.conditions ? JSON.parse(row.conditions) : undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  const rows = await db.prepare(`
    SELECT id, name, key, enabled, targeted_users, 
           start_date, end_date,
           percentage, conditions, created_at, updated_at
    FROM feature_flags WHERE enabled = 1
  `).all();

  return (rows.results || []).map(row => ({
    id: row.id,
    name: row.name,
    key: row.key,
    enabled: row.enabled === 1,
    targeting: row.targeted_users ? JSON.parse(row.targeted_users) : undefined,
    startDate: row.start_date || undefined,
    endDate: row.end_date || undefined,
    percentage: row.percentage,
    conditions: row.conditions ? JSON.parse(row.conditions) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

export async function isFeatureEnabled(key: string, uid?: string): Promise<boolean> {
  const db = getDB();
  
  const flag = await db.prepare(`
    SELECT enabled, percentage, targeted_users, conditions, start_date as startDate, end_date as endDate
    FROM feature_flags WHERE key = ?
  `).bind(key).first<{
    enabled: number;
    percentage: number;
    targeted_users: string | null;
    conditions: string | null;
    startDate: string | null;
    endDate: string | null;
  }>();

  if (!flag || flag.enabled !== 1) return false;

  // Check start/end dates
  const now = nowIso();
  if (flag.startDate && now < flag.startDate) return false;
  if (flag.endDate && now > flag.endDate) return false;

  // Check targeted users
  if (flag.targeted_users && uid) {
    const targets = JSON.parse(flag.targeted_users);
    if (targets.users && !targets.users.includes(uid)) return false;
  }

  // Check percentage rollout
  if (flag.percentage && flag.percentage < 100) {
    if (!uid) return false;
    const hash = crypto.createHash('md5').update(`${uid}:${key}`).digest('hex');
    const bucket = parseInt(hash.substring(0, 8), 16) % 100;
    if (bucket >= flag.percentage) return false;
  }

  return true;
}

// ---------------------------------------------------------------------------
// Experiments
// ---------------------------------------------------------------------------

export async function getExperiment(key: string): Promise<Experiment | null> {
  const db = getDB();
  
  const row = await db.prepare(`
    SELECT id, name, key, enabled, variants, targeting, 
           start_date as startDate, end_date as endDate,
           metrics, created_at as createdAt, updated_at as updatedAt
    FROM experiments WHERE key = ?
  `).bind(key).first<{
    id: string;
    name: string;
    key: string;
    enabled: number;
    variants: string;
    targeting: string | null;
    startDate: string;
    endDate: string | null;
    metrics: string;
    createdAt: string;
    updatedAt: string;
  }>();

  if (!row) return null;

  return {
    id: row.id,
    name: row.name,
    key: row.key,
    enabled: row.enabled === 1,
    variants: row.variants ? JSON.parse(row.variants) : [],
    targeting: row.targeting ? JSON.parse(row.targeting) : undefined,
    startDate: row.startDate,
    endDate: row.endDate || undefined,
    metrics: row.metrics ? JSON.parse(row.metrics) : {},
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  };
}

export async function assignExperimentVariant(userId: string, experimentKey: string): Promise<string | null> {
  const db = getDB();
  
  // Check if user is already assigned
  const existing = await db.prepare(`
    SELECT variant_key FROM experiment_assignments 
    WHERE user_id = ? AND experiment_key = ?
  `).bind(userId, experimentKey).first<{ variant_key: string }>();

  if (existing) return existing.variant_key;

  // Get experiment
  const experiment = await getExperiment(experimentKey);
  if (!experiment?.enabled) return null;

  // Use consistent hashing for variant assignment
  const hash = crypto.createHash('md5').update(`${userId}:${experimentKey}`).digest('hex');
  const bucket = parseInt(hash.substring(0, 8), 16) % 100;

  let cumulative = 0;
  for (const variant of experiment.variants) {
    cumulative += variant.weight;
    if (bucket < cumulative) {
      // Record assignment
      await db.prepare(`
        INSERT INTO experiment_assignments (user_id, experiment_key, variant_key, assigned_at)
        VALUES (?, ?, ?, ?)
      `).bind(userId, experimentKey, variant.id, nowIso()).run();

      return variant.id;
    }
  }

  return null;
}

// ---------------------------------------------------------------------------
// API Usage Tracking
// ---------------------------------------------------------------------------

export async function recordApiUsage(
  endpoint: string,
  method: string,
  statusCode: number,
  latencyMs: number,
  options?: {
    integrationId?: string;
    uid?: string;
    userAgent?: string;
    ip?: string;
  }
): Promise<void> {
  const db = getDB();

  await db.prepare(`
    INSERT INTO api_usage (id, integration_id, uid, endpoint, method, status_code, latency_ms, timestamp, user_agent, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    `usage_${crypto.randomUUID()}`,
    options?.integrationId || null,
    options?.uid || null,
    endpoint,
    method,
    statusCode,
    latencyMs,
    nowIso(),
    options?.userAgent || null,
    options?.ip || null
  ).run();
}

export async function getApiUsageStats(
  endpoint?: string,
  limit: number = 100,
): Promise<APIUsage[]> {
  const db = getDB();
  
  const query = `
    SELECT id, integration_id, uid, endpoint, method, 
           status_code, latency_ms, timestamp, 
           user_agent, ip
    FROM api_usage
    ${endpoint ? 'WHERE endpoint = ?' : ''}
    ORDER BY timestamp DESC
    LIMIT ?
  `;
  
  const rows = await db.prepare(query)
    .bind(...(endpoint ? [endpoint, limit] : [limit]))
    .all();

  return (rows.results || []).map(row => ({
    id: row.id,
    integrationId: row.integration_id || undefined,
    uid: row.uid || undefined,
    endpoint: row.endpoint,
    method: row.method,
    statusCode: row.status_code,
    latencyMs: row.latency_ms,
    timestamp: row.timestamp,
    userAgent: row.user_agent || undefined,
    ip: row.ip || undefined
  }));
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerAdvancedApiRoutes(app: { 
  get: (path: string, handler: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context<{ Variables: AppVariables }>) => Promise<Response>) => void;
}) {
  // Feature flags
  app.get("/api/features", async (c) => {
    const keys = c.req.query("keys")?.split(",").filter(Boolean);
    const flags = await getFeatureFlags(keys);
    return json(flags, 200, c.req.header("origin"));
  });

  app.get("/api/features/:key", async (c) => {
    const key = c.req.param("key");
    const enabled = await isFeatureEnabled(key);
    return json({ key, enabled }, 200, c.req.header("origin"));
  });

  // Experiments
  app.get("/api/experiments/:key", async (c) => {
    const key = c.req.param("key");
    const experiment = await getExperiment(key);
    if (!experiment) return err("Experiment not found", 404, c.req.header("origin"));
    return json(experiment, 200, c.req.header("origin"));
  });

  app.post("/api/experiments/:key/assign", async (c) => {
    const key = c.req.param("key");
    const body = await c.req.json();
    const userId = body.userId;
    
    if (!userId) return err("userId required", 400, c.req.header("origin"));
    
    const variant = await assignExperimentVariant(userId, key);
    if (!variant) return err("Could not assign variant", 400, c.req.header("origin"));
    
    return json({ variant }, 200, c.req.header("origin"));
  });

  // API Keys (requires authentication)
  app.get("/api/integration/keys", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    const requestedUid = c.req.query("uid")?.trim();
    if (requestedUid && requestedUid !== auth.uid) return err("Forbidden", 403, c.req.header("origin"));
    const keys = await listApiKeys(auth.uid);
    return json(keys, 200, c.req.header("origin"));
  });

  app.post("/api/integration/keys", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as { uid?: string; name?: string; scopes?: unknown };
    const { uid, name, scopes } = body;
    if (uid && uid !== auth.uid) return err("Forbidden", 403, c.req.header("origin"));
    
    if (!name || !scopes || !Array.isArray(scopes)) {
      return err("name and scopes (array) required", 400, c.req.header("origin"));
    }

    const result = await generateApiKey(name, scopes, auth.uid);
    return json(result, 201, c.req.header("origin"));
  });

  app.post("/api/integration/keys/:id/rotate", async (c) => {
    const id = c.req.param("id");
    const result = await rotateApiKey(id);
    if (!result) return err("Key not found", 404, c.req.header("origin"));
    return json(result, 200, c.req.header("origin"));
  });

  app.delete("/api/integration/keys/:id", async (c) => {
    const id = c.req.param("id");
    const revoked = await revokeApiKey(id);
    if (!revoked) return err("Key not found", 404, c.req.header("origin"));
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // API Usage
  app.get("/api/usage", async (c) => {
    const endpoint = c.req.query("endpoint");
    const limit = parseInt(c.req.query("limit") || "100");
    const usage = await getApiUsageStats(endpoint, limit);
    return json(usage, 200, c.req.header("origin"));
  });

  // Health check with advanced info
  app.get("/api/health/advanced", async (c) => {
    const db = getDB();
    
    const dbStats = await db.prepare(`
      SELECT 
        (SELECT COUNT(*) FROM profiles) as profiles,
        (SELECT COUNT(*) FROM matches) as matches,
        (SELECT COUNT(*) FROM messages) as messages,
        (SELECT COUNT(*) FROM analytics_events) as events,
        (SELECT COUNT(*) FROM api_usage) as apiCalls
    `).all<{
      profiles: number;
      matches: number;
      messages: number;
      events: number;
      apiCalls: number;
    }>();

    const stats = dbStats.results?.[0] ?? { profiles: 0, matches: 0, messages: 0, events: 0, apiCalls: 0 };

    return json({
      status: "healthy",
      version: process.env.APP_VERSION || "unknown",
      uptime: process.uptime(),
      database: {
        profiles: stats.profiles || 0,
        matches: stats.matches || 0,
        messages: stats.messages || 0,
        events: stats.events || 0,
        apiCalls: stats.apiCalls || 0
      },
      features: {
        apiKeys: true,
        featureFlags: true,
        experiments: true,
        analytics: true
      }
    }, 200, c.req.header("origin"));
  });
}