/**
 * Advanced Moderation and Safety Module
 * 
 * Enterprise-grade moderation tools, safety features, and automated content detection
 * for the Meetzo ecosystem expansion.
 */

import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { getDB, json, err, requireInternal, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { revokeLiveSessions } from "./chat.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Moderation Actions Handler
// ---------------------------------------------------------------------------

interface ModerationAction {
  action: "warn" | "mute" | "suspend" | "ban" | "content_remove" | "content_hide";
  durationHours?: number;
  reasonCode: string;
  reason?: string;
  evidence?: Record<string, unknown>;
}

interface ModerationFilters {
  status?: "open" | "resolved" | "dismissed";
  reviewedBy?: string;
  reasonCode?: string;
  limit?: number;
}

/**
 * Automated content scanning patterns
 */
const SCAM_INDICATORS = [
  /\b(send|share|give|transfer|invest|crypto|bitcoin)\b/i,
  /\b(otp|password|bank|card)\b/i,
  /\bviagra|cialis|pharmacy\b/i,
  /\b(telegram|discord|whatsapp)\s+(move|switch|continue)\b/i,
];

const SPAM_INDICATORS = [
  /^.{1,10}$/,
  /(.)\1{20,}/,
  /(?:\b(?:hi|hello)\b.*\b(?:hi|hello)\b){5,}/i,
];

/**
 * Scan content for scam signals
 */
export function scanForScams(content: string): { isScam: boolean; score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  for (const pattern of SCAM_INDICATORS) {
    if (pattern.test(content)) {
      score += 2;
      reasons.push(`Suspicious pattern matched: ${pattern.toString().slice(0, 50)}`);
    }
  }

  // Check for excessive links
  const linkCount = (content.match(/https?:\/\//g) || []).length;
  if (linkCount > 3) {
    score += 1;
    reasons.push(`Too many links (${linkCount})`);
  }

  return { isScam: score >= 3, score, reasons };
}

/**
 * Scan content for spam patterns
 */
export function scanForSpam(content: string): { isSpam: boolean; score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  for (const pattern of SPAM_INDICATORS) {
    if (pattern.test(content)) {
      score += 2;
      reasons.push(`Spam pattern matched`);
    }
  }

  return { isSpam: score >= 3, score, reasons };
}

/**
 * Automated profile assessment
 */
export function assessProfileSafety(row: Record<string, unknown>): {
  trustScore: number;
  flags: string[];
  recommendations: string[];
} {
  const flags: string[] = [];
  const recommendations: string[] = [];
  let trustScore = 5; // Neutral score out of 10

  // Check bio length and quality
  const bio = String(row.bio || "");
  if (bio.length < 20) {
    flags.push("short_bio");
    trustScore -= 1;
  }

  // Check photo count
  let photos: string[] = [];
  try {
    const parsed: unknown = JSON.parse(String(row.photos || "[]"));
    photos = Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    photos = [];
  }
  if (photos.length === 0) {
    flags.push("no_photos");
    trustScore -= 1;
  } else if (photos.length < 2) {
    flags.push("few_photos");
    trustScore -= 0.5;
  }

  // Check verified status
  const verified = String(row.verified || "");
  if (verified === "unverified") {
    flags.push("unverified");
    trustScore -= 0.5;
  } else if (verified === "verified") {
    trustScore += 1;
  }

  // Check for suspicious keywords in bio
  const scamScan = scanForScams(bio);
  if (scamScan.isScam) {
    flags.push("scam_indicators");
    trustScore -= 3;
    recommendations.push("Review profile for scam activity");
  }

  // Check for excessive emojis or symbols
  const emojiCount = (bio.match(/[\u{1F300}-\u{1F9FF}]/gu) || []).length;
  if (emojiCount > 10) {
    flags.push("excessive_emojis");
    trustScore -= 0.5;
  }

  return {
    trustScore: Math.max(0, Math.min(10, trustScore)),
    flags,
    recommendations,
  };
}

// ---------------------------------------------------------------------------
// Moderation Actions Handler
// ---------------------------------------------------------------------------

export async function handleModerationAction(c: AppContext): Promise<Response> {
  const admin = c.get("user");
  if (!admin) return err("Unauthorized", 401);

  // Check if user is admin/moderator
  const db = getDB();
  const roleRow = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(admin.uid).first<{ role: string }>();
  const isAdmin = roleRow?.role === "owner" || roleRow?.role === "admin";

  if (!isAdmin) return err("Admin/Moderator access required", 403);

  const body = await c.req.json().catch(() => ({})) as ModerationAction & {
    targetType: string;
    targetId: string;
  };

  const { targetType, targetId, action, durationHours, reasonCode, reason, evidence } = body;

  if (!targetType || !targetId || !action) {
    return err("targetType, targetId, and action are required", 400);
  }

  const allowedActions = ["warn", "mute", "suspend", "ban", "content_remove", "content_hide"];
  if (!allowedActions.includes(action)) {
    return err("Invalid action", 400);
  }

  const actionId = crypto.randomUUID();
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO moderation_actions (id, moderator_uid, action_type, target_type, target_id, reason, evidence_json, duration_hours, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    actionId, admin.uid, action, targetType, targetId,
    reason || "", JSON.stringify(evidence || {}), durationHours || null, timestamp
  ).run();

  // Apply the action
  try {
    await applyModerationAction(db, targetType, targetId, action, durationHours || 0, timestamp);
  } catch (error) {
    console.error("Failed to apply moderation action:", error);
    return err("Failed to apply action", 500);
  }

  return json({ ok: true, actionId, action });
}

async function applyModerationAction(
  db: ReturnType<typeof getDB>,
  targetType: string,
  targetId: string,
  action: string,
  durationHours: number,
  timestamp: string
): Promise<void> {
  switch (action) {
    case "ban":
      await db.prepare(`
        UPDATE profiles SET moderation_status = 'banned', updated_at = ?
        WHERE uid = ?
      `).bind(timestamp, targetId).run();
      revokeLiveSessions([targetId], "account_suspended");
      break;

    case "mute":
      if (durationHours > 0) {
        const expiresAt = new Date(Date.now() + durationHours * 3600 * 1000).toISOString();
        await db.prepare(`
          INSERT INTO profile_mutes (uid, muted_until, reason, created_at)
          VALUES (?, ?, 'moderation_mute', ?)
        `).bind(targetId, expiresAt, timestamp).run();
      }
      break;

    case "suspend": {
      const until = durationHours > 0 ? new Date(Date.now() + durationHours * 3_600_000).toISOString() : null;
      await db.prepare(`
        UPDATE profiles SET moderation_status = 'suspended', suspended_until = ?, updated_at = ?
        WHERE uid = ?
      `).bind(until, timestamp, targetId).run();
      revokeLiveSessions([targetId], "account_suspended");
      break;
    }

    case "content_remove":
      if (targetType === "message") {
        await db.prepare("DELETE FROM messages WHERE id = ?").bind(targetId).run();
      }
      break;

    case "content_hide":
      if (targetType === "message") {
        await db.prepare("UPDATE messages SET deleted_by = json_insert(CASE WHEN json_valid(deleted_by) THEN deleted_by ELSE '[]' END, '$[#]', ?) WHERE id = ?")
          .bind(targetId, targetId).run();
      }
      break;
  }
}

/**
 * Get moderation actions (list/filter)
 */
export async function handleGetModerationActions(c: AppContext): Promise<Response> {
  const admin = c.get("user");
  if (!admin) return err("Unauthorized", 401);

  const db = getDB();
  const roleRow = await db.prepare("SELECT role FROM admin_roles WHERE uid = ?").bind(admin.uid).first<{ role: string }>();
  const isAdmin = roleRow?.role === "owner" || roleRow?.role === "admin" || roleRow?.role === "moderator";

  if (!isAdmin) return err("Admin/Moderator access required", 403);

  const rawLimit = Number(c.req.query("limit") || 50);
  const filters = {
    actionType: c.req.query("actionType")?.trim() || undefined,
    targetType: c.req.query("targetType")?.trim() || undefined,
    reviewedBy: c.req.query("reviewedBy")?.trim() || undefined,
    reasonCode: c.req.query("reason")?.trim() || undefined,
    limit: Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 100) : 50,
  };

  let sql = "SELECT * FROM moderation_actions WHERE 1=1";
  const params: unknown[] = [];

  if (filters.actionType) {
    sql += " AND action_type = ?";
    params.push(filters.actionType);
  }
  if (filters.targetType) {
    sql += " AND target_type = ?";
    params.push(filters.targetType);
  }
  if (filters.reviewedBy) {
    sql += " AND moderator_uid = ?";
    params.push(filters.reviewedBy);
  }
  if (filters.reasonCode) {
    sql += " AND reason = ?";
    params.push(filters.reasonCode);
  }

  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(filters.limit);

  const actions = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ actions: actions.results || [] });
}

// ---------------------------------------------------------------------------
// Trust Score System
// ---------------------------------------------------------------------------

interface TrustScore {
  uid: string;
  score: number;
  level: "trusted" | "verified" | "standard" | "caution" | "restricted";
  lastUpdated: string;
  factors: string[];
  nextReview: string;
}

const TRUST_SCORE_LEVELS = [
  { min: 9, level: "trusted" as const, label: "Trusted Member" },
  { min: 7, level: "verified" as const, label: "Verified Member" },
  { min: 5, level: "standard" as const, label: "Standard Member" },
  { min: 3, level: "caution" as const, label: "Caution Required" },
  { min: 0, level: "restricted" as const, label: "Account Restricted" },
];

/**
 * Calculate user trust score based on activity, history, and safety
 */
export async function calculateTrustScore(uid: string): Promise<TrustScore> {
  const db = getDB();

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const safetyScore = assessProfileSafety(profile || {});

  const [matchCount, messageCount, reportCount] = await Promise.all([
    db.prepare("SELECT COUNT(*) as count FROM matches WHERE users LIKE ?").bind(`%"${uid}"%`).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)")
      .bind(uid, `%"${uid}"%`).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(uid, uid).first<{ count: number }>(),
  ]);

  let score = 5; // Base score

  // Positive factors
  if (profile?.verified === "verified") score += 1;
  if (Number(matchCount?.count || 0) >= 3) score += 0.5;
  if (Number(messageCount?.count || 0) >= 10) score += 0.5;

  // Negative factors
  if (Number(reportCount?.count || 0) > 0) score -= reportCount!.count;
  score -= safetyScore.flags.length * 0.5;

  // Age factor (newer accounts start with lower trust)
  const createdAtValue = profile?.created_at;
  const createdAt = typeof createdAtValue === "string" || typeof createdAtValue === "number"
    ? new Date(createdAtValue).getTime()
    : Date.now();
  const accountAgeDays = Math.floor((Date.now() - createdAt) / 86400000);
  if (accountAgeDays < 7) score -= 0.5;
  if (accountAgeDays < 1) score -= 1;

  score = Math.max(0, Math.min(10, score));

  const level = TRUST_SCORE_LEVELS.find(l => score >= l.min)?.level || "standard";

  const now = new Date();
  const nextReview = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days

  return {
    uid,
    score,
    level,
    lastUpdated: nowIso(),
    factors: safetyScore.flags,
    nextReview: nextReview.toISOString(),
  };
}

/**
 * Update trust score
 */
export async function updateTrustScore(uid: string, score: number, factors: string[]): Promise<void> {
  const db = getDB();
  const timestamp = nowIso();

  const level = TRUST_SCORE_LEVELS.find(l => score >= l.min)?.level || "standard";

  await db.prepare(`
    INSERT INTO trust_scores (uid, score, level, factors_json, last_updated, next_review)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      score = excluded.score,
      level = excluded.level,
      factors_json = excluded.factors_json,
      last_updated = excluded.last_updated,
      next_review = excluded.next_review
  `).bind(
    uid, score, level, JSON.stringify(factors), timestamp,
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  ).run();
}

// ---------------------------------------------------------------------------
// Safety Features
// ---------------------------------------------------------------------------

interface DatePlan {
  id?: string;
  hostUid: string;
  targetUid: string;
  dateType: "first_date" | "milestone" | "regular";
  location: string;
  venue?: string;
  startTime: string;
  endTime: string;
  safetyCheckpoints: Array<{
    time: string;
    description: string;
    required: boolean;
  }>;
  emergencyContact?: {
    name: string;
    phone: string;
  };
  createdAt: string;
}

/**
 * Create a date safety plan
 */
export async function createDatePlan(plan: DatePlan, requesterUid: string): Promise<{ id: string; verified: boolean }> {
  const db = getDB();
  const host = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(plan.hostUid).first<Record<string, unknown>>();

  if (!host) return { id: "", verified: false };

  const id = crypto.randomUUID();
  const timestamp = nowIso();

  // Generate safety check-in token for emergency contact
  const emergencyToken = plan.emergencyContact ? crypto.randomBytes(16).toString("hex") : "";
  const emergencyTokenHash = crypto.createHash("sha256").update(emergencyToken).digest("hex");

  await db.prepare(`
    INSERT INTO date_plans (id, host_uid, target_uid, date_type, location, venue, start_time, end_time, 
                            safety_checkpoints_json, emergency_contact_token_hash, created_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, plan.hostUid, plan.targetUid, plan.dateType, plan.location,
    plan.venue || "", plan.startTime, plan.endTime,
    JSON.stringify(plan.safetyCheckpoints || []), emergencyTokenHash, timestamp, requesterUid
  ).run();

  const verified = plan.safetyCheckpoints.length > 0;

  return { id, verified };
}

/**
 * Share a date plan with a trusted contact
 */
export async function shareDatePlanWithContact(planId: string, contactName: string, contactPhone: string): Promise<{ token: string }> {
  const db = getDB();

  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  await db.prepare(`
    UPDATE date_plans 
    SET emergency_contact_name = ?, emergency_contact_phone = ?, emergency_contact_token_hash = ?
    WHERE id = ?
  `).bind(contactName, contactPhone, tokenHash, planId).run();

  return { token };
}

/**
 * Check-in for date safety monitoring
 */
export async function checkInDatePlan(planId: string, token: string, requesterUid: string): Promise<{ status: "acknowledged" | "concern" }> {
  const db = getDB();

  const plan = await db.prepare("SELECT * FROM date_plans WHERE id = ?").bind(planId).first<Record<string, unknown>>();
  if (!plan) return { status: "concern" };

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const validToken = plan.emergency_contact_token_hash === tokenHash;

  if (!validToken) {
    // Allow self-check-in if they're the host or target
    const canSelfCheck = plan.host_uid === requesterUid || plan.target_uid === requesterUid;
    if (!canSelfCheck) return { status: "concern" };
  }

  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO date_plan_checkins (plan_id, token, checked_by_uid, checked_at, status)
    VALUES (?, ?, ?, ?, 'acknowledged')
  `).bind(planId, tokenHash, requesterUid, timestamp).run();

  return { status: "acknowledged" };
}

// ---------------------------------------------------------------------------
// Safety Notifications
// ---------------------------------------------------------------------------

export async function sendSafetyCheckReminder(planId: string, remindAt: string): Promise<void> {
  const db = getDB();

  await db.prepare(`
    INSERT INTO date_plan_reminders (plan_id, remind_at, sent_at, status)
    VALUES (?, ?, ?, 'pending')
  `).bind(planId, remindAt, null).run();
}

/**
 * Background job to check for missed safety check-ins
 */
export async function checkMissedCheckins(): Promise<Array<{ planId: string; hostUid: string; targetUid: string }>> {
  const db = getDB();
  const now = Date.now();

  const missed = await db.prepare(`
    SELECT d.id as plan_id, d.host_uid, d.target_uid
    FROM date_plans d
    LEFT JOIN (
      SELECT plan_id, MAX(checked_at) as last_checkin
      FROM date_plan_checkins
      GROUP BY plan_id
    ) last ON d.id = last.plan_id
    WHERE d.start_time < ? AND (last.last_checkin IS NULL OR last.last_checkin < ?)
  `).bind(new Date(now - 2 * 60 * 60 * 1000).toISOString(), new Date(now - 30 * 60 * 1000).toISOString()).all<{
    plan_id: string;
    host_uid: string;
    target_uid: string;
  }>();

  return (missed.results || []).map(r => ({
    planId: r.plan_id,
    hostUid: r.host_uid,
    targetUid: r.target_uid,
  }));
}

// ---------------------------------------------------------------------------
// Register Advanced Moderation Routes
// ---------------------------------------------------------------------------

export function registerModerationRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.post("/api/internal/moderation/action", async (c) => {
    if (!requireInternal(c)) {
      return err("Forbidden", 403);
    }
    return handleModerationAction(c);
  });

  app.get("/api/internal/moderation/actions", async (c) => {
    if (!requireInternal(c)) {
      return err("Forbidden", 403);
    }
    return handleGetModerationActions(c);
  });
}

// ---------------------------------------------------------------------------
// Module Metadata
// ---------------------------------------------------------------------------

export const ADVANCED_MODERATION_MODULE = {
  version: "1.0.0",
  features: [
    "automated-scam-detection",
    "spam-content-filtering",
    "trust-score-system",
    "date-safety-plans",
    "safety-checkin-automation",
    "content-moderation-actions",
  ],
  endpoints: [
    "/api/internal/moderation/action",
    "/api/internal/moderation/actions",
  ],
};

export const _advancedModerationModule = ADVANCED_MODERATION_MODULE;
