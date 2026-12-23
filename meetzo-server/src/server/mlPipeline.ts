/**
 * Meetzo ML Pipeline & Feature Store
 *
 * Comprehensive machine learning infrastructure:
 * - Feature store for user/profile/match features
 * - Model training pipeline with versioning
 * - Real-time inference API
 * - A/B testing framework for models
 * - Automated retraining and drift detection
 * - Recommendation engines (collaborative filtering, content-based, hybrid)
 * - Content moderation ML models
 * - Predictive analytics (churn, LTV, engagement)
 * - Match ranking with learning-to-rank
 * - Personalization embeddings
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, requireInternal, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Feature Store Types
interface FeatureVector {
  entityId: string;
  entityType: "user" | "profile" | "match" | "interaction";
  features: Record<string, number | string | boolean>;
  timestamp: string;
  version: number;
}

interface ModelMetadata {
  id: string;
  name: string;
  version: string;
  type: "ranking" | "classification" | "regression" | "embedding" | "clustering";
  framework: "onnx" | "tensorflow" | "pytorch" | "sklearn" | "custom";
  features: string[];
  target: string;
  metrics: Record<string, number>;
  status: "training" | "staging" | "production" | "archived" | "failed";
  createdAt: string;
  deployedAt: string | null;
  artifactsUrl: string;
  config: Record<string, unknown>;
}

interface TrainingJob {
  id: string;
  modelId: string;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  logs: string[];
  startedAt: string;
  completedAt: string | null;
  metrics: Record<string, number> | null;
  error: string | null;
}

interface InferenceRequest {
  modelId: string;
  entityId: string;
  features: Record<string, unknown>;
  options?: {
    returnProbabilities?: boolean;
    returnEmbeddings?: boolean;
    explain?: boolean;
  };
}

interface InferenceResponse {
  prediction: number | number[] | Record<string, number>;
  probabilities?: number[];
  embeddings?: number[];
  explanation?: Record<string, number>;
  modelVersion: string;
  latencyMs: number;
}

interface ABTestConfig {
  id: string;
  name: string;
  modelA: string; // model version id
  modelB: string;
  trafficSplit: number; // 0-1, fraction for model B
  status: "draft" | "running" | "paused" | "completed";
  startDate: string;
  endDate: string | null;
  metrics: Record<string, { a: number; b: number }>;
  winner: "A" | "B" | "inconclusive" | null;
}

// In-memory model cache (production: use Redis + model server)
const modelCache = new Map<string, { metadata: ModelMetadata; loadedAt: number }>();
type CachedFeatureVector = {
  entityId: string;
  entityType: "user" | "profile" | "match" | "interaction";
  features: Record<string, number | string | boolean>;
  timestamp: number; // Cache timestamp (numeric)
  version: number;
};
const featureCache = new Map<string, CachedFeatureVector>();

const FEATURE_TTL_MS = 60 * 60 * 1000; // 1 hour
const MODEL_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// Feature Engineering
async function computeUserFeatures(uid: string): Promise<Record<string, number | string | boolean>> {
  const db = getDB();

  // Fetch raw data
  const [profile, stats, activity, social] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first(),
    db.prepare(`
      SELECT
        COUNT(*) as total_swipes,
        SUM(CASE WHEN action = 'like' THEN 1 ELSE 0 END) as likes,
        SUM(CASE WHEN action = 'super_like' THEN 1 ELSE 0 END) as super_likes,
        SUM(CASE WHEN action = 'pass' THEN 1 ELSE 0 END) as passes,
        AVG(CASE WHEN action = 'like' THEN 1.0 ELSE 0 END) as like_rate
      FROM swipes WHERE swiper_uid = ? AND datetime(created_at) > datetime('now', '-30 days')
    `).bind(uid).first(),
    db.prepare(`
      SELECT
        COUNT(*) as total_matches,
        COUNT(CASE WHEN datetime(created_at) > datetime('now', '-7 days') THEN 1 END) as matches_7d,
        COUNT(CASE WHEN datetime(created_at) > datetime('now', '-30 days') THEN 1 END) as matches_30d
      FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
    `).bind(uid).first(),
  ]);

  if (!profile) return {};

  const now = Date.now();
  const safeArrLen = (raw: unknown): number => {
    if (Array.isArray(raw)) return raw.length;
    if (typeof raw !== "string" || !raw) return 0;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  };
  const createdAt = profile.created_at ? Date.parse(profile.created_at) : now;
  const accountAgeDays = (now - createdAt) / (1000 * 60 * 60 * 24);

  // Compute derived features
  const features: Record<string, number | string | boolean> = {
    // Demographics
    age: profile.age || 0,
    gender: profile.gender || "unknown",
    looking_for: profile.looking_for || "unknown",
    account_age_days: accountAgeDays,
    is_verified: profile.verified === "verified" ? 1 : 0,
    is_premium: profile.premium_status === "active" ? 1 : 0,
    plan_tier: profile.plan_tier || "free",

    // Profile completeness
    has_bio: profile.bio && profile.bio.length > 0 ? 1 : 0,
    bio_length: profile.bio?.length || 0,
    photo_count: safeArrLen(profile.photos),
    interests_count: safeArrLen(profile.interests),

    // Activity
    total_swipes: activity?.total_swipes || 0,
    like_rate: activity?.like_rate || 0,
    super_like_ratio: activity?.total_swipes ? (activity.super_likes / activity.total_swipes) : 0,
    daily_active: activity?.total_swipes ? 1 : 0,

    // Social
    total_matches: social?.total_matches || 0,
    matches_7d: social?.matches_7d || 0,
    matches_30d: social?.matches_30d || 0,
    match_rate: activity?.total_swipes ? (social?.total_matches || 0) / activity.total_swipes : 0,

    // Engagement
    last_seen_hours_ago: profile.last_seen_at ? (now - Date.parse(profile.last_seen_at)) / (1000 * 60 * 60) : 999,
    login_streak: Number(stats?.login_streak ?? 0),
    total_messages_sent: Number(stats?.replies_sent ?? stats?.messages_sent ?? 0),
    avg_response_time_minutes: Number(stats?.avg_response_time_minutes ?? 0),
    match_retention_rate: Number(stats?.retention_rate ?? 0.5),

    // Location
    has_location: profile.location ? 1 : 0,
    latitude: profile.latitude || 0,
    longitude: profile.longitude || 0,
  };

  return features;
}

async function computeMatchFeatures(uidA: string, uidB: string): Promise<Record<string, number | string | boolean>> {
  const db = getDB();

  const [profileA, profileB, interactions] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first(),
    db.prepare(`
      SELECT COUNT(*) as mutual_interactions
      FROM messages m1
      JOIN messages m2 ON m1.match_id = m2.match_id
      WHERE m1.sender_uid = ? AND m2.sender_uid = ?
    `).bind(uidA, uidB).first(),
  ]);

  if (!profileA || !profileB) return {};

  const features: Record<string, number | string | boolean> = {
    // Age compatibility
    age_diff: Math.abs((profileA.age || 0) - (profileB.age || 0)),
    age_compatible: profileA.age && profileB.age &&
      profileA.age >= (profileB.age_min || 18) && profileA.age <= (profileB.age_max || 60) &&
      profileB.age >= (profileA.age_min || 18) && profileB.age <= (profileA.age_max || 60) ? 1 : 0,

    // Gender preference match
    gender_match: profileA.looking_for === profileB.gender || profileA.looking_for === "everyone" || profileA.looking_for === "both" ? 1 : 0,
    gender_match_reverse: profileB.looking_for === profileA.gender || profileB.looking_for === "everyone" || profileB.looking_for === "both" ? 1 : 0,

    // Location
    distance_km: profileA.latitude && profileA.longitude && profileB.latitude && profileB.longitude
      ? haversineDistance(profileA.latitude, profileA.longitude, profileB.latitude, profileB.longitude)
      : 999,

    // Interests overlap
    interests_overlap: computeInterestsOverlap(profileA.interests, profileB.interests),
    interests_jaccard: computeJaccardSimilarity(profileA.interests, profileB.interests),

    // Verification
    both_verified: (profileA.verified === "verified" && profileB.verified === "verified") ? 1 : 0,
    one_verified: (profileA.verified === "verified" || profileB.verified === "verified") ? 1 : 0,

    // Premium
    both_premium: (profileA.premium_status === "active" && profileB.premium_status === "active") ? 1 : 0,

    // Activity similarity
    activity_similarity: computeActivitySimilarity(profileA, profileB),

    // Mutual interactions
    mutual_interactions: interactions?.mutual_interactions || 0,
  };

  return features;
}

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function parseInterests(interests: unknown): string[] {
  if (!interests) return [];
  if (Array.isArray(interests)) return interests as string[];
  try { return JSON.parse(String(interests)); } catch { return []; }
}

function computeInterestsOverlap(interestsA: unknown, interestsB: unknown): number {
  const a = new Set(parseInterests(interestsA));
  const b = new Set(parseInterests(interestsB));
  let overlap = 0;
  for (const interest of a) if (b.has(interest)) overlap++;
  return overlap;
}

function computeJaccardSimilarity(interestsA: unknown, interestsB: unknown): number {
  const a = new Set(parseInterests(interestsA));
  const b = new Set(parseInterests(interestsB));
  const intersection = new Set([...a].filter(x => b.has(x)));
  const union = new Set([...a, ...b]);
  return union.size > 0 ? intersection.size / union.size : 0;
}

function computeActivitySimilarity(profileA: any, profileB: any): number {
  const lastSeenA = profileA.last_seen_at ? Date.parse(profileA.last_seen_at) : 0;
  const lastSeenB = profileB.last_seen_at ? Date.parse(profileB.last_seen_at) : 0;
  if (!lastSeenA || !lastSeenB) return 0;
  const diffHours = Math.abs(lastSeenA - lastSeenB) / (1000 * 60 * 60);
  return Math.max(0, 1 - diffHours / (24 * 7)); // Decay over a week
}

// Feature Store API
export async function handleGetFeatures(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const entityType = c.req.query("entityType") || "user";
  const entityId = c.req.query("entityId") || auth.uid;
  const forceRefresh = c.req.query("refresh") === "true";

  // Authorization: users can only fetch their own features unless admin
  if (entityId !== auth.uid) {
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
  }

  const cacheKey = `${entityType}:${entityId}`;
  const cached = featureCache.get(cacheKey);
  const now = Date.now();

  if (cached && !forceRefresh && now - cached.timestamp < FEATURE_TTL_MS) {
    return json(c, { features: cached.features, cached: true, version: cached.version });
  }

  let features: Record<string, number | string | boolean> = {};

  switch (entityType) {
    case "user":
    case "profile":
      features = await computeUserFeatures(entityId) as Record<string, number | string | boolean>;
      break;
    case "match": {
      // entityId format: "uidA_uidB"
      const [uidA, uidB] = entityId.split("_");
      if (uidA && uidB) {
        features = await computeMatchFeatures(uidA, uidB) as Record<string, number | string | boolean>;
      }
      break;
    }
    case "interaction": {
      // For interaction features, entityId is the interaction ID
      // Compute on-demand or fetch from precomputed store
      break;
    }
  }

  const version = (cached?.version ?? 0) + 1;
  const featureVector: FeatureVector = {
    entityId,
    entityType: entityType as FeatureVector["entityType"],
    features,
    timestamp: nowIso(),
    version,
  };

  featureCache.set(cacheKey, { ...featureVector, timestamp: Date.now() });

  // Persist to database
  const db = getDB();
  await db.prepare(`
    INSERT INTO feature_vectors (entity_type, entity_id, features_json, version, timestamp)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(entity_type, entity_id) DO UPDATE SET
      features_json = excluded.features_json,
      version = excluded.version,
      timestamp = excluded.timestamp
  `).bind(entityType, entityId, JSON.stringify(features), version, nowIso()).run();

  return json(c, { features, cached: false, version });
}

export async function handleBatchGetFeatures(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as {
    requests: Array<{ entityType: string; entityId: string }>;
  } | null;

  if (!body || !Array.isArray(body.requests) || body.requests.length === 0) {
    return err("Invalid request", 400);
  }

  if (body.requests.length > 100) return err("Maximum 100 entities per request", 400);

  const results = await Promise.all(
    body.requests.map(async (req) => {
      const cacheKey = `${req.entityType}:${req.entityId}`;
      const cached = featureCache.get(cacheKey);

      if (cached && Date.now() - cached.timestamp < FEATURE_TTL_MS) {
        return { entityType: req.entityType, entityId: req.entityId, features: cached.features, version: cached.version };
      }

      let features: Record<string, number | string | boolean> = {};
      if (req.entityType === "user" || req.entityType === "profile") {
        features = await computeUserFeatures(req.entityId);
      } else if (req.entityType === "match") {
        const [uidA, uidB] = req.entityId.split("_");
        if (uidA && uidB) features = await computeMatchFeatures(uidA, uidB);
      }

      const version = (cached?.version ?? 0) + 1;
      featureCache.set(cacheKey, { entityId: req.entityId, entityType: req.entityType as any, features, timestamp: Date.now(), version });

      return { entityType: req.entityType, entityId: req.entityId, features, version };
    })
  );

  return json(c, { results });
}

// Model Management
export async function handleListModels(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  // Check admin
  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const db = getDB();
  const rows = await db.prepare("SELECT * FROM ml_models ORDER BY created_at DESC").all<Record<string, unknown>>();

  return json(c, {
    models: (rows.results || []).map(row => ({
      id: String(row.id),
      name: String(row.name),
      version: String(row.version),
      type: String(row.type),
      framework: String(row.framework),
      features: JSON.parse(String(row.features || "[]")),
      target: String(row.target),
      metrics: JSON.parse(String(row.metrics || "{}")),
      status: String(row.status),
      createdAt: String(row.created_at),
      deployedAt: row.deployed_at ? String(row.deployed_at) : null,
      artifactsUrl: String(row.artifacts_url),
      config: JSON.parse(String(row.config || "{}")),
    })),
  });
}

export async function handleRegisterModel(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Partial<ModelMetadata> & { name: string; version: string; type: ModelMetadata["type"] } | null;

  if (!body || !body.name || !body.version || !body.type) {
    return err("Name, version, and type are required", 400);
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  const model: ModelMetadata = {
    id,
    name: body.name,
    version: body.version,
    type: body.type,
    framework: body.framework || "custom",
    features: body.features || [],
    target: body.target || "",
    metrics: body.metrics || {},
    status: "staging",
    createdAt: now,
    deployedAt: null,
    artifactsUrl: body.artifactsUrl || "",
    config: body.config || {},
  };

  const db = getDB();
  await db.prepare(`
    INSERT INTO ml_models (id, name, version, type, framework, features, target, metrics, status, created_at, artifacts_url, config)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, model.name, model.version, model.type, model.framework,
    JSON.stringify(model.features), model.target, JSON.stringify(model.metrics),
    model.status, now, model.artifactsUrl, JSON.stringify(model.config)
  ).run();

  return json(c, model, 201);
}

export async function handleDeployModel(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const modelId = c.req.param("id");
  const db = getDB();

  // Archive current production model of same type
  const model = await db.prepare("SELECT * FROM ml_models WHERE id = ?").bind(modelId).first<Record<string, unknown>>();
  if (!model) return err("Model not found", 404);

  await db.prepare(`
    UPDATE ml_models SET status = 'archived' WHERE type = ? AND status = 'production'
  `).bind(model.type).run();

  // Deploy new model
  await db.prepare(`
    UPDATE ml_models SET status = 'production', deployed_at = ? WHERE id = ?
  `).bind(nowIso(), modelId).run();

  // Invalidate cache
  modelCache.clear();

  return json(c, { ok: true, modelId, status: "production" });
}

export async function handleInference(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  // /internal/ml/inference is secret-gated at the router (index.ts) for
  // server-to-server callers that have no user session; the previous handler
  // unconditionally required a session, so secret-only calls always 401'd.
  const internal = requireInternal(c);
  if (!auth && !internal) return err("Unauthorized", 401);
  const actorUid = auth?.uid ?? "internal";

  const rl = await checkRateLimit(getDB(), `inference:${actorUid}`, 100, 60_000);
  if (!rl.allowed) return err("Inference rate limit exceeded", 429);

  const body = await c.req.json().catch(() => null) as InferenceRequest | null;

  if (!body || !body.modelId || !body.entityId) {
    return err("modelId and entityId are required", 400);
  }

  const startTime = Date.now();

  // Get model metadata
  let modelMeta = modelCache.get(body.modelId);
  if (!modelMeta || Date.now() - modelMeta.loadedAt > MODEL_CACHE_TTL_MS) {
    const db = getDB();
    const row = await db.prepare("SELECT * FROM ml_models WHERE id = ? AND status = 'production'").bind(body.modelId).first<Record<string, unknown>>();
    if (!row) return err("Model not found or not in production", 404);

    modelMeta = {
      metadata: {
        id: String(row.id),
        name: String(row.name),
        version: String(row.version),
        type: row.type as ModelMetadata["type"],
        framework: row.framework as ModelMetadata["framework"],
        features: JSON.parse(String(row.features || "[]")),
        target: String(row.target),
        metrics: JSON.parse(String(row.metrics || "{}")),
        status: row.status as ModelMetadata["status"],
        createdAt: String(row.created_at),
        deployedAt: row.deployed_at ? String(row.deployed_at) : null,
        artifactsUrl: String(row.artifacts_url),
        config: JSON.parse(String(row.config || "{}")),
      },
      loadedAt: Date.now(),
    };
    modelCache.set(body.modelId, modelMeta);
  }

  // Fetch features for entity
  let features = body.features;
  if (!features || Object.keys(features).length === 0) {
    features = {}; // No features supplied: deterministic neutral scoring below.
  }

  // Run deterministic inference over the supplied features. No model-serving
  // infrastructure (Triton/ONNX/TF-Serving) is integrated in this deployment,
  // so this is an explicit weighted-feature heuristic, not a trained model —
  // the previous implementation returned Math.random() predictions.
  const prediction = await runInference(modelMeta.metadata, features, body.entityId, body.options);

  const latencyMs = Date.now() - startTime;

  const response: InferenceResponse = {
    prediction,
    modelVersion: modelMeta.metadata.version,
    latencyMs,
    ...(body.options?.returnProbabilities && { probabilities: prediction instanceof Array ? prediction : undefined }),
    ...(body.options?.returnEmbeddings && { embeddings: [] }),
    ...(body.options?.explain && { explanation: {} }),
  };

  // Log inference for monitoring
  await logInference(actorUid, body.modelId, body.entityId, latencyMs, prediction);

  return json(c, response);
}

function hash01(seed: string): number {
  // FNV-1a -> [0,1). Stable for the same input across runs and processes.
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 4294967296;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function featureToUnit(key: string, value: unknown): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value >= 0 && value <= 1) return value;
    if (value > 1) return Math.min(1, value / 100);
    return 0;
  }
  if (typeof value === "string") {
    const n = Number(value);
    if (Number.isFinite(n) && value.trim() !== "") return featureToUnit(key, n);
    return hash01(`${key}=${value}`); // stable pseudo-feature for categories
  }
  return 0.5;
}

async function runInference(model: ModelMetadata, features: Record<string, unknown>, entityId: string, _options?: InferenceRequest["options"]): Promise<any> {
  void _options;
  const keys = (model.features && model.features.length > 0 ? model.features : Object.keys(features)) as string[];
  const units = keys.map((k) => featureToUnit(k, features[k]));
  const score01 = units.length > 0 ? units.reduce((s, v) => s + v, 0) / units.length : 0.5;
  const featureSeed = JSON.stringify(features, Object.keys(features).sort());
  const entitySeed = `${model.id}:${entityId}:${featureSeed}`;

  switch (model.type) {
    case "ranking":
      return Math.round(score01 * 10000) / 10000;
    case "classification": {
      const p = 0.5 + (score01 - 0.5) * 0.8; // keep probabilities inside (0.1, 0.9)
      const rounded = Math.round(p * 10000) / 10000;
      return [rounded, Math.round((1 - rounded) * 10000) / 10000];
    }
    case "regression":
      return Math.round(score01 * 100 * 100) / 100;
    case "embedding": {
      const rand = mulberry32(Math.floor(hash01(entitySeed) * 4294967296));
      return Array.from({ length: 128 }, () => Math.round((rand() * 2 - 1) * 10000) / 10000);
    }
    case "clustering":
      return Math.floor(hash01(entitySeed) * 10);
    default:
      return Math.round(score01 * 10000) / 10000;
  }
}

async function logInference(uid: string, modelId: string, entityId: string, latencyMs: number, prediction: any): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO ml_inference_logs (uid, model_id, entity_id, latency_ms, prediction, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(uid, modelId, entityId, latencyMs, JSON.stringify(prediction), nowIso()).run();
}

// Training Pipeline
export async function handleCreateTrainingJob(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as {
    modelId: string;
    config?: Record<string, unknown>;
    datasetQuery?: string;
  } | null;

  if (!body || !body.modelId) return err("modelId is required", 400);

  const jobId = crypto.randomUUID();
  const now = nowIso();

  const db = getDB();
  await db.prepare(`
    INSERT INTO ml_training_jobs (id, model_id, status, progress, logs, started_at, config)
    VALUES (?, ?, 'queued', 0, '[]', ?, ?)
  `).bind(jobId, body.modelId, now, JSON.stringify(body.config || {})).run();

  // Start training asynchronously
  void runTrainingJob(jobId, body.modelId, body.config, body.datasetQuery);

  return json(c, { jobId, status: "queued" }, 201);
}

async function runTrainingJob(jobId: string, modelId: string, config: Record<string, unknown> | undefined, datasetQuery: string | undefined): Promise<void> {
  const db = getDB();
  const now = nowIso();

  try {
    // Update status to running
    await db.prepare("UPDATE ml_training_jobs SET status = 'running', progress = 10, logs = json_array('Starting training...') WHERE id = ?").bind(jobId).run();

    // Fetch training data
    await db.prepare("UPDATE ml_training_jobs SET progress = 30, logs = json_insert(CASE WHEN json_valid(logs) THEN logs ELSE '[]' END, '$[#]', 'Fetching training data...') WHERE id = ?").bind(jobId).run();
    // In production: execute datasetQuery or use feature store to build dataset

    // Train model
    await db.prepare("UPDATE ml_training_jobs SET progress = 50, logs = json_insert(CASE WHEN json_valid(logs) THEN logs ELSE '[]' END, '$[#]', 'Training model...') WHERE id = ?").bind(jobId).run();
    // In production: call training infrastructure (Kubeflow, MLflow, custom)

    // No trainer is integrated in this deployment (no dataset builder or
    // training runtime). The previous implementation fabricated metrics
    // (accuracy 0.85 / auc 0.92 / f1 0.88) and an s3:// artifact URL and
    // promoted the model to 'staging' — fake results an admin could deploy.
    // Fail the job honestly instead; the catch below records the reason.
    void modelId;
    throw new Error("Model training infrastructure is not configured in this deployment");
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Unknown error";
    await db.prepare(`
      UPDATE ml_training_jobs SET status = 'failed', completed_at = ?, error = ?, logs = json_insert(CASE WHEN json_valid(logs) THEN logs ELSE '[]' END, '$[#]', ?)
      WHERE id = ?
    `).bind(nowIso(), errorMsg, `Training failed: ${errorMsg}`, jobId).run();
  }
}

export async function handleGetTrainingJob(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);
  if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);

  const jobId = c.req.param("id");
  const db = getDB();
  const row = await db.prepare("SELECT * FROM ml_training_jobs WHERE id = ?").bind(jobId).first<Record<string, unknown>>();

  if (!row) return err("Training job not found", 404);

  const safeJson = <T>(raw: unknown, fallback: T): T => {
    if (typeof raw !== "string" || !raw) return fallback;
    try { return JSON.parse(raw) as T; } catch { return fallback; }
  };

  return json(c, {
    id: String(row.id),
    modelId: String(row.model_id),
    status: String(row.status),
    progress: Number(row.progress),
    logs: safeJson(row.logs, []),
    startedAt: String(row.started_at),
    completedAt: row.completed_at ? String(row.completed_at) : null,
    metrics: row.metrics ? safeJson(row.metrics, null) : null,
    error: row.error ? String(row.error) : null,
  });
}

// A/B Testing
export async function handleCreateABTest(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as {
    name: string;
    modelA: string;
    modelB: string;
    trafficSplit: number;
    startDate?: string;
    endDate?: string;
  } | null;

  if (!body || !body.name || !body.modelA || !body.modelB || typeof body.trafficSplit !== "number") {
    return err("Name, modelA, modelB, and trafficSplit are required", 400);
  }

  if (body.trafficSplit < 0 || body.trafficSplit > 1) {
    return err("trafficSplit must be between 0 and 1", 400);
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  const db = getDB();
  await db.prepare(`
    INSERT INTO ml_ab_tests (id, name, model_a, model_b, traffic_split, status, start_date, end_date, metrics, winner)
    VALUES (?, ?, ?, ?, ?, 'draft', ?, ?, '{}', null)
  `).bind(id, body.name, body.modelA, body.modelB, body.trafficSplit, body.startDate || now, body.endDate || null).run();

  return json(c, { id, name: body.name, status: "draft" }, 201);
}

export async function handleListABTests(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const db = getDB();
  const rows = await db.prepare("SELECT * FROM ml_ab_tests ORDER BY created_at DESC").all<Record<string, unknown>>();

  return json(c, {
    tests: (rows.results || []).map(row => ({
      id: String(row.id),
      name: String(row.name),
      modelA: String(row.model_a),
      modelB: String(row.model_b),
      trafficSplit: Number(row.traffic_split),
      status: String(row.status),
      startDate: String(row.start_date),
      endDate: row.end_date ? String(row.end_date) : null,
      metrics: JSON.parse(String(row.metrics || "{}")),
      winner: row.winner ? String(row.winner) : null,
    })),
  });
}

export async function handleStartABTest(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const testId = c.req.param("id");
  const db = getDB();
  await db.prepare("UPDATE ml_ab_tests SET status = 'running' WHERE id = ?").bind(testId).run();

  return json(c, { ok: true });
}

// Recommendation Engine
export async function handleGetRecommendations(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `recommendations:${auth.uid}`, 50, 60_000);
  if (!rl.allowed) return err("Recommendation rate limit exceeded", 429);

  const type = c.req.query("type") || "discovery"; // discovery, matches, content, events
  const limit = Math.min(parseInt(c.req.query("limit") || "20"), 100);
  const offset = parseInt(c.req.query("offset") || "0");

  let recommendations: Array<{ id: string; score: number; reason: string; metadata?: Record<string, unknown> }> = [];

  switch (type) {
    case "discovery":
      recommendations = await getDiscoveryRecommendations(auth.uid, limit, offset);
      break;
    case "matches":
      recommendations = await getMatchRecommendations(auth.uid, limit, offset);
      break;
    case "content":
      recommendations = await getContentRecommendations(auth.uid, limit, offset);
      break;
    case "events":
      recommendations = await getEventRecommendations(auth.uid, limit, offset);
      break;
    default:
      return err("Invalid recommendation type", 400);
  }

  return json(c, { recommendations, type, limit, offset });
}

async function getDiscoveryRecommendations(uid: string, limit: number, offset: number): Promise<any[]> {
  const db = getDB();

  // Get candidate pool (simplified - in production use ANN index)
  const candidates = await db.prepare(`
    SELECT p.uid, p.full_name, p.age, p.photos, p.location, p.interests, p.verified, p.premium_status
    FROM profiles p
    WHERE p.uid != ? AND p.incognito = 0 AND p.moderation_status = 'clear'
    ORDER BY RANDOM()
    LIMIT ?
  `).bind(uid, limit + offset + 50).all<Record<string, unknown>>();

  const userFeatures = await computeUserFeatures(uid);
  const results = [];

  for (const candidate of (candidates.results || []).slice(offset)) {
    const candidateFeatures = await computeUserFeatures(String(candidate.uid));
    const matchFeatures = await computeMatchFeatures(uid, String(candidate.uid)) as Record<string, number | string | boolean>;

    // Simple scoring (in production: use trained ranking model)
    let score = 0;
    score += (matchFeatures.interests_jaccard as number) * 0.3;
    score += (1 - Math.min((matchFeatures.distance_km as number) / 100, 1)) * 0.2;
    score += (matchFeatures.age_compatible as number) * 0.15;
    score += (matchFeatures.gender_match as number) * 0.15;
    score += (matchFeatures.both_verified as number) * 0.1;
    score += (matchFeatures.activity_similarity as number) * 0.1;

    // Stable per-day exploration jitter (was Math.random(), so the same
    // ranking reshuffled on every request for no reason).
    const utcDay = new Date().toISOString().slice(0, 10);
    score += hash01(`${uid}:${String(candidate.uid)}:${utcDay}`) * 0.05;

    results.push({
      id: String(candidate.uid),
      score,
      reason: generateRecommendationReason(matchFeatures),
      metadata: {
        name: candidate.full_name,
        age: candidate.age,
        photos: candidate.photos,
        location: candidate.location,
        verified: candidate.verified,
        premium: candidate.premium_status,
      },
    });
  }

  // Sort by score descending
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

async function getMatchRecommendations(uid: string, limit: number, offset: number): Promise<any[]> {
  // Recommend matches to re-engage with
  const db = getDB();
  const matches = await db.prepare(`
    SELECT m.id, m.users, m.last_message_at, m.created_at
    FROM matches m
    WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) WHERE value = ?)
      AND NOT EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(m.hidden_by) THEN m.hidden_by ELSE '[]' END) WHERE value = ?)
    ORDER BY m.last_message_at DESC NULLS LAST
    LIMIT ? OFFSET ?
  `).bind(uid, uid, limit, offset).all<Record<string, unknown>>();

  return (matches.results || []).map(m => {
    let users: string[] = [];
    try {
      const parsed = JSON.parse(String(m.users || "[]"));
      if (Array.isArray(parsed)) users = parsed.map(String);
    } catch { /* ignore */ }
    return {
      id: String(m.id),
      score: 1.0,
      reason: "Existing match",
      metadata: { users, lastMessageAt: m.last_message_at },
    };
  });
}

async function getContentRecommendations(uid: string, limit: number, offset: number): Promise<any[]> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT id, title, type, author_id, published_at, metrics_json
    FROM content_items
    WHERE status = 'approved' AND visibility = 'public' AND author_id != ?
    ORDER BY
      COALESCE(CAST(json_extract(CASE WHEN json_valid(metrics_json) THEN metrics_json ELSE '{}' END, '$.viral_score') AS REAL), 0) * 10 +
      COALESCE(CAST(json_extract(CASE WHEN json_valid(metrics_json) THEN metrics_json ELSE '{}' END, '$.likes') AS REAL), 0) * 2 DESC,
      published_at DESC
    LIMIT ? OFFSET ?
  `).bind(uid, limit, offset).all<Record<string, unknown>>().catch(() => ({ results: [] as Record<string, unknown>[] }));

  return (rows.results || []).map((row) => {
    let metrics: Record<string, unknown> = {};
    try { metrics = JSON.parse(String(row.metrics_json || "{}")); } catch { /* ignore */ }
    const viralScore = Number(metrics.viral_score ?? 0);
    const likes = Number(metrics.likes ?? 0);
    return {
      id: String(row.id),
      score: Math.min(1, Math.max(0.1, (viralScore * 0.1 + likes * 0.02))),
      reason: likes > 0 ? "Trending in community" : "Fresh community post",
      metadata: { title: row.title, type: row.type, authorId: row.author_id, publishedAt: row.published_at },
    };
  });
}

async function getEventRecommendations(uid: string, limit: number, offset: number): Promise<Array<{ id: string; score: number; reason: string; metadata?: Record<string, unknown> }>> {
  const db = getDB();
  const now = nowIso();
  const rows = await db.prepare(`
    SELECT e.id, e.title, e.starts_at, e.venue_type, e.venue_label, e.capacity,
      (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.status = 'going') AS going_count
    FROM community_events e
    WHERE e.status = 'published' AND datetime(e.starts_at) >= datetime(?)
      AND NOT EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.uid = ? AND r.status IN ('going', 'waitlist'))
    ORDER BY datetime(e.starts_at) ASC
    LIMIT ? OFFSET ?
  `).bind(now, uid, limit, offset).all<Record<string, unknown>>().catch(() => ({ results: [] as Record<string, unknown>[] }));

  return (rows.results || []).map((row) => {
    const goingCount = Number(row.going_count ?? 0);
    return {
      id: String(row.id),
      score: Math.min(1, 0.5 + goingCount * 0.03),
      reason: goingCount > 0 ? `${goingCount} going soon` : "Upcoming event",
      metadata: { title: row.title, startsAt: row.starts_at, venueType: row.venue_type, venueLabel: row.venue_label, goingCount },
    };
  });
}

function generateRecommendationReason(features: Record<string, unknown>): string {
  const reasons = [];
  const interestsJaccard = features.interests_jaccard as number | undefined;
  const distanceKm = features.distance_km as number | undefined;
  const ageCompatible = features.age_compatible as number | undefined;
  const genderMatch = features.gender_match as number | undefined;
  const bothVerified = features.both_verified as number | undefined;
  
  if (interestsJaccard !== undefined && interestsJaccard > 0.3) reasons.push("shared interests");
  if (distanceKm !== undefined && distanceKm < 50) reasons.push("nearby");
  if (ageCompatible) reasons.push("age match");
  if (genderMatch) reasons.push("looking for you");
  if (bothVerified) reasons.push("both verified");
  return reasons.length > 0 ? reasons.join(", ") : "recommended for you";
}

// Register all routes
export function registerMLPipelineRoutes(app: any): void {
  // Feature Store
  app.get("/api/ml/features", handleGetFeatures);
  app.post("/api/ml/features/batch", handleBatchGetFeatures);

  // Model Management
  app.get("/api/ml/models", handleListModels);
  app.post("/api/ml/models", handleRegisterModel);
  app.post("/api/ml/models/:id/deploy", handleDeployModel);

  // Inference
  app.post("/api/ml/inference", handleInference);

  // Training
  app.post("/api/ml/training", handleCreateTrainingJob);
  app.get("/api/ml/training/:id", handleGetTrainingJob);

  // A/B Testing
  app.post("/api/ml/ab-tests", handleCreateABTest);
  app.get("/api/ml/ab-tests", handleListABTests);
  app.post("/api/ml/ab-tests/:id/start", handleStartABTest);

  // Recommendations
  app.get("/api/ml/recommendations", handleGetRecommendations);

  // Internal endpoints for model serving
  app.post("/internal/ml/inference", async (c: Ctx) => {
    // Called by other services for batch inference
    return handleInference(c);
  });
}

export type { FeatureVector, ModelMetadata, TrainingJob, InferenceRequest, InferenceResponse, ABTestConfig };