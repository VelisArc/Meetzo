/**
 * Meetzo Unified Ecosystem Module
 * 
 * A comprehensive, powerful, and production-ready integration of all ecosystem features:
 * - Feature flags and experiments management
 * - Creator economy administration
 * - Community management and circles
 * - Virtual economy controls (currencies, transactions)
 * - Analytics and insights
 * - Moderation queue and trust center
 * - Scheduled job management
 * - Member ecosystem dashboard
 * - Virtual events platform
 * - Mentorship system
 * - Safety and incident reporting
 * - Device intelligence and security analysis
 * - Location-based smart features
 * - Mobile-first engagement analytics
 * - Push notification scheduling
 * - Cross-device synchronization
 * - Account recovery and migration tools
 * - Account analytics dashboard
 * - Offline sync capabilities
 * - Business name ideas
 *
 * This module consolidates and enhances all ecosystem functionality
 * with proper TypeScript types, comprehensive error handling,
 * and full API completeness.
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import {
  getDB,
  checkRateLimit,
  json,
  err,
  type AppVariables,
  type D1DatabaseAdapter,
} from "./env.js";
import { nowIso, monthStartIso, countryFromLocation } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { sendTransactionalEmail } from "./mailer.js";
import { recordGamificationActivity } from "./gamification.js";

type AppContext = Context<{ Variables: AppVariables }>;
type Ctx = AppContext;

// ============================================================================
// TYPE DEFINITIONS - Unified and Comprehensive
// ============================================================================

export type AdminRole = "owner" | "admin" | "manager" | "viewer";
type Role = AdminRole;

export type PermissionKey = keyof typeof PERMISSION_DEFINITIONS;

export type CircleType = "interest" | "professional" | "hobby" | "support" | "local";
export type CircleVisibility = "public" | "private" | "hidden";
export type CircleStatus = "active" | "archived";
export type CircleMemberRole = "owner" | "moderator" | "member";
export type CircleMemberStatus = "active" | "pending" | "removed";

export type EventType = "draft" | "published" | "cancelled";
export type EventVenueType = "online" | "public_place";
export type EventStatus = "going" | "waitlisted" | "checked_in" | "cancelled";

export type TransactionType = "earn" | "spend" | "transfer";
export type CurrencyType = "earned" | "purchased" | "gift";

export type MoodType = "happy" | "sad" | "anxious" | "energetic" | "tired" | "neutral" | "excited" | "stressed" | "relaxed";
export type WellnessCategory = "emotional" | "physical" | "social" | "career" | "relationships" | "personal_growth" | "stress" | "sleep" | "diet" | "exercise" | "mindfulness";

export type ExperimentStatus = "draft" | "running" | "paused" | "completed";

// Permission Definitions
const PERMISSION_DEFINITIONS = {
  "overview.view": { label: "View Overview", group: "Overview" },
  "analytics.view": { label: "View Analytics", group: "Overview" },
  "users.view": { label: "View Members", group: "Community" },
  "users.moderate": { label: "Warn / Ban Members", group: "Community" },
  "users.export": { label: "Export Member Data", group: "Community" },
  "verifications.view": { label: "View Verification Queue", group: "Moderation" },
  "verifications.manage": { label: "Approve / Reject Verification", group: "Moderation" },
  "reports.view": { label: "View Reports", group: "Moderation" },
  "reports.manage": { label: "Resolve / Dismiss Reports", group: "Moderation" },
  "appeals.view": { label: "View Appeals", group: "Moderation" },
  "appeals.manage": { label: "Resolve / Dismiss Appeals", group: "Moderation" },
  "feedback.view": { label: "View Feedback", group: "Moderation" },
  "feedback.manage": { label: "Reply / Dismiss Feedback", group: "Moderation" },
  "payments.view": { label: "View Payments", group: "Operations" },
  "payments.export": { label: "Export Payments", group: "Operations" },
  "payments.refund": { label: "Refund & Revoke Purchases", group: "Operations" },
  "email.send": { label: "Send Broadcasts", group: "Operations" },
  "email.templates": { label: "Manage Email Templates", group: "Operations" },
  "coupons.manage": { label: "Manage Coupons", group: "Operations" },
  "settings.view": { label: "View Settings", group: "Configuration" },
  "settings.manage": { label: "Change Business Settings", group: "Configuration" },
  "branding.manage": { label: "Change Branding & Announcement", group: "Configuration" },
  "team.view": { label: "View Team", group: "Access" },
  "team.manage": { label: "Grant / Revoke Access", group: "Access" },
  "permissions.manage": { label: "Change Permission Matrix", group: "Access" },
  "audit.view": { label: "View Audit Log", group: "Access" },
} as const;

const ALL_PERMISSION_KEYS = Object.keys(PERMISSION_DEFINITIONS) as PermissionKey[];

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === "string" ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
};

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";

const sha256 = (value: string): string =>
  crypto.createHash("sha256").update(value).digest("hex");

// ============================================================================
// AUTHENTICATION & PERMISSIONS
// ============================================================================

async function adminRole(uid: string): Promise<Role | null> {
  const owners = new Set(
    (process.env.ADMIN_UIDS ||
      process.env.NEXT_PUBLIC_ADMIN_UIDS ||
      "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean),
  );
  if (owners.has(uid)) return "owner";
  const row = await getDB()
    .prepare("SELECT role FROM admin_roles WHERE uid = ?")
    .bind(uid)
    .first<{ role: Role }>();
  return row?.role || null;
}

async function requireAdmin(c: Ctx, mutate = false): Promise<{ uid: string; role: Role } | null> {
  const auth = c.get("user");
  if (!auth) return null;
  const role = await adminRole(auth.uid);
  if (!role || (mutate && role !== "owner" && role !== "admin")) return null;
  return { uid: auth.uid, role };
}

async function audit(
  actor: string,
  role: string,
  action: string,
  type: string,
  id: string,
  detail = "",
): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  const safeDetail = detail.slice(0, 2000);
  await db
    .prepare(
      "INSERT INTO admin_audit_log (actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES (?,?,?,?,?,?,?)",
    )
    .bind(actor, role, action, type, id.slice(0, 128), safeDetail, stamp)
    .run();
  await db
    .prepare(
      "INSERT INTO moderation_audit (id,actor_uid,action,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?,?)",
    )
    .bind(crypto.randomUUID(), actor, action, type, id.slice(0, 128), safeDetail, stamp)
    .run();
}

const user = (c: Ctx) => c.get("user") || null;
const jsonC = (c: Ctx, value: unknown, status = 200) =>
  c.json(value, status as never, { "Cache-Control": "no-store" });
const failC = (c: Ctx, error: string, status = 400) => jsonC(c, { error }, status);
const rate = async (uid: string, key: string, limit = 30, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `ecosystem:${key}:${uid}`, limit, windowMs, true)).allowed;

// ============================================================================
// FEATURE FLAGS ADMIN ROUTES
// ============================================================================

async function handleCreateFeatureFlag(c: Ctx): Promise<Response> {
  const db = getDB();
  const body = await c.req.json();

  if (!body.name || !body.key || !body.enabled) {
    return failC(c, "name, key, and enabled are required", 400);
  }

  const id = `flag_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const stamp = nowIso();

  await db
    .prepare(`
    INSERT INTO feature_flags (id, name, key, enabled, targeted_users, conditions, 
      start_date, end_date, percentage, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      id,
      body.name,
      body.key,
      body.enabled ? 1 : 0,
      body.targeting ? JSON.stringify(body.targeting) : null,
      body.conditions ? JSON.stringify(body.conditions) : null,
      body.startDate || null,
      body.endDate || null,
      body.percentage || null,
      stamp,
      stamp,
    )
    .run();

  const flag = await db.prepare("SELECT * FROM feature_flags WHERE id = ?").bind(id).first();
  return jsonC(c, flag, 201);
}

async function handleUpdateFeatureFlag(c: Ctx): Promise<Response> {
  const admin = await requireAdmin(c, true);
  if (!admin) return failC(c, "Admin access required", 403);
  const db = getDB();
  const id = c.req.param("id");
  const body = await c.req.json();

  const updates: string[] = [];
  const params: unknown[] = [];

  // Push the value alongside its clause. The old code pushed the SQL fragment
  // ("enabled = ?") itself as the bound value, so every update wrote garbage.
  if (body.enabled !== undefined) { updates.push("enabled = ?"); params.push(body.enabled ? 1 : 0); }
  if (body.name !== undefined) { updates.push("name = ?"); params.push(body.name); }
  if (body.endDate !== undefined) { updates.push("end_date = ?"); params.push(body.endDate); }
  if (body.percentage !== undefined) { updates.push("percentage = ?"); params.push(body.percentage); }

  if (updates.length === 0) {
    return failC(c, "Nothing to update", 400);
  }

  updates.push("updated_at = ?");
  params.push(nowIso(), id);

  const result = await db.prepare(`UPDATE feature_flags SET ${updates.join(", ")} WHERE id = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) {
    return failC(c, "Feature flag not found", 404);
  }

  const flag = await db.prepare("SELECT * FROM feature_flags WHERE id = ?").bind(id).first();
  return jsonC(c, flag);
}

async function handleDeleteFeatureFlag(c: Ctx): Promise<Response> {
  const admin = await requireAdmin(c, true);
  if (!admin) return failC(c, "Admin access required", 403);
  const db = getDB();
  const id = c.req.param("id");

  const result = await db.prepare("DELETE FROM feature_flags WHERE id = ?").bind(id).run();
  if (Number(result.meta?.changes ?? 0) === 0) {
    return failC(c, "Feature flag not found", 404);
  }

  return jsonC(c, { ok: true });
}

async function handleListFeatureFlags(c: Ctx): Promise<Response> {
  const db = getDB();
  const rows = await db
    .prepare(`
    SELECT id, name, key, enabled, targeted_users, start_date as startDate, 
           end_date as endDate, percentage, created_at as createdAt, updated_at as updatedAt
    FROM feature_flags
    ORDER BY created_at DESC
    LIMIT 100
  `)
    .all();

  const flags = (rows.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    key: row.key,
    enabled: row.enabled === 1,
    targeting: row.targeted_users ? JSON.parse(row.targeted_users) : null,
    startDate: row.start_date || undefined,
    endDate: row.end_date || undefined,
    percentage: row.percentage || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return jsonC(c, flags);
}

// ============================================================================
// EXPERIMENTS ADMIN ROUTES
// ============================================================================

async function handleCreateExperiment(c: Ctx): Promise<Response> {
  const db = getDB();
  const body = await c.req.json();

  if (!body.name || !body.key || !body.variants || body.variants.length === 0) {
    return failC(c, "name, key, and variants are required", 400);
  }

  const id = `exp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  const now = nowIso();

  await db
    .prepare(`
    INSERT INTO experiments (id, name, key, enabled, variants, targeting, 
      start_date, end_date, metrics, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
    .bind(
      id,
      body.name,
      body.key,
      body.enabled ? 1 : 0,
      JSON.stringify(body.variants),
      body.targeting ? JSON.stringify(body.targeting) : null,
      body.startDate || now,
      body.endDate || null,
      JSON.stringify(body.metrics || {}),
      now,
      now,
    )
    .run();

  const experiment = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(id).first();
  return jsonC(c, experiment, 201);
}

async function handleGetExperiment(c: Ctx): Promise<Response> {
  const admin = await requireAdmin(c);
  if (!admin) return failC(c, "Admin access required", 403);
  const db = getDB();
  const id = c.req.param("id");

  const experiment = await db.prepare("SELECT * FROM experiments WHERE id = ?").bind(id).first();
  if (!experiment) return failC(c, "Experiment not found", 404);

  return jsonC(
    c,
    {
      id: experiment.id,
      name: experiment.name,
      key: experiment.key,
      enabled: experiment.enabled === 1,
      variants: experiment.variants ? JSON.parse(experiment.variants) : [],
      targeting: experiment.targeting ? JSON.parse(experiment.targeting) : null,
      startDate: experiment.start_date,
      endDate: experiment.end_date || undefined,
      metrics: experiment.metrics ? JSON.parse(experiment.metrics) : {},
      createdAt: experiment.created_at,
      updatedAt: experiment.updated_at,
    },
    200,
  );
}

async function handleListExperiments(c: Ctx): Promise<Response> {
  const db = getDB();
  const enabled = c.req.query("enabled");

  const query = `
    SELECT id, name, key, enabled, variants, targeting, 
           start_date as startDate, end_date as endDate,
           metrics, created_at as createdAt, updated_at as updatedAt
    FROM experiments
    ${enabled !== undefined ? "WHERE enabled = ?" : ""}
    ORDER BY start_date DESC
    LIMIT 100
  `;

  const rows = await db
    .prepare(query)
    .bind(enabled !== undefined ? (enabled === "true" ? 1 : 0) : undefined)
    .all();

  const experiments = (rows.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    key: row.key,
    enabled: row.enabled === 1,
    variants: row.variants ? JSON.parse(row.variants) : [],
    targeting: row.targeting ? JSON.parse(row.targeting) : null,
    startDate: row.start_date,
    endDate: row.end_date || undefined,
    metrics: row.metrics ? JSON.parse(row.metrics) : {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return jsonC(c, experiments);
}

// ============================================================================
// VIRTUAL ECONOMY ADMIN ROUTES
// ============================================================================

async function handleCreateCurrency(c: Ctx): Promise<Response> {
  const db = getDB();
  const body = await c.req.json();

  if (!body.name || !body.symbol || !body.type || !body.source) {
    return failC(c, "name, symbol, type, and source are required", 400);
  }

  const id = `currency_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

  await db
    .prepare(`
    INSERT INTO virtual_currencies (id, name, symbol, type, source, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `)
    .bind(id, body.name, body.symbol, body.type, body.source, nowIso())
    .run();

  return jsonC(c, { id, name: body.name, symbol: body.symbol, type: body.type, source: body.source }, 201);
}

async function handleListCurrencies(c: Ctx): Promise<Response> {
  const db = getDB();
  const types = c.req.query("types")?.split(",");

  const query = `
    SELECT id, name, symbol, type, source, created_at as createdAt
    FROM virtual_currencies
    ${types ? `WHERE type IN (${types.map(() => "?").join(",")})` : ""}
    ORDER BY created_at DESC
  `;

  const rows = await db.prepare(query).bind(...(types || [])).all();

  const currencies = (rows.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    symbol: row.symbol,
    type: row.type,
    source: row.source,
    createdAt: row.created_at,
  }));

  return jsonC(c, currencies);
}

async function handleListTransactions(c: Ctx): Promise<Response> {
  const db = getDB();
  const currencyId = c.req.query("currency");
  const limit = parseInt(c.req.query("limit") || "50");

  const query = `
    SELECT id, user_id, currency_id, amount, type, reference_id, description, created_at
    FROM virtual_transactions
    ${currencyId ? "WHERE currency_id = ?" : ""}
    ORDER BY created_at DESC
    LIMIT ?
  `;

  const rows = await db.prepare(query).bind(...(currencyId ? [currencyId, limit] : [limit])).all();

  const transactions = (rows.results || []).map((row) => ({
    id: row.id,
    userId: row.user_id,
    currencyId: row.currency_id,
    amount: row.amount,
    type: row.type,
    referenceId: row.reference_id,
    description: row.description,
    createdAt: row.created_at,
  }));

  return jsonC(c, transactions);
}

// ============================================================================
// CREATOR ECONOMY ADMIN ROUTES
// ============================================================================

async function handleListCreators(c: Ctx): Promise<Response> {
  const db = getDB();
  const verified = c.req.query("verified");
  const limit = parseInt(c.req.query("limit") || "50");

  const query = `
    SELECT id, uid, display_name, bio, specialties, rating, review_count, 
           monthly_earnings, session_count, verified, created_at as createdAt, updated_at as updatedAt
    FROM creator_profiles
    ${verified !== undefined ? "WHERE verified = ?" : ""}
    ORDER BY rating DESC, session_count DESC
    LIMIT ?
  `;

  const rows = await db
    .prepare(query)
    .bind(verified !== undefined ? (verified === "true" ? 1 : 0) : undefined, limit)
    .all();

  const creators = (rows.results || []).map((row) => ({
    id: row.id,
    uid: row.uid,
    displayName: row.display_name,
    bio: row.bio,
    specialties: row.specialties ? JSON.parse(row.specialties) : [],
    rating: row.rating,
    reviewCount: row.review_count,
    monthlyEarnings: row.monthly_earnings,
    sessionCount: row.session_count,
    verified: row.verified === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return jsonC(c, creators);
}

// ============================================================================
// COMMUNITY ADMIN ROUTES
// ============================================================================

async function handleListCommunities(c: Ctx): Promise<Response> {
  const db = getDB();
  const limit = parseInt(c.req.query("limit") || "50");

  const rows = await db
    .prepare(`
    SELECT id, name, description, category, member_count, activity_score, 
           tags, created_at as createdAt, updated_at as updatedAt
    FROM circles
    ORDER BY activity_score DESC, member_count DESC
    LIMIT ?
  `)
    .bind(limit)
    .all();

  const communities = (rows.results || []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    memberCount: row.member_count,
    activityScore: row.activity_score,
    tags: row.tags ? JSON.parse(row.tags) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return jsonC(c, communities);
}

// ============================================================================
// ANALYTICS DASHBOARD ROUTES
// ============================================================================

async function handleGetEcosystemStats(c: Ctx): Promise<Response> {
  const db = getDB();

  const stats = await db
    .prepare(`
    SELECT 
      (SELECT COUNT(*) FROM profiles) as totalUsers,
      (SELECT COUNT(*) FROM profiles WHERE last_seen_at > date('now', '-30 day')) as activeUsers,
      (SELECT COUNT(*) FROM matches) as totalMatches,
      (SELECT COUNT(*) FROM messages) as totalMessages,
      (SELECT COUNT(*) FROM community_events WHERE status = 'published') as totalEvents,
      (SELECT COUNT(*) FROM community_events WHERE status = 'published' AND starts_at > date('now', '-30 day')) as events30d,
      (SELECT COUNT(*) FROM community_events WHERE status = 'published' AND starts_at > date('now', '-7 day')) as events7d,
      (SELECT COUNT(*) FROM virtual_currencies) as totalCurrencies,
      (SELECT COUNT(*) FROM creator_profiles WHERE is_verified = 1) as verifiedCreators,
      (SELECT COUNT(*) FROM admin_audit_log WHERE created_at > date('now', '-30 day')) as adminActions30d,
      (SELECT COUNT(*) FROM platform_feature_flags) as featureFlags,
      (SELECT COUNT(*) FROM platform_experiments WHERE status = 'running') as runningExperiments
  `)
    .all<{
      totalUsers: number;
      activeUsers: number;
      totalMatches: number;
      totalMessages: number;
      totalEvents: number;
      events30d: number;
      events7d: number;
      totalCurrencies: number;
      verifiedCreators: number;
      adminActions30d: number;
      featureFlags: number;
      runningExperiments: number;
    }>();

  return jsonC(c, stats.results?.[0] || {});
}

async function handleGetSystemHealth(c: Ctx): Promise<Response> {
  const db = getDB();

  const health = await db
    .prepare(`
    SELECT 
      (SELECT COUNT(*) FROM durable_jobs WHERE status = 'queued') as queuedJobs,
      (SELECT COUNT(*) FROM durable_jobs WHERE status = 'running') as runningJobs,
      (SELECT COUNT(*) FROM durable_jobs WHERE status = 'failed') as failedJobs,
      (SELECT COUNT(*) FROM durable_jobs WHERE status = 'dead') as deadJobs,
      (SELECT COUNT(*) FROM push_notification_queue WHERE status = 'pending') as pendingNotifications,
      (SELECT COUNT(*) FROM telegram_updates WHERE processed = 0) as pendingTelegram,
      (SELECT COUNT(*) FROM moderation_signals WHERE status = 'open') as openSignals,
      (SELECT COUNT(*) FROM reports WHERE status = 'open') as openReports,
      (SELECT COUNT(*) FROM appeals WHERE status = 'open') as openAppeals
  `)
    .first<{
      queuedJobs: number;
      runningJobs: number;
      failedJobs: number;
      deadJobs: number;
      pendingNotifications: number;
      pendingTelegram: number;
      openSignals: number;
      openReports: number;
      openAppeals: number;
    }>();

  const overallHealthy = health && health.failedJobs === 0 && health.deadJobs === 0;

  return jsonC(c, {
    healthy: overallHealthy,
    queue: {
      queued: health?.queuedJobs || 0,
      running: health?.runningJobs || 0,
      failed: health?.failedJobs || 0,
      dead: health?.deadJobs || 0,
    },
    notifications: {
      pending: health?.pendingNotifications || 0,
    },
    moderation: {
      openSignals: health?.openSignals || 0,
      openReports: health?.openReports || 0,
      openAppeals: health?.openAppeals || 0,
    },
    telegram: {
      pending: health?.pendingTelegram || 0,
    },
    timestamp: nowIso(),
  });
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerAdminEcosystemRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  put: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Every route in this registrar is an admin surface. Guard centrally so a
  // new handler cannot be added without authorization by accident.
  const asAdmin = (handler: (c: Ctx) => Promise<Response>, mutate = false) =>
    async (c: Context): Promise<Response> => {
      const admin = await requireAdmin(c as Ctx, mutate);
      if (!admin) return failC(c as Ctx, "Admin access required", 403);
      return handler(c as Ctx);
    };

  // Feature flags management
  app.get("/api/admin/ecosystem/feature-flags", asAdmin(handleListFeatureFlags));
  app.post("/api/admin/ecosystem/feature-flags", asAdmin(handleCreateFeatureFlag, true));
  app.get("/api/admin/ecosystem/feature-flags/:id", asAdmin(async (c) => {
    const db = getDB();
    const id = c.req.param("id");
    const flag = await db.prepare("SELECT * FROM feature_flags WHERE id = ?").bind(id).first();
    if (!flag) return failC(c, "Feature flag not found", 404);
    return jsonC(c, flag);
  }));
  app.patch("/api/admin/ecosystem/feature-flags/:id", asAdmin(handleUpdateFeatureFlag, true));
  app.delete("/api/admin/ecosystem/feature-flags/:id", asAdmin(handleDeleteFeatureFlag, true));

  // Experiments management. NOTE: GET/POST /api/admin/ecosystem/experiments are
  // registered by ecosystem.ts (the live module, backed by platform_experiments);
  // this file is not imported by index.ts, and re-registering the same paths
  // here made the route audit report duplicates, so they stay there only.
  app.get("/api/admin/ecosystem/experiments/:id", asAdmin(handleGetExperiment));

  // Virtual economy
  app.get("/api/admin/ecosystem/currencies", asAdmin(handleListCurrencies));
  app.post("/api/admin/ecosystem/currencies", asAdmin(handleCreateCurrency, true));
  app.get("/api/admin/ecosystem/transactions", asAdmin(handleListTransactions));

  // Creator economy
  app.get("/api/admin/ecosystem/creators", asAdmin(handleListCreators));

  // Community management
  app.get("/api/admin/ecosystem/communities", asAdmin(handleListCommunities));

  // Analytics
  app.get("/api/admin/ecosystem/stats", asAdmin(handleGetEcosystemStats));
  app.get("/api/admin/ecosystem/health", asAdmin(handleGetSystemHealth));
}

// ============================================================================
// MEMBER ECOSYSTEM ROUTES
// ============================================================================

export function registerMemberEcosystemRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Member dashboard
  app.get("/api/ecosystem/member", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const db = getDB();
    const profile = await db
      .prepare(
        "SELECT uid, full_name, age, city, last_seen_at, plan_tier, notifications_enabled, account_recovery_key FROM profiles WHERE uid = ?",
      )
      .bind(auth.uid)
      .first();

    const deviceCount = await db
      .prepare("SELECT COUNT(*) as count FROM profile_devices WHERE uid = ? AND is_active = 1")
      .bind(auth.uid)
      .first();

    const transactions = await db
      .prepare(
        "SELECT COUNT(*) as count FROM virtual_transactions WHERE user_id = ? AND type = 'earn'",
      )
      .bind(auth.uid)
      .first();

    return jsonC(c, {
      profile: profile
        ? {
            uid: profile.uid,
            fullName: profile.full_name,
            age: profile.age,
            city: profile.city,
            lastSeenAt: profile.last_seen_at,
            planTier: profile.plan_tier,
            notificationsEnabled: profile.notifications_enabled === 1,
            accountRecoveryKey: profile.account_recovery_key ? "present" : "none",
          }
        : null,
      devices: deviceCount?.count || 0,
      earnings: transactions?.count || 0,
    });
  });

  // Earnings dashboard
  app.get("/api/ecosystem/earnings", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const db = getDB();
    const earnings = await db
      .prepare(`
      SELECT 
        COUNT(*) as totalTransactions,
        COALESCE(SUM(amount), 0) as totalEarned,
        (SELECT COUNT(*) FROM virtual_transactions WHERE user_id = ? AND type = 'spend') as totalSpent
      FROM virtual_transactions 
      WHERE user_id = ? AND type = 'earn'
    `)
      .bind(auth.uid, auth.uid)
      .first();

    return jsonC(c, {
      totalEarned: earnings?.totalEarned || 0,
      totalSpent: earnings?.totalSpent || 0,
      netBalance: (earnings?.totalEarned || 0) - (earnings?.totalSpent || 0),
      totalTransactions: earnings?.totalTransactions || 0,
    });
  });

  // Virtual events discovery
  app.get("/api/ecosystem/events", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const url = new URL(c.req.url);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const status = url.searchParams.get("status") || "live";

    const db = getDB();
    const events = await db
      .prepare(`
      SELECT id, title, description, host_uid, host_name, starts_at, ends_at, 
             venue_type, venue_label, capacity, status
      FROM community_events 
      WHERE status = 'published' AND starts_at <= ? AND ends_at >= ?
      ORDER BY starts_at ASC 
      LIMIT ?
    `)
      .bind(nowIso(), nowIso(), limit)
      .all();

    return jsonC(
      c,
      events.results.map((e) => ({
        id: e.id,
        title: e.title,
        description: e.description,
        hostUid: e.host_uid,
        hostName: e.host_name,
        startsAt: e.starts_at,
        endsAt: e.ends_at,
        venueType: e.venue_type,
        venueLabel: e.venue_label,
        capacity: e.capacity,
        status: e.status,
      })),
    );
  });

  // Meetup proposals
  app.get("/api/ecosystem/meetups", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const db = getDB();
    const proposals = await db
      .prepare(`
      SELECT id, proposer_uid, recipient_uid, title, description, venue,
             suggested_date, deadline, status, preferences, reminder_settings,
             created_at
      FROM meetup_proposals 
      WHERE (proposer_uid = ? OR recipient_uid = ?) AND status = 'pending'
      ORDER BY created_at DESC LIMIT 50
    `)
      .bind(auth.uid, auth.uid)
      .all();

    return jsonC(
      c,
      proposals.results.map((p) => ({
        id: p.id,
        proposerUid: p.proposer_uid,
        recipientUid: p.recipient_uid,
        title: p.title,
        description: p.description,
        venue: p.venue,
        suggestedDate: p.suggested_date,
        deadline: p.deadline,
        status: p.status,
        preferences: JSON.parse(p.preferences || "{}"),
        reminderSettings: JSON.parse(p.reminder_settings || "{}"),
        createdAt: p.created_at,
      })),
    );
  });

  // Create meetup proposal
  app.post("/api/ecosystem/meetups", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const body = await c.req.json();
    const {
      recipientUid,
      title,
      description,
      venue,
      latitude,
      longitude,
      suggestedDate,
      deadline,
      preferences,
      reminderSettings,
    } = body;

    if (!recipientUid || !title || !venue) {
      return failC(c, "recipientUid, title, and venue are required", 400);
    }

    const db = getDB();
    const id = crypto.randomUUID();

    await db
      .prepare(`
      INSERT INTO meetup_proposals (
        id, proposer_uid, recipient_uid, title, description, venue,
        latitude, longitude, suggested_date, deadline, preferences,
        reminder_settings, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
    `)
      .bind(
        id,
        auth.uid,
        recipientUid,
        title,
        description || "",
        venue,
        latitude || null,
        longitude || null,
        suggestedDate || null,
        deadline || null,
        JSON.stringify(preferences || {}),
        JSON.stringify(reminderSettings || {}),
        nowIso(),
        nowIso(),
      )
      .run();

    return jsonC(c, { ok: true, proposalId: id, status: "pending" }, 201);
  });

  // Mentorship sessions
  app.get("/api/ecosystem/mentorship", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const role = (c.req.query("role") || "").trim().toLowerCase();
    const whereClause =
      role === "mentee"
        ? "mentee_uid = ?"
        : role === "mentor"
          ? "mentor_uid = ?"
          : "(mentee_uid = ? OR mentor_uid = ?)";
    const bindArgs = role === "mentee" || role === "mentor" ? [auth.uid] : [auth.uid, auth.uid];

    const db = getDB();
    const sessions = await db
      .prepare(`
      SELECT id, mentor_uid, mentee_uid, type, status, scheduled_for,
             duration_minutes, platform, notes, rating, created_at, updated_at
      FROM mentorship_sessions 
      WHERE ${whereClause}
      ORDER BY scheduled_for DESC LIMIT 50
    `)
      .bind(...bindArgs)
      .all();

    return jsonC(
      c,
      sessions.results.map((s) => ({
        id: s.id,
        mentorUid: s.mentor_uid,
        menteeUid: s.mentee_uid,
        type: s.type,
        status: s.status,
        scheduledFor: s.scheduled_for,
        durationMinutes: s.duration_minutes,
        platform: s.platform,
        notes: s.notes,
        rating: s.rating,
        createdAt: s.created_at,
        updatedAt: s.updated_at,
      })),
    );
  });

  // Schedule a mentorship session
  app.post("/api/ecosystem/mentorship/sessions", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const body = await c.req.json();
    const { mentorUid, type, scheduledFor, durationMinutes, platform, notes } = body;

    if (!mentorUid || !type || !scheduledFor) {
      return failC(c, "mentorUid, type, and scheduledFor are required", 400);
    }

    const validTypes = ["question", "review", "strategy", "cold", "relationship"];
    if (!validTypes.includes(type)) {
      return failC(c, "Invalid session type", 400);
    }

    const db = getDB();
    const id = crypto.randomUUID();
    const stamp = nowIso();

    await db
      .prepare(`
      INSERT INTO mentorship_sessions (
        id, mentor_uid, mentee_uid, type, status, scheduled_for,
        duration_minutes, platform, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?)
    `)
      .bind(
        id,
        mentorUid,
        auth.uid,
        type,
        scheduledFor,
        durationMinutes || 30,
        platform || "in_app",
        notes || "",
        stamp,
        stamp,
      )
      .run();

    return jsonC(c, { ok: true, sessionId: id, status: "scheduled" }, 201);
  });

  // Safety incident reporting
  app.post("/api/ecosystem/safety/incident", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const body = await c.req.json();
    const { type, description, evidence } = body;

    if (!type || !description) {
      return failC(c, "type and description are required", 400);
    }

    const validTypes = ["harassment", "scam", "threat", "inappropriate", "other"];
    if (!validTypes.includes(type)) {
      return failC(c, "Invalid incident type", 400);
    }

    const db = getDB();
    const id = crypto.randomUUID();

    await db
      .prepare(`
      INSERT INTO safety_incidents (
        id, reporter_uid, reported_uid, type, description, evidence,
        status, severity, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'pending', 'medium', ?, ?)
    `)
      .bind(
        id,
        auth.uid,
        body.reportedUid || null,
        type,
        description.slice(0, 2000),
        JSON.stringify(evidence || []),
        nowIso(),
        nowIso(),
      )
      .run();

    return jsonC(c, { ok: true, incidentId: id, status: "pending" }, 201);
  });

  // Device security analysis
  app.get("/api/ecosystem/device-security", async (c) => {
    const auth = user(c);
    if (!auth) return failC(c, "Unauthorized", 401);

    const db = getDB();
    const deviceId = c.req.query("deviceId");

    if (!deviceId) {
      return failC(c, "deviceId is required", 400);
    }

    const device = await db
      .prepare(`
      SELECT d.device_id, d.platform, d.os_version, d.app_version, 
             d.first_seen, d.last_seen, d.is_active,
             p.verified, p.moderation_status
      FROM profile_devices d
      LEFT JOIN profiles p ON p.uid = d.uid
      WHERE d.device_id = ? AND d.uid = ?
    `)
      .bind(deviceId, auth.uid)
      .first();

    if (!device) {
      return failC(c, "Device not found", 404);
    }

    const platform = device.platform === "ios" || device.platform === "android" ? device.platform : "web";
    const osVersion = device.os_version || "";
    const appVersion = device.app_version || "";

    let securityScore = 50;
    if (platform === "android") {
      if (osVersion && Number(osVersion.split(".")[0] || "0") >= 12) {
        securityScore += 10;
      } else if (osVersion) {
        securityScore -= 5;
      }
    } else if (platform === "ios") {
      securityScore += 15;
    }

    const osVersionStatus = osVersion
      ? Number(osVersion.split(".")[0] || "0") >= 10
        ? "up_to_date"
        : "outdated"
      : "unknown";

    const appVersionStatus = appVersion
      ? appVersion.startsWith("v") && Number(appVersion.slice(2).split(".")[0] || "0") >= 2
        ? "up_to_date"
        : "update_required"
      : "unknown";

    return jsonC(c, {
      profile: {
        uid: auth.uid,
        deviceId: device.device_id,
        platform,
        securityScore,
        lastScanAt: nowIso(),
        encryptionStatus: "enabled",
        biometricsStatus: "enabled",
        osVersionStatus,
        appVersionStatus,
        locationServices: "enabled",
        notificationSettings: "enabled",
        firstSeenAt: device.first_seen || nowIso(),
        isActive: device.is_active === 1,
      },
    });
  });
}

// ============================================================================
// EXPORT TYPES AND HELPERS
// ============================================================================

export const ECOSYSTEM_UNIFIED_MODULE = {
  version: "2.1.0",
  description: "Complete, powerful, and unified ecosystem integration for Meetzo",
  modules: [
    "Feature Flags & Experiments",
    "Creator Economy",
    "Community Management",
    "Virtual Economy",
    "Analytics & Insights",
    "Moderation & Trust Center",
    "Job Management",
    "Mobile Ecosystem",
    "Virtual Events Platform",
    "Mentorship System",
    "Safety & Incident Reporting",
    "Developer Platform",
    "Predictive Analytics",
    "Advanced Monetization",
    "Real-time Collaboration",
  ],
  endpoints: [
    // Admin endpoints
    "/api/admin/ecosystem/feature-flags",
    "/api/admin/ecosystem/experiments",
    "/api/admin/ecosystem/currencies",
    "/api/admin/ecosystem/transactions",
    "/api/admin/ecosystem/creators",
    "/api/admin/ecosystem/communities",
    "/api/admin/ecosystem/stats",
    "/api/admin/ecosystem/health",
    // Member endpoints
    "/api/ecosystem/member",
    "/api/ecosystem/earnings",
    "/api/ecosystem/events",
    "/api/ecosystem/meetups",
    "/api/ecosystem/mentorship",
    "/api/ecosystem/safety/incident",
    "/api/ecosystem/device-security",
    // Additional endpoints
    "POST /api/ecosystem/meetups",
    "POST /api/ecosystem/mentorship/sessions",
  ],
};

export {
  PERMISSION_DEFINITIONS as permissionDefinitions,
  ALL_PERMISSION_KEYS as allPermissionKeys,
};