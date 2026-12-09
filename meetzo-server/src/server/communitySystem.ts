/**
 * Community & Groups System
 * Provides community-based engagement and interest groups functionality
 * 
 * NEW MODULE - AGGRESSIVE EXPANSION
 */

import { Hono } from "hono";
import crypto from "node:crypto";
import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import type { AppVariables } from "./env.js";

interface Community {
  id: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  postCount: number;
  activityScore: number;
  isModerated: boolean;
  createdAt: string;
  createdBy: string;
}

interface CommunityMember {
  uid: string;
  communityId: string;
  joinedAt: string;
  role: "admin" | "moderator" | "member";
  posts: number;
  reputation: number;
  lastActive: string;
}

interface CommunityPost {
  id: string;
  communityId: string;
  authorUid: string;
  content: string;
  likes: number;
  replies: number;
  createdAt: string;
  isHighlighted: boolean;
  expiresAt: string | null;
}

// Community Routes
export function registerCommunitySystemRoutes(app: Hono<{ Variables: AppVariables }>) {
  // Create a new community
  app.post("/internal/community", async (c) => {
    try {
      const body = await c.req.json();
      const { name, description, category, createdBy } = body;
      
      if (!name || !description || !category || !createdBy) {
        return c.json({ error: "Missing required fields" }, 400);
      }
      
      const db = getDB();
      const id = crypto.randomUUID();
      const createdAt = nowIso();
      
      await db.prepare(`
        INSERT INTO communities (id, name, description, category, created_by, created_at, member_count, post_count, activity_score, is_moderated)
        VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0)
      `).bind(id, name, description, category, createdBy, createdAt).run();
      
      // Add creator as admin
      await db.prepare(`
        INSERT INTO community_members (uid, community_id, role, joined_at, posts, reputation)
        VALUES (?, ?, 'admin', ?, 0, 0)
      `).bind(createdBy, id, createdAt).run();
      
      return c.json({ 
        success: true, 
        community: { id, name, description, category, createdAt, createdBy } 
      }, 201);
    } catch (error) {
      console.error("Failed to create community:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Get all communities
  app.get("/internal/communities", async (c) => {
    try {
      const db = getDB();
      const limit = Math.min(Number(c.req.query("limit") || 50), 100);
      const offset = Number(c.req.query("offset") || 0);
      const search = c.req.query("search");
      
      let query = `
        SELECT id, name, description, category, member_count, post_count, activity_score, is_moderated, created_at, created_by
        FROM communities
      `;
      const params: string[] = [];
      
      if (search) {
        query += " WHERE name LIKE ? OR description LIKE ? OR category LIKE ?";
        const searchPattern = `%${search}%`;
        params.push(searchPattern, searchPattern, searchPattern);
      }
      
      query += " ORDER BY activity_score DESC, created_at DESC LIMIT ? OFFSET ?";
      params.push(String(limit), String(offset));
      
      const rows = await db.prepare(query).bind(...params).all<{
        id: string;
        name: string;
        description: string;
        category: string;
        member_count: number;
        post_count: number;
        activity_score: number;
        is_moderated: number;
        created_at: string;
        created_by: string;
      }>();
      
      const communities: Community[] = (rows.results || []).map(row => ({
        id: row.id,
        name: row.name,
        description: row.description,
        category: row.category,
        memberCount: row.member_count,
        postCount: row.post_count,
        activityScore: row.activity_score,
        isModerated: row.is_moderated === 1,
        createdAt: row.created_at,
        createdBy: row.created_by,
      }));
      
      return c.json({ communities, total: communities.length });
    } catch (error) {
      console.error("Failed to fetch communities:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Get community analytics (registered before :id so "analytics" is not captured as an id)
  app.get("/internal/community/analytics", async (c) => {
    try {
      const db = getDB();
      
      const analytics = await db.prepare(`
        SELECT 
          COUNT(*) as active_communities,
          SUM(member_count) as total_members,
          SUM(post_count) as total_posts,
          AVG(activity_score) as avg_activity,
          AVG(member_count) as avg_members_per_community
        FROM communities WHERE is_moderated = 1
      `).first<{
        active_communities: number;
        total_members: number;
        total_posts: number;
        avg_activity: number;
        avg_members_per_community: number;
      }>();
      
      // Top categories
      const topCategories = await db.prepare(`
        SELECT category, COUNT(*) as count
        FROM communities 
        WHERE is_moderated = 1
        GROUP BY category 
        ORDER BY count DESC 
        LIMIT 5
      `).all<{ category: string; count: number }>();
      
      return c.json({
        activeCommunities: analytics?.active_communities || 0,
        totalMembers: analytics?.total_members || 0,
        avgPostsPerDay: (analytics?.total_posts || 0) / 30,
        engagementRate: Math.min(100, (analytics?.avg_activity || 0) / 10),
        topCategories: topCategories.results || [],
      });
    } catch (error) {
      console.error("Failed to fetch community analytics:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });

  // Get specific community with members
  app.get("/internal/community/:id", async (c) => {
    try {
      const { id } = c.req.param();
      const db = getDB();
      
      const community = await db.prepare(`
        SELECT id, name, description, category, member_count, post_count, activity_score, is_moderated, created_at, created_by
        FROM communities WHERE id = ?
      `).bind(id).first<{ 
        id: string; 
        name: string; 
        description: string; 
        category: string; 
        member_count: number;
        post_count: number;
        activity_score: number;
        is_moderated: number;
        created_at: string;
        created_by: string;
      }>();
      
      if (!community) {
        return c.json({ error: "Community not found" }, 404);
      }
      
      // Get members
      const members = await db.prepare(`
        SELECT uid, role, joined_at, posts, reputation
        FROM community_members WHERE community_id = ?
        ORDER BY joined_at ASC
      `).bind(id).all<{
        uid: string;
        role: string;
        joined_at: string;
        posts: number;
        reputation: number;
      }>();
      
      return c.json({
        community: {
          id: community.id,
          name: community.name,
          description: community.description,
          category: community.category,
          memberCount: community.member_count,
          postCount: community.post_count,
          activityScore: community.activity_score,
          isModerated: community.is_moderated === 1,
          createdAt: community.created_at,
          createdBy: community.created_by,
        },
        members: members.results || [],
      });
    } catch (error) {
      console.error("Failed to fetch community:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Join community
  app.post("/internal/community/:id/join", async (c) => {
    try {
      const { id } = c.req.param();
      const { uid } = await c.req.json();
      
      if (!uid) {
        return c.json({ error: "Missing user ID" }, 400);
      }
      
      const db = getDB();
      const now = nowIso();
      
      // Check if already member
      const existing = await db.prepare(`
        SELECT 1 FROM community_members WHERE community_id = ? AND uid = ?
      `).bind(id, uid).first();
      
      if (existing) {
        return c.json({ error: "Already a member" }, 400);
      }
      
      // Add as member
      await db.prepare(`
        INSERT INTO community_members (uid, community_id, role, joined_at, posts, reputation)
        VALUES (?, ?, 'member', ?, 0, 0)
      `).bind(uid, id, now).run();
      
      // Update member count
      await db.prepare(`
        UPDATE communities SET member_count = member_count + 1 WHERE id = ?
      `).bind(id).run();
      
      return c.json({ success: true });
    } catch (error) {
      console.error("Failed to join community:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Leave community
  app.post("/internal/community/:id/leave", async (c) => {
    try {
      const { id } = c.req.param();
      const { uid } = await c.req.json();
      
      if (!uid) {
        return c.json({ error: "Missing user ID" }, 400);
      }
      
      const db = getDB();
      
      // Remove member
      await db.prepare(`
        DELETE FROM community_members WHERE community_id = ? AND uid = ?
      `).bind(id, uid).run();
      
      // Update member count
      await db.prepare(`
        UPDATE communities SET member_count = max(0, member_count - 1) WHERE id = ?
      `).bind(id).run();
      
      return c.json({ success: true });
    } catch (error) {
      console.error("Failed to leave community:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Get community posts
  app.get("/internal/community/:id/posts", async (c) => {
    try {
      const { id } = c.req.param();
      const limit = Math.min(Number(c.req.query("limit") || 50), 100);
      const offset = Number(c.req.query("offset") || 0);
      
      const db = getDB();
      const posts = await db.prepare(`
        SELECT id, community_id, author_uid, content, likes, replies, created_at, is_highlighted, expires_at
        FROM community_posts WHERE community_id = ?
        ORDER BY is_highlighted DESC, created_at DESC
        LIMIT ? OFFSET ?
      `).bind(id, limit, offset).all<{
        id: string;
        community_id: string;
        author_uid: string;
        content: string;
        likes: number;
        replies: number;
        created_at: string;
        is_highlighted: number;
        expires_at: string | null;
      }>();
      
      return c.json({ posts: posts.results || [] });
    } catch (error) {
      console.error("Failed to fetch community posts:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Create post
  app.post("/internal/community/:id/posts", async (c) => {
    try {
      const { id } = c.req.param();
      const body = await c.req.json();
      const { authorUid, content, expiresAt } = body;
      
      if (!authorUid || !content) {
        return c.json({ error: "Missing required fields" }, 400);
      }
      
      const db = getDB();
      const postId = crypto.randomUUID();
      const createdAt = nowIso();
      
      await db.prepare(`
        INSERT INTO community_posts (id, community_id, author_uid, content, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(postId, id, authorUid, content, createdAt, expiresAt || null).run();
      
      // Update post count
      await db.prepare(`
        UPDATE communities SET post_count = post_count + 1 WHERE id = ?
      `).bind(id).run();
      
      // Update post count for author
      await db.prepare(`
        UPDATE community_members SET posts = posts + 1, reputation = reputation + 1
        WHERE community_id = ? AND uid = ?
      `).bind(id, authorUid).run();
      
      // Update community activity score
      await db.prepare(`
        UPDATE communities SET activity_score = activity_score + 1 WHERE id = ?
      `).bind(id).run();
      
      return c.json({ success: true, postId }, 201);
    } catch (error) {
      console.error("Failed to create post:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Like post
  app.post("/internal/community/posts/:postId/like", async (c) => {
    try {
      const { postId } = c.req.param();
      const { uid } = await c.req.json();
      
      if (!uid) {
        return c.json({ error: "Missing user ID" }, 400);
      }
      
      const db = getDB();
      
      // Update likes
      await db.prepare(`
        UPDATE community_posts SET likes = likes + 1 WHERE id = ?
      `).bind(postId).run();
      
      // Update reputation
      await db.prepare(`
        UPDATE community_members SET reputation = reputation + 1
        WHERE community_id = (SELECT community_id FROM community_posts WHERE id = ?)
      `).bind(postId).run();
      
      return c.json({ success: true });
    } catch (error) {
      console.error("Failed to like post:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
}

// Helper function to get community members
export async function getCommunityMembers(communityId: string, limit = 50, offset = 0): Promise<CommunityMember[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT uid, role, joined_at, posts, reputation
    FROM community_members WHERE community_id = ?
    ORDER BY joined_at ASC
    LIMIT ? OFFSET ?
  `).bind(communityId, limit, offset).all<{ uid: string; role: string; joined_at: string; posts: number; reputation: number }>();
  
  return (rows.results || []).map(row => ({
    uid: row.uid,
    communityId,
    joinedAt: row.joined_at,
    role: row.role as "admin" | "moderator" | "member",
    posts: row.posts,
    reputation: row.reputation,
    lastActive: row.joined_at,
  }));
}

// Helper function to create community post
export async function createCommunityPost(
  communityId: string,
  authorUid: string,
  content: string,
  expiresAt?: string
): Promise<string | null> {
  try {
    const db = getDB();
    const postId = crypto.randomUUID();
    const createdAt = nowIso();
    
    await db.prepare(`
      INSERT INTO community_posts (id, community_id, author_uid, content, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(postId, communityId, authorUid, content, createdAt, expiresAt || null).run();
    
    return postId;
  } catch (error) {
    console.error("Failed to create community post:", error);
    return null;
  }
}
