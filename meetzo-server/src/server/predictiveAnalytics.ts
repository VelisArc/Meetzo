/**
 * Predictive Analytics & Behavioral Intelligence System
 * 
 * Features:
 * - User churn prediction & prevention
 * - Lifetime value (LTV) modeling
 * - Match success probability scoring
 * - Engagement forecasting
 * - Revenue prediction & optimization
 * - Feature adoption modeling
 * - A/B test analysis & auto-optimization
 * - Cohort analysis & retention curves
 * - Behavioral segmentation & clustering
 * - Anomaly detection (fraud, bots, abuse)
 * - Recommendation engine (content, matches, features)
 * - Personalization at scale
 * - Real-time scoring APIs
 * - Model monitoring & drift detection
 * - Feature store & experiment tracking
 * - Automated retraining pipelines
 * - Explainable AI for decisions
 * - Privacy-preserving ML (federated learning ready)
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type ModelType = 
  | "churn_prediction" 
  | "ltv_prediction" 
  | "match_success" 
  | "engagement_forecast" 
  | "revenue_prediction" 
  | "feature_adoption" 
  | "content_recommendation" 
  | "match_recommendation" 
  | "feature_recommendation" 
  | "anomaly_detection" 
  | "fraud_detection" 
  | "bot_detection" 
  | "abuse_detection" 
  | "personalization" 
  | "segmentation" 
  | "conversion_prediction" 
  | "upgrade_probability" 
  | "reactivation_probability";

export type ModelStatus = 
  | "training" 
  | "validating" 
  | "deployed" 
  | "deprecated" 
  | "failed" 
  | "archived";

export type PredictionHorizon = "1d" | "7d" | "30d" | "90d" | "180d" | "365d";

export interface MLModel {
  id: string;
  name: string;
  type: ModelType;
  version: string;
  status: ModelStatus;
  algorithm: string; // "xgboost" | "lightgbm" | "catboost" | "neural_network" | "logistic_regression" | "random_forest" | "ensemble"
  framework: string; // "sklearn" | "tensorflow" | "pytorch" | "onnx" | "custom"
  features: ModelFeature[];
  target: string;
  hyperparameters: Record<string, any>;
  metrics: ModelMetrics;
  trainingData: TrainingDataInfo;
  deployment: DeploymentInfo;
  monitoring: MonitoringConfig;
  explainability: ExplainabilityConfig;
  tags: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  deployedAt?: string;
  deprecatedAt?: string;
}

export interface ModelFeature {
  name: string;
  type: "numeric" | "categorical" | "text" | "datetime" | "embedding" | "derived";
  source: "user_profile" | "user_activity" | "user_interactions" | "content" | "matches" | "messages" | "payments" | "events" | "external" | "computed";
  description: string;
  importance?: number; // 0-1
  transformation?: string; // "log" | "sqrt" | "standardize" | "normalize" | "one_hot" | "target_encode" | "embedding"
  missingValueStrategy: "mean" | "median" | "mode" | "constant" | "drop" | "indicator";
  constantValue?: any;
}

export interface ModelMetrics {
  // Classification
  accuracy?: number;
  precision?: number;
  recall?: number;
  f1Score?: number;
  aucRoc?: number;
  aucPr?: number;
  logLoss?: number;
  // Regression
  mae?: number;
  mse?: number;
  rmse?: number;
  r2Score?: number;
  mape?: number;
  // Ranking
  ndcg?: number;
  map?: number;
  mrr?: number;
  // Business
  liftAtK?: Record<number, number>;
  calibrationError?: number;
  // Custom
  customMetrics?: Record<string, number>;
}

export interface TrainingDataInfo {
  startDate: string;
  endDate: string;
  sampleCount: number;
  positiveClassRatio?: number;
  featureCount: number;
  dataVersion: string;
  splitStrategy: "random" | "temporal" | "stratified" | "user_based";
  trainRatio: number;
  validationRatio: number;
  testRatio: number;
}

export interface DeploymentInfo {
  environment: "staging" | "production" | "canary" | "shadow";
  endpoint?: string;
  containerImage?: string;
  resources: { cpu: string; memory: string; gpu?: string };
  replicas: number;
  autoscaling: { minReplicas: number; maxReplicas: number; targetCPUUtilization: number };
  healthCheck: { path: string; intervalSeconds: number; timeoutSeconds: number };
  rollbackEnabled: boolean;
}

export interface MonitoringConfig {
  enabled: boolean;
  driftDetection: DriftDetectionConfig;
  performanceThresholds: PerformanceThreshold[];
  alerting: AlertingConfig;
  logging: LoggingConfig;
}

export interface DriftDetectionConfig {
  enabled: boolean;
  methods: ("psi" | "ks" | "chi2" | "wasserstein" | "custom")[];
  features: string[]; // empty = all
  threshold: number; // e.g., 0.1 for PSI
  frequency: "hourly" | "daily" | "weekly";
  referenceWindowDays: number;
  detectionWindowDays: number;
}

export interface PerformanceThreshold {
  metric: string;
  operator: ">=" | "<=" | ">" | "<" | "==" | "!=";
  threshold: number;
  severity: "warning" | "critical";
  windowMinutes: number;
}

export interface AlertingConfig {
  enabled: boolean;
  channels: ("email" | "slack" | "pagerduty" | "webhook")[];
  recipients: string[];
  cooldownMinutes: number;
  escalationPolicy?: string;
}

export interface LoggingConfig {
  level: "debug" | "info" | "warn" | "error";
  sampleRate: number; // 0-1
  includePredictions: boolean;
  includeFeatures: boolean;
  retentionDays: number;
}

export interface ExplainabilityConfig {
  enabled: boolean;
  methods: ("shap" | "lime" | "permutation" | "tree_interpreter" | "integrated_gradients")[];
  sampleSize: number;
  cacheExplanations: boolean;
  maxFeatures: number;
}

export interface PredictionRequest {
  modelId: string;
  userId: string;
  features: Record<string, any>;
  context?: PredictionContext;
  options?: PredictionOptions;
}

export interface PredictionContext {
  sessionId?: string;
  requestId?: string;
  source: "api" | "batch" | "realtime" | "scheduled";
  priority: "low" | "normal" | "high";
  timeoutMs?: number;
}

export interface PredictionOptions {
  returnExplanation?: boolean;
  returnConfidence?: boolean;
  returnFeatureImportance?: boolean;
  topK?: number;
  threshold?: number;
}

export interface PredictionResult {
  predictionId: string;
  modelId: string;
  modelVersion: string;
  userId: string;
  prediction: any; // varies by model type
  confidence: number; // 0-1
  percentile?: number; // 0-100
  explanation?: PredictionExplanation;
  featureImportance?: FeatureImportance[];
  processingTimeMs: number;
  timestamp: string;
  cached: boolean;
}

export interface PredictionExplanation {
  method: string;
  baseValue: number;
  contributions: FeatureContribution[];
  visualizationUrl?: string;
}

export interface FeatureContribution {
  feature: string;
  value: any;
  contribution: number; // positive or negative impact
  direction: "positive" | "negative" | "neutral";
}

export interface FeatureImportance {
  feature: string;
  importance: number; // 0-1
  rank: number;
}

export interface UserPredictionProfile {
  userId: string;
  predictions: Record<string, PredictionResult>; // modelId -> latest prediction
  scores: UserScores;
  segments: UserSegment[];
  riskFlags: RiskFlag[];
  opportunities: Opportunity[];
  lastUpdated: string;
}

export interface UserScores {
  churnRisk: number; // 0-1
  ltv: number; // predicted lifetime value in cents
  engagementScore: number; // 0-1
  matchSuccessProbability: number; // 0-1
  upgradeProbability: number; // 0-1
  reactivationProbability: number; // 0-1
  fraudRisk: number; // 0-1
  botProbability: number; // 0-1
  abuseRisk: number; // 0-1
}

export interface UserSegment {
  segmentId: string;
  name: string;
  type: "behavioral" | "demographic" | "value" | "lifecycle" | "custom";
  confidence: number; // 0-1
  matchedAt: string;
  attributes: Record<string, any>;
}

export interface RiskFlag {
  type: "churn" | "fraud" | "abuse" | "bot" | "payment" | "safety" | "compliance";
  severity: "low" | "medium" | "high" | "critical";
  score: number; // 0-1
  reasons: string[];
  detectedAt: string;
  expiresAt?: string;
}

export interface Opportunity {
  type: "upsell" | "cross_sell" | "engagement" | "retention" | "reactivation" | "referral" | "content" | "feature";
  score: number; // 0-1
  description: string;
  recommendedAction: string;
  estimatedValue: number; // cents
  confidence: number;
  context: Record<string, any>;
}

export interface CohortAnalysis {
  id: string;
  name: string;
  definition: CohortDefinition;
  size: number;
  metrics: CohortMetrics;
  retentionCurve: RetentionPoint[];
  revenueCurve: RevenuePoint[];
  engagementCurve: EngagementPoint[];
  comparedTo?: string; // baseline cohort ID
  generatedAt: string;
}

export interface CohortDefinition {
  type: "acquisition" | "behavioral" | "demographic" | "feature" | "custom";
  criteria: Record<string, any>;
  startDate: string;
  endDate?: string;
}

export interface CohortMetrics {
  totalUsers: number;
  activeUsers: number;
  retentionRate: number;
  avgLTV: number;
  avgRevenue: number;
  avgEngagement: number;
  churnRate: number;
  upgradeRate: number;
}

export interface RetentionPoint {
  period: number; // days/weeks/months since cohort start
  retainedUsers: number;
  retentionRate: number;
  cumulativeRevenue: number;
}

export interface RevenuePoint {
  period: number;
  revenue: number; // cents
  payingUsers: number;
  arpu: number; // average revenue per user
  arppu: number; // average revenue per paying user
}

export interface EngagementPoint {
  period: number;
  avgSessions: number;
  avgSessionDuration: number; // minutes
  avgActions: number;
  featureAdoption: Record<string, number>;
}

export interface ABTest {
  id: string;
  name: string;
  description: string;
  hypothesis: string;
  status: "draft" | "running" | "paused" | "completed" | "archived";
  type: "client_side" | "server_side" | "feature_flag" | "ml_model";
  variants: ABTestVariant[];
  targeting: ABTestTargeting;
  metrics: ABTestMetric[];
  results?: ABTestResults;
  schedule: ABTestSchedule;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ABTestVariant {
  id: string;
  name: string;
  description: string;
  allocation: number; // percentage 0-100
  config: Record<string, any>;
  isControl: boolean;
}

export interface ABTestTargeting {
  userSegments?: string[]; // segment IDs
  percentage: number; // 0-100
  conditions: TargetingCondition[];
  excludedUsers?: string[];
  includedUsers?: string[];
}

export interface TargetingCondition {
  field: string;
  operator: "==" | "!=" | ">" | ">=" | "<" | "<=" | "in" | "not_in" | "contains" | "not_contains" | "exists" | "not_exists";
  value: any;
}

export interface ABTestMetric {
  id: string;
  name: string;
  type: "conversion" | "revenue" | "engagement" | "retention" | "custom";
  numerator: string; // event name
  denominator?: string; // event name for rate metrics
  direction: "increase" | "decrease" | "any";
  minimumDetectableEffect: number; // percentage
  statisticalSignificance: number; // e.g., 0.95
  power: number; // e.g., 0.8
}

export interface ABTestSchedule {
  startDate: string;
  endDate?: string;
  maxDurationDays?: number;
  minSampleSizePerVariant: number;
  autoStop: AutoStopConfig;
}

export interface AutoStopConfig {
  enabled: boolean;
  earlyStopping: boolean;
  futilityStopping: boolean;
  significanceThreshold: number;
  minDurationDays: number;
}

export interface ABTestResults {
  status: "significant" | "not_significant" | "inconclusive" | "running";
  winnerVariantId?: string;
  confidenceLevel: number;
  pValue: number;
  effectSize: number; // percentage lift
  variantResults: VariantResult[];
  sampleSizes: Record<string, number>;
  analyzedAt: string;
}

export interface VariantResult {
  variantId: string;
  sampleSize: number;
  conversions: number;
  conversionRate: number;
  revenue: number; // cents
  avgRevenuePerUser: number; // cents
  confidenceInterval: [number, number];
  pValue: number;
  isSignificant: boolean;
  lift: number; // vs control
}

export interface FeatureStore {
  entities: FeatureEntity[];
  featureViews: FeatureView[];
  featureServices: FeatureService[];
}

export interface FeatureEntity {
  name: string;
  description: string;
  joinKeys: string[];
  createdAt: string;
  updatedAt: string;
}

export interface FeatureView {
  name: string;
  entity: string;
  features: FeatureDefinition[];
  source: FeatureSource;
  ttl?: string; // e.g., "24h"
  online: boolean;
  tags: Record<string, string>;
  createdAt: string;
  updatedAt: string;
}

export interface FeatureDefinition {
  name: string;
  dtype: "int32" | "int64" | "float32" | "float64" | "string" | "bool" | "bytes" | "array" | "struct";
  description: string;
  defaultValue?: any;
  tags: Record<string, string>;
}

export interface FeatureSource {
  type: "batch" | "stream" | "request";
  query?: string; // SQL for batch
  streamTopic?: string; // Kafka topic for stream
  requestSchema?: Record<string, any>; // for request-time features
  timestampField: string;
  createdTimestampField?: string;
}

export interface FeatureService {
  name: string;
  featureViews: string[];
  loggingConfig?: { enabled: boolean; sampleRate: number };
  createdAt: string;
  updatedAt: string;
}

export interface Experiment {
  id: string;
  name: string;
  description: string;
  modelId?: string;
  abTestId?: string;
  status: "planned" | "running" | "completed" | "failed" | "archived";
  hypothesis: string;
  successCriteria: ExperimentSuccessCriteria;
  tracking: ExperimentTracking;
  artifacts: ExperimentArtifact[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ExperimentSuccessCriteria {
  primaryMetric: string;
  minimumImprovement: number; // percentage
  statisticalSignificance: number;
  guardrailMetrics: GuardrailMetric[];
}

export interface GuardrailMetric {
  metric: string;
  maxDegradation: number; // percentage
}

export interface ExperimentTracking {
  mlflow?: { experimentId: string; runId: string };
  wandb?: { project: string; runId: string };
  custom?: Record<string, any>;
}

export interface ExperimentArtifact {
  id: string;
  type: "model" | "dataset" | "plot" | "report" | "notebook" | "config";
  name: string;
  url: string;
  sizeBytes: number;
  metadata: Record<string, any>;
  createdAt: string;
}

// ============================================================================
// Predictive Analytics Engine
// ============================================================================

class PredictiveAnalyticsEngine {
  private modelCache: Map<string, MLModel> = new Map();
  private predictionCache: Map<string, PredictionResult> = new Map(); // key: "modelId|userId|featureHash"
  private userProfileCache: Map<string, UserPredictionProfile> = new Map();
  private cohortCache: Map<string, CohortAnalysis> = new Map();
  private abTestCache: Map<string, ABTest> = new Map();
  private featureStoreCache: FeatureStore = { entities: [], featureViews: [], featureServices: [] };
  private experimentCache: Map<string, Experiment> = new Map();

  // Feature computation functions (registered)
  private featureComputers: Map<string, (userId: string) => Promise<any>> = new Map();

  constructor() {
    this.registerDefaultFeatureComputers();
  }

  private registerDefaultFeatureComputers(): void {
    // User profile features
    this.registerFeatureComputer("profile_completeness", async (userId) => this.computeProfileCompleteness(userId));
    this.registerFeatureComputer("account_age_days", async (userId) => this.computeAccountAge(userId));
    this.registerFeatureComputer("verification_level", async (userId) => this.computeVerificationLevel(userId));
    
    // Activity features
    this.registerFeatureComputer("sessions_last_7d", async (userId) => this.computeSessions(userId, 7));
    this.registerFeatureComputer("sessions_last_30d", async (userId) => this.computeSessions(userId, 30));
    this.registerFeatureComputer("avg_session_duration", async (userId) => this.computeAvgSessionDuration(userId));
    this.registerFeatureComputer("days_since_last_active", async (userId) => this.computeDaysSinceLastActive(userId));
    
    // Interaction features
    this.registerFeatureComputer("matches_last_30d", async (userId) => this.computeMatches(userId, 30));
    this.registerFeatureComputer("messages_sent_last_30d", async (userId) => this.computeMessagesSent(userId, 30));
    this.registerFeatureComputer("messages_received_last_30d", async (userId) => this.computeMessagesReceived(userId, 30));
    this.registerFeatureComputer("response_rate", async (userId) => this.computeResponseRate(userId));
    this.registerFeatureComputer("avg_response_time_hours", async (userId) => this.computeAvgResponseTime(userId));
    this.registerFeatureComputer("conversation_depth_avg", async (userId) => this.computeConversationDepth(userId));
    
    // Payment features
    this.registerFeatureComputer("total_spend_cents", async (userId) => this.computeTotalSpend(userId));
    this.registerFeatureComputer("purchase_count", async (userId) => this.computePurchaseCount(userId));
    this.registerFeatureComputer("subscription_active", async (userId) => this.computeSubscriptionActive(userId));
    this.registerFeatureComputer("subscription_tier", async (userId) => this.computeSubscriptionTier(userId));
    this.registerFeatureComputer("ltv_estimate", async (userId) => this.computeLTVEstimate(userId));
    
    // Behavioral features
    this.registerFeatureComputer("feature_adoption_count", async (userId) => this.computeFeatureAdoption(userId));
    this.registerFeatureComputer("content_consumption_rate", async (userId) => this.computeContentConsumption(userId));
    this.registerFeatureComputer("social_engagement_score", async (userId) => this.computeSocialEngagement(userId));
    this.registerFeatureComputer("profile_views_received", async (userId) => this.computeProfileViewsReceived(userId));
    this.registerFeatureComputer("match_rate", async (userId) => this.computeMatchRate(userId));
    
    // Risk features
    this.registerFeatureComputer("report_count", async (userId) => this.computeReportCount(userId));
    this.registerFeatureComputer("block_count", async (userId) => this.computeBlockCount(userId));
    this.registerFeatureComputer("suspicious_activity_score", async (userId) => this.computeSuspiciousActivity(userId));
  }

  registerFeatureComputer(name: string, fn: (userId: string) => Promise<any>): void {
    this.featureComputers.set(name, fn);
  }

  // ============================================================================
  // Model Management
  // ============================================================================

  async registerModel(model: Omit<MLModel, "id" | "createdAt" | "updatedAt">): Promise<MLModel> {
    const id = `model_${uuidv4()}`;
    const now = nowIso();

    const fullModel: MLModel = {
      ...model,
      id,
      createdAt: now,
      updatedAt: now,
    };

    this.modelCache.set(id, fullModel);
    await this.persistModel(fullModel);

    return fullModel;
  }

  async deployModel(modelId: string, environment: DeploymentInfo["environment"] = "staging"): Promise<MLModel | null> {
    const model = this.modelCache.get(modelId);
    if (!model) return null;

    model.status = "deployed";
    model.deployment.environment = environment;
    model.deployedAt = nowIso();
    model.updatedAt = nowIso();

    // In production: deploy to Kubernetes, Vertex AI, SageMaker, etc.
    console.log(`[MODEL DEPLOY] Deploying ${model.name} v${model.version} to ${environment}`);

    await this.persistModel(model);
    return model;
  }

  async getModel(modelId: string): Promise<MLModel | null> {
    let model = this.modelCache.get(modelId);
    if (!model) {
      model = await this.loadModel(modelId);
      if (model) this.modelCache.set(modelId, model);
    }
    return model || null;
  }

  async listModels(filters: { type?: ModelType; status?: ModelStatus; tags?: string[] } = {}): Promise<MLModel[]> {
    let models = Array.from(this.modelCache.values());

    if (filters.type) {
      models = models.filter(m => m.type === filters.type);
    }
    if (filters.status) {
      models = models.filter(m => m.status === filters.status);
    }
    if (filters.tags && filters.tags.length > 0) {
      models = models.filter(m => filters.tags!.some(t => m.tags.includes(t)));
    }

    return models.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }

  // ============================================================================
  // Prediction API
  // ============================================================================

  async predict(request: PredictionRequest): Promise<PredictionResult> {
    const model = await this.getModel(request.modelId);
    if (!model) throw new Error("Model not found");
    if (model.status !== "deployed") throw new Error("Model not deployed");

    // Check cache
    const featureHash = this.hashFeatures(request.features);
    const cacheKey = `${request.modelId}|${request.userId}|${featureHash}`;
    const cached = this.predictionCache.get(cacheKey);
    if (cached && request.options?.threshold === undefined) {
      return { ...cached, cached: true };
    }

    const startTime = Date.now();

    // Compute missing features
    const features = await this.computeFeatures(request.userId, model.features, request.features);

    // Run prediction (mock - in production call model endpoint)
    const prediction = await this.runPrediction(model, features);

    const result: PredictionResult = {
      predictionId: `pred_${uuidv4()}`,
      modelId: model.id,
      modelVersion: model.version,
      userId: request.userId,
      prediction: prediction.value,
      confidence: prediction.confidence,
      percentile: prediction.percentile,
      explanation: request.options?.returnExplanation ? await this.generateExplanation(model, features, prediction.value) : undefined,
      featureImportance: request.options?.returnFeatureImportance ? await this.getFeatureImportance(model, features) : undefined,
      processingTimeMs: Date.now() - startTime,
      timestamp: nowIso(),
      cached: false,
    };

    this.predictionCache.set(cacheKey, result);
    await this.updateUserProfile(request.userId, result);

    return result;
  }

  async batchPredict(modelId: string, userIds: string[], options?: PredictionOptions): Promise<PredictionResult[]> {
    const results: PredictionResult[] = [];
    
    // Process in batches of 100
    for (let i = 0; i < userIds.length; i += 100) {
      const batch = userIds.slice(i, i + 100);
      const batchResults = await Promise.all(
        batch.map(userId => this.predict({ modelId, userId, features: {}, options }))
      );
      results.push(...batchResults);
    }
    
    return results;
  }

  private async computeFeatures(userId: string, modelFeatures: ModelFeature[], providedFeatures: Record<string, any>): Promise<Record<string, any>> {
    const features = { ...providedFeatures };

    for (const mf of modelFeatures) {
      if (features[mf.name] !== undefined) continue;

      const computer = this.featureComputers.get(mf.name);
      if (computer) {
        try {
          features[mf.name] = await computer(userId);
        } catch (error) {
          // Apply missing value strategy
          features[mf.name] = this.applyMissingValueStrategy(mf);
        }
      } else {
        features[mf.name] = this.applyMissingValueStrategy(mf);
      }
    }

    // Apply transformations
    for (const mf of modelFeatures) {
      if (mf.transformation && features[mf.name] !== undefined) {
        features[mf.name] = this.applyTransformation(features[mf.name], mf.transformation);
      }
    }

    return features;
  }

  private applyMissingValueStrategy(feature: ModelFeature): any {
    switch (feature.missingValueStrategy) {
      case "constant": return feature.constantValue ?? 0;
      case "mean": return 0; // Would use training mean
      case "median": return 0;
      case "mode": return feature.type === "categorical" ? "unknown" : 0;
      case "drop": return null;
      case "indicator": return { _missing: true };
      default: return 0;
    }
  }

  private applyTransformation(value: any, transformation: string): any {
    if (value === null || value === undefined) return value;
    
    switch (transformation) {
      case "log": return value > 0 ? Math.log(value) : 0;
      case "sqrt": return value >= 0 ? Math.sqrt(value) : 0;
      case "standardize": return value; // Would use training mean/std
      case "normalize": return value; // Would use training min/max
      case "one_hot": return value; // Handled by model
      case "target_encode": return value; // Would use training mapping
      case "embedding": return value; // Handled by model
      default: return value;
    }
  }

  private async runPrediction(model: MLModel, features: Record<string, any>): Promise<{ value: any; confidence: number; percentile?: number }> {
    // Mock prediction - in production: call model endpoint
    await new Promise(resolve => setTimeout(resolve, 5 + Math.random() * 20));

    // Generate mock predictions based on model type
    switch (model.type) {
      case "churn_prediction":
        return { value: Math.random(), confidence: 0.85, percentile: Math.floor(Math.random() * 100) };
      case "ltv_prediction":
        return { value: Math.round(5000 + Math.random() * 50000), confidence: 0.75, percentile: Math.floor(Math.random() * 100) };
      case "match_success":
        return { value: Math.random(), confidence: 0.8, percentile: Math.floor(Math.random() * 100) };
      case "engagement_forecast":
        return { value: { next7d: Math.random(), next30d: Math.random() }, confidence: 0.78 };
      case "revenue_prediction":
        return { value: Math.round(1000 + Math.random() * 10000), confidence: 0.72 };
      case "upgrade_probability":
        return { value: Math.random(), confidence: 0.82 };
      case "reactivation_probability":
        return { value: Math.random(), confidence: 0.7 };
      case "fraud_detection":
        return { value: Math.random() < 0.05, confidence: 0.95 };
      case "bot_detection":
        return { value: Math.random() < 0.02, confidence: 0.9 };
      case "abuse_detection":
        return { value: Math.random() < 0.03, confidence: 0.88 };
      case "content_recommendation":
        return { value: ["content_1", "content_2", "content_3"], confidence: 0.8 };
      case "match_recommendation":
        return { value: ["user_1", "user_2", "user_3"], confidence: 0.85 };
      case "feature_recommendation":
        return { value: ["feature_a", "feature_b"], confidence: 0.75 };
      case "personalization":
        return { value: { theme: "dark", density: "comfortable" }, confidence: 0.9 };
      case "segmentation":
        return { value: "high_value_engaged", confidence: 0.88 };
      default:
        return { value: Math.random(), confidence: 0.5 };
    }
  }

  private async generateExplanation(model: MLModel, features: Record<string, any>, prediction: any): Promise<PredictionExplanation> {
    // Mock SHAP explanation
    const contributions: FeatureContribution[] = Object.entries(features)
      .slice(0, 10)
      .map(([feature, value]) => ({
        feature,
        value,
        contribution: (Math.random() - 0.5) * 2,
        direction: (Math.random() > 0.5 ? "positive" : "negative") as "positive" | "negative",
      }))
      .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));

    return {
      method: "shap",
      baseValue: 0.5,
      contributions,
      visualizationUrl: `https://explanations.meetzo.online/${model.id}/${Date.now()}`,
    };
  }

  private async getFeatureImportance(model: MLModel, features: Record<string, any>): Promise<FeatureImportance[]> {
    return model.features
      .filter(f => f.importance !== undefined)
      .sort((a, b) => (b.importance || 0) - (a.importance || 0))
      .slice(0, 20)
      .map((f, i) => ({
        feature: f.name,
        importance: f.importance || 0,
        rank: i + 1,
      }));
  }

  private async updateUserProfile(userId: string, prediction: PredictionResult): Promise<void> {
    let profile = this.userProfileCache.get(userId);
    if (!profile) {
      profile = await this.loadUserProfile(userId);
      if (!profile) {
        profile = this.createEmptyProfile(userId);
      }
    }

    profile.predictions[prediction.modelId] = prediction;
    profile.lastUpdated = nowIso();

    // Update scores based on prediction type
    this.updateProfileScores(profile, prediction);

    this.userProfileCache.set(userId, profile);
    await this.persistUserProfile(profile);
  }

  /** Public accessor: fetch or lazily create the cached prediction profile for a user. */
  async getUserPredictionProfile(userId: string): Promise<UserPredictionProfile> {
    let profile = this.userProfileCache.get(userId);
    if (!profile) {
      profile = (await this.loadUserProfile(userId)) ?? this.createEmptyProfile(userId);
    }
    return profile;
  }

  private updateProfileScores(profile: UserPredictionProfile, prediction: PredictionResult): void {
    const model = this.modelCache.get(prediction.modelId);
    if (!model) return;

    switch (model.type) {
      case "churn_prediction":
        profile.scores.churnRisk = typeof prediction.prediction === "number" ? prediction.prediction : 0.5;
        break;
      case "ltv_prediction":
        profile.scores.ltv = typeof prediction.prediction === "number" ? prediction.prediction : 0;
        break;
      case "match_success":
        profile.scores.matchSuccessProbability = typeof prediction.prediction === "number" ? prediction.prediction : 0.5;
        break;
      case "upgrade_probability":
        profile.scores.upgradeProbability = typeof prediction.prediction === "number" ? prediction.prediction : 0;
        break;
      case "reactivation_probability":
        profile.scores.reactivationProbability = typeof prediction.prediction === "number" ? prediction.prediction : 0;
        break;
      case "fraud_detection":
        profile.scores.fraudRisk = prediction.prediction === true ? 0.9 : 0.1;
        break;
      case "bot_detection":
        profile.scores.botProbability = prediction.prediction === true ? 0.9 : 0.1;
        break;
      case "abuse_detection":
        profile.scores.abuseRisk = prediction.prediction === true ? 0.9 : 0.1;
        break;
    }

    // Update risk flags
    this.updateRiskFlags(profile);
    
    // Update opportunities
    this.updateOpportunities(profile);
  }

  private updateRiskFlags(profile: UserPredictionProfile): void {
    profile.riskFlags = [];

    if (profile.scores.churnRisk > 0.7) {
      profile.riskFlags.push({
        type: "churn",
        severity: profile.scores.churnRisk > 0.9 ? "critical" : "high",
        score: profile.scores.churnRisk,
        reasons: ["High churn probability predicted"],
        detectedAt: nowIso(),
      });
    }

    if (profile.scores.fraudRisk > 0.5) {
      profile.riskFlags.push({
        type: "fraud",
        severity: profile.scores.fraudRisk > 0.8 ? "critical" : "high",
        score: profile.scores.fraudRisk,
        reasons: ["Elevated fraud risk detected"],
        detectedAt: nowIso(),
      });
    }

    if (profile.scores.botProbability > 0.5) {
      profile.riskFlags.push({
        type: "bot",
        severity: "high",
        score: profile.scores.botProbability,
        reasons: ["Bot-like behavior detected"],
        detectedAt: nowIso(),
      });
    }

    if (profile.scores.abuseRisk > 0.5) {
      profile.riskFlags.push({
        type: "abuse",
        severity: "high",
        score: profile.scores.abuseRisk,
        reasons: ["Potential abuse patterns detected"],
        detectedAt: nowIso(),
      });
    }
  }

  private updateOpportunities(profile: UserPredictionProfile): void {
    profile.opportunities = [];

    if (profile.scores.upgradeProbability > 0.6) {
      profile.opportunities.push({
        type: "upsell",
        score: profile.scores.upgradeProbability,
        description: "User likely to upgrade to premium",
        recommendedAction: "Show premium upgrade offer",
        estimatedValue: 2999, // $29.99/month
        confidence: profile.scores.upgradeProbability,
        context: {},
      });
    }

    if (profile.scores.churnRisk > 0.5 && profile.scores.ltv > 10000) {
      profile.opportunities.push({
        type: "retention",
        score: profile.scores.churnRisk,
        description: "High-value user at risk of churning",
        recommendedAction: "Send personalized retention offer",
        estimatedValue: profile.scores.ltv,
        confidence: 0.8,
        context: { ltv: profile.scores.ltv },
      });
    }

    if (profile.scores.reactivationProbability > 0.5) {
      profile.opportunities.push({
        type: "reactivation",
        score: profile.scores.reactivationProbability,
        description: "Dormant user likely to reactivate",
        recommendedAction: "Send re-engagement campaign",
        estimatedValue: 5000,
        confidence: profile.scores.reactivationProbability,
        context: {},
      });
    }

    if (profile.scores.matchSuccessProbability > 0.7) {
      profile.opportunities.push({
        type: "engagement",
        score: profile.scores.matchSuccessProbability,
        description: "User has high match potential",
        recommendedAction: "Boost profile visibility",
        estimatedValue: 2000,
        confidence: profile.scores.matchSuccessProbability,
        context: {},
      });
    }
  }

  private createEmptyProfile(userId: string): UserPredictionProfile {
    return {
      userId,
      predictions: {},
      scores: {
        churnRisk: 0,
        ltv: 0,
        engagementScore: 0,
        matchSuccessProbability: 0,
        upgradeProbability: 0,
        reactivationProbability: 0,
        fraudRisk: 0,
        botProbability: 0,
        abuseRisk: 0,
      },
      segments: [],
      riskFlags: [],
      opportunities: [],
      lastUpdated: nowIso(),
    };
  }

  // ============================================================================
  // Cohort Analysis
  // ============================================================================

  async createCohortAnalysis(definition: CohortDefinition, name: string): Promise<CohortAnalysis> {
    const id = `cohort_${uuidv4()}`;
    const now = nowIso();

    // In production: query data warehouse
    const cohort: CohortAnalysis = {
      id,
      name,
      definition,
      size: Math.floor(Math.random() * 10000) + 1000,
      metrics: {
        totalUsers: 0,
        activeUsers: 0,
        retentionRate: 0,
        avgLTV: 0,
        avgRevenue: 0,
        avgEngagement: 0,
        churnRate: 0,
        upgradeRate: 0,
      },
      retentionCurve: this.generateMockRetentionCurve(),
      revenueCurve: this.generateMockRevenueCurve(),
      engagementCurve: this.generateMockEngagementCurve(),
      generatedAt: now,
    };

    this.cohortCache.set(id, cohort);
    await this.persistCohort(cohort);

    return cohort;
  }

  private generateMockRetentionCurve(): RetentionPoint[] {
    return [
      { period: 0, retainedUsers: 1000, retentionRate: 1.0, cumulativeRevenue: 0 },
      { period: 1, retainedUsers: 850, retentionRate: 0.85, cumulativeRevenue: 5000 },
      { period: 7, retainedUsers: 650, retentionRate: 0.65, cumulativeRevenue: 25000 },
      { period: 14, retainedUsers: 520, retentionRate: 0.52, cumulativeRevenue: 45000 },
      { period: 30, retainedUsers: 400, retentionRate: 0.40, cumulativeRevenue: 80000 },
      { period: 60, retainedUsers: 300, retentionRate: 0.30, cumulativeRevenue: 120000 },
      { period: 90, retainedUsers: 250, retentionRate: 0.25, cumulativeRevenue: 150000 },
    ];
  }

  private generateMockRevenueCurve(): RevenuePoint[] {
    return [
      { period: 1, revenue: 5000, payingUsers: 50, arpu: 500, arppu: 10000 },
      { period: 7, revenue: 25000, payingUsers: 120, arpu: 2500, arppu: 20833 },
      { period: 14, revenue: 45000, payingUsers: 180, arpu: 4500, arppu: 25000 },
      { period: 30, revenue: 80000, payingUsers: 250, arpu: 8000, arppu: 32000 },
      { period: 60, revenue: 120000, payingUsers: 300, arpu: 12000, arppu: 40000 },
      { period: 90, revenue: 150000, payingUsers: 320, arpu: 15000, arppu: 46875 },
    ];
  }

  private generateMockEngagementCurve(): EngagementPoint[] {
    return [
      { period: 1, avgSessions: 3.2, avgSessionDuration: 12, avgActions: 15, featureAdoption: { chat: 0.9, matches: 0.7, profile: 0.8 } },
      { period: 7, avgSessions: 2.8, avgSessionDuration: 10, avgActions: 12, featureAdoption: { chat: 0.85, matches: 0.6, profile: 0.7, video: 0.3 } },
      { period: 14, avgSessions: 2.5, avgSessionDuration: 9, avgActions: 10, featureAdoption: { chat: 0.8, matches: 0.55, profile: 0.65, video: 0.25, events: 0.15 } },
      { period: 30, avgSessions: 2.0, avgSessionDuration: 8, avgActions: 8, featureAdoption: { chat: 0.75, matches: 0.5, profile: 0.6, video: 0.2, events: 0.1 } },
    ];
  }

  async getCohortAnalysis(cohortId: string): Promise<CohortAnalysis | null> {
    let cohort = this.cohortCache.get(cohortId);
    if (!cohort) {
      cohort = await this.loadCohort(cohortId);
      if (cohort) this.cohortCache.set(cohortId, cohort);
    }
    return cohort || null;
  }

  // ============================================================================
  // A/B Testing
  // ============================================================================

  async createABTest(test: Omit<ABTest, "id" | "createdAt" | "updatedAt" | "results" | "startedAt" | "completedAt">): Promise<ABTest> {
    const id = `abtest_${uuidv4()}`;
    const now = nowIso();

    const fullTest: ABTest = {
      ...test,
      id,
      results: undefined,
      createdAt: now,
      updatedAt: now,
    };

    this.abTestCache.set(id, fullTest);
    await this.persistABTest(fullTest);

    return fullTest;
  }

  async startABTest(testId: string): Promise<ABTest | null> {
    const test = this.abTestCache.get(testId);
    if (!test || test.status !== "draft") return null;

    test.status = "running";
    test.startedAt = nowIso();
    test.updatedAt = nowIso();

    await this.persistABTest(test);
    return test;
  }

  async getABTestVariant(testId: string, userId: string): Promise<ABTestVariant | null> {
    const test = this.abTestCache.get(testId);
    if (!test || test.status !== "running") return null;

    // Check targeting
    if (!this.userMatchesTargeting(userId, test.targeting)) return null;

    // Deterministic assignment based on user ID
    const hash = Number(this.hashString(`${testId}|${userId}`)) % 100;
    let cumulative = 0;

    for (const variant of test.variants) {
      cumulative += variant.allocation;
      if (hash < cumulative) {
        return variant;
      }
    }

    return test.variants[0]; // fallback
  }

  private userMatchesTargeting(userId: string, targeting: ABTestTargeting): boolean {
    // In production: check user segments, conditions, etc.
    return Math.random() * 100 < targeting.percentage;
  }

  async recordABTestEvent(testId: string, variantId: string, userId: string, eventName: string, value?: number): Promise<void> {
    // In production: send to analytics pipeline
    console.log(`[AB TEST EVENT] ${testId} | ${variantId} | ${userId} | ${eventName} | ${value || 1}`);
  }

  async analyzeABTest(testId: string): Promise<ABTestResults | null> {
    const test = this.abTestCache.get(testId);
    if (!test || test.status !== "running") return null;

    // Mock analysis - in production: statistical analysis
    const controlVariant = test.variants.find(v => v.isControl);
    const treatmentVariants = test.variants.filter(v => !v.isControl);

    if (!controlVariant) return null;

    const variantResults: VariantResult[] = test.variants.map(v => ({
      variantId: v.id,
      sampleSize: Math.floor(1000 + Math.random() * 5000),
      conversions: Math.floor(50 + Math.random() * 500),
      conversionRate: 0.05 + Math.random() * 0.15,
      revenue: Math.floor(10000 + Math.random() * 100000),
      avgRevenuePerUser: 500 + Math.random() * 5000,
      confidenceInterval: [0.04, 0.08] as [number, number],
      pValue: Math.random() * 0.1,
      isSignificant: Math.random() > 0.5,
      lift: v.isControl ? 0 : (Math.random() - 0.3) * 50,
    }));

    const winner = treatmentVariants.find(v => {
      const vr = variantResults.find(r => r.variantId === v.id);
      return vr?.isSignificant && vr.lift > 0;
    });

    const results: ABTestResults = {
      status: winner ? "significant" : "not_significant",
      winnerVariantId: winner?.id,
      confidenceLevel: 0.95,
      pValue: Math.random() * 0.1,
      effectSize: winner ? variantResults.find(r => r.variantId === winner!.id)?.lift || 0 : 0,
      variantResults,
      sampleSizes: Object.fromEntries(variantResults.map(r => [r.variantId, r.sampleSize])),
      analyzedAt: nowIso(),
    };

    test.results = results;
    test.status = "completed";
    test.completedAt = nowIso();
    test.updatedAt = nowIso();

    await this.persistABTest(test);
    return results;
  }

  // ============================================================================
  // Feature Store
  // ============================================================================

  async registerFeatureEntity(entity: Omit<FeatureEntity, "createdAt" | "updatedAt">): Promise<FeatureEntity> {
    const fullEntity: FeatureEntity = {
      ...entity,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    this.featureStoreCache.entities.push(fullEntity);
    await this.persistFeatureEntity(fullEntity);
    return fullEntity;
  }

  async registerFeatureView(view: Omit<FeatureView, "createdAt" | "updatedAt">): Promise<FeatureView> {
    const fullView: FeatureView = {
      ...view,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    this.featureStoreCache.featureViews.push(fullView);
    await this.persistFeatureView(fullView);
    return fullView;
  }

  async getOnlineFeatures(entityId: string, entityValue: string, featureViewNames: string[]): Promise<Record<string, any>> {
    const features: Record<string, any> = {};

    for (const viewName of featureViewNames) {
      const view = this.featureStoreCache.featureViews.find(v => v.name === viewName);
      if (!view || !view.online) continue;

      // In production: fetch from online store (Redis, DynamoDB, etc.)
      // Mock: compute on-demand
      for (const feature of view.features) {
        const computer = this.featureComputers.get(feature.name);
        if (computer) {
          try {
            features[feature.name] = await computer(entityValue);
          } catch {
            features[feature.name] = feature.defaultValue;
          }
        } else {
          features[feature.name] = feature.defaultValue;
        }
      }
    }

    return features;
  }

  // ============================================================================
  // Experiments
  // ============================================================================

  async createExperiment(experiment: Omit<Experiment, "id" | "createdAt" | "updatedAt" | "artifacts" | "startedAt" | "completedAt">): Promise<Experiment> {
    const id = `exp_${uuidv4()}`;
    const now = nowIso();

    const fullExperiment: Experiment = {
      ...experiment,
      id,
      artifacts: [],
      createdAt: now,
      updatedAt: now,
    };

    this.experimentCache.set(id, fullExperiment);
    await this.persistExperiment(fullExperiment);

    return fullExperiment;
  }

  async logExperimentArtifact(experimentId: string, artifact: Omit<ExperimentArtifact, "id" | "createdAt">): Promise<ExperimentArtifact> {
    const experiment = this.experimentCache.get(experimentId);
    if (!experiment) throw new Error("Experiment not found");

    const fullArtifact: ExperimentArtifact = {
      ...artifact,
      id: `artifact_${uuidv4()}`,
      createdAt: nowIso(),
    };

    experiment.artifacts.push(fullArtifact);
    experiment.updatedAt = nowIso();
    await this.persistExperiment(experiment);

    return fullArtifact;
  }

  // ============================================================================
  // Utility Methods
  // ============================================================================

  private hashFeatures(features: Record<string, any>): string {
    const str = JSON.stringify(features, Object.keys(features).sort());
    return String(this.hashString(str));
  }

  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash);
  }

  // Feature Computations (Mock implementations)
  private async computeProfileCompleteness(userId: string): Promise<number> { return 0.7 + Math.random() * 0.3; }
  private async computeAccountAge(userId: string): Promise<number> { return Math.floor(Math.random() * 1000); }
  private async computeVerificationLevel(userId: string): Promise<number> { return Math.floor(Math.random() * 4); }
  private async computeSessions(userId: string, days: number): Promise<number> { return Math.floor(Math.random() * 50); }
  private async computeAvgSessionDuration(userId: string): Promise<number> { return 5 + Math.random() * 20; }
  private async computeDaysSinceLastActive(userId: string): Promise<number> { return Math.floor(Math.random() * 30); }
  private async computeMatches(userId: string, days: number): Promise<number> { return Math.floor(Math.random() * 20); }
  private async computeMessagesSent(userId: string, days: number): Promise<number> { return Math.floor(Math.random() * 200); }
  private async computeMessagesReceived(userId: string, days: number): Promise<number> { return Math.floor(Math.random() * 200); }
  private async computeResponseRate(userId: string): Promise<number> { return 0.5 + Math.random() * 0.5; }
  private async computeAvgResponseTime(userId: string): Promise<number> { return 1 + Math.random() * 24; }
  private async computeConversationDepth(userId: string): Promise<number> { return 3 + Math.random() * 10; }
  private async computeTotalSpend(userId: string): Promise<number> { return Math.floor(Math.random() * 50000); }
  private async computePurchaseCount(userId: string): Promise<number> { return Math.floor(Math.random() * 10); }
  private async computeSubscriptionActive(userId: string): Promise<number> { return Math.random() > 0.5 ? 1 : 0; }
  private async computeSubscriptionTier(userId: string): Promise<number> { return Math.floor(Math.random() * 3); }
  private async computeLTVEstimate(userId: string): Promise<number> { return 5000 + Math.floor(Math.random() * 50000); }
  private async computeFeatureAdoption(userId: string): Promise<number> { return Math.floor(Math.random() * 10); }
  private async computeContentConsumption(userId: string): Promise<number> { return Math.random(); }
  private async computeSocialEngagement(userId: string): Promise<number> { return 0.3 + Math.random() * 0.7; }
  private async computeProfileViewsReceived(userId: string): Promise<number> { return Math.floor(Math.random() * 100); }
  private async computeMatchRate(userId: string): Promise<number> { return 0.1 + Math.random() * 0.3; }
  private async computeReportCount(userId: string): Promise<number> { return Math.floor(Math.random() * 3); }
  private async computeBlockCount(userId: string): Promise<number> { return Math.floor(Math.random() * 5); }
  private async computeSuspiciousActivity(userId: string): Promise<number> { return Math.random() * 0.2; }

  // ============================================================================
  // Persistence
  // ============================================================================

  private async persistModel(model: MLModel): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO ml_models 
      (id, name, type, version, status, algorithm, framework, features, target, hyperparameters, metrics, training_data, deployment, monitoring, explainability, tags, created_by, created_at, updated_at, deployed_at, deprecated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      model.id,
      model.name,
      model.type,
      model.version,
      model.status,
      model.algorithm,
      model.framework,
      JSON.stringify(model.features),
      model.target,
      JSON.stringify(model.hyperparameters),
      JSON.stringify(model.metrics),
      JSON.stringify(model.trainingData),
      JSON.stringify(model.deployment),
      JSON.stringify(model.monitoring),
      JSON.stringify(model.explainability),
      JSON.stringify(model.tags),
      model.createdBy,
      model.createdAt,
      model.updatedAt,
      model.deployedAt || null,
      model.deprecatedAt || null
    ).run();
  }

  private async loadModel(modelId: string): Promise<MLModel | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM ml_models WHERE id = ?`).bind(modelId).first();
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      version: row.version,
      status: row.status,
      algorithm: row.algorithm,
      framework: row.framework,
      features: JSON.parse(row.features || '[]'),
      target: row.target,
      hyperparameters: JSON.parse(row.hyperparameters || '{}'),
      metrics: JSON.parse(row.metrics || '{}'),
      trainingData: JSON.parse(row.training_data || '{}'),
      deployment: JSON.parse(row.deployment || '{}'),
      monitoring: JSON.parse(row.monitoring || '{}'),
      explainability: JSON.parse(row.explainability || '{}'),
      tags: JSON.parse(row.tags || '[]'),
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      deployedAt: row.deployed_at,
      deprecatedAt: row.deprecated_at,
    };
  }

  private async persistUserProfile(profile: UserPredictionProfile): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO user_prediction_profiles 
      (user_id, predictions, scores, segments, risk_flags, opportunities, last_updated)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(
      profile.userId,
      JSON.stringify(profile.predictions),
      JSON.stringify(profile.scores),
      JSON.stringify(profile.segments),
      JSON.stringify(profile.riskFlags),
      JSON.stringify(profile.opportunities),
      profile.lastUpdated
    ).run();
  }

  private async loadUserProfile(userId: string): Promise<UserPredictionProfile | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM user_prediction_profiles WHERE user_id = ?`).bind(userId).first();
    if (!row) return null;
    return {
      userId: row.user_id,
      predictions: JSON.parse(row.predictions || '{}'),
      scores: JSON.parse(row.scores || '{}'),
      segments: JSON.parse(row.segments || '[]'),
      riskFlags: JSON.parse(row.risk_flags || '[]'),
      opportunities: JSON.parse(row.opportunities || '[]'),
      lastUpdated: row.last_updated,
    };
  }

  private async persistCohort(cohort: CohortAnalysis): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO cohort_analyses 
      (id, name, definition, size, metrics, retention_curve, revenue_curve, engagement_curve, compared_to, generated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      cohort.id,
      cohort.name,
      JSON.stringify(cohort.definition),
      cohort.size,
      JSON.stringify(cohort.metrics),
      JSON.stringify(cohort.retentionCurve),
      JSON.stringify(cohort.revenueCurve),
      JSON.stringify(cohort.engagementCurve),
      cohort.comparedTo || null,
      cohort.generatedAt
    ).run();
  }

  private async loadCohort(cohortId: string): Promise<CohortAnalysis | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM cohort_analyses WHERE id = ?`).bind(cohortId).first();
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      definition: JSON.parse(row.definition),
      size: row.size,
      metrics: JSON.parse(row.metrics),
      retentionCurve: JSON.parse(row.retention_curve),
      revenueCurve: JSON.parse(row.revenue_curve),
      engagementCurve: JSON.parse(row.engagement_curve),
      comparedTo: row.compared_to,
      generatedAt: row.generated_at,
    };
  }

  private async persistABTest(test: ABTest): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO ab_tests 
      (id, name, description, hypothesis, status, type, variants, targeting, metrics, results, schedule, created_by, created_at, updated_at, started_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      test.id,
      test.name,
      test.description,
      test.hypothesis,
      test.status,
      test.type,
      JSON.stringify(test.variants),
      JSON.stringify(test.targeting),
      JSON.stringify(test.metrics),
      test.results ? JSON.stringify(test.results) : null,
      JSON.stringify(test.schedule),
      test.createdBy,
      test.createdAt,
      test.updatedAt,
      test.startedAt || null,
      test.completedAt || null
    ).run();
  }

  private async persistFeatureEntity(entity: FeatureEntity): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO feature_entities 
      (name, description, join_keys, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(entity.name, entity.description, JSON.stringify(entity.joinKeys), entity.createdAt, entity.updatedAt).run();
  }

  private async persistFeatureView(view: FeatureView): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO feature_views 
      (name, entity, features, source, ttl, online, tags, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      view.name,
      view.entity,
      JSON.stringify(view.features),
      JSON.stringify(view.source),
      view.ttl || null,
      view.online ? 1 : 0,
      JSON.stringify(view.tags),
      view.createdAt,
      view.updatedAt
    ).run();
  }

  private async persistExperiment(experiment: Experiment): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO experiments 
      (id, name, description, model_id, ab_test_id, status, hypothesis, success_criteria, tracking, artifacts, created_by, created_at, updated_at, started_at, completed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      experiment.id,
      experiment.name,
      experiment.description,
      experiment.modelId || null,
      experiment.abTestId || null,
      experiment.status,
      experiment.hypothesis,
      JSON.stringify(experiment.successCriteria),
      JSON.stringify(experiment.tracking),
      JSON.stringify(experiment.artifacts),
      experiment.createdBy,
      experiment.createdAt,
      experiment.updatedAt,
      experiment.startedAt || null,
      experiment.completedAt || null
    ).run();
  }

  // ============================================================================
  // Database Schema
  // ============================================================================

  static readonly SCHEMA = `
-- ML Models
CREATE TABLE IF NOT EXISTS ml_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- churn_prediction, ltv_prediction, match_success, engagement_forecast, revenue_prediction, feature_adoption, content_recommendation, match_recommendation, feature_recommendation, anomaly_detection, fraud_detection, bot_detection, abuse_detection, personalization, segmentation, conversion_prediction, upgrade_probability, reactivation_probability
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'training', -- training, validating, deployed, deprecated, failed, archived
  algorithm TEXT NOT NULL, -- xgboost, lightgbm, catboost, neural_network, logistic_regression, random_forest, ensemble
  framework TEXT NOT NULL, -- sklearn, tensorflow, pytorch, onnx, custom
  features TEXT NOT NULL DEFAULT '[]', -- JSON array ModelFeature
  target TEXT NOT NULL,
  hyperparameters TEXT NOT NULL DEFAULT '{}', -- JSON
  metrics TEXT NOT NULL DEFAULT '{}', -- JSON ModelMetrics
  training_data TEXT NOT NULL DEFAULT '{}', -- JSON TrainingDataInfo
  deployment TEXT NOT NULL DEFAULT '{}', -- JSON DeploymentInfo
  monitoring TEXT NOT NULL DEFAULT '{}', -- JSON MonitoringConfig
  explainability TEXT NOT NULL DEFAULT '{}', -- JSON ExplainabilityConfig
  tags TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deployed_at TEXT,
  deprecated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_models_type ON ml_models(type, status);
CREATE INDEX IF NOT EXISTS idx_models_status ON ml_models(status);
CREATE INDEX IF NOT EXISTS idx_models_deployed ON ml_models(deployed_at);

-- User prediction profiles
CREATE TABLE IF NOT EXISTS user_prediction_profiles (
  user_id TEXT PRIMARY KEY,
  predictions TEXT NOT NULL DEFAULT '{}', -- JSON object modelId -> PredictionResult
  scores TEXT NOT NULL DEFAULT '{}', -- JSON UserScores
  segments TEXT NOT NULL DEFAULT '[]', -- JSON array UserSegment
  risk_flags TEXT NOT NULL DEFAULT '[]', -- JSON array RiskFlag
  opportunities TEXT NOT NULL DEFAULT '[]', -- JSON array Opportunity
  last_updated TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_profiles_churn ON user_prediction_profiles(last_updated);
CREATE INDEX IF NOT EXISTS idx_profiles_ltv ON user_prediction_profiles(scores); -- would need generated column

-- Cohort analyses
CREATE TABLE IF NOT EXISTS cohort_analyses (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  definition TEXT NOT NULL DEFAULT '{}', -- JSON CohortDefinition
  size INTEGER NOT NULL,
  metrics TEXT NOT NULL DEFAULT '{}', -- JSON CohortMetrics
  retention_curve TEXT NOT NULL DEFAULT '[]', -- JSON array RetentionPoint
  revenue_curve TEXT NOT NULL DEFAULT '[]', -- JSON array RevenuePoint
  engagement_curve TEXT NOT NULL DEFAULT '[]', -- JSON array EngagementPoint
  compared_to TEXT,
  generated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cohorts_generated ON cohort_analyses(generated_at);

-- A/B Tests
CREATE TABLE IF NOT EXISTS ab_tests (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  hypothesis TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft', -- draft, running, paused, completed, archived
  type TEXT NOT NULL, -- client_side, server_side, feature_flag, ml_model
  variants TEXT NOT NULL DEFAULT '[]', -- JSON array ABTestVariant
  targeting TEXT NOT NULL DEFAULT '{}', -- JSON ABTestTargeting
  metrics TEXT NOT NULL DEFAULT '[]', -- JSON array ABTestMetric
  results TEXT, -- JSON ABTestResults
  schedule TEXT NOT NULL DEFAULT '{}', -- JSON ABTestSchedule
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_abtests_status ON ab_tests(status);
CREATE INDEX IF NOT EXISTS idx_abtests_created ON ab_tests(created_at);

-- Feature store entities
CREATE TABLE IF NOT EXISTS feature_entities (
  name TEXT PRIMARY KEY,
  description TEXT NOT NULL DEFAULT '',
  join_keys TEXT NOT NULL DEFAULT '[]', -- JSON array
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Feature store views
CREATE TABLE IF NOT EXISTS feature_views (
  name TEXT PRIMARY KEY,
  entity TEXT NOT NULL,
  features TEXT NOT NULL DEFAULT '[]', -- JSON array FeatureDefinition
  source TEXT NOT NULL DEFAULT '{}', -- JSON FeatureSource
  ttl TEXT,
  online INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feature_views_entity ON feature_views(entity);

-- Experiments
CREATE TABLE IF NOT EXISTS experiments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  model_id TEXT,
  ab_test_id TEXT,
  status TEXT NOT NULL DEFAULT 'planned', -- planned, running, completed, failed, archived
  hypothesis TEXT NOT NULL DEFAULT '',
  success_criteria TEXT NOT NULL DEFAULT '{}', -- JSON ExperimentSuccessCriteria
  tracking TEXT NOT NULL DEFAULT '{}', -- JSON ExperimentTracking
  artifacts TEXT NOT NULL DEFAULT '[]', -- JSON array ExperimentArtifact
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_experiments_status ON experiments(status);
CREATE INDEX IF NOT EXISTS idx_experiments_model ON experiments(model_id);
CREATE INDEX IF NOT EXISTS idx_experiments_abtest ON experiments(ab_test_id);

-- Model predictions cache (for audit/debugging)
CREATE TABLE IF NOT EXISTS model_predictions (
  id TEXT PRIMARY KEY,
  model_id TEXT NOT NULL,
  model_version TEXT NOT NULL,
  user_id TEXT NOT NULL,
  features TEXT NOT NULL DEFAULT '{}', -- JSON
  prediction TEXT NOT NULL, -- JSON
  confidence REAL NOT NULL,
  percentile INTEGER,
  explanation TEXT, -- JSON PredictionExplanation
  processing_time_ms INTEGER NOT NULL,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_predictions_model ON model_predictions(model_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_predictions_user ON model_predictions(user_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_predictions_timestamp ON model_predictions(timestamp);

-- Feature computation logs
CREATE TABLE IF NOT EXISTS feature_computations (
  id TEXT PRIMARY KEY,
  feature_name TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  entity_value TEXT NOT NULL,
  value TEXT NOT NULL, -- JSON
  computation_time_ms INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'success', -- success, failed, timeout
  error TEXT,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_feature_comps_feature ON feature_computations(feature_name, timestamp);
CREATE INDEX IF NOT EXISTS idx_feature_comps_entity ON feature_computations(entity_id, timestamp);
`;


}

export async function runPredictiveAnalyticsMigration(): Promise<void> {
  const db = getDB();
  const statements = PredictiveAnalyticsEngine.SCHEMA.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    if (stmt.trim()) {
      await db.prepare(stmt.trim()).run();
    }
  }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const predictiveAnalyticsEngine = new PredictiveAnalyticsEngine();

// Convenience functions
export async function registerMLModel(model: Omit<MLModel, "id" | "createdAt" | "updatedAt">): Promise<MLModel> {
  return predictiveAnalyticsEngine.registerModel(model);
}

export async function deployMLModel(modelId: string, environment?: DeploymentInfo["environment"]): Promise<MLModel | null> {
  return predictiveAnalyticsEngine.deployModel(modelId, environment);
}

export async function predict(modelId: string, userId: string, features?: Record<string, any>, options?: PredictionOptions): Promise<PredictionResult> {
  return predictiveAnalyticsEngine.predict({ modelId, userId, features: features || {}, options });
}

export async function batchPredict(modelId: string, userIds: string[], options?: PredictionOptions): Promise<PredictionResult[]> {
  return predictiveAnalyticsEngine.batchPredict(modelId, userIds, options);
}

export async function getUserPredictionProfile(userId: string): Promise<UserPredictionProfile> {
  return predictiveAnalyticsEngine.getUserPredictionProfile(userId);
}

export async function createCohortAnalysis(definition: CohortDefinition, name: string): Promise<CohortAnalysis> {
  return predictiveAnalyticsEngine.createCohortAnalysis(definition, name);
}

export async function createABTest(test: Omit<ABTest, "id" | "createdAt" | "updatedAt" | "results" | "startedAt" | "completedAt">): Promise<ABTest> {
  return predictiveAnalyticsEngine.createABTest(test);
}

export async function startABTest(testId: string): Promise<ABTest | null> {
  return predictiveAnalyticsEngine.startABTest(testId);
}

export async function getABTestVariant(testId: string, userId: string): Promise<ABTestVariant | null> {
  return predictiveAnalyticsEngine.getABTestVariant(testId, userId);
}

export async function recordABTestEvent(testId: string, variantId: string, userId: string, eventName: string, value?: number): Promise<void> {
  return predictiveAnalyticsEngine.recordABTestEvent(testId, variantId, userId, eventName, value);
}

export async function analyzeABTest(testId: string): Promise<ABTestResults | null> {
  return predictiveAnalyticsEngine.analyzeABTest(testId);
}

export async function registerFeatureEntity(entity: Omit<FeatureEntity, "createdAt" | "updatedAt">): Promise<FeatureEntity> {
  return predictiveAnalyticsEngine.registerFeatureEntity(entity);
}

export async function registerFeatureView(view: Omit<FeatureView, "createdAt" | "updatedAt">): Promise<FeatureView> {
  return predictiveAnalyticsEngine.registerFeatureView(view);
}

export async function getOnlineFeatures(entityId: string, entityValue: string, featureViewNames: string[]): Promise<Record<string, any>> {
  return predictiveAnalyticsEngine.getOnlineFeatures(entityId, entityValue, featureViewNames);
}

export async function createExperiment(experiment: Omit<Experiment, "id" | "createdAt" | "updatedAt" | "artifacts" | "startedAt" | "completedAt">): Promise<Experiment> {
  return predictiveAnalyticsEngine.createExperiment(experiment);
}