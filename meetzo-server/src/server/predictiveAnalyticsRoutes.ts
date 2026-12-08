/**
 * Predictive Analytics Routes
 * Churn prediction, match success, revenue forecasting, engagement, LTV.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, err, json } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requirePermission } from "./adminAccess.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerPredictiveAnalyticsRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  const requireAnalyticsPermission = async (c: Context, permission: "analytics.read" | "analytics.write") => {
    const admin = await requirePermission(c as Context<{ Variables: import("./env.js").AppVariables }>, permission);
    return admin;
  };

  app.get("/api/analytics/churn", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM churn_predictions WHERE uid = ? ORDER BY created_at DESC LIMIT 1`).bind(uid).first();
    if (!row) return err("No churn prediction is available", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/match-prediction/:uidB", async (c) => {
    const uidA = requireAuth(c);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const uidB = c.req.param("uidB");
    if (!uidB || uidB === uidA) return err("A different matched user is required", 400, c.req.header("origin"));
    const match = await getDB().prepare(`
      SELECT id FROM matches
      WHERE EXISTS (SELECT 1 FROM json_each(matches.users) WHERE value = ?)
        AND EXISTS (SELECT 1 FROM json_each(matches.users) WHERE value = ?)
      LIMIT 1
    `).bind(uidA, uidB).first();
    if (!match) return err("Match prediction is available only for existing matches", 404, c.req.header("origin"));
    const row = await getDB().prepare(`
      SELECT * FROM match_predictions
      WHERE (uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?)
      ORDER BY created_at DESC LIMIT 1
    `).bind(uidA, uidB, uidB, uidA).first();
    if (!row) return err("No match prediction is available", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/revenue-forecast", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.read");
    if (!admin) return err("Analytics access required", 403, c.req.header("origin"));
    const period = c.req.query("period") || 'monthly';
    if (!["daily", "weekly", "monthly", "quarterly", "yearly"].includes(period)) return err("Invalid forecast period", 400, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM revenue_forecasts WHERE period = ? ORDER BY forecast_date DESC LIMIT 12`).bind(period).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/analytics/engagement", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM engagement_predictions WHERE uid = ? ORDER BY created_at DESC LIMIT 1`).bind(uid).first();
    if (!row) return err("No engagement prediction is available", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/ltv", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM ltv_predictions WHERE uid = ? ORDER BY created_at DESC LIMIT 1`).bind(uid).first();
    if (!row) return err("No lifetime value prediction is available", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.get("/api/analytics/ab-test-predictions/:experimentId", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.read");
    if (!admin) return err("Analytics access required", 403, c.req.header("origin"));
    const experimentId = c.req.param("experimentId");
    const rows = await getDB().prepare(`SELECT * FROM ab_test_predictions WHERE experiment_id = ? ORDER BY created_at DESC`).bind(experimentId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/analytics/revenue-event", async (c) => {
    const admin = await requireAnalyticsPermission(c, "analytics.write");
    if (!admin) return err("Analytics write access required", 403, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { source, amount, currency } = body;
    if (typeof source !== "string" || !/^[a-z][a-z0-9_.-]{0,63}$/i.test(source)) return err("A valid source is required", 400, c.req.header("origin"));
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) return err("Amount must be a finite number between 0 and 1000000000", 400, c.req.header("origin"));
    const normalizedCurrency = typeof currency === "string" ? currency.toUpperCase() : "USD";
    if (!/^[A-Z]{3}$/.test(normalizedCurrency)) return err("Currency must be a three-letter code", 400, c.req.header("origin"));
    const id = `rev_event_${crypto.randomUUID()}`;
    await getDB().prepare(`INSERT INTO revenue_events (id, uid, source, amount, currency, created_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(id, admin.uid, source, amount, normalizedCurrency, nowIso()).run();
    return json({ ok: true, id }, 201, c.req.header("origin"));
  });
}
