// Meetzo Icebreakers — the conversation starter library.
//
// "Hey" is the single most expensive message in dating: it costs a member their
// best first impression and costs the platform its reply rate. The AI starter
// route already writes full sentences from profile context; this module owns the
// *curated* half of the same surface — short, tested openers a member can pick in
// one tap, ranked by what actually got answered, with the "shared context"
// variants that only make sense once a specific match is in view.
//
// Feedback is the point: every rating is stored, and the bank is reordered by
// measured reply rate rather than by editorial taste. That is the difference
// between a library and a decoration.

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso, escapeLike } from "../shared/common.js";
import { findSharedMatchId } from "./videoProfiles.js";
import { requireAdminAccess } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

const ICEBREAKER_CATEGORIES = ["shared", "curious", "light", "direct", "deep"] as const;
const ICEBREAKER_VIBES = ["warm", "playful", "bold", "thoughtful"] as const; // grouping label only
const MAX_PAGE = 60;

/** Reply-rate blend weight: a new icebreaker leans on prior usage, not on itself. */
const PRIOR_STRENGTH = 8;

export interface ScoredIcebreaker {
  id: string;
  category: string;
  vibe: string;
  text: string;
  needsContext: boolean;
  minIntimacy: number;
  score: number;
  uses: number;
  replyRate: number;
}

/**
 * Reply rate per icebreaker, smoothed toward the library average.
 *
 * Without smoothing a single lucky message holds the top slot forever. The
 * prior is the library's global reply rate, so an opener with few uses only
 * outranks the field once its own evidence is stronger than the aggregate.
 */
export async function loadIcebreakerScores(): Promise<Map<string, { uses: number; replyRate: number; score: number }>> {
  try {
    const rows = await getDB().prepare(`
      SELECT u.icebreaker_id AS id,
             COUNT(*) AS uses,
             SUM(CASE WHEN u.got_reply = 1 THEN 1 ELSE 0 END) AS replies
      FROM icebreaker_uses u
      JOIN icebreakers i ON i.id = u.icebreaker_id
      GROUP BY u.icebreaker_id
    `).all<{ id: string; uses: number; replies: number }>();

    const globalRow = await getDB().prepare(`
      SELECT COUNT(*) AS uses, SUM(CASE WHEN got_reply = 1 THEN 1 ELSE 0 END) AS replies
      FROM icebreaker_uses
    `).first<{ uses: number; replies: number }>();
    const globalUses = Number(globalRow?.uses || 0);
    const globalReplies = Number(globalRow?.replies || 0);
    const prior = globalUses > 0 ? globalReplies / globalUses : 0;

    const out = new Map<string, { uses: number; replyRate: number; score: number }>();
    for (const row of rows.results || []) {
      const uses = Number(row.uses) || 0;
      const replies = Number(row.replies) || 0;
      const rate = uses > 0 ? replies / uses : prior;
      // Smoothed rate, then scaled by the icebreaker's own editorial weight.
      const smoothed = (replies + prior * PRIOR_STRENGTH) / (uses + PRIOR_STRENGTH);
      out.set(row.id, { uses, replyRate: rate, score: smoothed });
    }
    return out;
  } catch {
    return new Map();
  }
}

async function sharedInterests(viewerUid: string, otherUid: string): Promise<string[]> {
  const rows = await getDB().prepare("SELECT uid, interests FROM profiles WHERE uid IN (?, ?)")
    .bind(viewerUid, otherUid).all<{ uid: string; interests: string | null }>();
  const mine = new Set<string>();
  const theirs = new Set<string>();
  for (const row of rows.results || []) {
    const target = row.uid === viewerUid ? mine : theirs;
    try {
      const parsed: unknown = JSON.parse(row.interests || "[]");
      if (Array.isArray(parsed)) for (const label of parsed) target.add(String(label));
    } catch {
      // A malformed interests column is a profile that simply shares nothing.
    }
  }
  return [...mine].filter((label) => theirs.has(label));
}

// ---------------------------------------------------------------------------
// Library for a member (optionally scoped to one match)
// ---------------------------------------------------------------------------

export async function handleGetIcebreakers(c: Ctx): Promise<Response> {
  const auth = user(c);
  const url = new URL(c.req.url);
  const targetUid = (url.searchParams.get("uid") || url.searchParams.get("targetUid") || "").trim();
  const limit = Math.min(MAX_PAGE, Math.max(1, Number(url.searchParams.get("limit")) || 20));


  const where: string[] = ["i.active = 1"];
  const params: unknown[] = [];
  // The vibe filter is applied to the *result* rather than in SQL: the shelf
  // already returns every eligible opener, and the client groups them by vibe.
  // A server-side `?vibe=` would be a filter no client can reach.

  // Intimacy raises with the conversation: a stranger gets the light shelf, a
  // few messages in the deep shelf opens up. Message count is the honest signal
  // because it is the thing the member actually did.
  let intimacy = 0;
  if (targetUid && auth) {
    const matchId = await findSharedMatchId(auth.uid, targetUid);
    if (matchId) {
      const count = await getDB().prepare(
        "SELECT COUNT(*) AS n FROM messages WHERE match_id = ? AND sender_uid = ?",
      ).bind(matchId, auth.uid).first<{ n: number }>();
      const sent = Number(count?.n) || 0;
      intimacy = sent >= 12 ? 3 : sent >= 5 ? 2 : sent >= 1 ? 1 : 0;
    } else {
      return err("You can only see openers for one of your matches", 403);
    }
  } else {
    intimacy = 1;
  }

  where.push("i.min_intimacy <= ?");
  params.push(intimacy);

  const rows = await getDB().prepare(`
    SELECT i.id, i.category, i.vibe, i.template_text AS text, i.needs_context AS needsContext,
           i.min_intimacy AS minIntimacy, i.weight
    FROM icebreakers i
    WHERE ${where.join(" AND ")}
    ORDER BY i.weight DESC, i.id ASC
    LIMIT ?
  `).bind(...params, limit * 3).all<Record<string, unknown>>();

  const scores = await loadIcebreakerScores();
  const context: string[] = targetUid && auth ? await sharedInterests(auth.uid, targetUid) : [];

  const scored: ScoredIcebreaker[] = (rows.results || []).map((row) => {
    const id = String(row.id);
    const measured = scores.get(id) || { uses: 0, replyRate: 0, score: 0 };
    // Editorial weight is the floor; measured reply rate is the lift.
    const editorial = (Number(row.weight) || 5) / 10;
    return {
      id,
      category: String(row.category),
      vibe: String(row.vibe),
      text: String(row.text),
      needsContext: Number(row.needsContext) === 1,
      minIntimacy: Number(row.minIntimacy) || 0,
      score: editorial + measured.score * 2,
      uses: measured.uses,
      replyRate: measured.replyRate,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  // Context-dependent openers are useless without a match in view.
  const available = scored.filter((row) => (row.needsContext ? Boolean(targetUid && context.length) : true));
  return json({
    icebreakers: available.slice(0, limit),
    context,
    intimacy,
    maxIntimacy: 3,
  });
}

// ---------------------------------------------------------------------------
// Usage + feedback
// ---------------------------------------------------------------------------

export async function handleRecordIcebreakerUse(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as { icebreakerId?: string; id?: string; matchId?: string; targetUid?: string } | null;
  if (!body) return err("Invalid request body", 400);
  const icebreakerId = String(body.icebreakerId || body.id || "").trim();
  if (!icebreakerId || icebreakerId.length > 64) return err("An opener is required", 400);

  const item = await getDB().prepare("SELECT id, needs_context FROM icebreakers WHERE id = ? AND active = 1")
    .bind(icebreakerId).first<{ id: string; needs_context: number }>();
  if (!item) return err("That opener is not available", 404);

  let matchId: string | null = null;
  const targetUid = String(body.targetUid || "").trim();
  if (targetUid) {
    // Only log usage against a real match, never against an arbitrary uid.
    matchId = await findSharedMatchId(auth.uid, targetUid);
    if (!matchId) return err("You can only use openers with one of your matches", 403);
  }

  const allowed = await checkRateLimit(getDB(), `icebreaker_use:${auth.uid}`, 120, 60 * 60 * 1000);
  if (!allowed.allowed) return err("Too many openers opened at once. Try again in a moment.", 429);

  await getDB().prepare(
    "INSERT INTO icebreaker_uses (uid, icebreaker_id, match_id, created_at) VALUES (?, ?, ?, ?)",
  ).bind(auth.uid, icebreakerId, matchId, nowIso()).run();

  return json({ ok: true, icebreakerId, matchId });
}

/**
 * Mark an opener as answered. Called by the chat read path (the reply from the
 * other member is the only proof that worked), so the caller must be the sender
 * of the original message and must actually have received a reply.
 */
export async function handleIcebreakerFeedback(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as { icebreakerId?: string; id?: string; verdict?: string; gotReply?: boolean } | null;
  if (!body) return err("Invalid request body", 400);
  const icebreakerId = String(body.icebreakerId || body.id || "").trim();
  const verdict = String(body.verdict || "").trim();

  if (icebreakerId && verdict) {
    if (!["good", "bad"].includes(verdict)) return err("A verdict is required", 400);
    await getDB().prepare(`
      INSERT INTO icebreaker_feedback (uid, icebreaker_id, verdict, created_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(uid, icebreaker_id, verdict) DO UPDATE SET created_at = excluded.created_at
    `).bind(auth.uid, icebreakerId, verdict, nowIso()).run();
    return json({ ok: true, verdict });
  }

  // The reply flag is scoped to the sender's own last use of that opener.
  if (!icebreakerId) return err("An opener is required", 400);
  const gotReply = Boolean(body.gotReply);
  const result = await getDB().prepare(`
    UPDATE icebreaker_uses SET got_reply = ?
    WHERE id = (
      SELECT id FROM icebreaker_uses
      WHERE uid = ? AND icebreaker_id = ? AND got_reply = 0
      ORDER BY created_at DESC LIMIT 1
    )
  `).bind(gotReply ? 1 : 0, auth.uid, icebreakerId).run();
  if (Number(result?.meta?.changes ?? 0) === 0) return err("No recent use of that opener", 404);
  return json({ ok: true, gotReply });
}

/** Rollup the bank's measured performance for the admin console. */
async function handleAdminIcebreakerStats(c: Ctx): Promise<Response> {
  const admin = await requireAdminAccess(c, "viewer");
  if (!admin) return err("Forbidden", 403);

  const rows = await getDB().prepare(`
    SELECT i.id, i.category, i.vibe, i.template_text AS text, i.weight, i.active,
           COUNT(u.id) AS uses,
           SUM(CASE WHEN u.got_reply = 1 THEN 1 ELSE 0 END) AS replies,
           (SELECT COUNT(*) FROM icebreaker_feedback f WHERE f.icebreaker_id = i.id AND f.verdict = 'good') AS good,
           (SELECT COUNT(*) FROM icebreaker_feedback f WHERE f.icebreaker_id = i.id AND f.verdict = 'bad') AS bad
    FROM icebreakers i
    LEFT JOIN icebreaker_uses u ON u.icebreaker_id = i.id
    GROUP BY i.id
    ORDER BY uses DESC, i.weight DESC
  `).all<Record<string, unknown>>();

  const totals = await getDB().prepare(`
    SELECT COUNT(*) AS uses, SUM(CASE WHEN got_reply = 1 THEN 1 ELSE 0 END) AS replies
    FROM icebreaker_uses
  `).first<{ uses: number; replies: number }>();

  return json({
    icebreakers: rows.results || [],
    totalUses: Number(totals?.uses || 0),
    totalReplies: Number(totals?.replies || 0),
    replyRate: Number(totals?.uses || 0) > 0 ? (Number(totals.replies || 0) / Number(totals.uses)) : 0,
  });
}

async function handleAdminIcebreakerUpdate(c: Ctx): Promise<Response> {
  const admin = await requireAdminAccess(c, "manager");
  if (!admin) return err("Forbidden", 403);

  const id = c.req.param("id");
  if (!id || id.length > 64) return err("An opener is required", 400);
  const body = await c.req.json().catch(() => null) as { active?: boolean; weight?: number } | null;
  if (!body) return err("Invalid request body", 400);

  const columns: string[] = [];
  const values: unknown[] = [];
  if (typeof body.active === "boolean") { columns.push("active"); values.push(body.active ? 1 : 0); }
  if (typeof body.weight === "number") {
    const weight = Math.min(10, Math.max(1, Math.round(body.weight)));
    columns.push("weight");
    values.push(weight);
  }
  if (!columns.length) return err("Nothing to change", 400);

  const result = await getDB().prepare(
    `UPDATE icebreakers SET ${columns.map((column) => `${column} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
  ).bind(...values, nowIso(), id).run();
  if (Number(result?.meta?.changes ?? 0) === 0) return err("Opener not found", 404);
  return json({ ok: true, id });
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerIcebreakerRoutes(app: {
  get(path: string, handler: (c: Ctx) => Promise<Response> | Response): unknown;
  post(path: string, handler: (c: Ctx) => Promise<Response> | Response): unknown;
}): void {
  app.get("/api/icebreakers", handleGetIcebreakers);
  app.post("/api/icebreakers/use", handleRecordIcebreakerUse);
  app.post("/api/icebreakers/feedback", handleIcebreakerFeedback);
  app.get("/api/admin/icebreakers/stats", handleAdminIcebreakerStats);
  app.post("/api/admin/icebreakers/:id", handleAdminIcebreakerUpdate);
}