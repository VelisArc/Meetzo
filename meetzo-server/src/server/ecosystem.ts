import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, checkRateLimit, err, type AppVariables } from "./env.js";
import { getAdminRole } from "./adminAccess.js";
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";
import { sendTransactionalEmail } from "./mailer.js";
import { notifyMessageRetentionChanged, revokeLiveSessions } from "./chat.js";
import { countryFromLocation, nowIso, parseJsonArray } from "../shared/common.js";
import { recordGamificationActivity } from "./gamification.js";
import { createNotification } from "./notifications.js";
import { getLoyaltyStatus, getLoyaltyTransactions, processDailyLogin, claimAchievementBonus, processAnniversaryGift } from "./loyaltyProgram.js";
import { submitMoodCheckin, getMoodAnalytics, getWellnessInsights, acknowledgeInsight, getDailyMoodStats } from "./moodDetection.js";
import { evaluatePlatformFlag, type PlatformFlagRow } from "./featureFlags.js";
import { createMatchWithinMonthlyLimit } from "./matchQuota.js";
import { RETRYABLE_JOB_SQL, retryDurableJobs } from "./durableJobRecovery.js";
import { FlagRevisionConflict, platformFlagHistory, savePlatformFlag } from "./platformFlagChanges.js";

type Ctx = Context<{ Variables: AppVariables }>;
type Role = "owner" | "admin" | "manager" | "viewer";
const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};
const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const cleanText = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";
function cleanSupportAttachments(value: unknown, uid: string): string[] {
  if (!Array.isArray(value) || !uid) return [];
  const results: string[] = [];
  for (const item of value) {
    if (results.length >= 4) break;
    if (typeof item !== "string") continue;
    const trimmed = item.trim().slice(0, 2048);
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed, "https://api.meetzo.online");
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
      const decodedPath = decodeURIComponent(parsed.pathname);
      if (decodedPath.includes("..") || !decodedPath.startsWith(`/photos/${uid}/`)) continue;
      results.push(trimmed);
    } catch { /* skip malformed URL */ }
  }
  return [...new Set(results)];
}
const user = (c: Ctx) => c.get("user") || null;
const json = (c: Ctx, value: unknown, status = 200) => c.json(value, status as never, { "Cache-Control": "no-store" });
const fail = (c: Ctx, error: string, status = 400) => json(c, { error }, status);
const rate = async (uid: string, key: string, limit = 30, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `ecosystem:${key}:${uid}`, limit, windowMs, true)).allowed;

async function featureEnabled(key: string, uid: string): Promise<boolean> {
  const row = await getDB().prepare("SELECT key,enabled,rollout_percent,rules_json FROM platform_feature_flags WHERE key=?")
    .bind(key).first<PlatformFlagRow>();
  return evaluatePlatformFlag(row, uid).enabled;
}

async function adminRole(uid: string): Promise<Role | null> {
  const role = await getAdminRole(uid);
  if (!role) return null;
  return role === "moderator" ? "viewer" : role;
}

async function requireAdmin(c: Ctx, mutate = false): Promise<{ uid: string; role: Role } | null> {
  const auth = user(c);
  if (!auth) return null;
  const role = await adminRole(auth.uid);
  if (!role || (mutate && role !== "owner" && role !== "admin")) return null;
  return { uid: auth.uid, role };
}

async function audit(actor: string, role: string, action: string, type: string, id: string, detail = ""): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  const safeDetail = detail.slice(0, 2000);
  await db.prepare("INSERT INTO admin_audit_log (actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(actor, role, action, type, id.slice(0, 128), safeDetail, stamp).run();
  await db.prepare("INSERT INTO moderation_audit (id,actor_uid,action,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), actor, action, type, id.slice(0, 128), safeDetail, stamp).run();
}

async function circleMember(circleId: string, uid: string): Promise<{ role: string; status: string } | null> {
  return await getDB().prepare("SELECT role,status FROM circle_members WHERE circle_id = ? AND uid = ?")
    .bind(circleId, uid).first<{ role: string; status: string }>();
}

async function eventAccess(eventId: string, uid: string, hostAllowed = true): Promise<{ host_uid: string; circle_id: string | null; status: string } | null> {
  const db = getDB();
  const event = await db.prepare("SELECT host_uid,circle_id,status FROM community_events WHERE id = ?").bind(eventId)
    .first<{ host_uid: string; circle_id: string | null; status: string }>();
  if (!event || event.status === "cancelled") return null;
  if (hostAllowed && event.host_uid === uid) return event;
  const rsvp = await db.prepare("SELECT status FROM event_rsvps WHERE event_id = ? AND uid = ?")
    .bind(eventId, uid).first<{ status: string }>();
  if (rsvp && ["going", "checked_in"].includes(rsvp.status)) return event;
  if (event.circle_id) {
    const member = await circleMember(event.circle_id, uid);
    if (member?.status === "active" && member.role !== "member") return event;
  }
  return null;
}

/** Reuse the account's normal conversation and ensure it is indexed for both members. */
async function ensureConversationMatch(uidA: string, uidB: string): Promise<string> {
  const db = getDB();
  const users = [uidA, uidB].sort();
  const serialized = JSON.stringify(users);
  const reversed = JSON.stringify([...users].reverse());
  const existing = await db.prepare("SELECT id FROM matches WHERE users=? OR users=? ORDER BY created_at DESC LIMIT 1")
    .bind(serialized, reversed).first<{ id: string }>();
  if (existing) return existing.id;
  const matchId = `${users[0]}_${users[1]}`;
  const stamp = nowIso();
  return await createMatchWithinMonthlyLimit(users[0], users[1], matchId, serialized, stamp) ? matchId : "";
}

function allowedVenueUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return "";
    const host = u.hostname.toLowerCase();
    if (!["maps.google.com", "www.google.com", "maps.app.goo.gl", "goo.gl", "meetzo.online"].includes(host)) return "";
    return u.toString().slice(0, 1000);
  } catch { return ""; }
}

function allowedTicketUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return "";
    const host = u.hostname.toLowerCase();
    if (!["eventbrite.com", "www.eventbrite.com", "ticketmaster.com", "www.ticketmaster.com", "bookmyshow.com", "in.bookmyshow.com"].includes(host)) return "";
    return u.toString().slice(0, 1000);
  } catch { return ""; }
}

async function handleFlags(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const { results } = await getDB().prepare(
    "SELECT key,description,enabled,rollout_percent,rules_json FROM platform_feature_flags ORDER BY key",
  ).all<PlatformFlagRow & { description: string | null }>();
  const flags = Object.fromEntries(results.map((row) => [row.key, evaluatePlatformFlag(row, auth.uid).enabled]));
  const details = Object.fromEntries(results.map((row) => [row.key, {
    description: row.description,
    rolloutPercentage: row.rollout_percent,
  }]));
  return json(c, { flags, details, evaluatedAt: nowIso() });
}

function mapCircleRow(row: Record<string, unknown>) {
  return {
    id: String(row.id || ""),
    slug: String(row.slug || ""),
    name: String(row.name || ""),
    description: String(row.description || ""),
    topic: String(row.topic || ""),
    tags: safeJson<string[]>(row.tags, []),
    ownerUid: String(row.owner_uid || ""),
    visibility: String(row.visibility || "public"),
    status: String(row.status || "active"),
    type: String(row.type || "interest"),
    location: row.location == null ? undefined : String(row.location),
    rules: row.rules == null ? undefined : String(row.rules),
    avatarUrl: row.avatar_url == null ? undefined : String(row.avatar_url),
    bannerUrl: row.banner_url == null ? undefined : String(row.banner_url),
    memberCount: Number(row.member_count || 0),
    memberLimit: Number(row.member_limit || 0),
    createdAt: String(row.created_at || ""),
    updatedAt: String(row.updated_at || ""),
    myStatus: row.my_status == null ? null : String(row.my_status),
    myRole: row.my_role == null ? null : String(row.my_role),
  };
}

async function handleCircles(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const db = getDB();
  if (c.req.method === "GET") {
    const rawLimit = Number(c.req.query("limit") || 20);
    const rawOffset = Number(c.req.query("offset") || 0);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 20;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
    const search = cleanText(c.req.query("search") || c.req.query("q"), 80).toLowerCase();
    const type = c.req.query("type") || "";
    const visibility = c.req.query("visibility") || "";
    if (type && !["interest", "professional", "hobby", "support", "local"].includes(type)) return fail(c, "Choose a valid circle type.");
    if (visibility && !["public", "private", "hidden"].includes(visibility)) return fail(c, "Choose a valid visibility.");

    let sql = `SELECT c.id,c.slug,c.name,c.description,c.topic,c.tags,c.owner_uid,c.visibility,c.status,c.type,c.location,c.rules,c.avatar_url,c.banner_url,c.member_limit,c.created_at,c.updated_at,
      (SELECT COUNT(*) FROM circle_members m WHERE m.circle_id=c.id AND m.status='active') AS member_count,
      (SELECT status FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=?) AS my_status,
      (SELECT role FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=?) AS my_role
      FROM circles c WHERE c.status='active' AND (c.visibility='public' OR c.owner_uid=? OR EXISTS
        (SELECT 1 FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=? AND mine.status IN ('active','pending'))) `;
    const params: unknown[] = [auth.uid, auth.uid, auth.uid, auth.uid];
    if (type) { sql += " AND c.type=?"; params.push(type); }
    if (visibility) { sql += " AND c.visibility=?"; params.push(visibility); }
    if (search) {
      const pattern = `%${search.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
      sql += " AND (LOWER(c.name) LIKE ? ESCAPE char(92) OR LOWER(c.topic) LIKE ? ESCAPE char(92) OR LOWER(COALESCE(c.description,'')) LIKE ? ESCAPE char(92))";
      params.push(pattern, pattern, pattern);
    }
    sql += " ORDER BY member_count DESC,c.created_at DESC LIMIT ? OFFSET ?";
    params.push(limit + 1, offset);
    const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
    const found = rows.results || [];
    return json(c, { circles: found.slice(0, limit).map(mapCircleRow), hasMore: found.length > limit });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (!(await rate(auth.uid, "circle-create", 5, 86_400_000))) return fail(c, "Circle creation limit reached. Try again tomorrow.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const name = cleanText(body.name, 80), topic = cleanText(body.topic, 40), description = cleanText(body.description, 2000);
  if (name.length < 2 || topic.length < 2) return fail(c, "A circle name and topic are required.");
  const slug = `${name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 52) || "circle"}-${crypto.randomBytes(3).toString("hex")}`;
  const id = crypto.randomUUID(), stamp = nowIso();
  const visibility = body.visibility === "private" ? "private" : "public";
  const type = typeof body.type === "string" && ["interest", "professional", "hobby", "support", "local"].includes(body.type) ? body.type : "interest";
  const memberLimit = Math.max(2, Math.min(5000, Number.isInteger(body.memberLimit) ? Number(body.memberLimit) : 500));
  const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags.filter((x): x is string => typeof x === "string").map((x) => cleanText(x, 30)).filter(Boolean).slice(0, 12)) : "[]";
  const location = cleanText(body.location, 120);
  const rules = cleanText(body.rules, 2000);
  const safeImageUrl = (value: unknown) => {
    if (typeof value !== "string" || !value.trim()) return null;
    try { const url = new URL(value); return url.protocol === "https:" ? url.toString().slice(0, 1000) : null; } catch { return null; }
  };
  const avatarUrl = safeImageUrl(body.avatarUrl), bannerUrl = safeImageUrl(body.bannerUrl);
  await db.batch([
    db.prepare("INSERT INTO circles (id,slug,name,description,topic,tags,owner_uid,visibility,status,type,location,rules,avatar_url,banner_url,member_limit,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,'active',?,?,?,?,?,?,?,?)")
      .bind(id, slug, name, description, topic, tags, auth.uid, visibility, type, location || null, rules || null, avatarUrl, bannerUrl, memberLimit, stamp, stamp),
    db.prepare("INSERT INTO circle_members (circle_id,uid,role,status,joined_at,updated_at) VALUES (?,?,'owner','active',?,?)")
      .bind(id, auth.uid, stamp, stamp),
  ]);
  return json(c, { id, slug, name, description, topic, tags: safeJson<string[]>(tags, []), ownerUid: auth.uid, visibility, status: "active", type, location: location || undefined, rules: rules || undefined, avatarUrl: avatarUrl || undefined, bannerUrl: bannerUrl || undefined, memberCount: 1, memberLimit, createdAt: stamp, updatedAt: stamp, myStatus: "active", myRole: "owner" }, 201);
}

async function handleCircleDetail(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Circle not found.", 404);
  const row = await getDB().prepare(`SELECT c.id,c.slug,c.name,c.description,c.topic,c.tags,c.owner_uid,c.visibility,c.status,c.type,c.location,c.rules,c.avatar_url,c.banner_url,c.member_limit,c.created_at,c.updated_at,
      (SELECT COUNT(*) FROM circle_members m WHERE m.circle_id=c.id AND m.status='active') AS member_count,
      (SELECT status FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=?) AS my_status,
      (SELECT role FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=?) AS my_role
    FROM circles c WHERE c.id=? AND c.status='active' AND (c.visibility='public' OR c.owner_uid=? OR EXISTS (
      SELECT 1 FROM circle_members mine WHERE mine.circle_id=c.id AND mine.uid=? AND mine.status IN ('active','pending')
    ))`).bind(auth.uid, auth.uid, id, auth.uid, auth.uid).first<Record<string, unknown>>();
  if (!row) return fail(c, "Circle not found.", 404);
  return json(c, mapCircleRow(row));
}

async function handleCircleMembership(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Circle not found.", 404);
  const circle = await getDB().prepare("SELECT id,visibility,member_limit,status FROM circles WHERE id=?").bind(id)
    .first<{ id: string; visibility: string; member_limit: number; status: string }>();
  if (!circle || circle.status !== "active") return fail(c, "Circle not found.", 404);
  const stamp = nowIso();
  if (c.req.path.endsWith("/leave")) {
    await getDB().prepare("UPDATE circle_members SET status='removed',updated_at=? WHERE circle_id=? AND uid=? AND role!='owner'")
      .bind(stamp, id, auth.uid).run();
    return json(c, { ok: true });
  }
  const status = circle.visibility === "public" ? "active" : "pending";
  await getDB().prepare(`INSERT INTO circle_members (circle_id,uid,role,status,joined_at,updated_at)
    SELECT ?,?,'member',?,?,? WHERE (SELECT COUNT(*) FROM circle_members WHERE circle_id=? AND status='active') < ?
    ON CONFLICT(circle_id,uid) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at WHERE circle_members.status IN ('removed','pending')`)
    .bind(id, auth.uid, status, stamp, stamp, id, circle.member_limit).run();
  const member = await circleMember(id, auth.uid);
  if (!member || member.status === "removed") return fail(c, "This circle is currently full.", 409);
  return json(c, { ok: true, status: member.status }, member.status === "pending" ? 202 : 200);
}

async function handleEvents(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const db = getDB();
  if (c.req.method === "GET") {
    const circleId = c.req.query("circle") || "";
    const rows = await db.prepare(`SELECT e.id,e.circle_id,e.host_uid,e.title,e.description,e.starts_at,e.ends_at,e.timezone,e.venue_type,e.venue_label,e.venue_url,e.ticket_url,e.capacity,e.status,e.created_at,
      c.name AS circle_name,(SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id=e.id AND r.status IN ('going','checked_in')) AS going_count,
      (SELECT status FROM event_rsvps me WHERE me.event_id=e.id AND me.uid=?) AS my_rsvp,
      (SELECT CASE WHEN (SELECT status FROM event_rsvps me2 WHERE me2.event_id=e.id AND me2.uid=?)='waitlisted'
         THEN (SELECT COUNT(*)+1 FROM event_rsvps wr WHERE wr.event_id=e.id AND wr.status='waitlisted'
               AND wr.created_at < (SELECT me3.created_at FROM event_rsvps me3 WHERE me3.event_id=e.id AND me3.uid=?))
         ELSE NULL END) AS my_waitlist_position,
      (SELECT id FROM speed_date_sessions sd WHERE sd.event_id=e.id) AS speed_session_id,
      (SELECT status FROM speed_date_sessions sd WHERE sd.event_id=e.id) AS speed_session_status
      FROM community_events e LEFT JOIN circles c ON c.id=e.circle_id
      WHERE e.status='published' AND e.ends_at > ? AND (?='' OR e.circle_id=?)
        AND (e.circle_id IS NULL OR c.visibility='public' OR e.host_uid=? OR EXISTS (
          SELECT 1 FROM circle_members cm WHERE cm.circle_id=e.circle_id AND cm.uid=? AND cm.status='active'
        ))
      ORDER BY e.starts_at ASC LIMIT 100`).bind(auth.uid, auth.uid, auth.uid, nowIso(), circleId, circleId, auth.uid, auth.uid).all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (!(await rate(auth.uid, "event-create", 10, 86_400_000))) return fail(c, "Event creation limit reached.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const title = cleanText(body.title, 120), description = cleanText(body.description, 4000);
  const startMs = typeof body.startsAt === "string" ? Date.parse(body.startsAt) : NaN;
  const endMs = typeof body.endsAt === "string" ? Date.parse(body.endsAt) : NaN;
  const now = Date.now();
  if (title.length < 3 || !Number.isFinite(startMs) || !Number.isFinite(endMs) || startMs < now + 5 * 60_000 || endMs <= startMs || endMs > startMs + 36 * 60 * 60_000) return fail(c, "Enter a future event with a valid duration (up to 36 hours).");
  const circleId = typeof body.circleId === "string" && ID_RE.test(body.circleId) ? body.circleId : null;
  if (circleId) {
    const member = await circleMember(circleId, auth.uid);
    if (!member || member.status !== "active" || !["owner", "moderator"].includes(member.role)) return fail(c, "Circle moderators can publish events.", 403);
  }
  const venueType = body.venueType === "public_place" ? "public_place" : "online";
  const venueLabel = cleanText(body.venueLabel, 200);
  const venueUrl = allowedVenueUrl(body.venueUrl);
  if (body.venueUrl && !venueUrl) return fail(c, "Use a secure Google Maps or Meetzo location link.");
  const ticketUrl = allowedTicketUrl(body.ticketUrl);
  if (body.ticketUrl && !ticketUrl) return fail(c, "Use an HTTPS ticket link from Eventbrite, Ticketmaster, or BookMyShow.");
  const capacity = Math.max(2, Math.min(5000, Number.isInteger(body.capacity) ? Number(body.capacity) : 50));
  const id = crypto.randomUUID(), stamp = nowIso();
  await db.prepare(`INSERT INTO community_events (id,circle_id,host_uid,title,description,starts_at,ends_at,timezone,venue_type,venue_label,venue_url,ticket_url,capacity,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'published',?,?)`)
    .bind(id, circleId, auth.uid, title, description, new Date(startMs).toISOString(), new Date(endMs).toISOString(), cleanText(body.timezone, 64) || "UTC", venueType, venueLabel, venueUrl, ticketUrl, capacity, stamp, stamp).run();
  await db.prepare("INSERT OR IGNORE INTO event_rsvps(event_id,uid,status,created_at,updated_at) VALUES(?,?,'going',?,?)")
    .bind(id, auth.uid, stamp, stamp).run();
  return json(c, { id, title, description, starts_at: new Date(startMs).toISOString(), ends_at: new Date(endMs).toISOString(), venue_type: venueType, venue_label: venueLabel, venue_url: venueUrl, ticket_url: ticketUrl, capacity, status: "published", going_count: 1 }, 201);
}

type EventDiscoveryCursor = { startsAt: string; id: string };

function decodeEventDiscoveryCursor(raw: string): EventDiscoveryCursor | null {
  if (!raw || raw.length > 512) return null;
  try {
    const value = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as Partial<EventDiscoveryCursor>;
    if (typeof value.startsAt !== "string" || typeof value.id !== "string" || !ID_RE.test(value.id)) return null;
    const timestamp = Date.parse(value.startsAt);
    if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== value.startsAt) return null;
    return { startsAt: value.startsAt, id: value.id };
  } catch {
    return null;
  }
}

async function handleEventDiscovery(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  if (!(await rate(auth.uid, "event-discovery", 120, 60_000))) return fail(c, "Please wait before searching events again.", 429);

  const url = new URL(c.req.url);
  const query = cleanText(url.searchParams.get("q"), 80).toLowerCase();
  const mode = url.searchParams.get("mode") || "all";
  if (!["all", "online", "in_person"].includes(mode)) return fail(c, "Choose a valid event format.");
  const circleId = cleanText(url.searchParams.get("circle"), 128);
  if (circleId && !ID_RE.test(circleId)) return fail(c, "Choose a valid community circle.");
  const requestedLimit = Number(url.searchParams.get("limit") || 20);
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(50, Math.trunc(requestedLimit))) : 20;
  const rawCursor = url.searchParams.get("cursor") || "";
  const cursor = rawCursor ? decodeEventDiscoveryCursor(rawCursor) : null;
  if (rawCursor && !cursor) return fail(c, "The event list changed. Refresh and try again.");

  const where = [
    "e.status='published'",
    "e.ends_at > ?",
    "(?='' OR e.circle_id=?)",
    `(e.circle_id IS NULL OR c.visibility='public' OR e.host_uid=? OR EXISTS (
      SELECT 1 FROM circle_members cm WHERE cm.circle_id=e.circle_id AND cm.uid=? AND cm.status='active'
    ))`,
  ];
  const params: unknown[] = [nowIso(), circleId, circleId, auth.uid, auth.uid];
  if (mode !== "all") {
    where.push("e.venue_type=?");
    params.push(mode === "online" ? "online" : "public_place");
  }
  if (query) {
    const escaped = `%${query.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
    where.push(`(LOWER(e.title) LIKE ? ESCAPE char(92)
      OR LOWER(COALESCE(e.description,'')) LIKE ? ESCAPE char(92)
      OR LOWER(COALESCE(e.venue_label,'')) LIKE ? ESCAPE char(92)
      OR LOWER(COALESCE(c.name,'')) LIKE ? ESCAPE char(92))`);
    params.push(escaped, escaped, escaped, escaped);
  }

  const db = getDB();
  const baseWhere = where.join(" AND ");
  const totalRow = await db.prepare(`SELECT COUNT(*) AS total FROM community_events e LEFT JOIN circles c ON c.id=e.circle_id WHERE ${baseWhere}`)
    .bind(...params).first<{ total: number }>();
  const pageWhere = [...where];
  const pageParams = [...params];
  if (cursor) {
    pageWhere.push("(e.starts_at>? OR (e.starts_at=? AND e.id>?))");
    pageParams.push(cursor.startsAt, cursor.startsAt, cursor.id);
  }
  const rows = await db.prepare(`SELECT e.id,e.circle_id,e.host_uid,e.title,e.description,e.starts_at,e.ends_at,e.timezone,e.venue_type,e.venue_label,e.venue_url,e.ticket_url,e.capacity,e.status,e.created_at,
      c.name AS circle_name,(SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id=e.id AND r.status IN ('going','checked_in')) AS going_count,
      (SELECT status FROM event_rsvps me WHERE me.event_id=e.id AND me.uid=?) AS my_rsvp,
      (SELECT CASE WHEN (SELECT status FROM event_rsvps me2 WHERE me2.event_id=e.id AND me2.uid=?)='waitlisted'
         THEN (SELECT COUNT(*)+1 FROM event_rsvps wr WHERE wr.event_id=e.id AND wr.status='waitlisted'
               AND wr.created_at < (SELECT me3.created_at FROM event_rsvps me3 WHERE me3.event_id=e.id AND me3.uid=?))
         ELSE NULL END) AS my_waitlist_position,
      (SELECT id FROM speed_date_sessions sd WHERE sd.event_id=e.id) AS speed_session_id,
      (SELECT status FROM speed_date_sessions sd WHERE sd.event_id=e.id) AS speed_session_status
      FROM community_events e LEFT JOIN circles c ON c.id=e.circle_id
      WHERE ${pageWhere.join(" AND ")}
      ORDER BY e.starts_at ASC,e.id ASC LIMIT ?`).bind(auth.uid, auth.uid, auth.uid, ...pageParams, limit + 1)
    .all<Record<string, unknown>>();
  const hasMore = (rows.results || []).length > limit;
  const items = (rows.results || []).slice(0, limit);
  const last = items.at(-1);
  const nextCursor = hasMore && last
    ? Buffer.from(JSON.stringify({ startsAt: last.starts_at, id: last.id })).toString("base64url")
    : null;
  return json(c, { items, total: Number(totalRow?.total || 0), limit, hasMore, nextCursor });
}

async function handleEventAttendees(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const eventId = c.req.param("id");
  if (!ID_RE.test(eventId) || !(await eventAccess(eventId, auth.uid))) return fail(c, "Join the event to see attendees.", 403);
  const rows = await getDB().prepare(`SELECT p.uid,p.full_name,p.age,p.city,p.location,p.verified,p.verified_photo,p.photos,p.interests,
      COALESCE((SELECT location_visibility FROM user_privacy_preferences privacy WHERE privacy.uid=p.uid),'city') AS location_visibility
    FROM event_rsvps r JOIN profiles p ON p.uid=r.uid WHERE r.event_id=? AND r.status IN ('going','checked_in')
      AND p.moderation_status='clear' AND p.incognito=0
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=? AND b.blocked_uid=p.uid) OR (b.blocker_uid=p.uid AND b.blocked_uid=?))
    ORDER BY CASE r.status WHEN 'checked_in' THEN 0 ELSE 1 END,r.created_at LIMIT 200`).bind(eventId, auth.uid, auth.uid)
    .all<Record<string, unknown>>();
  return json(c, (rows.results || []).map((row) => ({ ...row,
    city: row.location_visibility === "city" ? row.city : "",
    location: row.location_visibility === "hidden" ? "" : row.location_visibility === "approximate" ? countryFromLocation(row.location) : row.city || row.location,
    photos: safeJson<string[]>(row.photos, []).slice(0, 1), interests: safeJson<string[]>(row.interests, []).slice(0, 20) })));
}

async function moderateCircleMembership(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const circleId = c.req.param("id"), targetUid = c.req.param("uid");
  const member = await circleMember(circleId, auth.uid);
  if (!member || !["owner", "moderator"].includes(member.role) || member.status !== "active") return fail(c, "Circle moderator access required.", 403);
  const body = await c.req.json().catch(() => ({})) as { action?: unknown };
  const action = body.action === "remove" ? "removed" : "active";
  const result = await getDB().prepare("UPDATE circle_members SET status=?,updated_at=? WHERE circle_id=? AND uid=? AND role='member' AND status IN ('pending','active')")
    .bind(action, nowIso(), circleId, targetUid).run();
  return Number(result.meta?.changes ?? 0) === 1 ? json(c, { ok: true, status: action }) : fail(c, "Pending member not found.", 404);
}

async function handleCircleMembers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account.", 404);
  const circleId = c.req.param("id");
  const moderator = await circleMember(circleId, auth.uid);
  if (!moderator || moderator.status !== "active" || !["owner", "moderator"].includes(moderator.role)) return fail(c, "Circle moderator access required.", 403);
  const rows = await getDB().prepare(`SELECT m.uid,m.status,m.joined_at,p.full_name,p.photos
    FROM circle_members m LEFT JOIN profiles p ON p.uid=m.uid
    WHERE m.circle_id=? AND m.status='pending' ORDER BY m.joined_at LIMIT 100`).bind(circleId).all<Record<string, unknown>>();
  return json(c, (rows.results || []).map((row) => ({ ...row, photos: safeJson<string[]>(row.photos, []).slice(0, 1) })));
}

async function rsvpEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Event not found.", 404);
  const body = await c.req.json().catch(() => ({})) as { action?: unknown };
  const action = body.action === "cancel" ? "cancel" : "join";
  const db = getDB();
  const event = await db.prepare("SELECT circle_id FROM community_events WHERE id=? AND status='published'").bind(id).first<{ circle_id: string | null }>();
  if (!event) return fail(c, "This event is no longer available.", 404);
  if (event.circle_id) {
    const circle = await db.prepare("SELECT visibility FROM circles WHERE id=? AND status='active'").bind(event.circle_id).first<{ visibility: string }>();
    if (!circle || (circle.visibility === "private" && (await circleMember(event.circle_id, auth.uid))?.status !== "active")) return fail(c, "Join the private circle before RSVPing.", 403);
  }
  if (action === "cancel") {
    await db.prepare("UPDATE event_rsvps SET status='cancelled',updated_at=? WHERE event_id=? AND uid=? AND status IN ('going','waitlisted')")
      .bind(nowIso(), id, auth.uid).run();
    await db.prepare(`UPDATE event_rsvps SET status='going',updated_at=? WHERE event_id=? AND uid=(
      SELECT uid FROM event_rsvps WHERE event_id=? AND status='waitlisted' ORDER BY created_at ASC LIMIT 1
    ) AND (SELECT COUNT(*) FROM event_rsvps WHERE event_id=? AND status IN ('going','checked_in')) < (SELECT capacity FROM community_events WHERE id=?)`)
      .bind(nowIso(), id, id, id, id).run();
    return json(c, { ok: true, status: "cancelled" });
  }
  if (!(await rate(auth.uid, `rsvp:${id}`, 10, 60_000))) return fail(c, "Please wait before updating your RSVP again.", 429);
  const blocked = await db.prepare(`SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=(SELECT host_uid FROM community_events WHERE id=?))
    OR (blocked_uid=? AND blocker_uid=(SELECT host_uid FROM community_events WHERE id=?)) LIMIT 1`).bind(auth.uid, id, auth.uid, id).first();
  if (blocked) return fail(c, "This event is not available.", 404);
  const stamp = nowIso();
  const result = await db.prepare(`INSERT INTO event_rsvps (event_id,uid,status,created_at,updated_at)
    SELECT ?,?,CASE WHEN (SELECT COUNT(*) FROM event_rsvps WHERE event_id=? AND status IN ('going','checked_in')) < e.capacity THEN 'going' ELSE 'waitlisted' END,?,?
    FROM community_events e WHERE e.id=? AND e.status='published' AND e.starts_at > ?
    ON CONFLICT(event_id,uid) DO UPDATE SET status=CASE WHEN event_rsvps.status IN ('going','checked_in') THEN event_rsvps.status
      WHEN (SELECT COUNT(*) FROM event_rsvps WHERE event_id=? AND status IN ('going','checked_in')) < (SELECT capacity FROM community_events WHERE id=?) THEN 'going' ELSE 'waitlisted' END,
      updated_at=excluded.updated_at WHERE event_rsvps.status IN ('cancelled','waitlisted')`)
    .bind(id, auth.uid, id, stamp, stamp, id, stamp, id, id).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "This event has started or is no longer open.", 409);
  const row = await db.prepare("SELECT status FROM event_rsvps WHERE event_id=? AND uid=?").bind(id, auth.uid).first<{ status: string }>();
  return json(c, { ok: true, status: row?.status || "waitlisted" }, row?.status === "waitlisted" ? 202 : 200);
}

async function handleEventChat(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const eventId = c.req.param("id");
  if (!ID_RE.test(eventId) || !(await eventAccess(eventId, auth.uid))) return fail(c, "Join this event to access its chat.", 403);
  const db = getDB();
  if (c.req.method === "GET") {
    const rows = await db.prepare(`SELECT m.id,m.sender_uid,m.content,m.created_at,p.full_name,p.photos FROM event_messages m
      LEFT JOIN profiles p ON p.uid=m.sender_uid LEFT JOIN event_rsvps r ON r.event_id=m.event_id AND r.uid=m.sender_uid
      WHERE m.event_id=? AND (m.sender_uid=? OR r.status IN ('going','checked_in'))
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=? AND b.blocked_uid=m.sender_uid) OR (b.blocker_uid=m.sender_uid AND b.blocked_uid=?))
      ORDER BY m.created_at DESC,m.id DESC LIMIT 100`)
      .bind(eventId, auth.uid, auth.uid, auth.uid).all<Record<string, unknown>>();
    return json(c, (rows.results || []).reverse().map((r) => ({ ...r, photos: safeJson<string[]>(r.photos, []).slice(0, 1) })));
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  const body = await c.req.json().catch(() => ({})) as { content?: unknown };
  const content = cleanText(body.content, 4000);
  if (!content) return fail(c, "Write a message first.");
  if (!(await rate(auth.uid, `event-chat:${eventId}`, 20, 60_000))) return fail(c, "Slow down and try again shortly.", 429);
  const id = crypto.randomUUID(), stamp = nowIso();
  await db.prepare("INSERT INTO event_messages (id,event_id,sender_uid,content,created_at) VALUES (?,?,?,?,?)")
    .bind(id, eventId, auth.uid, content, stamp).run();
  return json(c, { id, event_id: eventId, sender_uid: auth.uid, content, created_at: stamp }, 201);
}

async function handleEventCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const id = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";
  if (!ID_RE.test(id) || token.length < 32 || token.length > 128) return fail(c, "Invalid check-in code.");
  const db = getDB();
  const event = await db.prepare("SELECT checkin_token_hash,status,starts_at,ends_at FROM community_events WHERE id=?").bind(id)
    .first<{ checkin_token_hash: string | null; status: string; starts_at: string; ends_at: string }>();
  const now = Date.now();
  if (!event?.checkin_token_hash || event.status !== "published" || now < Date.parse(event.starts_at) - 30 * 60_000 || now > Date.parse(event.ends_at) + 2 * 60 * 60_000 || !crypto.timingSafeEqual(Buffer.from(sha256(token)), Buffer.from(event.checkin_token_hash))) return fail(c, "Check-in code is invalid or outside the event window.", 403);
  const existing = await db.prepare("SELECT status,checked_in_at FROM event_rsvps WHERE event_id=? AND uid=?").bind(id, auth.uid).first<{ status: string; checked_in_at: string | null }>();
  if (existing?.status === "checked_in") return json(c, { ok: true, alreadyCheckedIn: true, checkedInAt: existing.checked_in_at });
  const updated = await db.prepare("UPDATE event_rsvps SET status='checked_in',checked_in_at=?,updated_at=? WHERE event_id=? AND uid=? AND status='going'")
    .bind(nowIso(), nowIso(), id, auth.uid).run();
  if (Number(updated.meta?.changes ?? 0) !== 1) return fail(c, "A confirmed RSVP is required to check in.", 409);
  await recordGamificationActivity(auth.uid, "event_checkin", id)
    .catch((error) => console.error("gamification event check-in update failed:", error));
  return json(c, { ok: true, checkedInAt: nowIso() });
}

async function handleEventCheckinToken(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const id = c.req.param("id");
  const event = await getDB().prepare("SELECT host_uid,status FROM community_events WHERE id=?").bind(id).first<{ host_uid: string; status: string }>();
  if (!event || event.host_uid !== auth.uid) return fail(c, "Only the event host can create a check-in code.", 403);
  if (event.status !== "published") return fail(c, "Only published events can accept check-ins.", 409);
  const token = crypto.randomBytes(32).toString("base64url");
  await getDB().prepare("UPDATE community_events SET checkin_token_hash=?,updated_at=? WHERE id=?")
    .bind(sha256(token), nowIso(), id).run();
  return json(c, { token, eventId: id, expiresWithEvent: true });
}

async function handleEventInterest(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const eventId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { targetUid?: unknown; choice?: unknown };
  const targetUid = cleanText(body.targetUid, 128);
  if (!ID_RE.test(eventId) || !targetUid || targetUid === auth.uid || !["interested", "pass"].includes(String(body.choice))) return fail(c, "Invalid interest choice.");
  const db = getDB();
  const self = await db.prepare("SELECT status FROM event_rsvps WHERE event_id=? AND uid=?").bind(eventId, auth.uid).first<{ status: string }>();
  const peer = await db.prepare("SELECT status FROM event_rsvps WHERE event_id=? AND uid=?").bind(eventId, targetUid).first<{ status: string }>();
  if (!self || !peer || !["going", "checked_in"].includes(self.status) || !["going", "checked_in"].includes(peer.status)) return fail(c, "Both attendees need an active RSVP.", 403);
  const blocked = await db.prepare("SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
    .bind(auth.uid, targetUid, targetUid, auth.uid).first();
  if (blocked) return fail(c, "This attendee is unavailable.", 404);
  await db.prepare("INSERT INTO event_interest_votes(event_id,from_uid,to_uid,choice,created_at) VALUES(?,?,?,?,?) ON CONFLICT(event_id,from_uid,to_uid) DO UPDATE SET choice=excluded.choice,created_at=excluded.created_at")
    .bind(eventId, auth.uid, targetUid, body.choice, nowIso()).run();
  let matchId: string | null = null;
  let matchLimitReached = false;
  if (body.choice === "interested") {
    const mutual = await db.prepare("SELECT choice FROM event_interest_votes WHERE event_id=? AND from_uid=? AND to_uid=?")
      .bind(eventId, targetUid, auth.uid).first<{ choice: string }>();
    if (mutual?.choice === "interested") {
      matchId = await ensureConversationMatch(auth.uid, targetUid);
      matchLimitReached = !matchId;
    }
  }
  return json(c, { ok: true, mutual: Boolean(matchId), matchId, matchLimitReached });
}

async function handleSpeedDating(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("speed_dating", auth.uid))) return fail(c, "Speed dating is not available for this account yet.", 404);
  const db = getDB(), path = c.req.path;
  if (c.req.method === "POST" && path === "/api/speed-dating") {
    const body = await c.req.json().catch(() => ({})) as { eventId?: unknown; roundSeconds?: unknown };
    const eventId = cleanText(body.eventId, 128);
    const event = await db.prepare("SELECT host_uid,starts_at,status FROM community_events WHERE id=?").bind(eventId).first<{ host_uid: string; starts_at: string; status: string }>();
    if (!event || event.host_uid !== auth.uid || event.status !== "published") return fail(c, "Only the host of a published event can schedule speed dating.", 403);
    const seconds = Math.max(60, Math.min(600, Number.isInteger(body.roundSeconds) ? Number(body.roundSeconds) : 180));
    const id = crypto.randomUUID(), stamp = nowIso();
    await db.prepare("INSERT INTO speed_date_sessions(id,event_id,host_uid,starts_at,round_seconds,status,created_at,updated_at) VALUES(?,?,?,?,?,'scheduled',?,?) ON CONFLICT(event_id) DO NOTHING")
      .bind(id, eventId, auth.uid, event.starts_at, seconds, stamp, stamp).run();
    const session = await db.prepare("SELECT id,event_id,starts_at,round_seconds,status FROM speed_date_sessions WHERE event_id=?").bind(eventId).first();
    return json(c, { session }, 201);
  }
  const sessionId = c.req.param("id");
  if (!sessionId || !ID_RE.test(sessionId)) return fail(c, "Speed dating session not found.", 404);
  const session = await db.prepare("SELECT * FROM speed_date_sessions WHERE id=?").bind(sessionId).first<Record<string, unknown>>();
  if (!session) return fail(c, "Speed dating session not found.", 404);
  if (path.endsWith("/join")) {
    if (!["scheduled", "lobby"].includes(String(session.status))) return fail(c, "This speed dating lobby is closed.", 409);
    const rsvp = await db.prepare("SELECT status FROM event_rsvps WHERE event_id=? AND uid=?").bind(session.event_id, auth.uid).first<{ status: string }>();
    if (!rsvp || !["going", "checked_in"].includes(rsvp.status)) return fail(c, "RSVP for this event before joining speed dating.", 403);
    await db.prepare("INSERT INTO speed_date_participants(session_id,uid,status,joined_at) VALUES(?,?,'joined',?) ON CONFLICT(session_id,uid) DO UPDATE SET status='joined'")
      .bind(sessionId, auth.uid, nowIso()).run();
    return json(c, { ok: true });
  }
  if (path.endsWith("/leave")) {
    await db.prepare("UPDATE speed_date_participants SET status='withdrawn' WHERE session_id=? AND uid=? AND status='joined'")
      .bind(sessionId, auth.uid).run();
    return json(c, { ok: true });
  }
  if (path.endsWith("/start")) {
    if (session.host_uid !== auth.uid) return fail(c, "Only the event host can start a round.", 403);
    if (!["scheduled", "lobby"].includes(String(session.status))) return fail(c, "This session can only be started once.", 409);
    const eventWindow = await db.prepare("SELECT starts_at,ends_at FROM community_events WHERE id=?").bind(session.event_id).first<{ starts_at: string; ends_at: string }>();
    if (!eventWindow || Date.now() < Date.parse(eventWindow.starts_at) - 15 * 60_000 || Date.now() > Date.parse(eventWindow.ends_at)) return fail(c, "Speed dating can start 15 minutes before the event and ends when the event closes.", 409);
    const participants = await db.prepare(`SELECT uid FROM speed_date_participants WHERE session_id=? AND status='joined' ORDER BY joined_at,uid`).bind(sessionId).all<{ uid: string }>();
    const list = (participants.results || []).map((p) => p.uid);
    if (list.length < 2) return fail(c, "At least two participants are needed to start.", 409);
    const roundSeconds = Number(session.round_seconds);
    const startsAt = Date.now();
    const rotation = [...list];
    const rounds: Array<{ round: number; a: string; b: string; start: string; end: string; callId: string }> = [];
    for (let round = 0; round < list.length - 1; round++) {
      const slot = [...rotation];
      if (slot.length % 2) slot.push("__bye__");
      for (let i = 0; i < slot.length / 2; i++) {
        const a = slot[i], b = slot[slot.length - 1 - i];
        if (a === "__bye__" || b === "__bye__") continue;
        const from = startsAt + round * (roundSeconds + 15) * 1000;
        rounds.push({ round: round + 1, a, b, start: new Date(from).toISOString(), end: new Date(from + roundSeconds * 1000).toISOString(), callId: `speedcall_${crypto.randomUUID()}` });
      }
      const tail = rotation.pop()!;
      rotation.splice(1, 0, tail);
    }
    await db.prepare("DELETE FROM speed_date_rounds WHERE session_id=?").bind(sessionId).run();
    if (rounds.length) await db.batch(rounds.map((r) => db.prepare("INSERT INTO speed_date_rounds(session_id,round_no,uid_a,uid_b,starts_at,ends_at,status,call_match_id) VALUES(?,?,?,?,?,?,'scheduled',?)")
      .bind(sessionId, r.round, r.a, r.b, r.start, r.end, r.callId)));
    await db.prepare("UPDATE speed_date_sessions SET status='active',current_round=1,round_started_at=?,updated_at=? WHERE id=? AND status IN ('scheduled','lobby')")
      .bind(new Date(startsAt).toISOString(), nowIso(), sessionId).run();
    return json(c, { ok: true, participantCount: list.length, roundCount: list.length - 1, rounds: rounds.length });
  }
  if (path.endsWith("/vote")) {
    const body = await c.req.json().catch(() => ({})) as { round?: unknown; choice?: unknown };
    const round = Number(body.round);
    if (!Number.isInteger(round) || round < 1 || !["interested", "pass"].includes(String(body.choice))) return fail(c, "Invalid round choice.");
    const pair = await db.prepare("SELECT uid_a,uid_b,starts_at,ends_at,call_match_id FROM speed_date_rounds WHERE session_id=? AND round_no=? AND (uid_a=? OR uid_b=?) LIMIT 1")
      .bind(sessionId, round, auth.uid, auth.uid).first<{ uid_a: string; uid_b: string; starts_at: string; ends_at: string; call_match_id: string | null }>();
    if (!pair || Date.now() < Date.parse(pair.starts_at) || Date.now() > Date.parse(pair.ends_at) + 15 * 60_000) return fail(c, "This round is not open for a decision.", 409);
    await db.prepare("INSERT OR IGNORE INTO speed_date_votes(session_id,round_no,uid,choice,created_at) VALUES(?,?,?,?,?)")
      .bind(sessionId, round, auth.uid, body.choice, nowIso()).run();
    const myVote = await db.prepare("SELECT choice FROM speed_date_votes WHERE session_id=? AND round_no=? AND uid=?")
      .bind(sessionId, round, auth.uid).first<{ choice: string }>();
    if (myVote?.choice !== body.choice) return fail(c, "Your choice for this round is already locked.", 409);
    const partnerUid = pair.uid_a === auth.uid ? pair.uid_b : pair.uid_a;
    const votes = await db.prepare("SELECT uid,choice FROM speed_date_votes WHERE session_id=? AND round_no=? AND uid IN (?,?)")
      .bind(sessionId, round, auth.uid, partnerUid).all<{ uid: string; choice: string }>();
    const mutual = (votes.results || []).length === 2 && votes.results!.every((v) => v.choice === "interested");
    let matchId: string | null = null;
    let matchLimitReached = false;
    if (mutual) {
      const blocked = await db.prepare("SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
        .bind(auth.uid, partnerUid, partnerUid, auth.uid).first();
      if (!blocked) {
        matchId = await ensureConversationMatch(auth.uid, partnerUid);
        matchLimitReached = !matchId;
      }
    }
    return json(c, { ok: true, mutual: Boolean(matchId), matchId, matchLimitReached, waitingForPartner: body.choice === "interested" && (votes.results || []).length < 2 });
  }
  const participant = await db.prepare("SELECT status FROM speed_date_participants WHERE session_id=? AND uid=?").bind(sessionId, auth.uid).first<{ status: string }>();
  if (!participant || participant.status !== "joined") return fail(c, "Join this session to see round details.", 403);
  const roundRows = await db.prepare(`SELECT r.round_no,r.uid_a,r.uid_b,r.starts_at,r.ends_at,r.status,r.call_match_id,
      a.full_name AS name_a,a.photos AS photos_a,b.full_name AS name_b,b.photos AS photos_b
      FROM speed_date_rounds r LEFT JOIN profiles a ON a.uid=r.uid_a LEFT JOIN profiles b ON b.uid=r.uid_b
      WHERE r.session_id=? AND (r.uid_a=? OR r.uid_b=?) ORDER BY r.round_no LIMIT 30`).bind(sessionId, auth.uid, auth.uid).all<Record<string, unknown>>();
  return json(c, { session: { id: session.id, eventId: session.event_id, startsAt: session.starts_at, roundSeconds: session.round_seconds, status: session.status }, rounds: roundRows.results || [] });
}

async function handleCompatibilityFeedback(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (c.req.method === "GET") {
    const targetUid = cleanText(c.req.query("targetUid"), 128);
    if (!targetUid || targetUid === auth.uid) return fail(c, "Invalid profile.");
    const row = await getDB().prepare("SELECT feedback,reason_code,created_at FROM compatibility_feedback WHERE uid=? AND target_uid=?")
      .bind(auth.uid, targetUid).first<Record<string, unknown>>();
    return json(c, row || { feedback: null, reason_code: null });
  }
  const body = await c.req.json().catch(() => ({})) as { targetUid?: unknown; feedback?: unknown; reasonCode?: unknown };
  const targetUid = cleanText(body.targetUid, 128);
  if (!targetUid || targetUid === auth.uid || !["useful", "not_useful"].includes(String(body.feedback))) return fail(c, "Invalid compatibility feedback.");
  const profile = await getDB().prepare("SELECT uid FROM profiles WHERE uid=? AND incognito=0 AND moderation_status!='banned'").bind(targetUid).first();
  if (!profile) return fail(c, "Profile not found.", 404);
  const reason = cleanText(body.reasonCode, 40);
  if (reason && !["shared_interests", "intent", "values", "distance", "age", "other"].includes(reason)) return fail(c, "Invalid feedback reason.");
  await getDB().prepare("INSERT INTO compatibility_feedback(uid,target_uid,feedback,reason_code,created_at) VALUES(?,?,?,?,?) ON CONFLICT(uid,target_uid) DO UPDATE SET feedback=excluded.feedback,reason_code=excluded.reason_code,created_at=excluded.created_at")
    .bind(auth.uid, targetUid, body.feedback, reason, nowIso()).run();
  return json(c, { ok: true });
}

async function handlePrivacy(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const row = await db.prepare("SELECT discoverable,location_visibility,chat_retention_days,updated_at FROM user_privacy_preferences WHERE uid=?").bind(auth.uid).first<Record<string, unknown>>();
    const sessions = await db.prepare("SELECT device_id,platform,first_seen,last_seen FROM profile_devices WHERE uid=? ORDER BY last_seen DESC LIMIT 25").bind(auth.uid).all<Record<string, unknown>>().catch(() => ({ results: [] }));
    return json(c, { preferences: row || { discoverable: 1, location_visibility: "city", chat_retention_days: 365 }, sessions: sessions.results || [] });
  }
  if (!(await rate(auth.uid, "privacy-update", 20, 60 * 60_000))) return fail(c, "Privacy settings are being changed too often. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const discoverable = body.discoverable === false ? 0 : 1;
  const location = ["hidden", "city", "approximate"].includes(String(body.locationVisibility)) ? String(body.locationVisibility) : "city";
  const retention = Math.max(30, Math.min(3650, Number.isInteger(body.chatRetentionDays) ? Number(body.chatRetentionDays) : 365));
  await db.batch([
    db.prepare("INSERT INTO user_privacy_preferences(uid,discoverable,location_visibility,chat_retention_days,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET discoverable=excluded.discoverable,location_visibility=excluded.location_visibility,chat_retention_days=excluded.chat_retention_days,updated_at=excluded.updated_at")
      .bind(auth.uid, discoverable, location, retention, nowIso()),
    db.prepare(`UPDATE messages SET expires_at=CASE WHEN ?>=3650 THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%fZ',timestamp,'+' || ? || ' days') END
      WHERE sender_uid=? AND julianday(timestamp) IS NOT NULL`)
      .bind(retention, retention, auth.uid),
  ]);
  await notifyMessageRetentionChanged(auth.uid).catch((error) => console.warn("chat retention cache refresh failed:", error instanceof Error ? error.name : "unknown"));
  return json(c, { ok: true, preferences: { discoverable: Boolean(discoverable), location_visibility: location, chat_retention_days: retention } });
}

async function revokeAllSessions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const now = nowIso();
  const db = getDB();
  const result = await db.prepare("UPDATE profiles SET token_version=COALESCE(token_version,0)+1,updated_at=? WHERE uid=?")
    .bind(now, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Account not found.", 404);
  await db.prepare("UPDATE user_sessions SET revoked_at=? WHERE uid=? AND revoked_at IS NULL").bind(now, auth.uid).run().catch(() => {});
  revokeLiveSessions([auth.uid], "member_signed_out_everywhere");
  return json(c, { ok: true, reauthenticate: true });
}

async function handleTickets(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB(), ticketId = c.req.param("id");
  if (c.req.method === "GET") {
    if (ticketId) {
      const ticket = await db.prepare("SELECT id,category,subject,status,priority,created_at,updated_at,resolved_at FROM support_tickets WHERE id=? AND uid=?").bind(ticketId, auth.uid).first<Record<string, unknown>>();
      if (!ticket) return fail(c, "Ticket not found.", 404);
      const rows = await db.prepare("SELECT author_role,message,attachments_json,created_at FROM support_ticket_messages WHERE ticket_id=? ORDER BY created_at ASC LIMIT 200").bind(ticketId).all<{
        author_role: string;
        message: string;
        attachments_json?: string;
        created_at: string;
      }>();
      const messages = (rows.results || []).map((row) => ({
        author_role: row.author_role,
        message: row.message,
        created_at: row.created_at,
        attachments: safeJson<string[]>(row.attachments_json, []).filter((url) => typeof url === "string" && url.length > 0),
      }));
      return json(c, { ticket, messages });
    }
    const rows = await db.prepare("SELECT id,category,subject,status,priority,created_at,updated_at,resolved_at FROM support_tickets WHERE uid=? ORDER BY updated_at DESC LIMIT 100")
      .bind(auth.uid).all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  // Members may close their own ticket out at any point. Replying reopens it,
  // so closing needs no confirmation dialog.
  if (body.action === "close") {
    if (!ticketId) return fail(c, "Ticket not found.", 404);
    const ticket = await db.prepare("SELECT status FROM support_tickets WHERE id=? AND uid=?").bind(ticketId, auth.uid)
      .first<{ status: string }>();
    if (!ticket) return fail(c, "Ticket not found.", 404);
    if (ticket.status === "closed") return json(c, { ok: true, status: "closed", alreadyClosed: true });
    const stamp = nowIso();
    await db.prepare("UPDATE support_tickets SET status='closed',updated_at=?,resolved_at=COALESCE(resolved_at,?) WHERE id=? AND uid=?")
      .bind(stamp, stamp, ticketId, auth.uid).run();
    await audit(auth.uid, "member", "support_ticket_close", "ticket", ticketId, "");
    return json(c, { ok: true, status: "closed" });
  }
  const message = cleanText(body.message, 8000);
  if (!message) return fail(c, "Add a message to your ticket.");
  const attachments = cleanSupportAttachments(body.attachments, auth.uid);
  const attachmentsJson = JSON.stringify(attachments);
  if (ticketId) {
    const ticket = await db.prepare("SELECT status FROM support_tickets WHERE id=? AND uid=?").bind(ticketId, auth.uid).first<{ status: string }>();
    if (!ticket || ["closed", "resolved"].includes(ticket.status)) return fail(c, "This ticket is closed. Open a new ticket if you still need help.", 409);
    await db.batch([
      db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,author_uid,author_role,message,attachments_json,created_at) VALUES(?,?,?,'member',?,?,?)").bind(crypto.randomUUID(), ticketId, auth.uid, message, attachmentsJson, nowIso()),
      db.prepare("UPDATE support_tickets SET status='waiting_support',updated_at=? WHERE id=? AND uid=?").bind(nowIso(), ticketId, auth.uid),
    ]);
    return json(c, { ok: true });
  }
  if (!(await rate(auth.uid, "ticket-create", 5, 86_400_000))) return fail(c, "Ticket limit reached. Please continue an existing ticket.", 429);
  const subject = cleanText(body.subject, 160);
  const category = ["account", "billing", "safety", "bug", "other"].includes(String(body.category)) ? String(body.category) : "other";
  if (subject.length < 3) return fail(c, "Enter a short ticket subject.");
  const id = crypto.randomUUID(), stamp = nowIso();
  await db.batch([
    db.prepare("INSERT INTO support_tickets(id,uid,category,subject,status,priority,created_at,updated_at) VALUES(?,?,?,?,'open','normal',?,?)").bind(id, auth.uid, category, subject, stamp, stamp),
    db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,author_uid,author_role,message,attachments_json,created_at) VALUES(?,?,?,'member',?,?,?)").bind(crypto.randomUUID(), id, auth.uid, message, attachmentsJson, stamp),
  ]);
  return json(c, { id, category, subject, status: "open", priority: "normal", created_at: stamp }, 201);
}

async function handleAdminFlags(c: Ctx): Promise<Response> {
  const auth = await requireAdmin(c, c.req.method !== "GET");
  if (!auth) return fail(c, "Admin access required.", 403);
  const db = getDB();
  if (c.req.method === "GET") {
    const rows = await db.prepare("SELECT key,description,enabled,rollout_percent,rules_json,revision,updated_by,updated_at FROM platform_feature_flags ORDER BY key").all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const key = cleanText(body.key, 80).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(key)) return fail(c, "Flag keys must be stable lowercase identifiers.");
  if (typeof body.enabled !== "boolean" || !Number.isInteger(body.rolloutPercent) ||
      Number(body.rolloutPercent) < 0 || Number(body.rolloutPercent) > 100) return fail(c, "Invalid flag state or rollout percentage.");
  const description = cleanText(body.description, 500);
  if (body.rules !== undefined && (!body.rules || typeof body.rules !== "object" || Array.isArray(body.rules) ||
      JSON.stringify(body.rules).length > 2000)) return fail(c, "Invalid flag rules.");
  if (body.expectedRevision !== undefined && (!Number.isInteger(body.expectedRevision) || Number(body.expectedRevision) < 0))
    return fail(c, "Invalid flag revision.");
  try {
    const flag = savePlatformFlag({
      key, description: body.description === undefined ? undefined : description,
      enabled: body.enabled, rolloutPercent: Number(body.rolloutPercent),
      rules: body.rules as Record<string, unknown> | undefined,
      createOnly: body.createOnly === true,
      expectedRevision: body.expectedRevision as number | undefined, actor: auth.uid, reason: cleanText(body.reason, 500),
    });
    await audit(auth.uid, auth.role, "feature_flag_update", "feature_flag", key, JSON.stringify({ revision: flag.revision }));
    return json(c, { ok: true, key, enabled: Boolean(flag.enabled), rolloutPercent: flag.rollout_percent, revision: flag.revision });
  } catch (error) {
    if (error instanceof FlagRevisionConflict) return fail(c, error.message, 409);
    throw error;
  }
}

async function handleFlagHistory(c: Ctx): Promise<Response> {
  const auth = await requireAdmin(c, c.req.method !== "GET");
  if (!auth) return fail(c, "Admin access required.", 403);
  const key = c.req.param("key");
  if (!/^[a-z0-9][a-z0-9._-]{1,79}$/.test(key)) return fail(c, "Invalid flag key.");
  if (c.req.method === "GET") return json(c, { changes: platformFlagHistory(key) });
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const reason = cleanText(body.reason, 500);
  if (!reason || !Number.isInteger(body.revision) || Number(body.revision) < 0 ||
      !Number.isInteger(body.expectedRevision) || Number(body.expectedRevision) < 0)
    return fail(c, "A revision, current revision and reason are required.");
  try {
    const flag = savePlatformFlag({ key, actor: auth.uid, reason, restoreRevision: Number(body.revision),
      expectedRevision: Number(body.expectedRevision) });
    await audit(auth.uid, auth.role, "feature_flag_restore", "feature_flag", key,
      JSON.stringify({ fromRevision: body.revision, revision: flag.revision, reason }));
    return json(c, { ok: true, revision: flag.revision });
  } catch (error) {
    if (error instanceof FlagRevisionConflict) return fail(c, error.message, 409);
    if (error instanceof RangeError) return fail(c, error.message, 404);
    throw error;
  }
}

async function handleExperiments(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const adminPath = c.req.path.startsWith("/api/admin/");
  if (c.req.method === "GET" && !adminPath) {
    const rows = await getDB().prepare("SELECT id,name,feature_key,variants_json,primary_metric,status,starts_at,ends_at FROM platform_experiments WHERE status='running' AND (starts_at IS NULL OR starts_at<=?) AND (ends_at IS NULL OR ends_at>?) ORDER BY created_at DESC LIMIT 100")
      .bind(nowIso(), nowIso()).all<Record<string, unknown>>();
    const assignments = [];
    for (const row of rows.results || []) {
      if (!(await featureEnabled(String(row.feature_key || ""), auth.uid))) continue;
      const variants = safeJson<Array<{ name?: string; weight?: number }>>(row.variants_json, []);
      if (!variants.length || variants.some((v) => !v.name || typeof v.weight !== "number" || v.weight <= 0)) continue;
      const existing = await getDB().prepare("SELECT variant FROM platform_experiment_assignments WHERE experiment_id=? AND uid=?").bind(row.id, auth.uid).first<{ variant: string }>();
      let variant = existing?.variant;
      if (!variant) {
        const digest = crypto.createHash("sha256").update(`${row.id}:${auth.uid}`).digest();
        const position = digest.readUInt32BE(0) % variants.reduce((sum, v) => sum + Number(v.weight), 0);
        let cursor = 0;
        variant = variants.find((v) => { cursor += Number(v.weight); return position < cursor; })?.name;
        if (!variant) continue;
        await getDB().prepare("INSERT OR IGNORE INTO platform_experiment_assignments(experiment_id,uid,variant,assigned_at) VALUES(?,?,?,?)")
          .bind(row.id, auth.uid, variant, nowIso()).run();
      }
      assignments.push({ experimentId: row.id, featureKey: row.feature_key, variant });
    }
    return json(c, assignments);
  }
  if (c.req.method === "GET" && adminPath) {
    const admin = await requireAdmin(c);
    if (!admin) return fail(c, "Admin access required.", 403);
    const [experiments, metrics] = await Promise.all([
      getDB().prepare(`SELECT e.id,e.name,e.feature_key,e.variants_json,e.primary_metric,e.status,e.starts_at,e.ends_at,e.created_at,
        (SELECT COUNT(*) FROM platform_experiment_assignments a WHERE a.experiment_id=e.id) AS assigned,
        (SELECT COUNT(*) FROM experiment_events x WHERE x.experiment_id=e.id AND x.event_key=e.primary_metric) AS primary_events
        FROM platform_experiments e ORDER BY e.created_at DESC LIMIT 100`).all<Record<string, unknown>>(),
      getDB().prepare(`SELECT experiment_id,variant,event_key,COUNT(*) AS count FROM experiment_events
        WHERE experiment_id IS NOT NULL AND datetime(created_at) >= datetime('now','-30 days') GROUP BY experiment_id,variant,event_key ORDER BY experiment_id,event_key,variant`).all<Record<string, unknown>>(),
    ]);
    return json(c, { experiments: experiments.results || [], metrics30d: metrics.results || [] });
  }
  const admin = await requireAdmin(c, true);
  if (!admin) return fail(c, "Admin access required.", 403);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const id = typeof body.id === "string" && ID_RE.test(body.id) ? body.id : crypto.randomUUID();
  const name = cleanText(body.name, 120), featureKey = cleanText(body.featureKey, 80), metric = cleanText(body.primaryMetric, 80);
  const variants = Array.isArray(body.variants) ? body.variants : [];
  if (name.length < 3 || !/^[a-z0-9][a-z0-9._-]{1,79}$/.test(featureKey) || !/^[a-z0-9_]{2,80}$/.test(metric) || variants.length < 2 || variants.length > 6) return fail(c, "Provide a name, feature key, primary metric and 2–6 weighted variants.");
  const normalized = variants.map((v) => ({ name: cleanText((v as Record<string, unknown>)?.name, 32), weight: Number((v as Record<string, unknown>)?.weight) }));
  if (normalized.some((v) => !/^[a-zA-Z0-9_-]{1,32}$/.test(v.name) || !Number.isInteger(v.weight) || v.weight < 1 || v.weight > 100)) return fail(c, "Variant names and weights are invalid.");
  const status = ["draft", "running", "paused", "completed"].includes(String(body.status)) ? String(body.status) : "draft";
  await getDB().prepare(`INSERT INTO platform_experiments(id,name,feature_key,variants_json,primary_metric,status,starts_at,ends_at,created_by,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,feature_key=excluded.feature_key,variants_json=excluded.variants_json,primary_metric=excluded.primary_metric,status=excluded.status,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_at=excluded.updated_at`)
    .bind(id, name, featureKey, JSON.stringify(normalized), metric, status, typeof body.startsAt === "string" ? body.startsAt : null, typeof body.endsAt === "string" ? body.endsAt : null, admin.uid, nowIso(), nowIso()).run();
  await audit(admin.uid, admin.role, "experiment_upsert", "experiment", id, JSON.stringify({ status, featureKey }));
  return json(c, { ok: true, id, status }, 201);
}

async function handleAdminTrust(c: Ctx): Promise<Response> {
  const auth = await requireAdmin(c, c.req.method !== "GET");
  if (!auth) return fail(c, "Admin access required.", 403);
  const db = getDB();
  if (c.req.method === "GET") {
    if (c.req.query("ticketQueue") === "1") {
      if (auth.role !== "owner" && auth.role !== "admin") return fail(c, "Support access required.", 403);
      const requestedOffset = Number(c.req.query("offset") || 0);
      const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
      const rows = await db.prepare(`SELECT id,uid,category,subject,status,priority,updated_at
        FROM support_tickets WHERE status IN ('open','waiting_support')
        ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,updated_at,id
        LIMIT 51 OFFSET ?`).bind(offset).all<Record<string, unknown>>();
      const tickets = rows.results || [];
      return json(c, { tickets: tickets.slice(0, 50), nextOffset: tickets.length > 50 ? offset + 50 : null });
    }
    const ticketId = c.req.query("ticketId");
    if (ticketId) {
      if (auth.role !== "owner" && auth.role !== "admin") return fail(c, "Support access required.", 403);
      if (!ID_RE.test(ticketId)) return fail(c, "Invalid ticket identifier.");
      const ticket = await db.prepare("SELECT id,uid,category,subject,status,priority,created_at,updated_at FROM support_tickets WHERE id=?")
        .bind(ticketId).first<Record<string, unknown>>();
      if (!ticket) return fail(c, "Ticket not found.", 404);
      const requestedOffset = Number(c.req.query("offset") || 0);
      const offset = Number.isSafeInteger(requestedOffset) && requestedOffset >= 0 ? requestedOffset : 0;
      const [messages, count] = await Promise.all([
        db.prepare(`SELECT id,author_role,message,created_at FROM support_ticket_messages
          WHERE ticket_id=? ORDER BY created_at ASC,id ASC LIMIT 50 OFFSET ?`).bind(ticketId, offset).all<Record<string, unknown>>(),
        db.prepare("SELECT COUNT(*) AS total FROM support_ticket_messages WHERE ticket_id=?").bind(ticketId).first<{ total: number }>(),
      ]);
      const nextOffset = offset + (messages.results || []).length;
      return json(c, { ticket, messages: messages.results || [], nextOffset: nextOffset < Number(count?.total ?? 0) ? nextOffset : null });
    }
    const [signals, reports, appeals, tickets, metrics, recentRuns, auditRows, verifications] = await Promise.all([
      db.prepare(`SELECT s.id,s.uid,s.source,s.signal_code,s.severity,s.evidence_hash,s.status,s.created_at,p.full_name,
        (SELECT COUNT(*) FROM moderation_signals x WHERE x.uid=s.uid AND x.status='open') AS repeat_signals
        FROM moderation_signals s LEFT JOIN profiles p ON p.uid=s.uid WHERE s.status='open' ORDER BY s.severity DESC,s.created_at ASC LIMIT 100`).all<Record<string, unknown>>(),
      db.prepare("SELECT id,reporter_uid,reported_uid,reason,details,status,created_at FROM reports WHERE status='open' ORDER BY created_at LIMIT 100").all<Record<string, unknown>>(),
      db.prepare("SELECT id,uid,reason,status,created_at FROM appeals WHERE status='open' ORDER BY created_at LIMIT 100").all<Record<string, unknown>>(),
      db.prepare("SELECT id,uid,category,subject,status,priority,updated_at FROM support_tickets WHERE status IN ('open','waiting_support') ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,updated_at LIMIT 100").all<Record<string, unknown>>(),
      db.prepare(`SELECT (SELECT COUNT(*) FROM reports WHERE datetime(created_at) >= datetime('now','-30 days')) AS reports_30d,
        (SELECT COUNT(*) FROM reports WHERE status='dismissed' AND datetime(resolved_at) >= datetime('now','-30 days')) AS dismissed_30d,
        (SELECT COUNT(*) FROM appeals WHERE datetime(created_at) >= datetime('now','-30 days')) AS appeals_30d,
        (SELECT COUNT(*) FROM appeals WHERE status!='open' AND resolved_at IS NOT NULL AND julianday(resolved_at)-julianday(created_at)<=3) AS appeals_sla_72h,
        (SELECT COUNT(*) FROM community_events WHERE datetime(starts_at) >= datetime('now','-30 days')) AS events_30d,
        (SELECT COUNT(*) FROM speed_date_votes WHERE datetime(created_at) >= datetime('now','-30 days')) AS speed_votes_30d`).first<Record<string, number>>(),
      db.prepare("SELECT id,worker,started_at,finished_at,status,processed,error_code,details_json FROM ecosystem_job_runs ORDER BY started_at DESC LIMIT 25").all<Record<string, unknown>>(),
      db.prepare("SELECT id,actor_uid,action,target_type,target_id,reason,created_at FROM moderation_audit ORDER BY created_at DESC LIMIT 50").all<Record<string, unknown>>(),
      db.prepare(`SELECT v.id,v.uid,v.kind,v.status,v.created_at,p.full_name FROM profile_verification_requests v
        LEFT JOIN profiles p ON p.uid=v.uid WHERE v.status='pending' ORDER BY v.created_at LIMIT 100`).all<Record<string, unknown>>(),
    ]);
    return json(c, { role: auth.role, signals: signals.results || [], reports: reports.results || [], appeals: appeals.results || [], tickets: tickets.results || [], verifications: verifications.results || [], metrics, jobs: recentRuns.results || [], audit: auditRows.results || [] });
  }
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const action = cleanText(body.action, 32), id = cleanText(body.id, 128), status = cleanText(body.status, 32);
  if (!ID_RE.test(id)) return fail(c, "Invalid case identifier.");
  if (action === "signal") {
    if (!Number.isInteger(body.severity) || Number(body.severity) < 1 || Number(body.severity) > 5) return fail(c, "Severity must be 1–5.");
    const row = await db.prepare("SELECT uid,status FROM moderation_signals WHERE id=?").bind(id).first<{ uid: string; status: string }>();
    if (!row || row.status !== "open") return fail(c, "Open signal not found.", 404);
    const next = status === "dismissed" ? "dismissed" : status === "actioned" ? "actioned" : "reviewed";
    await db.prepare("UPDATE moderation_signals SET status=?,reviewed_by=?,reviewed_at=? WHERE id=? AND status='open'")
      .bind(next, auth.uid, nowIso(), id).run();
    await audit(auth.uid, auth.role, "moderation_signal_review", "signal", id, cleanText(body.note, 500));
    return json(c, { ok: true, status: next, automaticBan: false });
  }
  if (action === "report") {
    if (!/^\d+$/.test(id) || !["reviewed", "dismissed", "actioned"].includes(status)) return fail(c, "Invalid report decision.");
    const result = await db.prepare("UPDATE reports SET status=?,resolved_by=?,resolved_at=? WHERE id=? AND status='open'")
      .bind(status, auth.uid, nowIso(), Number(id)).run();
    if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Open report not found.", 404);
    await audit(auth.uid, auth.role, "report_review", "report", id, cleanText(body.note, 500));
    return json(c, { ok: true, status });
  }
  if (action === "ticket") {
    if (!/^\d+$/.test(id) && !ID_RE.test(id)) return fail(c, "Invalid ticket identifier.");
    const reply = cleanText(body.message, 8000);
    const next = ["waiting_user", "waiting_support", "resolved", "closed", "open"].includes(status) ? status : "waiting_user";
    const ticket = await db.prepare("SELECT uid FROM support_tickets WHERE id=?").bind(id).first<{ uid: string }>();
    if (!ticket) return fail(c, "Ticket not found.", 404);
    const stamp = nowIso();
    const detail = JSON.stringify({ status: next });
    const statements = [
      db.prepare("UPDATE support_tickets SET status=?,updated_at=?,resolved_at=CASE WHEN ?='resolved' THEN ? ELSE NULL END WHERE id=?")
        .bind(next, stamp, next, stamp, id),
      db.prepare("INSERT INTO admin_audit_log (actor_uid,actor_role,action,target_type,target_id,detail,created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(auth.uid, auth.role, "support_ticket_update", "ticket", id, detail, stamp),
      db.prepare("INSERT INTO moderation_audit (id,actor_uid,action,target_type,target_id,reason,created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), auth.uid, "support_ticket_update", "ticket", id, detail, stamp),
    ];
    if (reply) {
      const messageId = crypto.randomUUID();
      statements.push(db.prepare("INSERT INTO support_ticket_messages(id,ticket_id,author_uid,author_role,message,created_at) VALUES(?,?,?,'support',?,?)")
        .bind(messageId, id, auth.uid, reply, stamp));
      // Pending-deletion members cannot open the inbox. Queue their staff reply
      // for transactional email in the same commit as the reply.
      statements.push(db.prepare(`INSERT OR IGNORE INTO durable_jobs
        (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
        SELECT ?,'notification_email',?,'queued',0,5,?,?,? FROM profiles
        WHERE uid=? AND deletion_scheduled_at IS NOT NULL AND email IS NOT NULL AND email!=''`)
        .bind(`support-reply:${messageId}`, JSON.stringify({ kind: "support_reply", toUid: ticket.uid, supportMessageId: messageId }),
          stamp, stamp, stamp, ticket.uid));
    }
    await db.batch(statements);
    return json(c, { ok: true, status: next });
  }
  if (action === "appeal") {
    const appealStatus = status === "granted" ? "resolved" : status === "denied" ? "dismissed" : status;
    if (!["resolved", "dismissed"].includes(appealStatus)) return fail(c, "Resolve or dismiss the appeal after review.");
    const decision = body.decision === "ban" ? "ban" : appealStatus === "resolved" ? "unban" : "reviewed";
    const appeal = await db.prepare("SELECT uid FROM appeals WHERE id=? AND status='open'").bind(id).first<{ uid: string | null }>();
    if (!appeal) return fail(c, "Open appeal not found.", 404);
    const reply = cleanText(body.message, 2000);
    await db.prepare("UPDATE appeals SET status=?,action=?,admin_reply=?,updated_at=?,resolved_at=? WHERE id=? AND status='open'")
      .bind(appealStatus, decision, reply, nowIso(), nowIso(), id).run();
    if (appeal.uid && decision === "unban") await db.prepare("UPDATE profiles SET moderation_status='clear',updated_at=? WHERE uid=?")
      .bind(nowIso(), appeal.uid).run();
    if (appeal.uid && decision === "ban") {
      await db.prepare("UPDATE profiles SET moderation_status='banned',updated_at=? WHERE uid=?")
        .bind(nowIso(), appeal.uid).run();
      revokeLiveSessions([appeal.uid], "account_suspended");
    }
    await audit(auth.uid, auth.role, "appeal_review", "appeal", id, JSON.stringify({ status: appealStatus, decision, reply: Boolean(reply) }));
    return json(c, { ok: true, status: appealStatus, decision });
  }
  if (action === "verification") {
    const next = status === "verified" ? "verified" : status === "rejected" ? "rejected" : "pending";
    const result = await db.prepare("UPDATE profile_verification_requests SET status=?,reviewer_uid=?,reviewer_note=?,updated_at=? WHERE id=? AND status='pending'")
      .bind(next, auth.uid, cleanText(body.note, 500), nowIso(), id).run();
    if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Pending verification request not found.", 404);
    const request = await db.prepare("SELECT uid,kind FROM profile_verification_requests WHERE id=?").bind(id).first<{ uid: string; kind: string }>();
    if (next === "verified" && request?.kind === "selfie_challenge") await db.prepare("UPDATE profiles SET verified_photo=1,verified='verified',updated_at=? WHERE uid=?").bind(nowIso(), request.uid).run();
    await audit(auth.uid, auth.role, "profile_verification_review", "verification", id, JSON.stringify({ status: next, note: cleanText(body.note, 500) }));
    return json(c, { ok: true, status: next });
  }
  return fail(c, "Unknown case action.");
}

async function handleReliability(c: Ctx): Promise<Response> {
  const auth = await requireAdmin(c, c.req.method !== "GET");
  if (!auth) return fail(c, "Admin access required.", 403);
  const db = getDB();
  if (c.req.method === "POST") {
    const body = await c.req.json().catch(() => ({})) as { id?: unknown; action?: unknown };
    const id = typeof body.id === "string" ? body.id : "";
    if (body.action !== "retry" || !/^[A-Za-z0-9_:-]{3,256}$/.test(id)) return fail(c, "Invalid queue action.");
    if (retryDurableJobs(id) !== 1) return fail(c, "This job is unavailable for retry.", 409);
    await audit(auth.uid, auth.role, "durable_job_retry", "job", id);
    return json(c, { ok: true, status: "queued" });
  }
  const [queue, failed, runs, migrations] = await Promise.all([
    db.prepare("SELECT status,COUNT(*) AS count FROM durable_jobs GROUP BY status").all<{ status: string; count: number }>(),
    db.prepare(`SELECT id,kind,attempts,max_attempts,run_at,last_error,updated_at,
      CASE WHEN ${RETRYABLE_JOB_SQL} THEN 1 ELSE 0 END AS retryable
      FROM durable_jobs WHERE status IN ('failed','dead') ORDER BY updated_at DESC LIMIT 50`).all<Record<string, unknown>>(),
    db.prepare("SELECT id,worker,started_at,finished_at,status,processed,error_code,details_json FROM ecosystem_job_runs ORDER BY started_at DESC LIMIT 50").all<Record<string, unknown>>(),
    db.prepare("SELECT name,applied_at FROM _cf_migrations ORDER BY name DESC LIMIT 10").all<Record<string, unknown>>(),
  ]);
  return json(c, { role: auth.role, queue: queue.results || [], failed: failed.results || [], runs: runs.results || [], migrations: migrations.results || [], providerConfiguration: { mail: Boolean(process.env.RESEND_API_KEY), translation: Boolean(process.env.GOOGLE_TRANSLATE_API_KEY), speech: Boolean(process.env.GOOGLE_SPEECH_API_KEY), calendarExport: true, mapsLinks: true, ticketLinks: true, crm: false } });
}

async function handleVerification(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (c.req.method === "GET") {
    const rows = await getDB().prepare("SELECT id,kind,status,reviewer_note,created_at,updated_at FROM profile_verification_requests WHERE uid=? ORDER BY created_at DESC LIMIT 20")
      .bind(auth.uid).all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  const body = await c.req.json().catch(() => ({})) as { kind?: unknown; challenge?: unknown };
  const kind = body.kind === "detail_review" ? "detail_review" : "selfie_challenge";
  if (!(await rate(auth.uid, "verification-request", 3, 86_400_000))) return fail(c, "You have reached the daily verification request limit.", 429);
  const pending = await getDB().prepare("SELECT id FROM profile_verification_requests WHERE uid=? AND kind=? AND status='pending'")
    .bind(auth.uid, kind).first();
  if (pending) return json(c, { ok: true, id: (pending as { id: string }).id, status: "pending" });
  // This is a review request, never an automatic badge. No biometric selfie is
  // uploaded or retained by this endpoint; an enabled review provider is
  // required before a selfie challenge can be offered as a verified check.
  if (kind === "selfie_challenge") return fail(c, "Selfie verification is unavailable until a liveness provider and reviewer workflow are deployed.", 503);
  const challenge = crypto.randomBytes(18).toString("base64url");
  const id = crypto.randomUUID(), stamp = nowIso();
  await getDB().prepare("INSERT INTO profile_verification_requests(id,uid,kind,challenge,status,created_at,updated_at) VALUES(?,?,?,?,'pending',?,?)")
    .bind(id, auth.uid, kind, sha256(challenge), stamp, stamp).run();
  return json(c, { ok: true, id, status: "pending", challenge }, 201);
}

async function handleContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const rows = await db.prepare("SELECT id,name,email,accepted_at,created_at FROM trusted_contacts WHERE owner_uid=? AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 20")
      .bind(auth.uid).all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  const body = await c.req.json().catch(() => ({})) as { name?: unknown; email?: unknown; contactName?: unknown; contactEmail?: unknown };
  const name = cleanText(body.name ?? body.contactName, 80), email = cleanText(body.email ?? body.contactEmail, 254).toLowerCase();
  if (name.length < 1 || !EMAIL_RE.test(email) || email === (auth.email || "").toLowerCase()) return fail(c, "Enter a trusted contact name and a different valid email address.");
  if (!(await rate(auth.uid, "trusted-contact", 5, 86_400_000))) return fail(c, "Trusted contact changes are limited. Try again tomorrow.", 429);
  const duplicate = await db.prepare("SELECT id FROM trusted_contacts WHERE owner_uid=? AND email=? AND revoked_at IS NULL").bind(auth.uid, email).first();
  if (duplicate) return fail(c, "This contact is already on your list.", 409);
  const token = crypto.randomBytes(32).toString("base64url"), id = crypto.randomUUID(), stamp = nowIso();
  const inviteExpiresAt = new Date(Date.now() + 14 * 24 * 60 * 60_000).toISOString();
  await db.prepare("INSERT INTO trusted_contacts(id,owner_uid,name,email,invite_token_hash,invite_expires_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
    .bind(id, auth.uid, name, email, sha256(token), inviteExpiresAt, stamp, stamp).run();
  const url = `https://meetzo.online/en/safety/trusted-contact?token=${encodeURIComponent(token)}`;
  const sent = await sendTransactionalEmail({ to: email, subject: "A trusted contact invitation from Meetzo", heading: "Trusted contact invitation", paragraphs: [`${auth.email || "A Meetzo member"} added you as a trusted contact. Accept only if you know this person.`, `Review and accept: ${url}`, "No location or date details are shared until the member chooses to share them."] });
  return json(c, { id, name, email, inviteSent: sent, inviteUrl: sent ? undefined : url, inviteExpiresAt, status: "pending" }, 201);
}

async function acceptContact(c: Ctx): Promise<Response> {
  const body = await c.req.json().catch(() => ({})) as { token?: unknown };
  const token = typeof body.token === "string" ? body.token : "";
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return fail(c, "Invitation invalid or expired.", 404);
  if (!(await rate(sha256(token), "accept-contact", 5, 60 * 60_000))) return fail(c, "Too many attempts.", 429);
  const acceptedAt = nowIso();
  const result = await getDB().prepare("UPDATE trusted_contacts SET accepted_at=?,updated_at=?,invite_token_hash=? WHERE invite_token_hash=? AND revoked_at IS NULL AND accepted_at IS NULL AND invite_expires_at>? ")
    .bind(acceptedAt, acceptedAt, `accepted_${crypto.randomUUID()}`, sha256(token), acceptedAt).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return fail(c, "Invitation invalid, expired, or already accepted.", 410);
  return json(c, { ok: true, accepted: true });
}

async function revokeContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id");
  const result = await getDB().prepare("UPDATE trusted_contacts SET revoked_at=?,updated_at=?,invite_token_hash=? WHERE id=? AND owner_uid=? AND revoked_at IS NULL")
    .bind(nowIso(), nowIso(), `revoked_${crypto.randomUUID()}`, id, auth.uid).run();
  return Number(result.meta?.changes ?? 0) === 1 ? json(c, { ok: true }) : fail(c, "Contact not found.", 404);
}

async function handleShareDatePlan(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const id = c.req.param("id"), body = await c.req.json().catch(() => ({})) as { contactId?: unknown; enableEscalation?: unknown };
  const contactId = cleanText(body.contactId, 128);
  const db = getDB();
  const plan = await db.prepare("SELECT id,scheduled_at,venue_label,status FROM date_safety_plans WHERE id=? AND owner_uid=?").bind(id, auth.uid)
    .first<{ id: string; scheduled_at: string; venue_label: string; status: string }>();
  const contact = await db.prepare("SELECT id,name,email FROM trusted_contacts WHERE id=? AND owner_uid=? AND revoked_at IS NULL AND accepted_at IS NOT NULL")
    .bind(contactId, auth.uid).first<{ id: string; name: string; email: string }>();
  if (!plan || plan.status !== "planned" || !contact) return fail(c, "Choose an active plan and an accepted trusted contact.", 404);
  const shareToken = crypto.randomBytes(32).toString("base64url"), expires = new Date(Math.min(Date.parse(plan.scheduled_at) + 24 * 60 * 60_000, Date.now() + 7 * 24 * 60 * 60_000)).toISOString();
  await db.prepare("UPDATE date_safety_plans SET trusted_contact_id=?,trusted_contact_approved=?,escalation_token_hash=?,share_token_hash=?,share_expires_at=?,updated_at=? WHERE id=? AND owner_uid=?")
    .bind(contact.id, body.enableEscalation === true ? 1 : 0, sha256(shareToken), sha256(shareToken), expires, nowIso(), id, auth.uid).run();
  const url = `https://meetzo.online/en/safety/plan?token=${encodeURIComponent(shareToken)}`;
  const sent = await sendTransactionalEmail({ to: contact.email, subject: "A date plan was shared with you", heading: "Date safety plan", paragraphs: [`${auth.email || "A Meetzo member"} chose to share a date plan with you.`, `Date: ${new Date(plan.scheduled_at).toLocaleString("en", { timeZone: "UTC", timeZoneName: "short" })}`, plan.venue_label ? `Meeting place: ${plan.venue_label}` : "Meeting place not provided.", `View the plan: ${url}`, body.enableEscalation === true ? "The member also enabled a missed check-in notification for this plan." : "No missed check-in alert is enabled."] });
  return json(c, { ok: true, inviteSent: sent, escalationEnabled: body.enableEscalation === true, shareExpiresAt: expires });
}

async function handleCalendar(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const type = c.req.param("type"), id = c.req.param("id");
  if (type === "event") {
    const event = await getDB().prepare(`SELECT e.* FROM community_events e LEFT JOIN event_rsvps r ON r.event_id=e.id AND r.uid=?
      WHERE e.id=? AND (e.host_uid=? OR r.status IN ('going','checked_in'))`).bind(auth.uid, id, auth.uid).first<Record<string, unknown>>();
    if (!event) return fail(c, "Event not found or RSVP required.", 404);
    return json(c, { title: event.title, description: event.description, startsAt: event.starts_at, endsAt: event.ends_at, location: event.venue_label || "", url: event.venue_url || "https://meetzo.online" });
  }
  return fail(c, "Unknown calendar item.", 404);
}

async function handleScheduledMessages(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("chat_scheduled_messages", auth.uid))) return fail(c, "Scheduled messages are not available yet.", 404);
  const db = getDB(), id = c.req.param("id");
  if (c.req.method === "GET") {
    const rows = await db.prepare("SELECT id,recipient_uid,match_id,content,deliver_at,status,created_at,delivered_at FROM scheduled_messages WHERE sender_uid=? ORDER BY deliver_at DESC LIMIT 100")
      .bind(auth.uid).all<Record<string, unknown>>();
    return json(c, rows.results || []);
  }
  if (c.req.method === "DELETE") {
    if (!ID_RE.test(id)) return fail(c, "Scheduled message not found.", 404);
    const row = await db.prepare("SELECT status FROM scheduled_messages WHERE id=? AND sender_uid=?").bind(id, auth.uid).first<{ status: string }>();
    if (!row || row.status !== "scheduled") return fail(c, "Only pending messages can be cancelled.", 409);
    await db.batch([
      db.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE id=? AND sender_uid=? AND status='scheduled'").bind(id, auth.uid),
      db.prepare("UPDATE durable_jobs SET status='dead',updated_at=?,last_error='cancelled_by_sender' WHERE kind='scheduled_message' AND status='queued' AND json_extract(payload_json,'$.scheduledId')=?").bind(nowIso(), id),
    ]);
    return json(c, { ok: true });
  }
  if (c.req.method !== "POST") return fail(c, "Method not allowed", 405);
  if (!(await rate(auth.uid, "scheduled-message", 20, 60_000))) return fail(c, "Too many scheduled messages. Try again shortly.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const matchId = cleanText(body.matchId, 128), recipientUid = cleanText(body.recipientUid, 128), content = cleanText(body.content, 32000);
  const deliverMs = typeof body.deliverAt === "string" ? Date.parse(body.deliverAt) : NaN;
  if (!ID_RE.test(matchId) || !ID_RE.test(recipientUid) || recipientUid === auth.uid || !content || !Number.isFinite(deliverMs) || deliverMs < Date.now() + 60_000 || deliverMs > Date.now() + 30 * 86_400_000) return fail(c, "Choose a message and a delivery time 1 minute to 30 days from now.");
  const match = await db.prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
  const users = safeJson<string[]>(match?.users, []);
  if (!users.includes(auth.uid) || !users.includes(recipientUid)) return fail(c, "An active match is required.", 403);
  const blocked = await db.prepare("SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
    .bind(auth.uid, recipientUid, recipientUid, auth.uid).first();
  if (blocked) return fail(c, "This conversation is unavailable.", 403);
  const count = await db.prepare("SELECT COUNT(*) AS count FROM scheduled_messages WHERE sender_uid=? AND status='scheduled'").bind(auth.uid).first<{ count: number }>();
  if (Number(count?.count || 0) >= 50) return fail(c, "Cancel an existing scheduled message before adding another.", 409);
  const scheduledId = crypto.randomUUID(), messageId = `sm_${crypto.randomUUID()}`, jobId = crypto.randomUUID(), stamp = nowIso();
  const payload = JSON.stringify({ scheduledId, messageId, senderUid: auth.uid, recipientUid, matchId, content });
  await db.batch([
    db.prepare("INSERT INTO scheduled_messages(id,sender_uid,recipient_uid,match_id,message_id,content,deliver_at,status,created_at) VALUES(?,?,?,?,?,?,?,'scheduled',?)")
      .bind(scheduledId, auth.uid, recipientUid, matchId, messageId, content, new Date(deliverMs).toISOString(), stamp),
    db.prepare("INSERT INTO durable_jobs(id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at) VALUES(?,'scheduled_message',?,'queued',0,8,?,?,?)")
      .bind(jobId, payload, new Date(deliverMs).toISOString(), stamp, stamp),
  ]);
  return json(c, { id: scheduledId, deliverAt: new Date(deliverMs).toISOString(), status: "scheduled" }, 201);
}

async function handleExperimentEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const body = await c.req.json().catch(() => ({})) as { experimentId?: unknown; eventKey?: unknown };
  const experimentId = cleanText(body.experimentId, 128), eventKey = cleanText(body.eventKey, 80);
  const allowedEvents = new Set(["profile_view", "first_reply", "meaningful_conversation", "report_submitted", "event_rsvp", "speed_date_opt_in", "compatibility_feedback"]);
  if (!ID_RE.test(experimentId) || !allowedEvents.has(eventKey)) return fail(c, "Invalid product event.");
  const assignment = await getDB().prepare("SELECT a.variant FROM platform_experiment_assignments a JOIN platform_experiments e ON e.id=a.experiment_id WHERE a.experiment_id=? AND a.uid=? AND e.status='running'")
    .bind(experimentId, auth.uid).first<{ variant: string }>();
  if (!assignment) return fail(c, "No active experiment assignment.", 404);
  await getDB().prepare("INSERT INTO experiment_events(id,experiment_id,uid,event_key,variant,created_at) VALUES(?,?,?,?,?,?)")
    .bind(crypto.randomUUID(), experimentId, auth.uid, eventKey, assignment.variant, nowIso()).run();
  return json(c, { ok: true });
}

async function requirePlaintextMatch(uid: string, matchId: string): Promise<string | null> {
  if (!ID_RE.test(matchId)) return null;
  const row = await getDB().prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
  const users = safeJson<string[]>(row?.users, []);
  const targetUid = users.find((value) => value !== uid);
  if (users.length !== 2 || !users.includes(uid) || !targetUid) return null;
  const blocked = await getDB().prepare("SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1")
    .bind(uid, targetUid, targetUid, uid).first();
  return blocked ? null : targetUid;
}

async function handleTranslation(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("chat_translation", auth.uid))) return fail(c, "Translation is unavailable for this account.", 404);
  const key = process.env.GOOGLE_TRANSLATE_API_KEY || "";
  if (!key) return fail(c, "Translation is not configured for this service.", 503);
  if (!(await rate(auth.uid, "chat-translate", 30, 60 * 60_000))) return fail(c, "Translation limit reached. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as { matchId?: unknown; text?: unknown; targetLanguage?: unknown };
  const matchId = cleanText(body.matchId, 128), text = cleanText(body.text, 8000), target = cleanText(body.targetLanguage, 12);
  if (!text || text.length < 1 || !/^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(target)) return fail(c, "Choose text and a valid target language.");
  if (!(await requirePlaintextMatch(auth.uid, matchId))) return fail(c, "An active conversation is required.", 403);
  try {
    const url = new URL("https://translation.googleapis.com/language/translate/v2");
    url.searchParams.set("key", key);
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: text, target, format: "text" }), signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return fail(c, response.status === 429 ? "Translation provider is busy. Try again later." : "Translation could not be completed.", response.status === 429 ? 503 : 502);
    const data = await response.json() as { data?: { translations?: Array<{ translatedText?: string; detectedSourceLanguage?: string }> } };
    const translation = data.data?.translations?.[0];
    if (!translation?.translatedText) return fail(c, "Translation returned no text.", 502);
    return json(c, { translatedText: translation.translatedText, sourceLanguage: translation.detectedSourceLanguage || null, targetLanguage: target });
  } catch {
    return fail(c, "Translation service is temporarily unavailable.", 503);
  }
}

async function handleTranscription(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("voice_transcription", auth.uid))) return fail(c, "Voice transcription is unavailable for this account.", 404);
  const key = process.env.GOOGLE_SPEECH_API_KEY || "";
  if (!key) return fail(c, "Voice transcription is not configured for this service.", 503);
  if (!(await rate(auth.uid, "voice-transcription", 10, 60 * 60_000))) return fail(c, "Transcription limit reached. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as { matchId?: unknown; audioBase64?: unknown; mimeType?: unknown; languageCode?: unknown };
  const matchId = cleanText(body.matchId, 128), audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64 : "";
  const rawLanguage = cleanText(body.languageCode, 16) || "en-US";
  const languageCode = /^[a-z]{2,3}$/.test(rawLanguage) ? `${rawLanguage}-${rawLanguage === "en" ? "US" : rawLanguage.toUpperCase()}` : rawLanguage;
  if (!(await requirePlaintextMatch(auth.uid, matchId))) return fail(c, "An active conversation is required.", 403);
  const mimeType = cleanText(body.mimeType, 64).split(";")[0].toLowerCase();
  const encoding = mimeType === "audio/webm" ? "WEBM_OPUS" : mimeType === "audio/ogg" ? "OGG_OPUS"
    : mimeType === "audio/mpeg" || mimeType === "audio/mp3" || mimeType === "audio/mp4" || mimeType === "audio/m4a" ? "MP3"
    : mimeType === "audio/flac" ? "FLAC" : mimeType === "audio/wav" || mimeType === "audio/x-wav" ? "LINEAR16" : "";
  if (!encoding || !/^[a-z]{2,3}-[A-Z]{2}$/.test(languageCode) || !/^[A-Za-z0-9+/]+=*$/.test(audioBase64) || audioBase64.length > 14_000_000) return fail(c, "Unsupported audio format or language.");
  const decodedBytes = Buffer.from(audioBase64, "base64");
  if (!decodedBytes.length || decodedBytes.length > 10_000_000) return fail(c, "Audio must be 10 MB or smaller.", 413);
  try {
    const url = new URL("https://speech.googleapis.com/v1/speech:recognize");
    url.searchParams.set("key", key);
    const response = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config: { encoding, languageCode, enableAutomaticPunctuation: true }, audio: { content: audioBase64 } }),
      signal: AbortSignal.timeout(40_000),
    });
    if (!response.ok) return fail(c, "Speech recognition could not process this voice note.", 502);
    const data = await response.json() as { results?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    const transcript = (data.results || []).map((r) => r.alternatives?.[0]?.transcript || "").filter(Boolean).join(" ").trim();
    return json(c, { transcript, languageCode });
  } catch {
    return fail(c, "Speech recognition is temporarily unavailable.", 503);
  }
}

// ---------------------------------------------------------------------------
// Community ownership management (edit, archive) and event host actions.
// These are the missing halves of the circle/event lifecycle: creation,
// joins and check-ins existed, but members could not edit or retire anything
// they own, and attendees heard nothing when an event disappeared.
// ---------------------------------------------------------------------------

/** Queue a best-effort "event cancelled" push for every active RSVP. */
async function enqueueEventCancelNotices(eventId: string, title: string): Promise<number> {
  const db = getDB();
  const clipped = cleanText(title, 100);
  const recipients = await db.prepare(
    "SELECT uid FROM event_rsvps WHERE event_id=? AND status IN ('going','waitlisted','checked_in') LIMIT 1000"
  ).bind(eventId).all<{ uid: string }>();
  const now = nowIso();
  const rows = (recipients.results || []).map(({ uid }) =>
    db.prepare("INSERT INTO durable_jobs(id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at) VALUES(?,'push_notify',?,'queued',0,5,?,?,?)")
      .bind(crypto.randomUUID(), JSON.stringify({ uid, kind: "event", title: "Event cancelled", body: `“${clipped}” was cancelled.`, url: "/events" }), now, now, now));
  if (!rows.length) return 0;
  await db.batch(rows);
  // Push is transient. The durable inbox row is what an attendee still sees
  // tomorrow, and it must exist even when every provider is down.
  await Promise.all((recipients.results || []).map(({ uid }) =>
    createNotification({
      uid,
      category: "event",
      kind: "event_cancelled",
      title: "Event cancelled",
      body: `“${clipped}” was cancelled by the host.`,
      url: "/events",
      entityType: "event",
      entityId: eventId,
      dedupeKey: `event-cancel:${eventId}:${uid}`,
      priority: 4,
      push: false,
    })
  )).catch(() => {});
  return rows.length;
}

/** Inbox cards for a material change to an event a member is attending. */
async function notifyEventUpdated(eventId: string, title: string, changedColumns: string[]): Promise<number> {
  const db = getDB();
  const recipients = await db.prepare(
    "SELECT uid FROM event_rsvps WHERE event_id=? AND status IN ('going','waitlisted','checked_in') LIMIT 500"
  ).bind(eventId).all<{ uid: string }>();
  const clipped = cleanText(title, 100);
  const minute = nowIso().slice(0, 16);
  const parts: string[] = [];
  if (changedColumns.includes("starts_at") || changedColumns.includes("ends_at")) parts.push("the time");
  if (changedColumns.includes("venue_label") || changedColumns.includes("venue_url")) parts.push("the place");
  if (changedColumns.includes("title")) parts.push("the title");
  const detail = parts.length ? parts.join(" and ") : "the details";
  await Promise.all((recipients.results || []).map(({ uid }) =>
    createNotification({
      uid,
      category: "event",
      kind: "event_updated",
      title: "Event updated",
      body: `The host changed ${detail} for “${clipped}”. Review the latest plan.`,
      url: "/events",
      entityType: "event",
      entityId: eventId,
      dedupeKey: `event-update:${eventId}:${uid}:${minute}`,
      priority: 3,
    })
  )).catch(() => {});
  return (recipients.results || []).length;
}

async function handleCircleUpdate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Circle not found.", 404);
  const member = await circleMember(id, auth.uid);
  if (!member || member.status !== "active" || member.role !== "owner") return fail(c, "Only the circle owner can edit this circle.", 403);
  if (!(await rate(auth.uid, `circle-update:${id}`, 30, 60 * 60_000))) return fail(c, "You are editing too quickly. Try again later.", 429);
  const circle = await getDB().prepare("SELECT id FROM circles WHERE id=? AND status='active'").bind(id).first();
  if (!circle) return fail(c, "Circle not found.", 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const sets: string[] = [], values: unknown[] = [];
  const setField = (column: string, value: unknown) => {
    sets.push(`${column}=?`);
    values.push(value);
  };
  if ("name" in body) {
    const name = cleanText(body.name, 80);
    if (name.length < 2) return fail(c, "A circle name needs at least 2 characters.");
    setField("name", name);
  }
  if ("topic" in body) {
    const topic = cleanText(body.topic, 40);
    if (topic.length < 2) return fail(c, "A circle topic needs at least 2 characters.");
    setField("topic", topic);
  }
  if ("description" in body) setField("description", cleanText(body.description, 2000));
  if ("visibility" in body) {
    if (body.visibility !== "public" && body.visibility !== "private") return fail(c, "Visibility must be public or private.");
    setField("visibility", body.visibility);
  }
  if ("memberLimit" in body) {
    const limit = Number(body.memberLimit);
    if (!Number.isInteger(limit) || limit < 2 || limit > 5000) return fail(c, "Member limit must be between 2 and 5000.");
    const used = await getDB().prepare("SELECT COUNT(*) AS count FROM circle_members WHERE circle_id=? AND status='active'").bind(id)
      .first<{ count: number }>();
    if (limit < Number(used?.count || 0)) return fail(c, "The limit cannot be below the current member count.", 409);
    setField("member_limit", limit);
  }
  if ("tags" in body) {
    const tags = Array.isArray(body.tags) ? JSON.stringify(body.tags.filter((x): x is string => typeof x === "string").map((x) => cleanText(x, 30)).filter(Boolean).slice(0, 12)) : "[]";
    setField("tags", tags);
  }
  if (!sets.length) return fail(c, "Nothing to update.");
  sets.push("updated_at=?");
  values.push(nowIso(), id);
  await getDB().prepare(`UPDATE circles SET ${sets.join(", ")} WHERE id=?`).bind(...values).run();
  const updated = await getDB().prepare(`SELECT c.id,c.slug,c.name,c.description,c.topic,c.tags,c.owner_uid,c.visibility,c.member_limit,c.created_at,
    (SELECT COUNT(*) FROM circle_members m WHERE m.circle_id=c.id AND m.status='active') AS member_count
    FROM circles c WHERE c.id=?`).bind(id).first<Record<string, unknown>>();
  return updated ? json(c, { ...updated, tags: safeJson<string[]>(updated.tags, []), my_status: "active", my_role: "owner" }) : fail(c, "Circle not found after update.", 500);
}

async function handleCircleArchive(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Communities are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Circle not found.", 404);
  const member = await circleMember(id, auth.uid);
  if (!member || member.status !== "active" || member.role !== "owner") return fail(c, "Only the circle owner can archive this circle.", 403);
  const body = await c.req.json().catch(() => ({})) as { confirm?: unknown };
  if (body.confirm !== true) return fail(c, "Send confirm: true to archive the circle.", 400);
  if (!(await rate(auth.uid, `circle-archive:${id}`, 5, 24 * 3600_000))) return fail(c, "Please wait before archiving this circle again.", 429);
  const circle = await getDB().prepare("SELECT name FROM circles WHERE id=? AND status='active'").bind(id).first<{ name: string }>();
  if (!circle) return fail(c, "Circle not found.", 404);
  const stamp = nowIso();
  const live = await getDB().prepare("SELECT id,title FROM community_events WHERE circle_id=? AND status IN ('draft','published')").bind(id)
    .all<{ id: string; title: string }>();
  const liveRows = live.results || [];
  await getDB().batch([
    getDB().prepare("UPDATE circles SET status='archived',updated_at=? WHERE id=?").bind(stamp, id),
    getDB().prepare("UPDATE community_events SET status='cancelled',updated_at=? WHERE circle_id=? AND status IN ('draft','published')").bind(stamp, id),
    getDB().prepare("UPDATE speed_date_sessions SET status='cancelled',updated_at=? WHERE event_id IN (SELECT id FROM community_events WHERE circle_id=? AND status='cancelled') AND status IN ('scheduled','lobby','active')").bind(stamp, id),
    getDB().prepare("UPDATE circle_members SET status='removed',updated_at=? WHERE circle_id=? AND status IN ('active','pending')").bind(stamp, id),
  ]);
  let notified = 0;
  for (const event of liveRows) notified += await enqueueEventCancelNotices(event.id, event.title);
  return json(c, { ok: true, archived: true, cancelledEvents: liveRows.length, notified });
}

async function handleEventUpdate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Event not found.", 404);
  const db = getDB();
  const event = await db.prepare("SELECT host_uid,title,description,starts_at,ends_at,timezone,venue_type,venue_label,venue_url,ticket_url,capacity,status FROM community_events WHERE id=?")
    .bind(id).first<{ host_uid: string; title: string; description: string; starts_at: string; ends_at: string; timezone: string; venue_type: string; venue_label: string; venue_url: string; ticket_url: string; capacity: number; status: string }>();
  if (!event || event.host_uid !== auth.uid) return fail(c, "Only the event host can edit this event.", 403);
  if (!["draft", "published"].includes(event.status) || Date.parse(event.ends_at) <= Date.now()) return fail(c, "This event can no longer be edited.", 409);
  if (!(await rate(auth.uid, `event-update:${id}`, 30, 60 * 60_000))) return fail(c, "You are editing too quickly. Try again later.", 429);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const sets: string[] = [], values: unknown[] = [];
  let capacityRaised = false, newCapacity = 0;
  const setField = (column: string, value: unknown) => {
    sets.push(`${column}=?`);
    values.push(value);
  };
  if ("title" in body) {
    const title = cleanText(body.title, 120);
    if (title.length < 3) return fail(c, "An event title needs at least 3 characters.");
    setField("title", title);
  }
  if ("description" in body) setField("description", cleanText(body.description, 4000));
  if ("timezone" in body) setField("timezone", cleanText(body.timezone, 64) || "UTC");
  if ("startsAt" in body || "endsAt" in body) {
    const startMs = "startsAt" in body ? Date.parse(String(body.startsAt)) : Date.parse(event.starts_at);
    const endMs = "endsAt" in body ? Date.parse(String(body.endsAt)) : Date.parse(event.ends_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs > startMs + 36 * 60 * 60_000) {
      return fail(c, "Enter a valid event duration (up to 36 hours).");
    }
    if (startMs < Date.now() - 5 * 60_000) return fail(c, "The event start cannot be in the past.");
    setField("starts_at", new Date(startMs).toISOString());
    setField("ends_at", new Date(endMs).toISOString());
  }
  if ("venueLabel" in body) {
    const venueLabel = cleanText(body.venueLabel, 200);
    setField("venue_label", venueLabel);
    setField("venue_type", venueLabel ? "public_place" : "online");
  }
  if ("venueUrl" in body) {
    if (body.venueUrl && !allowedVenueUrl(body.venueUrl)) return fail(c, "Use a secure Google Maps or Meetzo location link.");
    setField("venue_url", allowedVenueUrl(body.venueUrl));
  }
  if ("ticketUrl" in body) {
    if (body.ticketUrl && !allowedTicketUrl(body.ticketUrl)) return fail(c, "Use an HTTPS ticket link from Eventbrite, Ticketmaster, or BookMyShow.");
    setField("ticket_url", allowedTicketUrl(body.ticketUrl));
  }
  if ("capacity" in body) {
    const capacity = Number(body.capacity);
    if (!Number.isInteger(capacity) || capacity < 2 || capacity > 5000) return fail(c, "Capacity must be between 2 and 5000.");
    const current = await db.prepare("SELECT COUNT(*) AS count FROM event_rsvps WHERE event_id=? AND status IN ('going','checked_in')").bind(id)
      .first<{ count: number }>();
    if (capacity < Number(current?.count || 0)) return fail(c, `Capacity cannot be below the current attendee count (${current?.count || 0}).`, 409);
    capacityRaised = capacity > Number(event.capacity || 0);
    newCapacity = capacity;
    setField("capacity", capacity);
  }
  if (!sets.length) return fail(c, "Nothing to update.");
  sets.push("updated_at=?");
  values.push(nowIso(), id);
  await db.prepare(`UPDATE community_events SET ${sets.join(", ")} WHERE id=?`).bind(...values).run();
  const changedColumns = sets.map((entry) => entry.slice(0, entry.indexOf("=")));
  if (changedColumns.some((column) => ["title", "starts_at", "ends_at", "venue_label", "venue_url"].includes(column))) {
    const updatedTitle = "title" in body ? cleanText(body.title, 120) || event.title : event.title;
    await notifyEventUpdated(id, updatedTitle, changedColumns);
  }
  // Growing the room frees seats: promote the longest-waiting people off the
  // waitlist, in order, until the event is full again.
  let promoted = 0;
  if (capacityRaised) {
    const stamp = nowIso();
    const goingCount = await db.prepare("SELECT COUNT(*) AS count FROM event_rsvps WHERE event_id=? AND status IN ('going','checked_in')").bind(id)
      .first<{ count: number }>();
    const free = Math.max(0, newCapacity - Number(goingCount?.count || 0));
    if (free > 0) {
      const result = await db.prepare("UPDATE event_rsvps SET status='going',updated_at=? WHERE event_id=? AND status='waitlisted' AND uid IN (SELECT uid FROM event_rsvps WHERE event_id=? AND status='waitlisted' ORDER BY created_at ASC LIMIT ?) RETURNING uid")
        .bind(stamp, id, id, free).all<{ uid: string }>();
      const promotedIds = (result.results || []).map((row) => row.uid);
      promoted = promotedIds.length;
      if (promotedIds.length) {
        const title = cleanText(event.title, 100);
        await db.batch(promotedIds.map((uid) =>
          db.prepare("INSERT INTO durable_jobs(id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at) VALUES(?,'push_notify',?,'queued',0,5,?,?,?)")
            .bind(crypto.randomUUID(), JSON.stringify({ uid, kind: "event", title: "You're off the waitlist!", body: `A seat opened for “${title}”.`, url: "/events" }), stamp, stamp, stamp)));
      }
    }
  }
  return json(c, { ok: true, eventId: id, promotedFromWaitlist: promoted });
}

async function handleEventCancel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  if (!(await featureEnabled("circles_events", auth.uid))) return fail(c, "Events are not available for this account yet.", 404);
  const id = c.req.param("id");
  if (!ID_RE.test(id)) return fail(c, "Event not found.", 404);
  const db = getDB();
  const event = await db.prepare("SELECT host_uid,title,status FROM community_events WHERE id=?").bind(id)
    .first<{ host_uid: string; title: string; status: string }>();
  if (!event || event.host_uid !== auth.uid) return fail(c, "Only the event host can cancel this event.", 403);
  if (event.status === "cancelled") return json(c, { ok: true, status: "cancelled", notified: 0, alreadyCancelled: true });
  if (event.status !== "published") return fail(c, "This event can no longer be cancelled.", 409);
  const stamp = nowIso();
  await db.batch([
    db.prepare("UPDATE community_events SET status='cancelled',updated_at=? WHERE id=? AND status='published'").bind(stamp, id),
    db.prepare("UPDATE speed_date_sessions SET status='cancelled',updated_at=? WHERE event_id=? AND status IN ('scheduled','lobby','active')").bind(stamp, id),
  ]);
  const notified = await enqueueEventCancelNotices(id, event.title);
  return json(c, { ok: true, status: "cancelled", notified });
}

// ---------------------------------------------------------------------------
// Loyalty Program HTTP Handlers
// ---------------------------------------------------------------------------

async function handleLoyaltyStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return json(c, await getLoyaltyStatus(auth.uid));
}

async function handleLoyaltyTransactions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const requestedLimit = Number.parseInt(c.req.query("limit") ?? "", 10);
  const requestedOffset = Number.parseInt(c.req.query("offset") ?? "", 10);
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(Math.max(1, requestedLimit), 100) : 20;
  const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  const result = await getLoyaltyTransactions(auth.uid, limit, offset);
  return json(c, result);
}

async function handleDailyLogin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);
  const result = await processDailyLogin(auth.uid);
  return json(c, result);
}

async function handleClaimAchievement(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);
  const body = await c.req.json().catch(() => ({})) as { achievement?: string };
  if (typeof body?.achievement !== "string" || !body.achievement) return err("achievement is required", 400);
  const result = await claimAchievementBonus(auth.uid, body.achievement);
  return json(c, result);
}

async function handleAnniversaryGift(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);
  const result = await processAnniversaryGift(auth.uid);
  if (!result) return err("No anniversary gift available.", 404);
  return json(c, result);
}

// ---------------------------------------------------------------------------
// Wellness & Mood Tracking HTTP Handlers
// ---------------------------------------------------------------------------

async function handleMoodCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!(await isProfileSetupComplete(auth.uid))) return c.json(profileIncompletePayload(), 403);
  const db = getDB();
  const rl = await checkRateLimit(db, `mood:${auth.uid}`, 3, 3600);
  if (!rl.allowed) return err("Too many checkins. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as { mood?: string; intensity?: number; category?: string; note?: string; triggers?: string[] };
  const validMoods = ["happy", "sad", "anxious", "energetic", "tired", "neutral", "excited", "stressed", "relaxed"];
  const validCategories: WellnessCategory[] = ["emotional", "physical", "social", "career", "relationships", "personal_growth", "stress", "sleep", "diet", "exercise", "mindfulness"];

  if (!validMoods.includes(body.mood || "")) return err("Invalid mood", 400);
  if (!validCategories.includes(body.category as WellnessCategory)) return err("Invalid category", 400);
  if (!body.intensity || body.intensity < 1 || body.intensity > 10) return err("Invalid intensity (1-10)", 400);

  const category = body.category as WellnessCategory;

  const id = `mood_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO mood_checkins (id, uid, mood, intensity, category, note, triggers, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, auth.uid, body.mood, body.intensity, category, body.note || null, body.triggers ? JSON.stringify(body.triggers) : null, stamp).run();

  const insight = await generateMoodInsight(auth.uid, { ...body, category });

  if (insight) {
    await db.prepare(`
      INSERT INTO wellness_insights (id, uid, category, insight_type, title, description, priority, actionable, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(insight.id, auth.uid, insight.category, insight.type, insight.title, insight.description, insight.priority, insight.actionable, stamp).run();
  }

  const moodEmojis: Record<string, { color: string; emoji: string }> = {
    happy: { color: "#22c55e", emoji: "😊" }, sad: { color: "#6366f1", emoji: "😢" }, anxious: { color: "#f97316", emoji: "😰" },
    energetic: { color: "#eab308", emoji: "⚡" }, tired: { color: "#8b5cf6", emoji: "😪" }, neutral: { color: "#9ca3af", emoji: "😐" },
    excited: { color: "#ec4899", emoji: "🎉" }, stressed: { color: "#ef4444", emoji: "😣" }, relaxed: { color: "#10b981", emoji: "🧘" },
  };

  return json(c, { ok: true, id, mood: moodEmojis[body.mood || "neutral"] });
}

type WellnessCategory = "emotional" | "physical" | "social" | "career" | "relationships" | "personal_growth" | "stress" | "sleep" | "diet" | "exercise" | "mindfulness";

interface MoodInsight {
  id: string;
  category: WellnessCategory;
  type: "pattern" | "suggestion" | "achievement" | "concern";
  title: string;
  description: string;
  priority: "high" | "medium" | "low";
  actionable: boolean;
}

async function generateMoodInsight(uid: string, currentCheckin: { mood?: string; category?: WellnessCategory }): Promise<MoodInsight | null> {
  const db = getDB();
  const category: WellnessCategory = currentCheckin.category || "emotional";

  const recent = await db.prepare(`
    SELECT mood, intensity, created_at FROM mood_checkins 
    WHERE uid = ? AND category = ? AND datetime(created_at) > datetime('now', '-7 days')
    ORDER BY created_at ASC
  `).bind(uid, category).all<Record<string, unknown>>();

  const count = (recent.results?.length || 0);

  if (count >= 3) {
    const moods = (recent.results || []).map(r => r.mood as string);
    const moodCounts: Record<string, number> = {};
    for (const m of moods) {
      moodCounts[m] = (moodCounts[m] || 0) + 1;
    }
    const topMood = Object.entries(moodCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || "";

    if (topMood === "sad" && currentCheckin.mood === "sad") {
      return {
        id: `insight_${crypto.randomUUID()}`,
        category,
        type: "suggestion",
        title: "Take a moment for yourself",
        description: "You've noted feeling sad multiple times this week. Would you like to explore some self-care activities?",
        priority: "medium",
        actionable: true,
      };
    }
  }

  if (category === "sleep" && currentCheckin.mood === "tired") {
    return {
      id: `insight_${crypto.randomUUID()}`,
      category,
      type: "suggestion",
      title: "Better sleep strategies",
      description: "Consider establishing a consistent bedtime routine. Try reducing screen time 1 hour before bed.",
      priority: "medium",
      actionable: true,
    };
  }

  if (category === "stress" && currentCheckin.mood === "stressed") {
    return {
      id: `insight_${crypto.randomUUID()}`,
      category,
      type: "suggestion",
      title: "Stress relief techniques",
      description: "Try deep breathing exercises or meditation. Even 5 minutes can make a difference.",
      priority: "high",
      actionable: true,
    };
  }

  return null;
}

async function handleMoodAnalytics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const period = c.req.query("period") || "weekly";
  const cutoff = period === "monthly" ? "datetime('now', '-30 days')" : "datetime('now', '-21 days')";

  const result = await db.prepare(`
    SELECT COUNT(*) as total, 
           SUM(CASE WHEN mood = 'happy' THEN 1 ELSE 0 END) as happy,
           SUM(CASE WHEN mood = 'sad' THEN 1 ELSE 0 END) as sad,
           SUM(CASE WHEN mood = 'anxious' THEN 1 ELSE 0 END) as anxious,
           SUM(CASE WHEN mood = 'energetic' THEN 1 ELSE 0 END) as energetic,
           SUM(CASE WHEN mood = 'tired' THEN 1 ELSE 0 END) as tired,
           SUM(CASE WHEN mood = 'neutral' THEN 1 ELSE 0 END) as neutral,
           SUM(CASE WHEN mood = 'excited' THEN 1 ELSE 0 END) as excited,
           SUM(CASE WHEN mood = 'stressed' THEN 1 ELSE 0 END) as stressed,
           SUM(CASE WHEN mood = 'relaxed' THEN 1 ELSE 0 END) as relaxed,
           AVG(intensity) as avg_intensity,
           (SELECT last_login_date FROM loyalty_balances WHERE uid = ?) as last_checkin
    FROM (
      SELECT mood, intensity, created_at FROM mood_checkins 
      WHERE uid = ? AND created_at > ${cutoff}
    ) all_checkins
  `).bind(auth.uid, auth.uid).first<Record<string, unknown>>();

  const totalCheckins = Number(result?.total || 0);
  const streakResult = await db.prepare(`
    SELECT COUNT(*) as streak FROM (
      SELECT DATE(created_at) as day FROM mood_checkins 
      WHERE uid = ? AND datetime(created_at) > datetime('now', '-7 days')
      GROUP BY day HAVING COUNT(*) >= 1
      ORDER BY day DESC LIMIT 7
    )
  `).bind(auth.uid).all<Record<string, unknown>>();
  const streak = streakResult.results?.length || 0;

  let trend: "improving" | "declining" | "stable" = "stable";
  const moods = ["happy", "excited", "energetic", "relaxed"];
  const negMoods = ["sad", "anxious", "stressed", "tired"];
  let posCount = 0, negCount = 0;
  if (result) {
    for (const mood of moods) posCount += Number(result[mood] || 0);
    for (const mood of negMoods) negCount += Number(result[mood] || 0);
  }
  if (posCount - negCount > 2) trend = "improving";
  else if (negCount - posCount > 2) trend = "declining";

  const moodDistribution: Record<string, number> = {
    happy: Number(result?.happy || 0), sad: Number(result?.sad || 0), anxious: Number(result?.anxious || 0),
    energetic: Number(result?.energetic || 0), tired: Number(result?.tired || 0), neutral: Number(result?.neutral || 0),
    excited: Number(result?.excited || 0), stressed: Number(result?.stressed || 0), relaxed: Number(result?.relaxed || 0),
  };

  return json(c, {
    totalCheckins, moodDistribution, avgIntensity: Number(result?.avg_intensity || 5),
    trend, streak, lastCheckin: result?.last_checkin || null,
  });
}

async function handleWellnessInsights(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const includeAcknowledged = c.req.query("includeAcknowledged") === "true";

  let sql = "SELECT * FROM wellness_insights WHERE uid = ?";
  const params: unknown[] = [auth.uid];
  if (!includeAcknowledged) sql += " AND acknowledged = 0";
  sql += " ORDER BY priority DESC, created_at DESC LIMIT 50";

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const insights = (result.results || []).map(row => ({
    id: row.id as string, uid: row.uid as string, category: row.category as WellnessCategory,
    insightType: row.insight_type as "pattern" | "suggestion" | "achievement" | "concern",
    title: row.title as string, description: row.description as string,
    priority: row.priority as "high" | "medium" | "low", actionable: Boolean(row.actionable),
    createdAt: row.created_at as string, acknowledged: Boolean(row.acknowledged),
  }));

  return json(c, { insights });
}

async function handleAcknowledgeInsight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const id = c.req.param("id");
  const db = getDB();
  await db.prepare("UPDATE wellness_insights SET acknowledged = 1 WHERE uid = ? AND id = ?").bind(auth.uid, id).run();
  return json(c, { ok: true });
}

async function handleDailyMoodStats(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const days = parseInt(c.req.query("days") || "30");
  const limit = Math.min(Math.max(1, days), 90);

  const result = await db.prepare(`
    SELECT DATE(created_at) as date, mood, intensity, category, note
    FROM mood_checkins WHERE uid = ? ORDER BY created_at DESC LIMIT ?
  `).bind(auth.uid, limit * 2).all<Record<string, unknown>>();

  const dailyMap: Record<string, { date: string; checkins: unknown[] }> = {};
  for (const row of result.results || []) {
    const date = row.date as string;
    if (!dailyMap[date]) dailyMap[date] = { date, checkins: [] };
    (dailyMap[date].checkins as unknown[]).push({ mood: row.mood, intensity: Number(row.intensity), category: row.category, note: row.note });
  }

  const dailyStats = Object.values(dailyMap).sort((a, b) => (b.date as string).localeCompare(a.date as string));
  return json(c, { dailyStats });
}

// ---------------------------------------------------------------------------
// Community Circles Extended Handlers
// ---------------------------------------------------------------------------

async function getCircleMembers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");
  const circle = await db.prepare("SELECT visibility,status FROM circles WHERE id=?").bind(circleId)
    .first<{ visibility: string; status: string }>();
  if (!circle || circle.status !== "active") return fail(c, "Circle not found.", 404);
  if (circle.visibility !== "public") {
    const membership = await circleMember(circleId, auth.uid);
    if (!membership || membership.status !== "active") return fail(c, "Circle not found.", 404);
  }
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "50")), 200);

  const result = await db.prepare(`
    SELECT cm.circle_id, cm.uid, cm.role, cm.status, cm.joined_at, cm.updated_at, cm.notifications_enabled,
           p.full_name, p.age, p.bio, p.interests, p.photos, p.verified, p.plan_tier,
           CASE WHEN datetime(p.last_seen_at) >= datetime('now', '-5 minutes') THEN 1 ELSE 0 END AS online
    FROM circle_members cm
    LEFT JOIN profiles p ON cm.uid = p.uid
    WHERE cm.circle_id = ? AND cm.status = 'active'
      AND COALESCE(p.incognito,0)=0 AND COALESCE(p.moderation_status,'clear')='clear'
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=? AND b.blocked_uid=cm.uid) OR (b.blocker_uid=cm.uid AND b.blocked_uid=?))
    ORDER BY cm.joined_at ASC LIMIT ?
  `).bind(circleId, auth.uid, auth.uid, limit).all<Record<string, unknown>>();

  const members = (result.results || []).map(row => ({
    circleId: row.circle_id as string, uid: row.uid as string, role: row.role as string, status: row.status as string,
    joinedAt: row.joined_at as string, notificationsEnabled: Boolean(row.notifications_enabled),
    profile: { fullName: row.full_name as string, age: row.age as number | null, bio: row.bio as string,
               interests: parseJsonArray(row.interests as string | null), photos: parseJsonArray(row.photos as string | null),
               verified: row.verified as string, planTier: row.plan_tier as string },
  }));

  return json(c, { members });
}

async function createCirclePost(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");

  const membership = await db.prepare(`SELECT status FROM circle_members WHERE circle_id = ? AND uid = ?`).bind(circleId, auth.uid).first<{ status: string }>();
  if (!membership || membership.status !== "active") return err("You must be an active member to post.", 403);

  const body = await c.req.json().catch(() => ({})) as { content?: string; contentType?: string; pollOptions?: string[]; mediaUrl?: string };
  const content = body.content?.trim().slice(0, 10000) || "";
  const contentType = body.contentType || "text";

  if (!content && contentType === "text") return err("Content is required.", 400);
  if (contentType === "poll" && (!body.pollOptions || body.pollOptions.length < 2)) return err("Poll requires at least 2 options.", 400);

  const id = `post_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO circle_posts (id, circle_id, author_uid, content, content_type, poll_options, media_url, like_count, comment_count, created_at, updated_at, deleted)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0)
  `).bind(id, circleId, auth.uid, contentType === "poll" ? content : content, contentType,
          body.pollOptions ? JSON.stringify(body.pollOptions) : null, body.mediaUrl || null, stamp, stamp).run();

  return json(c, { post: { id, circleId, authorUid: auth.uid, content, contentType, createdAt: stamp } }, 201);
}

async function getCirclePosts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 100);
  const postId = c.req.query("after") || null;

  let sql = `SELECT id, circle_id, author_uid, content, content_type, poll_options, media_url, media_mime_type,
             parent_post_id, like_count, comment_count, created_at, updated_at, deleted FROM circle_posts WHERE circle_id = ? AND deleted = 0`;
  const params: unknown[] = [circleId];
  if (postId) { sql += " AND id > ? AND created_at < (SELECT created_at FROM circle_posts WHERE id = ?)"; params.push(postId, postId); }
  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const posts = (result.results || []).map(row => ({
    id: row.id as string, circleId: row.circle_id as string, authorUid: row.author_uid as string, content: row.content as string,
    contentType: row.content_type as string, pollOptions: row.poll_options ? JSON.parse(row.poll_options as string) : null,
    mediaUrl: row.media_url as string | null, likeCount: Number(row.like_count), commentCount: Number(row.comment_count), createdAt: row.created_at as string,
  }));
  return json(c, { posts });
}

async function createCircleEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");

  const membership = await db.prepare(`SELECT status, role FROM circle_members WHERE circle_id = ? AND uid = ?`).bind(circleId, auth.uid).first<{ status: string; role: string }>();
  if (!membership || membership.status !== "active") return err("You must be an active member to create events.", 403);
  if (membership.role !== "owner" && membership.role !== "moderator") return err("Only moderators can create events.", 403);

  const body = await c.req.json().catch(() => ({})) as { title?: string; description?: string; startsAt?: string; endsAt?: string; location?: string; capacity?: number };
  const title = body.title?.trim().slice(0, 120) || "";
  const startMs = Date.parse(body.startsAt || "");
  const endMs = Date.parse(body.endsAt || "");
  const capacity = Math.max(2, Math.min(5000, body.capacity || 50));

  if (!title) return err("Event title is required.", 400);
  if (!Number.isFinite(startMs) || startMs < Date.now() + 60000 || endMs <= startMs || endMs > startMs + 86400000 * 36) return err("Event must be 1 min to 36 hours.", 400);

  const id = `event_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO circle_events (id, circle_id, host_uid, title, description, starts_at, ends_at, location, capacity, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
  `).bind(id, circleId, auth.uid, title, body.description || "", new Date(startMs).toISOString(), new Date(endMs).toISOString(), body.location, capacity, stamp, stamp).run();

  await db.prepare(`INSERT INTO circle_event_rsvps (event_id, uid, status, created_at, updated_at) VALUES (?, ?, 'going', ?, ?)`).bind(id, auth.uid, stamp, stamp).run();
  return json(c, { event: { id, circleId, hostUid: auth.uid, title, description: body.description || "", startsAt: new Date(startMs).toISOString(), endsAt: new Date(endMs).toISOString(), location: body.location || null, capacity, status: "published", rsvpStatus: { [auth.uid]: "going" }, createdAt: stamp } }, 201);
}

async function rsvpToEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const eventId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { status?: string };
  const rsvpStatus = ["going", "interested", "not_going"].includes(body.status || "") ? body.status : "interested";

  await db.prepare(`INSERT INTO circle_event_rsvps (event_id, uid, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(event_id, uid) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`).bind(eventId, auth.uid, rsvpStatus, nowIso(), nowIso()).run();
  return json(c, { ok: true, status: rsvpStatus });
}

// ---------------------------------------------------------------------------
// Missing Ecosystem Route Handlers (from audit)
// ---------------------------------------------------------------------------

async function handleEcosystemMember(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const profile = await db.prepare("SELECT uid, full_name, age, gender, location, bio, interests, photos, verified, plan_tier, created_at FROM profiles WHERE uid = ?")
    .bind(auth.uid).first<Record<string, unknown>>();
  
  if (!profile) return fail(c, "Profile not found", 404);
  
  return json(c, {
    member: {
      uid: profile.uid,
      fullName: profile.full_name,
      age: profile.age,
      gender: profile.gender,
      location: profile.location,
      bio: profile.bio,
      interests: safeJson<string[]>(profile.interests, []),
      photos: safeJson<string[]>(profile.photos, []),
      verified: profile.verified,
      planTier: profile.plan_tier,
      createdAt: profile.created_at,
    }
  });
}

async function handleEcosystemEarnings(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const stats = await db.prepare("SELECT virtual_credits FROM profiles WHERE uid = ?")
    .bind(auth.uid).first<{ virtual_credits: number }>();
  
  const wallet = await db.prepare(
    "SELECT coins_balance, total_coins_earned, total_coins_spent FROM user_wallets WHERE uid = ?"
  ).bind(auth.uid).first<{ coins_balance: number; total_coins_earned: number; total_coins_spent: number }>();
  const transactions = await db.prepare(`
    SELECT id, type, amount, balance_after, description, created_at
    FROM wallet_transactions
    WHERE uid = ? AND currency = 'coins'
    ORDER BY created_at DESC
    LIMIT 50
  `).bind(auth.uid).all<Record<string, unknown>>();
  
  return json(c, {
    earnings: {
      currentBalance: Number(wallet?.coins_balance ?? 0) + Number(stats?.virtual_credits ?? 0),
      totalEarned: Number(wallet?.total_coins_earned ?? 0),
      totalSpent: Number(wallet?.total_coins_spent ?? 0),
      transactions: (transactions.results || []).map(t => ({
        id: t.id,
        type: t.type,
        amount: Number(t.amount),
        balanceAfter: Number(t.balance_after),
        description: t.description,
        createdAt: t.created_at,
      }))
    }
  });
}

async function handleEcosystemEvents(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 100);
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const events = await db.prepare(`
    SELECT e.id, e.title, e.description, e.starts_at, e.ends_at, e.venue_label, e.venue_url,
           e.capacity, e.status, e.created_at,
           (SELECT COUNT(*) FROM event_rsvps WHERE event_id = e.id AND status IN ('going', 'checked_in')) AS attendee_count,
           (SELECT status FROM event_rsvps WHERE event_id = e.id AND uid = ?) AS my_rsvp
    FROM community_events e
    WHERE e.status = 'published'
    ORDER BY e.starts_at ASC
    LIMIT ? OFFSET ?
  `).bind(auth.uid, limit, offset).all<Record<string, unknown>>();
  
  return json(c, {
    events: (events.results || []).map(e => ({
      id: e.id,
      title: e.title,
      description: e.description,
      startsAt: e.starts_at,
      endsAt: e.ends_at,
      venueLabel: e.venue_label,
      venueUrl: e.venue_url,
      capacity: Number(e.capacity),
      status: e.status,
      attendeeCount: Number(e.attendee_count),
      myRsvp: e.my_rsvp,
      createdAt: e.created_at,
    }))
  });
}

async function handleEcosystemEventAttendance(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  const eventId = c.req.param("eventId");
  if (!ID_RE.test(eventId)) return fail(c, "Invalid event", 400);
  if (!(await rate(auth.uid, "event-rsvp", 20, 60_000))) return fail(c, "Too many RSVP changes. Try again shortly.", 429);

  const db = getDB();
  const stamp = nowIso();
  const event = await db.prepare("SELECT id, capacity FROM community_events WHERE id = ? AND status = 'published'")
    .bind(eventId).first<{ id: string; capacity: number }>();
  if (!event) return fail(c, "Event not found", 404);
  const result = await db.prepare(`
    INSERT INTO event_rsvps (event_id, uid, status, created_at, updated_at)
    VALUES (?, ?, CASE WHEN (
      SELECT COUNT(*) FROM event_rsvps WHERE event_id = ? AND status IN ('going','checked_in') AND uid <> ?
    ) < ? THEN 'going' ELSE 'waitlisted' END, ?, ?)
    ON CONFLICT(event_id, uid) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
  `).bind(eventId, auth.uid, eventId, auth.uid, Number(event.capacity), stamp, stamp).run();
  if (!Number(result.meta?.changes ?? 0)) return fail(c, "Could not save your RSVP", 409);
  const rsvp = await db.prepare("SELECT status FROM event_rsvps WHERE event_id = ? AND uid = ?")
    .bind(eventId, auth.uid).first<{ status: string }>();
  return json(c, { ok: true, eventId, status: rsvp?.status ?? "waitlisted" });
}

async function handleEcosystemMentorship(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 100);
  
  const mentorships = await db.prepare(`
    SELECT m.id, m.mentor_uid, m.mentee_uid, m.type, m.status, m.scheduled_for, m.duration_minutes, m.created_at,
           p1.full_name as mentor_name, p2.full_name as mentee_name
    FROM mentorship_sessions m
    LEFT JOIN profiles p1 ON p1.uid = m.mentor_uid
    LEFT JOIN profiles p2 ON p2.uid = m.mentee_uid
    WHERE m.mentor_uid = ? OR m.mentee_uid = ?
    ORDER BY m.created_at DESC
    LIMIT ?
  `).bind(auth.uid, auth.uid, limit).all<Record<string, unknown>>();
  
  return json(c, {
    mentorship: (mentorships.results || []).map(m => ({
      id: m.id,
      mentorUid: m.mentor_uid,
      menteeUid: m.mentee_uid,
      topic: m.type,
      status: m.status,
      scheduledAt: m.scheduled_for,
      durationMinutes: Number(m.duration_minutes),
      mentorName: m.mentor_name,
      menteeName: m.mentee_name,
      createdAt: m.created_at,
    }))
  });
}

async function handleEcosystemMentorshipSessions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const topic = cleanText(body.topic, 100);
  const menteeUid = cleanText(body.menteeUid, 128);
  const scheduledAt = typeof body.scheduledAt === "string" ? body.scheduledAt : "";
  const durationMinutes = Math.min(Math.max(15, Number(body.durationMinutes) || 60), 180);
  
  if (!topic || !menteeUid || !Number.isFinite(Date.parse(scheduledAt)) || Date.parse(scheduledAt) <= Date.now()) return fail(c, "A topic, mentee, and future scheduled time are required", 400);
  if (menteeUid === auth.uid) return fail(c, "Cannot mentor yourself", 400);
  
  const db = getDB();
  const mentee = await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(menteeUid).first();
  if (!mentee) return fail(c, "Mentee not found", 404);
  
  const id = `mentor_${crypto.randomUUID()}`;
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO mentorship_sessions (id, mentor_uid, mentee_uid, type, status, scheduled_for, duration_minutes, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)
  `).bind(id, auth.uid, menteeUid, topic, scheduledAt, durationMinutes, stamp, stamp).run();
  
  return json(c, {
    session: {
      id,
      mentorUid: auth.uid,
      menteeUid,
      topic,
      status: 'scheduled',
      scheduledAt,
      durationMinutes,
      createdAt: stamp,
    }
  }, 201);
}

async function handleEcosystemDeviceSecurity(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const devices = await db.prepare(`
    SELECT device_id, platform, app_version, os_version, first_seen, last_seen, is_active
    FROM profile_devices
    WHERE uid = ?
    ORDER BY last_seen DESC
  `).bind(auth.uid).all<Record<string, unknown>>();
  
  return json(c, {
    deviceSecurity: {
      devices: (devices.results || []).map(d => ({
        deviceId: d.device_id,
        platform: d.platform,
        appVersion: d.app_version,
        osVersion: d.os_version,
        firstSeen: d.first_seen,
        lastSeen: d.last_seen,
        isActive: Boolean(d.is_active),
      }))
    }
  });
}

export function registerEcosystemRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Loyalty Program Routes
  app.get("/api/loyalty/status", handleLoyaltyStatus);
  app.get("/api/loyalty/transactions", handleLoyaltyTransactions);
  app.post("/api/loyalty/daily-login", handleDailyLogin);
  app.post("/api/loyalty/achievements", handleClaimAchievement);
  app.post("/api/loyalty/anniversary-gift", handleAnniversaryGift);

  // Wellness & Mood Tracking Routes
  app.post("/api/wellness/mood", handleMoodCheckin);
  app.get("/api/wellness/mood/analytics", handleMoodAnalytics);
  app.get("/api/wellness/insights", handleWellnessInsights);
  app.post("/api/wellness/insights/:id/acknowledge", handleAcknowledgeInsight);
  app.get("/api/wellness/mood/daily", handleDailyMoodStats);

  // Community Circles Routes (extended)
  app.get("/api/communities/:id", handleCircleDetail);
  app.get("/api/communities/:id/members", handleCircleMembers);
  app.get("/api/circles/:id/members", getCircleMembers);
  app.post("/api/circles/:id/posts", createCirclePost);
  app.get("/api/circles/:id/posts", getCirclePosts);
  app.post("/api/circles/:id/events", createCircleEvent);
  app.post("/api/circles/events/:id/rsvp", rsvpToEvent);

  // Existing ecosystem routes
  app.get("/api/feature-flags", handleFlags);
  app.patch("/api/communities/:id", handleCircleUpdate);
  app.delete("/api/communities/:id", handleCircleArchive);
  app.get("/api/communities", handleCircles);
  app.post("/api/communities", handleCircles);
  app.post("/api/communities/:id/join", handleCircleMembership);
  app.post("/api/communities/:id/leave", handleCircleMembership);
  app.post("/api/communities/:id/members/:uid", moderateCircleMembership);
  app.get("/api/community/events/discover", handleEventDiscovery);
  app.get("/api/community/events", handleEvents);
  app.post("/api/community/events", handleEvents);
  app.patch("/api/community/events/:id", handleEventUpdate);
  app.post("/api/community/events/:id/cancel", handleEventCancel);
  app.get("/api/community/events/:id/attendees", handleEventAttendees);
  app.post("/api/community/events/:id/rsvp", rsvpEvent);
  app.get("/api/community/events/:id/chat", handleEventChat);
  app.post("/api/community/events/:id/chat", handleEventChat);
  app.post("/api/community/events/:id/checkin", handleEventCheckin);
  app.post("/api/community/events/:id/checkin-token", handleEventCheckinToken);
  app.post("/api/community/events/:id/interest", handleEventInterest);
  app.get("/api/chat/scheduled", handleScheduledMessages);
  app.post("/api/chat/scheduled", handleScheduledMessages);
  app.delete("/api/chat/scheduled/:id", handleScheduledMessages);
  app.post("/api/chat/translate", handleTranslation);
  app.post("/api/chat/transcribe", handleTranscription);
  app.post("/api/experiments/events", handleExperimentEvent);
  app.get("/api/experiments", handleExperiments);
  app.post("/api/speed-dating", handleSpeedDating);
  app.get("/api/speed-dating/:id", handleSpeedDating);
  app.post("/api/speed-dating/:id/join", handleSpeedDating);
  app.post("/api/speed-dating/:id/leave", handleSpeedDating);
  app.post("/api/speed-dating/:id/start", handleSpeedDating);
  app.post("/api/speed-dating/:id/vote", handleSpeedDating);
  app.post("/api/compatibility/feedback", handleCompatibilityFeedback);
  app.get("/api/compatibility/feedback", handleCompatibilityFeedback);
  app.get("/api/privacy/control-center", handlePrivacy);
  app.put("/api/privacy/control-center", handlePrivacy);
  app.post("/api/privacy/sessions/revoke-all", revokeAllSessions);
  app.get("/api/support/tickets", handleTickets);
  app.post("/api/support/tickets", handleTickets);
  app.get("/api/support/tickets/:id", handleTickets);
  app.post("/api/support/tickets/:id", handleTickets);
  app.get("/api/safety/trusted-contacts", handleContact);
  app.post("/api/safety/trusted-contacts", handleContact);
  app.delete("/api/safety/trusted-contacts/:id", revokeContact);
  app.post("/api/safety/trusted-contact/accept", acceptContact);
  app.post("/api/safety/date-plans/:id/share-contact", handleShareDatePlan);
  app.get("/api/calendar/:type/:id", handleCalendar);
  app.get("/api/profile/verification", handleVerification);
  app.post("/api/profile/verification", handleVerification);
  app.get("/api/admin/ecosystem/flags", handleAdminFlags);
  app.put("/api/admin/ecosystem/flags", handleAdminFlags);
  app.get("/api/admin/ecosystem/flags/:key/history", handleFlagHistory);
  app.post("/api/admin/ecosystem/flags/:key/restore", handleFlagHistory);
  app.get("/api/admin/ecosystem/experiments", handleExperiments);
  app.post("/api/admin/ecosystem/experiments", handleExperiments);
  app.get("/api/admin/ecosystem/trust", handleAdminTrust);
  app.post("/api/admin/ecosystem/trust", handleAdminTrust);
  app.get("/api/admin/ecosystem/reliability", handleReliability);
  app.post("/api/admin/ecosystem/reliability", handleReliability);

  // Missing ecosystem routes from audit
  app.get("/api/ecosystem/member", handleEcosystemMember);
  app.get("/api/ecosystem/earnings", handleEcosystemEarnings);
  app.get("/api/ecosystem/events", handleEcosystemEvents);
  app.post("/api/ecosystem/events/:eventId/attend", handleEcosystemEventAttendance);
  app.get("/api/ecosystem/mentorship", handleEcosystemMentorship);
  app.post("/api/ecosystem/mentorship/sessions", handleEcosystemMentorshipSessions);
  app.get("/api/ecosystem/device-security", handleEcosystemDeviceSecurity);
}
