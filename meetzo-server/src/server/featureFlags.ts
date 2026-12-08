/**
 * Feature Flags & Experimentation Platform
 * 
 * Enterprise-grade feature flag system with:
 * - Progressive rollouts
 * - Targeting rules
 * - A/B testing integration
 * - Real-time evaluation
 * - Analytics integration
 * - Audit logging
 */

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

type AppContext = Context<{ Variables: AppVariables }>;

export interface FeatureFlag {
  id: string;
  key: string;
  name: string;
  description: string;
  category: "release" | "experiment" | "operational" | "permission" | "kill_switch";
  type: "boolean" | "string" | "number" | "json";
  defaultValue: unknown;
  variants: FeatureFlagVariant[];
  targetingRules: TargetingRule[];
  dependencies: string[]; // Other flag keys that must be enabled
  conflicts: string[]; // Other flag keys that cannot be enabled together
  rolloutPercentage: number; // 0-100
  isActive: boolean;
  isArchived: boolean;
  ownerId: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

export interface FeatureFlagVariant {
  id: string;
  key: string;
  name: string;
  value: unknown;
  weight: number; // Percentage of traffic for this variant
  payload?: Record<string, unknown>;
}

export interface TargetingRule {
  id: string;
  name: string;
  conditions: TargetingCondition[];
  variants: Record<string, number>; // variantKey -> weight
  priority: number;
  isEnabled: boolean;
}

export interface TargetingCondition {
  attribute: string; // user attribute: "country", "plan", "age", "custom.property"
  operator: "equals" | "not_equals" | "contains" | "not_contains" | "gt" | "gte" | "lt" | "lte" | "in" | "not_in" | "exists" | "not_exists" | "regex";
  value: unknown;
  negate?: boolean;
}

export interface FlagEvaluation {
  flagKey: string;
  userId: string;
  value: unknown;
  variantKey: string;
  reason: "default" | "targeting_rule" | "rollout" | "override" | "disabled";
  ruleMatched?: string;
  evaluatedAt: string;
}

export interface FlagOverride {
  id: string;
  flagKey: string;
  userId: string;
  variantKey: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  expiresAt?: string;
}

export interface Experiment {
  id: string;
  flagKey: string;
  name: string;
  hypothesis: string;
  status: "draft" | "running" | "paused" | "completed" | "archived";
  startDate: string;
  endDate?: string;
  variants: ExperimentVariant[];
  metrics: ExperimentMetric[];
  assignment: "random" | "sticky" | "user_property";
  analysisMethod: "frequentist" | "bayesian";
  minimumSampleSize: number;
  confidenceLevel: number;
  createdAt: string;
  updatedAt: string;
}

export interface ExperimentVariant {
  key: string;
  name: string;
  description: string;
  weight: number;
  isControl: boolean;
}

export interface ExperimentMetric {
  id: string;
  name: string;
  type: "conversion" | "revenue" | "engagement" | "retention" | "custom";
  eventName: string;
  filters?: Record<string, unknown>;
  direction: "increase" | "decrease";
  minimumDetectableEffect: number;
}

// In-memory caches
const flagCache = new Map<string, FeatureFlag>();
const flagKeyIndex = new Map<string, string>(); // key -> id
const overrideCache = new Map<string, FlagOverride>(); // userId:flagKey -> override
const evaluationCache = new Map<string, FlagEvaluation>(); // userId:flagKey -> evaluation
const experimentCache = new Map<string, Experiment>();
const CACHE_TTL_MS = 60 * 1000; // 1 minute for real-time feel

/**
 * Initialize feature flags system
 */
export async function initializeFeatureFlags(): Promise<void> {
  const db = getDB();
  
  await db.exec(`
    CREATE TABLE IF NOT EXISTS feature_flags (
      id TEXT PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      category TEXT NOT NULL,
      type TEXT NOT NULL,
      default_value TEXT NOT NULL,
      variants TEXT NOT NULL,
      targeting_rules TEXT NOT NULL,
      dependencies TEXT NOT NULL,
      conflicts TEXT NOT NULL,
      rollout_percentage INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_archived INTEGER NOT NULL DEFAULT 0,
      owner_id TEXT NOT NULL,
      tags TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      expires_at TEXT
    );
    
    CREATE TABLE IF NOT EXISTS flag_overrides (
      id TEXT PRIMARY KEY,
      flag_key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      variant_key TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT,
      UNIQUE(flag_key, user_id)
    );
    
    CREATE TABLE IF NOT EXISTS experiments (
      id TEXT PRIMARY KEY,
      flag_key TEXT NOT NULL,
      name TEXT NOT NULL,
      hypothesis TEXT,
      status TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      variants TEXT NOT NULL,
      metrics TEXT NOT NULL,
      assignment TEXT NOT NULL,
      analysis_method TEXT NOT NULL,
      minimum_sample_size INTEGER NOT NULL,
      confidence_level REAL NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    
    CREATE TABLE IF NOT EXISTS experiment_assignments (
      id TEXT PRIMARY KEY,
      experiment_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      variant_key TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      UNIQUE(experiment_id, user_id)
    );
    
    CREATE INDEX IF NOT EXISTS idx_feature_flags_key ON feature_flags(key);
    CREATE INDEX IF NOT EXISTS idx_feature_flags_active ON feature_flags(is_active, is_archived);
    CREATE INDEX IF NOT EXISTS idx_flag_overrides_user ON flag_overrides(user_id);
    CREATE INDEX IF NOT EXISTS idx_experiment_assignments_exp ON experiment_assignments(experiment_id);
    CREATE INDEX IF NOT EXISTS idx_experiment_assignments_user ON experiment_assignments(user_id);
  `);
  
  // Load all active flags. Rows arrive snake_case from SQLite, so parse them
  // into the camelCase shape the rest of the module uses.
  interface FeatureFlagRow extends Omit<FeatureFlag, "defaultValue" | "variants" | "targetingRules" | "dependencies" | "conflicts" | "tags" | "isActive" | "isArchived"> {
    default_value: string;
    variants: string | null;
    targeting_rules: string | null;
    dependencies: string | null;
    conflicts: string | null;
    tags: string | null;
    is_active: number;
    is_archived: number;
    rollout_percentage: number;
    owner_id: string;
    created_at: string;
    updated_at: string;
    expires_at?: string | null;
  }
  const flags = await db.prepare("SELECT * FROM feature_flags WHERE is_active = 1 AND is_archived = 0").all<FeatureFlagRow>();
  for (const flag of flags.results || []) {
    const parsed: FeatureFlag = {
      id: flag.id,
      key: flag.key,
      name: flag.name,
      description: flag.description,
      category: flag.category,
      type: flag.type,
      defaultValue: JSON.parse(flag.default_value),
      variants: JSON.parse(flag.variants || "[]"),
      targetingRules: JSON.parse(flag.targeting_rules || "[]"),
      dependencies: JSON.parse(flag.dependencies || "[]"),
      conflicts: JSON.parse(flag.conflicts || "[]"),
      tags: JSON.parse(flag.tags || "[]"),
      rolloutPercentage: flag.rollout_percentage,
      isActive: flag.is_active === 1,
      isArchived: flag.is_archived === 1,
      ownerId: flag.owner_id,
      createdAt: flag.created_at,
      updatedAt: flag.updated_at,
      expiresAt: flag.expires_at ?? undefined,
    };
    flagCache.set(flag.id, parsed);
    flagKeyIndex.set(flag.key, flag.id);
  }
  
  // Load overrides
  interface FlagOverrideRow {
    id: string;
    flag_key: string;
    user_id: string;
    variant_key: string;
    reason: string | null;
    created_by: string | null;
    created_at: string;
    expires_at?: string | null;
  }
  const overrides = await db.prepare("SELECT * FROM flag_overrides WHERE expires_at IS NULL OR expires_at > ?").bind(nowIso()).all<FlagOverrideRow>();
  for (const row of overrides.results || []) {
    const override: FlagOverride = {
      id: row.id,
      flagKey: row.flag_key,
      userId: row.user_id,
      variantKey: row.variant_key,
      reason: row.reason ?? "",
      createdBy: row.created_by ?? "",
      createdAt: row.created_at,
      expiresAt: row.expires_at ?? undefined,
    };
    overrideCache.set(`${override.userId}:${override.flagKey}`, override);
  }
  
  // Load experiments. Rows are snake_case JSON blobs; map them explicitly.
  interface ExperimentRow {
    id: string;
    flag_key: string;
    name: string;
    hypothesis: string;
    status: Experiment["status"];
    start_date: string;
    end_date?: string | null;
    variants: string;
    metrics: string;
    assignment: Experiment["assignment"];
    analysis_method: Experiment["analysisMethod"];
    minimum_sample_size: number;
    confidence_level: number;
    created_at: string;
    updated_at: string;
  }
  const experiments = await db.prepare("SELECT * FROM experiments WHERE status = 'running' AND start_date <= ? AND (end_date IS NULL OR end_date > ?)").bind(nowIso(), nowIso()).all<ExperimentRow>();
  for (const exp of experiments.results || []) {
    experimentCache.set(exp.id, {
      id: exp.id,
      flagKey: exp.flag_key,
      name: exp.name,
      hypothesis: exp.hypothesis,
      status: exp.status,
      startDate: exp.start_date,
      endDate: exp.end_date ?? undefined,
      variants: JSON.parse(exp.variants),
      metrics: JSON.parse(exp.metrics),
      assignment: exp.assignment,
      analysisMethod: exp.analysis_method,
      minimumSampleSize: exp.minimum_sample_size,
      confidenceLevel: exp.confidence_level,
      createdAt: exp.created_at,
      updatedAt: exp.updated_at,
    });
  }
  
  console.log(`[FeatureFlags] Loaded ${flagCache.size} flags, ${overrideCache.size} overrides, ${experimentCache.size} experiments`);
}

/**
 * Evaluate a feature flag for a user
 */
export async function evaluateFlag(flagKey: string, userId: string, userAttributes: Record<string, unknown> = {}): Promise<FlagEvaluation> {
  const cacheKey = `${userId}:${flagKey}`;
  const cached = evaluationCache.get(cacheKey);
  if (cached && Date.now() - new Date(cached.evaluatedAt).getTime() < CACHE_TTL_MS) {
    return cached;
  }
  
  // Check override first
  const override = overrideCache.get(cacheKey);
  if (override && (!override.expiresAt || new Date(override.expiresAt) > new Date())) {
    const flag = getFlagByKey(flagKey);
    if (flag) {
      const variant = flag.variants.find(v => v.key === override.variantKey);
      const evaluation: FlagEvaluation = {
        flagKey,
        userId,
        value: variant?.value ?? flag.defaultValue,
        variantKey: override.variantKey,
        reason: "override",
        evaluatedAt: nowIso(),
      };
      evaluationCache.set(cacheKey, evaluation);
      return evaluation;
    }
  }
  
  const flag = getFlagByKey(flagKey);
  if (!flag) {
    return {
      flagKey,
      userId,
      value: null,
      variantKey: "default",
      reason: "default",
      evaluatedAt: nowIso(),
    };
  }
  
  if (!flag.isActive || flag.isArchived) {
    return {
      flagKey,
      userId,
      value: flag.defaultValue,
      variantKey: "default",
      reason: "disabled",
      evaluatedAt: nowIso(),
    };
  }
  
  // Check dependencies
  for (const depKey of flag.dependencies) {
    const depEval = await evaluateFlag(depKey, userId, userAttributes);
    if (depEval.value === false || depEval.value === null) {
      return {
        flagKey,
        userId,
        value: flag.defaultValue,
        variantKey: "default",
        reason: "default",
        evaluatedAt: nowIso(),
      };
    }
  }
  
  // Check conflicts
  for (const conflictKey of flag.conflicts) {
    const conflictEval = await evaluateFlag(conflictKey, userId, userAttributes);
    if (conflictEval.value !== false && conflictEval.value !== null) {
      return {
        flagKey,
        userId,
        value: flag.defaultValue,
        variantKey: "default",
        reason: "default",
        evaluatedAt: nowIso(),
      };
    }
  }
  
  // Check targeting rules (sorted by priority)
  const sortedRules = [...flag.targetingRules].sort((a, b) => b.priority - a.priority);
  for (const rule of sortedRules) {
    if (!rule.isEnabled) continue;
    if (matchesTargetingRule(rule, userAttributes)) {
      // Select variant based on rule weights
      const variantKey = selectVariantFromWeights(rule.variants);
      const variant = flag.variants.find(v => v.key === variantKey);
      
      const evaluation: FlagEvaluation = {
        flagKey,
        userId,
        value: variant?.value ?? flag.defaultValue,
        variantKey,
        reason: "targeting_rule",
        ruleMatched: rule.id,
        evaluatedAt: nowIso(),
      };
      evaluationCache.set(cacheKey, evaluation);
      return evaluation;
    }
  }
  
  // Check experiment assignment
  const experiment = Array.from(experimentCache.values()).find(e => e.flagKey === flagKey);
  if (experiment) {
    const assignment = await getExperimentAssignment(experiment.id, userId);
    if (assignment) {
      const variant = flag.variants.find(v => v.key === assignment.variantKey);
      const evaluation: FlagEvaluation = {
        flagKey,
        userId,
        value: variant?.value ?? flag.defaultValue,
        variantKey: assignment.variantKey,
        reason: "targeting_rule",
        ruleMatched: `experiment:${experiment.id}`,
        evaluatedAt: nowIso(),
      };
      evaluationCache.set(cacheKey, evaluation);
      return evaluation;
    }
  }
  
  // Rollout percentage
  if (flag.rolloutPercentage > 0) {
    const hash = hashUserFlag(userId, flagKey);
    if (hash < flag.rolloutPercentage) {
      // Select variant based on weights
      const variantKey = selectVariantFromWeights(
        Object.fromEntries(flag.variants.map(v => [v.key, v.weight]))
      );
      const variant = flag.variants.find(v => v.key === variantKey);
      
      const evaluation: FlagEvaluation = {
        flagKey,
        userId,
        value: variant?.value ?? flag.defaultValue,
        variantKey,
        reason: "rollout",
        evaluatedAt: nowIso(),
      };
      evaluationCache.set(cacheKey, evaluation);
      return evaluation;
    }
  }
  
  // Default value
  const defaultVariant = flag.variants.find(v => v.key === "default") || flag.variants[0];
  const evaluation: FlagEvaluation = {
    flagKey,
    userId,
    value: flag.defaultValue,
    variantKey: defaultVariant?.key || "default",
    reason: "default",
    evaluatedAt: nowIso(),
  };
  evaluationCache.set(cacheKey, evaluation);
  return evaluation;
}

/**
 * Evaluate multiple flags at once
 */
export async function evaluateFlags(flagKeys: string[], userId: string, userAttributes: Record<string, unknown> = {}): Promise<Map<string, FlagEvaluation>> {
  const results = new Map<string, FlagEvaluation>();
  await Promise.all(flagKeys.map(async (key) => {
    results.set(key, await evaluateFlag(key, userId, userAttributes));
  }));
  return results;
}

/**
 * Get flag by key
 */
function getFlagByKey(key: string): FeatureFlag | undefined {
  const id = flagKeyIndex.get(key);
  return id ? flagCache.get(id) : undefined;
}

/**
 * Check if user matches targeting rule
 */
function matchesTargetingRule(rule: TargetingRule, attributes: Record<string, unknown>): boolean {
  for (const condition of rule.conditions) {
    if (!evaluateCondition(condition, attributes)) {
      return false;
    }
  }
  return true;
}

/**
 * Evaluate a single targeting condition
 */
function evaluateCondition(condition: TargetingCondition, attributes: Record<string, unknown>): boolean {
  const value = getNestedAttribute(attributes, condition.attribute);
  let result = false;
  
  switch (condition.operator) {
    case "equals":
      result = value === condition.value;
      break;
    case "not_equals":
      result = value !== condition.value;
      break;
    case "contains":
      result = String(value).includes(String(condition.value));
      break;
    case "not_contains":
      result = !String(value).includes(String(condition.value));
      break;
    case "gt":
      result = Number(value) > Number(condition.value);
      break;
    case "gte":
      result = Number(value) >= Number(condition.value);
      break;
    case "lt":
      result = Number(value) < Number(condition.value);
      break;
    case "lte":
      result = Number(value) <= Number(condition.value);
      break;
    case "in":
      result = Array.isArray(condition.value) && condition.value.includes(value);
      break;
    case "not_in":
      result = Array.isArray(condition.value) && !condition.value.includes(value);
      break;
    case "exists":
      result = value !== undefined && value !== null;
      break;
    case "not_exists":
      result = value === undefined || value === null;
      break;
    case "regex":
      try {
        result = new RegExp(String(condition.value)).test(String(value));
      } catch {
        result = false;
      }
      break;
  }
  
  return condition.negate ? !result : result;
}

function getNestedAttribute(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce((current, key) => {
    return current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined;
  }, obj);
}

/**
 * Select variant based on weights
 */
function selectVariantFromWeights(weights: Record<string, number>): string {
  const totalWeight = Object.values(weights).reduce((sum, w) => sum + w, 0);
  if (totalWeight === 0) return Object.keys(weights)[0] || "default";
  
  let random = Math.random() * totalWeight;
  for (const [key, weight] of Object.entries(weights)) {
    random -= weight;
    if (random <= 0) return key;
  }
  return Object.keys(weights)[0] || "default";
}

/**
 * Hash user + flag for consistent rollout
 */
function hashUserFlag(userId: string, flagKey: string): number {
  let hash = 0;
  const str = `${userId}:${flagKey}`;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 100;
}

/**
 * Create or update a feature flag
 */
export async function createFlag(
  ownerId: string,
  flag: Omit<FeatureFlag, "id" | "createdAt" | "updatedAt" | "isActive" | "isArchived" | "ownerId">
): Promise<FeatureFlag> {
  const db = getDB();
  const id = `flag_${crypto.randomBytes(8).toString("hex")}`;
  const timestamp = nowIso();
  
  const newFlag: FeatureFlag = {
    ...flag,
    id,
    isActive: true,
    isArchived: false,
    ownerId,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  
  await db.prepare(`
    INSERT INTO feature_flags (id, key, name, description, category, type, default_value, variants, targeting_rules, dependencies, conflicts, rollout_percentage, is_active, is_archived, owner_id, tags, created_at, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, flag.key, flag.name, flag.description || "", flag.category, flag.type,
    JSON.stringify(flag.defaultValue), JSON.stringify(flag.variants),
    JSON.stringify(flag.targetingRules), JSON.stringify(flag.dependencies),
    JSON.stringify(flag.conflicts), flag.rolloutPercentage,
    1, 0, ownerId, JSON.stringify(flag.tags || []),
    timestamp, timestamp, flag.expiresAt || null
  ).run();
  
  flagCache.set(id, newFlag);
  flagKeyIndex.set(flag.key, id);
  
  return newFlag;
}

/**
 * Update a feature flag
 */
export async function updateFlag(flagKey: string, updates: Partial<FeatureFlag>): Promise<FeatureFlag | null> {
  const db = getDB();
  const flag = getFlagByKey(flagKey);
  if (!flag) return null;
  
  const updated = { ...flag, ...updates, updatedAt: nowIso() };
  
  await db.prepare(`
    UPDATE feature_flags SET
      name = ?, description = ?, category = ?, type = ?, default_value = ?,
      variants = ?, targeting_rules = ?, dependencies = ?, conflicts = ?,
      rollout_percentage = ?, is_active = ?, is_archived = ?, tags = ?,
      updated_at = ?, expires_at = ?
    WHERE key = ?
  `).bind(
    updated.name, updated.description || "", updated.category, updated.type,
    JSON.stringify(updated.defaultValue), JSON.stringify(updated.variants),
    JSON.stringify(updated.targetingRules), JSON.stringify(updated.dependencies),
    JSON.stringify(updated.conflicts), updated.rolloutPercentage,
    updated.isActive ? 1 : 0, updated.isArchived ? 1 : 0,
    JSON.stringify(updated.tags || []), updated.updatedAt, updated.expiresAt || null,
    flagKey
  ).run();
  
  flagCache.set(flag.id, updated);
  flagKeyIndex.set(flag.key, flag.id);
  
  // Invalidate evaluation cache for this flag
  for (const key of evaluationCache.keys()) {
    if (key.endsWith(`:${flagKey}`)) evaluationCache.delete(key);
  }
  
  return updated;
}

/**
 * Create user override
 */
export async function createOverride(
  flagKey: string,
  userId: string,
  variantKey: string,
  reason: string,
  createdBy: string,
  expiresAt?: string
): Promise<FlagOverride> {
  const db = getDB();
  const id = `override_${crypto.randomBytes(8).toString("hex")}`;
  const timestamp = nowIso();
  
  const override: FlagOverride = {
    id,
    flagKey,
    userId,
    variantKey,
    reason,
    createdBy,
    createdAt: timestamp,
    expiresAt,
  };
  
  await db.prepare(`
    INSERT INTO flag_overrides (id, flag_key, user_id, variant_key, reason, created_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(flag_key, user_id) DO UPDATE SET
      variant_key = excluded.variant_key,
      reason = excluded.reason,
      created_by = excluded.created_by,
      created_at = excluded.created_at,
      expires_at = excluded.expires_at
  `).bind(id, flagKey, userId, variantKey, reason, createdBy, timestamp, expiresAt || null).run();
  
  overrideCache.set(`${userId}:${flagKey}`, override);
  
  // Invalidate evaluation cache
  evaluationCache.delete(`${userId}:${flagKey}`);
  
  return override;
}

/**
 * Delete user override
 */
export async function deleteOverride(flagKey: string, userId: string): Promise<boolean> {
  const db = getDB();
  const result = await db.prepare("DELETE FROM flag_overrides WHERE flag_key = ? AND user_id = ?").bind(flagKey, userId).run();
  overrideCache.delete(`${userId}:${flagKey}`);
  evaluationCache.delete(`${userId}:${flagKey}`);
  return (result.meta?.changes ?? 0) > 0;
}

/**
 * Create experiment
 */
export async function createExperiment(
  ownerId: string,
  experiment: Omit<Experiment, "id" | "createdAt" | "updatedAt">
): Promise<Experiment> {
  const db = getDB();
  const id = `exp_${crypto.randomBytes(8).toString("hex")}`;
  const timestamp = nowIso();
  
  const newExperiment: Experiment = {
    ...experiment,
    id,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  
  await db.prepare(`
    INSERT INTO experiments (id, flag_key, name, hypothesis, status, start_date, end_date, variants, metrics, assignment, analysis_method, minimum_sample_size, confidence_level, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, experiment.flagKey, experiment.name, experiment.hypothesis || "",
    experiment.status, experiment.startDate, experiment.endDate || null,
    JSON.stringify(experiment.variants), JSON.stringify(experiment.metrics),
    experiment.assignment, experiment.analysisMethod,
    experiment.minimumSampleSize, experiment.confidenceLevel,
    timestamp, timestamp
  ).run();
  
  experimentCache.set(id, newExperiment);
  return newExperiment;
}

/**
 * Get experiment assignment for user
 */
async function getExperimentAssignment(experimentId: string, userId: string): Promise<{ variantKey: string } | null> {
  const db = getDB();
  
  // Check existing assignment
  const existing = await db.prepare("SELECT variant_key FROM experiment_assignments WHERE experiment_id = ? AND user_id = ?").bind(experimentId, userId).first();
  if (existing) return { variantKey: existing.variant_key };
  
  // Assign to variant
  const experiment = experimentCache.get(experimentId);
  if (!experiment) return null;
  
  // Use assignment method
  let variantKey: string;
  if (experiment.assignment === "sticky") {
    // Hash-based consistent assignment
    const hash = hashUserFlag(userId, experimentId);
    let cumulative = 0;
    for (const variant of experiment.variants) {
      cumulative += variant.weight;
      if (hash < cumulative * 100) {
        variantKey = variant.key;
        break;
      }
    }
    variantKey = variantKey || experiment.variants[0].key;
  } else {
    // Random assignment
    const weights: Record<string, number> = {};
    for (const v of experiment.variants) weights[v.key] = v.weight;
    variantKey = selectVariantFromWeights(weights);
  }
  
  // Store assignment
  await db.prepare("INSERT INTO experiment_assignments (id, experiment_id, user_id, variant_key, assigned_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), experimentId, userId, variantKey, nowIso()).run();
  
  return { variantKey };
}

/**
 * Register feature flag API routes
 */
export function registerFeatureFlagRoutes(app: any): void {
  initializeFeatureFlags().catch(console.error);
  
  app.get("/api/feature-flags", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const flags = Array.from(flagCache.values())
      .filter(f => !f.isArchived)
      .sort((a, b) => a.key.localeCompare(b.key));
    
    return json({ flags });
  });
  
  app.get("/api/feature-flags/:key", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const key = c.req.param("key");
    const flag = getFlagByKey(key);
    if (!flag) return err("Flag not found", 404);
    
    return json({ flag });
  });
  
  app.post("/api/feature-flags", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { key, name, description, category, type, defaultValue, variants, targetingRules, dependencies, conflicts, rolloutPercentage, tags, expiresAt } = body;
    
    if (!key || !name || !category || !type || defaultValue === undefined) {
      return err("Missing required fields", 400);
    }
    
    const flag = await createFlag(auth.uid, {
      key, name, description: description || "", category, type, defaultValue,
      variants: variants || [], targetingRules: targetingRules || [],
      dependencies: dependencies || [], conflicts: conflicts || [],
      rolloutPercentage: rolloutPercentage || 0, tags: tags || [], expiresAt,
    });
    
    return json({ flag }, 201);
  });
  
  app.patch("/api/feature-flags/:key", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const key = c.req.param("key");
    const body = await c.req.json();
    
    const flag = await updateFlag(key, body);
    if (!flag) return err("Flag not found", 404);
    
    return json({ flag });
  });
  
  app.delete("/api/feature-flags/:key", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const key = c.req.param("key");
    await updateFlag(key, { isArchived: true, isActive: false });
    return json({ ok: true });
  });
  
  app.post("/api/feature-flags/evaluate", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { flagKeys, userAttributes } = body;
    
    if (!flagKeys || !Array.isArray(flagKeys)) return err("flagKeys array required", 400);
    
    const targetUserId = body.userId || auth.uid;
    const results = await evaluateFlags(flagKeys, targetUserId, userAttributes || {});
    
    return json({ evaluations: Object.fromEntries(results) });
  });
  
  app.post("/api/feature-flags/overrides", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { flagKey, userId, variantKey, reason, expiresAt } = body;
    
    if (!flagKey || !userId || !variantKey || !reason) return err("Missing required fields", 400);
    
    const override = await createOverride(flagKey, userId, variantKey, reason, auth.uid, expiresAt);
    return json({ override });
  });
  
  app.delete("/api/feature-flags/overrides/:flagKey/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const flagKey = c.req.param("flagKey");
    const userId = c.req.param("userId");
    
    await deleteOverride(flagKey, userId);
    return json({ ok: true });
  });
  
  app.get("/api/experiments", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const experiments = Array.from(experimentCache.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    
    return json({ experiments });
  });
  
  app.post("/api/experiments", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { flagKey, name, hypothesis, startDate, endDate, variants, metrics, assignment, analysisMethod, minimumSampleSize, confidenceLevel } = body;
    
    if (!flagKey || !name || !variants || !metrics) return err("Missing required fields", 400);
    
    const experiment = await createExperiment(auth.uid, {
      flagKey, name, hypothesis: hypothesis || "", status: "draft",
      startDate: startDate || nowIso(), endDate,
      variants, metrics,
      assignment: assignment || "random",
      analysisMethod: analysisMethod || "frequentist",
      minimumSampleSize: minimumSampleSize || 1000,
      confidenceLevel: confidenceLevel || 0.95,
    });
    
    return json({ experiment }, 201);
  });
  
  app.patch("/api/experiments/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const isAdmin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Admin access required", 403);
    
    const id = c.req.param("id");
    const body = await c.req.json();
    
    const experiment = experimentCache.get(id);
    if (!experiment) return err("Experiment not found", 404);
    
    const updated = { ...experiment, ...body, updatedAt: nowIso() };
    
    await db.prepare(`
      UPDATE experiments SET
        name = ?, hypothesis = ?, status = ?, start_date = ?, end_date = ?,
        variants = ?, metrics = ?, assignment = ?, analysis_method = ?,
        minimum_sample_size = ?, confidence_level = ?, updated_at = ?
      WHERE id = ?
    `).bind(
      updated.name, updated.hypothesis || "", updated.status,
      updated.startDate, updated.endDate || null,
      JSON.stringify(updated.variants), JSON.stringify(updated.metrics),
      updated.assignment, updated.analysisMethod,
      updated.minimumSampleSize, updated.confidenceLevel,
      updated.updatedAt, id
    ).run();
    
    experimentCache.set(id, updated);
    return json({ experiment: updated });
  });
}