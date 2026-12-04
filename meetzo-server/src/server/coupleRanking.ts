import { createHash } from "node:crypto";
import type { Context } from "hono";
import { checkRateLimit, getDB, json, err, type AppVariables } from "./env.js";

type Ctx = Context<{ Variables: AppVariables }>;
const periods = { week: 7, month: 30, year: 365 } as const;
type Rank = { id: string; score: number; own: number };

export async function handleCoupleRanking(c: Ctx): Promise<Response> {
  const user = c.get("user");
  if (!user) return err("Unauthorized", 401);
  const period = c.req.query("period") || "week";
  if (!Object.hasOwn(periods, period)) return err("Invalid ranking period", 400);
  const db = getDB();
  const limit = await checkRateLimit(db, "couple-ranking-read:" + user.uid, 30, 60_000);
  if (!limit.allowed) return err("Try again in a moment.", 429);
  const day = new Date().toISOString().slice(0, 10);
  const days = periods[period as keyof typeof periods];
  const rows = await db.prepare(`
    WITH entrants AS (
      SELECT s.id, s.match_id, date(max(o.joined_at)) AS joined,
        min(o.uid) AS first_uid, max(o.uid) AS second_uid,
        max(CASE WHEN o.uid = ? THEN 1 ELSE 0 END) AS own
      FROM couple_spaces s
      JOIN couple_ranking_opt_in o ON o.space_id = s.id
      JOIN couple_members m ON m.space_id = s.id AND m.uid = o.uid AND m.consent = 'accepted'
      WHERE s.status = 'active'
      GROUP BY s.id HAVING count(*) = 2
    ), windows AS (
      SELECT *, max(joined, date(?, '-' || (? - 1) || ' days')) AS since FROM entrants
    ), measured AS (
      SELECT w.id, w.own,
        (SELECT count(*) FROM (
          SELECT substr(m.timestamp, 1, 10) AS day
          FROM messages m WHERE m.match_id = w.match_id AND m.timestamp >= w.since
            AND m.sender_uid IN (w.first_uid, w.second_uid)
          GROUP BY day HAVING count(DISTINCT m.sender_uid) = 2
        )) AS shared_days,
        (SELECT count(*) FROM matches x
          WHERE x.id <> w.match_id AND x.created_at >= w.since
            AND EXISTS (SELECT 1 FROM json_each(x.users) u WHERE u.value IN (w.first_uid, w.second_uid))
        ) AS other_matches,
        (SELECT count(DISTINCT substr(m.timestamp, 1, 10)) FROM messages m
          WHERE m.sender_uid IN (w.first_uid, w.second_uid) AND m.match_id <> w.match_id AND m.timestamp >= w.since
        ) AS other_chat_days
      FROM windows w
    )
    SELECT id, own, CAST(round(max(0, min(100, (100.0 * shared_days - 45 * other_chat_days - 100 * other_matches) / ?))) AS INTEGER) AS score
    FROM measured WHERE shared_days > 0 ORDER BY score DESC, id LIMIT 100
  `).bind(user.uid, day, days, days).all<Rank>();
  const memberships = await db.prepare(
    "SELECT space_id FROM couple_ranking_opt_in WHERE uid = ?",
  ).bind(user.uid).all<{ space_id: string }>();
  return json({
    joined: (memberships.results || []).map((row) => row.space_id),
    entries: (rows.results || []).map((row, index) => ({
      rank: index + 1, alias: createHash("sha256").update(row.id).digest("hex").slice(0, 8).toUpperCase(),
      score: row.score, own: Boolean(row.own),
    })),
  });
}

export async function handleCoupleRankingConsent(c: Ctx): Promise<Response> {
  const user = c.get("user");
  if (!user) return err("Unauthorized", 401);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.spaceId !== "string" || typeof body.enabled !== "boolean") return err("Invalid selection", 400);
  const db = getDB();
  const rate = await checkRateLimit(db, "couple-ranking:" + user.uid, 20, 60_000);
  if (!rate.allowed) return err("Try again in a moment.", 429);
  if (!body.enabled) {
    await db.prepare("DELETE FROM couple_ranking_opt_in WHERE space_id = ? AND uid = ?").bind(body.spaceId, user.uid).run();
    return json({ ok: true });
  }
  const result = await db.prepare(`
    INSERT OR IGNORE INTO couple_ranking_opt_in (space_id, uid, joined_at)
    SELECT s.id, m.uid, ? FROM couple_members m JOIN couple_spaces s ON s.id = m.space_id
    WHERE s.id = ? AND m.uid = ? AND m.consent = 'accepted' AND s.status = 'active'
  `).bind(new Date().toISOString(), body.spaceId, user.uid).run();
  if (!result.meta?.changes) {
    const existing = await db.prepare("SELECT 1 FROM couple_ranking_opt_in WHERE space_id = ? AND uid = ?").bind(body.spaceId, user.uid).first();
    if (!existing) return err("Active Couple Space required", 404);
  }
  return json({ ok: true });
}
