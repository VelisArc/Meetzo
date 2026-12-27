// Meetzo Integrated Features Module
// Advanced integrations, cross-cutting capabilities, and enterprise features

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, corsHeaders } from "./env.js";
import { nowIso } from "../shared/common.js";
import { discoveryPreferenceFilters } from "./discoveryPreferences.js";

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

  // Insert or reactivate an existing participant record on rejoin.
  await db.prepare(`
    INSERT INTO virtual_event_participants (event_id, uid, joined_at, status)
    VALUES (?, ?, ?, 'joined')
    ON CONFLICT(event_id, uid) DO UPDATE SET
      joined_at = excluded.joined_at,
      left_at = NULL,
      status = 'joined'
  `).bind(eventId, auth.uid, nowIso()).run();

  // Update last seen
  await db.prepare(`
    UPDATE virtual_events SET active_participants = (
      SELECT COUNT(*) FROM virtual_event_participants WHERE event_id = ? AND status = 'joined'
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

  const body = c.req.method === "POST"
    ? (await c.req.json().catch(() => ({})) as { type?: unknown; surface?: unknown; limit?: unknown })
    : {};
  const rawType = typeof body.type === "string"
    ? body.type
    : typeof body.surface === "string" ? body.surface : (c.req.query("type") || "conversation");
  const type = rawType === "explore" ? "all" : rawType;
  const rawLimit = body.limit ?? c.req.query("limit") ?? 10;
  const limit = Math.min(Math.max(1, Number(rawLimit) || 10), 50);

  const rl = await checkRateLimit(getDB(), `recommendations:${type}:${auth.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const db = getDB();
  const timestamp = nowIso();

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
        COUNT(CASE WHEN status IN ('matched', 'messaged') THEN 1 END) as total_matches,
        COUNT(CASE WHEN status IN ('matched', 'messaged') THEN 1 END) as mutual_matches,
        COUNT(CASE WHEN status = 'messaged' THEN 1 END) as conversations_started,
        AVG(days_to_first_message) as avg_first_response_days
      FROM match_analytics 
      WHERE uid = ? AND created_at > ?
    `).bind(auth.uid, since).first(),
    db.prepare(`
      SELECT 
        COUNT(*) as total_messages,
        COUNT(CASE WHEN m.timestamp > ? THEN 1 END) as recent_messages,
        NULL as avg_message_length
      FROM messages m
      WHERE EXISTS (SELECT 1 FROM match_participants p WHERE p.match_id = m.match_id AND p.uid = ?)
    `).bind(since, auth.uid).first(),
    db.prepare(`
      SELECT 
        (SELECT COUNT(DISTINCT uid) FROM profile_analytics
          WHERE viewer_uid = ? AND action = 'view' AND created_at > ?) as profiles_viewed,
        (SELECT COUNT(DISTINCT to_uid) FROM likes
          WHERE from_uid = ? AND created_at > ?) as profiles_liked,
        NULL as avg_like_to_message_minutes
    `).bind(auth.uid, since, auth.uid, since).first(),
  ]);

  return json({
    timeRange,
    since,
    matches: {
      total: (matchStats as any)?.total_matches || 0,
      mutual: (matchStats as any)?.mutual_matches || 0,
      conversationsStarted: (matchStats as any)?.conversations_started || 0,
      avgFirstResponseDays: Number((matchStats as any)?.avg_first_response_days || 0),
    },
    conversations: {
      totalMessages: (conversationStats as any)?.total_messages || 0,
      recentMessages: (conversationStats as any)?.recent_messages || 0,
      avgMessageLength: null,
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
             vg.name, vg.rarity, vg.description, vg.emoji AS icon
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

  const readNumber = (name: string, min: number, max: number): number | null => {
    const raw = searchParams.get(name);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= min && value <= max ? value : null;
  };
  const readValues = (name: string): string[] => (searchParams.get(name) || "")
    .split(",")
    .map((value) => value.trim().toLocaleLowerCase())
    .filter((value) => value.length > 0 && value.length <= 80)
    .slice(0, 20);
  const ageMin = readNumber("ageMin", 18, 60);
  const ageMax = readNumber("ageMax", 18, 60);
  const distance = readNumber("distance", 1, 20_000) ?? readNumber("radius", 1, 20_000);
  const limit = Math.min(Math.max(1, Math.trunc(readNumber("limit", 1, 50) ?? 20)), 50);
  const offset = Math.min(Math.max(0, Math.trunc(readNumber("offset", 0, 100_000) ?? 0)), 100_000);
  const query = searchParams.get("q")?.trim().slice(0, 120) || "";

  const rl = await checkRateLimit(getDB(), `advanced-search:${auth.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const db = getDB();
  const viewer = await db.prepare("SELECT latitude,longitude FROM profiles WHERE uid=?").bind(auth.uid)
    .first<{ latitude: number | null; longitude: number | null }>();
  if (searchParams.get("orderBy") === "closest" && (viewer?.latitude == null || viewer.longitude == null)) {
    return err("Set your location to sort by distance.", 400);
  }
  const clauses = [
    "p.uid != ?",
    "COALESCE(p.age,0) >= 18",
    "COALESCE(p.incognito,0) = 0",
    "COALESCE(p.moderation_status,'clear') = 'clear'",
    "LOWER(TRIM(COALESCE(p.full_name,''))) NOT IN ('','new user')",
    "COALESCE(p.photos,'[]') NOT IN ('','[]')",
    "COALESCE(up.discoverable,1) = 1",
    "NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=? AND b.blocked_uid=p.uid) OR (b.blocker_uid=p.uid AND b.blocked_uid=?))",
  ];
  const params: unknown[] = [auth.uid, auth.uid, auth.uid];
  const addListFilter = (column: "smoking" | "drinking" | "exercise" | "diet" | "politics" | "religion", values: string[]) => {
    if (!values.length) return;
    clauses.push(`LOWER(COALESCE(p.${column},'')) IN (${values.map(() => "?").join(",")})`);
    params.push(...values);
  };

  if (ageMin !== null) { clauses.push("p.age >= ?"); params.push(ageMin); }
  if (ageMax !== null) { clauses.push("p.age <= ?"); params.push(ageMax); }
  const genders = readValues("gender");
  if (genders.length === 1) { clauses.push("LOWER(p.gender)=LOWER(?)"); params.push(genders[0]); }
  else if (genders.length > 1) {
    clauses.push(`LOWER(COALESCE(p.gender,'')) IN (${genders.map(() => "?").join(",")})`);
    params.push(...genders);
  }
  if (searchParams.get("verified") === "true") clauses.push("p.verified='verified'");
  if (searchParams.get("activeRecently") === "true") {
    clauses.push("p.last_seen_at IS NOT NULL AND datetime(p.last_seen_at) >= datetime('now','-7 day')");
  }
  const countries = readValues("countries");
  if (countries.length) {
    clauses.push("COALESCE(up.location_visibility,'city') != 'hidden'");
  }
  if (searchParams.get("location")?.trim()) {
    clauses.push("COALESCE(up.location_visibility,'city') = 'city'");
  }
  if (countries.length) {
    clauses.push(`(${countries.map(() => "(LOWER(p.location)=? OR LOWER(p.location) LIKE ? ESCAPE '\\' OR LOWER(p.location) LIKE ? ESCAPE '\\')").join(" OR ")})`);
    for (const country of countries) {
      const escaped = country.replace(/[\\%_]/g, "\\$&");
      params.push(country, `%, ${escaped}`, `%,${escaped}`);
    }
  }
  const preferences = discoveryPreferenceFilters(searchParams.get("preferences") || "");
  clauses.push(...preferences.clauses);
  params.push(...preferences.params);

  const smoking = searchParams.get("smokers");
  addListFilter("smoking", smoking === "true" ? ["yes_occasionally", "yes_regularly"] : smoking === "false" ? ["no"] : readValues("smokers"));
  const drinking = searchParams.get("drinkers");
  addListFilter("drinking", drinking === "true" ? ["socially", "regularly"] : drinking === "false" ? ["no"] : readValues("drinkers"));
  addListFilter("exercise", readValues("exercise"));
  addListFilter("diet", readValues("diet"));
  addListFilter("politics", readValues("politics"));
  addListFilter("religion", readValues("religion"));

  const addTextFilter = (column: "location" | "interests" | "education" | "occupation" | "looking_for", name: string) => {
    const values = readValues(name);
    if (!values.length) return;
    clauses.push(`(${values.map(() => `LOWER(COALESCE(p.${column},'')) LIKE ?`).join(" OR ")})`);
    params.push(...values.map((value) => `%${value}%`));
  };
  addTextFilter("location", "location");
  addTextFilter("interests", "interests");
  addTextFilter("education", "education");
  addTextFilter("occupation", "profession");
  addTextFilter("looking_for", "lookingFor");
  addTextFilter("looking_for", "relationshipGoal");
  if (query) {
    clauses.push("(p.full_name LIKE ? OR p.bio LIKE ? OR p.occupation LIKE ? OR p.education LIKE ?)");
    const pattern = `%${query}%`;
    params.push(pattern, pattern, pattern, pattern);
  }
  const heightMin = readNumber("heightMin", 0, 300);
  const heightMax = readNumber("heightMax", 0, 300);
  if (heightMin !== null) { clauses.push("CAST(p.height AS REAL) >= ?"); params.push(heightMin); }
  if (heightMax !== null) { clauses.push("CAST(p.height AS REAL) <= ?"); params.push(heightMax); }

  if (distance) {
    if (!viewer || viewer.latitude === null || viewer.longitude === null) clauses.push("0=1");
    else {
      // Latitude bounds use the index where available. The exact distance
      // handles the antimeridian and poles without longitude assumptions.
      const latitudeDelta = distance / 111.19;
      clauses.push("COALESCE(up.location_visibility,'city') = 'city' AND p.latitude BETWEEN ? AND ? AND geo_distance_km(p.latitude,p.longitude,?,?) <= ?");
      params.push(viewer.latitude - latitudeDelta, viewer.latitude + latitudeDelta, viewer.latitude, viewer.longitude, distance);
    }
  }

  const where = `FROM profiles p LEFT JOIN user_privacy_preferences up ON up.uid=p.uid WHERE ${clauses.join(" AND ")}`;
  const requestedOrder = searchParams.get("orderBy");
  const orderBy = requestedOrder === "closest" ? "distance_km IS NULL, distance_km ASC, p.uid" :
    requestedOrder === "newest" ? "p.created_at DESC, p.uid" :
    requestedOrder === "likes" ? "(SELECT COUNT(*) FROM swipes s WHERE s.target_uid=p.uid AND s.action IN ('like','super_like')) DESC, p.uid" :
    "p.last_seen_at DESC, p.uid";
  const [rows, count] = await Promise.all([
    db.prepare(`SELECT p.*,CASE WHEN COALESCE(up.location_visibility,'city') = 'city' THEN geo_distance_km(p.latitude,p.longitude,?,?) END AS distance_km ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
      .bind(viewer?.latitude ?? null, viewer?.longitude ?? null, ...params, limit, offset).all<Record<string, unknown>>(),
    db.prepare(`SELECT COUNT(*) AS count ${where}`).bind(...params).first<{ count: number }>(),
  ]);

  const visibleRows = rows.results || [];
  const parseArray = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String);
    if (typeof value !== "string") return [];
    try { const parsed: unknown = JSON.parse(value); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; }
  };
  const results = visibleRows.map((row) => ({
    uid: String(row.uid || ""),
    name: String(row.full_name || ""),
    age: Number(row.age || 0),
    verified: row.verified === "verified",
    distance: typeof row.distance_km === "number" ? Math.round(row.distance_km * 10) / 10 : null,
    photos: parseArray(row.photos),
    interests: parseArray(row.interests),
    prompts: {},
    activityScore: 0,
    mutualCount: 0,
  }));
  return json({
    results,
    total: Number(count?.count || 0),
    hasMore: offset + results.length < Number(count?.count || 0),
    filters: { activeLocation: searchParams.get("location") || "", activeFilters: Object.fromEntries(searchParams.entries()) },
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

async function handleSearchSuggestions(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const query = c.req.query("q")?.trim().slice(0, 80) || "";
  const type = c.req.query("type") || "interest";
  if (query.length < 2) return json({ suggestions: [] });
  const columns: Record<string, string> = { location: "location", education: "education", profession: "occupation" };
  const db = getDB();
  let rows: Array<{ value: string }> = [];
  if (type === "interest") {
    const result = await db.prepare("SELECT DISTINCT item.value AS value FROM profiles p, json_each(CASE WHEN json_valid(p.interests) THEN p.interests ELSE '[]' END) item LEFT JOIN user_privacy_preferences up ON up.uid=p.uid WHERE p.uid != ? AND p.age >= 18 AND COALESCE(p.incognito,0)=0 AND COALESCE(p.moderation_status,'clear')='clear' AND COALESCE(up.discoverable,1)=1 AND item.value LIKE ? ORDER BY item.value LIMIT 10")
      .bind(auth.uid, "%" + query + "%").all<{ value: string }>();
    rows = result.results || [];
  } else {
    const column = columns[type];
    if (!column) return err("Unsupported suggestion type", 400);
    const sql = "SELECT DISTINCT p." + column + " AS value FROM profiles p LEFT JOIN user_privacy_preferences up ON up.uid=p.uid WHERE p.uid != ? AND p.age >= 18 AND COALESCE(p.incognito,0)=0 AND COALESCE(p.moderation_status,'clear')='clear' AND COALESCE(up.discoverable,1)=1 AND COALESCE(up.location_visibility,'city') != 'hidden' AND p." + column + " LIKE ? ORDER BY p." + column + " LIMIT 10";
    const result = await db.prepare(sql).bind(auth.uid, "%" + query + "%").all<{ value: string }>();
    rows = result.results || [];
  }
  return json({ suggestions: rows.map((row) => String(row.value || "")).filter(Boolean) });
}

async function handleSavedSearchFilters(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  if (c.req.method === "GET") {
    const rows = await db.prepare("SELECT id, name, filters_json, created_at, updated_at FROM saved_search_filters WHERE uid=? ORDER BY updated_at DESC,id LIMIT 20")
      .bind(auth.uid).all<{ id: string; name: string; filters_json: string; created_at: string; updated_at: string }>();
    const filters = (rows.results || []).flatMap((row) => {
      try {
        const value: unknown = JSON.parse(row.filters_json);
        if (!value || typeof value !== "object" || Array.isArray(value)) return [];
        return [{
          id: row.id,
          name: row.name,
          filters: value,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }];
      } catch { return []; }
    });
    return json({ filters });
  }
  const body = await c.req.json().catch(() => null) as { name?: unknown; filters?: unknown } | null;
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  if (!name || !body?.filters || typeof body.filters !== "object" || Array.isArray(body.filters)) return err("A filter name and filter object are required.", 400);
  const filtersJson = JSON.stringify(body.filters);
  if (filtersJson.length > 10_000) return err("Filter data is too large.", 413);
  const now = nowIso();
  const savedId = crypto.randomUUID();
  const row = await db.prepare(`INSERT INTO saved_search_filters(id,uid,name,filters_json,created_at,updated_at)
    SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM saved_search_filters WHERE uid=? AND name=?)
      OR (SELECT COUNT(*) FROM saved_search_filters WHERE uid=?) < 20
    ON CONFLICT(uid,name) DO UPDATE SET filters_json=excluded.filters_json,updated_at=excluded.updated_at
    RETURNING id,created_at,updated_at`)
    .bind(savedId, auth.uid, name, filtersJson, now, now, auth.uid, name, auth.uid)
    .first<{ id: string; created_at: string; updated_at: string }>();
  if (!row) return err("You can save up to 20 searches.", 409);
  return json({
    ok: true,
    id: row.id,
    name,
    filters: body.filters,
    createdAt: row?.created_at || now,
    updatedAt: row?.updated_at || now,
  });
}

async function handleDeleteSavedSearchFilter(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const idOrName = (c.req.param("id") || "").trim();
  if (!idOrName || idOrName.length > 120) return err("Filter identifier is required.", 400);
  const res = await getDB()
    .prepare("DELETE FROM saved_search_filters WHERE uid = ? AND (id = ? OR name = ?)")
    .bind(auth.uid, idOrName, idOrName)
    .run();
  if (Number(res.meta?.changes ?? 0) === 0) return err("Saved search filter not found.", 404);
  return json({ ok: true });
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerIntegratedFeaturesRoutes(app: any): void {
  app.get("/api/discovery/feed", handleDiscoveryFeed);
  app.post("/api/priority-match", handlePriorityMatch);
  app.get("/api/virtual-events/:id/join", handleVirtualEventJoin);
  app.get("/api/recommendations", handleContentRecommendations);
  app.post("/api/recommendations", handleContentRecommendations);
  app.get("/api/matches/:matchId/analytics", handleMatchAnalytics);
  app.post("/api/gifts/trade", handleGiftTrading);
  app.post("/api/gifts/transfer", handleGiftTrading);
  app.get("/api/matches/:matchId/improvement", handleMatchImprovement);
  app.get("/api/search/advanced", handleAdvancedSearch);
  app.get("/api/search/suggest", handleSearchSuggestions);
  app.get("/api/search/filters", handleSavedSearchFilters);
  app.post("/api/search/filters", handleSavedSearchFilters);
  app.delete("/api/search/filters/:id", handleDeleteSavedSearchFilter);
  app.get("/api/circles/:id/metrics", handleCommunityMetrics);
}
