// Meetzo Advanced Ecosystem Module
// Advanced analytics, predictive matching, social features, premium enhancements

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables, clientIp } from "./env.js";
import { nowIso, parseDbTimestamp, isPremiumActive } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";
import { recordAudit } from "./adminEcosystem.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;
const settledValue = <T>(result: PromiseSettledResult<T>): T | null =>
  result.status === "fulfilled" ? result.value : null;

// ---------------------------------------------------------------------------
// Advanced Compatibility Scoring Engine
// ---------------------------------------------------------------------------

export async function handleGetAdvancedCompatibility(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("target_uid");
  if (!targetUid) return err("target_uid required", 400);
  if (targetUid === auth.uid) return err("Cannot check compatibility with yourself", 400);

  const match = await getDB().prepare(`
    SELECT id FROM matches
    WHERE EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
      AND EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(users) THEN users ELSE '[]' END) WHERE value = ?)
    LIMIT 1
  `).bind(auth.uid, targetUid).first<{ id: string }>();

  if (!match) return err("Compatibility is only available for an existing match", 403);

  const [cached, computed] = await Promise.allSettled([
    getDB().prepare(`
      SELECT * FROM ai_compatibility_scores
      WHERE ((uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?))
      AND expires_at > ?
      ORDER BY computed_at DESC LIMIT 1
    `).bind(auth.uid, targetUid, targetUid, auth.uid, nowIso()).first<Record<string, unknown>>(),
    computeAdvancedCompatibility(auth.uid, targetUid),
  ]);

  const cachedValue = settledValue(cached);
  if (cachedValue) {
    return json({ compatibility: cachedValue, cached: true });
  }

  const compatibility = settledValue(computed) || {
    overallScore: 0,
    dimensions: {},
    personalityMatch: null,
    valuesAlignment: 0,
    lifestyleCompatibility: 0,
    communicationStyleMatch: null,
    attractionIndicators: null,
    longTermPotential: null,
  };

  const uidA = auth.uid;
  const uidB = targetUid;
  const computedAt = nowIso();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const modelVersion = "meetzo-advanced-compatibility-v2";

  await getDB().prepare(`
    INSERT INTO ai_compatibility_scores (uid_a, uid_b, overall_score, dimensions_json, personality_match, values_alignment, lifestyle_compatibility, communication_style_match, attraction_indicators, long_term_potential, model_version, computed_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid_a, uid_b) DO UPDATE SET
      overall_score = excluded.overall_score,
      dimensions_json = excluded.dimensions_json,
      personality_match = excluded.personality_match,
      values_alignment = excluded.values_alignment,
      lifestyle_compatibility = excluded.lifestyle_compatibility,
      communication_style_match = excluded.communication_style_match,
      attraction_indicators = excluded.attraction_indicators,
      long_term_potential = excluded.long_term_potential,
      model_version = excluded.model_version,
      computed_at = excluded.computed_at,
      expires_at = excluded.expires_at
  `).bind(
    uidA, uidB, compatibility.overallScore, JSON.stringify(compatibility.dimensions),
    compatibility.personalityMatch, compatibility.valuesAlignment, compatibility.lifestyleCompatibility,
    compatibility.communicationStyleMatch, compatibility.attractionIndicators, compatibility.longTermPotential,
    modelVersion, computedAt, expiresAt
  ).run();

  return json({ compatibility: { ...compatibility, uidA, uidB, modelVersion, computedAt, expiresAt }, cached: false });
}

async function computeAdvancedCompatibility(uidA: string, uidB: string): Promise<{
  overallScore: number;
  dimensions: Record<string, unknown>;
  personalityMatch: number | null;
  valuesAlignment: number;
  lifestyleCompatibility: number;
  communicationStyleMatch: number | null;
  attractionIndicators: number | null;
  longTermPotential: number | null;
}> {
  const db = getDB();
  const [profileA, profileB] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first<Record<string, unknown>>(),
  ]);

  if (!profileA || !profileB) {
    throw new Error("Profile not found");
  }

  const dimensions: Record<string, unknown> = {};

  // Enhanced lifestyle compatibility with weighted scoring
  const lifestyleFields = ['smoking', 'drinking', 'exercise', 'diet', 'chronotype', 'kids', 'politics', 'religion', 'ethnicity'];
  let lifestyleMatches = 0;
  let lifestyleTotal = 0;
  for (const field of lifestyleFields) {
    const valA = profileA[field] as string;
    const valB = profileB[field] as string;
    if (valA && valB && valA !== 'prefer_not_to_say' && valB !== 'prefer_not_to_say') {
      lifestyleTotal++;
      if (valA === valB) lifestyleMatches++;
    }
  }
  const lifestyleCompatibility = lifestyleTotal > 0 ? Math.round((lifestyleMatches / lifestyleTotal) * 100) : 50;
  dimensions.lifestyle = { score: lifestyleCompatibility, matches: lifestyleMatches, total: lifestyleTotal };

  // Interest overlap with decay factor for rare interests
  const interestsA = JSON.parse(String(profileA.interests || '[]') || '[]') as string[];
  const interestsB = JSON.parse(String(profileB.interests || '[]') || '[]') as string[];
  const sharedInterests = interestsA.filter(i => interestsB.includes(i));
  const rarityScore = sharedInterests.length > 0
    ? Math.round(100 - (sharedInterests.length * 10)) // Rare shared interests = higher score
    : 0;
  dimensions.interests = {
    score: rarityScore,
    shared: sharedInterests.length,
    totalA: interestsA.length,
    totalB: interestsB.length,
    rareInterests: sharedInterests.slice(0, 3)
  };

  // Age compatibility with 5-year tolerance tiers
  const ageA = profileA.age as number;
  const ageB = profileB.age as number;
  const ageDiff = Math.abs((ageA || 0) - (ageB || 0));
  let ageScore = 100;
  if (ageDiff > 15) ageScore = 50;
  else if (ageDiff > 10) ageScore = 75;
  else if (ageDiff > 5) ageScore = 90;
  else if (ageDiff > 2) ageScore = 95;
  dimensions.age = { score: ageScore, difference: ageDiff, tiers: ageDiff > 5 ? 'compatible' : 'ideal' };

  // Education level compatibility
  const eduA = (profileA.education as string) || '';
  const eduB = (profileB.education as string) || '';
  const educationScore = eduA && eduB
    ? (eduA === eduB ? 100 : eduA.includes(eduB) || eduB.includes(eduA) ? 75 : 50)
    : 50;
  dimensions.education = { score: educationScore, educationA: eduA, educationB: eduB };

  // Verification trust with security boost
  const verifiedA = profileA.verified === 'verified';
  const verifiedB = profileB.verified === 'verified';
  const verificationScore = (verifiedA && verifiedB) ? 95 : (verifiedA || verifiedB) ? 80 : 50;
  dimensions.verification = { score: verificationScore, bothVerified: verifiedA && verifiedB };

  // Profile completeness
  const completenessA = calculateCompleteness(profileA);
  const completenessB = calculateCompleteness(profileB);
  const completenessScore = Math.round((completenessA + completenessB) / 2);
  dimensions.completeness = { score: completenessScore, userA: completenessA, userB: completenessB };

  // Communication style inference from bio patterns
  const bioA = profileA.bio as string || '';
  const bioB = profileB.bio as string || '';
  const hasQuestionA = /\?/.test(bioA);
  const hasQuestionB = /\?/.test(bioB);
  const hasEmojiA = /[\u{1F600}-\u{1F64F}]/u.test(bioA);
  const hasEmojiB = /[\u{1F600}-\u{1F64F}]/u.test(bioB);
  const communicationScore = hasQuestionA && hasQuestionB
    ? 85
    : hasQuestionA || hasQuestionB
    ? 70
    : 50;
  dimensions.communicationStyle = { score: communicationScore, bothEngage: hasQuestionA && hasQuestionB };

  // Attraction indicators based on photo count and bio quality
  const photoCountA = interestsA.filter(p => p.startsWith('http')).length;
  const photoCountB = interestsB.filter(p => p.startsWith('http')).length;
  const attractionScore = Math.min(100, (photoCountA + photoCountB) * 25);
  dimensions.attraction = { score: attractionScore, photosA: photoCountA, photosB: photoCountB };

  // Long-term potential based on shared values and communication style
  const longTermScore = (lifestyleCompatibility * 0.4) + (educationScore * 0.3) + (communicationScore * 0.3);
  dimensions.longTerm = { score: Math.round(longTermScore), calculated: true };

  // Weighted overall score
  const measuredScores = [lifestyleCompatibility, rarityScore, ageScore, verificationScore, completenessScore, communicationScore];
  const overallScore = Math.round(measuredScores.reduce((sum, value) => sum + value, 0) / measuredScores.length);

  return {
    overallScore: Math.min(100, Math.max(0, overallScore)),
    dimensions,
    personalityMatch: null,
    valuesAlignment: lifestyleCompatibility,
    lifestyleCompatibility,
    communicationStyleMatch: communicationScore,
    attractionIndicators: attractionScore,
    longTermPotential: Math.round(longTermScore)
  };
}

function calculateCompleteness(profile: Record<string, unknown>): number {
  const checks = [
    (profile.photos as string[])?.length >= 3,
    (profile.bio as string)?.length >= 50,
    profile.verified === 'verified',
    (profile.interests as string[])?.length >= 3,
    !!(profile.location || profile.city),
    !!profile.occupation,
    !!profile.education,
    profile.height !== null && profile.height !== undefined,
    (profile.smoking as string) !== 'prefer_not_to_say',
    (profile.drinking as string) !== 'prefer_not_to_say',
    (profile.exercise as string) !== 'sometimes'
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

// ---------------------------------------------------------------------------
// Premium Profile Analytics
// ---------------------------------------------------------------------------

export async function handleGetPremiumAnalytics(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const profile = await getDB().prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid = ?")
    .bind(auth.uid).first<{ plan_tier: string; premium_status: string; premium_expires_at: string | null }>();

  if (!profile || profile.premium_status !== 'active') {
    return err("Premium analytics requires an active Premium subscription", 403);
  }

  const analytics = await getDB().prepare(`
    SELECT
      COUNT(CASE WHEN m.last_message_at IS NOT NULL THEN 1 END) AS totalMatches,
      COUNT(CASE WHEN l.from_uid = ? THEN 1 END) AS totalLikesSent,
      COUNT(DISTINCT CASE WHEN l.from_uid = ? THEN l.to_uid END) AS uniqueLikesSent,
      COUNT(CASE WHEN m2.sender_uid = ? THEN 1 END) AS totalMessagesSent,
      COUNT(DISTINCT CASE WHEN m2.sender_uid = ? THEN m2.match_id END) AS activeConversations,
      COUNT(CASE WHEN s.swiper_uid = ? AND s.action = 'super_like' THEN 1 END) AS superLikesGiven,
      COUNT(CASE WHEN s.swiper_uid = ? OR s.target_uid = ? THEN 1 END) AS totalSwipes
    FROM profiles p
    LEFT JOIN matches m ON m.users LIKE '%' || p.uid || '%'
    LEFT JOIN likes l ON l.from_uid = p.uid
    LEFT JOIN messages m2 ON m2.sender_uid = p.uid
    LEFT JOIN swipes s ON s.swiper_uid = p.uid OR s.target_uid = p.uid
    WHERE p.uid = ?
  `).bind(auth.uid, auth.uid, auth.uid, auth.uid, auth.uid, auth.uid, auth.uid, auth.uid).first<Record<string, number>>();

  const engagementScore = await calculateEngagementScore(auth.uid);

  return json({
    analytics: {
      totalMatches: analytics?.totalMatches || 0,
      totalLikesSent: analytics?.totalLikesSent || 0,
      uniqueLikesSent: analytics?.uniqueLikesSent || 0,
      totalMessagesSent: analytics?.totalMessagesSent || 0,
      activeConversations: analytics?.activeConversations || 0,
      superLikesGiven: analytics?.superLikesGiven || 0,
      totalSwipes: analytics?.totalSwipes || 0,
      engagementScore,
      profileBoostActive: engagementScore > 75,
    }
  });
}

async function calculateEngagementScore(uid: string): Promise<number> {
  const db = getDB();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [likesSent, likesReceived, messagesSent, messagesReceived, matches] = await Promise.all([
    db.prepare("SELECT COUNT(*) as cnt FROM likes WHERE from_uid = ? AND created_at >= ?").bind(uid, thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM likes WHERE to_uid = ? AND created_at >= ?").bind(uid, thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM messages WHERE sender_uid = ? AND timestamp >= ?").bind(uid, thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM messages WHERE match_id IN (SELECT id FROM matches WHERE users LIKE ?) AND sender_uid != ? AND timestamp >= ?")
      .bind(`%"${uid}"%`, uid, thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM matches WHERE users LIKE ? AND last_message_at >= ?").bind(`%"${uid}"%`, thirtyDaysAgo).first<{ cnt: number }>(),
  ]);

  const score = Math.min(100,
    ((likesSent?.cnt || 0) * 2) +
    ((likesReceived?.cnt || 0) * 3) +
    ((messagesSent?.cnt || 0) * 5) +
    ((messagesReceived?.cnt || 0) * 8) +
    ((matches?.cnt || 0) * 10)
  );

  return Math.round(score);
}

// ---------------------------------------------------------------------------
// Advanced Discovery & Recommendations
// ---------------------------------------------------------------------------

export async function handleGetDiscoveryRecommendations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const limit = Math.min(50, Number(c.req.query("limit") || 20));
  const excludeUid = c.req.query("exclude_uid");

  const recommendations = await getDB().prepare(`
    SELECT p.uid, p.full_name, p.age, p.bio, p.interests, p.photos, p.verified,
           p.plan_tier,
           CAST(JSON_LENGTH(p.interests) AS REAL) as interest_count,
           ABS(p.age - ?) as age_diff,
           CASE WHEN p.incognito = 0 AND p.moderation_status = 'clear' THEN 1 ELSE 0 END as visible
    FROM profiles p
    WHERE p.uid != ?
      AND p.uid != ?
      AND p.incognito = 0
      AND p.moderation_status = 'clear'
      AND ABS(p.age - ?) BETWEEN ? AND ?
      AND p.location = ?
    ORDER BY RANDOM()
    LIMIT ?
  `).bind(
    auth.uid, auth.uid, excludeUid || '', auth.uid,
    Number(process.env.DISCOVERY_AGE_MIN) || 18,
    Number(process.env.DISCOVERY_AGE_MAX) || 80,
    process.env.DISCOVERY_LOCATION || ''
  ).all<Record<string, unknown>>();

  return json({ recommendations: recommendations.results || [] });
}

// ---------------------------------------------------------------------------
// Virtual Gift System
// ---------------------------------------------------------------------------

export async function handleSendVirtualGift(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as {
    recipientUid: string;
    giftId: string;
    message?: string;
  };

  const { recipientUid, giftId, message } = body;

  if (!recipientUid || !giftId) return err("recipientUid and giftId are required", 400);
  if (recipientUid === auth.uid) return err("Cannot send gifts to yourself", 400);

  const db = getDB();

  // Verify match exists
  const match = await db.prepare(`
    SELECT id FROM matches
    WHERE users LIKE '%' || ? || '%' AND users LIKE '%' || ? || '%'
  `).bind(auth.uid, recipientUid).first<{ id: string }>();

  if (!match) return err("Cannot send gifts to non-matches", 403);

  // Verify gift exists and is purchasable
  const gift = await db.prepare("SELECT * FROM virtual_gifts WHERE id = ? AND is_active = 1").bind(giftId).first<Record<string, unknown>>();
  if (!gift) return err("Gift not found", 404);

  // Verify wallet has enough gems
  const wallet = await db.prepare("SELECT gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ gems_balance: number }>();
  const gemPrice = Number(gift.gem_price || gift.coin_price || 0);
  if (!wallet || wallet.gems_balance < gemPrice) return err("Insufficient gems", 402);

  // Deduct gems
  await db.prepare("UPDATE user_wallets SET gems_balance = gems_balance - ?, total_gems_spent = total_gems_spent + ? WHERE uid = ? AND gems_balance >= ?")
    .bind(gemPrice, gemPrice, auth.uid, gemPrice).run();

  // Record transaction
  await db.prepare(`
    INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
    VALUES (?, 'spend', 'gems', ?, ?, ?, 'Virtual gift', ?, 'gift', ?)
  `).bind(crypto.randomUUID(), -gemPrice, 0, `Sent ${gift.name} to ${recipientUid}`, `gift:${giftId}`, nowIso()).run();

  // Add to recipient's inventory
  await db.prepare(`
    INSERT INTO user_virtual_gift_inventory (uid, gift_id, quantity, created_at, updated_at)
    VALUES (?, ?, 1, ?, ?)
    ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = quantity + 1, updated_at = excluded.updated_at
  `).bind(recipientUid, giftId, nowIso(), nowIso()).run();

  // Record gift send
  await db.prepare(`
    INSERT INTO virtual_gifts_sent (id, sender_uid, recipient_uid, gift_id, message, match_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), auth.uid, recipientUid, giftId, message || null, match.id, nowIso()).run();

  // Create notification
  await db.prepare(`
    INSERT INTO notifications (id, uid, category, kind, title, body, url, created_at)
    VALUES (?, ?, 'social', 'gift_received', ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), recipientUid, `Received a gift from you`, `${gift.name} from a match`, `/gifts`, nowIso()).run();

  return json({ ok: true, giftId });
}

// ---------------------------------------------------------------------------
// Event Discovery & Check-ins
// ---------------------------------------------------------------------------

export async function handleGetEvents(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const nearLocation = c.req.query("near_location");

  const now = nowIso();

  let sql = `
    SELECT e.*, COUNT(DISTINCT ec.uid) as rsvp_count
    FROM ecosystem_events e
    LEFT JOIN event_checkins ec ON ec.event_id = e.id
    WHERE e.is_active = 1 AND e.starts_at > ?
  `;
  const params: unknown[] = [now];

  if (category) {
    sql += " AND e.category = ?";
    params.push(category);
  }

  if (nearLocation) {
    sql += " AND e.location LIKE ?";
    params.push(`%${nearLocation}%`);
  }

  sql += " GROUP BY e.id ORDER BY e.starts_at ASC";

  const events = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json({ events: events.results || [] });
}

export async function handleEventCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { eventId: string; location?: string };
  const { eventId, location } = body;

  if (!eventId) return err("eventId is required", 400);

  const db = getDB();
  const now = new Date().toISOString();

  // Verify event exists and is active
  const event = await db.prepare(`
    SELECT id, starts_at, ends_at, is_active FROM ecosystem_events WHERE id = ?
  `).bind(eventId).first<Record<string, unknown>>();

  if (!event || !event.is_active || new Date(event.starts_at as string).getTime() > Date.now() || new Date(event.ends_at as string).getTime() < Date.now()) {
    return err("Event not found or not active", 404);
  }

  // Check if already checked in today
  const today = now.slice(0, 10);
  const existingCheckin = await db.prepare(`
    SELECT id FROM event_checkins WHERE uid = ? AND event_id = ? AND created_at >= ?
  `).bind(auth.uid, eventId, `${today}T00:00:00.000Z`).first<{ id: string }>();

  if (existingCheckin) return err("Already checked in today", 409);

  // Record checkin
  const checkinId = crypto.randomUUID();
  await db.prepare(`
    INSERT INTO event_checkins (id, uid, event_id, location, created_at)
    VALUES (?, ?, ?, ?, ?)
  `).bind(checkinId, auth.uid, eventId, location || null, now).run();

  // Grant XP for checkin
  await grantXP(auth.uid, 10);

  // Create notification for host if event has limited capacity
  const capacityCheck = await db.prepare("SELECT max_attendees FROM ecosystem_events WHERE id = ?").bind(eventId).first<{ max_attendees: number | null }>();
  if (capacityCheck?.max_attendees) {
    const eventOwner = await db.prepare("SELECT uid FROM ecosystem_events WHERE id = ?").bind(eventId).first<{ uid: string }>();
    if (eventOwner?.uid !== auth.uid) {
      await db.prepare(`
        INSERT INTO notifications (id, uid, category, kind, title, body, created_at)
        VALUES (?, ?, 'events', 'event_checkin', ?, ?, ?)
      `).bind(crypto.randomUUID(), eventOwner.uid, `New checkin at your event`, `A new member checked in`, now).run();
    }
  }

  return json({ ok: true, checkinId });
}

// ---------------------------------------------------------------------------
// Social Connections Network
// ---------------------------------------------------------------------------

export async function handleGetMutualConnections(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid");
  if (!targetUid) return err("uid required", 400);

  // Get mutual connections via shared matches
  const mutualMatches = await getDB().prepare(`
    SELECT m.id as match_id, m.users, m.last_message_at
    FROM matches m
    WHERE m.users LIKE '%' || ? || '%'
      AND m.users LIKE '%' || ? || '%'
      AND m.id NOT IN (SELECT id FROM matches WHERE users LIKE '%' || ? || '%' OR users LIKE '%' || ? || '%')
    ORDER BY m.last_message_at DESC
    LIMIT 20
  `).bind(auth.uid, targetUid, auth.uid, targetUid).all<Record<string, unknown>>();

  return json({
    mutualMatches: mutualMatches.results || [],
    count: (mutualMatches.results || []).length
  });
}

// ---------------------------------------------------------------------------
// Admin Analytics Dashboard
// ---------------------------------------------------------------------------

export async function handleGetAdminAnalytics(c: Ctx): Promise<Response> {
  const admin = await requireAdminAccess(c, "viewer");
  if (!admin) return err("Admin access required", 403);

  const db = getDB();
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    totalUsers,
    newUsers30d,
    activeUsers7d,
    totalMatches,
    totalMessages,
    revenue30d,
    churnRate,
    engagementMetrics
  ] = await Promise.allSettled([
    db.prepare("SELECT COUNT(*) as cnt FROM profiles").first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM profiles WHERE created_at >= ?").bind(thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(DISTINCT uid) as cnt FROM login_logs WHERE created_at >= ?").bind(sevenDaysAgo).first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM matches").first<{ cnt: number }>(),
    db.prepare("SELECT COUNT(*) as cnt FROM messages WHERE timestamp >= ?").bind(sevenDaysAgo).first<{ cnt: number }>(),
    db.prepare(`
      SELECT SUM(amount) as total
      FROM payments
      WHERE status = 'captured'
      AND created_at >= ?
      AND provider = 'razorpay'
    `).bind(thirtyDaysAgo).first<{ total: number }>(),
    db.prepare(`
      SELECT COUNT(*) as cnt
      FROM profiles
      WHERE last_seen_at < ? AND created_at < ?
    `).bind(thirtyDaysAgo, thirtyDaysAgo).first<{ cnt: number }>(),
    db.prepare(`
      SELECT 
        COUNT(CASE WHEN m.last_message_at >= ? THEN 1 END) as active_matches,
        COUNT(CASE WHEN l.created_at >= ? THEN 1 END) as daily_likes,
        COUNT(CASE WHEN msg.timestamp >= ? THEN 1 END) as daily_messages
      FROM profiles p
      LEFT JOIN matches m ON m.users LIKE '%' || p.uid || '%'
      LEFT JOIN likes l ON l.from_uid = p.uid
      LEFT JOIN messages msg ON msg.sender_uid = p.uid
    `).bind(sevenDaysAgo, sevenDaysAgo, sevenDaysAgo).first<Record<string, number>>(),
  ]);

  const totalUsersValue = settledValue(totalUsers);
  const newUsers30dValue = settledValue(newUsers30d);
  const activeUsers7dValue = settledValue(activeUsers7d);
  const totalMatchesValue = settledValue(totalMatches);
  const totalMessagesValue = settledValue(totalMessages);
  const revenue30dValue = settledValue(revenue30d);
  const churnRateValue = settledValue(churnRate);
  const engagementMetricsValue = settledValue(engagementMetrics);
  const userBase = totalUsersValue?.cnt || 0;
  const churn = churnRateValue ? (churnRateValue.cnt / Math.max(userBase, 1)) * 100 : 0;

  return json({
    overview: {
      totalUsers: userBase,
      newUsers30d: newUsers30dValue?.cnt || 0,
      activeUsers7d: activeUsers7dValue?.cnt || 0,
      totalMatches: totalMatchesValue?.cnt || 0,
      totalMessages: totalMessagesValue?.cnt || 0,
      revenue30d: revenue30dValue?.total || 0,
      churnRate: Math.round(churn * 100) / 100
    },
    engagement: {
      activeMatches: engagementMetricsValue?.active_matches || 0,
      dailyLikes: engagementMetricsValue?.daily_likes || 0,
      dailyMessages: engagementMetricsValue?.daily_messages || 0
    }
  });
}

// ---------------------------------------------------------------------------
// Data Portability - Enhanced Export
// ---------------------------------------------------------------------------

export async function handleGetEnhancedExport(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();

  const exportId = crypto.randomUUID();
  const now = nowIso();

  // Record export request
  await db.prepare(`
    INSERT INTO data_exports (id, uid, export_type, status, requested_at)
    VALUES (?, ?, 'enhanced', 'pending', ?)
  `).bind(exportId, auth.uid, now).run();

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  const [matches, messages, swipes, likes, compliments, blocks, reports, payments, activities] = await Promise.all([
    db.prepare("SELECT * FROM matches WHERE users LIKE ? ORDER BY created_at DESC").bind(`%"${auth.uid}"%`).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?) ORDER BY timestamp DESC LIMIT 10000")
      .bind(auth.uid, `%"${auth.uid}"%`).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM swipes WHERE swiper_uid = ? OR target_uid = ? ORDER BY created_at DESC").bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM likes WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC").bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC").bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM blocks WHERE blocker_uid = ? OR blocked_uid = ?").bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT * FROM reports WHERE reporter_uid = ? OR reported_uid = ?").bind(auth.uid, auth.uid).all<Record<string, unknown>>(),
    db.prepare("SELECT id, order_id, status, created_at, paid_at, amount, plan_id FROM payments WHERE uid = ? ORDER BY created_at DESC").bind(auth.uid).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT ga.action, COUNT(*) as count
      FROM gamification_activity_events ga
      WHERE ga.uid = ?
      GROUP BY ga.action
    `).bind(auth.uid).all<Record<string, unknown>>(),
  ]);

  const exportData = {
    exportId,
    exportedAt: now,
    profile: {
      uid: profile?.uid,
      fullName: profile?.full_name,
      age: profile?.age,
      gender: profile?.gender,
      lookingFor: profile?.looking_for,
      bio: profile?.bio,
      location: profile?.location,
      city: profile?.city,
      occupation: profile?.occupation,
      education: profile?.education,
      interests: JSON.parse(String(profile?.interests || '[]')),
      photos: JSON.parse(String(profile?.photos || '[]')),
      verified: profile?.verified,
      planTier: profile?.plan_tier,
      premiumStatus: profile?.premium_status,
      premiumExpiresAt: profile?.premium_expires_at,
      createdAt: profile?.created_at,
      updatedAt: profile?.updated_at,
    },
    statistics: {
      matchesCount: matches.results?.length || 0,
      messagesCount: messages.results?.length || 0,
      swipesCount: swipes.results?.length || 0,
      likesCount: likes.results?.length || 0,
      complimentsCount: compliments.results?.length || 0,
      blocksCount: blocks.results?.length || 0,
      reportsCount: reports.results?.length || 0,
      paymentsCount: payments.results?.length || 0,
    },
    data: {
      matches: matches.results || [],
      messages: messages.results || [],
      swipes: swipes.results || [],
      likes: likes.results || [],
      compliments: compliments.results || [],
      blocks: blocks.results || [],
      reports: reports.results || [],
      payments: payments.results || [],
      activitySummary: activities.results || [],
    }
  };

  // Update export status
  await db.prepare("UPDATE data_exports SET status = 'completed', exported_at = ?, data_size = ? WHERE id = ?")
    .bind(now, JSON.stringify(exportData).length, exportId).run();

  return json({ exportId, data: exportData });
}

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

async function grantXP(uid: string, amount: number): Promise<void> {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  const db = getDB();
  const stamp = nowIso();

  await db.prepare(`
    UPDATE user_streaks
    SET total_xp = total_xp + ?, level = CASE WHEN (total_xp + ?) >= xp_to_next_level THEN level + 1 ELSE level END,
        xp_to_next_level = CASE WHEN (total_xp + ?) >= xp_to_next_level THEN CAST(xp_to_next_level * 1.5 AS INTEGER) ELSE xp_to_next_level END,
        updated_at = ?
    WHERE uid = ?
  `).bind(amount, amount, amount, stamp, uid).run();
}

function isSupportedRewardType(type: string): boolean {
  return ['profile_boost', 'super_likes', 'coins', 'gems', 'premium_time', 'virtual_gift'].includes(type);
}

async function validateRewardConfiguration(type: string, data: Record<string, unknown>): Promise<{ message: string; status: number } | null> {
  if (type === 'profile_boost' && typeof data.durationHours !== 'number') return { message: "profile_boost requires durationHours", status: 400 };
  if (type === 'virtual_gift' && typeof data.gifId !== 'string') return { message: "virtual_gift requires giftId", status: 400 };
  return null;
}

async function grantReward(uid: string, type: string, data: Record<string, unknown>): Promise<void> {
  const db = getDB();

  if (type === 'super_likes' && typeof data.count === 'number') {
    await db.prepare("UPDATE profiles SET super_likes_remaining = COALESCE(super_likes_remaining, 0) + ? WHERE uid = ?")
      .bind(data.count, uid).run();
  } else if (type === 'profile_boost' && typeof data.durationHours === 'number') {
    const hours = Math.min(data.durationHours as number, 168);
    await db.prepare("UPDATE profiles SET boost_active = 1, boost_expires_at = datetime('now', '+' || ? || ' hours') WHERE uid = ?")
      .bind(`${hours}`, uid).run();
  } else if (type === 'coins' && typeof data.amount === 'number') {
    await db.prepare("UPDATE user_wallets SET coins_balance = coins_balance + ? WHERE uid = ?")
      .bind(data.amount, uid).run();
  } else if (type === 'gems' && typeof data.amount === 'number') {
    await db.prepare("UPDATE user_wallets SET gems_balance = gems_balance + ? WHERE uid = ?")
      .bind(data.amount, uid).run();
  } else if (type === 'virtual_gift' && typeof data.gifId === 'string') {
    await db.prepare(`
      INSERT INTO user_virtual_gift_inventory (uid, gift_id, quantity, created_at, updated_at)
      VALUES (?, ?, 1, ?, ?)
      ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = quantity + 1, updated_at = excluded.updated_at
    `).bind(uid, data.gifId, nowIso(), nowIso()).run();
  }
}

async function ensureUserWallet(uid: string): Promise<void> {
  const db = getDB();
  const exists = await db.prepare("SELECT 1 FROM user_wallets WHERE uid = ?").bind(uid).first();
  if (!exists) {
    await db.prepare(`
      INSERT INTO user_wallets (uid, coins_balance, gems_balance, daily_bonus_streak, last_daily_bonus_at, total_coins_spent, total_gems_spent, updated_at)
      VALUES (?, 50, 0, 0, NULL, 0, 0, ?)
    `).bind(uid, nowIso()).run();
  }
}

async function ensureUserStreaks(uid: string): Promise<void> {
  const db = getDB();
  const exists = await db.prepare("SELECT 1 FROM user_streaks WHERE uid = ?").bind(uid).first();
  if (!exists) {
    await db.prepare(`
      INSERT INTO user_streaks (uid, login_streak, login_streak_best, swipe_streak, swipe_streak_best, chat_streak, chat_streak_best, match_streak, match_streak_best, event_streak, event_streak_best, total_xp, level, xp_to_next_level, updated_at)
      VALUES (?, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1000, ?)
    `).bind(uid, nowIso()).run();
  }
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAdvancedEcosystemRoutes(app: any): void {
  // Advanced Compatibility
  app.get("/api/advanced/compatibility", handleGetAdvancedCompatibility);

  // Premium Analytics
  app.get("/api/premium/analytics", handleGetPremiumAnalytics);

  // Discovery Recommendations
  app.get("/api/discovery/recommendations", handleGetDiscoveryRecommendations);

  // Virtual Gift System
  app.post("/api/gifts/send", handleSendVirtualGift);

  // Event System
  app.get("/api/events", handleGetEvents);
  app.post("/api/events/checkin", handleEventCheckin);

  // Social Connections
  app.get("/api/social/mutual-connections", handleGetMutualConnections);

  // Admin Analytics
  app.get("/api/admin/analytics/dashboard", handleGetAdminAnalytics);

  // Enhanced Data Export
  app.get("/api/profile/export/enhanced", handleGetEnhancedExport);
}
