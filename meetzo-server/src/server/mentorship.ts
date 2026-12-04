/**
 * Mentorship System Module
 * 
 * Provides mentorship matching, requests, and management features.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, json, err, checkRateLimit, requireInternal } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import type { AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface ExpertProfile {
  uid: string;
  name: string | null;
  avatar: string | null;
  specialty: string[];
  rating: number;
  reviews: number;
  verificationBadge: boolean;
  availability: 'available' | 'busy' | 'offline';
  responseTimeHours: number;
  hourlyRate?: number;
  languages: string[];
  certifications: string[];
  bio: string | null;
}

interface MentorshipRequest {
  id: string;
  mentorUid: string;
  menteeUid: string;
  matchId: string | null;
  goals: string[];
  status: 'pending' | 'active' | 'completed' | 'closed';
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
}

interface MentorProfile {
  uid: string;
  expertiseTags: string[];
  rating: number;
  reviews: number;
  available: boolean;
}

// ---------------------------------------------------------------------------
// Mentor Discovery
// ---------------------------------------------------------------------------

function safeJsonArray(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export async function findAvailableMentors(
  specialty: string = "",
  limit: number = 20
): Promise<ExpertProfile[]> {
  const db = getDB();
  
  const mentors = await db.prepare(`
    SELECT p.uid, p.full_name, p.photos as avatar, p.verified as verified, mp.specialties, mp.rating, 
           mp.reviews, mp.available as available, mp.response_time_hours as responseTimeHours,
           mp.hourly_rate as hourlyRate, mp.languages, mp.certifications, mp.bio
    FROM profiles p
    LEFT JOIN mentor_profiles mp ON mp.uid = p.uid
    WHERE mp.active = 1 AND mp.available = 1
      AND ${specialty ? "EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(mp.specialties) THEN mp.specialties ELSE '[]' END) AS specialty_tag WHERE specialty_tag.value = ?) AND " : ""}mp.rating >= 4.0
    ORDER BY mp.rating DESC, p.last_seen_at DESC
    LIMIT ?
  `)
  .bind(...(specialty ? [specialty, limit] : [limit]))
  .all<{ uid: string; full_name: string | null; avatar: string | null; verified: string | null; specialties: string | null; rating: number | null; reviews: number | null; available: number | null; responseTimeHours: number | null; hourlyRate: number | null; languages: string | null; certifications: string | null; bio: string | null }>();
  
  return (mentors.results || []).map(m => ({
    uid: m.uid,
    name: m.full_name,
    avatar: safeJsonArray(m.avatar)[0] ?? null,
    specialty: safeJsonArray(m.specialties),
    rating: m.rating || 0,
    reviews: m.reviews || 0,
    verificationBadge: m.verified === "verified",
    availability: m.available ? 'available' : 'offline',
    responseTimeHours: m.responseTimeHours || 24,
    hourlyRate: m.hourlyRate ?? undefined,
    languages: safeJsonArray(m.languages),
    certifications: safeJsonArray(m.certifications),
    bio: m.bio
  }));
}

// ---------------------------------------------------------------------------
// Mentorship Request Management
// ---------------------------------------------------------------------------

export async function createMentorshipRequest(
  mentorUid: string,
  menteeUid: string,
  goals: string[] = []
): Promise<MentorshipRequest> {
  const db = getDB();
  const id = `ms_${crypto.randomUUID()}`;
  const now = nowIso();
  
  await db.prepare(`
    INSERT INTO mentorship_requests 
    (id, mentor_uid, mentee_uid, match_id, goals, status, start_date, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
  `).bind(id, mentorUid, menteeUid, null, JSON.stringify(goals), now, now).run();
  
  // Notify mentor
  await createNotification({
    uid: mentorUid,
    category: "social",
    kind: "mentorship_request",
    title: "Mentorship Request",
    body: "Someone would like to connect as your mentee",
    url: "/mentorship",
    entityType: "mentorship",
    entityId: id
  }).catch(() => {});
  
  return {
    id,
    mentorUid,
    menteeUid,
    matchId: null,
    goals,
    status: "pending",
    startDate: null,
    endDate: null,
    createdAt: now
  };
}

export async function acceptMentorshipRequest(id: string, mentorUid: string): Promise<boolean> {
  const db = getDB();
  const now = nowIso();
  
  const result = await db.prepare(`
    UPDATE mentorship_requests 
    SET status = 'active', updated_at = ?, start_date = ?
    WHERE id = ? AND mentor_uid = ?
  `).bind(now, now, id, mentorUid).run();
  
  if (Number(result.meta?.changes || 0) > 0) {
    // Notify mentee
    const menteeUid = await db.prepare(`
      SELECT mentee_uid FROM mentorship_requests WHERE id = ?
    `).bind(id).first<{ mentee_uid: string }>();
    
    if (menteeUid?.mentee_uid) {
      await createNotification({
        uid: menteeUid.mentee_uid,
        category: "social",
        kind: "mentorship_accepted",
        title: "Mentorship Started!",
        body: "Your mentor has accepted your request",
        url: "/mentorship",
        entityType: "mentorship",
        entityId: id
      }).catch(() => {});
    }
    return true;
  }
  return false;
}

export async function completeMentorship(id: string, mentorUid: string): Promise<boolean> {
  const db = getDB();
  const now = nowIso();
  
  const result = await db.prepare(`
    UPDATE mentorship_requests 
    SET status = 'completed', end_date = ?, updated_at = ?
    WHERE id = ? AND mentor_uid = ?
  `).bind(now, now, id, mentorUid).run();
  
  return Number(result.meta?.changes || 0) > 0;
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleFindMentors(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const specialty = (c.req.query("specialty") || "").trim();
  const rawLimit = Number(c.req.query("limit") || 20);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.trunc(rawLimit)), 50) : 20;
  
  try {
    const mentors = await findAvailableMentors(specialty, limit);
    return json({ mentors }, 200, origin);
  } catch {
    return err("Failed to find mentors", 500, origin);
  }
}

export async function handleMentorProfile(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const uid = (c.req.param("uid") || "").trim();
  
  if (!uid) return err("uid required", 400, origin);
  
  const db = getDB();
  
  const profile = await db.prepare(`
    SELECT p.uid, p.full_name, p.photos as avatar, p.verified as verified, mp.specialties, mp.rating, mp.reviews,
           mp.available as available, mp.response_time_hours as responseTimeHours,
           mp.hourly_rate as hourlyRate, mp.languages, mp.certifications, mp.bio
    FROM profiles p
    LEFT JOIN mentor_profiles mp ON mp.uid = p.uid
    WHERE p.uid = ?
  `).bind(uid).first<{ uid: string; full_name: string | null; avatar: string | null; verified: string | null; specialties: string | null; rating: number | null; reviews: number | null; available: number | null; responseTimeHours: number | null; hourlyRate: number | null; languages: string | null; certifications: string | null; bio: string | null }>();
  
  if (!profile) return err("Profile not found", 404, origin);
  
  const result: ExpertProfile = {
    uid: profile.uid,
    name: profile.full_name,
    avatar: safeJsonArray(profile.avatar)[0] ?? null,
    specialty: safeJsonArray(profile.specialties),
    rating: profile.rating || 0,
    reviews: profile.reviews || 0,
    verificationBadge: profile.verified === "verified",
    availability: profile.available ? 'available' : 'offline',
    responseTimeHours: profile.responseTimeHours || 24,
    hourlyRate: profile.hourlyRate ?? undefined,
    languages: safeJsonArray(profile.languages),
    certifications: safeJsonArray(profile.certifications),
    bio: profile.bio
  };
  
  return json({ expert: result }, 200, origin);
}

export async function handleRequestMentorship(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const body = await c.req.json().catch(() => ({})) as {
    mentorUid?: string;
    matchId?: string;
    goals?: string[];
  };
  
  const mentorUid = typeof body.mentorUid === "string" ? body.mentorUid.trim() : "";
  if (!mentorUid) return err("mentorUid required", 400, origin);
  if (mentorUid === auth.uid) return err("Cannot request mentorship from yourself", 400, origin);

  const mentorExists = await getDB().prepare("SELECT 1 FROM profiles WHERE uid = ?").bind(mentorUid).first();
  if (!mentorExists) return err("Mentor not found", 404, origin);

  const goals = Array.isArray(body.goals)
    ? body.goals.filter((g): g is string => typeof g === "string").map((g) => g.trim().slice(0, 120)).filter(Boolean).slice(0, 10)
    : [];
  
  try {
    const request = await createMentorshipRequest(
      mentorUid,
      auth.uid,
      goals
    );
    return json({ ok: true, request }, 200, origin);
  } catch {
    return err("Failed to create mentorship request", 500, origin);
  }
}

export async function handleListMentorshipRequests(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin") || null;
  const rows = await getDB().prepare(`
    SELECT id, mentor_uid, mentee_uid, match_id, goals, status, start_date, end_date, created_at
    FROM mentorship_requests
    WHERE mentor_uid = ? OR mentee_uid = ?
    ORDER BY created_at DESC
    LIMIT 50
  `).bind(auth.uid, auth.uid).all<{
    id: string; mentor_uid: string; mentee_uid: string; match_id: string | null;
    goals: string | null; status: string; start_date: string | null; end_date: string | null; created_at: string;
  }>();
  return json({
    requests: (rows.results || []).map((row) => ({
      id: row.id,
      mentorUid: row.mentor_uid,
      menteeUid: row.mentee_uid,
      matchId: row.match_id,
      goals: safeTags(row.goals),
      status: row.status,
      startDate: row.start_date,
      endDate: row.end_date,
      createdAt: row.created_at,
    })),
  }, 200, origin);
}

export async function handleAcceptMentorship(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin") || null;
  const id = (c.req.param("id") || "").trim();
  if (!id) return err("Mentorship id required", 400, origin);
  const accepted = await acceptMentorshipRequest(id, auth.uid);
  if (!accepted) return err("Mentorship request not found", 404, origin);
  return json({ accepted: true }, 200, origin);
}

export async function handleAcceptMentorshipInternal(c: Context<{ Variables: AppVariables }>): Promise<Response> {
  if (!requireInternal(c)) return err("Forbidden", 403);
  
  const body = await c.req.json().catch(() => ({})) as { id?: string; mentorUid?: string };
  if (!body.id) return c.json({ error: "id required" }, 400);
  
  const accepted = await acceptMentorshipRequest(body.id, body.mentorUid || "");
  return c.json({ accepted }, 200);
}

export async function handleCompleteMentorship(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const id = (c.req.param("id") || "").trim();
  if (!id) return err("Mentorship id required", 400, origin);
  
  const completed = await completeMentorship(id, auth.uid);
  if (!completed) return err("Mentorship request not found", 404, origin);
  return json({ completed }, 200, origin);
}

// ---------------------------------------------------------------------------
// Community Posts
// ---------------------------------------------------------------------------

interface CommunityPost {
  id: string;
  authorUid: string;
  title: string;
  content: string;
  tags: string[];
  likes: number;
  comments: number;
  shares: number;
  authorName: string;
  authorAvatar: string | null;
  createdAt: string;
  updatedAt: string;
}

interface CommunityPostRow {
  id: string; author_uid: string; title: string; content: string; tags: string | null;
  likes: number; comments: number; shares: number; author_name: string | null;
  author_photos: string | null; created_at: string; updated_at: string;
}

export async function listCommunityPosts(
  limit: number = 20,
  offset: number = 0,
  tag?: string
): Promise<CommunityPost[]> {
  const db = getDB();
  
  let query = `
    SELECT p.id, p.author_uid, p.title, p.content, p.tags, 
           p.likes, p.comments, p.shares,
           auth.full_name as author_name,
           auth.photos as author_photos,
           p.created_at as created_at,
           p.updated_at as updated_at
    FROM community_posts p
    JOIN profiles auth ON auth.uid = p.author_uid
    WHERE p.active = 1
  `;
  
  const params: unknown[] = [];
  
  if (tag) {
    query += ` AND EXISTS (SELECT 1 FROM json_each(p.tags) AS post_tag WHERE post_tag.value = ?) ORDER BY p.created_at DESC LIMIT ? OFFSET ?`;
    params.push(tag, limit, offset);
  } else {
    query += ` ORDER BY p.created_at DESC LIMIT ? OFFSET ?`;
    params.push(limit, offset);
  }
  
  const posts = await db.prepare(query).bind(...params).all<CommunityPostRow>();
  
  return (posts.results || []).map(p => ({
    id: p.id,
    authorUid: p.author_uid,
    title: p.title,
    content: p.content,
    tags: safeTags(p.tags),
    likes: p.likes,
    comments: p.comments,
    shares: p.shares,
    authorName: p.author_name || "Anonymous",
    authorAvatar: safeTags(p.author_photos)[0] || null,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  }));
}

function safeTags(value: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((tag): tag is string => typeof tag === "string") : [];
  } catch {
    return [];
  }
}

export async function createCommunityPost(
  uid: string,
  title: string,
  content: string,
  tags: string[] = []
): Promise<CommunityPost> {
  const db = getDB();
  const id = `post_${crypto.randomUUID()}`;
  const now = nowIso();
  
  const profile = await db.prepare(`
    SELECT full_name, photos FROM profiles WHERE uid = ?
  `).bind(uid).first<{ full_name: string | null; photos: string | null }>();
  
  await db.prepare(`
    INSERT INTO community_posts (id, author_uid, title, content, tags, likes, comments, shares, created_at, updated_at, active)
    VALUES (?, ?, ?, ?, ?, 0, 0, 0, ?, ?, 1)
  `).bind(id, uid, title, content, JSON.stringify(tags), now, now).run();
  
  return {
    id,
    authorUid: uid,
    title,
    content,
    tags,
    likes: 0,
    comments: 0,
    shares: 0,
    authorName: profile?.full_name || "Anonymous",
    authorAvatar: safeJsonArray(profile?.photos)[0] ?? null,
    createdAt: now,
    updatedAt: now
  };
}

export async function likeCommunityPost(uid: string, postId: string): Promise<boolean | null> {
  const db = getDB();
  const post = await db.prepare("SELECT 1 FROM community_posts WHERE id = ? AND active = 1").bind(postId).first();
  if (!post) return null;

  const toggle = db.raw.transaction(() => {
    const existing = db.raw.prepare(
      "SELECT 1 FROM community_post_likes WHERE uid = ? AND post_id = ?"
    ).get(uid, postId);
    if (existing) {
      db.raw.prepare("DELETE FROM community_post_likes WHERE uid = ? AND post_id = ?").run(uid, postId);
      db.raw.prepare("UPDATE community_posts SET likes = MAX(0, likes - 1) WHERE id = ?").run(postId);
      return false;
    }
    db.raw.prepare("INSERT OR IGNORE INTO community_post_likes (uid, post_id) VALUES (?, ?)").run(uid, postId);
    db.raw.prepare("UPDATE community_posts SET likes = likes + 1 WHERE id = ?").run(postId);
    return true;
  });

  return (toggle as unknown as { immediate: () => boolean }).immediate();
}

export async function handleCommunityFeed(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20)), 50);
  const tag = c.req.query("tag");
  
  try {
    const posts = await listCommunityPosts(limit, 0, tag || undefined);
    return json({ posts }, 200, origin);
  } catch (error) {
    return err("Failed to load community feed", 500, origin);
  }
}

export async function handleCreatePost(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const body = await c.req.json().catch(() => ({})) as {
    title?: string;
    content?: string;
    tags?: string[];
  };
  
  if (!body.title || !body.content) {
    return err("title and content required", 400, origin);
  }
  
  const rl = await checkRateLimit(getDB(), `community_post:${auth.uid}`, 5, 60_000, true);
  if (!rl.allowed) return err("Too many posts", 429, origin);
  
  try {
    const post = await createCommunityPost(
      auth.uid,
      body.title.trim(),
      body.content.trim(),
      (body.tags || []).slice(0, 10)
    );
    
    return json({ post }, 200, origin);
  } catch (error) {
    return err("Failed to create post", 500, origin);
  }
}

export async function handleLikePost(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const postId = (c.req.param("postId") || "").trim();
  if (!postId) return err("postId required", 400, origin);
  
  const liked = await likeCommunityPost(auth.uid, postId);
  if (liked === null) return err("Post not found", 404, origin);
  return json({ liked }, 200, origin);
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerMentorshipRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/mentors", handleFindMentors);
  app.get("/api/experts/:uid", handleMentorProfile);
  app.get("/api/mentorship/requests", handleListMentorshipRequests);
  app.post("/api/mentorship/request", handleRequestMentorship);
  app.post("/api/mentorship/:id/accept", handleAcceptMentorship);
  app.post("/api/mentorship/:id/complete", handleCompleteMentorship);
}

export function registerCommunityRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/community/feed", handleCommunityFeed);
  app.post("/api/community/post", handleCreatePost);
  app.post("/api/community/post/:postId/like", handleLikePost);
}
