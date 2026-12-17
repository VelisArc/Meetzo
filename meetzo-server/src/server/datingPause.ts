/**
 * Dating Pause (Break Mode): a member-chosen break from discovery.
 *
 * While a pause is active the member is excluded from the discovery deck
 * and daily picks (see buildDiscoverFilters in api.ts); existing matches,
 * chat, and direct profile links are untouched. A pause ends when the
 * member resumes early or its end time passes — expiry is claimed exactly
 * once by the ecosystem worker (and lazily on reads), never fabricated.
 * Matches are notified at most once per lifecycle event, and only when the
 * member opted in; the free-text note is private and never leaves this
 * module.
 */
import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { checkRateLimit, err, getDB, json, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";

type Ctx = Context<{ Variables: AppVariables }>;

type PauseRow = {
  id: string;
  uid: string;
  status: string;
  reason: string;
  note: string | null;
  duration_days: number;
  notice_to_matches: number;
  matches_notified: number;
  starts_at: string;
  ends_at: string;
  ended_at: string | null;
  ended_by: string | null;
  created_at: string;
  updated_at: string;
};

const DAY_MS = 24 * 60 * 60_000;
const MAX_DURATION_DAYS = 90;
const MAX_EXTEND_DAYS = 30;
const MAX_NOTE = 280;
const REASONS = ["rest", "busy", "relationship_focus", "travel", "wellbeing", "other"] as const;
const DURATIONS = [1, 3, 7, 14, 30, 60, 90];
const REASON_LABELS: Record<string, string> = {
  rest: "Resting from dating apps",
  busy: "Busy with work or studies",
  relationship_focus: "Focusing on an existing relationship",
  travel: "Travelling",
  wellbeing: "Taking care of my wellbeing",
  other: "Personal reasons",
};

function uid(c: Ctx): string | null {
  return c.get("user")?.uid || null;
}
function origin(c: Ctx): string | null {
  return c.req.header("origin") || null;
}
function fail(c: Ctx, message: string, status = 400): Response {
  return err(message, status, origin(c));
}
function ok<T>(c: Ctx, data: T, status = 200): Response {
  return json(data, status, origin(c));
}
function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
}
function safeJson<T>(value: unknown, fallback: T): T {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}
async function limited(c: Ctx, uidValue: string, action: string, limit: number, windowMs: number): Promise<boolean> {
  const result = await checkRateLimit(getDB(), `dating-pause:${action}:${uidValue}`, limit, windowMs, true);
  void c;
  return result.allowed;
}

function present(row: PauseRow, now = Date.now()): Record<string, unknown> {
  const starts = Date.parse(row.starts_at);
  const ends = Date.parse(row.ends_at);
  const effectiveEnd = row.ended_at ? Date.parse(row.ended_at) : now;
  const elapsedDays = Number.isFinite(starts) && Number.isFinite(effectiveEnd)
    ? Math.max(0, Math.floor((effectiveEnd - starts) / DAY_MS))
    : 0;
  return {
    id: row.id,
    status: row.status,
    reason: row.reason,
    reasonLabel: REASON_LABELS[row.reason] || REASON_LABELS.other,
    note: row.note,
    durationDays: row.duration_days,
    noticeToMatches: row.notice_to_matches === 1,
    matchesNotified: row.matches_notified,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    endedAt: row.ended_at,
    endedBy: row.ended_by,
    remainingDays: row.status === "active" && Number.isFinite(ends)
      ? Math.max(0, Math.ceil((ends - now) / DAY_MS))
      : 0,
    elapsedDays,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function expirePauseIfDue(row: PauseRow, nowIsoValue: string): Promise<boolean> {
  const claimed = await getDB()
    .prepare(
      `UPDATE dating_pauses
       SET status = 'expired', ended_at = ends_at, ended_by = 'expiry', updated_at = ?
       WHERE id = ? AND status = 'active' AND ends_at <= ?`,
    )
    .bind(nowIsoValue, row.id, nowIsoValue)
    .run();
  if (Number(claimed.meta?.changes ?? 0) !== 1) return false;
  await getDB().prepare("DELETE FROM dating_pause_current WHERE pause_id = ?").bind(row.id).run();
  if (row.notice_to_matches === 1) {
    await notifyMatches({ ...row, status: "expired" }, "ended");
  }
  return true;
}

/** Advance due pauses idempotently; called by the ecosystem worker and on reads. */
export async function processDueDatingPauses(limit = 200): Promise<number> {
  const now = nowIso();
  const due = await getDB()
    .prepare(
      `SELECT * FROM dating_pauses
       WHERE status = 'active' AND ends_at <= ?
       ORDER BY ends_at ASC LIMIT ?`,
    )
    .bind(now, Math.max(1, Math.min(1000, Math.trunc(limit))))
    .all<PauseRow>();
  let changed = 0;
  for (const row of due.results || []) {
    if (await expirePauseIfDue(row, now)) changed++;
  }
  return changed;
}

async function activePauseFor(uidValue: string): Promise<PauseRow | null> {
  const row = await getDB()
    .prepare("SELECT * FROM dating_pauses WHERE uid = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1")
    .bind(uidValue)
    .first<PauseRow>();
  if (!row) return null;
  if (await expirePauseIfDue(row, nowIso())) return null;
  return row;
}

async function matchPartners(uidValue: string): Promise<Array<{ matchId: string; partnerUid: string }>> {
  const rows = await getDB()
    .prepare("SELECT id, users FROM matches WHERE users LIKE ?")
    .bind(`%${uidValue}%`)
    .all<{ id: string; users: string }>();
  const partners: Array<{ matchId: string; partnerUid: string }> = [];
  const seen = new Set<string>();
  for (const row of rows.results || []) {
    const members = safeJson<string[]>(row.users, []);
    if (!members.includes(uidValue)) continue;
    for (const member of members) {
      if (member === uidValue || seen.has(`${row.id}:${member}`)) continue;
      seen.add(`${row.id}:${member}`);
      partners.push({ matchId: row.id, partnerUid: member });
    }
  }
  if (partners.length === 0) return partners;
  const blocked = await getDB()
    .prepare(
      `SELECT blocker_uid, blocked_uid FROM blocks
       WHERE blocker_uid = ? OR blocked_uid = ?`,
    )
    .bind(uidValue, uidValue)
    .all<{ blocker_uid: string; blocked_uid: string }>();
  const blockedWith = new Set<string>();
  for (const row of blocked.results || []) {
    blockedWith.add(row.blocker_uid === uidValue ? row.blocked_uid : row.blocker_uid);
  }
  return partners.filter((entry) => !blockedWith.has(entry.partnerUid));
}

async function firstName(uidValue: string): Promise<string> {
  const row = await getDB()
    .prepare("SELECT full_name FROM profiles WHERE uid = ?")
    .bind(uidValue)
    .first<{ full_name: string | null }>();
  const name = clean(row?.full_name, 60).split(/\s+/)[0];
  return name || "Someone you matched with";
}

async function notifyMatches(pause: PauseRow, kind: "started" | "extended" | "ended"): Promise<number> {
  const partners = await matchPartners(pause.uid);
  const now = nowIso();
  const name = await firstName(pause.uid);
  const copy = {
    started: {
      title: `${name} is taking a break`,
      body: "They have paused dating on Meetzo for a while, so they will not appear in discovery. Your conversation stays here whenever they return.",
    },
    extended: {
      title: `${name} extended their break`,
      body: "They are still taking a break from dating on Meetzo. Your conversation stays here whenever they return.",
    },
    ended: {
      title: `${name} is back on Meetzo`,
      body: "Their dating break has ended and they may appear in discovery again. Say hello when you are ready.",
    },
  }[kind];
  let notified = 0;
  for (const partner of partners) {
    const inserted = await getDB()
      .prepare(
        `INSERT OR IGNORE INTO dating_pause_notices
         (id, pause_id, uid, match_id, recipient_uid, kind, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(crypto.randomUUID(), pause.id, pause.uid, partner.matchId, partner.partnerUid, kind, now)
      .run();
    if (Number(inserted.meta?.changes ?? 0) !== 1) continue;
    notified++;
    await createNotification({
      uid: partner.partnerUid,
      category: "match",
      kind: "dating_pause",
      title: copy.title,
      body: copy.body,
      url: "/matches",
      actorUid: pause.uid,
      entityType: "dating_pause",
      entityId: pause.id,
      dedupeKey: `dating-pause:${pause.id}:${kind}:${partner.matchId}`,
      priority: 2,
      push: false,
      metadata: { pauseId: pause.id, stage: kind },
    }).catch((error) => {
      console.warn("[dating_pause] match notification failed", error instanceof Error ? error.name : "unknown");
    });
  }
  if (kind === "started" && notified > 0) {
    const count = await getDB()
      .prepare("SELECT COUNT(DISTINCT match_id) AS total FROM dating_pause_notices WHERE pause_id = ? AND kind = 'started'")
      .bind(pause.id)
      .first<{ total: number }>();
    await getDB()
      .prepare("UPDATE dating_pauses SET matches_notified = ?, updated_at = ? WHERE id = ?")
      .bind(Number(count?.total || 0), nowIso(), pause.id)
      .run();
  }
  return notified;
}

async function buildState(c: Ctx, uidValue: string): Promise<Record<string, unknown>> {
  await processDueDatingPauses().catch(() => 0);
  const active = await getDB()
    .prepare("SELECT * FROM dating_pauses WHERE uid = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1")
    .bind(uidValue)
    .first<PauseRow>();
  const history = await getDB()
    .prepare("SELECT * FROM dating_pauses WHERE uid = ? ORDER BY created_at DESC LIMIT 20")
    .bind(uidValue)
    .all<PauseRow>();
  const rows = history.results || [];
  const now = Date.now();
  const aggregate = await getDB()
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN status != 'active' THEN 1 ELSE 0 END) AS completed,
              COALESCE(SUM(CAST((julianday(COALESCE(ended_at, ?)) - julianday(starts_at)) AS INTEGER)), 0) AS days,
              COALESCE(MAX(CAST((julianday(COALESCE(ended_at, ?)) - julianday(starts_at)) AS INTEGER)), 0) AS longest
       FROM dating_pauses WHERE uid = ?`,
    )
    .bind(new Date(now).toISOString(), new Date(now).toISOString(), uidValue)
    .first<{ total: number; completed: number | null; days: number; longest: number }>()
    .catch(() => null);
  const stats = {
    totalPauses: Number(aggregate?.total || rows.length),
    completedPauses: Number(aggregate?.completed || 0),
    totalDaysPaused: Math.max(0, Number(aggregate?.days || 0)),
    longestPauseDays: Math.max(0, Number(aggregate?.longest || 0)),
  };
  void c;
  return {
    active: active ? present(active, now) : null,
    history: rows.map((row) => present(row, now)),
    stats,
    options: {
      durations: DURATIONS,
      maxDurationDays: MAX_DURATION_DAYS,
      reasons: REASONS.map((id) => ({ id, label: REASON_LABELS[id] })),
    },
  };
}

async function handleGetState(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return fail(c, "Authentication required", 401);
  if (!(await limited(c, viewer, "read", 120, 60_000))) return fail(c, "Too many requests. Try again later.", 429);
  return ok(c, await buildState(c, viewer));
}

async function handleStart(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return fail(c, "Authentication required", 401);
  if (!(await limited(c, viewer, "start", 10, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const durationDays = Number(body.durationDays);
  if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > MAX_DURATION_DAYS) {
    return fail(c, `durationDays must be a whole number between 1 and ${MAX_DURATION_DAYS}`, 400);
  }
  const reason = typeof body.reason === "string" && (REASONS as readonly string[]).includes(body.reason)
    ? body.reason
    : "rest";
  const note = clean(body.note, MAX_NOTE) || null;
  const noticeToMatches = body.noticeToMatches === false ? 0 : 1;

  const existing = await activePauseFor(viewer);
  if (existing) return fail(c, "You already have an active break. Resume it before starting another.", 409);

  const now = new Date();
  const ends = new Date(now.getTime() + durationDays * DAY_MS);
  const stamp = now.toISOString();
  const id = crypto.randomUUID();
  const db = getDB();
  const inserted = await db
    .prepare(
      `INSERT INTO dating_pauses
       (id, uid, status, reason, note, duration_days, notice_to_matches, matches_notified, starts_at, ends_at, created_at, updated_at)
       VALUES (?, ?, 'active', ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
    )
    .bind(id, viewer, reason, note, durationDays, noticeToMatches, stamp, ends.toISOString(), stamp, stamp)
    .run()
    .catch(() => null);
  if (!inserted || Number(inserted.meta?.changes ?? 0) !== 1) {
    return fail(c, "You already have an active break. Resume it before starting another.", 409);
  }
  await db
    .prepare("INSERT INTO dating_pause_current (uid, pause_id, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(viewer, id, stamp, ends.toISOString(), stamp)
    .run()
    .catch(() => null);

  const row = await db.prepare("SELECT * FROM dating_pauses WHERE id = ?").bind(id).first<PauseRow>();
  if (!row) return fail(c, "Could not start your break. Try again.", 500);
  if (noticeToMatches === 1) {
    await notifyMatches(row, "started");
    const fresh = await db.prepare("SELECT * FROM dating_pauses WHERE id = ?").bind(id).first<PauseRow>();
    return ok(c, { pause: present(fresh || row) }, 201);
  }
  return ok(c, { pause: present(row) }, 201);
}

async function handleResume(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return fail(c, "Authentication required", 401);
  if (!(await limited(c, viewer, "resume", 20, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
  const active = await activePauseFor(viewer);
  if (!active) return fail(c, "You do not have an active break to resume.", 409);
  const now = nowIso();
  const claimed = await getDB()
    .prepare(
      `UPDATE dating_pauses
       SET status = 'ended', ended_at = ?, ended_by = 'user', updated_at = ?
       WHERE id = ? AND status = 'active'`,
    )
    .bind(now, now, active.id)
    .run();
  if (Number(claimed.meta?.changes ?? 0) !== 1) return fail(c, "You do not have an active break to resume.", 409);
  await getDB().prepare("DELETE FROM dating_pause_current WHERE pause_id = ?").bind(active.id).run();
  if (active.notice_to_matches === 1) {
    await notifyMatches({ ...active, status: "ended" }, "ended");
  }
  const fresh = await getDB().prepare("SELECT * FROM dating_pauses WHERE id = ?").bind(active.id).first<PauseRow>();
  return ok(c, { pause: fresh ? present(fresh) : null, active: null });
}

async function handleExtend(c: Ctx): Promise<Response> {
  const viewer = uid(c);
  if (!viewer) return fail(c, "Authentication required", 401);
  if (!(await limited(c, viewer, "extend", 10, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const addDays = Number(body.addDays);
  if (!Number.isInteger(addDays) || addDays < 1 || addDays > MAX_EXTEND_DAYS) {
    return fail(c, `addDays must be a whole number between 1 and ${MAX_EXTEND_DAYS}`, 400);
  }
  const active = await activePauseFor(viewer);
  if (!active) return fail(c, "You do not have an active break to extend.", 409);
  const starts = Date.parse(active.starts_at);
  const ends = Date.parse(active.ends_at);
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) return fail(c, "This break cannot be extended.", 409);
  const maxEnds = starts + MAX_DURATION_DAYS * DAY_MS;
  const newEndsMs = Math.min(ends + addDays * DAY_MS, maxEnds);
  if (newEndsMs <= ends) return fail(c, "This break is already at the maximum length.", 409);
  const now = nowIso();
  const newEnds = new Date(newEndsMs).toISOString();
  const durationDays = Math.max(1, Math.round((newEndsMs - starts) / DAY_MS));
  const claimed = await getDB()
    .prepare(
      `UPDATE dating_pauses SET ends_at = ?, duration_days = ?, updated_at = ?
       WHERE id = ? AND status = 'active' AND ends_at = ?`,
    )
    .bind(newEnds, durationDays, now, active.id, active.ends_at)
    .run();
  if (Number(claimed.meta?.changes ?? 0) !== 1) return fail(c, "This break changed. Refresh and try again.", 409);
  await getDB()
    .prepare("UPDATE dating_pause_current SET ends_at = ? WHERE pause_id = ?")
    .bind(newEnds, active.id)
    .run();
  if (active.notice_to_matches === 1) {
    await notifyMatches({ ...active, ends_at: newEnds, duration_days: durationDays }, "extended");
  }
  const fresh = await getDB().prepare("SELECT * FROM dating_pauses WHERE id = ?").bind(active.id).first<PauseRow>();
  return ok(c, { pause: fresh ? present(fresh) : null });
}

export function registerDatingPauseRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/dating-pause", handleGetState);
  app.post("/api/dating-pause/start", handleStart);
  app.post("/api/dating-pause/resume", handleResume);
  app.post("/api/dating-pause/extend", handleExtend);
}
