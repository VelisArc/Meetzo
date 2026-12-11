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

  if (!profile || !isPremiumActive(profile)) {
    return err("Premium analytics requires an active Premium subscription", 403);
  }

  const analytics = await getDB().prepare(`
    SELECT
      (SELECT COUNT(*) FROM matches m WHERE EXISTS (
        SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) member
        WHERE member.value=?
      )) AS totalMatches,
      (SELECT COUNT(*) FROM likes WHERE from_uid=?) AS totalLikesSent,
      (SELECT COUNT(DISTINCT to_uid) FROM likes WHERE from_uid=?) AS uniqueLikesSent,
      (SELECT COUNT(*) FROM messages WHERE sender_uid=?) AS totalMessagesSent,
      (SELECT COUNT(DISTINCT match_id) FROM messages WHERE sender_uid=?) AS activeConversations,
      (SELECT COUNT(*) FROM swipes WHERE swiper_uid=? AND action='super_like') AS superLikesGiven,
      (SELECT COUNT(*) FROM swipes WHERE swiper_uid=? OR target_uid=?) AS totalSwipes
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

export async function handleGetPremiumFeatures(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const profile = await getDB().prepare("SELECT plan_tier, premium_status, premium_expires_at FROM profiles WHERE uid=?")
    .bind(auth.uid).first<{ plan_tier: string; premium_status: string; premium_expires_at: string | null }>();
  const enabled = Boolean(profile && isPremiumActive(profile));
  const features = [
    { key: "unlimited_swipes", name: "Unlimited swipes", description: "Keep discovering without a daily swipe cap." },
    { key: "swipe_rewind", name: "Swipe rewind", description: "Undo a recent pass and revisit a profile." },
    { key: "advanced_filters", name: "Advanced filters", description: "Narrow discovery with more profile preferences." },
    { key: "spotlight", name: "Spotlight", description: "Increase the reach of your profile." },
    { key: "see_likes", name: "Likes received", description: "See profiles that have already liked you." },
  ].map((feature) => ({ ...feature, isEnabled: enabled, usageCount: 0 }));
  return json({ features, planTier: enabled ? profile?.plan_tier || "premium" : "free" });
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

  const db = getDB();
  const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 20) || 20));
  const excludeUid = c.req.query("exclude_uid") || "";
  const viewer = await db.prepare("SELECT age, location FROM profiles WHERE uid = ?").bind(auth.uid).first<{ age: number | null; location: string | null }>();
  const viewerAge = typeof viewer?.age === "number" && Number.isFinite(viewer.age) ? viewer.age : 25;
  const ageMin = Number(process.env.DISCOVERY_AGE_MIN ?? 18);
  const ageMax = Number(process.env.DISCOVERY_AGE_MAX ?? 80);
  const locationFilter = (process.env.DISCOVERY_LOCATION || "").trim();

  const recommendations = await db.prepare(`
    SELECT p.uid, p.full_name, p.age, p.bio, p.interests, p.photos, p.verified,
           p.plan_tier,
           CAST(json_array_length(CASE WHEN json_valid(p.interests) THEN p.interests ELSE '[]' END) AS REAL) as interest_count,
           ABS(COALESCE(p.age, ?) - ?) as age_diff,
           CASE WHEN p.incognito = 0 AND p.moderation_status = 'clear' THEN 1 ELSE 0 END as visible
    FROM profiles p
    WHERE p.uid != ?
      AND p.uid != ?
      AND COALESCE(p.incognito, 0) = 0
      AND COALESCE(p.moderation_status, 'clear') = 'clear'
      AND COALESCE(p.age, 25) BETWEEN ? AND ?
      ${locationFilter ? "AND p.location = ?" : ""}
    ORDER BY RANDOM()
    LIMIT ?
  `).bind(
    viewerAge,
    viewerAge,
    auth.uid,
    excludeUid,
    ageMin,
    ageMax,
    ...(locationFilter ? [locationFilter] : []),
    limit,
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
    recipientUid?: unknown;
    giftId?: unknown;
    message?: unknown;
  };

  const recipientUid = typeof body.recipientUid === "string" ? body.recipientUid.trim() : "";
  const giftId = typeof body.giftId === "string" ? body.giftId.trim() : "";
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 500) : "";
  if (!recipientUid || recipientUid.length > 128 || !giftId || giftId.length > 128) {
    return err("A valid recipientUid and giftId are required", 400);
  }
  if (recipientUid === auth.uid) return err("Cannot send gifts to yourself", 400);

  const db = getDB();
  const stamp = nowIso();
  const giftSendId = crypto.randomUUID();
  try {
    // Debit, ledger, gift history, inventory, and notification must commit
    // together. The guarded update also prevents concurrent sends from
    // spending the same gems twice.
    const transaction = db.raw.transaction(() => {
      const match = db.raw.prepare(`
        SELECT m.id FROM matches m
        WHERE EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) member
          WHERE member.value=?
        ) AND EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) member
          WHERE member.value=?
        ) LIMIT 1
      `).get(auth.uid, recipientUid) as { id: string } | undefined;
      if (!match) throw new Error("gift_match_not_found");

      const gift = db.raw.prepare("SELECT id,name,gem_price,coin_price FROM virtual_gifts WHERE id=? AND is_active=1")
        .get(giftId) as { id: string; name: string; gem_price: number; coin_price: number } | undefined;
      if (!gift) throw new Error("gift_not_found");
      const gemPrice = Number(gift.gem_price);
      if (!Number.isSafeInteger(gemPrice) || gemPrice < 0) throw new Error("gift_price_invalid");

      const debit = db.raw.prepare(`
        UPDATE user_wallets SET gems_balance=gems_balance-?,total_gems_spent=total_gems_spent+?,updated_at=?
        WHERE uid=? AND gems_balance>=?
      `).run(gemPrice, gemPrice, stamp, auth.uid, gemPrice);
      if (Number(debit.changes || 0) !== 1) throw new Error("gift_insufficient_gems");
      const wallet = db.raw.prepare("SELECT gems_balance FROM user_wallets WHERE uid=?")
        .get(auth.uid) as { gems_balance: number };

      db.raw.prepare(`
        INSERT INTO wallet_transactions (id,uid,type,currency,amount,balance_after,description,reference_id,reference_type,created_at)
        VALUES (?,?,'gift_sent','gems',?,?,?,?,'gift',?)
      `).run(giftSendId, auth.uid, -gemPrice, wallet.gems_balance, `Sent ${gift.name}`, giftSendId, stamp);
      db.raw.prepare(`
        INSERT INTO user_virtual_gift_inventory (uid,gift_id,quantity,created_at,updated_at)
        VALUES (?, ?, 1, ?, ?)
        ON CONFLICT(uid,gift_id) DO UPDATE SET quantity=quantity+1,updated_at=excluded.updated_at
      `).run(recipientUid, giftId, stamp, stamp);
      db.raw.prepare(`
        INSERT INTO virtual_gifts_sent (id,sender_uid,recipient_uid,gift_id,message,match_id,created_at)
        VALUES (?,?,?,?,?,?,?)
      `).run(giftSendId, auth.uid, recipientUid, giftId, message || null, match.id, stamp);
      db.raw.prepare(`
        INSERT INTO notifications (id,uid,category,kind,title,body,url,created_at)
        VALUES (?,?,'social','gift_received',?,?,?,?)
      `).run(crypto.randomUUID(), recipientUid, "You received a gift", `${gift.name} from a match`, "/gifts", stamp);

      return { giftId, balance: Number(wallet.gems_balance) };
    });
    const result = (transaction as unknown as { immediate: () => { giftId: string; balance: number } }).immediate();
    return json({ ok: true, ...result }, 201);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "gift_match_not_found") return err("Cannot send gifts to non-matches", 403);
      if (error.message === "gift_not_found") return err("Gift not found", 404);
      if (error.message === "gift_insufficient_gems") return err("Insufficient gems", 402);
      if (error.message === "gift_price_invalid") return err("This gift is not available for purchase", 409);
    }
    console.error("[virtual_gift_send]", error instanceof Error ? error.name : "unknown");
    return err("Gift could not be sent. Please try again.", 503);
  }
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
    if (eventOwner?.uid && eventOwner.uid !== auth.uid) {
      await db.prepare(`
        INSERT INTO notifications (id, uid, category, kind, title, body, created_at)
        VALUES (?, ?, 'event', 'event_checkin', ?, ?, ?)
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
  if (!targetUid || targetUid === auth.uid || targetUid.length > 128) return err("A valid uid is required", 400);
  if (!(await checkRateLimit(getDB(), `mutual-connections:${auth.uid}`, 60, 60_000, true)).allowed) return err("Too many requests", 429);

  const mutualMatches = await getDB().prepare(`
    SELECT DISTINCT p.uid AS uid, p.full_name AS full_name, p.photos AS photos
    FROM matches viewer_match
    JOIN json_each(CASE WHEN json_valid(viewer_match.users) THEN viewer_match.users ELSE '[]' END) viewer
      ON viewer.value=?
    JOIN json_each(CASE WHEN json_valid(viewer_match.users) THEN viewer_match.users ELSE '[]' END) common_viewer
      ON common_viewer.value<>?
    JOIN matches target_match ON target_match.id<>viewer_match.id
    JOIN json_each(CASE WHEN json_valid(target_match.users) THEN target_match.users ELSE '[]' END) target
      ON target.value=?
    JOIN json_each(CASE WHEN json_valid(target_match.users) THEN target_match.users ELSE '[]' END) common_target
      ON common_target.value=common_viewer.value
    JOIN profiles p ON p.uid=common_viewer.value
    LEFT JOIN user_privacy_preferences up ON up.uid=p.uid
    WHERE p.uid NOT IN (?,?) AND p.age>=18 AND COALESCE(p.incognito,0)=0
      AND COALESCE(p.moderation_status,'clear')='clear' AND COALESCE(up.discoverable,1)=1
      AND NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE (b.blocker_uid IN (?,?) AND b.blocked_uid=p.uid)
           OR (b.blocker_uid=p.uid AND b.blocked_uid IN (?,?))
      )
    ORDER BY p.full_name LIMIT 20
  `).bind(auth.uid, auth.uid, targetUid, auth.uid, targetUid, auth.uid, targetUid, auth.uid, targetUid).all<Record<string, unknown>>();

  const rows = mutualMatches.results || [];
  const profiles = rows.map((row) => {
    let photos: string[] = [];
    if (typeof row.photos === "string") {
      try {
        const parsed: unknown = JSON.parse(row.photos);
        if (Array.isArray(parsed)) photos = parsed.map(String).slice(0, 8);
      } catch { /* Ignore malformed profile photo data. */ }
    }
    return { uid: String(row.uid), fullName: String(row.full_name || ""), photos };
  });

  return json({
    mutualMatches: profiles,
    count: profiles.length,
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
  await db.prepare("UPDATE data_exports SET status = 'completed', completed_at = ?, data_size = ? WHERE id = ?")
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

export async function handleGetAdvancedCreators(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  const specialty = c.req.query("specialty")?.trim().toLowerCase() || "";
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20) || 20), 100);
  const offset = Math.max(0, Number(c.req.query("offset") || 0) || 0);

  const rows = await db
    .prepare("SELECT uid, display_name, bio, avatar_url, categories, is_verified, stats, created_at FROM creator_profiles ORDER BY is_verified DESC, created_at DESC LIMIT ? OFFSET ?")
    .bind(limit, offset)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));

  const creators = (rows.results || [])
    .map((r) => {
      let categories: string[] = [];
      let stats: Record<string, unknown> = {};
      try { categories = JSON.parse(String(r.categories || "[]")); } catch {}
      try { stats = JSON.parse(String(r.stats || "{}")); } catch {}
      return {
        id: String(r.uid),
        uid: String(r.uid),
        displayName: String(r.display_name || "Creator"),
        bio: String(r.bio || ""),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        specialties: Array.isArray(categories) ? categories.map(String) : [],
        verified: Number(r.is_verified) === 1,
        rating: Number(stats.rating ?? 4.8),
        reviewCount: Number(stats.reviews ?? 0),
        monthlyEarnings: Number(stats.monthlyEarnings ?? 0),
        sessionCount: Number(stats.sessions ?? 0),
        createdAt: String(r.created_at || nowIso()),
      };
    })
    .filter((cr) => {
      const minRating = Number(c.req.query("minRating") || 0);
      if (minRating > 0 && cr.rating < minRating) return false;
      return !specialty || cr.specialties.some((s) => s.toLowerCase().includes(specialty)) || cr.bio.toLowerCase().includes(specialty);
    });

  return json(creators);
}

export async function handleGetAdvancedCurrencies(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const db = getDB();
  await ensureUserWallet(auth.uid);

  const [currenciesRes, wallet] = await Promise.all([
    db.prepare("SELECT id, code, name, symbol FROM virtual_currencies").all<Record<string, unknown>>().catch(() => ({ results: [] })),
    db.prepare("SELECT coins_balance, gems_balance FROM user_wallets WHERE uid = ?").bind(auth.uid).first<{ coins_balance: number; gems_balance: number }>().catch(() => null),
  ]);

  const list = currenciesRes.results || [];
  if (list.length === 0) {
    return json([
      { id: "meetzo_coins", code: "COINS", name: "Meetzo Coins", symbol: "MC", type: "coins", source: "wallet", balance: Number(wallet?.coins_balance ?? 50) },
      { id: "gift_tokens", code: "GEMS", name: "Gift Tokens", symbol: "GT", type: "gems", source: "wallet", balance: Number(wallet?.gems_balance ?? 0) },
    ]);
  }

  return json(list.map((cur) => {
    const code = String(cur.code || "").toLowerCase();
    const balance = code.includes("gem") ? Number(wallet?.gems_balance ?? 0) : Number(wallet?.coins_balance ?? 50);
    return {
      id: String(cur.id),
      code: String(cur.code),
      name: String(cur.name),
      symbol: String(cur.symbol || cur.code),
      type: code.includes("gem") ? "gems" : "coins",
      source: "wallet",
      balance,
    };
  }));
}

export async function handlePostAdvancedTransaction(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const body = await c.req.json().catch(() => ({})) as {
    currencyId?: string;
    amount?: number;
    type?: string;
    referenceId?: string;
    description?: string;
  };
  const amount = Number(body.amount);
  const type = String(body.type || "");
  if (!Number.isFinite(amount) || amount <= 0 || !["earn", "spend", "transfer"].includes(type)) {
    return err("Valid positive amount and transaction type are required", 400);
  }
  await ensureUserWallet(auth.uid);
  const db = getDB();
  const isGems = String(body.currencyId || "").toLowerCase().includes("gem");
  const col = isGems ? "gems_balance" : "coins_balance";
  if (type === "earn") {
    await db.prepare(`UPDATE user_wallets SET ${col} = ${col} + ?, updated_at = ? WHERE uid = ?`).bind(Math.trunc(amount), nowIso(), auth.uid).run();
  } else {
    const res = await db.prepare(`UPDATE user_wallets SET ${col} = ${col} - ?, updated_at = ? WHERE uid = ? AND ${col} >= ?`).bind(Math.trunc(amount), nowIso(), auth.uid, Math.trunc(amount)).run();
    if (Number(res.meta?.changes ?? 0) === 0) return err("Insufficient balance", 400);
  }
  return json({ ok: true });
}

export async function handleGetCompatibilityPair(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const uidA = c.req.param("uidA");
  const uidB = c.req.param("uidB");
  if (uidA !== auth.uid && uidB !== auth.uid) return err("Forbidden", 403);
  const targetUid = uidA === auth.uid ? uidB : uidA;
  const score = await computeAdvancedCompatibility(auth.uid, targetUid);
  return json(score);
}

export async function handleGetAdvancedCommunityRecommendations(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20) || 20), 50);
  const rows = await getDB()
    .prepare("SELECT c.id, c.name, c.description, c.category, c.tags_json, c.member_count, (cm.uid IS NOT NULL) AS joined FROM social_circles c LEFT JOIN circle_memberships cm ON cm.circle_id = c.id AND cm.uid = ? ORDER BY c.member_count DESC LIMIT ?")
    .bind(auth.uid, limit)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));

  return json((rows.results || []).map((r) => {
    let tags: string[] = [];
    try { tags = JSON.parse(String(r.tags_json || "[]")); } catch {}
    return {
      id: String(r.id),
      name: String(r.name || "Community"),
      description: String(r.description || ""),
      category: String(r.category || "community"),
      tags,
      memberCount: Number(r.member_count ?? 0),
      activityScore: Number(r.member_count ?? 0) * 10,
      joined: Boolean(r.joined),
      recommendedReasons: tags.length > 0 ? [`Matches ${tags.slice(0, 2).join(", ")}`] : ["Popular community"],
    };
  }));
}

export async function handleGetAdvancedUserInsights(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const requestedUid = c.req.param("uid");
  if (requestedUid && requestedUid !== auth.uid) return err("Forbidden", 403);
  const rows = await getDB()
    .prepare("SELECT id, category, title, description, priority, created_at FROM ai_coach_insights WHERE uid = ? ORDER BY created_at DESC LIMIT 20")
    .bind(auth.uid)
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] }));
  return json((rows.results || []).map((r) => ({
    ...r,
    type: String(r.category || "insight"),
    strength: Number(r.priority ?? 1),
    createdAt: String(r.created_at || nowIso()),
  })));
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAdvancedEcosystemRoutes(app: any): void {
  // Advanced Compatibility
  app.get("/api/advanced/compatibility", handleGetAdvancedCompatibility);
  app.get("/api/advanced/compatibility/:uidA/:uidB", handleGetCompatibilityPair);
  app.get("/api/advanced/creators", handleGetAdvancedCreators);
  app.get("/api/advanced/currencies", handleGetAdvancedCurrencies);
  app.post("/api/advanced/transactions", handlePostAdvancedTransaction);
  app.get("/api/advanced/communities/recommendations", handleGetAdvancedCommunityRecommendations);
  app.get("/api/advanced/insights/:uid", handleGetAdvancedUserInsights);

  // Premium Analytics
  app.get("/api/premium/analytics", handleGetPremiumAnalytics);
  app.get("/api/premium/features", handleGetPremiumFeatures);

  // Discovery Recommendations
  app.get("/api/discovery/recommendations", handleGetDiscoveryRecommendations);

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
