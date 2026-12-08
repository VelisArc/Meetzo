/**
 * Date Debrief Routes
 * Private post-date reflections with opt-in mutual reveal, insights,
 * reflection prompts, and date-plan debriefs.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, err, json } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

const REFLECTION_PROMPTS: Array<{ id: string; category: string; prompt: string }> = [
  { id: "p1", category: "chemistry", prompt: "What moment made you feel most energized or engaged during the date?" },
  { id: "p2", category: "chemistry", prompt: "Did the conversation flow naturally, or did it take work to keep going?" },
  { id: "p3", category: "chemistry", prompt: "Did you feel genuinely curious to ask more about their life?" },
  { id: "p4", category: "conversation", prompt: "What topic lit both of you up the most?" },
  { id: "p5", category: "conversation", prompt: "Did you feel listened to as much as you listened?" },
  { id: "p6", category: "conversation", prompt: "Was there anything you wished you had brought up or asked?" },
  { id: "p7", category: "values", prompt: "Did their actions match what their profile promised?" },
  { id: "p8", category: "values", prompt: "What did you notice about how they treated waitstaff, strangers, or time?" },
  { id: "p9", category: "values", prompt: "How aligned did your paces and life priorities feel?" },
  { id: "p10", category: "safety", prompt: "Did you feel your boundaries were respected throughout the date?" },
  { id: "p11", category: "safety", prompt: "Did anything feel rushing, pushy, or uncomfortable?" },
  { id: "p12", category: "safety", prompt: "Would you feel completely at ease meeting them again in a quiet setting?" },
  { id: "p13", category: "next_steps", prompt: "If you went on a second date, what kind of setting would suit you both best?" },
  { id: "p14", category: "next_steps", prompt: "Are you excited to see them again, or just hoping the feeling shows up later?" },
  { id: "p15", category: "self", prompt: "How authentic and relaxed did you feel as yourself on this date?" },
  { id: "p16", category: "self", prompt: "What is one small insight from tonight you want to bring into your next date?" },
];

function parsePhotosFirst(photosRaw: unknown): string | null {
  if (!photosRaw) return null;
  try {
    const arr = typeof photosRaw === "string" ? JSON.parse(photosRaw) : photosRaw;
    return Array.isArray(arr) && typeof arr[0] === "string" ? arr[0] : null;
  } catch {
    return null;
  }
}

function parseTags(tagsRaw: unknown): string[] {
  if (!tagsRaw) return [];
  try {
    const arr = typeof tagsRaw === "string" ? JSON.parse(tagsRaw) : tagsRaw;
    return Array.isArray(arr) ? arr.filter((t): t is string => typeof t === "string") : [];
  } catch {
    return [];
  }
}

function isoWeekKey(dateStr: string): string | null {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((d.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function computeStreakWeeks(dates: string[]): number {
  const weeks = new Set(dates.map(isoWeekKey).filter((w): w is string => Boolean(w)));
  if (weeks.size === 0) return 0;
  let streak = 0;
  const cursor = new Date();
  for (let i = 0; i < 104; i++) {
    const key = isoWeekKey(cursor.toISOString().slice(0, 10));
    if (key && weeks.has(key)) {
      streak++;
      cursor.setUTCDate(cursor.getUTCDate() - 7);
    } else if (i === 0) {
      // Allow current week to be unlogged if previous week was logged
      cursor.setUTCDate(cursor.getUTCDate() - 7);
    } else {
      break;
    }
  }
  return streak;
}

async function resolveRelationshipEligibility(uid: string, partnerUid: string): Promise<boolean> {
  if (!partnerUid || partnerUid === uid) return false;
  const db = getDB();
  const blocked = await db
    .prepare("SELECT 1 AS hit FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1")
    .bind(uid, partnerUid, partnerUid, uid)
    .first<{ hit: number }>()
    .catch(() => null);
  if (blocked?.hit) return false;

  const matched = await db
    .prepare(
      `SELECT 1 AS hit FROM matches m
       WHERE (EXISTS (SELECT 1 FROM match_participants mp1 WHERE mp1.match_id = m.id AND mp1.uid = ?)
              AND EXISTS (SELECT 1 FROM match_participants mp2 WHERE mp2.match_id = m.id AND mp2.uid = ?))
          OR (m.users LIKE ? AND m.users LIKE ?)
       LIMIT 1`
    )
    .bind(uid, partnerUid, `%"${uid}"%`, `%"${partnerUid}"%`)
    .first<{ hit: number }>()
    .catch(() => null);
  if (matched?.hit) return true;

  const coupled = await db
    .prepare(
      `SELECT 1 AS hit FROM couple_spaces cs
       JOIN match_participants mp1 ON mp1.match_id = cs.match_id AND mp1.uid = ?
       JOIN match_participants mp2 ON mp2.match_id = cs.match_id AND mp2.uid = ?
       WHERE cs.status = 'active' LIMIT 1`
    )
    .bind(uid, partnerUid)
    .first<{ hit: number }>()
    .catch(() => null);
  return Boolean(coupled?.hit);
}

function formatEntry(row: Record<string, unknown>, partner?: Record<string, unknown> | null) {
  return {
    id: String(row.id),
    partner: {
      uid: String(row.partner_uid),
      name: partner?.full_name ? String(partner.full_name) : "Match",
      photo: parsePhotosFirst(partner?.photos),
    },
    dateOn: String(row.date_on),
    datePlanId: row.date_plan_id ? String(row.date_plan_id) : null,
    mood: Number(row.mood ?? 3),
    energy: Number(row.energy ?? 3),
    spark: Number(row.spark ?? 3),
    comfort: Number(row.comfort ?? 3),
    wouldSeeAgain: (["yes", "maybe", "no"].includes(String(row.would_see_again)) ? String(row.would_see_again) : "maybe") as "yes" | "maybe" | "no",
    tags: parseTags(row.tags_json),
    note: row.note ? String(row.note) : "",
    shareWithPartner: Number(row.share_with_partner) === 1,
    safetyFlag: Number(row.safety_flag) === 1,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at || row.created_at),
  };
}

export function registerDateDebriefRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete?: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // List member's debrief reflections
  app.get("/api/debrief", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const partnerUid = c.req.query("partnerUid")?.trim();
    const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 50) || 50), 100);
    const offset = Math.max(0, Number(c.req.query("offset") || 0) || 0);
    const db = getDB();

    const where = partnerUid ? "WHERE d.owner_uid = ? AND d.partner_uid = ?" : "WHERE d.owner_uid = ?";
    const params = partnerUid ? [uid, partnerUid] : [uid];

    const [rows, countRow] = await Promise.all([
      db.prepare(
        `SELECT d.*, p.full_name, p.photos
         FROM date_debriefs d
         LEFT JOIN profiles p ON p.uid = d.partner_uid
         ${where}
         ORDER BY d.date_on DESC, d.updated_at DESC
         LIMIT ? OFFSET ?`
      ).bind(...params, limit, offset).all<Record<string, unknown>>(),
      db.prepare(`SELECT COUNT(*) AS total FROM date_debriefs d ${where}`).bind(...params).first<{ total: number }>(),
    ]);

    const total = Number(countRow?.total ?? 0);
    const entries = (rows.results || []).map((r) => formatEntry(r, { full_name: r.full_name, photos: r.photos }));
    return json({ entries, total, nextOffset: offset + entries.length < total ? offset + entries.length : null }, 200, c.req.header("origin"));
  });

  // Create or update a reflection (1 per owner+partner+dateOn)
  app.post("/api/debrief", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const db = getDB();

    let partnerUid = typeof body.partnerUid === "string" ? body.partnerUid.trim() : "";
    const matchId = typeof body.matchId === "string" ? body.matchId.trim() : "";
    if (!partnerUid && matchId) {
      const mp = await db
        .prepare("SELECT uid FROM match_participants WHERE match_id = ? AND uid != ? LIMIT 1")
        .bind(matchId, uid)
        .first<{ uid: string }>();
      if (mp?.uid) partnerUid = mp.uid;
    }
    if (!partnerUid) return err("partnerUid is required", 400, c.req.header("origin"));
    if (partnerUid === uid) return err("Cannot create a debrief about yourself", 400, c.req.header("origin"));

    const eligible = await resolveRelationshipEligibility(uid, partnerUid);
    if (!eligible) return err("You can only reflect on dates with current matches or partners.", 403, c.req.header("origin"));

    const dateOn = typeof body.dateOn === "string" ? body.dateOn.trim().slice(0, 10) : "";
    const today = new Date().toISOString().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateOn) || Number.isNaN(Date.parse(`${dateOn}T00:00:00Z`)) || dateOn > today) {
      return err("dateOn must be a valid YYYY-MM-DD date not in the future", 400, c.req.header("origin"));
    }

    const mood = Number(body.mood);
    const energy = Number(body.energy);
    const spark = Number(body.spark);
    const comfort = Number(body.comfort);
    for (const [k, v] of [["mood", mood], ["energy", energy], ["spark", spark], ["comfort", comfort]] as const) {
      if (!Number.isInteger(v) || v < 1 || v > 5) return err(`${k} must be an integer between 1 and 5`, 400, c.req.header("origin"));
    }

    const wouldSeeAgain = String(body.wouldSeeAgain || "");
    if (!["yes", "maybe", "no"].includes(wouldSeeAgain)) {
      return err("wouldSeeAgain must be yes, maybe, or no", 400, c.req.header("origin"));
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim().slice(0, 48)).slice(0, 12)
      : [];
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 2000) : "";
    const datePlanId = typeof body.datePlanId === "string" && body.datePlanId.trim() ? body.datePlanId.trim() : null;
    const shareWithPartner = body.shareWithPartner === true ? 1 : 0;
    const safetyFlag = comfort <= 2 ? 1 : 0;
    const now = nowIso();

    const existing = await db
      .prepare("SELECT id FROM date_debriefs WHERE owner_uid = ? AND partner_uid = ? AND date_on = ?")
      .bind(uid, partnerUid, dateOn)
      .first<{ id: string }>();

    const id = existing?.id || crypto.randomUUID();
    if (existing) {
      await db.prepare(
        `UPDATE date_debriefs SET
           date_plan_id = ?, mood = ?, energy = ?, spark = ?, comfort = ?,
           would_see_again = ?, tags_json = ?, note = ?, share_with_partner = ?,
           safety_flag = ?, updated_at = ?
         WHERE id = ?`
      ).bind(
        datePlanId, mood, energy, spark, comfort,
        wouldSeeAgain, JSON.stringify(tags), note, shareWithPartner,
        safetyFlag, now, id
      ).run();
    } else {
      await db.prepare(
        `INSERT INTO date_debriefs (
           id, owner_uid, partner_uid, date_on, date_plan_id,
           mood, energy, spark, comfort, would_see_again,
           tags_json, note, share_with_partner, safety_flag, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id, uid, partnerUid, dateOn, datePlanId,
        mood, energy, spark, comfort, wouldSeeAgain,
        JSON.stringify(tags), note, shareWithPartner, safetyFlag, now, now
      ).run();
    }

    if (safetyFlag === 1) {
      await db.prepare(
        `INSERT OR IGNORE INTO notifications (id, uid, category, kind, title, body, url, dedupe_key, priority, created_at)
         VALUES (?, ?, 'safety', 'debrief_low_comfort', ?, ?, '/safety', ?, 1, ?)`
      ).bind(
        crypto.randomUUID(),
        uid,
        "Your comfort comes first",
        "You logged a low comfort score. Support tools, blocking, and safety resources are always available privately.",
        `debrief_low_comfort:${id}`,
        now
      ).run().catch(() => {});
    }

    const [savedRow, partnerRow] = await Promise.all([
      db.prepare("SELECT * FROM date_debriefs WHERE id = ?").bind(id).first<Record<string, unknown>>(),
      db.prepare("SELECT full_name, photos FROM profiles WHERE uid = ?").bind(partnerUid).first<Record<string, unknown>>(),
    ]);

    return json({ entry: formatEntry(savedRow || { id, owner_uid: uid, partner_uid: partnerUid, date_on: dateOn, date_plan_id: datePlanId, mood, energy, spark, comfort, would_see_again: wouldSeeAgain, tags_json: JSON.stringify(tags), note, share_with_partner: shareWithPartner, safety_flag: safetyFlag, created_at: now, updated_at: now }, partnerRow) }, existing ? 200 : 201, c.req.header("origin"));
  });

  // Debrief reflection prompts
  app.get("/api/debrief/prompts", async (c) => {
    const category = c.req.query("category")?.trim().toLowerCase();
    const categories = [...new Set(REFLECTION_PROMPTS.map((p) => p.category))];
    const prompts = category
      ? REFLECTION_PROMPTS.filter((p) => p.category === category)
      : REFLECTION_PROMPTS;
    return json({ prompts, categories }, 200, c.req.header("origin"));
  });

  // Eligible matched partners (excluding blocked)
  app.get("/api/debrief/partners", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const rows = await db.prepare(
      `SELECT DISTINCT p.uid, p.full_name, p.photos, m.created_at AS matched_at
       FROM match_participants mp1
       JOIN match_participants mp2 ON mp2.match_id = mp1.match_id AND mp2.uid != mp1.uid
       JOIN matches m ON m.id = mp1.match_id
       JOIN profiles p ON p.uid = mp2.uid
       WHERE mp1.uid = ?
         AND NOT EXISTS (
           SELECT 1 FROM blocks b
           WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid)
              OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)
         )
       ORDER BY m.created_at DESC`
    ).bind(uid, uid, uid).all<Record<string, unknown>>();

    const partners = (rows.results || []).map((r) => ({
      uid: String(r.uid),
      name: r.full_name ? String(r.full_name) : "Match",
      photo: parsePhotosFirst(r.photos),
      matchedAt: String(r.matched_at || ""),
    }));
    return json({ partners }, 200, c.req.header("origin"));
  });

  // High-level summary for hub header
  app.get("/api/debrief/summary", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const mine = await db.prepare(
      "SELECT id, partner_uid, date_on, share_with_partner, safety_flag, updated_at FROM date_debriefs WHERE owner_uid = ? ORDER BY date_on DESC"
    ).bind(uid).all<Record<string, unknown>>();
    const myRows = mine.results || [];

    const mutual = await db.prepare(
      `SELECT COUNT(DISTINCT a.id) AS mutual_dates
       FROM date_debriefs a
       JOIN date_debriefs b
         ON b.owner_uid = a.partner_uid AND b.partner_uid = a.owner_uid
       WHERE a.owner_uid = ?
         AND a.share_with_partner = 1 AND COALESCE(a.safety_flag, 0) = 0
         AND b.share_with_partner = 1 AND COALESCE(b.safety_flag, 0) = 0
         AND ABS(julianday(a.date_on) - julianday(b.date_on)) <= 1`
    ).bind(uid).first<{ mutual_dates: number }>();

    const sharedCount = myRows.filter((r) => Number(r.share_with_partner) === 1).length;
    const mutualDates = Number(mutual?.mutual_dates ?? 0);
    return json({
      totalEntries: myRows.length,
      lastEntryAt: myRows[0]?.updated_at ? String(myRows[0].updated_at) : null,
      sharedPending: Math.max(0, sharedCount - mutualDates),
      mutualDates,
      streakWeeks: computeStreakWeeks(myRows.map((r) => String(r.date_on))),
    }, 200, c.req.header("origin"));
  });

  // Insights computed from stored reflections
  app.get("/api/debrief/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const rows = await db.prepare(
      "SELECT date_on, mood, energy, spark, comfort, would_see_again, tags_json, safety_flag FROM date_debriefs WHERE owner_uid = ? ORDER BY date_on DESC"
    ).bind(uid).all<Record<string, unknown>>();
    const all = rows.results || [];

    const cutoff90 = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    const recent90 = all.filter((r) => String(r.date_on) >= cutoff90);
    const avg = (list: Record<string, unknown>[], key: string): number | null => {
      if (list.length === 0) return null;
      const sum = list.reduce((acc, item) => acc + Number(item[key] || 0), 0);
      return Math.round((sum / list.length) * 10) / 10;
    };

    const verdicts = { yes: 0, maybe: 0, no: 0 };
    let lowComfort = 0;
    const tagMap = new Map<string, { count: number; moodSum: number }>();
    for (const r of all) {
      const v = String(r.would_see_again || "maybe");
      if (v === "yes") verdicts.yes++;
      else if (v === "no") verdicts.no++;
      else verdicts.maybe++;
      if (Number(r.safety_flag) === 1 || Number(r.comfort) <= 2) lowComfort++;
      for (const tag of parseTags(r.tags_json)) {
        const cur = tagMap.get(tag) || { count: 0, moodSum: 0 };
        cur.count += 1;
        cur.moodSum += Number(r.mood || 0);
        tagMap.set(tag, cur);
      }
    }

    const tags = [...tagMap.entries()]
      .map(([tag, info]) => ({ tag, count: info.count, averageMood: Math.round((info.moodSum / info.count) * 10) / 10 }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

    const recentSlice = all.slice(0, 5);
    const priorSlice = all.slice(5, 10);
    const recentSpark = avg(recentSlice, "spark");
    const priorSpark = avg(priorSlice, "spark");
    const sparkTrend = recentSpark !== null && priorSpark !== null
      ? Math.round((recentSpark - priorSpark) * 10) / 10
      : null;

    const notes: string[] = [];
    if (all.length === 0) notes.push("Log a reflection after your next date to unlock personalized insights.");
    if (lowComfort > 0) notes.push(`You flagged ${lowComfort} low-comfort date${lowComfort === 1 ? "" : "s"}. Prioritize public venues and trusted check-ins.`);
    if (tags[0]) notes.push(`Most frequent reflection theme: ${tags[0].tag} (${tags[0].count}x).`);

    return json({
      totals: {
        entries: all.length,
        last90Days: recent90.length,
        averageMood: avg(all, "mood"),
        averageEnergy: avg(all, "energy"),
        averageSpark: avg(all, "spark"),
        wouldSeeAgain: verdicts,
        lowComfort,
      },
      recent: {
        averageMood: avg(recent90, "mood"),
        averageEnergy: avg(recent90, "energy"),
        averageSpark: avg(recent90, "spark"),
        sparkTrend,
      },
      streakWeeks: computeStreakWeeks(all.map((r) => String(r.date_on))),
      tags,
      notes,
    }, 200, c.req.header("origin"));
  });

  // Mutual partner comparison view (zero note / zero comfort leak)
  app.get("/api/debrief/partner/:partnerUid", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const partnerUid = c.req.param("partnerUid");
    if (!partnerUid || partnerUid === uid) return err("Invalid partnerUid", 400, c.req.header("origin"));

    const db = getDB();
    const [partnerProfile, mineRowsRes, theirsRowsRes] = await Promise.all([
      db.prepare("SELECT uid, full_name, photos FROM profiles WHERE uid = ?").bind(partnerUid).first<Record<string, unknown>>(),
      db.prepare("SELECT * FROM date_debriefs WHERE owner_uid = ? AND partner_uid = ? ORDER BY date_on DESC").bind(uid, partnerUid).all<Record<string, unknown>>(),
      // Partner rows: ONLY select low-risk shared fields, NEVER note or comfort
      db.prepare(
        `SELECT date_on, mood, energy, spark, would_see_again, tags_json
         FROM date_debriefs
         WHERE owner_uid = ? AND partner_uid = ?
           AND share_with_partner = 1
           AND COALESCE(safety_flag, 0) = 0
         ORDER BY date_on DESC`
      ).bind(partnerUid, uid).all<Record<string, unknown>>(),
    ]);

    const mineRows = mineRowsRes.results || [];
    const mine = mineRows.map((r) => formatEntry(r, partnerProfile));
    const myShared = mineRows.filter((r) => Number(r.share_with_partner) === 1 && Number(r.safety_flag || 0) === 0);

    const theirs: Array<{ dateOn: string; mood: number; energy: number; spark: number; wouldSeeAgain: "yes" | "maybe" | "no"; tags: string[] }> = [];
    const alignments: Array<{ dateOn: string; score: number; sameVerdict: boolean; verdict: "aligned" | "mixed" | "diverging"; moodDiff: number; energyDiff: number; sparkDiff: number }> = [];
    const verdicts: Record<string, number> = { aligned: 0, mixed: 0, diverging: 0 };

    for (const tr of (theirsRowsRes.results || [])) {
      const theirDate = String(tr.date_on);
      const tMs = Date.parse(`${theirDate}T00:00:00Z`);
      const matchedMine = myShared.find((m) => {
        const mMs = Date.parse(`${String(m.date_on)}T00:00:00Z`);
        return Number.isFinite(mMs) && Number.isFinite(tMs) && Math.abs(mMs - tMs) <= 86_400_000;
      });
      if (!matchedMine) continue;

      const tVerdict = (["yes", "maybe", "no"].includes(String(tr.would_see_again)) ? String(tr.would_see_again) : "maybe") as "yes" | "maybe" | "no";
      const tEntry = {
        dateOn: theirDate,
        mood: Number(tr.mood ?? 3),
        energy: Number(tr.energy ?? 3),
        spark: Number(tr.spark ?? 3),
        wouldSeeAgain: tVerdict,
        tags: parseTags(tr.tags_json),
      };
      theirs.push(tEntry);

      const moodDiff = Math.abs(Number(matchedMine.mood ?? 3) - tEntry.mood);
      const energyDiff = Math.abs(Number(matchedMine.energy ?? 3) - tEntry.energy);
      const sparkDiff = Math.abs(Number(matchedMine.spark ?? 3) - tEntry.spark);
      const sameVerdict = String(matchedMine.would_see_again) === tVerdict;
      const score = Math.max(0, Math.min(100, Math.round(100 - ((moodDiff + energyDiff + sparkDiff) / 12) * 70 - (sameVerdict ? 0 : 25))));
      const verdict = score >= 70 ? "aligned" : score >= 45 ? "mixed" : "diverging";
      verdicts[verdict] = (verdicts[verdict] || 0) + 1;
      alignments.push({ dateOn: theirDate, score, sameVerdict, verdict, moodDiff, energyDiff, sparkDiff });
    }

    const averageAlignment = alignments.length > 0
      ? Math.round(alignments.reduce((s, a) => s + a.score, 0) / alignments.length)
      : null;

    return json({
      partner: {
        uid: partnerUid,
        name: partnerProfile?.full_name ? String(partnerProfile.full_name) : "Match",
        photo: parsePhotosFirst(partnerProfile?.photos),
      },
      mine,
      theirs,
      alignments,
      summary: {
        sharedDates: theirs.length,
        averageAlignment,
        verdicts,
      },
    }, 200, c.req.header("origin"));
  });

  // Delete an entry owned by caller
  if (app.delete) {
    app.delete("/api/debrief/:id", async (c) => {
      const uid = requireAuth(c);
      if (!uid) return err("Authentication required", 401, c.req.header("origin"));
      const id = c.req.param("id");
      const res = await getDB().prepare("DELETE FROM date_debriefs WHERE id = ? AND owner_uid = ?").bind(id, uid).run();
      if (Number(res.meta?.changes ?? 0) === 0) return err("Debrief not found", 404, c.req.header("origin"));
      return json({ ok: true }, 200, c.req.header("origin"));
    });
  }

  // Legacy date-plan debrief endpoints (retained for compatibility)
  app.get("/api/dates/debriefs", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM date_debriefs WHERE uid = ? OR owner_uid = ? ORDER BY created_at DESC LIMIT 50`).bind(uid, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/dates/debriefs", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { date_plan_id, partner_uid, overall_rating, chemistry_rating, conversation_rating, connection_rating, would_see_again, feedback, highlights, red_flags, ai_insights, is_shared } = body;
    if (!date_plan_id || !partner_uid || overall_rating === undefined) return err("date_plan_id, partner_uid, overall_rating required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `debrief_${uid}_${Date.now()}`;
    const score = Math.max(1, Math.min(5, Math.round(Number(overall_rating) || 3)));
    const verdict = would_see_again ? "yes" : "maybe";
    await getDB().prepare(`
      INSERT INTO date_debriefs (
        id, owner_uid, date_plan_id, uid, partner_uid, date_on,
        mood, energy, spark, comfort,
        overall_rating, chemistry_rating, conversation_rating, connection_rating,
        would_see_again, feedback, highlights, red_flags, ai_insights, is_shared,
        share_with_partner, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_plan_id, uid) DO UPDATE SET
        overall_rating=excluded.overall_rating, chemistry_rating=excluded.chemistry_rating,
        conversation_rating=excluded.conversation_rating, connection_rating=excluded.connection_rating,
        would_see_again=excluded.would_see_again, feedback=excluded.feedback,
        highlights=excluded.highlights, red_flags=excluded.red_flags,
        ai_insights=excluded.ai_insights, is_shared=excluded.is_shared, updated_at=excluded.updated_at
    `).bind(
      id, uid, date_plan_id, uid, partner_uid, now.slice(0, 10),
      score, Math.max(1, Math.min(5, Math.round(Number(conversation_rating) || score))),
      Math.max(1, Math.min(5, Math.round(Number(chemistry_rating) || score))),
      Math.max(1, Math.min(5, Math.round(Number(connection_rating) || score))),
      overall_rating, chemistry_rating || 0, conversation_rating || 0, connection_rating || 0,
      verdict, feedback || null, JSON.stringify(highlights || []), JSON.stringify(red_flags || []),
      JSON.stringify(ai_insights || {}), is_shared ? 1 : 0, is_shared ? 1 : 0, now, now
    ).run();
    return json({ id, date_plan_id, partner_uid, overall_rating, created_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/dates/debriefs/about-me", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM date_debriefs WHERE partner_uid = ? AND COALESCE(is_shared, share_with_partner, 0) = 1 ORDER BY created_at DESC LIMIT 50`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/dates/debriefs/stats", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`
      SELECT COUNT(*) as total, AVG(COALESCE(overall_rating, mood)) as avg_rating,
             SUM(CASE WHEN would_see_again IN ('yes','1') OR would_see_again = 1 THEN 1 ELSE 0 END) as would_see_again_count
      FROM date_debriefs WHERE uid = ? OR owner_uid = ?
    `).bind(uid, uid).first();
    return json({
      total_debriefs: Number(row?.total || 0),
      average_rating: row?.avg_rating ? Math.round(Number(row.avg_rating) * 10) / 10 : 0,
      would_see_again_count: Number(row?.would_see_again_count || 0)
    }, 200, c.req.header("origin"));
  });

  // Registered last: fixed routes above must not be swallowed.
  app.get("/api/dates/debriefs/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM date_debriefs WHERE id = ? AND (uid = ? OR owner_uid = ?)`).bind(id, uid, uid).first();
    if (!row) return err("Debrief not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });
}
