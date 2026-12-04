// Meetzo Integrated Features Module
// Advanced integrations, cross-cutting capabilities, and enterprise features

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, corsHeaders } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

// ============================================================================
// PRIORITY MATCHMAKING SYSTEM
// ============================================================================

export async function handlePriorityMatch(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  
  const rl = await checkRateLimit(getDB(), `priority-match:${auth.uid}`, 5, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as {
    targetUid: string;
    reason: "compliment" | "super_like" | "boosts" | "premium_feature";
  };

  const { targetUid, reason } = body;
  if (!targetUid || !["compliment", "super_like", "boosts", "premium_feature"].includes(reason)) {
    return err("Invalid request", 400);
  }

  const db = getDB();
  const timestamp = nowIso();

  // Record priority match attempt
  await db.prepare(`
    INSERT INTO priority_match_requests (uid, target_uid, reason, status, created_at)
    VALUES (?, ?, ?, 'pending', ?)
  `).bind(auth.uid, targetUid, reason, timestamp).run();

  const matchId = `${[auth.uid, targetUid].sort().join("_")}`;
  
  // Apply boost effect
  if (reason === "boosts") {
    await db.prepare(`
      UPDATE profiles SET boost_active = 1, 
        boost_expires_at = datetime('now', '+24 hours'),
        updated_at = ?
      WHERE uid = ?
    `).bind(timestamp, auth.uid).run();
  }

  return json({ ok: true, matchId, requestPending: true });
}

// ============================================================================
// ADVANCED DISCOVERY FEED
// ============================================================================

export async function handleDiscoveryFeed(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const url = new URL(c.req.url);
  const category = url.searchParams.get("category");
  const limit = Math.min(Math.max(1, Number(url.searchParams.get("limit") || 20)), 50);
  const cursor = url.searchParams.get("cursor");

  const rl = await checkRateLimit(getDB(), `discovery-feed:${auth.uid}`, 60, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const db = getDB();
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first();
  if (!profile) return err("Profile not found", 404);

  const now = nowIso();
  let sql = `
    SELECT p.*,
      (SELECT COUNT(*) FROM likes WHERE from_uid = ? AND to_uid = p.uid) AS inbound_like_count,
      (SELECT COUNT(*) FROM matches WHERE users LIKE '%' || ? || '%' AND users LIKE '%' || p.uid || '%') AS mutual_matches
    FROM profiles p
    WHERE p.uid != ? 
      AND p.incognito = 0 
      AND p.moderation_status = 'clear'
      AND p.created_at <= ?
  `;
  const params: unknown[] = [auth.uid, auth.uid, auth.uid, now];

  if (category) {
    sql += ` AND (p.interests LIKE ? OR p.looking_for LIKE ?)`;
    params.push(`%${category}%`, `%${category}%`);
  }

  if (cursor) {
    const [lastScore, lastUid] = cursor.split(":");
    sql += ` AND (
      (SELECT COUNT(*) FROM likes WHERE to_uid = p.uid) < ? 
      OR (
        (SELECT COUNT(*) FROM likes WHERE to_uid = p.uid) = ? 
        AND p.uid > ?
      )
    )`;
    params.push(Number(lastScore), Number(lastScore), lastUid);
  }

  sql += ` ORDER BY 
    (SELECT COUNT(*) FROM likes WHERE to_uid = p.uid) DESC,
    p.uid
  LIMIT ?`;
  params.push(limit + 1);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  const hasMore = (rows.results || []).length > limit;
  const items = (rows.results || []).slice(0, limit);

  const nextCursor = hasMore && items.length > 0
    ? `${items[items.length - 1].inbound_like_count || 0}:${items[items.length - 1].uid}`
    : null;

  return json({ items, nextCursor, hasMore });
}

// ============================================================================
// VIRTUAL EVENT PLATFORM
// ============================================================================

export async function handleVirtualEventJoin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const eventId = c.req.param("id");
  const db = getDB();

  const event = await db.prepare(`
    SELECT e.*, c.name AS circle_name 
    FROM virtual_events e 
    LEFT JOIN circles c ON c.id = e.circle_id 
    WHERE e.id = ? AND e.status = 'live' AND e.ends_at > ?
  `).bind(eventId, nowIso()).first<Record<string, unknown>>();

  if (!event) return err("Virtual event not found or not live", 404);

  // Check RSVP or join
  const joined = await db.prepare(`
    SELECT id FROM virtual_event_participants 
    WHERE event_id = ? AND uid = ?
  `).bind(eventId, auth.uid).first();

  if (!joined) {
    await db.prepare(`
      INSERT INTO virtual_event_participants (event_id, uid, joined_at, updated_at)
      VALUES (?, ?, ?, ?)
    `).bind(eventId, auth.uid, nowIso(), nowIso()).run();
  }

  // Update last seen
  await db.prepare(`
    UPDATE virtual_events SET active_participants = (
      SELECT COUNT(*) FROM virtual_event_participants WHERE event_id = ?
    ), updated_at = ? WHERE id = ?
  `).bind(eventId, nowIso(), eventId).run();

  const token = crypto.randomBytes(32).toString("hex");
  await db.prepare(`
    INSERT INTO virtual_event_sessions (session_id, event_id, uid, token_hash, joined_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), eventId, auth.uid, sha256(token), nowIso()).run();

  return json({ 
    ok: true, 
    eventId,
    joinUrl: `/virtual/${eventId}?token=${token}`,
    event: {
      title: event.title,
      description: event.description,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      circleName: event.circle_name
    }
  });
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

// ============================================================================
// CONTENT RECOMMENDATION ENGINE
// ============================================================================

export async function handleContentRecommendations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const type = c.req.query("type") || "conversation";
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 10)), 50);

  const rl = await checkRateLimit(getDB(), `recommendations:${type}:${auth.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const db = getDB();
  const timestamp = nowIso();

  // Get user's content interaction history
  const [messages, profileViews, likesGiven, complimentsGiven] = await Promise.all([
    db.prepare("SELECT message_type, created_at FROM messages WHERE sender_uid = ? ORDER BY created_at DESC LIMIT 100").bind(auth.uid).all(),
    db.prepare("SELECT target_uid, viewed_at FROM profile_views WHERE viewer_uid = ? AND viewed_at > ?").bind(auth.uid, new Date(Date.now() - 7 * 86400000).toISOString()).all(),
    db.prepare("SELECT created_at FROM likes WHERE from_uid = ? ORDER BY created_at DESC LIMIT 100").bind(auth.uid).all(),
    db.prepare("SELECT created_at FROM compliments WHERE from_uid = ? ORDER BY created_at DESC LIMIT 50").bind(auth.uid).all(),
  ]);

  // Calculate recommendations based on behavior
  const recommendations = [];

  // Conversation starters based on recent interactions
  if (type === "conversation" || type === "all") {
    const recentMatches = await db.prepare(`
      SELECT m.id as match_id, 
             (SELECT COUNT(*) FROM messages WHERE match_id = m.id AND sender_uid = ?) AS sent_count,
             (SELECT COUNT(*) FROM messages WHERE match_id = m.id AND sender_uid != ?) AS received_count
      FROM matches m 
      JOIN match_participants mp ON mp.match_id = m.id 
      WHERE mp.uid = ? AND m.last_message_at > ?
      ORDER BY m.last_message_at DESC
      LIMIT 20
    `).bind(auth.uid, auth.uid, auth.uid, new Date(Date.now() - 3 * 86400000).toISOString()).all();

    for (const match of (recentMatches.results || []) as any[]) {
      const unresponded = (match as any).received_count > (match as any).sent_count;
      recommendations.push({
        type: "conversation",
        matchId: (match as any).match_id,
        priority: unresponded ? "high" : "medium",
        reason: "unresponded_messages",
        suggestedAction: unresponded ? "reply_to_recent_message" : "send_new_message"
      });
    }
  }

  // Profile improvement recommendations
  if (type === "profile" || type === "all") {
    const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first();
    if (profile) {
      if ((profile as any).likes_remaining > 0 && (await db.prepare("SELECT COUNT(*) AS cnt FROM likes WHERE from_uid = ? AND created_at > ?").bind(auth.uid, new Date(Date.now() - 2 * 86400000).toISOString()).first())?.cnt > 10) {
        recommendations.push({
          type: "profile",
          action: "boost_visibility",
          priority: "medium",
          reason: "engagement_rate",
          suggestedAction: "consider_premium_boost"
        });
      }
    }
  }

  // Safety recommendations
  if (type === "safety" || type === "all") {
    const recentBlocks = await db.prepare("SELECT COUNT(*) AS cnt FROM blocks WHERE blocker_uid = ? AND created_at > ?").bind(auth.uid, new Date(Date.now() - 30 * 86400000).toISOString()).first();
    if ((recentBlocks as any)?.cnt > 3) {
      recommendations.push({
        type: "safety",
        action: "review_blocked_users",
        priority: "high",
        reason: "multiple_blocks",
        suggestedAction: "review_block_list"
      });
    }
  }

  return json({ recommendations: recommendations.slice(0, limit), generatedAt: timestamp });
}

// ============================================================================
// MATCH ANALYTICS & INSIGHTS
// ============================================================================

export async function handleMatchAnalytics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const timeRange = c.req.query("range") || "30d";
  const rangeMs = timeRange === "7d" ? 7 * 86400000 : timeRange === "90d" ? 90 * 86400000 : 30 * 86400000;
  const since = new Date(Date.now() - rangeMs).toISOString();

  const db = getDB();

  const [matchStats, conversationStats, engagementStats] = await Promise.all([
    db.prepare(`
      SELECT 
        COUNT(*) as total_matches,
        COUNT(CASE WHEN status = 'mutual' THEN 1 END) as mutual_matches,
        COUNT(CASE WHEN started_conversation THEN 1 END) as conversations_started,
        AVG(days_to_first_message) as avg_first_response_days
      FROM match_analytics 
      WHERE uid = ? AND created_at > ?
    `).bind(auth.uid, since).first(),
    db.prepare(`
      SELECT 
        COUNT(*) as total_messages,
        COUNT(CASE WHEN created_at > ? THEN 1 END) as recent_messages,
        AVG(message_length) as avg_message_length,
        COUNT(CASE WHEN reply_to_id IS NOT NULL THEN 1 END) as replies_count
      FROM messages m
      JOIN matches mp ON mp.id = m.match_id
      WHERE (m.sender_uid = ? OR EXISTS (SELECT 1 FROM match_participants p WHERE p.match_id = m.match_id AND p.uid = ?))
        AND m.created_at > ?
    `).bind(since, auth.uid, auth.uid, since).first(),
    db.prepare(`
      SELECT 
        COUNT(DISTINCT CASE WHEN created_at > ? THEN target_uid END) as profiles_viewed,
        COUNT(DISTINCT CASE WHEN created_at > ? THEN from_uid END) as profiles_liked,
        AVG(like_to_message_time_minutes) as avg_like_to_message_minutes
      FROM profile_analytics
      WHERE viewer_uid = ? AND created_at > ?
    `).bind(since, since, auth.uid, since).first(),
  ]);

  return json({
    timeRange,
    since,
    matches: {
      total: (matchStats as any)?.total_matches || 0,
      mutual: (matchStats as any)?.mutual_matches || 0,
      conversationsStarted: (conversationStats as any)?.conversations_started || 0,
      avgFirstResponseDays: Number((matchStats as any)?.avg_first_response_days || 0),
    },
    conversations: {
      totalMessages: (conversationStats as any)?.total_messages || 0,
      recentMessages: (conversationStats as any)?.recent_messages || 0,
      avgMessageLength: Number((conversationStats as any)?.avg_message_length || 0),
    },
    engagement: {
      profilesViewed: (engagementStats as any)?.profiles_viewed || 0,
      profilesLiked: (engagementStats as any)?.profiles_liked || 0,
      avgLikeToMessageMinutes: Number((engagementStats as any)?.avg_like_to_message_minutes || 0),
    },
    generatedAt: nowIso()
  });
}

// ============================================================================
// VIRTUAL GIFT SYSTEM EXTENSIONS
// ============================================================================

export async function handleGiftTrading(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const action = c.req.method;
  const db = getDB();

  if (action === "GET") {
    // Get user's gift inventory with trading status
    const inventory = await db.prepare(`
      SELECT gi.gift_id, gi.quantity, gi.tradable_count, gi.updated_at, 
             vg.name, vg.rarity, vg.description, vg.icon
      FROM user_virtual_gift_inventory gi
      JOIN virtual_gifts vg ON vg.id = gi.gift_id
      WHERE gi.uid = ? AND gi.quantity > 0 AND vg.is_active = 1
      ORDER BY vg.rarity DESC, vg.name
      LIMIT 50
    `).bind(auth.uid).all();

    return json({ gifts: inventory.results || [] });
  }

  if (action === "POST") {
    const body = await c.req.json().catch(() => ({})) as {
      giftId: string;
      senderUid: string;
      receiverUid: string;
      message?: string;
    };

    if (body.senderUid !== auth.uid) return err("Cannot send gifts from other users", 403);

    // Check giver's inventory
    const giverGift = await db.prepare(`
      SELECT gi.quantity, gi.tradable_count, vg.rarity, vg.trade_value_coins
      FROM user_virtual_gift_inventory gi
      JOIN virtual_gifts vg ON vg.id = gi.gift_id
      WHERE gi.uid = ? AND gi.gift_id = ? AND gi.quantity > 0
    `).bind(auth.uid, body.giftId).first();

    if (!giverGift) return err("Gift not available", 404);
    if ((giverGift as any).tradable_count <= 0) return err("Gift cannot be traded", 403);

    // Check receiver's inventory capacity
    const receiverGiftCount = await db.prepare("SELECT COUNT(*) AS cnt FROM user_virtual_gift_inventory WHERE uid = ?")
      .bind(body.receiverUid).first();

    if ((receiverGiftCount as any)?.cnt >= 200) return err("Receiver inventory full", 400);

    // Transfer the gift
    const stamp = nowIso();
    await db.batch([
      db.prepare("UPDATE user_virtual_gift_inventory SET quantity = quantity - 1, tradable_count = tradable_count - 1, updated_at = ? WHERE uid = ? AND gift_id = ?")
        .bind(stamp, auth.uid, body.giftId),
      db.prepare(`
        INSERT INTO user_virtual_gift_inventory (uid, gift_id, quantity, tradable_count, updated_at)
        VALUES (?, ?, 1, 0, ?)
        ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = quantity + 1, tradable_count = tradable_count - 1, updated_at = excluded.updated_at
      `).bind(body.receiverUid, body.giftId, stamp),
      db.prepare(`
        INSERT INTO gift_transfers (id, sender_uid, receiver_uid, gift_id, message, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).bind(crypto.randomUUID(), body.senderUid, body.receiverUid, body.giftId, body.message || "", stamp)
    ]);

    // Award XP for gifting
    await grantXPForGiftTransfer(auth.uid);

    return json({ ok: true, giftId: body.giftId, receiverUid: body.receiverUid });
  }

  return err("Method not allowed", 405);
}

async function grantXPForGiftTransfer(uid: string): Promise<void> {
  // This would be implemented with the proper XP system
}

// ============================================================================
// MATCH QUALITY IMPROVEMENT ENGINE
// ============================================================================

export async function handleMatchImprovement(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const matchId = c.req.query("matchId");
  if (!matchId) return err("matchId required", 400);

  const db = getDB();

  // Verify match membership
  const match = await db.prepare(`
    SELECT users FROM matches WHERE id = ? 
    AND EXISTS (SELECT 1 FROM match_participants WHERE match_id = ? AND uid = ?)
  `).bind(matchId, matchId, auth.uid).first<{ users: string }>();

  if (!match) return err("Match not found", 404);

  const users = JSON.parse(match.users);
  const partnerUid = users.find((u: string) => u !== auth.uid);

  // Generate personalized improvement suggestions
  const suggestions = await generateMatchImprovementSuggestions(auth.uid, partnerUid);

  return json({ 
    matchId,
    suggestions,
    nextReviewAt: new Date(Date.now() + 86400000).toISOString()
  });
}

async function generateMatchImprovementSuggestions(uidA: string, uidB: string): Promise<any[]> {
  const db = getDB();
  const suggestions: any[] = [];

  // Profile completeness
  const [profileA, profileB] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first()
  ]);

  if (!profileA || !profileB) return [];

  // Check for conversation starters based on shared interests
  const interestsA = JSON.parse(profileA.interests || "[]") as string[];
  const interestsB = JSON.parse(profileB.interests || "[]") as string[];
  const shared = interestsA.filter(i => interestsB.includes(i));

  if (shared.length > 0) {
    suggestions.push({
      type: "shared_interest",
      priority: "high",
      title: "Discuss shared interests",
      message: `You both enjoy ${shared[0]}. Ask about their experience with it.`,
      confidence: 0.9
    });
  }

  // Check for profile updates
  if (!profileA.bio?.trim() || (profileA.bio?.trim() || "").length < 30) {
    suggestions.push({
      type: "profile_update",
      priority: "medium",
      title: "Add more to your bio",
      message: "A longer bio helps partners learn more about you",
      confidence: 0.8
    });
  }

  // Check for verification
  if (profileA.verified !== "verified") {
    suggestions.push({
      type: "verification",
      priority: "low",
      title: "Get verified",
      message: "Verified profiles get shown more often",
      confidence: 0.7
    });
  }

  return suggestions;
}

// ============================================================================
// ADVANCED SEARCH & FILTERING
// ============================================================================

export async function handleAdvancedSearch(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const url = new URL(c.req.url);
  const searchParams = url.searchParams;

  const filters: Record<string, unknown> = {};
  const query = searchParams.get("q");

  // Parse filters
  const ageMin = searchParams.get("ageMin");
  const ageMax = searchParams.get("ageMax");
  const distance = searchParams.get("distance");
  const gender = searchParams.get("gender");
  const verified = searchParams.get("verified");
  const smokers = searchParams.get("smokers");
  const drinkers = searchParams.get("drinkers");
  const exercise = searchParams.get("exercise");
  const diet = searchParams.get("diet");
  const politics = searchParams.get("politics");
  const religion = searchParams.get("religion");

  const limit = Math.min(Math.max(1, Number(searchParams.get("limit") || 20)), 50);

  const rl = await checkRateLimit(getDB(), `advanced-search:${auth.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const db = getDB();

  // Build dynamic query
  let sql = `
    SELECT p.*,
      (SELECT latitude FROM profiles WHERE uid = ?) AS viewer_lat,
      (SELECT longitude FROM profiles WHERE uid = ?) AS viewer_lng
    FROM profiles p
    WHERE p.uid != ? 
      AND p.incognito = 0 
      AND p.moderation_status = 'clear'
      AND p.photos != '[]'
  `;

  const params: unknown[] = [auth.uid, auth.uid, auth.uid];

  // Apply filters
  if (ageMin || ageMax) {
    sql += ` AND p.age IS NOT NULL`;
    if (ageMin) sql += ` AND p.age >= ?`, params.push(Number(ageMin));
    if (ageMax) sql += ` AND p.age <= ?`, params.push(Number(ageMax));
  }

  if (gender) {
    sql += ` AND p.gender = ?`, params.push(gender);
  }

  if (verified === "true") {
    sql += ` AND p.verified = 'verified'`, params.push("verified");
  }

  if (distance) {
    sql += ` AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL`;
  }

  if (query) {
    sql += ` AND (p.bio LIKE ? OR p.occupation LIKE ? OR p.education LIKE ?)`;
    const searchPattern = `%${query}%`;
    params.push(searchPattern, searchPattern, searchPattern);
  }

  sql += ` ORDER BY p.last_seen_at DESC LIMIT ?`;
  params.push(limit + 1);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ 
    results: (rows.results || []).slice(0, limit),
    filters: { ageMin, ageMax, distance, gender, verified },
    total: rows.results?.length || 0
  });
}

// ============================================================================
// COMMUNITY ENGAGEMENT METRICS
// ============================================================================

export async function handleCommunityMetrics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const circleId = c.req.query("circleId") || c.req.param("id");
  const db = getDB();
  const circle = await db.prepare("SELECT visibility,status FROM circles WHERE id = ?")
    .bind(circleId).first<{ visibility: string; status: string }>();
  if (!circle || circle.status !== "active") return err("Circle not found", 404);
  if (circle.visibility !== "public") {
    const membership = await db.prepare("SELECT status FROM circle_members WHERE circle_id = ? AND uid = ?")
      .bind(circleId, auth.uid).first<{ status: string }>();
    if (membership?.status !== "active") return err("Circle not found", 404);
  }

  const metrics = await db.prepare(`
    SELECT 
      (SELECT COUNT(*) FROM circle_members WHERE circle_id = ? AND status = 'active') AS active_members,
      (SELECT COUNT(*) FROM circle_events WHERE circle_id = ? AND status = 'published' AND starts_at > ?) AS upcoming_events,
      (SELECT COUNT(*) FROM circle_posts WHERE circle_id = ? AND created_at > ?) AS recent_posts,
      (SELECT COUNT(*) FROM circle_event_rsvps WHERE event_id IN (SELECT id FROM circle_events WHERE circle_id = ? AND status = 'published') AND status = 'going') AS event_attendance
    FROM circles
    WHERE id = ?
  `).bind(circleId, circleId, nowIso(), circleId, nowIso(), circleId, circleId).first();

  if (!metrics) return err("Circle not found", 404);

  return json({ circleId, metrics: metrics || {} });
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerIntegratedFeaturesRoutes(app: any): void {
  app.get("/api/discovery/feed", handleDiscoveryFeed);
  app.post("/api/priority-match", handlePriorityMatch);
  app.get("/api/virtual-events/:id/join", handleVirtualEventJoin);
  app.get("/api/recommendations", handleContentRecommendations);
  app.get("/api/matches/:matchId/analytics", handleMatchAnalytics);
  app.post("/api/gifts/trade", handleGiftTrading);
  app.post("/api/gifts/transfer", handleGiftTrading);
  app.get("/api/matches/:matchId/improvement", handleMatchImprovement);
  app.get("/api/search/advanced", handleAdvancedSearch);
  app.get("/api/circles/:id/metrics", handleCommunityMetrics);
}
