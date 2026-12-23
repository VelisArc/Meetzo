/**
 * Social Graph & Friend Discovery Routes
 * Friend connections, social circles, activity feed, group activities, recommendations.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerSocialGraphRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Send friend request
  app.post("/api/social/friend-request", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `social:friend:${uid}`, 20, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({}));
    const { friend_uid, connection_type } = body;
    if (!friend_uid) return err("friend_uid required", 400, c.req.header("origin"));
    if (friend_uid === uid) return err("Cannot add yourself", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `friend_${uid}_${friend_uid}_${Date.now()}`;
    const existing = await getDB().prepare(`SELECT * FROM friend_connections WHERE uid = ? AND friend_uid = ?`).bind(uid, friend_uid).first();
    if (existing) return err("Friend connection already exists", 409, c.req.header("origin"));

    await getDB().prepare(`
      INSERT INTO friend_connections (id, uid, friend_uid, connection_type, status, initiated_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)
    `).bind(id, uid, friend_uid, connection_type || 'friend', uid, now, now).run();

    return json({ id, uid, friend_uid, status: 'pending', created_at: now }, 201, c.req.header("origin"));
  });

  // Respond to friend request
  app.post("/api/social/friend-request/:id/respond", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { action } = body;
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM friend_connections WHERE id = ? AND friend_uid = ? AND status = 'pending'`).bind(id, uid).first();
    if (!row) return err("Friend request not found", 404, c.req.header("origin"));

    const now = nowIso();
    const status = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'blocked';
    await getDB().prepare(`UPDATE friend_connections SET status = ?, updated_at = ? WHERE id = ?`).bind(status, now, id).run();
    return json({ id, status, updated_at: now }, 200, c.req.header("origin"));
  });

  // List friends
  app.get("/api/social/friends", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT id, friend_uid as uid, connection_type, status, created_at
      FROM friend_connections WHERE uid = ? AND status = 'accepted'
      ORDER BY created_at DESC
    `).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // List pending requests
  app.get("/api/social/friend-requests", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT id, uid as from_uid, connection_type, status, created_at
      FROM friend_connections WHERE friend_uid = ? AND status = 'pending'
      ORDER BY created_at DESC
    `).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Create social circle
  app.post("/api/social/circles", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { name, description, circle_type, is_public, max_members, tags, location, category } = body;
    if (!name) return err("name required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `circle_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO social_circles (id, name, description, circle_type, owner_uid, is_public, member_count, max_members, tags, location, category, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
    `).bind(id, name, description || null, circle_type || 'interest_based', uid, is_public ? 1 : 0, max_members || null, JSON.stringify(tags || []), location || null, category || null, now, now).run();

    await getDB().prepare(`
      INSERT INTO circle_memberships (id, circle_id, uid, role, joined_at) VALUES (?, ?, ?, 'owner', ?)
    `).bind(`cm_${id}`, id, uid, now).run();

    return json({ id, name, owner_uid: uid, created_at: now }, 201, c.req.header("origin"));
  });

  // List circles
  app.get("/api/social/circles", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT c.id, c.name, c.description, c.circle_type, c.owner_uid, c.member_count, c.tags, c.category, c.created_at,
        cm.role as my_role
      FROM social_circles c
      LEFT JOIN circle_memberships cm ON cm.circle_id = c.id AND cm.uid = ?
      WHERE c.is_public = 1 OR cm.uid = ?
      ORDER BY c.created_at DESC
    `).bind(uid, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Join circle
  app.post("/api/social/circles/:id/join", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const circle = await getDB().prepare(`SELECT * FROM social_circles WHERE id = ?`).bind(id).first();
    if (!circle) return err("Circle not found", 404, c.req.header("origin"));

    const existing = await getDB().prepare(`SELECT * FROM circle_memberships WHERE circle_id = ? AND uid = ?`).bind(id, uid).first();
    if (existing) return err("Already a member", 409, c.req.header("origin"));

    const now = nowIso();
    await getDB().prepare(`INSERT INTO circle_memberships (id, circle_id, uid, role, joined_at) VALUES (?, ?, ?, 'member', ?)`).bind(`cm_${crypto.randomUUID()}`, id, uid, now).run();
    await getDB().prepare(`UPDATE social_circles SET member_count = member_count + 1, updated_at = ? WHERE id = ?`).bind(now, id).run();
    return json({ ok: true, circle_id: id, joined_at: now }, 200, c.req.header("origin"));
  });

  // Post activity
  app.post("/api/social/activity", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { activity_type, target_type, target_id, title, description, visibility, circle_id, metadata } = body;
    if (!activity_type || !title) return err("activity_type and title required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `activity_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO social_activities (id, actor_uid, activity_type, target_type, target_id, title, description, visibility, circle_id, metadata, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, uid, activity_type, target_type || null, target_id || null, title, description || null, visibility || 'public', circle_id || null, JSON.stringify(metadata || {}), now).run();

    return json({ id, actor_uid: uid, created_at: now }, 201, c.req.header("origin"));
  });

  // Activity feed
  app.get("/api/social/activity", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const rows = await getDB().prepare(`
      SELECT sa.*, u.uid as actor_uid FROM social_activities sa
      LEFT JOIN users u ON u.uid = sa.actor_uid
      WHERE sa.visibility = 'public'
         OR (sa.visibility = 'friends' AND EXISTS(SELECT 1 FROM friend_connections fc WHERE fc.uid = sa.actor_uid AND fc.friend_uid = ? AND fc.status = 'accepted'))
         OR EXISTS(SELECT 1 FROM circle_memberships cm WHERE cm.circle_id = sa.circle_id AND cm.uid = ?)
      ORDER BY sa.created_at DESC LIMIT ?
    `).bind(uid, uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Friend recommendations
  app.get("/api/social/recommendations", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 50);
    const rows = await getDB().prepare(`
      SELECT recommended_uid as uid, algorithm, score, reason, created_at
      FROM friend_recommendations WHERE uid = ?
      ORDER BY score DESC LIMIT ?
    `).bind(uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Group activities
  app.get("/api/social/group-activities", async (c) => {
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const rows = await getDB().prepare(`
      SELECT * FROM group_activities WHERE status = 'scheduled' AND datetime(scheduled_at) > datetime('now')
      ORDER BY scheduled_at ASC LIMIT ?
    `).bind(limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/social/group-activities", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { title, description, activity_type, location, scheduled_at, capacity, circle_id, metadata } = body;
    if (!title || !scheduled_at) return err("title and scheduled_at required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `activity_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO group_activities (id, title, description, activity_type, host_uid, location, scheduled_at, capacity, circle_id, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, title, description || null, activity_type || 'social', uid, location || null, scheduled_at, capacity || 10, circle_id || null, JSON.stringify(metadata || {}), now, now).run();

    return json({ id, host_uid: uid, status: 'scheduled', created_at: now }, 201, c.req.header("origin"));
  });

  app.post("/api/social/group-activities/:id/rsvp", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { rsvp_status } = body;
    const id = c.req.param("id");
    const now = nowIso();
    await getDB().prepare(`
      INSERT INTO activity_rsvps (id, activity_id, user_uid, uid, rsvp_status, responded_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(activity_id, user_uid) DO UPDATE SET uid = excluded.uid, rsvp_status = excluded.rsvp_status, responded_at = excluded.responded_at
    `).bind(`rsvp_${uid}_${id}`, id, uid, uid, rsvp_status || 'going', now).run();
    return json({ ok: true, activity_id: id, rsvp_status, responded_at: now }, 200, c.req.header("origin"));
  });

  // Social connections & influence (SocialGraph UI)
  app.get("/api/social/connections", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(
      `SELECT fc.id, fc.requester_uid, fc.addressee_uid, fc.connection_type, fc.status, fc.initiated_at,
              p.full_name, p.photos
       FROM friend_connections fc
       LEFT JOIN profiles p ON p.uid = CASE WHEN fc.requester_uid = ? THEN fc.addressee_uid ELSE fc.requester_uid END
       WHERE fc.requester_uid = ? OR fc.addressee_uid = ?
       ORDER BY fc.initiated_at DESC LIMIT 100`
    ).bind(uid, uid, uid).all<Record<string, unknown>>();
    return json({
      connections: (rows.results || []).map((r) => ({
        id: String(r.id),
        targetUid: String(r.requester_uid) === uid ? String(r.addressee_uid) : String(r.requester_uid),
        type: String(r.connection_type || "friend"),
        status: String(r.status || "accepted"),
        name: r.full_name ? String(r.full_name) : "Member",
        createdAt: String(r.initiated_at),
      })),
    }, 200, c.req.header("origin"));
  });

  app.post("/api/social/connections", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as { targetUid?: string; type?: string };
    const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
    if (!targetUid || targetUid === uid) return err("Valid targetUid required", 400, c.req.header("origin"));
    const connType = ["friend", "close_friend", "acquaintance", "date"].includes(String(body.type)) ? String(body.type) : "friend";
    const now = nowIso();
    const id = `conn_${uid}_${targetUid}_${Date.now()}`;
    await getDB().prepare(
      `INSERT INTO friend_connections (id, requester_uid, addressee_uid, uid, friend_uid, connection_type, status, initiated_by, initiated_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'accepted', ?, ?, ?, ?)
       ON CONFLICT(requester_uid, addressee_uid) DO UPDATE SET connection_type = excluded.connection_type, status = 'accepted', updated_at = excluded.updated_at`
    ).bind(id, uid, targetUid, uid, targetUid, connType, uid, now, now, now).run();
    return json({ ok: true, id }, 201, c.req.header("origin"));
  });

  app.delete("/api/social/connections/:targetUid", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const targetUid = c.req.param("targetUid");
    await getDB()
      .prepare("DELETE FROM friend_connections WHERE (requester_uid = ? AND addressee_uid = ?) OR (requester_uid = ? AND addressee_uid = ?)")
      .bind(uid, targetUid, targetUid, uid)
      .run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  app.get("/api/social/mutual", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(
      `SELECT DISTINCT p.uid, p.full_name
       FROM match_participants mp1
       JOIN match_participants mp2 ON mp2.match_id = mp1.match_id AND mp2.uid != mp1.uid
       JOIN profiles p ON p.uid = mp2.uid
       WHERE mp1.uid = ?
       LIMIT 50`
    ).bind(uid).all<Record<string, unknown>>();
    return json({
      mutuals: (rows.results || []).map((r) => ({
        uid: String(r.uid),
        full_name: String(r.full_name || "Member"),
        mutualCount: 1,
        mutualUids: [] as string[],
        strongestPath: [uid, String(r.uid)],
        connectionTypes: { match: 1 },
      })),
    }, 200, c.req.header("origin"));
  });

  app.get("/api/social/influence", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const [matches, followers] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS cnt FROM match_participants WHERE uid = ?").bind(uid).first<{ cnt: number }>(),
      db.prepare("SELECT COUNT(*) AS cnt FROM friend_connections WHERE addressee_uid = ? AND status = 'accepted'").bind(uid).first<{ cnt: number }>(),
    ]);
    const score = Math.min(100, (Number(matches?.cnt ?? 0) * 5) + (Number(followers?.cnt ?? 0) * 8) + 20);
    return json({
      influence: {
        score,
        percentile: Math.min(99, score),
        connections: Number(followers?.cnt ?? 0),
        matches: Number(matches?.cnt ?? 0),
        reach: Number(matches?.cnt ?? 0) * 4,
        rank: Math.max(1, 100 - score),
        factors: {
          connections: Number(followers?.cnt ?? 0) * 8,
          matches: Number(matches?.cnt ?? 0) * 5,
          reach: Number(matches?.cnt ?? 0) * 4,
        },
        updatedAt: nowIso(),
      },
    }, 200, c.req.header("origin"));
  });

  app.get("/api/social/trust", async (c) => {
    const auth = requireAuth(c);
    if (!auth) return err("Authentication required", 401, c.req.header("origin"));
    const targetUid = (c.req.query("uid") || auth).trim();
    const profile = await getDB()
      .prepare("SELECT verified, moderation_status FROM profiles WHERE uid = ?")
      .bind(targetUid)
      .first<{ verified: string | null; moderation_status: string | null }>();
    const verified = profile?.verified === "verified";
    const clear = (profile?.moderation_status || "clear") === "clear";
    return json({
      trust: {
        uid: targetUid,
        score: (verified ? 50 : 25) + (clear ? 40 : 0),
        verified,
        standing: clear ? "good" : "review",
        level: verified && clear ? "high" : verified || clear ? "medium" : "low",
        factors: {
          verified,
          moderationClear: clear,
        },
      },
    }, 200, c.req.header("origin"));
  });
}
