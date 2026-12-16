/**
 * AI Personality Assessment Routes
 * Big Five, attachment styles, love languages, communication styles, MBTI inference,
 * deterministic insight generation, and deep compatibility scoring.
 */

import type { Context, Hono } from "hono";
import crypto from "node:crypto";
import { getDB, err, json, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

function requireAuth(c: Ctx): string | null {
  const user = c.get("user");
  if (!user?.uid) return null;
  return user.uid;
}

const BIG_FIVE_QUESTIONS = [
  { id: "bf_o1", trait: "openness", reverse: false },
  { id: "bf_o2", trait: "openness", reverse: false },
  { id: "bf_o3", trait: "openness", reverse: true },
  { id: "bf_c1", trait: "conscientiousness", reverse: false },
  { id: "bf_c2", trait: "conscientiousness", reverse: false },
  { id: "bf_c3", trait: "conscientiousness", reverse: true },
  { id: "bf_e1", trait: "extraversion", reverse: false },
  { id: "bf_e2", trait: "extraversion", reverse: false },
  { id: "bf_e3", trait: "extraversion", reverse: true },
  { id: "bf_a1", trait: "agreeableness", reverse: false },
  { id: "bf_a2", trait: "agreeableness", reverse: false },
  { id: "bf_a3", trait: "agreeableness", reverse: true },
  { id: "bf_n1", trait: "neuroticism", reverse: false },
  { id: "bf_n2", trait: "neuroticism", reverse: false },
  { id: "bf_n3", trait: "neuroticism", reverse: true },
] as const;

const ATTACHMENT_STYLES = ["secure", "anxious", "avoidant", "fearful_avoidant"] as const;
const LOVE_LANGUAGES = ["words_of_affirmation", "acts_of_service", "receiving_gifts", "quality_time", "physical_touch"] as const;
const COMMUNICATION_STYLES = ["direct", "indirect", "expressive", "reserved", "collaborative", "competitive"] as const;
const CONFLICT_STYLES = ["collaborative", "competitive", "avoiding", "accommodating", "compromising"] as const;

function clampScore(v: unknown, fallback = 50): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function inferMbti(scores: {
  extraversion: number;
  openness: number;
  agreeableness: number;
  conscientiousness: number;
}): string {
  const e = scores.extraversion >= 50 ? "E" : "I";
  const n = scores.openness >= 50 ? "N" : "S";
  const f = scores.agreeableness >= 50 ? "F" : "T";
  const j = scores.conscientiousness >= 50 ? "J" : "P";
  return `${e}${n}${f}${j}`;
}

function buildInsights(params: {
  extraversion: number;
  agreeableness: number;
  conscientiousness: number;
  neuroticism: number;
  openness: number;
  attachmentStyle: string;
  loveLanguagePrimary: string;
  conflictStyle: string;
  mbtiType: string;
}): Array<{ type: string; title: string; content: string; strength: "low" | "medium" | "high" }> {
  const traits = [
    { name: "Openness", score: params.openness, desc: "curiosity, new experiences, and creative conversations" },
    { name: "Conscientiousness", score: params.conscientiousness, desc: "follow-through, reliability, and thoughtful planning" },
    { name: "Extraversion", score: params.extraversion, desc: "social energy, warmth, and initiative in meeting people" },
    { name: "Agreeableness", score: params.agreeableness, desc: "empathy, patience, and harmonious teamwork" },
    { name: "Emotional Steadiness", score: 100 - params.neuroticism, desc: "calm groundedness during uncertainty" },
  ].sort((a, b) => b.score - a.score);

  const top = traits[0];
  const llLabel = params.loveLanguagePrimary.replace(/_/g, " ");
  const attLabel = params.attachmentStyle.replace(/_/g, " ");

  return [
    {
      type: "strength",
      title: `Signature Trait: ${top.name} (${top.score}/100)`,
      content: `Your ${params.mbtiType} profile leads with ${top.name.toLowerCase()}, bringing ${top.desc} into your dating connections.`,
      strength: "high",
    },
    {
      type: "attachment",
      title: `Attachment Awareness: ${attLabel}`,
      content:
        params.attachmentStyle === "secure"
          ? "You tend to balance closeness and independence well, which helps matches feel safe opening up early."
          : "Sharing your communication cadence preferences early helps build trust and lowers guessing games.",
      strength: "medium",
    },
    {
      type: "love_language",
      title: `Primary Love Language: ${llLabel}`,
      content: `Plan early dates and thoughtful gestures around ${llLabel} so appreciation lands clearly.`,
      strength: "high",
    },
    {
      type: "conflict",
      title: `Conflict Style: ${params.conflictStyle}`,
      content: `Your ${params.conflictStyle} approach shapes how disagreements resolve; name what helps you feel heard before tension rises.`,
      strength: "medium",
    },
  ];
}

export function registerAIPersonalityRoutes(app: Hono<{ Variables: AppVariables }>) {
  // Structured assessment catalog for clients
  app.get("/api/personality/questions", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    return json(
      {
        questions: BIG_FIVE_QUESTIONS,
        scale: [1, 2, 3, 4, 5],
        attachmentStyles: ATTACHMENT_STYLES,
        loveLanguages: LOVE_LANGUAGES,
        communicationStyles: COMMUNICATION_STYLES,
        conflictStyles: CONFLICT_STYLES,
      },
      200,
      c.req.header("origin"),
    );
  });

  // Submit personality assessment (supports explicit Big Five scores OR raw 1..5 answers map/array)
  app.post("/api/personality/assessment", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `personality:${uid}`, 15, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    let extraversion = body.extraversion;
    let agreeableness = body.agreeableness;
    let conscientiousness = body.conscientiousness;
    let neuroticism = body.neuroticism;
    let openness = body.openness;

    if (body.answers && typeof body.answers === "object") {
      const answerMap = body.answers as Record<string, unknown>;
      const sums: Record<string, number[]> = {
        openness: [],
        conscientiousness: [],
        extraversion: [],
        agreeableness: [],
        neuroticism: [],
      };
      for (const q of BIG_FIVE_QUESTIONS) {
        const raw = Number(answerMap[q.id]);
        if (Number.isFinite(raw) && raw >= 1 && raw <= 5) {
          const normalized = q.reverse ? 6 - raw : raw;
          sums[q.trait].push(((normalized - 1) / 4) * 100);
        }
      }
      const avg = (arr: number[], fallback: number) =>
        arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : fallback;
      if (extraversion === undefined) extraversion = avg(sums.extraversion, 50);
      if (agreeableness === undefined) agreeableness = avg(sums.agreeableness, 50);
      if (conscientiousness === undefined) conscientiousness = avg(sums.conscientiousness, 50);
      if (neuroticism === undefined) neuroticism = avg(sums.neuroticism, 50);
      if (openness === undefined) openness = avg(sums.openness, 50);
    }

    const required = [extraversion, agreeableness, conscientiousness, neuroticism, openness];
    if (required.some((v) => v === undefined)) {
      return err("All Big Five scores (or answers) required", 400, c.req.header("origin"));
    }

    const scores = {
      extraversion: clampScore(extraversion),
      agreeableness: clampScore(agreeableness),
      conscientiousness: clampScore(conscientiousness),
      neuroticism: clampScore(neuroticism),
      openness: clampScore(openness),
    };

    const attachment_style = ATTACHMENT_STYLES.includes(String(body.attachment_style) as (typeof ATTACHMENT_STYLES)[number])
      ? String(body.attachment_style)
      : "secure";
    const love_language_primary = LOVE_LANGUAGES.includes(String(body.love_language_primary) as (typeof LOVE_LANGUAGES)[number])
      ? String(body.love_language_primary)
      : "words_of_affirmation";
    const love_language_secondary = LOVE_LANGUAGES.includes(String(body.love_language_secondary) as (typeof LOVE_LANGUAGES)[number])
      ? String(body.love_language_secondary)
      : "quality_time";
    const communication_style = COMMUNICATION_STYLES.includes(String(body.communication_style) as (typeof COMMUNICATION_STYLES)[number])
      ? String(body.communication_style)
      : "direct";
    const conflict_style = CONFLICT_STYLES.includes(String(body.conflict_style) as (typeof CONFLICT_STYLES)[number])
      ? String(body.conflict_style)
      : "collaborative";
    const mbti_type =
      typeof body.mbti_type === "string" && /^[EI][NS][FT][JP]$/i.test(body.mbti_type.trim())
        ? body.mbti_type.trim().toUpperCase()
        : inferMbti(scores);

    const values_priority = Array.isArray(body.values_priority) ? body.values_priority.slice(0, 10) : [];
    const lifestyle_tags = Array.isArray(body.lifestyle_tags) ? body.lifestyle_tags.slice(0, 12) : [];

    const now = nowIso();
    const id = `personality_${uid}_${Date.now()}`;
    const db = getDB();
    await db.prepare(`
      INSERT INTO personality_assessments (id, key, name, description, questions_json, scoring_algorithm_json, dimensions_json, estimated_minutes, uid, extraversion, agreeableness, conscientiousness, neuroticism, openness,
        attachment_style, love_language_primary, love_language_secondary, communication_style, conflict_style,
        mbti_type, values_priority, lifestyle_tags, completed_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, '[]', '{}', '[]', 5, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    `).bind(
      id, `user:${uid}`, "User Personality Assessment", "Member Big Five & Relationship Profile",
      uid,
      scores.extraversion, scores.agreeableness, scores.conscientiousness, scores.neuroticism, scores.openness,
      attachment_style, love_language_primary, love_language_secondary,
      communication_style, conflict_style, mbti_type,
      JSON.stringify(values_priority), JSON.stringify(lifestyle_tags),
      now, now, now,
    ).run();

    // Refresh deterministic personalized insights for this member
    await db.prepare("DELETE FROM personality_insights WHERE uid = ?").bind(uid).run();
    const generated = buildInsights({
      ...scores,
      attachmentStyle: attachment_style,
      loveLanguagePrimary: love_language_primary,
      conflictStyle: conflict_style,
      mbtiType: mbti_type,
    });
    for (const item of generated) {
      await db.prepare(
        `INSERT INTO personality_insights (id, uid, insight_type, title, content, strength, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      ).bind(`pi_${crypto.randomUUID()}`, uid, item.type, item.title, item.content, item.strength, now).run();
    }

    return json(
      {
        id,
        uid,
        ...scores,
        attachment_style,
        love_language_primary,
        love_language_secondary,
        communication_style,
        conflict_style,
        mbti_type,
        completed_at: now,
      },
      201,
      c.req.header("origin"),
    );
  });

  // Get own personality assessment
  app.get("/api/personality/me", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uid).first();
    if (!row) return err("No assessment found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Get personality insights
  app.get("/api/personality/insights", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 100);
    const rows = await getDB().prepare(`
      SELECT id, insight_type, title, content, strength, is_read, created_at
      FROM personality_insights WHERE uid = ?
      ORDER BY created_at DESC LIMIT ?
    `).bind(uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Mark insight as read (owner-scoped)
  app.patch("/api/personality/insights/:id/read", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const res = await getDB().prepare(
      `UPDATE personality_insights SET is_read = 1 WHERE id = ? AND uid = ?`,
    ).bind(id, uid).run();
    if (!res.meta?.changes) return err("Insight not found", 404, c.req.header("origin"));
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  // Compute compatibility with another user
  app.get("/api/personality/compatibility/:uidB", async (c) => {
    const uidA = requireAuth(c as Ctx);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const uidB = c.req.param("uidB");
    if (!uidB) return err("uidB required", 400, c.req.header("origin"));
    if (uidB === uidA) return err("Cannot compute compatibility with yourself", 400, c.req.header("origin"));

    const existing = await getDB().prepare(`SELECT * FROM personality_matches WHERE uid_a = ? AND uid_b = ?`).bind(uidA, uidB).first();
    if (existing) return json(existing, 200, c.req.header("origin"));

    const pa = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uidA).first<Record<string, unknown>>();
    const pb = await getDB().prepare(`SELECT * FROM personality_assessments WHERE uid = ?`).bind(uidB).first<Record<string, unknown>>();
    if (!pa || !pb) return err("Both users must have completed personality assessment", 404, c.req.header("origin"));

    const sim = (a: number, b: number) => 1 - Math.abs(a - b) / 100;
    const personality_score = Math.round(
      ((sim(Number(pa.openness), Number(pb.openness)) +
        sim(Number(pa.conscientiousness), Number(pb.conscientiousness)) +
        sim(Number(pa.extraversion), Number(pb.extraversion)) +
        sim(Number(pa.agreeableness), Number(pb.agreeableness)) +
        sim(Number(pa.neuroticism), Number(pb.neuroticism))) /
        5) *
        100,
    );
    const attachment_score =
      pa.attachment_style === "secure" && pb.attachment_style === "secure"
        ? 100
        : pa.attachment_style === "secure" || pb.attachment_style === "secure"
          ? 82
          : pa.attachment_style === pb.attachment_style
            ? 65
            : 50;
    const love_language_score =
      pa.love_language_primary === pb.love_language_primary
        ? 95
        : pa.love_language_primary === pb.love_language_secondary || pa.love_language_secondary === pb.love_language_primary
          ? 82
          : 48;
    const communication_score =
      pa.communication_style === pb.communication_style
        ? 90
        : Math.round(((sim(Number(pa.agreeableness), Number(pb.agreeableness)) + sim(Number(pa.extraversion), Number(pb.extraversion))) / 2) * 100);
    const conflict_score =
      pa.conflict_style === pb.conflict_style
        ? 90
        : pa.conflict_style === "collaborative" || pb.conflict_style === "collaborative"
          ? 78
          : 55;
    const lifestyle_score = 72;
    const values_score = 75;
    const total_score = Math.round(
      (personality_score + attachment_score + love_language_score + communication_score + conflict_score + lifestyle_score + values_score) / 7,
    );
    const confidence = 85;

    const now = nowIso();
    const id = `match_${uidA}_${uidB}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO personality_matches (id, uid_a, uid_b, personality_score, attachment_score, love_language_score,
        communication_score, conflict_score, lifestyle_score, values_score, total_score, confidence, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, uidA, uidB,
      personality_score, attachment_score, love_language_score,
      communication_score, conflict_score, lifestyle_score, values_score,
      total_score, confidence,
      JSON.stringify({
        big_five_similarity: personality_score,
        mbti_a: pa.mbti_type ?? null,
        mbti_b: pb.mbti_type ?? null,
      }),
      now,
    ).run();

    return json(
      {
        id, uid_a: uidA, uid_b: uidB,
        personality_score, attachment_score, love_language_score,
        communication_score, conflict_score, lifestyle_score, values_score,
        total_score, confidence, created_at: now,
      },
      200,
      c.req.header("origin"),
    );
  });

  // List recommended matches
  app.get("/api/personality/recommendations", async (c) => {
    const uidA = requireAuth(c as Ctx);
    if (!uidA) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 50);
    const rows = await getDB().prepare(`
      SELECT uid_b, total_score, confidence, created_at FROM personality_matches
      WHERE uid_a = ? ORDER BY total_score DESC LIMIT ?
    `).bind(uidA, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });
}
