/**
 * Smart Date Planner Routes
 * AI-powered date planning, venue suggestions, itinerary, reservations.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerSmartDatePlannerRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // List date plans (self)
  app.get("/api/dates/plans", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM date_plans WHERE uid_a = ? OR uid_b = ? ORDER BY planned_date DESC LIMIT 50`).bind(uid, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Get date plan
  app.get("/api/dates/plans/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM date_plans WHERE id = ? AND (uid_a = ? OR uid_b = ?)`).bind(id, uid, uid).first();
    if (!row) return err("Date plan not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Create date plan
  app.post("/api/dates/plans", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `date:plan:${uid}`, 20, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({}));
    const { uid_b, title, description, planned_date, planned_time, location, venue_type, budget_range, ai_suggestions, itinerary } = body;
    if (!uid_b || !title || !planned_date || !planned_time) return err("uid_b, title, planned_date, planned_time required", 400, c.req.header("origin"));
    if (uid_b === uid) return err("Cannot plan a date with yourself", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `dateplan_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO date_plans (id, uid_a, uid_b, title, description, planned_date, planned_time, location, venue_type, budget_range, planner_uid, ai_suggestions, itinerary, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?)
    `).bind(id, uid, uid_b, title, description || null, planned_date, planned_time, location || null, venue_type || null, budget_range || null, uid, JSON.stringify(ai_suggestions || []), JSON.stringify(itinerary || []), now, now).run();
    return json({ id, uid_a: uid, uid_b, title, planned_date, status: 'planned', created_at: now }, 201, c.req.header("origin"));
  });

  // Accept/decline date plan
  app.post("/api/dates/plans/:id/respond", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { accept } = body;
    const id = c.req.param("id");
    const plan = await getDB().prepare(`SELECT * FROM date_plans WHERE id = ? AND uid_b = ?`).bind(id, uid).first();
    if (!plan) return err("Date plan not found or not yours to respond to", 404, c.req.header("origin"));

    const status = accept ? 'confirmed' : 'declined';
    const now = nowIso();
    await getDB().prepare(`UPDATE date_plans SET status = ?, updated_at = ?, accepted_at = COALESCE(accepted_at, ?) WHERE id = ?`).bind(status, now, accept ? now : null, id).run();
    return json({ id, status, responded_at: now }, 200, c.req.header("origin"));
  });

  // Update date plan
  app.patch("/api/dates/plans/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const id = c.req.param("id");
    const plan = await getDB().prepare(`SELECT * FROM date_plans WHERE id = ? AND planner_uid = ?`).bind(id, uid).first();
    if (!plan) return err("Date plan not found or not yours to edit", 404, c.req.header("origin"));

    const fields: string[] = [];
    const params: unknown[] = [];
    for (const [key, val] of Object.entries(body)) {
      if (['title','description','planned_date','planned_time','location','venue_type','budget_range','ai_suggestions','itinerary','reservation_details','weather_forecast'].includes(key)) {
        fields.push(`${key} = ?`);
        params.push(typeof val === 'object' ? JSON.stringify(val) : val);
      }
    }
    if (fields.length === 0) return err("No updatable fields", 400, c.req.header("origin"));
    params.push(nowIso(), id);
    await getDB().prepare(`UPDATE date_plans SET ${fields.join(', ')}, updated_at = ? WHERE id = ?`).bind(...params).run();
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  // Date venues (public catalog)
  app.get("/api/dates/venues", async (c) => {
    const city = c.req.query("city");
    const venue_type = c.req.query("venue_type");
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const query = `SELECT * FROM date_venues${city && venue_type ? " WHERE city = ? AND venue_type = ?" : city ? " WHERE city = ?" : venue_type ? " WHERE venue_type = ?" : ""} ORDER BY rating DESC LIMIT ?`;
    const params: unknown[] = [];
    if (city && venue_type) { params.push(city, venue_type); } else if (city) { params.push(city); } else if (venue_type) { params.push(venue_type); }
    params.push(limit);
    const rows = await getDB().prepare(query).bind(...params).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/dates/venues", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { name, venue_type, address, city, country, latitude, longitude, price_range, rating, phone, website, hours, amenities } = body;
    if (!name || !venue_type || !address || !city) return err("name, venue_type, address, city required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `venue_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO date_venues (id, name, venue_type, address, city, country, latitude, longitude, price_range, rating, phone, website, hours, amenities, is_date_friendly, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).bind(id, name, venue_type, address, city, country || null, latitude || null, longitude || null, price_range || '$$', rating || null, phone || null, website || null, JSON.stringify(hours || []), JSON.stringify(amenities || []), now, now).run();
    return json({ id, name, created_at: now }, 201, c.req.header("origin"));
  });
}
