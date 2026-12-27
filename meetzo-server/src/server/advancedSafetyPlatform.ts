/**
 * Meetzo Advanced Safety & Trust Platform
 *
 * Real-time threat detection, automated content moderation,
 * trust scoring, behavioral analysis, incident response,
 * and comprehensive safety tooling.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { revokeLiveSessions } from "./chat.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Safety Types
interface TrustScore {
  uid: string;
  overall: number; // 0-1000
  components: {
    identity: number;      // Verification, document checks
    behavioral: number;    // Activity patterns, consistency
    social: number;        // Reports, blocks, feedback
    financial: number;     // Payment history, disputes
    tenure: number;        // Account age, activity
    network: number;       // Connections, mutual trust
  };
  factors: TrustFactor[];
  lastCalculated: string;
  trend: "improving" | "stable" | "declining";
  riskLevel: "very_low" | "low" | "medium" | "high" | "critical";
}

interface TrustFactor {
  id: string;
  name: string;
  category: "identity" | "behavioral" | "social" | "financial" | "tenure" | "network";
  impact: number; // -100 to +100
  description: string;
  evidence: string;
  weight: number;
}

interface SafetyIncident {
  id: string;
  type: "harassment" | "scam" | "fake_profile" | "inappropriate_content" | "spam" | "violence" | "self_harm" | "minor_safety" | "privacy_violation" | "other";
  severity: "low" | "medium" | "high" | "critical";
  status: "open" | "investigating" | "resolved" | "dismissed" | "escalated";
  reporterUid: string;
  reportedUid: string;
  matchId?: string;
  messageId?: string;
  contentId?: string;
  description: string;
  evidence: SafetyEvidence[];
  assignedTo?: string;
  resolution?: string;
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
  slaDeadline: string;
}

interface SafetyEvidence {
  id: string;
  type: "screenshot" | "message" | "profile" | "transaction" | "location" | "device" | "network" | "behavioral" | "ml_detection";
  content: string;
  metadata: Record<string, unknown>;
  collectedAt: string;
  collector: "user" | "system" | "moderator" | "ml_model";
}

interface ModerationAction {
  id: string;
  incidentId: string;
  type: "warning" | "content_removal" | "temp_suspension" | "perm_ban" | "shadow_ban" | "feature_restriction" | "verification_required" | "trust_score_adjustment" | "notification";
  targetUid: string;
  moderatorUid: string;
  reason: string;
  duration?: number; // hours, for temp actions
  metadata: Record<string, unknown>;
  createdAt: string;
  expiresAt?: string;
  isActive: boolean;
}

interface ThreatDetection {
  id: string;
  type: "account_takeover" | "bot_network" | "romance_scam" | "money_laundering" | "catfishing" | "coordinated_harassment" | "spam_campaign" | "fake_gps" | "device_farm" | "credential_stuffing";
  severity: "low" | "medium" | "high" | "critical";
  status: "detected" | "investigating" | "confirmed" | "false_positive" | "mitigated";
  affectedUids: string[];
  indicators: ThreatIndicator[];
  confidence: number; // 0-1
  detectedAt: string;
  mitigatedAt?: string;
  autoMitigated: boolean;
}

interface ThreatIndicator {
  type: "velocity" | "pattern" | "similarity" | "anomaly" | "reputation" | "network" | "behavioral" | "content" | "device" | "location";
  description: string;
  value: number;
  threshold: number;
  weight: number;
}

interface UserSafetySettings {
  uid: string;
  // Visibility
  showOnlineStatus: boolean;
  showLastSeen: boolean;
  showReadReceipts: boolean;
  showTypingIndicator: boolean;
  // Interaction controls
  whoCanMessage: "everyone" | "matches_only" | "verified_only" | "nobody";
  whoCanSuperLike: "everyone" | "matches_only" | "verified_only" | "nobody";
  whoCanSeeProfile: "everyone" | "matches_only" | "verified_only" | "nobody";
  // Content filters
  blurExplicitImages: boolean;
  filterOffensiveLanguage: boolean;
  hideDeletedMessages: boolean;
  // Location safety
  hideDistance: boolean;
  approximateLocation: boolean;
  shareLocationWithMatches: boolean;
  shareLocationWithTrusted: boolean;
  // Notifications
  notifyOnMatch: boolean;
  notifyOnMessage: boolean;
  notifyOnSafetyAlert: boolean;
  silentHours: { enabled: boolean; start: string; end: string; timezone: string };
  // Emergency
  emergencyContacts: Array<{ name: string; phone: string; relationship: string }>;
  trustedContacts: string[]; // UIDs
  // Auto-blocking
  autoBlockReported: boolean;
  autoBlockSuspicious: boolean;
  updatedAt: string;
}

// Default safety settings
const DEFAULT_SAFETY_SETTINGS: Omit<UserSafetySettings, "uid" | "updatedAt"> = {
  showOnlineStatus: true,
  showLastSeen: true,
  showReadReceipts: true,
  showTypingIndicator: true,
  whoCanMessage: "matches_only",
  whoCanSuperLike: "everyone",
  whoCanSeeProfile: "everyone",
  blurExplicitImages: true,
  filterOffensiveLanguage: true,
  hideDeletedMessages: true,
  hideDistance: false,
  approximateLocation: false,
  shareLocationWithMatches: false,
  shareLocationWithTrusted: true,
  notifyOnMatch: true,
  notifyOnMessage: true,
  notifyOnSafetyAlert: true,
  silentHours: { enabled: false, start: "22:00", end: "08:00", timezone: "UTC" },
  emergencyContacts: [],
  trustedContacts: [],
  autoBlockReported: false,
  autoBlockSuspicious: true,
};

// ML Model for content moderation (simplified)
const MODERATION_CATEGORIES = [
  "sexual_content",
  "hate_speech",
  "harassment",
  "violence",
  "self_harm",
  "illegal_activities",
  "spam",
  "scam",
  "fake_profile",
  "personal_info",
  "extremism",
  "bullying",
];

// Get user's trust score
export async function handleGetTrustScore(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;
  const isOwn = targetUid === auth.uid;

  // Check if user can view other's trust score
  if (!isOwn) {
    const isAdmin = await isAdminUser(auth.uid);
    if (!isAdmin) return err("Forbidden", 403);
  }

  const db = getDB();
  const row = await db.prepare("SELECT * FROM trust_scores WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();

  if (!row) {
    // Calculate initial trust score
    const trustScore = await calculateTrustScore(targetUid);
    return json(c, trustScore);
  }

  const safeJsonParse = <T>(value: unknown, fallback: T): T => {
    if (typeof value !== "string" || !value) return fallback;
    try { return JSON.parse(value) as T; } catch { return fallback; }
  };

  return json(c, {
    uid: String(row.uid),
    overall: Number(row.overall_score ?? (Number(row.score || 0) * 10)),
    components: safeJsonParse(row.components, {}),
    factors: safeJsonParse(row.factors || row.factors_json, []),
    lastCalculated: String(row.last_calculated || row.last_updated || ""),
    trend: String(row.trend || "stable"),
    riskLevel: String(row.risk_level || row.level || "medium"),
  });
}

async function calculateTrustScore(uid: string): Promise<TrustScore> {
  const db = getDB();

  // Fetch data for scoring
  const [profile, stats, reports, blocks, payments, social, devices] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first(),
    db.prepare("SELECT COUNT(*) as count, MAX(created_at) as latest FROM reports WHERE reported_uid = ? AND status != 'dismissed'").bind(uid).first(),
    db.prepare("SELECT COUNT(*) as count FROM blocks WHERE blocked_uid = ?").bind(uid).first(),
    db.prepare("SELECT COUNT(*) as count, SUM(amount) as total FROM payments WHERE uid = ? AND status IN ('captured', 'partially_refunded') AND amount > 0").bind(uid).first(),
    db.prepare("SELECT COUNT(*) as matches, COUNT(CASE WHEN datetime(created_at) > datetime('now', '-30 days') THEN 1 END) as recent_matches FROM matches WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)").bind(uid).first(),
    db.prepare("SELECT COUNT(*) as count FROM push_devices WHERE uid = ?").bind(uid).first(),
  ]);

  const factors: TrustFactor[] = [];
  let identityScore = 0, behavioralScore = 0, socialScore = 0, financialScore = 0, tenureScore = 0, networkScore = 0;

  const parseArrayLen = (value: unknown): number => {
    if (Array.isArray(value)) return value.length;
    if (typeof value !== "string" || !value) return 0;
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  };

  // Identity (0-200)
  if (profile) {
    if (profile.verified === "verified") { identityScore += 80; factors.push({ id: "verified", name: "Identity Verified", category: "identity", impact: 80, description: "Profile verified with selfie", evidence: "verification_badge", weight: 1.0 }); }
    else if (profile.verified === "pending") { identityScore += 20; factors.push({ id: "verification_pending", name: "Verification Pending", category: "identity", impact: 20, description: "Verification submitted", evidence: "pending_review", weight: 0.5 }); }
    else { factors.push({ id: "not_verified", name: "Not Verified", category: "identity", impact: -30, description: "No identity verification", evidence: "no_badge", weight: 1.0 }); }

    if (profile.premium_status === "active") { identityScore += 30; factors.push({ id: "premium", name: "Premium Subscriber", category: "identity", impact: 30, description: "Active premium subscription", evidence: "payment_history", weight: 0.8 }); }

    if (parseArrayLen(profile.photos) >= 3) { identityScore += 20; factors.push({ id: "photos", name: "Multiple Photos", category: "identity", impact: 20, description: "3+ profile photos uploaded", evidence: "photo_count", weight: 0.7 }); }

    if (profile.bio && (profile.bio as string).length > 50) { identityScore += 15; factors.push({ id: "bio", name: "Detailed Bio", category: "identity", impact: 15, description: "Complete profile bio", evidence: "bio_length", weight: 0.5 }); }

    if (parseArrayLen(profile.interests) >= 5) { identityScore += 10; factors.push({ id: "interests", name: "Rich Interests", category: "identity", impact: 10, description: "5+ interests listed", evidence: "interests_count", weight: 0.4 }); }
  }

  // Behavioral (0-200) — read canonical profile_stats columns
  if (stats) {
    const repliesSent = Number(stats.replies_sent ?? stats.messages_sent ?? 0);
    if (repliesSent > 100) { behavioralScore += 40; factors.push({ id: "active_messaging", name: "Active Communicator", category: "behavioral", impact: 40, description: "100+ replies sent", evidence: "message_count", weight: 0.8 }); }
    else if (repliesSent > 10) { behavioralScore += 20; factors.push({ id: "some_messaging", name: "Regular Messaging", category: "behavioral", impact: 20, description: "10+ replies sent", evidence: "message_count", weight: 0.6 }); }

    const retentionRate = Number(stats.retention_rate ?? 0);
    if (retentionRate >= 0.8 && Number(stats.matches ?? 0) >= 3) { behavioralScore += 30; factors.push({ id: "consistent_retention", name: "Strong Match Retention", category: "behavioral", impact: 30, description: "80%+ matches retained", evidence: "retention_rate", weight: 0.9 }); }
    else if (retentionRate >= 0.5 && Number(stats.matches ?? 0) >= 1) { behavioralScore += 15; factors.push({ id: "healthy_retention", name: "Healthy Match Retention", category: "behavioral", impact: 15, description: "50%+ matches retained", evidence: "retention_rate", weight: 0.7 }); }

    if (Number(stats.profile_views ?? 0) > 20) { behavioralScore += 25; factors.push({ id: "engaged_profile", name: "Engaged Profile", category: "behavioral", impact: 25, description: "High community visibility", evidence: "profile_views", weight: 0.7 }); }
  }

  // Social (0-200)
  const reportCount = Number(reports?.count || 0);
  const blockCount = Number(blocks?.count || 0);

  if (reportCount === 0) { socialScore += 50; factors.push({ id: "no_reports", name: "No Reports", category: "social", impact: 50, description: "Never reported by other users", evidence: "clean_record", weight: 1.0 }); }
  else if (reportCount <= 2) { socialScore -= reportCount * 30; factors.push({ id: "few_reports", name: "Few Reports", category: "social", impact: -reportCount * 30, description: `${reportCount} report(s) received`, evidence: "report_history", weight: 1.0 }); }
  else { socialScore -= 100; factors.push({ id: "many_reports", name: "Multiple Reports", category: "social", impact: -100, description: `${reportCount} reports received`, evidence: "report_history", weight: 1.0 }); }

  if (blockCount === 0) { socialScore += 30; factors.push({ id: "no_blocks", name: "Never Blocked", category: "social", impact: 30, description: "Never blocked by other users", evidence: "clean_blocks", weight: 0.8 }); }
  else { socialScore -= blockCount * 20; factors.push({ id: "blocks", name: "Blocked by Others", category: "social", impact: -blockCount * 20, description: `Blocked by ${blockCount} user(s)`, evidence: "block_history", weight: 0.9 }); }

  if (social && Number(social.matches) > 0) {
    const matchRate = Number(social.recent_matches) / Math.max(1, Number(social.matches));
    if (matchRate > 0.1) { socialScore += 40; factors.push({ id: "good_match_rate", name: "Good Match Rate", category: "social", impact: 40, description: "High mutual interest rate", evidence: "match_stats", weight: 0.8 }); }
  }

  // Financial (0-150)
  const paymentCount = Number(payments?.count || 0);
  const paymentTotal = Number(payments?.total || 0);
  if (paymentCount > 0) {
    financialScore += Math.min(50, paymentCount * 10);
    factors.push({ id: "payment_history", name: "Payment History", category: "financial", impact: Math.min(50, paymentCount * 10), description: `${paymentCount} successful payment(s)`, evidence: "payment_records", weight: 0.9 });
  }
  if (paymentTotal > 100) { financialScore += 30; factors.push({ id: "high_value", name: "High Value Customer", category: "financial", impact: 30, description: "Significant platform investment", evidence: "payment_total", weight: 0.7 }); }

  // Tenure (0-150)
  if (profile?.created_at) {
    const accountAgeDays = (Date.now() - Date.parse(profile.created_at)) / (1000 * 60 * 60 * 24);
    if (accountAgeDays > 365) { tenureScore += 60; factors.push({ id: "veteran", name: "Veteran User", category: "tenure", impact: 60, description: "1+ year on platform", evidence: "account_age", weight: 1.0 }); }
    else if (accountAgeDays > 90) { tenureScore += 40; factors.push({ id: "established", name: "Established User", category: "tenure", impact: 40, description: "90+ days on platform", evidence: "account_age", weight: 0.8 }); }
    else if (accountAgeDays > 30) { tenureScore += 20; factors.push({ id: "active_month", name: "Active Month", category: "tenure", impact: 20, description: "30+ days on platform", evidence: "account_age", weight: 0.6 }); }
    else { tenureScore += 5; factors.push({ id: "new_user", name: "New User", category: "tenure", impact: 5, description: "Recently joined", evidence: "account_age", weight: 0.3 }); }
  }

  // Network (0-100)
  const deviceCount = Number(devices?.count || 0);
  if (deviceCount > 1) { networkScore += 20; factors.push({ id: "multi_device", name: "Multi-Device", category: "network", impact: 20, description: "Accessed from multiple devices", evidence: "device_count", weight: 0.5 }); }
  if (deviceCount > 0) { networkScore += 10; factors.push({ id: "has_device", name: "Registered Device", category: "network", impact: 10, description: "Has registered device", evidence: "device_registry", weight: 0.4 }); }

  // Calculate overall
  const maxPossible = 1000;
  const rawScore = identityScore + behavioralScore + socialScore + financialScore + tenureScore + networkScore;
  const overall = Math.max(0, Math.min(1000, rawScore + 200)); // Base 200

  // Determine risk level
  let riskLevel: TrustScore["riskLevel"] = "very_low";
  if (overall < 300) riskLevel = "critical";
  else if (overall < 450) riskLevel = "high";
  else if (overall < 600) riskLevel = "medium";
  else if (overall < 750) riskLevel = "low";

  // Determine trend (simplified)
  const trend: TrustScore["trend"] = "stable";

  const trustScore: TrustScore = {
    uid,
    overall,
    components: { identity: identityScore, behavioral: behavioralScore, social: socialScore, financial: financialScore, tenure: tenureScore, network: networkScore },
    factors,
    lastCalculated: nowIso(),
    trend,
    riskLevel,
  };

  // Persist. `trust_scores` is shared with the moderation/social-proof trust
  // engines: `score`/`level`/`factors_json`/`last_updated` are the NOT NULL
  // base columns, and the 0-1000 platform score lives in `overall_score`
  // (there is no `overall` column).
  await db.prepare(`
    INSERT INTO trust_scores (uid, score, level, factors_json, last_updated, overall_score, components, factors, last_calculated, trend, risk_level)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      score = excluded.score,
      level = excluded.level,
      factors_json = excluded.factors_json,
      last_updated = excluded.last_updated,
      overall_score = excluded.overall_score,
      components = excluded.components,
      factors = excluded.factors,
      last_calculated = excluded.last_calculated,
      trend = excluded.trend,
      risk_level = excluded.risk_level
  `).bind(
    uid,
    overall / 10,
    riskLevel,
    JSON.stringify(factors),
    trustScore.lastCalculated,
    overall,
    JSON.stringify(trustScore.components),
    JSON.stringify(factors),
    trustScore.lastCalculated,
    trend,
    riskLevel,
  ).run();

  return trustScore;
}

// Safety incident management
export async function handleCreateSafetyIncident(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `incident:create:${auth.uid}`, 10, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const body = await c.req.json().catch(() => null) as {
    type: SafetyIncident["type"];
    severity: SafetyIncident["severity"];
    reportedUid: string;
    matchId?: string;
    messageId?: string;
    contentId?: string;
    description: string;
    evidence?: SafetyEvidence[];
  } | null;

  if (!body || !body.type || !body.severity || !body.reportedUid || !body.description) {
    return err("Required fields: type, severity, reportedUid, description", 400);
  }

  if (body.reportedUid === auth.uid) return err("Cannot report yourself", 400);

  // Check if reported user exists
  const db = getDB();
  const reported = await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(body.reportedUid).first();
  if (!reported) return err("Reported user not found", 404);

  // Check for existing open incident
  const existing = await db.prepare("SELECT id FROM safety_incidents WHERE reporter_uid = ? AND reported_uid = ? AND status IN ('open', 'investigating')").bind(auth.uid, body.reportedUid).first();
  if (existing) return err("Incident already exists for this user", 409);

  const id = crypto.randomUUID();
  const now = nowIso();

  // Calculate SLA deadline based on severity
  const slaHours = { low: 72, medium: 24, high: 4, critical: 1 };
  const slaDeadline = new Date(Date.now() + slaHours[body.severity] * 60 * 60 * 1000).toISOString();

  const incident: SafetyIncident = {
    id,
    type: body.type,
    severity: body.severity,
    status: "open",
    reporterUid: auth.uid,
    reportedUid: body.reportedUid,
    matchId: body.matchId,
    messageId: body.messageId,
    contentId: body.contentId,
    description: body.description.slice(0, 5000),
    evidence: body.evidence || [],
    slaDeadline,
    createdAt: now,
    updatedAt: now,
  };

  await db.prepare(`
    INSERT INTO safety_incidents (id, type, severity, status, reporter_uid, reported_uid, match_id, message_id, content_id, description, evidence, sla_deadline, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, incident.type, incident.severity, incident.status,
    incident.reporterUid, incident.reportedUid,
    incident.matchId || null, incident.messageId || null, incident.contentId || null,
    incident.description, JSON.stringify(incident.evidence),
    incident.slaDeadline, incident.createdAt, incident.updatedAt
  ).run();

  // Auto-escalate critical incidents
  if (body.severity === "critical") {
    await escalateIncident(id, "critical_severity");
  }

  // Notify reported user's trusted contacts if enabled
  await notifyTrustedContacts(body.reportedUid, incident);

  return json(c, incident, 201);
}

async function escalateIncident(incidentId: string, reason: string): Promise<void> {
  const db = getDB();
  await db.prepare("UPDATE safety_incidents SET status = 'escalated', updated_at = ? WHERE id = ?").bind(nowIso(), incidentId).run();

  // Notify safety team (in production, send to Slack, PagerDuty, etc.)
  console.warn(`[SAFETY ESCALATION] Incident ${incidentId}: ${reason}`);
}

async function notifyTrustedContacts(uid: string, incident: SafetyIncident): Promise<void> {
  const db = getDB();
  const settings = await db.prepare("SELECT trusted_contacts FROM user_safety_settings WHERE uid = ?").bind(uid).first<{ trusted_contacts: string }>();

  if (settings?.trusted_contacts) {
    const contacts = JSON.parse(settings.trusted_contacts) as string[];
    for (const contactUid of contacts) {
      // Send notification (implementation depends on notification system)
      console.log(`[SAFETY NOTIFY] Trusted contact ${contactUid} notified about incident ${incident.id} for user ${uid}`);
    }
  }
}

export async function handleGetSafetyIncidents(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  const status = c.req.query("status");
  const type = c.req.query("type");
  const severity = c.req.query("severity");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 200);
  const offset = parseInt(c.req.query("offset") || "0");

  const db = getDB();
  let sql = "SELECT * FROM safety_incidents WHERE 1=1";
  const params: unknown[] = [];

  if (!isAdmin) {
    sql += " AND (reporter_uid = ? OR reported_uid = ?)";
    params.push(auth.uid, auth.uid);
  }
  if (status) { sql += " AND status = ?"; params.push(status); }
  if (type) { sql += " AND type = ?"; params.push(type); }
  if (severity) { sql += " AND severity = ?"; params.push(severity); }

  sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json(c, {
    incidents: (rows.results || []).map(row => ({
      id: String(row.id),
      type: String(row.type),
      severity: String(row.severity),
      status: String(row.status),
      reporterUid: String(row.reporter_uid),
      reportedUid: String(row.reported_uid),
      matchId: row.match_id ? String(row.match_id) : null,
      messageId: row.message_id ? String(row.message_id) : null,
      contentId: row.content_id ? String(row.content_id) : null,
      description: String(row.description),
      evidence: JSON.parse(String(row.evidence || "[]")),
      assignedTo: row.assigned_to ? String(row.assigned_to) : null,
      resolution: row.resolution ? String(row.resolution) : null,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      slaDeadline: String(row.sla_deadline),
    })),
  });
}

export async function handleUpdateSafetyIncident(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const incidentId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as {
    status?: SafetyIncident["status"];
    assignedTo?: string;
    resolution?: string;
    severity?: SafetyIncident["severity"];
  } | null;

  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const incident = await db.prepare("SELECT * FROM safety_incidents WHERE id = ?").bind(incidentId).first<Record<string, unknown>>();
  if (!incident) return err("Incident not found", 404);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.status) { updates.push("status = ?"); params.push(body.status); }
  if (body.assignedTo) { updates.push("assigned_to = ?"); params.push(body.assignedTo); }
  if (body.resolution) { updates.push("resolution = ?"); params.push(body.resolution); }
  if (body.severity) { updates.push("severity = ?"); params.push(body.severity); }

  if (body.status && ["resolved", "dismissed"].includes(body.status)) {
    updates.push("resolved_at = ?");
    params.push(nowIso());
  }

  if (updates.length === 0) return err("No valid updates", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(incidentId);

  await db.prepare(`UPDATE safety_incidents SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();

  return json(c, { ok: true });
}

// Moderation actions
export async function handleCreateModerationAction(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as {
    incidentId: string;
    type: ModerationAction["type"];
    targetUid: string;
    reason: string;
    duration?: number;
    metadata?: Record<string, unknown>;
  } | null;

  if (!body || !body.incidentId || !body.type || !body.targetUid || !body.reason) {
    return err("Required fields: incidentId, type, targetUid, reason", 400);
  }

  const db = getDB();
  const incident = await db.prepare("SELECT * FROM safety_incidents WHERE id = ?").bind(body.incidentId).first();
  if (!incident) return err("Incident not found", 404);

  const id = crypto.randomUUID();
  const now = nowIso();
  const expiresAt = body.duration ? new Date(Date.now() + body.duration * 60 * 60 * 1000).toISOString() : null;

  const action: ModerationAction = {
    id,
    incidentId: body.incidentId,
    type: body.type,
    targetUid: body.targetUid,
    moderatorUid: auth.uid,
    reason: body.reason,
    duration: body.duration,
    metadata: body.metadata || {},
    createdAt: now,
    expiresAt,
    isActive: true,
  };

  await db.prepare(`
    INSERT INTO moderation_actions (id, moderator_uid, action_type, target_type, target_id, reason, evidence_json, duration_hours, created_at, uid, type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    action.moderatorUid,
    action.type,
    "user",
    action.targetUid,
    action.reason,
    JSON.stringify({ metadata: action.metadata, expiresAt: action.expiresAt, isActive: action.isActive }),
    action.duration ?? null,
    action.createdAt,
    action.targetUid,
    action.type,
  ).run();

  // Apply action immediately
  await applyModerationAction(action);

  // Update incident status
  await db.prepare("UPDATE safety_incidents SET status = 'resolved', resolution = ?, resolved_at = ?, updated_at = ? WHERE id = ?")
    .bind(body.reason, nowIso(), nowIso(), body.incidentId).run();

  return json(c, action, 201);
}

async function applyModerationAction(action: ModerationAction): Promise<void> {
  const db = getDB();

  switch (action.type) {
    case "warning":
      // Send warning notification
      break;
    case "content_removal":
      if (action.metadata.contentId) {
        await db.prepare("UPDATE content SET status = 'removed', removed_at = ?, removed_by = ? WHERE id = ?")
          .bind(nowIso(), action.moderatorUid, action.metadata.contentId).run();
      }
      break;
    case "temp_suspension":
      if (action.duration) {
        const until = new Date(Date.now() + action.duration * 60 * 60 * 1000).toISOString();
        await db.prepare("UPDATE profiles SET moderation_status = 'suspended', suspended_until = ? WHERE uid = ?")
          .bind(until, action.targetUid).run();
        await revokeLiveSessions([action.targetUid], "account_suspended");
      }
      break;
    case "perm_ban":
      await db.prepare("UPDATE profiles SET moderation_status = 'banned' WHERE uid = ?").bind(action.targetUid).run();
      await revokeLiveSessions([action.targetUid], "account_suspended");
      break;
    case "shadow_ban":
      await db.prepare("UPDATE profiles SET shadow_banned = 1 WHERE uid = ?").bind(action.targetUid).run();
      break;
    case "feature_restriction":
      if (action.metadata.features) {
        const features = action.metadata.features as string[];
        await db.prepare("UPDATE profiles SET restricted_features = ? WHERE uid = ?")
          .bind(JSON.stringify(features), action.targetUid).run();
      }
      break;
    case "verification_required":
      await db.prepare("UPDATE profiles SET verification_required = 1 WHERE uid = ?").bind(action.targetUid).run();
      break;
    case "trust_score_adjustment":
      if (action.metadata.adjustment) {
        // Recalculate trust score with adjustment
        await calculateTrustScore(action.targetUid);
      }
      break;
  }
}

// Threat detection
export async function handleGetThreatDetections(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const status = c.req.query("status");
  const type = c.req.query("type");
  const limit = Math.min(parseInt(c.req.query("limit") || "100"), 500);

  const db = getDB();
  let sql = "SELECT * FROM threat_detections WHERE 1=1";
  const params: unknown[] = [];

  if (status) { sql += " AND status = ?"; params.push(status); }
  if (type) { sql += " AND type = ?"; params.push(type); }

  sql += " ORDER BY detected_at DESC LIMIT ?";
  params.push(limit);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json(c, {
    detections: (rows.results || []).map(row => ({
      id: String(row.id),
      type: String(row.type),
      severity: String(row.severity),
      status: String(row.status),
      affectedUids: JSON.parse(String(row.affected_uids || "[]")),
      indicators: JSON.parse(String(row.indicators || "[]")),
      confidence: Number(row.confidence),
      detectedAt: String(row.detected_at),
      mitigatedAt: row.mitigated_at ? String(row.mitigated_at) : null,
      autoMitigated: Boolean(row.auto_mitigated),
    })),
  });
}

export async function handleRunThreatScan(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as { type?: ThreatDetection["type"]; targetUids?: string[] } | null;

  // Run threat detection models
  const detections = await runThreatDetectionModels(body?.type, body?.targetUids);

  return json(c, { detections, scannedAt: nowIso() });
}

async function runThreatDetectionModels(type?: string, targetUids?: string[]): Promise<ThreatDetection[]> {
  const db = getDB();
  const detections: ThreatDetection[] = [];

  // Deterministic signal-based detection over real activity/report tables.
  // This previously inserted a random fake "detection" (random affected user,
  // severity, indicators) with 5% probability per type on every admin scan.
  const detectionTypes = type ? [type] : [
    "account_takeover", "bot_network", "romance_scam",
    "coordinated_harassment", "spam_campaign", "fake_gps",
    "device_farm", "credential_stuffing",
  ];

  const candidates = new Set<string>((targetUids || []).filter((u) => typeof u === "string" && u.length > 0));
  if (candidates.size === 0) {
    const busy = await db.prepare(`
      SELECT sender_uid AS uid FROM messages
      WHERE datetime(timestamp) >= datetime('now', '-1 hour')
      GROUP BY sender_uid ORDER BY COUNT(*) DESC LIMIT 50
    `).all<{ uid: string }>().catch(() => ({ results: [] as Array<{ uid: string }> }));
    for (const r of busy.results || []) candidates.add(r.uid);
    const reported = await db.prepare(`
      SELECT reported_uid AS uid FROM reports
      WHERE datetime(created_at) >= datetime('now', '-24 hours')
      GROUP BY reported_uid ORDER BY COUNT(*) DESC LIMIT 50
    `).all<{ uid: string }>().catch(() => ({ results: [] as Array<{ uid: string }> }));
    for (const r of reported.results || []) candidates.add(r.uid);
  }

  type Signal = { uid: string; messagesLastHour: number; swipesLastHour: number; reportsLastDay: number };
  const signals: Signal[] = [];
  for (const uid of candidates) {
    const [msg, swp, rep] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS c FROM messages WHERE sender_uid = ? AND datetime(timestamp) >= datetime('now', '-1 hour')").bind(uid).first<{ c: number }>().catch(() => null),
      db.prepare("SELECT COUNT(*) AS c FROM swipes WHERE swiper_uid = ? AND datetime(created_at) >= datetime('now', '-1 hour')").bind(uid).first<{ c: number }>().catch(() => null),
      db.prepare("SELECT COUNT(*) AS c FROM reports WHERE reported_uid = ? AND datetime(created_at) >= datetime('now', '-24 hours')").bind(uid).first<{ c: number }>().catch(() => null),
    ]);
    signals.push({
      uid,
      messagesLastHour: Number(msg?.c || 0),
      swipesLastHour: Number(swp?.c || 0),
      reportsLastDay: Number(rep?.c || 0),
    });
  }

  const severityFor = (score: number): ThreatDetection["severity"] =>
    score >= 9 ? "critical" : score >= 7 ? "high" : score >= 5 ? "medium" : "low";

  for (const detType of detectionTypes) {
    for (const s of signals) {
      let score = 0;
      const indicators: ThreatIndicator[] = [];
      const push = (indicatorType: ThreatIndicator["type"], description: string, value: number, threshold: number, weight: number) => {
        indicators.push({ type: indicatorType, description, value, threshold, weight });
      };

      if (detType === "spam_campaign" || detType === "bot_network" || detType === "device_farm") {
        if (s.messagesLastHour >= 100) { push("velocity", "Messages sent in the last hour", s.messagesLastHour, 100, 0.8); score = 7; }
        if (s.swipesLastHour >= 200) { push("velocity", "Swipes in the last hour", s.swipesLastHour, 200, 0.7); score = Math.max(score, 6); }
      } else if (detType === "credential_stuffing") {
        if (s.swipesLastHour >= 300) { push("velocity", "Automated-scale swipe velocity", s.swipesLastHour, 300, 0.9); score = 8; }
      } else if (detType === "account_takeover") {
        if (s.messagesLastHour >= 300) { push("anomaly", "Message velocity far above human pace", s.messagesLastHour, 300, 0.9); score = 9; }
      } else if (detType === "romance_scam" || detType === "coordinated_harassment") {
        if (s.reportsLastDay >= 3) { push("pattern", "Distinct reports in the last 24 hours", s.reportsLastDay, 3, 0.85); score = s.reportsLastDay >= 5 ? 8 : 6; }
      }
      // fake_gps: no location-integrity signal is collected, so no detection
      // is fabricated for it.

      if (score === 0) continue;

      const detection: ThreatDetection = {
        id: crypto.randomUUID(),
        type: detType as ThreatDetection["type"],
        severity: severityFor(score),
        status: "detected",
        affectedUids: [s.uid],
        indicators,
        confidence: Math.min(0.95, 0.55 + score * 0.04),
        detectedAt: nowIso(),
        autoMitigated: false,
      };

      await db.prepare(`
        INSERT INTO threat_detections (id, type, severity, status, affected_uids, indicators, confidence, detected_at, auto_mitigated)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
      `).bind(
        detection.id, detection.type, detection.severity, detection.status,
        JSON.stringify(detection.affectedUids), JSON.stringify(detection.indicators),
        detection.confidence, detection.detectedAt
      ).run();

      detections.push(detection);
    }
  }

  return detections;
}

export async function handleMitigateThreat(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const detectionId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as { action: string; params?: Record<string, unknown> } | null;

  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const detection = await db.prepare("SELECT * FROM threat_detections WHERE id = ?").bind(detectionId).first<Record<string, unknown>>();
  if (!detection) return err("Detection not found", 404);

  // Apply mitigation based on action
  const affectedUids = JSON.parse(String(detection.affected_uids || "[]"));

  for (const uid of affectedUids) {
    switch (body.action) {
      case "suspend":
        await db.prepare("UPDATE profiles SET moderation_status = 'suspended', suspended_until = ? WHERE uid = ?")
          .bind(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), uid).run();
        await revokeLiveSessions([uid], "account_suspended");
        break;
      case "ban":
        await db.prepare("UPDATE profiles SET moderation_status = 'banned' WHERE uid = ?").bind(uid).run();
        await revokeLiveSessions([uid], "account_suspended");
        break;
      case "require_verification":
        await db.prepare("UPDATE profiles SET verification_required = 1 WHERE uid = ?").bind(uid).run();
        break;
      case "reset_trust":
        await calculateTrustScore(uid);
        break;
      case "block_network":
        // Block all accounts from same device/network
        break;
    }
  }

  await db.prepare("UPDATE threat_detections SET status = 'mitigated', mitigated_at = ?, auto_mitigated = 0 WHERE id = ?")
    .bind(nowIso(), detectionId).run();

  return json(c, { ok: true, mitigated: affectedUids.length });
}

// User safety settings
export async function handleGetSafetySettings(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;

  if (targetUid !== auth.uid) {
    const isAdmin = await isAdminUser(auth.uid);
    if (!isAdmin) return err("Forbidden", 403);
  }

  const db = getDB();
  const row = await db.prepare("SELECT * FROM user_safety_settings WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();

  if (!row) {
    return json(c, { ...DEFAULT_SAFETY_SETTINGS, uid: targetUid, updatedAt: nowIso() });
  }

  return json(c, {
    uid: String(row.uid),
    showOnlineStatus: Boolean(row.show_online_status),
    showLastSeen: Boolean(row.show_last_seen),
    showReadReceipts: Boolean(row.show_read_receipts),
    showTypingIndicator: Boolean(row.show_typing_indicator),
    whoCanMessage: String(row.who_can_message),
    whoCanSuperLike: String(row.who_can_super_like),
    whoCanSeeProfile: String(row.who_can_see_profile),
    blurExplicitImages: Boolean(row.blur_explicit_images),
    filterOffensiveLanguage: Boolean(row.filter_offensive_language),
    hideDeletedMessages: Boolean(row.hide_deleted_messages),
    hideDistance: Boolean(row.hide_distance),
    approximateLocation: Boolean(row.approximate_location),
    shareLocationWithMatches: Boolean(row.share_location_with_matches),
    shareLocationWithTrusted: Boolean(row.share_location_with_trusted),
    notifyOnMatch: Boolean(row.notify_on_match),
    notifyOnMessage: Boolean(row.notify_on_message),
    notifyOnSafetyAlert: Boolean(row.notify_on_safety_alert),
    silentHours: JSON.parse(String(row.silent_hours || '{"enabled":false,"start":"22:00","end":"08:00","timezone":"UTC"}')),
    emergencyContacts: JSON.parse(String(row.emergency_contacts || "[]")),
    trustedContacts: JSON.parse(String(row.trusted_contacts || "[]")),
    autoBlockReported: Boolean(row.auto_block_reported),
    autoBlockSuspicious: Boolean(row.auto_block_suspicious),
    updatedAt: String(row.updated_at),
  });
}

export async function handleUpdateSafetySettings(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as Partial<UserSafetySettings> | null;
  if (!body) return err("Invalid request body", 400);

  const db = getDB();
  const existing = await db.prepare("SELECT uid FROM user_safety_settings WHERE uid = ?").bind(auth.uid).first();

  const updates: string[] = [];
  const params: unknown[] = [];

  const fieldMap: Record<string, string> = {
    showOnlineStatus: "show_online_status",
    showLastSeen: "show_last_seen",
    showReadReceipts: "show_read_receipts",
    showTypingIndicator: "show_typing_indicator",
    whoCanMessage: "who_can_message",
    whoCanSuperLike: "who_can_super_like",
    whoCanSeeProfile: "who_can_see_profile",
    blurExplicitImages: "blur_explicit_images",
    filterOffensiveLanguage: "filter_offensive_language",
    hideDeletedMessages: "hide_deleted_messages",
    hideDistance: "hide_distance",
    approximateLocation: "approximate_location",
    shareLocationWithMatches: "share_location_with_matches",
    shareLocationWithTrusted: "share_location_with_trusted",
    notifyOnMatch: "notify_on_match",
    notifyOnMessage: "notify_on_message",
    notifyOnSafetyAlert: "notify_on_safety_alert",
    silentHours: "silent_hours",
    emergencyContacts: "emergency_contacts",
    trustedContacts: "trusted_contacts",
    autoBlockReported: "auto_block_reported",
    autoBlockSuspicious: "auto_block_suspicious",
  };

  for (const [key, dbKey] of Object.entries(fieldMap)) {
    if (body[key as keyof UserSafetySettings] !== undefined) {
      updates.push(`${dbKey} = ?`);
      const value = body[key as keyof UserSafetySettings];
      params.push(typeof value === "object" ? JSON.stringify(value) : value);
    }
  }

  if (updates.length === 0) return err("No valid fields to update", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(auth.uid);

  if (existing) {
    await db.prepare(`UPDATE user_safety_settings SET ${updates.join(", ")} WHERE uid = ?`).bind(...params).run();
  } else {
    const columns = ["uid", ...updates.map(u => u.split(" = ")[0]).filter(c => c !== "updated_at")];
    const values = [auth.uid, ...params.slice(0, -1)];
    await db.prepare(`INSERT INTO user_safety_settings (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`).bind(...values).run();
  }

  const { notifyPresencePolicyChanged } = await import("./chat.js");
  await notifyPresencePolicyChanged(auth.uid);
  return json(c, { ok: true });
}

// Content moderation (ML-based)
export async function handleModerateContent(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `moderate:${auth.uid}`, 100, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const body = await c.req.json().catch(() => null) as {
    content: string;
    contentType: "message" | "profile" | "story" | "comment" | "bio";
    contentId?: string;
    metadata?: Record<string, unknown>;
  } | null;

  if (!body || !body.content || !body.contentType) {
    return err("content and contentType required", 400);
  }

  // Run moderation models
  const results = await runContentModeration(body.content, body.contentType);

  const flagged = results.some(r => r.flagged);
  const maxSeverity = results.filter(r => r.flagged).reduce((max, r) => r.severity > max ? r.severity : max, 0);

  // Log moderation result
  const db = getDB();
  await db.prepare(`
    INSERT INTO content_moderation_logs (uid, content_type, content_id, content_hash, results, flagged, max_severity, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    auth.uid,
    body.contentType,
    body.contentId || null,
    crypto.createHash("sha256").update(body.content).digest("hex"),
    JSON.stringify(results),
    flagged ? 1 : 0,
    maxSeverity,
    nowIso()
  ).run();

  // Auto-action for severe content
  if (maxSeverity >= 8) {
    // Create safety incident
    await db.prepare(`
      INSERT INTO safety_incidents (id, type, severity, status, reporter_uid, reported_uid, description, evidence, sla_deadline, created_at, updated_at)
      VALUES (?, 'inappropriate_content', 'high', 'open', ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      "system",
      auth.uid,
      `Auto-detected ${body.contentType} violation: ${results.filter(r => r.flagged).map(r => r.category).join(", ")}`,
      JSON.stringify([{ type: "ml_detection", content: body.content.slice(0, 500), metadata: { results }, collectedAt: nowIso(), collector: "ml_model" }]),
      new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      nowIso(), nowIso()
    ).run();
  }

  return json(c, { flagged, results, maxSeverity });
}

async function runContentModeration(content: string, contentType: string): Promise<Array<{ category: string; flagged: boolean; confidence: number; severity: number }>> {
  // Deterministic keyword/regex moderation. This previously flagged each
  // category with Math.random() < 0.02 and a random severity up to 10, which
  // randomly created "high severity" safety incidents against innocent
  // reporters. No ML provider is integrated, so signals are lexical only and
  // severity is a fixed property of the category, not a dice roll.
  void contentType;
  const lower = content.toLowerCase();
  const patterns: Record<string, { severity: number; keywords: string[] }> = {
    sexual_content: { severity: 8, keywords: ["explicit sexual", "sex chat", "nude pics", "onlyfans link"] },
    hate_speech: { severity: 8, keywords: ["hate you people", "racist slur", "inferior race"] },
    harassment: { severity: 6, keywords: ["i will find you", "you will regret", "stalk you", "kill you"] },
    violence: { severity: 8, keywords: ["kill him", "murder", "bomb blast", "shoot you"] },
    self_harm: { severity: 10, keywords: ["kill myself", "suicide", "self harm", "cut myself", "want to die"] },
    illegal_activities: { severity: 8, keywords: ["buy drugs", "cocaine for sale", "illegal weapon", "counterfeit"] },
    spam: { severity: 4, keywords: ["buy now", "click here", "free money", "work from home earn"] },
    scam: { severity: 6, keywords: ["send money now", "guaranteed returns", "investment opportunity", "otp share karo", "share your otp"] },
    fake_profile: { severity: 3, keywords: ["celebrity account", "official account of"] },
    extremism: { severity: 9, keywords: ["terrorist attack", "join the jihad", "extremist propaganda"] },
    bullying: { severity: 5, keywords: ["loser", "nobody likes you", "go die"] },
  };

  const results: Array<{ category: string; flagged: boolean; confidence: number; severity: number }> = [];
  for (const category of MODERATION_CATEGORIES) {
    if (category === "personal_info") {
      const pii = /\b[\w.+-]+@[\w-]+\.[\w.]+\b/.test(content)
        || /\b(?:\+?\d[\d\s-]{8,}\d)\b/.test(content)
        || /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/.test(content);
      results.push(pii
        ? { category, flagged: true, confidence: 0.85, severity: 6 }
        : { category, flagged: false, confidence: 0.05, severity: 0 });
      continue;
    }
    const pattern = patterns[category];
    const hits = pattern ? pattern.keywords.filter((k) => lower.includes(k)).length : 0;
    if (hits > 0 && pattern) {
      results.push({
        category,
        flagged: true,
        confidence: Math.min(0.95, 0.65 + hits * 0.08),
        severity: pattern.severity,
      });
    } else {
      results.push({ category, flagged: false, confidence: 0.05, severity: 0 });
    }
  }

  return results;
}

// Safety dashboard (admin)
export async function handleSafetyDashboard(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const db = getDB();

  const [
    openIncidents,
    criticalIncidents,
    recentActions,
    threatDetections,
    trustDistribution,
    moderationStats,
  ] = await Promise.all([
    db.prepare("SELECT COUNT(*) as count FROM safety_incidents WHERE status IN ('open', 'investigating')").all(),
    db.prepare("SELECT COUNT(*) as count FROM safety_incidents WHERE severity = 'critical' AND status IN ('open', 'investigating')").all(),
    db.prepare("SELECT COUNT(*) as count FROM moderation_actions WHERE datetime(created_at) > datetime('now', '-24 hours')").all(),
    db.prepare("SELECT COUNT(*) as count FROM threat_detections WHERE status = 'detected'").all(),
    db.prepare(`
      SELECT
        CASE
          WHEN COALESCE(overall_score, score * 10) >= 800 THEN 'very_high'
          WHEN COALESCE(overall_score, score * 10) >= 650 THEN 'high'
          WHEN COALESCE(overall_score, score * 10) >= 500 THEN 'medium'
          WHEN COALESCE(overall_score, score * 10) >= 350 THEN 'low'
          ELSE 'very_low'
        END as tier,
        COUNT(*) as count
      FROM trust_scores
      GROUP BY tier
    `).all(),
    db.prepare(`
      SELECT
        type,
        COUNT(*) as count
      FROM moderation_actions
      WHERE datetime(created_at) > datetime('now', '-7 days')
      GROUP BY type
    `).all(),
  ]);

  return json(c, {
    summary: {
      openIncidents: Number((openIncidents.results?.[0] as { count?: number } | undefined)?.count || 0),
      criticalIncidents: Number((criticalIncidents.results?.[0] as { count?: number } | undefined)?.count || 0),
      recentActions24h: Number((recentActions.results?.[0] as { count?: number } | undefined)?.count || 0),
      activeThreats: Number((threatDetections.results?.[0] as { count?: number } | undefined)?.count || 0),
    },
    trustDistribution: trustDistribution.results || [],
    moderationStats: moderationStats.results || [],
    timestamp: nowIso(),
  });
}

// Register all routes
export function registerAdvancedSafetyPlatformRoutes(app: any): void {
  // Trust Scores
  app.get("/api/safety/trust-score", handleGetTrustScore);

  // Incidents
  app.post("/api/safety/incidents", handleCreateSafetyIncident);
  app.post("/api/ecosystem/safety/incident", handleCreateSafetyIncident);
  app.get("/api/safety/incidents", handleGetSafetyIncidents);
  app.patch("/api/safety/incidents/:id", handleUpdateSafetyIncident);

  // Moderation Actions
  app.post("/api/safety/moderation/actions", handleCreateModerationAction);

  // Threat Detection
  app.get("/api/safety/threats", handleGetThreatDetections);
  app.post("/api/safety/threats/scan", handleRunThreatScan);
  app.post("/api/safety/threats/:id/mitigate", handleMitigateThreat);

  // Safety Settings
  app.get("/api/safety/settings", handleGetSafetySettings);
  app.patch("/api/safety/settings", handleUpdateSafetySettings);

  // Content Moderation
  app.post("/api/safety/moderate", handleModerateContent);

  // Dashboard
  app.get("/api/safety/dashboard", handleSafetyDashboard);
}

export type { TrustScore, TrustFactor, SafetyIncident, SafetyEvidence, ModerationAction, ThreatDetection, ThreatIndicator, UserSafetySettings };
