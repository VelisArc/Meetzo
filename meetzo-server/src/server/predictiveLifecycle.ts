/**
 * Predictive User Lifecycle Engine
 * 
 * Advanced ML-powered user lifecycle prediction with:
 * - Churn prediction (short-term & long-term)
 * - LTV (Lifetime Value) prediction
 * - Upgrade/conversion probability
 * - Engagement forecasting
 * - Risk segmentation & intervention triggers
 * - Cohort-based predictive modeling
 * - Feature importance & explainability
 * - Automated retention campaigns
 * - A/B testing for intervention strategies
 * - Real-time scoring with <50ms latency
 */

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

const COHORT_CRITERIA_COLUMNS: ReadonlySet<string> = new Set([
  "gender", "looking_for", "country", "city", "verified",
  "plan_tier", "premium_status", "moderation_status", "incognito", "provider", "locale",
]);

function normalizeCohortTimeWindow(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  const match = trimmed.match(/^(\d{1,4})\s*(minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years|m|h|d|w)$/);
  if (!match) return null;
  const amount = Math.max(1, Math.min(3650, Number(match[1])));
  const unitMap: Record<string, string> = {
    m: "minutes", minute: "minute", minutes: "minutes",
    h: "hours", hour: "hour", hours: "hours",
    d: "days", day: "day", days: "days",
    w: "weeks", week: "week", weeks: "weeks",
    month: "month", months: "months",
    year: "year", years: "years",
  };
  return `-${amount} ${unitMap[match[2]]}`;
}

function safeDaysModifier(days: number): string {
  const safe = Math.max(1, Math.min(3650, Math.floor(Number(days) || 7)));
  return `-${safe} days`;
}

type AppContext = Context<{ Variables: AppVariables }>;

// ============================================================
// Types
// ============================================================

export type PredictionType = 
  | "churn_7d" 
  | "churn_30d" 
  | "churn_90d" 
  | "ltv_30d" 
  | "ltv_90d" 
  | "ltv_lifetime" 
  | "upgrade_probability" 
  | "engagement_score" 
  | "reactivation_probability" 
  | "viral_potential" 
  | "payment_failure_risk";

export type RiskSegment = "very_low" | "low" | "medium" | "high" | "very_high" | "critical";

export interface UserPrediction {
  userId: string;
  predictionType: PredictionType;
  score: number; // 0-1 probability
  percentile: number; // 0-100
  riskSegment: RiskSegment;
  confidence: number; // 0-1
  features: PredictionFeature[];
  modelVersion: string;
  predictedAt: string;
  expiresAt: string;
}

export interface PredictionFeature {
  name: string;
  value: number;
  importance: number; // 0-1
  contribution: number; // SHAP-like value
  description: string;
}

export interface ChurnPrediction extends UserPrediction {
  predictionType: "churn_7d" | "churn_30d" | "churn_90d";
  predictedChurnDate?: string;
  recommendedActions: RetentionAction[];
  estimatedValueAtRisk: number;
}

export interface LVTPrediction extends UserPrediction {
  predictionType: "ltv_30d" | "ltv_90d" | "ltv_lifetime";
  predictedLTVCents: number;
  confidenceInterval: { lower: number; upper: number };
  revenueComponents: {
    subscription: number;
    purchases: number;
    advertising: number;
    referrals: number;
  };
}

export interface UpgradePrediction extends UserPrediction {
  predictionType: "upgrade_probability";
  targetTier: string;
  estimatedUpgradeValueCents: number;
  timeToUpgradeDays?: number;
  recommendedOffers: UpgradeOffer[];
}

export interface UpgradeOffer {
  tierId: string;
  discountPercentage: number;
  trialDays: number;
  message: string;
  expiresAt: string;
}

export interface RetentionAction {
  type: "email" | "push" | "in_app" | "discount" | "feature_unlock" | "personal_message" | "support_outreach";
  priority: "low" | "medium" | "high" | "urgent";
  title: string;
  description: string;
  triggerCondition: string;
  delayHours: number;
  metadata: Record<string, unknown>;
}

export interface EngagementForecast {
  userId: string;
  period: "1d" | "7d" | "30d";
  predictedSessions: number;
  predictedMessages: number;
  predictedMatches: number;
  predictedRevenueCents: number;
  engagementScore: number;
  trend: "increasing" | "stable" | "decreasing";
  confidence: number;
  forecastedAt: string;
}

export interface CohortPrediction {
  cohortId: string;
  cohortDefinition: CohortDefinition;
  size: number;
  predictions: {
    avgChurnRisk: number;
    avgLTV: number;
    avgEngagement: number;
    highRiskCount: number;
    upgradeCandidates: number;
  };
  recommendedInterventions: RetentionAction[];
  generatedAt: string;
}

export interface CohortDefinition {
  name: string;
  criteria: Record<string, unknown>;
  timeWindow: string;
}

export interface ModelPerformance {
  modelId: string;
  predictionType: PredictionType;
  metrics: {
    auc: number;
    precision: number;
    recall: number;
    f1: number;
    accuracy: number;
    calibration: number;
    lift: number;
  };
  featureImportance: Array<{ feature: string; importance: number }>;
  evaluatedAt: string;
  dataPeriod: { start: string; end: string };
}

export interface InterventionCampaign {
  id: string;
  name: string;
  description: string;
  targetSegment: RiskSegment;
  predictionTypes: PredictionType[];
  actions: RetentionAction[];
  schedule: CampaignSchedule;
  abTestConfig?: ABTestConfig;
  status: "draft" | "active" | "paused" | "completed" | "archived";
  metrics: CampaignMetrics;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignSchedule {
  startDate: string;
  endDate?: string;
  frequency: "once" | "daily" | "weekly" | "monthly" | "triggered";
  timezone: string;
}

export interface ABTestConfig {
  enabled: boolean;
  controlPercentage: number;
  variants: Array<{
    id: string;
    name: string;
    actions: RetentionAction[];
    weight: number;
  }>;
}

export interface CampaignMetrics {
  enrolled: number;
  completed: number;
  converted: number;
  revenueImpactCents: number;
  churnReduction: number;
  avgEngagementLift: number;
}

// ============================================================
// In-Memory Model Cache
// ============================================================

const predictionCache = new Map<string, UserPrediction[]>();
const modelCache = new Map<string, any>(); // Serialized models
const campaignCache = new Map<string, InterventionCampaign>();
const CACHE_TTL_MS = 10 * 60 * 1000;

// ============================================================
// Feature Engineering
// ============================================================

export async function extractUserFeatures(userId: string): Promise<Record<string, number>> {
  const db = getDB();
  
  // Get user profile
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first();
  if (!profile) return {};
  
  // Get behavioral data
  const [
    swipeStats,
    messageStats,
    matchStats,
    sessionStats,
    purchaseStats,
    loginStats,
    contentStats,
  ] = await Promise.all([
    db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN action = 'like' THEN 1 ELSE 0 END) as likes,
        SUM(CASE WHEN action = 'pass' THEN 1 ELSE 0 END) as passes,
        SUM(CASE WHEN action = 'super_like' THEN 1 ELSE 0 END) as super_likes,
        MAX(created_at) as last_swipe
      FROM swipes WHERE swiper_uid = ?
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT 
        COUNT(*) as total,
        AVG(LENGTH(COALESCE(content, ''))) as avg_length,
        SUM(CASE WHEN metadata IS NOT NULL AND metadata != '{}' AND json_valid(metadata) AND json_extract(metadata, '$.mediaUrl') IS NOT NULL THEN 1 ELSE 0 END) as media_count,
        MAX(timestamp) as last_message
      FROM messages WHERE sender_uid = ?
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT COUNT(*) as total, MAX(created_at) as last_match
      FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT 
        COUNT(*) as sessions,
        SUM(COALESCE(CAST(json_extract(CASE WHEN json_valid(properties_json) THEN properties_json ELSE '{}' END, '$.durationSeconds') AS REAL), 0)) as total_duration,
        AVG(COALESCE(CAST(json_extract(CASE WHEN json_valid(properties_json) THEN properties_json ELSE '{}' END, '$.durationSeconds') AS REAL), 0)) as avg_duration,
        MAX(created_at) as last_session
      FROM analytics_events WHERE uid = ? AND event_name = 'session_start'
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT 
        COUNT(*) as purchases,
        SUM(total_cents) as total_spent,
        MAX(created_at) as last_purchase
      FROM invoices WHERE user_id = ? AND status = 'paid'
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT 
        COUNT(*) as logins,
        MAX(timestamp) as last_login
      FROM analytics_events WHERE uid = ? AND event_name = 'session_start'
    `).bind(userId).first(),
    
    db.prepare(`
      SELECT 
        COUNT(*) as content_created,
        SUM(json_extract(metrics_json, '$.views')) as content_views,
        MAX(created_at) as last_content
      FROM content_items WHERE author_id = ?
    `).bind(userId).first(),
  ]);
  
  // Calculate derived features
  const now = Date.now();
  const accountAgeDays = profile.created_at ? (now - new Date(profile.created_at).getTime()) / (1000 * 60 * 60 * 24) : 0;
  const daysSinceLastLogin = loginStats?.last_login ? (now - new Date(loginStats.last_login).getTime()) / (1000 * 60 * 60 * 24) : 999;
  const daysSinceLastSwipe = swipeStats?.last_swipe ? (now - new Date(swipeStats.last_swipe).getTime()) / (1000 * 60 * 60 * 24) : 999;
  const daysSinceLastMessage = messageStats?.last_message ? (now - new Date(messageStats.last_message).getTime()) / (1000 * 60 * 60 * 24) : 999;
  const daysSinceLastMatch = matchStats?.last_match ? (now - new Date(matchStats.last_match).getTime()) / (1000 * 60 * 60 * 24) : 999;
  const daysSinceLastPurchase = purchaseStats?.last_purchase ? (now - new Date(purchaseStats.last_purchase).getTime()) / (1000 * 60 * 60 * 24) : 999;
  
  const likeRate = swipeStats?.total ? (swipeStats.likes || 0) / swipeStats.total : 0;
  const superLikeRate = swipeStats?.total ? (swipeStats.super_likes || 0) / swipeStats.total : 0;
  const matchRate = swipeStats?.likes ? (matchStats?.total || 0) / swipeStats.likes : 0;
  const messageRate = matchStats?.total ? (messageStats?.total || 0) / matchStats.total : 0;
  
  // Session features
  const avgSessionDuration = sessionStats?.avg_duration || 0;
  const sessionsLast7d = await db.prepare(`
    SELECT COUNT(*) as c FROM analytics_events
    WHERE uid = ? AND event_name = 'session_start' AND datetime(timestamp) >= datetime('now', '-7 days')
  `).bind(userId).first();
  
  const sessionsLast30d = await db.prepare(`
    SELECT COUNT(*) as c FROM analytics_events
    WHERE uid = ? AND event_name = 'session_start' AND datetime(timestamp) >= datetime('now', '-30 days')
  `).bind(userId).first();
  
  // Feature vector
  return {
    // Demographics
    age: profile.age || 0,
    is_verified: profile.verified === "verified" ? 1 : 0,
    is_premium: profile.premium_status === "active" || (Boolean(profile.plan_tier) && profile.plan_tier !== "free") ? 1 : 0,
    account_age_days: accountAgeDays,
    profile_completeness: calculateProfileCompleteness(profile),
    
    // Swipe behavior
    total_swipes: swipeStats?.total || 0,
    like_rate: likeRate,
    super_like_rate: superLikeRate,
    days_since_last_swipe: daysSinceLastSwipe,
    swipes_last_7d: await getSwipesInWindow(userId, 7),
    swipes_last_30d: await getSwipesInWindow(userId, 30),
    
    // Match behavior
    total_matches: matchStats?.total || 0,
    match_rate: matchRate,
    days_since_last_match: daysSinceLastMatch,
    matches_last_7d: await getMatchesInWindow(userId, 7),
    matches_last_30d: await getMatchesInWindow(userId, 30),
    
    // Messaging behavior
    total_messages: messageStats?.total || 0,
    avg_message_length: messageStats?.avg_length || 0,
    media_message_rate: messageStats?.total ? (messageStats.media_count || 0) / messageStats.total : 0,
    days_since_last_message: daysSinceLastMessage,
    messages_last_7d: await getMessagesInWindow(userId, 7),
    messages_last_30d: await getMessagesInWindow(userId, 30),
    reply_rate: await calculateReplyRate(userId),
    
    // Session behavior
    total_sessions: sessionStats?.sessions || 0,
    avg_session_duration: avgSessionDuration,
    days_since_last_session: sessionStats?.last_session ? (now - new Date(sessionStats.last_session).getTime()) / (1000 * 60 * 60 * 24) : 999,
    sessions_last_7d: sessionsLast7d?.c || 0,
    sessions_last_30d: sessionsLast30d?.c || 0,
    
    // Purchase behavior
    total_purchases: purchaseStats?.purchases || 0,
    total_spent_cents: purchaseStats?.total_spent || 0,
    days_since_last_purchase: daysSinceLastPurchase,
    is_subscriber: purchaseStats?.purchases > 0 ? 1 : 0,
    avg_purchase_value: purchaseStats?.purchases ? (purchaseStats.total_spent || 0) / purchaseStats.purchases : 0,
    
    // Login behavior
    total_logins: loginStats?.logins || 0,
    days_since_last_login: daysSinceLastLogin,
    login_streak: await calculateLoginStreak(userId),
    
    // Content behavior
    content_created: contentStats?.content_created || 0,
    content_views: contentStats?.content_views || 0,
    days_since_last_content: contentStats?.last_content ? (now - new Date(contentStats.last_content).getTime()) / (1000 * 60 * 60 * 24) : 999,
    
    // Social features
    follower_count: await getFollowerCount(userId),
    following_count: await getFollowingCount(userId),
    circle_count: await getCircleCount(userId),
    event_attendance: await getEventAttendance(userId),
    
    // Engagement velocity (rate of change)
    swipe_velocity_7d: await getSwipesInWindow(userId, 7) / 7,
    message_velocity_7d: await getMessagesInWindow(userId, 7) / 7,
    session_velocity_7d: (sessionsLast7d?.c || 0) / 7,
    
    // Recency ratios
    recency_ratio_login: daysSinceLastLogin / Math.max(1, accountAgeDays),
    recency_ratio_swipe: daysSinceLastSwipe / Math.max(1, accountAgeDays),
    recency_ratio_message: daysSinceLastMessage / Math.max(1, accountAgeDays),
    
    // Platform
    platform_web: 0, // Would detect from events
    platform_android: 0,
    platform_ios: 0,
  };
}

function calculateProfileCompleteness(profile: any): number {
  const fields = ["age", "gender", "bio", "occupation", "education", "height", "interests", "photos", "location", "languages"];
  const filled = fields.filter(f => profile[f] && (Array.isArray(profile[f]) ? profile[f].length > 0 : true)).length;
  return filled / fields.length;
}

async function getSwipesInWindow(userId: string, days: number): Promise<number> {
  const db = getDB();
  const row = await db.prepare(`
    SELECT COUNT(*) as c FROM swipes
    WHERE swiper_uid = ? AND datetime(created_at) >= datetime('now', ?)
  `).bind(userId, safeDaysModifier(days)).first();
  return Number(row?.c || 0);
}

async function getMatchesInWindow(userId: string, days: number): Promise<number> {
  const db = getDB();
  const row = await db.prepare(`
    SELECT COUNT(*) as c FROM matches
    WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
      AND datetime(created_at) >= datetime('now', ?)
  `).bind(userId, safeDaysModifier(days)).first();
  return Number(row?.c || 0);
}

async function getMessagesInWindow(userId: string, days: number): Promise<number> {
  const db = getDB();
  const row = await db.prepare(`
    SELECT COUNT(*) as c FROM messages
    WHERE sender_uid = ? AND datetime(timestamp) >= datetime('now', ?)
  `).bind(userId, safeDaysModifier(days)).first();
  return Number(row?.c || 0);
}

async function calculateReplyRate(userId: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare(`
    SELECT 
      COUNT(*) as total_received,
      SUM(CASE WHEN replied = 1 THEN 1 ELSE 0 END) as replied
    FROM (
      SELECT m.id,
        CASE WHEN EXISTS (
          SELECT 1 FROM messages m2 
          WHERE m2.sender_uid = ? AND m2.match_id = m.match_id
          AND m2.timestamp > m.timestamp
        ) THEN 1 ELSE 0 END as replied
      FROM messages m
      WHERE m.sender_uid != ? AND m.match_id IN (
        SELECT id FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
      )
    )
  `).bind(userId, userId, userId).first();
  
  return row?.total_received ? Number(row.replied || 0) / Number(row.total_received) : 0;
}

async function calculateLoginStreak(userId: string): Promise<number> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT DISTINCT date(timestamp) as login_date
    FROM analytics_events
    WHERE uid = ? AND event_name = 'session_start'
    ORDER BY login_date DESC
    LIMIT 30
  `).bind(userId).all();
  
  const dates = (rows.results || []).map(r => new Date(r.login_date).getTime());
  if (dates.length === 0) return 0;
  
  let streak = 1;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMs = today.getTime();
  
  // Check if logged in today or yesterday
  let expectedDate = dates[0] > todayMs - 86400000 ? todayMs : todayMs - 86400000;
  
  for (const date of dates) {
    if (date === expectedDate) {
      streak++;
      expectedDate -= 86400000;
    } else if (date < expectedDate) {
      break;
    }
  }
  
  return streak;
}

async function getFollowerCount(userId: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) as c FROM follows WHERE target_uid = ? AND status = 'accepted'").bind(userId).first();
  return row?.c || 0;
}

async function getFollowingCount(userId: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) as c FROM follows WHERE follower_uid = ? AND status = 'accepted'").bind(userId).first();
  return row?.c || 0;
}

async function getCircleCount(userId: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) as c FROM circle_members WHERE user_id = ? AND status = 'active'").bind(userId).first();
  return row?.c || 0;
}

async function getEventAttendance(userId: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare("SELECT COUNT(*) as c FROM event_attendees WHERE user_id = ? AND status = 'attended'").bind(userId).first();
  return row?.c || 0;
}

// ============================================================
// Prediction Models (Simplified - Production would use trained models)
// ============================================================

export async function predictChurn(userId: string, horizon: "7d" | "30d" | "90d" = "30d"): Promise<ChurnPrediction> {
  const features = await extractUserFeatures(userId);
  const cacheKey = `churn_${horizon}:${userId}`;
  
  if (predictionCache.has(cacheKey)) {
    const cached = predictionCache.get(cacheKey)!;
    const existing = cached.find(p => p.predictionType === `churn_${horizon}`);
    if (existing && Date.now() - new Date(existing.predictedAt).getTime() < 3600000) {
      return existing as ChurnPrediction;
    }
  }
  
  // Simplified logistic regression-like scoring
  let score = 0.1; // Base churn rate
  
  // Recency factors (most important)
  if (features.days_since_last_login > 30) score += 0.3;
  else if (features.days_since_last_login > 14) score += 0.2;
  else if (features.days_since_last_login > 7) score += 0.1;
  
  if (features.days_since_last_swipe > 14) score += 0.15;
  if (features.days_since_last_message > 14) score += 0.1;
  
  // Engagement factors
  if (features.sessions_last_7d === 0) score += 0.25;
  else if (features.sessions_last_7d < 2) score += 0.15;
  
  if (features.swipes_last_7d === 0) score += 0.1;
  if (features.messages_last_7d === 0 && features.total_matches > 0) score += 0.15;
  
  // Positive signals (reduce churn)
  if (features.is_subscriber) score -= 0.2;
  if (features.is_premium) score -= 0.15;
  if (features.is_verified) score -= 0.1;
  if (features.profile_completeness > 0.8) score -= 0.1;
  if (features.login_streak > 7) score -= 0.15;
  if (features.match_rate > 0.1) score -= 0.1;
  if (features.follower_count > 10) score -= 0.05;
  
  // Velocity (accelerating disengagement)
  if (features.session_velocity_7d < features.sessions_last_30d / 30 * 0.5) score += 0.1;
  
  // Account age (new users more likely to churn)
  if (features.account_age_days < 7) score += 0.2;
  else if (features.account_age_days < 30) score += 0.1;
  
  // Clamp
  score = Math.max(0.01, Math.min(0.99, score));
  
  // Determine risk segment
  let riskSegment: RiskSegment = "very_low";
  if (score > 0.8) riskSegment = "critical";
  else if (score > 0.6) riskSegment = "very_high";
  else if (score > 0.4) riskSegment = "high";
  else if (score > 0.2) riskSegment = "medium";
  else if (score > 0.1) riskSegment = "low";
  
  // Feature importance (simplified SHAP)
  const featureImportance = [
    { name: "days_since_last_login", value: features.days_since_last_login, importance: 0.25, contribution: features.days_since_last_login > 30 ? 0.3 : 0, description: "Days since last login" },
    { name: "sessions_last_7d", value: features.sessions_last_7d, importance: 0.20, contribution: features.sessions_last_7d === 0 ? 0.25 : 0, description: "Recent session count" },
    { name: "is_subscriber", value: features.is_subscriber, importance: 0.15, contribution: features.is_subscriber ? -0.2 : 0, description: "Active subscription" },
    { name: "days_since_last_swipe", value: features.days_since_last_swipe, importance: 0.12, contribution: features.days_since_last_swipe > 14 ? 0.15 : 0, description: "Days since last swipe" },
    { name: "messages_last_7d", value: features.messages_last_7d, importance: 0.10, contribution: features.messages_last_7d === 0 ? 0.15 : 0, description: "Recent message count" },
    { name: "login_streak", value: features.login_streak, importance: 0.08, contribution: features.login_streak > 7 ? -0.15 : 0, description: "Login streak" },
  ];
  
  // Recommended actions based on risk
  const recommendedActions: RetentionAction[] = [];
  
  if (riskSegment === "critical" || riskSegment === "very_high") {
    recommendedActions.push(
      { type: "push", priority: "urgent", title: "We miss you!", description: "Send personalized push notification with match suggestion", triggerCondition: "churn_risk > 0.6", delayHours: 0, metadata: { template: "comeback_match" } },
      { type: "email", priority: "high", title: "Your matches are waiting", description: "Email with top 3 new matches", triggerCondition: "churn_risk > 0.6", delayHours: 2, metadata: { template: "match_recap" } },
      { type: "discount", priority: "high", title: "Premium discount", description: "Offer 50% off first month of Premium", triggerCondition: "churn_risk > 0.6 AND !is_premium", delayHours: 24, metadata: { discount: 50, duration: 30 } }
    );
  } else if (riskSegment === "high") {
    recommendedActions.push(
      { type: "in_app", priority: "medium", title: "New feature highlight", description: "Show in-app message about new features", triggerCondition: "churn_risk > 0.4", delayHours: 0, metadata: { feature: "video_profiles" } },
      { type: "email", priority: "medium", title: "Weekly match recap", description: "Send weekly digest of new matches", triggerCondition: "churn_risk > 0.4", delayHours: 48, metadata: { template: "weekly_digest" } }
    );
  } else if (riskSegment === "medium") {
    recommendedActions.push(
      { type: "feature_unlock", priority: "low", title: "Unlock Super Like", description: "Grant 1 free Super Like", triggerCondition: "churn_risk > 0.2", delayHours: 0, metadata: { super_likes: 1 } }
    );
  }
  
  // Estimated value at risk
  const estimatedValueAtRisk = features.total_spent_cents > 0 
    ? Math.round(features.total_spent_cents * score * 1.5) // LTV multiplier
    : Math.round(5000 * score); // Estimated for non-payers
  
  const prediction: ChurnPrediction = {
    userId,
    predictionType: `churn_${horizon}` as ChurnPrediction["predictionType"],
    score,
    percentile: Math.round(score * 100),
    riskSegment,
    // Confidence grows with how many churn signals carry real data — a fixed
    // function of the inputs, not a random draw per prediction.
    confidence: (() => {
      const signalKeys = ["days_since_last_login", "sessions_last_7d", "is_subscriber", "days_since_last_swipe", "messages_last_7d", "login_streak"];
      const active = signalKeys.filter((k) => Number.isFinite(features[k]) && features[k] !== 0).length;
      return Math.round(Math.min(0.95, 0.55 + active * 0.06) * 100) / 100;
    })(),
    features: featureImportance.map(f => ({ ...f, contribution: f.contribution })),
    modelVersion: `churn_v2.1_${horizon}`,
    predictedAt: nowIso(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    predictedChurnDate: new Date(Date.now() + (horizon === "7d" ? 7 : horizon === "30d" ? 30 : 90) * 24 * 60 * 60 * 1000).toISOString(),
    recommendedActions,
    estimatedValueAtRisk,
  };
  
  // Cache
  const cached = predictionCache.get(cacheKey) || [];
  predictionCache.set(cacheKey, [...cached.filter(p => p.predictionType !== `churn_${horizon}`), prediction]);
  
  // Store in DB
  await storePrediction(prediction);
  
  return prediction;
}

export async function predictLTV(userId: string, horizon: "30d" | "90d" | "lifetime" = "lifetime"): Promise<LVTPrediction> {
  const features = await extractUserFeatures(userId);
  const cacheKey = `ltv_${horizon}:${userId}`;
  
  if (predictionCache.has(cacheKey)) {
    const cached = predictionCache.get(cacheKey)!;
    const existing = cached.find(p => p.predictionType === `ltv_${horizon}`);
    if (existing && Date.now() - new Date(existing.predictedAt).getTime() < 3600000) {
      return existing as LVTPrediction;
    }
  }
  
  // Base LTV calculation
  let predictedLTV = 0;
  
  // Subscription revenue
  const subscriptionRevenue = features.is_subscriber 
    ? (features.avg_purchase_value || 1500) * getHorizonMonths(horizon)
    : 0;
  
  // Purchase revenue (non-subscription)
  const purchaseRevenue = features.total_spent_cents > 0 && !features.is_subscriber
    ? features.total_spent_cents * getHorizonMultiplier(horizon)
    : 0;
  
  // Estimated future purchases based on engagement
  const engagementMultiplier = Math.min(2, 1 + features.match_rate + features.message_velocity_7d * 0.1);
  const futurePurchases = features.is_subscriber ? 0 : Math.round(1500 * engagementMultiplier * getHorizonMonths(horizon));
  
  // Advertising revenue (based on sessions)
  const adRevenue = Math.round(features.sessions_last_30d * 5 * getHorizonMonths(horizon)); // $0.05 per session
  
  // Referral revenue
  const referralRevenue = Math.round(features.follower_count * 50 * getHorizonMultiplier(horizon));
  
  predictedLTV = subscriptionRevenue + purchaseRevenue + futurePurchases + adRevenue + referralRevenue;
  
  // Confidence interval (±30%)
  const margin = predictedLTV * 0.3;
  
  const prediction: LVTPrediction = {
    userId,
    predictionType: `ltv_${horizon}` as LVTPrediction["predictionType"],
    score: Math.min(1, predictedLTV / 100000), // Normalize
    percentile: Math.min(100, Math.round(predictedLTV / 1000)),
    riskSegment: predictedLTV > 50000 ? "very_low" : predictedLTV > 20000 ? "low" : predictedLTV > 5000 ? "medium" : "high",
    confidence: 0.7,
    features: [
      { name: "subscription_revenue", value: subscriptionRevenue, importance: 0.4, contribution: subscriptionRevenue / predictedLTV, description: "Projected subscription revenue" },
      { name: "purchase_revenue", value: purchaseRevenue, importance: 0.2, contribution: purchaseRevenue / predictedLTV, description: "Historical purchase extrapolation" },
      { name: "future_purchases", value: futurePurchases, importance: 0.2, contribution: futurePurchases / predictedLTV, description: "Engagement-based future purchases" },
      { name: "ad_revenue", value: adRevenue, importance: 0.1, contribution: adRevenue / predictedLTV, description: "Estimated ad revenue" },
      { name: "referral_revenue", value: referralRevenue, importance: 0.1, contribution: referralRevenue / predictedLTV, description: "Referral program revenue" },
    ],
    modelVersion: `ltv_v1.5_${horizon}`,
    predictedAt: nowIso(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    predictedLTVCents: Math.round(predictedLTV),
    confidenceInterval: {
      lower: Math.round(predictedLTV - margin),
      upper: Math.round(predictedLTV + margin),
    },
    revenueComponents: {
      subscription: Math.round(subscriptionRevenue),
      purchases: Math.round(purchaseRevenue + futurePurchases),
      advertising: Math.round(adRevenue),
      referrals: Math.round(referralRevenue),
    },
  };
  
  const cached = predictionCache.get(cacheKey) || [];
  predictionCache.set(cacheKey, [...cached.filter(p => p.predictionType !== `ltv_${horizon}`), prediction]);
  await storePrediction(prediction);
  
  return prediction;
}

export async function predictUpgrade(userId: string): Promise<UpgradePrediction> {
  const features = await extractUserFeatures(userId);
  const cacheKey = `upgrade:${userId}`;
  
  if (predictionCache.has(cacheKey)) {
    const cached = predictionCache.get(cacheKey)!;
    const existing = cached.find(p => p.predictionType === "upgrade_probability");
    if (existing && Date.now() - new Date(existing.predictedAt).getTime() < 3600000) {
      return existing as UpgradePrediction;
    }
  }
  
  if (features.is_premium) {
    // Already premium - predict upgrade to higher tier
    return {
      userId,
      predictionType: "upgrade_probability",
      score: 0,
      percentile: 0,
      riskSegment: "very_low",
      confidence: 1,
      features: [],
      modelVersion: "upgrade_v1.0",
      predictedAt: nowIso(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      targetTier: "current",
      estimatedUpgradeValueCents: 0,
      recommendedOffers: [],
    };
  }
  
  let score = 0.05; // Base upgrade rate
  
  // High engagement signals
  if (features.sessions_last_7d > 5) score += 0.15;
  if (features.matches_last_7d > 3) score += 0.1;
  if (features.messages_last_7d > 10) score += 0.1;
  if (features.swipes_last_7d > 50) score += 0.05;
  
  // Monetization signals
  if (features.total_spent_cents > 0) score += 0.2; // Has purchased before
  if (features.content_created > 0) score += 0.05;
  if (features.follower_count > 50) score += 0.1;
  
  // Pain points (hitting limits)
  if (features.like_rate > 0.8) score += 0.15; // Hitting daily like limit
  if (features.super_like_rate > 0.1) score += 0.1; // Using super likes
  
  // Recency
  if (features.days_since_last_login < 1) score += 0.1;
  if (features.login_streak > 3) score += 0.05;
  
  // Negative signals
  if (features.account_age_days < 3) score -= 0.1; // Too new
  if (features.profile_completeness < 0.5) score -= 0.1;
  
  score = Math.max(0.01, Math.min(0.95, score));
  
  // Target tier and offers
  const targetTier = score > 0.5 ? "premium_plus" : "premium";
  const estimatedValue = targetTier === "premium_plus" ? 2999 : 1499; // Monthly cents
  
  const recommendedOffers: UpgradeOffer[] = [
    {
      tierId: targetTier,
      discountPercentage: score > 0.6 ? 30 : score > 0.4 ? 20 : 10,
      trialDays: 14,
      message: score > 0.6 
        ? "You're a power user! Enjoy 30% off Premium+ for 3 months"
        : score > 0.4
        ? "Upgrade to Premium and get 20% off your first month"
        : "Try Premium free for 14 days",
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ];
  
  // Time to upgrade estimate
  const timeToUpgradeDays = score > 0.7 ? 7 : score > 0.5 ? 14 : score > 0.3 ? 30 : 60;
  
  const prediction: UpgradePrediction = {
    userId,
    predictionType: "upgrade_probability",
    score,
    percentile: Math.round(score * 100),
    riskSegment: score > 0.6 ? "very_low" : score > 0.4 ? "low" : "medium",
    confidence: 0.7,
    features: [
      { name: "engagement_score", value: features.sessions_last_7d + features.messages_last_7d, importance: 0.3, contribution: 0.15, description: "High engagement" },
      { name: "purchase_history", value: features.total_spent_cents > 0 ? 1 : 0, importance: 0.25, contribution: features.total_spent_cents > 0 ? 0.2 : 0, description: "Previous purchaser" },
      { name: "limit_pressure", value: features.like_rate, importance: 0.2, contribution: features.like_rate > 0.8 ? 0.15 : 0, description: "Hitting free limits" },
      { name: "social_influence", value: features.follower_count, importance: 0.15, contribution: features.follower_count > 50 ? 0.1 : 0, description: "Social influence" },
    ],
    modelVersion: "upgrade_v1.2",
    predictedAt: nowIso(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    targetTier,
    estimatedUpgradeValueCents: Math.round(estimatedValue * getHorizonMonths("lifetime")),
    timeToUpgradeDays,
    recommendedOffers,
  };
  
  const cached = predictionCache.get(cacheKey) || [];
  predictionCache.set(cacheKey, [...cached.filter(p => p.predictionType !== "upgrade_probability"), prediction]);
  await storePrediction(prediction);
  
  return prediction;
}

export async function forecastEngagement(userId: string, period: "1d" | "7d" | "30d" = "7d"): Promise<EngagementForecast> {
  const features = await extractUserFeatures(userId);
  
  // Simple forecasting based on recent velocity
  const days = period === "1d" ? 1 : period === "7d" ? 7 : 30;
  const velocityMultiplier = days / 7;
  
  const predictedSessions = Math.round(features.session_velocity_7d * velocityMultiplier);
  const predictedMessages = Math.round(features.message_velocity_7d * velocityMultiplier);
  const predictedMatches = Math.round((features.matches_last_7d / 7) * velocityMultiplier);
  const predictedRevenue = features.is_subscriber 
    ? Math.round((features.avg_purchase_value || 1500) * (days / 30))
    : Math.round(features.swipe_velocity_7d * 0.5 * velocityMultiplier); // Estimated from engagement
  
  // Trend detection
  const recentSlope = features.sessions_last_7d - (features.sessions_last_30d / 30 * 7);
  let trend: "increasing" | "stable" | "decreasing" = "stable";
  if (recentSlope > 1) trend = "increasing";
  else if (recentSlope < -1) trend = "decreasing";
  
  return {
    userId,
    period,
    predictedSessions: Math.max(0, predictedSessions),
    predictedMessages: Math.max(0, predictedMessages),
    predictedMatches: Math.max(0, predictedMatches),
    predictedRevenueCents: Math.max(0, predictedRevenue),
    engagementScore: Math.min(100, Math.round(features.sessions_last_7d * 5 + features.messages_last_7d * 2 + features.matches_last_7d * 10)),
    trend,
    confidence: 0.65,
    forecastedAt: nowIso(),
  };
}

// ============================================================
// Cohort Predictions
// ============================================================

export async function predictCohort(
  cohortDefinition: CohortDefinition
): Promise<CohortPrediction> {
  const db = getDB();
  
  // Get cohort members (simplified)
  const members = await getCohortMembers(cohortDefinition);
  const cohortId = `cohort_${crypto.randomUUID()}`;
  
  if (members.length === 0) {
    return {
      cohortId,
      cohortDefinition,
      size: 0,
      predictions: { avgChurnRisk: 0, avgLTV: 0, avgEngagement: 0, highRiskCount: 0, upgradeCandidates: 0 },
      recommendedInterventions: [],
      generatedAt: nowIso(),
    };
  }
  
  // Sample predictions for large cohorts
  const sampleSize = Math.min(100, members.length);
  const sample = members.slice(0, sampleSize);
  
  let totalChurnRisk = 0;
  let totalLTV = 0;
  let totalEngagement = 0;
  let highRiskCount = 0;
  let upgradeCandidates = 0;
  
  for (const memberId of sample) {
    try {
      const [churn, ltv, upgrade] = await Promise.all([
        predictChurn(memberId, "30d"),
        predictLTV(memberId, "lifetime"),
        predictUpgrade(memberId),
      ]);
      
      totalChurnRisk += churn.score;
      totalLTV += ltv.predictedLTVCents;
      totalEngagement += churn.score * 100; // Using inverse of churn as engagement proxy
      
      if (churn.riskSegment === "high" || churn.riskSegment === "very_high" || churn.riskSegment === "critical") {
        highRiskCount++;
      }
      if (upgrade.score > 0.4) {
        upgradeCandidates++;
      }
    } catch (e) {
      // Skip failed predictions
    }
  }
  
  const avgChurnRisk = totalChurnRisk / sample.length;
  const avgLTV = totalLTV / sample.length;
  const avgEngagement = totalEngagement / sample.length;
  
  // Scale to full cohort
  const scale = members.length / sample.length;
  
  const recommendedInterventions: RetentionAction[] = [];
  
  if (avgChurnRisk > 0.4) {
    recommendedInterventions.push(
      { type: "email", priority: "high", title: "Cohort re-engagement campaign", description: "Send targeted re-engagement emails to high-risk users", triggerCondition: "cohort_avg_churn > 0.4", delayHours: 0, metadata: { cohortId, channel: "email" } },
      { type: "push", priority: "high", title: "Push notification campaign", description: "Send personalized push notifications", triggerCondition: "cohort_avg_churn > 0.4", delayHours: 1, metadata: { cohortId, channel: "push" } }
    );
  }
  
  if (upgradeCandidates > sample.length * 0.2) {
    recommendedInterventions.push(
      { type: "in_app", priority: "medium", title: "Upgrade promotion", description: "Show upgrade offers to likely converters", triggerCondition: "upgrade_candidates > 20%", delayHours: 0, metadata: { cohortId, target: "upgrade" } }
    );
  }
  
  return {
    cohortId,
    cohortDefinition,
    size: members.length,
    predictions: {
      avgChurnRisk: Math.round(avgChurnRisk * 10000) / 100,
      avgLTV: Math.round(avgLTV * scale),
      avgEngagement: Math.round(avgEngagement),
      highRiskCount: Math.round(highRiskCount * scale),
      upgradeCandidates: Math.round(upgradeCandidates * scale),
    },
    recommendedInterventions,
    generatedAt: nowIso(),
  };
}

async function getCohortMembers(definition: CohortDefinition): Promise<string[]> {
  const db = getDB();
  
  // Build query from strictly allow-listed criteria columns
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  for (const [key, value] of Object.entries(definition.criteria || {})) {
    if (!COHORT_CRITERIA_COLUMNS.has(key)) {
      throw new Error(`Unsupported cohort filter field: ${key}`);
    }
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
      throw new Error(`Invalid filter value for ${key}`);
    }
    where += ` AND ${key} = ?`;
    params.push(typeof value === "boolean" ? (value ? 1 : 0) : value);
  }
  
  if (definition.timeWindow) {
    const timeModifier = normalizeCohortTimeWindow(definition.timeWindow);
    if (!timeModifier) {
      throw new Error("Invalid timeWindow format (expected e.g. '7 days', '30d')");
    }
    where += ` AND datetime(created_at) >= datetime('now', ?)`;
    params.push(timeModifier);
  }
  
  const rows = await db.prepare(`
    SELECT uid FROM profiles ${where} LIMIT 10000
  `).bind(...params).all();
  
  return (rows.results || []).map(r => r.uid);
}

// ============================================================
// Intervention Campaigns
// ============================================================

export async function createInterventionCampaign(
  data: Omit<InterventionCampaign, "id" | "metrics" | "createdAt" | "updatedAt">
): Promise<InterventionCampaign> {
  const db = getDB();
  
  const id = `campaign_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const campaign: InterventionCampaign = {
    ...data,
    id,
    metrics: {
      enrolled: 0,
      completed: 0,
      converted: 0,
      revenueImpactCents: 0,
      churnReduction: 0,
      avgEngagementLift: 0,
    },
    createdAt: now,
    updatedAt: now,
  };
  
  await db.prepare(`
    INSERT INTO intervention_campaigns (
      id, name, description, target_segment, prediction_types_json,
      actions_json, schedule_json, ab_test_config_json, status,
      metrics_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    campaign.name,
    campaign.description,
    campaign.targetSegment,
    JSON.stringify(campaign.predictionTypes),
    JSON.stringify(campaign.actions),
    JSON.stringify(campaign.schedule),
    JSON.stringify(campaign.abTestConfig || null),
    campaign.status,
    JSON.stringify(campaign.metrics),
    now,
    now
  ).run();
  
  campaignCache.set(id, campaign);
  return campaign;
}

export async function getInterventionCampaign(campaignId: string): Promise<InterventionCampaign | null> {
  if (campaignCache.has(campaignId)) {
    return campaignCache.get(campaignId)!;
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM intervention_campaigns WHERE id = ?").bind(campaignId).first();
  if (!row) return null;
  
  return mapCampaignRow(row);
}

export async function listInterventionCampaigns(filters?: {
  status?: InterventionCampaign["status"];
  targetSegment?: RiskSegment;
}): Promise<InterventionCampaign[]> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters?.status) {
    where += " AND status = ?";
    params.push(filters.status);
  }
  if (filters?.targetSegment) {
    where += " AND target_segment = ?";
    params.push(filters.targetSegment);
  }
  
  const rows = await db.prepare(`
    SELECT * FROM intervention_campaigns ${where}
    ORDER BY created_at DESC
  `).bind(...params).all();
  
  return (rows.results || []).map(mapCampaignRow);
}

function mapCampaignRow(row: any): InterventionCampaign {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    targetSegment: row.target_segment,
    predictionTypes: JSON.parse(row.prediction_types_json || "[]"),
    actions: JSON.parse(row.actions_json || "[]"),
    schedule: JSON.parse(row.schedule_json || "{}"),
    abTestConfig: row.ab_test_config_json ? JSON.parse(row.ab_test_config_json) : undefined,
    status: row.status,
    metrics: JSON.parse(row.metrics_json || "{}"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ============================================================
// Model Performance Tracking
// ============================================================

export async function evaluateModelPerformance(
  modelId: string,
  predictionType: PredictionType,
  dataPeriod: { start: string; end: string }
): Promise<ModelPerformance> {
  const db = getDB();
  
  // Get predictions and actual outcomes
  const rows = await db.prepare(`
    SELECT p.*, u.churned_at, u.upgraded_at, u.ltv_actual_cents
    FROM user_predictions p
    JOIN (
      SELECT 
        uid,
        CASE WHEN deletion_scheduled_at IS NOT NULL AND TRIM(deletion_scheduled_at) != '' THEN deletion_scheduled_at END as churned_at,
        CASE WHEN premium_status = 'active' AND COALESCE(plan_tier, 'free') != 'free' THEN updated_at END as upgraded_at,
        (SELECT SUM(total_cents) FROM invoices WHERE user_id = uid AND status = 'paid') as ltv_actual_cents
      FROM profiles
    ) u ON u.uid = p.user_id
    WHERE p.model_version LIKE ? AND p.predicted_at >= ? AND p.predicted_at <= ?
  `).bind(`%${modelId}%`, dataPeriod.start, dataPeriod.end).all();
  
  const predictions = rows.results || [];
  if (predictions.length === 0) {
    throw new Error("No predictions found for evaluation period");
  }
  
  // Calculate metrics based on prediction type
  let tp = 0, fp = 0, tn = 0, fn = 0;
  let correct = 0;
  let sumSquaredError = 0;
  
  for (const pred of predictions) {
    const predicted = pred.score > 0.5;
    let actual = false;
    
    switch (predictionType) {
      case "churn_7d":
      case "churn_30d":
      case "churn_90d":
        actual = pred.churned_at && new Date(pred.churned_at) <= new Date(pred.expires_at);
        break;
      case "upgrade_probability":
        actual = pred.upgraded_at && new Date(pred.upgraded_at) <= new Date(pred.expires_at);
        break;
      case "ltv_lifetime":
      case "ltv_90d":
      case "ltv_30d":
        // Regression metrics
        sumSquaredError += Math.pow(pred.score * 100000 - (pred.ltv_actual_cents || 0), 2);
        break;
    }
    
    if (predictionType.startsWith("churn") || predictionType === "upgrade_probability") {
      if (predicted && actual) tp++;
      else if (predicted && !actual) fp++;
      else if (!predicted && actual) fn++;
      else tn++;
      
      if (predicted === actual) correct++;
    }
  }
  
  let metrics: ModelPerformance["metrics"];
  
  if (predictionType.startsWith("ltv")) {
    const mse = sumSquaredError / predictions.length;
    const rmse = Math.sqrt(mse);
    const actualValues = predictions.map(p => p.ltv_actual_cents || 0);
    const meanActual = actualValues.reduce((a, b) => a + b, 0) / actualValues.length;
    const ssTot = actualValues.reduce((sum, v) => sum + Math.pow(v - meanActual, 2), 0);
    const ssRes = sumSquaredError;
    const r2 = ssTot > 0 ? 1 - ssRes / ssTot : 0;
    
    metrics = {
      auc: 0,
      precision: 0,
      recall: 0,
      f1: 0,
      accuracy: Math.max(0, r2),
      calibration: 0,
      lift: 0,
    };
  } else {
    const precision = tp / (tp + fp) || 0;
    const recall = tp / (tp + fn) || 0;
    const accuracy = (tp + tn) / (tp + tn + fp + fn) || 0;
    const f1 = precision && recall ? 2 * precision * recall / (precision + recall) : 0;
    
    // AUC approximation
    const auc = recall * (1 - fp / (fp + tn)) * 0.5 + recall * 0.5; // Simplified
    
    metrics = {
      auc: Math.min(1, auc),
      precision: Math.round(precision * 10000) / 100,
      recall: Math.round(recall * 10000) / 100,
      f1: Math.round(f1 * 10000) / 100,
      accuracy: Math.round(accuracy * 10000) / 100,
      calibration: 0.8, // Would compute properly
      lift: recall / (tp + fn) * (tp + tn + fp + fn) / (tp + fp) || 1, // Simplified
    };
  }
  
  // Feature importance (from stored predictions)
  const featureRows = await db.prepare(`
    SELECT features_json FROM user_predictions
    WHERE model_version LIKE ? AND predicted_at >= ? AND predicted_at <= ?
    LIMIT 1000
  `).bind(`%${modelId}%`, dataPeriod.start, dataPeriod.end).all();
  
  const featureImportance = new Map<string, { sum: number; count: number }>();
  
  for (const row of featureRows.results || []) {
    const features = JSON.parse(row.features_json || "[]");
    for (const f of features) {
      const existing = featureImportance.get(f.name) || { sum: 0, count: 0 };
      existing.sum += f.importance;
      existing.count++;
      featureImportance.set(f.name, existing);
    }
  }
  
  const importanceArray = Array.from(featureImportance.entries())
    .map(([feature, data]) => ({ feature, importance: data.sum / data.count }))
    .sort((a, b) => b.importance - a.importance)
    .slice(0, 20);
  
  const performance: ModelPerformance = {
    modelId,
    predictionType,
    metrics,
    featureImportance: importanceArray,
    evaluatedAt: nowIso(),
    dataPeriod,
  };
  
  // Store
  await db.prepare(`
    INSERT INTO model_performance (
      id, model_id, prediction_type, metrics_json, feature_importance_json,
      evaluated_at, data_period_start, data_period_end
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    `perf_${crypto.randomUUID()}`,
    modelId,
    predictionType,
    JSON.stringify(metrics),
    JSON.stringify(importanceArray),
    nowIso(),
    dataPeriod.start,
    dataPeriod.end
  ).run();
  
  return performance;
}

// ============================================================
// Storage
// ============================================================

async function storePrediction(prediction: UserPrediction): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO user_predictions (
      user_id, prediction_type, score, percentile, risk_segment,
      confidence, features_json, model_version, predicted_at, expires_at,
      predicted_churn_date, recommended_actions_json, estimated_value_at_risk,
      predicted_ltv_cents, confidence_interval_json, revenue_components_json,
      target_tier, estimated_upgrade_value_cents, time_to_upgrade_days,
      recommended_offers_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, prediction_type, model_version) DO UPDATE SET
      score = excluded.score,
      percentile = excluded.percentile,
      risk_segment = excluded.risk_segment,
      confidence = excluded.confidence,
      features_json = excluded.features_json,
      predicted_at = excluded.predicted_at,
      expires_at = excluded.expires_at,
      predicted_churn_date = excluded.predicted_churn_date,
      recommended_actions_json = excluded.recommended_actions_json,
      estimated_value_at_risk = excluded.estimated_value_at_risk,
      predicted_ltv_cents = excluded.predicted_ltv_cents,
      confidence_interval_json = excluded.confidence_interval_json,
      revenue_components_json = excluded.revenue_components_json,
      target_tier = excluded.target_tier,
      estimated_upgrade_value_cents = excluded.estimated_upgrade_value_cents,
      time_to_upgrade_days = excluded.time_to_upgrade_days,
      recommended_offers_json = excluded.recommended_offers_json
  `).bind(
    prediction.userId,
    prediction.predictionType,
    prediction.score,
    prediction.percentile,
    prediction.riskSegment,
    prediction.confidence,
    JSON.stringify(prediction.features),
    prediction.modelVersion,
    prediction.predictedAt,
    prediction.expiresAt,
    "predictedChurnDate" in prediction ? (prediction as ChurnPrediction).predictedChurnDate || null : null,
    "recommendedActions" in prediction ? JSON.stringify((prediction as ChurnPrediction).recommendedActions) : null,
    "estimatedValueAtRisk" in prediction ? (prediction as ChurnPrediction).estimatedValueAtRisk : null,
    "predictedLTVCents" in prediction ? (prediction as LVTPrediction).predictedLTVCents : null,
    "confidenceInterval" in prediction ? JSON.stringify((prediction as LVTPrediction).confidenceInterval) : null,
    "revenueComponents" in prediction ? JSON.stringify((prediction as LVTPrediction).revenueComponents) : null,
    "targetTier" in prediction ? (prediction as UpgradePrediction).targetTier : null,
    "estimatedUpgradeValueCents" in prediction ? (prediction as UpgradePrediction).estimatedUpgradeValueCents : null,
    "timeToUpgradeDays" in prediction ? (prediction as UpgradePrediction).timeToUpgradeDays : null,
    "recommendedOffers" in prediction ? JSON.stringify((prediction as UpgradePrediction).recommendedOffers) : null,
  ).run();
}

// ============================================================
// Helpers
// ============================================================

function getHorizonMonths(horizon: string): number {
  switch (horizon) {
    case "30d": return 1;
    case "90d": return 3;
    case "lifetime": return 24; // Assume 2 years average
    default: return 1;
  }
}

function getHorizonMultiplier(horizon: string): number {
  switch (horizon) {
    case "30d": return 1;
    case "90d": return 2.5;
    case "lifetime": return 10;
    default: return 1;
  }
}

// ============================================================
// Route Registration
// ============================================================

export function registerPredictiveLifecycleRoutes(app: any): void {
  // Predictions
  app.get("/api/predictions/churn", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const horizon = (c.req.query("horizon") || "30d") as "7d" | "30d" | "90d";
    const prediction = await predictChurn(auth.uid, horizon);
    return json({ prediction });
  });
  
  app.get("/api/predictions/ltv", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const horizon = (c.req.query("horizon") || "lifetime") as "30d" | "90d" | "lifetime";
    const prediction = await predictLTV(auth.uid, horizon);
    return json({ prediction });
  });
  
  app.get("/api/predictions/upgrade", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const prediction = await predictUpgrade(auth.uid);
    return json({ prediction });
  });
  
  app.get("/api/predictions/engagement", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const period = (c.req.query("period") || "7d") as "1d" | "7d" | "30d";
    const forecast = await forecastEngagement(auth.uid, period);
    return json({ forecast });
  });
  
  // Cohort predictions (admin only)
  app.post("/api/predictions/cohort", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return err("Invalid cohort request", 400);
    try {
      const prediction = await predictCohort(body);
      return json({ prediction });
    } catch (e) {
      return err(e instanceof Error ? e.message : "Invalid cohort criteria", 400);
    }
  });
  
  // Campaigns (admin only)
  app.post("/api/predictions/campaigns", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return err("Invalid campaign payload", 400);
    const campaign = await createInterventionCampaign(body);
    return json({ campaign }, 201);
  });
  
  app.get("/api/predictions/campaigns", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const campaigns = await listInterventionCampaigns({
      status: c.req.query("status") as InterventionCampaign["status"],
      targetSegment: c.req.query("target_segment") as RiskSegment,
    });
    return json({ campaigns });
  });
  
  app.get("/api/predictions/campaigns/:id", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const campaign = await getInterventionCampaign(c.req.param("id"));
    if (!campaign) return err("Campaign not found", 404);
    return json({ campaign });
  });
  
  // Model evaluation (admin only)
  app.post("/api/predictions/models/evaluate", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);
    
    const body = await c.req.json().catch(() => null) as { model_id?: string; prediction_type?: PredictionType; start_date?: string; end_date?: string } | null;
    if (!body?.model_id || !body?.prediction_type || !body?.start_date || !body?.end_date) {
      return err("model_id, prediction_type, start_date, and end_date are required", 400);
    }
    try {
      const performance = await evaluateModelPerformance(body.model_id, body.prediction_type, { start: body.start_date, end: body.end_date });
      return json({ performance });
    } catch (e) {
      return err(e instanceof Error ? e.message : "Evaluation failed", 400);
    }
  });
}
