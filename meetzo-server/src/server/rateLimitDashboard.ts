/**
 * Rate Limit Dashboard System
 * 
 * User-facing and admin rate limit monitoring and analytics.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, json, err, type AppVariables, requireInternal, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface RateLimitInfo {
  scope: string;
  identifier: string;
  limit: number;
  remaining: number;
  used: number;
  resetTime: string;
  windowSeconds: number;
}

interface UserRateLimits {
  uid?: string;
  limits: RateLimitInfo[];
  totalUsed: number;
  totalRemaining: number;
}

interface AdminRateLimitEntry {
  uid: string;
  uidEmail: string | null;
  scope: string;
  requests: number;
  limit: number;
  remaining: number;
  resetTime: string;
  lastActivity: string;
}

/**
 * Get user's rate limit information
 */
export async function getUserRateLimits(uid: string): Promise<UserRateLimits> {
  const db = getDB();
  const now = nowIso();

  // Get configured rate limits (from database or defaults)
  const defaultLimits = [
    { scope: "api:general", limit: 100, windowMs: 3600000 },
    { scope: "api:search", limit: 60, windowMs: 3600000 },
    { scope: "swipes:day", limit: 200, windowMs: 86400000 },
    { scope: "messages:hour", limit: 60, windowMs: 3600000 },
    { scope: "likes:day", limit: 100, windowMs: 86400000 },
  ];

  const limits: RateLimitInfo[] = [];
  let totalUsed = 0;
  let totalRemaining = 0;

  for (const config of defaultLimits) {
    const [windowStart, usageRow] = await Promise.all([
      db.prepare(`
        SELECT MAX(created_at) as last_request 
        FROM rate_limit_usage 
        WHERE uid = ? AND scope = ?
      `).bind(uid, config.scope).first<{ last_request: string | null }>(),
      db.prepare(`
        SELECT requests, remaining, limit_value, last_reset
        FROM rate_limit_usage
        WHERE uid = ? AND scope = ? AND datetime(window_start) >= datetime('now', '-' || ? / 1000 || ' seconds')
      `).bind(uid, config.scope, config.windowMs).first<{
        requests: number;
        remaining: number;
        limit_value: number;
        last_reset: string;
      }>(),
    ]);

    if (usageRow) {
      limits.push({
        scope: config.scope,
        identifier: uid,
        limit: usageRow.limit_value,
        remaining: usageRow.remaining,
        used: usageRow.requests,
        resetTime: usageRow.last_reset,
        windowSeconds: config.windowMs / 1000,
      });
      totalUsed += usageRow.requests;
      totalRemaining += usageRow.remaining;
    } else {
      limits.push({
        scope: config.scope,
        identifier: uid,
        limit: config.limit,
        remaining: config.limit,
        used: 0,
        resetTime: now,
        windowSeconds: config.windowMs / 1000,
      });
      totalRemaining += config.limit;
    }
  }

  return {
    uid,
    limits,
    totalUsed,
    totalRemaining,
  };
}

/**
 * Get admin rate limit dashboard
 */
export async function getAdminRateLimits(
  options?: {
    scope?: string;
    limitResults?: number;
    offset?: number;
  }
): Promise<{
  entries: AdminRateLimitEntry[];
  total: number;
  avgUsageRate: number;
  topScopes: Array<{ scope: string; count: number }>;
}> {
  const db = getDB();
  const limit = Math.min(options?.limitResults || 100, 1000);
  const offset = options?.offset || 0;

  let sql = `
    SELECT r.uid, u.full_name as email, r.scope, r.requests, r.limit_value, r.remaining, r.last_reset as reset_time, r.created_at as last_activity
    FROM rate_limit_usage r
    LEFT JOIN profiles u ON u.uid = r.uid
  `;
  const params: unknown[] = [];

  if (options?.scope) {
    sql += " WHERE r.scope = ?";
    params.push(options.scope);
  }

  sql += " ORDER BY r.created_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);

  const rows = await db.prepare(sql).bind(...params).all<{
    uid: string;
    email: string | null;
    scope: string;
    requests: number;
    limit_value: number;
    remaining: number;
    reset_time: string;
    last_activity: string;
  }>();

  // Get total count
  const totalRow = await (options?.scope
    ? db.prepare(`SELECT COUNT(*) as cnt FROM rate_limit_usage WHERE scope = ?`).bind(options.scope)
    : db.prepare(`SELECT COUNT(*) as cnt FROM rate_limit_usage`)
  ).first<{ cnt: number }>();
  const total = totalRow?.cnt || 0;

  // Calculate average usage rate
  const usageStats = await db.prepare(`
    SELECT AVG(CAST(requests AS REAL) / limit_value) as avg_usage
    FROM rate_limit_usage
  `).first<{ avg_usage: number | null }>();

  // Get top scopes by usage
  const topScopes = await db.prepare(`
    SELECT scope, COUNT(*) as count
    FROM rate_limit_usage
    WHERE requests > limit_value * 0.8
    GROUP BY scope
    ORDER BY count DESC
    LIMIT 10
  `).all<{ scope: string; count: number }>();

  return {
    entries: (rows.results || []).map((row) => ({
      uid: row.uid,
      uidEmail: row.email,
      scope: row.scope,
      requests: row.requests,
      limit: row.limit_value,
      remaining: row.remaining,
      resetTime: row.reset_time,
      lastActivity: row.last_activity,
    })),
    total: Number(total),
    avgUsageRate: Math.round((usageStats?.avg_usage || 0) * 10000) / 100,
    topScopes: topScopes.results || [],
  };
}

/**
 * Get rate limit history for a specific scope
 */
export async function getRateLimitHistory(
  uid: string,
  scope: string,
  limit: number = 50
): Promise<Array<{
  timestamp: string;
  requests: number;
  remaining: number;
}> > {
  const db = getDB();

  const rows = await db.prepare(`
    SELECT created_at as timestamp, requests, remaining
    FROM rate_limit_usage
    WHERE uid = ? AND scope = ?
    ORDER BY created_at DESC
    LIMIT ?
  `).bind(uid, scope, limit).all<{ timestamp: string; requests: number; remaining: number }>();

  return rows.results || [];
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleGetUserRateLimits(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  try {
    const limits = await getUserRateLimits(auth.uid);
    return json(limits, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get rate limits:", error);
    return err("Failed to get rate limits", 500, c.req.header("origin"));
  }
}

export async function handleGetAdminRateLimits(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  // Check if user is admin (checks both admin_roles table and ADMIN_UIDS)
  const isAdmin = await isAdminUser(auth.uid);
  if (!isAdmin) return err("Admin access required", 403, c.req.header("origin"));

  const scope = c.req.query("scope")?.trim();
  const pageRaw = Number(c.req.query("page") || 1);
  const page = Number.isFinite(pageRaw) ? Math.max(1, Math.min(Math.trunc(pageRaw), 1000)) : 1;
  const limitRaw = Number(c.req.query("limit") || 50);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(Math.trunc(limitRaw), 100)) : 50;
  const offset = (page - 1) * limit;

  try {
    const result = await getAdminRateLimits({ scope, limitResults: limit, offset });
    return json(result, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get admin rate limits:", error);
    return err("Failed to get rate limits", 500, c.req.header("origin"));
  }
}

export async function handleGetRateLimitHistory(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

  const scope = c.req.param("scope")?.trim();
  if (!scope) return err("scope is required", 400, c.req.header("origin"));

  const limit = Math.min(Number(c.req.query("limit") || 50), 100);

  try {
    const history = await getRateLimitHistory(auth.uid, scope, limit);
    return json({ scope, history }, 200, c.req.header("origin"));
  } catch (error) {
    console.error("Failed to get rate limit history:", error);
    return err("Failed to get rate limit history", 500, c.req.header("origin"));
  }
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerRateLimitDashboardRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // `/api/me/rate-limits` and `/api/admin/rate-limits` are owned by mobileEcosystem.ts.
  app.get("/api/me/rate-limits/:scope/history", handleGetRateLimitHistory);
}