/**
 * Relationship Health Routes
 * Health assessments, conflicts, intimacy, goals, check-ins, insights, couples.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerRelationshipHealthRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Create couple
  app.post("/api/relationship/couple", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { uid_b } = body;
    if (!uid_b) return err("uid_b required", 400, c.req.header("origin"));
    if (uid_b === uid) return err("Cannot couple with yourself", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `couple_${Date.now()}`;
    const uid_a = uid;
    const [a, b] = uid_a < uid_b ? [uid_a, uid_b] : [uid_b, uid_a];
    const existing = await getDB().prepare(`SELECT * FROM couples WHERE uid_a = ? AND uid_b = ?`).bind(a, b).first();
    if (existing) return err("Couple already exists", 409, c.req.header("origin"));

    await getDB().prepare(`INSERT INTO couples (id, uid_a, uid_b, status, started_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?)`).bind(id, a, b, now, now).run();
    return json({ id, uid_a: a, uid_b: b, status: 'active', started_at: now }, 201, c.req.header("origin"));
  });

  // Get couples for user
  app.get("/api/relationship/couples", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM couples WHERE uid_a = ? OR uid_b = ?`).bind(uid, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Get couple by id
  app.get("/api/relationship/couple/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM couples WHERE id = ? AND (uid_a = ? OR uid_b = ?)`).bind(id, uid, uid).first();
    if (!row) return err("Couple not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Submit health assessment
  app.post("/api/relationship/health-assessment", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, communication_score, trust_score, intimacy_score, conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score, notes } = body;
    if (!couple_id) return err("couple_id required", 400, c.req.header("origin"));

    const scores = [communication_score, trust_score, intimacy_score, conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score];
    if (scores.some((s) => s === undefined)) return err("All 8 scores required", 400, c.req.header("origin"));

    const overall = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
    const now = nowIso();
    const id = `health_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO relationship_health (id, couple_id, uid, assessment_date, communication_score, trust_score, intimacy_score,
        conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score, overall_score, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, now, communication_score, trust_score, intimacy_score, conflict_resolution_score,
      shared_values_score, support_score, fun_score, growth_score, overall, notes || null, now).run();

    return json({ id, couple_id, overall_score: overall, assessment_date: now }, 201, c.req.header("origin"));
  });

  // Health history for couple
  app.get("/api/relationship/couple/:coupleId/health", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const coupleId = c.req.param("coupleId");
    const rows = await getDB().prepare(`SELECT * FROM relationship_health WHERE couple_id = ? ORDER BY assessment_date DESC LIMIT 50`).bind(coupleId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Log conflict event
  app.post("/api/relationship/conflict", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, trigger, intensity, resolution_style, outcome, repair_attempt } = body;
    if (!couple_id || !trigger) return err("couple_id and trigger required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `conflict_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO conflict_events (id, couple_id, uid, trigger, intensity, resolution_style, outcome, repair_attempt, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, trigger, intensity || 5, resolution_style || 'collaborative', outcome || 'unresolved', repair_attempt || null, now).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Intimacy check-in
  app.post("/api/relationship/intimacy-checkin", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, intimacy_type, satisfaction, frequency, notes } = body;
    if (!couple_id || !intimacy_type || satisfaction === undefined) return err("couple_id, intimacy_type, satisfaction required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `intimacy_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO intimacy_checkins (id, couple_id, uid, intimacy_type, satisfaction, frequency, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, intimacy_type, satisfaction, frequency || null, notes || null, now).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Create relationship goal
  app.post("/api/relationship/goals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, category, title, description, milestone, target_date } = body;
    if (!couple_id || !category || !title) return err("couple_id, category, title required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `goal_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO relationship_goals (id, couple_id, category, title, description, milestone, status, progress, target_date, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?, ?, ?)
    `).bind(id, couple_id, category, title, description || null, milestone || null, target_date || null, now, now).run();
    return json({ id, couple_id, status: 'active', progress: 0, created_at: now }, 201, c.req.header("origin"));
  });

  // List goals for couple
  app.get("/api/relationship/couple/:coupleId/goals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const coupleId = c.req.param("coupleId");
    const rows = await getDB().prepare(`SELECT * FROM relationship_goals WHERE couple_id = ? ORDER BY created_at DESC`).bind(coupleId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Create checkin session
  app.post("/api/relationship/checkin", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, frequency, questions, ratings, action_items } = body;
    if (!couple_id || !frequency || !questions) return err("couple_id, frequency, questions required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `checkin_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO checkin_sessions (id, couple_id, uid, frequency, questions, ratings, action_items, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, frequency, JSON.stringify(questions), JSON.stringify(ratings || {}), JSON.stringify(action_items || []), now).run();
    return json({ id, couple_id, frequency, created_at: now }, 201, c.req.header("origin"));
  });

  // Relationship insights
  app.get("/api/relationship/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const couple_id = c.req.query("couple_id");
    let query = `SELECT * FROM relationship_insights WHERE uid = ?`;
    const params: unknown[] = [uid];
    if (couple_id) { query += ` AND couple_id = ?`; params.push(couple_id); }
    query += ` ORDER BY created_at DESC LIMIT 50`;
    const rows = await getDB().prepare(query).bind(...params).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/relationship/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { couple_id, insight_type, title, content, strength, action_suggested, expires_at } = body;
    if (!insight_type || !title || !content) return err("insight_type, title, content required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `insight_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO relationship_insights (id, couple_id, uid, insight_type, title, content, strength, is_read, action_suggested, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).bind(id, couple_id || null, uid, insight_type, title, content, strength || 'medium', action_suggested || null, now, expires_at || null).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Mark insight read
  app.patch("/api/relationship/insights/:id/read", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    await getDB().prepare(`UPDATE relationship_insights SET is_read = 1 WHERE id = ? AND uid = ?`).bind(id, uid).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });
}
