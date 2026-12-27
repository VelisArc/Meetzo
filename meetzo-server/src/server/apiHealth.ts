/**
 * API Health Monitoring System
 * 
 * Comprehensive API performance tracking and health metrics.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, json, err, type AppVariables, requireInternal } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requirePermission } from "./adminAccess.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface APIMetrics {
  endpoint: string;
  method: string;
  totalRequests: number;
  totalResponseTime: number;
  avgResponseTime: number;
  latencySamples: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  statusCodeCounts: Record<number, number>;
  errorCount: number;
  lastError?: string;
  lastErrorAt?: string;
}

interface HealthTrend {
  period: string;
  totalRequests: number;
  latencySamples: number;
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
    requestSizeBytes ?? null,
    responseSizeBytes ?? null,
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
  const requestedHours = options?.hours ?? 24;
  const hours = Number.isFinite(requestedHours) ? Math.min(168, Math.max(1, Math.trunc(requestedHours))) : 24;
  const requestedLimit = options?.limit ?? 100;
  const limit = Number.isFinite(requestedLimit) ? Math.min(1000, Math.max(1, Math.trunc(requestedLimit))) : 100;
  const cutoff = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

  const sqlConditions: string[] = [`created_at >= ?`];
  const params: unknown[] = [cutoff];

  if (options?.endpoint) {
    sqlConditions.push(`path = ?`);
    params.push(options.endpoint);
  }
  if (options?.method) {
    sqlConditions.push(`method = ?`);
    params.push(options.method);
  }
  if (options?.statusCode !== undefined) {
    sqlConditions.push(`status = ?`);
    params.push(options.statusCode);
  }

  const rows = await db.prepare(`
    WITH filtered AS (
      SELECT path, method, status, ms, created_at
      FROM traffic_log WHERE ${sqlConditions.join(" AND ")}
    ),
    status_counts AS (
      SELECT path, method, json_group_object(status, request_count) AS status_code_counts
      FROM (
        SELECT path, method, status, COUNT(*) AS request_count
        FROM filtered GROUP BY path, method, status
      ) GROUP BY path, method
    ),
    endpoint_totals AS (
      SELECT path, method, COUNT(*) AS total_requests, COUNT(ms) AS latency_samples,
        SUM(COALESCE(ms, 0)) AS total_response_time,
        AVG(ms) AS avg_response_time,
        SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS error_count,
        MAX(CASE WHEN status >= 500 THEN created_at END) AS last_error_at
      FROM filtered GROUP BY path, method
    ),
    ranked_latency AS (
      SELECT path, method, ms,
        ROW_NUMBER() OVER (PARTITION BY path, method ORDER BY ms) AS latency_rank,
        COUNT(*) OVER (PARTITION BY path, method) AS sample_count
      FROM filtered WHERE ms IS NOT NULL AND ms >= 0
    ),
    endpoint_latency AS (
      SELECT path, method,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 95 + 99) / 100 AS INTEGER) THEN ms END) AS p95,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 99 + 99) / 100 AS INTEGER) THEN ms END) AS p99
      FROM ranked_latency GROUP BY path, method
    )
    SELECT e.path AS endpoint, e.method, e.total_requests, e.latency_samples,
      e.total_response_time, e.avg_response_time, e.error_count, e.last_error_at,
      l.p95, l.p99, s.status_code_counts
    FROM endpoint_totals e
    LEFT JOIN status_counts s ON s.path = e.path AND s.method = e.method
    LEFT JOIN endpoint_latency l ON l.path = e.path AND l.method = e.method
    ORDER BY e.total_requests DESC
    LIMIT ?
  `).bind(...params, limit).all<{
    endpoint: string;
    method: string;
    total_requests: number;
    latency_samples: number;
    total_response_time: number;
    avg_response_time: number | null;
    error_count: number;
    last_error_at: string | null;
    p95: number | null;
    p99: number | null;
    status_code_counts: string | null;
  }>();

  const metrics: APIMetrics[] = (rows.results || []).map((row) => {
    const statusCodeCounts: Record<number, number> = {};
    if (row.status_code_counts) {
      try {
        const parsed = JSON.parse(row.status_code_counts) as Record<string, unknown>;
        for (const [status, count] of Object.entries(parsed)) {
          const statusCode = Number(status);
          if (Number.isInteger(statusCode)) statusCodeCounts[statusCode] = Number(count) || 0;
        }
      } catch {
        // Do not fail the health response if a stored aggregate is malformed.
      }
    }

    return {
      endpoint: row.endpoint,
      method: row.method,
      totalRequests: row.total_requests,
      latencySamples: row.latency_samples,
      totalResponseTime: Number(row.total_response_time || 0),
      avgResponseTime: Math.round(Number(row.avg_response_time || 0) * 100) / 100,
      p95ResponseTime: Number(row.p95 || 0),
      p99ResponseTime: Number(row.p99 || 0),
      statusCodeCounts,
      errorCount: row.error_count,
      lastErrorAt: row.last_error_at || undefined,
    };
  });

  // The endpoint limit restricts the displayed groups, not the request count.
  const count = await db.prepare(`
    SELECT COUNT(*) AS total FROM traffic_log WHERE ${sqlConditions.join(" AND ")}
  `).bind(...params).first<{ total: number }>();
  return { metrics, total: Number(count?.total ?? 0) };
}

/**
 * Get health trends over time
 */
export async function getHealthTrends(hours: number = 24, endpoint?: string): Promise<{
  hourly: HealthTrend[];
  summary: {
    hasSamples: boolean;
    totalRequests: number;
    latencySamples: number;
    errorCount: number;
    errorRate: number;
    avgResponseTime: number;
    p95ResponseTime: number;
    p99ResponseTime: number;
    uptimePercent: number | null;
  };
}> {
  const db = getDB();
  const periodHours = Number.isFinite(hours) ? Math.min(168, Math.max(1, Math.trunc(hours))) : 24;
  const cutoff = new Date(Date.now() - periodHours * 60 * 60 * 1000).toISOString();
  const endpointFilter = endpoint ? " AND path = ?" : "";
  const queryArgs = endpoint ? [cutoff, endpoint] : [cutoff];

  // traffic_log is the canonical request stream written by the request
  // observer. api_health_metrics is retained for older integrations, but no
  // production middleware writes to it, so reading it made this dashboard
  // report empty data while the service was serving traffic.
  const [hourlyRows, hourlyLatencyRows, overall, overallLatency] = await Promise.all([
    db.prepare(`
    SELECT 
      strftime('%Y-%m-%d %H:00', created_at) as period,
      COUNT(*) as total_requests,
      AVG(ms) as avg_response_time,
      SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) as error_count
    FROM traffic_log
    WHERE created_at >= ?${endpointFilter}
    GROUP BY period
    ORDER BY period
  `).bind(...queryArgs).all<{
    period: string;
    total_requests: number;
    avg_response_time: number;
    error_count: number;
  }>(),
    db.prepare(`
      WITH ranked AS (
        SELECT strftime('%Y-%m-%d %H:00', created_at) AS period, ms,
          ROW_NUMBER() OVER (PARTITION BY strftime('%Y-%m-%d %H:00', created_at) ORDER BY ms) AS latency_rank,
          COUNT(*) OVER (PARTITION BY strftime('%Y-%m-%d %H:00', created_at)) AS sample_count
        FROM traffic_log
        WHERE created_at >= ?${endpointFilter} AND ms IS NOT NULL AND ms >= 0
      )
      SELECT period, COUNT(*) AS latency_samples,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 95 + 99) / 100 AS INTEGER) THEN ms END) AS p95,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 99 + 99) / 100 AS INTEGER) THEN ms END) AS p99
      FROM ranked GROUP BY period
    `).bind(...queryArgs).all<{ period: string; latency_samples: number; p95: number | null; p99: number | null }>(),
    db.prepare(`
      SELECT COUNT(*) AS total_requests,
        SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS error_count,
        AVG(ms) AS avg_response_time
      FROM traffic_log WHERE created_at >= ?${endpointFilter}
    `).bind(...queryArgs).first<{ total_requests: number; error_count: number | null; avg_response_time: number | null }>(),
    db.prepare(`
      WITH ranked AS (
        SELECT ms, ROW_NUMBER() OVER (ORDER BY ms) AS latency_rank,
          COUNT(*) OVER () AS sample_count
        FROM traffic_log WHERE created_at >= ?${endpointFilter} AND ms IS NOT NULL AND ms >= 0
      )
      SELECT COUNT(*) AS latency_samples,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 95 + 99) / 100 AS INTEGER) THEN ms END) AS p95,
        MIN(CASE WHEN latency_rank >= CAST((sample_count * 99 + 99) / 100 AS INTEGER) THEN ms END) AS p99
      FROM ranked
    `).bind(...queryArgs).first<{ latency_samples: number; p95: number | null; p99: number | null }>(),
  ]);

  const latencyByPeriod = new Map<string, { period: string; latency_samples: number; p95: number | null; p99: number | null }>();
  for (const row of hourlyLatencyRows.results || []) latencyByPeriod.set(row.period, row);
  const hourly: HealthTrend[] = (hourlyRows.results || []).map((row) => {
    const latency = latencyByPeriod.get(row.period);
    return {
      period: row.period,
      totalRequests: Number(row.total_requests || 0),
      latencySamples: Number(latency?.latency_samples || 0),
      errorRate: row.total_requests > 0 ? Math.round((Number(row.error_count || 0) / row.total_requests) * 10000) / 100 : 0,
      avgResponseTime: Math.round(Number(row.avg_response_time || 0) * 100) / 100,
      p95ResponseTime: Number(latency?.p95 || 0),
      p99ResponseTime: Number(latency?.p99 || 0),
    };
  });

  const totalRequests = Number(overall?.total_requests || 0);
  const errors = Number(overall?.error_count || 0);

  return {
    hourly,
    summary: {
      totalRequests,
      hasSamples: totalRequests > 0,
      latencySamples: Number(overallLatency?.latency_samples || 0),
      errorCount: errors,
      errorRate: totalRequests > 0 ? Math.round((errors / totalRequests) * 10000) / 100 : 0,
      avgResponseTime: Math.round(Number(overall?.avg_response_time || 0) * 100) / 100,
      p95ResponseTime: Number(overallLatency?.p95 || 0),
      p99ResponseTime: Number(overallLatency?.p99 || 0),
      uptimePercent: totalRequests > 0 ? Math.round((100 - (errors / totalRequests) * 100) * 100) / 100 : null,
    },
  };
}

/**
 * Get API health summary
 */
export async function getAPIHealthSummary(): Promise<{
  status: "unknown" | "healthy" | "degraded" | "critical";
  hasSamples: boolean;
  uptime: number;
  totalRequests: number;
  errorRate: number;
  avgResponseTime: number;
  p95ResponseTime: number;
  p99ResponseTime: number;
  latencySamples: number;
  slowestEndpoint?: string;
  slowestResponseTime?: number;
}> {
  const [trends, slowest] = await Promise.all([
    getHealthTrends(1),
    getDB().prepare(`
    SELECT path AS endpoint, AVG(ms) as avg_time
    FROM traffic_log
    WHERE created_at >= ? AND status < 500 AND ms IS NOT NULL
    GROUP BY endpoint
    ORDER BY avg_time DESC
    LIMIT 1
  `).bind(new Date(Date.now() - 60 * 60 * 1000).toISOString()).first<{ endpoint: string; avg_time: number }>(),
  ]);

  const { totalRequests, errorRate, avgResponseTime, p95ResponseTime, p99ResponseTime, latencySamples, uptimePercent } = trends.summary;

  let status: "unknown" | "healthy" | "degraded" | "critical" = "unknown";
  if (trends.summary.hasSamples) {
    status = "healthy";
    if (errorRate > 5) status = "critical";
    else if (errorRate > 1 || p95ResponseTime > 5000) status = "degraded";
  }

  return {
    status,
    hasSamples: trends.summary.hasSamples,
    uptime: uptimePercent ?? 0,
    totalRequests,
    errorRate,
    avgResponseTime,
    p95ResponseTime,
    p99ResponseTime,
    latencySamples,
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
  if (!await requirePermission(c, "analytics.read")) return err("Admin access required", 403, c.req.header("origin"));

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
  if (!await requirePermission(c, "analytics.read")) return err("Admin access required", 403, c.req.header("origin"));

  const endpoint = c.req.query("endpoint")?.trim();
  const method = c.req.query("method")?.trim().toUpperCase();
  const statusCodeParam = c.req.query("statusCode");
  const requestedHours = Number(c.req.query("hours") || 24);
  const hours = Number.isFinite(requestedHours) ? Math.min(168, Math.max(1, Math.trunc(requestedHours))) : 24;
  const statusCode = statusCodeParam === undefined ? undefined : Number(statusCodeParam);
  if (statusCode !== undefined && (!Number.isInteger(statusCode) || statusCode < 100 || statusCode > 599)) {
    return err("statusCode must be between 100 and 599", 400, c.req.header("origin"));
  }

  try {
    const result = await getAPIHealthMetrics({ endpoint, method, statusCode, hours });
    return json({ ...result, periodHours: hours }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get API metrics:", error);
    return err("Failed to get API metrics", 500, c.req.header("origin"));
  }
}

export async function handleGetHealthTrends(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  if (!await requirePermission(c, "analytics.read")) return err("Admin access required", 403, c.req.header("origin"));

  const requestedHours = Number(c.req.query("hours") || 24);
  const hours = Number.isFinite(requestedHours) ? Math.min(168, Math.max(1, Math.trunc(requestedHours))) : 24;
  const endpoint = c.req.query("endpoint")?.trim().slice(0, 120);

  try {
    const trends = await getHealthTrends(hours, endpoint || undefined);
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
  app.get("/api/health/latency", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const start = Date.now();
    await getDB().prepare("SELECT 1").first();
    return json({ latencyMs: Date.now() - start, serverTime: nowIso() }, 200);
  });
  app.get("/internal/health", handleGetInternalHealth);
}
