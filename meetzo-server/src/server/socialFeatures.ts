/**
 * Enhanced Social Features - Stories, Reels, Social Graph, Feed
 * 
 * Features:
 * - Ephemeral Stories (24h) with views, replies, reactions
 * - Short-form Video Reels with discovery algorithm
 * - Social Graph: follows, connections, mutual friends
 * - Personalized Feed with ML ranking
 * - Social Interactions: likes, comments, shares, reactions
 * - Close Friends / Inner Circle sharing
 * - Story Highlights and Archives
 * - Reel Remix and Duet features
 * - Social Recommendations (people you may know)
 * - Activity Feed and Social Notifications
 * - Content Moderation and Safety
 * - Analytics for creators
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const fail = (c: Ctx, error: string, status = 400) => json( { error }, status);
const rate = async (uid: string, key: string, limit = 60, windowMs = 60_000) =>
  (await checkRateLimit(getDB(), `social:${key}:${uid}`, limit, windowMs, true)).allowed;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;

// ============================================================================
// TYPES & INTERFACES
// ============================================================================

export interface Story {
  id: string;
  authorUid: string;
  type: "photo" | "video" | "text" | "music" | "poll" | "question" | "link";
  mediaUrl?: string;
  thumbnailUrl?: string;
  textContent?: string;
  backgroundColor?: string;
  fontStyle?: string;
  musicTrack?: { title: string; artist: string; url: string; startTime: number };
  pollOptions?: string[];
  questionPrompt?: string;
  linkUrl?: string;
  linkPreview?: { title: string; description: string; image: string };
  visibility: "public" | "followers" | "close_friends" | "custom";
  customViewers?: string[];
  closeFriendsOnly: boolean;
  mentions: string[];
  location?: { name: string; lat: number; lng: number };
  hashtags: string[];
  stickers: StorySticker[];
  repliesEnabled: boolean;
  reactionsEnabled: boolean;
  expiresAt: string;
  archived: boolean;
  highlightIds: string[];
  stats: StoryStats;
  moderationStatus: "pending" | "approved" | "rejected";
  createdAt: string;
  updatedAt: string;
}

export interface StorySticker {
  id: string;
  type: "mention" | "hashtag" | "location" | "music" | "poll" | "question" | "countdown" | "emoji" | "gif";
  position: { x: number; y: number; scale: number; rotation: number };
  data: Record<string, unknown>;
}

export interface StoryStats {
  views: number;
  uniqueViewers: number;
  replies: number;
  reactions: Record<string, number>; // emoji -> count
  shares: number;
  exits: number;
  completionRate: number;
}

export interface StoryView {
  id: string;
  storyId: string;
  viewerUid: string;
  viewedAt: string;
  viewDuration: number; // milliseconds
  reacted?: string;
  replied?: string;
}

export interface StoryReply {
  id: string;
  storyId: string;
  authorUid: string;
  content: string;
  type: "text" | "photo" | "voice" | "reaction";
  mediaUrl?: string;
  parentId?: string; // for threaded replies
  createdAt: string;
  readAt?: string;
}

export interface Reel {
  id: string;
  authorUid: string;
  videoUrl: string;
  thumbnailUrl: string;
  caption: string;
  hashtags: string[];
  mentions: string[];
  musicTrack?: { id: string; title: string; artist: string; startTime: number; duration: number };
  effects: string[];
  filters: string[];
  duration: number; // seconds
  aspectRatio: "9:16" | "16:9" | "1:1" | "4:5";
  visibility: "public" | "followers" | "close_friends";
  allowRemix: boolean;
  allowDuet: boolean;
  allowDownload: boolean;
  location?: { name: string; lat: number; lng: number };
  stats: ReelStats;
  moderationStatus: "pending" | "approved" | "rejected" | "flagged";
  remixParentId?: string;
  duetParentId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReelStats {
  views: number;
  likes: number;
  comments: number;
  shares: number;
  saves: number;
  remixes: number;
  duets: number;
  avgWatchTime: number;
  completionRate: number;
  viralityScore: number;
}

export interface ReelView {
  id: string;
  reelId: string;
  viewerUid: string;
  watchedAt: string;
  watchDuration: number;
  completed: boolean;
  liked: boolean;
}

export interface SocialConnection {
  id: string;
  followerUid: string;
  followingUid: string;
  status: "pending" | "accepted" | "blocked" | "muted";
  isCloseFriend: boolean;
  notificationsEnabled: boolean;
  createdAt: string;
  acceptedAt?: string;
}

export interface FeedItem {
  id: string;
  uid: string; // recipient
  sourceUid: string; // actor
  type: "story" | "reel" | "post" | "match" | "achievement" | "event" | "creator_content" | "shared_content";
  entityId: string;
  entityType: string;
  action: string; // created, liked, commented, shared, followed, matched
  metadata: Record<string, unknown>;
  score: number; // ranking score
  insertedAt: string;
  expiresAt?: string;
}

export interface SocialRecommendation {
  uid: string;
  recommendedUid: string;
  type: "mutual_friends" | "shared_interests" | "same_location" | "similar_activity" | "creator" | "contact_sync" | "engagement";
  score: number;
  reasons: string[];
  mutualConnections: number;
  createdAt: string;
  dismissedAt?: string;
}

export interface ActivityFeedItem {
  id: string;
  actorUid: string;
  action: string;
  targetType: "user" | "story" | "reel" | "post" | "match" | "event" | "creator";
  targetId: string;
  targetUid?: string;
  metadata: Record<string, unknown>;
  visibility: "public" | "followers" | "private";
  createdAt: string;
}

// ============================================================================
// STORIES
// ============================================================================

async function createStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  if (!(await rate(auth.uid, "create_story", 20, 3600_000))) {
    return fail(c, "Story creation limit reached. Try again later.", 429);
  }
  
  const body = await c.req.json().catch(() => ({})) as Partial<Story>;
  const id = crypto.randomUUID();
  const now = Date.now();
  const expiresAt = new Date(now + 24 * 60 * 60 * 1000).toISOString();
  const stamp = nowIso();
  const db = getDB();
  
  const story: Story = {
    id,
    authorUid: auth.uid,
    type: body.type || "photo",
    mediaUrl: body.mediaUrl,
    thumbnailUrl: body.thumbnailUrl,
    textContent: body.textContent,
    backgroundColor: body.backgroundColor,
    fontStyle: body.fontStyle,
    musicTrack: body.musicTrack,
    pollOptions: body.pollOptions,
    questionPrompt: body.questionPrompt,
    linkUrl: body.linkUrl,
    linkPreview: body.linkPreview,
    visibility: body.visibility || "followers",
    customViewers: body.customViewers,
    closeFriendsOnly: body.closeFriendsOnly || false,
    mentions: body.mentions || [],
    location: body.location,
    hashtags: body.hashtags || [],
    stickers: body.stickers || [],
    repliesEnabled: body.repliesEnabled !== false,
    reactionsEnabled: body.reactionsEnabled !== false,
    expiresAt,
    archived: false,
    highlightIds: [],
    stats: { views: 0, uniqueViewers: 0, replies: 0, reactions: {}, shares: 0, exits: 0, completionRate: 0 },
    moderationStatus: "pending",
    createdAt: stamp,
    updatedAt: stamp
  };
  
  await db.prepare(`
    INSERT INTO stories (id, uid, author_uid, type, media_type, media_url, thumbnail_url, text_content, background_color, font_style, music_track, poll_options, question_prompt, link_url, link_preview, visibility, custom_viewers, close_friends_only, mentions, location, hashtags, stickers, replies_enabled, reactions_enabled, expires_at, archived, highlight_ids, stats, moderation_status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, auth.uid, auth.uid, story.type, story.type === "video" ? "video" : "image", story.mediaUrl || "", story.thumbnailUrl, story.textContent,
    story.backgroundColor, story.fontStyle, JSON.stringify(story.musicTrack),
    JSON.stringify(story.pollOptions), story.questionPrompt, story.linkUrl,
    JSON.stringify(story.linkPreview), story.visibility, JSON.stringify(story.customViewers),
    story.closeFriendsOnly ? 1 : 0, JSON.stringify(story.mentions),
    JSON.stringify(story.location), JSON.stringify(story.hashtags),
    JSON.stringify(story.stickers), story.repliesEnabled ? 1 : 0,
    story.reactionsEnabled ? 1 : 0, expiresAt, 0, "[]",
    JSON.stringify(story.stats), story.moderationStatus, stamp, stamp
  ).run();
  
  // Notify close friends
  if (story.closeFriendsOnly) {
    await notifyCloseFriends(auth.uid, id, "story");
  }
  
  // Add to feed for followers
  await addToFollowersFeed(auth.uid, id, "story", "created");
  
  // Process mentions
  await processMentions(auth.uid, story.mentions, "story", id);
  
  return json( { story }, 201);
}

async function getStories(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.query("uid");
  const db = getDB();
  const now = nowIso();
  
  if (targetUid) {
    // Get specific user's stories
    if (!(await canViewStories(auth.uid, targetUid))) {
      return fail(c, "Cannot view stories", 403);
    }
    
    const rows = await db.prepare(`
      SELECT * FROM stories 
      WHERE author_uid = ? AND expires_at > ? AND moderation_status = 'approved'
      ORDER BY created_at DESC
    `).bind(targetUid, now).all<Record<string, unknown>>();
    
    return json( { stories: (rows.results || []).map(mapStoryRow) });
  } else {
    // Get story tray for current user (followed users with active stories)
    const rows = await db.prepare(`
      SELECT DISTINCT s.* FROM stories s
      JOIN social_connections sc ON sc.following_uid = s.author_uid
      WHERE sc.follower_uid = ? AND sc.status = 'accepted'
        AND s.expires_at > ? AND s.moderation_status = 'approved'
        AND (s.visibility = 'public' OR s.visibility = 'followers' 
             OR (s.close_friends_only = 1 AND sc.is_close_friend = 1))
      ORDER BY s.created_at DESC
    `).bind(auth.uid, now).all<Record<string, unknown>>();
    
    // Group by author
    const byAuthor = new Map<string, any[]>();
    for (const row of rows.results || []) {
      const story = mapStoryRow(row);
      if (!byAuthor.has(story.authorUid)) byAuthor.set(story.authorUid, []);
      byAuthor.get(story.authorUid)!.push(story);
    }
    
    // Batch-check viewed stories so unreadCount reflects persisted views
    const allStoryIds = (rows.results || []).map((r) => String(r.id));
    const viewedStoryIds = new Set<string>();
    if (allStoryIds.length > 0) {
      const viewedRows = await db.prepare(
        `SELECT story_id FROM story_views WHERE viewer_uid = ? AND story_id IN (${allStoryIds.map(() => "?").join(",")})`
      ).bind(auth.uid, ...allStoryIds).all<{ story_id: string }>().catch(() => ({ results: [] as { story_id: string }[] }));
      for (const v of viewedRows.results || []) viewedStoryIds.add(String(v.story_id));
    }

    const trays: { authorUid: string; stories: any[]; unreadCount: number; isOwn?: boolean }[] = Array.from(byAuthor.entries()).map(([authorUid, stories]) => ({
      authorUid,
      stories: stories.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
      unreadCount: stories.filter(s => !viewedStoryIds.has(String(s.id))).length
    }));
    
    // Add own stories
    const ownStories = await db.prepare(`
      SELECT * FROM stories WHERE author_uid = ? AND expires_at > ? ORDER BY created_at DESC
    `).bind(auth.uid, now).all<Record<string, unknown>>();
    
    if (ownStories.results?.length) {
      trays.unshift({
        authorUid: auth.uid,
        stories: ownStories.results.map(mapStoryRow),
        unreadCount: 0,
        isOwn: true
      });
    }
    
    return json( { trays });
  }
}

async function viewStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const storyId = c.req.param("id");
  if (!storyId) return fail(c, "Story ID required", 400);
  
  const body = await c.req.json().catch(() => ({})) as { viewDuration?: number; reacted?: string; replied?: string };
  
  const db = getDB();
  const story = await db.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first<Record<string, unknown>>();
  if (!story) return fail(c, "Story not found", 404);
  
  // Check access
  if (!(await canViewStory(auth.uid, story))) return fail(c, "Cannot view this story", 403);
  
  const viewId = crypto.randomUUID();
  const stamp = nowIso();
  
  // Record view
  await db.prepare(`
    INSERT INTO story_views (id, story_id, viewer_uid, viewed_at, view_duration, reacted, replied)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(viewId, storyId, auth.uid, stamp, body.viewDuration || 0, body.reacted || null, body.replied || null).run();
  
  // Update stats
  await updateStoryStats(storyId, "view", body.reacted ? 1 : 0);
  
  // Notify author if not self
  if (story.author_uid !== auth.uid) {
    await createNotification(story.author_uid as string, "story_view", "Story Viewed", `${auth.uid} viewed your story`, `/stories/${storyId}`, auth.uid, "story", storyId);
  }
  
  return json( { ok: true });
}

async function replyToStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const storyId = c.req.param("id");
  if (!storyId) return fail(c, "Story ID required", 400);
  
  const body = await c.req.json().catch(() => ({})) as { content: string; type?: "text" | "photo" | "voice" | "reaction"; mediaUrl?: string };
  const { content, type = "text", mediaUrl } = body;
  
  if (!content || content.length > 1000) return fail(c, "Reply content required (max 1000 chars)", 400);
  
  const db = getDB();
  const story = await db.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first<Record<string, unknown>>();
  if (!story) return fail(c, "Story not found", 404);
  
  if (!story.replies_enabled) return fail(c, "Replies disabled for this story", 403);
  if (!(await canViewStory(auth.uid, story))) return fail(c, "Cannot reply to this story", 403);
  
  const replyId = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO story_replies (id, story_id, author_uid, content, type, media_url, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(replyId, storyId, auth.uid, content, type, mediaUrl, stamp).run();
  
  // Update stats
  await updateStoryStats(storyId, "reply");
  
  // Notify author
  if (story.author_uid !== auth.uid) {
    await createNotification(story.author_uid as string, "story_reply", "New Story Reply", `${auth.uid} replied to your story`, `/stories/${storyId}`, auth.uid, "story_reply", replyId);
  }
  
  return json( { reply: { id: replyId, content, type, mediaUrl, createdAt: stamp } }, 201);
}

async function reactToStory(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const storyId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { emoji: string };
  if (!body.emoji) return fail(c, "Emoji required", 400);
  
  const db = getDB();
  const story = await db.prepare("SELECT * FROM stories WHERE id = ?").bind(storyId).first<Record<string, unknown>>();
  if (!story) return fail(c, "Story not found", 404);
  
  if (!story.reactions_enabled) return fail(c, "Reactions disabled", 403);
  if (!(await canViewStory(auth.uid, story))) return fail(c, "Cannot react to this story", 403);
  
  await updateStoryStats(storyId, "reaction", 0, body.emoji);
  
  // Notify author
  if (story.author_uid !== auth.uid) {
    await createNotification(story.author_uid as string, "story_reaction", "Story Reaction", `${auth.uid} reacted ${body.emoji} to your story`, `/stories/${storyId}`, auth.uid, "story", storyId);
  }
  
  return json( { ok: true });
}

async function getStoryViewers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const storyId = c.req.param("id");
  if (!storyId) return fail(c, "Story ID required", 400);
  
  const db = getDB();
  const story = await db.prepare("SELECT * FROM stories WHERE id = ? AND author_uid = ?").bind(storyId, auth.uid).first<Record<string, unknown>>();
  if (!story) return fail(c, "Story not found or not yours", 404);
  
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const rows = await db.prepare(`
    SELECT sv.*, p.full_name, p.avatar_url, p.verified FROM story_views sv
    JOIN profiles p ON p.uid = sv.viewer_uid
    WHERE sv.story_id = ? ORDER BY sv.viewed_at DESC LIMIT ? OFFSET ?
  `).bind(storyId, limit, offset).all<Record<string, unknown>>();
  
  return json( { viewers: rows.results || [] });
}

// ============================================================================
// REELS
// ============================================================================

async function createReel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  if (!(await rate(auth.uid, "create_reel", 10, 3600_000))) {
    return fail(c, "Reel creation limit reached.", 429);
  }
  
  const body = await c.req.json().catch(() => ({})) as Partial<Reel>;
  if (!body.videoUrl) return fail(c, "Video URL required", 400);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  const db = getDB();
  
  const reel: Reel = {
    id,
    authorUid: auth.uid,
    videoUrl: body.videoUrl,
    thumbnailUrl: body.thumbnailUrl || "",
    caption: body.caption || "",
    hashtags: body.hashtags || [],
    mentions: body.mentions || [],
    musicTrack: body.musicTrack,
    effects: body.effects || [],
    filters: body.filters || [],
    duration: body.duration || 15,
    aspectRatio: body.aspectRatio || "9:16",
    visibility: body.visibility || "public",
    allowRemix: body.allowRemix !== false,
    allowDuet: body.allowDuet !== false,
    allowDownload: body.allowDownload !== false,
    location: body.location,
    stats: { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, remixes: 0, duets: 0, avgWatchTime: 0, completionRate: 0, viralityScore: 0 },
    moderationStatus: "pending",
    remixParentId: body.remixParentId,
    duetParentId: body.duetParentId,
    createdAt: stamp,
    updatedAt: stamp
  };
  
  await db.prepare(`
    INSERT INTO reels (id, author_uid, video_url, thumbnail_url, caption, hashtags, mentions, music_track, effects, filters, duration, aspect_ratio, visibility, allow_remix, allow_duet, allow_download, location, stats, moderation_status, remix_parent_id, duet_parent_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, auth.uid, reel.videoUrl, reel.thumbnailUrl, reel.caption, JSON.stringify(reel.hashtags),
    JSON.stringify(reel.mentions), JSON.stringify(reel.musicTrack), JSON.stringify(reel.effects),
    JSON.stringify(reel.filters), reel.duration, reel.aspectRatio, reel.visibility,
    reel.allowRemix ? 1 : 0, reel.allowDuet ? 1 : 0, reel.allowDownload ? 1 : 0,
    JSON.stringify(reel.location), JSON.stringify(reel.stats), reel.moderationStatus,
    reel.remixParentId, reel.duetParentId, stamp, stamp
  ).run();
  
  // Notify followers
  await addToFollowersFeed(auth.uid, id, "reel", "created");
  
  // Process mentions
  await processMentions(auth.uid, reel.mentions, "reel", id);
  
  // Update parent stats if remix/duet
  if (reel.remixParentId) await updateReelStats(reel.remixParentId, "remix");
  if (reel.duetParentId) await updateReelStats(reel.duetParentId, "duet");
  
  return json( { reel }, 201);
}

async function getReelsFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const limit = Math.min(30, Math.max(1, parseInt(c.req.query("limit") || "20")));
  const cursor = c.req.query("cursor");
  const db = getDB();
  
  // Personalized feed algorithm (simplified)
  // In production, use ML ranking service
  let sql = `
    SELECT r.*, p.full_name as author_name, p.avatar_url as author_avatar, p.verified as author_verified
    FROM reels r
    JOIN profiles p ON p.uid = r.author_uid
    WHERE r.moderation_status = 'approved'
      AND r.visibility = 'public'
      AND r.author_uid != ?
      AND NOT EXISTS (SELECT 1 FROM blocks WHERE blocker_uid = ? AND blocked_uid = r.author_uid)
  `;
  const params: unknown[] = [auth.uid, auth.uid];
  
  if (cursor) {
    sql += " AND r.created_at < ?";
    params.push(cursor);
  }
  
  sql += " ORDER BY r.created_at DESC LIMIT ?";
  params.push(limit + 1);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const reels = (rows.results || []).slice(0, limit).map(mapReelRow);
  
  const nextCursor = rows.results && rows.results.length > limit 
    ? (rows.results[limit - 1] as Record<string, unknown>).created_at as string
    : null;
  
  return json( { reels, nextCursor });
}

async function getReelDetail(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const reelId = c.req.param("id");
  if (!reelId) return fail(c, "Reel ID required", 400);
  
  const db = getDB();
  const row = await db.prepare(`
    SELECT r.*, p.full_name as author_name, p.avatar_url as author_avatar, p.verified as author_verified
    FROM reels r JOIN profiles p ON p.uid = r.author_uid WHERE r.id = ?
  `).bind(reelId).first<Record<string, unknown>>();
  
  if (!row) return fail(c, "Reel not found", 404);
  if (row.moderation_status !== "approved" && row.author_uid !== auth.uid) return fail(c, "Reel not available", 404);
  
  const reel = mapReelRow(row);
  
  // Record view
  await recordReelView(auth.uid, reelId);
  
  // Get comments
  const comments = await getReelComments(reelId, 0, 20);
  
  return json( { reel, comments });
}

async function likeReel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const reelId = c.req.param("id");
  if (!reelId) return fail(c, "Reel ID required", 400);
  
  const db = getDB();
  const reel = await db.prepare("SELECT author_uid FROM reels WHERE id = ? AND moderation_status = 'approved'").bind(reelId).first<{ author_uid: string }>();
  if (!reel) return fail(c, "Reel not found", 404);
  
  // Toggle like
  const existing = await db.prepare("SELECT id FROM reel_likes WHERE reel_id = ? AND uid = ?").bind(reelId, auth.uid).first();
  const stamp = nowIso();
  
  if (existing) {
    await db.prepare("DELETE FROM reel_likes WHERE id = ?").bind(existing.id).run();
    await updateReelStats(reelId, "unlike");
    return json( { liked: false });
  } else {
    await db.prepare("INSERT INTO reel_likes (id, reel_id, uid, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), reelId, auth.uid, stamp).run();
    await updateReelStats(reelId, "like");
    
    if (reel.author_uid !== auth.uid) {
      await createNotification(reel.author_uid, "reel_like", "Reel Liked", `${auth.uid} liked your reel`, `/reels/${reelId}`, auth.uid, "reel", reelId);
    }
    return json( { liked: true });
  }
}

async function commentOnReel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const reelId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { content: string; parentId?: string };
  if (!body.content || body.content.length > 2000) return fail(c, "Comment required (max 2000 chars)", 400);
  
  const db = getDB();
  const reel = await db.prepare("SELECT author_uid FROM reels WHERE id = ? AND moderation_status = 'approved'").bind(reelId).first<{ author_uid: string }>();
  if (!reel) return fail(c, "Reel not found", 404);
  
  const commentId = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO reel_comments (id, reel_id, author_uid, content, parent_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).bind(commentId, reelId, auth.uid, body.content, body.parentId || null, stamp).run();
  
  await updateReelStats(reelId, "comment");
  
  if (reel.author_uid !== auth.uid) {
    await createNotification(reel.author_uid, "reel_comment", "New Comment", `${auth.uid} commented on your reel`, `/reels/${reelId}`, auth.uid, "reel_comment", commentId);
  }
  
  return json( { comment: { id: commentId, content: body.content, createdAt: stamp } }, 201);
}

async function shareReel(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const reelId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { toUids?: string[]; toChatId?: string; message?: string };
  
  const db = getDB();
  const reel = await db.prepare("SELECT author_uid FROM reels WHERE id = ? AND moderation_status = 'approved'").bind(reelId).first<{ author_uid: string }>();
  if (!reel) return fail(c, "Reel not found", 404);
  
  await updateReelStats(reelId, "share");
  
  // Send to chats
  if (body.toChatId) {
    await sendToChat(auth.uid, body.toChatId, "reel", reelId, body.message);
  }
  
  // Send to users
  if (body.toUids?.length) {
    for (const toUid of body.toUids) {
      await sendDirectShare(auth.uid, toUid, "reel", reelId, body.message);
    }
  }
  
  return json( { ok: true });
}

// ============================================================================
// SOCIAL GRAPH
// ============================================================================

async function followUser(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.param("uid");
  if (!targetUid || targetUid === auth.uid) return fail(c, "Invalid user", 400);
  
  const db = getDB();
  const target = await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(targetUid).first();
  if (!target) return fail(c, "User not found", 404);
  
  if (!(await rate(auth.uid, "follow", 50, 3600_000))) {
    return fail(c, "Follow limit reached", 429);
  }
  
  const existing = await db.prepare("SELECT * FROM social_connections WHERE follower_uid = ? AND following_uid = ?").bind(auth.uid, targetUid).first<Record<string, unknown>>();
  const stamp = nowIso();
  
  if (existing) {
    if (existing.status === "accepted") return fail(c, "Already following", 409);
    if (existing.status === "pending") return fail(c, "Follow request already sent", 409);
    if (existing.status === "blocked") return fail(c, "Cannot follow this user", 403);
    
    // Reactivate
    await db.prepare("UPDATE social_connections SET status = 'pending', updated_at = ? WHERE id = ?").bind(stamp, existing.id).run();
  } else {
    const isPrivate = await db.prepare("SELECT is_private FROM profiles WHERE uid = ?").bind(targetUid).first<{ is_private: number }>();
    const status = isPrivate?.is_private ? "pending" : "accepted";
    const id = crypto.randomUUID();
    
    await db.prepare(`
      INSERT INTO social_connections (id, follower_uid, following_uid, status, is_close_friend, notifications_enabled, created_at, accepted_at)
      VALUES (?, ?, ?, ?, 0, 1, ?, ?)
    `).bind(id, auth.uid, targetUid, status, stamp, status === "accepted" ? stamp : null).run();
    
    if (status === "accepted") {
      await addToFollowersFeed(auth.uid, id, "follow", "created");
      await createNotification(targetUid, "new_follower", "New Follower", `${auth.uid} started following you`, `/profile/${auth.uid}`, auth.uid, "follow", id);
    }
  }
  
  return json( { status: existing ? "reactivated" : "followed" });
}

async function unfollowUser(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.param("uid");
  if (!targetUid) return fail(c, "User ID required", 400);
  
  const db = getDB();
  await db.prepare("UPDATE social_connections SET status = 'blocked', updated_at = ? WHERE follower_uid = ? AND following_uid = ? AND status = 'accepted'").bind(nowIso(), auth.uid, targetUid).run();
  
  return json( { ok: true });
}

async function acceptFollowRequest(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const followerUid = c.req.param("uid");
  if (!followerUid) return fail(c, "Follower ID required", 400);
  
  const db = getDB();
  const conn = await db.prepare("SELECT * FROM social_connections WHERE follower_uid = ? AND following_uid = ? AND status = 'pending'").bind(followerUid, auth.uid).first<Record<string, unknown>>();
  if (!conn) return fail(c, "No pending request", 404);
  
  const stamp = nowIso();
  await db.prepare("UPDATE social_connections SET status = 'accepted', accepted_at = ?, updated_at = ? WHERE id = ?").bind(stamp, stamp, conn.id).run();
  
  const connId = String(conn.id);
  await addToFollowersFeed(followerUid, connId, "follow", "accepted");
  await createNotification(followerUid, "follow_accepted", "Follow Request Accepted", `${auth.uid} accepted your follow request`, `/profile/${auth.uid}`, auth.uid, "follow", connId);
  
  return json( { ok: true });
}

async function getFollowers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.query("uid") || auth.uid;
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const db = getDB();
  const rows = await db.prepare(`
    SELECT sc.*, p.full_name, p.avatar_url, p.verified,
      (SELECT COUNT(*) FROM social_connections WHERE follower_uid = ? AND following_uid = sc.follower_uid AND status = 'accepted') as is_following_back
    FROM social_connections sc
    JOIN profiles p ON p.uid = sc.follower_uid
    WHERE sc.following_uid = ? AND sc.status = 'accepted'
    ORDER BY sc.accepted_at DESC LIMIT ? OFFSET ?
  `).bind(auth.uid, targetUid, limit, offset).all<Record<string, unknown>>();
  
  return json( { followers: rows.results || [] });
}

async function getFollowing(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.query("uid") || auth.uid;
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
  const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
  
  const db = getDB();
  const rows = await db.prepare(`
    SELECT sc.*, p.full_name, p.avatar_url, p.verified,
      (SELECT COUNT(*) FROM social_connections WHERE follower_uid = ? AND following_uid = sc.following_uid AND status = 'accepted') as is_followed_by_me
    FROM social_connections sc
    JOIN profiles p ON p.uid = sc.following_uid
    WHERE sc.follower_uid = ? AND sc.status = 'accepted'
    ORDER BY sc.accepted_at DESC LIMIT ? OFFSET ?
  `).bind(auth.uid, targetUid, limit, offset).all<Record<string, unknown>>();
  
  return json( { following: rows.results || [] });
}

async function getMutualFriends(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.query("uid");
  if (!targetUid || targetUid === auth.uid) return fail(c, "Target UID required", 400);
  
  const db = getDB();
  const rows = await db.prepare(`
    SELECT p.uid, p.full_name, p.avatar_url, p.verified
    FROM social_connections sc1
    JOIN social_connections sc2 ON sc1.following_uid = sc2.following_uid
    JOIN profiles p ON p.uid = sc1.following_uid
    WHERE sc1.follower_uid = ? AND sc1.status = 'accepted'
      AND sc2.follower_uid = ? AND sc2.status = 'accepted'
      AND sc1.following_uid != ? AND sc1.following_uid != ?
    LIMIT 20
  `).bind(auth.uid, targetUid, auth.uid, targetUid).all<Record<string, unknown>>();
  
  return json( { mutualFriends: rows.results || [] });
}

async function addCloseFriend(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.param("uid");
  if (!targetUid) return fail(c, "User ID required", 400);
  
  const db = getDB();
  const conn = await db.prepare("SELECT * FROM social_connections WHERE follower_uid = ? AND following_uid = ? AND status = 'accepted'").bind(auth.uid, targetUid).first<Record<string, unknown>>();
  if (!conn) return fail(c, "Not following this user", 400);
  
  await db.prepare("UPDATE social_connections SET is_close_friend = 1, updated_at = ? WHERE id = ?").bind(nowIso(), conn.id).run();
  
  return json( { ok: true });
}

async function removeCloseFriend(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.param("uid");
  if (!targetUid) return fail(c, "User ID required", 400);
  
  const db = getDB();
  await db.prepare("UPDATE social_connections SET is_close_friend = 0, updated_at = ? WHERE follower_uid = ? AND following_uid = ?").bind(nowIso(), auth.uid, targetUid).run();
  
  return json( { ok: true });
}

async function getCloseFriends(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const db = getDB();
  const rows = await db.prepare(`
    SELECT sc.*, p.full_name, p.avatar_url, p.verified FROM social_connections sc
    JOIN profiles p ON p.uid = sc.following_uid
    WHERE sc.follower_uid = ? AND sc.status = 'accepted' AND sc.is_close_friend = 1
    ORDER BY sc.updated_at DESC
  `).bind(auth.uid).all<Record<string, unknown>>();
  
  return json( { closeFriends: rows.results || [] });
}

// ============================================================================
// FEED
// ============================================================================

async function getPersonalizedFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "20")));
  const cursor = c.req.query("cursor");
  const db = getDB();
  
  let sql = `
    SELECT fi.*, 
      CASE fi.type 
        WHEN 'story' THEN (SELECT json_object('id', id, 'type', type, 'media_url', media_url, 'author_uid', author_uid) FROM stories WHERE id = fi.entity_id)
        WHEN 'reel' THEN (SELECT json_object('id', id, 'video_url', video_url, 'thumbnail_url', thumbnail_url, 'caption', caption, 'author_uid', author_uid) FROM reels WHERE id = fi.entity_id)
        ELSE NULL
      END as entity_data
    FROM feed_items fi
    WHERE fi.uid = ? AND (fi.expires_at IS NULL OR fi.expires_at > ?)
  `;
  const params: unknown[] = [auth.uid, nowIso()];
  
  if (cursor) {
    sql += " AND fi.inserted_at < ?";
    params.push(cursor);
  }
  
  sql += " ORDER BY fi.score DESC, fi.inserted_at DESC LIMIT ?";
  params.push(limit + 1);
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const items = (rows.results || []).slice(0, limit).map(mapFeedItemRow);
  
  const nextCursor = rows.results && rows.results.length > limit 
    ? (rows.results[limit - 1] as Record<string, unknown>).inserted_at as string
    : null;
  
  return json( { items, nextCursor });
}

async function refreshFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  // Trigger feed regeneration (async)
  void regenerateFeed(auth.uid).catch(console.error);
  
  return json( { ok: true, message: "Feed regeneration started" });
}

// ============================================================================
// RECOMMENDATIONS
// ============================================================================

async function getRecommendations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "20")));
  const db = getDB();
  
  // Get cached recommendations or generate new
  const rows = await db.prepare(`
    SELECT sr.*, p.full_name, p.avatar_url, p.verified, p.bio, p.city, p.interests
    FROM social_recommendations sr
    JOIN profiles p ON p.uid = sr.recommended_uid
    WHERE sr.uid = ? AND sr.dismissed_at IS NULL
    ORDER BY sr.score DESC, sr.created_at DESC LIMIT ?
  `).bind(auth.uid, limit).all<Record<string, unknown>>();
  
  if (!rows.results || rows.results.length < 5) {
    // Generate new recommendations
    await generateRecommendations(auth.uid);
    // Fetch again
    const newRows = await db.prepare(`
      SELECT sr.*, p.full_name, p.avatar_url, p.verified, p.bio, p.city, p.interests
      FROM social_recommendations sr
      JOIN profiles p ON p.uid = sr.recommended_uid
      WHERE sr.uid = ? AND sr.dismissed_at IS NULL
      ORDER BY sr.score DESC, sr.created_at DESC LIMIT ?
    `).bind(auth.uid, limit).all<Record<string, unknown>>();
    return json( { recommendations: (newRows.results || []).map(mapRecommendationRow) });
  }
  
  return json( { recommendations: (rows.results || []).map(mapRecommendationRow) });
}

async function dismissRecommendation(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const recId = c.req.param("id");
  if (!recId) return fail(c, "Recommendation ID required", 400);
  
  const db = getDB();
  await db.prepare("UPDATE social_recommendations SET dismissed_at = ? WHERE id = ? AND uid = ?").bind(nowIso(), recId, auth.uid).run();
  
  return json( { ok: true });
}

// ============================================================================
// HIGHLIGHTS & ARCHIVES
// ============================================================================

async function createHighlight(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const body = await c.req.json().catch(() => ({})) as { name: string; storyIds: string[]; coverStoryId?: string };
  if (!body.name || !body.storyIds?.length) return fail(c, "Name and story IDs required", 400);
  
  const db = getDB();
  // Verify ownership
  const stories = await db.prepare(`SELECT id FROM stories WHERE id IN (${body.storyIds.map(() => "?").join(",")}) AND author_uid = ?`).bind(...body.storyIds, auth.uid).all<{ id: string }>();
  if (stories.results?.length !== body.storyIds.length) return fail(c, "Some stories not found or not yours", 400);
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO story_highlights (id, author_uid, name, cover_story_id, story_ids, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, auth.uid, body.name, body.coverStoryId || body.storyIds[0], JSON.stringify(body.storyIds), stamp, stamp).run();
  
  // Update stories with highlight reference
  for (const storyId of body.storyIds) {
    await db.prepare("UPDATE stories SET highlight_ids = json_insert(COALESCE(highlight_ids, '[]'), '$[#]', ?), archived = 1, updated_at = ? WHERE id = ?").bind(id, stamp, storyId).run();
  }
  
  return json( { highlight: { id, name: body.name, storyIds: body.storyIds, coverStoryId: body.coverStoryId || body.storyIds[0], createdAt: stamp } }, 201);
}

async function getHighlights(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return fail(c, "Unauthorized", 401);
  
  const targetUid = c.req.query("uid") || auth.uid;
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT * FROM story_highlights WHERE author_uid = ? ORDER BY created_at DESC
  `).bind(targetUid).all<Record<string, unknown>>();
  
  return json( { highlights: (rows.results || []).map(r => ({
    id: r.id as string,
    name: r.name as string,
    coverStoryId: r.cover_story_id as string,
    storyIds: safeJson(r.story_ids, []),
    createdAt: r.created_at as string
  })) });
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

async function canViewStories(viewerUid: string, authorUid: string): Promise<boolean> {
  if (viewerUid === authorUid) return true;
  
  const db = getDB();
  const profile = await db.prepare("SELECT is_private FROM profiles WHERE uid = ?").bind(authorUid).first<{ is_private: number }>();
  if (!profile?.is_private) return true;
  
  const conn = await db.prepare("SELECT status FROM social_connections WHERE follower_uid = ? AND following_uid = ?").bind(viewerUid, authorUid).first<{ status: string }>();
  return conn?.status === "accepted";
}

async function canViewStory(viewerUid: string, story: Record<string, unknown>): Promise<boolean> {
  if (viewerUid === story.author_uid) return true;
  
  const db = getDB();
  const profile = await db.prepare("SELECT is_private FROM profiles WHERE uid = ?").bind(story.author_uid).first<{ is_private: number }>();
  
  if (story.visibility === "public") return true;
  if (story.close_friends_only) {
    const conn = await db.prepare("SELECT is_close_friend FROM social_connections WHERE follower_uid = ? AND following_uid = ? AND status = 'accepted'").bind(viewerUid, story.author_uid).first<{ is_close_friend: number }>();
    return Boolean(conn?.is_close_friend);
  }
  if (story.visibility === "followers") {
    const conn = await db.prepare("SELECT status FROM social_connections WHERE follower_uid = ? AND following_uid = ?").bind(viewerUid, story.author_uid).first<{ status: string }>();
    return conn?.status === "accepted";
  }
  if (story.visibility === "custom" && story.custom_viewers) {
    const viewers = safeJson(story.custom_viewers, []);
    return viewers.includes(viewerUid);
  }
  
  return !profile?.is_private;
}

async function updateStoryStats(storyId: string, type: "view" | "reply" | "reaction", reactionCount = 0, emoji?: string): Promise<void> {
  const db = getDB();
  const story = await db.prepare("SELECT stats FROM stories WHERE id = ?").bind(storyId).first<{ stats: string }>();
  if (!story) return;
  
  const stats = safeJson(story.stats, { views: 0, uniqueViewers: 0, replies: 0, reactions: {}, shares: 0, exits: 0, completionRate: 0 });
  
  if (type === "view") stats.views++;
  else if (type === "reply") stats.replies++;
  else if (type === "reaction" && emoji) {
    stats.reactions[emoji] = (stats.reactions[emoji] || 0) + 1;
  }
  
  await db.prepare("UPDATE stories SET stats = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(stats), nowIso(), storyId).run();
}

async function updateReelStats(reelId: string, type: "view" | "like" | "unlike" | "comment" | "share" | "save" | "remix" | "duet"): Promise<void> {
  const db = getDB();
  const reel = await db.prepare("SELECT stats FROM reels WHERE id = ?").bind(reelId).first<{ stats: string }>();
  if (!reel) return;
  
  const stats = safeJson(reel.stats, { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, remixes: 0, duets: 0, avgWatchTime: 0, completionRate: 0, viralityScore: 0 });
  
  if (type === "view") stats.views++;
  else if (type === "like") stats.likes++;
  else if (type === "unlike") stats.likes = Math.max(0, stats.likes - 1);
  else if (type === "comment") stats.comments++;
  else if (type === "share") stats.shares++;
  else if (type === "save") stats.saves++;
  else if (type === "remix") stats.remixes++;
  else if (type === "duet") stats.duets++;
  
  // Recalculate virality score
  stats.viralityScore = Math.round((stats.likes * 2 + stats.comments * 3 + stats.shares * 5 + stats.saves * 4 + stats.remixes * 10 + stats.duets * 10) / Math.max(1, stats.views) * 1000);
  
  await db.prepare("UPDATE reels SET stats = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(stats), nowIso(), reelId).run();
}

async function recordReelView(uid: string, reelId: string): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO reel_views (id, reel_id, viewer_uid, watched_at, watch_duration, completed, liked)
    VALUES (?, ?, ?, ?, 0, 0, 0)
    ON CONFLICT(reel_id, viewer_uid) DO UPDATE SET watched_at = excluded.watched_at
  `).bind(crypto.randomUUID(), reelId, uid, nowIso()).run();
  await updateReelStats(reelId, "view");
}

async function getReelComments(reelId: string, offset: number, limit: number): Promise<any[]> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT rc.*, p.full_name, p.avatar_url, p.verified FROM reel_comments rc
    JOIN profiles p ON p.uid = rc.author_uid
    WHERE rc.reel_id = ? AND rc.parent_id IS NULL
    ORDER BY rc.created_at DESC LIMIT ? OFFSET ?
  `).bind(reelId, limit, offset).all<Record<string, unknown>>();
  return rows.results || [];
}

async function notifyCloseFriends(authorUid: string, entityId: string, entityType: "story" | "reel"): Promise<void> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT following_uid FROM social_connections 
    WHERE follower_uid = ? AND status = 'accepted' AND is_close_friend = 1
  `).bind(authorUid).all<{ following_uid: string }>();
  
  for (const row of rows.results || []) {
    await createNotification(row.following_uid, "close_friend_story", "Close Friend Story", `A close friend posted a new ${entityType}`, `/${entityType}s/${entityId}`, authorUid, entityType, entityId);
  }
}

async function addToFollowersFeed(actorUid: string, entityId: string, entityType: string, action: string): Promise<void> {
  const db = getDB();
  const rows = await db.prepare(`
    SELECT follower_uid FROM social_connections 
    WHERE following_uid = ? AND status = 'accepted' AND notifications_enabled = 1
  `).bind(actorUid).all<{ follower_uid: string }>();
  
  const stamp = nowIso();
  const score = calculateFeedScore(entityType, action);
  
  for (const row of rows.results || []) {
    const id = crypto.randomUUID();
    await db.prepare(`
      INSERT INTO feed_items (id, uid, source_uid, type, entity_id, entity_type, action, metadata, score, inserted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, row.follower_uid, actorUid, entityType, entityId, entityType, action, "{}", score, stamp).run();
  }
}

function calculateFeedScore(entityType: string, action: string): number {
  const baseScores: Record<string, number> = { story: 50, reel: 80, post: 60, match: 90, achievement: 70, event: 60, creator_content: 40, shared_content: 30 };
  const actionMultipliers: Record<string, number> = { created: 1.0, liked: 0.3, commented: 0.5, shared: 0.7, followed: 0.8, matched: 1.0 };
  return Math.round((baseScores[entityType] || 50) * (actionMultipliers[action] || 1.0));
}

async function processMentions(authorUid: string, mentions: string[], entityType: string, entityId: string): Promise<void> {
  for (const mentionedUid of mentions) {
    await createNotification(mentionedUid, "mention", "You were mentioned", `${authorUid} mentioned you in a ${entityType}`, `/${entityType}s/${entityId}`, authorUid, entityType, entityId);
  }
}

async function sendToChat(fromUid: string, chatId: string, entityType: string, entityId: string, message?: string): Promise<void> {
  // Would send a message to the chat with the shared content
  console.log(`Share ${entityType} ${entityId} to chat ${chatId} from ${fromUid}`);
}

async function sendDirectShare(fromUid: string, toUid: string, entityType: string, entityId: string, message?: string): Promise<void> {
  await createNotification(toUid, "shared_content", "Content Shared with You", `${fromUid} shared a ${entityType} with you`, `/${entityType}s/${entityId}`, fromUid, entityType, entityId);
}

async function regenerateFeed(uid: string): Promise<void> {
  // In production, this would call ML ranking service
  // For now, just add recent activities from followed users
  console.log(`Regenerating feed for ${uid}`);
}

async function generateRecommendations(uid: string): Promise<void> {
  const db = getDB();
  const stamp = nowIso();
  
  // Mutual friends
  const mutual = await db.prepare(`
    SELECT sc2.following_uid as recommended_uid, COUNT(*) as mutual_count
    FROM social_connections sc1
    JOIN social_connections sc2 ON sc1.following_uid = sc2.following_uid
    WHERE sc1.follower_uid = ? AND sc1.status = 'accepted'
      AND sc2.follower_uid != ? AND sc2.status = 'accepted'
      AND sc2.following_uid != ?
      AND NOT EXISTS (SELECT 1 FROM social_connections WHERE follower_uid = ? AND following_uid = sc2.following_uid)
    GROUP BY sc2.following_uid
    HAVING mutual_count >= 2
    ORDER BY mutual_count DESC LIMIT 20
  `).bind(uid, uid, uid, uid).all<{ recommended_uid: string; mutual_count: number }>();
  
  for (const m of mutual.results || []) {
    await db.prepare(`
      INSERT OR IGNORE INTO social_recommendations (id, uid, recommended_uid, type, score, reasons, mutual_connections, created_at)
      VALUES (?, ?, ?, 'mutual_friends', ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), uid, m.recommended_uid, 80 + m.mutual_count * 5, JSON.stringify([`${m.mutual_count} mutual friends`]), m.mutual_count, stamp).run();
  }
  
  // Shared interests
  const interests = await db.prepare(`
    SELECT p.uid as recommended_uid,
      (SELECT COUNT(*) FROM json_each(CASE WHEN json_valid(p.interests) THEN p.interests ELSE '[]' END) ji
       JOIN json_each(CASE WHEN json_valid(me.interests) THEN me.interests ELSE '[]' END) mi ON ji.value = mi.value) as shared_count
    FROM profiles p
    JOIN profiles me ON me.uid = ?
    WHERE p.uid != ? AND p.moderation_status = 'clear' AND p.incognito = 0
      AND EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(p.interests) THEN p.interests ELSE '[]' END) ji
        JOIN json_each(CASE WHEN json_valid(me.interests) THEN me.interests ELSE '[]' END) mi ON ji.value = mi.value
      )
      AND NOT EXISTS (SELECT 1 FROM social_connections WHERE follower_uid = ? AND following_uid = p.uid)
      AND NOT EXISTS (SELECT 1 FROM blocks WHERE blocker_uid = ? AND blocked_uid = p.uid)
    ORDER BY shared_count DESC LIMIT 20
  `).bind(uid, uid, uid, uid).all<{ recommended_uid: string; shared_count: number }>();
  
  for (const i of interests.results || []) {
    await db.prepare(`
      INSERT OR IGNORE INTO social_recommendations (id, uid, recommended_uid, type, score, reasons, mutual_connections, created_at)
      VALUES (?, ?, ?, 'shared_interests', ?, ?, 0, ?)
    `).bind(crypto.randomUUID(), uid, i.recommended_uid, 60 + i.shared_count * 5, JSON.stringify([`${i.shared_count} shared interests`]), stamp).run();
  }
}

async function createNotification(uid: string, kind: string, title: string, body: string, url: string, actorUid: string, entityType: string, entityId: string): Promise<void> {
  const db = getDB();
  await db.prepare(`
    INSERT INTO notifications (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, dedupe_key, created_at)
    VALUES (?, ?, 'social', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), uid, kind, title, body, url, actorUid, entityType, entityId, `${kind}:${entityId}`, nowIso()).run();
}

function mapStoryRow(row: Record<string, unknown>): Story {
  return {
    id: row.id as string,
    authorUid: row.author_uid as string,
    type: row.type as Story["type"],
    mediaUrl: row.media_url as string | undefined,
    thumbnailUrl: row.thumbnail_url as string | undefined,
    textContent: row.text_content as string | undefined,
    backgroundColor: row.background_color as string | undefined,
    fontStyle: row.font_style as string | undefined,
    musicTrack: safeJson(row.music_track, undefined),
    pollOptions: safeJson(row.poll_options, undefined),
    questionPrompt: row.question_prompt as string | undefined,
    linkUrl: row.link_url as string | undefined,
    linkPreview: safeJson(row.link_preview, undefined),
    visibility: row.visibility as Story["visibility"],
    customViewers: safeJson(row.custom_viewers, undefined),
    closeFriendsOnly: Boolean(row.close_friends_only),
    mentions: safeJson(row.mentions, []),
    location: safeJson(row.location, undefined),
    hashtags: safeJson(row.hashtags, []),
    stickers: safeJson(row.stickers, []),
    repliesEnabled: Boolean(row.replies_enabled),
    reactionsEnabled: Boolean(row.reactions_enabled),
    expiresAt: row.expires_at as string,
    archived: Boolean(row.archived),
    highlightIds: safeJson(row.highlight_ids, []),
    stats: safeJson(row.stats, { views: 0, uniqueViewers: 0, replies: 0, reactions: {}, shares: 0, exits: 0, completionRate: 0 }),
    moderationStatus: row.moderation_status as Story["moderationStatus"],
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

function mapReelRow(row: Record<string, unknown>): Reel {
  return {
    id: row.id as string,
    authorUid: row.author_uid as string,
    videoUrl: row.video_url as string,
    thumbnailUrl: row.thumbnail_url as string,
    caption: row.caption as string,
    hashtags: safeJson(row.hashtags, []),
    mentions: safeJson(row.mentions, []),
    musicTrack: safeJson(row.music_track, undefined),
    effects: safeJson(row.effects, []),
    filters: safeJson(row.filters, []),
    duration: Number(row.duration || 0),
    aspectRatio: row.aspect_ratio as Reel["aspectRatio"],
    visibility: row.visibility as Reel["visibility"],
    allowRemix: Boolean(row.allow_remix),
    allowDuet: Boolean(row.allow_duet),
    allowDownload: Boolean(row.allow_download),
    location: safeJson(row.location, undefined),
    stats: safeJson(row.stats, { views: 0, likes: 0, comments: 0, shares: 0, saves: 0, remixes: 0, duets: 0, avgWatchTime: 0, completionRate: 0, viralityScore: 0 }),
    moderationStatus: row.moderation_status as Reel["moderationStatus"],
    remixParentId: row.remix_parent_id as string | undefined,
    duetParentId: row.duet_parent_id as string | undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

function mapFeedItemRow(row: Record<string, unknown>): any {
  return {
    id: row.id as string,
    sourceUid: row.source_uid as string,
    type: row.type as string,
    entityId: row.entity_id as string,
    entityType: row.entity_type as string,
    action: row.action as string,
    metadata: safeJson(row.metadata, {}),
    score: Number(row.score || 0),
    insertedAt: row.inserted_at as string,
    entityData: row.entity_data ? safeJson(row.entity_data, null) : null
  };
}

function mapRecommendationRow(row: Record<string, unknown>): SocialRecommendation {
  return {
    uid: row.uid as string,
    recommendedUid: row.recommended_uid as string,
    type: row.type as SocialRecommendation["type"],
    score: Number(row.score || 0),
    reasons: safeJson(row.reasons, []),
    mutualConnections: Number(row.mutual_connections || 0),
    createdAt: row.created_at as string,
    dismissedAt: row.dismissed_at as string | undefined
  };
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerSocialFeaturesRoutes(app: any): void {
  // Stories extras (`GET/POST /api/stories`, `view`, `reply`, `highlights` are owned by videoProfiles.ts / socialFeed.ts)
  app.post("/api/stories/:id/react", async (c: any) => reactToStory(c));
  app.get("/api/stories/:id/viewers", async (c: any) => getStoryViewers(c));
  
  // Reels
  app.post("/api/reels", async (c: any) => createReel(c));
  app.get("/api/reels/feed", async (c: any) => getReelsFeed(c));
  app.get("/api/reels/:id", async (c: any) => getReelDetail(c));
  app.post("/api/reels/:id/like", async (c: any) => likeReel(c));
  app.post("/api/reels/:id/comment", async (c: any) => commentOnReel(c));
  app.post("/api/reels/:id/share", async (c: any) => shareReel(c));
  
  // Social Graph (`GET /api/social/mutual` is owned by socialGraph.ts)
  app.post("/api/social/follow/:uid", async (c: any) => followUser(c));
  app.post("/api/social/unfollow/:uid", async (c: any) => unfollowUser(c));
  app.post("/api/social/accept/:uid", async (c: any) => acceptFollowRequest(c));
  app.get("/api/social/followers", async (c: any) => getFollowers(c));
  app.get("/api/social/following", async (c: any) => getFollowing(c));
  app.post("/api/social/close-friends/:uid/add", async (c: any) => addCloseFriend(c));
  app.post("/api/social/close-friends/:uid/remove", async (c: any) => removeCloseFriend(c));
  app.get("/api/social/close-friends", async (c: any) => getCloseFriends(c));
  
  // Feed
  app.get("/api/feed", async (c: any) => getPersonalizedFeed(c));
  app.post("/api/feed/refresh", async (c: any) => refreshFeed(c));
  
  // Recommendations (`GET /api/social/recommendations` is owned by socialGraph.ts)
  app.post("/api/social/recommendations/:id/dismiss", async (c: any) => dismissRecommendation(c));
}