/**
 * A/B Testing & Feature Flag Platform
 * 
 * Complete experimentation framework with feature flags, A/B tests,
 * multivariate tests, gradual rollouts, and statistical analysis
 */

import { Context } from "hono";
import { getDB, json, err } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ExperimentType = "ab_test" | "multivariate" | "feature_flag" | "gradual_rollout" | "holdback";
export type ExperimentStatus = "draft" | "running" | "paused" | "completed" | "archived";
export type VariantType = "control" | "treatment";
export type AllocationMethod = "random" | "user_id_hash" | "session_id_hash" | "attribute_based";
export type MetricType = "conversion" | "revenue" | "engagement" | "retention" | "custom";
export type StatisticalMethod = "frequentist" | "bayesian" | "sequential";

export interface Experiment {
  id: string;
  name: string;
  description: string;
  type: ExperimentType;
  status: ExperimentStatus;
  hypothesis: string;
  ownerId: string;
  variants: ExperimentVariant[];
  targeting: TargetingRules;
  allocation: AllocationConfig;
  metrics: ExperimentMetric[];
  schedule: ExperimentSchedule;
  statisticalConfig: StatisticalConfig;
  results?: ExperimentResults;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ExperimentVariant {
  id: string;
  name: string;
  description: string;
  type: VariantType;
  weight: number; // percentage (0-100)
  config: Record<string, unknown>; // feature flag values, UI changes, etc.
  isDefault: boolean;
}

export interface TargetingRules {
  include: TargetingRule[];
  exclude: TargetingRule[];
  percentage: number; // 0-100, percentage of eligible users to include
}

export interface TargetingRule {
  attribute: string; // user attribute (country, plan, tenure_days, etc.)
  operator: "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "exists";
  value: unknown;
}

export interface AllocationConfig {
  method: AllocationMethod;
  seed?: string;
  stickyAssignment: boolean; // keep user in same variant across sessions
  reallocateOnConfigChange: boolean;
}

export interface ExperimentMetric {
  id: string;
  name: string;
  type: MetricType;
  eventName: string; // analytics event to track
  eventProperty?: string; // property to use for value (e.g., "amount" for revenue)
  aggregation: "count" | "sum" | "average" | "count_unique" | "proportion";
  isPrimary: boolean;
  direction: "increase" | "decrease" | "any";
  minimumDetectableEffect: number; // percentage
}

export interface ExperimentSchedule {
  startDate?: string;
  endDate?: string;
  maxDurationDays?: number;
  minSampleSizePerVariant: number;
  autoStopOnSignificance: boolean;
  significanceThreshold: number; // 0.05 = 95% confidence
  powerThreshold: number; // 0.8 = 80% power
}

export interface StatisticalConfig {
  method: StatisticalMethod;
  confidenceLevel: number; // 0.95 = 95%
  minimumSampleSize: number;
  maximumSampleSize: number;
  peekingAdjustment: boolean; // adjust for multiple looks
}

export interface ExperimentResults {
  variantResults: VariantResult[];
  primaryMetricResult: MetricComparison;
  secondaryMetricResults: MetricComparison[];
  conclusion: "variant_wins" | "control_wins" | "inconclusive" | "no_difference";
  winningVariantId?: string;
  confidenceLevel: number;
  pValue: number;
  lift: number; // percentage
  sampleSize: number;
  durationDays: number;
  analyzedAt: string;
}

export interface VariantResult {
  variantId: string;
  variantName: string;
  sampleSize: number;
  conversions: number;
  conversionRate: number;
  revenue: number;
  averageValue: number;
  confidenceInterval: [number, number];
  standardError: number;
}

export interface MetricComparison {
  metricId: string;
  metricName: string;
  controlValue: number;
  treatmentValue: number;
  absoluteDifference: number;
  relativeDifference: number; // percentage
  pValue: number;
  confidenceInterval: [number, number];
  isSignificant: boolean;
  power: number;
}

export interface FeatureFlag {
  id: string;
  key: string;
  name: string;
  description: string;
  type: "boolean" | "string" | "number" | "json";
  defaultValue: unknown;
  variants: FeatureFlagVariant[];
  targeting: TargetingRules;
  environments: FeatureFlagEnvironment[];
  tags: string[];
  ownerId: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FeatureFlagVariant {
  id: string;
  name: string;
  value: unknown;
  weight: number;
  targeting?: TargetingRules;
}

export interface FeatureFlagEnvironment {
  name: string; // development, staging, production
  isActive: boolean;
  variants: FeatureFlagVariant[];
  targeting?: TargetingRules;
}

export interface ExperimentAssignment {
  id: string;
  experimentId: string;
  userId: string;
  variantId: string;
  assignedAt: string;
  attributes: Record<string, unknown>;
}

export interface ExperimentEvent {
  id: string;
  experimentId: string;
  userId: string;
  variantId: string;
  eventName: string;
  eventValue?: number;
  eventProperties?: Record<string, unknown>;
  timestamp: string;
  sessionId?: string;
}

export interface ExperimentSegment {
  id: string;
  experimentId: string;
  name: string;
  definition: TargetingRules;
  size: number;
  createdAt: string;
}

export interface HoldbackExperiment {
  id: string;
  experimentId: string;
  holdbackPercentage: number;
  holdbackVariantId: string;
  startDate: string;
  endDate?: string;
  isActive: boolean;
}

// ============================================================================
// EXPERIMENT MANAGEMENT
// ============================================================================

/**
 * Create a new experiment
 */
export async function createExperiment(
  ownerId: string,
  data: {
    name: string;
    description: string;
    type: ExperimentType;
    hypothesis: string;
    variants: Omit<ExperimentVariant, "id">[];
    targeting?: Partial<TargetingRules>;
    allocation?: Partial<AllocationConfig>;
    metrics: Omit<ExperimentMetric, "id">[];
    schedule?: Partial<ExperimentSchedule>;
    statisticalConfig?: Partial<StatisticalConfig>;
  }
): Promise<Experiment> {
  const db = getDB();
  const now = nowIso();
  
  const id = `exp_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  const variants: ExperimentVariant[] = data.variants.map((v, i) => ({
    ...v,
    id: `var_${i}`,
    weight: v.weight || (100 / data.variants.length)
  }));
  
  // Ensure weights sum to 100
  const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
  if (totalWeight !== 100) {
    // Normalize
    variants.forEach(v => { v.weight = Math.round(v.weight / totalWeight * 100); });
    // Adjust last variant to make sum exactly 100
    const diff = 100 - variants.reduce((sum, v) => sum + v.weight, 0);
    variants[variants.length - 1].weight += diff;
  }
  
  const targeting: TargetingRules = {
    include: data.targeting?.include || [],
    exclude: data.targeting?.exclude || [],
    percentage: data.targeting?.percentage ?? 100
  };
  
  const allocation: AllocationConfig = {
    method: data.allocation?.method || "user_id_hash",
    seed: data.allocation?.seed || id,
    stickyAssignment: data.allocation?.stickyAssignment ?? true,
    reallocateOnConfigChange: data.allocation?.reallocateOnConfigChange ?? false
  };
  
  const metrics: ExperimentMetric[] = data.metrics.map((m, i) => ({
    ...m,
    id: `metric_${i}`
  }));
  
  const schedule: ExperimentSchedule = {
    startDate: data.schedule?.startDate,
    endDate: data.schedule?.endDate,
    maxDurationDays: data.schedule?.maxDurationDays || 90,
    minSampleSizePerVariant: data.schedule?.minSampleSizePerVariant || 1000,
    autoStopOnSignificance: data.schedule?.autoStopOnSignificance ?? true,
    significanceThreshold: data.schedule?.significanceThreshold || 0.05,
    powerThreshold: data.schedule?.powerThreshold || 0.8
  };
  
  const statisticalConfig: StatisticalConfig = {
    method: data.statisticalConfig?.method || "bayesian",
    confidenceLevel: data.statisticalConfig?.confidenceLevel || 0.95,
    minimumSampleSize: data.statisticalConfig?.minimumSampleSize || 100,
    maximumSampleSize: data.statisticalConfig?.maximumSampleSize || 1000000,
    peekingAdjustment: data.statisticalConfig?.peekingAdjustment ?? true
  };
  
  const experiment: Experiment = {
    id,
    name: data.name,
    description: data.description,
    type: data.type,
    status: "draft",
    hypothesis: data.hypothesis,
    ownerId,
    variants,
    targeting,
    allocation,
    metrics,
    schedule,
    statisticalConfig,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO experiments (id, name, description, type, status, hypothesis, owner_id,
                             variants, targeting, allocation, metrics, schedule, statistical_config,
                             created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, experiment.name, experiment.description, experiment.type, experiment.status,
    experiment.hypothesis, ownerId,
    JSON.stringify(experiment.variants), JSON.stringify(experiment.targeting),
    JSON.stringify(experiment.allocation), JSON.stringify(experiment.metrics),
    JSON.stringify(experiment.schedule), JSON.stringify(experiment.statisticalConfig),
    now, now
  ).run();
  
  return experiment;
}

/**
 * Get experiment by ID
 */
export async function getExperiment(experimentId: string): Promise<Experiment | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(experimentId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return mapRowToExperiment(row);
}

function mapRowToExperiment(row: Record<string, unknown>): Experiment {
  return {
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    type: row.type as ExperimentType,
    status: row.status as ExperimentStatus,
    hypothesis: row.hypothesis as string,
    ownerId: row.owner_id as string,
    variants: JSON.parse(row.variants as string || "[]"),
    targeting: JSON.parse(row.targeting as string || "{}"),
    allocation: JSON.parse(row.allocation as string || "{}"),
    metrics: JSON.parse(row.metrics as string || "[]"),
    schedule: JSON.parse(row.schedule as string || "{}"),
    statisticalConfig: JSON.parse(row.statistical_config as string || "{}"),
    results: row.results ? JSON.parse(row.results as string) : undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    startedAt: row.started_at as string | undefined,
    completedAt: row.completed_at as string | undefined
  };
}

/**
 * Update experiment
 */
export async function updateExperiment(
  experimentId: string,
  ownerId: string,
  updates: Partial<Experiment>
): Promise<Experiment | null> {
  const db = getDB();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment || experiment.ownerId !== ownerId) return null;
  if (experiment.status !== "draft" && experiment.status !== "paused") {
    // Can only update certain fields when running
    const allowedRunningUpdates = ["description", "schedule", "targeting"];
    const hasDisallowed = Object.keys(updates).some(k => !allowedRunningUpdates.includes(k));
    if (hasDisallowed) return null;
  }
  
  const now = nowIso();
  const setParts: string[] = [];
  const params: unknown[] = [];
  
  const allowedFields = ["name", "description", "hypothesis", "variants", "targeting", "allocation", "metrics", "schedule", "statistical_config", "status"];
  
  for (const [key, value] of Object.entries(updates)) {
    const dbKey = key.replace(/([A-Z])/g, "_$1").toLowerCase();
    if (allowedFields.includes(dbKey)) {
      setParts.push(`${dbKey} = ?`);
      if (typeof value === "object") {
        params.push(JSON.stringify(value));
      } else {
        params.push(value);
      }
    }
  }
  
  if (setParts.length === 0) return experiment;
  
  setParts.push("updated_at = ?");
  params.push(now, experimentId);
  
  await db.prepare(`UPDATE experiments SET ${setParts.join(", ")} WHERE id = ?`).bind(...params).run();
  
  return getExperiment(experimentId);
}

/**
 * Start experiment
 */
export async function startExperiment(experimentId: string, ownerId: string): Promise<Experiment | null> {
  const db = getDB();
  const now = nowIso();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment || experiment.ownerId !== ownerId) return null;
  if (experiment.status !== "draft" && experiment.status !== "paused") return null;
  
  // Validate experiment
  const validation = validateExperiment(experiment);
  if (!validation.valid) return null;
  
  await db.prepare("UPDATE experiments SET status = 'running', started_at = ?, updated_at = ? WHERE id = ?")
    .bind(now, now, experimentId).run();
  
  return getExperiment(experimentId);
}

/**
 * Pause experiment
 */
export async function pauseExperiment(experimentId: string, ownerId: string): Promise<Experiment | null> {
  const db = getDB();
  const now = nowIso();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment || experiment.ownerId !== ownerId) return null;
  if (experiment.status !== "running") return null;
  
  await db.prepare("UPDATE experiments SET status = 'paused', updated_at = ? WHERE id = ?")
    .bind(now, experimentId).run();
  
  return getExperiment(experimentId);
}

/**
 * Complete experiment
 */
export async function completeExperiment(experimentId: string, ownerId: string): Promise<Experiment | null> {
  const db = getDB();
  const now = nowIso();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment || experiment.ownerId !== ownerId) return null;
  if (experiment.status !== "running" && experiment.status !== "paused") return null;
  
  // Analyze results
  const results = await analyzeExperiment(experimentId);
  
  await db.prepare("UPDATE experiments SET status = 'completed', completed_at = ?, results = ?, updated_at = ? WHERE id = ?")
    .bind(now, JSON.stringify(results), now, experimentId).run();
  
  return getExperiment(experimentId);
}

/**
 * Validate experiment configuration
 */
function validateExperiment(experiment: Experiment): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (experiment.variants.length < 2) {
    errors.push("At least 2 variants required");
  }
  
  const controlVariants = experiment.variants.filter(v => v.type === "control");
  if (controlVariants.length !== 1) {
    errors.push("Exactly 1 control variant required");
  }
  
  const totalWeight = experiment.variants.reduce((sum, v) => sum + v.weight, 0);
  if (totalWeight !== 100) {
    errors.push("Variant weights must sum to 100");
  }
  
  const primaryMetrics = experiment.metrics.filter(m => m.isPrimary);
  if (primaryMetrics.length !== 1) {
    errors.push("Exactly 1 primary metric required");
  }
  
  if (experiment.targeting.percentage <= 0 || experiment.targeting.percentage > 100) {
    errors.push("Targeting percentage must be between 0 and 100");
  }
  
  return { valid: errors.length === 0, errors };
}

/**
 * List experiments
 */
export async function listExperiments(filters: {
  ownerId?: string;
  status?: ExperimentStatus;
  type?: ExperimentType;
  limit?: number;
  offset?: number;
}): Promise<{ experiments: Experiment[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.ownerId) { where += " AND owner_id = ?"; params.push(filters.ownerId); }
  if (filters.status) { where += " AND status = ?"; params.push(filters.status); }
  if (filters.type) { where += " AND type = ?"; params.push(filters.type); }
  
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const offset = Math.max(0, filters.offset || 0);
  
  const countRow = await db.prepare(`SELECT COUNT(*) as count FROM experiments ${where}`).bind(...params).first<{ count: number }>();
  const total = countRow?.count || 0;
  
  const rows = await db.prepare(`SELECT * FROM experiments ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<Record<string, unknown>>();
  
  return {
    experiments: (rows.results || []).map(mapRowToExperiment),
    total
  };
}

// ============================================================================
// ASSIGNMENT & EVALUATION
// ============================================================================

/**
 * Get variant assignment for user
 */
export async function getVariantAssignment(
  experimentId: string,
  userId: string,
  attributes: Record<string, unknown> = {}
): Promise<{ variant: ExperimentVariant; isNewAssignment: boolean } | null> {
  const db = getDB();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment || experiment.status !== "running") return null;
  
  // Check targeting
  if (!matchesTargeting(userId, attributes, experiment.targeting)) return null;
  
  // Check existing assignment
  const existing = await db.prepare("SELECT variant_id FROM experiment_assignments WHERE experiment_id = ? AND user_id = ?")
    .bind(experimentId, userId).first<{ variant_id: string }>();
  
  if (existing) {
    const variant = experiment.variants.find(v => v.id === existing.variant_id);
    if (variant) return { variant, isNewAssignment: false };
  }
  
  // Check allocation percentage
  const hash = hashUser(userId, experiment.allocation.seed);
  const bucket = hash % 100;
  if (bucket >= experiment.targeting.percentage) return null;
  
  // Assign variant based on weights
  let cumulative = 0;
  let assignedVariant: ExperimentVariant | null = null;
  
  for (const variant of experiment.variants) {
    cumulative += variant.weight;
    if (bucket < cumulative) {
      assignedVariant = variant;
      break;
    }
  }
  
  if (!assignedVariant) {
    assignedVariant = experiment.variants[experiment.variants.length - 1];
  }
  
  // Store assignment
  const assignmentId = `assign_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  await db.prepare(`
    INSERT INTO experiment_assignments (id, experiment_id, user_id, variant_id, assigned_at, attributes)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(assignmentId, experimentId, userId, assignedVariant.id, nowIso(), JSON.stringify(attributes)).run();
  
  return { variant: assignedVariant, isNewAssignment: true };
}

/**
 * Check if user matches targeting rules
 */
function matchesTargeting(userId: string, attributes: Record<string, unknown>, targeting: TargetingRules): boolean {
  // Check include rules (all must match)
  for (const rule of targeting.include) {
    if (!evaluateRule(attributes, rule)) return false;
  }
  
  // Check exclude rules (any match excludes)
  for (const rule of targeting.exclude) {
    if (evaluateRule(attributes, rule)) return false;
  }
  
  return true;
}

function evaluateRule(attributes: Record<string, unknown>, rule: TargetingRule): boolean {
  const value = attributes[rule.attribute];
  
  if (value === undefined || value === null) {
    return rule.operator === "exists" ? false : rule.operator === "not_equals" || rule.operator === "not_in";
  }
  
  switch (rule.operator) {
    case "equals":
      return value === rule.value;
    case "not_equals":
      return value !== rule.value;
    case "in":
      return Array.isArray(rule.value) && (rule.value as unknown[]).includes(value);
    case "not_in":
      return Array.isArray(rule.value) && !(rule.value as unknown[]).includes(value);
    case "greater_than":
      return Number(value) > Number(rule.value);
    case "less_than":
      return Number(value) < Number(rule.value);
    case "contains":
      return String(value).includes(String(rule.value));
    case "exists":
      return true;
    default:
      return false;
  }
}

function hashUser(userId: string, seed: string): number {
  // Deterministic hash for consistent assignment
  const str = `${userId}:${seed}`;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Track experiment event
 */
export async function trackExperimentEvent(
  experimentId: string,
  userId: string,
  eventName: string,
  eventValue?: number,
  eventProperties?: Record<string, unknown>,
  sessionId?: string
): Promise<void> {
  const db = getDB();
  
  // Get user's variant
  const assignment = await db.prepare("SELECT variant_id FROM experiment_assignments WHERE experiment_id = ? AND user_id = ?")
    .bind(experimentId, userId).first<{ variant_id: string }>();
  
  if (!assignment) return; // User not in experiment
  
  const id = `evt_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO experiment_events (id, experiment_id, user_id, variant_id, event_name, event_value, event_properties, timestamp, session_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, experimentId, userId, assignment.variant_id, eventName, eventValue || null, JSON.stringify(eventProperties || {}), nowIso(), sessionId || null).run();
}

/**
 * Get experiment events for analysis
 */
export async function getExperimentEvents(experimentId: string, variantId?: string): Promise<ExperimentEvent[]> {
  const db = getDB();
  
  let where = "WHERE experiment_id = ?";
  const params: unknown[] = [experimentId];
  
  if (variantId) {
    where += " AND variant_id = ?";
    params.push(variantId);
  }
  
  const rows = await db.prepare(`SELECT * FROM experiment_events ${where} ORDER BY timestamp ASC`).bind(...params).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    experimentId: row.experiment_id as string,
    userId: row.user_id as string,
    variantId: row.variant_id as string,
    eventName: row.event_name as string,
    eventValue: row.event_value as number | undefined,
    eventProperties: JSON.parse(row.event_properties as string || "{}"),
    timestamp: row.timestamp as string,
    sessionId: row.session_id as string | undefined
  }));
}

// ============================================================================
// STATISTICAL ANALYSIS
// ============================================================================

/**
 * Analyze experiment results
 */
export async function analyzeExperiment(experimentId: string): Promise<ExperimentResults> {
  const db = getDB();
  
  const experiment = await getExperiment(experimentId);
  if (!experiment) throw new Error("Experiment not found");
  
  const events = await getExperimentEvents(experimentId);
  const assignments = await db.prepare("SELECT user_id, variant_id FROM experiment_assignments WHERE experiment_id = ?")
    .bind(experimentId).all<{ user_id: string; variant_id: string }>();
  
  // Group by variant
  const variantData = new Map<string, { users: Set<string>; events: ExperimentEvent[] }>();
  
  for (const assignment of assignments.results || []) {
    if (!variantData.has(assignment.variant_id)) {
      variantData.set(assignment.variant_id, { users: new Set(), events: [] });
    }
    variantData.get(assignment.variant_id)!.users.add(assignment.user_id);
  }
  
  for (const event of events) {
    const data = variantData.get(event.variantId);
    if (data) data.events.push(event);
  }
  
  // Calculate results for each variant
  const primaryMetric = experiment.metrics.find(m => m.isPrimary)!;
  const variantResults: VariantResult[] = [];
  
  for (const variant of experiment.variants) {
    const data = variantData.get(variant.id) || { users: new Set(), events: [] };
    const sampleSize = data.users.size;
    
    // Filter events for primary metric
    const metricEvents = data.events.filter(e => e.eventName === primaryMetric.eventName);
    const conversions = metricEvents.length;
    const conversionRate = sampleSize > 0 ? conversions / sampleSize : 0;
    
    // Revenue
    const revenueEvents = data.events.filter(e => e.eventName === "purchase" || e.eventName === "revenue");
    const revenue = revenueEvents.reduce((sum, e) => sum + (e.eventValue || 0), 0);
    const averageValue = conversions > 0 ? revenue / conversions : 0;
    
    // Confidence interval (Wilson score interval for proportions)
    const ci = wilsonConfidenceInterval(conversions, sampleSize, experiment.statisticalConfig.confidenceLevel);
    
    // Standard error
    const se = Math.sqrt(conversionRate * (1 - conversionRate) / Math.max(1, sampleSize));
    
    variantResults.push({
      variantId: variant.id,
      variantName: variant.name,
      sampleSize,
      conversions,
      conversionRate,
      revenue,
      averageValue,
      confidenceInterval: ci,
      standardError: se
    });
  }
  
  // Compare treatment vs control
  const control = variantResults.find(v => {
    const variant = experiment.variants.find(vv => vv.id === v.variantId);
    return variant?.type === "control";
  });
  
  const treatments = variantResults.filter(v => {
    const variant = experiment.variants.find(vv => vv.id === v.variantId);
    return variant?.type === "treatment";
  });
  
  // Primary metric comparison
  const primaryMetricResult = compareVariants(control!, treatments[0]!, primaryMetric, experiment.statisticalConfig);
  
  // Secondary metrics
  const secondaryMetricResults: MetricComparison[] = [];
  for (const metric of experiment.metrics.filter(m => !m.isPrimary)) {
    const result = compareVariantsForMetric(control!, treatments[0]!, metric, experiment.statisticalConfig, variantData);
    secondaryMetricResults.push(result);
  }
  
  // Determine conclusion
  let conclusion: ExperimentResults["conclusion"] = "inconclusive";
  let winningVariantId: string | undefined;
  let lift = 0;
  
  if (primaryMetricResult.isSignificant) {
    if (primaryMetricResult.relativeDifference > 0) {
      conclusion = "variant_wins";
      winningVariantId = treatments[0].variantId;
      lift = primaryMetricResult.relativeDifference;
    } else {
      conclusion = "control_wins";
    }
  } else if (Math.abs(primaryMetricResult.relativeDifference) < primaryMetric.minimumDetectableEffect) {
    conclusion = "no_difference";
  }
  
  const startedAt = experiment.startedAt ? new Date(experiment.startedAt) : new Date();
  const durationDays = Math.floor((Date.now() - startedAt.getTime()) / (24 * 60 * 60 * 1000));
  
  return {
    variantResults,
    primaryMetricResult,
    secondaryMetricResults,
    conclusion,
    winningVariantId,
    confidenceLevel: experiment.statisticalConfig.confidenceLevel,
    pValue: primaryMetricResult.pValue,
    lift,
    sampleSize: variantResults.reduce((sum, v) => sum + v.sampleSize, 0),
    durationDays,
    analyzedAt: nowIso()
  };
}

function compareVariants(
  control: VariantResult,
  treatment: VariantResult,
  metric: ExperimentMetric,
  config: StatisticalConfig
): MetricComparison {
  const controlRate = control.conversionRate;
  const treatmentRate = treatment.conversionRate;
  const absoluteDiff = treatmentRate - controlRate;
  const relativeDiff = controlRate > 0 ? (absoluteDiff / controlRate) * 100 : 0;
  
  // Two-proportion z-test
  const pooledRate = (control.conversions + treatment.conversions) / (control.sampleSize + treatment.sampleSize);
  const se = Math.sqrt(pooledRate * (1 - pooledRate) * (1 / control.sampleSize + 1 / treatment.sampleSize));
  const z = se > 0 ? absoluteDiff / se : 0;
  const pValue = 2 * (1 - normalCDF(Math.abs(z)));
  
  // Confidence interval for difference
  const diffSE = Math.sqrt(
    controlRate * (1 - controlRate) / control.sampleSize +
    treatmentRate * (1 - treatmentRate) / treatment.sampleSize
  );
  const margin = normalQuantile(1 - (1 - config.confidenceLevel) / 2) * diffSE;
  const ci: [number, number] = [absoluteDiff - margin, absoluteDiff + margin];
  
  // Power calculation
  const effectSize = Math.abs(absoluteDiff) / Math.sqrt(pooledRate * (1 - pooledRate));
  const power = calculatePower(effectSize, control.sampleSize, treatment.sampleSize, config.confidenceLevel);
  
  return {
    metricId: metric.id,
    metricName: metric.name,
    controlValue: controlRate,
    treatmentValue: treatmentRate,
    absoluteDifference: absoluteDiff,
    relativeDifference: relativeDiff,
    pValue,
    confidenceInterval: ci,
    isSignificant: pValue < (1 - config.confidenceLevel),
    power
  };
}

function compareVariantsForMetric(
  control: VariantResult,
  treatment: VariantResult,
  metric: ExperimentMetric,
  config: StatisticalConfig,
  variantData: Map<string, { users: Set<string>; events: ExperimentEvent[] }>
): MetricComparison {
  // Simplified - would need proper metric-specific calculations
  return compareVariants(control, treatment, metric, config);
}

// Statistical helper functions
function wilsonConfidenceInterval(successes: number, trials: number, confidence: number): [number, number] {
  if (trials === 0) return [0, 0];
  
  const z = normalQuantile(1 - (1 - confidence) / 2);
  const p = successes / trials;
  const denominator = 1 + z * z / trials;
  const center = (p + z * z / (2 * trials)) / denominator;
  const halfWidth = z * Math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials)) / denominator;
  
  return [Math.max(0, center - halfWidth), Math.min(1, center + halfWidth)];
}

function normalCDF(x: number): number {
  // Approximation of standard normal CDF
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  const prob = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - prob : prob;
}

function normalQuantile(p: number): number {
  // Approximation of inverse normal CDF (probit)
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  
  const a = [0, -0.322232431088, -1, -0.342242088547, -0.0204231210245, -0.0000453642210148];
  const b = [0, 0.099348462606, 0.588581570495, 0.531103462366, 0.10353775285, 0.0038560700634];
  
  const q = p < 0.5 ? p : 1 - p;
  const t = Math.sqrt(-2 * Math.log(q));
  const num = a.reduce((sum, coeff, i) => sum + coeff * Math.pow(t, i), 0);
  const den = b.reduce((sum, coeff, i) => sum + coeff * Math.pow(t, i), 0);
  const x = t - num / den;
  
  return p < 0.5 ? -x : x;
}

function calculatePower(effectSize: number, n1: number, n2: number, alpha: number): number {
  // Simplified power calculation
  const zAlpha = normalQuantile(1 - alpha / 2);
  const pooledN = (n1 * n2) / (n1 + n2);
  const zBeta = effectSize * Math.sqrt(pooledN) - zAlpha;
  return normalCDF(zBeta);
}

// ============================================================================
// FEATURE FLAGS
// ============================================================================

/**
 * Create feature flag
 */
export async function createFeatureFlag(
  ownerId: string,
  data: {
    key: string;
    name: string;
    description: string;
    type: "boolean" | "string" | "number" | "json";
    defaultValue: unknown;
    variants: Omit<FeatureFlagVariant, "id">[];
    targeting?: Partial<TargetingRules>;
    environments?: FeatureFlagEnvironment[];
    tags?: string[];
  }
): Promise<FeatureFlag> {
  const db = getDB();
  const now = nowIso();
  
  const id = `ff_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const variants: FeatureFlagVariant[] = data.variants.map((v, i) => ({
    ...v,
    id: `var_${i}`,
    weight: v.weight || (100 / data.variants.length)
  }));
  
  // Normalize weights
  const totalWeight = variants.reduce((sum, v) => sum + v.weight, 0);
  variants.forEach(v => { v.weight = Math.round(v.weight / totalWeight * 100); });
  
  const targeting: TargetingRules = {
    include: data.targeting?.include || [],
    exclude: data.targeting?.exclude || [],
    percentage: data.targeting?.percentage ?? 100
  };
  
  const environments: FeatureFlagEnvironment[] = data.environments || [
    { name: "development", isActive: true, variants },
    { name: "staging", isActive: true, variants },
    { name: "production", isActive: false, variants }
  ];
  
  const flag: FeatureFlag = {
    id,
    key: data.key,
    name: data.name,
    description: data.description,
    type: data.type,
    defaultValue: data.defaultValue,
    variants,
    targeting,
    environments,
    tags: data.tags || [],
    ownerId,
    isActive: true,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO feature_flags (id, key, name, description, type, default_value, variants, targeting, environments, tags, owner_id, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(
    id, flag.key, flag.name, flag.description, flag.type, JSON.stringify(flag.defaultValue),
    JSON.stringify(flag.variants), JSON.stringify(flag.targeting),
    JSON.stringify(flag.environments), JSON.stringify(flag.tags), ownerId, now, now
  ).run();
  
  return flag;
}

/**
 * Get feature flag value for user
 */
export async function getFeatureFlagValue(
  flagKey: string,
  userId: string,
  environment: string = "production",
  attributes: Record<string, unknown> = {}
): Promise<unknown> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM feature_flags WHERE key = ? AND is_active = 1").bind(flagKey).first<Record<string, unknown>>();
  if (!row) return JSON.parse(row?.default_value as string || "null");
  
  const flag: FeatureFlag = {
    id: row.id as string,
    key: row.key as string,
    name: row.name as string,
    description: row.description as string,
    type: row.type as FeatureFlag["type"],
    defaultValue: JSON.parse(row.default_value as string),
    variants: JSON.parse(row.variants as string || "[]"),
    targeting: JSON.parse(row.targeting as string || "{}"),
    environments: JSON.parse(row.environments as string || "[]"),
    tags: JSON.parse(row.tags as string || "[]"),
    ownerId: row.owner_id as string,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
  
  // Find environment
  const env = flag.environments.find(e => e.name === environment);
  if (!env || !env.isActive) return flag.defaultValue;
  
  // Check targeting
  if (!matchesTargeting(userId, attributes, { ...flag.targeting, ...(env.targeting || {}) })) {
    return flag.defaultValue;
  }
  
  // Determine variant
  const hash = hashUser(userId, flag.id);
  const bucket = hash % 100;
  
  let cumulative = 0;
  for (const variant of env.variants) {
    cumulative += variant.weight;
    if (bucket < cumulative) {
      return variant.value;
    }
  }
  
  return flag.defaultValue;
}

/**
 * Evaluate multiple feature flags at once
 */
export async function evaluateFeatureFlags(
  flagKeys: string[],
  userId: string,
  environment: string = "production",
  attributes: Record<string, unknown> = {}
): Promise<Record<string, unknown>> {
  const results: Record<string, unknown> = {};
  
  for (const key of flagKeys) {
    results[key] = await getFeatureFlagValue(key, userId, environment, attributes);
  }
  
  return results;
}

// ============================================================================
// SEGMENTS
// ============================================================================

export async function createExperimentSegment(
  experimentId: string,
  name: string,
  definition: TargetingRules
): Promise<ExperimentSegment> {
  const db = getDB();
  const now = nowIso();
  
  const id = `seg_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  // Calculate segment size (would need user database scan)
  const size = 0; // Placeholder
  
  await db.prepare(`
    INSERT INTO experiment_segments (id, experiment_id, name, definition, size, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, experimentId, name, JSON.stringify(definition), size, now).run();
  
  return { id, experimentId, name, definition, size, createdAt: now };
}

export async function getExperimentSegments(experimentId: string): Promise<ExperimentSegment[]> {
  const db = getDB();
  
  const rows = await db.prepare("SELECT * FROM experiment_segments WHERE experiment_id = ?").bind(experimentId).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    experimentId: row.experiment_id as string,
    name: row.name as string,
    definition: JSON.parse(row.definition as string),
    size: Number(row.size),
    createdAt: row.created_at as string
  }));
}

// ============================================================================
// HOLDBACK EXPERIMENTS
// ============================================================================

export async function createHoldbackExperiment(
  experimentId: string,
  holdbackPercentage: number,
  holdbackVariantId: string,
  durationDays: number = 90
): Promise<HoldbackExperiment> {
  const db = getDB();
  const now = nowIso();
  
  const id = `hb_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const endDate = new Date(Date.now() + durationDays * 24 * 60 * 60 * 1000).toISOString();
  
  await db.prepare(`
    INSERT INTO holdback_experiments (id, experiment_id, holdback_percentage, holdback_variant_id, start_date, end_date, is_active)
    VALUES (?, ?, ?, ?, ?, ?, 1)
  `).bind(id, experimentId, holdbackPercentage, holdbackVariantId, now, endDate).run();
  
  return {
    id,
    experimentId,
    holdbackPercentage,
    holdbackVariantId,
    startDate: now,
    endDate,
    isActive: true
  };
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerExperimentationRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Experiments
  app.post("/api/experiments", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const experiment = await createExperiment(auth.uid, body);
    return json({ experiment }, 201);
  });
  
  app.get("/api/experiments", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const status = c.req.query("status") as ExperimentStatus | undefined;
    const type = c.req.query("type") as ExperimentType | undefined;
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
    
    const result = await listExperiments({ ownerId: auth.uid, status, type, limit, offset });
    return json(result);
  });
  
  app.get("/api/experiments/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const experiment = await getExperiment(c.req.param("id"));
    if (!experiment) return err("Experiment not found", 404);
    if (experiment.ownerId !== auth.uid) return err("Forbidden", 403);
    
    return json({ experiment });
  });
  
  app.patch("/api/experiments/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const experiment = await updateExperiment(c.req.param("id"), auth.uid, body);
    if (!experiment) return err("Not found or cannot update", 403);
    return json({ experiment });
  });
  
  app.post("/api/experiments/:id/start", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const experiment = await startExperiment(c.req.param("id"), auth.uid);
    if (!experiment) return err("Cannot start experiment", 400);
    return json({ experiment });
  });
  
  app.post("/api/experiments/:id/pause", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const experiment = await pauseExperiment(c.req.param("id"), auth.uid);
    if (!experiment) return err("Cannot pause experiment", 400);
    return json({ experiment });
  });
  
  app.post("/api/experiments/:id/complete", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const experiment = await completeExperiment(c.req.param("id"), auth.uid);
    if (!experiment) return err("Cannot complete experiment", 400);
    return json({ experiment });
  });
  
  app.get("/api/experiments/:id/analyze", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const experiment = await getExperiment(c.req.param("id"));
    if (!experiment || experiment.ownerId !== auth.uid) return err("Forbidden", 403);
    
    const results = await analyzeExperiment(c.req.param("id"));
    return json({ results });
  });
  
  // Assignments
  app.get("/api/experiments/:id/assignment", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const attributes = JSON.parse(c.req.query("attributes") || "{}");
    const assignment = await getVariantAssignment(c.req.param("id"), auth.uid, attributes);
    if (!assignment) return json({ assigned: false });
    return json({ assigned: true, ...assignment });
  });
  
  app.post("/api/experiments/:id/events", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    await trackExperimentEvent(c.req.param("id"), auth.uid, body.eventName, body.eventValue, body.eventProperties, body.sessionId);
    return json({ ok: true });
  });
  
  // Feature Flags
  app.post("/api/feature-flags", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const flag = await createFeatureFlag(auth.uid, body);
    return json({ flag }, 201);
  });
  
  app.get("/api/feature-flags/:key", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const environment = c.req.query("environment") || "production";
    const attributes = JSON.parse(c.req.query("attributes") || "{}");
    const value = await getFeatureFlagValue(c.req.param("key"), auth.uid, environment, attributes);
    return json({ value });
  });
  
  app.post("/api/feature-flags/evaluate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { keys, environment, attributes } = body;
    const values = await evaluateFeatureFlags(keys, auth.uid, environment || "production", attributes || {});
    return json({ values });
  });
  
  // Segments
  app.post("/api/experiments/:id/segments", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const segment = await createExperimentSegment(c.req.param("id"), body.name, body.definition);
    return json({ segment }, 201);
  });
  
  app.get("/api/experiments/:id/segments", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const segments = await getExperimentSegments(c.req.param("id"));
    return json({ segments });
  });
  
  // Holdback
  app.post("/api/experiments/:id/holdback", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const holdback = await createHoldbackExperiment(c.req.param("id"), body.holdbackPercentage, body.holdbackVariantId, body.durationDays);
    return json({ holdback }, 201);
  });
}

