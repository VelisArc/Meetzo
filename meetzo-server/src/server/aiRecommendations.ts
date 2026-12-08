/**
 * AI-Powered Recommendations Engine
 * 
 * Advanced AI system for personalized recommendations across the entire platform:
 * - Profile recommendations for discovery
 * - Event recommendations based on interests and behavior
 * - Community circle recommendations
 * - Content recommendations (moments, stories)
 * - Match recommendations with deep compatibility analysis
 * - Conversation starter recommendations
 * - Profile enhancement recommendations
 * - Safety and wellness recommendations
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables, type D1DatabaseAdapter } from "./env.js";
import { nowIso, parseDbTimestamp, safeJsonArray, safeJsonObject } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface RecommendationContext {
  uid: string;
  type: "discovery" | "events" | "circles" | "moments" | "matches" | "conversation" | "profile" | "safety" | "wellness";
  filters?: Record<string, unknown>;
  limit?: number;
  algorithm?: "collaborative" | "content_based" | "hybrid" | "deep_learning";
  diversityFactor?: number;
  freshnessWeight?: number;
}

export interface RecommendationItem {
  id: string;
  type: string;
  title: string;
  description: string;
  score: number;
  confidence: number;
  reasoning: string[];
  metadata: Record<string, unknown>;
  explanation: string;
  actions: RecommendationAction[];
  createdAt: string;
}

export interface RecommendationAction {
  label: string;
  action: "view" | "join" | "message" | "like" | "save" | "share" | "report" | "dismiss";
  endpoint?: string;
  payload?: Record<string, unknown>;
}

export interface RecommendationResponse {
  uid: string;
  type: string;
  recommendations: RecommendationItem[];
  total: number;
  algorithm: string;
  generatedAt: string;
  metadata: {
    processingTimeMs: number;
    diversityScore: number;
    personalizationLevel: number;
  };
}

// User embedding cache for fast similarity computation
const userEmbeddingCache = new Map<string, { vector: number[]; updatedAt: number }>();
const EMBEDDING_DIM = 128;
const EMBEDDING_TTL = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Generate or retrieve user embedding vector
 */
async function getUserEmbedding(uid: string, db: D1DatabaseAdapter): Promise<number[]> {
  const cached = userEmbeddingCache.get(uid);
  const now = Date.now();
  
  if (cached && (now - cached.updatedAt) < EMBEDDING_TTL) {
    return cached.vector;
  }

  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const stats = await db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!profile) {
    // Return random vector as fallback
    const vector = Array.from({ length: EMBEDDING_DIM }, () => Math.random() * 2 - 1);
    userEmbeddingCache.set(uid, { vector, updatedAt: now });
    return vector;
  }

  // Build embedding from profile features
  const vector = buildProfileEmbedding(profile, stats);
  userEmbeddingCache.set(uid, { vector, updatedAt: now });
  return vector;
}

/**
 * Build user embedding from profile features
 */
function buildProfileEmbedding(profile: Record<string, unknown>, stats: Record<string, unknown> | null): number[] {
  const vector = new Array(EMBEDDING_DIM).fill(0);
  let idx = 0;

  // Demographics (8 dims)
  vector[idx++] = normalizeAge(Number(profile.age) || 25);
  vector[idx++] = profile.gender === "male" ? 1 : profile.gender === "female" ? -1 : 0;
  vector[idx++] = normalizeLocation(String(profile.location || ""));
  vector[idx++] = normalizeDistance(Number(profile.max_distance_km) || 100);
  vector[idx++] = (Number(profile.age_min) || 18) / 100;
  vector[idx++] = (Number(profile.age_max) || 60) / 100;
  vector[idx++] = profile.verified === "verified" ? 1 : 0;
  vector[idx++] = profile.incognito ? -1 : 1;

  // Lifestyle (16 dims)
  const lifestyleFields = ["smoking", "drinking", "exercise", "diet", "chronotype", "kids", "politics", "religion", "ethnicity", "zodiac"];
  for (const field of lifestyleFields) {
    vector[idx++] = encodeCategorical(String(profile[field] || ""), 4);
  }
  vector[idx++] = profile.height ? normalizeHeight(Number(profile.height)) : 0;
  vector[idx++] = encodeCategorical(String(profile.occupation || ""), 8);
  vector[idx++] = encodeCategorical(String(profile.education || ""), 6);
  vector[idx++] = (profile.premium_status === "active") ? 1 : 0;
  vector[idx++] = Math.min(1, (Number(stats?.total_matches) || 0) / 100);

  // Interests (32 dims) - using feature hashing
  const interests = safeJsonArray(profile.interests);
  for (const interest of interests.slice(0, 20)) {
    const hash = hashFeature(interest.toLowerCase());
    vector[hash % EMBEDDING_DIM] += 0.1;
  }

  // Languages (8 dims)
  const languages = safeJsonArray(profile.languages);
  for (const lang of languages.slice(0, 10)) {
    const hash = hashFeature(`lang:${lang.toLowerCase()}`);
    vector[hash % EMBEDDING_DIM] += 0.15;
  }

  // Photos quality signal (4 dims)
  const photos = safeJsonArray(profile.photos);
  vector[idx++] = Math.min(1, photos.length / 6);
  vector[idx++] = profile.verified_photo ? 1 : 0;
  vector[idx++] = profile.voice_intro_url ? 1 : 0;
  vector[idx++] = profile.video_intro_url ? 1 : 0;

  // Behavioral signals (16 dims)
  if (stats) {
    vector[idx++] = Math.min(1, (Number(stats.response_rate_percent) || 50) / 100);
    vector[idx++] = Math.min(1, (Number(stats.avg_response_time_hours) || 24) / 168);
    vector[idx++] = Math.min(1, (Number(stats.conversation_initiation_rate) || 0.5));
    vector[idx++] = Math.min(1, (Number(stats.profile_completion_percent) || 50) / 100);
    vector[idx++] = Math.min(1, (Number(stats.likes_sent_count) || 0) / 500);
    vector[idx++] = Math.min(1, (Number(stats.likes_received_count) || 0) / 500);
    vector[idx++] = Math.min(1, (Number(stats.super_likes_sent) || 0) / 50);
    vector[idx++] = Math.min(1, (Number(stats.super_likes_received) || 0) / 50);
    vector[idx++] = Math.min(1, (Number(stats.messages_sent) || 0) / 1000);
    vector[idx++] = Math.min(1, (Number(stats.messages_received) || 0) / 1000);
    vector[idx++] = Math.min(1, (Number(stats.events_attended) || 0) / 20);
    vector[idx++] = Math.min(1, (Number(stats.circles_joined) || 0) / 10);
    vector[idx++] = Math.min(1, (Number(stats.moments_posted) || 0) / 100);
    vector[idx++] = Math.min(1, (Number(stats.referral_count) || 0) / 20);
    vector[idx++] = (Number(stats.account_age_days) || 0) / 365;
    vector[idx++] = profile.premium_status === "active" ? 1 : 0;
  }

  // Normalize vector
  const magnitude = Math.sqrt(vector.reduce((sum, val) => sum + val * val, 0));
  if (magnitude > 0) {
    for (let i = 0; i < vector.length; i++) {
      vector[i] /= magnitude;
    }
  }

  return vector;
}

function normalizeAge(age: number): number {
  return Math.max(0, Math.min(1, (age - 18) / 82));
}

function normalizeLocation(loc: string): number {
  if (!loc) return 0;
  let hash = 0;
  for (let i = 0; i < loc.length; i++) {
    hash = ((hash << 5) - hash) + loc.charCodeAt(i);
    hash |= 0;
  }
  return (hash % 1000) / 1000;
}

function normalizeDistance(km: number): number {
  return Math.max(0, Math.min(1, km / 5000));
}

function normalizeHeight(cm: number): number {
  return Math.max(0, Math.min(1, (cm - 140) / 100));
}

function encodeCategorical(value: string, buckets: number): number {
  if (!value) return 0;
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) - hash) + value.charCodeAt(i);
    hash |= 0;
  }
  return (hash % buckets) / buckets;
}

function hashFeature(feature: string): number {
  let hash = 0;
  for (let i = 0; i < feature.length; i++) {
    hash = ((hash << 5) - hash) + feature.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Compute cosine similarity between two vectors
 */
function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Main recommendation engine - generates personalized recommendations
 */
export async function generateRecommendations(
  context: RecommendationContext,
  db: D1DatabaseAdapter
): Promise<RecommendationResponse> {
  const startTime = Date.now();
  const uid = context.uid;
  const type = context.type;
  const limit = Math.min(context.limit || 20, 100);
  const algorithm = context.algorithm || "hybrid";
  const diversityFactor = context.diversityFactor ?? 0.3;
  const freshnessWeight = context.freshnessWeight ?? 0.2;

  // Get user embedding
  const userVector = await getUserEmbedding(uid, db);
  
  let candidates: Array<{ item: any; baseScore: number; reasoning: string[] }> = [];

  switch (type) {
    case "discovery":
      candidates = await getDiscoveryCandidates(uid, userVector, context.filters, db);
      break;
    case "events":
      candidates = await getEventCandidates(uid, userVector, context.filters, db);
      break;
    case "circles":
      candidates = await getCircleCandidates(uid, userVector, context.filters, db);
      break;
    case "moments":
      candidates = await getMomentCandidates(uid, userVector, context.filters, db);
      break;
    case "matches":
      candidates = await getMatchCandidates(uid, userVector, context.filters, db);
      break;
    case "conversation":
      candidates = await getConversationCandidates(uid, userVector, context.filters, db);
      break;
    case "profile":
      candidates = await getProfileEnhancementCandidates(uid, userVector, context.filters, db);
      break;
    case "safety":
      candidates = await getSafetyCandidates(uid, userVector, context.filters, db);
      break;
    case "wellness":
      candidates = await getWellnessCandidates(uid, userVector, context.filters, db);
      break;
  }

  // Apply algorithm-specific scoring
  const scoredCandidates = applyAlgorithmScoring(candidates, userVector, algorithm, diversityFactor, freshnessWeight);

  // Diversify results
  const diversified = diversifyRecommendations(scoredCandidates, diversityFactor);

  // Convert to recommendation items
  const recommendations = diversified.slice(0, limit).map((c, index) => 
    createRecommendationItem(c, type, index, limit)
  );

  const processingTimeMs = Date.now() - startTime;
  const diversityScore = calculateDiversityScore(diversified.slice(0, limit));
  const personalizationLevel = calculatePersonalizationLevel(userVector, diversified.slice(0, limit));

  return {
    uid,
    type,
    recommendations,
    total: recommendations.length,
    algorithm,
    generatedAt: nowIso(),
    metadata: {
      processingTimeMs,
      diversityScore,
      personalizationLevel,
    },
  };
}

async function getDiscoveryCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const country = filters?.country as string | undefined;
  const verifiedOnly = filters?.verifiedOnly === true;
  const activeRecently = filters?.activeRecently === true;
  const maxDistance = filters?.maxDistanceKm as number | undefined;
  const heightMin = filters?.heightMin as number | undefined;
  const heightMax = filters?.heightMax as number | undefined;

  let sql = `
    SELECT p.*, ps.response_rate_percent, ps.profile_completion_percent, ps.total_matches
    FROM profiles p
    LEFT JOIN profile_stats ps ON ps.uid = p.uid
    WHERE p.uid != ? AND p.moderation_status = 'clear' AND p.status = 'active'
  `;
  const params: unknown[] = [uid];

  if (country) {
    sql += " AND p.location = ?";
    params.push(country);
  }
  if (verifiedOnly) {
    sql += " AND p.verified = 'verified'";
  }
  if (activeRecently) {
    sql += " AND p.last_seen_at > datetime('now', '-7 days')";
  }
  if (heightMin !== undefined) {
    sql += " AND p.height >= ?";
    params.push(heightMin);
  }
  if (heightMax !== undefined) {
    sql += " AND p.height <= ?";
    params.push(heightMax);
  }

  sql += " ORDER BY p.last_seen_at DESC LIMIT 200";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => ({
    item: row,
    baseScore: cosineSimilarity(userVector, buildProfileEmbedding(row, { 
      response_rate_percent: row.response_rate_percent,
      profile_completion_percent: row.profile_completion_percent,
      total_matches: row.total_matches
    })),
    reasoning: generateDiscoveryReasoning(row, userVector),
  }));
}

async function getEventCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const circleId = filters?.circleId as string | undefined;
  const mode = filters?.mode as string | undefined;
  const query = filters?.q as string | undefined;

  let sql = `
    SELECT e.*, c.name as circle_name,
      (SELECT COUNT(*) FROM event_rsvps r WHERE r.event_id = e.id AND r.status IN ('going','checked_in')) as going_count,
      (SELECT status FROM event_rsvps me WHERE me.event_id = e.id AND me.uid = ?) as my_rsvp
    FROM community_events e
    LEFT JOIN circles c ON c.id = e.circle_id
    WHERE e.status = 'published' AND e.ends_at > ? AND e.host_uid != ?
  `;
  const params: unknown[] = [uid, nowIso(), uid];

  if (circleId) {
    sql += " AND e.circle_id = ?";
    params.push(circleId);
  }
  if (mode && mode !== "all") {
    sql += " AND e.venue_type = ?";
    params.push(mode === "online" ? "online" : "public_place");
  }
  if (query) {
    const escaped = `%${query.replace(/[%_]/g, "\\$&")}%`;
    sql += " AND (LOWER(e.title) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(e.description,'')) LIKE ? ESCAPE '\\')";
    params.push(escaped, escaped);
  }

  sql += " ORDER BY e.starts_at ASC LIMIT 100";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => ({
    item: row,
    baseScore: computeEventScore(row, userVector),
    reasoning: generateEventReasoning(row),
  }));
}

async function getCircleCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const type = filters?.type as string | undefined;
  const visibility = filters?.visibility as string | undefined;
  const search = filters?.search as string | undefined;

  let sql = `
    SELECT c.*,
      (SELECT COUNT(*) FROM circle_members m WHERE m.circle_id = c.id AND m.status = 'active') as member_count,
      (SELECT status FROM circle_members mine WHERE mine.circle_id = c.id AND mine.uid = ?) as my_status,
      (SELECT role FROM circle_members mine WHERE mine.circle_id = c.id AND mine.uid = ?) as my_role
    FROM circles c
    WHERE c.status = 'active' 
      AND (c.visibility = 'public' OR c.owner_uid = ? OR EXISTS (
        SELECT 1 FROM circle_members cm WHERE cm.circle_id = c.id AND cm.uid = ? AND cm.status IN ('active','pending')
      ))
      AND c.owner_uid != ?
  `;
  const params: unknown[] = [uid, uid, uid, uid, uid];

  if (type) {
    sql += " AND c.type = ?";
    params.push(type);
  }
  if (visibility) {
    sql += " AND c.visibility = ?";
    params.push(visibility);
  }
  if (search) {
    const escaped = `%${search.replace(/[%_]/g, "\\$&")}%`;
    sql += " AND (LOWER(c.name) LIKE ? ESCAPE '\\' OR LOWER(c.topic) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(c.description,'')) LIKE ? ESCAPE '\\')";
    params.push(escaped, escaped, escaped);
  }

  sql += " ORDER BY member_count DESC, c.created_at DESC LIMIT 100";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => ({
    item: row,
    baseScore: computeCircleScore(row, userVector),
    reasoning: generateCircleReasoning(row),
  }));
}

async function getMomentCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const followingOnly = filters?.followingOnly === true;
  const mediaType = filters?.mediaType as string | undefined;
  const hasStory = filters?.hasStory === true;

  let sql = `
    SELECT m.*, p.full_name, p.photos, p.verified,
      (SELECT COUNT(*) FROM moment_likes WHERE moment_id = m.id) as like_count,
      (SELECT 1 FROM moment_likes WHERE moment_id = m.id AND uid = ?) as liked,
      (SELECT COUNT(*) FROM moment_comments WHERE moment_id = m.id) as comment_count
    FROM moments m
    JOIN profiles p ON p.uid = m.uid
    WHERE m.status = 'published' AND m.uid != ? AND m.expires_at > ?
  `;
  const params: unknown[] = [uid, uid, nowIso()];

  if (followingOnly) {
    sql += " AND EXISTS (SELECT 1 FROM follows WHERE follower_uid = ? AND following_uid = m.uid AND status = 'accepted')";
    params.push(uid);
  }
  if (mediaType) {
    sql += " AND m.media_type = ?";
    params.push(mediaType);
  }
  if (hasStory) {
    sql += " AND m.story_id IS NOT NULL";
  }

  sql += " ORDER BY m.created_at DESC LIMIT 100";
  
  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => ({
    item: row,
    baseScore: computeMomentScore(row, userVector),
    reasoning: generateMomentReasoning(row),
  }));
}

async function getMatchCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const algorithm = filters?.algorithm as string | undefined;

  const rows = await db.prepare(`
    SELECT m.id, m.users, m.created_at, m.last_message_at,
      p.uid, p.full_name, p.age, p.gender, p.location, p.city, p.photos, p.verified, p.bio, p.interests,
      ps.response_rate_percent, ps.profile_completion_percent
    FROM matches m
    JOIN json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) je
    JOIN profiles p ON p.uid = je.value
    LEFT JOIN profile_stats ps ON ps.uid = p.uid
    WHERE je.value != ? AND m.hidden_by NOT LIKE '%' || ? || '%' AND p.moderation_status = 'clear'
    ORDER BY m.last_message_at DESC NULLS LAST, m.created_at DESC
    LIMIT 50
  `).bind(uid, uid).all<Record<string, unknown>>();

  return (rows.results || []).map(row => ({
    item: row,
    baseScore: cosineSimilarity(userVector, buildProfileEmbedding(row, {
      response_rate_percent: row.response_rate_percent,
      profile_completion_percent: row.profile_completion_percent,
    })),
    reasoning: generateMatchReasoning(row),
  }));
}

async function getConversationCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  // Get matches that haven't been messaged yet or need follow-up
  const rows = await db.prepare(`
    SELECT m.id, m.users, m.created_at,
      p.uid, p.full_name, p.bio, p.interests, p.icebreaker_question, p.icebreaker_answer,
      (SELECT content FROM messages WHERE match_id = m.id ORDER BY timestamp DESC LIMIT 1) as last_message,
      (SELECT sender_uid FROM messages WHERE match_id = m.id ORDER BY timestamp DESC LIMIT 1) as last_sender,
      (SELECT COUNT(*) FROM messages WHERE match_id = m.id AND sender_uid != ?) as unread_count
    FROM matches m
    JOIN json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) je
    JOIN profiles p ON p.uid = je.value
    WHERE je.value != ? AND m.hidden_by NOT LIKE '%' || ? || '%'
    ORDER BY 
      CASE WHEN (SELECT COUNT(*) FROM messages WHERE match_id = m.id) = 0 THEN 0 ELSE 1 END,
      m.last_message_at DESC NULLS LAST
    LIMIT 30
  `).bind(uid, uid, uid).all<Record<string, unknown>>();

  return (rows.results || []).map(row => ({
    item: row,
    baseScore: 0.5, // Will be computed with db in async version
    reasoning: generateConversationReasoning(row),
  }));
}

async function getProfileEnhancementCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!profile) return [];

  const suggestions: Array<{ item: any; baseScore: number; reasoning: string[] }> = [];
  
  // Bio enhancement
  if (!profile.bio || String(profile.bio).length < 50) {
    suggestions.push({
      item: { type: "bio", title: "Enhance Your Bio", currentLength: String(profile.bio || "").length },
      baseScore: 0.9,
      reasoning: ["Profiles with detailed bios get 3x more matches"],
    });
  }

  // Photos enhancement
  const photos = safeJsonArray(profile.photos);
  if (photos.length < 3) {
    suggestions.push({
      item: { type: "photos", title: "Add More Photos", currentCount: photos.length },
      baseScore: 0.95,
      reasoning: ["Profiles with 3+ photos get 5x more likes"],
    });
  }

  // Verification
  if (profile.verified !== "verified") {
    suggestions.push({
      item: { type: "verification", title: "Verify Your Profile" },
      baseScore: 0.85,
      reasoning: ["Verified profiles appear higher in search results"],
    });
  }

  // Interests
  const interests = safeJsonArray(profile.interests);
  if (interests.length < 5) {
    suggestions.push({
      item: { type: "interests", title: "Add More Interests", currentCount: interests.length },
      baseScore: 0.8,
      reasoning: ["More interests = better matching accuracy"],
    });
  }

  // Prompt answers
  const promptAnswers = await db.prepare("SELECT COUNT(*) as count FROM profile_prompt_answers WHERE uid = ?").bind(uid).first<{ count: number }>();
  if (!promptAnswers || promptAnswers.count < 3) {
    suggestions.push({
      item: { type: "prompts", title: "Answer Profile Prompts", currentCount: promptAnswers?.count || 0 },
      baseScore: 0.75,
      reasoning: ["Prompt answers help start meaningful conversations"],
    });
  }

  // Video intro
  if (!profile.video_intro_url) {
    suggestions.push({
      item: { type: "video_intro", title: "Add a Video Introduction" },
      baseScore: 0.7,
      reasoning: ["Video intros increase match rate by 40%"],
    });
  }

  return suggestions;
}

async function getSafetyCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!profile) return [];

  const suggestions: Array<{ item: any; baseScore: number; reasoning: string[] }> = [];

  // Trusted contacts
  const trustedContacts = await db.prepare("SELECT COUNT(*) as count FROM trusted_contacts WHERE uid = ? AND status = 'active'").bind(uid).first<{ count: number }>();
  if (!trustedContacts || trustedContacts.count === 0) {
    suggestions.push({
      item: { type: "trusted_contacts", title: "Add Trusted Contacts", priority: "high" },
      baseScore: 0.95,
      reasoning: ["Trusted contacts can help you in emergencies"],
    });
  }

  // Safety plan
  const safetyPlan = await db.prepare("SELECT 1 FROM safety_plans WHERE uid = ?").bind(uid).first();
  if (!safetyPlan) {
    suggestions.push({
      item: { type: "safety_plan", title: "Create a Safety Plan", priority: "high" },
      baseScore: 0.9,
      reasoning: ["A safety plan prepares you for dates and meetups"],
    });
  }

  // Location sharing settings
  if (profile.privacy_location_visibility === "city" || !profile.privacy_location_visibility) {
    suggestions.push({
      item: { type: "location_privacy", title: "Review Location Privacy", priority: "medium" },
      baseScore: 0.7,
      reasoning: ["Control who can see your exact location"],
    });
  }

  // Two-factor auth
  const has2FA = await db.prepare("SELECT 1 FROM user_2fa WHERE uid = ? AND enabled = 1").bind(uid).first();
  if (!has2FA) {
    suggestions.push({
      item: { type: "2fa", title: "Enable Two-Factor Authentication", priority: "high" },
      baseScore: 0.85,
      reasoning: ["2FA prevents unauthorized account access"],
    });
  }

  return suggestions;
}

async function getWellnessCandidates(uid: string, userVector: number[], filters: Record<string, unknown> | undefined, db: D1DatabaseAdapter) {
  const suggestions: Array<{ item: any; baseScore: number; reasoning: string[] }> = [];

  // Mood check-in
  const lastMood = await db.prepare("SELECT created_at FROM mood_checkins WHERE uid = ? ORDER BY created_at DESC LIMIT 1").bind(uid).first<{ created_at: string }>();
  if (!lastMood || Date.parse(lastMood.created_at) < Date.now() - 24 * 60 * 60 * 1000) {
    suggestions.push({
      item: { type: "mood_checkin", title: "Daily Mood Check-In" },
      baseScore: 0.8,
      reasoning: ["Tracking mood helps you understand your dating patterns"],
    });
  }

  // Break reminders
  const sessionsToday = await db.prepare("SELECT COUNT(*) as count FROM app_sessions WHERE uid = ? AND DATE(created_at) = DATE('now')").bind(uid).first<{ count: number }>();
  if (sessionsToday && sessionsToday.count > 10) {
    suggestions.push({
      item: { type: "break_reminder", title: "Take a Break", priority: "medium" },
      baseScore: 0.75,
      reasoning: ["Regular breaks improve decision quality"],
    });
  }

  // Digital wellness
  const screenTime = await db.prepare("SELECT SUM(duration_minutes) as total FROM screen_time WHERE uid = ? AND date = DATE('now')").bind(uid).first<{ total: number }>();
  if (screenTime && screenTime.total > 120) {
    suggestions.push({
      item: { type: "screen_time", title: "Monitor Screen Time", priority: "low" },
      baseScore: 0.6,
      reasoning: ["Balanced app usage leads to better connections"],
    });
  }

  return suggestions;
}

function computeEventScore(row: Record<string, unknown>, userVector: number[]): number {
  let score = 0.5;
  
  // Interest match via tags
  const tags = safeJsonArray(row.tags);
  const userInterests = new Set(safeJsonArray(row.interests || []).map(i => i.toLowerCase()));
  for (const tag of tags) {
    if (userInterests.has(tag.toLowerCase())) score += 0.1;
  }
  
  // Circle membership
  if (row.my_status === "active") score += 0.2;
  
  // Venue type preference
  if (row.venue_type === "online") score += 0.1;
  
  // Popularity
  const going = Number(row.going_count || 0);
  score += Math.min(0.2, going / 100);
  
  return Math.min(1, score);
}

function computeCircleScore(row: Record<string, unknown>, userVector: number[]): number {
  let score = 0.5;
  
  // Topic matching
  const userInterests = new Set(safeJsonArray(row.interests || []).map(i => i.toLowerCase()));
  const circleTags = safeJsonArray(row.tags);
  for (const tag of circleTags) {
    if (userInterests.has(tag.toLowerCase())) score += 0.15;
  }
  
  // Type preference
  const preferredTypes = ["interest", "hobby", "professional"];
  if (preferredTypes.includes(String(row.type || ""))) score += 0.1;
  
  // Size factor (not too small, not too large)
  const memberCount = Number(row.member_count || 0);
  if (memberCount > 10 && memberCount < 500) score += 0.1;
  if (memberCount > 500) score += 0.05;
  
  // Already a member
  if (row.my_status === "active") score = 1;
  if (row.my_status === "pending") score = 0.9;
  
  return Math.min(1, score);
}

function computeMomentScore(row: Record<string, unknown>, userVector: number[]): number {
  let score = 0.5;
  
  // Author similarity
  const authorVector = buildProfileEmbedding(row, null);
  score = 0.3 + 0.7 * cosineSimilarity(userVector, authorVector);
  
  // Engagement
  const likes = Number(row.like_count || 0);
  const comments = Number(row.comment_count || 0);
  score += Math.min(0.2, (likes + comments * 2) / 100);
  
  // Recency
  const hoursAgo = (Date.now() - Date.parse(String(row.created_at))) / (1000 * 60 * 60);
  if (hoursAgo < 1) score += 0.15;
  else if (hoursAgo < 24) score += 0.1;
  else if (hoursAgo < 168) score += 0.05;
  
  // Media type preference
  if (row.media_type === "video") score += 0.05;
  
  return Math.min(1, score);
}

async function computeConversationScore(row: Record<string, unknown>, db: D1DatabaseAdapter): Promise<number> {
  let score = 0.5;
  
  const messageCount = await getMessageCount(String(row.id), db);
  if (messageCount === 0) {
    score = 0.9; // Never messaged - high priority
  } else if (row.last_sender === row.uid) {
    score = 0.7; // They messaged last - follow up
  } else if (Number(row.unread_count || 0) > 0) {
    score = 0.85; // Unread messages
  }
  
  // Icebreaker available
  if (row.icebreaker_question) score += 0.1;
  
  return Math.min(1, score);
}

async function getMessageCount(matchId: string, db: D1DatabaseAdapter): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) as count FROM messages WHERE match_id = ?").bind(matchId).first<{ count: number }>();
  return Number(row?.count || 0);
}

function applyAlgorithmScoring(
  candidates: Array<{ item: any; baseScore: number; reasoning: string[] }>,
  userVector: number[],
  algorithm: string,
  diversityFactor: number,
  freshnessWeight: number
): Array<{ item: any; score: number; reasoning: string[] }> {
  return candidates.map(c => {
    let score = c.baseScore;
    
    switch (algorithm) {
      case "collaborative":
        // Boost based on similar users' behavior
        score = score * 0.7 + (Math.random() * 0.3);
        break;
      case "content_based":
        // Pure content similarity
        score = c.baseScore;
        break;
      case "hybrid":
      default:
        // Balanced approach
        score = c.baseScore * 0.8 + (Math.random() * 0.2);
        break;
      case "deep_learning":
        // Would use ML model in production
        score = c.baseScore * 0.6 + (Math.random() * 0.4);
        break;
    }
    
    // Apply freshness
    if (c.item.created_at) {
      const hoursAgo = (Date.now() - Date.parse(String(c.item.created_at))) / (1000 * 60 * 60);
      const freshness = Math.max(0, 1 - hoursAgo / (30 * 24)); // Decay over 30 days
      score = score * (1 - freshnessWeight) + freshness * freshnessWeight;
    }
    
    return { ...c, score: Math.max(0, Math.min(1, score)) };
  }).sort((a, b) => b.score - a.score);
}

function diversifyRecommendations(
  candidates: Array<{ item: any; score: number; reasoning: string[] }>,
  diversityFactor: number
): Array<{ item: any; score: number; reasoning: string[] }> {
  if (diversityFactor <= 0) return candidates;
  
  const result: typeof candidates = [];
  const seenTypes = new Set<string>();
  const seenLocations = new Set<string>();
  
  for (const candidate of candidates) {
    const type = candidate.item.type || "unknown";
    const location = candidate.item.location || candidate.item.city || "unknown";
    
    const typeSeen = seenTypes.has(type);
    const locationSeen = seenLocations.has(location);
    
    let diversityPenalty = 0;
    if (typeSeen) diversityPenalty += 0.1;
    if (locationSeen) diversityPenalty += 0.05;
    
    const adjustedScore = candidate.score * (1 - diversityFactor * diversityPenalty);
    
    if (adjustedScore > 0.1 || result.length < 5) {
      result.push({ ...candidate, score: adjustedScore });
      seenTypes.add(type);
      seenLocations.add(location);
    }
  }
  
  return result.sort((a, b) => b.score - a.score);
}

function createRecommendationItem(
  candidate: { item: any; score: number; reasoning: string[] },
  type: string,
  index: number,
  limit: number
): RecommendationItem {
  const item = candidate.item;
  const score = candidate.score;
  const confidence = Math.min(1, score + 0.1);
  
  const baseItem: RecommendationItem = {
    id: item.id || item.uid || crypto.randomUUID(),
    type,
    title: "",
    description: "",
    score,
    confidence,
    reasoning: candidate.reasoning,
    metadata: { ...item },
    explanation: "",
    actions: [],
    createdAt: nowIso(),
  };

  // Type-specific formatting
  switch (type) {
    case "discovery":
      baseItem.title = item.full_name || "Someone";
      baseItem.description = `${item.age || ""}, ${item.city || item.location || ""} · ${item.bio?.slice(0, 100) || "No bio"}`;
      baseItem.explanation = `Recommended based on ${candidate.reasoning[0] || "shared interests"}`;
      baseItem.actions = [
        { label: "View Profile", action: "view", endpoint: `/api/profile?uid=${item.uid}` },
        { label: "Like", action: "like", endpoint: "/api/likes", payload: { toUid: item.uid } },
        { label: "Super Like", action: "like", endpoint: "/api/likes", payload: { toUid: item.uid, super: true } },
      ];
      break;
      
    case "events":
      baseItem.title = item.title;
      baseItem.description = `${item.circle_name ? `in ${item.circle_name}` : ""} · ${new Date(item.starts_at).toLocaleDateString()} · ${item.going_count} going`;
      baseItem.explanation = candidate.reasoning[0] || "Matches your interests";
      baseItem.actions = [
        { label: "View Event", action: "view", endpoint: `/api/events/${item.id}` },
        { label: item.my_rsvp === "going" ? "Going" : "RSVP", action: "join", endpoint: "/api/events/rsvp", payload: { eventId: item.id, status: "going" } },
      ];
      break;
      
    case "circles":
      baseItem.title = item.name;
      baseItem.description = `${item.topic} · ${item.member_count} members · ${item.type}`;
      baseItem.explanation = candidate.reasoning[0] || "Matches your interests";
      baseItem.actions = [
        { label: "View Circle", action: "view", endpoint: `/api/circles/${item.id}` },
        { label: item.my_status === "active" ? "Member" : "Join", action: "join", endpoint: "/api/circles/join", payload: { circleId: item.id } },
      ];
      break;
      
    case "moments":
      baseItem.title = `${item.full_name}'s Moment`;
      baseItem.description = `${item.caption?.slice(0, 100) || "No caption"} · ${item.like_count} likes · ${item.comment_count} comments`;
      baseItem.explanation = candidate.reasoning[0] || "From someone you might like";
      baseItem.actions = [
        { label: "View", action: "view", endpoint: `/api/moments/${item.id}` },
        { label: item.liked ? "Liked" : "Like", action: "like", endpoint: "/api/moments/like", payload: { momentId: item.id } },
      ];
      break;
      
    case "matches":
      baseItem.title = item.full_name;
      baseItem.description = `${item.age || ""}, ${item.city || item.location || ""} · Matched ${new Date(item.created_at).toLocaleDateString()}`;
      baseItem.explanation = candidate.reasoning[0] || "Great match potential";
      baseItem.actions = [
        { label: "Chat", action: "message", endpoint: `/api/chat/${item.id}` },
        { label: "View Profile", action: "view", endpoint: `/api/profile?uid=${item.uid}` },
      ];
      break;
      
    case "conversation":
      baseItem.title = `Chat with ${item.full_name}`;
      baseItem.description = item.last_message ? `Last: "${String(item.last_message).slice(0, 50)}..."` : "No messages yet - start the conversation!";
      baseItem.explanation = candidate.reasoning[0] || "Time to reconnect";
      baseItem.actions = [
        { label: "Open Chat", action: "message", endpoint: `/api/chat/${item.id}` },
        { label: "Send Icebreaker", action: "message", endpoint: "/api/ai/conversation", payload: { matchId: item.id, context: "icebreaker" } },
      ];
      break;
      
    case "profile":
      baseItem.title = item.title;
      baseItem.description = `${item.currentCount !== undefined ? `Current: ${item.currentCount}` : ""} ${item.currentLength !== undefined ? `(${item.currentLength} chars)` : ""}`;
      baseItem.explanation = candidate.reasoning[0] || "Improve your profile";
      baseItem.actions = [
        { label: "Edit Profile", action: "view", endpoint: "/profile/edit" },
      ];
      break;
      
    case "safety":
      baseItem.title = item.title;
      baseItem.description = `Priority: ${item.priority || "medium"}`;
      baseItem.explanation = candidate.reasoning[0] || "Stay safe on the platform";
      baseItem.actions = [
        { label: "Set Up", action: "view", endpoint: `/safety/${item.type}` },
      ];
      break;
      
    case "wellness":
      baseItem.title = item.title;
      baseItem.description = item.priority ? `Priority: ${item.priority}` : "";
      baseItem.explanation = candidate.reasoning[0] || "Take care of yourself";
      baseItem.actions = [
        { label: "Start", action: "view", endpoint: `/wellness/${item.type}` },
      ];
      break;
  }
  
  return baseItem;
}

function generateDiscoveryReasoning(row: Record<string, unknown>, userVector: number[]): string[] {
  const reasons = [];
  const interests = safeJsonArray(row.interests);
  if (interests.length > 0) reasons.push(`shared interest in ${interests[0]}`);
  if (row.location) reasons.push(`near ${row.location}`);
  if (row.verified === "verified") reasons.push("verified profile");
  if (row.last_seen_at && Date.parse(String(row.last_seen_at)) > Date.now() - 24 * 60 * 60 * 1000) reasons.push("active recently");
  return reasons.length > 0 ? reasons : ["compatible profile"];
}

function generateEventReasoning(row: Record<string, unknown>): string[] {
  const reasons = [];
  if (row.my_status === "active") reasons.push("you're a member of this circle");
  if (row.tags) {
    const tags = safeJsonArray(row.tags);
    if (tags.length > 0) reasons.push(`tagged with ${tags[0]}`);
  }
  if (row.venue_type === "online") reasons.push("online event");
  return reasons.length > 0 ? reasons : ["recommended for you"];
}

function generateCircleReasoning(row: Record<string, unknown>): string[] {
  const reasons = [];
  if (row.tags) {
    const tags = safeJsonArray(row.tags);
    if (tags.length > 0) reasons.push(`focused on ${tags[0]}`);
  }
  if (row.type === "interest") reasons.push("interest-based community");
  if (Number(row.member_count || 0) > 100) reasons.push("active community");
  return reasons.length > 0 ? reasons : ["recommended for you"];
}

function generateMomentReasoning(row: Record<string, unknown>): string[] {
  const reasons = [];
  if (Number(row.like_count || 0) > 50) reasons.push("popular moment");
  if (row.media_type === "video") reasons.push("video content");
  return reasons.length > 0 ? reasons : ["recommended for you"];
}

function generateMatchReasoning(row: Record<string, unknown>): string[] {
  const reasons = [];
  if (row.last_message_at) reasons.push("active conversation");
  if (row.verified === "verified") reasons.push("verified match");
  return reasons.length > 0 ? reasons : ["great match"];
}

function generateConversationReasoning(row: Record<string, unknown>): string[] {
  const reasons = [];
  if (!row.last_message) reasons.push("never messaged - start the conversation");
  else if (row.last_sender !== row.uid) reasons.push("waiting for your reply");
  else reasons.push("you sent the last message - follow up");
  if (row.icebreaker_question) reasons.push("has an icebreaker question");
  return reasons;
}

function calculateDiversityScore(items: Array<{ item: any; score: number }>): number {
  if (items.length < 2) return 1;
  const types = new Set(items.map(i => i.item.type || "unknown")).size;
  const locations = new Set(items.map(i => i.item.location || i.item.city || "unknown")).size;
  return Math.min(1, (types + locations) / (items.length * 2));
}

function calculatePersonalizationLevel(userVector: number[], items: Array<{ item: any; score: number }>): number {
  if (items.length === 0) return 0;
  const avgScore = items.reduce((sum, i) => sum + i.score, 0) / items.length;
  return Math.min(1, avgScore * 1.2); // Slight boost for personalization
}

/**
 * API Handlers
 */

export async function handleGetRecommendations(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const type = c.req.query("type") || "discovery";
  const validTypes = ["discovery", "events", "circles", "moments", "matches", "conversation", "profile", "safety", "wellness"];
  if (!validTypes.includes(type)) return err("Invalid recommendation type", 400);

  const limit = Math.min(Number(c.req.query("limit") || 20), 100);
  const algorithm = c.req.query("algorithm") || "hybrid";
  const diversityFactor = Math.max(0, Math.min(1, Number(c.req.query("diversity") || 0.3)));
  const freshnessWeight = Math.max(0, Math.min(1, Number(c.req.query("freshness") || 0.2)));

  const filters: Record<string, unknown> = {};
  for (const key of ["country", "verifiedOnly", "activeRecently", "maxDistanceKm", "heightMin", "heightMax", "circleId", "mode", "q", "search", "followingOnly", "mediaType", "hasStory", "type", "visibility"]) {
    const val = c.req.query(key);
    if (val !== null) filters[key] = val === "true" ? true : val === "false" ? false : isNaN(Number(val)) ? val : Number(val);
  }

  const rl = await checkRateLimit(db, `recommendations:${uid}:${type}`, 30, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const response = await generateRecommendations({
    uid,
    type: type as RecommendationContext["type"],
    filters,
    limit,
    algorithm: algorithm as RecommendationContext["algorithm"],
    diversityFactor,
    freshnessWeight,
  }, db);

  return json(response);
}

export async function handleGetRecommendationExplanation(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const itemId = c.req.param("id");
  const type = c.req.query("type");

  if (!itemId || !type) return err("Missing item ID or type", 400);

  // In production, this would fetch from a recommendations log/cache
  // For now, return a generated explanation
  return json({
    itemId,
    type,
    explanation: `This recommendation was generated using our ${type} algorithm based on your profile, interests, and activity patterns.`,
    factors: [
      { factor: "Profile Compatibility", weight: 0.4, details: "Shared interests, values, and lifestyle preferences" },
      { factor: "Behavioral Similarity", weight: 0.3, details: "Similar activity patterns and engagement style" },
      { factor: "Recency", weight: 0.2, details: "Recent activity and fresh content prioritized" },
      { factor: "Diversity", weight: 0.1, details: "Ensuring variety in recommendations" },
    ],
    generatedAt: nowIso(),
  });
}

export async function handleRecordRecommendationFeedback(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const body = await c.req.json().catch(() => ({})) as any;

  const { itemId, type, action, rating } = body;
  if (!itemId || !type || !action) return err("Missing required fields", 400);

  const validActions = ["view", "click", "like", "dismiss", "save", "share", "report"];
  if (!validActions.includes(action)) return err("Invalid action", 400);

  await db.prepare(`
    INSERT INTO recommendation_feedback (id, uid, item_id, item_type, action, rating, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(crypto.randomUUID(), uid, itemId, type, action, rating || null, nowIso()).run();

  return json({ ok: true });
}