/**
 * Advanced Analytics Module
 * 
 * Real-time analytics, metrics tracking, and business intelligence for the Meetzo ecosystem.
 */

import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";
import { getHealthTrends } from "./apiHealth.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface AnalyticsMetric {
  key: string;
  name: string;
  type: "count" | "sum" | "average" | "unique_count";
  description: string;
  unit: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyMetric {
  id: string;
  metricKey: string;
  value: number;
  date: string;
  dimension: Record<string, string>;
  createdAt: string;
}

/**
 * Track analytics event
 */
export async function trackEvent(eventName: string, category: string, props?: Record<string, unknown>, uid?: string): Promise<string> {
  const db = getDB();
  const id = crypto.randomUUID();
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO analytics_events 
    (id, event_name, category, uid, properties_json, timestamp, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, eventName, category, uid || null, JSON.stringify(props || {}), timestamp, timestamp).run();

  return id;
}

/**
 * Record a daily metric
 */
export async function recordDailyMetric(params: {
  metricKey: string;
  value: number;
  date?: string;
  dimension?: Record<string, string>;
}): Promise<void> {
  const db = getDB();
  const date = params.date || new Date().toISOString().split("T")[0];
  const id = crypto.randomUUID();

  await db.prepare(`
    INSERT INTO daily_metrics 
    (id, metric_key, value, date, dimension_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(id, params.metricKey, params.value, date, JSON.stringify(params.dimension || {}), nowIso()).run();
}

/**
 * Get aggregated metrics for a time period
 */
export async function getMetrics(params: {
  metricKey: string;
  startDate: string;
  endDate: string;
  dimension?: Record<string, string>;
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

/**
 * Get user engagement metrics
 */
export async function getUserEngagementMetrics(uid: string, days = 30): Promise<Array<{
  date: string;
  sessions: number;
  swipes: number;
  messages: number;
  matches: number;
  totalTimeMs: number;
}>> {
  const db = getDB();
  const startDate = new Date(Date.now() - days * 86400000).toISOString().split("T")[0];

  const rows = await db.prepare(`
    SELECT date, sessions, swipes, messages_sent as messages, matches, total_time_ms as totalTimeMs
    FROM user_engagement_metrics
    WHERE uid = ? AND date >= ?
    ORDER BY date DESC
    LIMIT ?
  `).bind(uid, startDate, days).all<Record<string, unknown>>();

  return (rows.results || []).map((row) => ({
    date: row.date as string,
    sessions: Number(row.sessions || 0),
    swipes: Number(row.swipes || 0),
    messages: Number(row.messages || 0),
    matches: Number(row.matches || 0),
    totalTimeMs: Number(row.total_time_ms || 0),
  }));
}

/**
 * Get platform health metrics
 */
export async function getPlatformHealth(): Promise<{
  activeUsers: number;
  totalMatches: number;
  totalMessages: number;
  avgMessageLength: number;
  /** Mean time between a message and the next reply, in seconds. */
  avgResponseTime: number | null;
  responseSampleCount: number;
  topRegions: Array<{ region: string; users: number }>;
  messageVolume: Array<{ date: string; count: number }>;
}> {
  const db = getDB();

  const [activeUsers, matchCount, messageCount, regionStats, responseMetrics] = await Promise.all([
    db.prepare("SELECT COUNT(*) as count FROM profiles WHERE datetime(last_seen_at) > datetime('now', '-24 hours') AND moderation_status != 'banned'")
      .first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM matches").first<{ count: number }>(),
    db.prepare("SELECT SUM(LENGTH(content)) as total, COUNT(*) as count FROM messages WHERE datetime(timestamp) > datetime('now', '-7 days')")
      .first<{ total: number; count: number }>(),
    db.prepare(`
      SELECT location, COUNT(*) as count 
      FROM profiles 
      WHERE location IS NOT NULL AND location != '' 
      GROUP BY location 
      ORDER BY count DESC 
      LIMIT 10
    `).all<{ location: string; count: number }>(),
    db.prepare(`
      WITH ordered_messages AS (
        SELECT match_id, sender_uid, julianday(timestamp) AS sent_day,
          LAG(sender_uid) OVER (PARTITION BY match_id ORDER BY timestamp, id) AS previous_sender,
          LAG(julianday(timestamp)) OVER (PARTITION BY match_id ORDER BY timestamp, id) AS previous_day
        FROM messages
        WHERE datetime(timestamp) >= datetime('now', '-7 days')
          AND julianday(timestamp) <= julianday('now')
      ),
      replies AS (
        SELECT (sent_day - previous_day) * 86400.0 AS response_seconds
        FROM ordered_messages
        WHERE previous_sender IS NOT NULL
          AND sender_uid <> previous_sender
          AND previous_day IS NOT NULL
          AND sent_day >= previous_day
      )
      SELECT COUNT(*) AS response_count, AVG(response_seconds) AS average_seconds
      FROM replies
    `).first<{ response_count: number; average_seconds: number | null }>(),
  ]);

  const messageVolume = await db.prepare(`
    SELECT date(timestamp) as date, COUNT(*) as count 
    FROM messages 
    WHERE datetime(timestamp) > datetime('now', '-7 days')
    GROUP BY date(timestamp)
    ORDER BY date
  `).all<{ date: string; count: number }>();

  return {
    activeUsers: activeUsers?.count || 0,
    totalMatches: matchCount?.count || 0,
    totalMessages: messageCount?.count || 0,
    avgMessageLength: messageCount?.total ? Math.round(messageCount.total / messageCount.count) : 0,
    avgResponseTime: responseMetrics?.response_count ? Math.round(Number(responseMetrics.average_seconds || 0)) : null,
    responseSampleCount: Number(responseMetrics?.response_count || 0),
    topRegions: (regionStats.results || []).map(r => ({ region: r.location, users: r.count })),
    messageVolume: messageVolume.results || [],
  };
}

/**
 * Register advanced analytics routes
 */
export function registerAdvancedAnalyticsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Public event tracking
  app.post("/api/analytics/track", async (c) => {
    const body = await c.req.json().catch(() => ({})) as {
      eventName: string;
      category: string;
      properties?: Record<string, unknown>;
      userProperties?: Record<string, unknown>;
    };

    if (!body.eventName || !body.category) {
      return err("eventName and category required", 400);
    }

    const auth = c.get("user");
    const eventId = await trackEvent(
      body.eventName,
      body.category,
      body.properties,
      auth?.uid
    );

    return json({ ok: true, eventId });
  });

  // Daily metrics
  app.get("/api/analytics/metrics", async (c) => {
    const admin = await requireAdminAccess(c, "viewer");
    if (!admin) return err("Admin access required", 403);

    const metricKey = c.req.query("metric");
    const startDate = c.req.query("start") || new Date(Date.now() - 30 * 86400000).toISOString().split("T")[0];
    const endDate = c.req.query("end") || new Date().toISOString().split("T")[0];

    if (!metricKey) return err("metricKey required", 400);

    const metrics = await getMetrics({ metricKey, startDate, endDate });
    return json({ metrics });
  });

  // User engagement
  app.get("/api/analytics/user/:uid/engagement", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);

    const targetUid = c.req.param("uid");
    if (targetUid !== auth.uid) {
      return err("Unauthorized to view this data", 403);
    }

    const days = Number(c.req.query("days") || 30);
    const metrics = await getUserEngagementMetrics(targetUid, days);
    return json({ metrics });
  });

  // Platform health
  app.get("/api/analytics/platform/health", async (c) => {
    const admin = await requireAdminAccess(c, "viewer");
    if (!admin) return err("Admin access required", 403);

    const health = await getPlatformHealth();
    return json(health);
  });

  // Request-level health data for the admin monitor. traffic_log is already
  // batched by the request observer, so this endpoint reads the same source
  // used by the admin analytics dashboard without adding another write path.
  app.get("/api/health/analytics", async (c) => {
    const admin = await requireAdminAccess(c, "viewer");
    if (!admin) return err("Admin access required", 403);

    const endpoint = c.req.query("endpoint")?.trim().slice(0, 120) || "";
    const filter = endpoint ? " AND path=?" : "";
    const args: unknown[] = endpoint ? [endpoint] : [];
    const db = getDB();
    const [totals, endpointRows, methodRows, statusRows, endpointStats, trends] = await Promise.all([
      db.prepare(`SELECT COUNT(*) AS total,
          SUM(CASE WHEN status>=400 THEN 1 ELSE 0 END) AS errors,
          SUM(CASE WHEN status>=500 THEN 1 ELSE 0 END) AS server_errors,
          COALESCE(AVG(ms),0) AS avg_ms
        FROM traffic_log WHERE datetime(created_at)>=datetime('now','-1 hour')${filter}`)
        .bind(...args).first<{ total: number; errors: number; server_errors: number; avg_ms: number }>(),
      db.prepare(`SELECT DISTINCT path FROM traffic_log
        WHERE datetime(created_at)>=datetime('now','-1 hour')${filter}
        ORDER BY path LIMIT 100`).bind(...args).all<{ path: string }>(),
      db.prepare(`SELECT DISTINCT method FROM traffic_log
        WHERE datetime(created_at)>=datetime('now','-1 hour')${filter}
        ORDER BY method LIMIT 12`).bind(...args).all<{ method: string }>(),
      db.prepare(`SELECT DISTINCT status FROM traffic_log
        WHERE datetime(created_at)>=datetime('now','-1 hour')${filter}
        ORDER BY status LIMIT 20`).bind(...args).all<{ status: number }>(),
      db.prepare(`SELECT path AS endpoint,AVG(ms) AS avgTime FROM traffic_log
        WHERE datetime(created_at)>=datetime('now','-1 hour')
        GROUP BY path ORDER BY avgTime DESC LIMIT 100`)
        .all<{ endpoint: string; avgTime: number }>(),
      getHealthTrends(1, endpoint || undefined),
    ]);
    const totalRequests = Number(totals?.total || 0);
    const errorCount = Number(totals?.errors || 0);
    const serverErrorCount = Number(totals?.server_errors || 0);
    const errorRate = totalRequests ? Math.round((errorCount / totalRequests) * 1000) / 10 : 0;
    const serverErrorRate = totalRequests ? Math.round((serverErrorCount / totalRequests) * 1000) / 10 : 0;
    const hasSamples = totalRequests > 0;
    let status: "unknown" | "healthy" | "degraded" | "critical" = "unknown";
    if (hasSamples) {
      status = "healthy";
      if (serverErrorRate > 5) status = "critical";
      else if (serverErrorRate > 1 || trends.summary.p95ResponseTime > 5000) status = "degraded";
    }
    return json({
      hasSamples,
      status,
      totalRequests,
      errorCount,
      errorRate,
      serverErrorCount,
      serverErrorRate,
      uptimePercent: trends.summary.uptimePercent,
      avgResponseTime: Math.round(Number(totals?.avg_ms || 0)),
      latencySamples: trends.summary.latencySamples,
      p95ResponseTime: trends.summary.p95ResponseTime,
      p99ResponseTime: trends.summary.p99ResponseTime,
      endpoints: (endpointRows.results || []).map((row) => row.path),
      methods: (methodRows.results || []).map((row) => row.method),
      statusCodes: (statusRows.results || []).map((row) => Number(row.status)),
      endpointStats: (endpointStats.results || []).map((row) => ({ endpoint: row.endpoint, avgTime: Number(row.avgTime || 0) })),
      generatedAt: nowIso(),
    });
  });

  // Record custom metric
  app.post("/api/analytics/metrics", async (c) => {
    const admin = await requireAdminAccess(c, "manager");
    if (!admin) return err("Admin access required", 403);

    const body = await c.req.json().catch(() => ({})) as {
      metricKey: string;
      value: number;
      dimension?: Record<string, string>;
    };

    if (!body.metricKey || typeof body.value !== "number") {
      return err("metricKey and numeric value required", 400);
    }

    await recordDailyMetric(body);
    return json({ ok: true });
  });
}

export interface AnalyticsMetric {
  key: string;
  name: string;
  type: "count" | "sum" | "average" | "unique_count";
  description: string;
  unit: string;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export interface DailyMetric {
  id: string;
  metricKey: string;
  value: number;
  date: string;
  dimension: Record<string, string>;
  createdAt: string;
}

export interface PlatformHealth {
  activeUsers: number;
  totalMatches: number;
  totalMessages: number;
  avgMessageLength: number;
  avgResponseTime: number;
  topRegions: Array<{ region: string; users: number }>;
  messageVolume: Array<{ date: string; count: number }>;
}

export const ADVANCED_ANALYTICS_MODULE = {
  version: "1.0.0",
  description: "Advanced analytics and business intelligence",
  endpoints: [
    "/api/analytics/track",
    "/api/analytics/metrics",
    "/api/analytics/user/:uid/engagement",
    "/api/analytics/platform/health",
  ],
};

export const _advancedAnalyticsModule = ADVANCED_ANALYTICS_MODULE;
