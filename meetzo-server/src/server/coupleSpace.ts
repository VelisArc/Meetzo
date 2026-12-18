// Couple Space.
//
// A private shared space for two matched members: milestones, memories, a
// bucket list, weekly relationship check-ins, daily prompts, a combined
// timeline, reminders and a signed calendar feed.
//
// Consent is the foundation. One member requests the space, the other accepts,
// and only then does it become active. Both members can pause or end it. Every
// read and write resolves membership from the bearer token first, so a space id
// alone never grants access.

import { handleCoupleRanking, handleCoupleRankingConsent } from "./coupleRanking.js";
import { resolvePublicMediaUrl } from "./api.js";
import crypto from "node:crypto";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getDB, getPhotos, corsHeaders, checkRateLimit, type AppVariables } from "./env.js";
import { createNotification } from "./notifications.js";
import { requireAdminAccess } from "./adminAccess.js";
import { grantAchievementByKey } from "./gamification.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const THEMES = ["rose", "sunset", "ocean", "forest", "midnight", "lavender"] as const;
const MILESTONE_CATEGORIES = [
  "first_meet",
  "first_date",
  "first_trip",
  "anniversary",
  "engagement",
  "moving_in",
  "achievement",
  "other",
] as const;
const RECURRENCES = ["none", "monthly", "yearly"] as const;
const MEMORY_MOODS = ["happy", "grateful", "romantic", "funny", "adventure", "cozy", "bittersweet", "other"] as const;
const GOAL_CATEGORIES = ["bucket_list", "travel", "date_idea", "home", "growth", "other"] as const;
const GOAL_STATUSES = ["idea", "planned", "in_progress", "done", "dropped"] as const;
const CHECKIN_MOODS = ["great", "good", "okay", "low", "hard"] as const;
const WEEK_MS = 7 * 86_400_000;
const MEMORY_PHOTO_LIMIT = 1_800_000;
const MEMORY_PHOTO_PREFIX = "couple-memories/";
const MEMORY_PHOTO_MIME: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

const safeJson = <T>(value: unknown, fallback: T): T => {
  try {
    return typeof value === "string" ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
};
const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
const user = (c: Ctx) => c.get("user") || null;
const json = (c: Ctx, value: unknown, status = 200) =>
  c.json(value, status as never, { "Cache-Control": "no-store" });
const fail = (c: Ctx, error: string, status = 400) => json(c, { error }, status);
const rate = async (uid: string, key: string, limit = 60, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `couple:${key}:${uid}`, limit, windowMs, true)).allowed;
const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

function isOneOf<T extends readonly string[]>(values: T, value: unknown): value is T[number] {
  return typeof value === "string" && (values as readonly string[]).includes(value);
}
function validTimezone(raw: unknown): string {
  const timezone = cleanText(raw, 64) || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
    return timezone;
  } catch {
    return "UTC";
  }
}
function safeHttpsUrl(raw: unknown, max = 1000): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString().slice(0, max) : null;
  } catch {
    return null;
  }
}
function normalizeDate(raw: unknown): string | null {
  const value = cleanText(raw, 40).slice(0, 10);
  if (!DATE_RE.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}
function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}
function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}
function dateAtUtc(date: string, hour = 9): string {
  return `${date}T${String(hour).padStart(2, "0")}:00:00.000Z`;
}
function parseLimit(raw: unknown, fallback = 50, max = 200): number {
  const value = Math.trunc(Number(raw));
  return Number.isFinite(value) && value > 0 ? Math.min(max, value) : fallback;
}
function isoWeekKey(input: Date): string {
  const date = new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}
function currentWeekKey(now = new Date()): string {
  return isoWeekKey(now);
}
function weekStart(input: Date): Date {
  const date = new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() - (day - 1));
  return date;
}
function previousWeekKeys(now: Date, count: number): string[] {
  const start = weekStart(now);
  const keys: string[] = [];
  for (let index = 0; index < count; index++) {
    keys.push(isoWeekKey(new Date(start.getTime() - index * WEEK_MS)));
  }
  return keys;
}
function nextOccurrence(date: string, recurrence: string, fromDate = todayIso()): string {
  if (recurrence === "none") return date;
  let candidate = date;
  let guard = 0;
  while (candidate < fromDate && guard < 500) {
    const parsed = new Date(`${candidate}T00:00:00.000Z`);
    if (recurrence === "yearly") parsed.setUTCFullYear(parsed.getUTCFullYear() + 1);
    else parsed.setUTCMonth(parsed.getUTCMonth() + 1);
    candidate = parsed.toISOString().slice(0, 10);
    guard++;
  }
  return candidate;
}
function nextSundayUtc(now = new Date()): Date {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 18, 0, 0, 0));
  const day = date.getUTCDay();
  let delta = (7 - day) % 7;
  if (delta === 0 && now.getUTCHours() >= 18) delta = 7;
  date.setUTCDate(date.getUTCDate() + delta);
  return date;
}
function daysBetween(fromIso: string | null, toIso = todayIso()): number | null {
  if (!fromIso) return null;
  const from = new Date(`${fromIso.slice(0, 10)}T00:00:00.000Z`).getTime();
  const to = new Date(`${toIso}T00:00:00.000Z`).getTime();
  if (Number.isNaN(from) || Number.isNaN(to)) return null;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

// ---------------------------------------------------------------------------
// Access checks and shared queries
// ---------------------------------------------------------------------------

type SpaceRow = {
  id: string;
  match_id: string;
  status: string;
  title: string;
  theme: string;
  timezone: string;
  anniversary_on: string | null;
  requested_by: string;
  activated_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
  created_at: string;
  updated_at: string;
};
type MemberRow = {
  space_id: string;
  uid: string;
  consent: string;
  consented_at: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
};
type SpaceAccess = { space: SpaceRow; member: MemberRow };

async function spaceAccess(uid: string, spaceId: string): Promise<SpaceAccess | null> {
  if (!ID_RE.test(spaceId)) return null;
  const row = await getDB()
    .prepare(
      `SELECT s.*, m.consent AS member_consent, m.consented_at AS member_consented_at,
              m.last_seen_at AS member_last_seen_at, m.created_at AS member_created_at,
              m.updated_at AS member_updated_at
       FROM couple_spaces s
       JOIN couple_members m ON m.space_id = s.id AND m.uid = ?
       WHERE s.id = ?`,
    )
    .bind(uid, spaceId)
    .first<SpaceRow & {
      member_consent: string;
      member_consented_at: string | null;
      member_last_seen_at: string | null;
      member_created_at: string;
      member_updated_at: string;
    }>();
  if (!row) return null;
  return {
    space: {
      id: row.id,
      match_id: row.match_id,
      status: row.status,
      title: row.title,
      theme: row.theme,
      timezone: row.timezone,
      anniversary_on: row.anniversary_on,
      requested_by: row.requested_by,
      activated_at: row.activated_at,
      ended_at: row.ended_at,
      ended_by: row.ended_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
    },
    member: {
      space_id: row.id,
      uid,
      consent: row.member_consent,
      consented_at: row.member_consented_at,
      last_seen_at: row.member_last_seen_at,
      created_at: row.member_created_at,
      updated_at: row.member_updated_at,
    },
  };
}

async function membersOf(spaceId: string): Promise<MemberRow[]> {
  const rows = await getDB()
    .prepare("SELECT * FROM couple_members WHERE space_id = ? ORDER BY created_at")
    .bind(spaceId)
    .all<MemberRow>();
  return rows.results || [];
}

async function partnerUid(spaceId: string, uid: string): Promise<string | null> {
  const row = await getDB()
    .prepare("SELECT uid FROM couple_members WHERE space_id = ? AND uid <> ? ORDER BY created_at LIMIT 1")
    .bind(spaceId, uid)
    .first<{ uid: string }>();
  return row?.uid || null;
}

async function profileSummaries(uids: string[]): Promise<Map<string, { name: string; photo: string | null; city: string }>> {
  const unique = [...new Set(uids.filter(Boolean))];
  const map = new Map<string, { name: string; photo: string | null; city: string }>();
  if (!unique.length) return map;
  const placeholders = unique.map(() => "?").join(",");
  const rows = await getDB()
    .prepare(`SELECT uid, full_name, photos, city FROM profiles WHERE uid IN (${placeholders})`)
    .bind(...unique)
    .all<{ uid: string; full_name: string | null; photos: string | null; city: string | null }>();
  for (const row of rows.results || []) {
    const photos = safeJson<string[]>(row.photos, []);
    map.set(row.uid, {
      name: cleanText(row.full_name, 120) || "Meetzo member",
      photo: resolvePublicMediaUrl(photos[0]),
      city: cleanText(row.city, 120),
    });
  }
  return map;
}

async function recordActivity(
  spaceId: string,
  actorUid: string | null,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
): Promise<void> {
  await getDB()
    .prepare(
      `INSERT INTO couple_activity (id, space_id, actor_uid, action, entity_type, entity_id, summary, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(crypto.randomUUID(), spaceId, actorUid, action.slice(0, 64), entityType.slice(0, 40), entityId.slice(0, 128), summary.slice(0, 300), nowIso())
    .run();
}

async function notifyMember(input: {
  uid: string;
  actorUid?: string | null;
  spaceId: string;
  title: string;
  body: string;
  dedupeKey: string;
  kind?: string;
  priority?: number;
}): Promise<void> {
  await createNotification({
    uid: input.uid,
    category: "match",
    kind: input.kind || "couple_update",
    title: input.title,
    body: input.body,
    url: `/couple?space=${encodeURIComponent(input.spaceId)}`,
    actorUid: input.actorUid || undefined,
    entityType: "couple_space",
    entityId: input.spaceId,
    dedupeKey: input.dedupeKey,
    priority: input.priority ?? 3,
  });
}

// ---------------------------------------------------------------------------
// Reminder scheduling
// ---------------------------------------------------------------------------

async function insertReminder(
  spaceId: string,
  uid: string,
  kind: string,
  entityType: string,
  entityId: string,
  dueAt: string,
): Promise<void> {
  await getDB()
    .prepare(
      `INSERT OR IGNORE INTO couple_reminders
        (id, space_id, uid, kind, entity_type, entity_id, due_at, sent_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
    )
    .bind(crypto.randomUUID(), spaceId, uid, kind, entityType, entityId, dueAt, nowIso())
    .run();
}

async function ensureWeeklyReminders(spaceId: string, uids: string[], now = new Date()): Promise<void> {
  const due = nextSundayUtc(now);
  const week = currentWeekKey(due);
  for (const uid of uids) {
    await insertReminder(spaceId, uid, "weekly_checkin", "space", week, due.toISOString());
  }
}

async function ensureAnniversaryReminders(spaceId: string, uids: string[], anniversaryOn: string | null, now = new Date()): Promise<void> {
  if (!anniversaryOn) return;
  const occurrence = nextOccurrence(anniversaryOn, "yearly", todayIso(now));
  const due = dateAtUtc(addDays(occurrence, -7), 9);
  if (new Date(due).getTime() < now.getTime()) return;
  for (const uid of uids) {
    await insertReminder(spaceId, uid, "anniversary", "space", spaceId, due);
  }
}

async function ensureMilestoneReminder(
  spaceId: string,
  uids: string[],
  milestone: { id: string; happened_on: string; recurrence: string },
  now = new Date(),
): Promise<void> {
  if (milestone.recurrence === "none") return;
  const occurrence = nextOccurrence(milestone.happened_on, milestone.recurrence, todayIso(now));
  const due = dateAtUtc(occurrence, 9);
  if (new Date(due).getTime() < now.getTime()) return;
  for (const uid of uids) {
    await insertReminder(spaceId, uid, "milestone", "milestone", milestone.id, due);
  }
}

async function ensureGoalReminder(
  spaceId: string,
  uids: string[],
  goal: { id: string; target_on: string | null; status: string },
  now = new Date(),
): Promise<void> {
  if (!goal.target_on || goal.status === "done" || goal.status === "dropped") return;
  const due = dateAtUtc(addDays(goal.target_on, -1), 9);
  if (new Date(due).getTime() < now.getTime()) return;
  for (const uid of uids) {
    await insertReminder(spaceId, uid, "goal_target", "goal", goal.id, due);
  }
}

async function clearUnsentReminders(spaceId: string, entityType: string, entityId: string): Promise<void> {
  await getDB()
    .prepare("DELETE FROM couple_reminders WHERE space_id = ? AND entity_type = ? AND entity_id = ? AND sent_at IS NULL")
    .bind(spaceId, entityType, entityId)
    .run();
}

async function scheduleRecurringReminder(row: {
  space_id: string;
  uid: string;
  kind: string;
  entity_type: string;
  entity_id: string;
  due_at: string;
}): Promise<void> {
  const db = getDB();
  if (row.kind === "weekly_checkin") {
    const due = new Date(row.due_at);
    const next = new Date(due.getTime() + WEEK_MS);
    await insertReminder(row.space_id, row.uid, "weekly_checkin", "space", currentWeekKey(next), next.toISOString());
    return;
  }
  if (row.kind === "anniversary") {
    const space = await db.prepare("SELECT anniversary_on, status FROM couple_spaces WHERE id = ?").bind(row.space_id).first<{ anniversary_on: string | null; status: string }>();
    if (!space?.anniversary_on || space.status !== "active") return;
    const dueDate = row.due_at.slice(0, 10);
    const next = nextOccurrence(space.anniversary_on, "yearly", addDays(dueDate, 1));
    await insertReminder(row.space_id, row.uid, "anniversary", "space", row.space_id, dateAtUtc(addDays(next, -7), 9));
    return;
  }
  if (row.kind === "milestone") {
    const milestone = await db
      .prepare("SELECT happened_on, recurrence FROM couple_milestones WHERE id = ? AND space_id = ?")
      .bind(row.entity_id, row.space_id)
      .first<{ happened_on: string; recurrence: string }>();
    if (!milestone || milestone.recurrence === "none") return;
    const dueDate = row.due_at.slice(0, 10);
    const next = nextOccurrence(milestone.happened_on, milestone.recurrence, addDays(dueDate, 1));
    await insertReminder(row.space_id, row.uid, "milestone", "milestone", row.entity_id, dateAtUtc(next, 9));
  }
}

export async function dispatchDueCoupleReminders(now = Date.now()): Promise<number> {
  const db = getDB();
  const stamp = new Date(now).toISOString();
  const due = await db
    .prepare(
      `SELECT r.id, r.space_id, r.uid, r.kind, r.entity_type, r.entity_id, r.due_at,
              s.status, s.title
       FROM couple_reminders r
       JOIN couple_spaces s ON s.id = r.space_id
       WHERE r.sent_at IS NULL AND r.due_at <= ?
       ORDER BY r.due_at ASC LIMIT 100`,
    )
    .bind(stamp)
    .all<{
      id: string;
      space_id: string;
      uid: string;
      kind: string;
      entity_type: string;
      entity_id: string;
      due_at: string;
      status: string;
      title: string;
    }>();
  let sent = 0;
  for (const row of due.results || []) {
    const claimed = await db
      .prepare("UPDATE couple_reminders SET sent_at = ? WHERE id = ? AND sent_at IS NULL")
      .bind(stamp, row.id)
      .run();
    if (Number(claimed.meta?.changes ?? 0) !== 1) continue;
    if (row.status !== "active") continue;
    const membership = await db
      .prepare("SELECT consent FROM couple_members WHERE space_id = ? AND uid = ?")
      .bind(row.space_id, row.uid)
      .first<{ consent: string }>();
    if (!membership || membership.consent !== "accepted") continue;
    const title = row.kind === "weekly_checkin"
      ? "Weekly couple check-in"
      : row.kind === "anniversary"
        ? "Your anniversary is coming up"
        : row.kind === "goal_target"
          ? "A shared goal is almost due"
          : "A shared milestone is coming up";
    const body = row.kind === "weekly_checkin"
      ? "Take five minutes to check in with each other and keep the streak alive."
      : `Open ${row.title || "your couple space"} to see what is coming next.`;
    await createNotification({
      uid: row.uid,
      category: "match",
      kind: "couple_reminder",
      title,
      body,
      url: `/couple?space=${encodeURIComponent(row.space_id)}`,
      entityType: "couple_space",
      entityId: row.space_id,
      dedupeKey: `couple:reminder:${row.id}`,
      priority: 3,
    });
    await scheduleRecurringReminder(row);
    sent++;
  }
  return sent;
}

let coupleReminderTimer: NodeJS.Timeout | null = null;
let coupleReminderRunning = false;

export function startCoupleSpaceReminders(): void {
  if (coupleReminderTimer) return;
  void dispatchDueCoupleReminders().catch((error) => {
    console.warn("couple reminder sweep failed:", error instanceof Error ? error.message : String(error));
  });
  coupleReminderTimer = setInterval(() => {
    if (coupleReminderRunning) return;
    coupleReminderRunning = true;
    void dispatchDueCoupleReminders()
      .catch((error) => console.warn("couple reminder sweep failed:", error instanceof Error ? error.message : String(error)))
      .finally(() => { coupleReminderRunning = false; });
  }, 60_000);
  coupleReminderTimer.unref?.();
}

export function stopCoupleSpaceReminders(): void {
  if (coupleReminderTimer) clearInterval(coupleReminderTimer);
  coupleReminderTimer = null;
  coupleReminderRunning = false;
}

// ---------------------------------------------------------------------------
// Stats and serialization
// ---------------------------------------------------------------------------

type SpaceStats = {
  daysTogether: number;
  memories: number;
  milestones: number;
  goals: number;
  goalsDone: number;
  checkins: number;
  promptAnswers: number;
  weeklyStreak: number;
  memoriesThisMonth: number;
  lastActivityAt: string | null;
  nextAnniversaryOn: string | null;
  daysUntilAnniversary: number | null;
};

async function computeStats(space: SpaceRow): Promise<SpaceStats> {
  const db = getDB();
  const counts = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM couple_memories WHERE space_id = ?) AS memories,
         (SELECT COUNT(*) FROM couple_milestones WHERE space_id = ?) AS milestones,
         (SELECT COUNT(*) FROM couple_goals WHERE space_id = ?) AS goals,
         (SELECT COUNT(*) FROM couple_goals WHERE space_id = ? AND status = 'done') AS goals_done,
         (SELECT COUNT(*) FROM couple_checkins WHERE space_id = ?) AS checkins,
         (SELECT COUNT(*) FROM couple_prompt_answers WHERE space_id = ?) AS prompt_answers,
         (SELECT COUNT(*) FROM couple_memories WHERE space_id = ? AND memory_on >= ?) AS memories_month,
         (SELECT MAX(created_at) FROM couple_activity WHERE space_id = ?) AS last_activity`,
    )
    .bind(
      space.id,
      space.id,
      space.id,
      space.id,
      space.id,
      space.id,
      space.id,
      `${todayIso().slice(0, 7)}-01`,
      space.id,
    )
    .first<{
      memories: number;
      milestones: number;
      goals: number;
      goals_done: number;
      checkins: number;
      prompt_answers: number;
      memories_month: number;
      last_activity: string | null;
    }>();

  const weekly = await db
    .prepare(
      `SELECT week_key, COUNT(DISTINCT uid) AS members
       FROM couple_checkins WHERE space_id = ?
       GROUP BY week_key ORDER BY week_key DESC LIMIT 52`,
    )
    .bind(space.id)
    .all<{ week_key: string; members: number }>();
  const completeWeeks = new Set(
    (weekly.results || []).filter((row) => Number(row.members) >= 2).map((row) => row.week_key),
  );
  let weeklyStreak = 0;
  const keys = previousWeekKeys(new Date(), 52);
  const startIndex = completeWeeks.has(keys[0]) ? 0 : 1;
  for (let index = startIndex; index < keys.length; index++) {
    if (!completeWeeks.has(keys[index])) break;
    weeklyStreak++;
  }

  const nextAnniversaryOn = space.anniversary_on
    ? nextOccurrence(space.anniversary_on, "yearly", todayIso())
    : null;
  const daysTogether = space.activated_at
    ? Math.max(1, (daysBetween(space.activated_at.slice(0, 10)) ?? 0) + 1)
    : 0;
  return {
    daysTogether,
    memories: Number(counts?.memories || 0),
    milestones: Number(counts?.milestones || 0),
    goals: Number(counts?.goals || 0),
    goalsDone: Number(counts?.goals_done || 0),
    checkins: Number(counts?.checkins || 0),
    promptAnswers: Number(counts?.prompt_answers || 0),
    weeklyStreak,
    memoriesThisMonth: Number(counts?.memories_month || 0),
    lastActivityAt: counts?.last_activity || null,
    nextAnniversaryOn,
    daysUntilAnniversary: nextAnniversaryOn ? daysBetween(todayIso(), nextAnniversaryOn) : null,
  };
}

function serializeSpace(
  space: SpaceRow,
  partner: { uid: string; name: string; photo: string | null; city: string } | null,
  stats: SpaceStats,
  myConsent: string,
  partnerConsent: string | null,
) {
  return {
    id: space.id,
    matchId: space.match_id,
    status: space.status,
    title: space.title,
    theme: space.theme,
    timezone: space.timezone,
    anniversaryOn: space.anniversary_on,
    requestedBy: space.requested_by,
    activatedAt: space.activated_at,
    endedAt: space.ended_at,
    endedBy: space.ended_by,
    createdAt: space.created_at,
    updatedAt: space.updated_at,
    myConsent,
    partnerConsent,
    partner,
    stats,
  };
}

function serializeMilestone(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    title: String(row.title),
    description: String(row.description || ""),
    category: String(row.category),
    happenedOn: String(row.happened_on),
    isAnniversary: Boolean(row.is_anniversary),
    recurrence: String(row.recurrence),
    createdByUid: String(row.created_by_uid),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
function serializeMemory(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    title: String(row.title),
    body: String(row.body || ""),
    memoryOn: String(row.memory_on),
    mood: String(row.mood),
    place: String(row.place || ""),
    photoUrl: memoryPhotoKey(row.photo_url) ? `/api/couple/memories/${encodeURIComponent(String(row.id))}/photo` : row.photo_url || null,
    tags: safeJson<string[]>(row.tags_json, []),
    createdByUid: String(row.created_by_uid),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
function serializeGoal(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    title: String(row.title),
    description: String(row.description || ""),
    category: String(row.category),
    status: String(row.status),
    targetOn: row.target_on ? String(row.target_on) : null,
    completedAt: row.completed_at ? String(row.completed_at) : null,
    createdByUid: String(row.created_by_uid),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
function serializeCheckin(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    uid: String(row.uid),
    weekKey: String(row.week_key),
    mood: String(row.mood),
    connectionScore: Number(row.connection_score),
    note: String(row.note || ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
function serializeActivity(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    spaceId: String(row.space_id),
    actorUid: row.actor_uid ? String(row.actor_uid) : null,
    action: String(row.action),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    summary: String(row.summary || ""),
    createdAt: String(row.created_at),
  };
}

// ---------------------------------------------------------------------------
// Spaces
// ---------------------------------------------------------------------------

async function handleSpaces(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();

  if (c.req.method === "GET") {
    const rows = await db
      .prepare(
        `SELECT s.*, m.consent AS my_consent,
                (SELECT consent FROM couple_members p WHERE p.space_id = s.id AND p.uid <> ? LIMIT 1) AS partner_consent
         FROM couple_spaces s
         JOIN couple_members m ON m.space_id = s.id AND m.uid = ?
         ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'pending' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END,
                  s.updated_at DESC`,
      )
      .bind(auth.uid, auth.uid)
      .all<SpaceRow & { my_consent: string; partner_consent: string | null }>();
    const spaces = rows.results || [];
    if (!spaces.length) return json(c, { spaces: [] });
    const members = await db
      .prepare(
        `SELECT * FROM couple_members WHERE space_id IN (${spaces.map(() => "?").join(",")})`,
      )
      .bind(...spaces.map((space) => space.id))
      .all<MemberRow>();
    const bySpace = new Map<string, MemberRow[]>();
    for (const member of members.results || []) {
      const list = bySpace.get(member.space_id) || [];
      list.push(member);
      bySpace.set(member.space_id, list);
    }
    const partnerIds = (members.results || []).filter((member) => member.uid !== auth.uid).map((member) => member.uid);
    const profiles = await profileSummaries(partnerIds);
    const result = await Promise.all(
      spaces.map(async (space) => {
        const partnerMember = (bySpace.get(space.id) || []).find((member) => member.uid !== auth.uid);
        const partnerProfile = partnerMember ? profiles.get(partnerMember.uid) : undefined;
        const stats = await computeStats(space);
        return serializeSpace(
          space,
          partnerMember
            ? {
                uid: partnerMember.uid,
                name: partnerProfile?.name || "Meetzo member",
                photo: partnerProfile?.photo || null,
                city: partnerProfile?.city || "",
              }
            : null,
          stats,
          space.my_consent,
          space.partner_consent,
        );
      }),
    );
    return json(c, { spaces: result });
  }

  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (!(await rate(auth.uid, "space-create", 5, 3_600_000))) return fail(c, "Too many space requests. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const matchId = cleanText(body.matchId, 128);
  if (!ID_RE.test(matchId)) return fail(c, "A valid match is required", 400);

  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  const users = safeJson<string[]>(match?.users, []).filter((value) => typeof value === "string");
  if (users.length < 2 || !users.includes(auth.uid)) return fail(c, "Match not found", 404);
  const partner = users.find((value) => value !== auth.uid);
  if (!partner) return fail(c, "Match not found", 404);
  const blocked = await db
    .prepare("SELECT 1 FROM blocks WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?) LIMIT 1")
    .bind(auth.uid, partner, partner, auth.uid)
    .first();
  if (blocked) return fail(c, "This match is not available", 403);

  const existing = await db
    .prepare("SELECT id, status FROM couple_spaces WHERE match_id = ?")
    .bind(matchId)
    .first<{ id: string; status: string }>();
  if (existing) return json(c, { error: "A couple space already exists for this match", spaceId: existing.id, status: existing.status }, 409);

  const spaceId = crypto.randomUUID();
  const stamp = nowIso();
  try {
    await db.batch([
      db.prepare(
        `INSERT INTO couple_spaces
          (id, match_id, status, title, theme, timezone, anniversary_on, requested_by, activated_at, ended_at, ended_by, created_at, updated_at)
         VALUES (?, ?, 'pending', '', 'rose', 'UTC', NULL, ?, NULL, NULL, NULL, ?, ?)`,
      ).bind(spaceId, matchId, auth.uid, stamp, stamp),
      db.prepare(
        `INSERT INTO couple_members (space_id, uid, consent, consented_at, last_seen_at, created_at, updated_at)
         VALUES (?, ?, 'accepted', ?, NULL, ?, ?)`,
      ).bind(spaceId, auth.uid, stamp, stamp, stamp),
      db.prepare(
        `INSERT INTO couple_members (space_id, uid, consent, consented_at, last_seen_at, created_at, updated_at)
         VALUES (?, ?, 'pending', NULL, NULL, ?, ?)`,
      ).bind(spaceId, partner, stamp, stamp),
      db.prepare(
        `INSERT INTO couple_activity (id, space_id, actor_uid, action, entity_type, entity_id, summary, created_at)
         VALUES (?, ?, ?, 'space_requested', 'space', ?, 'Couple space requested', ?)`,
      ).bind(crypto.randomUUID(), spaceId, auth.uid, spaceId, stamp),
    ]);
  } catch {
    return fail(c, "A couple space already exists for this match", 409);
  }

  await notifyMember({
    uid: partner,
    actorUid: auth.uid,
    spaceId,
    title: "A couple space invitation",
    body: "Your match invited you to a private space for memories, milestones and shared goals.",
    dedupeKey: `couple:invite:${spaceId}`,
    kind: "couple_invite",
    priority: 4,
  });
  const access = await spaceAccess(auth.uid, spaceId);
  const profiles = await profileSummaries([partner]);
  const profile = profiles.get(partner);
  return json(c, {
    space: serializeSpace(
      access!.space,
      { uid: partner, name: profile?.name || "Meetzo member", photo: profile?.photo || null, city: profile?.city || "" },
      await computeStats(access!.space),
      "accepted",
      "pending",
    ),
  }, 201);
}

async function handleEligibleMatches(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  const rows = await db
    .prepare("SELECT id, users, created_at FROM matches ORDER BY created_at DESC LIMIT 200")
    .all<{ id: string; users: string; created_at: string }>();
  const existing = await db
    .prepare("SELECT match_id FROM couple_spaces WHERE match_id IN (SELECT id FROM matches)")
    .all<{ match_id: string }>();
  const taken = new Set((existing.results || []).map((row) => row.match_id));
  const candidates: Array<{ id: string; partnerUid: string; createdAt: string }> = [];
  for (const row of rows.results || []) {
    if (taken.has(row.id)) continue;
    const users = safeJson<string[]>(row.users, []).filter((value) => typeof value === "string");
    if (users.length < 2 || !users.includes(auth.uid)) continue;
    const partner = users.find((value) => value !== auth.uid);
    if (!partner) continue;
    candidates.push({ id: row.id, partnerUid: partner, createdAt: row.created_at });
  }
  const profiles = await profileSummaries(candidates.map((candidate) => candidate.partnerUid));
  const blocked = await db
    .prepare("SELECT blocker_uid, blocked_uid FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?")
    .bind(auth.uid, auth.uid)
    .all<{ blocker_uid: string; blocked_uid: string }>();
  const blockedUids = new Set(
    (blocked.results || []).flatMap((row) => [row.blocker_uid, row.blocked_uid]).filter((uid) => uid !== auth.uid),
  );
  return json(c, {
    matches: candidates
      .filter((candidate) => !blockedUids.has(candidate.partnerUid))
      .slice(0, 50)
      .map((candidate) => {
        const profile = profiles.get(candidate.partnerUid);
        return {
          matchId: candidate.id,
          createdAt: candidate.createdAt,
          partner: {
            uid: candidate.partnerUid,
            name: profile?.name || "Meetzo member",
            photo: profile?.photo || null,
            city: profile?.city || "",
          },
        };
      }),
  });
}

async function handleSpace(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const db = getDB();

  if (c.req.method === "GET") {
    const members = await membersOf(spaceId);
    const partnerMember = members.find((member) => member.uid !== auth.uid);
    const profiles = await profileSummaries([auth.uid, ...(partnerMember ? [partnerMember.uid] : [])]);
    const stats = await computeStats(access.space);
    const activity = await db
      .prepare("SELECT * FROM couple_activity WHERE space_id = ? ORDER BY created_at DESC LIMIT 12")
      .bind(spaceId)
      .all<Record<string, unknown>>();
    const upcomingMilestones = await db
      .prepare(
        `SELECT * FROM couple_milestones
         WHERE space_id = ? AND is_anniversary = 1 AND recurrence <> 'none'
         ORDER BY happened_on ASC LIMIT 6`,
      )
      .bind(spaceId)
      .all<Record<string, unknown>>();
    const upcomingGoals = await db
      .prepare(
        `SELECT * FROM couple_goals
         WHERE space_id = ? AND target_on IS NOT NULL AND status NOT IN ('done','dropped')
         ORDER BY target_on ASC LIMIT 6`,
      )
      .bind(spaceId)
      .all<Record<string, unknown>>();
    const upcoming = [
      ...(upcomingMilestones.results || []).map((row) => ({
        type: "milestone" as const,
        id: String(row.id),
        title: String(row.title),
        date: nextOccurrence(String(row.happened_on), String(row.recurrence)),
        recurring: true,
      })),
      ...(upcomingGoals.results || []).map((row) => ({
        type: "goal" as const,
        id: String(row.id),
        title: String(row.title),
        date: String(row.target_on),
        recurring: false,
      })),
      ...(access.space.anniversary_on
        ? [{
            type: "anniversary" as const,
            id: spaceId,
            title: "Anniversary",
            date: nextOccurrence(access.space.anniversary_on, "yearly"),
            recurring: true,
          }]
        : []),
    ]
      .filter((item) => item.date >= todayIso())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 8);

    const prompt = await todayPrompt(spaceId, auth.uid);
    const weekKey = currentWeekKey();
    const checkins = await db
      .prepare("SELECT * FROM couple_checkins WHERE space_id = ? AND week_key = ?")
      .bind(spaceId, weekKey)
      .all<Record<string, unknown>>();
    const myCheckin = (checkins.results || []).find((row) => String(row.uid) === auth.uid);
    const partnerCheckin = partnerMember
      ? (checkins.results || []).find((row) => String(row.uid) === partnerMember.uid)
      : undefined;

    await db
      .prepare("UPDATE couple_members SET last_seen_at = ? WHERE space_id = ? AND uid = ?")
      .bind(nowIso(), spaceId, auth.uid)
      .run();

    const partnerProfile = partnerMember ? profiles.get(partnerMember.uid) : undefined;
    return json(c, {
      space: serializeSpace(
        access.space,
        partnerMember
          ? {
              uid: partnerMember.uid,
              name: partnerProfile?.name || "Meetzo member",
              photo: partnerProfile?.photo || null,
              city: partnerProfile?.city || "",
            }
          : null,
        stats,
        access.member.consent,
        partnerMember?.consent || null,
      ),
      members: members.map((member) => {
        const profile = profiles.get(member.uid);
        return {
          uid: member.uid,
          consent: member.consent,
          consentedAt: member.consented_at,
          lastSeenAt: member.last_seen_at,
          name: profile?.name || "Meetzo member",
          photo: profile?.photo || null,
          isMe: member.uid === auth.uid,
        };
      }),
      readOnly: access.space.status !== "active",
      activity: (activity.results || []).map(serializeActivity),
      upcoming,
      prompt,
      checkin: {
        weekKey,
        mine: myCheckin ? serializeCheckin(myCheckin) : null,
        partner: partnerCheckin ? serializeCheckin(partnerCheckin) : null,
      },
    });
  }

  if (c.req.method === "PATCH") {
    if (access.space.status === "ended") return fail(c, "This space has ended", 409);
    if (!(await rate(auth.uid, "space-update", 40, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];
    if ("title" in body) {
      const title = cleanText(body.title, 120);
      updates.push("title = ?");
      params.push(title);
    }
    if ("theme" in body) {
      if (!isOneOf(THEMES, body.theme)) return fail(c, "Invalid theme", 400);
      updates.push("theme = ?");
      params.push(body.theme);
    }
    if ("timezone" in body) {
      updates.push("timezone = ?");
      params.push(validTimezone(body.timezone));
    }
    if ("anniversaryOn" in body) {
      if (body.anniversaryOn === null || body.anniversaryOn === "") {
        updates.push("anniversary_on = NULL");
      } else {
        const anniversary = normalizeDate(body.anniversaryOn);
        if (!anniversary) return fail(c, "Invalid anniversary date", 400);
        updates.push("anniversary_on = ?");
        params.push(anniversary);
        const members = await membersOf(spaceId);
        const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
        await clearUnsentReminders(spaceId, "space", spaceId);
        await ensureAnniversaryReminders(spaceId, accepted, anniversary);
        for (const uid of accepted) await grantAchievementByKey(uid, "couple_anniversary", "couple_space");
      }
    }
    if (!updates.length) return fail(c, "Nothing to update", 400);
    const stamp = nowIso();
    updates.push("updated_at = ?");
    params.push(stamp);
    await db
      .prepare(`UPDATE couple_spaces SET ${updates.join(", ")} WHERE id = ?`)
      .bind(...params, spaceId)
      .run();
    await recordActivity(spaceId, auth.uid, "space_updated", "space", spaceId, "Couple space settings updated");
    const partner = await partnerUid(spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId,
        title: "Your couple space was updated",
        body: "Open your space to see the latest changes.",
        dedupeKey: `couple:space-updated:${spaceId}:${stamp.slice(0, 16)}`,
        kind: "couple_update",
      });
    }
    const fresh = await spaceAccess(auth.uid, spaceId);
    return json(c, { space: fresh?.space });
  }

  if (c.req.method === "DELETE") {
    if (access.space.status === "ended") return json(c, { ok: true, status: "ended" });
    if (!(await rate(auth.uid, "space-end", 5, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
    const stamp = nowIso();
    const ended = await db
      .prepare("UPDATE couple_spaces SET status = 'ended', ended_at = ?, ended_by = ?, updated_at = ? WHERE id = ? AND status <> 'ended'")
      .bind(stamp, auth.uid, stamp, spaceId)
      .run();
    if (Number(ended.meta?.changes ?? 0) === 0) return json(c, { ok: true, status: "ended" });
    await db.prepare("DELETE FROM couple_reminders WHERE space_id = ? AND sent_at IS NULL").bind(spaceId).run();
    await recordActivity(spaceId, auth.uid, "space_ended", "space", spaceId, "Couple space ended");
    const partner = await partnerUid(spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId,
        title: "Your couple space has ended",
        body: "The shared space is now read-only. Your history remains available.",
        dedupeKey: `couple:ended:${spaceId}`,
        kind: "couple_ended",
        priority: 4,
      });
    }
    return json(c, { ok: true, status: "ended" });
  }

  return fail(c, "Method not allowed", 405);
}

async function handleConsent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  if (access.space.status !== "pending") return fail(c, "This invitation is no longer open", 409);
  if (!(await rate(auth.uid, "consent", 20, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const decision = cleanText(body.decision, 20);
  if (decision !== "accept" && decision !== "decline") return fail(c, "Choose accept or decline", 400);
  const db = getDB();
  const stamp = nowIso();

  if (decision === "decline") {
    await db.batch([
      db.prepare("UPDATE couple_members SET consent = 'declined', updated_at = ? WHERE space_id = ? AND uid = ? AND consent = 'pending'")
        .bind(stamp, spaceId, auth.uid),
      db.prepare("UPDATE couple_spaces SET status = 'ended', ended_at = ?, ended_by = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
        .bind(stamp, auth.uid, stamp, spaceId),
    ]);
    await recordActivity(spaceId, auth.uid, "invitation_declined", "space", spaceId, "Invitation declined");
    const requester = await db
      .prepare("SELECT requested_by FROM couple_spaces WHERE id = ?")
      .bind(spaceId)
      .first<{ requested_by: string }>();
    if (requester?.requested_by && requester.requested_by !== auth.uid) {
      await notifyMember({
        uid: requester.requested_by,
        actorUid: auth.uid,
        spaceId,
        title: "Couple space invitation declined",
        body: "Your match declined the invitation. The space is now closed.",
        dedupeKey: `couple:declined:${spaceId}`,
        kind: "couple_declined",
      });
    }
    return json(c, { ok: true, status: "ended", consent: "declined" });
  }

  if (access.member.consent === "accepted") {
    return json(c, { ok: true, status: access.space.status, consent: "accepted" });
  }
  if (access.member.consent === "declined") return fail(c, "This invitation was already declined", 409);

  const accepted = await db
    .prepare("UPDATE couple_members SET consent = 'accepted', consented_at = ?, updated_at = ? WHERE space_id = ? AND uid = ? AND consent = 'pending'")
    .bind(stamp, stamp, spaceId, auth.uid)
    .run();
  if (Number(accepted.meta?.changes ?? 0) === 0) {
    return fail(c, "This invitation was already answered", 409);
  }
  const count = await db
    .prepare("SELECT COUNT(*) AS total FROM couple_members WHERE space_id = ? AND consent = 'accepted'")
    .bind(spaceId)
    .first<{ total: number }>();
  if (Number(count?.total || 0) < 2) {
    await recordActivity(spaceId, auth.uid, "invitation_accepted", "space", spaceId, "Invitation accepted");
    return json(c, { ok: true, status: "pending", consent: "accepted" });
  }

  const activated = await db
    .prepare("UPDATE couple_spaces SET status = 'active', activated_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
    .bind(stamp, stamp, spaceId)
    .run();
  if (Number(activated.meta?.changes ?? 0) === 1) {
    const members = await membersOf(spaceId);
    const acceptedUids = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
    await recordActivity(spaceId, auth.uid, "space_activated", "space", spaceId, "Couple space activated");
    await ensureWeeklyReminders(spaceId, acceptedUids);
    await ensureAnniversaryReminders(spaceId, acceptedUids, access.space.anniversary_on);
    for (const uid of acceptedUids) {
      await notifyMember({
        uid,
        actorUid: auth.uid,
        spaceId,
        title: "Your couple space is live",
        body: "Start with a memory, a shared goal or today's prompt.",
        dedupeKey: `couple:activated:${spaceId}`,
        kind: "couple_activated",
        priority: 4,
      });
    }
  }
  const fresh = await spaceAccess(auth.uid, spaceId);
  return json(c, { ok: true, status: fresh?.space.status || "active", consent: "accepted" });
}

async function handlePause(c: Ctx, action: "pause" | "resume"): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  if (!(await rate(auth.uid, `space-${action}`, 10, 3_600_000))) return fail(c, "Too many attempts. Try again later.", 429);
  if (access.member.consent !== "accepted") return fail(c, "Both members must accept this space", 403);
  const from = action === "pause" ? "active" : "paused";
  const to = action === "pause" ? "paused" : "active";
  if (access.space.status === to) return json(c, { ok: true, status: to });
  if (access.space.status !== from) return fail(c, "This space cannot change status right now", 409);
  const stamp = nowIso();
  const changed = await getDB()
    .prepare("UPDATE couple_spaces SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
    .bind(to, stamp, spaceId, from)
    .run();
  if (Number(changed.meta?.changes ?? 0) !== 1) return fail(c, "This space has changed. Refresh it and try again.", 409);
  await recordActivity(spaceId, auth.uid, action === "pause" ? "space_paused" : "space_resumed", "space", spaceId, action === "pause" ? "Couple space paused" : "Couple space resumed");
  const partner = await partnerUid(spaceId, auth.uid);
  if (partner) {
    await notifyMember({
      uid: partner,
      actorUid: auth.uid,
      spaceId,
      title: action === "pause" ? "Your couple space was paused" : "Your couple space is active again",
      body: action === "pause" ? "Writes are paused until one of you resumes it." : "You can add memories, goals and check-ins again.",
      dedupeKey: `couple:${action}:${spaceId}:${stamp.slice(0, 16)}`,
      kind: `couple_${action}d`,
    });
  }
  return json(c, { ok: true, status: to });
}

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------

async function handleMilestones(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const db = getDB();

  if (c.req.method === "GET") {
    const limit = parseLimit(c.req.query("limit"), 100, 200);
    const rows = await db
      .prepare("SELECT * FROM couple_milestones WHERE space_id = ? ORDER BY happened_on DESC, created_at DESC LIMIT ?")
      .bind(spaceId, limit)
      .all<Record<string, unknown>>();
    return json(c, { milestones: (rows.results || []).map(serializeMilestone) });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "milestone-create", 30, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = cleanText(body.title, 120);
  if (!title) return fail(c, "A title is required", 400);
  if (!isOneOf(MILESTONE_CATEGORIES, body.category)) return fail(c, "Invalid milestone category", 400);
  const happenedOn = normalizeDate(body.happenedOn);
  if (!happenedOn) return fail(c, "A valid date is required", 400);
  if (!isOneOf(RECURRENCES, body.recurrence)) return fail(c, "Invalid recurrence", 400);
  const isAnniversary = body.isAnniversary === true || body.isAnniversary === 1 || body.recurrence !== "none";
  const id = crypto.randomUUID();
  const stamp = nowIso();
  await db.prepare(
    `INSERT INTO couple_milestones
      (id, space_id, title, description, category, happened_on, is_anniversary, recurrence, created_by_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    spaceId,
    title,
    cleanText(body.description, 2000),
    body.category,
    happenedOn,
    isAnniversary ? 1 : 0,
    body.recurrence,
    auth.uid,
    stamp,
    stamp,
  ).run();
  const members = await membersOf(spaceId);
  const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
  await ensureMilestoneReminder(spaceId, accepted, { id, happened_on: happenedOn, recurrence: String(body.recurrence) });
  if (isAnniversary) for (const uid of accepted) await grantAchievementByKey(uid, "couple_anniversary", "couple_milestone");
  await recordActivity(spaceId, auth.uid, "milestone_added", "milestone", id, `Milestone: ${title}`);
  const partner = await partnerUid(spaceId, auth.uid);
  if (partner) {
    await notifyMember({
      uid: partner,
      actorUid: auth.uid,
      spaceId,
      title: "A new milestone was added",
      body: title,
      dedupeKey: `couple:milestone:${id}`,
      kind: "couple_milestone",
    });
  }
  const row = await db.prepare("SELECT * FROM couple_milestones WHERE id = ?").bind(id).first<Record<string, unknown>>();
  return json(c, { milestone: row ? serializeMilestone(row) : null }, 201);
}

async function milestoneAccess(uid: string, milestoneId: string): Promise<{ spaceId: string; row: Record<string, unknown>; access: SpaceAccess } | null> {
  if (!ID_RE.test(milestoneId)) return null;
  const row = await getDB().prepare("SELECT * FROM couple_milestones WHERE id = ?").bind(milestoneId).first<Record<string, unknown>>();
  if (!row) return null;
  const access = await spaceAccess(uid, String(row.space_id));
  if (!access) return null;
  return { spaceId: String(row.space_id), row, access };
}

async function handleMilestone(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const found = await milestoneAccess(auth.uid, c.req.param("id") || "");
  if (!found) return fail(c, "Milestone not found", 404);
  if (found.access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "milestone-update", 60, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const db = getDB();
  const id = String(found.row.id);

  if (c.req.method === "PATCH") {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];
    let title = String(found.row.title);
    if ("title" in body) {
      title = cleanText(body.title, 120);
      if (!title) return fail(c, "A title is required", 400);
      updates.push("title = ?");
      params.push(title);
    }
    if ("description" in body) {
      updates.push("description = ?");
      params.push(cleanText(body.description, 2000));
    }
    if ("category" in body) {
      if (!isOneOf(MILESTONE_CATEGORIES, body.category)) return fail(c, "Invalid milestone category", 400);
      updates.push("category = ?");
      params.push(body.category);
    }
    if ("happenedOn" in body) {
      const happenedOn = normalizeDate(body.happenedOn);
      if (!happenedOn) return fail(c, "A valid date is required", 400);
      updates.push("happened_on = ?");
      params.push(happenedOn);
    }
    if ("recurrence" in body) {
      if (!isOneOf(RECURRENCES, body.recurrence)) return fail(c, "Invalid recurrence", 400);
      updates.push("recurrence = ?");
      params.push(body.recurrence);
    }
    if ("isAnniversary" in body) {
      const isAnniversary = body.isAnniversary === true || body.isAnniversary === 1;
      updates.push("is_anniversary = ?");
      params.push(isAnniversary ? 1 : 0);
    }
    if (!updates.length) return fail(c, "Nothing to update", 400);
    const stamp = nowIso();
    updates.push("updated_at = ?");
    params.push(stamp);
    await db.prepare(`UPDATE couple_milestones SET ${updates.join(", ")} WHERE id = ?`).bind(...params, id).run();
    const fresh = await db.prepare("SELECT * FROM couple_milestones WHERE id = ?").bind(id).first<Record<string, unknown>>();
    const members = await membersOf(found.spaceId);
    const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
    await clearUnsentReminders(found.spaceId, "milestone", id);
    if (fresh && Number(fresh.is_anniversary) === 1) {
      await ensureMilestoneReminder(found.spaceId, accepted, {
        id,
        happened_on: String(fresh.happened_on),
        recurrence: String(fresh.recurrence),
      });
      for (const uid of accepted) await grantAchievementByKey(uid, "couple_anniversary", "couple_milestone");
    }
    await recordActivity(found.spaceId, auth.uid, "milestone_updated", "milestone", id, `Milestone updated: ${title}`);
    const partner = await partnerUid(found.spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId: found.spaceId,
        title: "A milestone was updated",
        body: title,
        dedupeKey: `couple:milestone-update:${id}:${stamp.slice(0, 16)}`,
        kind: "couple_milestone",
      });
    }
    return json(c, { milestone: fresh ? serializeMilestone(fresh) : null });
  }

  if (c.req.method === "DELETE") {
    await db.prepare("DELETE FROM couple_reminders WHERE space_id = ? AND entity_type = 'milestone' AND entity_id = ?").bind(found.spaceId, id).run();
    await db.prepare("DELETE FROM couple_milestones WHERE id = ?").bind(id).run();
    await recordActivity(found.spaceId, auth.uid, "milestone_deleted", "milestone", id, "Milestone removed");
    return json(c, { ok: true });
  }
  return fail(c, "Method not allowed", 405);
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

function memoryPhotoKey(value: unknown): string | null {
  return typeof value === "string" && value.startsWith(MEMORY_PHOTO_PREFIX) ? value : null;
}

function validMemoryImage(mime: string, bytes: Buffer): boolean {
  if (mime === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return mime === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
}

async function handleMemories(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const db = getDB();

  if (c.req.method === "GET") {
    const limit = parseLimit(c.req.query("limit"), 50, 200);
    const before = normalizeDate(c.req.query("before"));
    const rows = before
      ? await db.prepare("SELECT * FROM couple_memories WHERE space_id = ? AND memory_on < ? ORDER BY memory_on DESC, created_at DESC LIMIT ?").bind(spaceId, before, limit).all<Record<string, unknown>>()
      : await db.prepare("SELECT * FROM couple_memories WHERE space_id = ? ORDER BY memory_on DESC, created_at DESC LIMIT ?").bind(spaceId, limit).all<Record<string, unknown>>();
    return json(c, { memories: (rows.results || []).map(serializeMemory) });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "memory-create", 30, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const multipart = c.req.header("content-type")?.startsWith("multipart/form-data") === true;
  const parsed = multipart ? await c.req.parseBody().catch(() => null) : await c.req.json().catch(() => null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail(c, "Invalid memory", 400);
  const body = parsed as Record<string, unknown>;
  const title = cleanText(body.title, 120);
  if (!title) return fail(c, "A title is required", 400);
  const memoryOn = body.memoryOn ? normalizeDate(body.memoryOn) : todayIso();
  if (!memoryOn) return fail(c, "A valid date is required", 400);
  const mood = isOneOf(MEMORY_MOODS, body.mood) ? body.mood : "happy";
  const tags = Array.isArray(body.tags)
    ? body.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => cleanText(tag, 30)).filter(Boolean).slice(0, 8)
    : [];
  const id = crypto.randomUUID();
  const stamp = nowIso();
  let key: string | null = null;
  if (body.file !== undefined) {
    const photo = body.file;
    if (!(photo instanceof File) || !MEMORY_PHOTO_MIME[photo.type] || photo.size < 32 || photo.size > MEMORY_PHOTO_LIMIT) {
      return fail(c, "Choose a JPEG, PNG or WebP photo up to 1.8 MB.", 400);
    }
    const bytes = Buffer.from(await photo.arrayBuffer());
    if (!validMemoryImage(photo.type, bytes)) return fail(c, "The photo does not match its file type.", 400);
    key = `${MEMORY_PHOTO_PREFIX}${spaceId}/${id}.${MEMORY_PHOTO_MIME[photo.type]}`;
    await getPhotos().put(key, bytes, { httpMetadata: { contentType: photo.type }, customMetadata: { private: "true" } });
  }
  try {
    const created = await db.prepare(
      `INSERT INTO couple_memories
        (id, space_id, title, body, memory_on, mood, place, photo_url, tags_json, created_by_uid, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (SELECT 1 FROM couple_spaces WHERE id = ? AND status = 'active')`,
    ).bind(
      id, spaceId, title, cleanText(body.body, 4000), memoryOn, mood, cleanText(body.place, 160),
      key ?? safeHttpsUrl(body.photoUrl, 1000), JSON.stringify(tags), auth.uid, stamp, stamp, spaceId,
    ).run();
    if (Number(created.meta?.changes) !== 1) {
      if (key) await getPhotos().delete(key);
      return fail(c, "This couple space is read-only", 409);
    }
  } catch (error) {
    if (key) await getPhotos().delete(key).catch(() => {});
    throw error;
  }
  const total = await db.prepare("SELECT COUNT(*) AS total FROM couple_memories WHERE space_id = ?").bind(spaceId).first<{ total: number }>();
  const members = await membersOf(spaceId);
  const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
  if (Number(total?.total || 0) >= 1) for (const uid of accepted) await grantAchievementByKey(uid, "couple_first_memory", "couple_memory");
  if (Number(total?.total || 0) >= 10) for (const uid of accepted) await grantAchievementByKey(uid, "couple_ten_memories", "couple_memory");
  await recordActivity(spaceId, auth.uid, "memory_added", "memory", id, `Memory: ${title}`);
  const partner = await partnerUid(spaceId, auth.uid);
  if (partner) {
    await notifyMember({
      uid: partner,
      actorUid: auth.uid,
      spaceId,
      title: "A new memory was saved",
      body: title,
      dedupeKey: `couple:memory:${id}`,
      kind: "couple_memory",
    });
  }
  const row = await db.prepare("SELECT * FROM couple_memories WHERE id = ?").bind(id).first<Record<string, unknown>>();
  return json(c, { memory: row ? serializeMemory(row) : null }, 201);
}

async function memoryAccess(uid: string, memoryId: string): Promise<{ spaceId: string; row: Record<string, unknown>; access: SpaceAccess } | null> {
  if (!ID_RE.test(memoryId)) return null;
  const row = await getDB().prepare("SELECT * FROM couple_memories WHERE id = ?").bind(memoryId).first<Record<string, unknown>>();
  if (!row) return null;
  const access = await spaceAccess(uid, String(row.space_id));
  if (!access) return null;
  return { spaceId: String(row.space_id), row, access };
}

async function handleMemoryPhoto(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const found = await memoryAccess(auth.uid, c.req.param("id") || "");
  const key = memoryPhotoKey(found?.row.photo_url);
  if (!found || found.access.member.consent !== "accepted" || !key) return fail(c, "Photo unavailable", 404);
  const photo = await getPhotos().get(key);
  if (!photo) return fail(c, "Photo unavailable", 404);
  return new Response(photo.body, {
    headers: {
      ...corsHeaders(c.req.header("origin")),
      "Content-Type": photo.httpMetadata?.contentType || "application/octet-stream",
      "Content-Length": String(photo.size),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function handleMemory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const found = await memoryAccess(auth.uid, c.req.param("id") || "");
  if (!found) return fail(c, "Memory not found", 404);
  if (found.access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "memory-update", 60, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const db = getDB();
  const id = String(found.row.id);

  if (c.req.method === "PATCH") {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];
    let title = String(found.row.title);
    if ("title" in body) {
      title = cleanText(body.title, 120);
      if (!title) return fail(c, "A title is required", 400);
      updates.push("title = ?");
      params.push(title);
    }
    if ("body" in body) {
      updates.push("body = ?");
      params.push(cleanText(body.body, 4000));
    }
    if ("memoryOn" in body) {
      const memoryOn = normalizeDate(body.memoryOn);
      if (!memoryOn) return fail(c, "A valid date is required", 400);
      updates.push("memory_on = ?");
      params.push(memoryOn);
    }
    if ("mood" in body) {
      if (!isOneOf(MEMORY_MOODS, body.mood)) return fail(c, "Invalid mood", 400);
      updates.push("mood = ?");
      params.push(body.mood);
    }
    if ("place" in body) {
      updates.push("place = ?");
      params.push(cleanText(body.place, 160));
    }
    if ("photoUrl" in body) {
      updates.push("photo_url = ?");
      params.push(safeHttpsUrl(body.photoUrl, 1000));
    }
    if ("tags" in body) {
      const tags = Array.isArray(body.tags)
        ? body.tags.filter((tag): tag is string => typeof tag === "string").map((tag) => cleanText(tag, 30)).filter(Boolean).slice(0, 8)
        : [];
      updates.push("tags_json = ?");
      params.push(JSON.stringify(tags));
    }
    if (!updates.length) return fail(c, "Nothing to update", 400);
    const stamp = nowIso();
    updates.push("updated_at = ?");
    params.push(stamp);
    await db.prepare(`UPDATE couple_memories SET ${updates.join(", ")} WHERE id = ?`).bind(...params, id).run();
    const replaced = "photoUrl" in body ? memoryPhotoKey(found.row.photo_url) : null;
    if (replaced) await getPhotos().delete(replaced).catch(() => {});
    await recordActivity(found.spaceId, auth.uid, "memory_updated", "memory", id, `Memory updated: ${title}`);
    const fresh = await db.prepare("SELECT * FROM couple_memories WHERE id = ?").bind(id).first<Record<string, unknown>>();
    return json(c, { memory: fresh ? serializeMemory(fresh) : null });
  }
  if (c.req.method === "DELETE") {
    await db.prepare("DELETE FROM couple_memories WHERE id = ?").bind(id).run();
    const key = memoryPhotoKey(found.row.photo_url);
    if (key) await getPhotos().delete(key).catch(() => {});
    await recordActivity(found.spaceId, auth.uid, "memory_deleted", "memory", id, "Memory removed");
    return json(c, { ok: true });
  }
  return fail(c, "Method not allowed", 405);
}

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

async function handleGoals(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const db = getDB();

  if (c.req.method === "GET") {
    const status = cleanText(c.req.query("status"), 20);
    const rows = status && isOneOf(GOAL_STATUSES, status)
      ? await db.prepare("SELECT * FROM couple_goals WHERE space_id = ? AND status = ? ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 WHEN 'idea' THEN 2 ELSE 3 END, target_on ASC, created_at DESC").bind(spaceId, status).all<Record<string, unknown>>()
      : await db.prepare("SELECT * FROM couple_goals WHERE space_id = ? ORDER BY CASE status WHEN 'in_progress' THEN 0 WHEN 'planned' THEN 1 WHEN 'idea' THEN 2 WHEN 'done' THEN 3 ELSE 4 END, target_on ASC, created_at DESC").bind(spaceId).all<Record<string, unknown>>();
    return json(c, { goals: (rows.results || []).map(serializeGoal) });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "goal-create", 40, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = cleanText(body.title, 120);
  if (!title) return fail(c, "A title is required", 400);
  const category = isOneOf(GOAL_CATEGORIES, body.category) ? body.category : "bucket_list";
  const status = isOneOf(GOAL_STATUSES, body.status) ? body.status : "idea";
  const targetOn = body.targetOn ? normalizeDate(body.targetOn) : null;
  if (body.targetOn && !targetOn) return fail(c, "Invalid target date", 400);
  const id = crypto.randomUUID();
  const stamp = nowIso();
  await db.prepare(
    `INSERT INTO couple_goals
      (id, space_id, title, description, category, status, target_on, completed_at, created_by_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    spaceId,
    title,
    cleanText(body.description, 2000),
    category,
    status,
    targetOn,
    status === "done" ? stamp : null,
    auth.uid,
    stamp,
    stamp,
  ).run();
  const members = await membersOf(spaceId);
  const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
  if (targetOn) await ensureGoalReminder(spaceId, accepted, { id, target_on: targetOn, status });
  if (status === "done") for (const uid of accepted) await grantAchievementByKey(uid, "couple_first_goal", "couple_goal");
  await recordActivity(spaceId, auth.uid, "goal_added", "goal", id, `Goal: ${title}`);
  const partner = await partnerUid(spaceId, auth.uid);
  if (partner) {
    await notifyMember({
      uid: partner,
      actorUid: auth.uid,
      spaceId,
      title: "A shared goal was added",
      body: title,
      dedupeKey: `couple:goal:${id}`,
      kind: "couple_goal",
    });
  }
  const row = await db.prepare("SELECT * FROM couple_goals WHERE id = ?").bind(id).first<Record<string, unknown>>();
  return json(c, { goal: row ? serializeGoal(row) : null }, 201);
}

async function goalAccess(uid: string, goalId: string): Promise<{ spaceId: string; row: Record<string, unknown>; access: SpaceAccess } | null> {
  if (!ID_RE.test(goalId)) return null;
  const row = await getDB().prepare("SELECT * FROM couple_goals WHERE id = ?").bind(goalId).first<Record<string, unknown>>();
  if (!row) return null;
  const access = await spaceAccess(uid, String(row.space_id));
  if (!access) return null;
  return { spaceId: String(row.space_id), row, access };
}

async function handleGoal(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const found = await goalAccess(auth.uid, c.req.param("id") || "");
  if (!found) return fail(c, "Goal not found", 404);
  if (found.access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "goal-update", 80, 60_000))) return fail(c, "Too many updates. Slow down.", 429);
  const db = getDB();
  const id = String(found.row.id);

  if (c.req.method === "PATCH") {
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const updates: string[] = [];
    const params: unknown[] = [];
    let title = String(found.row.title);
    let nextStatus = String(found.row.status);
    if ("title" in body) {
      title = cleanText(body.title, 120);
      if (!title) return fail(c, "A title is required", 400);
      updates.push("title = ?");
      params.push(title);
    }
    if ("description" in body) {
      updates.push("description = ?");
      params.push(cleanText(body.description, 2000));
    }
    if ("category" in body) {
      if (!isOneOf(GOAL_CATEGORIES, body.category)) return fail(c, "Invalid goal category", 400);
      updates.push("category = ?");
      params.push(body.category);
    }
    if ("status" in body) {
      if (!isOneOf(GOAL_STATUSES, body.status)) return fail(c, "Invalid goal status", 400);
      nextStatus = body.status;
      updates.push("status = ?");
      params.push(nextStatus);
      updates.push("completed_at = ?");
      params.push(nextStatus === "done" ? (found.row.completed_at || nowIso()) : null);
    }
    if ("targetOn" in body) {
      if (body.targetOn === null || body.targetOn === "") {
        updates.push("target_on = NULL");
      } else {
        const targetOn = normalizeDate(body.targetOn);
        if (!targetOn) return fail(c, "Invalid target date", 400);
        updates.push("target_on = ?");
        params.push(targetOn);
      }
    }
    if (!updates.length) return fail(c, "Nothing to update", 400);
    const stamp = nowIso();
    updates.push("updated_at = ?");
    params.push(stamp);
    await db.prepare(`UPDATE couple_goals SET ${updates.join(", ")} WHERE id = ?`).bind(...params, id).run();
    const fresh = await db.prepare("SELECT * FROM couple_goals WHERE id = ?").bind(id).first<Record<string, unknown>>();
    await clearUnsentReminders(found.spaceId, "goal", id);
    if (fresh) {
      const members = await membersOf(found.spaceId);
      const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
      if (fresh.target_on) {
        await ensureGoalReminder(found.spaceId, accepted, {
          id,
          target_on: String(fresh.target_on),
          status: String(fresh.status),
        });
      }
      if (nextStatus === "done" && String(found.row.status) !== "done") {
        for (const uid of accepted) await grantAchievementByKey(uid, "couple_first_goal", "couple_goal");
      }
    }
    await recordActivity(found.spaceId, auth.uid, "goal_updated", "goal", id, `Goal updated: ${title}`);
    const partner = await partnerUid(found.spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId: found.spaceId,
        title: nextStatus === "done" ? "A shared goal was completed" : "A shared goal was updated",
        body: title,
        dedupeKey: `couple:goal-update:${id}:${stamp.slice(0, 16)}`,
        kind: "couple_goal",
      });
    }
    return json(c, { goal: fresh ? serializeGoal(fresh) : null });
  }
  if (c.req.method === "DELETE") {
    await db.prepare("DELETE FROM couple_reminders WHERE space_id = ? AND entity_type = 'goal' AND entity_id = ?").bind(found.spaceId, id).run();
    await db.prepare("DELETE FROM couple_goals WHERE id = ?").bind(id).run();
    await recordActivity(found.spaceId, auth.uid, "goal_deleted", "goal", id, "Goal removed");
    return json(c, { ok: true });
  }
  return fail(c, "Method not allowed", 405);
}

// ---------------------------------------------------------------------------
// Check-ins
// ---------------------------------------------------------------------------

async function handleCheckins(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const db = getDB();

  if (c.req.method === "GET") {
    const weeks = Math.min(52, Math.max(1, Math.trunc(Number(c.req.query("weeks")) || 12)));
    const rows = await db
      .prepare("SELECT * FROM couple_checkins WHERE space_id = ? ORDER BY week_key DESC LIMIT ?")
      .bind(spaceId, weeks * 2)
      .all<Record<string, unknown>>();
    const items = (rows.results || []).map(serializeCheckin);
    return json(c, {
      currentWeek: currentWeekKey(),
      checkins: items,
      mine: items.filter((item) => item.uid === auth.uid),
      partner: items.filter((item) => item.uid !== auth.uid),
    });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!(await rate(auth.uid, "checkin", 12, 60_000))) return fail(c, "Too many check-ins. Try again shortly.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  if (!isOneOf(CHECKIN_MOODS, body.mood)) return fail(c, "Choose how this week felt", 400);
  const score = Math.trunc(Number(body.connectionScore));
  if (!Number.isFinite(score) || score < 1 || score > 5) return fail(c, "Connection score must be 1 to 5", 400);
  const weekKey = currentWeekKey();
  const stamp = nowIso();
  const existing = await db
    .prepare("SELECT id FROM couple_checkins WHERE space_id = ? AND uid = ? AND week_key = ?")
    .bind(spaceId, auth.uid, weekKey)
    .first<{ id: string }>();
  if (existing) {
    await db.prepare("UPDATE couple_checkins SET mood = ?, connection_score = ?, note = ?, updated_at = ? WHERE id = ?")
      .bind(body.mood, score, cleanText(body.note, 2000), stamp, existing.id)
      .run();
  } else {
    await db.prepare(
      `INSERT INTO couple_checkins (id, space_id, uid, week_key, mood, connection_score, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), spaceId, auth.uid, weekKey, body.mood, score, cleanText(body.note, 2000), stamp, stamp).run();
    await recordActivity(spaceId, auth.uid, "checkin_completed", "checkin", weekKey, "Weekly check-in completed");
  }
  const weekRows = await db
    .prepare("SELECT * FROM couple_checkins WHERE space_id = ? AND week_key = ?")
    .bind(spaceId, weekKey)
    .all<Record<string, unknown>>();
  const members = await membersOf(spaceId);
  const accepted = members.filter((member) => member.consent === "accepted").map((member) => member.uid);
  const bothCheckedIn = accepted.length >= 2 && accepted.every((uid) => (weekRows.results || []).some((row) => String(row.uid) === uid));
  if (bothCheckedIn) {
    const completeWeeks = await db
      .prepare(
        `SELECT week_key, COUNT(DISTINCT uid) AS members FROM couple_checkins
         WHERE space_id = ? GROUP BY week_key HAVING COUNT(DISTINCT uid) >= 2`,
      )
      .bind(spaceId)
      .all<{ week_key: string }>();
    if ((completeWeeks.results || []).length >= 4) {
      for (const uid of accepted) await grantAchievementByKey(uid, "couple_checkin_four", "couple_checkin");
    }
    await recordActivity(spaceId, auth.uid, "checkin_pair_complete", "checkin", weekKey, "Both partners checked in");
    const partner = await partnerUid(spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId,
        title: "You both checked in this week",
        body: "See how your week compared and what to talk about next.",
        dedupeKey: `couple:checkin-pair:${spaceId}:${weekKey}`,
        kind: "couple_checkin",
      });
    }
  } else {
    const partner = await partnerUid(spaceId, auth.uid);
    if (partner) {
      await notifyMember({
        uid: partner,
        actorUid: auth.uid,
        spaceId,
        title: "Your partner checked in",
        body: "Add your own weekly check-in when you are ready.",
        dedupeKey: `couple:checkin:${spaceId}:${weekKey}:${auth.uid}`,
        kind: "couple_checkin",
      });
    }
  }
  const mine = await db
    .prepare("SELECT * FROM couple_checkins WHERE space_id = ? AND uid = ? AND week_key = ?")
    .bind(spaceId, auth.uid, weekKey)
    .first<Record<string, unknown>>();
  return json(c, {
    checkin: mine ? serializeCheckin(mine) : null,
    weekKey,
    bothCheckedIn,
  }, existing ? 200 : 201);
}

// ---------------------------------------------------------------------------
// Daily prompts
// ---------------------------------------------------------------------------

async function todayPrompt(spaceId: string, uid: string) {
  const db = getDB();
  const prompts = await db
    .prepare("SELECT id, key, text, category FROM couple_prompts WHERE is_active = 1 ORDER BY id")
    .all<{ id: string; key: string; text: string; category: string }>();
  const list = prompts.results || [];
  if (!list.length) return null;
  const day = todayIso();
  let hash = 0;
  for (const character of `${spaceId}:${day}`) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  const prompt = list[hash % list.length];
  const answers = await db
    .prepare("SELECT * FROM couple_prompt_answers WHERE space_id = ? AND prompt_id = ? AND answer_date = ?")
    .bind(spaceId, prompt.id, day)
    .all<Record<string, unknown>>();
  const mine = (answers.results || []).find((row) => String(row.uid) === uid);
  const partnerAnswer = (answers.results || []).find((row) => String(row.uid) !== uid);
  return {
    id: prompt.id,
    key: prompt.key,
    text: prompt.text,
    category: prompt.category,
    date: day,
    myAnswer: mine ? String(mine.answer) : null,
    partnerAnswered: Boolean(partnerAnswer),
    // Reveal the partner's answer only after answering yourself. That keeps the
    // prompt a conversation starter rather than a one-sided poll.
    partnerAnswer: mine && partnerAnswer ? String(partnerAnswer.answer) : null,
  };
}

async function handlePromptAnswer(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const promptId = c.req.param("promptId") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  if (access.space.status !== "active") return fail(c, "This couple space is read-only", 409);
  if (!ID_RE.test(promptId)) return fail(c, "Prompt not found", 404);
  if (!(await rate(auth.uid, "prompt-answer", 30, 60_000))) return fail(c, "Too many answers. Slow down.", 429);
  const db = getDB();
  const prompt = await db.prepare("SELECT id, key FROM couple_prompts WHERE id = ? AND is_active = 1").bind(promptId).first<{ id: string; key: string }>();
  if (!prompt) return fail(c, "Prompt not found", 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const answer = cleanText(body.answer, 2000);
  if (!answer) return fail(c, "Write an answer first", 400);
  const day = todayIso();
  const stamp = nowIso();
  const existing = await db
    .prepare("SELECT id FROM couple_prompt_answers WHERE space_id = ? AND prompt_id = ? AND uid = ? AND answer_date = ?")
    .bind(spaceId, prompt.id, auth.uid, day)
    .first<{ id: string }>();
  if (existing) {
    await db.prepare("UPDATE couple_prompt_answers SET answer = ?, updated_at = ? WHERE id = ?").bind(answer, stamp, existing.id).run();
  } else {
    await db.prepare(
      `INSERT INTO couple_prompt_answers (id, space_id, prompt_id, uid, answer, answer_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(crypto.randomUUID(), spaceId, prompt.id, auth.uid, answer, day, stamp, stamp).run();
    await recordActivity(spaceId, auth.uid, "prompt_answered", "prompt", prompt.id, `Answered today's prompt: ${prompt.key}`);
  }
  const partner = await partnerUid(spaceId, auth.uid);
  if (partner) {
    await notifyMember({
      uid: partner,
      actorUid: auth.uid,
      spaceId,
      title: "A new answer is waiting",
      body: "Your partner answered today's prompt. Answer it to reveal both.",
      dedupeKey: `couple:prompt:${spaceId}:${day}:${auth.uid}`,
      kind: "couple_prompt",
    });
  }
  return json(c, { prompt: await todayPrompt(spaceId, auth.uid) });
}

// ---------------------------------------------------------------------------
// Timeline, stats, calendar and admin
// ---------------------------------------------------------------------------

async function handleTimeline(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const spaceId = c.req.param("id") || "";
  const access = await spaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "Couple space not found", 404);
  const limit = parseLimit(c.req.query("limit"), 50, 100);
  const before = cleanText(c.req.query("before"), 40);
  const db = getDB();
  const rows = before && !Number.isNaN(Date.parse(before))
    ? await db.prepare("SELECT * FROM couple_activity WHERE space_id = ? AND created_at < ? ORDER BY created_at DESC LIMIT ?").bind(spaceId, new Date(before).toISOString(), limit + 1).all<Record<string, unknown>>()
    : await db.prepare("SELECT * FROM couple_activity WHERE space_id = ? ORDER BY created_at DESC LIMIT ?").bind(spaceId, limit + 1).all<Record<string, unknown>>();
  const items = rows.results || [];
  const page = items.slice(0, limit);
  const actors = await profileSummaries(page.map((row) => String(row.actor_uid || "")).filter(Boolean));
  return json(c, {
    items: page.map((row) => {
      const actorUid = row.actor_uid ? String(row.actor_uid) : null;
      return {
        ...serializeActivity(row),
        actor: actorUid
          ? { uid: actorUid, name: actors.get(actorUid)?.name || "Meetzo member", photo: actors.get(actorUid)?.photo || null }
          : null,
      };
    }),
    nextCursor: items.length > limit ? String(page[page.length - 1]?.created_at || "") : null,
  });
}

async function handleStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const access = await spaceAccess(auth.uid, c.req.param("id") || "");
  if (!access) return fail(c, "Couple space not found", 404);
  return json(c, { stats: await computeStats(access.space) });
}

async function handleCalendarToken(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const row = await db
      .prepare("SELECT created_at, last_used_at, revoked_at FROM couple_calendar_tokens WHERE uid = ?")
      .bind(auth.uid)
      .first<{ created_at: string; last_used_at: string | null; revoked_at: string | null }>();
    return json(c, {
      enabled: Boolean(row && !row.revoked_at),
      createdAt: row?.created_at || null,
      lastUsedAt: row?.last_used_at || null,
    });
  }
  if (c.req.method === "DELETE") {
    await db.prepare("UPDATE couple_calendar_tokens SET revoked_at = ? WHERE uid = ? AND revoked_at IS NULL").bind(nowIso(), auth.uid).run();
    return json(c, { ok: true, enabled: false });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (!(await rate(auth.uid, "calendar-token", 10, 3_600_000))) return fail(c, "Too many rotations. Try again later.", 429);
  const token = crypto.randomBytes(32).toString("base64url");
  const stamp = nowIso();
  await db
    .prepare(
      `INSERT INTO couple_calendar_tokens (uid, token_hash, created_at, last_used_at, revoked_at)
       VALUES (?, ?, ?, NULL, NULL)
       ON CONFLICT(uid) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at,
         last_used_at = NULL, revoked_at = NULL`,
    )
    .bind(auth.uid, sha256(token), stamp)
    .run();
  const origin = new URL(c.req.url).origin;
  return json(c, {
    token,
    feedUrl: `${origin}/api/couple/calendar/${token}`,
    createdAt: stamp,
  }, 201);
}

function icsEscape(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;").slice(0, 1000);
}
function icsDate(value: string): string {
  return value.replace(/-/g, "");
}
function icsFold(line: string): string {
  if (line.length <= 73) return line;
  const parts: string[] = [];
  let rest = line;
  while (rest.length > 73) {
    parts.push(rest.slice(0, 73));
    rest = rest.slice(73);
  }
  parts.push(rest);
  return parts.join("\r\n ");
}

async function handleCalendarFeed(c: Ctx): Promise<Response> {
  const token = c.req.param("token") || "";
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const db = getDB();
  const record = await db
    .prepare("SELECT uid FROM couple_calendar_tokens WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(sha256(token))
    .first<{ uid: string }>();
  if (!record) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!(await rate(record.uid, "calendar-feed", 120, 60_000))) {
    return new Response("Calendar refresh limit reached. Retry shortly.", {
      status: 429,
      headers: { "Cache-Control": "no-store", "Retry-After": "60", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  await db
    .prepare("UPDATE couple_calendar_tokens SET last_used_at = ? WHERE uid = ? AND (last_used_at IS NULL OR julianday(last_used_at) < julianday('now','-1 day'))")
    .bind(nowIso(), record.uid)
    .run();

  const spaces = await db
    .prepare(
      `SELECT s.* FROM couple_spaces s
       JOIN couple_members m ON m.space_id = s.id AND m.uid = ? AND m.consent = 'accepted'
       WHERE s.status = 'active'`,
    )
    .bind(record.uid)
    .all<SpaceRow>();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Meetzo//Couple Space//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Meetzo Couple Space",
    "X-WR-CALDESC:Shared milestones, goals and weekly check-ins.",
  ];
  const stamp = nowIso().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const addEvent = (uid: string, date: string, summary: string, description: string, recurrence?: string) => {
    const next = addDays(date, 1);
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${uid}@meetzo.online`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${icsDate(date)}`);
    lines.push(`DTEND;VALUE=DATE:${icsDate(next)}`);
    lines.push(icsFold(`SUMMARY:${icsEscape(summary)}`));
    if (description) lines.push(icsFold(`DESCRIPTION:${icsEscape(description)}`));
    if (recurrence) lines.push(`RRULE:${recurrence}`);
    lines.push("END:VEVENT");
  };

  for (const space of spaces.results || []) {
    const label = space.title || "Couple space";
    if (space.anniversary_on) {
      addEvent(`couple-anniversary-${space.id}`, nextOccurrence(space.anniversary_on, "yearly"), `${label}: anniversary`, "Celebrate another year together.", "FREQ=YEARLY");
    }
    const milestones = await db
      .prepare("SELECT * FROM couple_milestones WHERE space_id = ? AND (recurrence <> 'none' OR happened_on >= ?) ORDER BY happened_on")
      .bind(space.id, todayIso())
      .all<Record<string, unknown>>();
    for (const milestone of milestones.results || []) {
      const recurrence = String(milestone.recurrence);
      const date = recurrence === "none" ? String(milestone.happened_on) : nextOccurrence(String(milestone.happened_on), recurrence);
      const rule = recurrence === "yearly" ? "FREQ=YEARLY" : recurrence === "monthly" ? "FREQ=MONTHLY" : undefined;
      addEvent(`couple-milestone-${milestone.id}`, date, `${label}: ${String(milestone.title)}`, String(milestone.description || ""), rule);
    }
    const goals = await db
      .prepare("SELECT * FROM couple_goals WHERE space_id = ? AND target_on IS NOT NULL AND status NOT IN ('done','dropped') ORDER BY target_on")
      .bind(space.id)
      .all<Record<string, unknown>>();
    for (const goal of goals.results || []) {
      addEvent(`couple-goal-${goal.id}`, String(goal.target_on), `${label}: ${String(goal.title)}`, "Shared goal target date.");
    }
    const sunday = nextSundayUtc();
    addEvent(
      `couple-checkin-${space.id}`,
      todayIso(sunday),
      `${label}: weekly check-in`,
      "Take five minutes to check in with each other.",
      "FREQ=WEEKLY;BYDAY=SU",
    );
  }
  lines.push("END:VCALENDAR");
  return new Response(`${lines.join("\r\n")}\r\n`, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Disposition": 'inline; filename="meetzo-couple.ics"',
    },
  });
}

async function handleAdminSpaces(c: Ctx): Promise<Response> {
  const admin = await requireAdminAccess(c);
  if (!admin) return fail(c, "Forbidden", 403);
  const db = getDB();
  const status = cleanText(c.req.query("status"), 20);
  const q = cleanText(c.req.query("q"), 80);
  const limit = parseLimit(c.req.query("limit"), 50, 200);
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (status && ["pending", "active", "paused", "ended"].includes(status)) {
    clauses.push("s.status = ?");
    params.push(status);
  }
  if (q) {
    clauses.push("(s.title LIKE ? OR s.id LIKE ? OR EXISTS (SELECT 1 FROM couple_members cm WHERE cm.space_id = s.id AND cm.uid LIKE ?))");
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = await db
    .prepare(
      `SELECT s.*,
        (SELECT COUNT(*) FROM couple_members cm WHERE cm.space_id = s.id) AS member_count,
        (SELECT GROUP_CONCAT(cm.uid, ',') FROM couple_members cm WHERE cm.space_id = s.id) AS member_uids,
        (SELECT COUNT(*) FROM couple_memories mem WHERE mem.space_id = s.id) AS memory_count,
        (SELECT COUNT(*) FROM couple_goals g WHERE g.space_id = s.id) AS goal_count
       FROM couple_spaces s ${where}
       ORDER BY CASE s.status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, s.updated_at DESC
       LIMIT ?`,
    )
    .bind(...params, limit)
    .all<Record<string, unknown>>();
  return json(c, {
    spaces: (rows.results || []).map((row) => ({
      id: String(row.id),
      matchId: String(row.match_id),
      status: String(row.status),
      title: String(row.title || ""),
      requestedBy: String(row.requested_by),
      activatedAt: row.activated_at ? String(row.activated_at) : null,
      endedAt: row.ended_at ? String(row.ended_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      memberCount: Number(row.member_count || 0),
      memberUids: String(row.member_uids || "").split(",").filter(Boolean),
      memoryCount: Number(row.memory_count || 0),
      goalCount: Number(row.goal_count || 0),
    })),
  });
}

async function handleAdminEndSpace(c: Ctx): Promise<Response> {
  const admin = await requireAdminAccess(c);
  if (!admin) return fail(c, "Forbidden", 403);
  const spaceId = c.req.param("id") || "";
  if (!ID_RE.test(spaceId)) return fail(c, "Couple space not found", 404);
  const db = getDB();
  const space = await db.prepare("SELECT id, status, title FROM couple_spaces WHERE id = ?").bind(spaceId).first<{ id: string; status: string; title: string }>();
  if (!space) return fail(c, "Couple space not found", 404);
  if (space.status === "ended") return json(c, { ok: true, status: "ended" });
  const stamp = nowIso();
  await db.prepare("UPDATE couple_spaces SET status = 'ended', ended_at = ?, ended_by = ?, updated_at = ? WHERE id = ?").bind(stamp, admin.uid, stamp, spaceId).run();
  await db.prepare("DELETE FROM couple_reminders WHERE space_id = ? AND sent_at IS NULL").bind(spaceId).run();
  await recordActivity(spaceId, admin.uid, "space_ended_by_admin", "space", spaceId, "Couple space ended by moderation");
  const members = await membersOf(spaceId);
  for (const member of members) {
    await notifyMember({
      uid: member.uid,
      actorUid: admin.uid,
      spaceId,
      title: "Your couple space was closed",
      body: "A moderator closed this space. Your history remains available to read.",
      dedupeKey: `couple:admin-ended:${spaceId}`,
      kind: "couple_ended",
      priority: 4,
    });
  }
  return json(c, { ok: true, status: "ended" });
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export function registerCoupleSpaceRoutes(app: any): void {
  app.get("/api/couple/ranking", handleCoupleRanking);
  app.post("/api/couple/ranking", handleCoupleRankingConsent);
  app.get("/api/couple/spaces", handleSpaces);
  app.post("/api/couple/spaces", handleSpaces);
  app.get("/api/couple/eligible-matches", handleEligibleMatches);
  app.get("/api/couple/spaces/:id", handleSpace);
  app.patch("/api/couple/spaces/:id", handleSpace);
  app.delete("/api/couple/spaces/:id", handleSpace);
  app.post("/api/couple/spaces/:id/consent", handleConsent);
  app.post("/api/couple/spaces/:id/pause", (c: Ctx) => handlePause(c, "pause"));
  app.post("/api/couple/spaces/:id/resume", (c: Ctx) => handlePause(c, "resume"));

  app.get("/api/couple/spaces/:id/milestones", handleMilestones);
  app.post("/api/couple/spaces/:id/milestones", handleMilestones);
  app.patch("/api/couple/milestones/:id", handleMilestone);
  app.delete("/api/couple/milestones/:id", handleMilestone);

  app.get("/api/couple/spaces/:id/memories", handleMemories);
  app.post("/api/couple/spaces/:id/memories", bodyLimit({
    maxSize: MEMORY_PHOTO_LIMIT + 50_000, onError: (c) => c.json({ error: "Memory upload is too large" }, 413),
  }), handleMemories);
  app.get("/api/couple/memories/:id/photo", handleMemoryPhoto);
  app.patch("/api/couple/memories/:id", handleMemory);
  app.delete("/api/couple/memories/:id", handleMemory);

  app.get("/api/couple/spaces/:id/goals", handleGoals);
  app.post("/api/couple/spaces/:id/goals", handleGoals);
  app.patch("/api/couple/goals/:id", handleGoal);
  app.delete("/api/couple/goals/:id", handleGoal);

  app.get("/api/couple/spaces/:id/checkins", handleCheckins);
  app.post("/api/couple/spaces/:id/checkins", handleCheckins);
  app.get("/api/couple/spaces/:id/prompts/today", (c: Ctx) => {
    const auth = user(c);
    if (!auth) return fail(c, "Unauthorized", 401);
    return spaceAccess(auth.uid, c.req.param("id") || "").then((access) => {
      if (!access) return fail(c, "Couple space not found", 404);
      return todayPrompt(access.space.id, auth.uid).then((prompt) => json(c, { prompt }));
    });
  });
  app.post("/api/couple/spaces/:id/prompts/:promptId/answer", handlePromptAnswer);
  app.get("/api/couple/spaces/:id/timeline", handleTimeline);
  app.get("/api/couple/spaces/:id/stats", handleStats);

  app.get("/api/couple/calendar-token", handleCalendarToken);
  app.post("/api/couple/calendar-token", handleCalendarToken);
  app.delete("/api/couple/calendar-token", handleCalendarToken);
  app.get("/api/couple/calendar/:token", handleCalendarFeed);

  app.get("/api/admin/couple/spaces", handleAdminSpaces);
  app.post("/api/admin/couple/spaces/:id/end", handleAdminEndSpace);
}
