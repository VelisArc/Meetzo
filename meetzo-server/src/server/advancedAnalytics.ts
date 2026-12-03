/**
 * Advanced Analytics Module
 * 
 * Real-time analytics, metrics tracking, and business intelligence for the Meetzo ecosystem.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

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
  avgResponseTime: number;
  topRegions: Array<{ region: string; users: number }>;
  messageVolume: Array<{ date: string; count: number }>;
}> {
  const db = getDB();

  const [activeUsers, matchCount, messageCount, regionStats] = await Promise.all([
    db.prepare("SELECT COUNT(*) as count FROM profiles WHERE last_seen_at > datetime('now', '-24 hours') AND moderation_status != 'banned'")
      .first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM matches").first<{ count: number }>(),
    db.prepare("SELECT SUM(LENGTH(content)) as total, COUNT(*) as count FROM messages WHERE timestamp > datetime('now', '-7 days')")
      .first<{ total: number; count: number }>(),
    db.prepare(`
      SELECT location, COUNT(*) as count 
      FROM profiles 
      WHERE location IS NOT NULL AND location != '' 
      GROUP BY location 
      ORDER BY count DESC 
      LIMIT 10
    `).all<{ location: string; count: number }>(),
  ]);

  const messageVolume = await db.prepare(`
    SELECT date(timestamp) as date, COUNT(*) as count 
    FROM messages 
    WHERE timestamp > datetime('now', '-7 days')
    GROUP BY date(timestamp)
    ORDER BY date
  `).all<{ date: string; count: number }>();

  return {
    activeUsers: activeUsers?.count || 0,
    totalMatches: matchCount?.count || 0,
    totalMessages: messageCount?.count || 0,
    avgMessageLength: messageCount?.total ? Math.round(messageCount.total / messageCount.count) : 0,
    avgResponseTime: 0, // Would require message timestamp analysis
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
    const admin = c.get("user");
    if (!admin) return err("Admin access required", 401);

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
    const admin = c.get("user");
    if (!admin) return err("Admin access required", 401);

    const health = await getPlatformHealth();
    return json(health);
  });

  // Record custom metric
  app.post("/api/analytics/metrics", async (c) => {
    const admin = c.get("user");
    if (!admin) return err("Admin access required", 401);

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
