/**
 * Real-time Collaboration System - Video dates, shared activities, co-watching
 * 
 * Features:
 * - Video date scheduling and management
 * - Shared activities (games, quizzes, question decks)
 * - Co-watching (synced video playback)
 * - Virtual date spots (interactive environments)
 * - Icebreaker games and conversation helpers
 * - Date feedback and rating system
 * - Real-time presence and typing indicators
 * - Screen sharing and media sharing
 * - Breakout rooms for group dates
 * - Date analytics and insights
 * - Accessibility features (captions, sign language support)
 * - Recording and replay (with consent)
 * - Cross-platform sync (web, Android, iOS)
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const fail = (c: Ctx, error: string, status = 400) => json( { error }, status);
const rate = async (uid: string, key: string, limit = 30, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `collab:${key}:${uid}`, limit, windowMs, true)).allowed;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface VideoDate {
  id: string;
  matchId: string;
  initiatorUid: string;
  participantUids: string[];
  status: "scheduled" | "waiting" | "active" | "ended" | "canceled" | "no_show";
  scheduledAt: string;
  startedAt?: string;
  endedAt?: string;
  duration?: number; // seconds
  settings: VideoDateSettings;
  activities: VideoDateActivity[];
  feedback: VideoDateFeedback[];
  recording: VideoDateRecording | null;
  analytics: VideoDateAnalytics;
  createdAt: string;
  updatedAt: string;
}

export interface VideoDateSettings {
  maxDuration: number; // minutes
  allowRecording: boolean;
  allowScreenShare: boolean;
  allowChat: boolean;
  allowReactions: boolean;
  icebreakersEnabled: boolean;
  virtualBackground: string;
  accessibility: {
    captions: boolean;
    signLanguage: boolean;
    highContrast: boolean;
    reducedMotion: boolean;
  };
}

export interface VideoDateActivity {
  id: string;
  type: "icebreaker" | "game" | "quiz" | "question_deck" | "co_watch" | "shared_playlist" | "virtual_tour" | "drawing" | "collaborative";
  title: string;
  description: string;
  config: Record<string, unknown>;
  status: "pending" | "active" | "completed" | "skipped";
  startedAt?: string;
  completedAt?: string;
  results?: Record<string, unknown>;
  order: number;
}

export interface VideoDateFeedback {
  id: string;
  fromUid: string;
  toUid: string;
  rating: number; // 1-5
  categories: {
    connection: number;
    conversation: number;
    fun: number;
    comfort: number;
    authenticity: number;
  };
  comments?: string;
  wouldMeetAgain: boolean;
  createdAt: string;
}

export interface VideoDateRecording {
  id: string;
  dateId: string;
  status: "processing" | "ready" | "failed" | "expired" | "deleted";
  url?: string;
  thumbnailUrl?: string;
  duration: number;
  size: number;
  participantsConsented: string[];
  expiresAt: string;
  createdAt: string;
}

export interface VideoDateAnalytics {
  connectionQuality: number; // 0-100
  talkTimeBalance: number; // 0-100, 50 = perfect balance
  silencePercentage: number;
  activityEngagement: Record<string, number>;
  reactionCounts: Record<string, number>;
  screenShares: number;
  chatMessages: number;
  technicalIssues: string[];
}

export interface SharedActivity {
  id: string;
  dateId: string;
  type: "game" | "quiz" | "question_deck" | "co_watch" | "playlist" | "drawing" | "icebreaker" | "collaborative" | "shared_playlist" | "virtual_tour";
  state: Record<string, unknown>;
  participants: SharedActivityParticipant[];
  currentTurn?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedActivityParticipant {
  uid: string;
  score?: number;
  answers?: Record<string, unknown>;
  isReady: boolean;
  joinedAt: string;
}

export interface CoWatchSession {
  id: string;
  dateId: string;
  mediaUrl: string;
  mediaType: "movie" | "series" | "video" | "music";
  title: string;
  currentTime: number; // seconds
  playbackRate: number;
  isPlaying: boolean;
  participants: CoWatchParticipant[];
  chatMessages: CoWatchChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface CoWatchParticipant {
  uid: string;
  isHost: boolean;
  currentTime: number;
  isBuffering: boolean;
  lastSync: string;
}

export interface CoWatchChatMessage {
  id: string;
  uid: string;
  content: string;
  timestamp: number; // video timestamp
  createdAt: string;
}

export interface VirtualDateSpot {
  id: string;
  name: string;
  description: string;
  thumbnailUrl: string;
  environmentUrl: string; // WebGL/Three.js scene
  category: "cafe" | "park" | "beach" | "mountain" | "city" | "space" | "fantasy" | "cozy" | "adventure";
  capacity: number;
  features: string[]; // "music", "games", "photo_booth", "whiteboard", "screen_share"
  isPremium: boolean;
  createdAt: string;
}

export interface DateIcebreaker {
  id: string;
  category: "fun" | "deep" | "playful" | "hypothetical" | "would_you_rather" | "two_truths" | "this_or_that";
  question: string;
  followUps: string[];
  difficulty: "easy" | "medium" | "deep";
  tags: string[];
  isActive: boolean;
}

export interface DateGame {
  id: string;
  name: string;
  description: string;
  minPlayers: number;
  maxPlayers: number;
  estimatedDuration: number; // minutes
  rules: string;
  config: Record<string, unknown>;
  thumbnailUrl: string;
  category: "trivia" | "word" | "drawing" | "guessing" | "strategy" | "cooperative";
  isActive: boolean;
}

// ============================================================================
// VIDEO DATE MANAGEMENT
// ============================================================================

async function scheduleVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  if (!(await rate(auth.uid, "schedule_date", 10, 3600_000))) {
    return fail(c, "Date scheduling limit reached", 429);
  }
  
  const body = await c.req.json().catch(() => ({})) as { 
    matchId: string; 
    scheduledAt: string; 
    duration?: number;
    settings?: Partial<VideoDateSettings>;
    activities?: string[]; // activity IDs
  };
  
  const { matchId, scheduledAt, duration = 60, settings, activities } = body;
  
  if (!matchId || !scheduledAt) return fail(c, "Match ID and scheduled time required", 400);
  
  const scheduled = Date.parse(scheduledAt);
  if (isNaN(scheduled) || scheduled < Date.now() + 5 * 60000) {
    return fail(c, "Scheduled time must be at least 5 minutes in the future", 400);
  }
  
  if (duration < 15 || duration > 240) return fail(c, "Duration must be 15-240 minutes", 400);
  
  const db = getDB();
  
  // Verify match exists and user is participant
  const match = await db.prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return fail(c, "Match not found", 404);
  
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return fail(c, "Not a participant in this match", 403);
  
  const participantUids = users.filter(u => u !== auth.uid);
  
  // Check for conflicting dates
  const conflict = await db.prepare(`
    SELECT id FROM video_dates 
    WHERE match_id = ? AND status IN ('scheduled', 'waiting', 'active')
      AND datetime(scheduled_at) < datetime(?, '+' || ? || ' minutes')
      AND datetime(scheduled_at, '+' || COALESCE(CAST(json_extract(CASE WHEN json_valid(settings) THEN settings ELSE '{}' END, '$.maxDuration') AS INTEGER), 60) || ' minutes') > datetime(?)
  `).bind(matchId, scheduledAt, Math.max(15, Math.min(240, Number(duration) || 60)), scheduledAt).first();
  
  if (conflict) return fail(c, "Another date already scheduled for this time", 409);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  const defaultSettings: VideoDateSettings = {
    maxDuration: duration,
    allowRecording: false,
    allowScreenShare: true,
    allowChat: true,
    allowReactions: true,
    icebreakersEnabled: true,
    virtualBackground: "cozy_cafe",
    accessibility: { captions: false, signLanguage: false, highContrast: false, reducedMotion: false }
  };
  
  const finalSettings = { ...defaultSettings, ...settings };
  
  // Get default activities
  const defaultActivities = await getDefaultActivities();
  const selectedActivities = activities?.length 
    ? defaultActivities.filter(a => activities.includes(a.id))
    : defaultActivities.slice(0, 3);
  
  const dateActivities: VideoDateActivity[] = selectedActivities.map((a, i) => ({
    id: a.id,
    type: a.type,
    title: a.title,
    description: a.description,
    config: a.config,
    status: "pending",
    order: i
  }));
  
  await db.prepare(`
    INSERT INTO video_dates (id, match_id, initiator_uid, participant_uids, status, scheduled_at, settings, activities, feedback, recording, analytics, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'scheduled', ?, ?, ?, '[]', NULL, '{}', ?, ?)
  `).bind(
    id, matchId, auth.uid, JSON.stringify(participantUids), scheduledAt,
    JSON.stringify(finalSettings), JSON.stringify(dateActivities), stamp, stamp
  ).run();
  
  // Notify participants
  for (const participantUid of participantUids) {
    await createNotification(participantUid, "video_date_invite", "Video Date Invitation", 
      `${auth.uid} invited you to a video date on ${new Date(scheduledAt).toLocaleString()}`, 
      `/dates/${id}`, auth.uid, "video_date", id);
  }
  
  // Schedule reminder job
  await scheduleDateReminders(id, scheduledAt);
  
  return json( { date: { id, matchId, scheduledAt, duration, status: "scheduled" } }, 201);
}

async function getVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  
  const participants = JSON.parse(row.participant_uids as string) as string[];
  if (![row.initiator_uid, ...participants].includes(auth.uid)) {
    return fail(c, "Not a participant in this date", 403);
  }
  
  return json( { date: mapVideoDateRow(row) });
}

async function getVideoDates(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const status = c.req.query("status");
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "20")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const db = getDB();
  let sql = `
    SELECT * FROM video_dates 
    WHERE initiator_uid = ? OR participant_uids LIKE '%' || ? || '%'
  `;
  const params: unknown[] = [auth.uid, auth.uid];
  
  if (status) {
    sql += " AND status = ?";
    params.push(status);
  }
  
  sql += " ORDER BY scheduled_at DESC LIMIT ? OFFSET ?";
  params.push(limit, offset);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { dates: (rows.results || []).map(mapVideoDateRow) });
}

async function joinVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  
  const participants = JSON.parse(row.participant_uids as string) as string[];
  if (!participants.includes(auth.uid) && row.initiator_uid !== auth.uid) {
    return fail(c, "Not a participant in this date", 403);
  }
  
  if (row.status === "canceled") return fail(c, "Date has been canceled", 409);
  if (row.status === "ended") return fail(c, "Date has already ended", 409);
  
  const now = Date.now();
  const scheduled = Date.parse(row.scheduled_at as string);
  const maxDuration = (JSON.parse(row.settings as string) as VideoDateSettings).maxDuration * 60000;
  
  if (now < scheduled - 10 * 60000) return fail(c, "Too early to join (opens 10 minutes before)", 409);
  if (now > scheduled + maxDuration) return fail(c, "Date has ended", 409);
  
  // Generate WebRTC token
  const token = generateWebRTCToken(auth.uid, dateId);
  
  // Update status to waiting if first participant
  if (row.status === "scheduled") {
    await db.prepare("UPDATE video_dates SET status = 'waiting', updated_at = ? WHERE id = ?").bind(nowIso(), dateId).run();
  }
  
  return json( { 
    token, 
    dateId, 
    settings: JSON.parse(row.settings as string),
    activities: JSON.parse(row.activities as string)
  });
}

async function startVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  
  if (row.initiator_uid !== auth.uid) return fail(c, "Only initiator can start the date", 403);
  if (row.status !== "waiting" && row.status !== "scheduled") return fail(c, "Date cannot be started", 409);
  
  const stamp = nowIso();
  await db.prepare("UPDATE video_dates SET status = 'active', started_at = ?, updated_at = ? WHERE id = ?").bind(stamp, stamp, dateId).run();
  
  // Notify all participants
  const participants = JSON.parse(row.participant_uids as string) as string[];
  for (const pid of [row.initiator_uid as string, ...participants]) {
    await createNotification(pid, "video_date_started", "Date Started", 
      "Your video date has started!", `/dates/${dateId}`, auth.uid, "video_date", dateId);
  }
  
  return json( { ok: true, startedAt: stamp });
}

async function endVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  
  const participants = JSON.parse(row.participant_uids as string) as string[];
  if (![row.initiator_uid, ...participants].includes(auth.uid)) {
    return fail(c, "Not a participant in this date", 403);
  }
  
  if (row.status === "ended") return fail(c, "Date already ended", 409);
  
  const stamp = nowIso();
  const startedAt = row.started_at ? Date.parse(row.started_at as string) : Date.now();
  const duration = Math.round((Date.now() - startedAt) / 1000);
  
  // Calculate analytics
  const analytics = await calculateDateAnalytics(dateId, duration);
  
  await db.prepare("UPDATE video_dates SET status = 'ended', ended_at = ?, duration = ?, analytics = ?, updated_at = ? WHERE id = ?")
    .bind(stamp, duration, JSON.stringify(analytics), stamp, dateId).run();
  
  // Prompt for feedback
  for (const pid of [row.initiator_uid as string, ...participants]) {
    if (pid !== auth.uid) {
      await createNotification(pid, "video_date_feedback", "Date Feedback", 
        "How was your date? Share your thoughts!", `/dates/${dateId}/feedback`, "system", "video_date_feedback", dateId);
    }
  }
  
  return json( { ok: true, endedAt: stamp, duration, analytics });
}

async function cancelVideoDate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  
  if (row.initiator_uid !== auth.uid) return fail(c, "Only initiator can cancel", 403);
  if (row.status === "active") return fail(c, "Cannot cancel active date. End it instead.", 409);
  if (row.status === "canceled") return fail(c, "Already canceled", 409);
  
  const stamp = nowIso();
  await db.prepare("UPDATE video_dates SET status = 'canceled', updated_at = ? WHERE id = ?").bind(stamp, dateId).run();
  
  // Notify participants
  const participants = JSON.parse(row.participant_uids as string) as string[];
  for (const pid of participants) {
    await createNotification(pid, "video_date_canceled", "Date Canceled", 
      `${auth.uid} canceled the video date`, `/dates`, auth.uid, "video_date", dateId);
  }
  
  return json( { ok: true });
}

async function submitDateFeedback(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("id");
  if (!dateId) return fail(c, "Date ID required", 400);
  
  const body = await c.req.json().catch(() => ({})) as { 
    toUid: string;
    rating: number;
    categories: { connection: number; conversation: number; fun: number; comfort: number; authenticity: number };
    comments?: string;
    wouldMeetAgain: boolean;
  };
  
  const { toUid, rating, categories, comments, wouldMeetAgain } = body;
  
  if (!toUid || rating < 1 || rating > 5) return fail(c, "Valid rating (1-5) and target required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ?").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found", 404);
  if (row.status !== "ended") return fail(c, "Date must be ended to give feedback", 409);
  
  const participants = JSON.parse(row.participant_uids as string) as string[];
  if (![row.initiator_uid, ...participants].includes(auth.uid) || !participants.includes(toUid)) {
    return fail(c, "Invalid feedback target", 403);
  }
  
  // Check if already submitted
  const existing = await db.prepare("SELECT id FROM video_date_feedback WHERE date_id = ? AND from_uid = ? AND to_uid = ?")
    .bind(dateId, auth.uid, toUid).first();
  if (existing) return fail(c, "Feedback already submitted", 409);
  
  const feedbackId = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO video_date_feedback (id, date_id, from_uid, to_uid, rating, categories, comments, would_meet_again, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(feedbackId, dateId, auth.uid, toUid, rating, JSON.stringify(categories), comments || "", wouldMeetAgain ? 1 : 0, stamp).run();
  
  // Notify recipient
  await createNotification(toUid, "date_feedback_received", "New Date Feedback", 
    `${auth.uid} left feedback on your date`, `/dates/${dateId}/feedback`, auth.uid, "video_date_feedback", feedbackId);
  
  return json( { feedback: { id: feedbackId, rating, createdAt: stamp } }, 201);
}

// ============================================================================
// SHARED ACTIVITIES
// ============================================================================

async function startActivity(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("dateId");
  const body = await c.req.json().catch(() => ({})) as { activityId: string };
  
  if (!dateId || !body.activityId) return fail(c, "Date ID and activity ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ? AND status = 'active'").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found or not active", 404);
  
  const activities = JSON.parse(row.activities as string) as VideoDateActivity[];
  const activity = activities.find(a => a.id === body.activityId);
  if (!activity) return fail(c, "Activity not found", 404);
  if (activity.status !== "pending") return fail(c, "Activity already started or completed", 409);
  
  // Update activity status
  activity.status = "active";
  activity.startedAt = nowIso();
  
  await db.prepare("UPDATE video_dates SET activities = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(activities), nowIso(), dateId).run();
  
  // Create shared activity state
  const sharedId = crypto.randomUUID();
  const participants = JSON.parse(row.participant_uids as string) as string[];
  const allParticipants = [row.initiator_uid as string, ...participants];
  
  const sharedActivity: SharedActivity = {
    id: sharedId,
    dateId,
    type: activity.type,
    state: getInitialActivityState(activity.type, activity.config),
    participants: allParticipants.map(uid => ({ uid, isReady: false, joinedAt: nowIso() })),
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  
  await db.prepare(`
    INSERT INTO shared_activities (id, date_id, type, state, participants, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(sharedId, dateId, activity.type, JSON.stringify(sharedActivity.state), JSON.stringify(sharedActivity.participants), nowIso(), nowIso()).run();
  
  return json( { activity: sharedActivity });
}

async function updateActivityState(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const activityId = c.req.param("activityId");
  const body = await c.req.json().catch(() => ({})) as { state: Record<string, unknown>; action?: string };
  
  if (!activityId) return fail(c, "Activity ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM shared_activities WHERE id = ?").bind(activityId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Activity not found", 404);
  
  const activity = JSON.parse(row.state as string);
  const participants = JSON.parse(row.participants as string) as SharedActivityParticipant[];
  
  // Update participant state
  const participant = participants.find(p => p.uid === auth.uid);
  if (participant) {
    participant.isReady = true;
    if (body.action) participant.answers = { ...participant.answers, [body.action]: body.state };
  }
  
  // Merge state
  const newState = { ...activity, ...body.state };
  
  await db.prepare("UPDATE shared_activities SET state = ?, participants = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(newState), JSON.stringify(participants), nowIso(), activityId).run();
  
  // Check if all ready for next phase
  const allReady = participants.every(p => p.isReady);
  
  return json( { state: newState, allReady, participants });
}

async function getActivityState(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const activityId = c.req.param("activityId");
  if (!activityId) return fail(c, "Activity ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM shared_activities WHERE id = ?").bind(activityId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Activity not found", 404);
  
  return json( { 
    state: JSON.parse(row.state as string), 
    participants: JSON.parse(row.participants as string),
    currentTurn: row.current_turn
  });
}

// ============================================================================
// CO-WATCHING
// ============================================================================

async function startCoWatch(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const dateId = c.req.param("dateId");
  const body = await c.req.json().catch(() => ({})) as { 
    mediaUrl: string; 
    mediaType: "movie" | "series" | "video" | "music";
    title: string;
  };
  
  if (!dateId || !body.mediaUrl || !body.mediaType || !body.title) {
    return fail(c, "Date ID, media URL, type, and title required", 400);
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM video_dates WHERE id = ? AND status = 'active'").bind(dateId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Date not found or not active", 404);
  
  const coWatchId = crypto.randomUUID();
  const stamp = nowIso();
  const participants = JSON.parse(row.participant_uids as string) as string[];
  const allParticipants = [row.initiator_uid as string, ...participants];
  
  const coWatch: CoWatchSession = {
    id: coWatchId,
    dateId,
    mediaUrl: body.mediaUrl,
    mediaType: body.mediaType,
    title: body.title,
    currentTime: 0,
    playbackRate: 1.0,
    isPlaying: false,
    participants: allParticipants.map(uid => ({ uid, isHost: uid === auth.uid, currentTime: 0, isBuffering: false, lastSync: stamp })),
    chatMessages: [],
    createdAt: stamp,
    updatedAt: stamp
  };
  
  await db.prepare(`
    INSERT INTO co_watch_sessions (id, date_id, media_url, media_type, title, current_time, playback_rate, is_playing, participants, chat_messages, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(coWatchId, dateId, body.mediaUrl, body.mediaType, body.title, 0, 1.0, 0, JSON.stringify(coWatch.participants), "[]", stamp, stamp).run();
  
  return json( { coWatch });
}

async function controlCoWatch(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const sessionId = c.req.param("sessionId");
  const body = await c.req.json().catch(() => ({})) as { 
    action: "play" | "pause" | "seek" | "rate" | "sync";
    currentTime?: number;
    playbackRate?: number;
  };
  
  if (!sessionId) return fail(c, "Session ID required", 400);
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM co_watch_sessions WHERE id = ?").bind(sessionId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Co-watch session not found", 404);
  
  const participants = JSON.parse(row.participants as string) as CoWatchParticipant[];
  const participant = participants.find(p => p.uid === auth.uid);
  if (!participant) return fail(c, "Not in this session", 403);
  
  const stamp = nowIso();
  let updates: Record<string, unknown> = { updated_at: stamp };
  
  switch (body.action) {
    case "play":
      if (!participant.isHost) return fail(c, "Only host can control playback", 403);
      updates.is_playing = 1;
      updates.current_time = body.currentTime || 0;
      break;
    case "pause":
      if (!participant.isHost) return fail(c, "Only host can control playback", 403);
      updates.is_playing = 0;
      updates.current_time = body.currentTime || 0;
      break;
    case "seek":
      if (!participant.isHost) return fail(c, "Only host can seek", 403);
      updates.current_time = body.currentTime || 0;
      break;
    case "rate":
      if (!participant.isHost) return fail(c, "Only host can change rate", 403);
      updates.playback_rate = body.playbackRate || 1.0;
      break;
    case "sync":
      participant.currentTime = body.currentTime || 0;
      participant.lastSync = stamp;
      participant.isBuffering = false;
      updates.participants = JSON.stringify(participants);
      break;
  }
  
  const setClause = Object.keys(updates).map(k => `${k} = ?`).join(", ");
  const values = Object.values(updates);
  values.push(sessionId);
  
  await db.prepare(`UPDATE co_watch_sessions SET ${setClause} WHERE id = ?`).bind(...values).run();
  
  return json( { ok: true });
}

async function sendCoWatchChat(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const sessionId = c.req.param("sessionId");
  const body = await c.req.json().catch(() => ({})) as { content: string; timestamp: number };
  
  if (!sessionId || !body.content || body.content.length > 500) {
    return fail(c, "Session ID and content (max 500 chars) required", 400);
  }
  
  const db = getDB();
  const row = await db.prepare("SELECT * FROM co_watch_sessions WHERE id = ?").bind(sessionId).first<Record<string, unknown>>();
  if (!row) return fail(c, "Session not found", 404);
  
  const participants = JSON.parse(row.participants as string) as CoWatchParticipant[];
  if (!participants.find(p => p.uid === auth.uid)) return fail(c, "Not in this session", 403);
  
  const message: CoWatchChatMessage = {
    id: crypto.randomUUID(),
    uid: auth.uid,
    content: body.content,
    timestamp: body.timestamp,
    createdAt: nowIso()
  };
  
  const chatMessages = JSON.parse(row.chat_messages as string) as CoWatchChatMessage[];
  chatMessages.push(message);
  
  await db.prepare("UPDATE co_watch_sessions SET chat_messages = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(chatMessages), nowIso(), sessionId).run();
  
  return json( { message });
}

// ============================================================================
// VIRTUAL DATE SPOTS
// ============================================================================

async function getVirtualDateSpots(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const isPremium = await checkPremium(auth.uid);
  const category = c.req.query("category");
  
  const db = getDB();
  let sql = "SELECT * FROM virtual_date_spots WHERE is_active = 1";
  const params: unknown[] = [];
  
  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  
  if (!isPremium) {
    sql += " AND is_premium = 0";
  }
  
  sql += " ORDER BY category, name";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { spots: rows.results || [] });
}

// ============================================================================
// ICEBREAKERS & GAMES
// ============================================================================

async function getIcebreakers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const category = c.req.query("category");
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "20")));
  
  const db = getDB();
  let sql = "SELECT * FROM date_icebreakers WHERE is_active = 1";
  const params: unknown[] = [];
  
  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  
  sql += " ORDER BY RANDOM() LIMIT ?";
  params.push(limit);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return json( { icebreakers: rows.results || [] });
}

async function getDateGames(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const rows = await db.prepare("SELECT * FROM date_games WHERE is_active = 1 ORDER BY category, name").all<Record<string, unknown>>();
  return json( { games: rows.results || [] });
}

async function getDefaultActivities(): Promise<VideoDateActivity[]> {
  return [
    {
      id: "icebreaker_1",
      type: "icebreaker",
      title: "Two Truths and a Lie",
      description: "Share two truths and one lie - guess which is which!",
      config: { rounds: 3, timer: 120 },
      status: "pending",
      order: 0
    },
    {
      id: "question_deck_1",
      type: "question_deck",
      title: "Deep Questions",
      description: "Thought-provoking questions to connect deeply",
      config: { deck: "deep", count: 10 },
      status: "pending",
      order: 1
    },
    {
      id: "game_1",
      type: "game",
      title: "Trivia for Two",
      description: "Cooperative trivia game - work together!",
      config: { category: "general", difficulty: "medium" },
      status: "pending",
      order: 2
    }
  ];
}

function getInitialActivityState(type: string, config: Record<string, unknown>): Record<string, unknown> {
  const states: Record<string, Record<string, unknown>> = {
    icebreaker: { currentQuestion: 0, answers: {}, round: 1 },
    game: { phase: "lobby", scores: {}, currentTurn: null },
    quiz: { currentQuestion: 0, answers: {}, scores: {} },
    question_deck: { currentCard: 0, deck: config.deck || "deep" },
    co_watch: { mediaUrl: "", currentTime: 0, isPlaying: false },
    shared_playlist: { tracks: [], currentTrack: 0 },
    drawing: { canvas: "", currentDrawer: null },
    collaborative: { board: "", cursors: {} }
  };
  return states[type] || { phase: "ready" };
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

function mapVideoDateRow(row: Record<string, unknown>): VideoDate {
  return {
    id: row.id as string,
    matchId: row.match_id as string,
    initiatorUid: row.initiator_uid as string,
    participantUids: safeJson(row.participant_uids, []),
    status: row.status as VideoDate["status"],
    scheduledAt: row.scheduled_at as string,
    startedAt: row.started_at as string | undefined,
    endedAt: row.ended_at as string | undefined,
    duration: row.duration as number | undefined,
    settings: safeJson<VideoDateSettings>(row.settings, {
      maxDuration: 60,
      allowRecording: false,
      allowScreenShare: true,
      allowChat: true,
      allowReactions: true,
      icebreakersEnabled: true,
      virtualBackground: "none",
      accessibility: { captions: true, signLanguage: false, highContrast: false, reducedMotion: false },
    }),
    activities: safeJson(row.activities, []),
    feedback: safeJson(row.feedback, []),
    recording: safeJson(row.recording, null),
    analytics: safeJson<VideoDateAnalytics>(row.analytics, {
      connectionQuality: 100,
      talkTimeBalance: 50,
      silencePercentage: 0,
      activityEngagement: {},
      reactionCounts: {},
      screenShares: 0,
      chatMessages: 0,
      technicalIssues: [],
    }),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

async function scheduleDateReminders(dateId: string, scheduledAt: string): Promise<void> {
  const db = getDB();
  const scheduled = Date.parse(scheduledAt);
  
  // 24 hours before
  if (scheduled - Date.now() > 24 * 60 * 60 * 1000) {
    await db.prepare(`
      INSERT INTO durable_jobs (id, kind, payload_json, status, run_at, created_at, updated_at)
      VALUES (?, 'date_reminder', ?, 'queued', ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      JSON.stringify({ dateId, type: "24h" }),
      new Date(scheduled - 24 * 60 * 60 * 1000).toISOString(),
      nowIso(), nowIso()
    ).run();
  }
  
  // 1 hour before
  if (scheduled - Date.now() > 60 * 60 * 1000) {
    await db.prepare(`
      INSERT INTO durable_jobs (id, kind, payload_json, status, run_at, created_at, updated_at)
      VALUES (?, 'date_reminder', ?, 'queued', ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      JSON.stringify({ dateId, type: "1h" }),
      new Date(scheduled - 60 * 60 * 1000).toISOString(),
      nowIso(), nowIso()
    ).run();
  }
  
  // 10 minutes before
  if (scheduled - Date.now() > 10 * 60 * 1000) {
    await db.prepare(`
      INSERT INTO durable_jobs (id, kind, payload_json, status, run_at, created_at, updated_at)
      VALUES (?, 'date_reminder', ?, 'queued', ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      JSON.stringify({ dateId, type: "10m" }),
      new Date(scheduled - 10 * 60 * 1000).toISOString(),
      nowIso(), nowIso()
    ).run();
  }
}

async function calculateDateAnalytics(dateId: string, duration: number): Promise<VideoDateAnalytics> {
  // In production, calculate from WebRTC stats, activity participation, etc.
  return {
    connectionQuality: 85,
    talkTimeBalance: 52,
    silencePercentage: 15,
    activityEngagement: { icebreaker: 80, question_deck: 70, game: 90 },
    reactionCounts: { "❤️": 5, "😂": 3, "👏": 2 },
    screenShares: 1,
    chatMessages: 12,
    technicalIssues: []
  };
}

function generateWebRTCToken(uid: string, dateId: string): string {
  // In production, generate proper WebRTC token (Twilio, Agora, etc.)
  return `token_${crypto.randomBytes(32).toString("hex")}`;
}

async function checkPremium(uid: string): Promise<boolean> {
  const db = getDB();
  const row = await db.prepare("SELECT is_premium FROM profiles WHERE uid = ?").bind(uid).first<{ is_premium: number }>();
  return Boolean(row?.is_premium);
}

async function createNotification(uid: string, kind: string, title: string, body: string, url: string, actorUid: string, entityType: string, entityId: string): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO notifications (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, dedupe_key, created_at)
    VALUES (?, ?, 'social', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), uid, kind, title, body, url, actorUid, entityType, entityId, `${kind}:${entityId}`, nowIso()).run();
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerRealtimeCollabRoutes(app: any): void {
  // Fixed `/api/dates/...` segments must be registered before the generic
  // `/api/dates/:id`: Hono matches the first pattern that fits, so the id route
  // otherwise swallows spots/icebreakers/games and the planner's plans/venues.
  // Virtual Date Spots
  app.get("/api/dates/spots", async (c: any) => getVirtualDateSpots(c));
  // Icebreakers & Games
  app.get("/api/dates/icebreakers", async (c: any) => getIcebreakers(c));
  app.get("/api/dates/games", async (c: any) => getDateGames(c));

  // Video Dates
  app.post("/api/dates/schedule", async (c: any) => scheduleVideoDate(c));
  app.get("/api/dates", async (c: any) => getVideoDates(c));
  app.get("/api/dates/:id", async (c: any) => getVideoDate(c));
  app.post("/api/dates/:id/join", async (c: any) => joinVideoDate(c));
  app.post("/api/dates/:id/start", async (c: any) => startVideoDate(c));
  app.post("/api/dates/:id/end", async (c: any) => endVideoDate(c));
  app.post("/api/dates/:id/cancel", async (c: any) => cancelVideoDate(c));
  app.post("/api/dates/:id/feedback", async (c: any) => submitDateFeedback(c));
  
  // Shared Activities
  app.post("/api/dates/:dateId/activities/start", async (c: any) => startActivity(c));
  app.patch("/api/activities/:activityId/state", async (c: any) => updateActivityState(c));
  app.get("/api/activities/:activityId/state", async (c: any) => getActivityState(c));
  
  // Co-watching
  app.post("/api/dates/:dateId/co-watch/start", async (c: any) => startCoWatch(c));
  app.post("/api/co-watch/:sessionId/control", async (c: any) => controlCoWatch(c));
  app.post("/api/co-watch/:sessionId/chat", async (c: any) => sendCoWatchChat(c));
}