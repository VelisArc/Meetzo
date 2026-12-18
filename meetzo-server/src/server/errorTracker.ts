import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, clientIp, corsHeaders, type AppContext, type AppVariables } from "./env.js";
import { requirePermission } from "./api.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

export interface CaptureErrorInput {
  level?: "error" | "fatal" | "warn";
  source?: "server" | "web" | "android" | "worker";
  error?: unknown;
  errorName?: string;
  errorCode?: string | null;
  message?: string;
  stack?: string | null;
  rootCause?: string | null;
  httpMethod?: string | null;
  httpPath?: string | null;
  httpStatus?: number | null;
  uid?: string | null;
  platform?: string | null;
  appVersion?: string | null;
  deviceInfo?: string | null;
  context?: Record<string, unknown> | null;
}

function normalizeForFingerprint(message: string): string {
  return message
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":uuid")
    .replace(/\b\d{4,}\b/g, ":num")
    .trim()
    .slice(0, 180);
}

function topAppFrame(stack: string | null | undefined): string | null {
  if (!stack) return null;
  const lines = stack.split("\n").map((l) => l.trim());
  const appLine = lines.find((l) => l.startsWith("at ") && !l.includes("node_modules") && !l.includes("node:internal"));
  return (appLine || lines[1] || "").slice(0, 220) || null;
}

export function inferRootCause(opts: {
  message: string;
  errorName: string;
  errorCode?: string | null;
  stack?: string | null;
  httpStatus?: number | null;
  httpPath?: string | null;
}): string {
  const msg = opts.message || "";
  const code = (opts.errorCode || "").toUpperCase();
  const frame = topAppFrame(opts.stack);
  const loc = frame ? ` (${frame})` : "";

  if (/SQLITE_ERROR|no such table/i.test(msg)) {
    return `Database schema table missing or migration not yet applied.${loc}`;
  }
  if (/no such column/i.test(msg)) {
    return `Database column mismatch between query and latest schema.${loc}`;
  }
  if (/SQLITE_CONSTRAINT|UNIQUE constraint|FOREIGN KEY constraint|NOT NULL constraint/i.test(msg)) {
    return `Database integrity constraint violation (${msg.slice(0, 140)}).${loc}`;
  }
  if (/SQLITE_BUSY|database is locked/i.test(msg)) {
    return `SQLite write contention/lock timeout under concurrent load.${loc}`;
  }
  if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|fetch failed|AbortError/i.test(msg) || code === "ECONNREFUSED") {
    return `Upstream network or service dependency unreachable/timed out (${code || opts.errorName}).${loc}`;
  }
  if (opts.httpStatus === 400 || opts.httpStatus === 422) {
    return `Validation or malformed request parameters on ${opts.httpPath || "endpoint"}: ${msg.slice(0, 140)}${loc}`;
  }
  if (/JWT|token|signature|Unauthorized/i.test(msg) || opts.httpStatus === 401) {
    return `Unauthenticated or expired session/JWT token calling ${opts.httpPath || "protected endpoint"}.${loc}`;
  }
  if (opts.httpStatus === 403) {
    return `Access denied (insufficient permission, suspended/pending-deletion account, or tier/feature gate) on ${opts.httpPath || "endpoint"}.${loc}`;
  }
  if (opts.httpStatus === 404) {
    return `Missing endpoint route or requested record not found on ${opts.httpPath || "endpoint"}.${loc}`;
  }
  if (opts.httpStatus === 409) {
    return `Conflict with existing state/duplicate entry on ${opts.httpPath || "endpoint"}: ${msg.slice(0, 120)}${loc}`;
  }
  if (opts.httpStatus === 413) {
    return `Uploaded file or request payload exceeded server size limit on ${opts.httpPath || "endpoint"}.${loc}`;
  }
  if (opts.httpStatus === 429) {
    return `Rate limit or daily/quota limit reached on ${opts.httpPath || "endpoint"}.${loc}`;
  }
  if (/RAZORPAY|FIREBASE|RESEND|INTERNAL_SECRET|JWT_SECRET/i.test(msg)) {
    return `Required external provider credential or environment configuration error.${loc}`;
  }
  if (opts.errorName === "SyntaxError" && /JSON/i.test(msg)) {
    return `Malformed JSON payload received or returned.${loc}`;
  }
  if (opts.errorName === "TypeError" || opts.errorName === "ReferenceError") {
    return `Runtime code exception (${opts.errorName}: ${msg.slice(0, 140)}).${loc}`;
  }
  if (opts.httpStatus && opts.httpStatus >= 500) {
    return `Unhandled server 5xx failure on ${opts.httpPath || "endpoint"}: ${msg.slice(0, 160)}${loc}`;
  }
  return `${opts.errorName}: ${msg.slice(0, 180)}${loc}`;
}

export async function recordCapturedError(input: CaptureErrorInput): Promise<string | null> {
  try {
    const db = getDB();
    const errObj = input.error instanceof Error ? input.error : null;
    const rawMsg = (
      input.message
      || errObj?.message
      || (typeof input.error === "string" ? input.error : "")
      || "Unknown error"
    ).trim().slice(0, 1500);
    const errorName = (
      input.errorName
      || errObj?.name
      || (input.httpStatus && input.httpStatus >= 500 ? `HTTP_${input.httpStatus}` : "ApplicationError")
    ).trim().slice(0, 120);
    const rawErrCode = errObj ? (errObj as { code?: unknown }).code : undefined;
    const errorCode = (
      input.errorCode
      || (typeof rawErrCode === "string" ? rawErrCode : null)
    )?.slice(0, 80) || null;
    const stack = (input.stack ?? errObj?.stack ?? null)?.slice(0, 6000) || null;
    const source = input.source || "server";
    const level = input.level || (input.httpStatus && input.httpStatus >= 500 ? "error" : "error");
    const httpMethod = input.httpMethod ? input.httpMethod.toUpperCase().slice(0, 16) : null;
    const httpPath = input.httpPath ? input.httpPath.slice(0, 180) : null;
    const httpStatus = typeof input.httpStatus === "number" && Number.isFinite(input.httpStatus) ? Math.trunc(input.httpStatus) : null;

    const rootCause = (
      input.rootCause
      || inferRootCause({ message: rawMsg, errorName, errorCode, stack, httpStatus, httpPath })
    ).slice(0, 600);

    const fingerprint = crypto
      .createHash("sha256")
      .update(`${source}|${errorName}|${httpPath || ""}|${normalizeForFingerprint(rawMsg)}`)
      .digest("hex")
      .slice(0, 32);

    const stamp = nowIso();
    const id = crypto.randomUUID();
    const contextJson = input.context ? JSON.stringify(input.context).slice(0, 4000) : null;

    await db.prepare(`
      INSERT INTO error_events (
        id, fingerprint, level, source, error_name, error_code, message, stack, root_cause,
        http_method, http_path, http_status, uid, platform, app_version, device_info, context_json,
        occurrences, status, first_seen_at, last_seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'open', ?, ?)
      ON CONFLICT(fingerprint) DO UPDATE SET
        occurrences = occurrences + 1,
        level = CASE WHEN excluded.level = 'fatal' THEN 'fatal' ELSE level END,
        message = excluded.message,
        stack = COALESCE(excluded.stack, error_events.stack),
        root_cause = excluded.root_cause,
        http_status = COALESCE(excluded.http_status, error_events.http_status),
        uid = COALESCE(excluded.uid, error_events.uid),
        platform = COALESCE(excluded.platform, error_events.platform),
        app_version = COALESCE(excluded.app_version, error_events.app_version),
        device_info = COALESCE(excluded.device_info, error_events.device_info),
        context_json = COALESCE(excluded.context_json, error_events.context_json),
        status = CASE WHEN error_events.status = 'resolved' THEN 'open' ELSE error_events.status END,
        last_seen_at = excluded.last_seen_at
    `).bind(
      id, fingerprint, level, source, errorName, errorCode, rawMsg, stack, rootCause,
      httpMethod, httpPath, httpStatus,
      input.uid || null,
      input.platform?.slice(0, 40) || null,
      input.appVersion?.slice(0, 40) || null,
      input.deviceInfo?.slice(0, 180) || null,
      contextJson,
      stamp, stamp,
    ).run();

    return fingerprint;
  } catch {
    return null;
  }
}

export async function handleReportClientError(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const db = getDB();
  const ip = clientIp(c);
  const limited = await checkRateLimit(db, `client-error:${ip}`, 30, 60_000, true);
  if (!limited.allowed) {
    return c.json({ error: "Rate limit exceeded" }, 429, corsHeaders(origin));
  }

  const body = (await c.req.json().catch(() => ({}))) as {
    source?: unknown;
    level?: unknown;
    errorName?: unknown;
    errorCode?: unknown;
    message?: unknown;
    stack?: unknown;
    httpMethod?: unknown;
    httpPath?: unknown;
    httpStatus?: unknown;
    screen?: unknown;
    context?: unknown;
  };
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return c.json({ error: "Error message required" }, 400, corsHeaders(origin));
  }

  const auth = c.get("user");
  const rawSource = typeof body.source === "string" ? body.source.trim().toLowerCase() : "web";
  const source: "web" | "android" = rawSource === "android" ? "android" : "web";
  const rawLevel = typeof body.level === "string" ? body.level.trim().toLowerCase() : "error";
  const level: "error" | "fatal" | "warn" = rawLevel === "fatal" ? "fatal" : rawLevel === "warn" ? "warn" : "error";

  const fp = await recordCapturedError({
    level,
    source,
    errorName: typeof body.errorName === "string" ? body.errorName : "ClientError",
    errorCode: typeof body.errorCode === "string" ? body.errorCode : null,
    message,
    stack: typeof body.stack === "string" ? body.stack : null,
    httpMethod: typeof body.httpMethod === "string" ? body.httpMethod : null,
    httpPath: typeof body.httpPath === "string" ? body.httpPath : (typeof body.screen === "string" ? body.screen : null),
    httpStatus: typeof body.httpStatus === "number" ? body.httpStatus : null,
    uid: auth?.uid || null,
    platform: c.req.header("x-meetzo-platform") || source,
    appVersion: c.req.header("x-app-version") || null,
    deviceInfo: c.req.header("x-device-info") || c.req.header("user-agent")?.slice(0, 180) || null,
    context: body.context && typeof body.context === "object" && !Array.isArray(body.context)
      ? (body.context as Record<string, unknown>)
      : null,
  });

  return c.json({ ok: true, fingerprint: fp }, 200, corsHeaders(origin));
}

export async function handleAdminGetErrors(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const perm = await requirePermission(c, "observability.view");
  if (perm instanceof Response) return perm;

  const db = getDB();
  const url = new URL(c.req.url);
  const status = (url.searchParams.get("status") || "all").trim();
  const source = (url.searchParams.get("source") || "all").trim();
  const level = (url.searchParams.get("level") || "all").trim();
  const q = (url.searchParams.get("q") || "").trim();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  const days = url.searchParams.get("days") === "30" ? 30 : 7;
  const daysMod = `-${days} day`;

  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && status !== "all") { clauses.push("e.status = ?"); params.push(status); }
  if (source && source !== "all") { clauses.push("e.source = ?"); params.push(source); }
  if (level && level !== "all") { clauses.push("e.level = ?"); params.push(level); }
  if (q) {
    clauses.push("(e.message LIKE ? OR e.root_cause LIKE ? OR e.error_name LIKE ? OR e.http_path LIKE ? OR e.uid = ?)");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, q);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const trafficClauses: string[] = ["status >= 400", "datetime(created_at) >= datetime('now', ?)"];
  const trafficParams: unknown[] = [daysMod];
  if (q) {
    trafficClauses.push("(path LIKE ? OR method LIKE ? OR CAST(status AS TEXT) = ?)");
    trafficParams.push(`%${q}%`, `%${q.toUpperCase()}%`, q);
  }
  const trafficWhere = `WHERE ${trafficClauses.join(" AND ")}`;

  const [rowsRes, summaryRes, bySourceRes, topPathsRes, trafficSumRes, trafficByStatusRes, trafficRowsRes] = await Promise.all([
    db.prepare(`
      SELECT e.*, p.full_name AS user_name, p.email AS user_email
      FROM error_events e
      LEFT JOIN profiles p ON p.uid = e.uid
      ${where}
      ORDER BY CASE WHEN e.status = 'open' THEN 0 WHEN e.status = 'investigating' THEN 1 ELSE 2 END,
               datetime(e.last_seen_at) DESC
      LIMIT ?
    `).bind(...params, limit).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT
        COUNT(*) AS totalIssues,
        COALESCE(SUM(CASE WHEN status IN ('open', 'investigating') THEN 1 ELSE 0 END), 0) AS openIssues,
        COALESCE(SUM(CASE WHEN status IN ('open', 'investigating') AND (level = 'fatal' OR http_status >= 500) THEN 1 ELSE 0 END), 0) AS criticalOpen,
        COALESCE(SUM(occurrences), 0) AS totalOccurrences,
        COUNT(DISTINCT CASE WHEN uid IS NOT NULL AND uid != '' AND substr(uid, 1, 7) != 'erased:' THEN uid END) AS affectedUsers
      FROM error_events
    `).first<Record<string, unknown>>(),
    db.prepare(`
      SELECT source, COUNT(*) AS issues, COALESCE(SUM(occurrences), 0) AS occurrences
      FROM error_events
      GROUP BY source
      ORDER BY occurrences DESC
    `).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT http_path AS path, COUNT(*) AS issues, COALESCE(SUM(occurrences), 0) AS occurrences
      FROM error_events
      WHERE http_path IS NOT NULL AND http_path != ''
      GROUP BY http_path
      ORDER BY occurrences DESC
      LIMIT 10
    `).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT
        COUNT(*) AS totalErrors,
        COALESCE(SUM(CASE WHEN status >= 400 AND status < 500 THEN 1 ELSE 0 END), 0) AS errors4xx,
        COALESCE(SUM(CASE WHEN status >= 500 THEN 1 ELSE 0 END), 0) AS errors5xx
      FROM traffic_log
      WHERE status >= 400 AND datetime(created_at) >= datetime('now', ?)
    `).bind(daysMod).first<Record<string, unknown>>().catch(() => null),
    db.prepare(`
      SELECT status, COUNT(*) AS hits
      FROM traffic_log
      WHERE status >= 400 AND datetime(created_at) >= datetime('now', ?)
      GROUP BY status
      ORDER BY hits DESC
      LIMIT 20
    `).bind(daysMod).all<Record<string, unknown>>().catch(() => ({ results: [] })),
    db.prepare(`
      SELECT
        method,
        path,
        status,
        COUNT(*) AS hits,
        ROUND(COALESCE(AVG(ms), 0), 1) AS avgMs,
        MAX(ms) AS maxMs,
        MIN(created_at) AS firstSeenAt,
        MAX(created_at) AS lastSeenAt
      FROM traffic_log
      ${trafficWhere}
      GROUP BY method, path, status
      ORDER BY hits DESC, datetime(MAX(created_at)) DESC
      LIMIT 200
    `).bind(...trafficParams).all<Record<string, unknown>>().catch(() => ({ results: [] })),
  ]);

  const trafficErrors = (trafficRowsRes.results || []).map((row) => {
    const httpStatus = Number(row.status) || 500;
    const httpMethod = String(row.method || "GET");
    const httpPath = String(row.path || "/");
    return {
      method: httpMethod,
      path: httpPath,
      status: httpStatus,
      hits: Number(row.hits || 0),
      avgMs: Number(row.avgMs || 0),
      maxMs: Number(row.maxMs || 0),
      firstSeenAt: String(row.firstSeenAt || ""),
      lastSeenAt: String(row.lastSeenAt || ""),
      rootCause: inferRootCause({
        message: `HTTP ${httpStatus} returned by ${httpMethod} ${httpPath}`,
        errorName: `HTTP_${httpStatus}`,
        httpStatus,
        httpPath,
      }),
    };
  });

  return c.json({
    errors: (rowsRes.results || []).map((row) => ({
      ...row,
      context: (() => {
        try { return row.context_json ? JSON.parse(String(row.context_json)) : null; } catch { return null; }
      })(),
    })),
    summary: {
      totalIssues: Number(summaryRes?.totalIssues || 0),
      openIssues: Number(summaryRes?.openIssues || 0),
      criticalOpen: Number(summaryRes?.criticalOpen || 0),
      totalOccurrences: Number(summaryRes?.totalOccurrences || 0),
      affectedUsers: Number(summaryRes?.affectedUsers || 0),
    },
    bySource: bySourceRes.results || [],
    topPaths: topPathsRes.results || [],
    trafficSummary: {
      days,
      totalErrors: Number(trafficSumRes?.totalErrors || 0),
      errors4xx: Number(trafficSumRes?.errors4xx || 0),
      errors5xx: Number(trafficSumRes?.errors5xx || 0),
      uniqueEndpoints: trafficErrors.length,
    },
    trafficByStatus: (trafficByStatusRes.results || []).map((r) => ({
      status: Number(r.status || 0),
      hits: Number(r.hits || 0),
    })),
    trafficErrors,
  }, 200, corsHeaders(origin));
}

export async function handleAdminUpdateError(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const perm = await requirePermission(c, "observability.manage");
  if (perm instanceof Response) return perm;

  const id = c.req.param("id");
  const body = (await c.req.json().catch(() => ({}))) as { status?: string; resolutionNote?: string };
  const status = (body.status || "").trim();
  if (!id || !["open", "investigating", "resolved", "ignored"].includes(status)) {
    return c.json({ error: "Invalid error status" }, 400, corsHeaders(origin));
  }

  const stamp = nowIso();
  const isClosed = status === "resolved" || status === "ignored";
  await getDB().prepare(`
    UPDATE error_events
    SET status = ?,
        resolution_note = COALESCE(?, resolution_note),
        resolved_by = ?,
        resolved_at = ?
    WHERE id = ?
  `).bind(
    status,
    typeof body.resolutionNote === "string" ? body.resolutionNote.trim().slice(0, 1000) : null,
    isClosed ? perm.uid : null,
    isClosed ? stamp : null,
    id,
  ).run();

  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export function registerErrorTrackerRoutes(app: any): void {
  app.post("/api/errors/report", handleReportClientError);
  app.get("/api/observability/errors", handleAdminGetErrors);
  app.patch("/api/observability/errors/:id", handleAdminUpdateError);
}
