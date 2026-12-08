/**
 * Connection Intelligence
 *
 * A self-contained module that helps members understand and nurture their
 * relationships:
 *
 * - Values Alignment Quiz: 12 questions across six life dimensions, scored
 *   per dimension, used to compute per-pair compatibility alignment.
 * - Relationship Readiness Assessment: 8 honest reflections, scored 0-100,
 *   with a supportive archetype and actionable tips.
 * - Compatibility Reports: cached per (uid, match) blend of values alignment
 *   and interest overlap, with strengths and watch-outs.
 * - Conversation Pulse ("ghosting radar"): finds matches that have gone
 *   quiet, scores the risk, and proposes a low-pressure re-engagement opener.
 *   Nudges are recorded (never auto-sent) and rate limited.
 * - Slow Dating: per-member pacing preferences with a weekly budget of new
 *   conversations derived from matches created in the last 7 days.
 * - Connection summary: one aggregate payload for dashboards.
 *
 * Scoring is deterministic and local — no external calls, no PII leaves the
 * server. Question text lives on the clients (localized); this module deals
 * in question ids, dimension keys and scores only.
 */

import * as crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso, parseDbTimestamp, parseJsonArray } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

const respond = (c: Ctx, value: unknown, status = 200) =>
  c.json(value, status as never, { "Cache-Control": "no-store, private" });

const authed = (c: Ctx) => c.get("user") ?? null;

async function limited(uid: string, action: string, max: number, windowMs: number): Promise<boolean> {
  const result = await checkRateLimit(getDB(), `connection:${action}:${uid}`, max, windowMs, true);
  return result.allowed;
}

// ---------------------------------------------------------------------------
// Values quiz catalogue (ids only — question text is localized client-side)
// ---------------------------------------------------------------------------

const VALUE_DIMENSIONS = ["family", "lifestyle", "communication", "ambition", "affection", "conflict"] as const;
export type ValueDimension = (typeof VALUE_DIMENSIONS)[number];

const VALUES_QUESTIONS: ReadonlyArray<{ id: string; dimension: ValueDimension }> = [
  { id: "vq_family_1", dimension: "family" },
  { id: "vq_family_2", dimension: "family" },
  { id: "vq_lifestyle_1", dimension: "lifestyle" },
  { id: "vq_lifestyle_2", dimension: "lifestyle" },
  { id: "vq_communication_1", dimension: "communication" },
  { id: "vq_communication_2", dimension: "communication" },
  { id: "vq_ambition_1", dimension: "ambition" },
  { id: "vq_ambition_2", dimension: "ambition" },
  { id: "vq_affection_1", dimension: "affection" },
  { id: "vq_affection_2", dimension: "affection" },
  { id: "vq_conflict_1", dimension: "conflict" },
  { id: "vq_conflict_2", dimension: "conflict" },
];
const VALUES_QUESTION_IDS = new Set(VALUES_QUESTIONS.map((q) => q.id));
const VALUES_QUESTION_VERSION = 1;

/** 1..4 agreement scale → 0..100 dimension score contribution. */
const scaleToScore = (avg: number) => Math.round(((avg - 1) / 3) * 100);

function scoreValuesAnswers(answers: Map<string, number>): {
  dimensions: Record<ValueDimension, number>;
  overall: number;
  archetype: ValueDimension;
} {
  const buckets = new Map<ValueDimension, number[]>();
  for (const dim of VALUE_DIMENSIONS) buckets.set(dim, []);
  for (const q of VALUES_QUESTIONS) {
    const value = answers.get(q.id);
    if (value == null) continue;
    buckets.get(q.dimension)!.push(value);
  }
  const dimensions = {} as Record<ValueDimension, number>;
  let total = 0;
  for (const dim of VALUE_DIMENSIONS) {
    const values = buckets.get(dim)!;
    const avg = values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
    dimensions[dim] = scaleToScore(avg);
    total += dimensions[dim];
  }
  // Archetype = strongest dimension, stable tie-breaking by catalogue order.
  let archetype: ValueDimension = VALUE_DIMENSIONS[0];
  for (const dim of VALUE_DIMENSIONS) {
    if (dimensions[dim] > dimensions[archetype]) archetype = dim;
  }
  return { dimensions, overall: Math.round(total / VALUE_DIMENSIONS.length), archetype };
}

function parseStoredDimensions(raw: unknown): Record<ValueDimension, number> | null {
  try {
    const parsed = JSON.parse(String(raw ?? "null")) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;
    const out = {} as Record<ValueDimension, number>;
    for (const dim of VALUE_DIMENSIONS) {
      const value = Number(parsed[dim]);
      if (!Number.isFinite(value)) return null;
      out[dim] = Math.min(100, Math.max(0, Math.round(value)));
    }
    return out;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Readiness assessment catalogue
// ---------------------------------------------------------------------------

const READINESS_QUESTION_IDS = [
  "rq_past_peace",
  "rq_knowing_self",
  "rq_life_stability",
  "rq_emotional_availability",
  "rq_calm_disagreement",
  "rq_time_energy",
  "rq_trust_judgment",
  "rq_needs_communication",
] as const;
const READINESS_MAX = READINESS_QUESTION_IDS.length * 5; // 40

type ReadinessArchetype = "rooted" | "growing" | "settling" | "rediscovering";

const READINESS_TIPS: Record<ReadinessArchetype, string[]> = {
  rooted: [
    "You are on steady ground — keep protecting your non-negotiables.",
    "Share your readiness openly; it attracts equally grounded partners.",
    "Revisit this check-in every season; readiness drifts.",
  ],
  growing: [
    "Name the one area that wobbles most and work it gently.",
    "Slow dating pacing can help you notice fit early.",
    "Check in monthly; small adjustments compound.",
  ],
  settling: [
    "Give yourself permission to address old patterns before matching again.",
    "Short counselling or journaling can unlock the next 10 points.",
    "Focus on one dimension at a time — do not tackle all eight at once.",
  ],
  rediscovering: [
    "Right now, self-knowledge beats more swiping.",
    "Talk to someone you trust about past loops you keep repeating.",
    "Come back to this when you feel steadier — there is no deadline.",
  ],
};

function readinessArchetype(score: number): ReadinessArchetype {
  if (score >= 80) return "rooted";
  if (score >= 60) return "growing";
  if (score >= 40) return "settling";
  return "rediscovering";
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

interface MatchRow {
  id: string;
  users: string;
  created_at: string | null;
  last_message_at: string | null;
}

async function loadMatchForMember(matchId: string, uid: string): Promise<{ match: MatchRow; partnerUid: string } | null> {
  const row = await getDB().prepare(
    "SELECT id, users, created_at, last_message_at FROM matches WHERE id = ?",
  ).bind(matchId).first<MatchRow>();
  if (!row) return null;
  let members: string[] = [];
  try {
    const parsed = JSON.parse(String(row.users ?? "[]"));
    if (Array.isArray(parsed)) members = parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return null;
  }
  if (!members.includes(uid)) return null;
  const partnerUid = members.find((member) => member !== uid);
  if (!partnerUid) return null;
  return { match: row, partnerUid };
}

async function isBlockedEitherWay(a: string, b: string): Promise<boolean> {
  const row = await getDB().prepare(
    `SELECT 1 AS hit FROM blocks
     WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?)
     LIMIT 1`,
  ).bind(a, b, b, a).first<{ hit: number }>();
  return Boolean(row);
}

async function loadQuizRow(uid: string): Promise<{ scores: Record<ValueDimension, number>; archetype: string; updatedAt: string } | null> {
  const row = await getDB().prepare(
    "SELECT dimension_scores_json, archetype, updated_at FROM connection_values_quizzes WHERE uid = ?",
  ).bind(uid).first<{ dimension_scores_json: string; archetype: string; updated_at: string }>();
  if (!row) return null;
  const scores = parseStoredDimensions(row.dimension_scores_json);
  if (!scores) return null;
  return { scores, archetype: String(row.archetype || ""), updatedAt: String(row.updated_at || "") };
}

function interestSet(raw: unknown): Set<string> {
  return new Set(
    parseJsonArray(typeof raw === "string" ? raw : null)
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

function interestDice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 50;
  if (a.size === 0 || b.size === 0) return 35;
  let intersection = 0;
  for (const item of a) if (b.has(item)) intersection += 1;
  return Math.round((2 * intersection * 100) / (a.size + b.size));
}

// ---------------------------------------------------------------------------
// Values quiz handlers
// ---------------------------------------------------------------------------

function handleValuesQuestions(c: Ctx): Response {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  return respond(c, {
    version: VALUES_QUESTION_VERSION,
    dimensions: VALUE_DIMENSIONS,
    scale: [1, 2, 3, 4],
    questions: VALUES_QUESTIONS.map((q, index) => ({ id: q.id, dimension: q.dimension, position: index + 1 })),
  });
}

async function handleValuesSubmit(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "quiz", 12, 60 * 60_000))) {
    return respond(c, { error: "Too many attempts. Try again later." }, 429);
  }
  const body = (await c.req.json().catch(() => null)) as { answers?: unknown } | null;
  const rawAnswers = Array.isArray(body?.answers) ? body!.answers : null;
  if (!rawAnswers || rawAnswers.length !== VALUES_QUESTIONS.length) {
    return respond(c, { error: `Provide exactly ${VALUES_QUESTIONS.length} answers.` }, 400);
  }
  const parsed = new Map<string, number>();
  for (const entry of rawAnswers) {
    const id = typeof (entry as { id?: unknown })?.id === "string" ? (entry as { id: string }).id : "";
    const value = Number((entry as { value?: unknown })?.value);
    if (!VALUES_QUESTION_IDS.has(id) || !Number.isInteger(value) || value < 1 || value > 4) {
      return respond(c, { error: "Each answer needs a known question id and a value between 1 and 4." }, 400);
    }
    if (parsed.has(id)) return respond(c, { error: "Duplicate question in answers." }, 400);
    parsed.set(id, value);
  }
  const { dimensions, overall, archetype } = scoreValuesAnswers(parsed);
  const stamp = nowIso();
  await getDB().prepare(
    `INSERT INTO connection_values_quizzes (uid, answers_json, dimension_scores_json, archetype, question_version, completed_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       answers_json = excluded.answers_json,
       dimension_scores_json = excluded.dimension_scores_json,
       archetype = excluded.archetype,
       question_version = excluded.question_version,
       updated_at = excluded.updated_at`,
  ).bind(
    auth.uid,
    JSON.stringify(Object.fromEntries(parsed)),
    JSON.stringify(dimensions),
    archetype,
    VALUES_QUESTION_VERSION,
    stamp,
    stamp,
  ).run();
  return respond(c, { ok: true, overall, dimensions, archetype, updatedAt: stamp });
}

async function handleValuesMe(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  const row = await getDB().prepare(
    "SELECT answers_json, dimension_scores_json, archetype, question_version, updated_at FROM connection_values_quizzes WHERE uid = ?",
  ).bind(auth.uid).first<{
    answers_json: string; dimension_scores_json: string; archetype: string; question_version: number; updated_at: string;
  }>();
  if (!row) return respond(c, { completed: false });
  const dimensions = parseStoredDimensions(row.dimension_scores_json);
  if (!dimensions) return respond(c, { completed: false });
  let answers: Record<string, number> = {};
  try { answers = JSON.parse(row.answers_json) as Record<string, number>; } catch { answers = {}; }
  const overall = Math.round(VALUE_DIMENSIONS.reduce((sum, dim) => sum + dimensions[dim], 0) / VALUE_DIMENSIONS.length);
  return respond(c, {
    completed: true,
    answers,
    dimensions,
    overall,
    archetype: row.archetype,
    questionVersion: Number(row.question_version || VALUES_QUESTION_VERSION),
    updatedAt: row.updated_at,
  });
}

// ---------------------------------------------------------------------------
// Readiness assessment
// ---------------------------------------------------------------------------

async function handleReadinessRead(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  const db = getDB();
  const latest = await db.prepare(
    `SELECT id, score, archetype, tips_json, created_at
     FROM connection_readiness_assessments WHERE uid = ?
     ORDER BY created_at DESC, id DESC LIMIT 1`,
  ).bind(auth.uid).first<{ id: string; score: number; archetype: string; tips_json: string; created_at: string }>();
  const countRow = await db.prepare(
    "SELECT COUNT(*) AS total FROM connection_readiness_assessments WHERE uid = ?",
  ).bind(auth.uid).first<{ total: number }>();
  if (!latest) {
    return respond(c, { questions: READINESS_QUESTION_IDS, latest: null, attempts: Number(countRow?.total || 0) });
  }
  let tips: string[] = [];
  try { tips = Array.isArray(JSON.parse(latest.tips_json)) ? JSON.parse(latest.tips_json) : []; } catch { tips = []; }
  return respond(c, {
    questions: READINESS_QUESTION_IDS,
    latest: {
      id: latest.id,
      score: Number(latest.score),
      archetype: latest.archetype,
      tips,
      createdAt: latest.created_at,
    },
    attempts: Number(countRow?.total || 0),
  });
}

async function handleReadinessSubmit(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "readiness", 10, 60 * 60_000))) {
    return respond(c, { error: "Too many attempts. Try again later." }, 429);
  }
  const body = (await c.req.json().catch(() => null)) as { answers?: unknown } | null;
  const raw = Array.isArray(body?.answers) ? body!.answers : null;
  if (!raw || raw.length !== READINESS_QUESTION_IDS.length) {
    return respond(c, { error: `Provide exactly ${READINESS_QUESTION_IDS.length} answers.` }, 400);
  }
  const values: number[] = [];
  for (const entry of raw) {
    const value = Number(entry);
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      return respond(c, { error: "Each answer must be a whole number between 1 and 5." }, 400);
    }
    values.push(value);
  }
  const total = values.reduce((sum, v) => sum + v, 0);
  const score = Math.round((total / READINESS_MAX) * 100);
  const archetype = readinessArchetype(score);
  const tips = READINESS_TIPS[archetype];
  const id = crypto.randomUUID();
  const stamp = nowIso();
  await getDB().prepare(
    `INSERT INTO connection_readiness_assessments (id, uid, answers_json, score, archetype, tips_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, auth.uid, JSON.stringify(values), score, archetype, JSON.stringify(tips), stamp).run();
  return respond(c, { ok: true, id, score, archetype, tips, createdAt: stamp });
}

// ---------------------------------------------------------------------------
// Compatibility report
// ---------------------------------------------------------------------------

async function handleCompatibility(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "compat", 30, 60 * 60_000))) {
    return respond(c, { error: "Too many requests. Try again later." }, 429);
  }
  const matchId = String(c.req.param("matchId") || "").trim();
  if (!matchId || matchId.length > 128) return respond(c, { error: "Invalid match." }, 400);

  const found = await loadMatchForMember(matchId, auth.uid);
  if (!found) return respond(c, { error: "Match not found." }, 404);
  if (await isBlockedEitherWay(auth.uid, found.partnerUid)) {
    return respond(c, { error: "This match is unavailable." }, 403);
  }

  const db = getDB();
  const profiles = await db.prepare(
    "SELECT uid, interests FROM profiles WHERE uid IN (?, ?)",
  ).bind(auth.uid, found.partnerUid).all<{ uid: string; interests: string | null }>();
  const interestByUid = new Map<string, Set<string>>();
  for (const row of profiles.results || []) interestByUid.set(row.uid, interestSet(row.interests));

  const mine = interestByUid.get(auth.uid) ?? new Set<string>();
  const theirs = interestByUid.get(found.partnerUid) ?? new Set<string>();
  const shared = [...mine].filter((item) => theirs.has(item)).sort();
  const interestsAlignment = interestDice(mine, theirs);

  const [myQuiz, theirQuiz] = await Promise.all([
    loadQuizRow(auth.uid),
    loadQuizRow(found.partnerUid),
  ]);

  let valuesAlignment: number | null = null;
  const dimensionsAlignment: Array<{ dimension: ValueDimension; alignment: number }> = [];
  if (myQuiz && theirQuiz) {
    let sum = 0;
    for (const dim of VALUE_DIMENSIONS) {
      const alignment = 100 - Math.abs(myQuiz.scores[dim] - theirQuiz.scores[dim]);
      dimensionsAlignment.push({ dimension: dim, alignment });
      sum += alignment;
    }
    valuesAlignment = Math.round(sum / VALUE_DIMENSIONS.length);
  }

  const overall = valuesAlignment == null
    ? interestsAlignment
    : Math.round(valuesAlignment * 0.6 + interestsAlignment * 0.4);

  const strengths = dimensionsAlignment
    .filter((entry) => entry.alignment >= 75)
    .map((entry) => entry.dimension);
  const watchouts = dimensionsAlignment
    .filter((entry) => entry.alignment < 50)
    .map((entry) => entry.dimension);
  if (shared.length >= 3 && !strengths.includes("lifestyle")) strengths.push("lifestyle");

  const reportId = crypto.randomUUID();
  const stamp = nowIso();
  await db.prepare(
    `INSERT INTO connection_compatibility_reports
       (id, uid, match_id, partner_uid, overall_score, values_alignment, interests_alignment,
        shared_interests_json, strengths_json, watchouts_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(uid, match_id) DO UPDATE SET
       partner_uid = excluded.partner_uid,
       overall_score = excluded.overall_score,
       values_alignment = excluded.values_alignment,
       interests_alignment = excluded.interests_alignment,
       shared_interests_json = excluded.shared_interests_json,
       strengths_json = excluded.strengths_json,
       watchouts_json = excluded.watchouts_json,
       created_at = excluded.created_at`,
  ).bind(
    reportId,
    auth.uid,
    matchId,
    found.partnerUid,
    overall,
    valuesAlignment,
    interestsAlignment,
    JSON.stringify(shared.slice(0, 12)),
    JSON.stringify(strengths),
    JSON.stringify(watchouts),
    stamp,
  ).run();

  return respond(c, {
    reportId,
    matchId,
    overall,
    valuesAlignment,
    interestsAlignment,
    sharedInterests: shared.slice(0, 12),
    dimensions: dimensionsAlignment,
    strengths,
    watchouts,
    quizComplete: { mine: Boolean(myQuiz), partner: Boolean(theirQuiz) },
    generatedAt: stamp,
  });
}

// ---------------------------------------------------------------------------
// Conversation Pulse (ghosting radar)
// ---------------------------------------------------------------------------

const RISK_WEIGHT: Record<string, number> = { high: 3, elevated: 2, watch: 1, stable: 0 };

const REENGAGEMENT_OPENERS = [
  "Hey — it has been a minute! What has been the highlight of your week?",
  "Random question: if you could teleport anywhere right now, where would you go?",
  "I saw something that made me think of you today. How have you been?",
  "No pressure at all — just wanted to check in and see how you are doing.",
  "I have been meaning to ask — how did that thing you mentioned go?",
  "Thinking of you. Want to grab coffee or a call sometime this week?",
];

function openerFor(matchId: string): string {
  let hash = 0;
  for (let i = 0; i < matchId.length; i += 1) {
    hash = (hash * 31 + matchId.charCodeAt(i)) >>> 0;
  }
  return REENGAGEMENT_OPENERS[hash % REENGAGEMENT_OPENERS.length];
}

function riskFor(daysSince: number, lastSenderIsMe: boolean): "high" | "elevated" | "watch" | "stable" {
  if (!lastSenderIsMe) return daysSince >= 30 ? "watch" : "stable";
  if (daysSince >= 14) return "high";
  if (daysSince >= 7) return "elevated";
  if (daysSince >= 3) return "watch";
  return "stable";
}

async function handleGhostingRadar(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "ghosting", 60, 60 * 60_000))) {
    return respond(c, { error: "Too many requests. Try again later." }, 429);
  }
  const db = getDB();
  const matches = await db.prepare(
    `SELECT id, users, last_message_at, created_at FROM matches
     WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) WHERE value = ?)
     ORDER BY COALESCE(last_message_at, created_at) DESC
     LIMIT 50`,
  ).bind(auth.uid).all<MatchRow>();

  const conversations: Array<Record<string, unknown>> = [];
  let stableCount = 0;
  const now = Date.now();

  for (const match of matches.results || []) {
    let members: string[] = [];
    try {
      const parsed = JSON.parse(String(match.users || "[]"));
      if (Array.isArray(parsed)) members = parsed.filter((v): v is string => typeof v === "string");
    } catch { continue; }
    const partnerUid = members.find((member) => member !== auth.uid);
    if (!partnerUid) continue;
    if (await isBlockedEitherWay(auth.uid, partnerUid)) continue;

    const counts = await db.prepare(
      "SELECT sender_uid, COUNT(*) AS n FROM messages WHERE match_id = ? GROUP BY sender_uid",
    ).bind(match.id).all<{ sender_uid: string; n: number }>();
    let myCount = 0;
    let theirCount = 0;
    for (const row of counts.results || []) {
      if (row.sender_uid === auth.uid) myCount = Number(row.n);
      else theirCount = Number(row.n);
    }
    if (myCount + theirCount === 0) { stableCount += 1; continue; }

    const lastRow = await db.prepare(
      "SELECT sender_uid, timestamp FROM messages WHERE match_id = ? ORDER BY timestamp DESC, rowid DESC LIMIT 1",
    ).bind(match.id).first<{ sender_uid: string; timestamp: string }>();

    const lastAtMs = lastRow ? parseDbTimestamp(lastRow.timestamp) : NaN;
    const reference = Number.isFinite(lastAtMs) ? lastAtMs : now;
    const daysSince = Math.max(0, (now - reference) / 86_400_000);
    const lastSenderIsMe = lastRow ? lastRow.sender_uid === auth.uid : true;
    const risk = riskFor(daysSince, lastSenderIsMe);
    if (risk === "stable") { stableCount += 1; continue; }

    conversations.push({
      matchId: match.id,
      partnerUid,
      daysSilent: Math.floor(daysSince),
      lastSender: lastRow?.sender_uid === auth.uid ? "me" : "partner",
      myMessages: myCount,
      theirMessages: theirCount,
      risk,
      suggestedOpener: openerFor(match.id),
    });
  }

  conversations.sort((a, b) => {
    const weight = RISK_WEIGHT[String(b.risk)] - RISK_WEIGHT[String(a.risk)];
    if (weight !== 0) return weight;
    return Number(b.daysSilent) - Number(a.daysSilent);
  });

  return respond(c, { conversations: conversations.slice(0, 20), stableCount, scannedAt: new Date(now).toISOString() });
}

async function handleGhostingNudge(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "nudge", 10, 24 * 60 * 60_000))) {
    return respond(c, { error: "Daily nudge limit reached. Give it a day." }, 429);
  }
  const matchId = String(c.req.param("matchId") || "").trim();
  if (!matchId || matchId.length > 128) return respond(c, { error: "Invalid match." }, 400);

  const found = await loadMatchForMember(matchId, auth.uid);
  if (!found) return respond(c, { error: "Match not found." }, 404);
  if (await isBlockedEitherWay(auth.uid, found.partnerUid)) {
    return respond(c, { error: "This match is unavailable." }, 403);
  }

  const db = getDB();
  const recent = await db.prepare(
    "SELECT created_at FROM connection_ghosting_nudges WHERE uid = ? AND match_id = ? ORDER BY created_at DESC LIMIT 1",
  ).bind(auth.uid, matchId).first<{ created_at: string }>();
  if (recent) {
    const lastMs = parseDbTimestamp(recent.created_at);
    if (Number.isFinite(lastMs) && Date.now() - lastMs < 72 * 60 * 60_000) {
      return respond(c, { error: "You already nudged this conversation recently. Give it at least 72 hours.", nudgedAt: recent.created_at }, 429);
    }
  }

  const id = crypto.randomUUID();
  const message = openerFor(matchId);
  const stamp = nowIso();
  await db.prepare(
    `INSERT INTO connection_ghosting_nudges (id, uid, target_uid, match_id, kind, message, created_at)
     VALUES (?, ?, ?, ?, 'reengage', ?, ?)`,
  ).bind(id, auth.uid, found.partnerUid, matchId, message, stamp).run();

  return respond(c, { ok: true, id, message, nudgedAt: stamp });
}

// ---------------------------------------------------------------------------
// Slow dating preferences
// ---------------------------------------------------------------------------

async function slowDatingStatus(uid: string) {
  const prefs = await getDB().prepare(
    "SELECT enabled, max_new_conversations_per_week, min_days_between_new_matches, updated_at FROM slow_dating_preferences WHERE uid = ?",
  ).bind(uid).first<{ enabled: number; max_new_conversations_per_week: number; min_days_between_new_matches: number; updated_at: string }>();

  const weekAgoIso = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const usedRow = await getDB().prepare(
    `SELECT COUNT(*) AS count FROM matches
     WHERE created_at >= ?
       AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(matches.users) THEN matches.users ELSE '[]' END) WHERE value = ?)`,
  ).bind(weekAgoIso, uid).first<{ count: number }>();

  const enabled = Boolean(prefs?.enabled);
  const maxNew = Number(prefs?.max_new_conversations_per_week ?? 3);
  const minDays = Number(prefs?.min_days_between_new_matches ?? 2);
  const used = Number(usedRow?.count ?? 0);
  return {
    preferences: {
      enabled,
      maxNewConversationsPerWeek: maxNew,
      minDaysBetweenNewMatches: minDays,
      updatedAt: prefs?.updated_at ?? null,
    },
    status: {
      newConversationsThisWeek: used,
      remainingThisWeek: Math.max(0, maxNew - used),
      overBudget: enabled && used >= maxNew,
      resetAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    },
  };
}

async function handleSlowDatingGet(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  return respond(c, await slowDatingStatus(auth.uid));
}

async function handleSlowDatingPut(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "slow-dating", 20, 60 * 60_000))) {
    return respond(c, { error: "Too many requests. Try again later." }, 429);
  }
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return respond(c, { error: "Invalid body." }, 400);

  const enabled = body.enabled === true || body.enabled === 1 || body.enabled === "true";
  const maxNew = Number(body.maxNewConversationsPerWeek);
  const minDays = Number(body.minDaysBetweenNewMatches);
  if (!Number.isInteger(maxNew) || maxNew < 1 || maxNew > 21) {
    return respond(c, { error: "maxNewConversationsPerWeek must be between 1 and 21." }, 400);
  }
  if (!Number.isInteger(minDays) || minDays < 0 || minDays > 30) {
    return respond(c, { error: "minDaysBetweenNewMatches must be between 0 and 30." }, 400);
  }
  const stamp = nowIso();
  await getDB().prepare(
    `INSERT INTO slow_dating_preferences (uid, enabled, max_new_conversations_per_week, min_days_between_new_matches, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(uid) DO UPDATE SET
       enabled = excluded.enabled,
       max_new_conversations_per_week = excluded.max_new_conversations_per_week,
       min_days_between_new_matches = excluded.min_days_between_new_matches,
       updated_at = excluded.updated_at`,
  ).bind(auth.uid, enabled ? 1 : 0, maxNew, minDays, stamp).run();
  return respond(c, { ok: true, ...(await slowDatingStatus(auth.uid)) });
}

// ---------------------------------------------------------------------------
// Summary aggregate
// ---------------------------------------------------------------------------

async function handleSummary(c: Ctx): Promise<Response> {
  const auth = authed(c);
  if (!auth) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await limited(auth.uid, "summary", 120, 60 * 60_000))) {
    return respond(c, { error: "Too many requests. Try again later." }, 429);
  }
  const db = getDB();
  const [quiz, readiness, reports, slowDating] = await Promise.all([
    loadQuizRow(auth.uid),
    db.prepare(
      "SELECT score, archetype, created_at FROM connection_readiness_assessments WHERE uid = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    ).bind(auth.uid).first<{ score: number; archetype: string; created_at: string }>(),
    db.prepare("SELECT COUNT(*) AS total FROM connection_compatibility_reports WHERE uid = ?").bind(auth.uid).first<{ total: number }>(),
    slowDatingStatus(auth.uid),
  ]);
  return respond(c, {
    quiz: quiz
      ? { completed: true, archetype: quiz.archetype, updatedAt: quiz.updatedAt }
      : { completed: false },
    readiness: readiness
      ? { latestScore: Number(readiness.score), archetype: readiness.archetype, createdAt: readiness.created_at }
      : null,
    compatibilityReports: Number(reports?.total ?? 0),
    slowDating,
    generatedAt: nowIso(),
  });
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export function registerConnectionIntelligenceRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/connection/values-quiz/questions", (c) => handleValuesQuestions(c as Ctx));
  app.put("/api/connection/values-quiz", (c) => handleValuesSubmit(c as Ctx));
  app.get("/api/connection/values-quiz/me", (c) => handleValuesMe(c as Ctx));

  app.get("/api/connection/readiness", (c) => handleReadinessRead(c as Ctx));
  app.post("/api/connection/readiness", (c) => handleReadinessSubmit(c as Ctx));

  app.get("/api/connection/compatibility/:matchId", (c) => handleCompatibility(c as Ctx));

  app.get("/api/connection/ghosting", (c) => handleGhostingRadar(c as Ctx));
  app.post("/api/connection/ghosting/:matchId/nudge", (c) => handleGhostingNudge(c as Ctx));

  app.get("/api/connection/slow-dating", (c) => handleSlowDatingGet(c as Ctx));
  app.put("/api/connection/slow-dating", (c) => handleSlowDatingPut(c as Ctx));

  app.get("/api/connection/summary", (c) => handleSummary(c as Ctx));
}
