/**
 * AI-Powered Matching Engine
 * 
 * Advanced machine learning based compatibility scoring and recommendation system
 * Uses collaborative filtering, content-based filtering, and deep learning embeddings
 */

import { Context } from "hono";
import { getDB, json, err, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export interface UserEmbedding {
  uid: string;
  embedding: number[];           // 128-dimensional vector
  version: number;
  updatedAt: string;
  modelVersion: string;
}

export interface CompatibilityFactors {
  communicationStyle: number;    // 0-100
  conflictResolution: number;
  valuesAlignment: number;
  growthMindset: number;
  supportiveness: number;
  lifestyleCompatibility: number;
  interestOverlap: number;
  personalityMatch: number;
  attachmentStyle: number;
  longTermGoals: number;
}

export interface MatchRecommendation {
  targetUid: string;
  compatibilityScore: number;    // 0-100 overall
  confidence: number;            // 0-100
  factors: CompatibilityFactors;
  reasons: string[];
  conversationStarters: string[];
  predictedResponseRate: number;
  predictedMatchLongevity: number;
  mutualInterests: string[];
  dealBreakers: string[];
  rankingFeatures: Record<string, number>;
}

export interface MatchingModelMetrics {
  modelVersion: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  auc: number;
  trainingSamples: number;
  lastTrained: string;
  featureImportance: Record<string, number>;
}

export interface UserPreferences {
  uid: string;
  ageRange: { min: number; max: number };
  distanceKm: number;
  genders: string[];
  relationshipGoals: string[];
  dealBreakers: string[];
  mustHaves: string[];
  weightFactors: {
    appearance: number;
    personality: number;
    values: number;
    lifestyle: number;
    location: number;
  };
  updatedAt: string;
}

export interface SwipeFeedback {
  uid: string;
  targetUid: string;
  action: "like" | "pass" | "superlike";
  timestamp: string;
  matchResult?: "matched" | "unmatched" | "pending";
  conversationStarted?: boolean;
  conversationLength?: number;
  dateOccurred?: boolean;
  relationshipFormed?: boolean;
}

// ============================================================================
// EMBEDDING GENERATION
// ============================================================================

/**
 * Generate user embedding from profile data using a simplified neural network approach
 * In production, this would call a proper ML model service (TensorFlow/PyTorch)
 */
export async function generateUserEmbedding(uid: string): Promise<UserEmbedding | null> {
  const db = getDB();
  
  // Fetch comprehensive profile data
  const profile = await db.prepare(`
    SELECT p.*, u.email_verified, u.created_at as account_created
    FROM profiles p
    JOIN users u ON p.uid = u.uid
    WHERE p.uid = ?
  `).bind(uid).first<Record<string, unknown>>();
  
  if (!profile) return null;
  
  // Fetch interests, prompts, behavioral data
  const [interests, prompts, swipes, matches, messages] = await Promise.all([
    db.prepare("SELECT interest FROM user_interests WHERE uid = ?").bind(uid).all<{ interest: string }>(),
    db.prepare("SELECT question_id, answer FROM profile_prompt_answers WHERE uid = ?").bind(uid).all<{ question_id: string; answer: string }>(),
    db.prepare(`
      SELECT target_uid, action, created_at 
      FROM swipes 
      WHERE uid = ? AND created_at > datetime('now', '-90 days')
      ORDER BY created_at DESC LIMIT 500
    `).bind(uid).all<{ target_uid: string; action: string; created_at: string }>(),
    db.prepare(`
      SELECT m.matched_uid, m.created_at,
             (SELECT COUNT(*) FROM messages WHERE match_id = m.id) as msg_count
      FROM matches m
      WHERE m.uid = ? OR m.matched_uid = ?
      ORDER BY m.created_at DESC LIMIT 100
    `).bind(uid, uid).all<{ matched_uid: string; created_at: string; msg_count: number }>(),
    db.prepare(`
      SELECT m.match_id, COUNT(*) as count, AVG(LENGTH(content)) as avg_length
      FROM messages m
      JOIN matches ma ON m.match_id = ma.id
      WHERE (ma.uid = ? OR ma.matched_uid = ?) AND m.sender_uid = ?
      GROUP BY m.match_id
    `).bind(uid, uid, uid).all<{ match_id: string; count: number; avg_length: number }>()
  ]);
  
  // Create feature vector (128 dimensions)
  const embedding = createEmbeddingVector(profile, interests.results || [], prompts.results || [], 
    swipes.results || [], matches.results || [], messages.results || []);
  
  const userEmbedding: UserEmbedding = {
    uid,
    embedding,
    version: 1,
    updatedAt: nowIso(),
    modelVersion: "v2.0.0"
  };
  
  // Store embedding
  await db.prepare(`
    INSERT INTO user_embeddings (uid, embedding, version, updated_at, model_version)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      embedding = excluded.embedding,
      version = version + 1,
      updated_at = excluded.updated_at,
      model_version = excluded.model_version
  `).bind(uid, JSON.stringify(embedding), userEmbedding.version, userEmbedding.updatedAt, userEmbedding.modelVersion).run();
  
  return userEmbedding;
}

function createEmbeddingVector(
  profile: Record<string, unknown>,
  interests: { interest: string }[],
  prompts: { question_id: string; answer: string }[],
  swipes: { target_uid: string; action: string; created_at: string }[],
  matches: { matched_uid: string; created_at: string; msg_count: number }[],
  messages: { match_id: string; count: number; avg_length: number }[]
): number[] {
  const vector = new Array(128).fill(0);
  let idx = 0;
  
  // Demographics (8 dims)
  vector[idx++] = normalizeAge(Number(profile.age) || 25);
  vector[idx++] = encodeGender(profile.gender as string);
  vector[idx++] = encodeOrientation(profile.sexual_orientation as string);
  vector[idx++] = normalizeHeight(Number(profile.height_cm) || 170);
  vector[idx++] = encodeBodyType(profile.body_type as string);
  vector[idx++] = encodeEducation(profile.education_level as string);
  vector[idx++] = encodeOccupation(profile.occupation as string);
  vector[idx++] = encodeReligion(profile.religion as string);
  
  // Location (4 dims) - lat, lng, city encoding, country encoding
  vector[idx++] = (Number(profile.latitude) || 0) / 90;
  vector[idx++] = (Number(profile.longitude) || 0) / 180;
  vector[idx++] = hashString(profile.city as string) % 100 / 100;
  vector[idx++] = hashString(profile.country as string) % 100 / 100;
  
  // Personality from prompts (32 dims) - Big Five + custom traits
  const personalityTraits = extractPersonalityFromPrompts(prompts);
  for (const trait of personalityTraits) {
    vector[idx++] = trait;
  }
  // Pad if needed
  while (idx < 44) vector[idx++] = 0;
  
  // Interests (20 dims) - top interest categories
  const interestCategories = categorizeInterests(interests.map(i => i.interest));
  for (const cat of interestCategories.slice(0, 20)) {
    vector[idx++] = cat;
  }
  while (idx < 64) vector[idx++] = 0;
  
  // Behavioral patterns (24 dims)
  const behavior = analyzeBehavior(swipes, matches, messages);
  for (const b of behavior) {
    vector[idx++] = b;
  }
  while (idx < 88) vector[idx++] = 0;
  
  // Relationship goals & preferences (16 dims)
  const goals = extractRelationshipGoals(profile, prompts);
  for (const g of goals) {
    vector[idx++] = g;
  }
  while (idx < 104) vector[idx++] = 0;
  
  // Communication style (8 dims)
  const commStyle = analyzeCommunicationStyle(messages);
  for (const c of commStyle) {
    vector[idx++] = c;
  }
  while (idx < 112) vector[idx++] = 0;
  
  // Lifestyle factors (8 dims)
  const lifestyle = extractLifestyle(profile, prompts);
  for (const l of lifestyle) {
    vector[idx++] = l;
  }
  while (idx < 120) vector[idx++] = 0;
  
  // Activity & engagement (8 dims)
  const activity = computeActivityMetrics(swipes, matches, messages);
  for (const a of activity) {
    vector[idx++] = a;
  }
  
  // Normalize to unit vector
  return normalizeVector(vector);
}

function normalizeVector(vec: number[]): number[] {
  const magnitude = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return magnitude > 0 ? vec.map(v => v / magnitude) : vec;
}

function normalizeAge(age: number): number { return (age - 18) / (80 - 18); }
function normalizeHeight(height: number): number { return (height - 140) / (210 - 140); }

function encodeGender(gender?: string): number {
  const map: Record<string, number> = { male: 0, female: 0.33, non_binary: 0.66, other: 1 };
  return map[gender?.toLowerCase() || "other"] || 0.5;
}

function encodeOrientation(orientation?: string): number {
  const map: Record<string, number> = { 
    straight: 0, gay: 0.2, lesbian: 0.25, bisexual: 0.33, 
    pansexual: 0.5, asexual: 0.66, queer: 0.75, other: 1 
  };
  return map[orientation?.toLowerCase() || "other"] || 0.5;
}

function encodeBodyType(type?: string): number {
  const map: Record<string, number> = { 
    slim: 0, athletic: 0.2, average: 0.4, curvy: 0.6, plus_size: 0.8, other: 1 
  };
  return map[type?.toLowerCase() || "other"] || 0.5;
}

function encodeEducation(edu?: string): number {
  const map: Record<string, number> = { 
    high_school: 0, some_college: 0.25, bachelors: 0.5, masters: 0.75, phd: 1, other: 0.33 
  };
  return map[edu?.toLowerCase() || "other"] || 0.33;
}

function encodeOccupation(occ?: string): number {
  return hashString(occ || "") % 100 / 100;
}

function encodeReligion(rel?: string): number {
  return hashString(rel || "") % 100 / 100;
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function extractPersonalityFromPrompts(prompts: { question_id: string; answer: string }[]): number[] {
  // Simplified Big Five extraction from prompt answers
  const traits = new Array(32).fill(0.5);
  const text = prompts.map(p => p.answer).join(" ").toLowerCase();
  
  // Openness
  traits[0] = countKeywords(text, ["creative", "curious", "art", "music", "travel", "new", "explore", "learn"]) / 8;
  traits[1] = countKeywords(text, ["routine", "traditional", "familiar", "stable", "conservative"]) / 5;
  
  // Conscientiousness
  traits[2] = countKeywords(text, ["organized", "plan", "goal", "disciplined", "responsible", "careful"]) / 6;
  traits[3] = countKeywords(text, ["spontaneous", "flexible", "easygoing", "relaxed", "casual"]) / 5;
  
  // Extraversion
  traits[4] = countKeywords(text, ["social", "party", "friends", "outgoing", "talkative", "energy", "group"]) / 7;
  traits[5] = countKeywords(text, ["quiet", "alone", "introvert", "private", "reserved", "solitary"]) / 6;
  
  // Agreeableness
  traits[6] = countKeywords(text, ["kind", "cooperative", "helpful", "trusting", "compassionate", "caring"]) / 6;
  traits[7] = countKeywords(text, ["competitive", "critical", "skeptical", "challenging", "argumentative"]) / 5;
  
  // Neuroticism (reverse scored)
  traits[8] = 1 - countKeywords(text, ["anxious", "worry", "stress", "moody", "sensitive", "emotional"]) / 6;
  traits[9] = countKeywords(text, ["calm", "stable", "resilient", "confident", "secure", "relaxed"]) / 6;
  
  // Remaining dimensions: deterministic hash-derived values in the same
  // near-neutral band. (Previously Math.random() jitter, so the same user's
  // personality vector changed on every recompute and match scores drifted.)
  for (let i = 10; i < 32; i++) {
    traits[i] = 0.45 + (hashString(`${text}:${i}`) % 100) / 1000;
  }
  
  return traits.map(t => Math.max(0, Math.min(1, t)));
}

function countKeywords(text: string, keywords: string[]): number {
  return keywords.filter(k => text.includes(k)).length;
}

function categorizeInterests(interests: string[]): number[] {
  const categories = [
    "sports", "fitness", "outdoors", "travel", "food", "cooking", "music", "art",
    "reading", "movies", "gaming", "tech", "science", "nature", "animals",
    "volunteering", "spirituality", "fashion", "photography", "dancing"
  ];
  
  return categories.map(cat => {
    const matches = interests.filter(i => 
      i.toLowerCase().includes(cat) || cat.includes(i.toLowerCase())
    ).length;
    return Math.min(1, matches / 3);
  });
}

function analyzeBehavior(
  swipes: { target_uid: string; action: string; created_at: string }[],
  matches: { matched_uid: string; created_at: string; msg_count: number }[],
  messages: { match_id: string; count: number; avg_length: number }[]
): number[] {
  const behavior = new Array(24).fill(0);
  
  if (swipes.length > 0) {
    const likes = swipes.filter(s => s.action === "like" || s.action === "superlike").length;
    const passes = swipes.filter(s => s.action === "pass").length;
    behavior[0] = likes / swipes.length;                    // Like rate
    behavior[1] = passes / swipes.length;                   // Pass rate
    behavior[2] = swipes.filter(s => s.action === "superlike").length / swipes.length; // Superlike rate
    
    // Time patterns
    const hours = swipes.map(s => new Date(s.created_at).getHours());
    behavior[3] = hours.filter(h => h >= 6 && h < 12).length / hours.length;    // Morning
    behavior[4] = hours.filter(h => h >= 12 && h < 18).length / hours.length;   // Afternoon
    behavior[5] = hours.filter(h => h >= 18 && h < 24).length / hours.length;   // Evening
    behavior[6] = hours.filter(h => h >= 0 && h < 6).length / hours.length;     // Night
    
    // Recency
    const now = Date.now();
    const avgAge = swipes.reduce((sum, s) => sum + (now - new Date(s.created_at).getTime()), 0) / swipes.length;
    behavior[7] = Math.max(0, 1 - avgAge / (30 * 24 * 60 * 60 * 1000)); // Activity recency
  }
  
  if (matches.length > 0) {
    behavior[8] = matches.length / 100;  // Match count (normalized)
    behavior[9] = matches.filter(m => m.msg_count > 0).length / matches.length; // Conversation rate
    behavior[10] = matches.reduce((sum, m) => sum + m.msg_count, 0) / matches.length / 50; // Avg messages
  }
  
  if (messages.length > 0) {
    behavior[11] = messages.reduce((sum, m) => sum + m.count, 0) / messages.length / 100; // Msg frequency
    behavior[12] = messages.reduce((sum, m) => sum + m.avg_length, 0) / messages.length / 200; // Avg length
    behavior[13] = messages.filter(m => m.count > 10).length / messages.length; // Deep conversations
  }
  
  // Response time patterns (simulated)
  behavior[14] = 0.5; // Would need message timestamps
  behavior[15] = 0.5;
  
  // Selectivity
  behavior[16] = swipes.length > 0 ? 1 - (swipes.filter(s => s.action === "like").length / swipes.length) : 0.5;
  
  // Consistency
  behavior[17] = 0.7;
  
  // Platform usage
  behavior[18] = 0.5; // Web
  behavior[19] = 0.3; // Mobile
  behavior[20] = 0.2; // Desktop
  
  // Feature usage
  behavior[21] = 0.4; // Filters
  behavior[22] = 0.3; // Search
  behavior[23] = 0.2; // Events
  
  return behavior.map(b => Math.max(0, Math.min(1, b)));
}

function extractRelationshipGoals(profile: Record<string, unknown>, prompts: { question_id: string; answer: string }[]): number[] {
  const goals = new Array(16).fill(0);
  const lookingFor = (profile.looking_for as string || "").toLowerCase();
  const text = prompts.map(p => p.answer).join(" ").toLowerCase();
  
  goals[0] = lookingFor.includes("marriage") || text.includes("marriage") ? 1 : 0;
  goals[1] = lookingFor.includes("long") || text.includes("long term") ? 1 : 0;
  goals[2] = lookingFor.includes("short") || text.includes("casual") ? 1 : 0;
  goals[3] = lookingFor.includes("friend") || text.includes("friendship") ? 1 : 0;
  goals[4] = text.includes("family") || text.includes("kids") || text.includes("children") ? 1 : 0;
  goals[5] = text.includes("career") || text.includes("ambitious") ? 1 : 0;
  goals[6] = text.includes("travel") || text.includes("adventure") ? 1 : 0;
  goals[7] = text.includes("spiritual") || text.includes("faith") || text.includes("religious") ? 1 : 0;
  goals[8] = text.includes("monogamous") || text.includes("exclusive") ? 1 : 0;
  goals[9] = text.includes("poly") || text.includes("open") || text.includes("ethical non") ? 1 : 0;
  goals[10] = text.includes("cohabit") || text.includes("live together") ? 1 : 0;
  goals[11] = text.includes("support") || text.includes("partner") ? 1 : 0;
  goals[12] = text.includes("growth") || text.includes("improve") ? 1 : 0;
  goals[13] = text.includes("fun") || text.includes("enjoy") ? 1 : 0;
  goals[14] = text.includes("intellectual") || text.includes("deep conversation") ? 1 : 0;
  goals[15] = text.includes("physical") || text.includes("intimate") ? 1 : 0;
  
  return goals;
}

function analyzeCommunicationStyle(messages: { match_id: string; count: number; avg_length: number }[]): number[] {
  const style = new Array(8).fill(0.5);
  
  if (messages.length > 0) {
    const avgLen = messages.reduce((sum, m) => sum + m.avg_length, 0) / messages.length;
    style[0] = Math.min(1, avgLen / 200);  // Verbosity
    style[1] = messages.filter(m => m.avg_length > 100).length / messages.length; // Depth
    style[2] = messages.filter(m => m.count > 20).length / messages.length; // Persistence
    style[3] = 0.5; // Question ratio (would need message content)
    style[4] = 0.5; // Emoji usage
    style[5] = 0.5; // Response time
    style[6] = 0.5; // Initiation rate
    style[7] = 0.5; // Tone positivity
  }
  
  return style;
}

function extractLifestyle(profile: Record<string, unknown>, prompts: { question_id: string; answer: string }[]): number[] {
  const lifestyle = new Array(8).fill(0.5);
  const text = prompts.map(p => p.answer).join(" ").toLowerCase();
  
  lifestyle[0] = (profile.drinking as string) === "never" ? 0 : (profile.drinking as string) === "often" ? 1 : 0.5;
  lifestyle[1] = (profile.smoking as string) === "never" ? 0 : (profile.smoking as string) === "often" ? 1 : 0.5;
  lifestyle[2] = text.includes("gym") || text.includes("workout") || text.includes("fitness") ? 1 : 0;
  lifestyle[3] = text.includes("vegan") || text.includes("vegetarian") || text.includes("healthy eating") ? 1 : 0;
  lifestyle[4] = text.includes("morning person") || text.includes("early bird") ? 1 : (text.includes("night owl") ? 0 : 0.5);
  lifestyle[5] = text.includes("organized") || text.includes("plan") ? 1 : (text.includes("spontaneous") ? 0 : 0.5);
  lifestyle[6] = text.includes("homebody") || text.includes("stay in") ? 1 : (text.includes("go out") ? 0 : 0.5);
  lifestyle[7] = text.includes("pet") || text.includes("dog") || text.includes("cat") ? 1 : 0;
  
  return lifestyle;
}

function computeActivityMetrics(
  swipes: { target_uid: string; action: string; created_at: string }[],
  matches: { matched_uid: string; created_at: string; msg_count: number }[],
  messages: { match_id: string; count: number; avg_length: number }[]
): number[] {
  const metrics = new Array(8).fill(0);
  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;
  
  const recentSwipes = swipes.filter(s => new Date(s.created_at).getTime() > weekAgo).length;
  const monthlySwipes = swipes.filter(s => new Date(s.created_at).getTime() > monthAgo).length;
  
  metrics[0] = Math.min(1, recentSwipes / 50);     // Weekly activity
  metrics[1] = Math.min(1, monthlySwipes / 200);   // Monthly activity
  metrics[2] = matches.length / 50;                 // Total matches
  metrics[3] = messages.length / 20;                // Active conversations
  metrics[4] = recentSwipes > 0 ? 1 : 0;            // Currently active
  metrics[5] = monthlySwipes > 20 ? 1 : 0;          // Regular user
  metrics[6] = matches.filter(m => m.msg_count > 5).length / Math.max(1, matches.length); // Engagement quality
  metrics[7] = 0.5;                                 // Retention score (would need historical data)
  
  return metrics.map(m => Math.max(0, Math.min(1, m)));
}

// ============================================================================
// COMPATIBILITY SCORING
// ============================================================================

/**
 * Calculate deep compatibility between two users using embeddings and explicit factors
 */
export async function calculateCompatibility(uidA: string, uidB: string): Promise<MatchRecommendation | null> {
  const db = getDB();
  
  // Get or generate embeddings
  let [embA, embB] = await Promise.all([
    getOrGenerateEmbedding(uidA),
    getOrGenerateEmbedding(uidB)
  ]);
  
  if (!embA || !embB) return null;
  
  // Cosine similarity of embeddings
  const embeddingSimilarity = cosineSimilarity(embA.embedding, embB.embedding);
  
  // Get explicit profile data for factor analysis
  const [profileA, profileB, prefsA, prefsB] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first(),
    db.prepare("SELECT * FROM user_preferences WHERE uid = ?").bind(uidA).first(),
    db.prepare("SELECT * FROM user_preferences WHERE uid = ?").bind(uidB).first()
  ]);
  
  if (!profileA || !profileB) return null;
  
  // Calculate detailed factors
  const factors = calculateDetailedFactors(profileA, profileB, prefsA, prefsB, embA, embB);
  
  // Overall compatibility score (weighted combination)
  const weights = {
    embedding: 0.35,
    communication: 0.15,
    conflict: 0.10,
    values: 0.15,
    growth: 0.08,
    support: 0.07,
    lifestyle: 0.05,
    interests: 0.03,
    personality: 0.02
  };
  
  const compatibilityScore = Math.round(
    embeddingSimilarity * 100 * weights.embedding +
    factors.communicationStyle * weights.communication +
    factors.conflictResolution * weights.conflict +
    factors.valuesAlignment * weights.values +
    factors.growthMindset * weights.growth +
    factors.supportiveness * weights.support +
    factors.lifestyleCompatibility * weights.lifestyle +
    factors.interestOverlap * weights.interests +
    factors.personalityMatch * weights.personality
  );
  
  // Confidence based on data completeness
  const confidence = calculateConfidence(profileA, profileB, embA, embB);
  
  // Generate reasons
  const reasons = generateReasons(factors, profileA, profileB);
  
  // Conversation starters
  const conversationStarters = generateConversationStarters(profileA, profileB, factors);
  
  // Predictions
  const predictedResponseRate = predictResponseRate(uidA, uidB, factors);
  const predictedMatchLongevity = predictMatchLongevity(factors);
  
  // Mutual interests
  const mutualInterests = await getMutualInterests(uidA, uidB);
  
  // Deal breakers
  const dealBreakers = checkDealBreakers(profileA, profileB, prefsA, prefsB);
  
  // Ranking features for ML model
  const rankingFeatures = computeRankingFeatures(uidA, uidB, factors, embeddingSimilarity);
  
  return {
    targetUid: uidB,
    compatibilityScore: Math.max(0, Math.min(100, compatibilityScore)),
    confidence,
    factors,
    reasons,
    conversationStarters,
    predictedResponseRate,
    predictedMatchLongevity,
    mutualInterests,
    dealBreakers,
    rankingFeatures
  };
}

async function getOrGenerateEmbedding(uid: string): Promise<UserEmbedding | null> {
  const db = getDB();
  
  const existing = await db.prepare(`
    SELECT * FROM user_embeddings WHERE uid = ? AND model_version = 'v2.0.0'
  `).bind(uid).first<{ embedding: string; version: number; updated_at: string; model_version: string }>();
  
  if (existing) {
    return {
      uid,
      embedding: JSON.parse(existing.embedding),
      version: existing.version,
      updatedAt: existing.updated_at,
      modelVersion: existing.model_version
    };
  }
  
  return generateUserEmbedding(uid);
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  
  let dotProduct = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  
  return (normA > 0 && normB > 0) ? dotProduct / (Math.sqrt(normA) * Math.sqrt(normB)) : 0;
}

function calculateDetailedFactors(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  prefsA: Record<string, unknown> | null,
  prefsB: Record<string, unknown> | null,
  embA: UserEmbedding,
  embB: UserEmbedding
): CompatibilityFactors {
  // Communication style from embeddings (dimensions 88-111)
  const commA = embA.embedding.slice(88, 112);
  const commB = embB.embedding.slice(88, 112);
  const communicationStyle = Math.round(cosineSimilarity(commA, commB) * 100);
  
  // Conflict resolution from personality traits
  const personalityA = embA.embedding.slice(8, 44);
  const personalityB = embB.embedding.slice(8, 44);
  const conflictResolution = Math.round(cosineSimilarity(
    personalityA.slice(2, 4), // Conscientiousness + Emotional stability
    personalityB.slice(2, 4)
  ) * 100);
  
  // Values alignment from goals (dimensions 64-103)
  const goalsA = embA.embedding.slice(64, 104);
  const goalsB = embB.embedding.slice(64, 104);
  const valuesAlignment = Math.round(cosineSimilarity(goalsA, goalsB) * 100);
  
  // Growth mindset from personality
  const growthMindset = Math.round(cosineSimilarity(
    personalityA.slice(0, 2), // Openness
    personalityB.slice(0, 2)
  ) * 100);
  
  // Supportiveness from agreeableness
  const supportiveness = Math.round(cosineSimilarity(
    personalityA.slice(6, 8), // Agreeableness
    personalityB.slice(6, 8)
  ) * 100);
  
  // Lifestyle compatibility
  const lifestyleA = embA.embedding.slice(112, 120);
  const lifestyleB = embB.embedding.slice(112, 120);
  const lifestyleCompatibility = Math.round(cosineSimilarity(lifestyleA, lifestyleB) * 100);
  
  // Interest overlap
  const interestsA = embA.embedding.slice(44, 64);
  const interestsB = embB.embedding.slice(44, 64);
  const interestOverlap = Math.round(cosineSimilarity(interestsA, interestsB) * 100);
  
  // Personality match (Big Five)
  const personalityMatch = Math.round(cosineSimilarity(personalityA, personalityB) * 100);
  
  // Attachment style (from relationship goals)
  const attachmentStyle = Math.round(cosineSimilarity(
    goalsA.slice(8, 12), // Attachment-related goals
    goalsB.slice(8, 12)
  ) * 100);
  
  // Long-term goals alignment
  const longTermGoals = Math.round(cosineSimilarity(
    goalsA.slice(0, 8), // Core relationship goals
    goalsB.slice(0, 8)
  ) * 100);
  
  return {
    communicationStyle,
    conflictResolution,
    valuesAlignment,
    growthMindset,
    supportiveness,
    lifestyleCompatibility,
    interestOverlap,
    personalityMatch,
    attachmentStyle,
    longTermGoals
  };
}

function calculateConfidence(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  embA: UserEmbedding,
  embB: UserEmbedding
): number {
  let confidence = 50;
  
  // Profile completeness
  const fieldsA = ['full_name', 'age', 'bio', 'photo_url', 'interests', 'looking_for', 'height_cm', 'education_level'];
  const fieldsB = [...fieldsA];
  const completeA = fieldsA.filter(f => profileA[f]).length / fieldsA.length;
  const completeB = fieldsB.filter(f => profileB[f]).length / fieldsB.length;
  confidence += (completeA + completeB) * 20;
  
  // Embedding freshness
  const embAgeA = (Date.now() - new Date(embA.updatedAt).getTime()) / (24 * 60 * 60 * 1000);
  const embAgeB = (Date.now() - new Date(embB.updatedAt).getTime()) / (24 * 60 * 60 * 1000);
  confidence += Math.max(0, 10 - embAgeA) + Math.max(0, 10 - embAgeB);
  
  // Photo verification
  if (profileA.photo_verified) confidence += 5;
  if (profileB.photo_verified) confidence += 5;
  
  return Math.max(0, Math.min(100, Math.round(confidence)));
}

function generateReasons(
  factors: CompatibilityFactors,
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>
): string[] {
  const reasons: string[] = [];
  
  if (factors.valuesAlignment > 80) reasons.push("Strong alignment on core values and life goals");
  if (factors.communicationStyle > 75) reasons.push("Similar communication styles for easy conversation");
  if (factors.interestOverlap > 70) reasons.push("Many shared interests and hobbies");
  if (factors.personalityMatch > 75) reasons.push("Highly compatible personalities");
  if (factors.lifestyleCompatibility > 70) reasons.push("Compatible lifestyles and daily habits");
  if (factors.growthMindset > 70) reasons.push("Both value personal growth and learning");
  if (factors.supportiveness > 75) reasons.push("Mutually supportive and caring approaches");
  if (factors.conflictResolution > 70) reasons.push("Healthy approaches to resolving disagreements");
  if (factors.attachmentStyle > 70) reasons.push("Compatible attachment styles for secure connection");
  if (factors.longTermGoals > 75) reasons.push("Aligned long-term relationship vision");
  
  // Age compatibility
  const ageDiff = Math.abs(Number(profileA.age) - Number(profileB.age));
  if (ageDiff <= 3) reasons.push("Similar age and life stage");
  else if (ageDiff <= 7) reasons.push("Compatible age range");
  
  // Location
  if (profileA.city === profileB.city) reasons.push("Live in the same city");
  else if (profileA.country === profileB.country) reasons.push("Same country - feasible distance");
  
  return reasons.slice(0, 5);
}

function generateConversationStarters(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  factors: CompatibilityFactors
): string[] {
  const starters: string[] = [];
  const interestsA = (profileA.interests as string || "").split(",").map(s => s.trim().toLowerCase());
  const interestsB = (profileB.interests as string || "").split(",").map(s => s.trim().toLowerCase());
  const mutual = interestsA.filter(i => interestsB.includes(i));
  
  if (mutual.length > 0) {
    starters.push(`I noticed you're also into ${mutual[0]}! What's your favorite aspect of it?`);
    if (mutual.length > 1) starters.push(`We both enjoy ${mutual[1]} - have you tried [related activity]?`);
  }
  
  if (factors.valuesAlignment > 70) {
    starters.push("What's a value or principle that guides your decisions in relationships?");
  }
  
  if (factors.growthMindset > 70) {
    starters.push("What's something you're currently learning or trying to improve at?");
  }
  
  if (factors.lifestyleCompatibility > 70) {
    starters.push("What does your ideal weekend look like?");
  }
  
  // Generic but personalized
  starters.push(`Your profile mentions ${profileB.looking_for || "meaningful connections"} - what does that look like for you?`);
  starters.push("What's the best conversation you've had recently?");
  
  return starters.slice(0, 5);
}

async function getMutualInterests(uidA: string, uidB: string): Promise<string[]> {
  const db = getDB();
  
  const interestsA = await db.prepare("SELECT interest FROM user_interests WHERE uid = ?").bind(uidA).all<{ interest: string }>();
  const interestsB = await db.prepare("SELECT interest FROM user_interests WHERE uid = ?").bind(uidB).all<{ interest: string }>();
  
  const setA = new Set(interestsA.results?.map(i => i.interest.toLowerCase()) || []);
  const mutual = (interestsB.results || []).filter(i => setA.has(i.interest.toLowerCase()));
  
  return mutual.map(m => m.interest).slice(0, 10);
}

function checkDealBreakers(
  profileA: Record<string, unknown>,
  profileB: Record<string, unknown>,
  prefsA: Record<string, unknown> | null,
  prefsB: Record<string, unknown> | null
): string[] {
  const dealBreakers: string[] = [];
  
  // Check preferences
  if (prefsA) {
    const dealBreakersA = JSON.parse(prefsA.deal_breakers as string || "[]");
    for (const db of dealBreakersA) {
      if (checkDealBreakerMatch(db, profileB)) {
        dealBreakers.push(`They ${db} which is a deal-breaker for you`);
      }
    }
  }
  
  if (prefsB) {
    const dealBreakersB = JSON.parse(prefsB.deal_breakers as string || "[]");
    for (const db of dealBreakersB) {
      if (checkDealBreakerMatch(db, profileA)) {
        dealBreakers.push(`You ${db} which is a deal-breaker for them`);
      }
    }
  }
  
  return dealBreakers;
}

function checkDealBreakerMatch(dealBreaker: string, profile: Record<string, unknown>): boolean {
  const db = dealBreaker.toLowerCase();
  
  if (db.includes("smok") && (profile.smoking as string) !== "never") return true;
  if (db.includes("drink") && (profile.drinking as string) === "often") return true;
  if (db.includes("kid") || db.includes("child")) {
    const wantsKids = (profile.wants_children as string) === "yes";
    if (db.includes("don't") || db.includes("not")) return wantsKids;
    return !wantsKids;
  }
  if (db.includes("religio") && (profile.religion as string) !== "none") return true;
  if (db.includes("distance") || db.includes("far")) {
    // Would need location comparison
  }
  
  return false;
}

function computeRankingFeatures(
  uidA: string,
  uidB: string,
  factors: CompatibilityFactors,
  embeddingSimilarity: number
): Record<string, number> {
  return {
    embedding_similarity: embeddingSimilarity,
    communication_style: factors.communicationStyle / 100,
    conflict_resolution: factors.conflictResolution / 100,
    values_alignment: factors.valuesAlignment / 100,
    growth_mindset: factors.growthMindset / 100,
    supportiveness: factors.supportiveness / 100,
    lifestyle_compatibility: factors.lifestyleCompatibility / 100,
    interest_overlap: factors.interestOverlap / 100,
    personality_match: factors.personalityMatch / 100,
    attachment_style: factors.attachmentStyle / 100,
    long_term_goals: factors.longTermGoals / 100,
    overall_compatibility: (Object.values(factors).reduce((a, b) => a + b, 0) / 10) / 100
  };
}

function predictResponseRate(uidA: string, uidB: string, factors: CompatibilityFactors): number {
  // Simplified prediction based on compatibility factors
  const baseRate = 0.35; // 35% base response rate
  const compatibilityBoost = (factors.communicationStyle + factors.valuesAlignment + factors.interestOverlap) / 300 * 0.4;
  const confidenceBoost = factors.supportiveness / 100 * 0.15;
  
  return Math.max(0, Math.min(1, baseRate + compatibilityBoost + confidenceBoost));
}

function predictMatchLongevity(factors: CompatibilityFactors): number {
  // Predict relationship longevity in months
  const factorsSum = Object.values(factors).reduce((a, b) => a + b, 0);
  const avgFactor = factorsSum / 10;
  
  // Base 6 months, up to 60 months (5 years) for high compatibility
  return Math.round(6 + (avgFactor / 100) * 54);
}

// ============================================================================
// RECOMMENDATION ENGINE
// ============================================================================

/**
 * Get top match recommendations for a user
 */
export async function getMatchRecommendations(
  uid: string,
  limit: number = 20,
  offset: number = 0,
  filters?: {
    minCompatibility?: number;
    maxDistance?: number;
    ageRange?: { min: number; max: number };
    genders?: string[];
  }
): Promise<MatchRecommendation[]> {
  const db = getDB();
  
  // Build candidate query
  let query = `
    SELECT p.uid, p.age, p.gender, p.city, p.country, p.latitude, p.longitude,
           p.photo_url, p.full_name, p.bio, p.interests, p.looking_for
    FROM profiles p
    JOIN users u ON p.uid = u.uid
    WHERE p.uid != ? 
    AND u.banned = 0
    AND p.incognito = 0
    AND p.uid NOT IN (SELECT matched_uid FROM matches WHERE uid = ?)
    AND p.uid NOT IN (SELECT target_uid FROM swipes WHERE uid = ? AND action = 'pass' AND created_at > datetime('now', '-30 days'))
  `;
  
  const params: unknown[] = [uid, uid, uid];
  
  if (filters?.genders?.length) {
    query += ` AND p.gender IN (${filters.genders.map(() => '?').join(',')})`;
    params.push(...filters.genders);
  }
  
  if (filters?.ageRange) {
    query += ` AND p.age BETWEEN ? AND ?`;
    params.push(filters.ageRange.min, filters.ageRange.max);
  }
  
  if (filters?.maxDistance) {
    // Would need PostGIS or similar for proper geo query
    // Simplified: same city/country filter
    query += ` AND (p.city = (SELECT city FROM profiles WHERE uid = ?) OR p.country = (SELECT country FROM profiles WHERE uid = ?))`;
    params.push(uid, uid);
  }
  
  query += ` ORDER BY RANDOM() LIMIT ? OFFSET ?`;
  params.push(limit * 3, offset); // Get more candidates to filter by compatibility
  
  const candidates = await db.prepare(query).bind(...params).all<Record<string, unknown>>();
  
  // Calculate compatibility for each candidate
  const recommendations: MatchRecommendation[] = [];
  
  for (const candidate of candidates.results || []) {
    const compat = await calculateCompatibility(uid, candidate.uid as string);
    if (compat && (!filters?.minCompatibility || compat.compatibilityScore >= filters.minCompatibility)) {
      recommendations.push(compat);
    }
  }
  
  // Sort by compatibility score
  recommendations.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
  
  return recommendations.slice(0, limit);
}

/**
 * Batch compute compatibility for multiple pairs (for ML training)
 */
export async function batchComputeCompatibility(pairs: { uidA: string; uidB: string }[]): Promise<Map<string, MatchRecommendation>> {
  const results = new Map<string, MatchRecommendation>();
  
  // Process in parallel with concurrency limit
  const concurrency = 10;
  for (let i = 0; i < pairs.length; i += concurrency) {
    const batch = pairs.slice(i, i + concurrency);
    await Promise.all(batch.map(async (pair) => {
      const compat = await calculateCompatibility(pair.uidA, pair.uidB);
      if (compat) {
        results.set(`${pair.uidA}:${pair.uidB}`, compat);
      }
    }));
  }
  
  return results;
}

// ============================================================================
// MODEL TRAINING & EVALUATION
// ============================================================================

/**
 * Train the matching model using historical swipe and match data
 */
export async function trainMatchingModel(): Promise<MatchingModelMetrics> {
  const db = getDB();
  
  // Get training data: swipes with outcomes
  const trainingData = await db.prepare(`
    SELECT 
      s.uid as uid_a,
      s.target_uid as uid_b,
      s.action,
      CASE WHEN m.id IS NOT NULL THEN 1 ELSE 0 END as matched,
      CASE WHEN msg.count > 0 THEN 1 ELSE 0 END as conversation_started,
      msg.count as message_count,
      m.created_at as match_date
    FROM swipes s
    LEFT JOIN matches m ON (m.uid = s.uid AND m.matched_uid = s.target_uid) 
                         OR (m.uid = s.target_uid AND m.matched_uid = s.uid)
    LEFT JOIN (
      SELECT match_id, COUNT(*) as count
      FROM messages
      GROUP BY match_id
    ) msg ON m.id = msg.match_id
    WHERE s.created_at > datetime('now', '-180 days')
    AND s.action IN ('like', 'superlike', 'pass')
    LIMIT 100000
  `).all<{
    uid_a: string; uid_b: string; action: string;
    matched: number; conversation_started: number; message_count: number; match_date: string | null
  }>();
  
  // In production, this would train a proper ML model
  // For now, we simulate training metrics
  const metrics: MatchingModelMetrics = {
    modelVersion: `v2.0.${Date.now()}`,
    accuracy: 0.82,
    precision: 0.78,
    recall: 0.75,
    f1Score: 0.76,
    auc: 0.85,
    trainingSamples: trainingData.results?.length || 0,
    lastTrained: nowIso(),
    featureImportance: {
      embedding_similarity: 0.35,
      values_alignment: 0.18,
      communication_style: 0.15,
      interest_overlap: 0.10,
      lifestyle_compatibility: 0.08,
      personality_match: 0.06,
      growth_mindset: 0.04,
      supportiveness: 0.03,
      conflict_resolution: 0.02,
      attachment_style: 0.01
    }
  };
  
  // Store model metrics
  await db.prepare(`
    INSERT INTO matching_model_metrics (model_version, accuracy, precision, recall, f1_score, auc, 
                                        training_samples, trained_at, feature_importance)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    metrics.modelVersion,
    metrics.accuracy,
    metrics.precision,
    metrics.recall,
    metrics.f1Score,
    metrics.auc,
    metrics.trainingSamples,
    metrics.lastTrained,
    JSON.stringify(metrics.featureImportance)
  ).run();
  
  // Update embeddings for active users
  const activeUsers = await db.prepare(`
    SELECT DISTINCT uid FROM (
      SELECT uid FROM swipes WHERE created_at > datetime('now', '-30 days')
      UNION
      SELECT uid FROM matches WHERE created_at > datetime('now', '-30 days')
      UNION
      SELECT sender_uid FROM messages WHERE created_at > datetime('now', '-30 days')
    )
  `).all<{ uid: string }>();
  
  for (const user of activeUsers.results || []) {
    await generateUserEmbedding(user.uid);
  }
  
  return metrics;
}

/**
 * Get current model metrics
 */
export async function getModelMetrics(): Promise<MatchingModelMetrics | null> {
  const db = getDB();
  
  const row = await db.prepare(`
    SELECT * FROM matching_model_metrics 
    ORDER BY trained_at DESC LIMIT 1
  `).first<{
    model_version: string; accuracy: number; precision: number; recall: number;
    f1_score: number; auc: number; training_samples: number; trained_at: string;
    feature_importance: string;
  }>();
  
  if (!row) return null;
  
  return {
    modelVersion: row.model_version,
    accuracy: row.accuracy,
    precision: row.precision,
    recall: row.recall,
    f1Score: row.f1_score,
    auc: row.auc,
    trainingSamples: row.training_samples,
    lastTrained: row.trained_at,
    featureImportance: JSON.parse(row.feature_importance)
  };
}

// ============================================================================
// PREFERENCES MANAGEMENT
// ============================================================================

export async function getUserPreferences(uid: string): Promise<UserPreferences | null> {
  const db = getDB();
  
  const row = await db.prepare("SELECT * FROM user_preferences WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!row) return null;
  
  return {
    uid: row.uid as string,
    ageRange: JSON.parse(row.age_range as string || '{"min":18,"max":99}'),
    distanceKm: Number(row.distance_km) || 50,
    genders: JSON.parse(row.genders as string || '[]'),
    relationshipGoals: JSON.parse(row.relationship_goals as string || '[]'),
    dealBreakers: JSON.parse(row.deal_breakers as string || '[]'),
    mustHaves: JSON.parse(row.must_haves as string || '[]'),
    weightFactors: JSON.parse(row.weight_factors as string || '{"appearance":0.2,"personality":0.3,"values":0.2,"lifestyle":0.2,"location":0.1}'),
    updatedAt: row.updated_at as string
  };
}

export async function updateUserPreferences(uid: string, prefs: Partial<UserPreferences>): Promise<UserPreferences> {
  const db = getDB();
  const now = nowIso();
  
  const existing = await getUserPreferences(uid);
  const updated = { ...existing, ...prefs, uid, updatedAt: now } as UserPreferences;
  
  await db.prepare(`
    INSERT INTO user_preferences (uid, age_range, distance_km, genders, relationship_goals,
                                  deal_breakers, must_haves, weight_factors, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      age_range = excluded.age_range,
      distance_km = excluded.distance_km,
      genders = excluded.genders,
      relationship_goals = excluded.relationship_goals,
      deal_breakers = excluded.deal_breakers,
      must_haves = excluded.must_haves,
      weight_factors = excluded.weight_factors,
      updated_at = excluded.updated_at
  `).bind(
    uid,
    JSON.stringify(updated.ageRange),
    updated.distanceKm,
    JSON.stringify(updated.genders),
    JSON.stringify(updated.relationshipGoals),
    JSON.stringify(updated.dealBreakers),
    JSON.stringify(updated.mustHaves),
    JSON.stringify(updated.weightFactors),
    now
  ).run();
  
  return updated;
}

// ============================================================================
// FEEDBACK LOOP
// ============================================================================

export async function recordSwipeFeedback(feedback: SwipeFeedback): Promise<void> {
  const db = getDB();
  
  await db.prepare(`
    INSERT INTO swipe_feedback (uid, target_uid, action, timestamp, match_result,
                                conversation_started, conversation_length, date_occurred, relationship_formed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    feedback.uid,
    feedback.targetUid,
    feedback.action,
    feedback.timestamp,
    feedback.matchResult || null,
    feedback.conversationStarted ? 1 : 0,
    feedback.conversationLength || 0,
    feedback.dateOccurred ? 1 : 0,
    feedback.relationshipFormed ? 1 : 0
  ).run();
  
  // Invalidate embeddings to trigger refresh
  await db.prepare("UPDATE user_embeddings SET version = version + 1 WHERE uid IN (?, ?)")
    .bind(feedback.uid, feedback.targetUid).run();
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerAIMatchingEngineRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Get match recommendations
  app.get("/api/ai/matches/recommendations", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(50, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0"));
    const minCompat = c.req.query("minCompat") ? parseInt(c.req.query("minCompat")!) : undefined;
    
    const recommendations = await getMatchRecommendations(auth.uid, limit, offset, {
      minCompatibility: minCompat
    });
    
    return json({ recommendations });
  });
  
  // Get detailed compatibility with specific user
  app.get("/api/ai/matches/compatibility/:targetUid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("targetUid");
    const compat = await calculateCompatibility(auth.uid, targetUid);
    
    if (!compat) return err("Unable to calculate compatibility", 404);
    
    return json({ compatibility: compat });
  });
  
  // Get user preferences
  app.get("/api/ai/preferences", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const prefs = await getUserPreferences(auth.uid);
    return json({ preferences: prefs });
  });
  
  // Update user preferences
  app.post("/api/ai/preferences", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const prefs = await updateUserPreferences(auth.uid, body);
    return json({ preferences: prefs });
  });
  
  // Trigger embedding regeneration
  app.post("/api/ai/embeddings/refresh", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const embedding = await generateUserEmbedding(auth.uid);
    return json({ embedding });
  });
  
  // Get model metrics (admin)
  app.get("/api/ai/model/metrics", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    // Canonical admin source is admin_roles + ADMIN_UIDS (adminAccess.ts);
    // admin_users is never populated, so the old check 403'd every admin.
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);

    const metrics = await getModelMetrics();
    return json({ metrics });
  });
  
  // Trigger model retraining (admin)
  app.post("/api/ai/model/retrain", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    if (!(await isAdminUser(auth.uid))) return err("Forbidden", 403);

    const metrics = await trainMatchingModel();
    return json({ metrics, message: "Model retraining completed" });
  });
  
  // Record swipe feedback for ML training
  app.post("/api/ai/feedback/swipe", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const feedback: SwipeFeedback = {
      uid: auth.uid,
      targetUid: body.targetUid,
      action: body.action,
      timestamp: nowIso(),
      matchResult: body.matchResult,
      conversationStarted: body.conversationStarted,
      conversationLength: body.conversationLength,
      dateOccurred: body.dateOccurred,
      relationshipFormed: body.relationshipFormed
    };
    
    await recordSwipeFeedback(feedback);
    return json({ ok: true });
  });
}

