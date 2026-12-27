/**
 * Admin Ecosystem Control Plane Routes
 *
 * Unified administrative endpoints powering the Ecosystem Operations,
 * Creator Economy, Virtual Economy, Worker Reliability, and Member 360
 * consoles:
 *   - GET  /api/admin/ecosystem/overview
 *   - GET  /api/admin/ecosystem/creators
 *   - PATCH /api/admin/ecosystem/creators/:uid
 *   - GET  /api/admin/ecosystem/creators/:uid/ledger
 *   - GET  /api/admin/ecosystem/currencies
 *   - POST /api/admin/ecosystem/currencies
 *   - PATCH /api/admin/ecosystem/currencies/:id
 *   - POST /api/admin/ecosystem/currencies/:id/adjust
 *   - GET  /api/admin/ecosystem/shop-items
 *   - POST /api/admin/ecosystem/shop-items
 *   - PATCH /api/admin/ecosystem/shop-items/:id
 *   - POST /api/admin/ecosystem/workers/run
 *   - POST /api/admin/ecosystem/reliability/retry-all
 *   - GET  /api/admin/ecosystem/user-360/:uid
 *
 * Reads accept any admin role via `requireAdminAccess(c)`.
 * Mutations require at least `admin` (or `manager` where scoped) and record
 * an immutable entry in `admin_audit_log`.
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, err, json, type AppVariables } from "./env.js";
import { requireAdminAccess } from "./adminAccess.js";
import { recordAudit } from "./adminEcosystem.js";
import { runSingleEcosystemWorker, type EcosystemWorkerKey } from "./ecosystemWorkers.js";
import { retryDurableJobs } from "./durableJobRecovery.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

const WORKER_KEYS: ReadonlySet<EcosystemWorkerKey> = new Set([
  "all",
  "messages",
  "checkins",
  "push_notify",
  "media_delete",
  "notification_email",
  "billing_notification",
  "notifications",
  "meetups",
  "webhooks",
  "spotlight",
  "stories",
  "time_capsules",
  "dating_pauses",
  "legal_holds",
  "dsar_slas",
  "retention_policies",
  "scheduled_checkins",
  "message_retention",
  "broadcasts",
  "digests",
  "notification_retention",
  "meetup_reminders",
  "meetup_expiry",
  "album_grants",
  "account_deletions",
  "run_history_retention",
  "export_expiry",
]);

const VIRTUAL_ITEM_CATEGORIES = new Set([
  "gift",
  "badge",
  "theme",
  "effect",
  "boost",
  "consumable",
  "collectible",
  "subscription",
  "service",
]);

const safeJson = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};

function isVerifiedValue(value: unknown): boolean {
  return value === 1 || value === true || value === "1" || value === "verified" || value === "verified_photo";
}

async function safeCount(sql: string, ...args: unknown[]): Promise<number> {
  try {
    const row = await getDB().prepare(sql).bind(...args).first<{ c: number }>();
    return Number(row?.c ?? 0);
  } catch {
    return 0;
  }
}

interface CreatorRow {
  id: string | null;
  uid: string;
  display_name: string;
  bio: string | null;
  category: string | null;
  is_verified: number;
  is_active: number | null;
  verification_tier: string | null;
  verification_status: string | null;
  subscriber_count: number | null;
  monthly_earnings: number | null;
  stats: string;
  email: string | null;
  telegram_username: string | null;
  profile_verified: unknown;
  full_name: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export function registerAdminEcosystemRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // -------------------------------------------------------------------------
  // Unified Ecosystem Overview
  // -------------------------------------------------------------------------
  app.get("/api/admin/ecosystem/overview", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const db = getDB();
    const [
      creatorsTotal,
      creatorsVerified,
      currenciesActive,
      itemsActive,
      currencyTx24h,
      openIncidents,
      criticalIncidents,
      activeThreats,
      openModSignals,
      openDsars,
      overdueDsars,
      activeLegalHolds,
      activePolicies,
      activeCoupleSpaces,
      activeSpotlights,
      activeDatingPauses,
      publishedVenues,
      pendingVenues,
      deadJobs,
      queuedJobs,
      flaggedPrompts,
      activeFlags,
      runningExperiments,
    ] = await Promise.all([
      safeCount("SELECT COUNT(*) AS c FROM creator_profiles"),
      safeCount("SELECT COUNT(*) AS c FROM creator_profiles WHERE is_verified = 1"),
      safeCount("SELECT COUNT(*) AS c FROM virtual_currencies WHERE is_active = 1"),
      safeCount("SELECT COUNT(*) AS c FROM virtual_items WHERE is_active = 1"),
      safeCount("SELECT COUNT(*) AS c FROM currency_transactions WHERE datetime(created_at) >= datetime('now', '-24 hours')"),
      safeCount("SELECT COUNT(*) AS c FROM safety_incidents WHERE status IN ('open', 'investigating', 'escalated')"),
      safeCount("SELECT COUNT(*) AS c FROM safety_incidents WHERE severity = 'critical' AND status IN ('open', 'investigating', 'escalated')"),
      safeCount("SELECT COUNT(*) AS c FROM threat_detections WHERE status IN ('detected', 'investigating')"),
      safeCount("SELECT COUNT(*) AS c FROM moderation_signals WHERE status = 'open'"),
      safeCount("SELECT COUNT(*) AS c FROM dsar_requests WHERE status IN ('submitted', 'verified', 'in_progress', 'escalated')"),
      safeCount("SELECT COUNT(*) AS c FROM dsar_requests WHERE status IN ('submitted', 'verified', 'in_progress') AND datetime(sla_deadline) < datetime('now')"),
      safeCount("SELECT COUNT(*) AS c FROM legal_holds WHERE status = 'active'"),
      safeCount("SELECT COUNT(*) AS c FROM retention_policies WHERE is_active = 1"),
      safeCount("SELECT COUNT(*) AS c FROM couple_spaces WHERE status = 'active'"),
      safeCount("SELECT COUNT(*) AS c FROM spotlight_sessions WHERE status = 'active' AND ends_at > ?", nowIso()),
      safeCount("SELECT COUNT(*) AS c FROM dating_pauses WHERE status = 'active' AND ends_at > ?", nowIso()),
      safeCount("SELECT COUNT(*) AS c FROM meetup_venues WHERE status = 'published'"),
      safeCount("SELECT COUNT(*) AS c FROM meetup_venues WHERE status = 'pending'"),
      safeCount("SELECT COUNT(*) AS c FROM durable_jobs WHERE status IN ('failed', 'dead')"),
      safeCount("SELECT COUNT(*) AS c FROM durable_jobs WHERE status = 'queued'"),
      safeCount("SELECT COUNT(*) AS c FROM profile_prompt_answers WHERE status = 'flagged'"),
      safeCount("SELECT COUNT(*) AS c FROM platform_feature_flags WHERE enabled = 1"),
      safeCount("SELECT COUNT(*) AS c FROM platform_experiments WHERE status = 'running'"),
    ]);

    const recentRuns = await db
      .prepare("SELECT id, worker, started_at, finished_at, status, processed, error_code FROM ecosystem_job_runs ORDER BY started_at DESC LIMIT 10")
      .all<Record<string, unknown>>()
      .then((r) => r.results || [])
      .catch(() => []);

    return json({
      generatedAt: nowIso(),
      creators: { total: creatorsTotal, verified: creatorsVerified },
      economy: { activeCurrencies: currenciesActive, activeItems: itemsActive, transactions24h: currencyTx24h },
      safety: { openIncidents, criticalIncidents, activeThreats, openModSignals, flaggedPrompts },
      governance: { openDsars, overdueDsars, activeLegalHolds, activePolicies },
      community: { activeCoupleSpaces, activeSpotlights, activeDatingPauses, publishedVenues, pendingVenues },
      platform: { activeFlags, runningExperiments, deadJobs, queuedJobs },
      recentRuns,
    }, 200, c.req.header("origin"));
  });

  // -------------------------------------------------------------------------
  // Creator Economy Operations
  // -------------------------------------------------------------------------
  app.get("/api/admin/ecosystem/creators", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const rows = await getDB().prepare(`
      SELECT cp.id, cp.uid, cp.display_name, cp.bio, cp.category, cp.is_verified, cp.is_active,
             cp.verification_tier, cp.verification_status, cp.subscriber_count, cp.monthly_earnings,
             cp.stats, cp.created_at, cp.updated_at,
             p.email, p.telegram_username, p.full_name, p.verified AS profile_verified
      FROM creator_profiles cp
      JOIN profiles p ON p.uid = cp.uid
      ORDER BY cp.created_at DESC
      LIMIT 500
    `).all<CreatorRow>();

    const creators = (rows.results || []).map((row) => {
      const stats = safeJson<Record<string, unknown> | null>(row.stats, null);
      const statsEarnings = Number(stats?.totalEarnings ?? stats?.total_earnings ?? stats?.total_earned);
      const monthly = Number(row.monthly_earnings);
      const earnings = Number.isFinite(statsEarnings) && statsEarnings > 0
        ? statsEarnings
        : Number.isFinite(monthly) ? monthly : 0;
      const isActive = row.is_active == null ? true : Number(row.is_active) === 1;
      const verified = Boolean(row.is_verified) || isVerifiedValue(row.profile_verified);
      return {
        id: row.id || row.uid,
        uid: row.uid,
        email: row.email || "",
        displayName: row.display_name || row.full_name || "",
        display_name: row.display_name || row.full_name || "",
        bio: row.bio || "",
        category: row.category || "general",
        username: row.telegram_username || "",
        verified,
        isActive,
        verificationTier: row.verification_tier || "none",
        verificationStatus: row.verification_status || (verified ? "verified" : "unverified"),
        subscriberCount: Number(row.subscriber_count || 0),
        status: isActive ? "active" : "suspended",
        totalEarnings: earnings,
        total_earnings: earnings,
        createdAt: row.created_at || "",
        updatedAt: row.updated_at || "",
      };
    });

    return json({ creators }, 200, c.req.header("origin"));
  });

  app.patch("/api/admin/ecosystem/creators/:uid", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const uid = c.req.param("uid");
    const body = (await c.req.json<{
      verified?: unknown;
      isActive?: unknown;
      verificationTier?: unknown;
      reason?: unknown;
    } | null>().catch(() => null)) ?? {};

    const db = getDB();
    const existing = await db
      .prepare("SELECT uid, display_name, is_verified, is_active, verification_tier FROM creator_profiles WHERE uid = ?")
      .bind(uid)
      .first<{ uid: string; display_name: string; is_verified: number; is_active: number | null; verification_tier: string }>();
    if (!existing) return err("Creator profile not found", 404, c.req.header("origin"));

    const nextVerified = typeof body.verified === "boolean" ? (body.verified ? 1 : 0) : existing.is_verified;
    const nextActive = typeof body.isActive === "boolean" ? (body.isActive ? 1 : 0) : (existing.is_active ?? 1);
    const allowedTiers = new Set(["none", "rising", "partner", "ambassador", "verified"]);
    const nextTier = typeof body.verificationTier === "string" && allowedTiers.has(body.verificationTier)
      ? body.verificationTier
      : nextVerified ? (existing.verification_tier === "none" ? "verified" : existing.verification_tier) : "none";
    const nextVerificationStatus = nextVerified ? "verified" : "unverified";
    const now = nowIso();

    await db.prepare(`
      UPDATE creator_profiles
      SET is_verified = ?, is_active = ?, verification_tier = ?, verification_status = ?, updated_at = ?
      WHERE uid = ?
    `).bind(nextVerified, nextActive, nextTier, nextVerificationStatus, now, uid).run();

    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "creator.update",
      targetType: "creator_profile",
      targetId: uid,
      detail: `verified=${Boolean(nextVerified)} active=${Boolean(nextActive)} tier=${nextTier}${reason ? ` · ${reason}` : ""}`,
    });

    return json({
      ok: true,
      uid,
      verified: Boolean(nextVerified),
      isActive: Boolean(nextActive),
      verificationTier: nextTier,
      verificationStatus: nextVerificationStatus,
      updatedAt: now,
    }, 200, c.req.header("origin"));
  });

  app.get("/api/admin/ecosystem/creators/:uid/ledger", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const uid = c.req.param("uid");
    const db = getDB();
    const creator = await db
      .prepare("SELECT id, uid, display_name, category, is_verified, is_active, subscriber_count, monthly_earnings FROM creator_profiles WHERE uid = ?")
      .bind(uid)
      .first<Record<string, unknown>>();
    if (!creator) return err("Creator profile not found", 404, c.req.header("origin"));

    const creatorId = String(creator.id || uid);
    const [revenue, tiers, tips] = await Promise.all([
      db.prepare("SELECT id, source, amount, platform_fee, net_amount, created_at FROM creator_revenue WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50")
        .bind(creatorId).all<Record<string, unknown>>().then((r) => r.results || []).catch(() => []),
      db.prepare("SELECT id, name, price_monthly, billing_cycle, is_active, created_at FROM creator_subscription_tiers WHERE creator_id = ? ORDER BY price_monthly ASC")
        .bind(creatorId).all<Record<string, unknown>>().then((r) => r.results || []).catch(() => []),
      db.prepare("SELECT id, creator_id, uid, amount, currency, message, is_anonymous, created_at FROM tips WHERE creator_id = ? ORDER BY created_at DESC LIMIT 30")
        .bind(creatorId).all<Record<string, unknown>>().then((r) => r.results || []).catch(() => []),
    ]);

    return json({ creator, revenue, tiers, tips }, 200, c.req.header("origin"));
  });

  // -------------------------------------------------------------------------
  // Virtual Economy & Shop Operations
  // -------------------------------------------------------------------------
  app.get("/api/admin/ecosystem/currencies", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const rows = await getDB().prepare(`
      SELECT vc.*,
             COALESCE(b.circulating, 0) AS circulating_supply,
             COALESCE(b.issued, 0) AS total_supply,
             COALESCE(b.holders, 0) AS holder_count
      FROM virtual_currencies vc
      LEFT JOIN (
        SELECT currency_id,
               SUM(balance) AS circulating,
               SUM(lifetime_earned) AS issued,
               COUNT(DISTINCT uid) AS holders
        FROM user_currency_balances
        GROUP BY currency_id
      ) b ON b.currency_id = vc.id
      ORDER BY vc.display_order ASC, vc.created_at DESC
    `).all<Record<string, unknown>>();

    return json({ currencies: rows.results || [] }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/currencies", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const body = (await c.req.json<{
      name?: unknown;
      symbol?: unknown;
      type?: unknown;
      description?: unknown;
      convertible?: unknown;
      transferable?: unknown;
    } | null>().catch(() => null)) ?? {};
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
    const symbol = typeof body.symbol === "string" ? body.symbol.trim().slice(0, 16) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 240) : "";
    if (!name) return err("name is required", 400, c.req.header("origin"));
    if (!symbol) return err("symbol is required", 400, c.req.header("origin"));

    // virtual_currencies.type is CHECKed to earned|purchased|gift on older
    // schemas; keep writes compatible with both 0107 and 0115 constraints.
    const rawType = typeof body.type === "string" ? body.type : "";
    const type = rawType === "purchased" || rawType === "gift" ? rawType : "earned";
    const convertible = body.convertible === false ? 0 : 1;
    const transferable = body.transferable === false ? 0 : 1;

    const db = getDB();
    const now = nowIso();
    const id = `curr_${crypto.randomUUID()}`;
    const code = (symbol.replace(/[^A-Za-z0-9]/g, "") || id.slice(5).replace(/-/g, "")).toUpperCase().slice(0, 16);

    const inserted = await db.prepare(`
      INSERT INTO virtual_currencies (
        id, name, symbol, type, source, code, description, decimals,
        convertible, transferable, display_order, is_active, created_at, updated_at
      )
      SELECT ?, ?, ?, ?, 'admin_ecosystem', ?, ?, 0, ?, ?,
        (SELECT COALESCE(MAX(CAST(display_order AS INTEGER)), -1) + 1 FROM virtual_currencies),
        1, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM virtual_currencies
        WHERE lower(name) = lower(?) OR symbol = ? OR upper(code) = ?
      )
    `).bind(
      id, name, symbol, type, code, description, convertible, transferable, now, now, name, symbol, code,
    ).run();
    if (!inserted.meta.changes) return err("A currency with this name, symbol, or code already exists", 409, c.req.header("origin"));

    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "economy.currency.create",
      targetType: "virtual_currency",
      targetId: id,
      detail: `${name} (${code}) ${symbol} type=${type}`,
    });

    return json({
      currency: {
        id, code, name, symbol, type, description,
        convertible: Boolean(convertible), transferable: Boolean(transferable),
        totalSupply: 0, circulatingSupply: 0,
        total_supply: 0, circulating_supply: 0,
        is_active: 1, created_at: now,
      },
    }, 201, c.req.header("origin"));
  });

  app.patch("/api/admin/ecosystem/currencies/:id", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const id = c.req.param("id");
    const body = (await c.req.json<{
      isActive?: unknown;
      convertible?: unknown;
      transferable?: unknown;
      description?: unknown;
    } | null>().catch(() => null)) ?? {};

    const db = getDB();
    const existing = await db
      .prepare("SELECT id, is_active, convertible, transferable, description FROM virtual_currencies WHERE id = ?")
      .bind(id)
      .first<{ id: string; is_active: number; convertible: number; transferable: number; description: string }>();
    if (!existing) return err("Currency not found", 404, c.req.header("origin"));

    const nextActive = typeof body.isActive === "boolean" ? (body.isActive ? 1 : 0) : existing.is_active;
    const nextConvertible = typeof body.convertible === "boolean" ? (body.convertible ? 1 : 0) : existing.convertible;
    const nextTransferable = typeof body.transferable === "boolean" ? (body.transferable ? 1 : 0) : existing.transferable;
    const nextDesc = typeof body.description === "string" ? body.description.trim().slice(0, 240) : existing.description;
    const now = nowIso();

    await db.prepare(`
      UPDATE virtual_currencies
      SET is_active = ?, convertible = ?, transferable = ?, description = ?, updated_at = ?
      WHERE id = ?
    `).bind(nextActive, nextConvertible, nextTransferable, nextDesc, now, id).run();

    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "economy.currency.update",
      targetType: "virtual_currency",
      targetId: id,
      detail: `active=${Boolean(nextActive)} convertible=${Boolean(nextConvertible)} transferable=${Boolean(nextTransferable)}`,
    });

    return json({ ok: true, id, is_active: nextActive, convertible: nextConvertible, transferable: nextTransferable }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/currencies/:id/adjust", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const currencyId = c.req.param("id");
    const body = (await c.req.json<{ uid?: unknown; amount?: unknown; reason?: unknown } | null>().catch(() => null)) ?? {};
    const targetUid = typeof body.uid === "string" ? body.uid.trim().slice(0, 128) : "";
    const amount = Math.trunc(Number(body.amount));
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 240) : "Admin adjustment";

    if (!targetUid) return err("uid is required", 400, c.req.header("origin"));
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 10_000_000) {
      return err("amount must be a non-zero integer within ±10,000,000", 400, c.req.header("origin"));
    }

    const db = getDB();
    const [currency, profile, currentBal] = await Promise.all([
      db.prepare("SELECT id, name, code FROM virtual_currencies WHERE id = ?").bind(currencyId).first<{ id: string; name: string; code: string }>(),
      db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(targetUid).first<{ uid: string }>(),
      db.prepare("SELECT balance, lifetime_earned, lifetime_spent FROM user_currency_balances WHERE uid = ? AND currency_id = ?")
        .bind(targetUid, currencyId).first<{ balance: number; lifetime_earned: number; lifetime_spent: number }>(),
    ]);
    if (!currency) return err("Currency not found", 404, c.req.header("origin"));
    if (!profile) return err("Member profile not found", 404, c.req.header("origin"));

    const balanceBefore = Number(currentBal?.balance ?? 0);
    const balanceAfter = Math.max(0, balanceBefore + amount);
    const actualDelta = balanceAfter - balanceBefore;
    if (actualDelta === 0) return err("Member balance is already zero", 409, c.req.header("origin"));

    const now = nowIso();
    const txId = `tx_${crypto.randomUUID()}`;
    const earnedInc = actualDelta > 0 ? actualDelta : 0;
    const spentInc = actualDelta < 0 ? Math.abs(actualDelta) : 0;

    await db.batch([
      db.prepare(`
        INSERT INTO user_currency_balances (uid, currency_id, balance, lifetime_earned, lifetime_spent, last_updated)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(uid, currency_id) DO UPDATE SET
          balance = MAX(0, user_currency_balances.balance + ?),
          lifetime_earned = user_currency_balances.lifetime_earned + ?,
          lifetime_spent = user_currency_balances.lifetime_spent + ?,
          last_updated = ?
      `).bind(targetUid, currencyId, balanceAfter, earnedInc, spentInc, now, actualDelta, earnedInc, spentInc, now),
      db.prepare(`
        INSERT INTO currency_transactions (
          id, uid, currency_id, amount, type, status, reference_id, reference_type,
          description, metadata, balance_before, balance_after, created_at, completed_at
        )
        VALUES (?, ?, ?, ?, 'admin', 'completed', ?, 'admin', ?, ?, ?, ?, ?, ?)
      `).bind(
        txId, targetUid, currencyId, actualDelta, admin.uid, reason,
        JSON.stringify({ actorUid: admin.uid, actorRole: admin.role }),
        balanceBefore, balanceAfter, now, now,
      ),
    ]);

    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "economy.balance.adjust",
      targetType: "user_currency_balance",
      targetId: `${targetUid}:${currencyId}`,
      detail: `${actualDelta > 0 ? "+" : ""}${actualDelta} ${currency.code} (${balanceBefore} → ${balanceAfter}) · ${reason}`,
    });

    return json({ ok: true, txId, uid: targetUid, currencyId, delta: actualDelta, balanceBefore, balanceAfter }, 200, c.req.header("origin"));
  });

  app.get("/api/admin/ecosystem/shop-items", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const rows = await getDB().prepare(`
      SELECT vi.*, vc.name AS currency_name, vc.symbol AS currency_symbol, vc.code AS currency_code
      FROM virtual_items vi
      LEFT JOIN virtual_currencies vc ON vc.id = vi.currency_id
      ORDER BY vi.display_order ASC, vi.created_at DESC
      LIMIT 200
    `).all<Record<string, unknown>>();

    return json({ items: rows.results || [] }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/shop-items", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const body = (await c.req.json<{
      sku?: unknown;
      name?: unknown;
      description?: unknown;
      category?: unknown;
      currencyId?: unknown;
      price?: unknown;
      inventory?: unknown;
      maxPerUser?: unknown;
    } | null>().catch(() => null)) ?? {};

    const name = typeof body.name === "string" ? body.name.trim().slice(0, 80) : "";
    const sku = typeof body.sku === "string" ? body.sku.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_").slice(0, 64) : "";
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 400) : "";
    const category = typeof body.category === "string" && VIRTUAL_ITEM_CATEGORIES.has(body.category) ? body.category : "consumable";
    const currencyId = typeof body.currencyId === "string" ? body.currencyId.trim() : "";
    const price = Math.trunc(Number(body.price));
    const inventory = body.inventory == null ? -1 : Math.trunc(Number(body.inventory));
    const maxPerUser = body.maxPerUser == null ? null : Math.max(1, Math.trunc(Number(body.maxPerUser)));

    if (!name || !sku || !currencyId || !Number.isFinite(price) || price < 1) {
      return err("name, sku, currencyId, and positive price are required", 400, c.req.header("origin"));
    }

    const db = getDB();
    const currency = await db.prepare("SELECT id FROM virtual_currencies WHERE id = ?").bind(currencyId).first();
    if (!currency) return err("Selected currency does not exist", 400, c.req.header("origin"));

    const id = `item_${crypto.randomUUID()}`;
    const now = nowIso();
    const inserted = await db.prepare(`
      INSERT INTO virtual_items (
        id, sku, name, description, category, currency_id, price, inventory,
        max_per_user, metadata, tags, is_active, is_limited, display_order, created_at, updated_at
      )
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, 1, ?,
        (SELECT COALESCE(MAX(display_order), -1) + 1 FROM virtual_items), ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM virtual_items WHERE lower(sku) = lower(?))
    `).bind(
      id, sku, name, description, category, currencyId, price, inventory,
      maxPerUser, category, inventory >= 0 ? 1 : 0, now, now, sku,
    ).run();

    if (!inserted.meta.changes) return err("An item with this SKU already exists", 409, c.req.header("origin"));

    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "economy.item.create",
      targetType: "virtual_item",
      targetId: id,
      detail: `${name} (${sku}) price=${price} category=${category}`,
    });

    return json({ ok: true, id, sku, name, category, currencyId, price, inventory }, 201, c.req.header("origin"));
  });

  app.patch("/api/admin/ecosystem/shop-items/:id", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const id = c.req.param("id");
    const body = (await c.req.json<{ isActive?: unknown; price?: unknown; inventory?: unknown } | null>().catch(() => null)) ?? {};
    const db = getDB();
    const existing = await db.prepare("SELECT id, is_active, price, inventory FROM virtual_items WHERE id = ?")
      .bind(id).first<{ id: string; is_active: number; price: number; inventory: number }>();
    if (!existing) return err("Shop item not found", 404, c.req.header("origin"));

    const nextActive = typeof body.isActive === "boolean" ? (body.isActive ? 1 : 0) : existing.is_active;
    const nextPrice = typeof body.price === "number" && Number.isFinite(body.price) && body.price >= 1 ? Math.trunc(body.price) : existing.price;
    const nextInventory = typeof body.inventory === "number" && Number.isFinite(body.inventory) ? Math.trunc(body.inventory) : existing.inventory;

    await db.prepare("UPDATE virtual_items SET is_active = ?, price = ?, inventory = ?, updated_at = ? WHERE id = ?")
      .bind(nextActive, nextPrice, nextInventory, nowIso(), id).run();

    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "economy.item.update",
      targetType: "virtual_item",
      targetId: id,
      detail: `active=${Boolean(nextActive)} price=${nextPrice} inventory=${nextInventory}`,
    });

    return json({ ok: true, id, is_active: nextActive, price: nextPrice, inventory: nextInventory }, 200, c.req.header("origin"));
  });

  // -------------------------------------------------------------------------
  // Worker Reliability & On-Demand Operations
  // -------------------------------------------------------------------------
  app.get("/api/admin/ecosystem/billing-reconciliation", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));
    const db = getDB();
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    const [unclaimed, orphaned, pending, reviews] = await Promise.all([
      db.prepare(`SELECT p.id,p.uid,p.rzp_payment_id AS payment_id,p.plan_id,p.created_at
        FROM payments p LEFT JOIN payment_fulfillments f ON f.payment_id=p.rzp_payment_id
        WHERE COALESCE(p.provider,'razorpay')='razorpay' AND p.status='captured'
          AND p.rzp_payment_id IS NOT NULL AND p.rzp_payment_id<>'' AND f.payment_id IS NULL
        ORDER BY p.created_at DESC LIMIT 100`).all<Record<string, unknown>>(),
      db.prepare(`SELECT f.payment_id,f.uid,f.plan_id,f.created_at FROM payment_fulfillments f
        WHERE NOT EXISTS(SELECT 1 FROM payments p WHERE p.rzp_payment_id=f.payment_id)
        ORDER BY f.created_at DESC LIMIT 100`).all<Record<string, unknown>>(),
      db.prepare(`SELECT id,uid,plan_id,created_at FROM payments WHERE (provider='revenuecat' OR substr(id,1,3)='rc_')
        AND status='pending' AND datetime(created_at)<datetime(?) ORDER BY created_at DESC LIMIT 100`)
        .bind(stale).all<Record<string, unknown>>(),
      db.prepare("SELECT id,uid,provider,plan_id,reason,created_at FROM subscription_billing_reviews WHERE status='open' ORDER BY created_at DESC LIMIT 100")
        .all<Record<string, unknown>>(),
    ]);
    // Historical discrepancies require provider and entitlement review. Never
    // automatically grant a second term based on a missing legacy record.
    return json({ capturedWithoutClaim: unclaimed.results || [], claimWithoutLedger: orphaned.results || [],
      staleStoreClaims: pending.results || [], subscriptionReviews: reviews.results || [], checkedAt: nowIso(), limitPerCategory: 100 }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/billing-reconciliation/reviews/:id/resolve", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));
    const body = await c.req.json().catch(() => null) as { note?: unknown } | null;
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (note.length < 5 || note.length > 1000) return err("A review note of 5 to 1000 characters is required", 400, c.req.header("origin"));
    const id = c.req.param("id");
    const db = getDB();
    const result = await db.prepare(`UPDATE subscription_billing_reviews SET status='reviewed',reviewed_at=?,reviewed_by=?,review_note=?
      WHERE id=? AND status='open'`).bind(nowIso(), admin.uid, note, id).run();
    if (Number(result.meta?.changes) !== 1) return err("Open review not found", 404, c.req.header("origin"));
    await recordAudit(db, { actorUid: admin.uid, actorRole: admin.role, action: "billing.subscription.review",
      targetType: "subscription_billing_review", targetId: id, detail: note });
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  app.get("/api/admin/ecosystem/worker-runs", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));
    const rawLimit = Number(c.req.query("limit") || 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 50;
    const before = c.req.query("before") || "";
    const beforeId = c.req.query("beforeId") || "";
    const status = c.req.query("status") || "";
    if ((before || beforeId) && (!before || !Number.isFinite(Date.parse(before)) || before.length > 40 || !beforeId || beforeId.length > 128)) {
      return err("Invalid run cursor", 400, c.req.header("origin"));
    }
    if (status && !["running", "ok", "degraded", "failed"].includes(status)) return err("Invalid run status", 400, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT id,worker,started_at,finished_at,status,processed,error_code,details_json
      FROM ecosystem_job_runs WHERE (?='' OR status=?)
      AND (?='' OR started_at<? OR (started_at=? AND id<?))
      ORDER BY started_at DESC,id DESC LIMIT ?`)
      .bind(status, status, before, before, before, beforeId, limit + 1).all<Record<string, unknown>>();
    const found = rows.results || [];
    const runs = found.slice(0, limit);
    const last = runs[runs.length - 1];
    return json({ runs, next: found.length > limit && last ? { before: last.started_at, beforeId: last.id } : null }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/workers/run", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const body = (await c.req.json<{ worker?: unknown } | null>().catch(() => null)) ?? {};
    const worker = (typeof body.worker === "string" ? body.worker.trim() : "all") as EcosystemWorkerKey;
    if (!WORKER_KEYS.has(worker)) {
      return err("Invalid worker key", 400, c.req.header("origin"));
    }

    const result = await runSingleEcosystemWorker(worker);
    await recordAudit(getDB(), {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "ecosystem.worker.run",
      targetType: "ecosystem_worker",
      targetId: worker,
      detail: `status=${result.status} processed=${result.processed}`,
    });

    return json({ ok: result.status !== "failed" && result.status !== "busy", ...result }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/reliability/retry-all", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const db = getDB();
    const requeued = retryDurableJobs();
    await recordAudit(db, {
      actorUid: admin.uid,
      actorRole: admin.role,
      action: "durable_job_retry_all",
      targetType: "durable_jobs",
      targetId: "all",
      detail: `requeued=${requeued}`,
    });

    return json({ ok: true, requeued }, 200, c.req.header("origin"));
  });

  // -------------------------------------------------------------------------
  // Member 360 Ecosystem Telemetry (for Admin UserDrawer)
  // -------------------------------------------------------------------------
  app.get("/api/admin/ecosystem/user-360/:uid", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const uid = c.req.param("uid");
    const db = getDB();
    if (!(await db.prepare("SELECT 1 FROM profiles WHERE uid=?").bind(uid).first())) {
      return err("Member not found", 404, c.req.header("origin"));
    }
    if (["privacy.read", "safety.read", "economy.read"].some((permission) => admin.permissions.includes(permission))) {
      await db.prepare(`INSERT INTO admin_audit_log(actor_uid,actor_role,action,target_type,target_id,detail,created_at)
        VALUES(?,?,'member_360_read','user',?,'Sensitive telemetry accessed',?)`)
        .bind(admin.uid, admin.role, uid, nowIso()).run();
    }
    const unavailableSections: string[] = [];
    const restrictedSections: string[] = [];
    const section = async <T>(name: string, fallback: T, load: () => Promise<T>, permission?: string): Promise<T> => {
      if (permission && !admin.permissions.includes(permission)) {
        restrictedSections.push(name);
        return fallback;
      }
      try { return await load(); } catch {
        unavailableSections.push(name);
        return fallback;
      }
    };

    const [
      trust,
      balances,
      spotlight,
      datingPause,
      creator,
      consent,
      incidents,
      dsars,
    ] = await Promise.all([
      section("trust", null as Record<string, unknown> | null, () => db.prepare(`SELECT score,
        COALESCE(overall_score,score) AS overall_score,COALESCE(tier,level) AS tier,risk_level,last_updated
        FROM trust_scores WHERE uid=? OR user_id=? ORDER BY last_updated DESC LIMIT 1`)
        .bind(uid, uid).first<Record<string, unknown>>(), "safety.read"),
      section("balances", [] as Record<string, unknown>[], () => db.prepare(`
        SELECT ucb.currency_id, ucb.balance, ucb.lifetime_earned, ucb.lifetime_spent,
               vc.code, vc.name, vc.symbol
        FROM user_currency_balances ucb
        JOIN virtual_currencies vc ON vc.id = ucb.currency_id
        WHERE ucb.uid = ?
      `).bind(uid).all<Record<string, unknown>>().then((r) => r.results || []), "economy.read"),
      section("spotlight", [] as Record<string, unknown>[], () => db.prepare("SELECT id, source, status, duration_min, impressions, taps, started_at, ends_at FROM spotlight_sessions WHERE uid = ? ORDER BY started_at DESC LIMIT 3")
        .bind(uid).all<Record<string, unknown>>().then((r) => r.results || [])),
      section("datingPause", [] as Record<string, unknown>[], () => db.prepare("SELECT id, status, duration_days, starts_at, ends_at FROM dating_pauses WHERE uid = ? ORDER BY created_at DESC LIMIT 3")
        .bind(uid).all<Record<string, unknown>>().then((r) => r.results || [])),
      section("creator", null as Record<string, unknown> | null, () => db.prepare(`SELECT id, display_name,
        COALESCE(category, json_extract(categories,'$[0]')) AS category, is_verified, is_active, subscriber_count
        ${admin.permissions.includes("economy.read") ? ", monthly_earnings" : ""} FROM creator_profiles WHERE uid = ?`)
        .bind(uid).first<Record<string, unknown>>()),
      section("consent", null as Record<string, unknown> | null, () => db.prepare("SELECT data_processing, marketing_emails, push_notifications, location_tracking, analytics, ai_profiling, third_party_sharing, updated_at FROM consent_preferences WHERE uid = ?")
        .bind(uid).first<Record<string, unknown>>(), "privacy.read"),
      section("incidents", [] as Record<string, unknown>[], () => db.prepare("SELECT id, type, severity, status, created_at FROM safety_incidents WHERE reported_uid = ? OR reporter_uid = ? ORDER BY created_at DESC LIMIT 5")
        .bind(uid, uid).all<Record<string, unknown>>().then((r) => r.results || []), "safety.read"),
      section("dsars", [] as Record<string, unknown>[], () => db.prepare("SELECT id, request_type, status, priority, sla_deadline, created_at FROM dsar_requests WHERE uid = ? ORDER BY created_at DESC LIMIT 5")
        .bind(uid).all<Record<string, unknown>>().then((r) => r.results || []), "privacy.read"),
    ]);

    return c.json({
      uid,
      trust,
      balances,
      spotlight,
      datingPause,
      creator,
      consent,
      incidents,
      dsars,
      restrictedSections,
      unavailableSections,
    }, 200, { "Cache-Control": "no-store" });
  });
}
