// Meetzo Web - Community Circles API Client
// Interest-based communities, discussions, events

import { getApiUrl } from "./api";

export type CircleRole = "owner" | "moderator" | "member" | "pending";
export type CircleVisibility = "public" | "private" | "hidden";
export type CircleStatus = "active" | "pending" | "suspended" | "archived";
export type CircleType = "interest" | "professional" | "hobby" | "support" | "local";

export interface Circle {
  id?: string;
  name?: string;
  slug?: string;
  description?: string;
  topic?: string;
  tags?: string[];
  ownerUid?: string;
  visibility?: CircleVisibility;
  status?: CircleStatus;
  memberCount?: number;
  memberLimit?: number;
  createdAt?: string;
  updatedAt?: string;
  type?: CircleType;
  location?: string;
  rules?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

export interface CircleMember {
  circleId?: string;
  uid?: string;
  role?: CircleRole;
  status?: string;
  joinedAt?: string;
  notificationsEnabled?: boolean;
  lastActivityAt?: string;
  profile?: {
    fullName?: string;
    age?: number | null;
    bio?: string;
    interests?: string[];
    photos?: string[];
    verified?: string;
    planTier?: string;
  };
}

export interface CirclePost {
  id?: string;
  circleId?: string;
  authorUid?: string;
  content?: string;
  contentType?: "text" | "poll" | "image";
  pollOptions?: string[];
  mediaUrl?: string;
  likeCount?: number;
  commentCount?: number;
  createdAt?: string;
  deleted?: boolean;
}

export interface CircleEvent {
  id?: string;
  circleId?: string;
  hostUid?: string;
  title?: string;
  description?: string;
  startsAt?: string;
  endsAt?: string;
  location?: string;
  capacity?: number;
  status?: "draft" | "published" | "cancelled" | "completed";
  rsvpStatus?: Record<string, "going" | "interested" | "not_going" | "waitlisted" | "checked_in">;
  createdAt?: string;
}

/**
 * Get circles list with filtering
 */
export async function getCircles(options?: {
  type?: CircleType;
  visibility?: CircleVisibility;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ circles: Circle[]; hasMore: boolean }> {
  const params = new URLSearchParams();
  if (options?.type) params.set("type", options.type);
  if (options?.visibility) params.set("visibility", options.visibility);
  if (options?.search) params.set("search", options.search);
  if (options?.limit) params.set("limit", String(options.limit));
  if (options?.offset) params.set("offset", String(options.offset));

  const res = await fetch(getApiUrl(`/api/communities?${params.toString()}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return { circles: [], hasMore: false };
  return res.json() as Promise<{ circles: Circle[]; hasMore: boolean }>;
}

/**
 * Get a specific circle
 */
export async function getCircle(id: string): Promise<Circle | null> {
  const res = await fetch(getApiUrl(`/api/communities/${encodeURIComponent(id)}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return null;
  return res.json() as Promise<Circle>;
}

/**
 * Create a new circle
 */
export async function createCircle(circle: Omit<Circle, "id" | "createdAt" | "updatedAt" | "memberCount">): Promise<Circle | null> {
  const res = await fetch(getApiUrl("/api/communities"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(circle),
    credentials: "include"
  });
  if (!res.ok) return null;
  return res.json() as Promise<Circle>;
}

/**
 * Join a circle
 */
export async function joinCircle(circleId: string): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/communities/${circleId}/join`), {
    method: "POST",
    credentials: "include"
  });
  return res.ok;
}

/**
 * Leave a circle
 */
export async function leaveCircle(circleId: string): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/communities/${circleId}/leave`), {
    method: "POST",
    credentials: "include"
  });
  return res.ok;
}

/**
 * Get circle members
 */
export async function getCircleMembers(circleId: string, limit = 50): Promise<CircleMember[]> {
  const pageSize = Number.isFinite(limit) ? Math.max(1, Math.min(200, Math.trunc(limit))) : 50;
  const params = new URLSearchParams({ limit: String(pageSize) });
  const res = await fetch(getApiUrl(`/api/circles/${encodeURIComponent(circleId)}/members?${params.toString()}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return [];
  const data = await res.json() as { members: CircleMember[] };
  return data.members || [];
}

/**
 * Get circle posts
 */
export async function getCirclePosts(circleId: string, limit = 20, after?: string): Promise<CirclePost[]> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (after) params.set("after", after);
  
  const res = await fetch(getApiUrl(`/api/circles/${circleId}/posts?${params.toString()}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return [];
  const data = await res.json() as { posts: CirclePost[] };
  return data.posts || [];
}

/**
 * Create a circle post
 */
export async function createCirclePost(circleId: string, post: {
  content: string;
  contentType?: "text" | "poll" | "image";
  pollOptions?: string[];
  mediaUrl?: string;
}): Promise<CirclePost | null> {
  const res = await fetch(getApiUrl(`/api/circles/${circleId}/posts`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(post),
    credentials: "include"
  });
  if (!res.ok) return null;
  return res.json() as Promise<CirclePost>;
}

/**
 * Create a circle event
 */
export async function createCircleEvent(circleId: string, event: {
  title: string;
  description?: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  capacity?: number;
}): Promise<CircleEvent | null> {
  const res = await fetch(getApiUrl(`/api/circles/${circleId}/events`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
    credentials: "include"
  });
  if (!res.ok) return null;
  return res.json() as Promise<CircleEvent>;
}

/**
 * RSVP to an event
 */
export async function rsvpToEvent(eventId: string, status: "going" | "interested" | "not_going"): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/circles/events/${eventId}/rsvp`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
    credentials: "include"
  });
  return res.ok;
}

/**
 * Search circles
 */
export async function searchCircles(query: string, limit = 20): Promise<Circle[]> {
  return (await getCircles({ search: query, limit })).circles;
}
