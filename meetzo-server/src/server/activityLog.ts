/**
 * User Activity Log System
 * 
 * Complete activity tracking for transparency, analytics, and data export.
 */

import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { getDB, json, err, type AppVariables, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

type AccountActivityType = "login" | "logout" | "swipe" | "match" | "message" | "profile_update" | "purchase" | "account_deletion";

/** Record only the action category. Message contents and other members' IDs
 * are deliberately excluded from the account history. */
export async function recordAccountActivity(uid: string, type: AccountActivityType, eventKey?: string): Promise<void> {
  const stamp = nowIso();
  const id = eventKey
    ? `activity_${crypto.createHash("sha256").update(JSON.stringify([uid, type, eventKey])).digest("hex")}`
    : crypto.randomUUID();
  await getDB().prepare(`INSERT OR IGNORE INTO account_activity(id,uid,type,timestamp,created_at)
    VALUES(?,?,?,?,?)`).bind(id, uid, type, stamp, stamp).run();
}

interface ActivityLogEntry {
  id: string;
  uid: string;
  action: string;
  entity_type?: string;
  entity_id?: string;
  metadata?: Record<string, unknown>;
  ip_address?: string;
  userAgent?: string;
  created_at: string;
}

const ActivityAction = {
  LOGIN: "login",
  PROFILE_UPDATE: "profile_update",
  PASSWORD_CHANGE: "password_change",
  EMAIL_CHANGE: "email_change",
  SWIPE: "swipe",
  LIKE: "like",
  SUPERLIKE: "super_like",
  MATCH: "match",
  MESSAGE_SENT: "message_sent",
  MESSAGE_DELIVERED: "message_delivered",
  MESSAGE_READ: "message_read",
  UNMATCH: "unmatch",
  BLOCK: "block",
  UNBLOCK: "unblock",
  REPORT: "report",
  ACCOUNT_DELETE: "account_delete",
  ACCOUNT_EXPORT: "account_export",
  VIRTUAL_CREDITS_EARNED: "virtual_credits_earned",
  VIRTUAL_CREDITS_SPENT: "virtual_credits_spent",
  PREMIUM_PURCHASE: "premium_purchase",
  GIFT_SENT: "gift_sent",
  GIFT_RECEIVED: "gift_received",
  FEATURE_ENABLED: "feature_enabled",
  FEATURE_DISABLED: "feature_disabled",
} as const;

type ActivityAction = (typeof ActivityAction)[keyof typeof ActivityAction];

/**
 * Track a user activity event
 */
export async function trackActivity(
  uid: string,
  action: ActivityAction | string,
  options?: {
    entityType?: string;
    entityId?: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<void> {
  const db = getDB();
  const id = `act_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO user_activity_log 
    (id, uid, action, entity_type, entity_id, metadata_json, ip_address, user_agent, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    uid,
    action,
    options?.entityType || null,
    options?.entityId || null,
    options?.metadata ? JSON.stringify(options.metadata) : null,
    options?.ipAddress || null,
    options?.userAgent || null,
    timestamp
  ).run();
}

/**
 * Get user's activity log with filtering and pagination
 */
export async function getActivityLog(
  uid: string,
  options?: {
    action?: string;
    limit?: number;
    offset?: number;
    startDate?: string;
    endDate?: string;
  }
): Promise<{ activities: ActivityLogEntry[]; total: number }> {
  const db = getDB();
  const limit = Math.min(options?.limit || 50, 100);
  const offset = options?.offset || 0;

  let sql = `
    SELECT id, uid, action, entity_type, entity_id, metadata_json, ip_address, user_agent, created_at
    FROM user_activity_log
    WHERE uid = ?
  `;
  const params: unknown[] = [uid];

  if (options?.action) {
    sql += ` AND action = ?`;
    params.push(options.action);
  }

  if (options?.startDate) {
    sql += ` AND created_at >= ?`;
    params.push(options.startDate);
  }

  if (options?.endDate) {
    sql += ` AND created_at <= ?`;
    params.push(options.endDate);
  }

  const [countResult, dataResult] = await Promise.all([
    db.prepare(`SELECT COUNT(*) as cnt FROM (${sql})`).bind(...params).first<{ cnt: number }>(),
    db.prepare(`${sql} ORDER BY created_at DESC LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<{
      id: string;
      uid: string;
      action: string;
      entity_type: string | null;
      entity_id: string | null;
      metadata_json: string | null;
      ip_address: string | null;
      user_agent: string | null;
      created_at: string;
    }>(),
  ]);

  return {
    total: countResult?.cnt || 0,
    activities: (dataResult.results || []).map((row) => ({
      id: row.id,
      uid: row.uid,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      metadata: row.metadata_json ? JSON.parse(row.metadata_json) : undefined,
      ip_address: row.ip_address,
      userAgent: row.user_agent,
      created_at: row.created_at,
    })),
  };
}

/**
 * Get activity counts by action type
 */
export async function getActivityStats(uid: string): Promise<{
  actionCounts: Record<string, number>;
  total: number;
  period: string;
}> {
  const db = getDB();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  // The activity history endpoint reads account_activity. Keep the summary
  // on the same source so its filters describe the entries members can see.
  const rows = await db.prepare(`
    SELECT type AS action, COUNT(*) as count FROM account_activity
    WHERE uid = ? AND created_at >= ? GROUP BY type
  `).bind(uid, thirtyDaysAgo).all<{ action: string; count: number }>();

  const actionCounts: Record<string, number> = {};
  for (const row of rows.results || []) {
    actionCounts[row.action] = row.count;
  }

  return {
    actionCounts,
    total: Object.values(actionCounts).reduce((sum, c) => sum + c, 0),
    period: "30_days",
  };
}

/**
 * Export activity log for data portability
 */
export async function exportActivityLog(
  uid: string,
  format: "json" | "csv" = "json"
): Promise<{ data: string; format: string; total: number }> {
  const { activities } = await getActivityLog(uid, { limit: 10000 });

  if (format === "csv") {
    const header = "id,action,entity_type,entity_id,created_at";
    const rows = activities.map((a) =>
      [a.id, a.action, a.entity_type || "", a.entity_id || "", a.created_at].join(",")
    );
    return {
      data: [header, ...rows].join("\n"),
      format: "csv",
      total: activities.length,
    };
  }

  return {
    data: JSON.stringify(activities, null, 2),
    format: "json",
    total: activities.length,
  };
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGetActivityLog(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const action = c.req.query("action")?.trim() || undefined;
  const limit = Math.min(Number(c.req.query("limit") || 50), 100);
  const offset = Math.max(0, Number(c.req.query("offset") || 0));
  const startDate = c.req.query("startDate")?.trim();
  const endDate = c.req.query("endDate")?.trim();

  try {
    const result = await getActivityLog(auth.uid, { action, limit, offset, startDate, endDate });
    return json({ activities: result.activities, total: result.total, limit, offset }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to fetch activity log:", error);
    return err("Failed to fetch activity log", 500, c.req.header("origin"));
  }
}

export async function handleGetActivityStats(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  try {
    const stats = await getActivityStats(auth.uid);
    const response = json(stats, 200, c.req.header("origin"));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    console.error("Failed to fetch activity stats:", error);
    return err("Failed to fetch activity stats", 500, c.req.header("origin"));
  }
}

export async function handleRequestDataExport(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const rateLimited = await checkRateLimit(getDB(), `data-export:${auth.uid}`, 3, 86400000, true);
  if (!rateLimited.allowed) return err("Data export request limit reached. Try again tomorrow.", 429, c.req.header("origin"));

  const body = await c.req.json().catch(() => ({})) as { format?: string };
  const format = body.format === "csv" ? "csv" : "json";

  const db = getDB();
  const exportId = `exp_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO data_export_requests (id, uid, status, format, created_at, updated_at)
    VALUES (?, ?, 'pending', ?, ?, ?)
  `).bind(exportId, auth.uid, format, timestamp, timestamp).run();

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  const [matches, messages, swipes, likes, activities] = await Promise.allSettled([
    db.prepare("SELECT * FROM matches WHERE users LIKE ? ORDER BY created_at DESC LIMIT 1000")
      .bind(`%"${auth.uid}"%`).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?) ORDER BY timestamp DESC LIMIT 5000")
      .bind(auth.uid, `%"${auth.uid}"%`).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM swipes WHERE swiper_uid = ? OR target_uid = ? ORDER BY created_at DESC LIMIT 5000")
      .bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM likes WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC LIMIT 5000")
      .bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    getActivityLog(auth.uid, { limit: 1000 }),
  ]);

  const exportManifest = {
    exportId,
    exportedAt: timestamp,
    profile: profile,
    collections: {
      matches: (matches.status === "fulfilled" ? matches.value.results?.length || 0 : 0),
      messages: (messages.status === "fulfilled" ? messages.value.results?.length || 0 : 0),
      swipes: (swipes.status === "fulfilled" ? swipes.value.results?.length || 0 : 0),
      likes: (likes.status === "fulfilled" ? likes.value.results?.length || 0 : 0),
      activities: (activities.status === "fulfilled" ? activities.value.total || 0 : 0),
    },
    format,
  };

  // Update export status
  await db.prepare(`
    UPDATE data_export_requests 
    SET status = 'completed', completed_at = ?, file_key = ?, size_bytes = ?
    WHERE id = ?
  `).bind(timestamp, `export_${auth.uid}_${exportId}.json`, JSON.stringify(exportManifest).length, exportId).run();

  return json({ 
    ok: true, 
    exportId, 
    manifest: exportManifest 
  }, 201, c.req.header("origin"));
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerActivityLogRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // `/api/me/activity-log` is owned by mobileEcosystem.ts (mounted earlier).
  app.get("/api/me/activity-stats", handleGetActivityStats);
  // Data export is mounted by mobileEcosystem.ts, which owns the complete
  // manifest, request, and authenticated download flow for this path.
}
