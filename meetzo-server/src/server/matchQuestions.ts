// Question-based matching.
//
// The schema for this surface (match_questions, user_match_answers,
// question_match_scores) shipped long before any code used it. This module is
// the missing half: a server-owned question bank, member answers with their own
// deal-breakers, and an explainable two-way compatibility score between two
// matched members.
//
// The score is deliberately two-way. A pair is not compatible because one
// person's answers please the other; each side's "acceptable answers" and
// importance are respected independently, and a mandatory question from either
// side carries the full weight of both. Nothing here returns another member's
// acceptable answers: only their public answer choices, and only to a matched
// partner.

import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";
import { findSharedMatchId } from "./videoProfiles.js";
import { loadQuestionThresholds } from "./matchPreferences.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

const CATEGORIES = [
  "values", "lifestyle", "relationship", "personality",
  "preferences", "deal_breakers", "fun", "deep",
] as const;
type Category = typeof CATEGORIES[number];

const IMPORTANCE_LEVELS = ["irrelevant", "little", "somewhat", "very", "mandatory"] as const;
type Importance = typeof IMPORTANCE_LEVELS[number];
const IMPORTANCE_WEIGHT: Record<Importance, number> = {
  irrelevant: 0, little: 1, somewhat: 2, very: 3, mandatory: 4,
};

const MAX_ANSWERS_PER_WRITE = 50;
const MAX_OPTIONS = 8;
const MAX_EXPLANATION = 500;
const SCORE_TTL_MS = 24 * 60 * 60 * 1000;

type Option = { id: string; text: string };
type BankQuestion = {
  key: string;
  text: string;
  category: Category;
  type: "single_choice" | "yes_no";
  options: string[];
  acceptable: number[];
  importance?: Importance;
};

/**
 * The curated bank. Option ids are derived from the question key and position,
 * so answers survive a reseed and an option can never silently change meaning.
 */
const BANK: BankQuestion[] = [
  { key: "values_core", text: "What matters most in a long-term relationship?", category: "values", type: "single_choice", options: ["Trust", "Laughter", "Shared goals", "Honesty", "Adventure"], acceptable: [0, 2, 3], importance: "very" },
  { key: "values_money", text: "How should a couple handle money?", category: "values", type: "single_choice", options: ["Fully shared", "Split fairly", "Keep mostly separate", "Decide together"], acceptable: [1, 3] },
  { key: "values_family", text: "How close should family be to your relationship?", category: "values", type: "single_choice", options: ["Very close", "Warm but independent", "Occasional visits", "Distant"], acceptable: [1, 2] },

  { key: "lifestyle_weekend", text: "Your ideal free weekend?", category: "lifestyle", type: "single_choice", options: ["Outdoors", "Cozy at home", "Friends and food", "A mix"], acceptable: [0, 1, 3] },
  { key: "lifestyle_sleep", text: "Your sleep schedule?", category: "lifestyle", type: "single_choice", options: ["Early bird", "Night owl", "Depends on the day"], acceptable: [0, 1, 2] },
  { key: "lifestyle_clean", text: "How tidy is your home?", category: "lifestyle", type: "single_choice", options: ["Very tidy", "Lived-in", "Somewhere between"], acceptable: [0, 1, 2] },

  { key: "relationship_goal", text: "What are you looking for?", category: "relationship", type: "single_choice", options: ["Something serious", "Companionship first", "See where it goes"], acceptable: [0, 1], importance: "very" },
  { key: "relationship_conflict", text: "When a partner upsets you, you...", category: "relationship", type: "single_choice", options: ["Talk it through", "Need space first", "Write it down", "Let it go"], acceptable: [0, 1, 2] },
  { key: "relationship_time", text: "How much togetherness feels right?", category: "relationship", type: "single_choice", options: ["Lots", "Balanced", "Independent"], acceptable: [1, 2] },

  { key: "personality_party", text: "At a party you are...", category: "personality", type: "single_choice", options: ["Meeting everyone", "Talking to one person", "Near the snacks"], acceptable: [0, 1, 2] },
  { key: "personality_recharge", text: "You recharge by...", category: "personality", type: "single_choice", options: ["Being with people", "Quiet time", "Nature"], acceptable: [0, 1, 2] },
  { key: "personality_decision", text: "You decide with...", category: "personality", type: "single_choice", options: ["Head", "Heart", "Both"], acceptable: [0, 2] },

  { key: "preferences_first_date", text: "Ideal first date?", category: "preferences", type: "single_choice", options: ["Coffee walk", "Dinner", "An activity", "A surprise"], acceptable: [0, 1, 2, 3] },
  { key: "preferences_affection", text: "Physical affection matters...", category: "preferences", type: "single_choice", options: ["A lot", "In moderation", "Slowly at first"], acceptable: [0, 1, 2] },
  { key: "preferences_texting", text: "Preferred texting pace?", category: "preferences", type: "single_choice", options: ["All day", "Daily check-in", "When there is news"], acceptable: [0, 1, 2] },

  { key: "deal_smoking", text: "Would you date a smoker?", category: "deal_breakers", type: "yes_no", options: ["Yes", "No"], acceptable: [1], importance: "mandatory" },
  { key: "deal_distance", text: "Would you date long-distance?", category: "deal_breakers", type: "yes_no", options: ["Yes", "No"], acceptable: [0] },
  { key: "deal_religion", text: "Does a partner's religion need to match yours?", category: "deal_breakers", type: "yes_no", options: ["Yes", "No"], acceptable: [1] },

  { key: "fun_vacation", text: "Ideal vacation?", category: "fun", type: "single_choice", options: ["Beach", "City", "Mountains", "Road trip"], acceptable: [0, 1, 2, 3] },
  { key: "fun_pineapple", text: "Pineapple on pizza?", category: "fun", type: "yes_no", options: ["Yes", "No"], acceptable: [0, 1] },
  { key: "fun_pets", text: "Cats or dogs?", category: "fun", type: "single_choice", options: ["Cats", "Dogs", "Both", "Neither"], acceptable: [0, 1, 2, 3] },

  { key: "deep_good_life", text: "A good life is...", category: "deep", type: "single_choice", options: ["Connection", "Growth", "Peace", "Adventure"], acceptable: [0, 1, 2, 3] },
  { key: "deep_commitment", text: "Commitment means...", category: "deep", type: "single_choice", options: ["Choosing each other", "Honesty", "Effort", "Shared future"], acceptable: [0, 1, 2, 3] },
  { key: "deep_growth", text: "What are you working on?", category: "deep", type: "single_choice", options: ["Patience", "Confidence", "Balance", "Curiosity"], acceptable: [0, 1, 2, 3] },
];

function optionId(questionKey: string, index: number): string {
  return `${questionKey}_o${index + 1}`;
}

let bankReady = false;

export async function ensureQuestionBank(): Promise<void> {
  if (bankReady) return;
  const db = getDB();
  const stamp = nowIso();
  const statements = BANK.map((question, index) => {
    const id = `mq_${question.key}`;
    const options: Option[] = question.options.map((text, index) => ({ id: optionId(question.key, index), text }));
    const acceptable = question.acceptable.map((index) => optionId(question.key, index));
    const importance = Object.fromEntries(acceptable.map((option) => [option, "very" as Importance]));
    return db.prepare(`
      INSERT OR IGNORE INTO match_questions
        (id, key, question_text, category, question_type, options_json, acceptable_answers_json,
         importance_weights_json, is_public, is_premium, display_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
    `).bind(
      id, question.key, question.text, question.category, question.type,
      JSON.stringify(options), JSON.stringify(acceptable), JSON.stringify(importance),
      index, stamp, stamp,
    );
  });
  await db.batch(statements);
  bankReady = true;
}

function parseJson<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === "string" ? JSON.parse(value) as T : fallback;
  } catch {
    return fallback;
  }
}

function optionTexts(options: Option[], selected: string[]): string[] {
  const byId = new Map(options.map((option) => [option.id, option.text]));
  return selected.map((id) => byId.get(id)).filter((text): text is string => Boolean(text));
}

function importanceOf(value: unknown, fallback: Importance = "somewhat"): Importance {
  return typeof value === "string" && (IMPORTANCE_LEVELS as readonly string[]).includes(value)
    ? value as Importance
    : fallback;
}

function uniqueStrings(values: unknown, cap: number): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const clean = value.trim().slice(0, 80);
    if (clean) seen.add(clean);
    if (seen.size >= cap) break;
  }
  return [...seen];
}

type QuestionRow = {
  id: string;
  key: string;
  question_text: string;
  category: string;
  question_type: string;
  options_json: string;
  acceptable_answers_json: string;
  importance_weights_json: string;
  is_public: number;
  is_premium: number;
  display_order: number;
  created_at: string;
  updated_at: string;
};

type AnswerRow = {
  question_id: string;
  answer_ids_json: string;
  own_importance: string;
  acceptable_answers_json: string;
  acceptable_importance: string;
  explanation: string | null;
  is_public: number;
  answered_at: string;
  updated_at: string;
};

function mapAnswer(row: AnswerRow | undefined | null) {
  if (!row) return null;
  return {
    answerIds: parseJson<string[]>(row.answer_ids_json, []),
    importance: row.own_importance,
    acceptableAnswerIds: parseJson<string[]>(row.acceptable_answers_json, []),
    acceptableImportance: row.acceptable_importance,
    explanation: row.explanation || "",
    isPublic: Boolean(row.is_public),
    answeredAt: row.answered_at,
    updatedAt: row.updated_at,
  };
}

function mapQuestion(row: QuestionRow, answer?: AnswerRow | null) {
  return {
    id: row.id,
    key: row.key,
    text: row.question_text,
    category: row.category,
    type: row.question_type,
    options: parseJson<Option[]>(row.options_json, []),
    suggestedAcceptableAnswerIds: parseJson<string[]>(row.acceptable_answers_json, []),
    isPremium: Boolean(row.is_premium),
    displayOrder: Number(row.display_order) || 0,
    myAnswer: mapAnswer(answer),
  };
}

// ---------------------------------------------------------------------------
// Member routes
// ---------------------------------------------------------------------------

async function handleListQuestions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureQuestionBank();

  const db = getDB();
  const category = c.req.query("category");
  const status = c.req.query("status"); // all | answered | unanswered
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") || 60) || 60));
  const offset = Math.max(0, Number(c.req.query("offset") || 0) || 0);

  const where: string[] = ["q.is_public = 1"];
  const params: unknown[] = [];
  if (category && (CATEGORIES as readonly string[]).includes(category)) {
    where.push("q.category = ?");
    params.push(category);
  }

  const rows = await db.prepare(`
    SELECT q.*, a.question_id AS answer_question_id, a.answer_ids_json, a.own_importance,
           a.acceptable_answers_json AS answer_acceptable_json, a.acceptable_importance,
           a.explanation, a.is_public AS answer_is_public, a.answered_at, a.updated_at AS answer_updated_at
    FROM match_questions q
    LEFT JOIN user_match_answers a ON a.question_id = q.id AND a.uid = ?
    WHERE ${where.join(" AND ")}
    ORDER BY q.display_order, q.category, q.id
  `).bind(auth.uid, ...params).all<QuestionRow & {
    answer_question_id: string | null;
    answer_ids_json: string | null;
    own_importance: string | null;
    answer_acceptable_json: string | null;
    acceptable_importance: string | null;
    explanation: string | null;
    answer_is_public: number | null;
    answered_at: string | null;
    answer_updated_at: string | null;
  }>();

  const all = rows.results || [];
  const mapped = all.map((row) => mapQuestion(row, row.answer_question_id ? {
    question_id: row.answer_question_id,
    answer_ids_json: row.answer_ids_json || "[]",
    own_importance: row.own_importance || "somewhat",
    acceptable_answers_json: row.answer_acceptable_json || "[]",
    acceptable_importance: row.acceptable_importance || "somewhat",
    explanation: row.explanation,
    is_public: row.answer_is_public ?? 1,
    answered_at: row.answered_at || "",
    updated_at: row.answer_updated_at || "",
  } : null));

  const filtered = status === "answered"
    ? mapped.filter((question) => question.myAnswer)
    : status === "unanswered"
      ? mapped.filter((question) => !question.myAnswer)
      : mapped;

  return json({
    questions: filtered.slice(offset, offset + limit),
    total: filtered.length,
    answeredCount: mapped.filter((question) => question.myAnswer).length,
    bankSize: mapped.length,
  });
}

async function handleQuestionSummary(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureQuestionBank();
  const db = getDB();

  const [bank, answers, publicAnswers] = await Promise.all([
    db.prepare("SELECT category, COUNT(*) AS count FROM match_questions WHERE is_public = 1 GROUP BY category")
      .all<{ category: string; count: number }>(),
    db.prepare("SELECT q.category, COUNT(*) AS count FROM user_match_answers a JOIN match_questions q ON q.id = a.question_id WHERE a.uid = ? GROUP BY q.category")
      .bind(auth.uid).all<{ category: string; count: number }>(),
    db.prepare("SELECT COUNT(*) AS count FROM user_match_answers WHERE uid = ? AND is_public = 1")
      .bind(auth.uid).first<{ count: number }>(),
  ]);

  const answered = new Map((answers.results || []).map((row) => [row.category, Number(row.count) || 0]));
  const categories = (bank.results || []).map((row) => ({
    category: row.category,
    total: Number(row.count) || 0,
    answered: answered.get(row.category) || 0,
  }));
  const total = categories.reduce((sum, row) => sum + row.total, 0);
  const answeredTotal = categories.reduce((sum, row) => sum + row.answered, 0);

  return json({
    total,
    answered: answeredTotal,
    publicAnswers: Number(publicAnswers?.count || 0),
    completion: total > 0 ? Math.round((answeredTotal / total) * 100) : 0,
    categories,
  });
}

async function handleMyAnswers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureQuestionBank();
  const rows = await getDB().prepare(`
    SELECT a.*, q.question_text, q.category, q.options_json
    FROM user_match_answers a JOIN match_questions q ON q.id = a.question_id
    WHERE a.uid = ? ORDER BY a.updated_at DESC
  `).bind(auth.uid).all<AnswerRow & { question_text: string; category: string; options_json: string }>();

  return json({
    answers: (rows.results || []).map((row) => ({
      questionId: row.question_id,
      questionText: row.question_text,
      category: row.category,
      options: parseJson<Option[]>(row.options_json, []),
      ...mapAnswer(row),
    })),
  });
}

interface AnswerInput {
  questionId: string;
  answerIds: string[];
  importance: Importance;
  acceptableAnswerIds: string[];
  acceptableImportance: Importance;
  explanation: string;
  isPublic: boolean;
}

async function handleSaveAnswers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureQuestionBank();
  const db = getDB();

  const limit = await checkRateLimit(db, `match-questions:${auth.uid}`, 30, 60 * 60_000);
  if (!limit.allowed) return err("Too many answer changes. Try again later.", 429);

  const body = await c.req.json().catch(() => null) as { answers?: unknown } | null;
  if (!body || !Array.isArray(body.answers) || body.answers.length === 0 || body.answers.length > MAX_ANSWERS_PER_WRITE) {
    return err(`Submit between 1 and ${MAX_ANSWERS_PER_WRITE} answers.`, 400);
  }

  const ids = new Set<string>();
  for (const value of body.answers) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return err("Invalid answer.", 400);
    const row = value as Record<string, unknown>;
    if (typeof row.questionId !== "string" || !row.questionId.trim() || row.questionId.length > 80) {
      return err("Each answer needs a questionId.", 400);
    }
    if (ids.has(row.questionId)) return err("Answer each question once per request.", 400);
    ids.add(row.questionId);
  }

  const placeholders = [...ids].map(() => "?").join(",");
  const questions = await db.prepare(
    `SELECT id, options_json FROM match_questions WHERE id IN (${placeholders})`,
  ).bind(...ids).all<{ id: string; options_json: string }>();
  const byId = new Map((questions.results || []).map((row) => [row.id, parseJson<Option[]>(row.options_json, [])]));
  if (byId.size !== ids.size) return err("One or more questions are no longer available.", 400);

  const prepared: AnswerInput[] = [];
  for (const value of body.answers) {
    const row = value as Record<string, unknown>;
    const questionId = String(row.questionId);
    const options = byId.get(questionId) || [];
    const valid = new Set(options.map((option) => option.id));

    const answerIds = uniqueStrings(row.answerIds, MAX_OPTIONS);
    if (answerIds.length === 0 || answerIds.some((id) => !valid.has(id))) {
      return err("Choose at least one valid option for every question.", 400);
    }
    const acceptable = row.acceptableAnswerIds === undefined
      ? answerIds
      : uniqueStrings(row.acceptableAnswerIds, MAX_OPTIONS);
    if (acceptable.length === 0 || acceptable.some((id) => !valid.has(id))) {
      return err("Acceptable answers must be valid options.", 400);
    }
    prepared.push({
      questionId,
      answerIds,
      importance: importanceOf(row.importance, "somewhat"),
      acceptableAnswerIds: acceptable,
      acceptableImportance: importanceOf(row.acceptableImportance, "somewhat"),
      explanation: typeof row.explanation === "string" ? row.explanation.normalize("NFC").trim().slice(0, MAX_EXPLANATION) : "",
      isPublic: row.isPublic !== false,
    });
  }

  const stamp = nowIso();
  await db.batch(prepared.map((answer) => db.prepare(`
    INSERT INTO user_match_answers
      (uid, question_id, answer_ids_json, own_importance, acceptable_answers_json,
       acceptable_importance, explanation, is_public, answered_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, question_id) DO UPDATE SET
      answer_ids_json = excluded.answer_ids_json,
      own_importance = excluded.own_importance,
      acceptable_answers_json = excluded.acceptable_answers_json,
      acceptable_importance = excluded.acceptable_importance,
      explanation = excluded.explanation,
      is_public = excluded.is_public,
      updated_at = excluded.updated_at
  `).bind(
    auth.uid, answer.questionId, JSON.stringify(answer.answerIds), answer.importance,
    JSON.stringify(answer.acceptableAnswerIds), answer.acceptableImportance,
    answer.explanation, answer.isPublic ? 1 : 0, stamp, stamp,
  )));

  // A changed answer invalidates every cached pair score that contains it.
  await db.prepare("DELETE FROM question_match_scores WHERE uid_a = ? OR uid_b = ?").bind(auth.uid, auth.uid).run();

  return json({ saved: prepared.length, updatedAt: stamp });
}

async function handleDeleteAnswer(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const questionId = c.req.param("questionId");
  if (!questionId || questionId.length > 80) return err("Invalid question.", 400);

  const db = getDB();
  const result = await db.prepare("DELETE FROM user_match_answers WHERE uid = ? AND question_id = ?")
    .bind(auth.uid, questionId).run();
  await db.prepare("DELETE FROM question_match_scores WHERE uid_a = ? OR uid_b = ?").bind(auth.uid, auth.uid).run();
  return json({ deleted: Number(result.meta?.changes || 0) > 0 });
}

async function blockedPair(uidA: string, uidB: string): Promise<boolean> {
  if (uidA === uidB) return false;
  const row = await getDB().prepare(`SELECT 1 AS blocked FROM blocks
    WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1`)
    .bind(uidA, uidB, uidB, uidA).first();
  return Boolean(row);
}

async function handlePublicAnswers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const targetUid = c.req.param("uid");
  if (!targetUid || targetUid === auth.uid) return err("Choose a matched member.", 400);
  if (!await findSharedMatchId(auth.uid, targetUid)) return err("Answers are only visible to matched members.", 403);
  if (await blockedPair(auth.uid, targetUid)) return err("This member is unavailable.", 403);

  const rows = await getDB().prepare(`
    SELECT a.question_id, a.answer_ids_json, a.own_importance, a.updated_at,
           q.question_text, q.category, q.options_json
    FROM user_match_answers a JOIN match_questions q ON q.id = a.question_id
    WHERE a.uid = ? AND a.is_public = 1 AND q.is_public = 1
    ORDER BY q.display_order, q.category
  `).bind(targetUid).all<{
    question_id: string; answer_ids_json: string; own_importance: string; updated_at: string;
    question_text: string; category: string; options_json: string;
  }>();

  return json({
    uid: targetUid,
    answers: (rows.results || []).map((row) => {
      const options = parseJson<Option[]>(row.options_json, []);
      const selected = parseJson<string[]>(row.answer_ids_json, []);
      return {
        questionId: row.question_id,
        questionText: row.question_text,
        category: row.category,
        answerTexts: optionTexts(options, selected),
        importance: row.own_importance,
        updatedAt: row.updated_at,
      };
    }),
  });
}

type PairAnswer = {
  question_id: string;
  question_text: string;
  category: string;
  options_json: string;
  answer_ids_json: string;
  own_importance: string;
  acceptable_answers_json: string;
  acceptable_importance: string;
  is_public: number;
};

type AlignedQuestion = {
  questionId: string;
  questionText: string;
  category: string;
  weight: number;
  myAnswer: string[];
  theirAnswer: string[];
};

function scoreAnswers(mine: Map<string, PairAnswer>, theirs: Map<string, PairAnswer>) {
  let weightTotal = 0;
  let satisfiedTotal = 0;
  let enemyWeight = 0;
  const dimensions: Record<string, { compared: number; satisfied: number; weight: number; enemyWeight: number }> = {};
  const aligned: AlignedQuestion[] = [];
  const conflicting: AlignedQuestion[] = [];
  const pending: string[] = [];

  for (const [questionId, a] of mine) {
    const b = theirs.get(questionId);
    if (!b) { pending.push(questionId); continue; }

    const aOptions = new Set(parseJson<string[]>(a.answer_ids_json, []));
    const bOptions = new Set(parseJson<string[]>(b.answer_ids_json, []));
    const aAccept = new Set(parseJson<string[]>(a.acceptable_answers_json, []));
    const bAccept = new Set(parseJson<string[]>(b.acceptable_answers_json, []));
    if (aAccept.size === 0) aOptions.forEach((id) => aAccept.add(id));
    if (bAccept.size === 0) bOptions.forEach((id) => bAccept.add(id));

    const aSatisfied = [...bOptions].some((id) => aAccept.has(id));
    const bSatisfied = [...aOptions].some((id) => bAccept.has(id));
    const satisfaction = (Number(aSatisfied) + Number(bSatisfied)) / 2;

    const aWeight = Math.max(IMPORTANCE_WEIGHT[a.own_importance as Importance] ?? 1, IMPORTANCE_WEIGHT[a.acceptable_importance as Importance] ?? 1);
    const bWeight = Math.max(IMPORTANCE_WEIGHT[b.own_importance as Importance] ?? 1, IMPORTANCE_WEIGHT[b.acceptable_importance as Importance] ?? 1);
    if (aWeight === 0 && bWeight === 0) continue;
    // A mandatory answer from either side owns the whole question.
    const weight = Math.max(1, aWeight, bWeight);

    weightTotal += weight;
    satisfiedTotal += satisfaction * weight;
    if (!aSatisfied && !bSatisfied) enemyWeight += weight;

    const dim = dimensions[a.category] || (dimensions[a.category] = { compared: 0, satisfied: 0, weight: 0, enemyWeight: 0 });
    dim.compared++;
    dim.satisfied += satisfaction;
    dim.weight += weight;
    if (!aSatisfied && !bSatisfied) dim.enemyWeight += weight;

    // A member who marked an answer private still contributes to the score,
    // but their option text is never echoed back in the explanation lists.
    if (a.is_public && b.is_public) {
      const options = parseJson<Option[]>(a.options_json, []);
      const entry: AlignedQuestion = {
        questionId,
        questionText: a.question_text,
        category: a.category,
        weight,
        myAnswer: optionTexts(options, [...aOptions]),
        theirAnswer: optionTexts(options, [...bOptions]),
      };
      if (satisfaction >= 0.75) aligned.push(entry);
      else if (satisfaction <= 0.25) conflicting.push(entry);
    }
  }

  // Questions only the other member answered are equally pending.
  for (const questionId of theirs.keys()) {
    if (!mine.has(questionId)) pending.push(questionId);
  }

  const pct = (part: number, total: number) => total > 0 ? Math.round((part / total) * 100) : 0;
  return {
    compared: Object.values(dimensions).reduce((sum, dim) => sum + dim.compared, 0),
    matchPercentage: pct(satisfiedTotal, weightTotal),
    enemyPercentage: pct(enemyWeight, weightTotal),
    dimensionScores: Object.fromEntries(Object.entries(dimensions).map(([category, dim]) => [category, {
      compared: dim.compared,
      matchPercentage: pct(dim.satisfied, dim.weight),
      enemyPercentage: pct(dim.enemyWeight, dim.weight),
    }])),
    topAligned: aligned.sort((x, y) => y.weight - x.weight).slice(0, 5),
    topConflicting: conflicting.sort((x, y) => y.weight - x.weight).slice(0, 5),
    pending,
  };
}

async function loadAnswers(uid: string): Promise<Map<string, PairAnswer>> {
  const rows = await getDB().prepare(`
    SELECT a.question_id, a.answer_ids_json, a.own_importance, a.acceptable_answers_json, a.acceptable_importance,
           a.is_public, q.question_text, q.category, q.options_json
    FROM user_match_answers a JOIN match_questions q ON q.id = a.question_id
    WHERE a.uid = ?
  `).bind(uid).all<PairAnswer>();
  return new Map((rows.results || []).map((row) => [row.question_id, row]));
}

async function computePair(uidA: string, uidB: string) {
  const [mine, theirs] = await Promise.all([loadAnswers(uidA), loadAnswers(uidB)]);
  const scored = scoreAnswers(mine, theirs);
  const [uidLow, uidHigh] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
  const stamp = nowIso();
  const expiresAt = new Date(Date.now() + SCORE_TTL_MS).toISOString();

  // Cached pair scores are disposable; the expires_at index keeps this sweep
  // cheap and stops the table growing with every pair ever compared.
  await getDB().prepare("DELETE FROM question_match_scores WHERE expires_at < ?").bind(stamp).run();

  await getDB().prepare(`
    INSERT INTO question_match_scores
      (uid_a, uid_b, total_questions_compared, match_percentage, enemy_percentage,
       dimension_scores_json, top_aligned_questions_json, top_conflicting_questions_json,
       computed_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid_a, uid_b) DO UPDATE SET
      total_questions_compared = excluded.total_questions_compared,
      match_percentage = excluded.match_percentage,
      enemy_percentage = excluded.enemy_percentage,
      dimension_scores_json = excluded.dimension_scores_json,
      top_aligned_questions_json = excluded.top_aligned_questions_json,
      top_conflicting_questions_json = excluded.top_conflicting_questions_json,
      computed_at = excluded.computed_at,
      expires_at = excluded.expires_at
  `).bind(
    uidLow, uidHigh, scored.compared, scored.matchPercentage, scored.enemyPercentage,
    JSON.stringify(scored.dimensionScores), JSON.stringify(scored.topAligned),
    JSON.stringify(scored.topConflicting), stamp, expiresAt,
  ).run();

  return {
    ...scored,
    answeredByMe: mine.size,
    answeredByThem: theirs.size,
    computedAt: stamp,
    expiresAt,
    cached: false,
  };
}

async function cachedPair(uidA: string, uidB: string, refresh: boolean) {
  if (!refresh) {
    const [uidLow, uidHigh] = uidA < uidB ? [uidA, uidB] : [uidB, uidA];
    const row = await getDB().prepare(`
      SELECT * FROM question_match_scores WHERE uid_a = ? AND uid_b = ? AND expires_at > ?
    `).bind(uidLow, uidHigh, nowIso()).first<Record<string, unknown>>();
    if (row) {
      return {
        compared: Number(row.total_questions_compared) || 0,
        matchPercentage: Number(row.match_percentage) || 0,
        enemyPercentage: Number(row.enemy_percentage) || 0,
        dimensionScores: parseJson<Record<string, unknown>>(row.dimension_scores_json, {}),
        topAligned: parseJson<unknown[]>(row.top_aligned_questions_json, []),
        topConflicting: parseJson<unknown[]>(row.top_conflicting_questions_json, []),
        pending: [] as string[],
        answeredByMe: null,
        answeredByThem: null,
        computedAt: String(row.computed_at || ""),
        expiresAt: String(row.expires_at || ""),
        cached: true,
      };
    }
  }
  return computePair(uidA, uidB);
}

async function ensurePairAccess(c: Ctx, targetUid: string): Promise<Response | null> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!targetUid || targetUid === auth.uid) return err("Choose a matched member.", 400);
  if (!await findSharedMatchId(auth.uid, targetUid)) return err("Compatibility is only available for matches.", 403);
  if (await blockedPair(auth.uid, targetUid)) return err("This member is unavailable.", 403);
  return null;
}

async function handleCompatibility(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const targetUid = c.req.param("uid");
  const denied = await ensurePairAccess(c, targetUid);
  if (denied) return denied;
  await ensureQuestionBank();

  const limit = await checkRateLimit(getDB(), `question-score:${auth.uid}`, 120, 60 * 60_000);
  if (!limit.allowed) return err("Too many compatibility checks. Try again later.", 429);

  const score = await cachedPair(auth.uid, targetUid, c.req.query("refresh") === "1");
  return json({ targetUid, ...score });
}

async function handleRankedMatches(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  await ensureQuestionBank();
  const db = getDB();
  const limit = Math.min(20, Math.max(1, Number(c.req.query("limit") || 10) || 10));

  const matches = await db.prepare(`
    SELECT other.uid, p.full_name, p.photos
    FROM match_participants mine
    JOIN match_participants other ON other.match_id = mine.match_id AND other.uid <> mine.uid
    JOIN profiles p ON p.uid = other.uid
    WHERE mine.uid = ?
    ORDER BY mine.match_id DESC
    LIMIT 30
  `).bind(auth.uid).all<{ uid: string; full_name: string | null; photos: string | null }>();

  const items: Array<Record<string, unknown>> = [];
  let computed = 0;
  for (const row of matches.results || []) {
    if (await blockedPair(auth.uid, row.uid)) continue;
    // Bounded live computation: cache hits are free, misses are capped.
    const score = await cachedPair(auth.uid, row.uid, false);
    if (!score.cached) {
      computed++;
      if (computed >= 12) continue;
    }
    const photos = parseJson<string[]>(row.photos, []);
    items.push({
      uid: row.uid,
      name: row.full_name || "Meetzo member",
      photo: photos[0] || null,
      matchPercentage: score.matchPercentage,
      enemyPercentage: score.enemyPercentage,
      compared: score.compared,
      computedAt: score.computedAt,
      cached: score.cached,
    });
  }

  const thresholds = await loadQuestionThresholds(auth.uid);
  const filtered = thresholds
    ? items.filter((item) =>
        Number(item.matchPercentage) >= thresholds.minMatch &&
        Number(item.enemyPercentage) <= thresholds.maxEnemy)
    : items;

  filtered.sort((a, b) => Number(b.matchPercentage) - Number(a.matchPercentage));
  return json({
    matches: filtered.slice(0, limit),
    thresholds: thresholds || { minMatch: 0, maxEnemy: 100 },
  });
}

// ---------------------------------------------------------------------------
// Admin routes
// ---------------------------------------------------------------------------

async function handleAdminQuestions(c: Ctx): Promise<Response> {
  const session = await requireAdminAccess(c, "admin");
  if (!session) return err("Forbidden", 403);
  await ensureQuestionBank();

  const rows = await getDB().prepare(`
    SELECT q.*,
           (SELECT COUNT(*) FROM user_match_answers a WHERE a.question_id = q.id) AS answer_count,
           (SELECT COUNT(*) FROM user_match_answers a WHERE a.question_id = q.id AND a.is_public = 1) AS public_count
    FROM match_questions q
    ORDER BY q.display_order, q.category, q.id
  `).all<QuestionRow & { answer_count: number; public_count: number }>();

  return json({
    questions: (rows.results || []).map((row) => ({
      ...mapQuestion(row),
      answerCount: Number(row.answer_count) || 0,
      publicAnswerCount: Number(row.public_count) || 0,
    })),
  });
}

async function handleAdminUpdateQuestion(c: Ctx): Promise<Response> {
  const session = await requireAdminAccess(c, "admin");
  if (!session) return err("Forbidden", 403);
  const id = c.req.param("id");
  if (!id || id.length > 80) return err("Invalid question.", 400);

  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return err("Invalid body.", 400);

  const updates: string[] = [];
  const params: unknown[] = [];
  if (typeof body.isPublic === "boolean") { updates.push("is_public = ?"); params.push(body.isPublic ? 1 : 0); }
  if (typeof body.isPremium === "boolean") { updates.push("is_premium = ?"); params.push(body.isPremium ? 1 : 0); }
  if (Number.isSafeInteger(body.displayOrder)) { updates.push("display_order = ?"); params.push(Number(body.displayOrder)); }
  if (updates.length === 0) return err("Nothing to update.", 400);

  updates.push("updated_at = ?");
  params.push(nowIso(), id);
  const result = await getDB().prepare(`UPDATE match_questions SET ${updates.join(", ")} WHERE id = ?`)
    .bind(...params).run();
  return json({ updated: Number(result.meta?.changes || 0) > 0 });
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerMatchQuestionRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/questions", handleListQuestions);
  app.get("/api/questions/summary", handleQuestionSummary);
  app.get("/api/questions/answers", handleMyAnswers);
  app.put("/api/questions/answers", handleSaveAnswers);
  app.delete("/api/questions/answers/:questionId", handleDeleteAnswer);
  app.get("/api/questions/public/:uid", handlePublicAnswers);
  app.get("/api/questions/compatibility/:uid", handleCompatibility);
  app.get("/api/questions/matches", handleRankedMatches);
  app.get("/api/admin/questions", handleAdminQuestions);
  app.patch("/api/admin/questions/:id", handleAdminUpdateQuestion);
}
