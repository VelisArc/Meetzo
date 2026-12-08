/**
 * Advanced Gamification Routes
 * Badges, achievements, levels, streaks, challenges.
 */

import { Context } from "hono";
import { getDB, err, json } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerAdvancedGamificationRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  app.get("/api/gamification/badges", async (c) => {
    const rows = await getDB().prepare(`SELECT * FROM gamification_badges WHERE is_active = 1 ORDER BY rarity, points`).bind().all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/gamification/badges/me", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT ub.*, b.name, b.description, b.category, b.icon, b.rarity, b.points
      FROM user_badges ub JOIN gamification_badges b ON ub.badge_id = b.id
      WHERE ub.uid = ? ORDER BY ub.earned_at DESC
    `).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/gamification/badges/award", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { badge_id } = body;
    if (!badge_id) return err("badge_id required", 400, c.req.header("origin"));
    const badge = await getDB().prepare(`SELECT * FROM gamification_badges WHERE id = ? AND is_active = 1`).bind(badge_id).first();
    if (!badge) return err("Badge not found", 404, c.req.header("origin"));
    const now = nowIso();
    const id = `badge_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO user_badges (id, uid, badge_id, earned_at, progress) VALUES (?, ?, ?, ?, 100) ON CONFLICT(uid, badge_id) DO UPDATE SET earned_at = excluded.earned_at, progress = 100`).bind(id, uid, badge_id, now).run();
    return json({ id, uid, badge_id, earned_at: now, progress: 100 }, 201, c.req.header("origin"));
  });

  app.get("/api/gamification/level", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM user_levels WHERE uid = ?`).bind(uid).first();
    if (!row) return json({ uid, current_level: 1, total_points: 0, points_to_next_level: 100 }, 200, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.post("/api/gamification/points", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { points } = body;
    if (!points) return err("points required", 400, c.req.header("origin"));
    const now = nowIso();
    const existing = await getDB().prepare(`SELECT * FROM user_levels WHERE uid = ?`).bind(uid).first();
    let level, totalPoints, nextLevel;
    if (!existing) {
      totalPoints = Number(points);
      level = Math.floor(totalPoints / 100) + 1;
      nextLevel = (level * 100) - totalPoints;
      await getDB().prepare(`INSERT INTO user_levels (uid, current_level, total_points, points_to_next_level, updated_at) VALUES (?, ?, ?, ?, ?)`).bind(uid, level, totalPoints, nextLevel, now).run();
    } else {
      totalPoints = Number(existing.total_points) + Number(points);
      level = Math.floor(totalPoints / 100) + 1;
      nextLevel = (level * 100) - totalPoints;
      await getDB().prepare(`UPDATE user_levels SET current_level = ?, total_points = ?, points_to_next_level = ?, updated_at = ? WHERE uid = ?`).bind(level, totalPoints, nextLevel, now, uid).run();
    }
    return json({ uid, current_level: level, total_points: totalPoints, points_to_next_level: nextLevel }, 200, c.req.header("origin"));
  });

  app.get("/api/gamification/streaks", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM streaks WHERE uid = ?`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/gamification/streaks", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { streak_type } = body;
    if (!streak_type) return err("streak_type required", 400, c.req.header("origin"));
    const now = nowIso();
    const today = new Date().toISOString().slice(0, 10);
    const existing = await getDB().prepare(`SELECT * FROM streaks WHERE uid = ? AND streak_type = ?`).bind(uid, streak_type).first();
    let currentStreak, longestStreak;
    if (!existing) {
      currentStreak = 1; longestStreak = 1;
      await getDB().prepare(`INSERT INTO streaks (id, uid, streak_type, current_streak, longest_streak, last_activity_date, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(`streak_${uid}_${Date.now()}`, uid, streak_type, 1, 1, today, now).run();
    } else {
      const lastDate = new Date(existing.last_activity_date || '1970-01-01');
      const todayDate = new Date(today);
      const diffDays = Math.floor((todayDate.getTime() - lastDate.getTime()) / (1000*60*60*24));
      if (diffDays <= 1) { currentStreak = Number(existing.current_streak) + 1; } else { currentStreak = 1; }
      longestStreak = Math.max(Number(existing.longest_streak), currentStreak);
      await getDB().prepare(`UPDATE streaks SET current_streak = ?, longest_streak = ?, last_activity_date = ?, updated_at = ? WHERE uid = ? AND streak_type = ?`).bind(currentStreak, longestStreak, today, now, uid, streak_type).run();
    }
    return json({ uid, streak_type, current_streak: currentStreak, longest_streak: longestStreak }, 200, c.req.header("origin"));
  });

  app.get("/api/gamification/challenges", async (c) => {
    const rows = await getDB().prepare(`SELECT * FROM challenges WHERE is_active = 1 ORDER BY start_date DESC`).bind().all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/gamification/challenges/:id/join", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const challenge = await getDB().prepare(`SELECT * FROM challenges WHERE id = ? AND is_active = 1`).bind(id).first();
    if (!challenge) return err("Challenge not found", 404, c.req.header("origin"));
    const now = nowIso();
    await getDB().prepare(`INSERT INTO user_challenges (id, uid, challenge_id, current_value, is_completed, joined_at) VALUES (?, ?, ?, 0, 0, ?) ON CONFLICT(uid, challenge_id) DO NOTHING`).bind(`uc_${uid}_${id}`, uid, id, now).run();
    return json({ uid, challenge_id: id, joined_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/gamification/challenges/me", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT uc.*, c.title, c.description, c.target_value, c.reward_points, c.end_date
      FROM user_challenges uc JOIN challenges c ON uc.challenge_id = c.id
      WHERE uc.uid = ? ORDER BY uc.joined_at DESC
    `).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });
}
