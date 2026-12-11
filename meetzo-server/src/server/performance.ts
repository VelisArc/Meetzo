// Meetzo Performance & Scaling Module
// Caching, indexing, query optimization, background jobs, monitoring, capacity planning

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, requireInternal, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const requireAdminAuth = (c: Ctx) => requireAdminAccess(c);

// ---------------------------------------------------------------------------
// Cache Management
// ---------------------------------------------------------------------------

export async function handleGetCacheEntry(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const key = c.req.query("key");
  if (!key) return err("key required", 400);

  const entry = await getDB().prepare("SELECT * FROM cache_entries WHERE key = ? AND expires_at > ?").bind(key, nowIso()).first<Record<string, unknown>>();

  if (!entry) return json({ entry: null });

  return json({ entry: { ...entry, value: JSON.parse(entry.value_json as string), tags: JSON.parse(entry.tags_json as string) } });
}

export async function handleSetCacheEntry(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { key: string; value: unknown; ttlSeconds?: number; tags?: string[] };
  const { key, value, ttlSeconds = 3600, tags = [] } = body;

  if (!key) return err("key required", 400);

  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO cache_entries (key, value_json, tags_json, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      tags_json = excluded.tags_json,
      expires_at = excluded.expires_at,
      updated_at = excluded.updated_at
  `).bind(key, JSON.stringify(value), JSON.stringify(tags), expiresAt, createdAt, createdAt).run();

  return json({ ok: true, expiresAt });
}

export async function handleDeleteCacheEntry(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const key = c.req.query("key");
  if (!key) return err("key required", 400);

  await getDB().prepare("DELETE FROM cache_entries WHERE key = ?").bind(key).run();

  return json({ ok: true });
}

export async function handleInvalidateCacheByTag(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const tag = c.req.query("tag");
  if (!tag) return err("tag required", 400);

  // In SQLite, we can't easily query JSON arrays, so we'll delete entries containing the tag
  // In production with PostgreSQL, use GIN index on tags_json
  const entries = await getDB().prepare("SELECT key FROM cache_entries WHERE tags_json LIKE ?").bind(`%${tag}%`).all<{ key: string }>();

  let deleted = 0;
  for (const entry of entries.results || []) {
    const result = await getDB().prepare("DELETE FROM cache_entries WHERE key = ?").bind(entry.key).run();
    deleted += Number(result.meta?.changes ?? 0);
  }

  // Log invalidation
  await getDB().prepare(`
    INSERT INTO cache_invalidations (id, pattern, tags_json, invalidated_by, reason, entries_affected, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), `tag:${tag}`, JSON.stringify([tag]), admin.uid, 'tag_invalidation', deleted, nowIso()).run();

  return json({ ok: true, entriesDeleted: deleted });
}

export async function handleGetCacheStats(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const total = await getDB().prepare("SELECT COUNT(*) as cnt FROM cache_entries WHERE expires_at > ?").bind(nowIso()).first<{ cnt: number }>();
  const expired = await getDB().prepare("SELECT COUNT(*) as cnt FROM cache_entries WHERE expires_at <= ?").bind(nowIso()).first<{ cnt: number }>();
  const totalSize = await getDB().prepare("SELECT SUM(LENGTH(value_json)) as size FROM cache_entries").first<{ size: number }>();

  return json({ stats: { totalEntries: total?.cnt || 0, expiredEntries: expired?.cnt || 0, totalSizeBytes: totalSize?.size || 0 } });
}

// ---------------------------------------------------------------------------
// Materialized Views
// ---------------------------------------------------------------------------

export async function handleGetMaterializedViews(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const views = await getDB().prepare("SELECT * FROM materialized_views ORDER BY name").all<Record<string, unknown>>();

  return json({ views: (views.results || []).map(v => ({ ...v, dependsOnViews: JSON.parse(v.depends_on_views_json as string) })) });
}

export async function handleRefreshMaterializedView(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const viewName = c.req.param("viewName");

  const view = await getDB().prepare("SELECT * FROM materialized_views WHERE name = ?").bind(viewName).first<Record<string, unknown>>();
  if (!view) return err("Materialized view not found", 404);

  const startTime = Date.now();
  const startedAt = nowIso();

  try {
    // Refresh dependent views first
    const dependsOn = JSON.parse(view.depends_on_views_json as string || '[]');
    for (const dep of dependsOn) {
      await refreshViewInternal(dep);
    }

    // Refresh this view
    await refreshViewInternal(viewName);

    const durationMs = Date.now() - startTime;
    const completedAt = nowIso();

    await getDB().prepare("UPDATE materialized_views SET last_refreshed_at = ?, next_refresh_at = datetime(?, '+' || (SELECT refresh_schedule FROM materialized_views WHERE name = ?) || ' seconds'), refresh_duration_ms = ?, status = 'active' WHERE name = ?").bind(completedAt, completedAt, viewName, durationMs, viewName).run();

    await getDB().prepare(`
      INSERT INTO materialized_view_refreshes (id, view_name, status, rows_affected, duration_ms, started_at, completed_at)
      VALUES (?, ?, 'completed', 0, ?, ?, ?)
    `).bind(crypto.randomUUID(), viewName, durationMs, startedAt, completedAt).run();

    return json({ ok: true, durationMs, completedAt });
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const errorMessage = error instanceof Error ? error.message : String(error);

    await getDB().prepare("UPDATE materialized_views SET status = 'error' WHERE name = ?").bind(viewName).run();
    await getDB().prepare(`
      INSERT INTO materialized_view_refreshes (id, view_name, status, duration_ms, error_message, started_at, completed_at)
      VALUES (?, ?, 'failed', ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), viewName, durationMs, errorMessage, startedAt, nowIso()).run();

    return err(`Refresh failed: ${errorMessage}`, 500);
  }
}

async function refreshViewInternal(viewName: string): Promise<void> {
  const view = await getDB().prepare("SELECT definition_sql FROM materialized_views WHERE name = ?").bind(viewName).first<{ definition_sql: string }>();
  if (!view) throw new Error(`View ${viewName} not found`);

  // In SQLite, we can't easily do CREATE VIEW IF NOT EXISTS with dynamic SQL
  // This is a simplified version - in production, use proper view management
  await getDB().exec(`DROP VIEW IF EXISTS ${viewName}`);
  await getDB().exec(view.definition_sql);
}

export async function handleGetMaterializedViewRefreshes(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const viewName = c.req.query("view_name");
  const limit = parseInt(c.req.query("limit") || "50");

  let sql = "SELECT * FROM materialized_view_refreshes WHERE 1=1";
  const params: unknown[] = [];

  if (viewName) { sql += " AND view_name = ?"; params.push(viewName); }

  sql += " ORDER BY started_at DESC LIMIT ?";
  params.push(limit);

  const refreshes = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ refreshes: refreshes.results || [] });
}

// ---------------------------------------------------------------------------
// Query Performance
// ---------------------------------------------------------------------------

export async function handleGetSlowQueries(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const threshold = parseInt(c.req.query("threshold_ms") || "1000");
  const limit = parseInt(c.req.query("limit") || "50");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");

  let sql = "SELECT * FROM query_performance_logs WHERE execution_time_ms >= ?";
  const params: unknown[] = [threshold];

  if (startDate) { sql += " AND timestamp >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND timestamp <= ?"; params.push(endDate); }

  sql += " ORDER BY execution_time_ms DESC LIMIT ?";
  params.push(limit);

  const queries = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ queries: (queries.results || []).map(q => ({ ...q, indexUsage: JSON.parse(q.index_usage_json as string), tableNames: JSON.parse(q.table_names_json as string) })) });
}

export async function handleGetQueryStats(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const startDate = c.req.query("start_date") || new Date(Date.now() - 24*60*60*1000).toISOString();
  const endDate = c.req.query("end_date") || nowIso();

  const stats = await getDB().prepare(`
    SELECT
      COUNT(*) as total_queries,
      AVG(execution_time_ms) as avg_time_ms,
      MAX(execution_time_ms) as max_time_ms,
      MIN(execution_time_ms) as min_time_ms,
      SUM(CASE WHEN execution_time_ms > 1000 THEN 1 ELSE 0 END) as slow_queries,
      SUM(CASE WHEN execution_time_ms > 5000 THEN 1 ELSE 0 END) as very_slow_queries
    FROM query_performance_logs
    WHERE timestamp >= ? AND timestamp <= ?
  `).bind(startDate, endDate).first<Record<string, unknown>>();

  const byEndpoint = await getDB().prepare(`
    SELECT endpoint, method, COUNT(*) as count, AVG(execution_time_ms) as avg_time, MAX(execution_time_ms) as max_time
    FROM query_performance_logs
    WHERE timestamp >= ? AND timestamp <= ?
    GROUP BY endpoint, method
    ORDER BY count DESC
    LIMIT 20
  `).bind(startDate, endDate).all<Record<string, unknown>>();

  return json({ stats, byEndpoint: byEndpoint.results || [] });
}

// ---------------------------------------------------------------------------
// Index Usage
// ---------------------------------------------------------------------------

export async function handleGetIndexUsage(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const indexes = await getDB().prepare("SELECT * FROM index_usage_stats ORDER BY scans DESC").all<Record<string, unknown>>();

  return json({ indexes: indexes.results || [] });
}

export async function handleUpdateIndexStats(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  // SQLite does not expose per-index scan counters. Report the limitation as
  // an explicit unsupported operation; never return a success-shaped response.
  return c.json({ error: "SQLite does not provide per-index usage counters." }, 501);
}

// ---------------------------------------------------------------------------
// Connection Pool Metrics
// ---------------------------------------------------------------------------

export async function handleGetConnectionPoolMetrics(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const poolName = c.req.query("pool_name");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const limit = parseInt(c.req.query("limit") || "100");

  let sql = "SELECT * FROM connection_pool_metrics WHERE 1=1";
  const params: unknown[] = [];

  if (poolName) { sql += " AND pool_name = ?"; params.push(poolName); }
  if (startDate) { sql += " AND timestamp >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND timestamp <= ?"; params.push(endDate); }

  sql += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);

  const metrics = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ metrics: metrics.results || [] });
}

export async function handleRecordConnectionPoolMetrics(c: Ctx): Promise<Response> {
  // Internal endpoint for monitoring agent
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  // Check internal secret
  const internalSecret = c.req.header("x-internal-secret");
  if (!internalSecret || internalSecret !== process.env.INTERNAL_SECRET) return err("Invalid internal secret", 403);

  const body = await c.req.json().catch(() => ({})) as { poolName: string; totalConnections: number; activeConnections: number; idleConnections: number; waitingRequests?: number; avgWaitTimeMs?: number; maxWaitTimeMs?: number; connectionErrors?: number };
  const { poolName, totalConnections, activeConnections, idleConnections, waitingRequests = 0, avgWaitTimeMs, maxWaitTimeMs, connectionErrors = 0 } = body;

  const id = crypto.randomUUID();
  const timestamp = nowIso();

  await getDB().prepare(`
    INSERT INTO connection_pool_metrics (id, pool_name, timestamp, total_connections, active_connections, idle_connections, waiting_requests, avg_wait_time_ms, max_wait_time_ms, connection_errors, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, poolName, timestamp, totalConnections, activeConnections, idleConnections, waitingRequests, avgWaitTimeMs || null, maxWaitTimeMs || null, connectionErrors, timestamp).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Job Queue Management
// ---------------------------------------------------------------------------

export async function handleGetJobQueues(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const queues = await getDB().prepare("SELECT * FROM job_queues WHERE is_active = 1 ORDER BY priority DESC, name").all<Record<string, unknown>>();

  return json({ queues: (queues.results || []).map(q => ({ ...q, retryPolicy: JSON.parse(q.retry_policy_json as string) })) });
}

export async function handleCreateJobQueue(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { name: string; description?: string; priority?: number; maxConcurrency?: number; rateLimitPerMinute?: number; rateLimitPerHour?: number; retryPolicy?: Record<string, unknown>; deadLetterQueue?: string };
  const { name, description, priority = 0, maxConcurrency = 10, rateLimitPerMinute, rateLimitPerHour, retryPolicy, deadLetterQueue } = body;

  if (!name) return err("name required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO job_queues (name, description, priority, max_concurrency, rate_limit_per_minute, rate_limit_per_hour, retry_policy_json, dead_letter_queue, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(name, description || '', priority, maxConcurrency, rateLimitPerMinute || null, rateLimitPerHour || null, JSON.stringify(retryPolicy || {}), deadLetterQueue || null, createdAt, createdAt).run();

  return json({ queue: { name, description, priority, maxConcurrency, rateLimitPerMinute, rateLimitPerHour, retryPolicy, deadLetterQueue, isActive: true, createdAt } });
}

export async function handleGetJobDefinitions(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const queueName = c.req.query("queue_name");

  let sql = "SELECT * FROM job_definitions WHERE is_active = 1";
  const params: unknown[] = [];

  if (queueName) { sql += " AND queue_name = ?"; params.push(queueName); }

  sql += " ORDER BY queue_name, priority DESC, name";

  const definitions = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ jobDefinitions: (definitions.results || []).map(d => ({
    ...d,
    payloadSchema: JSON.parse(d.payload_schema_json as string),
    retryPolicy: d.retry_policy_json ? JSON.parse(d.retry_policy_json as string) : null,
    dependsOnJobIds: JSON.parse(d.depends_on_job_ids_json as string),
    tags: JSON.parse(d.tags_json as string)
  })) });
}

export async function handleCreateJobDefinition(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { queueName: string; name: string; description?: string; handlerPath: string; payloadSchema: Record<string, unknown>; priority?: number; maxConcurrency?: number; timeoutMs?: number; retryPolicy?: Record<string, unknown>; scheduleCron?: string; scheduleTimezone?: string; isSingleton?: boolean; dependsOnJobIds?: string[]; tags?: string[] };
  const { queueName, name, description, handlerPath, payloadSchema, priority = 0, maxConcurrency, timeoutMs = 300000, retryPolicy, scheduleCron, scheduleTimezone = 'UTC', isSingleton = false, dependsOnJobIds = [], tags = [] } = body;

  if (!queueName || !name || !handlerPath || !payloadSchema) return err("queueName, name, handlerPath, and payloadSchema required", 400);

  const queue = await getDB().prepare("SELECT name FROM job_queues WHERE name = ? AND is_active = 1").bind(queueName).first<{ name: string }>();
  if (!queue) return err("Queue not found", 404);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO job_definitions (id, queue_name, name, description, handler_path, payload_schema_json, priority, max_concurrency, timeout_ms, retry_policy_json, schedule_cron, schedule_timezone, is_singleton, depends_on_job_ids_json, tags_json, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(id, queueName, name, description || '', handlerPath, JSON.stringify(payloadSchema), priority, maxConcurrency || null, timeoutMs, JSON.stringify(retryPolicy || {}), scheduleCron || null, scheduleTimezone, isSingleton ? 1 : 0, JSON.stringify(dependsOnJobIds), JSON.stringify(tags), createdAt, createdAt).run();

  return json({ jobDefinition: { id, queueName, name, description, handlerPath, payloadSchema, priority, maxConcurrency, timeoutMs, retryPolicy, scheduleCron, scheduleTimezone, isSingleton, dependsOnJobIds, tags, isActive: true, createdAt } });
}

export async function handleEnqueueJob(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Job execution is unavailable until a worker and payload validator are configured", 503);
}

export async function handleGetJobExecutions(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const queueName = c.req.query("queue_name");
  const jobDefinitionId = c.req.query("job_definition_id");
  const status = c.req.query("status");
  const limit = parseInt(c.req.query("limit") || "100");
  const offset = parseInt(c.req.query("offset") || "0");

  let sql = "SELECT * FROM job_executions WHERE 1=1";
  const params: unknown[] = [];

  if (queueName) { sql += " AND queue_name = ?"; params.push(queueName); }
  if (jobDefinitionId) { sql += " AND job_definition_id = ?"; params.push(jobDefinitionId); }
  if (status) { sql += " AND status = ?"; params.push(status); }

  sql += " ORDER BY priority DESC, queued_at LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const executions = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ executions: (executions.results || []).map(e => ({ ...e, payload: JSON.parse(e.payload_json as string), result: e.result_json ? JSON.parse(e.result_json as string) : null })) });
}

export async function handleGetWorkers(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const workers = await getDB().prepare("SELECT * FROM workers ORDER BY status, last_heartbeat_at DESC").all<Record<string, unknown>>();

  return json({ workers: (workers.results || []).map(w => ({ ...w, queues: JSON.parse(w.queues_json as string), metadata: JSON.parse(w.metadata_json as string) })) });
}

// ---------------------------------------------------------------------------
// Performance Budgets
// ---------------------------------------------------------------------------

export async function handleGetPerformanceBudgets(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const budgets = await getDB().prepare("SELECT * FROM performance_budgets WHERE is_active = 1 ORDER BY metric_type, key").all<Record<string, unknown>>();

  return json({ budgets: (budgets.results || []).map(b => ({ ...b, dimensions: JSON.parse(b.dimensions_json as string), alertChannels: JSON.parse(b.alert_channels_json as string) })) });
}

export async function handleCreatePerformanceBudget(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { key: string; name: string; metricType: string; targetValue: number; warningThreshold?: number; criticalThreshold?: number; measurementWindow?: string; dimensions?: Record<string, unknown>; alertChannels?: string[] };
  const { key, name, metricType, targetValue, warningThreshold = 0.8, criticalThreshold = 1.0, measurementWindow = '5m', dimensions = {}, alertChannels = [] } = body;

  if (!key || !name || !metricType || targetValue === undefined) return err("key, name, metricType, and targetValue required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO performance_budgets (id, key, name, metric_type, target_value, warning_threshold, critical_threshold, measurement_window, dimensions_json, alert_channels_json, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).bind(id, key, name, metricType, targetValue, warningThreshold, criticalThreshold, measurementWindow, JSON.stringify(dimensions), JSON.stringify(alertChannels), createdAt, createdAt).run();

  return json({ budget: { id, key, name, metricType, targetValue, warningThreshold, criticalThreshold, measurementWindow, dimensions, alertChannels, isActive: true, createdAt } });
}

export async function handleGetBudgetViolations(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const budgetId = c.req.query("budget_id");
  const severity = c.req.query("severity");
  const limit = parseInt(c.req.query("limit") || "50");

  let sql = "SELECT * FROM performance_budget_violations WHERE 1=1";
  const params: unknown[] = [];

  if (budgetId) { sql += " AND budget_id = ?"; params.push(budgetId); }
  if (severity) { sql += " AND severity = ?"; params.push(severity); }

  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const violations = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ violations: (violations.results || []).map(v => ({ ...v, dimensions: JSON.parse(v.dimensions_json as string) })) });
}

// ---------------------------------------------------------------------------
// Capacity Planning
// ---------------------------------------------------------------------------

export async function handleGetCapacityMetrics(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const resourceType = c.req.query("resource_type");
  const resourceIdentifier = c.req.query("resource_identifier");
  const startDate = c.req.query("start_date");
  const endDate = c.req.query("end_date");
  const alertLevel = c.req.query("alert_level");
  const limit = parseInt(c.req.query("limit") || "100");

  let sql = "SELECT * FROM capacity_metrics WHERE 1=1";
  const params: unknown[] = [];

  if (resourceType) { sql += " AND resource_type = ?"; params.push(resourceType); }
  if (resourceIdentifier) { sql += " AND resource_identifier = ?"; params.push(resourceIdentifier); }
  if (startDate) { sql += " AND timestamp >= ?"; params.push(startDate); }
  if (endDate) { sql += " AND timestamp <= ?"; params.push(endDate); }
  if (alertLevel) { sql += " AND alert_level = ?"; params.push(alertLevel); }

  sql += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);

  const metrics = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ metrics: metrics.results || [] });
}

export async function handleRecordCapacityMetric(c: Ctx): Promise<Response> {
  // Internal endpoint for monitoring agent
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const internalSecret = c.req.header("x-internal-secret");
  if (!internalSecret || internalSecret !== process.env.INTERNAL_SECRET) return err("Invalid internal secret", 403);

  const body = await c.req.json().catch(() => ({})) as { resourceType: string; resourceIdentifier: string; used: number; capacity: number; trend?: number };
  const { resourceType, resourceIdentifier, used, capacity, trend } = body;

  const utilizationPct = capacity > 0 ? (used / capacity) * 100 : 0;
  let alertLevel: string | null = 'ok';
  if (utilizationPct >= 90) alertLevel = 'critical';
  else if (utilizationPct >= 75) alertLevel = 'warning';
  else if (utilizationPct >= 60) alertLevel = 'watch';

  let projectedExhaustion: string | null = null;
  if (trend && trend > 0 && utilizationPct < 100) {
    const daysToExhaustion = (100 - utilizationPct) / trend;
    projectedExhaustion = new Date(Date.now() + daysToExhaustion * 86400000).toISOString();
  }

  const id = crypto.randomUUID();
  const timestamp = nowIso();

  await getDB().prepare(`
    INSERT INTO capacity_metrics (id, resource_type, resource_identifier, timestamp, used, capacity, utilization_pct, trend, projected_exhaustion_at, alert_level, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, resourceType, resourceIdentifier, timestamp, used, capacity, utilizationPct, trend || null, projectedExhaustion, alertLevel, timestamp).run();

  return json({ ok: true, utilizationPct, alertLevel, projectedExhaustion });
}

// ---------------------------------------------------------------------------
// Edge Scripts (Cloudflare Workers style)
// ---------------------------------------------------------------------------

export async function handleGetEdgeScripts(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const scripts = await getDB().prepare("SELECT * FROM edge_scripts WHERE is_active = 1 ORDER BY name").all<Record<string, unknown>>();

  return json({ scripts: (scripts.results || []).map(s => ({ ...s, triggers: JSON.parse(s.triggers_json as string), bindings: JSON.parse(s.bindings_json as string) })) });
}

export async function handleCreateEdgeScript(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const body = await c.req.json().catch(() => ({})) as { name: string; description?: string; scriptContent: string; triggers: Array<{ type: string; pattern?: string; schedule?: string }>; bindings?: Record<string, unknown>; compatibilityDate: string };
  const { name, description, scriptContent, triggers, bindings = {}, compatibilityDate } = body;

  if (!name || !scriptContent || !triggers?.length || !compatibilityDate) return err("name, scriptContent, triggers, and compatibilityDate required", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO edge_scripts (id, name, description, script_content, triggers_json, bindings_json, compatibility_date, is_active, version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)
  `).bind(id, name, description || '', scriptContent, JSON.stringify(triggers), JSON.stringify(bindings), compatibilityDate, createdAt, createdAt).run();

  return json({ edgeScript: { id, name, description, scriptContent, triggers, bindings, compatibilityDate, isActive: true, version: 1, createdAt } });
}

// ---------------------------------------------------------------------------
// Asset Optimization
// ---------------------------------------------------------------------------

export async function handleGetAssetOptimizationJobs(c: Ctx): Promise<Response> {
  const admin = await requireAdminAuth(c);
  if (!admin) return err("Admin access required", 403);

  const status = c.req.query("status");
  const limit = parseInt(c.req.query("limit") || "50");

  let sql = "SELECT * FROM asset_optimization_jobs WHERE 1=1";
  const params: unknown[] = [];

  if (status) { sql += " AND status = ?"; params.push(status); }

  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const jobs = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ jobs: (jobs.results || []).map(j => ({ ...j, optimizations: JSON.parse(j.optimizations_json as string), optimizedUrls: JSON.parse(j.optimized_urls_json as string) })) });
}

export async function handleCreateAssetOptimizationJob(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Asset optimization is unavailable until an optimization worker is configured", 503);
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerPerformanceRoutes(app: any): void {
  // Cache
  app.get("/api/performance/cache", handleGetCacheEntry);
  app.post("/api/performance/cache", handleSetCacheEntry);
  app.delete("/api/performance/cache", handleDeleteCacheEntry);
  app.post("/api/performance/cache/invalidate", handleInvalidateCacheByTag);
  app.get("/api/admin/performance/cache/stats", handleGetCacheStats);

  // Materialized Views
  app.get("/api/admin/performance/views", handleGetMaterializedViews);
  app.post("/api/admin/performance/views/:viewName/refresh", handleRefreshMaterializedView);
  app.get("/api/admin/performance/views/refreshes", handleGetMaterializedViewRefreshes);

  // Query Performance
  app.get("/api/admin/performance/queries/slow", handleGetSlowQueries);
  app.get("/api/admin/performance/queries/stats", handleGetQueryStats);

  // Index Usage
  app.get("/api/admin/performance/indexes", handleGetIndexUsage);
  app.post("/api/admin/performance/indexes/update", handleUpdateIndexStats);

  // Connection Pool
  app.get("/api/admin/performance/connection-pool", handleGetConnectionPoolMetrics);
  app.post("/api/internal/performance/connection-pool", handleRecordConnectionPoolMetrics);

  // Job Queues
  app.get("/api/admin/performance/job-queues", handleGetJobQueues);
  app.post("/api/admin/performance/job-queues", handleCreateJobQueue);
  app.get("/api/admin/performance/job-definitions", handleGetJobDefinitions);
  app.post("/api/admin/performance/job-definitions", handleCreateJobDefinition);
  app.post("/api/performance/jobs/enqueue", handleEnqueueJob);
  app.get("/api/admin/performance/job-executions", handleGetJobExecutions);
  app.get("/api/admin/performance/workers", handleGetWorkers);

  // Performance Budgets
  app.get("/api/admin/performance/budgets", handleGetPerformanceBudgets);
  app.post("/api/admin/performance/budgets", handleCreatePerformanceBudget);
  app.get("/api/admin/performance/budgets/violations", handleGetBudgetViolations);

  // Capacity Planning
  app.get("/api/admin/performance/capacity", handleGetCapacityMetrics);
  app.post("/api/internal/performance/capacity", handleRecordCapacityMetric);

  // Edge Scripts
  app.get("/api/admin/performance/edge-scripts", handleGetEdgeScripts);
  app.post("/api/admin/performance/edge-scripts", handleCreateEdgeScript);

  // Asset Optimization
  app.get("/api/admin/performance/assets", handleGetAssetOptimizationJobs);
  app.post("/api/performance/assets", handleCreateAssetOptimizationJob);
}
