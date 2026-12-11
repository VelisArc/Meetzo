/**
 * Admin ecosystem endpoints the web admin console calls:
 *   GET  /api/admin/ecosystem/creators   (CreatorDashboard)
 *   POST /api/admin/ecosystem/currencies (VirtualEconomyDashboard)
 *
 * These lived in the removed ecosystemUnified module. Reads accept any
 * admin role; creating a currency requires the admin role (mirrors the
 * mutate rule in ecosystem.ts requireAdmin). Currency creation writes the
 * real virtual_currencies table that GET /api/economy/currencies reads
 * (its extra columns came from 0135_schema_reconciliation and
 * 0140_ecosystem_catalog_seed).
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, err, json, type AppVariables } from "./env.js";
import { requireAdminAccess } from "./adminAccess.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

function isVerifiedValue(value: unknown): boolean {
  return value === 1 || value === true || value === "1" || value === "verified" || value === "verified_photo";
}

interface CreatorRow {
  uid: string;
  display_name: string;
  is_verified: number;
  stats: string;
  email: string | null;
  telegram_username: string | null;
  profile_verified: unknown;
  full_name: string | null;
}

export function registerAdminEcosystemRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/admin/ecosystem/creators", async (c: AppContext) => {
    const admin = await requireAdminAccess(c);
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const rows = await getDB().prepare(`
      SELECT cp.uid, cp.display_name, cp.is_verified, cp.stats,
             p.email, p.telegram_username, p.full_name, p.verified AS profile_verified
      FROM creator_profiles cp
      JOIN profiles p ON p.uid = cp.uid
      ORDER BY cp.created_at DESC
      LIMIT 500
    `).all<CreatorRow>();

    const creators = (rows.results || []).map((row) => {
      const stats = safeJson<Record<string, unknown> | null>(row.stats, null);
      const totalEarnings = Number(stats?.totalEarnings ?? stats?.total_earnings ?? stats?.total_earned);
      const earnings = Number.isFinite(totalEarnings) ? totalEarnings : 0;
      return {
        id: row.uid,
        uid: row.uid,
        email: row.email || "",
        displayName: row.display_name || row.full_name || "",
        display_name: row.display_name || row.full_name || "",
        username: row.telegram_username || "",
        verified: Boolean(row.is_verified) || isVerifiedValue(row.profile_verified),
        status: "active",
        totalEarnings: earnings,
        total_earnings: earnings,
      };
    });

    return json({ creators }, 200, c.req.header("origin"));
  });

  app.post("/api/admin/ecosystem/currencies", async (c: AppContext) => {
    const admin = await requireAdminAccess(c, "admin");
    if (!admin) return err("Admin access required", 403, c.req.header("origin"));

    const body = (await c.req.json<{ name?: unknown; symbol?: unknown; type?: unknown } | null>().catch(() => null)) ?? {};
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
    const symbol = typeof body.symbol === "string" ? body.symbol.trim().slice(0, 16) : "";
    if (!name) return err("name is required", 400, c.req.header("origin"));
    if (!symbol) return err("symbol is required", 400, c.req.header("origin"));

    // virtual_currencies.type is CHECKed to earned|purchased|gift; the
    // dashboard sends "virtual", which maps to a generally earned currency.
    const rawType = typeof body.type === "string" ? body.type : "";
    const type = rawType === "purchased" || rawType === "gift" ? rawType : "earned";

    const db = getDB();
    const now = nowIso();
    const id = `curr_${crypto.randomUUID()}`;
    const code = (symbol.replace(/[^A-Za-z0-9]/g, "") || id.slice(5).replace(/-/g, "")).toUpperCase().slice(0, 16);

    // Check duplicates and allocate the next display position in the same write.
    const inserted = await db.prepare(`
      INSERT INTO virtual_currencies (
        id, name, symbol, type, source, code, description, decimals,
        convertible, transferable, display_order, is_active, created_at, updated_at
      )
      SELECT ?, ?, ?, ?, 'admin_ecosystem', ?, '', 0, 1, 1,
        (SELECT COALESCE(MAX(CAST(display_order AS INTEGER)), -1) + 1 FROM virtual_currencies),
        1, ?, ?
      WHERE NOT EXISTS (
        SELECT 1 FROM virtual_currencies
        WHERE lower(name) = lower(?) OR symbol = ? OR upper(code) = ?
      )
    `).bind(
      id, name, symbol, type, code, now, now, name, symbol, code,
    ).run();
    if (!inserted.meta.changes) return err("A currency with this name, symbol, or code already exists", 409, c.req.header("origin"));

    return json({
      currency: {
        id, code, name, symbol, type,
        totalSupply: 0, circulatingSupply: 0,
        total_supply: 0, circulating_supply: 0,
        is_active: 1, created_at: now,
      },
    }, 201, c.req.header("origin"));
  });
}
