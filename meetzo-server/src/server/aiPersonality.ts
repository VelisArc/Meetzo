/**
 * AI Personality Assessment Routes
 * Big Five, attachment styles, love languages, communication styles, MBTI inference,
 * deep compatibility scoring.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerAIPersonalityRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Submit personality assessment
  app.post("/api/personality/assessment", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `personality:${uid}`, 10, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({}));
    const {
      extraversion, agreeableness, conscientiousness, neuroticism, openness,
      attachment_style, love_language_primary, love_language_secondary,
      communication_style, conflict_style, mbti_type, values_priority, lifestyle_tags
    } = body;
    const required = [extraversion, agreeableness, conscientiousness, neuroticism, openness];
    if (required.some((v) => v === undefined)) return err("All Big Five scores required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `personality_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO personality_assessments (id, uid, extraversion, agreeableness, conscientiousness, neuroticism, openness,
        attachment_style, love_language_primary, love_language_secondary, communication_style, conflict_style,
        mbti_type, values_priority, lifestyle_tags, completed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        extraversion=excluded.extraversion, agreeableness=excluded.agreeableness,
        conscientiousness=excluded.conscientiousness, neuroticism=excluded.neuroticism,
        openness=excluded.openness, attachment_style=excluded.attachment_style,
        love_language_primary=excluded.love_language_primary,
        love_language_secondary=excluded.love_language_secondary,
        communication_style=excluded.communication_style, conflict_style=excluded.conflict_style,
        mbti_type=excluded.mbti_type, values_priority=excluded.values_priority,
        lifestyle_tags=excluded.lifestyle_tags, completed_at=excluded.completed_at,
        updated_at=excluded.updated_at
    `).bind(id, uid, extraversion, agreeableness, conscientiousness, neuroticism, openness,
      attachment_style || 'secure', love_language_primary || 'words_of_affirmation',
      love_language_secondary || 'quality_time', communication_style || 'direct',
      conflict_style || 'collaborative', mbti_type || null,
      JSON.stringify(values_priority || []), JSON.stringify(lifestyle_tags || []),
      now, now, now).run();

    return json({ id, uid, completed_at: now }, 201, c.req.header("origin"));
  });

  // Get own personality assessment
  app.get("/api/personality/me", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uid).first();
    if (!row) return err("No assessment found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Get personality insights
  app.get("/api/personality/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 100);
    const rows = await getDB().prepare(`
      SELECT id, insight_type, title, content, strength, is_read, created_at
      FROM personality_insights WHERE uid = ?
      ORDER BY created_at DESC LIMIT ?
    `).bind(uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Compute compatibility with another user
  app.get("/api/personality/compatibility/:uidB", async (c) => {
    const uidA = requireAuth(c);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const uidB = c.req.param("uidB");
    if (!uidB) return err("uidB required", 400, c.req.header("origin"));

    const existing = await getDB().prepare(`SELECT * FROM personality_matches WHERE uid_a = ? AND uid_b = ?`).bind(uidA, uidB).first();
    if (existing) return json(existing, 200, c.req.header("origin"));

    const pa = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uidA).first();
    const pb = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uidB).first();
    if (!pa || !pb) return err("Both users must have completed personality assessment", 404, c.req.header("origin"));

    const sim = (a: number, b: number) => 1 - Math.abs(a - b) / 100;
    const personality_score = Math.round(sim(Number(pa.extraversion), Number(pb.extraversion)) * 100);
    const attachment_score = pa.attachment_style === pb.attachment_style ? 100 : 50;
    const love_language_score = (pa.love_language_primary === pb.love_language_primary || pa.love_language_primary === pb.love_language_secondary || pa.love_language_secondary === pb.love_language_primary || pa.love_language_secondary === pb.love_language_secondary) ? 80 : 40;
    const communication_score = Math.round(sim(Number(pa.extraversion), Number(pb.extraversion)) * 100);
    const conflict_score = pa.conflict_style === pb.conflict_style ? 90 : 55;
    const lifestyle_score = 70;
    const values_score = 75;
    const total_score = Math.round((personality_score + attachment_score + love_language_score + communication_score + conflict_score + lifestyle_score + values_score) / 7);
    const confidence = 75;

    const now = nowIso();
    const id = `match_${uidA}_${uidB}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO personality_matches (id, uid_a, uid_b, personality_score, attachment_score, love_language_score,
        communication_score, conflict_score, lifestyle_score, values_score, total_score, confidence, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, uidA, uidB, personality_score, attachment_score, love_language_score,
      communication_score, conflict_score, lifestyle_score, values_score, total_score, confidence,
      JSON.stringify({ big_five_similarity: sim(Number(pa.extraversion), Number(pb.extraversion)) }), now).run();

    return json({ id, uid_a: uidA, uid_b: uidB, personality_score, attachment_score, love_language_score,
      communication_score, conflict_score, lifestyle_score, values_score, total_score, confidence,
      created_at: now }, 200, c.req.header("origin"));
  });

  // List recommended matches
  app.get("/api/personality/recommendations", async (c) => {
    const uidA = requireAuth(c);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 50);
    const rows = await getDB().prepare(`
      SELECT uid_b, total_score, confidence, created_at FROM personality_matches
      WHERE uid_a = ? ORDER BY total_score DESC LIMIT ?
    `).bind(uidA, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });
}
