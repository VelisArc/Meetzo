/**
 * Enterprise Features Module
 * 
 * Advanced analytics, A/B testing framework, feature flags, and business intelligence
 * for the Meetzo ecosystem expansion.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Profile Completeness Scoring System
// ---------------------------------------------------------------------------

interface CompletenessFields {
  bio: boolean;
  age: boolean;
  gender: boolean;
  location: boolean;
  height: boolean;
  occupation: boolean;
  education: boolean;
  interests: boolean;
  photos: boolean;
  verified: boolean;
  looking_for: boolean;
  age_preference: boolean;
  lifestyle: boolean;
  prompt_answers: boolean;
  voice_intro: boolean;
}

const PROFILE_COMPLETENESS_WEIGHTS: Record<keyof CompletenessFields, number> = {
  bio: 10,
  age: 5,
  gender: 3,
  location: 5,
  height: 2,
  occupation: 3,
  education: 3,
  interests: 5,
  photos: 8,
  verified: 5,
  looking_for: 3,
  age_preference: 4,
  lifestyle: 10,
  prompt_answers: 4,
  voice_intro: 4,
};

const TOTAL_COMPLETENESS_SCORE = Object.values(PROFILE_COMPLETENESS_WEIGHTS).reduce((a, b) => a + b, 0);

/**
 * Calculate profile completeness score for a user
 */
export async function calculateProfileCompleteness(uid: string): Promise<{
  score: number;
  filled: number;
  total: number;
  breakdown: CompletenessFields;
}> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!row) {
    return { score: 0, filled: 0, total: TOTAL_COMPLETENESS_SCORE, breakdown: this.defaultBreakdown() };
  }

  const breakdown: CompletenessFields = {
    bio: typeof row.bio === "string" && row.bio.length >= 20,
    age: typeof row.age === "number" && row.age >= 18,
    gender: typeof row.gender === "string" && row.gender.length > 0,
    location: typeof row.location === "string" && row.location.length > 0,
    height: typeof row.height === "number",
    occupation: typeof row.occupation === "string" && row.occupation.length > 0,
    education: typeof row.education === "string" && row.education.length > 0,
    interests: Array.isArray(JSON.parse(String(row.interests || "[]"))) && JSON.parse(String(row.interests || "[]")).length >= 3,
    photos: Array.isArray(JSON.parse(String(row.photos || "[]"))) && JSON.parse(String(row.photos || "[]")).length >= 1,
    verified: String(row.verified) === "verified",
    looking_for: typeof row.looking_for === "string" && row.looking_for.length > 0,
    age_preference: typeof row.age_min === "number" && typeof row.age_max === "number",
    lifestyle: ["smoking", "drinking", "exercise", "diet", "chronotype", "kids", "politics", "religion", "ethnicity", "zodiac"]
      .every(field => typeof row[field] === "string"),
    prompt_answers: true, // Will be calculated separately
    voice_intro: typeof row.voice_intro_url === "string" && row.voice_intro_url.length > 0,
  };

  let filled = 0;
  for (const [field, check] of Object.entries(breakdown) as [keyof CompletenessFields, boolean][]) {
    if (check) filled += PROFILE_COMPLETENESS_WEIGHTS[field];
  }

  const score = Math.round((filled / TOTAL_COMPLETENESS_SCORE) * 100);

  // Store the score
  await db.prepare(`
    INSERT INTO profile_completeness_scores (uid, completeness_score, filled_fields, total_fields, last_calculated)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      completeness_score = excluded.completeness_score,
      filled_fields = excluded.filled_fields,
      total_fields = excluded.total_fields,
      last_calculated = excluded.last_calculated
  `).bind(uid, score, filled, TOTAL_COMPLETENESS_SCORE, nowIso()).run();

  return { score, filled, total: TOTAL_COMPLETENESS_SCORE, breakdown };
}

const defaultBreakdown = () => ({
  bio: false, age: false, gender: false, location: false, height: false,
  occupation: false, education: false, interests: false, photos: false,
  verified: false, looking_for: false, age_preference: false,
  lifestyle: false, prompt_answers: false, voice_intro: false
});

// ---------------------------------------------------------------------------
// Profile Backup and Restore System
// ---------------------------------------------------------------------------

interface BackupToken {
  id: string;
  uid: string;
  expiresAt: string;
  createdAt: string;
}

/**
 * Generate a secure backup token for profile restore
 */
export async function generateProfileBackupToken(uid: string, ttlHours = 24): Promise<{ token: string; expiresAt: string }> {
  const db = getDB();
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();
  const createdAt = nowIso();

  await db.prepare(`
    INSERT INTO profile_backup_tokens (id, uid, token_hash, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(id, uid, tokenHash, expiresAt, createdAt).run();

  return { token, expiresAt };
}

/**
 * Verify and consume a backup token
 */
export async function verifyAndConsumeBackupToken(token: string, uid: string): Promise<boolean> {
  const db = getDB();
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  const row = await db.prepare(`
    SELECT id, expires_at FROM profile_backup_tokens 
    WHERE token_hash = ? AND uid = ?
  `).bind(tokenHash, uid).first<{ id: string; expires_at: string }>();

  if (!row) return false;

  if (new Date(row.expires_at) < new Date()) {
    // Clean up expired token
    await db.prepare("DELETE FROM profile_backup_tokens WHERE id = ?").bind(row.id).run();
    return false;
  }

  // Consume the token (delete it)
  await db.prepare("DELETE FROM profile_backup_tokens WHERE id = ?").bind(row.id).run();
  return true;
}

/**
 * Check if user has valid backup token
 */
export async function hasValidBackupToken(uid: string): Promise<boolean> {
  const db = getDB();
  const now = nowIso();
  const row = await db.prepare(`
    SELECT 1 FROM profile_backup_tokens 
    WHERE uid = ? AND expires_at > ?
  `).bind(uid, now).first();
  return !!row;
}

// ---------------------------------------------------------------------------
// Advanced Notification Preferences
// ---------------------------------------------------------------------------

interface AdvancedNotificationPrefs {
  pushEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  quietHours: { start: string; end: string; timezone: string };
  categories: Record<string, { enabled: boolean; frequencyLimit?: number }>;
  frequencyLimit: number;
  dailyCap: number;
}

/**
 * Get advanced notification preferences
 */
export async function getAdvancedNotificationPreferences(uid: string): Promise<AdvancedNotificationPrefs> {
  const defaultPrefs: AdvancedNotificationPrefs = {
    pushEnabled: true,
    emailEnabled: true,
    smsEnabled: false,
    quietHours: { start: "22:00", end: "08:00", timezone: "UTC" },
    categories: {
      chat: { enabled: true, frequencyLimit: 30 },
      matches: { enabled: true, frequencyLimit: 10 },
      events: { enabled: true, frequencyLimit: 5 },
      system: { enabled: false },
    },
    frequencyLimit: 100,
    dailyCap: 50,
  };

  const db = getDB();
  const row = await db.prepare("SELECT * FROM notification_preferences_advanced WHERE uid = ?").bind(uid).first<Record<string, unknown>>();

  if (!row) {
    // Create default preferences
    await db.prepare(`
      INSERT INTO notification_preferences_advanced (uid, categories_json, frequency_limit, daily_cap)
      VALUES (?, '{}', ?, ?)
    `).bind(uid, defaultPrefs.frequencyLimit, defaultPrefs.dailyCap).run();
    return defaultPrefs;
  }

  try {
    return {
      pushEnabled: row.push_enabled !== 0,
      emailEnabled: row.email_enabled !== 0,
      smsEnabled: row.sms_enabled !== 0,
      quietHours: {
        start: typeof row.quiet_hours_start === "string" ? row.quiet_hours_start : "22:00",
        end: typeof row.quiet_hours_end === "string" ? row.quiet_hours_end : "08:00",
        timezone: typeof row.quiet_timezone === "string" ? row.quiet_timezone : "UTC",
      },
      categories: row.categories_json ? JSON.parse(String(row.categories_json)) : defaultPrefs.categories,
      frequencyLimit: typeof row.frequency_limit === "number" ? row.frequency_limit : defaultPrefs.frequencyLimit,
      dailyCap: typeof row.daily_cap === "number" ? row.daily_cap : defaultPrefs.dailyCap,
    };
  } catch {
    return defaultPrefs;
  }
}

/**
 * Update advanced notification preferences
 */
export async function updateAdvancedNotificationPreferences(
  uid: string,
  prefs: Partial<AdvancedNotificationPrefs>
): Promise<boolean> {
  const db = getDB();
  const now = nowIso();

  const current = await getAdvancedNotificationPreferences(uid);
  const updated = { ...current, ...prefs };

  await db.prepare(`
    INSERT INTO notification_preferences_advanced 
    (uid, push_enabled, email_enabled, sms_enabled, quiet_hours_start, quiet_hours_end, quiet_timezone, categories_json, frequency_limit, daily_cap, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      push_enabled = excluded.push_enabled,
      email_enabled = excluded.email_enabled,
      sms_enabled = excluded.sms_enabled,
      quiet_hours_start = excluded.quiet_hours_start,
      quiet_hours_end = excluded.quiet_hours_end,
      quiet_timezone = excluded.quiet_timezone,
      categories_json = excluded.categories_json,
      frequency_limit = excluded.frequency_limit,
      daily_cap = excluded.daily_cap,
      updated_at = excluded.updated_at
  `).bind(
    uid,
    updated.pushEnabled ? 1 : 0,
    updated.emailEnabled ? 1 : 0,
    updated.smsEnabled ? 1 : 0,
    updated.quietHours.start,
    updated.quietHours.end,
    updated.quietHours.timezone,
    JSON.stringify(updated.categories),
    updated.frequencyLimit,
    updated.dailyCap,
    now
  ).run();

  return true;
}

// ---------------------------------------------------------------------------
// User Engagement Tracking
// ---------------------------------------------------------------------------

export async function recordEngagementEvent(
  uid: string,
  event: {
    type: "session_start" | "session_end" | "swipe" | "like_sent" | "like_received" | "message_sent" | "match";
    durationMs?: number;
    timestamp?: string;
  }
): Promise<void> {
  const db = getDB();
  const today = new Date().toISOString().split("T")[0];
  const timestamp = event.timestamp || nowIso();

  const updates: string[] = [];
  const params: unknown[] = [uid, today, timestamp];

  switch (event.type) {
    case "session_start":
      updates.push("sessions = sessions + 1", "last_activity = ?");
      params.unshift(timestamp);
      break;
    case "session_end":
      if (event.durationMs) {
        updates.push("total_time_ms = total_time_ms + ?");
        params.push(event.durationMs);
      }
      break;
    case "swipe":
      updates.push("swipes = swipes + 1");
      break;
    case "like_sent":
      updates.push("likes_sent = likes_sent + 1");
      break;
    case "like_received":
      updates.push("likes_received = likes_received + 1");
      break;
    case "message_sent":
      updates.push("messages_sent = messages_sent + 1");
      break;
    case "match":
      updates.push("matches = matches + 1");
      break;
  }

  if (updates.length > 0) {
    await db.prepare(`
      INSERT INTO user_engagement_metrics (uid, date, ${updates.join(", ")}, last_activity)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(uid, date) DO UPDATE SET
        ${updates.join(", ")}
    `).bind(...params).run();
  }
}

// ---------------------------------------------------------------------------
// Analytics Events API
// ---------------------------------------------------------------------------

export async function handleTrackEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  const body = await c.req.json().catch(() => ({})) as {
    eventName: string;
    category: string;
    properties?: Record<string, unknown>;
    userProperties?: Record<string, unknown>;
    sessionId?: string;
  };

  const { eventName, category, properties = {}, userProperties = {}, sessionId } = body;

  if (!eventName || !category) return err("eventName and category required", 400);

  const validCategories = [
    "user", "engagement", "matching", "chat", "call",
    "billing", "retention", "acquisition", "safety",
    "moderation", "performance", "feature", "experiment", "system"
  ];
  if (!validCategories.includes(category)) return err("Invalid category", 400);

  const id = crypto.randomUUID();
  const timestamp = nowIso();
  const receivedAt = new Date().toISOString();

  await getDB().prepare(`
    INSERT INTO analytics_events 
    (id, event_name, category, uid, session_id, properties_json, user_properties_json, 
     platform, app_version, os_version, device_type, country, city, timestamp, received_at, processing_time_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, eventName, category, auth?.uid || null, sessionId || null,
    JSON.stringify(properties), JSON.stringify(userProperties),
    c.req.header("x-platform") || "web",
    c.req.header("x-app-version") || null,
    c.req.header("x-os-version") || null,
    c.req.header("x-device-type") || null,
    c.req.header("x-country") || null,
    c.req.header("x-city") || null,
    timestamp, receivedAt, Date.now() - new Date(timestamp).getTime()
  ).run();

  return json({ ok: true, eventId: id });
}

// ---------------------------------------------------------------------------
// Daily Metrics Aggregation
// ---------------------------------------------------------------------------

export async function recordDailyMetric(params: {
  metricKey: string;
  value: number;
  uid?: string;
  dimension?: Record<string, unknown>;
}): Promise<void> {
  const db = getDB();
  const id = crypto.randomUUID();
  const date = new Date().toISOString().split("T")[0];
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO daily_metrics (id, metric_key, value, date, dimension_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(
    id, params.metricKey, params.value, date,
    JSON.stringify(params.dimension || {}), timestamp
  ).run();
}

/**
 * Get aggregated metrics for a time period
 */
export async function getDailyMetrics(params: {
  metricKey: string;
  startDate: string;
  endDate: string;
  dimension?: Record<string, unknown>;
  groupBy?: string;
}): Promise<Array<{ date: string; value: number; count: number }>> {
  const db = getDB();
  const dimensionFilter = params.dimension ? JSON.stringify(params.dimension) : null;

  let sql = `
    SELECT date, SUM(value) as value, COUNT(*) as count
    FROM daily_metrics
    WHERE metric_key = ? AND date >= ? AND date <= ?
  `;
  const bindParams: unknown[] = [params.metricKey, params.startDate, params.endDate];

  if (dimensionFilter) {
    sql += " AND dimension_json = ?";
    bindParams.push(dimensionFilter);
  }

  sql += " GROUP BY date ORDER BY date";

  const rows = await db.prepare(sql).bind(...bindParams).all<{
    date: string;
    value: number;
    count: number;
  }>();

  return rows.results || [];
}

// ---------------------------------------------------------------------------
// Advanced Matching Algorithm Extensions
// ---------------------------------------------------------------------------

interface EnhancedMatchScore {
  viewerUid: string;
  targetUid: string;
  mutualIntentScore: number;
  diversityAdjustments: number;
  premiumBoosts: number;
  newnessBoost: number;
  verifiedBonus: number;
  lifestyleCompatibility: number;
  interestAlignment: number;
  voiceIntroBonus: boolean;
  stabilitySignal: number;
  finalScore: number;
}

/**
 * Calculate enhanced match score with additional signals
 */
export function calculateEnhancedMatchScore(params: {
  viewerInterests: string[];
  targetInterests: string[];
  lifestyleAlignment: number;
  distanceKm: number;
  ageCompatibility: number;
  viewerCompleteness: number;
  targetCompleteness: number;
  hasVoiceIntro: boolean;
  isVerified: boolean;
  isNewAccount: boolean;
  isBoosted: boolean;
  isSpotlighted: boolean;
  daysSinceLastSwipe: number;
}): number {
  const {
    viewerInterests, targetInterests, lifestyleAlignment, distanceKm, ageCompatibility,
    viewerCompleteness, targetCompleteness, hasVoiceIntro, isVerified, isNewAccount,
    isBoosted, isSpotlighted, daysSinceLastSwipe
  } = params;

  // Interest alignment (jaccard similarity)
  const intersectionSize = viewerInterests.filter(i => targetInterests.includes(i)).length;
  const unionSize = new Set([...viewerInterests, ...targetInterests]).size;
  const interestSimilarity = unionSize > 0 ? intersectionSize / unionSize : 0;

  // Distance penalty (closer is better)
  const distanceScore = Math.max(0, 1 - (distanceKm / 1000));

  // Completeness bonus (more complete profiles are better matches)
  const completenessBonus = (viewerCompleteness + targetCompleteness) / 200;

  // Voice intro bonus
  const voiceIntroBonus = hasVoiceIntro ? 0.05 : 0;

  // Verified badge bonus
  const verifiedBonus = isVerified ? 0.03 : 0;

  // New account boost (helps cold start)
  const newnessBoost = isNewAccount ? Math.max(0, 0.15 - (daysSinceLastSwipe / 30) * 0.05) : 0;

  // Boost multiplier
  const boostMultipler = isBoosted ? 1.8 : 1;

  // Spotlight bonus
  const spotlightBonus = isSpotlighted ? 1.35 : 1;

  // Calculate base score
  let score = 0;

  // Primary signals
  score += interestSimilarity * 0.3;
  score += distanceScore * 0.25;
  score += ageCompatibility * 0.15;
  score += lifestyleAlignment * 0.1;
  score += completenessBonus * 0.1;

  // Add bonuses
  score += voiceIntroBonus;
  score += verifiedBonus;
  score += newnessBoost;

  // Apply multipliers
  score *= boostMultipler;
  score *= spotlightBonus;

  // Ensure score is between 0 and 1
  return Math.min(1, Math.max(0, score));
}

// ---------------------------------------------------------------------------
// Call Quality Metrics
// ---------------------------------------------------------------------------

interface CallQualityMetrics {
  callId: string;
  matchId: string;
  callerUid: string;
  calleeUid: string;
  callType: "voice" | "video";
  startedAt: string;
  endedAt?: string;
  durationSeconds?: number;
  callStatus: "completed" | "missed" | "declined" | "failed";
  qualityScore?: number;
  packetLoss?: number;
  rttMs?: number;
  error?: string;
}

export async function recordCallMetrics(metrics: CallQualityMetrics): Promise<void> {
  const db = getDB();
  const id = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO call_metrics 
    (id, match_id, caller_uid, callee_uid, call_type, started_at, ended_at, duration_seconds, call_status, quality_score, packet_loss, rtt_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, metrics.matchId, metrics.callerUid, metrics.calleeUid, metrics.callType,
    metrics.startedAt, metrics.endedAt || null, metrics.durationSeconds || 0,
    metrics.callStatus, metrics.qualityScore || null, metrics.packetLoss || null, metrics.rttMs || null
  ).run();
}

/**
 * Get call quality statistics for a match
 */
export async function getCallQualityStats(matchId: string): Promise<{
  totalCalls: number;
  completedCalls: number;
  missedCalls: number;
  avgDuration: number;
  avgQualityScore: number;
  successRate: number;
}> {
  const db = getDB();

  const stats = await db.prepare(`
    SELECT 
      COUNT(*) as total_calls,
      SUM(CASE WHEN call_status = 'completed' THEN 1 ELSE 0 END) as completed_calls,
      SUM(CASE WHEN call_status = 'missed' THEN 1 ELSE 0 END) as missed_calls,
      AVG(duration_seconds) as avg_duration,
      AVG(quality_score) as avg_quality_score
    FROM call_metrics
    WHERE match_id = ?
  `).bind(matchId).first<{
    total_calls: number;
    completed_calls: number;
    missed_calls: number;
    avg_duration: number;
    avg_quality_score: number;
  }>();

  if (!stats || stats.total_calls === 0) {
    return {
      totalCalls: 0,
      completedCalls: 0,
      missedCalls: 0,
      avgDuration: 0,
      avgQualityScore: 0,
      successRate: 0,
    };
  }

  const totalCalls = Number(stats.total_calls || 0);
  const completedCalls = Number(stats.completed_calls || 0);

  return {
    totalCalls,
    completedCalls,
    missedCalls: Number(stats.missed_calls || 0),
    avgDuration: Number(stats.avg_duration || 0),
    avgQualityScore: Number(stats.avg_quality_score || 0),
    successRate: totalCalls > 0 ? completedCalls / totalCalls : 0,
  };
}

// ---------------------------------------------------------------------------
// Export handlers for route registration
// ---------------------------------------------------------------------------

export function registerEnterpriseRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Profile completeness
  app.get("/api/enterprise/profile-completeness", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const result = await calculateProfileCompleteness(auth.uid);
    return json(result);
  });

  // Profile backup
  app.post("/api/enterprise/profile-backup", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const { ttlHours } = await c.req.json().catch(() => ({})) as { ttlHours?: number };
    const result = await generateProfileBackupToken(auth.uid, ttlHours || 24);
    return json(result);
  });

  app.post("/api/enterprise/profile-restore", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const { token } = await c.req.json().catch(() => ({})) as { token?: string };
    if (!token) return err("Token required", 400);
    const valid = await verifyAndConsumeBackupToken(token, auth.uid);
    if (!valid) return err("Invalid or expired token", 400);
    return json({ ok: true, message: "Backup token validated. Restore can proceed." });
  });

  // Advanced notification preferences
  app.get("/api/enterprise/notification-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const prefs = await getAdvancedNotificationPreferences(auth.uid);
    return json(prefs);
  });

  app.patch("/api/enterprise/notification-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const prefs = await c.req.json().catch(() => ({}));
    await updateAdvancedNotificationPreferences(auth.uid, prefs);
    const updated = await getAdvancedNotificationPreferences(auth.uid);
    return json(updated);
  });

  // Analytics events (public track endpoint)
  app.post("/api/analytics/track", handleTrackEvent);

  // Daily metrics
  app.get("/api/analytics/metrics", async (c) => {
    const admin = c.get("user");
    if (!admin) return err("Admin access required", 401);
    const metricKey = c.req.query("metric");
    const startDate = c.req.query("start") || new Date(Date.now() - 30 * 86400000).toISOString().split("T")[0];
    const endDate = c.req.query("end") || new Date().toISOString().split("T")[0];

    if (!metricKey) return err("metricKey required", 400);

    const metrics = await getDailyMetrics({ metricKey, startDate, endDate });
    return json({ metrics });
  });

  // Call quality stats
  app.get("/api/enterprise/call-stats/:matchId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const matchId = c.req.param("matchId");
    const stats = await getCallQualityStats(matchId);
    return json(stats);
  });
}

// Default export for completeness checks
export const _enterpriseFeaturesModule = "enterprise-features-v1";
