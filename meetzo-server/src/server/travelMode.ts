/**
 * Travel Mode Routes
 * Location-based match expansion, travel planning, trip safety.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerTravelModeRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Get travel profile
  app.get("/api/travel/profile", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM travel_profiles WHERE uid = ?`).bind(uid).first();
    if (!row) return json({ uid, travel_mode: 0, privacy_level: 'city', auto_expand_matches: 1 }, 200, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Set travel profile
  app.post("/api/travel/profile", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { home_city, home_country, current_city, current_country, travel_mode, travel_start_date, travel_end_date, destination_cities, privacy_level, auto_expand_matches } = body;
    const now = nowIso();
    await getDB().prepare(`
      INSERT INTO travel_profiles (id, uid, home_city, home_country, current_city, current_country, travel_mode, travel_start_date, travel_end_date, destination_cities, privacy_level, auto_expand_matches, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        home_city=excluded.home_city, home_country=excluded.home_country,
        current_city=excluded.current_city, current_country=excluded.current_country,
        travel_mode=excluded.travel_mode, travel_start_date=excluded.travel_start_date,
        travel_end_date=excluded.travel_end_date, destination_cities=excluded.destination_cities,
        privacy_level=excluded.privacy_level, auto_expand_matches=excluded.auto_expand_matches,
        updated_at=excluded.updated_at
    `).bind(`travel_${uid}`, uid, home_city || null, home_country || null, current_city || null, current_country || null,
      travel_mode !== undefined ? travel_mode : 0, travel_start_date || null, travel_end_date || null,
      JSON.stringify(destination_cities || []), privacy_level || 'city', auto_expand_matches !== undefined ? auto_expand_matches : 1, now, now).run();
    const row = await getDB().prepare(`SELECT * FROM travel_profiles WHERE uid = ?`).bind(uid).first();
    return json(row, 200, c.req.header("origin"));
  });

  // List trips
  app.get("/api/travel/trips", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM travel_trips WHERE uid = ? ORDER BY start_date DESC`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Create trip
  app.post("/api/travel/trips", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { title, destination_city, destination_country, start_date, end_date, purpose, is_public, companion_uids, notes } = body;
    if (!title || !destination_city || !start_date || !end_date) return err("title, destination_city, start_date, end_date required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `trip_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO travel_trips (id, uid, title, destination_city, destination_country, start_date, end_date, purpose, status, is_public, companion_uids, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?, ?, ?, ?)
    `).bind(id, uid, title, destination_city, destination_country, start_date, end_date, purpose || 'leisure', is_public ? 1 : 0, JSON.stringify(companion_uids || []), notes || null, now, now).run();
    return json({ id, uid, title, destination_city, status: 'planned', created_at: now }, 201, c.req.header("origin"));
  });

  // Get trip
  app.get("/api/travel/trips/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first();
    if (!row) return err("Trip not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Safety alerts for trip
  app.get("/api/travel/trips/:id/alerts", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const rows = await getDB().prepare(`SELECT * FROM travel_safety_alerts WHERE trip_id = ? AND uid = ? ORDER BY created_at DESC`).bind(id, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/travel/trips/:id/alerts", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { alert_type, severity, title, description, source, expires_at } = body;
    const id = c.req.param("id");
    if (!alert_type || !title) return err("alert_type and title required", 400, c.req.header("origin"));

    const now = nowIso();
    const alertId = `alert_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO travel_safety_alerts (id, trip_id, uid, alert_type, severity, title, description, source, expires_at, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).bind(alertId, id, uid, alert_type, severity || 'medium', title, description || null, source || 'system', expires_at || null, now).run();
    return json({ id: alertId, trip_id: id, created_at: now }, 201, c.req.header("origin"));
  });

  // Mark alert read
  app.patch("/api/travel/alerts/:id/read", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    await getDB().prepare(`UPDATE travel_safety_alerts SET is_read = 1 WHERE id = ? AND uid = ?`).bind(id, uid).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });
}
