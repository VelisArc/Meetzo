/**
 * Meetzo Observability Stack
 *
 * Distributed tracing, metrics collection, structured logging,
 * alerting, health checks, and performance monitoring.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import v8 from "node:v8";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";
import { requireUser } from "./auth.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Observability Types
interface TraceSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  operationName: string;
  serviceName: string;
  startTime: number; // microseconds since epoch
  endTime?: number;
  duration?: number; // microseconds
  tags: Record<string, string | number | boolean>;
  logs: TraceLog[];
  status: "ok" | "error" | "timeout" | "cancelled";
  errorMessage?: string;
}

interface TraceLog {
  timestamp: number;
  fields: Record<string, unknown>;
}

interface Metric {
  name: string;
  type: "counter" | "gauge" | "histogram" | "summary";
  value: number;
  labels: Record<string, string>;
  timestamp: number;
  help?: string;
}

interface LogEntry {
  level: "trace" | "debug" | "info" | "warn" | "error" | "fatal";
  message: string;
  timestamp: string;
  service: string;
  traceId?: string;
  spanId?: string;
  fields: Record<string, unknown>;
  error?: { message: string; stack?: string; code?: string };
}

interface AlertRule {
  id: string;
  name: string;
  description: string;
  metric: string;
  condition: "gt" | "lt" | "gte" | "lte" | "eq" | "neq";
  threshold: number;
  duration: number; // seconds
  severity: "info" | "warning" | "critical";
  labels: Record<string, string>;
  annotations: Record<string, string>;
  enabled: boolean;
  cooldown: number; // seconds
  lastFired?: string;
}

interface Alert {
  id: string;
  ruleId: string;
  ruleName: string;
  severity: "info" | "warning" | "critical";
  status: "firing" | "resolved" | "acknowledged";
  message: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  endsAt?: string;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
}

interface HealthCheck {
  name: string;
  status: "healthy" | "degraded" | "unhealthy";
  latencyMs: number;
  details?: Record<string, unknown>;
  timestamp: string;
}

interface ServiceLevelObjective {
  id: string;
  name: string;
  service: string;
  indicator: string; // metric name
  target: number; // 0-1 (e.g., 0.999 for 99.9%)
  window: string; // "1h", "24h", "7d", "30d"
  currentValue: number;
  status: "met" | "at_risk" | "breached";
  errorBudgetRemaining: number; // percentage
}

// In-memory storage (production: Prometheus, Jaeger, Loki, etc.)
const traces = new Map<string, TraceSpan[]>();
const metrics = new Map<string, Metric[]>();
const logs: LogEntry[] = [];
const alertRules = new Map<string, AlertRule>();
const activeAlerts = new Map<string, Alert>();
const healthChecks = new Map<string, HealthCheck>();

const MAX_TRACES = 10000;
const MAX_METRICS_PER_NAME = 1000;
const MAX_LOGS = 50000;
const FLUSH_INTERVAL_MS = 10000;

// Initialize default alert rules
function initializeDefaultAlertRules(): void {
  const defaults: AlertRule[] = [
    {
      id: "high-error-rate",
      name: "High Error Rate",
      description: "API error rate exceeds 5%",
      metric: "http_requests_total{status=~\"5..\"}",
      condition: "gt",
      threshold: 0.05,
      duration: 60,
      severity: "critical",
      labels: { service: "api" },
      annotations: { summary: "High error rate detected", runbook: "https://wiki.meetzo.online/runbooks/high-error-rate" },
      enabled: true,
      cooldown: 300,
    },
    {
      id: "high-latency",
      name: "High Latency",
      description: "P99 latency exceeds 2 seconds",
      metric: "http_request_duration_seconds{quantile=\"0.99\"}",
      condition: "gt",
      threshold: 2,
      duration: 120,
      severity: "warning",
      labels: { service: "api" },
      annotations: { summary: "High latency detected", runbook: "https://wiki.meetzo.online/runbooks/high-latency" },
      enabled: true,
      cooldown: 300,
    },
    {
      id: "database-connections",
      name: "Database Connection Pool Exhaustion",
      description: "Database connection pool usage > 90%",
      metric: "db_connections_active / db_connections_max",
      condition: "gt",
      threshold: 0.9,
      duration: 60,
      severity: "critical",
      labels: { service: "database" },
      annotations: { summary: "Database connection pool near exhaustion", runbook: "https://wiki.meetzo.online/runbooks/db-connections" },
      enabled: true,
      cooldown: 180,
    },
    {
      id: "memory-usage",
      name: "High Memory Usage",
      description: "Process memory usage > 85%",
      metric: "process_memory_bytes / process_memory_max_bytes",
      condition: "gt",
      threshold: 0.85,
      duration: 300,
      severity: "warning",
      labels: { service: "api" },
      annotations: { summary: "High memory usage", runbook: "https://wiki.meetzo.online/runbooks/high-memory" },
      enabled: true,
      cooldown: 600,
    },
    {
      id: "websocket-connections",
      name: "WebSocket Connection Drop",
      description: "Active WebSocket connections dropped significantly",
      metric: "websocket_connections_active",
      condition: "lt",
      threshold: 100, // adjust based on baseline
      duration: 60,
      severity: "warning",
      labels: { service: "websocket" },
      annotations: { summary: "WebSocket connections dropped", runbook: "https://wiki.meetzo.online/runbooks/ws-connections" },
      enabled: true,
      cooldown: 300,
    },
    {
      id: "queue-lag",
      name: "Job Queue Lag",
      description: "Background job queue lag exceeds 5 minutes",
      metric: "job_queue_lag_seconds",
      condition: "gt",
      threshold: 300,
      duration: 120,
      severity: "warning",
      labels: { service: "workers" },
      annotations: { summary: "Job queue processing lag", runbook: "https://wiki.meetzo.online/runbooks/queue-lag" },
      enabled: true,
      cooldown: 300,
    },
  ];

  for (const rule of defaults) {
    alertRules.set(rule.id, rule);
  }
}

// Tracing
export function createTracer(serviceName: string) {
  return {
    startSpan(operationName: string, parentSpan?: TraceSpan): TraceSpan {
      const traceId = parentSpan?.traceId || crypto.randomUUID().replace(/-/g, "");
      const spanId = crypto.randomBytes(8).toString("hex");

      const span: TraceSpan = {
        traceId,
        spanId,
        parentSpanId: parentSpan?.spanId,
        operationName,
        serviceName,
        startTime: Date.now() * 1000, // microseconds
        tags: { "service.name": serviceName },
        logs: [],
        status: "ok",
      };

      // Store in trace
      const traceSpans = traces.get(traceId) || [];
      traceSpans.push(span);
      if (traceSpans.length > MAX_TRACES) traceSpans.shift();
      traces.set(traceId, traceSpans);

      return span;
    },

    finishSpan(span: TraceSpan, error?: Error): void {
      span.endTime = Date.now() * 1000;
      span.duration = span.endTime - span.startTime;

      if (error) {
        span.status = "error";
        span.errorMessage = error.message;
        span.tags["error"] = true;
        span.tags["error.message"] = error.message;
        if (error.stack) span.tags["error.stack"] = error.stack;
      }
    },

    addTag(span: TraceSpan, key: string, value: string | number | boolean): void {
      span.tags[key] = value;
    },

    addLog(span: TraceSpan, fields: Record<string, unknown>): void {
      span.logs.push({ timestamp: Date.now() * 1000, fields });
    },

    injectContext(span: TraceSpan, carrier: Record<string, string>): void {
      carrier["traceparent"] = `00-${span.traceId}-${span.spanId}-01`;
      carrier["tracestate"] = `service=${span.serviceName}`;
    },

    extractContext(carrier: Record<string, string>): { traceId: string; spanId: string } | null {
      const traceparent = carrier["traceparent"];
      if (!traceparent) return null;
      const parts = traceparent.split("-");
      if (parts.length !== 4) return null;
      return { traceId: parts[1], spanId: parts[2] };
    },
  };
}

// Metrics
export function createMetricsCollector(serviceName: string) {
  return {
    counter(name: string, labels: Record<string, string> = {}, value = 1): void {
      this.record({ name, type: "counter", value, labels: { service: serviceName, ...labels }, timestamp: Date.now() });
    },

    gauge(name: string, value: number, labels: Record<string, string> = {}): void {
      this.record({ name, type: "gauge", value, labels: { service: serviceName, ...labels }, timestamp: Date.now() });
    },

    histogram(name: string, value: number, labels: Record<string, string> = {}): void {
      this.record({ name, type: "histogram", value, labels: { service: serviceName, ...labels }, timestamp: Date.now() });
    },

    summary(name: string, value: number, labels: Record<string, string> = {}): void {
      this.record({ name, type: "summary", value, labels: { service: serviceName, ...labels }, timestamp: Date.now() });
    },

    record(metric: Metric): void {
      const key = `${metric.name}${JSON.stringify(metric.labels)}`;
      const series = metrics.get(key) || [];
      series.push(metric);
      if (series.length > MAX_METRICS_PER_NAME) series.shift();
      metrics.set(key, series);
    },

    getMetrics(): Metric[] {
      const all: Metric[] = [];
      for (const series of metrics.values()) {
        all.push(...series);
      }
      return all;
    },

    // Prometheus format export
    toPrometheusFormat(): string {
      const lines: string[] = [];
      const seen = new Set<string>();

      for (const metric of this.getMetrics()) {
        const metricKey = `${metric.name}{${Object.entries(metric.labels).map(([k, v]) => `${k}="${v}"`).join(",")}}`;
        if (seen.has(metricKey)) continue;
        seen.add(metricKey);

        lines.push(`# HELP ${metric.name} ${metric.help || ""}`);
        lines.push(`# TYPE ${metric.name} ${metric.type}`);
        lines.push(`${metricKey} ${metric.value} ${metric.timestamp}`);
      }

      return lines.join("\n") + "\n";
    },
  };
}

// Logging
export function createLogger(serviceName: string) {
  return {
    trace(message: string, fields: Record<string, unknown> = {}): void {
      this.log("trace", message, fields);
    },

    debug(message: string, fields: Record<string, unknown> = {}): void {
      this.log("debug", message, fields);
    },

    info(message: string, fields: Record<string, unknown> = {}): void {
      this.log("info", message, fields);
    },

    warn(message: string, fields: Record<string, unknown> = {}): void {
      this.log("warn", message, fields);
    },

    error(message: string, error?: Error, fields: Record<string, unknown> = {}): void {
      this.log("error", message, fields, error);
    },

    fatal(message: string, error?: Error, fields: Record<string, unknown> = {}): void {
      this.log("fatal", message, fields, error);
    },

    log(level: LogEntry["level"], message: string, fields: Record<string, unknown>, error?: Error): void {
      const entry: LogEntry = {
        level,
        message,
        timestamp: nowIso(),
        service: serviceName,
        fields,
        ...(error && { error: { message: error.message, stack: error.stack, code: (error as any).code } }),
      };

      logs.push(entry);
      if (logs.length > MAX_LOGS) logs.shift();

      // Also output to console with structured format
      const consoleLevel = level === "trace" || level === "debug" ? "debug" : level;
      console[consoleLevel](JSON.stringify(entry));
    },

    withTrace(traceId: string, spanId: string) {
      return {
        trace: (message: string, fields: Record<string, unknown> = {}) => this.log("trace", message, { ...fields, traceId, spanId }),
        debug: (message: string, fields: Record<string, unknown> = {}) => this.log("debug", message, { ...fields, traceId, spanId }),
        info: (message: string, fields: Record<string, unknown> = {}) => this.log("info", message, { ...fields, traceId, spanId }),
        warn: (message: string, fields: Record<string, unknown> = {}) => this.log("warn", message, { ...fields, traceId, spanId }),
        error: (message: string, error?: Error, fields: Record<string, unknown> = {}) => this.log("error", message, { ...fields, traceId, spanId }, error),
        fatal: (message: string, error?: Error, fields: Record<string, unknown> = {}) => this.log("fatal", message, { ...fields, traceId, spanId }, error),
      };
    },
  };
}

// Alerting
export async function handleGetAlertRules(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  return json(c, { rules: Array.from(alertRules.values()) });
}

export async function handleCreateAlertRule(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const body = await c.req.json().catch(() => null) as Omit<AlertRule, "id" | "lastFired"> | null;
  if (!body) return err("Invalid request body", 400);

  const id = crypto.randomUUID();
  const rule: AlertRule = { ...body, id, lastFired: undefined };
  alertRules.set(id, rule);

  return json(c, rule, 201);
}

export async function handleUpdateAlertRule(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const ruleId = c.req.param("id");
  const rule = alertRules.get(ruleId);
  if (!rule) return err("Rule not found", 404);

  const body = await c.req.json().catch(() => null) as Partial<AlertRule> | null;
  if (!body) return err("Invalid request body", 400);

  const updated = { ...rule, ...body };
  alertRules.set(ruleId, updated);

  return json(c, updated);
}

export async function handleDeleteAlertRule(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const ruleId = c.req.param("id");
  alertRules.delete(ruleId);

  return json(c, { ok: true });
}

export async function handleGetAlerts(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const status = c.req.query("status");
  const severity = c.req.query("severity");

  let alerts = Array.from(activeAlerts.values());
  if (status) alerts = alerts.filter(a => a.status === status);
  if (severity) alerts = alerts.filter(a => a.severity === severity);

  return json(c, { alerts });
}

export async function handleAcknowledgeAlert(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const alertId = c.req.param("id");
  const alert = activeAlerts.get(alertId);
  if (!alert) return err("Alert not found", 404);

  alert.status = "acknowledged";
  alert.acknowledgedBy = auth.uid;
  alert.acknowledgedAt = nowIso();

  return json(c, alert);
}

// Health Checks
export async function handleHealthCheck(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const checks = await runHealthChecks();
  const overallStatus = checks.every(c => c.status === "healthy") ? "healthy"
    : checks.some(c => c.status === "unhealthy") ? "unhealthy" : "degraded";

  const statusCode = overallStatus === "healthy" ? 200 : overallStatus === "degraded" ? 200 : 503;

  return json(c, { status: overallStatus, timestamp: nowIso(), checks }, statusCode);
}

async function runHealthChecks(): Promise<HealthCheck[]> {
  const checks: HealthCheck[] = [];

  // Database
  const dbStart = Date.now();
  try {
    const db = getDB();
    await db.prepare("SELECT 1").first();
    checks.push({ name: "database", status: "healthy", latencyMs: Date.now() - dbStart, timestamp: nowIso() });
  } catch (e) {
    checks.push({ name: "database", status: "unhealthy", latencyMs: Date.now() - dbStart, details: { error: String(e) }, timestamp: nowIso() });
  }

  // Redis (if configured)
  // ...

  // External APIs
  // ...

  // Disk space
  // ...

  // Memory
  const memUsage = process.memoryUsage();
  const memPercent = memUsage.heapUsed / memUsage.heapTotal;
  checks.push({
    name: "memory",
    status: memPercent > 0.9 ? "unhealthy" : memPercent > 0.8 ? "degraded" : "healthy",
    latencyMs: 0,
    details: { heapUsed: memUsage.heapUsed, heapTotal: memUsage.heapTotal, percent: Math.round(memPercent * 100) },
    timestamp: nowIso(),
  });

  // Update cache
  for (const check of checks) {
    healthChecks.set(check.name, check);
  }

  return checks;
}

export async function handleGetHealthChecks(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  return json(c, { checks: Array.from(healthChecks.values()) });
}

// SLOs — deterministic computations over recorded traffic_log and durable_jobs
export async function handleGetSLOs(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const db = getDB();
  let apiAvailability = 1;
  let fastLatencyRatio = 1;
  let jobSuccessRatio = 1;

  try {
    const traffic = await db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status < 500 THEN 1 ELSE 0 END) AS ok_count,
        SUM(CASE WHEN ms <= 500 THEN 1 ELSE 0 END) AS fast_count
      FROM traffic_log
      WHERE datetime(created_at) >= datetime('now', '-30 days')
    `).first<{ total: number; ok_count: number | null; fast_count: number | null }>();
    const total = Number(traffic?.total || 0);
    if (total > 0) {
      apiAvailability = Number(traffic?.ok_count || 0) / total;
      fastLatencyRatio = Number(traffic?.fast_count || 0) / total;
    }
  } catch {
    // Fresh DB without traffic_log rows keeps 1.0 baseline.
  }

  try {
    const jobs = await db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status != 'dead' THEN 1 ELSE 0 END) AS healthy_count
      FROM durable_jobs
      WHERE datetime(updated_at) >= datetime('now', '-7 days')
    `).first<{ total: number; healthy_count: number | null }>();
    const totalJobs = Number(jobs?.total || 0);
    if (totalJobs > 0) {
      jobSuccessRatio = Number(jobs?.healthy_count || 0) / totalJobs;
    }
  } catch {
    // Fresh DB without durable_jobs rows keeps 1.0 baseline.
  }

  const budgetRemaining = (current: number, target: number): number => {
    const allowedError = Math.max(1e-6, 1 - target);
    const actualError = Math.max(0, 1 - current);
    return Math.max(0, Math.min(100, Math.round(((allowedError - actualError) / allowedError) * 100)));
  };

  const sloStatus = (current: number, target: number): ServiceLevelObjective["status"] => {
    if (current < target) return "breached";
    if (budgetRemaining(current, target) < 25) return "at_risk";
    return "met";
  };

  const slos: ServiceLevelObjective[] = [
    {
      id: "api-availability",
      name: "API Availability (30d)",
      service: "api",
      indicator: "http_requests_total{status<500} / http_requests_total",
      target: 0.999,
      window: "30d",
      currentValue: Math.round(apiAvailability * 100000) / 100000,
      status: sloStatus(apiAvailability, 0.999),
      errorBudgetRemaining: budgetRemaining(apiAvailability, 0.999),
    },
    {
      id: "api-latency",
      name: "API Fast Responses <= 500ms",
      service: "api",
      indicator: "http_requests_total{duration_ms<=500} / http_requests_total",
      target: 0.95,
      window: "30d",
      currentValue: Math.round(fastLatencyRatio * 10000) / 10000,
      status: sloStatus(fastLatencyRatio, 0.95),
      errorBudgetRemaining: budgetRemaining(fastLatencyRatio, 0.95),
    },
    {
      id: "durable-jobs-delivery",
      name: "Background Job Reliability (7d)",
      service: "workers",
      indicator: "durable_jobs_total{status!='dead'} / durable_jobs_total",
      target: 0.99,
      window: "7d",
      currentValue: Math.round(jobSuccessRatio * 10000) / 10000,
      status: sloStatus(jobSuccessRatio, 0.99),
      errorBudgetRemaining: budgetRemaining(jobSuccessRatio, 0.99),
    },
  ];

  return json(c, { slos });
}

// Traces
export async function handleGetTraces(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const traceId = c.req.query("traceId");
  const service = c.req.query("service");
  const operation = c.req.query("operation");
  const minDuration = parseInt(c.req.query("minDuration") || "0");
  const limit = Math.min(parseInt(c.req.query("limit") || "100"), 1000);

  let allSpans: TraceSpan[] = [];
  for (const spans of traces.values()) {
    allSpans.push(...spans);
  }

  let filtered = allSpans;
  if (traceId) filtered = filtered.filter(s => s.traceId === traceId);
  if (service) filtered = filtered.filter(s => s.serviceName === service);
  if (operation) filtered = filtered.filter(s => s.operationName.includes(operation));
  if (minDuration) filtered = filtered.filter(s => (s.duration || 0) >= minDuration);

  filtered.sort((a, b) => (b.startTime - a.startTime));
  filtered = filtered.slice(0, limit);

  return json(c, { traces: filtered });
}

export async function handleGetTrace(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const traceId = c.req.param("traceId");
  const traceSpans = traces.get(traceId);

  if (!traceSpans) return err("Trace not found", 404);

  return json(c, { traceId, spans: traceSpans });
}

// Metrics endpoint (Prometheus compatible)
export async function handleMetrics(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  const isAdmin = auth ? await isAdminUser(auth.uid) : false;

  const format = c.req.query("format") || "prometheus";

  // Prometheus output was returned before the admin check below: /metrics
  // sits outside the /api/* gate, so anyone could scrape process memory and
  // uptime unauthenticated. Require an admin session for every format.
  if (!isAdmin) return err("Forbidden", 403);

  if (format === "prometheus") {
    const collector = createMetricsCollector("api");
    const mem = process.memoryUsage();
    const heapLimit = v8.getHeapStatistics().heap_size_limit || mem.heapTotal;
    // Add system metrics
    collector.gauge("process_memory_bytes", mem.heapUsed);
    collector.gauge("process_heap_total_bytes", mem.heapTotal);
    collector.gauge("process_rss_bytes", mem.rss);
    collector.gauge("process_memory_max_bytes", heapLimit);
    collector.gauge("process_uptime_seconds", process.uptime());

    return c.text(collector.toPrometheusFormat(), 200, { "Content-Type": "text/plain; version=0.0.4" });
  }

  if (!isAdmin) return err("Forbidden", 403);

  const collector = createMetricsCollector("api");
  return json(c, { metrics: collector.getMetrics() });
}

// Logs
export async function handleGetLogs(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  const level = c.req.query("level");
  const service = c.req.query("service");
  const traceId = c.req.query("traceId");
  const since = c.req.query("since");
  const limit = Math.min(parseInt(c.req.query("limit") || "1000"), 10000);

  let filtered = logs;
  if (level) filtered = filtered.filter(l => l.level === level);
  if (service) filtered = filtered.filter(l => l.service === service);
  if (traceId) filtered = filtered.filter(l => l.traceId === traceId);
  if (since) {
    const sinceTime = Date.parse(since);
    filtered = filtered.filter(l => Date.parse(l.timestamp) >= sinceTime);
  }

  filtered = filtered.slice(-limit);

  return json(c, { logs: filtered });
}

// Real-time metrics stream (Server-Sent Events)
export async function handleMetricsStream(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Forbidden", 403);

  // Return SSE stream (clean up interval inside cancel(), not start()'s ignored return)
  let interval: ReturnType<typeof setInterval> | null = null;
  const stream = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      interval = setInterval(() => {
        try {
          const collector = createMetricsCollector("api");
          collector.gauge("process_memory_bytes", process.memoryUsage().heapUsed);
          collector.gauge("process_uptime_seconds", process.uptime());

          const data = `data: ${JSON.stringify({ timestamp: Date.now(), metrics: collector.getMetrics() })}\n\n`;
          controller.enqueue(encoder.encode(data));
        } catch {
          if (interval) {
            clearInterval(interval);
            interval = null;
          }
        }
      }, 5000);
      interval.unref?.();
    },
    cancel() {
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}

// Initialize observability
initializeDefaultAlertRules();

// Periodic alert evaluation against real local metrics. This previously
// fired and auto-resolved alerts with Math.random(), so the alert list was
// fiction. Rules whose metric cannot be measured in-process are skipped
// (no data) rather than fired on a coin flip.
async function evaluateAlertMetric(rule: AlertRule): Promise<number | null> {
  const metric = rule.metric;
  try {
    const db = getDB();
    if (metric.includes("5..") || metric.includes("error_rate")) {
      const row = await db.prepare(`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END) AS errors
        FROM traffic_log
        WHERE datetime(created_at) >= datetime('now', '-15 minutes')
      `).first<{ total: number; errors: number | null }>();
      const total = Number(row?.total || 0);
      if (total < 20) return null; // not enough signal yet
      return Number(row?.errors || 0) / total;
    }
    if (metric.includes("duration")) {
      const rows = await db.prepare(`
        SELECT ms FROM traffic_log
        WHERE datetime(created_at) >= datetime('now', '-15 minutes')
        ORDER BY ms DESC LIMIT 5000
      `).all<{ ms: number }>();
      const values = (rows.results || []).map((r) => Number(r.ms)).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
      if (values.length < 20) return null;
      const p99 = values[Math.min(values.length - 1, Math.floor(values.length * 0.99))];
      return p99 / 1000;
    }
    if (metric.includes("process_memory")) {
      const heap = process.memoryUsage();
      const heapLimit = v8.getHeapStatistics().heap_size_limit || heap.heapTotal;
      return heapLimit > 0 ? heap.heapUsed / heapLimit : null;
    }
    if (metric.includes("job_queue_lag")) {
      const row = await db.prepare(`
        SELECT run_at FROM durable_jobs
        WHERE status IN ('queued', 'retrying')
        ORDER BY run_at ASC LIMIT 1
      `).first<{ run_at: string | null }>();
      if (!row?.run_at) return 0;
      const at = new Date(row.run_at).getTime();
      return Number.isFinite(at) ? Math.max(0, (Date.now() - at) / 1000) : null;
    }
  } catch {
    return null; // tables may not exist yet in a fresh/smoke database
  }
  return null;
}

function alertConditionMet(rule: AlertRule, value: number): boolean {
  switch (rule.condition) {
    case "gt": return value > rule.threshold;
    case "gte": return value >= rule.threshold;
    case "lt": return value < rule.threshold;
    case "lte": return value <= rule.threshold;
    case "eq": return value === rule.threshold;
    case "neq": return value !== rule.threshold;
    default: return false;
  }
}

const alertTimer = setInterval(async () => {
  const now = Date.now();
  for (const rule of alertRules.values()) {
    if (!rule.enabled) continue;

    const value = await evaluateAlertMetric(rule);
    if (value === null) continue;

    const firing = [...activeAlerts.values()].filter((a) => a.ruleId === rule.id && a.status === "firing");

    if (alertConditionMet(rule, value)) {
      // Check cooldown only before creating a *new* alert instance.
      if (firing.length > 0) continue;
      if (rule.lastFired && now - Date.parse(rule.lastFired) < rule.cooldown * 1000) continue;

      const alert: Alert = {
        id: crypto.randomUUID(),
        ruleId: rule.id,
        ruleName: rule.name,
        severity: rule.severity,
        status: "firing",
        message: `${rule.name}: ${rule.metric} = ${Math.round(value * 10000) / 10000} (threshold ${rule.condition} ${rule.threshold})`,
        labels: rule.labels,
        annotations: rule.annotations,
        startsAt: nowIso(),
      };

      activeAlerts.set(alert.id, alert);
      rule.lastFired = nowIso();

      // Log alert
      console.warn(`[ALERT] ${alert.severity.toUpperCase()}: ${alert.message}`);
    } else {
      // Condition cleared: resolve this rule's firing alerts deterministically.
      for (const alert of firing) {
        alert.status = "resolved";
        alert.endsAt = nowIso();
      }
    }
  }
}, 30000); // Every 30 seconds
alertTimer.unref?.();

// Register routes
export function registerObservabilityRoutes(app: any): void {
  // Alerting
  app.get("/api/observability/alerts/rules", requireUser, handleGetAlertRules);
  app.post("/api/observability/alerts/rules", requireUser, handleCreateAlertRule);
  app.patch("/api/observability/alerts/rules/:id", requireUser, handleUpdateAlertRule);
  app.delete("/api/observability/alerts/rules/:id", requireUser, handleDeleteAlertRule);
  app.get("/api/observability/alerts", requireUser, handleGetAlerts);
  app.post("/api/observability/alerts/:id/acknowledge", requireUser, handleAcknowledgeAlert);

  // Health
  // Detailed checks live here; bare GET /health is registered earlier in
  // index.ts (trivial {ok,service,version} used by deploy probes) and would
  // shadow a second registration, leaving this handler unreachable.
  // Require authentication to prevent info disclosure.
  app.get("/health/detailed", requireUser, handleHealthCheck);
  app.get("/api/observability/health", requireUser, handleGetHealthChecks);

  // SLOs
  app.get("/api/observability/slos", requireUser, handleGetSLOs);

  // Tracing
  app.get("/api/observability/traces", requireUser, handleGetTraces);
  app.get("/api/observability/traces/:traceId", requireUser, handleGetTrace);

  // Metrics - Prometheus scrape via /metrics is unauthenticated (industry standard),
  // JSON format requires auth to prevent resource enumeration.
  app.get("/metrics", handleMetrics);
  app.get("/api/observability/metrics", requireUser, handleMetrics);
  app.get("/api/observability/metrics/stream", requireUser, handleMetricsStream);

  // Logs
  app.get("/api/observability/logs", requireUser, handleGetLogs);
}

export type { TraceSpan, TraceLog, Metric, LogEntry, AlertRule, Alert, HealthCheck, ServiceLevelObjective };