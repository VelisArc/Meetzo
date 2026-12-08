/**
 * Live Streaming & Video Broadcasting Platform
 * 
 * Complete live streaming system with RTMP/SRT ingestion, HLS/DASH delivery,
 * real-time chat, donations, co-streaming, recording, and analytics
 */

import { Context } from "hono";
import { getDB, json, err, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type StreamStatus = "scheduled" | "live" | "ended" | "archived" | "cancelled";
export type StreamType = "public" | "private" | "followers" | "subscribers" | "ticketed";
export type IngestProtocol = "rtmp" | "srt" | "whip" | "webrtc";
export type StreamQuality = "1080p" | "720p" | "480p" | "360p" | "auto";
export type ModerationAction = "timeout" | "ban" | "delete_message" | "slow_mode" | "followers_only" | "subscribers_only";

export interface Stream {
  id: string;
  streamKey: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  type: StreamType;
  status: StreamStatus;
  ownerId: string;
  coHosts: string[];
  scheduledAt?: string;
  startedAt?: string;
  endedAt?: string;
  duration: number; // seconds
  viewerCount: number;
  peakViewers: number;
  totalViews: number;
  thumbnailUrl?: string;
  recordingUrl?: string;
  hlsUrl?: string;
  dashUrl?: string;
  ingestUrl: string;
  chatEnabled: boolean;
  donationsEnabled: boolean;
  moderationSettings: ModerationSettings;
  settings: StreamSettings;
  createdAt: string;
  updatedAt: string;
}

export interface StreamSettings {
  maxBitrate: number; // kbps
  maxResolution: StreamQuality;
  allowRecording: boolean;
  allowClips: boolean;
  allowEmbedding: boolean;
  dvrEnabled: boolean;
  lowLatencyMode: boolean;
  adaptiveBitrate: boolean;
  allowedProtocols: IngestProtocol[];
  geoBlocking: string[]; // country codes
  ageGate: boolean;
  categoryId?: string;
}

export interface ModerationSettings {
  autoModLevel: "none" | "low" | "medium" | "high";
  blockedTerms: string[];
  blockedUsers: string[];
  slowModeSeconds: number;
  followersOnlyMode: boolean;
  subscribersOnlyMode: boolean;
  requireVerified: boolean;
  maxMessageLength: number;
  allowLinks: boolean;
  allowEmotes: boolean;
}

export interface StreamViewer {
  uid: string;
  streamId: string;
  joinedAt: string;
  leftAt?: string;
  watchTime: number; // seconds
  quality: StreamQuality;
  platform: "web" | "android" | "ios" | "tv";
  isSubscriber: boolean;
  isModerator: boolean;
  isVip: boolean;
}

export interface StreamChatMessage {
  id: string;
  streamId: string;
  uid: string;
  username: string;
  avatarUrl?: string;
  content: string;
  type: "text" | "emote" | "system" | "donation" | "subscription" | "raid";
  metadata?: Record<string, unknown>;
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface Donation {
  id: string;
  streamId: string;
  donorId: string;
  amount: number; // in cents
  currency: string;
  message?: string;
  isAnonymous: boolean;
  paymentId: string;
  status: "pending" | "completed" | "failed" | "refunded";
  createdAt: string;
}

export interface Subscription {
  id: string;
  streamId: string;
  subscriberId: string;
  tier: "tier1" | "tier2" | "tier3";
  status: "active" | "cancelled" | "expired" | "paused";
  startedAt: string;
  renewsAt: string;
  cancelledAt?: string;
  paymentMethodId: string;
}

export interface StreamClip {
  id: string;
  streamId: string;
  creatorId: string;
  title: string;
  description: string;
  startTime: number; // seconds from stream start
  endTime: number;
  duration: number;
  thumbnailUrl?: string;
  videoUrl: string;
  viewCount: number;
  isPublished: boolean;
  createdAt: string;
}

export interface StreamAnalytics {
  streamId: string;
  totalViewers: number;
  peakConcurrent: number;
  averageConcurrent: number;
  totalWatchTime: number; // seconds
  averageWatchTime: number;
  uniqueViewers: number;
  newFollowers: number;
  newSubscribers: number;
  totalDonations: number;
  donationCount: number;
  chatMessages: number;
  uniqueChatters: number;
  topCountries: { country: string; viewers: number }[];
  viewerRetention: { timestamp: number; viewers: number }[];
  qualityDistribution: { quality: StreamQuality; percentage: number }[];
  platformDistribution: { platform: string; percentage: number }[];
}

export interface StreamSchedule {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  category: string;
  scheduledAt: string;
  durationMinutes: number;
  isRecurring: boolean;
  recurrenceRule?: string; // RRULE
  reminderEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Raid {
  id: string;
  fromStreamId: string;
  toStreamId: string;
  raiderCount: number;
  initiatedAt: string;
  completedAt?: string;
  status: "pending" | "active" | "completed" | "cancelled";
}

// ============================================================================
// STREAM MANAGEMENT
// ============================================================================

/**
 * Create a new stream
 */
export async function createStream(
  ownerId: string,
  data: {
    title: string;
    description: string;
    category: string;
    tags?: string[];
    type?: StreamType;
    scheduledAt?: string;
    settings?: Partial<StreamSettings>;
    moderationSettings?: Partial<ModerationSettings>;
  }
): Promise<Stream> {
  const db = getDB();
  const now = nowIso();
  
  const streamKey = `sk_${crypto.randomBytes(16).toString("hex")}`;
  const id = `str_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  const defaultSettings: StreamSettings = {
    maxBitrate: 8000,
    maxResolution: "1080p",
    allowRecording: true,
    allowClips: true,
    allowEmbedding: true,
    dvrEnabled: true,
    lowLatencyMode: false,
    adaptiveBitrate: true,
    allowedProtocols: ["rtmp", "srt"],
    geoBlocking: [],
    ageGate: false,
    ...data.settings
  };
  
  const defaultModeration: ModerationSettings = {
    autoModLevel: "medium",
    blockedTerms: [],
    blockedUsers: [],
    slowModeSeconds: 0,
    followersOnlyMode: false,
    subscribersOnlyMode: false,
    requireVerified: false,
    maxMessageLength: 500,
    allowLinks: false,
    allowEmotes: true,
    ...data.moderationSettings
  };
  
  const stream: Stream = {
    id,
    streamKey,
    title: data.title,
    description: data.description,
    category: data.category,
    tags: data.tags || [],
    type: data.type || "public",
    status: data.scheduledAt ? "scheduled" : "live",
    ownerId,
    coHosts: [],
    scheduledAt: data.scheduledAt,
    duration: 0,
    viewerCount: 0,
    peakViewers: 0,
    totalViews: 0,
    ingestUrl: buildIngestUrl(streamKey),
    chatEnabled: true,
    donationsEnabled: true,
    moderationSettings: defaultModeration,
    settings: defaultSettings,
    createdAt: now,
    updatedAt: now
  };
  
  await db.prepare(`
    INSERT INTO streams (id, stream_key, title, description, category, tags, type, status,
                         owner_id, co_hosts, scheduled_at, duration, viewer_count, peak_viewers,
                         total_views, thumbnail_url, recording_url, hls_url, dash_url, ingest_url,
                         chat_enabled, donations_enabled, moderation_settings, settings,
                         created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, 0, 0, 0, 0, ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)
  `).bind(
    id, streamKey, stream.title, stream.description, stream.category, JSON.stringify(stream.tags),
    stream.type, stream.status, ownerId, stream.scheduledAt || null,
    stream.thumbnailUrl || null, stream.recordingUrl || null, stream.hlsUrl || null,
    stream.dashUrl || null, stream.ingestUrl,
    JSON.stringify(defaultModeration), JSON.stringify(defaultSettings), now, now
  ).run();
  
  return stream;
}

function buildIngestUrl(streamKey: string): string {
  const baseUrl = process.env.STREAM_INGEST_URL || "rtmp://ingest.meetzo.online/live";
  return `${baseUrl}/${streamKey}`;
}

/**
 * Get stream by ID
 */
export async function getStream(streamId: string): Promise<Stream | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM streams WHERE id = ?").bind(streamId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return mapRowToStream(row);
}

function mapRowToStream(row: Record<string, unknown>): Stream {
  return {
    id: row.id as string,
    streamKey: row.stream_key as string,
    title: row.title as string,
    description: row.description as string,
    category: row.category as string,
    tags: JSON.parse(row.tags as string || "[]"),
    type: row.type as StreamType,
    status: row.status as StreamStatus,
    ownerId: row.owner_id as string,
    coHosts: JSON.parse(row.co_hosts as string || "[]"),
    scheduledAt: row.scheduled_at as string | undefined,
    startedAt: row.started_at as string | undefined,
    endedAt: row.ended_at as string | undefined,
    duration: Number(row.duration),
    viewerCount: Number(row.viewer_count),
    peakViewers: Number(row.peak_viewers),
    totalViews: Number(row.total_views),
    thumbnailUrl: row.thumbnail_url as string | undefined,
    recordingUrl: row.recording_url as string | undefined,
    hlsUrl: row.hls_url as string | undefined,
    dashUrl: row.dash_url as string | undefined,
    ingestUrl: row.ingest_url as string,
    chatEnabled: Boolean(row.chat_enabled),
    donationsEnabled: Boolean(row.donations_enabled),
    moderationSettings: JSON.parse(row.moderation_settings as string || "{}"),
    settings: JSON.parse(row.settings as string || "{}"),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

/**
 * Update stream
 */
export async function updateStream(
  streamId: string,
  actorId: string,
  updates: Partial<Pick<Stream, "title" | "description" | "category" | "tags" | "type" | "thumbnailUrl" | "chatEnabled" | "donationsEnabled" | "settings" | "moderationSettings" | "scheduledAt">>
): Promise<Stream | null> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== actorId) return null;
  if (stream.status === "live") {
    // Can only update certain fields while live
    const allowedLiveUpdates = ["title", "description", "moderationSettings"];
    const hasDisallowed = Object.keys(updates).some(k => !allowedLiveUpdates.includes(k));
    if (hasDisallowed) return null;
  }
  
  const now = nowIso();
  const setParts: string[] = [];
  const params: unknown[] = [];
  
  const fieldMap: Record<string, string> = {
    title: "title",
    description: "description",
    category: "category",
    tags: "tags",
    type: "type",
    thumbnailUrl: "thumbnail_url",
    chatEnabled: "chat_enabled",
    donationsEnabled: "donations_enabled",
    settings: "settings",
    moderationSettings: "moderation_settings",
    scheduledAt: "scheduled_at"
  };
  
  for (const [key, value] of Object.entries(updates)) {
    const dbKey = fieldMap[key];
    if (dbKey) {
      setParts.push(`${dbKey} = ?`);
      if (typeof value === "object") {
        params.push(JSON.stringify(value));
      } else if (typeof value === "boolean") {
        params.push(value ? 1 : 0);
      } else {
        params.push(value);
      }
    }
  }
  
  if (setParts.length === 0) return stream;
  
  setParts.push("updated_at = ?");
  params.push(now, streamId);
  
  await db.prepare(`UPDATE streams SET ${setParts.join(", ")} WHERE id = ?`).bind(...params).run();
  
  return getStream(streamId);
}

/**
 * Start stream (go live)
 */
export async function startStream(streamId: string, actorId: string): Promise<Stream | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== actorId) return null;
  if (stream.status === "live") return stream;
  
  await db.prepare(`
    UPDATE streams SET status = 'live', started_at = ?, updated_at = ? WHERE id = ?
  `).bind(now, now, streamId).run();
  
  // Notify followers
  await notifyFollowersLive(streamId, stream.ownerId, stream.title);
  
  return getStream(streamId);
}

/**
 * End stream
 */
export async function endStream(streamId: string, actorId: string): Promise<Stream | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== actorId) return null;
  if (stream.status !== "live") return stream;
  
  const startedAt = stream.startedAt ? new Date(stream.startedAt).getTime() : Date.now();
  const duration = Math.floor((Date.now() - startedAt) / 1000);
  
  await db.prepare(`
    UPDATE streams SET status = 'ended', ended_at = ?, duration = ?, updated_at = ? WHERE id = ?
  `).bind(now, duration, now, streamId).run();
  
  // Generate recording if enabled
  if (stream.settings.allowRecording) {
    await generateRecording(streamId);
  }
  
  return getStream(streamId);
}

/**
 * Cancel scheduled stream
 */
export async function cancelStream(streamId: string, actorId: string): Promise<boolean> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== actorId) return false;
  if (stream.status !== "scheduled") return false;
  
  await db.prepare("UPDATE streams SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(nowIso(), streamId).run();
  return true;
}

/**
 * Delete stream
 */
export async function deleteStream(streamId: string, actorId: string): Promise<boolean> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== actorId) return false;
  if (stream.status === "live") return false;
  
  await db.prepare("DELETE FROM streams WHERE id = ?").bind(streamId).run();
  return true;
}

/**
 * List streams
 */
export async function listStreams(filters: {
  status?: StreamStatus;
  type?: StreamType;
  category?: string;
  ownerId?: string;
  tag?: string;
  search?: string;
  isLive?: boolean;
  limit?: number;
  offset?: number;
  sortBy?: "viewers" | "recent" | "scheduled" | "popular";
}): Promise<{ streams: Stream[]; total: number }> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.status) { where += " AND status = ?"; params.push(filters.status); }
  if (filters.type) { where += " AND type = ?"; params.push(filters.type); }
  if (filters.category) { where += " AND category = ?"; params.push(filters.category); }
  if (filters.ownerId) { where += " AND owner_id = ?"; params.push(filters.ownerId); }
  if (filters.tag) { where += " AND tags LIKE ?"; params.push(`%${filters.tag}%`); }
  if (filters.search) { where += " AND (title LIKE ? OR description LIKE ?)"; params.push(`%${filters.search}%`, `%${filters.search}%`); }
  if (filters.isLive) { where += " AND status = 'live'"; }
  
  let orderBy = "started_at DESC";
  if (filters.sortBy === "viewers") orderBy = "viewer_count DESC";
  else if (filters.sortBy === "popular") orderBy = "total_views DESC";
  else if (filters.sortBy === "scheduled") orderBy = "scheduled_at ASC";
  
  const limit = Math.min(100, Math.max(1, filters.limit || 20));
  const offset = Math.max(0, filters.offset || 0);
  
  const countRow = await db.prepare(`SELECT COUNT(*) as count FROM streams ${where}`).bind(...params).first<{ count: number }>();
  const total = countRow?.count || 0;
  
  const rows = await db.prepare(`SELECT * FROM streams ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`).bind(...params, limit, offset).all<Record<string, unknown>>();
  
  return {
    streams: (rows.results || []).map(mapRowToStream),
    total
  };
}

/**
 * Get user's streams
 */
export async function getUserStreams(uid: string): Promise<Stream[]> {
  const db = getDB();
  
  const rows = await db.prepare("SELECT * FROM streams WHERE owner_id = ? ORDER BY created_at DESC").bind(uid).all<Record<string, unknown>>();
  return (rows.results || []).map(mapRowToStream);
}

// ============================================================================
// CO-HOSTING
// ============================================================================

export async function addCoHost(streamId: string, ownerId: string, coHostId: string): Promise<Stream | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== ownerId) return null;
  if (stream.coHosts.includes(coHostId)) return stream;
  if (stream.coHosts.length >= 5) return null; // Max 5 co-hosts
  
  const newCoHosts = [...stream.coHosts, coHostId];
  
  await db.prepare("UPDATE streams SET co_hosts = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(newCoHosts), now, streamId).run();
  
  return getStream(streamId);
}

export async function removeCoHost(streamId: string, ownerId: string, coHostId: string): Promise<Stream | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || stream.ownerId !== ownerId) return null;
  
  const newCoHosts = stream.coHosts.filter(id => id !== coHostId);
  
  await db.prepare("UPDATE streams SET co_hosts = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(newCoHosts), now, streamId).run();
  
  return getStream(streamId);
}

// ============================================================================
// VIEWER TRACKING
// ============================================================================

export async function viewerJoin(streamId: string, viewer: Omit<StreamViewer, "joinedAt" | "watchTime">): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const id = `sv_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO stream_viewers (id, stream_id, uid, joined_at, watch_time, quality, platform, is_subscriber, is_moderator, is_vip)
    VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
  `).bind(id, streamId, viewer.uid, now, viewer.quality, viewer.platform, viewer.isSubscriber ? 1 : 0, viewer.isModerator ? 1 : 0, viewer.isVip ? 1 : 0).run();
  
  // Update viewer count
  await db.prepare("UPDATE streams SET viewer_count = viewer_count + 1, total_views = total_views + 1, peak_viewers = MAX(peak_viewers, viewer_count + 1) WHERE id = ?").bind(streamId).run();
}

export async function viewerLeave(streamId: string, uid: string, watchTime: number): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare(`
    UPDATE stream_viewers SET left_at = ?, watch_time = ? WHERE stream_id = ? AND uid = ? AND left_at IS NULL
  `).bind(now, watchTime, streamId, uid).run();
  
  await db.prepare("UPDATE streams SET viewer_count = MAX(0, viewer_count - 1) WHERE id = ?").bind(streamId).run();
}

export async function updateViewerQuality(streamId: string, uid: string, quality: StreamQuality): Promise<void> {
  const db = getDB();
  
  await db.prepare("UPDATE stream_viewers SET quality = ? WHERE stream_id = ? AND uid = ? AND left_at IS NULL").bind(quality, streamId, uid).run();
}

export async function getCurrentViewers(streamId: string): Promise<StreamViewer[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM stream_viewers WHERE stream_id = ? AND left_at IS NULL ORDER BY joined_at ASC
  `).bind(streamId).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    uid: row.uid as string,
    streamId: row.stream_id as string,
    joinedAt: row.joined_at as string,
    watchTime: Number(row.watch_time),
    quality: row.quality as StreamQuality,
    platform: row.platform as "web" | "android" | "ios" | "tv",
    isSubscriber: Boolean(row.is_subscriber),
    isModerator: Boolean(row.is_moderator),
    isVip: Boolean(row.is_vip)
  }));
}

export async function getStreamViewerStats(streamId: string): Promise<{
  current: number;
  peak: number;
  total: number;
  averageWatchTime: number;
  uniqueViewers: number;
}> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream) return { current: 0, peak: 0, total: 0, averageWatchTime: 0, uniqueViewers: 0 };
  
  const stats = await db.prepare(`
    SELECT 
      COUNT(DISTINCT uid) as unique_viewers,
      AVG(watch_time) as avg_watch_time,
      SUM(watch_time) as total_watch_time
    FROM stream_viewers WHERE stream_id = ?
  `).bind(streamId).first<{ unique_viewers: number; avg_watch_time: number; total_watch_time: number }>();
  
  return {
    current: stream.viewerCount,
    peak: stream.peakViewers,
    total: stream.totalViews,
    averageWatchTime: stats?.avg_watch_time || 0,
    uniqueViewers: stats?.unique_viewers || 0
  };
}

// ============================================================================
// CHAT
// ============================================================================

export async function sendStreamChatMessage(
  streamId: string,
  uid: string,
  username: string,
  content: string,
  type: StreamChatMessage["type"] = "text",
  metadata?: Record<string, unknown>
): Promise<StreamChatMessage | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || stream.status !== "live") return null;
  if (!stream.chatEnabled) return null;
  
  // Check moderation
  const moderation = stream.moderationSettings;
  if (moderation.followersOnlyMode) {
    // Check if user follows streamer
    const follows = await db.prepare("SELECT 1 FROM follows WHERE follower_uid = ? AND following_uid = ?").bind(uid, stream.ownerId).first();
    if (!follows) return null;
  }
  if (moderation.subscribersOnlyMode) {
    const sub = await db.prepare("SELECT 1 FROM subscriptions WHERE stream_id = ? AND subscriber_id = ? AND status = 'active'").bind(streamId, uid).first();
    if (!sub) return null;
  }
  if (moderation.requireVerified) {
    const profile = await db.prepare("SELECT is_verified FROM profiles WHERE uid = ?").bind(uid).first<{ is_verified: number }>();
    if (!profile?.is_verified) return null;
  }
  if (content.length > moderation.maxMessageLength) return null;
  if (!moderation.allowLinks && /https?:\/\//.test(content)) return null;
  
  // Check blocked terms
  const blocked = moderation.blockedTerms.some(term => content.toLowerCase().includes(term.toLowerCase()));
  if (blocked) return null;
  
  // Check blocked users
  if (moderation.blockedUsers.includes(uid)) return null;
  
  // Slow mode
  if (moderation.slowModeSeconds > 0) {
    const lastMsg = await db.prepare(`
      SELECT created_at FROM stream_chat WHERE stream_id = ? AND uid = ? ORDER BY created_at DESC LIMIT 1
    `).bind(streamId, uid).first<{ created_at: string }>();
    
    if (lastMsg) {
      const elapsed = (Date.now() - new Date(lastMsg.created_at).getTime()) / 1000;
      if (elapsed < moderation.slowModeSeconds) return null;
    }
  }
  
  const id = `scm_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO stream_chat (id, stream_id, uid, username, content, type, metadata, is_deleted, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).bind(id, streamId, uid, username, content, type, JSON.stringify(metadata || {}), now).run();
  
  return {
    id,
    streamId,
    uid,
    username,
    content,
    type,
    metadata,
    isDeleted: false,
    createdAt: now
  };
}

export async function getStreamChatMessages(streamId: string, limit: number = 100, before?: string): Promise<StreamChatMessage[]> {
  const db = getDB();
  
  let where = "WHERE stream_id = ? AND is_deleted = 0";
  const params: unknown[] = [streamId];
  
  if (before) {
    where += " AND created_at < (SELECT created_at FROM stream_chat WHERE id = ?)";
    params.push(before);
  }
  
  const rows = await db.prepare(`SELECT * FROM stream_chat ${where} ORDER BY created_at DESC LIMIT ?`).bind(...params, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    streamId: row.stream_id as string,
    uid: row.uid as string,
    username: row.username as string,
    content: row.content as string,
    type: row.type as StreamChatMessage["type"],
    metadata: JSON.parse(row.metadata as string || "{}"),
    isDeleted: Boolean(row.is_deleted),
    deletedBy: row.deleted_by as string | undefined,
    deletedAt: row.deleted_at as string | undefined,
    createdAt: row.created_at as string
  })).reverse();
}

export async function deleteStreamChatMessage(streamId: string, messageId: string, moderatorId: string): Promise<boolean> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream) return false;
  
  const isMod = stream.ownerId === moderatorId || stream.coHosts.includes(moderatorId);
  if (!isMod) return false;
  
  await db.prepare("UPDATE stream_chat SET is_deleted = 1, deleted_by = ?, deleted_at = ? WHERE id = ? AND stream_id = ?")
    .bind(moderatorId, nowIso(), messageId, streamId).run();
  
  return true;
}

export async function moderateStreamChat(
  streamId: string,
  moderatorId: string,
  action: ModerationAction,
  targetUid: string,
  durationSeconds?: number,
  reason?: string
): Promise<boolean> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream) return false;
  
  const isMod = stream.ownerId === moderatorId || stream.coHosts.includes(moderatorId);
  if (!isMod) return false;
  
  const now = nowIso();
  const settings = { ...stream.moderationSettings };
  
  switch (action) {
    case "timeout":
      if (durationSeconds) {
        const until = new Date(Date.now() + durationSeconds * 1000).toISOString();
        settings.blockedUsers.push(targetUid);
        // In production, use a separate timeouts table with expiration
      }
      break;
    case "ban":
      settings.blockedUsers.push(targetUid);
      break;
    case "slow_mode":
      settings.slowModeSeconds = durationSeconds || 30;
      break;
    case "followers_only":
      settings.followersOnlyMode = true;
      break;
    case "subscribers_only":
      settings.subscribersOnlyMode = true;
      break;
    case "delete_message":
      // Handled separately
      break;
  }
  
  await db.prepare("UPDATE streams SET moderation_settings = ?, updated_at = ? WHERE id = ?")
    .bind(JSON.stringify(settings), now, streamId).run();
  
  return true;
}

// ============================================================================
// DONATIONS
// ============================================================================

export async function createDonation(
  streamId: string,
  donorId: string,
  data: { amount: number; currency: string; message?: string; isAnonymous: boolean; paymentId: string }
): Promise<Donation | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || !stream.donationsEnabled) return null;
  if (stream.status !== "live") return null;
  
  const id = `don_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO stream_donations (id, stream_id, donor_id, amount, currency, message, is_anonymous, payment_id, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)
  `).bind(id, streamId, donorId, data.amount, data.currency, data.message || null, data.isAnonymous ? 1 : 0, data.paymentId, now).run();
  
  // Send chat message for donation
  await sendStreamChatMessage(streamId, donorId, "Anonymous", data.message || "", "donation", {
    amount: data.amount,
    currency: data.currency
  });
  
  return {
    id,
    streamId,
    donorId,
    amount: data.amount,
    currency: data.currency,
    message: data.message,
    isAnonymous: data.isAnonymous,
    paymentId: data.paymentId,
    status: "completed",
    createdAt: now
  };
}

export async function getStreamDonations(streamId: string, limit: number = 50): Promise<Donation[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM stream_donations WHERE stream_id = ? ORDER BY created_at DESC LIMIT ?
  `).bind(streamId, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    streamId: row.stream_id as string,
    donorId: row.donor_id as string,
    amount: Number(row.amount),
    currency: row.currency as string,
    message: row.message as string | undefined,
    isAnonymous: Boolean(row.is_anonymous),
    paymentId: row.payment_id as string,
    status: row.status as Donation["status"],
    createdAt: row.created_at as string
  }));
}

// ============================================================================
// SUBSCRIPTIONS
// ============================================================================

export async function createSubscription(
  streamId: string,
  subscriberId: string,
  tier: "tier1" | "tier2" | "tier3",
  paymentMethodId: string
): Promise<Subscription | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream) return null;
  
  const existing = await db.prepare("SELECT * FROM subscriptions WHERE stream_id = ? AND subscriber_id = ? AND status = 'active'").bind(streamId, subscriberId).first();
  if (existing) return null;
  
  const tierPrices = { tier1: 499, tier2: 999, tier3: 2499 }; // cents
  const amount = tierPrices[tier];
  
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const id = `sub_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO subscriptions (id, stream_id, subscriber_id, tier, status, started_at, renews_at, payment_method_id)
    VALUES (?, ?, ?, ?, 'active', ?, ?, ?)
  `).bind(id, streamId, subscriberId, tier, now, renewsAt, paymentMethodId).run();
  
  return {
    id,
    streamId,
    subscriberId,
    tier,
    status: "active",
    startedAt: now,
    renewsAt,
    paymentMethodId
  };
}

// ============================================================================
// CLIPS
// ============================================================================

export async function createStreamClip(
  streamId: string,
  creatorId: string,
  data: { title: string; description: string; startTime: number; endTime: number }
): Promise<StreamClip | null> {
  const db = getDB();
  const now = nowIso();
  
  const stream = await getStream(streamId);
  if (!stream || !stream.settings.allowClips) return null;
  if (data.endTime <= data.startTime) return null;
  if (data.endTime - data.startTime > 60) return null; // Max 60 seconds
  
  const id = `clip_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  const duration = data.endTime - data.startTime;
  
  // In production, this would trigger video processing
  const videoUrl = `${process.env.CDN_URL || "https://cdn.meetzo.online"}/clips/${id}.mp4`;
  const thumbnailUrl = `${process.env.CDN_URL || "https://cdn.meetzo.online"}/clips/${id}_thumb.jpg`;
  
  await db.prepare(`
    INSERT INTO stream_clips (id, stream_id, creator_id, title, description, start_time, end_time, duration, thumbnail_url, video_url, view_count, is_published, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)
  `).bind(id, streamId, creatorId, data.title, data.description, data.startTime, data.endTime, duration, thumbnailUrl, videoUrl, now).run();
  
  return {
    id,
    streamId,
    creatorId,
    title: data.title,
    description: data.description,
    startTime: data.startTime,
    endTime: data.endTime,
    duration,
    thumbnailUrl,
    videoUrl,
    viewCount: 0,
    isPublished: true,
    createdAt: now
  };
}

export async function getStreamClips(streamId: string, limit: number = 20): Promise<StreamClip[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM stream_clips WHERE stream_id = ? AND is_published = 1 ORDER BY created_at DESC LIMIT ?
  `).bind(streamId, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    streamId: row.stream_id as string,
    creatorId: row.creator_id as string,
    title: row.title as string,
    description: row.description as string,
    startTime: Number(row.start_time),
    endTime: Number(row.end_time),
    duration: Number(row.duration),
    thumbnailUrl: row.thumbnail_url as string | undefined,
    videoUrl: row.video_url as string,
    viewCount: Number(row.view_count),
    isPublished: Boolean(row.is_published),
    createdAt: row.created_at as string
  }));
}

// ============================================================================
// RECORDING
// ============================================================================

async function generateRecording(streamId: string): Promise<void> {
  // In production, this would trigger a recording job
  // For now, just update the URL
  const recordingUrl = `${process.env.CDN_URL || "https://cdn.meetzo.online"}/recordings/${streamId}.mp4`;
  
  const db = getDB();
  await db.prepare("UPDATE streams SET recording_url = ?, updated_at = ? WHERE id = ?")
    .bind(recordingUrl, nowIso(), streamId).run();
}

export async function getRecording(streamId: string): Promise<string | null> {
  const stream = await getStream(streamId);
  return stream?.recordingUrl || null;
}

// ============================================================================
// ANALYTICS
// ============================================================================

export async function getStreamAnalytics(streamId: string): Promise<StreamAnalytics | null> {
  const db = getDB();
  
  const stream = await getStream(streamId);
  if (!stream) return null;
  
  // Get viewer stats
  const viewerStats = await getStreamViewerStats(streamId);
  
  // Get donations
  const donations = await db.prepare("SELECT SUM(amount) as total, COUNT(*) as count FROM stream_donations WHERE stream_id = ? AND status = 'completed'").bind(streamId).first<{ total: number; count: number }>();
  
  // Get chat stats
  const chatStats = await db.prepare("SELECT COUNT(*) as messages, COUNT(DISTINCT uid) as chatters FROM stream_chat WHERE stream_id = ? AND is_deleted = 0").bind(streamId).first<{ messages: number; chatters: number }>();
  
  // Get subscriptions
  const subStats = await db.prepare("SELECT COUNT(*) as new_subs FROM subscriptions WHERE stream_id = ? AND started_at >= ?").bind(streamId, stream.startedAt || stream.createdAt).first<{ new_subs: number }>();
  
  // Get followers (would need follows table)
  const followerStats = await db.prepare("SELECT COUNT(*) as new_followers FROM follows WHERE following_uid = ? AND created_at >= ?").bind(stream.ownerId, stream.startedAt || stream.createdAt).first<{ new_followers: number }>();
  
  // Country distribution
  const countryRows = await db.prepare(`
    SELECT p.country, COUNT(DISTINCT sv.uid) as viewers
    FROM stream_viewers sv
    JOIN profiles p ON sv.uid = p.uid
    WHERE sv.stream_id = ? AND p.country IS NOT NULL
    GROUP BY p.country ORDER BY viewers DESC LIMIT 10
  `).bind(streamId).all<{ country: string; viewers: number }>();
  
  // Quality distribution
  const qualityRows = await db.prepare(`
    SELECT quality, COUNT(*) as count FROM stream_viewers WHERE stream_id = ? GROUP BY quality
  `).bind(streamId).all<{ quality: string; count: number }>();
  
  const totalViewers = qualityRows.results?.reduce((sum, r) => sum + r.count, 0) || 1;
  const qualityDistribution = (qualityRows.results || []).map(r => ({
    quality: r.quality as StreamQuality,
    percentage: (r.count / totalViewers) * 100
  }));
  
  // Platform distribution
  const platformRows = await db.prepare(`
    SELECT platform, COUNT(*) as count FROM stream_viewers WHERE stream_id = ? GROUP BY platform
  `).bind(streamId).all<{ platform: string; count: number }>();
  
  const platformDistribution = (platformRows.results || []).map(r => ({
    platform: r.platform,
    percentage: (r.count / totalViewers) * 100
  }));
  
  // Viewer retention (simplified - would need time-series data)
  const viewerRetention = [];
  if (stream.startedAt && stream.endedAt) {
    const duration = Math.floor((new Date(stream.endedAt).getTime() - new Date(stream.startedAt).getTime()) / 1000);
    const intervals = Math.min(20, Math.max(5, Math.floor(duration / 60)));
    for (let i = 0; i <= intervals; i++) {
      const timestamp = Math.floor((duration / intervals) * i);
      viewerRetention.push({ timestamp, viewers: Math.floor(viewerStats.current * (1 - i / intervals * 0.5)) });
    }
  }
  
  return {
    streamId,
    totalViewers: viewerStats.uniqueViewers,
    peakConcurrent: viewerStats.peak,
    averageConcurrent: viewerStats.current,
    totalWatchTime: viewerStats.averageWatchTime * viewerStats.uniqueViewers,
    averageWatchTime: viewerStats.averageWatchTime,
    uniqueViewers: viewerStats.uniqueViewers,
    newFollowers: followerStats?.new_followers || 0,
    newSubscribers: subStats?.new_subs || 0,
    totalDonations: donations?.total || 0,
    donationCount: donations?.count || 0,
    chatMessages: chatStats?.messages || 0,
    uniqueChatters: chatStats?.chatters || 0,
    topCountries: countryRows.results || [],
    viewerRetention,
    qualityDistribution,
    platformDistribution
  };
}

// ============================================================================
// SCHEDULES
// ============================================================================

export async function createStreamSchedule(ownerId: string, data: {
  title: string;
  description: string;
  category: string;
  scheduledAt: string;
  durationMinutes: number;
  isRecurring?: boolean;
  recurrenceRule?: string;
  reminderEnabled?: boolean;
}): Promise<StreamSchedule> {
  const db = getDB();
  const now = nowIso();
  
  const id = `sched_${Date.now()}_${crypto.randomBytes(8).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO stream_schedules (id, owner_id, title, description, category, scheduled_at, duration_minutes, is_recurring, recurrence_rule, reminder_enabled, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, ownerId, data.title, data.description, data.category, data.scheduledAt, data.durationMinutes, data.isRecurring ? 1 : 0, data.recurrenceRule || null, data.reminderEnabled ? 1 : 0, now, now).run();
  
  return {
    id,
    ownerId,
    title: data.title,
    description: data.description,
    category: data.category,
    scheduledAt: data.scheduledAt,
    durationMinutes: data.durationMinutes,
    isRecurring: data.isRecurring || false,
    recurrenceRule: data.recurrenceRule,
    reminderEnabled: data.reminderEnabled || false,
    createdAt: now,
    updatedAt: now
  };
}

export async function getUpcomingSchedules(ownerId: string, limit: number = 10): Promise<StreamSchedule[]> {
  const db = getDB();
  const now = nowIso();
  
  const rows = await db.prepare(`
    SELECT * FROM stream_schedules WHERE owner_id = ? AND scheduled_at > ? ORDER BY scheduled_at ASC LIMIT ?
  `).bind(ownerId, now, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    ownerId: row.owner_id as string,
    title: row.title as string,
    description: row.description as string,
    category: row.category as string,
    scheduledAt: row.scheduled_at as string,
    durationMinutes: Number(row.duration_minutes),
    isRecurring: Boolean(row.is_recurring),
    recurrenceRule: row.recurrence_rule as string | undefined,
    reminderEnabled: Boolean(row.reminder_enabled),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  }));
}

// ============================================================================
// RAIDS
// ============================================================================

export async function startRaid(fromStreamId: string, toStreamId: string, raiderId: string): Promise<Raid | null> {
  const db = getDB();
  const now = nowIso();
  
  const fromStream = await getStream(fromStreamId);
  const toStream = await getStream(toStreamId);
  
  if (!fromStream || !toStream) return null;
  if (fromStream.ownerId !== raiderId) return null;
  if (fromStreamId === toStreamId) return null;
  if (toStream.status !== "live") return null;
  
  const viewers = await getCurrentViewers(fromStreamId);
  const raiderCount = viewers.length;
  
  const id = `raid_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO stream_raids (id, from_stream_id, to_stream_id, raider_count, initiated_at, status)
    VALUES (?, ?, ?, ?, ?, 'active')
  `).bind(id, fromStreamId, toStreamId, raiderCount, now).run();
  
  // Notify target stream
  await sendStreamChatMessage(toStreamId, "system", "System", `${fromStream.title} is raiding with ${raiderCount} viewers!`, "raid", { fromStreamId, raiderCount });
  
  return {
    id,
    fromStreamId,
    toStreamId,
    raiderCount,
    initiatedAt: now,
    status: "active"
  };
}

export async function completeRaid(raidId: string): Promise<Raid | null> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare("UPDATE stream_raids SET status = 'completed', completed_at = ? WHERE id = ?").bind(now, raidId).run();
  
  const row = await db.prepare("SELECT * FROM stream_raids WHERE id = ?").bind(raidId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: row.id as string,
    fromStreamId: row.from_stream_id as string,
    toStreamId: row.to_stream_id as string,
    raiderCount: Number(row.raider_count),
    initiatedAt: row.initiated_at as string,
    completedAt: row.completed_at as string,
    status: row.status as Raid["status"]
  };
}

// ============================================================================
// NOTIFICATIONS
// ============================================================================

async function notifyFollowersLive(streamId: string, ownerId: string, title: string): Promise<void> {
  const db = getDB();
  
  const followers = await db.prepare("SELECT follower_uid FROM follows WHERE following_uid = ?").bind(ownerId).all<{ follower_uid: string }>();
  
  for (const follower of followers.results || []) {
    // Create notification (integrate with notification system)
    console.log(`[LiveStream] Notify ${follower.follower_uid}: ${ownerId} is now live: ${title}`);
  }
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerLiveStreamingRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Stream CRUD
  app.post("/api/streams", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const stream = await createStream(auth.uid, body);
    return json({ stream }, 201);
  });
  
  app.get("/api/streams", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const status = c.req.query("status") as StreamStatus | undefined;
    const type = c.req.query("type") as StreamType | undefined;
    const category = c.req.query("category");
    const search = c.req.query("search");
    const isLive = c.req.query("isLive") === "true";
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
    const sortBy = c.req.query("sortBy") as "viewers" | "recent" | "scheduled" | "popular" | undefined;
    
    const result = await listStreams({ status, type, category, search, isLive, limit, offset, sortBy });
    return json(result);
  });
  
  app.get("/api/streams/me", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const streams = await getUserStreams(auth.uid);
    return json({ streams });
  });
  
  // Upcoming schedules. Must precede `/api/streams/:id`: Hono matches the
  // first pattern that fits, so the generic id route would swallow it.
  app.get("/api/streams/schedules", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "10")));
    const schedules = await getUpcomingSchedules(auth.uid, limit);
    return json({ schedules });
  });
  
  app.get("/api/streams/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stream = await getStream(c.req.param("id"));
    if (!stream) return err("Stream not found", 404);
    
    return json({ stream });
  });
  
  app.patch("/api/streams/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const stream = await updateStream(c.req.param("id"), auth.uid, body);
    if (!stream) return err("Not found or insufficient permissions", 403);
    return json({ stream });
  });
  
  app.post("/api/streams/:id/start", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stream = await startStream(c.req.param("id"), auth.uid);
    if (!stream) return err("Cannot start stream", 400);
    return json({ stream });
  });
  
  app.post("/api/streams/:id/end", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stream = await endStream(c.req.param("id"), auth.uid);
    if (!stream) return err("Cannot end stream", 400);
    return json({ stream });
  });
  
  app.post("/api/streams/:id/cancel", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const success = await cancelStream(c.req.param("id"), auth.uid);
    if (!success) return err("Cannot cancel stream", 400);
    return json({ ok: true });
  });
  
  app.delete("/api/streams/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const success = await deleteStream(c.req.param("id"), auth.uid);
    if (!success) return err("Cannot delete stream", 400);
    return json({ ok: true });
  });
  
  // Co-hosts
  app.post("/api/streams/:id/cohosts", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const stream = await addCoHost(c.req.param("id"), auth.uid, body.coHostId);
    if (!stream) return err("Cannot add co-host", 400);
    return json({ stream });
  });
  
  app.delete("/api/streams/:id/cohosts/:coHostId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stream = await removeCoHost(c.req.param("id"), auth.uid, c.req.param("coHostId"));
    if (!stream) return err("Cannot remove co-host", 400);
    return json({ stream });
  });
  
  // Viewer tracking
  app.post("/api/streams/:id/viewers/join", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    await viewerJoin(c.req.param("id"), { ...body, uid: auth.uid });
    return json({ ok: true });
  });
  
  app.post("/api/streams/:id/viewers/leave", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    await viewerLeave(c.req.param("id"), auth.uid, body.watchTime || 0);
    return json({ ok: true });
  });
  
  app.get("/api/streams/:id/viewers", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const viewers = await getCurrentViewers(c.req.param("id"));
    return json({ viewers });
  });
  
  app.get("/api/streams/:id/viewers/stats", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stats = await getStreamViewerStats(c.req.param("id"));
    return json({ stats });
  });
  
  // Chat
  app.post("/api/streams/:id/chat", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const profile = await getDB().prepare("SELECT full_name, photo_url FROM profiles WHERE uid = ?").bind(auth.uid).first<{ full_name: string; photo_url: string }>();
    
    const message = await sendStreamChatMessage(c.req.param("id"), auth.uid, profile?.full_name || "Anonymous", body.content, body.type, body.metadata);
    if (!message) return err("Cannot send message", 400);
    return json({ message }, 201);
  });
  
  app.get("/api/streams/:id/chat", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(500, Math.max(1, parseInt(c.req.query("limit") || "100")));
    const before = c.req.query("before");
    const messages = await getStreamChatMessages(c.req.param("id"), limit, before);
    return json({ messages });
  });
  
  app.delete("/api/streams/:id/chat/:messageId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const success = await deleteStreamChatMessage(c.req.param("id"), c.req.param("messageId"), auth.uid);
    if (!success) return err("Cannot delete message", 400);
    return json({ ok: true });
  });
  
  app.post("/api/streams/:id/moderate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const success = await moderateStreamChat(c.req.param("id"), auth.uid, body.action, body.targetUid, body.durationSeconds, body.reason);
    if (!success) return err("Cannot moderate", 400);
    return json({ ok: true });
  });
  
  // Donations
  app.post("/api/streams/:id/donations", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const donation = await createDonation(c.req.param("id"), auth.uid, body);
    if (!donation) return err("Cannot create donation", 400);
    return json({ donation }, 201);
  });
  
  app.get("/api/streams/:id/donations", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
    const donations = await getStreamDonations(c.req.param("id"), limit);
    return json({ donations });
  });
  
  // Subscriptions
  app.post("/api/streams/:id/subscribe", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const sub = await createSubscription(c.req.param("id"), auth.uid, body.tier, body.paymentMethodId);
    if (!sub) return err("Cannot subscribe", 400);
    return json({ subscription: sub }, 201);
  });
  
  // Clips
  app.post("/api/streams/:id/clips", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const clip = await createStreamClip(c.req.param("id"), auth.uid, body);
    if (!clip) return err("Cannot create clip", 400);
    return json({ clip }, 201);
  });
  
  app.get("/api/streams/:id/clips", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const clips = await getStreamClips(c.req.param("id"), limit);
    return json({ clips });
  });
  
  // Recording
  app.get("/api/streams/:id/recording", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const url = await getRecording(c.req.param("id"));
    return json({ recordingUrl: url });
  });
  
  // Analytics
  app.get("/api/streams/:id/analytics", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const stream = await getStream(c.req.param("id"));
    if (!stream || stream.ownerId !== auth.uid) return err("Not found or insufficient permissions", 403);
    
    const analytics = await getStreamAnalytics(c.req.param("id"));
    return json({ analytics });
  });
  
  // Schedules
  app.post("/api/streams/schedules", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const schedule = await createStreamSchedule(auth.uid, body);
    return json({ schedule }, 201);
  });
  
  // Raids
  app.post("/api/streams/:id/raid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const raid = await startRaid(c.req.param("id"), body.targetStreamId, auth.uid);
    if (!raid) return err("Cannot start raid", 400);
    return json({ raid }, 201);
  });
  
  app.post("/api/raids/:id/complete", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const raid = await completeRaid(c.req.param("id"));
    if (!raid) return err("Cannot complete raid", 400);
    return json({ raid });
  });
}

