/**
 * API Health Monitoring System
 * 
 * Comprehensive API performance tracking and health metrics.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, json, err, type AppVariables, requireInternal, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface APIMetrics {
  endpoint: string;
  method: string;
  totalRequests: number;
  totalResponseTime: number;
  avgResponseTime: number;
  statusCodeCounts: Record<number, number>;
  errorCount: number;
  lastError?: string;
  lastErrorAt?: string;
}

interface HealthTrend {
  period: string;
  totalRequests: number;
  errorRate: number;
  avgResponseTime: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
}

/**
 * Record API health metrics
 */
export async function recordAPIMetrics(
  endpoint: string,
  method: string,
  statusCode: number,
  responseTimeMs: number,
  requestSizeBytes?: number,
  responseSizeBytes?: number,
  uid?: string,
  ipAddress?: string,
  errorMessage?: string
): Promise<void> {
  const db = getDB();
  const id = `metrics_${crypto.randomUUID()}`;
  const timestamp = nowIso();

  await db.prepare(`
    INSERT INTO api_health_metrics
    (id, endpoint, method, status_code, response_time_ms, request_size_bytes, response_size_bytes, uid, ip_address, error_message, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    endpoint,
    method,
    statusCode,
    responseTimeMs,
    requestSizeBytes || null,
    responseSizeBytes || null,
    uid || null,
    ipAddress || null,
    errorMessage || null,
    timestamp
  ).run();
}

/**
 * Get comprehensive API health metrics
 */
export async function getAPIHealthMetrics(
  options?: {
    endpoint?: string;
    method?: string;
    statusCode?: number;
    hours?: number;
    limit?: number;
  }
): Promise<{ metrics: APIMetrics[]; total: number }> {
  const db = getDB();
  const hours = Math.min(options?.hours || 24, 168); // Max 7 days
  const limit = Math.min(options?.limit || 100, 1000);
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  const sqlConditions: string[] = [`created_at >= ?`];
  const params: unknown[] = [cutoff];

  if (options?.endpoint) {
    sqlConditions.push(`endpoint = ?`);
    params.push(options.endpoint);
  }
  if (options?.method) {
    sqlConditions.push(`method = ?`);
    params.push(options.method);
  }
  if (options?.statusCode) {
    sqlConditions.push(`status_code = ?`);
    params.push(options.statusCode);
  }

  const rows = await db.prepare(`
    SELECT endpoint, method, 
           COUNT(*) as total_requests,
           SUM(response_time_ms) as total_response_time,
           SUM(CASE WHEN status_code >= 500 THEN 1 ELSE 0 END) as error_count,
           MAX(error_message) as last_error,
           MAX(CASE WHEN error_message IS NOT NULL THEN created_at END) as last_error_at
    FROM api_health_metrics
    WHERE ${sqlConditions.join(" AND ")}
    GROUP BY endpoint, method
    ORDER BY total_requests DESC
    LIMIT ?
  `).bind(...params, limit).all<{
    endpoint: string;
    method: string;
    total_requests: number;
    total_response_time: number;
    error_count: number;
    last_error: string | null;
    last_error_at: string | null;
  }>();

  const metrics: APIMetrics[] = [];
  for (const row of rows.results || []) {
    const statusCodeCounts: Record<number, number> = {};
    if (row.total_requests > 0) {
      // Get status code distribution
      const statusRows = await db.prepare(`
        SELECT status_code, COUNT(*) as count
        FROM api_health_metrics
        WHERE endpoint = ? AND method = ? AND created_at >= ?
        GROUP BY status_code
      `).bind(row.endpoint, row.method, cutoff).all<{ status_code: number; count: number }>();

      for (const sr of statusRows.results || []) {
        statusCodeCounts[sr.status_code] = sr.count;
      }
    }

    metrics.push({
      endpoint: row.endpoint,
      method: row.method,
      totalRequests: row.total_requests,
      totalResponseTime: Number(row.total_response_time || 0),
      avgResponseTime: row.total_requests > 0 
        ? Math.round((Number(row.total_response_time) / row.total_requests) * 100) / 100 
        : 0,
      statusCodeCounts,
      errorCount: row.error_count,
      lastError: row.last_error || undefined,
      lastErrorAt: row.last_error_at || undefined,
    });
  }

  return { metrics, total: metrics.reduce((sum, m) => sum + m.totalRequests, 0) };
}

/**
 * Get health trends over time
 */
export async function getHealthTrends(hours: number = 24): Promise<{
  hourly: HealthTrend[];
  summary: {
    totalRequests: number;
    errorRate: number;
    avgResponseTime: number;
    p95ResponseTime: number;
    p99ResponseTime: number;
    uptimePercent: number;
  };
}> {
  const db = getDB();
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  // Get hourly breakdown
  const hourlyRows = await db.prepare(`
    SELECT 
      strftime('%Y-%m-%d %H:00', created_at) as period,
      COUNT(*) as total_requests,
      AVG(response_time_ms) as avg_response_time,
      SUM(CASE WHEN status_code >= 500 THEN 1 ELSE 0 END) as error_count
    FROM api_health_metrics
    WHERE created_at >= ?
    GROUP BY period
    ORDER BY period
  `).bind(cutoff).all<{
    period: string;
    total_requests: number;
    avg_response_time: number;
    error_count: number;
  }>();

  const hourly: HealthTrend[] = (hourlyRows.results || []).map((row) => ({
    period: row.period,
    totalRequests: row.total_requests,
    errorRate: row.total_requests > 0 
      ? Math.round((row.error_count / row.total_requests) * 10000) / 100 
      : 0,
    avgResponseTime: Math.round((row.avg_response_time || 0) * 100) / 100,
    p95ResponseTime: 0, // Would require window functions
    p99ResponseTime: 0,
  }));

  // Calculate response time percentiles
  const responseTimes = await db.prepare(`
    SELECT response_time_ms 
    FROM api_health_metrics 
    WHERE created_at >= ?
    ORDER BY response_time_ms
  `).bind(cutoff).all<{ response_time_ms: number }>();

  const times = responseTimes.results?.map(r => r.response_time_ms).sort((a, b) => a - b) || [];
  const p95Index = Math.floor(times.length * 0.95);
  const p99Index = Math.floor(times.length * 0.99);

  const totalRequests = times.length;
  const errorCount = await db.prepare(`
    SELECT COUNT(*) as cnt FROM api_health_metrics 
    WHERE created_at >= ? AND status_code >= 500
  `).bind(cutoff).first<{ cnt: number }>();

  return {
    hourly,
    summary: {
      totalRequests,
      errorRate: totalRequests > 0 
        ? Math.round(((errorCount?.cnt || 0) / totalRequests) * 10000) / 100 
        : 0,
      avgResponseTime: hourly.reduce((sum, h) => sum + h.avgResponseTime, 0) / (hourly.length || 1),
      p95ResponseTime: times[p95Index] || 0,
      p99ResponseTime: times[p99Index] || 0,
      uptimePercent: 100 - ((errorCount?.cnt || 0) / (totalRequests || 1)) * 100,
    },
  };
}

/**
 * Get API health summary
 */
export async function getAPIHealthSummary(): Promise<{
  status: "healthy" | "degraded" | "critical";
  uptime: number;
  totalRequests: number;
  errorRate: number;
  avgResponseTime: number;
  slowestEndpoint?: string;
  slowestResponseTime?: number;
}> {
  const now = nowIso();
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  const totalRequests = await getDB().prepare(`
    SELECT COUNT(*) as cnt FROM api_health_metrics WHERE created_at >= ?
  `).bind(oneHourAgo).first<{ cnt: number }>();

  const errorCount = await getDB().prepare(`
    SELECT COUNT(*) as cnt FROM api_health_metrics 
    WHERE created_at >= ? AND status_code >= 500
  `).bind(oneHourAgo).first<{ cnt: number }>();

  const avgResponseTime = await getDB().prepare(`
    SELECT AVG(response_time_ms) as avg FROM api_health_metrics WHERE created_at >= ?
  `).bind(oneHourAgo).first<{ avg: number | null }>();

  const slowest = await getDB().prepare(`
    SELECT endpoint, AVG(response_time_ms) as avg_time
    FROM api_health_metrics 
    WHERE created_at >= ? AND status_code < 500
    GROUP BY endpoint
    ORDER BY avg_time DESC
    LIMIT 1
  `).bind(oneHourAgo).first<{ endpoint: string; avg_time: number }>();

  const requests = totalRequests?.cnt || 0;
  const errors = errorCount?.cnt || 0;
  const errorRate = requests > 0 ? (errors / requests) * 100 : 0;

  let status: "healthy" | "degraded" | "critical" = "healthy";
  if (errorRate > 5) status = "critical";
  else if (errorRate > 1 || (avgResponseTime?.avg || 0) > 5000) status = "degraded";

  return {
    status,
    uptime: 100 - errorRate,
    totalRequests: requests,
    errorRate: Math.round(errorRate * 100) / 100,
    avgResponseTime: avgResponseTime?.avg || 0,
    slowestEndpoint: slowest?.endpoint,
    slowestResponseTime: slowest?.avg_time,
  };
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGetAPIHealth(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  try {
    const health = await getAPIHealthSummary();
    return json(health, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get API health summary:", error);
    return err("Failed to get API health summary", 500, c.req.header("origin"));
  }
}

export async function handleGetAPIMetrics(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const endpoint = c.req.query("endpoint")?.trim();
  const method = c.req.query("method")?.trim().toUpperCase();
  const hours = Math.min(Number(c.req.query("hours") || 24), 168);

  try {
    const result = await getAPIHealthMetrics({ endpoint, method, hours });
    return json({ ...result, periodHours: hours }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get API metrics:", error);
    return err("Failed to get API metrics", 500, c.req.header("origin"));
  }
}

export async function handleGetHealthTrends(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const hours = Math.min(Number(c.req.query("hours") || 24), 168);

  try {
    const trends = await getHealthTrends(hours);
    return json(trends, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get health trends:", error);
    return err("Failed to get health trends", 500, c.req.header("origin"));
  }
}

export async function handleGetInternalHealth(c: Context): Promise<Response> {
  if (!requireInternal(c)) return err("Forbidden", 403);

  try {
    const health = await getAPIHealthSummary();
    const trends = await getHealthTrends(1); // Last hour

    return json({
      health,
      recentTrends: trends.hourly.slice(-10),
      serverTime: nowIso(),
    }, 200);
  } catch (error) {
    console.error("Failed to get internal health:", error);
    return c.json({ error: "Failed to get health", health: "unknown" }, 500);
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerAPIHealthRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // /api/health/analytics is owned by advancedAnalytics.ts, which reports the
  // request-level traffic_log data consumed by the admin monitor. Registering
  // this legacy metric summary on the same method/path made that handler
  // unreachable under Hono's first-match routing.
  app.get("/api/health/metrics", handleGetAPIMetrics);
  app.get("/api/health/trends", handleGetHealthTrends);
  app.get("/internal/health", handleGetInternalHealth);
}
