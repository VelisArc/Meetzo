/**
 * Real-Time Presence System
 * 
 * Manages user online/offline status, typing indicators, activity tracking
 * across all platforms (Web, Android, iOS) with WebSocket and push fallback
 */

import { Context } from "hono";
import { getDB, err } from "./env.js";
import { nowIso } from "../shared/common.js";
import { notifyPresencePolicyChanged } from "./chat.js";
import { realtimeVisibility, resolveRealtimeMatchAccess, visibleRealtimePartners } from "./realtimeAccess.js";
import crypto from "node:crypto";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type PresenceStatus = "online" | "away" | "busy" | "offline" | "invisible";

export interface UserPresence {
  uid: string;
  status: PresenceStatus;
  lastActive: string;
  platform: "web" | "android" | "ios";
  deviceId: string;
  appVersion: string;
  isTyping: boolean;
  typingInMatch?: string;
  customStatus?: string;
  showOnline: boolean;
  updatedAt: string;
}

export interface PresenceSubscription {
  uid: string;
  targetUid: string;
  subscribedAt: string;
  notifyOnOnline: boolean;
  notifyOnOffline: boolean;
  notifyOnTyping: boolean;
}

export interface TypingIndicator {
  matchId: string;
  userId: string;
  userName: string;
  startedAt: string;
  expiresAt: string;
}

export interface ActivityEvent {
  uid: string;
  eventType: "app_open" | "app_close" | "screen_view" | "swipe" | "match" | "message" | "call_start" | "call_end";
  timestamp: string;
  metadata?: Record<string, unknown>;
  platform: "web" | "android" | "ios";
  deviceId: string;
  sessionId: string;
}

export interface PresenceConfig {
  uid: string;
  showOnlineStatus: boolean;
  showLastSeen: boolean;
  showTypingIndicator: boolean;
  autoAwayMinutes: number;
  busyModeEnabled: boolean;
  invisibleMode: boolean;
  updatedAt: string;
}

// ============================================================================
// IN-MEMORY PRESENCE STORE (for real-time)
// In production, use Redis for multi-instance deployments
// ============================================================================

const presenceStore = new Map<string, UserPresence>();
const typingStore = new Map<string, TypingIndicator[]>(); // matchId -> TypingIndicator[]
const subscriptionStore = new Map<string, Set<string>>(); // uid -> Set of subscriber uids
const sessionStore = new Map<string, { uid: string; platform: string; deviceId: string; connectedAt: string }>();

const PRESENCE_TTL = 5 * 60 * 1000; // 5 minutes
const TYPING_TTL = 10 * 1000; // 10 seconds
const CLEANUP_INTERVAL = 60 * 1000; // 1 minute

// Start cleanup timer
let cleanupTimer: NodeJS.Timeout | null = null;

export function startPresenceCleanup(): void {
  if (cleanupTimer) return;
  
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    
    // Clean expired presence
    for (const [key, presence] of presenceStore.entries()) {
      if (now - new Date(presence.updatedAt).getTime() > PRESENCE_TTL * 2) {
        presenceStore.delete(key);
      }
    }
    
    // Clean expired typing indicators
    for (const [matchId, indicators] of typingStore.entries()) {
      const valid = indicators.filter(t => new Date(t.expiresAt).getTime() > now);
      if (valid.length === 0) {
        typingStore.delete(matchId);
      } else {
        typingStore.set(matchId, valid);
      }
    }
    
    // Clean expired sessions
    for (const [sessionId, session] of sessionStore.entries()) {
      if (now - new Date(session.connectedAt).getTime() > 24 * 60 * 60 * 1000) {
        sessionStore.delete(sessionId);
      }
    }
  }, CLEANUP_INTERVAL);
  
  cleanupTimer.unref?.();
}

export function stopPresenceCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer);
    cleanupTimer = null;
  }
}

// ============================================================================
// PRESENCE CORE FUNCTIONS
// ============================================================================

/**
 * Update user presence status
 */
export async function updatePresence(
  uid: string,
  updates: Partial<Pick<UserPresence, "status" | "platform" | "deviceId" | "appVersion" | "customStatus" | "showOnline">>
): Promise<UserPresence> {
  const db = getDB();
  const now = nowIso();
  
  // Get existing presence
  let presence = presenceStore.get(uid);
  
  if (!presence) {
    // Load from database
    const dbPresence = await db.prepare("SELECT * FROM user_presence WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
    
    if (dbPresence) {
      presence = {
        uid: dbPresence.uid as string,
        status: dbPresence.status as PresenceStatus,
        lastActive: dbPresence.last_active as string,
        platform: dbPresence.platform as "web" | "android" | "ios",
        deviceId: dbPresence.device_id as string,
        appVersion: dbPresence.app_version as string,
        isTyping: false,
        customStatus: dbPresence.custom_status as string | undefined,
        showOnline: Boolean(dbPresence.show_online),
        updatedAt: dbPresence.updated_at as string
      };
    } else {
      // Create default
      presence = {
        uid,
        status: "online",
        lastActive: now,
        platform: updates.platform || "web",
        deviceId: updates.deviceId || crypto.randomUUID(),
        appVersion: updates.appVersion || "unknown",
        isTyping: false,
        showOnline: true,
        updatedAt: now
      };
    }
  }
  
  // Apply updates
  if (updates.status) presence.status = updates.status;
  if (updates.platform) presence.platform = updates.platform;
  if (updates.deviceId) presence.deviceId = updates.deviceId;
  if (updates.appVersion) presence.appVersion = updates.appVersion;
  if (updates.customStatus !== undefined) presence.customStatus = updates.customStatus;
  if (updates.showOnline !== undefined) presence.showOnline = updates.showOnline;
  
  presence.lastActive = now;
  presence.updatedAt = now;
  
  // Store in memory
  presenceStore.set(uid, presence);
  
  // Persist to database
  await db.prepare(`
    INSERT INTO user_presence (uid, status, last_active, platform, device_id, app_version, 
                               custom_status, show_online, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      status = excluded.status,
      last_active = excluded.last_active,
      platform = excluded.platform,
      device_id = excluded.device_id,
      app_version = excluded.app_version,
      custom_status = excluded.custom_status,
      show_online = excluded.show_online,
      updated_at = excluded.updated_at
  `).bind(
    uid, presence.status, presence.lastActive, presence.platform, presence.deviceId,
    presence.appVersion, presence.customStatus || null, presence.showOnline ? 1 : 0, now
  ).run();
  
  // Notify subscribers
  await notifySubscribers(uid, presence);
  
  return presence;
}

/**
 * Get user presence (real-time from memory, fallback to DB)
 */
export async function getPresence(uid: string): Promise<UserPresence | null> {
  // Check memory first
  const cached = presenceStore.get(uid);
  if (cached) return cached;
  
  // Fallback to database
  const db = getDB();
  const row = await db.prepare("SELECT * FROM user_presence WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!row) return null;
  
  const presence: UserPresence = {
    uid: row.uid as string,
    status: row.status as PresenceStatus,
    lastActive: row.last_active as string,
    platform: row.platform as "web" | "android" | "ios",
    deviceId: row.device_id as string,
    appVersion: row.app_version as string,
    isTyping: false,
    customStatus: row.custom_status as string | undefined,
    showOnline: Boolean(row.show_online),
    updatedAt: row.updated_at as string
  };
  
  presenceStore.set(uid, presence);
  return presence;
}

/** Return only fields intended for a matched viewer. */
async function publicPresence(presence: UserPresence): Promise<Partial<UserPresence>> {
  const policy = await realtimeVisibility(presence.uid);
  return {
    uid: presence.uid, status: policy.online ? presence.status : "offline",
    showOnline: policy.online && presence.showOnline,
    lastActive: policy.lastSeen ? presence.lastActive : "",
    updatedAt: policy.lastSeen ? presence.updatedAt : "",
    isTyping: policy.typing && presence.isTyping,
    ...(policy.online && presence.customStatus ? { customStatus: presence.customStatus } : {}),
  };
}

/**
 * Get presence for multiple users
 */
export async function getBulkPresence(uids: string[]): Promise<Map<string, UserPresence>> {
  const result = new Map<string, UserPresence>();
  const missing: string[] = [];
  
  // Check memory first
  for (const uid of uids) {
    const cached = presenceStore.get(uid);
    if (cached) {
      result.set(uid, cached);
    } else {
      missing.push(uid);
    }
  }
  
  // Batch fetch missing from database
  if (missing.length > 0) {
    const db = getDB();
    const placeholders = missing.map(() => "?").join(",");
    const rows = await db.prepare(`SELECT * FROM user_presence WHERE uid IN (${placeholders})`).bind(...missing).all<Record<string, unknown>>();
    
    for (const row of rows.results || []) {
      const presence: UserPresence = {
        uid: row.uid as string,
        status: row.status as PresenceStatus,
        lastActive: row.last_active as string,
        platform: row.platform as "web" | "android" | "ios",
        deviceId: row.device_id as string,
        appVersion: row.app_version as string,
        isTyping: false,
        customStatus: row.custom_status as string | undefined,
        showOnline: Boolean(row.show_online),
        updatedAt: row.updated_at as string
      };
      result.set(presence.uid, presence);
      presenceStore.set(presence.uid, presence);
    }
  }
  
  return result;
}

/**
 * Set user offline (graceful disconnect)
 */
export async function setOffline(uid: string, deviceId?: string): Promise<void> {
  const presence = presenceStore.get(uid);
  
  if (presence && (!deviceId || presence.deviceId === deviceId)) {
    presence.status = "offline";
    presence.lastActive = nowIso();
    presence.updatedAt = nowIso();
    presence.isTyping = false;
    presence.typingInMatch = undefined;
    
    // Persist
    const db = getDB();
    await db.prepare(`
      UPDATE user_presence SET status = 'offline', last_active = ?, updated_at = ? WHERE uid = ?
    `).bind(presence.lastActive, presence.updatedAt, uid).run();
    
    // Notify subscribers
    await notifySubscribers(uid, presence);
  }
}

/**
 * Handle app background/foreground
 */
export async function handleAppStateChange(
  uid: string,
  state: "foreground" | "background",
  deviceId: string
): Promise<void> {
  const presence = presenceStore.get(uid);
  
  if (presence && presence.deviceId === deviceId) {
    if (state === "background") {
      presence.status = "away";
    } else {
      presence.status = "online";
    }
    presence.lastActive = nowIso();
    presence.updatedAt = nowIso();
    
    const db = getDB();
    await db.prepare(`
      UPDATE user_presence SET status = ?, last_active = ?, updated_at = ? WHERE uid = ? AND device_id = ?
    `).bind(presence.status, presence.lastActive, presence.updatedAt, uid, deviceId).run();
    
    await notifySubscribers(uid, presence);
  }
}

// ============================================================================
// TYPING INDICATORS
// ============================================================================

/**
 * Start typing indicator
 */
export async function startTyping(matchId: string, uid: string, userName: string): Promise<void> {
  const expiresAt = new Date(Date.now() + TYPING_TTL).toISOString();
  const indicator: TypingIndicator = {
    matchId,
    userId: uid,
    userName,
    startedAt: nowIso(),
    expiresAt
  };
  
  let indicators = typingStore.get(matchId) || [];
  // Remove existing for this user
  indicators = indicators.filter(t => t.userId !== uid);
  indicators.push(indicator);
  typingStore.set(matchId, indicators);
  
  // Broadcast to match participants via WebSocket (handled by chat server)
  // This function just updates the store
}

/**
 * Stop typing indicator
 */
export async function stopTyping(matchId: string, uid: string): Promise<void> {
  const indicators = typingStore.get(matchId) || [];
  const filtered = indicators.filter(t => t.userId !== uid);
  typingStore.set(matchId, filtered);
}

/**
 * Get typing indicators for a match
 */
export function getTypingIndicators(matchId: string): TypingIndicator[] {
  const indicators = typingStore.get(matchId) || [];
  const now = Date.now();
  return indicators.filter(t => new Date(t.expiresAt).getTime() > now);
}

/**
 * Clear all typing for a user (on disconnect)
 */
export function clearUserTyping(uid: string): void {
  for (const [matchId, indicators] of typingStore.entries()) {
    const filtered = indicators.filter(t => t.userId !== uid);
    if (filtered.length === 0) {
      typingStore.delete(matchId);
    } else {
      typingStore.set(matchId, filtered);
    }
  }
}

// ============================================================================
// PRESENCE SUBSCRIPTIONS
// ============================================================================

/**
 * Subscribe to another user's presence updates
 */
export async function subscribeToPresence(
  uid: string,
  targetUid: string,
  options: { notifyOnOnline?: boolean; notifyOnOffline?: boolean; notifyOnTyping?: boolean } = {}
): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  // Store in memory
  if (!subscriptionStore.has(targetUid)) {
    subscriptionStore.set(targetUid, new Set());
  }
  subscriptionStore.get(targetUid)!.add(uid);
  
  // Persist
  await db.prepare(`
    INSERT INTO presence_subscriptions (uid, target_uid, subscribed_at, notify_on_online, notify_on_offline, notify_on_typing)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, target_uid) DO UPDATE SET
      notify_on_online = excluded.notify_on_online,
      notify_on_offline = excluded.notify_on_offline,
      notify_on_typing = excluded.notify_on_typing
  `).bind(
    uid, targetUid, now,
    options.notifyOnOnline ? 1 : 0,
    options.notifyOnOffline ? 1 : 0,
    options.notifyOnTyping ? 1 : 0
  ).run();
}

/**
 * Unsubscribe from presence updates
 */
export async function unsubscribeFromPresence(uid: string, targetUid: string): Promise<void> {
  const db = getDB();
  
  // Remove from memory
  const subs = subscriptionStore.get(targetUid);
  if (subs) {
    subs.delete(uid);
    if (subs.size === 0) subscriptionStore.delete(targetUid);
  }
  
  // Remove from database
  await db.prepare("DELETE FROM presence_subscriptions WHERE uid = ? AND target_uid = ?").bind(uid, targetUid).run();
}

/**
 * Get subscribers for a user
 */
export function getSubscribers(uid: string): Set<string> {
  return subscriptionStore.get(uid) || new Set();
}

/**
 * Notify all subscribers of presence change
 */
async function notifySubscribers(uid: string, presence: UserPresence): Promise<void> {
  const subscribers = getSubscribers(uid);
  
  // In production, this would push via WebSocket to each subscriber
  // For now, we just log
  if (subscribers.size > 0) {
    console.log(`[Presence] Notifying ${subscribers.size} subscribers of ${uid} status: ${presence.status}`);
  }
}

// ============================================================================
// ACTIVITY TRACKING
// ============================================================================

/**
 * Record user activity event
 */
export async function recordActivity(event: ActivityEvent): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO activity_events (id, uid, event_type, timestamp, metadata, platform, device_id, session_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    crypto.randomUUID(),
    event.uid,
    event.eventType,
    event.timestamp,
    JSON.stringify(event.metadata || {}),
    event.platform,
    event.deviceId,
    event.sessionId
  ).run();
  
  // Update last active if meaningful event
  const meaningfulEvents = ["app_open", "swipe", "match", "message", "call_start"];
  if (meaningfulEvents.includes(event.eventType)) {
    const presence = presenceStore.get(event.uid);
    if (presence) {
      presence.lastActive = event.timestamp;
      presence.updatedAt = event.timestamp;
      if (event.eventType === "app_open") presence.status = "online";
    }
  }
}

/**
 * Get recent activity for a user
 */
export async function getUserActivity(uid: string, limit: number = 100): Promise<ActivityEvent[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM activity_events WHERE uid = ? ORDER BY timestamp DESC LIMIT ?
  `).bind(uid, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    uid: row.uid as string,
    eventType: row.event_type as ActivityEvent["eventType"],
    timestamp: row.timestamp as string,
    metadata: row.metadata ? JSON.parse(row.metadata as string) : undefined,
    platform: row.platform as "web" | "android" | "ios",
    deviceId: row.device_id as string,
    sessionId: row.session_id as string
  }));
}

/**
 * Get activity analytics
 */
export async function getActivityAnalytics(uid: string, days: number = 7): Promise<{
  dailyActive: number[];
  eventsByType: Record<string, number>;
  sessionCount: number;
  avgSessionDuration: number;
  peakHours: number[];
}> {
  const db = getDB();
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  
  const rows = await db.prepare(`
    SELECT * FROM activity_events WHERE uid = ? AND timestamp > ? ORDER BY timestamp ASC
  `).bind(uid, startDate).all<Record<string, unknown>>();
  
  const events = rows.results || [];
  
  // Daily active
  const dailyActive = new Array(days).fill(0);
  const eventsByType: Record<string, number> = {};
  const sessions = new Set<string>();
  const sessionStarts = new Map<string, number>();
  const sessionDurations: number[] = [];
  const hourCounts = new Array(24).fill(0);
  
  for (const event of events) {
    const date = new Date(event.timestamp as string);
    const dayIndex = Math.floor((date.getTime() - new Date(startDate).getTime()) / (24 * 60 * 60 * 1000));
    if (dayIndex >= 0 && dayIndex < days) dailyActive[dayIndex] = 1;
    
    eventsByType[event.event_type as string] = (eventsByType[event.event_type as string] || 0) + 1;
    sessions.add(event.session_id as string);
    
    const hour = date.getHours();
    hourCounts[hour]++;
    
    // Track session duration
    if (event.event_type === "app_open") {
      sessionStarts.set(event.session_id as string, date.getTime());
    } else if (event.event_type === "app_close") {
      const start = sessionStarts.get(event.session_id as string);
      if (start) {
        sessionDurations.push(date.getTime() - start);
        sessionStarts.delete(event.session_id as string);
      }
    }
  }
  
  const avgSessionDuration = sessionDurations.length > 0
    ? sessionDurations.reduce((a, b) => a + b, 0) / sessionDurations.length
    : 0;
  
  // Top 3 peak hours
  const peakHours = hourCounts
    .map((count, hour) => ({ hour, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map(h => h.hour);
  
  return {
    dailyActive,
    eventsByType,
    sessionCount: sessions.size,
    avgSessionDuration,
    peakHours
  };
}

// ============================================================================
// PRESENCE CONFIGURATION
// ============================================================================

export async function getPresenceConfig(uid: string): Promise<PresenceConfig> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM presence_config WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (row) {
    return {
      uid: row.uid as string,
      showOnlineStatus: Boolean(row.show_online_status),
      showLastSeen: Boolean(row.show_last_seen),
      showTypingIndicator: Boolean(row.show_typing_indicator),
      autoAwayMinutes: Number(row.auto_away_minutes) || 5,
      busyModeEnabled: Boolean(row.busy_mode_enabled),
      invisibleMode: Boolean(row.invisible_mode),
      updatedAt: row.updated_at as string
    };
  }
  
  // Default config
  return {
    uid,
    showOnlineStatus: true,
    showLastSeen: true,
    showTypingIndicator: true,
    autoAwayMinutes: 5,
    busyModeEnabled: false,
    invisibleMode: false,
    updatedAt: nowIso()
  };
}

export async function updatePresenceConfig(uid: string, updates: Partial<PresenceConfig>): Promise<PresenceConfig> {
  const db = getDB();
  const now = nowIso();
  
  const current = await getPresenceConfig(uid);
  const updated = { ...current, ...updates, updatedAt: now };
  
  await db.prepare(`
    INSERT INTO presence_config (uid, show_online_status, show_last_seen, show_typing_indicator,
                                 auto_away_minutes, busy_mode_enabled, invisible_mode, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      show_online_status = excluded.show_online_status,
      show_last_seen = excluded.show_last_seen,
      show_typing_indicator = excluded.show_typing_indicator,
      auto_away_minutes = excluded.auto_away_minutes,
      busy_mode_enabled = excluded.busy_mode_enabled,
      invisible_mode = excluded.invisible_mode,
      updated_at = excluded.updated_at
  `).bind(
    uid,
    updated.showOnlineStatus ? 1 : 0,
    updated.showLastSeen ? 1 : 0,
    updated.showTypingIndicator ? 1 : 0,
    updated.autoAwayMinutes,
    updated.busyModeEnabled ? 1 : 0,
    updated.invisibleMode ? 1 : 0,
    now
  ).run();
  
  // Apply invisible mode immediately
  if (updated.invisibleMode) {
    const presence = presenceStore.get(uid);
    if (presence) {
      presence.status = "invisible";
      presence.showOnline = false;
    }
    await db.prepare("UPDATE user_presence SET status = 'invisible', show_online = 0 WHERE uid = ?").bind(uid).run();
  } else if (current.invisibleMode) {
    const presence = presenceStore.get(uid);
    if (presence) {
      presence.status = "offline";
      presence.showOnline = true;
    }
    await db.prepare("UPDATE user_presence SET status = 'offline', show_online = 1 WHERE uid = ?").bind(uid).run();
  }
  
  await notifyPresencePolicyChanged(uid);
  return updated;
}

// ============================================================================
// SESSION MANAGEMENT
// ============================================================================

export function registerSession(sessionId: string, uid: string, platform: string, deviceId: string): void {
  sessionStore.set(sessionId, {
    uid,
    platform,
    deviceId,
    connectedAt: nowIso()
  });
}

export function unregisterSession(sessionId: string): { uid: string; deviceId: string } | null {
  const session = sessionStore.get(sessionId);
  if (session) {
    sessionStore.delete(sessionId);
    return { uid: session.uid, deviceId: session.deviceId };
  }
  return null;
}

export function getSession(sessionId: string): { uid: string; platform: string; deviceId: string; connectedAt: string } | null {
  return sessionStore.get(sessionId) || null;
}

export function getUserSessions(uid: string): Array<{ sessionId: string; platform: string; deviceId: string; connectedAt: string }> {
  const sessions: Array<{ sessionId: string; platform: string; deviceId: string; connectedAt: string }> = [];
  
  for (const [sessionId, session] of sessionStore.entries()) {
    if (session.uid === uid) {
      sessions.push({ sessionId, ...session });
    }
  }
  
  return sessions;
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerPresenceRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Get own presence
  app.get("/api/presence/me", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const presence = await getPresence(auth.uid);
    if (!presence) return err("Presence not found", 404);
    
    return c.json({ presence });
  });
  
  // Update own presence
  app.patch("/api/presence/me", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const presence = await updatePresence(auth.uid, body);
    return c.json({ presence });
  });
  
  // Get presence for multiple users
  app.post("/api/presence/bulk", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const uids: string[] = body.uids || [];
    
    if (!Array.isArray(uids) || uids.length > 100 || uids.some((uid) => typeof uid !== "string")) return err("Maximum 100 valid users per request", 400);
    const partners = await visibleRealtimePartners(auth.uid);
    
    const presences = await getBulkPresence(uids.filter((uid) => uid === auth.uid || partners.has(uid)));
    const result: Record<string, Partial<UserPresence>> = {};
    
    for (const [uid, presence] of presences.entries()) {
      result[uid] = uid === auth.uid ? presence : await publicPresence(presence);
    }
    
    return c.json({ presences: result });
  });
  
  // Typing indicators
  app.post("/api/presence/typing/start", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { matchId } = body;
    
    if (!matchId) return err("matchId required", 400);
    
    // Verify user is in this match
    const db = getDB();
    const match = await db.prepare("SELECT 1 FROM matches WHERE id = ? AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)").bind(matchId, auth.uid).first();
    if (!match) return err("Not a participant in this match", 403);
    
    if (!(await resolveRealtimeMatchAccess(matchId, auth.uid))) return err("Not a participant in this match", 403);
    if (!(await realtimeVisibility(auth.uid)).typing) return c.json({ ok: true });
    const profile = await db.prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(auth.uid).first<{ full_name: string }>();
    await startTyping(matchId, auth.uid, profile?.full_name || "Someone");
    
    return c.json({ ok: true });
  });
  
  app.post("/api/presence/typing/stop", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { matchId } = body;
    
    if (!matchId) return err("matchId required", 400);
    
    await stopTyping(matchId, auth.uid);
    return c.json({ ok: true });
  });
  
  app.get("/api/presence/typing/:matchId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const matchId = c.req.param("matchId");
    
    // Verify participation
    const db = getDB();
    const match = await db.prepare("SELECT 1 FROM matches WHERE id = ? AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)").bind(matchId, auth.uid).first();
    if (!match) return err("Not a participant in this match", 403);
    
    if (!(await resolveRealtimeMatchAccess(matchId, auth.uid))) return err("Not a participant in this match", 403);
    const indicators: TypingIndicator[] = [];
    for (const t of getTypingIndicators(matchId)) if (t.userId !== auth.uid && (await realtimeVisibility(t.userId)).typing) indicators.push(t);
    return c.json({ typing: indicators });
  });
  
  // Presence subscriptions
  app.post("/api/presence/subscribe", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { targetUid, notifyOnOnline, notifyOnOffline, notifyOnTyping } = body;
    
    if (!targetUid) return err("targetUid required", 400);
    if (targetUid === auth.uid) return err("Cannot subscribe to yourself", 400);
    if (!(await visibleRealtimePartners(auth.uid)).has(targetUid)) return err("Presence unavailable", 404);
    
    await subscribeToPresence(auth.uid, targetUid, { notifyOnOnline, notifyOnOffline, notifyOnTyping });
    return c.json({ ok: true });
  });
  
  app.delete("/api/presence/subscribe/:targetUid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("targetUid");
    await unsubscribeFromPresence(auth.uid, targetUid);
    return c.json({ ok: true });
  });
  
  app.get("/api/presence/subscriptions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const rows = await db.prepare("SELECT target_uid, notify_on_online, notify_on_offline, notify_on_typing FROM presence_subscriptions WHERE uid = ?").bind(auth.uid).all<Record<string, unknown>>();
    
    return c.json({ subscriptions: rows.results || [] });
  });
  
  // Presence configuration
  app.get("/api/presence/config", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const config = await getPresenceConfig(auth.uid);
    return c.json({ config });
  });
  
  app.patch("/api/presence/config", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const config = await updatePresenceConfig(auth.uid, body);
    return c.json({ config });
  });
  
  // Activity tracking
  app.post("/api/presence/activity", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { eventType, metadata, platform, deviceId, sessionId } = body;
    
    if (!eventType || !platform || !deviceId || !sessionId) {
      return err("eventType, platform, deviceId, sessionId required", 400);
    }
    
    await recordActivity({
      uid: auth.uid,
      eventType,
      timestamp: nowIso(),
      metadata,
      platform,
      deviceId,
      sessionId
    });
    
    return c.json({ ok: true });
  });
  
  app.get("/api/presence/activity", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(500, Math.max(1, parseInt(c.req.query("limit") || "100")));
    const activity = await getUserActivity(auth.uid, limit);
    return c.json({ activity });
  });
  
  app.get("/api/presence/analytics", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const days = Math.min(90, Math.max(1, parseInt(c.req.query("days") || "7")));
    const analytics = await getActivityAnalytics(auth.uid, days);
    return c.json({ analytics });
  });
  
  // Session management
  app.get("/api/presence/sessions", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const sessions = getUserSessions(auth.uid);
    return c.json({ sessions });
  });
  
  app.delete("/api/presence/sessions/:sessionId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const sessionId = c.req.param("sessionId");
    const session = getSession(sessionId);
    
    if (!session || session.uid !== auth.uid) {
      return err("Session not found", 404);
    }
    
    unregisterSession(sessionId);
    return c.json({ ok: true });
  });

  // Get specific user's presence. Registered last: `/api/presence/:uid` would
  // otherwise shadow the fixed GET segments above (`/subscriptions`, `/config`,
  // `/activity`, `/analytics`, `/sessions`), which Hono then never reaches.
  app.get("/api/presence/:uid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("uid");
    if (targetUid !== auth.uid && !(await visibleRealtimePartners(auth.uid)).has(targetUid)) return err("User not found", 404);
    const presence = await getPresence(targetUid);
    
    if (!presence) return err("User not found", 404);
    
    return c.json({ presence: targetUid === auth.uid ? presence : await publicPresence(presence) });
  });
}

