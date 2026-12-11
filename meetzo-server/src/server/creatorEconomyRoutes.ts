/**
 * Creator Economy Routes
 * Creator profiles, subscription tiers, content monetization, tipping, payouts.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerCreatorEconomyRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // List creators
  app.get("/api/creators", async (c) => {
    const category = c.req.query("category");
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 50);
    const offset = parseInt(c.req.query("offset") || "0");
    const query = `SELECT * FROM creator_profiles WHERE is_active = 1${category ? " AND category = ?" : ""} ORDER BY monthly_earnings DESC LIMIT ? OFFSET ?`;
    const params: unknown[] = category ? [category, limit, offset] : [limit, offset];
    const rows = await getDB().prepare(query).bind(...params).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Get creator profile
  app.get("/api/creators/:id", async (c) => {
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM creator_profiles WHERE id = ? AND is_active = 1`).bind(id).first();
    if (!row) return err("Creator not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Create/update creator profile (self)
  app.post("/api/creators/profile", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { display_name, bio, category, settings } = body;
    if (!display_name || !category) return err("display_name and category required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `creator_${uid}_${Date.now()}`;
    // bio is TEXT NOT NULL in the canonical schema (0100) but optional in this
    // API — binding NULL made every bio-less profile creation fail with a
    // constraint error (500). Bind "" and, on conflict, keep the stored bio
    // when the caller did not send one.
    await getDB().prepare(`
      INSERT INTO creator_profiles (id, uid, display_name, bio, category, settings, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        display_name=excluded.display_name,
        bio=CASE WHEN excluded.bio = '' THEN creator_profiles.bio ELSE excluded.bio END,
        category=excluded.category,
        settings=excluded.settings, updated_at=excluded.updated_at
    `).bind(id, uid, display_name, typeof bio === "string" ? bio : "", category, JSON.stringify(settings || {}), now, now).run();

    const row = await getDB().prepare(`SELECT * FROM creator_profiles WHERE uid = ?`).bind(uid).first();
    return json(row, 200, c.req.header("origin"));
  });

  // Creator subscription tiers
  app.get("/api/creators/:creatorId/tiers", async (c) => {
    const creatorId = c.req.param("creatorId");
    const rows = await getDB().prepare(`SELECT * FROM creator_subscription_tiers WHERE creator_id = ? AND is_active = 1 ORDER BY price_monthly ASC`).bind(creatorId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/creators/tiers", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { creator_id, name, price_monthly, billing_cycle, benefits, subscriber_limit } = body;
    if (!creator_id || !name || price_monthly === undefined) return err("creator_id, name, price_monthly required", 400, c.req.header("origin"));

    const creator = await getDB().prepare(`SELECT * FROM creator_profiles WHERE id = ? AND uid = ?`).bind(creator_id, uid).first();
    if (!creator) return err("Creator profile not found or not owned by you", 404, c.req.header("origin"));

    const now = nowIso();
    const id = `tier_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO creator_subscription_tiers (id, creator_id, name, price_monthly, billing_cycle, benefits, subscriber_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, creator_id, name, price_monthly, billing_cycle || 'monthly', JSON.stringify(benefits || []), subscriber_limit || null, now, now).run();
    return json({ id, creator_id, name, price_monthly, created_at: now }, 201, c.req.header("origin"));
  });

  // Creator content
  app.get("/api/creators/:creatorId/content", async (c) => {
    const creatorId = c.req.param("creatorId");
    const rows = await getDB().prepare(`SELECT * FROM creator_content WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50`).bind(creatorId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/creators/content", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { creator_id, title, content_type, content_url, tier_required, is_scheduled, scheduled_at, expires_at } = body;
    if (!creator_id || !title || !content_type || !content_url) return err("creator_id, title, content_type, content_url required", 400, c.req.header("origin"));

    const creator = await getDB().prepare(`SELECT * FROM creator_profiles WHERE id = ? AND uid = ?`).bind(creator_id, uid).first();
    if (!creator) return err("Creator profile not found or not owned by you", 404, c.req.header("origin"));

    const now = nowIso();
    const id = `content_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO creator_content (id, creator_id, title, content_type, content_url, tier_required, is_scheduled, scheduled_at, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, creator_id, title, content_type, content_url, tier_required || null, is_scheduled ? 1 : 0, scheduled_at || null, expires_at || null, now, now).run();
    return json({ id, creator_id, title, created_at: now }, 201, c.req.header("origin"));
  });

  // Subscribe to creator
  app.post("/api/creators/subscribe", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { creator_id, tier_id } = body;
    if (!creator_id || !tier_id) return err("creator_id and tier_id required", 400, c.req.header("origin"));

    const tier = await getDB().prepare(`SELECT * FROM creator_subscription_tiers WHERE id = ? AND creator_id = ?`).bind(tier_id, creator_id).first();
    if (!tier) return err("Tier not found", 404, c.req.header("origin"));

    const now = nowIso();
    const id = `sub_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO subscriptions (id, creator_id, uid, tier_id, status, started_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
      ON CONFLICT(creator_id, uid, tier_id) DO UPDATE SET status = 'active', started_at = excluded.started_at, updated_at = excluded.updated_at
    `).bind(id, creator_id, uid, tier_id, now, now, now).run();

    await getDB().prepare(`UPDATE creator_profiles SET subscriber_count = subscriber_count + 1 WHERE id = ?`).bind(creator_id).run();

    return json({ id, creator_id, uid, tier_id, status: 'active', started_at: now }, 201, c.req.header("origin"));
  });

  // Tip creator
  app.post("/api/creators/tip", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { creator_id, amount, currency, message, is_anonymous, content_id } = body;
    if (!creator_id || !amount) return err("creator_id and amount required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `tip_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO tips (id, creator_id, uid, amount, currency, message, is_anonymous, content_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, creator_id, uid, amount, currency || 'USD', message || null, is_anonymous ? 1 : 0, content_id || null, now).run();

    await getDB().prepare(`
      INSERT INTO creator_revenue (id, creator_id, source, amount, platform_fee, net_amount, created_at)
      VALUES (?, ?, 'tip', ?, ?, ?, ?)
    `).bind(`rev_${Date.now()}`, creator_id, amount, Math.round(amount * 0.15 * 100) / 100, Math.round(amount * 0.85 * 100) / 100, now).run();

    await getDB().prepare(`UPDATE creator_profiles SET monthly_earnings = monthly_earnings + ? WHERE id = ?`).bind(amount, creator_id).run();

    return json({ id, creator_id, amount, created_at: now }, 201, c.req.header("origin"));
  });

  // Creator earnings
  app.get("/api/creators/:creatorId/earnings", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const creatorId = c.req.param("creatorId");
    const creator = await getDB().prepare(`SELECT * FROM creator_profiles WHERE id = ? AND uid = ?`).bind(creatorId, uid).first();
    if (!creator) return err("Creator profile not found or not owned by you", 404, c.req.header("origin"));

    const rows = await getDB().prepare(`SELECT * FROM creator_revenue WHERE creator_id = ? ORDER BY created_at DESC LIMIT 50`).bind(creatorId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Creator analytics
  app.get("/api/creators/:creatorId/analytics", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const creatorId = c.req.param("creatorId");
    const creator = await getDB().prepare(`SELECT * FROM creator_profiles WHERE id = ? AND uid = ?`).bind(creatorId, uid).first();
    if (!creator) return err("Creator profile not found or not owned by you", 404, c.req.header("origin"));

    const today = new Date().toISOString().slice(0, 10);
    const row = await getDB().prepare(`SELECT * FROM creator_analytics_cache WHERE creator_id = ? AND date = ?`).bind(creatorId, today).first();
    return json(row || { creator_id: creatorId, date: today, revenue: 0, subscribers: 0, views: 0, tips: 0, churn_rate: 0 }, 200, c.req.header("origin"));
  });
}
