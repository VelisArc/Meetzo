// Meetzo Community Circles & Interest Groups Module
// Deep community building, interest-based circles, events, discussions

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// Circle roles
export type CircleRole = "owner" | "moderator" | "member" | "pending";

// Circle visibility
export type CircleVisibility = "public" | "private" | "hidden";

// Circle status
export type CircleStatus = "active" | "pending" | "suspended" | "archived";

// Circle member status
export type CircleMemberStatus = "active" | "pending" | "removed" | "banned";

export interface Circle {
  id: string;
  name: string;
  slug: string;
  description: string;
  topic: string;
  tags: string[];
  ownerUid: string;
  visibility: CircleVisibility;
  status: CircleStatus;
  memberCount: number;
  memberLimit: number;
  createdAt: string;
  updatedAt: string;
  type: "interest" | "professional" | "hobby" | "support" | "local";
  location?: string;
  rules?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

export interface CircleMember {
  circleId: string;
  uid: string;
  role: CircleRole;
  status: CircleMemberStatus;
  joinedAt: string;
  updatedAt: string;
  notificationsEnabled: boolean;
  lastActivityAt?: string;
}

export interface CirclePost {
  id: string;
  circleId: string;
  authorUid: string;
  content: string;
  contentType: "text" | "poll" | "image" | "link";
  pollOptions?: string[];
  pollVotes?: Record<string, number>;
  mediaUrl?: string;
  mediaMimeType?: string;
  parentPostId?: string;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface CircleComment {
  id: string;
  postId: string;
  authorUid: string;
  content: string;
  likeCount: number;
  parentCommentId?: string;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface CircleEvent {
  id: string;
  circleId: string;
  hostUid: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  locationUrl?: string;
  capacity: number;
  status: "draft" | "published" | "cancelled" | "completed";
  rsvpStatus?: Record<string, "going" | "interested" | "not_going" | "waitlisted" | "checked_in">;
  createdAt: string;
  updatedAt: string;
}

export interface CircleInvite {
  id: string;
  circleId: string;
  inviterUid: string;
  inviteeEmail?: string;
  inviteeUid?: string;
  token: string;
  status: "pending" | "accepted" | "declined" | "expired";
  expiresAt: string;
  createdAt: string;
}

export interface CommunityStats {
  circlesCount: number;
  activeCircles: number;
  totalMembers: number;
  recentPosts: number;
  recentEvents: number;
  topCircles: Circle[];
}

// Helper function to validate slug
function validateSlug(slug: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length >= 3 && slug.length <= 64;
}

// Create a new circle
export async function createCircle(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const rl = await checkRateLimit(db, `circle:create:${auth.uid}`, 3, 86400);
  if (!rl.allowed) return err("Circle creation limit reached. Try again tomorrow.", 429);

  const body = await c.req.json() as {
    name: string;
    description: string;
    topic: string;
    tags?: string[];
    visibility?: CircleVisibility;
    type?: "interest" | "professional" | "hobby" | "support" | "local";
    location?: string;
    rules?: string;
    memberLimit?: number;
    avatarUrl?: string;
    bannerUrl?: string;
  };

  const name = body.name?.trim().slice(0, 120) || "";
  const description = body.description?.trim().slice(0, 5000) || "";
  const topic = body.topic?.trim().slice(0, 80) || "";
  const visibility = body.visibility || "public";
  const type = body.type || "interest";
  const memberLimit = Math.min(Math.max(10, body.memberLimit || 100), 5000);

  if (name.length < 3) return err("Circle name must be at least 3 characters.", 400);
  if (topic.length < 2) return err("Circle topic is required.", 400);

  const slug = crypto.randomUUID().slice(0, 8);
  const id = `circle_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.batch([
    db.prepare(`
      INSERT INTO circles (id, slug, name, description, topic, tags, owner_uid, visibility, status, member_limit, type, location, rules, avatar_url, banner_url, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending' as status, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      id, slug, name, description, topic,
      JSON.stringify(body.tags || []), visibility, auth.uid, memberLimit, type,
      body.location || null, body.rules || null, body.avatarUrl || null, body.bannerUrl || null, stamp, stamp
    ),
    db.prepare(`
      INSERT INTO circle_members (circle_id, uid, role, status, joined_at, updated_at, notifications_enabled)
      VALUES (?, ?, 'owner', 'active', ?, ?, 1)
    `).bind(id, auth.uid, stamp, stamp),
  ]);

  return json({ circle: {
    id, slug, name, description, topic, tags: body.tags || [],
    ownerUid: auth.uid, visibility, type, memberLimit, status: "active" as CircleStatus,
    createdAt: stamp, memberCount: 1,
  }}, 201);
}

// Get circles discovery feed
export async function getCircleDiscovery(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const searchQuery = c.req.query("q")?.trim().slice(0, 80) || "";
  const type = c.req.query("type") || "";
  const tag = c.req.query("tag")?.trim().slice(0, 32) || "";
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 50);

  let sql = `
    SELECT c.id, c.slug, c.name, c.description, c.topic, c.tags, c.owner_uid, c.visibility, 
           c.member_limit, c.type, c.location, c.rules, c.avatar_url, c.banner_url, c.created_at,
           c.updated_at, (SELECT COUNT(*) FROM circle_members WHERE circle_id = c.id AND status = 'active') as member_count,
           (SELECT status FROM circle_members WHERE circle_id = c.id AND uid = ?) as my_status
    FROM circles c 
    WHERE c.status = 'active'
  `;
  const params: unknown[] = [auth.uid];

  if (searchQuery) {
    sql += ` AND (LOWER(c.name) LIKE ? OR LOWER(c.topic) LIKE ? OR LOWER(c.description) LIKE ?)`;
    const escaped = `%${searchQuery.toLowerCase().replace(/[%_]/g, '\\$&')}%`;
    params.push(escaped, escaped, escaped);
  }

  if (type && type !== "all") {
    sql += ` AND c.type = ?`;
    params.push(type);
  }

  sql += ` ORDER BY c.created_at DESC LIMIT ?`;
  params.push(limit);

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  const circles = (result.results || []).map(row => ({
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    description: row.description as string,
    topic: row.topic as string,
    tags: JSON.parse(row.tags as string || "[]"),
    ownerUid: row.owner_uid as string,
    visibility: row.visibility as CircleVisibility,
    memberCount: Number(row.member_count),
    memberLimit: Number(row.member_limit),
    type: row.type as "interest" | "professional" | "hobby" | "support" | "local",
    location: row.location as string | null,
    rules: row.rules as string | null,
    avatarUrl: row.avatar_url as string | null,
    bannerUrl: row.banner_url as string | null,
    createdAt: row.created_at as string,
    myStatus: row.my_status as CircleMemberStatus | null,
  }));

  // Filter by tag if specified
  const filtered = tag 
    ? circles.filter(c => c.tags.includes(tag))
    : circles;

  return json({ circles: filtered });
}

// Join a circle
export async function joinCircle(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.param("id");
  const requestType = c.req.method;

  if (requestType === "GET") {
    // Check if already member
    const existing = await db.prepare(`
      SELECT status, role FROM circle_members WHERE circle_id = ? AND uid = ?
    `).bind(circleId, auth.uid).first<{ status: string; role: string }>();

    if (existing) {
      return json({ 
        ok: true, 
        status: existing.status, 
        role: existing.role,
        alreadyMember: true,
      });
    }

    // Get circle info
    const circle = await db.prepare(`
      SELECT visibility, member_limit, status FROM circles WHERE id = ?
    `).bind(circleId).first<{ visibility: string; member_limit: number; status: string }>();

    if (!circle || circle.status !== "active") {
      return err("Circle not found.", 404);
    }

    const stamp = nowIso();

    if (circle.visibility === "public") {
      // Auto-join public circles
      const rl = await checkRateLimit(db, `circle:join:${auth.uid}`, 10, 3600);
      if (!rl.allowed) return err("Too many circle joins. Try again later.", 429);

      const currentCount = await db.prepare(
        "SELECT COUNT(*) as count FROM circle_members WHERE circle_id = ? AND status = 'active'"
      ).bind(circleId).first<{ count: number }>();

      if (Number(currentCount?.count) >= circle.member_limit) {
        return err("This circle is currently full.", 409);
      }

      await db.prepare(`
        INSERT INTO circle_members (circle_id, uid, role, status, joined_at, updated_at, notifications_enabled)
        VALUES (?, ?, 'member', 'active', ?, ?, 1)
      `).bind(circleId, auth.uid, stamp, stamp).run();
    } else {
      // Request to join private circle
      const rl = await checkRateLimit(db, `circle:request:${auth.uid}`, 5, 3600);
      if (!rl.allowed) return err("Too many join requests. Try again later.", 429);

      await db.prepare(`
        INSERT INTO circle_members (circle_id, uid, role, status, joined_at, updated_at, notifications_enabled)
        VALUES (?, ?, 'member', 'pending', ?, ?, 1)
      `).bind(circleId, auth.uid, stamp, stamp).run();

      // Notify owner
      const circleInfo = await db.prepare("SELECT name, owner_uid FROM circles WHERE id = ?").bind(circleId)
        .first<{ name: string; owner_uid: string }>();

      if (circleInfo) {
        await db.prepare(`
          INSERT INTO notifications (id, uid, category, kind, title, body, url, created_at)
          VALUES (?, ?, 'community', 'circle_request', ?, ?, ?, ?)
        `).bind(
          crypto.randomUUID(), circleInfo.owner_uid,
          `New member request`, 
          `${circleInfo.name} has a join request from a new member.`,
          `/admin/circles/${circleId}/members`,
          stamp
        ).run();
      }
    }

    return json({ ok: true, status: circle.visibility === "public" ? "active" : "pending" });
  }

  return err("Method not allowed", 405);
}

// Leave a circle
export async function leaveCircle(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.param("id");

  const stamp = nowIso();

  await db.prepare(`
    UPDATE circle_members SET status = 'removed', updated_at = ? 
    WHERE circle_id = ? AND uid = ? AND role != 'owner'
  `).bind(stamp, circleId, auth.uid).run();

  return json({ ok: true });
}

// Create a post in a circle
export async function createCirclePost(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");

  // Verify membership
  const membership = await db.prepare(`
    SELECT status FROM circle_members WHERE circle_id = ? AND uid = ?
  `).bind(circleId, auth.uid).first<{ status: string }>();

  if (!membership || membership.status !== "active") {
    return err("You must be an active member to post.", 403);
  }

  const body = await c.req.json() as {
    content: string;
    contentType?: "text" | "poll" | "image";
    pollOptions?: string[];
    mediaUrl?: string;
    mediaMimeType?: string;
    parentPostId?: string;
  };

  const content = body.content?.trim().slice(0, 10000) || "";
  const contentType = body.contentType || "text";

  if (!content && contentType === "text") return err("Content is required.", 400);
  if (contentType === "poll" && (!body.pollOptions || body.pollOptions.length < 2)) {
    return err("Poll requires at least 2 options.", 400);
  }
  const pollOptions = contentType === "poll" ? body.pollOptions : undefined;

  const id = `post_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO circle_posts (id, circle_id, author_uid, content, content_type, poll_options, media_url, media_mime_type, parent_post_id, like_count, comment_count, created_at, updated_at, deleted)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, 0)
  `).bind(
    id, circleId, auth.uid, contentType === "poll" ? content : content,
    contentType, pollOptions ? JSON.stringify(body.pollOptions) : null,
    body.mediaUrl || null, body.mediaMimeType || null,
    body.parentPostId || null, stamp, stamp
  ).run();

  return json({ post: { id, circleId, authorUid: auth.uid, content, contentType, createdAt: stamp } }, 201);
}

// Get circle posts/feed
export async function getCirclePosts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "20")), 100);
  const postId = c.req.query("after") || null; // Cursor-based pagination

  // Verify membership
  const membership = await db.prepare(`
    SELECT status FROM circle_members WHERE circle_id = ? AND uid = ?
  `).bind(circleId, auth.uid).first<{ status: string }>();

  if (!membership) {
    return err("You must be a member to view posts.", 403);
  }

  let sql = `
    SELECT id, circle_id, author_uid, content, content_type, poll_options, media_url, media_mime_type,
           parent_post_id, like_count, comment_count, created_at, updated_at, deleted
    FROM circle_posts 
    WHERE circle_id = ? AND deleted = 0
  `;
  const params: unknown[] = [circleId];

  if (postId) {
    sql += " AND id > ? AND created_at < (SELECT created_at FROM circle_posts WHERE id = ?)";
    params.push(postId, postId);
  }

  sql += " ORDER BY created_at DESC LIMIT ?";
  params.push(limit);

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  const posts = (result.results || []).map(row => ({
    id: row.id as string,
    circleId: row.circle_id as string,
    authorUid: row.author_uid as string,
    content: row.content as string,
    contentType: row.content_type as "text" | "poll" | "image",
    pollOptions: row.poll_options ? JSON.parse(row.poll_options as string) : null,
    mediaUrl: row.media_url as string | null,
    mediaMimeType: row.media_mime_type as string | null,
    parentPostId: row.parent_post_id as string | null,
    likeCount: Number(row.like_count),
    commentCount: Number(row.comment_count),
    createdAt: row.created_at as string,
  }));

  return json({ posts });
}

// React to a post
export async function reactToPost(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const postId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { type?: unknown };
  const type = body.type;
  if (!type || typeof type !== "string" || type.length > 32) return err("Invalid reaction type.", 400);

  const stamp = nowIso();

  // Simple like/unlike toggle (extended for emoji reactions in production)
  await db.batch([
    db.prepare(`
      UPDATE circle_posts SET like_count = like_count + 1, updated_at = ? 
      WHERE id = ?
    `).bind(stamp, postId),
    db.prepare(`
      INSERT INTO circle_post_reactions (id, post_id, uid, reaction_type, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), postId, auth.uid, type, stamp),
  ]);

  return json({ ok: true, reaction: type });
}

// Create community event
export async function createCircleEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");

  // Verify membership and role
  const membership = await db.prepare(`
    SELECT status, role FROM circle_members WHERE circle_id = ? AND uid = ?
  `).bind(circleId, auth.uid).first<{ status: string; role: string }>();

  if (!membership || membership.status !== "active") {
    return err("You must be an active member to create events.", 403);
  }

  if (membership.role !== "owner" && membership.role !== "moderator") {
    return err("Only moderators can create events.", 403);
  }

  const body = await c.req.json() as {
    title: string;
    description: string;
    startsAt: string;
    endsAt: string;
    location?: string;
    locationUrl?: string;
    capacity?: number;
  };

  const title = body.title?.trim().slice(0, 120) || "";
  const description = body.description?.trim().slice(0, 10000) || "";
  const startMs = Date.parse(body.startsAt || "");
  const endMs = Date.parse(body.endsAt || "");
  const capacity = Math.max(2, Math.min(5000, body.capacity || 50));

  if (!title) return err("Event title is required.", 400);
  if (!Number.isFinite(startMs) || startMs < Date.now() + 60000) {
    return err("Event must start at least 1 minute in the future.", 400);
  }
  if (!Number.isFinite(endMs) || endMs <= startMs || endMs > startMs + 86400000 * 36) {
    return err("Event duration must be between 1 minute and 36 hours.", 400);
  }

  const id = `event_${crypto.randomUUID()}`;
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO circle_events (id, circle_id, host_uid, title, description, starts_at, ends_at, location, location_url, capacity, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?, ?)
  `).bind(
    id, circleId, auth.uid, title, description,
    new Date(startMs).toISOString(), new Date(endMs).toISOString(),
    body.location || null, body.locationUrl || null, capacity, stamp, stamp
  ).run();

  // RSVP the host
  await db.prepare(`
    INSERT INTO circle_event_rsvps (event_id, uid, status, created_at, updated_at)
    VALUES (?, ?, 'going', ?, ?)
  `).bind(id, auth.uid, stamp, stamp).run();

  return json({ event: {
    id, circleId, hostUid: auth.uid, title, description,
    startsAt: new Date(startMs).toISOString(),
    endsAt: new Date(endMs).toISOString(),
    location: body.location || null,
    locationUrl: body.locationUrl || null,
    capacity,
    status: "published" as const,
    rsvpStatus: { [auth.uid]: "going" },
    createdAt: stamp,
  }}, 201);
}

// RSVP to an event
export async function rsvpToEvent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const eventId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { status?: unknown };
  const rsvpStatus = body.status;
  if (typeof rsvpStatus !== "string" || !["going", "interested", "not_going"].includes(rsvpStatus)) {
    return err("Invalid RSVP status.", 400);
  }
  const validRsvpStatus = rsvpStatus as "going" | "interested" | "not_going";

  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO circle_event_rsvps (event_id, uid, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(event_id, uid) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at
  `).bind(eventId, auth.uid, validRsvpStatus, stamp, stamp).run();

  return json({ ok: true, status: validRsvpStatus });
}

// Get circle members
export async function getCircleMembers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const circleId = c.req.query("circleId") || c.req.param("circleId");
  const role = c.req.query("role") || null;
  const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "50")), 200);

  let sql = `
    SELECT cm.circle_id, cm.uid, cm.role, cm.status, cm.joined_at, cm.updated_at, cm.notifications_enabled,
           p.full_name, p.age, p.bio, p.interests, p.photos, p.verified, p.plan_tier,
           COALESCE(pl.likes_remaining, 0) as online
    FROM circle_members cm
    LEFT JOIN profiles p ON cm.uid = p.uid
    LEFT JOIN (
      SELECT uid, last_seen_at FROM profiles
    ) pl ON cm.uid = pl.uid
    WHERE cm.circle_id = ? AND cm.status = 'active'
  `;
  const params: unknown[] = [circleId];

  if (role) {
    sql += " AND cm.role = ?";
    params.push(role);
  }

  sql += " ORDER BY cm.joined_at ASC LIMIT ?";
  params.push(limit);

  const result = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  const members = (result.results || []).map(row => ({
    circleId: row.circle_id as string,
    uid: row.uid as string,
    role: row.role as CircleRole,
    status: row.status as CircleMemberStatus,
    joinedAt: row.joined_at as string,
    notificationsEnabled: Boolean(row.notifications_enabled),
    profile: {
      fullName: row.full_name as string,
      age: row.age as number | null,
      bio: row.bio as string,
      interests: JSON.parse(row.interests as string || "[]"),
      photos: JSON.parse(row.photos as string || "[]"),
      verified: row.verified as string,
      planTier: row.plan_tier as string,
    },
  }));

  return json({ members });
}

// Get community statistics
export async function getCommunityStats(c: Ctx): Promise<Response> {
  const db = getDB();

  const totalCircles = await db.prepare("SELECT COUNT(*) as count FROM circles WHERE status = 'active'").first<{ count: number }>();
  const activeCircles = await db.prepare("SELECT COUNT(*) as count FROM circles WHERE member_limit > 0 AND status = 'active'").first<{ count: number }>();
  const totalMembers = await db.prepare("SELECT COUNT(*) as count FROM circle_members WHERE status = 'active'").first<{ count: number }>();
  const recentPosts = await db.prepare("SELECT COUNT(*) as count FROM circle_posts WHERE deleted = 0 AND created_at > datetime('now', '-7 days')").first<{ count: number }>();
  const recentEvents = await db.prepare("SELECT COUNT(*) as count FROM circle_events WHERE status = 'published' AND starts_at > datetime('now')").first<{ count: number }>();

  // Get top circles
  const topCirclesResult = await db.prepare(`
    SELECT c.id, c.slug, c.name, c.description, c.topic, c.tags, c.owner_uid, c.visibility,
           c.member_limit, c.type, c.location, c.rules, c.avatar_url, c.banner_url, c.created_at,
           c.updated_at, (SELECT COUNT(*) FROM circle_members WHERE circle_id = c.id AND status = 'active') as member_count
    FROM circles c 
    WHERE c.status = 'active' AND c.member_limit > 0
    ORDER BY member_count DESC, c.created_at DESC
    LIMIT 5
  `).all<Record<string, unknown>>();

  const topCircles = (topCirclesResult.results || []).map(row => ({
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    description: row.description as string,
    topic: row.topic as string,
    tags: JSON.parse(row.tags as string || "[]"),
    ownerUid: row.owner_uid as string,
    visibility: row.visibility as CircleVisibility,
    memberCount: Number(row.member_count),
    memberLimit: Number(row.member_limit),
    type: row.type as "interest" | "professional" | "hobby" | "support" | "local",
    location: row.location as string | null,
    avatarUrl: row.avatar_url as string | null,
    createdAt: row.created_at as string,
  }));

  return json({
    circlesCount: totalCircles.count,
    activeCircles: activeCircles.count,
    totalMembers: totalMembers.count,
    recentPosts: recentPosts.count,
    recentEvents: recentEvents.count,
    topCircles,
  });
}
