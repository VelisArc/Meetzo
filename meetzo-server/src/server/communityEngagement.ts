// Meetzo Community Engagement Module
// Enhanced community features, group dynamics, and social connection tools

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, corsHeaders } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
type Cx = Ctx;
const user = (c: Ctx) => c.get("user") || null;

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};
const sha256 = (value: string) => crypto.createHash("sha256").update(value).digest("hex");
const cleanText = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";

// ============================================================================
// GROUP CHALLENGES AND COLLABORATIVE ACTIVITIES
// ============================================================================

export async function handleGroupChallenge(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const type = c.req.method;

  if (type === "GET") {
    // List available challenges for the user
    const challengeId = c.req.query("challengeId");
    const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20)), 50);

    let sql = `
      SELECT gc.*, COUNT(gac.uid) as participant_count, 
             (SELECT COUNT(*) FROM group_challenge_rewards WHERE group_id = gc.id AND uid = ?) as user_rewards_claimed
      FROM group_challenges gc
      LEFT JOIN group_challenge_participants gac ON gac.challenge_id = gc.id
      WHERE gc.status = 'active' AND gc.starts_at <= ? AND gc.ends_at >= ?
    `;
    const params: unknown[] = [auth.uid, nowIso(), nowIso()];

    if (challengeId) {
      sql += ` AND gc.id = ?`;
      params.push(challengeId);
    }

    sql += ` GROUP BY gc.id ORDER BY gc.created_at DESC LIMIT ?`;
    params.push(limit);

    const challenges = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

    return json({ challenges: challenges.results || [] });
  }

  if (type !== "POST") return err("Method not allowed", 405);

  const body = await c.req.json().catch(() => ({})) as {
    circleId?: string;
    challengeType?: string;
    params?: Record<string, unknown>;
  };

  const rl = await checkRateLimit(db, `group-challenge:${auth.uid}`, 5, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  // Verify circle membership
  const member = await db.prepare(`
    SELECT role FROM circle_members 
    WHERE circle_id = ? AND uid = ? AND status = 'active'
  `).bind(body.circleId, auth.uid).first<{ role: string }>();

  if (!member) return err("Circle membership required", 403);

  if (!["owner", "moderator", "member"].includes(member.role)) return err("Insufficient permissions", 403);

  // Create the challenge
  const id = crypto.randomUUID();
  const stamp = nowIso();

  await db.prepare(`
    INSERT INTO group_challenges (id, circle_id, created_by, challenge_type, challenge_params, status, starts_at, ends_at, reward_tier, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 'bronze', ?, ?)
  `).bind(
    id, body.circleId, auth.uid, body.challengeType || "daily_checkin",
    JSON.stringify(body.params || {}), stamp, new Date(Date.now() + 86400000).toISOString(), stamp, stamp
  ).run();

  return json({ ok: true, id, status: "active" }, 201);
}

export async function handleGroupChallengeJoin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const challengeId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { action?: "join" | "leave" };

  const db = getDB();
  const action = body.action || "join";

  // Verify challenge exists and is active
  const challenge = await db.prepare("SELECT id, circle_id, status, ends_at FROM group_challenges WHERE id = ?").bind(challengeId).first();
  if (!challenge || challenge.status !== "active") return err("Challenge not found", 404);
  if (new Date(challenge.ends_at).getTime() < Date.now()) return err("Challenge ended", 410);

  if (action === "leave") {
    await db.prepare("DELETE FROM group_challenge_participants WHERE challenge_id = ? AND uid = ?").bind(challengeId, auth.uid).run();
    return json({ ok: true, left: true });
  }

  // Join challenge
  const stamp = nowIso();
  await db.prepare(`
    INSERT INTO group_challenge_participants (challenge_id, uid, joined_at, updated_at, progress)
    VALUES (?, ?, ?, ?, 0)
    ON CONFLICT(challenge_id, uid) DO NOTHING
  `).bind(challengeId, auth.uid, stamp, stamp).run();

  return json({ ok: true, joined: true });
}

export async function handleGroupChallengeProgress(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const challengeId = c.req.param("id");
  const body = await c.req.json().catch(() => ({})) as { increment?: number; action?: string };

  const db = getDB();

  // Verify participation
  const participant = await db.prepare(`
    SELECT id, progress, challenge_id 
    FROM group_challenge_participants 
    WHERE challenge_id = ? AND uid = ?
  `).bind(challengeId, auth.uid).first<{ id: string; progress: number; challenge_id: string }>();

  if (!participant) return err("Not participating in challenge", 403);

  const increment = Math.max(0, Math.min(100, Number(body.increment) || 1));
  const newProgress = Math.min(100, participant.progress + increment);
  const stamp = nowIso();

  // Update progress
  await db.prepare(`
    UPDATE group_challenge_participants 
    SET progress = ?, updated_at = ?, completed_at = CASE WHEN progress + ? >= 100 THEN ? ELSE completed_at END
    WHERE id = ?
  `).bind(newProgress, stamp, increment, nowIso(), participant.id).run();

  // Check if challenge completed
  if (newProgress >= 100) {
    await markChallengeCompleted(challengeId, auth.uid, db);
  }

  return json({ ok: true, progress: newProgress, completed: newProgress >= 100 });
}

async function markChallengeCompleted(challengeId: string, uid: string, db: any): Promise<void> {
  // This would be implemented with proper challenge completion logic
}

// ============================================================================
// EVENT MATCHMAKING FOR SPEED DATING AND GROUP ACTIVITIES
// ============================================================================

export async function handleEventMatchmaking(c: Cx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("id");
  const db = getDB();

  // Verify event membership
  const rsvp = await db.prepare(`
    SELECT status FROM event_rsvps WHERE event_id = ? AND uid = ?
  `).bind(eventId, auth.uid).first<{ status: string }>();

  if (!rsvp || !["going", "checked_in"].includes(rsvp.status)) {
    return err("Must RSVP to event before receiving matches", 403);
  }

  // Get event attendees
  const attendees = await db.prepare(`
    SELECT r.uid, r.status, p.full_name, p.photos, p.age, p.bio
    FROM event_rsvps r
    JOIN profiles p ON p.uid = r.uid
    WHERE r.event_id = ? AND r.status IN ('going', 'checked_in')
      AND p.incognito = 0 AND p.moderation_status = 'clear'
    ORDER BY r.checked_in_at DESC, r.created_at
  `).bind(eventId).all<Record<string, unknown>>();

  const attendeeList = (attendees.results || []).filter((attendee) => attendee.uid !== auth.uid);

  // Generate event-specific matches based on interests and demographics
  const eventMatches = await generateEventMatches(auth.uid, attendeeList, eventId, db);

  return json({ matches: eventMatches, eventId, generatedAt: nowIso() });
}

async function generateEventMatches(
  viewerUid: string, 
  attendees: Record<string, unknown>[], 
  eventId: string, 
  db: any
): Promise<Array<Record<string, unknown>>> {
  if (attendees.length === 0) return [];

  // Simple matching based on age proximity and shared interests
  const matches = attendees.map((attendee) => {
    const ageDiff = Math.abs((attendee.age as number) - 0); // Would be viewer's age
    const score = 1 - ageDiff / 20;
    return {
      ...attendee,
      matchScore: Math.max(0, Math.min(1, score)),
      reason: "event_attendee"
    };
  });

  return matches.sort((a, b) => (b.matchScore as number) - (a.matchScore as number)).slice(0, 20);
}

// ============================================================================
// GROUP ACTIVITY TRACKING
// ============================================================================

export async function handleGroupActivity(c: Cx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const circleId = c.req.param("id");
  const activityType = c.req.query("type") || "all";
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 50)), 100);

  const db = getDB();

  // Verify membership
  const member = await db.prepare(`
    SELECT status FROM circle_members 
    WHERE circle_id = ? AND uid = ? AND status = 'active'
  `).bind(circleId, auth.uid).first<{ status: string }>();

  if (!member) return err("Circle membership required", 403);

  let sql = "";
  let params: unknown[] = [circleId, auth.uid];

  if (activityType === "posts") {
    sql = `
      SELECT cp.*, p.full_name, p.photos, 
             (SELECT COUNT(*) FROM circle_post_reactions WHERE post_id = cp.id AND reaction_type = 'like') as likes,
             (SELECT COUNT(*) FROM circle_post_replies WHERE post_id = cp.id) as replies
      FROM circle_posts cp
      JOIN profiles p ON p.uid = cp.author_uid
      WHERE cp.circle_id = ? AND cp.visibility IN ('public', 'members')
      ORDER BY cp.created_at DESC LIMIT ?
    `;
  } else if (activityType === "events") {
    sql = `
      SELECT ce.*, c.name as circle_name,
             (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ce.id AND status = 'going') as attending,
             (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ce.id AND status = 'checked_in') as checked_in
      FROM community_events ce
      LEFT JOIN circles c ON c.id = ce.circle_id
      WHERE ce.circle_id = ? AND ce.status = 'published' AND ce.ends_at > ?
      ORDER BY ce.starts_at ASC LIMIT ?
    `;
    params = [circleId, nowIso(), limit];
  } else {
    sql = `
      SELECT 'post' as type, cp.id as item_id, cp.content as title, cp.created_at as activity_at,
             p.full_name as author_name, p.photos as author_photo,
             (SELECT COUNT(*) FROM circle_post_reactions WHERE post_id = cp.id AND reaction_type = 'like') as likes,
             (SELECT COUNT(*) FROM circle_post_replies WHERE post_id = cp.id) as replies
      FROM circle_posts cp
      JOIN profiles p ON p.uid = cp.author_uid
      WHERE cp.circle_id = ? AND cp.visibility IN ('public', 'members')
      
      UNION ALL
      
      SELECT 'event' as type, ce.id as item_id, ce.title as title, ce.starts_at as activity_at,
             ch.name as author_name, ch.photo as author_photo,
             (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ce.id AND status = 'going') as likes,
             (SELECT COUNT(*) FROM event_rsvps WHERE event_id = ce.id AND status = 'checked_in') as replies
      FROM community_events ce
      LEFT JOIN circles ch ON ch.id = ce.circle_id
      LEFT JOIN profiles p2 ON p2.uid = ce.host_uid
      WHERE ce.circle_id = ? AND ce.status = 'published' AND ce.ends_at > ?
      
      ORDER BY activity_at DESC LIMIT ?
    `;
    params = [circleId, circleId, nowIso(), limit];
  }

  const results = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ 
    activities: results.results || [],
    circleId,
    type: activityType,
    generatedAt: nowIso()
  });
}

// ============================================================================
// SOCIAL PROOF AND TRUST NETWORK
// ============================================================================

export async function handleSocialProof(c: Cx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("targetUid") || auth.uid;
  const db = getDB();

  // Get mutual connections
  const mutualConnections = await db.prepare(`
    SELECT COUNT(*) AS count 
    FROM circle_members cm1 
    JOIN circle_members cm2 ON cm1.circle_id = cm2.circle_id
    WHERE cm1.uid = ? AND cm2.uid = ? AND cm1.status = 'active' AND cm2.status = 'active'
  `).bind(auth.uid, targetUid).first<{ count: number }>();

  // Get community reputation
  const reputation = await db.prepare(`
    SELECT 
      (SELECT COUNT(*) FROM likes WHERE to_uid = ? AND datetime(created_at) > datetime('now', '-30 days')) AS recent_likes,
      (SELECT COUNT(*) FROM compliments WHERE to_uid = ? AND datetime(created_at) > datetime('now', '-30 days')) AS recent_compliments,
      (SELECT COUNT(*) FROM matches WHERE users LIKE '%' || ? || '%' AND users LIKE '%' || ? || '%') AS mutual_matches
    FROM profiles
  `).bind(targetUid, targetUid, targetUid, targetUid).first<Record<string, number>>();

  // Get shared circles
  const sharedCircles = await db.prepare(`
    SELECT c.id, c.name, cm1.role as viewer_role, cm2.role as target_role
    FROM circles c
    JOIN circle_members cm1 ON cm1.circle_id = c.id AND cm1.uid = ?
    JOIN circle_members cm2 ON cm2.circle_id = c.id AND cm2.uid = ?
    WHERE c.status = 'active' AND cm1.status = 'active' AND cm2.status = 'active'
    LIMIT 20
  `).bind(auth.uid, targetUid).all<Record<string, unknown>>();

  return json({
    targetUid,
    mutualConnections: (mutualConnections?.count || 0),
    reputation: {
      recentLikes: reputation?.recent_likes || 0,
      recentCompliments: reputation?.recent_compliments || 0,
      mutualMatches: reputation?.mutual_matches || 0
    },
    sharedCircles: (sharedCircles.results || []).slice(0, 10),
    trustScore: calculateTrustScore(mutualConnections?.count || 0, reputation || {})
  });
}

function calculateTrustScore(mutualConnections: number, reputation: Record<string, number>): number {
  const baseScore = (reputation.recent_likes || 0) * 0.1;
  const connectionBoost = mutualConnections * 2;
  const complimentBonus = (reputation.recent_compliments || 0) * 3;
  return Math.min(100, Math.round(baseScore + connectionBoost + complimentBonus));
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerCommunityEngagementRoutes(app: any): void {
  app.get("/api/community/:id/activity", handleGroupActivity);
  app.get("/api/community/:id/events/matches", handleEventMatchmaking);
  app.get("/api/community/challenges", handleGroupChallenge);
  app.post("/api/community/challenges", handleGroupChallenge);
  app.post("/api/community/challenges/:id/join", handleGroupChallengeJoin);
  app.post("/api/community/challenges/:id/progress", handleGroupChallengeProgress);
  app.get("/api/social-proof", handleSocialProof);
}
