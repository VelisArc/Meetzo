import { createHash } from "node:crypto";
import type { Context } from "hono";
import { countryFromLocation } from "../shared/common.js";
import { checkRateLimit, getDB, json, err, type AppVariables } from "./env.js";
import { resolvePublicMediaUrl } from "./api.js";

type Ctx = Context<{ Variables: AppVariables }>;
const periods = { week: 7, month: 30, year: 365 } as const;
type Rank = {
  id: string; score: number; own: number; sharing: number; shared_days: number;
  other_matches: number; other_friends: number;
  first_uid: string; second_uid: string; first_name: string; second_name: string;
  first_photos: string | null; second_photos: string | null;
  first_verified: string | null; second_verified: string | null;
  first_age: number | null; second_age: number | null;
  first_location: string | null; second_location: string | null;
  first_hidden: string | null; second_hidden: string | null;
  first_visible: number; second_visible: number;
};

function firstPhotoUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        const resolved = resolvePublicMediaUrl(item);
        if (resolved) return resolved;
      }
      return null;
    }
  } catch { /* fallback if plain url */ }
  return resolvePublicMediaUrl(raw);
}

function coupleTier(rank: number, score: number): string {
  if (rank === 1 || score >= 50) return "Royal Crown";
  if (score >= 30) return "Diamond Duo";
  if (score >= 18) return "Gold Flame";
  if (score >= 10) return "Silver Spark";
  return "Rising Couple";
}

export async function handleCoupleRanking(c: Ctx): Promise<Response> {
  const user = c.get("user");
  if (!user) return err("Unauthorized", 401);
  const period = c.req.query("period") || "week";
  const page = Number(c.req.query("page") || "1");
  const requestedCountry = c.req.query("country") || "";
  const country = countryFromLocation(requestedCountry);
  if (!Object.hasOwn(periods, period) || !Number.isSafeInteger(page) || page < 1 || page > 10_000 || (requestedCountry && !country)) {
    return err("Invalid ranking filters", 400);
  }
  const db = getDB();
  const limit = await checkRateLimit(db, "couple-ranking-read:" + user.uid, 30, 60_000);
  if (!limit.allowed) return err("Try again in a moment.", 429);
  const day = new Date().toISOString().slice(0, 10);
  const days = periods[period as keyof typeof periods];
  const rows = await db.prepare(`
    WITH entrants AS (
      SELECT s.id, s.match_id, max(o.joined_at) AS joined, min(o.share_profile) AS sharing,
        min(o.uid) AS first_uid, max(o.uid) AS second_uid,
        max(CASE WHEN o.uid = ? THEN 1 ELSE 0 END) AS own
      FROM couple_spaces s
      JOIN couple_ranking_opt_in o ON o.space_id = s.id
      JOIN couple_members m ON m.space_id = s.id AND m.uid = o.uid AND m.consent = 'accepted'
      WHERE s.status = 'active'
      GROUP BY s.id HAVING count(*) = 2
    ), windows AS (
      SELECT *, max(joined, date(?, '-' || (? - 1) || ' days') || 'T00:00:00.000Z') AS since FROM entrants
    ), measured AS (
      SELECT w.*,
        (SELECT count(*) FROM (
          SELECT substr(m.timestamp, 1, 10) AS day FROM messages m
          WHERE m.match_id = w.match_id AND m.timestamp >= substr(w.since,1,10)
            AND julianday(m.timestamp) >= julianday(w.since)
            AND m.sender_uid IN (w.first_uid, w.second_uid)
          GROUP BY day HAVING count(DISTINCT m.sender_uid) = 2
        )) AS shared_days,
        (SELECT count(*) FROM (
          SELECT x.id AS event_id FROM matches x
          WHERE x.id <> w.match_id AND x.created_at >= substr(w.since,1,10) AND julianday(x.created_at) >= julianday(w.since)
            AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(x.users) THEN x.users ELSE '[]' END) u WHERE u.value IN (w.first_uid, w.second_uid))
          UNION SELECT event_id FROM couple_ranking_signal_events WHERE space_id = w.id AND kind = 'match'
            AND event_at >= substr(w.since,1,10) AND julianday(event_at) >= julianday(w.since)
        )) AS other_matches,
        (SELECT count(*) FROM (
          SELECT fc.id AS event_id FROM friend_connections fc
          WHERE fc.status = 'accepted'
            AND julianday(COALESCE(fc.responded_at, fc.updated_at, fc.created_at, fc.initiated_at)) >= julianday(w.since)
            AND (
              COALESCE(fc.requester_uid, fc.uid) IN (w.first_uid, w.second_uid)
              OR COALESCE(fc.addressee_uid, fc.friend_uid) IN (w.first_uid, w.second_uid)
            )
            AND NOT (
              COALESCE(fc.requester_uid, fc.uid) IN (w.first_uid, w.second_uid)
              AND COALESCE(fc.addressee_uid, fc.friend_uid) IN (w.first_uid, w.second_uid)
            )
          UNION SELECT event_id FROM couple_ranking_signal_events WHERE space_id = w.id AND kind = 'friend'
            AND julianday(event_at) >= julianday(w.since)
        )) AS other_friends,
        (SELECT count(*) FROM (
          SELECT substr(m.timestamp, 1, 10) AS day FROM messages m
          WHERE m.sender_uid IN (w.first_uid, w.second_uid) AND m.match_id <> w.match_id
            AND m.timestamp >= substr(w.since,1,10) AND julianday(m.timestamp) >= julianday(w.since)
          UNION SELECT day FROM couple_ranking_signal_days WHERE space_id = w.id AND kind = 'chat' AND day >= substr(w.since, 1, 10)
        )) AS other_chat_days
      FROM windows w
    )
    SELECT m.id, m.own, m.sharing, m.first_uid, m.second_uid, m.shared_days, m.other_matches, m.other_friends,
      a.full_name AS first_name, b.full_name AS second_name,
      a.photos AS first_photos, b.photos AS second_photos,
      a.verified AS first_verified, b.verified AS second_verified,
      a.age AS first_age, b.age AS second_age,
      a.location AS first_location, b.location AS second_location,
      pa.location_visibility AS first_hidden, pb.location_visibility AS second_hidden,
      (a.incognito = 0 AND a.moderation_status = 'clear') AS first_visible,
      (b.incognito = 0 AND b.moderation_status = 'clear') AS second_visible,
      CAST(round(max(0,
        CASE WHEN EXISTS (SELECT 1 FROM matches home WHERE home.id = m.match_id AND julianday(home.created_at) >= julianday(m.since)) THEN 10 ELSE 0 END
        + m.shared_days - 10 * m.other_matches - 10 * m.other_friends - m.other_chat_days
      )) AS INTEGER) AS score
    FROM measured m JOIN profiles a ON a.uid = m.first_uid JOIN profiles b ON b.uid = m.second_uid
    LEFT JOIN user_privacy_preferences pa ON pa.uid = a.uid
    LEFT JOIN user_privacy_preferences pb ON pb.uid = b.uid
    WHERE NOT EXISTS (SELECT 1 FROM blocks bl WHERE
      (bl.blocker_uid = ? AND bl.blocked_uid IN (m.first_uid, m.second_uid)) OR
      (bl.blocked_uid = ? AND bl.blocker_uid IN (m.first_uid, m.second_uid)))
    ORDER BY score DESC, m.id
  `).bind(user.uid, day, days, user.uid, user.uid).all<Rank>();
  const memberships = await db.prepare(
    "SELECT space_id, share_profile FROM couple_ranking_opt_in WHERE uid = ?",
  ).bind(user.uid).all<{ space_id: string; share_profile: number }>();
  const entries = (rows.results || []).map((row, idx) => {
    const visible = Boolean(row.own) || Boolean(row.sharing && row.first_visible && row.second_visible);
    const locations = visible
      ? [row.first_hidden !== "hidden" ? countryFromLocation(row.first_location) : "",
         row.second_hidden !== "hidden" ? countryFromLocation(row.second_location) : ""].filter(Boolean)
      : [];
    const sharedDays = Number(row.shared_days || 0);
    const loyaltyIndex = Math.min(100, Math.max(0, 60 + sharedDays * 5 - Number(row.other_matches || 0) * 15 - Number(row.other_friends || 0) * 10));
    return {
      alias: createHash("sha256").update(row.id).digest("hex").slice(0, 8).toUpperCase(),
      score: row.score,
      own: Boolean(row.own),
      countries: [...new Set(locations)],
      daysTogether: sharedDays,
      loyaltyIndex,
      tierHint: coupleTier(idx + 1, row.score),
      profiles: visible
        ? [
            {
              uid: row.first_uid,
              name: row.first_name,
              photo: firstPhotoUrl(row.first_photos),
              verified: row.first_verified === "verified",
              age: row.first_age ?? null,
            },
            {
              uid: row.second_uid,
              name: row.second_name,
              photo: firstPhotoUrl(row.second_photos),
              verified: row.second_verified === "verified",
              age: row.second_age ?? null,
            },
          ]
        : [],
    };
  });
  const countries = [...new Set(entries.flatMap((row) => row.countries))].sort();
  const filtered = country ? entries.filter((row) => row.countries.includes(country)) : entries;
  const offset = (page - 1) * 25;
  return json({
    joined: (memberships.results || []).map((row) => row.space_id),
    sharing: (memberships.results || []).filter((row) => row.share_profile).map((row) => row.space_id),
    countries, total: filtered.length,
    entries: filtered.slice(offset, offset + 25).map((entry, index) => {
      const rank = offset + index + 1;
      return { ...entry, rank, tier: coupleTier(rank, entry.score) };
    }),
  });
}

export async function handleCoupleRankingConsent(c: Ctx): Promise<Response> {
  const user = c.get("user");
  if (!user) return err("Unauthorized", 401);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.spaceId !== "string" || typeof body.enabled !== "boolean" ||
      (body.shareProfile !== undefined && typeof body.shareProfile !== "boolean")) return err("Invalid selection", 400);
  const db = getDB();
  const rate = await checkRateLimit(db, "couple-ranking:" + user.uid, 20, 60_000);
  if (!rate.allowed) return err("Try again in a moment.", 429);
  if (!body.enabled) {
    await db.batch([
      db.prepare("DELETE FROM couple_ranking_signal_days WHERE space_id = ? AND EXISTS (SELECT 1 FROM couple_ranking_opt_in WHERE space_id = ? AND uid = ?)")
        .bind(body.spaceId, body.spaceId, user.uid),
      db.prepare("DELETE FROM couple_ranking_signal_events WHERE space_id = ? AND EXISTS (SELECT 1 FROM couple_ranking_opt_in WHERE space_id = ? AND uid = ?)")
        .bind(body.spaceId, body.spaceId, user.uid),
      db.prepare("DELETE FROM couple_ranking_opt_in WHERE space_id = ? AND uid = ?").bind(body.spaceId, user.uid),
    ]);
    return json({ ok: true });
  }
  const result = await db.prepare(`
    INSERT INTO couple_ranking_opt_in (space_id, uid, joined_at, share_profile)
    SELECT s.id, m.uid, ?, ? FROM couple_members m JOIN couple_spaces s ON s.id = m.space_id
    WHERE s.id = ? AND m.uid = ? AND m.consent = 'accepted' AND s.status = 'active'
    ON CONFLICT(space_id, uid) DO UPDATE SET share_profile = CASE WHEN ? IS NULL THEN share_profile ELSE excluded.share_profile END
  `).bind(new Date().toISOString(), body.shareProfile ? 1 : 0, body.spaceId, user.uid, body.shareProfile === undefined ? null : Number(body.shareProfile)).run();
  if (!result.meta?.changes) return err("Active Couple Space required", 404);
  return json({ ok: true });
}
