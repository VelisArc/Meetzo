import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface VirtualEvent {
  id: string;
  hostUid: string;
  title: string;
  description: string;
  eventType: "speed_dating" | "mixer" | "workshop" | "watch_party" | "game_night" | "discussion" | "custom";
  category: string;
  tags: string[];
  startTime: string;
  endTime: string;
  timezone: string;
  maxParticipants: number;
  currentParticipants: number;
  isPublic: boolean;
  requiresApproval: boolean;
  entryFeeCredits: number;
  minAge?: number;
  maxAge?: number;
  genderPreference?: "any" | "men" | "women" | "non_binary";
  location?: string; // Virtual room link
  thumbnailUrl?: string;
  status: "scheduled" | "live" | "ended" | "cancelled";
  settings: EventSettings;
  createdAt: string;
  updatedAt: string;
}

interface EventSettings {
  allowChat: boolean;
  allowVideo: boolean;
  allowScreenShare: boolean;
  matchmakingEnabled: boolean;
  icebreakersEnabled: boolean;
  recordingEnabled: boolean;
  waitlistEnabled: boolean;
  reminderMinutes: number[];
  coHosts: string[];
  moderators: string[];
}

interface EventRegistration {
  id: string;
  eventId: string;
  userId: string;
  status: "registered" | "waitlisted" | "attended" | "cancelled" | "no_show";
  registeredAt: string;
  attendedAt?: string;
  checkedInAt?: string;
  feedback?: EventFeedback;
}

interface EventFeedback {
  rating: number;
  comment?: string;
  wouldRecommend: boolean;
  submittedAt: string;
}

interface VirtualRoom {
  eventId: string;
  roomId: string;
  hostUid: string;
  participants: RoomParticipant[];
  status: "waiting" | "live" | "ended";
  currentActivity?: RoomActivity;
  startedAt?: string;
  endedAt?: string;
}

interface RoomParticipant {
  uid: string;
  name: string;
  avatarUrl?: string;
  joinedAt: string;
  isHost: boolean;
  isCoHost: boolean;
  isModerator: boolean;
  videoEnabled: boolean;
  audioEnabled: boolean;
  handRaised: boolean;
  currentTable?: string; // For speed dating / breakout rooms
}

interface RoomActivity {
  type: "intro" | "speed_date" | "breakout" | "group_chat" | "game" | "poll" | "qna" | "custom";
  title: string;
  description?: string;
  duration?: number; // seconds
  startedAt: string;
  participants: string[]; // uids
  settings: Record<string, unknown>;
}

interface SpeedDateRound {
  id: string;
  eventId: string;
  roundNumber: number;
  pairs: SpeedDatePair[];
  startTime: string;
  endTime: string;
  status: "pending" | "active" | "completed";
}

interface SpeedDatePair {
  userA: string;
  userB: string;
  tableId: string;
  matched: boolean;
  interestExpressed: Record<string, boolean>; // uid -> boolean
}

// Rate limiters
const EVENT_CREATE_LIMIT = async (uid: string) => checkRateLimit(getDB(), `event_create:${uid}`, 5, 86_400_000);
const EVENT_REGISTER_LIMIT = async (uid: string) => checkRateLimit(getDB(), `event_register:${uid}`, 20, 3_600_000);

// Default settings
const DEFAULT_EVENT_SETTINGS: EventSettings = {
  allowChat: true,
  allowVideo: true,
  allowScreenShare: false,
  matchmakingEnabled: true,
  icebreakersEnabled: true,
  recordingEnabled: false,
  waitlistEnabled: true,
  reminderMinutes: [1440, 60, 15], // 24h, 1h, 15min
  coHosts: [],
  moderators: [],
};

// Validation helpers
function validateEventInput(body: Record<string, unknown>): { valid: boolean; error?: string; data?: Partial<VirtualEvent> } {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const eventType = typeof body.eventType === "string" ? body.eventType : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const startTime = typeof body.startTime === "string" ? body.startTime : "";
  const endTime = typeof body.endTime === "string" ? body.endTime : "";
  const timezone = typeof body.timezone === "string" ? body.timezone : "UTC";
  const maxParticipants = Number.isInteger(body.maxParticipants) ? Number(body.maxParticipants) : 50;
  const isPublic = body.isPublic !== false;
  const requiresApproval = body.requiresApproval === true;
  const entryFeeCredits = Number.isInteger(body.entryFeeCredits) ? Number(body.entryFeeCredits) : 0;
  const tags = Array.isArray(body.tags) ? body.tags.filter((t): t is string => typeof t === "string" && t.length > 0).slice(0, 10) : [];

  const validTypes = ["speed_dating", "mixer", "workshop", "watch_party", "game_night", "discussion", "custom"];
  const validCategories = ["dating", "social", "learning", "entertainment", "wellness", "professional", "hobby", "other"];

  if (!title || title.length < 3 || title.length > 120) return { valid: false, error: "Title must be 3-120 characters" };
  if (!description || description.length < 10 || description.length > 5000) return { valid: false, error: "Description must be 10-5000 characters" };
  if (!validTypes.includes(eventType)) return { valid: false, error: "Invalid event type" };
  if (!validCategories.includes(category)) return { valid: false, error: "Invalid category" };

  const startMs = Date.parse(startTime);
  const endMs = Date.parse(endTime);
  const now = Date.now();

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return { valid: false, error: "Invalid date format" };
  if (startMs < now + 5 * 60_000) return { valid: false, error: "Event must start at least 5 minutes in the future" };
  if (endMs <= startMs) return { valid: false, error: "End time must be after start time" };
  if (endMs > startMs + 12 * 60 * 60_000) return { valid: false, error: "Event cannot exceed 12 hours" };
  if (maxParticipants < 2 || maxParticipants > 1000) return { valid: false, error: "Max participants must be 2-1000" };
  if (entryFeeCredits < 0 || entryFeeCredits > 10000) return { valid: false, error: "Entry fee must be 0-10000 credits" };

  return {
    valid: true,
    data: {
      title,
      description,
      eventType: eventType as VirtualEvent["eventType"],
      category,
      startTime: new Date(startMs).toISOString(),
      endTime: new Date(endMs).toISOString(),
      timezone,
      maxParticipants,
      isPublic,
      requiresApproval,
      entryFeeCredits,
      tags,
    },
  };
}

// Event CRUD
export async function createVirtualEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  if (!(await EVENT_CREATE_LIMIT(auth.uid))) return err("Event creation limit reached. Try again tomorrow.", 429);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const validation = validateEventInput(body);

  if (!validation.valid) return err(validation.error!, 400);

  const db = getDB();
  const eventId = crypto.randomUUID();
  const timestamp = nowIso();

  const settings: EventSettings = {
    ...DEFAULT_EVENT_SETTINGS,
    ...(typeof body.settings === "object" && body.settings ? body.settings as Partial<EventSettings> : {}),
  };

  await db.prepare(`
    INSERT INTO virtual_events (
      id, host_uid, title, description, event_type, category, tags,
      start_time, end_time, timezone, max_participants, current_participants,
      is_public, requires_approval, entry_fee_credits,
      min_age, max_age, gender_preference, location, thumbnail_url,
      status, settings, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?)
  `).bind(
    eventId,
    auth.uid,
    validation.data!.title,
    validation.data!.description,
    validation.data!.eventType,
    validation.data!.category,
    JSON.stringify(validation.data!.tags),
    validation.data!.startTime,
    validation.data!.endTime,
    validation.data!.timezone,
    validation.data!.maxParticipants,
    validation.data!.isPublic ? 1 : 0,
    validation.data!.requiresApproval ? 1 : 0,
    validation.data!.entryFeeCredits,
    Number.isInteger(body.minAge) ? Number(body.minAge) : null,
    Number.isInteger(body.maxAge) ? Number(body.maxAge) : null,
    ["any", "men", "women", "non_binary"].includes(String(body.genderPreference || "any")) ? body.genderPreference : "any",
    typeof body.location === "string" ? body.location.trim().slice(0, 500) : null,
    typeof body.thumbnailUrl === "string" ? body.thumbnailUrl.trim().slice(0, 500) : null,
    JSON.stringify(settings),
    timestamp,
    timestamp
  ).run();

  // Auto-register host
  await db.prepare(`
    INSERT INTO virtual_event_registrations (id, event_id, user_id, status, registered_at)
    VALUES (?, ?, ?, 'registered', ?)
  `).bind(crypto.randomUUID(), eventId, auth.uid, timestamp).run();

  // Update participant count
  await db.prepare("UPDATE virtual_events SET current_participants = 1 WHERE id = ?").bind(eventId).run();

  const event = await getVirtualEvent(eventId);
  return json({ event }, 201);
}

export async function getVirtualEvent(eventId: string): Promise<VirtualEvent | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM virtual_events WHERE id = ?").bind(eventId).first<{
    id: string;
    host_uid: string;
    title: string;
    description: string;
    event_type: string;
    category: string;
    tags: string;
    start_time: string;
    end_time: string;
    timezone: string;
    max_participants: number;
    current_participants: number;
    is_public: number;
    requires_approval: number;
    entry_fee_credits: number;
    min_age: number | null;
    max_age: number | null;
    gender_preference: string;
    location: string | null;
    thumbnail_url: string | null;
    status: string;
    settings: string;
    created_at: string;
    updated_at: string;
  }>();

  if (!row) return null;

  return {
    id: row.id,
    hostUid: row.host_uid,
    title: row.title,
    description: row.description,
    eventType: row.event_type as VirtualEvent["eventType"],
    category: row.category,
    tags: JSON.parse(row.tags),
    startTime: row.start_time,
    endTime: row.end_time,
    timezone: row.timezone,
    maxParticipants: row.max_participants,
    currentParticipants: row.current_participants,
    isPublic: Boolean(row.is_public),
    requiresApproval: Boolean(row.requires_approval),
    entryFeeCredits: row.entry_fee_credits,
    minAge: row.min_age || undefined,
    maxAge: row.max_age || undefined,
    genderPreference: row.gender_preference as VirtualEvent["genderPreference"],
    location: row.location || undefined,
    thumbnailUrl: row.thumbnail_url || undefined,
    status: row.status as VirtualEvent["status"],
    settings: JSON.parse(row.settings),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listVirtualEvents(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20)), 50);
  const offset = Math.max(0, Number(c.req.query("offset") || 0));
  const status = c.req.query("status") || "scheduled";
  const category = c.req.query("category") || "";
  const eventType = c.req.query("eventType") || "";
  const search = c.req.query("search")?.trim().toLowerCase() || "";
  const upcomingOnly = c.req.query("upcoming") !== "false";
  const mineOnly = c.req.query("mine") === "true";

  let sql = `
    SELECT e.*, p.full_name as host_name, p.photos as host_photos,
      (SELECT COUNT(*) FROM virtual_event_registrations r WHERE r.event_id = e.id AND r.status = 'registered') as reg_count,
      (SELECT r.status FROM virtual_event_registrations r WHERE r.event_id = e.id AND r.user_id = ? LIMIT 1) as attendee_status
    FROM virtual_events e
    JOIN profiles p ON p.uid = e.host_uid
    WHERE e.status IN ('scheduled', 'live')
  `;
  const params: unknown[] = [auth.uid];

  if (upcomingOnly) {
    sql += " AND e.start_time > ?";
    params.push(nowIso());
  }

  if (status && status !== "all") {
    sql += " AND e.status = ?";
    params.push(status);
  }

  if (category) {
    sql += " AND e.category = ?";
    params.push(category);
  }

  if (eventType) {
    sql += " AND e.event_type = ?";
    params.push(eventType);
  }

  if (search) {
    const pattern = `%${search.replace(/[%_]/g, "\\$&")}%`;
    sql += " AND (LOWER(e.title) LIKE ? ESCAPE '\\' OR LOWER(e.description) LIKE ? ESCAPE '\\' OR LOWER(e.category) LIKE ? ESCAPE '\\')";
    params.push(pattern, pattern, pattern);
  }

  if (mineOnly) {
    sql += ` AND (e.host_uid = ? OR EXISTS (
      SELECT 1 FROM virtual_event_registrations r
      WHERE r.event_id = e.id AND r.user_id = ? AND r.status IN ('registered', 'waitlisted', 'attended')
    ))`;
    params.push(auth.uid, auth.uid);
  }

  // Only show public events or events user is registered for
  sql += ` AND (e.is_public = 1 OR e.host_uid = ? OR EXISTS (
    SELECT 1 FROM virtual_event_registrations r WHERE r.event_id = e.id AND r.user_id = ? AND r.status IN ('registered', 'waitlisted', 'attended')
  ))`;
  params.push(auth.uid, auth.uid);

  sql += " ORDER BY e.start_time ASC LIMIT ? OFFSET ?";
  params.push(limit + 1, offset);

  const rows = await db.prepare(sql).bind(...params).all<{
    id: string;
    host_uid: string;
    title: string;
    description: string;
    event_type: string;
    category: string;
    tags: string;
    start_time: string;
    end_time: string;
    timezone: string;
    max_participants: number;
    current_participants: number;
    is_public: number;
    requires_approval: number;
    entry_fee_credits: number;
    min_age: number | null;
    max_age: number | null;
    gender_preference: string;
    location: string | null;
    thumbnail_url: string | null;
    status: string;
    settings: string;
    created_at: string;
    updated_at: string;
    host_name: string;
    host_photos: string | null;
    reg_count: number;
    attendee_status: string | null;
  }>();

  const events = (rows.results || []).slice(0, limit).map(row => ({
    id: row.id,
    hostUid: row.host_uid,
    hostName: row.host_name,
    hostPhotos: row.host_photos ? JSON.parse(row.host_photos) : [],
    attendeeStatus: row.attendee_status || undefined,
    title: row.title,
    description: row.description,
    eventType: row.event_type,
    category: row.category,
    tags: JSON.parse(row.tags),
    startTime: row.start_time,
    endTime: row.end_time,
    timezone: row.timezone,
    maxParticipants: row.max_participants,
    currentParticipants: row.current_participants,
    registeredCount: row.reg_count,
    isPublic: Boolean(row.is_public),
    requiresApproval: Boolean(row.requires_approval),
    entryFeeCredits: row.entry_fee_credits,
    minAge: row.min_age || undefined,
    maxAge: row.max_age || undefined,
    genderPreference: row.gender_preference,
    location: row.location,
    thumbnailUrl: row.thumbnail_url,
    status: row.status,
    settings: JSON.parse(row.settings),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  return json({ events, hasMore: (rows.results || []).length > limit });
}

export async function registerForEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  if (!(await EVENT_REGISTER_LIMIT(auth.uid))) return err("Too many registration attempts. Please wait.", 429);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const db = getDB();
  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);

  if (event.status !== "scheduled") return err("Cannot register for this event", 400);
  if (event.hostUid === auth.uid) return err("You are the host of this event", 400);

  // Check existing registration
  const existing = await db.prepare(`
    SELECT status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
  `).bind(eventId, auth.uid).first<{ status: string }>();

  if (existing) {
    if (existing.status === "cancelled") {
      // Re-register
      await db.prepare(`
        UPDATE virtual_event_registrations SET status = 'registered', registered_at = ?
        WHERE event_id = ? AND user_id = ?
      `).bind(nowIso(), eventId, auth.uid).run();
      return json({ status: "registered" });
    }
    return err(`Already ${existing.status}`, 409);
  }

  // Check capacity
  if (event.currentParticipants >= event.maxParticipants) {
    if (!event.settings.waitlistEnabled) return err("Event is full", 409);

    // Add to waitlist
    await db.prepare(`
      INSERT INTO virtual_event_registrations (id, event_id, user_id, status, registered_at)
      VALUES (?, ?, ?, 'waitlisted', ?)
    `).bind(crypto.randomUUID(), eventId, auth.uid, nowIso()).run();

    return json({ status: "waitlisted", position: await getWaitlistPosition(eventId, auth.uid) });
  }

  // Check entry fee
  if (event.entryFeeCredits > 0) {
    const profile = await db.prepare("SELECT virtual_credits FROM profiles WHERE uid = ?").bind(auth.uid).first<{ virtual_credits: number }>();
    if (!profile || profile.virtual_credits < event.entryFeeCredits) {
      return err(`Insufficient credits. Need ${event.entryFeeCredits} credits.`, 402);
    }
    // Deduct credits
    await db.prepare("UPDATE profiles SET virtual_credits = virtual_credits - ? WHERE uid = ?").bind(event.entryFeeCredits, auth.uid).run();
  }

  // Check age/gender preferences
  const userProfile = await db.prepare("SELECT age, gender FROM profiles WHERE uid = ?").bind(auth.uid).first<{ age: number | null; gender: string | null }>();
  if (event.minAge && userProfile?.age && userProfile.age < event.minAge) return err("You don't meet the minimum age requirement", 403);
  if (event.maxAge && userProfile?.age && userProfile.age > event.maxAge) return err("You exceed the maximum age requirement", 403);
  if (event.genderPreference !== "any" && userProfile?.gender && userProfile.gender !== event.genderPreference) {
    return err("This event has gender-specific requirements", 403);
  }

  // Register
  const status = event.requiresApproval ? "pending" : "registered";
  await db.prepare(`
    INSERT INTO virtual_event_registrations (id, event_id, user_id, status, registered_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), eventId, auth.uid, status, nowIso()).run();

  if (status === "registered") {
    await db.prepare("UPDATE virtual_events SET current_participants = current_participants + 1 WHERE id = ?").bind(eventId).run();
  }

  return json({ status });
}

export async function cancelRegistration(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const db = getDB();
  const reg = await db.prepare(`
    SELECT status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
  `).bind(eventId, auth.uid).first<{ status: string }>();

  if (!reg || reg.status === "cancelled") return err("No active registration", 404);

  const event = await getVirtualEvent(eventId);
  const wasRegistered = reg.status === "registered";

  await db.prepare(`
    UPDATE virtual_event_registrations SET status = 'cancelled' WHERE event_id = ? AND user_id = ?
  `).bind(eventId, auth.uid).run();

  if (wasRegistered && event) {
    await db.prepare("UPDATE virtual_events SET current_participants = current_participants - 1 WHERE id = ?").bind(eventId).run();

    // Promote from waitlist
    if (event.settings.waitlistEnabled) {
      const nextInLine = await db.prepare(`
        SELECT user_id FROM virtual_event_registrations
        WHERE event_id = ? AND status = 'waitlisted'
        ORDER BY registered_at ASC LIMIT 1
      `).bind(eventId).first<{ user_id: string }>();

      if (nextInLine) {
        await db.prepare(`
          UPDATE virtual_event_registrations SET status = 'registered' WHERE event_id = ? AND user_id = ?
        `).bind(eventId, nextInLine.user_id).run();

        await db.prepare("UPDATE virtual_events SET current_participants = current_participants + 1 WHERE id = ?").bind(eventId).run();

        // Notify promoted user (would trigger push notification)
        await createNotification(nextInLine.user_id, "event_promoted", `You're off the waitlist for "${event.title}"!`, `/events/${eventId}`, auth.uid);
      }
    }
  }

  return json({ ok: true });
}

export async function checkInToVirtualEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.status !== "live") return err("Check-in is available while the event is live", 400);

  const db = getDB();
  const registration = await db.prepare(
    "SELECT id, status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?"
  ).bind(eventId, auth.uid).first<{ id: string; status: string }>();
  if (!registration || !["registered", "attended"].includes(registration.status)) {
    return err("Register for this event before checking in", 403);
  }

  if (registration.status !== "attended") {
    await db.prepare(
      "UPDATE virtual_event_registrations SET status = 'attended', attended_at = ? WHERE id = ?"
    ).bind(nowIso(), registration.id).run();
  }

  return json({ ok: true, status: "attended" });
}

async function getWaitlistPosition(eventId: string, userId: string): Promise<number> {
  const db = getDB();
  const position = await db.prepare(`
    SELECT COUNT(*) + 1 as position FROM virtual_event_registrations
    WHERE event_id = ? AND status = 'waitlisted' AND registered_at <= (
      SELECT registered_at FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
    )
  `).bind(eventId, eventId, userId).first<{ position: number }>();
  return position?.position || 1;
}

async function createNotification(uid: string, kind: string, title: string, url: string, actorUid: string): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO notifications (id, uid, category, kind, title, body, url, actor_uid, created_at)
    VALUES (?, ?, 'event', ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), uid, kind, title, title, url, actorUid, nowIso()).run();
}

// Event detail
export async function getEventDetail(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);

  // Check access
  if (!event.isPublic) {
    const reg = await getDB().prepare(`
      SELECT status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
    `).bind(eventId, auth.uid).first<{ status: string }>();

    if (!reg || !["registered", "waitlisted", "attended"].includes(reg.status)) {
      if (event.hostUid !== auth.uid) return err("Access denied", 403);
    }
  }

  // Get registrations
  const registrations = await getDB().prepare(`
    SELECT r.user_id, r.status, r.registered_at, r.attended_at, p.full_name, p.photos, p.age, p.city
    FROM virtual_event_registrations r
    JOIN profiles p ON p.uid = r.user_id
    WHERE r.event_id = ? AND r.status IN ('registered', 'waitlisted', 'attended')
    ORDER BY r.status = 'waitlisted', r.registered_at ASC
  `).bind(eventId).all<{
    user_id: string;
    status: string;
    registered_at: string;
    attended_at: string | null;
    full_name: string;
    photos: string | null;
    age: number | null;
    city: string | null;
  }>();

  const userReg = registrations.results?.find(r => r.user_id === auth.uid);

  return json({
    event,
    registrations: (registrations.results || []).map(r => ({
      userId: r.user_id,
      status: r.status,
      registeredAt: r.registered_at,
      attendedAt: r.attended_at,
      name: r.full_name,
      photos: r.photos ? JSON.parse(r.photos) : [],
      age: r.age,
      city: r.city,
    })),
    userRegistration: userReg ? {
      status: userReg.status,
      registeredAt: userReg.registered_at,
    } : null,
  });
}

// Host controls
export async function updateEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can update this event", 403);
  if (event.status !== "scheduled") return err("Cannot update a live or ended event", 400);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const validation = validateEventInput(body);

  if (!validation.valid) return err(validation.error!, 400);

  const db = getDB();
  const timestamp = nowIso();

  await db.prepare(`
    UPDATE virtual_events SET
      title = ?, description = ?, event_type = ?, category = ?, tags = ?,
      start_time = ?, end_time = ?, timezone = ?, max_participants = ?,
      is_public = ?, requires_approval = ?, entry_fee_credits = ?,
      min_age = ?, max_age = ?, gender_preference = ?, location = ?, thumbnail_url = ?,
      settings = ?, updated_at = ?
    WHERE id = ?
  `).bind(
    validation.data!.title,
    validation.data!.description,
    validation.data!.eventType,
    validation.data!.category,
    JSON.stringify(validation.data!.tags),
    validation.data!.startTime,
    validation.data!.endTime,
    validation.data!.timezone,
    validation.data!.maxParticipants,
    validation.data!.isPublic ? 1 : 0,
    validation.data!.requiresApproval ? 1 : 0,
    validation.data!.entryFeeCredits,
    Number.isInteger(body.minAge) ? Number(body.minAge) : null,
    Number.isInteger(body.maxAge) ? Number(body.maxAge) : null,
    ["any", "men", "women", "non_binary"].includes(String(body.genderPreference || "any")) ? body.genderPreference : "any",
    typeof body.location === "string" ? body.location.trim().slice(0, 500) : null,
    typeof body.thumbnailUrl === "string" ? body.thumbnailUrl.trim().slice(0, 500) : null,
    JSON.stringify({ ...event.settings, ...(typeof body.settings === "object" ? body.settings : {}) }),
    timestamp,
    eventId
  ).run();

  return json({ ok: true });
}

export async function cancelEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can cancel this event", 403);
  if (event.status === "cancelled") return err("Event already cancelled", 400);
  if (event.status === "ended") return err("Cannot cancel an ended event", 400);

  const db = getDB();
  await db.prepare("UPDATE virtual_events SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(nowIso(), eventId).run();

  // Notify all registered users
  const registrations = await db.prepare(`
    SELECT user_id FROM virtual_event_registrations WHERE event_id = ? AND status IN ('registered', 'waitlisted')
  `).bind(eventId).all<{ user_id: string }>();

  for (const reg of registrations.results || []) {
    await createNotification(reg.user_id, "event_cancelled", `"${event.title}" has been cancelled`, `/events/${eventId}`, auth.uid);
  }

  return json({ ok: true });
}

// Virtual room management
export async function startEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can start this event", 403);
  if (event.status !== "scheduled") return err("Event is not in scheduled state", 400);

  const now = Date.now();
  const startTime = Date.parse(event.startTime);
  if (now < startTime - 15 * 60_000) return err("Cannot start more than 15 minutes early", 400);

  const db = getDB();
  await db.prepare("UPDATE virtual_events SET status = 'live', updated_at = ? WHERE id = ?").bind(nowIso(), eventId).run();

  // Create virtual room
  const roomId = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO virtual_rooms (id, event_id, host_uid, participants, status, created_at)
    VALUES (?, ?, ?, '[]', 'waiting', ?)
  `).bind(roomId, eventId, auth.uid, nowIso()).run();

  // Auto-join registered participants
  const registrations = await db.prepare(`
    SELECT user_id FROM virtual_event_registrations WHERE event_id = ? AND status = 'registered'
  `).bind(eventId).all<{ user_id: string }>();

  for (const reg of registrations.results || []) {
    await addParticipantToRoom(roomId, reg.user_id, auth.uid === reg.user_id);
  }

  // Notify registered users
  for (const reg of registrations.results || []) {
    await createNotification(reg.user_id, "event_started", `"${event.title}" is now live!`, `/events/${eventId}/room`, auth.uid);
  }

  return json({ ok: true, roomId });
}

async function addParticipantToRoom(roomId: string, userId: string, isHost: boolean): Promise<void> {
  const db = getDB();
  const profile = await db.prepare("SELECT full_name, photos FROM profiles WHERE uid = ?").bind(userId).first<{ full_name: string; photos: string | null }>();
  if (!profile) return;

  const participant: RoomParticipant = {
    uid: userId,
    name: profile.full_name,
    avatarUrl: profile.photos ? JSON.parse(profile.photos)[0] : undefined,
    joinedAt: nowIso(),
    isHost,
    isCoHost: false,
    isModerator: false,
    videoEnabled: true,
    audioEnabled: true,
    handRaised: false,
  };

  // Update room participants
  const room = await db.prepare("SELECT participants FROM virtual_rooms WHERE id = ?").bind(roomId).first<{ participants: string }>();
  if (!room) return;

  const participants = JSON.parse(room.participants) as RoomParticipant[];
  participants.push(participant);

  await db.prepare("UPDATE virtual_rooms SET participants = ? WHERE id = ?").bind(JSON.stringify(participants), roomId).run();
}

export async function joinEventRoom(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const db = getDB();
  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);

  // Check registration
  const reg = await db.prepare(`
    SELECT status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
  `).bind(eventId, auth.uid).first<{ status: string }>();

  if (!reg || reg.status !== "registered") {
    if (event.hostUid !== auth.uid) return err("You must be registered to join", 403);
  }

  if (event.status !== "live") return err("Event is not live", 400);

  const room = await db.prepare("SELECT id FROM virtual_rooms WHERE event_id = ? AND status IN ('waiting', 'live')").bind(eventId).first<{ id: string }>();
  if (!room) return err("Room not found", 404);

  await addParticipantToRoom(room.id, auth.uid, false);

  return json({ roomId: room.id });
}

export async function leaveEventRoom(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const db = getDB();
  const room = await db.prepare("SELECT id, participants FROM virtual_rooms WHERE event_id = ?").bind(eventId).first<{ id: string; participants: string }>();
  if (!room) return err("Room not found", 404);

  const participants = JSON.parse(room.participants) as RoomParticipant[];
  const updated = participants.filter(p => p.uid !== auth.uid);

  await db.prepare("UPDATE virtual_rooms SET participants = ? WHERE id = ?").bind(JSON.stringify(updated), room.id).run();

  return json({ ok: true });
}

export async function endEvent(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can end this event", 403);
  if (event.status !== "live") return err("Event is not live", 400);

  const db = getDB();
  await db.prepare("UPDATE virtual_events SET status = 'ended', updated_at = ? WHERE id = ?").bind(nowIso(), eventId).run();

  const room = await db.prepare("SELECT id FROM virtual_rooms WHERE event_id = ?").bind(eventId).first<{ id: string }>();
  if (room) {
    await db.prepare("UPDATE virtual_rooms SET status = 'ended', ended_at = ? WHERE id = ?").bind(nowIso(), room.id).run();
  }

  // Mark attendees
  await db.prepare(`
    UPDATE virtual_event_registrations SET status = 'attended', attended_at = ?
    WHERE event_id = ? AND status = 'registered'
  `).bind(nowIso(), eventId).run();

  return json({ ok: true });
}

// Speed dating logic
export async function startSpeedDating(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can start speed dating", 403);
  if (event.eventType !== "speed_dating") return err("This event is not a speed dating event", 400);
  if (event.status !== "live") return err("Event must be live to start speed dating", 400);

  const db = getDB();
  const room = await db.prepare("SELECT id, participants FROM virtual_rooms WHERE event_id = ? AND status = 'live'").bind(eventId).first<{ id: string; participants: string }>();
  if (!room) return err("Room not found or not live", 400);

  const participants = JSON.parse(room.participants) as RoomParticipant[];
  const daters = participants.filter(p => !p.isHost && !p.isCoHost && !p.isModerator);

  if (daters.length < 2) return err("Need at least 2 participants for speed dating", 400);

  const roundDuration = Number(c.req.query("duration") || 300); // 5 minutes default
  const roundCount = Math.min(daters.length - 1, 10); // Max 10 rounds

  // Generate pairs using round-robin algorithm
  const rounds: SpeedDateRound[] = [];
  const userIds = daters.map(d => d.uid);

  for (let round = 0; round < roundCount; round++) {
    const pairs: SpeedDatePair[] = [];
    const rotated = [...userIds];

    // Simple round-robin pairing
    for (let i = 0; i < rotated.length / 2; i++) {
      const a = rotated[i];
      const b = rotated[rotated.length - 1 - i];
      if (a !== b) {
        pairs.push({
          userA: a,
          userB: b,
          tableId: `table_${i + 1}`,
          matched: false,
          interestExpressed: {},
        });
      }
    }

    // Rotate for next round (keep first fixed, rotate rest)
    if (rotated.length > 2) {
      const fixed = rotated[0];
      const rest = rotated.slice(1);
      const last = rest.pop()!;
      rest.unshift(last);
      userIds.length = 0;
      userIds.push(fixed, ...rest);
    }

    const roundId = crypto.randomUUID();
    const startTime = nowIso();
    const endTime = new Date(Date.now() + roundDuration * 1000).toISOString();

    rounds.push({
      id: roundId,
      eventId,
      roundNumber: round + 1,
      pairs,
      startTime,
      endTime,
      status: round === 0 ? "active" : "pending",
    });

    // Save round
    await db.prepare(`
      INSERT INTO speed_dating_rounds (id, event_id, round_number, pairs, start_time, end_time, status)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(roundId, eventId, round + 1, JSON.stringify(pairs), startTime, endTime, rounds[round].status).run();
  }

  // Update room with current activity
  await db.prepare(`
    UPDATE virtual_rooms SET current_activity = ? WHERE id = ?
  `).bind(JSON.stringify({
    type: "speed_date",
    title: "Speed Dating Round 1",
    description: `${roundDuration / 60} minutes per date`,
    duration: roundDuration,
    startedAt: nowIso(),
    participants: daters.map(d => d.uid),
    settings: { roundDuration, totalRounds: roundCount, currentRound: 1 },
  }), room.id).run();

  return json({ ok: true, rounds: rounds.length, currentRound: 1 });
}

export async function expressSpeedDateInterest(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  const roundId = c.req.param("roundId");
  if (!eventId || !roundId) return err("Event ID and Round ID required", 400);

  const body = await c.req.json().catch(() => ({})) as { interested: boolean };
  if (typeof body.interested !== "boolean") return err("Interested field required", 400);

  const db = getDB();
  const round = await db.prepare("SELECT * FROM speed_dating_rounds WHERE id = ? AND event_id = ?").bind(roundId, eventId).first<{
    id: string;
    event_id: string;
    round_number: number;
    pairs: string;
    status: string;
  }>();

  if (!round || round.status !== "active") return err("Round not active", 400);

  const pairs = JSON.parse(round.pairs) as SpeedDatePair[];
  const pair = pairs.find(p => p.userA === auth.uid || p.userB === auth.uid);

  if (!pair) return err("You are not in this round", 403);

  pair.interestExpressed[auth.uid] = body.interested;
  pair.matched = pair.interestExpressed[pair.userA] === true && pair.interestExpressed[pair.userB] === true;

  await db.prepare("UPDATE speed_dating_rounds SET pairs = ? WHERE id = ?").bind(JSON.stringify(pairs), roundId).run();

  if (pair.matched) {
    // Create match
    await ensureConversationMatch(auth.uid, pair.userA === auth.uid ? pair.userB : pair.userA);
    // Notify both users
    const otherUid = pair.userA === auth.uid ? pair.userB : pair.userA;
    await createNotification(otherUid, "speed_date_match", "You matched with someone from speed dating!", `/matches`, auth.uid);
  }

  return json({ matched: pair.matched });
}

// Helper for match creation
async function ensureConversationMatch(uidA: string, uidB: string): Promise<string> {
  const db = getDB();
  const users = [uidA, uidB].sort();
  const serialized = JSON.stringify(users);
  const existing = await db.prepare("SELECT id FROM matches WHERE users = ? ORDER BY created_at DESC LIMIT 1").bind(serialized).first<{ id: string }>();
  const matchId = existing?.id || `${users[0]}_${users[1]}`;
  const stamp = nowIso();

  await db.batch([
    db.prepare("INSERT OR IGNORE INTO matches(id,users,created_at,unread_by,hidden_by) VALUES(?,?,?,'[]','[]')").bind(matchId, serialized, stamp),
    db.prepare("INSERT OR IGNORE INTO match_participants(uid,match_id) VALUES(?,?)").bind(users[0], matchId),
    db.prepare("INSERT OR IGNORE INTO match_participants(uid,match_id) VALUES(?,?)").bind(users[1], matchId),
  ]);

  return matchId;
}

// Event feedback
export async function submitEventFeedback(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const body = await c.req.json().catch(() => ({})) as { rating: number; comment?: string; wouldRecommend: boolean };
  const rating = Number(body.rating);
  const comment = typeof body.comment === "string" ? body.comment.trim().slice(0, 2000) : "";
  const wouldRecommend = body.wouldRecommend === true;

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return err("Rating must be 1-5", 400);

  const db = getDB();
  const reg = await db.prepare(`
    SELECT status FROM virtual_event_registrations WHERE event_id = ? AND user_id = ?
  `).bind(eventId, auth.uid).first<{ status: string }>();

  if (!reg || reg.status !== "attended") return err("You must have attended the event to leave feedback", 403);

  const feedback: EventFeedback = {
    rating,
    comment: comment || undefined,
    wouldRecommend,
    submittedAt: nowIso(),
  };

  await db.prepare(`
    UPDATE virtual_event_registrations SET feedback = ? WHERE event_id = ? AND user_id = ?
  `).bind(JSON.stringify(feedback), eventId, auth.uid).run();

  return json({ ok: true });
}

// Admin/Analytics
export async function getEventAnalytics(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("eventId");
  if (!eventId) return err("Event ID required", 400);

  const event = await getVirtualEvent(eventId);
  if (!event) return err("Event not found", 404);
  if (event.hostUid !== auth.uid) return err("Only the host can view analytics", 403);

  const db = getDB();

  const [registrations, feedback, speedDateStats] = await Promise.all([
    db.prepare(`
      SELECT status, COUNT(*) as count FROM virtual_event_registrations
      WHERE event_id = ? GROUP BY status
    `).bind(eventId).all<{ status: string; count: number }>(),
    db.prepare(`
      SELECT AVG(json_extract(feedback, '$.rating')) as avg_rating,
             COUNT(*) as feedback_count,
             SUM(CASE WHEN json_extract(feedback, '$.wouldRecommend') = 1 THEN 1 ELSE 0 END) as recommend_count
      FROM virtual_event_registrations WHERE event_id = ? AND feedback IS NOT NULL
    `).bind(eventId).first<{ avg_rating: number | null; feedback_count: number; recommend_count: number }>(),
    event.eventType === "speed_dating" ? db.prepare(`
      SELECT COUNT(*) as total_rounds,
             SUM(CASE WHEN json_extract(pairs, '$[*].matched') = 1 THEN 1 ELSE 0 END) as total_matches
      FROM speed_dating_rounds WHERE event_id = ?
    `).bind(eventId).first<{ total_rounds: number; total_matches: number }>() : Promise.resolve(null),
  ]);

  return json({
    eventId,
    registrations: (registrations.results || []).reduce((acc, r) => ({ ...acc, [r.status]: r.count }), {}),
    feedback: feedback ? {
      averageRating: Math.round((feedback.avg_rating || 0) * 10) / 10,
      totalFeedback: feedback.feedback_count,
      recommendRate: feedback.feedback_count > 0 ? Math.round((feedback.recommend_count / feedback.feedback_count) * 100) : 0,
    } : null,
    speedDating: speedDateStats ? {
      totalRounds: speedDateStats.total_rounds,
      totalMatches: speedDateStats.total_matches,
      matchRate: speedDateStats.total_rounds > 0 ? Math.round((speedDateStats.total_matches / speedDateStats.total_rounds) * 100) : 0,
    } : null,
  });
}

// Registration
import type { Hono } from "hono";

export function registerVirtualEventsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Public event listing
  app.get("/api/virtual-events", listVirtualEvents);
  app.get("/api/virtual-events/:eventId", getEventDetail);

  // Registration
  app.post("/api/virtual-events/:eventId/register", registerForEvent);
  app.delete("/api/virtual-events/:eventId/register", cancelRegistration);
  app.post("/api/virtual-events/:eventId/checkin", checkInToVirtualEvent);

  // Host controls
  app.post("/api/virtual-events", createVirtualEvent);
  app.patch("/api/virtual-events/:eventId", updateEvent);
  app.post("/api/virtual-events/:eventId/cancel", cancelEvent);
  app.post("/api/virtual-events/:eventId/start", startEvent);
  app.post("/api/virtual-events/:eventId/end", endEvent);

  // Room management
  app.post("/api/virtual-events/:eventId/room/join", joinEventRoom);
  app.post("/api/virtual-events/:eventId/room/leave", leaveEventRoom);

  // Speed dating
  app.post("/api/virtual-events/:eventId/speed-dating/start", startSpeedDating);
  app.post("/api/virtual-events/:eventId/speed-dating/rounds/:roundId/interest", expressSpeedDateInterest);

  // Feedback
  app.post("/api/virtual-events/:eventId/feedback", submitEventFeedback);

  // Analytics
  app.get("/api/virtual-events/:eventId/analytics", getEventAnalytics);
}
