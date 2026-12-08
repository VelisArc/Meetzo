// Meetzo Admin Analytics & A/B Testing Module
// Real-time analytics, A/B testing framework, feature flags, experimentation, business intelligence

import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import crypto from "node:crypto";
import { getDB, checkRateLimit, clientIp, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ---------------------------------------------------------------------------
// Admin Authentication Helper
// ---------------------------------------------------------------------------

async function requireAdminAuth(c: Ctx): Promise<{ uid: string; role: string } | null> {
  return requireAdminAccess(c);
}

// ---------------------------------------------------------------------------
// Real-time Analytics Events
// ---------------------------------------------------------------------------

export async function handleTrackEvent(c: Ctx): Promise<Response> {
  // This endpoint can be called without auth for anonymous events
  const auth = user(c);
  const body = await c.req.json().catch(() => null) as {
    eventName?: unknown;
    category?: unknown;
    properties?: unknown;
    userProperties?: unknown;
    sessionId?: unknown;
  } | null;

  if (!body || typeof body !== "object" || Array.isArray(body)) return err("A JSON object is required", 400);
  const { eventName, category, properties = {}, userProperties = {}, sessionId } = body;

  if (typeof eventName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,99}$/.test(eventName)) {
    return err("eventName must be 1–100 safe characters", 400);
  }

  const validCategories = new Set(['user', 'engagement', 'matching', 'chat', 'call', 'billing', 'retention', 'acquisition', 'safety', 'moderation', 'performance', 'feature', 'experiment', 'system']);
  if (typeof category !== "string" || !validCategories.has(category)) return err("Invalid category", 400);

  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object" && !Array.isArray(value);
  if (!isRecord(properties) || !isRecord(userProperties)) {
    return err("properties and userProperties must be JSON objects", 400);
  }
  const propertiesJson = JSON.stringify(properties);
  const userPropertiesJson = JSON.stringify(userProperties);
  if (Buffer.byteLength(propertiesJson, "utf8") + Buffer.byteLength(userPropertiesJson, "utf8") > 8 * 1024) {
    return err("Analytics properties exceed the 8 KB limit", 413);
  }
  if (sessionId !== undefined && (typeof sessionId !== "string" || sessionId.length > 128)) {
    return err("sessionId must be at most 128 characters", 400);
  }

  const db = getDB();
  const identity = auth?.uid ? `user:${auth.uid}` : `ip:${clientIp(c)}`;
  const rate = await checkRateLimit(db, `analytics:event:${identity}`, auth?.uid ? 6000 : 1200, 60 * 60_000);
  if (!rate.allowed) return err("Analytics event rate limit exceeded", 429);

  const headerValue = (name: string, maxLength = 128): string | null => {
    const value = c.req.header(name)?.trim();
    return value ? value.slice(0, maxLength) : null;
  };
  const requestedPlatform = headerValue("x-platform", 16) || "web";
  const platform = new Set(["web", "ios", "android", "api", "telegram", "admin"]).has(requestedPlatform)
    ? requestedPlatform
    : "web";

  const id = crypto.randomUUID();
  const timestamp = nowIso();
  const receivedAt = new Date().toISOString();

  await db.prepare(`
    INSERT INTO analytics_events (id, event_name, category, uid, session_id, properties_json, user_properties_json, platform, app_version, os_version, device_type, country, city, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, timestamp, received_at, processing_time_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, eventName, category, auth?.uid || null, sessionId || null,
    propertiesJson, userPropertiesJson,
    platform,
    headerValue('x-app-version', 64),
    headerValue('x-os-version', 64),
    headerValue('x-device-type', 32),
    headerValue('x-country', 8),
    headerValue('x-city', 128),
    headerValue('referer', 512),
    (c.req.query('utm_source') || '').slice(0, 128) || null,
    (c.req.query('utm_medium') || '').slice(0, 128) || null,
    (c.req.query('utm_campaign') || '').slice(0, 128) || null,
    (c.req.query('utm_content') || '').slice(0, 128) || null,
    (c.req.query('utm_term') || '').slice(0, 128) || null,
    timestamp, receivedAt, Date.now() - new Date(timestamp).getTime()
  ).run();

  return json({ ok: true, eventId: id });
}

export async function handleGetAnalyticsEvents(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const eventName = c.req.query("event_name");
  const category = c.req.query("category");
  const uid = c.req.query("uid");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const rawLimit = c.req.query("limit");
  const rawOffset = c.req.query("offset");
  const parsedLimit = rawLimit === undefined ? 100 : Number(rawLimit);
  const parsedOffset = rawOffset === undefined ? 0 : Number(rawOffset);
  if (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 200) {
    return err("limit must be an integer between 1 and 200", 400);
  }
  if (!Number.isSafeInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 1_000_000) {
    return err("offset must be an integer between 0 and 1000000", 400);
  }
  const limit = parsedLimit;
  const offset = parsedOffset;

  let sql = "SELECT * FROM analytics_events WHERE 1=1";
  const params: unknown[] = [];

  if (eventName) { sql += " AND event_name = ?"; params.push(eventName); }
  if (category) { sql += " AND category = ?"; params.push(category); }
  if (uid) { sql += " AND uid = ?"; params.push(uid); }
  if (startDate) { sql += " AND timestamp >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND timestamp <= ?"; params.push(endDate); }

  sql += " ORDER BY timestamp DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const events = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  const parseObjectJson = (value: unknown): Record<string, unknown> => {
    if (typeof value !== "string") return {};
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {};
    } catch {
      return {};
    }
  };
  return json({ events: (events.results || []).map(e => ({
    ...e,
    properties: parseObjectJson(e.properties_json),
    userProperties: parseObjectJson(e.user_properties_json),
  })) });
}

// ---------------------------------------------------------------------------
// Daily Metrics (Pre-aggregated)
// ---------------------------------------------------------------------------

export async function handleGetDailyMetrics(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const metricKey = c.req.query("metric_key");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const dimension = c.req.query("dimension"); // JSON string

  let sql = "SELECT * FROM daily_metrics WHERE 1=1";
  const params: unknown[] = [];

  if (metricKey) { sql += " AND metric_key = ?"; params.push(metricKey); }
  if (startDate) { sql += " AND date >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND date <= ?"; params.push(endDate); }
  if (dimension) { sql += " AND dimension_json = ?"; params.push(dimension); }

  sql += " ORDER BY date DESC, metric_key";

  const metrics = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ metrics: (metrics.results || []).map(m => ({ ...m, dimension: JSON.parse(m.dimension_json as string) })) });
}

export async function handleGetMetricKeys(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const keys = await getDB().prepare("SELECT DISTINCT metric_key FROM daily_metrics ORDER BY metric_key").all<{ metric_key: string }>();

  return json({ metricKeys: keys.results?.map(k => k.metric_key) || [] });
}

// ---------------------------------------------------------------------------
// Funnel Analysis
// ---------------------------------------------------------------------------

export async function handleGetFunnels(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const funnels = await getDB().prepare("SELECT * FROM funnels WHERE is_active = 1 ORDER BY created_at").all<Record<string, unknown>>();

  return json({ funnels: (funnels.results || []).map(f => ({ ...f, steps: JSON.parse(f.steps_json as string) })) });
}

export async function handleCreateFunnel(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { key: string; name: string; description?: string; steps: Array<{ stepKey: string; eventName: string; filters?: Record<string, unknown>; order: number }> };
  const { key, name, description, steps } = body;

  if (!key || !name || !steps?.length) return err("key, name, and steps required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO funnels (id, key, name, description, steps_json, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(id, key, name, description || '', JSON.stringify(steps), createdAt, createdAt).run();

  return json({ funnel: { id, key, name, description, steps, isActive: true, createdAt } });
}

export async function handleGetFunnelSnapshot(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const funnelId = c.req.param("funnelId");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const dimension = c.req.query("dimension");

  let sql = "SELECT * FROM funnel_daily_snapshots WHERE funnel_id = ?";
  const params = [funnelId];

  if (startDate) { sql += " AND date >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND date <= ?"; params.push(endDate); }
  if (dimension) { sql += " AND dimension_json = ?"; params.push(dimension); }

  sql += " ORDER BY date DESC";

  const snapshots = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ snapshots: (snapshots.results || []).map(s => ({ ...s, stepData: JSON.parse(s.step_data_json as string), dimension: JSON.parse(s.dimension_json as string) })) });
}

// ---------------------------------------------------------------------------
// Cohort Analysis
// ---------------------------------------------------------------------------

export async function handleGetCohorts(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const cohorts = await getDB().prepare("SELECT * FROM cohorts WHERE is_active = 1 ORDER BY created_at").all<Record<string, unknown>>();

  return json({ cohorts: (cohorts.results || []).map(c => ({ ...c, definition: JSON.parse(c.definition_json as string) })) });
}

export async function handleGetCohortRetention(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const cohortId = c.req.param("cohortId");
  const cohortPeriod = c.req.query("cohort_period");
  const dimension = c.req.query("dimension");

  let sql = "SELECT * FROM cohort_retention WHERE cohort_id = ?";
  const params = [cohortId];

  if (cohortPeriod) { sql += " AND cohort_period = ?"; params.push(cohortPeriod); }
  if (dimension) { sql += " AND dimension_json = ?"; params.push(dimension); }

  sql += " ORDER BY cohort_period, period_number";

  const retention = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ retention: (retention.results || []).map(r => ({ ...r, dimension: JSON.parse(r.dimension_json as string) })) });
}

// ---------------------------------------------------------------------------
// A/B Testing
// ---------------------------------------------------------------------------

export async function handleGetExperiments(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const status = c.req.query("status");

  let sql = "SELECT * FROM ab_experiments WHERE 1=1";
  const params: unknown[] = [];

  if (status) { sql += " AND status = ?"; params.push(status); }

  sql += " ORDER BY created_at DESC";

  const experiments = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ experiments: (experiments.results || []).map(e => ({
    ...e,
    targeting: JSON.parse(e.targeting_json as string),
    variants: JSON.parse(e.variants_json as string),
    secondaryMetrics: JSON.parse(e.secondary_metric_keys_json as string)
  })) });
}

export async function handleCreateExperiment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as {
    key: string;
    name: string;
    description?: string;
    hypothesis: string;
    type?: 'client_side' | 'server_side' | 'feature_flag';
    targeting?: Record<string, unknown>;
    variants: Array<{ id: string; name: string; description?: string; config: Record<string, unknown>; weight: number; isControl: boolean }>;
    primaryMetricKey: string;
    secondaryMetricKeys?: string[];
    minimumSampleSize?: number;
    confidenceLevel?: number;
    minimumDetectableEffect?: number;
    maxDurationDays?: number;
  };

  const { key, name, description, hypothesis, type = 'server_side', targeting = {}, variants, primaryMetricKey, secondaryMetricKeys = [], minimumSampleSize = 1000, confidenceLevel = 0.95, minimumDetectableEffect = 0.05, maxDurationDays = 30 } = body;

  if (!key || !name || !hypothesis || !Array.isArray(variants) || variants.length < 2 || !primaryMetricKey) return err("Required experiment fields are missing", 400);
  if (variants.some((variant) => !variant || typeof variant.id !== "string" || !variant.id || typeof variant.name !== "string" || !variant.name
    || !Number.isFinite(variant.weight) || variant.weight < 0 || !variant.config || typeof variant.config !== "object" || Array.isArray(variant.config))) return err("Invalid experiment variant", 400);
  if (new Set(variants.map((variant) => variant.id)).size !== variants.length) return err("Variant IDs must be unique", 400);
  if (variants.filter(v => v.isControl).length !== 1) return err("Exactly one variant must be control", 400);
  if (Math.abs(variants.reduce((sum, v) => sum + v.weight, 0) - 100) > 0.000001) return err("Variant weights must sum to 100", 400);
  if (!Number.isInteger(minimumSampleSize) || minimumSampleSize < 10 || !Number.isFinite(confidenceLevel) || confidenceLevel < 0.8 || confidenceLevel >= 1
    || !Number.isFinite(minimumDetectableEffect) || minimumDetectableEffect <= 0 || minimumDetectableEffect >= 1
    || !Number.isInteger(maxDurationDays) || maxDurationDays < 1 || maxDurationDays > 365) return err("Invalid experiment statistical settings", 400);
  if (!targeting || typeof targeting !== "object" || Array.isArray(targeting)) return err("Invalid experiment targeting", 400);
  if (Object.prototype.hasOwnProperty.call(targeting, "percentage") && (!Number.isFinite(Number(targeting.percentage)) || Number(targeting.percentage) < 0 || Number(targeting.percentage) > 100)) return err("Targeting percentage must be 0-100", 400);
  if (targeting.audience !== undefined && targeting.audience !== "all") return err("Only the all-users audience is supported", 400);
  if (targeting.filters !== undefined && (!targeting.filters || typeof targeting.filters !== "object" || Array.isArray(targeting.filters) || Object.keys(targeting.filters).length > 0)) {
    return err("Experiment targeting filters are not supported yet", 400);
  }

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO ab_experiments (id, key, name, description, hypothesis, status, type, targeting_json, variants_json, primary_metric_key, secondary_metric_keys_json, minimum_sample_size, confidence_level, minimum_detectable_effect, max_duration_days, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, key, name, description || '', hypothesis, type, JSON.stringify(targeting), JSON.stringify(variants), primaryMetricKey, JSON.stringify(secondaryMetricKeys), minimumSampleSize, confidenceLevel, minimumDetectableEffect, maxDurationDays, admin.uid, createdAt, createdAt).run();

  return json({ experiment: { id, key, name, description, hypothesis, status: 'draft', type, targeting, variants, primaryMetricKey, secondaryMetricKeys, minimumSampleSize, confidenceLevel, minimumDetectableEffect, maxDurationDays, createdBy: admin.uid, createdAt } });
}

export async function handleStartExperiment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const experimentId = c.req.param("experimentId");

  const experiment = await getDB().prepare("SELECT * FROM ab_experiments WHERE id = ? AND status = 'draft'").bind(experimentId).first<Record<string, unknown>>();
  if (!experiment) return err("Experiment not found or not in draft", 404);

  const startedAt = nowIso();
  await getDB().prepare("UPDATE ab_experiments SET status = 'running', started_at = ?, updated_at = ? WHERE id = ?").bind(startedAt, startedAt, experimentId).run();

  return json({ ok: true, startedAt });
}

export async function handleAssignExperimentVariant(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const experimentId = c.req.param("experimentId");
  const rate = await checkRateLimit(getDB(), `analytics:experiment:${auth.uid}`, 30, 60_000);
  if (!rate.allowed) return err("Too many experiment assignments. Try again later.", 429);

  const experiment = await getDB().prepare("SELECT * FROM ab_experiments WHERE id = ? AND status = 'running'").bind(experimentId).first<Record<string, unknown>>();
  if (!experiment) return err("Experiment not found or not running", 404);
  const existing = await getDB().prepare("SELECT variant_id FROM experiment_assignments WHERE experiment_id = ? AND uid = ?").bind(experimentId, auth.uid).first<{ variant_id: string }>();
  if (existing) return json({ experimentId, variantId: existing.variant_id, assigned: true, existing: true });

  let variants: Array<{ id: string; name: string; config?: unknown; weight: number; isControl: boolean }>;
  let targeting: Record<string, unknown>;
  try {
    variants = JSON.parse(String(experiment.variants_json));
    targeting = JSON.parse(String(experiment.targeting_json || "{}"));
  } catch {
    return err("Experiment configuration is invalid", 500);
  }
  if (!targeting || typeof targeting !== "object" || Array.isArray(targeting)) return err("Experiment targeting is invalid", 500);
  if (!Array.isArray(variants) || variants.length < 2
    || variants.some((variant) => !variant || typeof variant.id !== "string" || !Number.isFinite(variant.weight) || variant.weight < 0)
    || variants.reduce((sum, variant) => sum + variant.weight, 0) <= 0) return err("Experiment variants are invalid", 500);
  const filters = targeting.filters;
  if (filters && (typeof filters !== "object" || Array.isArray(filters) || Object.keys(filters).length > 0)) return err("This experiment uses targeting filters that are not supported yet", 503);
  if (targeting.audience !== undefined && targeting.audience !== "all") return err("This experiment audience is not supported yet", 503);

  const digest = crypto.createHash("sha256").update(`${experimentId}:${auth.uid}`).digest("hex");
  const stableBucket = Number.parseInt(digest.slice(0, 8), 16) / 0xffffffff * 100;
  const percentage = targeting.percentage === undefined ? 100 : Number(targeting.percentage);
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) return err("Experiment targeting percentage is invalid", 500);
  if (stableBucket >= percentage) return json({ experimentId, assigned: false, reason: "outside_target_percentage" });

  const totalWeight = variants.reduce((sum, variant) => sum + variant.weight, 0);
  let cursor = Number.parseInt(digest.slice(8, 16), 16) / 0xffffffff * totalWeight;
  let selected = variants[variants.length - 1];
  for (const variant of variants) {
    cursor -= variant.weight;
    if (cursor < 0) { selected = variant; break; }
  }
  const assignedAt = nowIso();
  await getDB().prepare(`
    INSERT OR IGNORE INTO experiment_assignments (experiment_id, uid, variant_id, assigned_at, exposure_event_logged)
    VALUES (?, ?, ?, ?, 0)
  `).bind(experimentId, auth.uid, selected.id, assignedAt).run();
  const finalAssignment = await getDB().prepare("SELECT variant_id FROM experiment_assignments WHERE experiment_id = ? AND uid = ?").bind(experimentId, auth.uid).first<{ variant_id: string }>();
  if (!finalAssignment) return err("Experiment assignment could not be saved", 503);

  const finalVariant = variants.find((variant) => variant.id === finalAssignment.variant_id);
  return json({ experimentId, variantId: finalAssignment.variant_id, variant: finalVariant ? { name: finalVariant.name, config: finalVariant.config } : null, assigned: true, existing: false });
}

export async function handleStopExperiment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const experimentId = c.req.param("experimentId");
  const body = await c.req.json().catch(() => ({})) as { conclusion: 'variant_won' | 'control_won' | 'inconclusive' | 'no_decision'; winningVariantId?: string };
  const { conclusion, winningVariantId } = body;

  const experiment = await getDB().prepare("SELECT * FROM ab_experiments WHERE id = ? AND status = 'running'").bind(experimentId).first<Record<string, unknown>>();
  if (!experiment) return err("Experiment not found or not running", 404);
  if (!["variant_won", "control_won", "inconclusive", "no_decision"].includes(conclusion)) return err("Invalid experiment conclusion", 400);
  let variants: Array<{ id: string; isControl: boolean }>;
  try { variants = JSON.parse(String(experiment.variants_json)); } catch { return err("Experiment configuration is invalid", 500); }
  if (conclusion === "control_won" && (!winningVariantId || !variants.some((variant) => variant.id === winningVariantId && variant.isControl))) return err("A valid control variant is required", 400);
  if (conclusion === "variant_won" && (!winningVariantId || !variants.some((variant) => variant.id === winningVariantId && !variant.isControl))) return err("A valid winning variant is required", 400);
  if ((conclusion === "inconclusive" || conclusion === "no_decision") && winningVariantId) return err("No winning variant is allowed for this conclusion", 400);

  const endedAt = nowIso();
  await getDB().prepare("UPDATE ab_experiments SET status = 'completed', ended_at = ?, concluded_at = ?, conclusion = ?, winning_variant_id = ?, updated_at = ? WHERE id = ?").bind(endedAt, endedAt, conclusion, winningVariantId || null, endedAt, experimentId).run();

  return json({ ok: true, endedAt, conclusion, winningVariantId });
}

export async function handleGetExperimentResults(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const experimentId = c.req.param("experimentId");

  const results = await getDB().prepare("SELECT * FROM experiment_results WHERE experiment_id = ?").bind(experimentId).all<Record<string, unknown>>();

  return json({ results: results.results || [] });
}

async function getExperimentMetricValues(metricKey: string, uids: string[], startDate: string, endDate: string): Promise<number[]> {
  const values: number[] = [];
  const uniqueUids = [...new Set(uids)].filter(Boolean);
  for (let offset = 0; offset < uniqueUids.length; offset += 400) {
    const chunk = uniqueUids.slice(offset, offset + 400);
    const uidExpr = "json_extract(CASE WHEN json_valid(dimension_json) THEN dimension_json ELSE '{}' END, '$.uid')";
    const rows = await getDB().prepare(`
      SELECT ${uidExpr} AS uid, SUM(value) AS value
      FROM daily_metrics
      WHERE metric_key = ? AND date >= ? AND date <= ?
        AND ${uidExpr} IN (${chunk.map(() => "?").join(",")})
      GROUP BY ${uidExpr}
    `).bind(metricKey, startDate, endDate, ...chunk).all<{ uid: string; value: number }>();
    for (const row of rows.results || []) {
      const value = Number(row.value);
      if (Number.isFinite(value)) values.push(value);
    }
  }
  return values;
}

export async function handleComputeExperimentResults(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const experimentId = c.req.param("experimentId");

  const experiment = await getDB().prepare("SELECT * FROM ab_experiments WHERE id = ?").bind(experimentId).first<Record<string, unknown>>();
  if (!experiment) return err("Experiment not found", 404);

  let variants: Array<{ id: string; isControl: boolean }>;
  let secondaryMetrics: string[];
  try {
    variants = JSON.parse(experiment.variants_json as string);
    secondaryMetrics = JSON.parse(experiment.secondary_metric_keys_json as string || "[]");
  } catch {
    return err("Experiment configuration is invalid", 500);
  }
  if (!Array.isArray(variants) || variants.length < 2 || variants.some((variant) => !variant || typeof variant.id !== "string")) return err("Experiment variants are invalid", 500);
  const controlVariant = variants.find((v) => v.isControl);
  if (!controlVariant) return err("Experiment has no control variant", 409);
  const primaryMetric = experiment.primary_metric_key as string;
  if (typeof primaryMetric !== "string" || !primaryMetric || !Array.isArray(secondaryMetrics)) return err("Experiment metrics are invalid", 500);

  // Compute results for each variant and metric
  const allMetrics = [primaryMetric, ...secondaryMetrics];
  const computedAt = nowIso();

  for (const variant of variants) {
    for (const metricKey of allMetrics) {
      // Get metric values for users in this variant
      const assignments = await getDB().prepare("SELECT uid FROM experiment_assignments WHERE experiment_id = ? AND variant_id = ?").bind(experimentId, variant.id).all<{ uid: string }>();
      const uids = assignments.results?.map(a => a.uid) || [];

      if (uids.length === 0) continue;

      const values = await getExperimentMetricValues(metricKey, uids, String(experiment.started_at || computedAt), String(experiment.ended_at || computedAt));
      if (values.length === 0) continue;

      const mean = values.reduce((a, b) => a + b, 0) / values.length;
      const variance = values.reduce((sum, v) => sum + Math.pow(v - mean, 2), 0) / Math.max(1, values.length - 1);
      const stdDev = Math.sqrt(variance);
      const sorted = [...values].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const p25 = sorted[Math.floor(sorted.length * 0.25)];
      const p75 = sorted[Math.floor(sorted.length * 0.75)];

      // Compare with control
      let relativeDiff: number | null = null;
      let pValue: number | null = null;
      let isSignificant = 0;

      if (variant.id !== controlVariant.id) {
        // Get control values
        const controlAssignments = await getDB().prepare("SELECT uid FROM experiment_assignments WHERE experiment_id = ? AND variant_id = ?").bind(experimentId, controlVariant.id).all<{ uid: string }>();
        const controlUids = controlAssignments.results?.map(a => a.uid) || [];

        if (controlUids.length > 0) {
          const controlValues = await getExperimentMetricValues(metricKey, controlUids, String(experiment.started_at || computedAt), String(experiment.ended_at || computedAt));
          if (controlValues.length > 0) {
            const controlMean = controlValues.reduce((a, b) => a + b, 0) / controlValues.length;
            relativeDiff = controlMean !== 0 ? (mean - controlMean) / controlMean : null;

            const controlVariance = controlValues.reduce((sum, value) => sum + Math.pow(value - controlMean, 2), 0) / Math.max(1, controlValues.length - 1);
            const standardError = Math.sqrt(variance / values.length + controlVariance / controlValues.length);
            if (values.length >= 30 && controlValues.length >= 30 && standardError > 0) {
              const zScore = Math.abs(mean - controlMean) / standardError;
              pValue = 2 * (1 - normalCDF(zScore));
              const alpha = (1 - Number(experiment.confidence_level || 0.95)) / Math.max(1, allMetrics.length);
              isSignificant = pValue < alpha ? 1 : 0;
            }
          }
        }
      }

      const confidenceIntervalLower = values.length >= 30 ? mean - 1.96 * stdDev / Math.sqrt(values.length) : null;
      const confidenceIntervalUpper = values.length >= 30 ? mean + 1.96 * stdDev / Math.sqrt(values.length) : null;

      await getDB().prepare(`
        INSERT INTO experiment_results (experiment_id, variant_id, metric_key, sample_size, value, mean, std_dev, median, percentile_25, percentile_75, confidence_interval_lower, confidence_interval_upper, p_value, is_statistically_significant, relative_difference, computed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(experiment_id, variant_id, metric_key) DO UPDATE SET
          sample_size = excluded.sample_size,
          value = excluded.value,
          mean = excluded.mean,
          std_dev = excluded.std_dev,
          median = excluded.median,
          percentile_25 = excluded.percentile_25,
          percentile_75 = excluded.percentile_75,
          confidence_interval_lower = excluded.confidence_interval_lower,
          confidence_interval_upper = excluded.confidence_interval_upper,
          p_value = excluded.p_value,
          is_statistically_significant = excluded.is_statistically_significant,
          relative_difference = excluded.relative_difference,
          computed_at = excluded.computed_at
      `).bind(experimentId, variant.id, metricKey, values.length, mean, mean, stdDev, median, p25, p75,
        confidenceIntervalLower, confidenceIntervalUpper,
        pValue, isSignificant, relativeDiff, computedAt).run();
    }
  }

  return json({ ok: true, computedAt });
}

function normalCDF(x: number): number {
  const absolute = Math.abs(x);
  const t = 1 / (1 + 0.2316419 * absolute);
  const density = 0.3989422804014327 * Math.exp(-0.5 * absolute * absolute);
  const tail = density * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const positiveCdf = 1 - tail;
  return x >= 0 ? positiveCdf : 1 - positiveCdf;
}

// ---------------------------------------------------------------------------
// Feature Flags
// ---------------------------------------------------------------------------

export async function handleGetFeatureFlags(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const category = c.req.query("category");
  const includeArchived = c.req.query("include_archived") === "true";

  let sql = "SELECT * FROM admin_feature_flags WHERE is_active = 1";
  const params: unknown[] = [];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (!includeArchived) { sql += " AND is_archived = 0"; }

  sql += " ORDER BY category, key";

  const flags = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ featureFlags: (flags.results || []).map(f => ({
    ...f,
    defaultValue: JSON.parse(f.default_value_json as string),
    targetingRules: JSON.parse(f.targeting_rules_json as string),
    variants: JSON.parse(f.variants_json as string),
    dependencies: JSON.parse(f.dependencies_json as string),
    conflicts: JSON.parse(f.conflicts_json as string)
  })) });
}

export async function handleCreateFeatureFlag(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as {
    key: string;
    name: string;
    description?: string;
    category: string;
    type?: 'boolean' | 'string' | 'number' | 'json' | 'percentage';
    defaultValue: unknown;
    targetingRules?: Record<string, unknown>;
    variants?: Array<{ key: string; value: unknown; weight: number }>;
    dependencies?: string[];
    conflicts?: string[];
  };

  const { key, name, description, category, type = 'boolean', defaultValue, targetingRules = {}, variants = [], dependencies = [], conflicts = [] } = body;

  if (!key || !name || !category) return err("key, name, and category required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO admin_feature_flags (key, name, description, category, type, default_value_json, targeting_rules_json, variants_json, dependencies_json, conflicts_json, is_active, is_archived, owner_uid, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
  `).bind(key, name, description || '', category, type, JSON.stringify(defaultValue), JSON.stringify(targetingRules), JSON.stringify(variants), JSON.stringify(dependencies), JSON.stringify(conflicts), admin.uid, createdAt, createdAt).run();

  return json({ featureFlag: { key, name, description, category, type, defaultValue, targetingRules, variants, dependencies, conflicts, isActive: true, isArchived: false, ownerUid: admin.uid, createdAt } });
}

export async function handleUpdateFeatureFlag(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const flagKey = c.req.param("flagKey");
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

  const updates: string[] = [];
  const params: unknown[] = [];

  const allowedFields = ['name', 'description', 'category', 'type', 'defaultValue', 'targetingRules', 'variants', 'dependencies', 'conflicts', 'isActive', 'isArchived'];

  for (const field of allowedFields) {
    if (body[field] !== undefined) {
      const dbField = field === 'defaultValue' ? 'default_value_json' :
                      field === 'targetingRules' ? 'targeting_rules_json' :
                      field === 'isActive' ? 'is_active' :
                      field === 'isArchived' ? 'is_archived' : field;
      updates.push(`${dbField} = ?`);
      params.push(typeof body[field] === 'object' ? JSON.stringify(body[field]) : body[field]);
    }
  }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(flagKey);

  const result = await getDB().prepare(`UPDATE admin_feature_flags SET ${updates.join(", ")} WHERE key = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Feature flag not found", 404);

  return json({ ok: true });
}

export async function handleEvaluateFeatureFlag(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const flagKey = c.req.param("flagKey");
  const context = await c.req.json().catch(() => ({})) as Record<string, unknown>;

  const flag = await getDB().prepare("SELECT * FROM admin_feature_flags WHERE key = ? AND is_active = 1 AND is_archived = 0").bind(flagKey).first<Record<string, unknown>>();
  if (!flag) return err("Feature flag not found", 404);

  const defaultValue = JSON.parse(flag.default_value_json as string);
  const targetingRules = JSON.parse(flag.targeting_rules_json as string);
  const variants = JSON.parse(flag.variants_json as string);
  const flagType = flag.type as string;

  // Evaluate targeting rules
  let matchedVariant: { key: string; value: unknown } | null = null;
  let ruleMatched = 'default';

  // Check percentage rollout
  if (targetingRules.rollout_percentage) {
    const hash = crypto.createHash('sha256').update(`${flagKey}:${auth.uid}`).digest();
    const bucket = hash.readUInt32BE(0) % 100;
    if (bucket < (targetingRules.rollout_percentage as number)) {
      // In rollout - check variants
      if (variants.length > 0) {
        const variantHash = crypto.createHash('sha256').update(`${flagKey}:${auth.uid}:variant`).digest();
        const variantBucket = variantHash.readUInt32BE(0) % 100;
        let cumulative = 0;
        for (const variant of variants) {
          cumulative += variant.weight;
          if (variantBucket < cumulative) {
            matchedVariant = variant;
            ruleMatched = 'rollout_variant';
            break;
          }
        }
      } else {
        matchedVariant = { key: 'enabled', value: true };
        ruleMatched = 'rollout';
      }
    }
  }

  // Check user segments
  if (!matchedVariant && targetingRules.segments) {
    for (const segmentKey of targetingRules.segments) {
      const membership = await getDB().prepare("SELECT 1 FROM segment_memberships WHERE segment_id = ? AND uid = ? AND (expires_at IS NULL OR expires_at > ?)").bind(segmentKey, auth.uid, nowIso()).first<Record<string, unknown>>();
      if (membership) {
        matchedVariant = { key: 'segment_enabled', value: true };
        ruleMatched = `segment:${segmentKey}`;
        break;
      }
    }
  }

  // Check specific user targeting
  if (!matchedVariant && targetingRules.users) {
    if (targetingRules.users.includes(auth.uid)) {
      matchedVariant = { key: 'user_enabled', value: true };
      ruleMatched = 'user_targeting';
    }
  }

  const finalValue = matchedVariant?.value ?? defaultValue;
  const finalVariantKey = matchedVariant?.key ?? 'default';

  // Log evaluation
  await getDB().prepare(`
    INSERT INTO feature_flag_evaluations (id, flag_key, uid, context_json, variant_key, value_json, rule_matched, evaluated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), flagKey, auth.uid, JSON.stringify(context), finalVariantKey, JSON.stringify(finalValue), ruleMatched, nowIso()).run();

  return json({ flagKey, value: finalValue, variant: finalVariantKey, ruleMatched });
}

// ---------------------------------------------------------------------------
// User Segments
// ---------------------------------------------------------------------------

interface SegmentFilterRule {
  field: string;
  operator: string;
  value: unknown;
}

interface SegmentDefinitionInput {
  logic?: string;
  filters?: SegmentFilterRule[];
}

const SEGMENT_FILTER_SCHEMA = [
  { field: "age", operators: ["gte", "lte", "between", "eq"], value: "25" },
  { field: "city", operators: ["eq", "in"], value: "Mumbai" },
  { field: "gender", operators: ["eq", "in"], value: "woman" },
  { field: "verified", operators: ["eq"], value: "true" },
  { field: "hasPhotos", operators: ["eq"], value: "true" },
  { field: "premiumStatus", operators: ["eq", "in"], value: "active" },
  { field: "planTier", operators: ["eq", "in"], value: "plus" },
  { field: "activeWithinDays", operators: ["within_days"], value: "30" },
];

type CompiledSegmentQuery =
  | { ok: true; sql: string; params: unknown[]; error?: undefined }
  | { ok: false; error: string; sql?: undefined; params?: undefined };

function validateAndCompileSegmentQuery(definition: unknown): CompiledSegmentQuery {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
    return { ok: false, error: "Segment definition object is required" };
  }
  const def = definition as SegmentDefinitionInput;
  const logicRaw = typeof def.logic === "string" ? def.logic.trim().toLowerCase() : "and";
  if (logicRaw !== "and" && logicRaw !== "or") {
    return { ok: false, error: "definition.logic must be 'and' or 'or'" };
  }
  const filters = def.filters;
  if (!Array.isArray(filters) || filters.length === 0 || filters.length > 20) {
    return { ok: false, error: "definition.filters must contain between 1 and 20 rules" };
  }

  const clauses: string[] = [];
  const params: unknown[] = [];

  for (const rule of filters) {
    if (!rule || typeof rule !== "object") {
      return { ok: false, error: "Invalid filter rule" };
    }
    const field = String(rule.field || "");
    const op = String(rule.operator || "");
    const val = rule.value;

    if (field === "age") {
      if (op === "between") {
        if (!Array.isArray(val) || val.length !== 2) return { ok: false, error: "age between requires [min, max]" };
        const min = Number(val[0]);
        const max = Number(val[1]);
        if (!Number.isFinite(min) || !Number.isFinite(max) || min < 18 || max > 120 || min > max) {
          return { ok: false, error: "age between bounds must be 18..120 with min <= max" };
        }
        clauses.push("(age IS NOT NULL AND age BETWEEN ? AND ?)");
        params.push(Math.trunc(min), Math.trunc(max));
      } else if (op === "gte" || op === "lte" || op === "eq") {
        const num = Number(val);
        if (!Number.isFinite(num) || num < 18 || num > 120) {
          return { ok: false, error: "age value must be between 18 and 120" };
        }
        const sqlOp = op === "gte" ? ">=" : op === "lte" ? "<=" : "=";
        clauses.push(`(age IS NOT NULL AND age ${sqlOp} ?)`);
        params.push(Math.trunc(num));
      } else {
        return { ok: false, error: `Unsupported operator '${op}' for age` };
      }
    } else if (field === "city" || field === "gender" || field === "premiumStatus" || field === "planTier") {
      const col =
        field === "city" ? "city"
          : field === "gender" ? "gender"
            : field === "premiumStatus" ? "premium_status"
              : "plan_tier";
      if (op === "eq") {
        const s = typeof val === "string" ? val.trim().toLowerCase() : "";
        if (!s || s.length > 80) return { ok: false, error: `${field} eq value is required` };
        clauses.push(`LOWER(COALESCE(${col}, '')) = ?`);
        params.push(s);
      } else if (op === "in") {
        const arr = (Array.isArray(val) ? val : typeof val === "string" ? val.split(",") : [])
          .map((item) => String(item).trim().toLowerCase())
          .filter((item) => item.length > 0 && item.length <= 80)
          .slice(0, 50);
        if (arr.length === 0) return { ok: false, error: `${field} in requires at least one value` };
        clauses.push(`LOWER(COALESCE(${col}, '')) IN (${arr.map(() => "?").join(",")})`);
        params.push(...arr);
      } else {
        return { ok: false, error: `Unsupported operator '${op}' for ${field}` };
      }
    } else if (field === "verified" && op === "eq") {
      const flag = val === true || val === "true" || val === 1 || val === "1";
      clauses.push(
        flag
          ? "LOWER(COALESCE(verified, '')) IN ('verified', 'true', '1')"
          : "LOWER(COALESCE(verified, '')) NOT IN ('verified', 'true', '1')"
      );
    } else if (field === "hasPhotos" && op === "eq") {
      const flag = val === true || val === "true" || val === 1 || val === "1";
      clauses.push(
        flag
          ? "COALESCE(TRIM(photos), '[]') NOT IN ('', '[]', 'null')"
          : "COALESCE(TRIM(photos), '[]') IN ('', '[]', 'null')"
      );
    } else if (field === "activeWithinDays" && op === "within_days") {
      const days = Number(val);
      if (!Number.isFinite(days) || days < 1 || days > 3650) {
        return { ok: false, error: "activeWithinDays must be between 1 and 3650" };
      }
      clauses.push("datetime(COALESCE(last_active, updated_at, created_at)) >= datetime('now', ?)");
      params.push(`-${Math.trunc(days)} days`);
    } else {
      return { ok: false, error: `Unsupported segment filter: ${field}.${op}` };
    }
  }

  const joiner = logicRaw === "or" ? " OR " : " AND ";
  const sql = `SELECT uid FROM profiles WHERE (${clauses.join(joiner)}) LIMIT 10000`;
  return { ok: true, sql, params };
}

async function recomputeDynamicSegmentMembers(segmentId: string, definition: unknown): Promise<{ memberCount: number }> {
  const compiled = validateAndCompileSegmentQuery(definition);
  if (!compiled.ok || compiled.error !== undefined || !compiled.sql) {
    await getDB()
      .prepare("UPDATE user_segments SET refresh_status = 'error', last_refresh_error_code = ?, last_refresh_attempted_at = ?, updated_at = ? WHERE id = ?")
      .bind("INVALID_DEFINITION", nowIso(), nowIso(), segmentId)
      .run()
      .catch(() => {});
    throw new Error(compiled.error || "Invalid segment definition");
  }

  const db = getDB();
  const startedAt = nowIso();
  await db
    .prepare("UPDATE user_segments SET refresh_status = 'running', last_refresh_attempted_at = ?, refresh_claimed_at = ? WHERE id = ?")
    .bind(startedAt, startedAt, segmentId)
    .run()
    .catch(() => {});

  try {
    const matched = await db.prepare(compiled.sql).bind(...compiled.params).all<{ uid: string }>();
    const uids = (matched.results || []).map((r) => String(r.uid)).filter(Boolean);
    const computedAt = nowIso();
    await db.prepare("DELETE FROM segment_memberships WHERE segment_id = ?").bind(segmentId).run();
    for (const uid of uids) {
      await db
        .prepare("INSERT OR IGNORE INTO segment_memberships (segment_id, uid, added_at) VALUES (?, ?, ?)")
        .bind(segmentId, uid, computedAt)
        .run();
    }
    await db
      .prepare("UPDATE user_segments SET estimated_size = ?, last_computed_at = ?, refresh_status = 'ok', last_refresh_error_code = NULL, updated_at = ? WHERE id = ?")
      .bind(uids.length, computedAt, computedAt, segmentId)
      .run();
    return { memberCount: uids.length };
  } catch (error) {
    const failAt = nowIso();
    await db
      .prepare("UPDATE user_segments SET refresh_status = 'error', last_refresh_error_code = ?, updated_at = ? WHERE id = ?")
      .bind("REFRESH_FAILED", failAt, segmentId)
      .run()
      .catch(() => {});
    throw error;
  }
}

export async function handleGetSegmentSchema(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);
  return json({ filters: SEGMENT_FILTER_SCHEMA });
}

export async function handleGetSegments(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const segments = await getDB().prepare("SELECT * FROM user_segments ORDER BY created_at DESC").all<Record<string, unknown>>();

  return json({
    segments: (segments.results || []).map((s) => {
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(String(s.definition_json || "{}"));
      } catch {
        parsed = null;
      }
      return { ...s, definition: parsed };
    }),
  });
}

export async function handleCreateSegment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { key: string; name: string; description?: string; definition: Record<string, unknown>; isDynamic?: boolean };
  const { key, name, description, definition, isDynamic = true } = body;

  if (typeof key !== "string" || !/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(key) || typeof name !== "string" || !name.trim()
    || !definition || typeof definition !== "object" || Array.isArray(definition)) return err("A valid key, name, and definition object are required", 400);
  if (typeof isDynamic !== "boolean") return err("isDynamic must be a boolean", 400);

  if (isDynamic) {
    const check = validateAndCompileSegmentQuery(definition);
    if (!check.ok || check.error !== undefined) return err(check.error || "Invalid segment definition", 400);
  }

  const existing = await getDB().prepare("SELECT id FROM user_segments WHERE key = ?").bind(key).first<{ id: string }>();
  if (existing) return err("A segment with this key already exists", 409);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO user_segments (id, key, name, description, definition_json, is_dynamic, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, key, name.trim(), description || "", JSON.stringify(definition), isDynamic ? 1 : 0, admin.uid, createdAt, createdAt).run();

  let estimatedSize = 0;
  if (isDynamic) {
    const computed = await recomputeDynamicSegmentMembers(id, definition);
    estimatedSize = computed.memberCount;
  }

  return json({
    segment: { id, key, name: name.trim(), description: description || "", definition, isDynamic, estimatedSize, createdBy: admin.uid, createdAt },
  });
}

export async function handleUpdateSegment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const segmentId = c.req.param("segmentId");
  const segment = await getDB()
    .prepare("SELECT id, key, is_dynamic FROM user_segments WHERE id = ?")
    .bind(segmentId)
    .first<{ id: string; key: string; is_dynamic: number }>();
  if (!segment) return err("Segment not found", 404);

  const body = await c.req.json().catch(() => ({})) as { name?: string; description?: string; definition?: Record<string, unknown> };
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name || !body.definition || typeof body.definition !== "object" || Array.isArray(body.definition)) {
    return err("A valid name and definition object are required", 400);
  }
  const dynamic = Number(segment.is_dynamic) === 1;
  if (dynamic) {
    const check = validateAndCompileSegmentQuery(body.definition);
    if (!check.ok || check.error !== undefined) return err(check.error || "Invalid segment definition", 400);
  }

  await getDB()
    .prepare("UPDATE user_segments SET name = ?, description = ?, definition_json = ?, updated_at = ? WHERE id = ?")
    .bind(name, body.description || "", JSON.stringify(body.definition), nowIso(), segmentId)
    .run();

  let memberCount = 0;
  if (dynamic) {
    const computed = await recomputeDynamicSegmentMembers(segmentId, body.definition);
    memberCount = computed.memberCount;
  }

  return json({ ok: true, memberCount, segment: { id: segment.id, key: segment.key, name, description: body.description || "", definition: body.definition, isDynamic: dynamic } });
}

export async function handleRefreshSegment(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const segmentId = c.req.param("segmentId");
  const segment = await getDB()
    .prepare("SELECT id, is_dynamic, definition_json FROM user_segments WHERE id = ?")
    .bind(segmentId)
    .first<{ id: string; is_dynamic: number; definition_json: string }>();
  if (!segment) return err("Segment not found", 404);
  if (Number(segment.is_dynamic) !== 1) return err("Only dynamic segments can be refreshed", 400);

  let parsed: unknown = null;
  try {
    parsed = JSON.parse(segment.definition_json || "{}");
  } catch {
    return err("Stored segment definition is malformed", 400);
  }

  const computed = await recomputeDynamicSegmentMembers(segmentId, parsed);
  return json({ ok: true, memberCount: computed.memberCount });
}

export async function handleSetStaticSegmentMembers(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);
  const segmentId = c.req.param("segmentId");
  const body = await c.req.json().catch(() => ({})) as { uids?: string[]; replace?: boolean };
  const uids = body.uids;
  if (!Array.isArray(uids) || uids.length > 500 || uids.some((uid) => typeof uid !== "string" || !uid.trim()) || typeof body.replace !== "undefined" && typeof body.replace !== "boolean") {
    return err("uids must be an array of up to 500 account IDs", 400);
  }
  const segment = await getDB().prepare("SELECT id FROM user_segments WHERE id = ? AND is_dynamic = 0").bind(segmentId).first<{ id: string }>();
  if (!segment) return err("Static segment not found", 404);
  const uniqueUids = [...new Set(uids)];
  if (uniqueUids.length !== uids.length) return err("uids must not contain duplicates", 400);
  if (uniqueUids.length > 0) {
    const found = await getDB().prepare(`SELECT uid FROM profiles WHERE uid IN (${uniqueUids.map(() => "?").join(",")})`).bind(...uniqueUids).all<{ uid: string }>();
    if ((found.results || []).length !== uniqueUids.length) return err("One or more accounts were not found", 404);
  }
  if (body.replace) await getDB().prepare("DELETE FROM segment_memberships WHERE segment_id = ?").bind(segmentId).run();
  const addedAt = nowIso();
  for (const uid of uniqueUids) {
    await getDB().prepare("INSERT OR IGNORE INTO segment_memberships (segment_id, uid, added_at) VALUES (?, ?, ?)").bind(segmentId, uid, addedAt).run();
  }
  const count = await getDB().prepare("SELECT COUNT(*) AS total FROM segment_memberships WHERE segment_id = ?").bind(segmentId).first<{ total: number }>();
  const computedAt = nowIso();
  await getDB().prepare("UPDATE user_segments SET estimated_size = ?, last_computed_at = ?, updated_at = ? WHERE id = ?").bind(count?.total ?? 0, computedAt, computedAt, segmentId).run();
  return json({ ok: true, memberCount: count?.total ?? 0, updatedBy: admin.uid });
}

export async function handleGetSegmentMembers(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const segmentId = c.req.param("segmentId");
  const limit = parseInt(c.req.query("limit") || "100");
  const offset = parseInt(c.req.query("offset") || "0");

  const members = await getDB().prepare(`
    SELECT sm.uid, sm.added_at, sm.expires_at, p.full_name, p.email, p.premium_status, p.created_at as user_created_at
    FROM segment_memberships sm
    JOIN profiles p ON p.uid = sm.uid
    WHERE sm.segment_id = ?
    ORDER BY sm.added_at DESC
    LIMIT ? OFFSET ?
  `).bind(segmentId, limit, offset).all<Record<string, unknown>>();

  return json({ members: members.results || [] });
}

// ---------------------------------------------------------------------------
// Revenue Metrics
// ---------------------------------------------------------------------------

export async function handleGetRevenueMetrics(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const metricType = c.req.query("metric_type");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const dimension = c.req.query("dimension");

  let sql = "SELECT * FROM revenue_metrics WHERE 1=1";
  const params: unknown[] = [];

  if (metricType) { sql += " AND metric_type = ?"; params.push(metricType); }
  if (startDate) { sql += " AND date >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND date <= ?"; params.push(endDate); }
  if (dimension) { sql += " AND dimension_json = ?"; params.push(dimension); }

  sql += " ORDER BY date DESC, metric_type";

  const metrics = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ metrics: (metrics.results || []).map(m => ({ ...m, dimension: JSON.parse(m.dimension_json as string) })) });
}

// ---------------------------------------------------------------------------
// User Lifecycle
// ---------------------------------------------------------------------------

export async function handleGetUserLifecycle(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const uid = c.req.query("uid");
  const eventType = c.req.query("event_type");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const limit = parseInt(c.req.query("limit") || "100");

  let sql = "SELECT * FROM user_lifecycle_events WHERE 1=1";
  const params: unknown[] = [];

  if (uid) { sql += " AND uid = ?"; params.push(uid); }
  if (eventType) { sql += " AND event_type = ?"; params.push(eventType); }
  if (startDate) { sql += " AND occurred_at >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND occurred_at <= ?"; params.push(endDate); }

  sql += " ORDER BY occurred_at DESC LIMIT ?";
  params.push(limit);

  const events = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ events: (events.results || []).map(e => ({ ...e, metadata: JSON.parse(e.metadata_json as string) })) });
}

// ---------------------------------------------------------------------------
// Admin Dashboard
// ---------------------------------------------------------------------------

export async function handleGetDashboardWidgets(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const widgets = await getDB().prepare("SELECT * FROM admin_dashboard_widgets WHERE is_active = 1 ORDER BY category, created_at").all<Record<string, unknown>>();

  return json({ widgets: (widgets.results || []).map(w => ({ ...w, config: JSON.parse(w.config_json as string), requiredPermissions: JSON.parse(w.required_permissions_json as string) })) });
}

export async function handleGetDashboardLayout(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const layout = await getDB().prepare("SELECT layout_json FROM admin_dashboard_layouts WHERE uid = ?").bind(admin.uid).first<{ layout_json: string }>();

  return json({ layout: layout ? JSON.parse(layout.layout_json) : [] });
}

export async function handleSaveDashboardLayout(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { layout: Array<{ widgetId: string; x: number; y: number; w: number; h: number; configOverrides?: Record<string, unknown> }> };
  const { layout } = body;

  if (!Array.isArray(layout)) return err("layout must be array", 400);

  await getDB().prepare(`
    INSERT INTO admin_dashboard_layouts (uid, layout_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET layout_json = excluded.layout_json, updated_at = excluded.updated_at
  `).bind(admin.uid, JSON.stringify(layout), nowIso()).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Alert Rules
// ---------------------------------------------------------------------------

export async function handleGetAlertRules(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const rules = await getDB().prepare("SELECT * FROM alert_rules WHERE is_active = 1 ORDER BY severity, created_at").all<Record<string, unknown>>();

  return json({ alertRules: (rules.results || []).map(r => ({ ...r, condition: JSON.parse(r.condition_json as string), notificationChannels: JSON.parse(r.notification_channels_json as string) })) });
}

export async function handleCreateAlertRule(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { key: string; name: string; description?: string; metricKey: string; condition: Record<string, unknown>; severity?: 'info' | 'warning' | 'critical' | 'emergency'; notificationChannels?: string[]; notificationTemplate?: string; cooldownMinutes?: number };
  const { key, name, description, metricKey, condition, severity = 'warning', notificationChannels = [], notificationTemplate, cooldownMinutes = 60 } = body;

  if (!key || !name || !metricKey || !condition) return err("key, name, metricKey, and condition required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO alert_rules (id, key, name, description, metric_key, condition_json, severity, notification_channels_json, notification_template, cooldown_minutes, is_active, created_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).bind(id, key, name, description || '', metricKey, JSON.stringify(condition), severity, JSON.stringify(notificationChannels), notificationTemplate || '', cooldownMinutes, admin.uid, createdAt, createdAt).run();

  return json({ alertRule: { id, key, name, description, metricKey, condition, severity, notificationChannels, notificationTemplate, cooldownMinutes, isActive: true, createdBy: admin.uid, createdAt } });
}

export async function handleGetAlertInstances(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const ruleId = c.req.query("rule_id");
  const status = c.req.query("status");
  const limit = parseInt(c.req.query("limit") || "50");

  let sql = "SELECT * FROM alert_instances WHERE 1=1";
  const params: unknown[] = [];

  if (ruleId) { sql += " AND rule_id = ?"; params.push(ruleId); }
  if (status) { sql += " AND status = ?"; params.push(status); }

  sql += " ORDER BY started_at DESC LIMIT ?";
  params.push(limit);

  const instances = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ alertInstances: (instances.results || []).map(i => ({ ...i, dimension: JSON.parse(i.dimension_json as string), notificationsSent: JSON.parse(i.notification_sent_json as string) })) });
}

export async function handleAcknowledgeAlert(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const alertId = c.req.param("alertId");

  const alert = await getDB().prepare("SELECT * FROM alert_instances WHERE id = ? AND status = 'firing'").bind(alertId).first<Record<string, unknown>>();
  if (!alert) return err("Alert not found or not firing", 404);

  const acknowledgedAt = nowIso();
  await getDB().prepare("UPDATE alert_instances SET status = 'acknowledged', acknowledged_at = ?, acknowledged_by = ? WHERE id = ?").bind(acknowledgedAt, admin.uid, alertId).run();

  return json({ ok: true, acknowledgedAt });
}

export async function handleResolveAlert(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const alertId = c.req.param("alertId");

  const alert = await getDB().prepare("SELECT * FROM alert_instances WHERE id = ? AND status IN ('firing', 'acknowledged')").bind(alertId).first<Record<string, unknown>>();
  if (!alert) return err("Alert not found or already resolved", 404);

  const resolvedAt = nowIso();
  await getDB().prepare("UPDATE alert_instances SET status = 'resolved', resolved_at = ?, resolved_by = ? WHERE id = ?").bind(resolvedAt, admin.uid, alertId).run();

  return json({ ok: true, resolvedAt });
}

// ---------------------------------------------------------------------------
// Data Quality
// ---------------------------------------------------------------------------

export async function handleGetDataQualityChecks(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const checks = await getDB().prepare("SELECT * FROM data_quality_checks WHERE is_active = 1 ORDER BY severity, created_at").all<Record<string, unknown>>();

  return json({ dataQualityChecks: checks.results || [] });
}

export async function handleRunDataQualityCheck(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const checkId = c.req.param("checkId");

  const check = await getDB().prepare("SELECT * FROM data_quality_checks WHERE id = ? AND is_active = 1").bind(checkId).first<Record<string, unknown>>();
  if (!check) return err("Data quality check not found", 404);

  const startTime = Date.now();
  const runAt = nowIso();

  try {
    // Execute the check SQL
    const violations = await getDB().prepare(check.condition_sql as string).all<Record<string, unknown>>();
    const violationCount = violations.results?.length || 0;
    const sampleSize = 1000; // Would need to compute actual sample size
    const violationRate = sampleSize > 0 ? violationCount / sampleSize : 0;

    const status = violationRate <= (check.threshold as number) ? 'passed' : 'failed';
    const durationMs = Date.now() - startTime;

    await getDB().prepare(`
      INSERT INTO data_quality_results (id, check_id, status, violation_count, violation_rate, sample_size, details_json, run_at, duration_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), checkId, status, violationCount, violationRate, sampleSize, JSON.stringify({ violations: violations.results?.slice(0, 10) }), runAt, durationMs).run();

    await getDB().prepare("UPDATE data_quality_checks SET last_run_at = ?, last_status = ?, last_violation_count = ?, last_violation_rate = ? WHERE id = ?").bind(runAt, status, violationCount, violationRate, checkId).run();

    return json({ result: { status, violationCount, violationRate, sampleSize, durationMs, runAt } });
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : String(error);

    await getDB().prepare(`
      INSERT INTO data_quality_results (id, check_id, status, violation_count, violation_rate, sample_size, details_json, run_at, duration_ms)
      VALUES (?, ?, 'error', 0, 0, 0, ?, ?, ?)
    `).bind(crypto.randomUUID(), checkId, JSON.stringify({ error: errorMessage }), runAt, durationMs).run();

    await getDB().prepare("UPDATE data_quality_checks SET last_run_at = ?, last_status = 'error' WHERE id = ?").bind(runAt, checkId).run();

    return err(`Check failed: ${errorMessage}`, 500);
  }
}

// ---------------------------------------------------------------------------
// Media Inventory
// ---------------------------------------------------------------------------

export async function handleGetMediaInventory(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const db = getDB();
  const [profilePhotoRows, storyStats, videoStats] = await Promise.all([
    db.prepare("SELECT photos FROM profiles").all<{ photos: string | null }>().catch(() => ({ results: [] })),
    db.prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN media_type = 'image' THEN 1 ELSE 0 END) AS images,
         SUM(CASE WHEN media_type = 'video' THEN 1 ELSE 0 END) AS videos,
         SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
         SUM(CASE WHEN status = 'expired' THEN 1 ELSE 0 END) AS expired,
         SUM(CASE WHEN status = 'hidden' THEN 1 ELSE 0 END) AS hidden
       FROM stories`
    ).first<Record<string, number>>().catch(() => null),
    db.prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN status = 'processing' THEN 1 ELSE 0 END) AS processing,
         SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
         SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected
       FROM video_profiles`
    ).first<Record<string, number>>().catch(() => null),
  ]);

  const rows = profilePhotoRows.results || [];
  let withPhotos = 0;
  let photoReferences = 0;
  let malformedPhotoRecords = 0;
  for (const row of rows) {
    if (!row.photos) continue;
    try {
      const parsed = JSON.parse(row.photos) as unknown;
      if (Array.isArray(parsed)) {
        const validUrls = parsed.filter((u) => typeof u === "string" && u.trim().length > 0);
        if (validUrls.length > 0) withPhotos += 1;
        photoReferences += validUrls.length;
      } else {
        malformedPhotoRecords += 1;
      }
    } catch {
      malformedPhotoRecords += 1;
    }
  }

  return json({
    generatedAt: nowIso(),
    profiles: {
      total: rows.length,
      withPhotos,
      photoReferences,
      malformedPhotoRecords,
    },
    stories: {
      total: Number(storyStats?.total ?? 0),
      images: Number(storyStats?.images ?? 0),
      videos: Number(storyStats?.videos ?? 0),
      active: Number(storyStats?.active ?? 0),
      expired: Number(storyStats?.expired ?? 0),
      hidden: Number(storyStats?.hidden ?? 0),
    },
    videoProfiles: {
      total: Number(videoStats?.total ?? 0),
      pending: Number(videoStats?.pending ?? 0),
      processing: Number(videoStats?.processing ?? 0),
      approved: Number(videoStats?.approved ?? 0),
      rejected: Number(videoStats?.rejected ?? 0),
    },
  });
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAdminAnalyticsRoutes(app: any): void {
  // Analytics Events
  app.post("/api/admin/analytics/events", bodyLimit({
    maxSize: 16 * 1024,
    onError: (c) => c.json({ error: "Analytics event body is too large" }, 413),
  }), handleTrackEvent);
  app.get("/api/admin/analytics/events", handleGetAnalyticsEvents);

  // Daily Metrics
  app.get("/api/admin/analytics/metrics", handleGetDailyMetrics);
  app.get("/api/admin/analytics/metric-keys", handleGetMetricKeys);

  // Funnels
  app.get("/api/admin/analytics/funnels", handleGetFunnels);
  app.post("/api/admin/analytics/funnels", handleCreateFunnel);
  app.get("/api/admin/analytics/funnels/:funnelId/snapshots", handleGetFunnelSnapshot);

  // Cohorts
  app.get("/api/admin/analytics/cohorts", handleGetCohorts);
  app.get("/api/admin/analytics/cohorts/:cohortId/retention", handleGetCohortRetention);

  // A/B Testing
  app.get("/api/admin/analytics/experiments", handleGetExperiments);
  app.post("/api/admin/analytics/experiments", handleCreateExperiment);
  app.post("/api/admin/analytics/experiments/:experimentId/start", handleStartExperiment);
  app.post("/api/analytics/experiments/:experimentId/assignment", handleAssignExperimentVariant);
  app.post("/api/admin/analytics/experiments/:experimentId/stop", handleStopExperiment);
  app.get("/api/admin/analytics/experiments/:experimentId/results", handleGetExperimentResults);
  app.post("/api/admin/analytics/experiments/:experimentId/compute", handleComputeExperimentResults);

  // Feature Flags
  app.get("/api/admin/analytics/feature-flags", handleGetFeatureFlags);
  app.post("/api/admin/analytics/feature-flags", handleCreateFeatureFlag);
  app.put("/api/admin/analytics/feature-flags/:flagKey", handleUpdateFeatureFlag);
  app.post("/api/admin/analytics/feature-flags/:flagKey/evaluate", handleEvaluateFeatureFlag);

  // Segments
  app.get("/api/admin/analytics/segments", handleGetSegments);
  app.get("/api/admin/analytics/segments/schema", handleGetSegmentSchema);
  app.post("/api/admin/analytics/segments", handleCreateSegment);
  app.put("/api/admin/analytics/segments/:segmentId", handleUpdateSegment);
  app.post("/api/admin/analytics/segments/:segmentId/refresh", handleRefreshSegment);
  app.post("/api/admin/analytics/segments/:segmentId/members", handleSetStaticSegmentMembers);
  app.get("/api/admin/analytics/segments/:segmentId/members", handleGetSegmentMembers);

  // Media Inventory
  app.get("/api/admin/analytics/media-inventory", handleGetMediaInventory);

  // Revenue
  app.get("/api/admin/analytics/revenue", handleGetRevenueMetrics);

  // Lifecycle
  app.get("/api/admin/analytics/lifecycle", handleGetUserLifecycle);

  // Dashboard
  app.get("/api/admin/analytics/dashboard/widgets", handleGetDashboardWidgets);
  app.get("/api/admin/analytics/dashboard/layout", handleGetDashboardLayout);
  app.put("/api/admin/analytics/dashboard/layout", handleSaveDashboardLayout);

  // Alerts
  app.get("/api/admin/analytics/alerts/rules", handleGetAlertRules);
  app.post("/api/admin/analytics/alerts/rules", handleCreateAlertRule);
  app.get("/api/admin/analytics/alerts/instances", handleGetAlertInstances);
  app.post("/api/admin/analytics/alerts/:alertId/acknowledge", handleAcknowledgeAlert);
  app.post("/api/admin/analytics/alerts/:alertId/resolve", handleResolveAlert);

  // Data Quality
  app.get("/api/admin/analytics/data-quality", handleGetDataQualityChecks);
  app.post("/api/admin/analytics/data-quality/:checkId/run", handleRunDataQualityCheck);
}
