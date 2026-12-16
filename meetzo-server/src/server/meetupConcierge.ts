// Meetup Concierge.
//
// Matching ends with a conversation; this module handles the part that comes
// next: agreeing on a place and time. It owns the venue directory, weekly
// availability, counter-proposals, reminders, post-date feedback and a signed
// calendar feed.
//
// Safety is deliberately not duplicated here. `date_safety_plans` remains the
// source of truth for check-ins and trusted-contact escalation; a confirmed
// proposal can create one and stores its id, so the two flows meet instead of
// competing.

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, type AppVariables } from "./env.js";
import { createNotification } from "./notifications.js";
import { requireAdminAccess } from "./adminAccess.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const ACTIVITIES = ["coffee", "meal", "drinks", "walk", "museum", "movie", "activity", "other"] as const;
type Activity = (typeof ACTIVITIES)[number];
const VENUE_CATEGORIES = [
  "cafe",
  "restaurant",
  "bar",
  "park",
  "museum",
  "gallery",
  "cinema",
  "bookstore",
  "market",
  "walk",
  "activity",
  "other",
] as const;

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
const rate = async (uid: string, key: string, limit = 30, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `meetup:${key}:${uid}`, limit, windowMs, true)).allowed;

function isActivity(value: unknown): value is Activity {
  return typeof value === "string" && (ACTIVITIES as readonly string[]).includes(value);
}
function isCategory(value: unknown): boolean {
  return typeof value === "string" && (VENUE_CATEGORIES as readonly string[]).includes(value);
}
function safeHttpsUrl(raw: unknown, max = 1000): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString().slice(0, max) : "";
  } catch {
    return "";
  }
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

// ---------------------------------------------------------------------------
// Shared access checks
// ---------------------------------------------------------------------------

async function matchContext(uid: string, matchId: string): Promise<{ partner: string; users: string[] } | null> {
  if (!ID_RE.test(matchId)) return null;
  const db = getDB();
  const match = await db.prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
  const users = safeJson<string[]>(match?.users, []).filter((value) => typeof value === "string");
  if (users.length < 2 || !users.includes(uid)) return null;
  const partner = users.find((value) => value !== uid);
  if (!partner) return null;
  const blocked = await db
    .prepare(
      "SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1",
    )
    .bind(uid, partner, partner, uid)
    .first();
  if (blocked) return null;
  return { partner, users };
}

type ProposalRecord = {
  id: string;
  match_id: string;
  proposer_uid: string;
  recipient_uid: string;
  venue_id: string | null;
  venue_label: string;
  venue_address: string;
  venue_url: string | null;
  venue_latitude: number | null;
  venue_longitude: number | null;
  scheduled_at: string;
  duration_minutes: number;
  activity: string;
  note: string;
  status: string;
  decline_reason: string | null;
  safety_plan_id: string | null;
  version: number;
  responded_at: string | null;
  completed_at: string | null;
  cancelled_by: string | null;
  created_at: string;
  updated_at: string;
};

/** Commit one state transition and its audit row as a single compare-and-swap. */
async function commitProposalTransition(
  proposal: ProposalRecord,
  actorUid: string,
  action: string,
  toStatus: string,
  setSql: string,
  setParams: unknown[],
  revision: { scheduledAt?: string; venueId?: string | null; venueLabel?: string; note?: string } = {},
): Promise<boolean> {
  const stamp = nowIso();
  const db = getDB();
  try {
    const results = await db.batch([
      db.prepare(`UPDATE meetup_proposals SET ${setSql},version=version+1 WHERE id=? AND version=? AND status=?`)
        .bind(...setParams, proposal.id, proposal.version, proposal.status),
      db.prepare(
        `INSERT INTO meetup_proposal_revisions
          (id,proposal_id,actor_uid,action,from_status,to_status,scheduled_at,venue_id,venue_label,note,created_at)
         SELECT ?,?,?,?,?,?,?,?,?,?,?
         WHERE EXISTS (SELECT 1 FROM meetup_proposals WHERE id=? AND version=? AND last_actor_uid=?)`,
      ).bind(
        crypto.randomUUID(), proposal.id, actorUid, action, proposal.status, toStatus,
        revision.scheduledAt ?? proposal.scheduled_at,
        revision.venueId === undefined ? proposal.venue_id : revision.venueId,
        revision.venueLabel ?? proposal.venue_label,
        revision.note ?? "",
        stamp,
        proposal.id,
        proposal.version + 1,
        actorUid,
      ),
    ]);
    return Number(results[0]?.meta?.changes ?? 0) === 1 && Number(results[1]?.meta?.changes ?? 0) === 1;
  } catch (error) {
    if (error instanceof Error && error.message.includes("UNIQUE constraint failed: meetup_proposals.match_id")) return false;
    throw error;
  }
}

async function proposalFor(uid: string, id: string): Promise<ProposalRecord | null> {
  if (!ID_RE.test(id)) return null;
  const row = await getDB().prepare("SELECT * FROM meetup_proposals WHERE id=?").bind(id).first<ProposalRecord>();
  if (!row || (row.proposer_uid !== uid && row.recipient_uid !== uid)) return null;
  return row;
}

function proposalView(row: ProposalRecord, uid: string) {
  return {
    id: row.id,
    matchId: row.match_id,
    proposerUid: row.proposer_uid,
    recipientUid: row.recipient_uid,
    counterpartUid: row.proposer_uid === uid ? row.recipient_uid : row.proposer_uid,
    role: row.proposer_uid === uid ? "proposer" : "recipient",
    venue: {
      id: row.venue_id,
      label: row.venue_label,
      address: row.venue_address,
      url: row.venue_url,
      latitude: row.venue_latitude,
      longitude: row.venue_longitude,
    },
    scheduledAt: row.scheduled_at,
    durationMinutes: Number(row.duration_minutes || 90),
    activity: row.activity,
    note: row.note,
    status: row.status,
    declineReason: row.decline_reason,
    safetyPlanId: row.safety_plan_id,
    version: Number(row.version || 1),
    respondedAt: row.responded_at,
    completedAt: row.completed_at,
    cancelledBy: row.cancelled_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function profileSummaries(uids: string[]): Promise<Map<string, { name: string; photo: string | null }>> {
  const unique = [...new Set(uids.filter(Boolean))];
  const map = new Map<string, { name: string; photo: string | null }>();
  if (!unique.length) return map;
  const placeholders = unique.map(() => "?").join(",");
  const rows = await getDB()
    .prepare(`SELECT uid,full_name,photos FROM profiles WHERE uid IN (${placeholders})`)
    .bind(...unique)
    .all<{ uid: string; full_name: string | null; photos: string | null }>();
  for (const row of rows.results || []) {
    const photos = safeJson<string[]>(row.photos, []);
    map.set(row.uid, { name: row.full_name || "Meetzo member", photo: photos[0] || null });
  }
  return map;
}

async function notifyCounterpart(
  uid: string,
  input: {
    title: string;
    body: string;
    url: string;
    dedupeKey: string;
    actorUid: string;
    proposalId: string;
    priority?: number;
  },
): Promise<void> {
  await createNotification({
    uid,
    category: "meetup",
    kind: "meetup_update",
    title: input.title,
    body: input.body,
    url: input.url,
    actorUid: input.actorUid,
    entityType: "meetup_proposal",
    entityId: input.proposalId,
    dedupeKey: input.dedupeKey,
    priority: input.priority ?? 3,
    metadata: { proposalId: input.proposalId },
  }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Venues
// ---------------------------------------------------------------------------

function venueView(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name || ""),
    description: String(row.description || ""),
    category: String(row.category || "cafe"),
    address: String(row.address || ""),
    city: String(row.city || ""),
    country: String(row.country || ""),
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    priceLevel: Number(row.price_level || 2),
    rating: Number(row.rating || 0),
    ratingCount: Number(row.rating_count || 0),
    photoUrl: row.photo_url ? String(row.photo_url) : null,
    website: row.website ? String(row.website) : null,
    tags: safeJson<string[]>(row.tags_json, []),
    verified: Number(row.verified || 0) === 1,
    source: String(row.source || "member"),
    status: String(row.status || "pending"),
    createdAt: String(row.created_at),
  };
}

async function handleVenues(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "POST") {
    if (!(await rate(auth.uid, "venue-suggest", 5, 86_400_000))) {
      return fail(c, "You can suggest five places per day.", 429);
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanText(body.name, 120);
    const city = cleanText(body.city, 120);
    const category = isCategory(body.category) ? String(body.category) : "cafe";
    if (name.length < 2) return fail(c, "A venue name needs at least 2 characters.");
    if (!city) return fail(c, "Add the city so other members can find it.");
    const address = cleanText(body.address, 300);
    const description = cleanText(body.description, 1000);
    const website = safeHttpsUrl(body.website);
    const photoUrl = safeHttpsUrl(body.photoUrl);
    const priceLevel = Math.max(1, Math.min(4, Math.trunc(Number(body.priceLevel) || 2)));
    const tags = Array.isArray(body.tags)
      ? body.tags.map((tag) => cleanText(tag, 32)).filter(Boolean).slice(0, 12)
      : [];
    const hasLatitude = body.latitude !== undefined && body.latitude !== null && body.latitude !== "";
    const hasLongitude = body.longitude !== undefined && body.longitude !== null && body.longitude !== "";
    const latitude = hasLatitude && Number.isFinite(Number(body.latitude)) ? Number(body.latitude) : null;
    const longitude = hasLongitude && Number.isFinite(Number(body.longitude)) ? Number(body.longitude) : null;
    if (hasLatitude !== hasLongitude || (hasLatitude && hasLongitude && (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180))) {
      return fail(c, "Location coordinates must include a valid latitude and longitude.");
    }
    const stamp = nowIso();
    const id = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO meetup_venues
          (id,name,description,category,address,city,country,latitude,longitude,price_level,rating,rating_count,photo_url,website,tags_json,status,source,verified,created_by_uid,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,0,0,?,?,?,'pending','member',0,?,?,?)`,
      )
      .bind(
        id,
        name,
        description,
        category,
        address,
        city,
        cleanText(body.country, 80),
        latitude,
        longitude,
        priceLevel,
        photoUrl || null,
        website || null,
        JSON.stringify(tags),
        auth.uid,
        stamp,
        stamp,
      )
      .run();
    return json(c, { id, status: "pending", message: "Thanks — this place is queued for review." }, 201);
  }

  const url = new URL(c.req.url);
  const q = cleanText(url.searchParams.get("q"), 80);
  const city = cleanText(url.searchParams.get("city"), 80);
  const category = url.searchParams.get("category") || "";
  const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 20));
  const where = ["status='published'"];
  const params: unknown[] = [];
  if (q) {
    where.push("(LOWER(name) LIKE ? OR LOWER(description) LIKE ? OR LOWER(city) LIKE ?)");
    const like = `%${q.toLowerCase()}%`;
    params.push(like, like, like);
  }
  if (city) {
    where.push("LOWER(city)=?");
    params.push(city.toLowerCase());
  }
  if (isCategory(category)) {
    where.push("category=?");
    params.push(category);
  }
  params.push(limit);
  const rows = await db
    .prepare(`SELECT * FROM meetup_venues WHERE ${where.join(" AND ")} ORDER BY verified DESC,rating DESC,rating_count DESC,name ASC LIMIT ?`)
    .bind(...params)
    .all<Record<string, unknown>>();
  return json(c, { items: (rows.results || []).map(venueView) });
}

async function handleVenueDetail(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Venue not found.", 404);
  const row = await getDB().prepare("SELECT * FROM meetup_venues WHERE id=?").bind(id).first<Record<string, unknown>>();
  if (!row) return fail(c, "Venue not found.", 404);
  const access = await requireAdminAccess(c);
  if (row.status !== "published" && row.created_by_uid !== auth.uid && !access) return fail(c, "Venue not found.", 404);
  const favorite = await getDB()
    .prepare("SELECT 1 FROM meetup_venue_favorites WHERE uid=? AND venue_id=?")
    .bind(auth.uid, id)
    .first();
  return json(c, { ...venueView(row), favorite: Boolean(favorite) });
}

async function handleVenueFavorite(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Venue not found.", 404);
  const db = getDB();
  const venue = await db.prepare("SELECT status FROM meetup_venues WHERE id=?").bind(id).first<{ status: string }>();
  if (!venue || venue.status !== "published") return fail(c, "Venue not found.", 404);
  if (c.req.method === "DELETE") {
    await db.prepare("DELETE FROM meetup_venue_favorites WHERE uid=? AND venue_id=?").bind(auth.uid, id).run();
    return json(c, { ok: true, favorite: false });
  }
  await db
    .prepare("INSERT OR IGNORE INTO meetup_venue_favorites(uid,venue_id,created_at) VALUES(?,?,?)")
    .bind(auth.uid, id, nowIso())
    .run();
  return json(c, { ok: true, favorite: true });
}

async function handleFavoriteVenues(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const rows = await getDB()
    .prepare(
      `SELECT v.* FROM meetup_venue_favorites f JOIN meetup_venues v ON v.id=f.venue_id
       WHERE f.uid=? AND v.status='published' ORDER BY f.created_at DESC LIMIT 100`,
    )
    .bind(auth.uid)
    .all<Record<string, unknown>>();
  return json(c, { items: (rows.results || []).map(venueView) });
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

function localParts(timestamp: number, timeZone: string): { year: number; month: number; day: number; weekday: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(new Date(timestamp));
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    year: Number(get("year")),
    month: Number(get("month")),
    day: Number(get("day")),
    weekday: Math.max(0, weekdayNames.indexOf(get("weekday"))),
  };
}

function tzOffsetMs(timestamp: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(timestamp));
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUtc - timestamp;
}

function utcFromZoned(year: number, month: number, day: number, minuteOfDay: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
  let timestamp = guess - tzOffsetMs(guess, timeZone);
  const corrected = guess - tzOffsetMs(timestamp, timeZone);
  if (corrected !== timestamp) timestamp = corrected;
  return timestamp;
}

type AvailabilityWindow = { weekday: number; start_minute: number; end_minute: number; timezone: string };

function expandWindows(windows: AvailabilityWindow[], now: number, days = 21): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (let offset = 0; offset < days; offset++) {
    const probe = now + offset * 86_400_000;
    for (const window of windows) {
      const local = localParts(probe, window.timezone);
      if (local.weekday !== window.weekday) continue;
      const start = utcFromZoned(local.year, local.month, local.day, window.start_minute, window.timezone);
      const end = utcFromZoned(local.year, local.month, local.day, window.end_minute, window.timezone);
      if (end > now && end > start) out.push({ start: Math.max(start, now), end });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

async function overlapSlots(uidA: string, uidB: string, now = Date.now()): Promise<Array<{ start: string; end: string; minutes: number }>> {
  const rows = await getDB()
    .prepare("SELECT uid,weekday,start_minute,end_minute,timezone FROM meetup_availability WHERE uid IN (?,?)")
    .bind(uidA, uidB)
    .all<{ uid: string; weekday: number; start_minute: number; end_minute: number; timezone: string }>();
  const windowsA = (rows.results || []).filter((row) => row.uid === uidA);
  const windowsB = (rows.results || []).filter((row) => row.uid === uidB);
  if (!windowsA.length || !windowsB.length) return [];
  const slotsA = expandWindows(windowsA, now);
  const slotsB = expandWindows(windowsB, now);
  const overlaps: Array<{ start: number; end: number }> = [];
  for (const a of slotsA) {
    for (const b of slotsB) {
      const start = Math.max(a.start, b.start);
      const end = Math.min(a.end, b.end);
      if (end - start >= 45 * 60_000) overlaps.push({ start, end });
    }
  }
  overlaps.sort((a, b) => a.start - b.start);
  const deduped: Array<{ start: number; end: number }> = [];
  for (const slot of overlaps) {
    const previous = deduped[deduped.length - 1];
    if (previous && slot.start <= previous.start + 30 * 60_000) {
      previous.end = Math.max(previous.end, slot.end);
    } else {
      deduped.push({ ...slot });
    }
  }
  return deduped.slice(0, 12).map((slot) => ({
    start: new Date(slot.start).toISOString(),
    end: new Date(slot.end).toISOString(),
    minutes: Math.round((slot.end - slot.start) / 60_000),
  }));
}

async function handleAvailability(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const rows = await db
      .prepare("SELECT weekday,start_minute,end_minute,timezone FROM meetup_availability WHERE uid=? ORDER BY weekday,start_minute")
      .bind(auth.uid)
      .all<{ weekday: number; start_minute: number; end_minute: number; timezone: string }>();
    return json(c, {
      windows: (rows.results || []).map((row) => ({
        weekday: Number(row.weekday),
        startMinute: Number(row.start_minute),
        endMinute: Number(row.end_minute),
        timezone: row.timezone,
      })),
    });
  }
  if (!(await rate(auth.uid, "availability", 30))) return fail(c, "Too many changes. Try again shortly.", 429);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const rawWindows = Array.isArray(body.windows) ? body.windows : [];
  if (rawWindows.length > 21) return fail(c, "Add at most 21 weekly windows.");
  const defaultTimezone = validTimezone(body.timezone);
  const windows: Array<{ weekday: number; startMinute: number; endMinute: number; timezone: string }> = [];
  for (const raw of rawWindows) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    const weekday = Math.trunc(Number(entry.weekday));
    const startMinute = Math.trunc(Number(entry.startMinute));
    const endMinute = Math.trunc(Number(entry.endMinute));
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return fail(c, "Weekdays must be 0 (Sunday) to 6 (Saturday).");
    if (!Number.isInteger(startMinute) || !Number.isInteger(endMinute) || startMinute < 0 || endMinute > 1440 || startMinute >= endMinute) {
      return fail(c, "Each window needs a start before its end, within the day.");
    }
    windows.push({
      weekday,
      startMinute,
      endMinute,
      timezone: entry.timezone ? validTimezone(entry.timezone) : defaultTimezone,
    });
  }
  // Overlapping windows on the same local day make the overlap display lie, so
  // reject them at the source instead of merging silently.
  const sorted = [...windows].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].weekday === sorted[i - 1].weekday && sorted[i].startMinute < sorted[i - 1].endMinute) {
      return fail(c, "Two windows overlap. Merge them into one.");
    }
  }
  const stamp = nowIso();
  const statements = [db.prepare("DELETE FROM meetup_availability WHERE uid=?").bind(auth.uid)];
  for (const window of windows) {
    statements.push(
      db
        .prepare(
          "INSERT INTO meetup_availability(id,uid,weekday,start_minute,end_minute,timezone,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
        )
        .bind(crypto.randomUUID(), auth.uid, window.weekday, window.startMinute, window.endMinute, window.timezone, stamp, stamp),
    );
  }
  await db.batch(statements);
  return json(c, { ok: true, windows });
}

async function handleOverlap(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const other = c.req.param("uid");
  if (!ID_RE.test(other) || other === auth.uid) return fail(c, "Member not found.", 404);
  const match = await getDB()
    .prepare(
      `SELECT 1 FROM matches m
       JOIN match_participants owner ON owner.match_id=m.id AND owner.uid=?
       JOIN match_participants other ON other.match_id=m.id AND other.uid=?
       LIMIT 1`,
    )
    .bind(auth.uid, other)
    .first();
  if (!match) return fail(c, "Availability is only shared with your matches.", 403);
  const slots = await overlapSlots(auth.uid, other);
  return json(c, { uid: other, slots });
}

async function handleIdeas(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const matchId = cleanText(new URL(c.req.url).searchParams.get("matchId"), 128);
  const match = await matchContext(auth.uid, matchId);
  if (!match) return fail(c, "An active match is required.", 403);
  const db = getDB();
  const [slots, me, partner] = await Promise.all([
    overlapSlots(auth.uid, match.partner),
    db.prepare("SELECT city FROM profiles WHERE uid=?").bind(auth.uid).first<{ city: string | null }>(),
    db.prepare("SELECT uid,full_name,city,photos FROM profiles WHERE uid=?").bind(match.partner).first<{
      uid: string;
      full_name: string | null;
      city: string | null;
      photos: string | null;
    }>(),
  ]);
  const city = (me?.city || partner?.city || "").trim();
  const venueRows = await db
    .prepare(
      `SELECT * FROM meetup_venues WHERE status='published'
       ${city ? "AND LOWER(city)=LOWER(?)" : ""}
       ORDER BY verified DESC,rating DESC,rating_count DESC LIMIT 8`,
    )
    .bind(...(city ? [city] : []))
    .all<Record<string, unknown>>();
  const photos = safeJson<string[]>(partner?.photos, []);
  return json(c, {
    matchId,
    partner: { uid: match.partner, name: partner?.full_name || "Meetzo member", photo: photos[0] || null, city: partner?.city || "" },
    city,
    slots,
    venues: (venueRows.results || []).map(venueView),
    hasAvailability: slots.length > 0,
  });
}

// ---------------------------------------------------------------------------
// Proposals
// ---------------------------------------------------------------------------

type ProposalDraft = {
  scheduledAt: string;
  durationMinutes: number;
  activity: Activity;
  note: string;
  venueId: string | null;
  venueLabel: string;
  venueAddress: string;
  venueUrl: string | null;
  latitude: number | null;
  longitude: number | null;
};

async function readProposalDraft(body: Record<string, unknown>): Promise<ProposalDraft | string> {
  const scheduledMs = Date.parse(String(body.scheduledAt || ""));
  if (!Number.isFinite(scheduledMs)) return "Choose a valid date and time.";
  if (scheduledMs < Date.now() + 30 * 60_000) return "Pick a time at least 30 minutes from now.";
  if (scheduledMs > Date.now() + 180 * 86_400_000) return "Pick a date within the next six months.";
  const durationMinutes = Math.trunc(Number(body.durationMinutes) || 90);
  if (durationMinutes < 15 || durationMinutes > 720) return "A meetup must last between 15 minutes and 12 hours.";
  const activity: Activity = isActivity(body.activity) ? body.activity : "coffee";
  const note = cleanText(body.note, 500);
  const venueId = cleanText(body.venueId, 128) || null;
  let venueLabel = cleanText(body.venueLabel, 200);
  let venueAddress = cleanText(body.venueAddress, 300);
  let venueUrl: string | null = safeHttpsUrl(body.venueUrl) || null;
  let latitude: number | null = null;
  let longitude: number | null = null;
  if (venueId) {
    if (!ID_RE.test(venueId)) return "Venue not found.";
    const venue = await getDB().prepare("SELECT * FROM meetup_venues WHERE id=? AND status='published'").bind(venueId)
      .first<Record<string, unknown>>();
    if (!venue) return "That venue is not available.";
    venueLabel = String(venue.name || "");
    venueAddress = [venue.address, venue.city].filter(Boolean).join(", ");
    venueUrl = venue.website ? String(venue.website) : null;
    latitude = venue.latitude === null || venue.latitude === undefined ? null : Number(venue.latitude);
    longitude = venue.longitude === null || venue.longitude === undefined ? null : Number(venue.longitude);
  }
  if (venueLabel.length < 2) return "Choose a venue or name a place to meet.";
  return {
    scheduledAt: new Date(scheduledMs).toISOString(),
    durationMinutes,
    activity,
    note,
    venueId,
    venueLabel,
    venueAddress,
    venueUrl,
    latitude,
    longitude,
  };
}

async function handleProposals(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "POST") {
    if (!(await rate(auth.uid, "proposal-create", 20, 3_600_000))) {
      return fail(c, "You are sending plans too quickly. Try again later.", 429);
    }
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const matchId = cleanText(body.matchId, 128);
    const match = await matchContext(auth.uid, matchId);
    if (!match) return fail(c, "An active match is required.", 403);
    const draft = await readProposalDraft(body);
    if (typeof draft === "string") return fail(c, draft);
    const pending = await db
      .prepare("SELECT id FROM meetup_proposals WHERE match_id=? AND status='pending' LIMIT 1")
      .bind(matchId)
      .first<{ id: string }>();
    if (pending) return fail(c, "There is already a pending plan. Counter it instead of starting another.", 409);
    const id = crypto.randomUUID();
    const revisionId = crypto.randomUUID();
    const stamp = nowIso();
    try {
      await db.batch([
      db
        .prepare(
          `INSERT INTO meetup_proposals
            (id,match_id,proposer_uid,recipient_uid,venue_id,venue_label,venue_address,venue_url,venue_latitude,venue_longitude,
             scheduled_at,duration_minutes,activity,note,status,last_actor_uid,version,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,1,?,?)`,
        )
        .bind(
          id,
          matchId,
          auth.uid,
          match.partner,
          draft.venueId,
          draft.venueLabel,
          draft.venueAddress,
          draft.venueUrl,
          draft.latitude,
          draft.longitude,
          draft.scheduledAt,
          draft.durationMinutes,
          draft.activity,
          draft.note,
          auth.uid,
          stamp,
          stamp,
        ),
      db
        .prepare(
          "INSERT INTO meetup_proposal_revisions(id,proposal_id,actor_uid,action,from_status,to_status,scheduled_at,venue_id,venue_label,note,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(revisionId, id, auth.uid, "create", null, "pending", draft.scheduledAt, draft.venueId, draft.venueLabel, draft.note, stamp),
      ]);
    } catch (error) {
      if (error instanceof Error && error.message.includes("UNIQUE constraint failed: meetup_proposals.match_id")) {
        return fail(c, "There is already a pending plan. Counter it instead of starting another.", 409);
      }
      throw error;
    }
    const when = new Date(draft.scheduledAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC", timeZoneName: "short" });
    await notifyCounterpart(match.partner, {
      title: "New date proposal",
      body: `${draft.venueLabel} · ${when}`,
      url: `/dates?proposal=${id}`,
      dedupeKey: `meetup:proposal:${id}:created`,
      actorUid: auth.uid,
      proposalId: id,
      priority: 4,
    });
    return json(c, { ...proposalView(await proposalFor(auth.uid, id) as ProposalRecord, auth.uid) }, 201);
  }

  const url = new URL(c.req.url);
  const view = url.searchParams.get("view") || "all";
  const now = nowIso();
  let where = "(proposer_uid=? OR recipient_uid=?)";
  const params: unknown[] = [auth.uid, auth.uid];
  if (view === "upcoming") {
    where += " AND status='accepted' AND scheduled_at>=?";
    params.push(now);
  } else if (view === "pending") {
    where += " AND status='pending'";
  } else if (view === "history") {
    where += " AND (status IN ('declined','cancelled','completed','no_show','expired') OR (status='accepted' AND scheduled_at<?))";
    params.push(now);
  }
  params.push(50);
  const rows = await db
    .prepare(`SELECT * FROM meetup_proposals WHERE ${where} ORDER BY scheduled_at DESC LIMIT ?`)
    .bind(...params)
    .all<ProposalRecord>();
  const proposals = rows.results || [];
  const summaries = await profileSummaries(
    proposals.map((row) => (row.proposer_uid === auth.uid ? row.recipient_uid : row.proposer_uid)),
  );
  const feedbackRows = proposals.length
    ? await db
        .prepare(
          `SELECT proposal_id FROM meetup_feedback WHERE uid=? AND proposal_id IN (${proposals.map(() => "?").join(",")})`,
        )
        .bind(auth.uid, ...proposals.map((row) => row.id))
        .all<{ proposal_id: string }>()
    : { results: [] as Array<{ proposal_id: string }> };
  const feedbackGiven = new Set((feedbackRows.results || []).map((row) => row.proposal_id));
  const items = proposals.map((row) => {
    const counterpartUid = row.proposer_uid === auth.uid ? row.recipient_uid : row.proposer_uid;
    const summary = summaries.get(counterpartUid);
    return {
      ...proposalView(row, auth.uid),
      counterpartName: summary?.name || "Meetzo member",
      counterpartPhoto: summary?.photo || null,
      feedbackGiven: feedbackGiven.has(row.id),
    };
  });
  return json(c, { items });
}

async function handleProposal(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const row = await proposalFor(auth.uid, c.req.param("id"));
  if (!row) return fail(c, "Proposal not found.", 404);
  const db = getDB();
  const [revisions, feedback] = await Promise.all([
    db
      .prepare("SELECT actor_uid,action,from_status,to_status,scheduled_at,venue_label,note,created_at FROM meetup_proposal_revisions WHERE proposal_id=? ORDER BY created_at")
      .bind(row.id)
      .all<Record<string, unknown>>(),
    db
      .prepare("SELECT uid,rating,vibe_rating,safety_rating,would_meet_again,note,created_at FROM meetup_feedback WHERE proposal_id=?")
      .bind(row.id)
      .all<Record<string, unknown>>(),
  ]);
  const summaries = await profileSummaries([row.proposer_uid, row.recipient_uid]);
  return json(c, {
    ...proposalView(row, auth.uid),
    counterpartName: summaries.get(row.proposer_uid === auth.uid ? row.recipient_uid : row.proposer_uid)?.name || "Meetzo member",
    revisions: revisions.results || [],
    feedback: feedback.results || [],
  });
}

async function handleProposalAction(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const action = c.req.param("action");
  const proposal = await proposalFor(auth.uid, c.req.param("id"));
  if (!proposal) return fail(c, "Proposal not found.", 404);
  const other = proposal.proposer_uid === auth.uid ? proposal.recipient_uid : proposal.proposer_uid;
  const db = getDB();
  const stamp = nowIso();
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const now = Date.now();

  if (action === "counter") {
    if (!["pending", "accepted"].includes(proposal.status)) return fail(c, "This plan can no longer be changed.", 409);
    if (!(await rate(auth.uid, "proposal-counter", 20, 3_600_000))) return fail(c, "Too many changes. Try again later.", 429);
    const draft = await readProposalDraft(body);
    if (typeof draft === "string") return fail(c, draft);
    const updated = await commitProposalTransition(
      proposal,
      auth.uid,
      "counter",
      "pending",
      `proposer_uid=?,recipient_uid=?,venue_id=?,venue_label=?,venue_address=?,venue_url=?,
       venue_latitude=?,venue_longitude=?,scheduled_at=?,duration_minutes=?,activity=?,note=?,status='pending',
       responded_at=NULL,last_actor_uid=?,updated_at=?`,
      [auth.uid, other, draft.venueId, draft.venueLabel, draft.venueAddress, draft.venueUrl, draft.latitude,
        draft.longitude, draft.scheduledAt, draft.durationMinutes, draft.activity, draft.note, auth.uid, stamp],
      { scheduledAt: draft.scheduledAt, venueId: draft.venueId, venueLabel: draft.venueLabel, note: draft.note },
    );
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    const when = new Date(draft.scheduledAt).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC", timeZoneName: "short" });
    await notifyCounterpart(other, {
      title: "Date plan updated",
      body: `${draft.venueLabel} · ${when}`,
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:counter:${proposal.version + 1}`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 4,
    });
    return json(c, proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid));
  }

  if (action === "accept") {
    if (proposal.recipient_uid !== auth.uid) return fail(c, "Only the recipient can accept this plan.", 403);
    if (proposal.status !== "pending") return fail(c, "This plan is no longer pending.", 409);
    if (Date.parse(proposal.scheduled_at) <= now) return fail(c, "This plan has already passed.", 409);
    const updated = await commitProposalTransition(proposal, auth.uid, "accept", "accepted", "status='accepted',responded_at=?,last_actor_uid=?,updated_at=?", [stamp, auth.uid, stamp]);
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    await notifyCounterpart(other, {
      title: "Date confirmed",
      body: `Your plan at ${proposal.venue_label} is confirmed.`,
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:accepted`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 4,
    });
    return json(c, { ...proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid) });
  }

  if (action === "decline") {
    if (proposal.recipient_uid !== auth.uid) return fail(c, "Only the recipient can decline this plan.", 403);
    if (proposal.status !== "pending") return fail(c, "This plan is no longer pending.", 409);
    const reason = cleanText(body.reason, 300);
    const updated = await commitProposalTransition(proposal, auth.uid, "decline", "declined", "status='declined',decline_reason=?,responded_at=?,last_actor_uid=?,updated_at=?", [reason, stamp, auth.uid, stamp], { note: reason });
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    await notifyCounterpart(other, {
      title: "Date proposal declined",
      body: reason ? `They sent a note: ${reason}` : "They passed on this plan. You can suggest another time.",
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:declined`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 3,
    });
    return json(c, proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid));
  }

  if (action === "cancel") {
    if (!["pending", "accepted"].includes(proposal.status)) return fail(c, "This plan can no longer be cancelled.", 409);
    const cancelReason = cleanText(body.reason, 300);
    const updated = await commitProposalTransition(proposal, auth.uid, "cancel", "cancelled", "status='cancelled',cancelled_by=?,last_actor_uid=?,updated_at=?", [auth.uid, auth.uid, stamp], { note: cancelReason });
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    await notifyCounterpart(other, {
      title: "Date plan cancelled",
      body: `${proposal.venue_label} was cancelled.`,
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:cancelled`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 4,
    });
    return json(c, proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid));
  }

  if (action === "complete") {
    if (proposal.status !== "accepted") return fail(c, "Only a confirmed plan can be completed.", 409);
    if (Date.parse(proposal.scheduled_at) > now + 6 * 3_600_000) return fail(c, "This date has not happened yet.", 409);
    const updated = await commitProposalTransition(proposal, auth.uid, "complete", "completed", "status='completed',completed_at=?,last_actor_uid=?,updated_at=?", [stamp, auth.uid, stamp]);
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    await notifyCounterpart(other, {
      title: "How did it go?",
      body: "Mark your date complete and share private feedback.",
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:completed`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 2,
    });
    return json(c, proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid));
  }

  if (action === "no-show") {
    if (proposal.status !== "accepted") return fail(c, "Only a confirmed plan can be marked as a no-show.", 409);
    if (Date.parse(proposal.scheduled_at) > now) return fail(c, "You can only report this after the planned time.", 409);
    const noShowReason = cleanText(body.reason, 300);
    const updated = await commitProposalTransition(proposal, auth.uid, "no_show", "no_show", "status='no_show',completed_at=?,last_actor_uid=?,updated_at=?", [stamp, auth.uid, stamp], { note: noShowReason });
    if (!updated) return fail(c, "This plan changed. Refresh and try again.", 409);
    await notifyCounterpart(other, {
      title: "A date was marked as a no-show",
      body: "If this is wrong, contact support and we will review it.",
      url: `/dates?proposal=${proposal.id}`,
      dedupeKey: `meetup:proposal:${proposal.id}:no-show`,
      actorUid: auth.uid,
      proposalId: proposal.id,
      priority: 3,
    });
    return json(c, proposalView(await proposalFor(auth.uid, proposal.id) as ProposalRecord, auth.uid));
  }

  if (action === "feedback") {
    if (!["completed", "no_show"].includes(proposal.status)) return fail(c, "Feedback opens after the date.", 409);
    if (Date.parse(proposal.scheduled_at) < now - 30 * 86_400_000) return fail(c, "The feedback window has closed.", 409);
    const rating = Math.trunc(Number(body.rating));
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return fail(c, "Choose a rating from 1 to 5.");
    const vibe = body.vibeRating === undefined ? null : Math.trunc(Number(body.vibeRating));
    const safety = body.safetyRating === undefined ? null : Math.trunc(Number(body.safetyRating));
    if (vibe !== null && (!Number.isInteger(vibe) || vibe < 1 || vibe > 5)) return fail(c, "Vibe rating must be 1 to 5.");
    if (safety !== null && (!Number.isInteger(safety) || safety < 1 || safety > 5)) return fail(c, "Safety rating must be 1 to 5.");
    const note = cleanText(body.note, 500);
    await db
      .prepare(
        `INSERT INTO meetup_feedback(id,proposal_id,uid,rating,vibe_rating,safety_rating,would_meet_again,note,created_at)
         VALUES(?,?,?,?,?,?,?,?,?)
         ON CONFLICT(proposal_id,uid) DO UPDATE SET
           rating=excluded.rating,vibe_rating=excluded.vibe_rating,safety_rating=excluded.safety_rating,
           would_meet_again=excluded.would_meet_again,note=excluded.note,created_at=excluded.created_at`,
      )
      .bind(
        crypto.randomUUID(),
        proposal.id,
        auth.uid,
        rating,
        vibe,
        safety,
        body.wouldMeetAgain === true ? 1 : 0,
        note,
        stamp,
      )
      .run();
    return json(c, { ok: true });
  }

  if (action === "safety-plan") {
    if (proposal.status !== "accepted") return fail(c, "Confirm the date before creating a safety plan.", 409);
    const existing = await db
      .prepare("SELECT id FROM date_safety_plans WHERE owner_uid=? AND match_id=? AND scheduled_at=? AND status='planned' LIMIT 1")
      .bind(auth.uid, proposal.match_id, proposal.scheduled_at)
      .first<{ id: string }>();
    const planId = existing?.id || crypto.randomUUID();
    if (!existing) {
      await db
        .prepare(
          `INSERT INTO date_safety_plans(id,owner_uid,match_id,partner_uid,scheduled_at,venue_label,status,created_at,updated_at)
           VALUES(?,?,?,?,?,?,'planned',?,?)`,
        )
        .bind(planId, auth.uid, proposal.match_id, other, proposal.scheduled_at, proposal.venue_label, stamp, stamp)
        .run();
    }
    await db.prepare("UPDATE meetup_proposals SET safety_plan_id=?,updated_at=? WHERE id=?").bind(planId, stamp, proposal.id).run();
    return json(c, { ok: true, safetyPlanId: planId, existing: Boolean(existing) });
  }

  return fail(c, "Unknown action.", 404);
}

// ---------------------------------------------------------------------------
// Stats and calendar
// ---------------------------------------------------------------------------

async function handleStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  const [statusRows, favorite, feedback, rating] = await Promise.all([
    db
      .prepare("SELECT status,COUNT(*) AS count FROM meetup_proposals WHERE proposer_uid=? OR recipient_uid=? GROUP BY status")
      .bind(auth.uid, auth.uid)
      .all<{ status: string; count: number }>(),
    db.prepare("SELECT COUNT(*) AS count FROM meetup_venue_favorites WHERE uid=?").bind(auth.uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) AS count FROM meetup_feedback WHERE uid=?").bind(auth.uid).first<{ count: number }>(),
    db
      .prepare(
        `SELECT AVG(f.rating) AS average FROM meetup_feedback f JOIN meetup_proposals p ON p.id=f.proposal_id
         WHERE (p.proposer_uid=? OR p.recipient_uid=?) AND f.uid<>?`,
      )
      .bind(auth.uid, auth.uid, auth.uid)
      .first<{ average: number | null }>(),
  ]);
  const byStatus: Record<string, number> = {};
  for (const row of statusRows.results || []) byStatus[row.status] = Number(row.count || 0);
  return json(c, {
    byStatus,
    total: Object.values(byStatus).reduce((sum, value) => sum + value, 0),
    favoriteVenues: Number(favorite?.count || 0),
    feedbackGiven: Number(feedback?.count || 0),
    averageRatingReceived: rating?.average === null || rating?.average === undefined ? null : Number(Number(rating.average).toFixed(2)),
  });
}

const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");

async function handleCalendarToken(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const row = await db
      .prepare("SELECT created_at,last_used_at,revoked_at FROM meetup_calendar_tokens WHERE uid=?")
      .bind(auth.uid)
      .first<{ created_at: string; last_used_at: string | null; revoked_at: string | null }>();
    return json(c, {
      enabled: Boolean(row && !row.revoked_at),
      createdAt: row?.created_at || null,
      lastUsedAt: row?.last_used_at || null,
    });
  }
  if (c.req.method === "DELETE") {
    await db.prepare("UPDATE meetup_calendar_tokens SET revoked_at=? WHERE uid=? AND revoked_at IS NULL").bind(nowIso(), auth.uid).run();
    return json(c, { ok: true, enabled: false });
  }
  if (!(await rate(auth.uid, "calendar-token", 10, 3_600_000))) return fail(c, "Too many rotations. Try again later.", 429);
  const token = crypto.randomBytes(32).toString("base64url");
  const stamp = nowIso();
  await db
    .prepare(
      `INSERT INTO meetup_calendar_tokens(uid,token_hash,created_at,last_used_at,revoked_at)
       VALUES(?,?,?,NULL,NULL)
       ON CONFLICT(uid) DO UPDATE SET token_hash=excluded.token_hash,created_at=excluded.created_at,last_used_at=NULL,revoked_at=NULL`,
    )
    .bind(auth.uid, sha256(token), stamp)
    .run();
  const origin = new URL(c.req.url).origin;
  return json(c, { token, feedUrl: `${origin}/api/meetup/calendar/${token}`, createdAt: stamp }, 201);
}

function icsEscape(value: string): string {
  return String(value || "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

function icsFold(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const chunks: string[] = [];
  let start = 0;
  while (start < bytes.length) {
    let end = Math.min(start + 73, bytes.length);
    // Do not split a multi-byte UTF-8 sequence.
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    chunks.push((start === 0 ? "" : " ") + bytes.subarray(start, end).toString("utf8"));
    start = end;
  }
  return chunks.join("\r\n");
}

function icsStamp(timestamp: number): string {
  return new Date(timestamp).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

async function handleCalendarFeed(c: Ctx): Promise<Response> {
  const token = c.req.param("token");
  if (!token || !/^[A-Za-z0-9_-]{20,200}$/.test(token)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
  const db = getDB();
  const record = await db
    .prepare("SELECT uid FROM meetup_calendar_tokens WHERE token_hash=? AND revoked_at IS NULL")
    .bind(sha256(token))
    .first<{ uid: string }>();
  if (!record) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!(await rate(record.uid, "calendar-feed", 120, 60_000))) {
    return new Response("Calendar refresh limit reached. Retry shortly.", {
      status: 429,
      headers: { "Cache-Control": "no-store", "Retry-After": "60", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  // Calendar providers poll frequently. Record meaningful use at most once a day
  // rather than turning every sync into a database write.
  await db.prepare(`UPDATE meetup_calendar_tokens SET last_used_at=? WHERE uid=?
    AND (last_used_at IS NULL OR julianday(last_used_at)<julianday('now','-1 day'))`)
    .bind(nowIso(), record.uid).run();

  const now = Date.now();
  const lowerBound = new Date(now - 30 * 86_400_000).toISOString();
  const upperBound = new Date(now + 365 * 86_400_000).toISOString();
  const [rows, communityEvents] = await Promise.all([db
    .prepare(
      `SELECT p.* FROM meetup_proposals p
       WHERE (p.proposer_uid=? OR p.recipient_uid=?)
         AND (p.status='accepted' OR (p.status='cancelled' AND EXISTS (
           SELECT 1 FROM meetup_proposal_revisions r WHERE r.proposal_id=p.id AND r.to_status='accepted'
         )))
         AND p.scheduled_at>=? AND p.scheduled_at<=?
       ORDER BY p.scheduled_at LIMIT 500`,
    )
    .bind(record.uid, record.uid, lowerBound, upperBound)
    .all<ProposalRecord>(),
    db.prepare(`SELECT e.id,e.title,e.description,e.starts_at,e.ends_at,e.venue_type,e.venue_label,e.venue_url,
        e.status AS event_status,e.updated_at,e.created_at,r.status AS rsvp_status,r.updated_at AS rsvp_updated_at,
        c.name AS circle_name
      FROM event_rsvps r JOIN community_events e ON e.id=r.event_id
      LEFT JOIN circles c ON c.id=e.circle_id
      WHERE r.uid=? AND r.status IN ('going','checked_in','cancelled')
        AND e.status IN ('published','cancelled','completed')
        AND e.starts_at>=? AND e.starts_at<=?
      ORDER BY e.starts_at LIMIT 500`)
      .bind(record.uid, lowerBound, upperBound)
      .all<{
        id: string; title: string; description: string; starts_at: string; ends_at: string;
        venue_type: string; venue_label: string; venue_url: string; event_status: string;
        updated_at: string; created_at: string; rsvp_status: string; rsvp_updated_at: string;
        circle_name: string | null;
      }>(),
  ]);

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Meetzo//Personal Calendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Meetzo calendar",
  ];
  const entries: Array<{ start: number; lines: string[] }> = [];
  for (const row of rows.results || []) {
    const start = Date.parse(row.scheduled_at);
    if (!Number.isFinite(start)) continue;
    const end = start + Math.max(15, Number(row.duration_minutes || 90)) * 60_000;
    const description = [row.note, row.activity ? `Activity: ${row.activity}` : "", "Planned in Meetzo"].filter(Boolean).join("\n");
    const updatedAt = Date.parse(row.updated_at) || Date.parse(row.created_at) || start;
    const entry = [
      "BEGIN:VEVENT",
      `UID:${row.id}@meetzo.online`,
      `DTSTAMP:${icsStamp(updatedAt)}`,
      `LAST-MODIFIED:${icsStamp(updatedAt)}`,
      `DTSTART:${icsStamp(start)}`,
      `DTEND:${icsStamp(end)}`,
      icsFold(`SUMMARY:${icsEscape(`Meetzo date: ${row.venue_label}`)}`),
      icsFold(`DESCRIPTION:${icsEscape(description)}`),
      icsFold(`LOCATION:${icsEscape(row.venue_address || row.venue_label)}`),
      ...(safeHttpsUrl(row.venue_url) ? [icsFold(`URL:${icsEscape(safeHttpsUrl(row.venue_url))}`)] : []),
      `STATUS:${row.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
    ];
    entries.push({ start, lines: entry });
  }
  for (const row of communityEvents.results || []) {
    const start = Date.parse(row.starts_at);
    const end = Date.parse(row.ends_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const updatedAt = Math.max(Date.parse(row.updated_at) || 0, Date.parse(row.rsvp_updated_at) || 0, Date.parse(row.created_at) || start);
    const description = [row.description, row.circle_name ? `Circle: ${row.circle_name}` : "", "Meetzo community event"]
      .filter(Boolean).join("\n");
    const location = row.venue_label || (row.venue_type === "online" ? "Online" : "");
    const cancelled = row.event_status === "cancelled" || row.rsvp_status === "cancelled";
    const eventUrl = safeHttpsUrl(row.venue_url);
    const entry = [
      "BEGIN:VEVENT",
      `UID:community-${row.id}@meetzo.online`,
      `DTSTAMP:${icsStamp(updatedAt)}`,
      `LAST-MODIFIED:${icsStamp(updatedAt)}`,
      `DTSTART:${icsStamp(start)}`,
      `DTEND:${icsStamp(end)}`,
      icsFold(`SUMMARY:${icsEscape(`Meetzo event: ${row.title}`)}`),
      icsFold(`DESCRIPTION:${icsEscape(description)}`),
      ...(location ? [icsFold(`LOCATION:${icsEscape(location)}`)] : []),
      ...(eventUrl ? [icsFold(`URL:${icsEscape(eventUrl)}`)] : []),
      `STATUS:${cancelled ? "CANCELLED" : "CONFIRMED"}`,
      "END:VEVENT",
    ];
    entries.push({ start, lines: entry });
  }
  entries.sort((a, b) => a.start - b.start);
  for (const entry of entries) lines.push(...entry.lines);
  lines.push("END:VCALENDAR");
  const body = lines.join("\r\n");
  const etag = `"${sha256(body)}"`;
  const headers = {
    "Content-Type": "text/calendar; charset=utf-8",
    "Content-Disposition": 'inline; filename="meetzo-calendar.ics"',
    // The feed URL is a bearer credential; permit local calendar apps to
    // revalidate it, but never allow shared caches to store it.
    "Cache-Control": "private, no-cache, max-age=0, must-revalidate",
    "ETag": etag,
    "X-Content-Type-Options": "nosniff",
  };
  const ifNoneMatch = c.req.header("if-none-match");
  if (ifNoneMatch?.split(",").some((value) => {
    const candidate = value.trim().replace(/^W\//, "");
    return candidate === "*" || candidate === etag;
  })) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, {
    status: 200,
    headers,
  });
}

// ---------------------------------------------------------------------------
// Admin venue moderation
// ---------------------------------------------------------------------------

async function handleAdminVenues(c: Ctx): Promise<Response> {
  const access = await requireAdminAccess(c, c.req.method === "GET" ? undefined : "manager");
  if (!access) return fail(c, "Admin access required.", 403);
  const db = getDB();
  if (c.req.method === "GET") {
    const status = new URL(c.req.url).searchParams.get("status") || "pending";
    const rows = await db
      .prepare("SELECT * FROM meetup_venues WHERE status=? ORDER BY created_at DESC LIMIT 100")
      .bind(["pending", "published", "hidden"].includes(status) ? status : "pending")
      .all<Record<string, unknown>>();
    return json(c, { items: (rows.results || []).map(venueView) });
  }
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Venue not found.", 404);
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const sets: string[] = [];
  const values: unknown[] = [];
  if (body.status === "published" || body.status === "hidden" || body.status === "pending") {
    sets.push("status=?");
    values.push(body.status);
  }
  if (body.verified !== undefined) {
    sets.push("verified=?");
    values.push(body.verified === true ? 1 : 0);
  }
  if (body.category !== undefined && isCategory(body.category)) {
    sets.push("category=?");
    values.push(body.category);
  }
  if (!sets.length) return fail(c, "Nothing to update.");
  sets.push("updated_at=?");
  values.push(nowIso(), id);
  const result = await db.prepare(`UPDATE meetup_venues SET ${sets.join(",")} WHERE id=?`).bind(...values).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Venue not found.", 404);
  await db
    .prepare("INSERT INTO admin_audit_log(actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES(?,?,?,?,?,?,?)")
    .bind(access.uid, access.role, "meetup_venue_updated", "meetup_venue", id, JSON.stringify(body).slice(0, 500), nowIso())
    .run()
    .catch(() => {});
  const row = await db.prepare("SELECT * FROM meetup_venues WHERE id=?").bind(id).first<Record<string, unknown>>();
  return json(c, row ? venueView(row) : { ok: true });
}

// ---------------------------------------------------------------------------
// Worker jobs
// ---------------------------------------------------------------------------

/**
 * Send T-24h and T-2h reminders for confirmed plans, then one follow-up card
 * after the planned window. Every reminder is claimed by a unique row before
 * delivery, so a worker restart cannot double-notify.
 */
export async function processMeetupReminders(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const current = new Date(now);
  const horizon = new Date(now + 24 * 3_600_000).toISOString();
  const followupCutoff = new Date(now - 3 * 3_600_000).toISOString();
  const rows = await db
    .prepare(
      `SELECT * FROM meetup_proposals
       WHERE status='accepted'
         AND scheduled_at<=?
         AND scheduled_at>=?
       ORDER BY scheduled_at LIMIT 100`,
    )
    .bind(horizon, followupCutoff)
    .all<ProposalRecord>();

  let count = 0;
  let degraded = false;
  for (const proposal of rows.results || []) {
    const start = Date.parse(proposal.scheduled_at);
    if (!Number.isFinite(start)) continue;
    const kind = start - now <= 2 * 3_600_000 ? "t2h" : "t24h";
    const end = start + Math.max(15, Number(proposal.duration_minutes || 90)) * 60_000;
    if (now >= end + 2 * 3_600_000) {
      const followup = await claimReminder(db, proposal.id, proposal.proposer_uid, "followup", current);
      if (followup) {
        await notifyCounterpart(proposal.proposer_uid, {
          title: "How did your date go?",
          body: `Share private feedback about ${proposal.venue_label}.`,
          url: `/dates?proposal=${proposal.id}`,
          dedupeKey: `meetup:proposal:${proposal.id}:followup:${proposal.proposer_uid}`,
          actorUid: proposal.recipient_uid,
          proposalId: proposal.id,
          priority: 2,
        });
        count++;
      }
      continue;
    }
    if (now >= start) continue;
    for (const uid of [proposal.proposer_uid, proposal.recipient_uid]) {
      const claimed = await claimReminder(db, proposal.id, uid, kind, current);
      if (!claimed) continue;
      try {
        await notifyCounterpart(uid, {
          title: kind === "t2h" ? "Your date is in 2 hours" : "Your date is tomorrow",
          body: `${proposal.venue_label} · ${new Date(start).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC", timeZoneName: "short" })}`,
          url: `/dates?proposal=${proposal.id}`,
          dedupeKey: `meetup:proposal:${proposal.id}:${kind}:${uid}`,
          actorUid: uid === proposal.proposer_uid ? proposal.recipient_uid : proposal.proposer_uid,
          proposalId: proposal.id,
          priority: 4,
        });
        count++;
      } catch {
        degraded = true;
      }
    }
  }
  return { count, degraded };
}

async function claimReminder(
  db: ReturnType<typeof getDB>,
  proposalId: string,
  uid: string,
  kind: string,
  now: Date,
): Promise<boolean> {
  const stamp = now.toISOString();
  const result = await db
    .prepare(
      "INSERT OR IGNORE INTO meetup_proposal_reminders(id,proposal_id,uid,kind,sent_at,created_at) VALUES(?,?,?,?,?,?)",
    )
    .bind(crypto.randomUUID(), proposalId, uid, kind, stamp, stamp)
    .run();
  return Number(result.meta?.changes ?? 0) === 1;
}

/** Expire stale pending proposals so they do not sit in the inbox forever. */
export async function processMeetupExpiry(now = Date.now()): Promise<{ count: number; degraded: boolean }> {
  const db = getDB();
  const stamp = nowIso();
  const result = await db
    .prepare("UPDATE meetup_proposals SET status='expired',updated_at=? WHERE status='pending' AND scheduled_at<=?")
    .bind(stamp, new Date(now).toISOString())
    .run();
  return { count: Number(result.meta?.changes ?? 0), degraded: false };
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export function registerMeetupConciergeRoutes(app: any): void {
  // Static venue paths before `/:id`.
  app.get("/api/meetup/venues/favorites", handleFavoriteVenues);
  app.get("/api/meetup/venues", handleVenues);
  app.post("/api/meetup/venues", handleVenues);
  app.get("/api/meetup/venues/:id", handleVenueDetail);
  app.post("/api/meetup/venues/:id/favorite", handleVenueFavorite);
  app.delete("/api/meetup/venues/:id/favorite", handleVenueFavorite);

  app.get("/api/meetup/availability", handleAvailability);
  app.put("/api/meetup/availability", handleAvailability);
  app.get("/api/meetup/availability/overlap/:uid", handleOverlap);

  app.get("/api/meetup/ideas", handleIdeas);
  app.get("/api/meetup/proposals", handleProposals);
  app.post("/api/meetup/proposals", handleProposals);
  // Backward-compatible alias used by ecosystem clients.
  app.get("/api/ecosystem/meetups", handleProposals);
  app.post("/api/ecosystem/meetups", handleProposals);
  app.get("/api/meetup/proposals/:id", handleProposal);
  app.post("/api/meetup/proposals/:id/:action", handleProposalAction);

  app.get("/api/meetup/stats", handleStats);
  app.get("/api/meetup/calendar-token", handleCalendarToken);
  app.post("/api/meetup/calendar-token", handleCalendarToken);
  app.delete("/api/meetup/calendar-token", handleCalendarToken);
  app.get("/api/meetup/calendar/:token", handleCalendarFeed);

  app.get("/api/admin/meetup/venues", handleAdminVenues);
  app.patch("/api/admin/meetup/venues/:id", handleAdminVenues);
}
