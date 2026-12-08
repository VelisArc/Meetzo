/**
 * Meetzo Web - Experimentation & Feature Flags Client
 * 
 * TypeScript client for A/B testing, feature flags, gradual rollouts,
 * and experimentation platform
 */

import { getApiUrl } from "./api";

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
  weight: number;
  config: Record<string, unknown>;
  isDefault: boolean;
}

export interface TargetingRules {
  include: TargetingRule[];
  exclude: TargetingRule[];
  percentage: number;
}

export interface TargetingRule {
  attribute: string;
  operator: "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "exists";
  value: unknown;
}

export interface AllocationConfig {
  method: AllocationMethod;
  seed?: string;
  stickyAssignment: boolean;
  reallocateOnConfigChange: boolean;
}

export interface ExperimentMetric {
  id: string;
  name: string;
  type: MetricType;
  eventName: string;
  eventProperty?: string;
  aggregation: "count" | "sum" | "average" | "count_unique" | "proportion";
  isPrimary: boolean;
  direction: "increase" | "decrease" | "any";
  minimumDetectableEffect: number;
}

export interface ExperimentSchedule {
  startDate?: string;
  endDate?: string;
  maxDurationDays?: number;
  minSampleSizePerVariant: number;
  autoStopOnSignificance: boolean;
  significanceThreshold: number;
  powerThreshold: number;
}

export interface StatisticalConfig {
  method: StatisticalMethod;
  confidenceLevel: number;
  minimumSampleSize: number;
  maximumSampleSize: number;
  peekingAdjustment: boolean;
}

export interface ExperimentResults {
  variantResults: VariantResult[];
  primaryMetricResult: MetricComparison;
  secondaryMetricResults: MetricComparison[];
  conclusion: "variant_wins" | "control_wins" | "inconclusive" | "no_difference";
  winningVariantId?: string;
  confidenceLevel: number;
  pValue: number;
  lift: number;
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
  relativeDifference: number;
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
  name: string;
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
// EXPERIMENTS
// ============================================================================

/**
 * Create a new experiment
 */
export async function createExperiment(data: {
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
}): Promise<Experiment> {
  const url = getApiUrl("/api/experiments");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create experiment: ${response.status}`);
  const data_ = await response.json();
  return data_.experiment;
}

/**
 * Get experiment by ID
 */
export async function getExperiment(experimentId: string): Promise<Experiment | null> {
  const url = getApiUrl(`/api/experiments/${experimentId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.experiment;
}

/**
 * Update experiment
 */
export async function updateExperiment(experimentId: string, updates: Partial<Experiment>): Promise<Experiment | null> {
  const url = getApiUrl(`/api/experiments/${experimentId}`);
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.experiment;
}

/**
 * Start experiment
 */
export async function startExperiment(experimentId: string): Promise<Experiment> {
  const url = getApiUrl(`/api/experiments/${experimentId}/start`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to start experiment: ${response.status}`);
  const data = await response.json();
  return data.experiment;
}

/**
 * Pause experiment
 */
export async function pauseExperiment(experimentId: string): Promise<Experiment> {
  const url = getApiUrl(`/api/experiments/${experimentId}/pause`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to pause experiment: ${response.status}`);
  const data = await response.json();
  return data.experiment;
}

/**
 * Complete experiment
 */
export async function completeExperiment(experimentId: string): Promise<Experiment> {
  const url = getApiUrl(`/api/experiments/${experimentId}/complete`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to complete experiment: ${response.status}`);
  const data = await response.json();
  return data.experiment;
}

/**
 * Analyze experiment results
 */
export async function analyzeExperiment(experimentId: string): Promise<{ results: ExperimentResults }> {
  const url = getApiUrl(`/api/experiments/${experimentId}/analyze`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to analyze experiment: ${response.status}`);
  return response.json();
}

/**
 * List experiments
 */
export async function listExperiments(filters: {
  status?: ExperimentStatus;
  type?: ExperimentType;
  limit?: number;
  offset?: number;
} = {}): Promise<{ experiments: Experiment[]; total: number }> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.type) params.set("type", filters.type);
  if (filters.limit) params.set("limit", filters.limit.toString());
  if (filters.offset) params.set("offset", filters.offset.toString());
  
  const url = getApiUrl(`/api/experiments?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to list experiments: ${response.status}`);
  return response.json();
}

/**
 * Get my experiments
 */
export async function getMyExperiments(status?: ExperimentStatus): Promise<Experiment[]> {
  const result = await listExperiments({ status });
  return result.experiments;
}

// ============================================================================
// ASSIGNMENTS
// ============================================================================

/**
 * Get variant assignment for current user
 */
export async function getMyVariantAssignment(experimentId: string, attributes: Record<string, unknown> = {}): Promise<{ variant: ExperimentVariant; isNewAssignment: boolean } | null> {
  const params = new URLSearchParams();
  if (Object.keys(attributes).length > 0) {
    params.set("attributes", JSON.stringify(attributes));
  }
  
  const url = getApiUrl(`/api/experiments/${experimentId}/assignment?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  if (!data.assigned) return null;
  return { variant: data.variant, isNewAssignment: data.isNewAssignment };
}

/**
 * Track experiment event
 */
export async function trackExperimentEvent(experimentId: string, eventName: string, eventValue?: number, eventProperties?: Record<string, unknown>, sessionId?: string): Promise<void> {
  const url = getApiUrl(`/api/experiments/${experimentId}/events`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ eventName, eventValue, eventProperties, sessionId })
  });
  
  if (!response.ok) throw new Error(`Failed to track event: ${response.status}`);
}

/**
 * Get experiment events
 */
export async function getExperimentEvents(_experimentId: string, _variantId?: string): Promise<ExperimentEvent[]> {
  // Would need dedicated endpoint
  return [];
}

// ============================================================================
// FEATURE FLAGS
// ============================================================================

/**
 * Create feature flag
 */
export async function createFeatureFlag(data: {
  key: string;
  name: string;
  description: string;
  type: "boolean" | "string" | "number" | "json";
  defaultValue: unknown;
  variants: Omit<FeatureFlagVariant, "id">[];
  targeting?: Partial<TargetingRules>;
  environments?: FeatureFlagEnvironment[];
  tags?: string[];
}): Promise<FeatureFlag> {
  const url = getApiUrl("/api/feature-flags");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create feature flag: ${response.status}`);
  const data_ = await response.json();
  return data_.flag;
}

/**
 * Get feature flag value
 */
export async function getFeatureFlagValue(key: string, environment: string = "production", attributes: Record<string, unknown> = {}): Promise<unknown> {
  const params = new URLSearchParams();
  params.set("environment", environment);
  if (Object.keys(attributes).length > 0) {
    params.set("attributes", JSON.stringify(attributes));
  }
  
  const url = getApiUrl(`/api/feature-flags/${key}?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.value;
}

/**
 * Evaluate multiple feature flags
 */
export async function evaluateFeatureFlags(keys: string[], environment: string = "production", attributes: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const url = getApiUrl("/api/feature-flags/evaluate");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ keys, environment, attributes })
  });
  
  if (!response.ok) return {};
  const data = await response.json();
  return data.values;
}

/**
 * Get feature flag value with type safety
 */
export async function getFeatureFlagBoolean(key: string, environment: string = "production", attributes: Record<string, unknown> = {}): Promise<boolean> {
  const value = await getFeatureFlagValue(key, environment, attributes);
  return Boolean(value);
}

export async function getFeatureFlagString(key: string, environment: string = "production", attributes: Record<string, unknown> = {}): Promise<string> {
  const value = await getFeatureFlagValue(key, environment, attributes);
  return String(value);
}

export async function getFeatureFlagNumber(key: string, environment: string = "production", attributes: Record<string, unknown> = {}): Promise<number> {
  const value = await getFeatureFlagValue(key, environment, attributes);
  return Number(value);
}

export async function getFeatureFlagJSON<T>(key: string, environment: string = "production", attributes: Record<string, unknown> = {}): Promise<T | null> {
  const value = await getFeatureFlagValue(key, environment, attributes);
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

// ============================================================================
// SEGMENTS
// ============================================================================

/**
 * Create experiment segment
 */
export async function createExperimentSegment(experimentId: string, name: string, definition: TargetingRules): Promise<ExperimentSegment> {
  const url = getApiUrl(`/api/experiments/${experimentId}/segments`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name, definition })
  });
  
  if (!response.ok) throw new Error(`Failed to create segment: ${response.status}`);
  const data = await response.json();
  return data.segment;
}

/**
 * Get experiment segments
 */
export async function getExperimentSegments(experimentId: string): Promise<ExperimentSegment[]> {
  const url = getApiUrl(`/api/experiments/${experimentId}/segments`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.segments || [];
}

// ============================================================================
// HOLDBACK EXPERIMENTS
// ============================================================================

/**
 * Create holdback experiment
 */
export async function createHoldbackExperiment(experimentId: string, holdbackPercentage: number, holdbackVariantId: string, durationDays: number = 90): Promise<HoldbackExperiment> {
  const url = getApiUrl(`/api/experiments/${experimentId}/holdback`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ holdbackPercentage, holdbackVariantId, durationDays })
  });
  
  if (!response.ok) throw new Error(`Failed to create holdback: ${response.status}`);
  const data = await response.json();
  return data.holdback;
}

// ============================================================================
// HOOKS & UTILITIES
// ============================================================================

/**
 * React hook for feature flag
 */
export function useFeatureFlag(key: string, defaultValue: unknown, _environment: string = "production"): unknown {
  // This would be implemented as a React hook
  // For now, return default value
  return defaultValue;
}

/**
 * React hook for experiment variant
 */
export function useExperimentVariant(experimentId: string, defaultVariant: ExperimentVariant | null = null): ExperimentVariant | null {
  // This would be implemented as a React hook
  return defaultVariant;
}

/**
 * Check if user is in experiment
 */
export function isInExperiment(assignment: { variant: ExperimentVariant } | null): boolean {
  return assignment !== null;
}

/**
 * Get variant config value
 */
export function getVariantConfig<T>(assignment: { variant: ExperimentVariant } | null, key: string, defaultValue: T): T {
  if (!assignment) return defaultValue;
  const value = assignment.variant.config[key];
  try {
    return value as T;
  } catch {
    return defaultValue;
  }
}

/**
 * Format experiment status for display
 */
export function formatExperimentStatus(status: ExperimentStatus): { label: string; color: string; icon: string } {
  const styles: Record<ExperimentStatus, { label: string; color: string; icon: string }> = {
    draft: { label: "Draft", color: "text-gray-600 bg-gray-50", icon: "📝" },
    running: { label: "Running", color: "text-green-600 bg-green-50", icon: "▶️" },
    paused: { label: "Paused", color: "text-yellow-600 bg-yellow-50", icon: "⏸️" },
    completed: { label: "Completed", color: "text-blue-600 bg-blue-50", icon: "✅" },
    archived: { label: "Archived", color: "text-gray-500 bg-gray-50", icon: "📦" }
  };
  return styles[status] || styles.draft;
}

/**
 * Format experiment type for display
 */
export function formatExperimentType(type: ExperimentType): string {
  const labels: Record<ExperimentType, string> = {
    ab_test: "A/B Test",
    multivariate: "Multivariate",
    feature_flag: "Feature Flag",
    gradual_rollout: "Gradual Rollout",
    holdback: "Holdback"
  };
  return labels[type] || type;
}

/**
 * Format variant type for display
 */
export function formatVariantType(type: VariantType): { label: string; color: string } {
  const styles: Record<VariantType, { label: string; color: string }> = {
    control: { label: "Control", color: "text-blue-600 bg-blue-50" },
    treatment: { label: "Treatment", color: "text-green-600 bg-green-50" }
  };
  return styles[type] || styles.control;
}

/**
 * Format conclusion for display
 */
export function formatConclusion(conclusion: ExperimentResults["conclusion"]): { label: string; color: string; icon: string } {
  const styles: Record<ExperimentResults["conclusion"], { label: string; color: string; icon: string }> = {
    variant_wins: { label: "Variant Wins", color: "text-green-600", icon: "🏆" },
    control_wins: { label: "Control Wins", color: "text-blue-600", icon: "🛡️" },
    inconclusive: { label: "Inconclusive", color: "text-yellow-600", icon: "❓" },
    no_difference: { label: "No Difference", color: "text-gray-600", icon: "➖" }
  };
  return styles[conclusion] || styles.inconclusive;
}

/**
 * Format metric type for display
 */
export function formatMetricType(type: MetricType): string {
  const labels: Record<MetricType, string> = {
    conversion: "Conversion Rate",
    revenue: "Revenue",
    engagement: "Engagement",
    retention: "Retention",
    custom: "Custom"
  };
  return labels[type] || type;
}

/**
 * Get significance color
 */
export function getSignificanceColor(pValue: number, threshold: number = 0.05): string {
  if (pValue < threshold) return "text-green-600";
  if (pValue < threshold * 2) return "text-yellow-600";
  return "text-red-600";
}

/**
 * Format p-value for display
 */
export function formatPValue(pValue: number): string {
  if (pValue < 0.001) return "p < 0.001";
  if (pValue < 0.01) return `p = ${pValue.toFixed(3)}`;
  return `p = ${pValue.toFixed(2)}`;
}

/**
 * Format lift for display
 */
export function formatLift(lift: number): string {
  const sign = lift >= 0 ? "+" : "";
  return `${sign}${lift.toFixed(1)}%`;
}

/**
 * Get confidence interval string
 */
export function formatConfidenceInterval(ci: [number, number]): string {
  return `[${(ci[0] * 100).toFixed(1)}%, ${(ci[1] * 100).toFixed(1)}%]`;
}

/**
 * Check if experiment is running
 */
export function isExperimentRunning(experiment: Experiment): boolean {
  return experiment.status === "running";
}

/**
 * Check if experiment is completed
 */
export function isExperimentCompleted(experiment: Experiment): boolean {
  return experiment.status === "completed";
}

/**
 * Get experiment duration
 */
export function getExperimentDuration(experiment: Experiment): number {
  if (!experiment.startedAt) return 0;
  const start = new Date(experiment.startedAt).getTime();
  const end = experiment.completedAt ? new Date(experiment.completedAt).getTime() : Date.now();
  return Math.floor((end - start) / (1000 * 60 * 60 * 24));
}

/**
 * Check if feature flag is enabled
 */
export function isFeatureEnabled(flag: FeatureFlag | null): boolean {
  if (!flag || !flag.isActive) return false;
  if (flag.type === "boolean") return Boolean(flag.defaultValue);
  return true;
}

/**
 * Get feature flag value with fallback
 */
export function getFeatureFlagValueOrDefault<T>(flag: FeatureFlag | null, defaultValue: T): T {
  if (!flag) return defaultValue;
  try {
    return flag.defaultValue as T;
  } catch {
    return defaultValue;
  }
}

export type {
};