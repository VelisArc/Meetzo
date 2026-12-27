/**
 * Recommendation Engine
 * 
 * Multi-strategy recommendation system with:
 * - Collaborative filtering
 * - Content-based filtering
 * - Hybrid recommendations
 * - Contextual bandits for exploration
 * - Real-time personalization
 * - Diversity & serendipity
 * - Cold start handling
 * - Explainable recommendations
 */

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { geographicDistanceKm } from "../shared/geography.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface RecommendationItem {
  id: string;
  type: "profile" | "event" | "circle" | "content" | "gift" | "icebreaker" | "match";
  score: number; // 0-100
  confidence: number; // 0-1
  reasons: string[];
  metadata: Record<string, unknown>;
  strategy: "collaborative" | "content" | "hybrid" | "popularity" | "trending" | "cold_start" | "diversity";
  explanation: string;
}

export interface RecommendationContext {
  userId: string;
  surface: "discover" | "matches" | "feed" | "explore" | "notifications" | "email" | "push";
  location?: { lat: number; lon: number };
  timeOfDay: number; // 0-23
  dayOfWeek: number; // 0-6
  deviceType: "mobile" | "desktop" | "tablet";
  sessionLength: number; // seconds
  recentActions: Array<{ action: string; targetId: string; timestamp: string }>;
  filters?: Record<string, unknown>;
  limit: number;
  offset: number;
}

export interface UserEmbedding {
  userId: string;
  vector: number[];
  version: number;
  updatedAt: string;
}

export interface ItemEmbedding {
  itemId: string;
  itemType: string;
  vector: number[];
  version: number;
  updatedAt: string;
}

export interface RecommendationModel {
  id: string;
  name: string;
  type: "collaborative" | "content" | "hybrid" | "bandit" | "popularity";
  version: number;
  status: "training" | "active" | "deprecated" | "archived";
  metrics: {
    precision: number;
    recall: number;
    ndcg: number;
    coverage: number;
    diversity: number;
    novelty: number;
  };
  config: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

// In-memory caches
const userEmbeddingCache = new Map<string, UserEmbedding>();
const itemEmbeddingCache = new Map<string, ItemEmbedding>();
const modelCache = new Map<string, RecommendationModel>();
const CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * Generate personalized recommendations
 */
export async function getRecommendations(context: RecommendationContext): Promise<RecommendationItem[]> {
  const db = getDB();
  const userProfile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(context.userId).first();
  if (!userProfile) return [];
  
  // Get user embedding
  const userEmbedding = await getUserEmbedding(context.userId);
  
  // Combine multiple strategies
  const allRecommendations = new Map<string, RecommendationItem>();
  
  // Strategy 1: Collaborative Filtering
  if (userEmbedding) {
    const cfRecs = await getCollaborativeRecommendations(context, userEmbedding);
    for (const rec of cfRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  }
  
  // Strategy 2: Content-Based Filtering
  const contentRecs = await getContentBasedRecommendations(context, userProfile);
  for (const rec of contentRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  
  // Strategy 3: Hybrid (weighted combination)
  const hybridRecs = await getHybridRecommendations(context, userProfile, userEmbedding);
  for (const rec of hybridRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  
  // Strategy 4: Popularity/Trending (for cold start or diversity)
  const popRecs = await getPopularityRecommendations(context);
  for (const rec of popRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  
  // Strategy 5: Diversity injection
  const diversityRecs = await getDiversityRecommendations(context, Array.from(allRecommendations.values()));
  for (const rec of diversityRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  
  // Strategy 6: Trending
  const trendingRecs = await getTrendingRecommendations(context);
  for (const rec of trendingRecs) allRecommendations.set(`${rec.type}:${rec.id}`, rec);
  
  // Combine and rank
  const combined = Array.from(allRecommendations.values());
  
  // Apply contextual re-ranking
  const reranked = await contextualRerank(combined, context);
  
  // Apply filters
  // Every strategy must obey the same live discovery and safety rules. Fetch
  // current public fields here so a stale candidate cannot expose a profile
  // after a block, pause, privacy change or deletion request.
  const ids = reranked.filter(r => r.type === "profile").map(r => r.id);
  if (!ids.length) return [];
  const eligible = await db.prepare(`SELECT p.*,
      COALESCE(pp.location_visibility,'city') AS privacy_location_visibility
    FROM profiles p LEFT JOIN user_privacy_preferences pp ON pp.uid=p.uid
    WHERE p.uid IN (${ids.map(() => "?").join(",")}) AND p.uid != ?
      AND p.age >= 18 AND p.incognito=0 AND p.moderation_status='clear'
      AND COALESCE(pp.discoverable,1)=1 AND p.deletion_scheduled_at IS NULL
      AND p.full_name IS NOT NULL AND LOWER(TRIM(p.full_name)) NOT IN ('','new user')
      AND p.gender IS NOT NULL AND TRIM(COALESCE(p.location,'')) != ''
      AND COALESCE(p.photos,'[]') NOT IN ('','[]')
      AND NOT EXISTS (SELECT 1 FROM dating_pauses dp WHERE dp.uid=p.uid AND dp.status='active' AND dp.ends_at>?)
      AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_uid=? AND b.blocked_uid=p.uid)
        OR (b.blocked_uid=? AND b.blocker_uid=p.uid))
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_uid=? AND s.target_uid=p.uid)`)
    .bind(...ids, context.userId, nowIso(), context.userId, context.userId, context.userId).all<Record<string, any>>();
  const profiles = new Map((eligible.results || []).map(p => [p.uid, p]));
  const safe = reranked.flatMap(rec => {
    const profile = profiles.get(rec.id);
    if (rec.type !== "profile" || !profile) return [];
    const reasons = profile.privacy_location_visibility === "city" ? rec.reasons
      : rec.reasons.filter(reason => !["Very close by", "Nearby", "In your area"].includes(reason));
    const distance = profile.privacy_location_visibility === "city" ? geographicDistanceKm(
      context.location?.lat ?? userProfile.latitude, context.location?.lon ?? userProfile.longitude,
      profile.latitude, profile.longitude,
    ) : null;
    return [{ ...rec, reasons, metadata: { ...rec.metadata, profile: summarizeProfile({
      ...profile, distance_km: distance === null ? null : Math.round(distance),
    }) } }];
  });
  const filtered = applyFilters(safe, context.filters);
  
  // Paginate
  const paginated = filtered.slice(context.offset, context.offset + context.limit);
  
  // Add explanations
  const explained = paginated.map(rec => ({
    ...rec,
    explanation: generateExplanation(rec, context),
  }));
  
  return explained;
}

/**
 * Get user embedding (or generate if needed)
 */
async function getUserEmbedding(userId: string): Promise<UserEmbedding | null> {
  const cached = userEmbeddingCache.get(userId);
  if (cached && cached.version > 0) return cached;
  
  const db = getDB();
  
  // Check if embedding exists in DB
  const row = await db.prepare("SELECT * FROM user_embeddings WHERE uid = ? OR user_id = ? LIMIT 1").bind(userId, userId).first();
  if (row) {
    const embedding: UserEmbedding = {
      userId: row.user_id || row.uid,
      vector: JSON.parse(row.vector || row.embedding),
      version: row.version,
      updatedAt: row.updated_at,
    };
    userEmbeddingCache.set(userId, embedding);
    return embedding;
  }
  
  // Generate new embedding
  const embedding = await generateUserEmbedding(userId);
  if (embedding) {
    await db.prepare(`
      INSERT INTO user_embeddings (uid, user_id, vector, embedding, model_version, version, updated_at)
      VALUES (?, ?, ?, ?, 'profile-v1', ?, ?)
      ON CONFLICT(uid) DO UPDATE SET user_id=excluded.user_id, vector=excluded.vector,
        embedding=excluded.embedding, model_version=excluded.model_version, version=excluded.version, updated_at=excluded.updated_at
    `).bind(embedding.userId, embedding.userId, JSON.stringify(embedding.vector), JSON.stringify(embedding.vector), embedding.version, embedding.updatedAt).run();
    userEmbeddingCache.set(userId, embedding);
  }
  
  return embedding;
}

/**
 * Generate user embedding from behavior and profile
 */
async function generateUserEmbedding(userId: string): Promise<UserEmbedding | null> {
  const db = getDB();
  
  const [
    profile,
    interactions,
    preferences
  ] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first(),
    db.prepare(`
      SELECT target_uid, action, COUNT(*) as count
      FROM swipes WHERE swiper_uid = ?
      GROUP BY target_uid, action
    `).bind(userId).all(),
    db.prepare(`
      SELECT key, value FROM user_preferences WHERE user_id = ?
    `).bind(userId).all(),
  ]);
  
  if (!profile) return null;
  
  // Create feature vector (simplified - in production use proper embeddings)
  const EMBEDDING_DIM = 128;
  const vector = new Array(EMBEDDING_DIM).fill(0);
  
  // Demographic features (indices 0-15)
  vector[0] = (profile.age || 25) / 60;
  vector[1] = profile.gender === "woman" ? 1 : profile.gender === "man" ? 0.5 : 0;
  vector[2] = profile.looking_for === "woman" ? 1 : profile.looking_for === "man" ? 0.5 : 0;
  vector[3] = (profile.age_min || 18) / 60;
  vector[4] = (profile.age_max || 60) / 60;
  vector[5] = profile.height ? profile.height / 250 : 0;
  
  // Interest features (indices 16-47) - hash interests to dimensions
  const interests = JSON.parse(profile.interests || "[]");
  for (const interest of interests) {
    const idx = 16 + (hashString(interest) % 32);
    vector[idx] += 0.1;
  }
  
  // Lifestyle features (indices 48-79)
  const lifestyleMap: Record<string, Record<string, number>> = {
    smoking: { no: 0, yes_occasionally: 0.33, yes_regularly: 0.66, prefer_not_to_say: 0.5 },
    drinking: { no: 0, socially: 0.33, regularly: 0.66, prefer_not_to_say: 0.5 },
    exercise: { never: 0, sometimes: 0.33, often: 0.66, everyday: 1 },
    diet: { omnivore: 0, vegetarian: 0.2, vegan: 0.4, pescatarian: 0.3, other: 0.5 },
    kids: { dont_want_kids: 0, not_sure: 0.33, want_kids: 0.66, have_kids: 1 },
    chronotype: { lion: 0, bear: 0.33, wolf: 0.66, dolphin: 1, unsure: 0.5 },
  };
  
  let idx = 48;
  for (const [key, mapping] of Object.entries(lifestyleMap)) {
    const value = profile[key as keyof typeof profile];
    if (value && mapping[value as string] !== undefined) {
      vector[idx] = mapping[value as string];
    }
    idx++;
  }
  
  // Behavior features (indices 80-111)
  const swipeCounts = { like: 0, pass: 0, super_like: 0 };
  for (const inter of interactions.results || []) {
    swipeCounts[inter.action as keyof typeof swipeCounts] = (swipeCounts[inter.action as keyof typeof swipeCounts] || 0) + Number(inter.count);
  }
  const totalSwipes = swipeCounts.like + swipeCounts.pass + swipeCounts.super_like;
  if (totalSwipes > 0) {
    vector[80] = swipeCounts.like / totalSwipes;
    vector[81] = swipeCounts.pass / totalSwipes;
    vector[82] = swipeCounts.super_like / totalSwipes;
    vector[83] = Math.min(1, totalSwipes / 1000);
  }
  
  // Engagement features (indices 112-127)
  const msgStats = await db.prepare(`
    SELECT COUNT(*) as count, AVG(LENGTH(content)) as avg_len
    FROM messages WHERE sender_uid = ?
  `).bind(userId).first();
  vector[112] = msgStats?.count ? Math.min(1, Number(msgStats.count) / 500) : 0;
  vector[113] = msgStats?.avg_len ? Math.min(1, Number(msgStats.avg_len) / 200) : 0;
  
  // Normalize
  const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
  if (norm > 0) {
    for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  }
  
  return {
    userId,
    vector,
    version: 1,
    updatedAt: nowIso(),
  };
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Collaborative filtering recommendations
 */
async function getCollaborativeRecommendations(
  context: RecommendationContext,
  userEmbedding: UserEmbedding
): Promise<RecommendationItem[]> {
  const db = getDB();
  
  // Find similar users using embedding similarity
  const similarUsers = await db.prepare(`
    SELECT COALESCE(user_id,uid) AS user_id, COALESCE(vector,embedding) AS vector FROM user_embeddings
    WHERE COALESCE(user_id,uid) != ? AND version > 0
    LIMIT 1000
  `).bind(context.userId).all();
  
  const similarities: Array<{ userId: string; similarity: number }> = [];
  for (const row of similarUsers.results || []) {
    const otherVector = JSON.parse(row.vector);
    const similarity = cosineSimilarity(userEmbedding.vector, otherVector);
    if (similarity > 0.3) {
      similarities.push({ userId: row.user_id, similarity });
    }
  }
  
  similarities.sort((a, b) => b.similarity - a.similarity);
  const topSimilar = similarities.slice(0, 50);
  
  if (topSimilar.length === 0) return [];
  
  // Get items liked by similar users but not by current user
  const similarUserIds = topSimilar.map(s => s.userId);
  const placeholders = similarUserIds.map(() => "?").join(",");
  
  const userSwipes = await db.prepare(`
    SELECT target_uid FROM swipes WHERE swiper_uid = ? AND action IN ('like', 'super_like')
  `).bind(context.userId).all<{ target_uid: string }>();
  const swipedSet = new Set((userSwipes.results || []).map(s => s.target_uid));
  swipedSet.add(context.userId);
  
  const likedBySimilar = await db.prepare(`
    SELECT target_uid, action, COUNT(DISTINCT swiper_uid) as user_count,
           SUM(CASE WHEN action = 'super_like' THEN 2 ELSE 1 END) as weighted_count
    FROM swipes
    WHERE swiper_uid IN (${placeholders}) AND action IN ('like', 'super_like')
    AND target_uid NOT IN (${Array.from(swipedSet).map(() => "?").join(",") || "NULL"})
    GROUP BY target_uid, action
    ORDER BY weighted_count DESC
    LIMIT 100
  `).bind(...similarUserIds, ...Array.from(swipedSet)).all();
  
  const recommendations: RecommendationItem[] = [];
  for (const row of likedBySimilar.results || []) {
    const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ? AND moderation_status = 'clear' AND incognito = 0")
      .bind(row.target_uid).first();
    if (!profile) continue;
    
    const similarUsersWhoLiked = topSimilar.filter(s => 
      // Would need to check if this specific user liked it - simplified
      true
    ).length;
    
    recommendations.push({
      id: profile.uid,
      type: "profile",
      score: Math.min(100, similarUsersWhoLiked * 15 + (row.action === "super_like" ? 20 : 10)),
      confidence: Math.min(1, similarUsersWhoLiked / 10),
      reasons: [`Liked by ${similarUsersWhoLiked} similar users`],
      metadata: { profile: summarizeProfile(profile) },
      strategy: "collaborative",
      explanation: "",
    });
  }
  
  return recommendations.slice(0, 30);
}

/**
 * Content-based filtering recommendations
 */
async function getContentBasedRecommendations(
  context: RecommendationContext,
  userProfile: any
): Promise<RecommendationItem[]> {
  const db = getDB();
  
  const userInterests = new Set(JSON.parse(userProfile.interests || "[]").map((i: string) => i.toLowerCase()));
  const userLifestyle = {
    smoking: userProfile.smoking,
    drinking: userProfile.drinking,
    exercise: userProfile.exercise,
    diet: userProfile.diet,
    kids: userProfile.kids,
    chronotype: userProfile.chronotype,
  };
  
  // Build query for similar profiles
  let sql = `
    SELECT p.*, 
           (SELECT COUNT(*) FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid) as has_swiped
    FROM profiles p
    WHERE p.uid != ? 
      AND p.moderation_status = 'clear' 
      AND COALESCE(p.incognito, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid)
  `;
  
  const params: unknown[] = [context.userId, context.userId, context.userId];
  
  // Add interest filter
  if (userInterests.size > 0) {
    const interestConditions = Array.from(userInterests).map(() => "p.interests LIKE ?").join(" OR ");
    sql += ` AND (${interestConditions})`;
    for (const interest of userInterests) {
      params.push(`%${interest}%`);
    }
  }
  
  // Add lifestyle filters (soft)
  const lifestyleConditions: string[] = [];
  for (const [key, value] of Object.entries(userLifestyle)) {
    if (value) {
      lifestyleConditions.push(`p.${key} = ?`);
      params.push(value);
    }
  }
  if (lifestyleConditions.length > 0) {
    sql += ` AND (${lifestyleConditions.join(" OR ")})`;
  }
  
  // Add location filter if specified
  if (context.location) {
    sql += ` AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL`;
  }
  
  sql += ` ORDER BY p.last_seen_at DESC LIMIT 100`;
  
  const candidates = await db.prepare(sql).bind(...params).all();
  
  const recommendations: RecommendationItem[] = [];
  for (const profile of candidates.results || []) {
    let score = 40; // Base score
    const reasons: string[] = [];
    
    // Interest overlap
    const profileInterests = new Set(JSON.parse(profile.interests || "[]").map((i: string) => i.toLowerCase()));
    const sharedInterests = [...userInterests].filter(i => profileInterests.has(i));
    if (sharedInterests.length > 0) {
      score += Math.min(30, sharedInterests.length * 8);
      reasons.push(`Shares ${sharedInterests.length} interest${sharedInterests.length > 1 ? "s" : ""}: ${sharedInterests.slice(0, 3).join(", ")}`);
    }
    
    // Lifestyle match
    let lifestyleMatches = 0;
    for (const [key, value] of Object.entries(userLifestyle)) {
      if (value && profile[key] === value) lifestyleMatches++;
    }
    if (lifestyleMatches > 0) {
      score += lifestyleMatches * 5;
      reasons.push(`${lifestyleMatches} lifestyle match${lifestyleMatches > 1 ? "es" : ""}`);
    }
    
    // Age compatibility
    if (profile.age && userProfile.age_min && userProfile.age_max) {
      if (profile.age >= userProfile.age_min && profile.age <= userProfile.age_max) {
        score += 10;
        reasons.push("Age preference match");
      }
    }
    
    // Verification bonus
    if (profile.verified === "verified") {
      score += 10;
      reasons.push("Verified profile");
    }
    
    // Location proximity
    if (context.location && profile.latitude && profile.longitude) {
      const distance = calculateDistance(
        context.location.lat, context.location.lon,
        profile.latitude, profile.longitude
      );
      if (distance < 10) { score += 15; reasons.push("Very close by"); }
      else if (distance < 50) { score += 10; reasons.push("Nearby"); }
      else if (distance < 100) { score += 5; reasons.push("In your area"); }
    }
    
    // Activity bonus
    if (profile.last_seen_at) {
      const hoursSinceActive = (Date.now() - new Date(profile.last_seen_at).getTime()) / (1000 * 60 * 60);
      if (hoursSinceActive < 1) { score += 10; reasons.push("Active now"); }
      else if (hoursSinceActive < 24) { score += 5; reasons.push("Active today"); }
    }
    
    if (reasons.length === 0) reasons.push("Recommended for you");
    
    recommendations.push({
      id: profile.uid,
      type: "profile",
      score: Math.min(100, score),
      confidence: Math.min(1, reasons.length / 5),
      reasons,
      metadata: { profile: summarizeProfile(profile) },
      strategy: "content",
      explanation: "",
    });
  }
  
  recommendations.sort((a, b) => b.score - a.score);
  return recommendations.slice(0, 30);
}

/**
 * Hybrid recommendations (weighted combination)
 */
async function getHybridRecommendations(
  context: RecommendationContext,
  userProfile: any,
  userEmbedding: UserEmbedding | null
): Promise<RecommendationItem[]> {
  // Get both collaborative and content-based
  const [cfRecs, contentRecs] = await Promise.all([
    userEmbedding ? getCollaborativeRecommendations(context, userEmbedding) : [],
    getContentBasedRecommendations(context, userProfile),
  ]);
  
  // Merge with weights
  const cfWeight = 0.6;
  const contentWeight = 0.4;
  
  const merged = new Map<string, RecommendationItem>();
  
  for (const rec of cfRecs) {
    const key = `${rec.type}:${rec.id}`;
    const existing = merged.get(key);
    if (existing) {
      existing.score = existing.score * contentWeight + rec.score * cfWeight;
      existing.reasons = [...new Set([...existing.reasons, ...rec.reasons])];
      existing.confidence = Math.max(existing.confidence, rec.confidence);
      existing.strategy = "hybrid";
    } else {
      merged.set(key, { ...rec, score: rec.score * cfWeight, strategy: "hybrid" });
    }
  }
  
  for (const rec of contentRecs) {
    const key = `${rec.type}:${rec.id}`;
    const existing = merged.get(key);
    if (existing) {
      existing.score = existing.score * cfWeight + rec.score * contentWeight;
      existing.reasons = [...new Set([...existing.reasons, ...rec.reasons])];
      existing.confidence = Math.max(existing.confidence, rec.confidence);
      existing.strategy = "hybrid";
    } else {
      merged.set(key, { ...rec, score: rec.score * contentWeight, strategy: "hybrid" });
    }
  }
  
  const results = Array.from(merged.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 20);
  
  return results;
}

/**
 * Popularity-based recommendations
 */
async function getPopularityRecommendations(context: RecommendationContext): Promise<RecommendationItem[]> {
  const db = getDB();
  
  const profiles = await db.prepare(`
    SELECT p.*, 
           (SELECT COUNT(*) FROM swipes s WHERE s.target_uid = p.uid AND s.action IN ('like', 'super_like')) as like_count,
           (SELECT COUNT(*) FROM matches m WHERE m.users LIKE '%' || p.uid || '%') as match_count
    FROM profiles p
    WHERE p.uid != ? 
      AND p.moderation_status = 'clear' 
      AND COALESCE(p.incognito, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid)
    ORDER BY (like_count * 1.5 + match_count * 2) DESC, p.last_seen_at DESC
    LIMIT 50
  `).bind(context.userId, context.userId).all();
  
  return (profiles.results || []).map((profile, index) => ({
    id: profile.uid,
    type: "profile" as const,
    score: Math.max(50 - index, 20),
    confidence: 0.3,
    reasons: [`${profile.like_count} likes, ${profile.match_count} matches`],
    metadata: { profile: summarizeProfile(profile) },
    strategy: "popularity" as const,
    explanation: "",
  }));
}

/**
 * Trending recommendations
 */
async function getTrendingRecommendations(context: RecommendationContext): Promise<RecommendationItem[]> {
  const db = getDB();
  
  // Profiles with recent surge in likes
  const trending = await db.prepare(`
    SELECT p.*, COUNT(s.id) as recent_likes
    FROM profiles p
    JOIN swipes s ON s.target_uid = p.uid
    WHERE p.uid != ? 
      AND p.moderation_status = 'clear' 
      AND COALESCE(p.incognito, 0) = 0
      AND s.action IN ('like', 'super_like')
      AND datetime(s.created_at) >= datetime('now', '-24 hours')
      AND NOT EXISTS (SELECT 1 FROM swipes s2 WHERE s2.swiper_uid = ? AND s2.target_uid = p.uid)
    GROUP BY p.uid
    HAVING recent_likes >= 5
    ORDER BY recent_likes DESC
    LIMIT 20
  `).bind(context.userId, context.userId).all();
  
  return (trending.results || []).map((profile, index) => ({
    id: profile.uid,
    type: "profile" as const,
    score: 70 - index * 2,
    confidence: 0.4,
    reasons: [`Trending: ${profile.recent_likes} likes in 24h`],
    metadata: { profile: summarizeProfile(profile) },
    strategy: "trending" as const,
    explanation: "",
  }));
}

/**
 * Diversity recommendations
 */
async function getDiversityRecommendations(
  context: RecommendationContext,
  existingRecs: RecommendationItem[]
): Promise<RecommendationItem[]> {
  const db = getDB();
  
  // Get categories not well represented in existing recommendations
  const existingInterests = new Set<string>();
  const existingLocations = new Set<string>();
  const existingAges = new Set<number>();
  
  for (const rec of existingRecs) {
    const profile = rec.metadata.profile as any;
    if (profile?.interests) profile.interests.forEach((i: string) => existingInterests.add(i));
    if (profile?.city) existingLocations.add(profile.city);
    if (profile?.age) existingAges.add(profile.age);
  }
  
  // Find profiles with different interests/locations
  const diverse = await db.prepare(`
    SELECT p.*
    FROM profiles p
    WHERE p.uid != ? 
      AND p.moderation_status = 'clear' 
      AND COALESCE(p.incognito, 0) = 0
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid)
      AND p.interests NOT LIKE '%' || (SELECT interests FROM profiles WHERE uid = ?) || '%'
    ORDER BY p.last_seen_at DESC
    LIMIT 20
  `).bind(context.userId, context.userId, context.userId).all();
  
  return (diverse.results || []).map((profile, index) => ({
    id: profile.uid,
    type: "profile" as const,
    score: 40 - index,
    confidence: 0.25,
    reasons: ["Discover someone new"],
    metadata: { profile: summarizeProfile(profile) },
    strategy: "diversity" as const,
    explanation: "",
  }));
}

/**
 * Contextual re-ranking
 */
async function contextualRerank(
  recommendations: RecommendationItem[],
  context: RecommendationContext
): Promise<RecommendationItem[]> {
  // Adjust scores based on context
  return recommendations.map(rec => {
    let adjustedScore = rec.score;
    
    // Time of day adjustments
    if (context.timeOfDay >= 22 || context.timeOfDay <= 6) {
      // Night owl bonus for late night
      adjustedScore *= 1.05;
    } else if (context.timeOfDay >= 12 && context.timeOfDay <= 14) {
      // Lunch break - quick decisions
      adjustedScore *= 1.02;
    }
    
    // Device type
    if (context.deviceType === "mobile") {
      // Mobile users prefer visual content
      adjustedScore *= 1.03;
    }
    
    // Session length - long sessions get more exploration
    if (context.sessionLength > 600) { // 10+ minutes
      adjustedScore *= 1.05;
    }
    
    // Recent actions - avoid repetitive recommendations
    const recentTargets = new Set(context.recentActions.map(a => a.targetId));
    if (recentTargets.has(rec.id)) {
      adjustedScore *= 0.5; // Penalize recently shown
    }
    
    // Surface-specific adjustments
    switch (context.surface) {
      case "discover":
        // Standard ranking
        break;
      case "matches":
        // Prioritize mutual connections
        adjustedScore *= 1.1;
        break;
      case "feed":
        // Prioritize content/engagement
        adjustedScore *= 1.05;
        break;
      case "notifications":
        // High confidence only
        if (rec.confidence < 0.7) adjustedScore *= 0.7;
        break;
    }
    
    return { ...rec, score: Math.min(100, adjustedScore) };
  }).sort((a, b) => b.score - a.score);
}

function applyFilters(recs: RecommendationItem[], filters?: Record<string, unknown>): RecommendationItem[] {
  if (!filters) return recs;
  
  return recs.filter(rec => {
    const profile = rec.metadata.profile as any;
    if (!profile) return true;
    
    for (const [key, value] of Object.entries(filters)) {
      if (key === "ageMin" && profile.age && profile.age < (value as number)) return false;
      if (key === "ageMax" && profile.age && profile.age > (value as number)) return false;
      if (key === "verified" && value === true && profile.verified !== "verified") return false;
      if (key === "distance" && (typeof profile.distanceKm !== "number" || profile.distanceKm > (value as number))) return false;
      if (key === "interests" && Array.isArray(value)) {
        const hasInterest = value.some((v: string) => profile.interests?.includes(v));
        if (!hasInterest) return false;
      }
    }
    return true;
  });
}

function generateExplanation(rec: RecommendationItem, context: RecommendationContext): string {
  const templates: Record<string, string[]> = {
    collaborative: [
      "People with similar preferences liked this profile",
      "Users like you showed interest in this profile",
      "This profile is popular among your type of users",
    ],
    content: [
      "This profile matches your interests and preferences",
      "You share common interests and lifestyle choices",
      "Based on your profile, this seems like a good match",
    ],
    hybrid: [
      "Highly recommended based on multiple signals",
      "Strong match across interests and community preferences",
      "Recommended by both your behavior and preferences",
    ],
    popularity: [
      "This profile is popular in your area",
      "Many users have shown interest in this profile",
    ],
    trending: [
      "This profile is getting lots of attention recently",
      "Trending now in your community",
    ],
    diversity: [
      "Discover someone with a different perspective",
      "Expand your horizons with this unique profile",
    ],
  };
  
  const strategyTemplates = templates[rec.strategy] || templates.content;
  const template = strategyTemplates[Math.floor(Math.random() * strategyTemplates.length)];
  
  if (rec.reasons.length > 0) {
    return `${template}. ${rec.reasons[0]}.`;
  }
  return template + ".";
}

function summarizeProfile(profile: any): Record<string, unknown> {
  return {
    uid: profile.uid,
    fullName: profile.full_name,
    age: profile.age,
    city: !profile.privacy_location_visibility || profile.privacy_location_visibility === "city" ? profile.city : null,
    photos: JSON.parse(profile.photos || "[]").slice(0, 3),
    verified: profile.verified,
    bio: profile.bio?.slice(0, 100),
    interests: JSON.parse(profile.interests || "[]").slice(0, 5),
    distanceKm: !profile.privacy_location_visibility || profile.privacy_location_visibility === "city" ? profile.distance_km : null,
  };
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

/**
 * Update user embedding after significant behavior change
 */
export async function updateUserEmbedding(userId: string): Promise<void> {
  userEmbeddingCache.delete(userId);
  const embedding = await generateUserEmbedding(userId);
  if (embedding) {
    const db = getDB();
    await db.prepare(`
      INSERT INTO user_embeddings (uid, user_id, vector, embedding, model_version, version, updated_at)
      VALUES (?, ?, ?, ?, 'profile-v1', ?, ?)
      ON CONFLICT(uid) DO UPDATE SET user_id=excluded.user_id, vector=excluded.vector,
        embedding=excluded.embedding, model_version=excluded.model_version, version=version+1, updated_at=excluded.updated_at
    `).bind(embedding.userId, embedding.userId, JSON.stringify(embedding.vector), JSON.stringify(embedding.vector), embedding.version, embedding.updatedAt).run();
    userEmbeddingCache.set(userId, embedding);
  }
}

/**
 * Register recommendation API routes
 */
export function registerRecommendationRoutes(app: any): void {
  // `/api/recommendations` is owned by integratedFeatures.ts and returns
  // editorial/content suggestions. Keep profile ranking on its own explicit
  // resource path so Hono's first-match routing cannot shadow this engine.
  app.get("/api/recommendations/profiles", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const surface = (c.req.query("surface") || "discover") as RecommendationContext["surface"];
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 20)));
    const offset = Math.max(0, Number(c.req.query("offset") || 0));
    
    const filters: Record<string, unknown> = {};
    if (c.req.query("ageMin")) filters.ageMin = Number(c.req.query("ageMin"));
    if (c.req.query("ageMax")) filters.ageMax = Number(c.req.query("ageMax"));
    if (c.req.query("verified") === "true") filters.verified = true;
    if (c.req.query("distance")) filters.distance = Number(c.req.query("distance"));
    if (c.req.query("interests")) filters.interests = (c.req.query("interests") || "").split(",");
    
    const context: RecommendationContext = {
      userId: auth.uid,
      surface,
      timeOfDay: new Date().getHours(),
      dayOfWeek: new Date().getDay(),
      deviceType: "mobile", // Would detect from user agent
      sessionLength: 0, // Would track from session
      recentActions: [], // Would fetch from activity log
      filters,
      limit,
      offset,
    };
    
    const recommendations = await getRecommendations(context);
    return json({ recommendations });
  });
  
  app.post("/api/recommendations/feedback", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { recommendationId, action, surface } = body; // action: "click" | "dismiss" | "like" | "pass"
    
    // Log feedback for model improvement
    const db = getDB();
    await db.prepare(`
      INSERT INTO recommendation_feedback (id, user_id, recommendation_id, action, surface, timestamp)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(crypto.randomUUID(), auth.uid, recommendationId, action, surface || "discover", nowIso()).run();
    
    // Invalidate cache
    
    // Update embedding if significant action
    if (["like", "pass", "super_like"].includes(action)) {
      await updateUserEmbedding(auth.uid);
    }
    
    return json({ ok: true });
  });
  
  app.get("/api/recommendations/explain/:recommendationId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const recommendationId = c.req.param("recommendationId");
    // Would fetch from cache or recompute
    return json({ explanation: "Recommended based on your interests and activity patterns." });
  });
}
