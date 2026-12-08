/**
 * AI Matchmaking Engine
 * 
 * Advanced AI-powered matchmaking with deep learning, behavioral analysis,
 * and real-time compatibility scoring.
 */

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface MatchmakingSignal {
  uid: string;
  // Behavioral signals
  swipePattern: "quick" | "deliberate" | "selective" | "exploratory";
  responseTimeAvg: number; // milliseconds
  conversationDepth: number; // average messages per match
  engagementScore: number; // 0-100
  peakActiveHours: number[]; // hours 0-23
  sessionDuration: number; // average minutes per session
  
  // Preference signals
  preferredCategories: string[];
  interestVector: number[]; // embedding
  dealbreakers: string[];
  mustHaves: string[];
  
  // Compatibility signals
  communicationStyle: "direct" | "thoughtful" | "playful" | "reserved" | "expressive";
  emotionalAvailability: number; // 0-100
  relationshipGoals: "casual" | "dating" | "serious" | "marriage" | "open";
  attachmentStyle: "secure" | "anxious" | "avoidant" | "disorganized";
  
  // Success signals
  matchRate: number; // matches per 100 swipes
  conversationRate: number; // conversations per match
  dateRate: number; // dates per conversation
  relationshipRate: number; // relationships per date
  
  updatedAt: string;
}

export interface CompatibilityScore {
  uid: string;
  overallScore: number; // 0-100
  breakdown: {
    interests: number;
    values: number;
    lifestyle: number;
    communication: number;
    goals: number;
    chemistry: number;
    timing: number;
    location: number;
  };
  reasons: string[];
  redFlags: string[];
  greenFlags: string[];
  aiConfidence: number; // 0-1
  suggestedApproach: string;
  conversationStarters: string[];
  predictedOutcome: "high" | "medium" | "low";
  updatedAt: string;
}

export interface MatchmakingCandidate {
  uid: string;
  profile: {
    fullName: string;
    age: number;
    city: string;
    photos: string[];
    bio: string;
    interests: string[];
    verified: string;
    lookingFor: string;
  };
  compatibility: CompatibilityScore;
  mutualFriends: number;
  mutualInterests: string[];
  distanceKm: number;
  lastActive: string;
  isOnline: boolean;
  matchProbability: number;
}

// In-memory cache for real-time scoring
const compatibilityCache = new Map<string, { score: CompatibilityScore; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Analyze user's complete behavioral profile for matchmaking
 */
export async function analyzeUserBehavior(uid: string): Promise<MatchmakingSignal | null> {
  const db = getDB();
  
  const [
    profile,
    swipeStats,
    messageStats,
    matchStats,
    activityHours,
    interestData,
    preferenceData,
    successMetrics
  ] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first(),
    db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN action IN ('like', 'super_like', 'right') THEN 1 ELSE 0 END) as rightSwipes,
        AVG(CASE WHEN action IN ('like', 'super_like', 'right') THEN 1 ELSE 0 END) as rightRatio,
        MIN(created_at) as firstSwipe,
        MAX(created_at) as lastSwipe
      FROM swipes WHERE swiper_uid = ?
    `).bind(uid).first(),
    db.prepare(`
      SELECT 
        COUNT(*) as totalMessages,
        AVG(LENGTH(content)) as avgLength,
        COUNT(DISTINCT match_id) as conversationsCount,
        AVG(response_time_ms) as avgResponseTime
      FROM messages WHERE sender_uid = ?
    `).bind(uid).first(),
    db.prepare(`
      SELECT 
        COUNT(*) as totalMatches,
        COUNT(CASE WHEN created_at > datetime('now', '-30 days') THEN 1 END) as recentMatches
      FROM matches WHERE users LIKE ?
    `).bind(`%"${uid}"%`).first(),
    db.prepare(`
      SELECT CAST(strftime('%H', timestamp) AS INTEGER) as hr, COUNT(*) as cnt
      FROM messages WHERE sender_uid = ? AND timestamp > datetime('now', '-90 days')
      GROUP BY hr ORDER BY cnt DESC LIMIT 5
    `).bind(uid).all(),
    db.prepare("SELECT interests FROM profiles WHERE uid = ?").bind(uid).first(),
    db.prepare("SELECT age_min, age_max, looking_for, smoking, drinking, exercise, diet, kids, politics, religion FROM profiles WHERE uid = ?").bind(uid).first(),
    db.prepare(`
      SELECT 
        (SELECT COUNT(*) FROM matches WHERE users LIKE ?) as totalMatches,
        (SELECT COUNT(*) FROM messages WHERE sender_uid = ?) as totalMessages,
        (SELECT COUNT(DISTINCT match_id) FROM messages WHERE sender_uid = ?) as conversationsStarted
    `).bind(`%"${uid}"%`, uid, uid).first(),
  ]);

  if (!profile) return null;

  // Calculate swipe pattern
  const totalSwipes = Number(swipeStats?.total || 0);
  const rightSwipes = Number(swipeStats?.rightSwipes || 0);
  const rightRatio = totalSwipes > 0 ? rightSwipes / totalSwipes : 0.4;
  
  let swipePattern: MatchmakingSignal["swipePattern"] = "deliberate";
  if (rightRatio > 0.7) swipePattern = "quick";
  else if (rightRatio < 0.25) swipePattern = "selective";
  else if (totalSwipes > 500) swipePattern = "exploratory";

  // Communication style from message length
  const avgLen = Number(messageStats?.avgLength || 0);
  let communicationStyle: MatchmakingSignal["communicationStyle"] = "thoughtful";
  if (avgLen > 0 && avgLen < 50) communicationStyle = "direct";
  else if (avgLen > 200) communicationStyle = "reserved";
  else if (avgLen >= 80 && avgLen <= 150) communicationStyle = "playful";
  else if (avgLen > 150) communicationStyle = "expressive";

  // Peak active hours
  const peakActiveHours = (activityHours.results || [])
    .map((r: any) => Number(r.hr))
    .filter((h: number) => Number.isInteger(h) && h >= 0 && h < 24);

  // Interest vector (simplified - in production use embeddings)
  const interests = new Set<string>();
  try { JSON.parse(profile.interests || "[]").forEach((i: string) => interests.add(i.toLowerCase())); } catch {}
  const preferredCategories = Array.from(interests).slice(0, 20);

  // Calculate rates
  const totalMatches = Number(matchStats?.totalMatches || 0);
  const conversationsStarted = Number(successMetrics?.conversationsStarted || 0);
  const matchRate = totalSwipes > 0 ? (totalMatches / totalSwipes) * 100 : 0;
  const conversationRate = totalMatches > 0 ? (conversationsStarted / totalMatches) * 100 : 0;

  return {
    uid,
    swipePattern,
    responseTimeAvg: Number(messageStats?.avgResponseTime || 0),
    conversationDepth: totalMatches > 0 ? Number(messageStats?.totalMessages || 0) / totalMatches : 0,
    engagementScore: Math.min(100, matchRate * 10 + conversationRate * 2),
    peakActiveHours,
    sessionDuration: 15, // placeholder
    preferredCategories,
    interestVector: [], // would be computed from embeddings
    dealbreakers: [],
    mustHaves: [],
    communicationStyle,
    emotionalAvailability: 70, // placeholder - would be computed
    relationshipGoals: "dating",
    attachmentStyle: "secure",
    matchRate,
    conversationRate,
    dateRate: 0,
    relationshipRate: 0,
    updatedAt: nowIso(),
  };
}

/**
 * Compute deep compatibility between two users
 */
export async function computeCompatibility(viewerUid: string, targetUid: string): Promise<CompatibilityScore | null> {
  const cacheKey = `${viewerUid}:${targetUid}`;
  const cached = compatibilityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.score;
  }

  const db = getDB();
  
  const [viewer, target] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(viewerUid).first(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(targetUid).first(),
  ]);

  if (!viewer || !target) return null;

  // Get behavioral signals for both
  const [viewerBehavior, targetBehavior] = await Promise.all([
    analyzeUserBehavior(viewerUid),
    analyzeUserBehavior(targetUid),
  ]);

  // Compute compatibility dimensions
  const viewerInterests = new Set<string>(JSON.parse(String(viewer.interests || "[]")).map((i: string) => i.toLowerCase()));
  const targetInterests = new Set<string>(JSON.parse(String(target.interests || "[]")).map((i: string) => i.toLowerCase()));
  const sharedInterests = [...viewerInterests].filter(i => targetInterests.has(i));
  
  const interestsScore = Math.min(100, sharedInterests.length * 12 + (viewerInterests.size > 0 ? 20 : 0));
  
  // Values alignment (lifestyle, politics, religion, etc.)
  const valueFields = ["smoking", "drinking", "exercise", "diet", "kids", "politics", "religion", "chronotype"];
  let valuesMatches = 0;
  let valuesTotal = 0;
  for (const field of valueFields) {
    const vVal = viewer[field];
    const tVal = target[field];
    if (vVal && tVal) {
      valuesTotal++;
      if (vVal === tVal) valuesMatches++;
    }
  }
  const valuesScore = valuesTotal > 0 ? (valuesMatches / valuesTotal) * 100 : 50;

  // Lifestyle compatibility
  const lifestyleScore = computeLifestyleCompatibility(viewer, target);
  
  // Communication compatibility
  const commScore = viewerBehavior && targetBehavior 
    ? computeCommunicationCompatibility(viewerBehavior, targetBehavior)
    : 50;

  // Goals compatibility
  const goalsScore = computeGoalsCompatibility(viewer, target);
  
  // Chemistry (behavioral synergy)
  const chemistryScore = viewerBehavior && targetBehavior
    ? computeChemistryScore(viewerBehavior, targetBehavior)
    : 50;

  // Timing compatibility (active hours overlap)
  const timingScore = viewerBehavior && targetBehavior
    ? computeTimingCompatibility(viewerBehavior, targetBehavior)
    : 50;

  // Location compatibility
  const locationScore = computeLocationCompatibility(viewer, target);

  // Overall weighted score
  const weights = {
    interests: 0.20,
    values: 0.20,
    lifestyle: 0.15,
    communication: 0.15,
    goals: 0.10,
    chemistry: 0.10,
    timing: 0.05,
    location: 0.05,
  };

  const overallScore = Math.round(
    interestsScore * weights.interests +
    valuesScore * weights.values +
    lifestyleScore * weights.lifestyle +
    commScore * weights.communication +
    goalsScore * weights.goals +
    chemistryScore * weights.chemistry +
    timingScore * weights.timing +
    locationScore * weights.location
  );

  // Generate reasons and flags
  const reasons: string[] = [];
  const redFlags: string[] = [];
  const greenFlags: string[] = [];

  if (sharedInterests.length >= 3) {
    reasons.push(`Share ${sharedInterests.length} interests: ${sharedInterests.slice(0, 3).join(", ")}`);
    greenFlags.push("Strong interest alignment");
  } else if (sharedInterests.length > 0) {
    reasons.push(`Share interest in ${sharedInterests[0]}`);
  }

  if (valuesScore > 80) {
    greenFlags.push("Highly aligned values");
  } else if (valuesScore < 30) {
    redFlags.push("Significant value differences");
  }

  if (viewerBehavior && targetBehavior) {
    if (viewerBehavior.communicationStyle === targetBehavior.communicationStyle) {
      greenFlags.push("Matching communication style");
    }
    if (Math.abs(viewerBehavior.responseTimeAvg - targetBehavior.responseTimeAvg) < 30000) {
      greenFlags.push("Similar response patterns");
    }
  }

  if (lifestyleScore > 75) greenFlags.push("Compatible lifestyles");
  if (goalsScore > 75) greenFlags.push("Aligned relationship goals");
  if (locationScore > 50) reasons.push("Located nearby");

  if (reasons.length === 0) reasons.push("New connection to explore");

  // AI confidence based on data completeness
  const dataCompleteness = (
    (viewerInterests.size > 0 ? 1 : 0) +
    (targetInterests.size > 0 ? 1 : 0) +
    (viewerBehavior ? 1 : 0) +
    (targetBehavior ? 1 : 0) +
    (valuesTotal > 3 ? 1 : 0)
  ) / 5;
  
  const aiConfidence = Math.min(0.95, 0.4 + dataCompleteness * 0.5 + (overallScore / 100) * 0.1);

  // Suggested approach
  let suggestedApproach = "Start with a genuine question about their interests";
  if (chemistryScore > 70) suggestedApproach = "Be playful and spontaneous";
  else if (commScore > 70) suggestedApproach = "Engage in thoughtful conversation";
  else if (interestsScore > 70) suggestedApproach = "Lead with shared interests";

  // Conversation starters
  const conversationStarters = generateConversationStarters(sharedInterests, viewer, target);

  // Predicted outcome
  let predictedOutcome: CompatibilityScore["predictedOutcome"] = "medium";
  if (overallScore > 75 && aiConfidence > 0.7) predictedOutcome = "high";
  else if (overallScore < 45 || aiConfidence < 0.5) predictedOutcome = "low";

  const score: CompatibilityScore = {
    uid: targetUid,
    overallScore,
    breakdown: {
      interests: Math.round(interestsScore),
      values: Math.round(valuesScore),
      lifestyle: Math.round(lifestyleScore),
      communication: Math.round(commScore),
      goals: Math.round(goalsScore),
      chemistry: Math.round(chemistryScore),
      timing: Math.round(timingScore),
      location: Math.round(locationScore),
    },
    reasons,
    redFlags,
    greenFlags,
    aiConfidence: Number(aiConfidence.toFixed(2)),
    suggestedApproach,
    conversationStarters,
    predictedOutcome,
    updatedAt: nowIso(),
  };

  compatibilityCache.set(cacheKey, { score, expiresAt: Date.now() + CACHE_TTL_MS });
  return score;
}

function computeLifestyleCompatibility(viewer: any, target: any): number {
  let score = 50;
  
  // Age difference
  const ageDiff = Math.abs((viewer.age || 0) - (target.age || 0));
  if (ageDiff <= 3) score += 20;
  else if (ageDiff <= 7) score += 10;
  else if (ageDiff > 15) score -= 15;

  // Height preference (if specified)
  if (viewer.height && target.height) {
    const heightDiff = Math.abs(viewer.height - target.height);
    if (heightDiff <= 10) score += 5;
  }

  // Exercise compatibility
  const exerciseOrder = ["never", "sometimes", "often", "everyday"];
  const vEx = exerciseOrder.indexOf(viewer.exercise || "");
  const tEx = exerciseOrder.indexOf(target.exercise || "");
  if (vEx >= 0 && tEx >= 0) {
    const diff = Math.abs(vEx - tEx);
    if (diff <= 1) score += 10;
    else if (diff >= 3) score -= 10;
  }

  // Diet compatibility
  if (viewer.diet && target.diet && viewer.diet !== target.diet) {
    const restrictiveDiets = ["vegan", "vegetarian", "kosher", "halal"];
    if (restrictiveDiets.includes(viewer.diet) || restrictiveDiets.includes(target.diet)) {
      score -= 15;
    }
  }

  return Math.max(0, Math.min(100, score));
}

function computeCommunicationCompatibility(viewer: MatchmakingSignal, target: MatchmakingSignal): number {
  const styleCompatibility: Record<string, Record<string, number>> = {
    direct: { direct: 90, thoughtful: 60, playful: 50, reserved: 40, expressive: 70 },
    thoughtful: { direct: 60, thoughtful: 90, playful: 70, reserved: 80, expressive: 60 },
    playful: { direct: 50, thoughtful: 70, playful: 90, reserved: 40, expressive: 80 },
    reserved: { direct: 40, thoughtful: 80, playful: 40, reserved: 90, expressive: 50 },
    expressive: { direct: 70, thoughtful: 60, playful: 80, reserved: 50, expressive: 90 },
  };

  const styleScore = styleCompatibility[viewer.communicationStyle]?.[target.communicationStyle] || 50;
  
  // Response time similarity
  const rtDiff = Math.abs(viewer.responseTimeAvg - target.responseTimeAvg);
  const rtScore = rtDiff < 60000 ? 100 : rtDiff < 300000 ? 70 : rtDiff < 900000 ? 50 : 30;

  // Engagement similarity
  const engDiff = Math.abs(viewer.engagementScore - target.engagementScore);
  const engScore = engDiff < 20 ? 90 : engDiff < 40 ? 70 : 50;

  return Math.round(styleScore * 0.5 + rtScore * 0.3 + engScore * 0.2);
}

function computeGoalsCompatibility(viewer: any, target: any): number {
  // Relationship goals from profile or defaults
  const viewerGoals = viewer.relationship_goals || "dating";
  const targetGoals = target.relationship_goals || "dating";
  
  const goalCompatibility: Record<string, Record<string, number>> = {
    casual: { casual: 90, dating: 60, serious: 30, marriage: 20, open: 70 },
    dating: { casual: 60, dating: 90, serious: 70, marriage: 50, open: 50 },
    serious: { casual: 30, dating: 70, serious: 90, marriage: 80, open: 40 },
    marriage: { casual: 20, dating: 50, serious: 80, marriage: 95, open: 30 },
    open: { casual: 70, dating: 50, serious: 40, marriage: 30, open: 90 },
  };

  return goalCompatibility[viewerGoals]?.[targetGoals] || 50;
}

function computeChemistryScore(viewer: MatchmakingSignal, target: MatchmakingSignal): number {
  // Behavioral synergy indicators
  let score = 50;
  
  // Swipe pattern complementarity
  const patternPairs: Record<string, Record<string, number>> = {
    quick: { quick: 60, deliberate: 80, selective: 70, exploratory: 75 },
    deliberate: { quick: 80, deliberate: 70, selective: 85, exploratory: 80 },
    selective: { quick: 70, deliberate: 85, selective: 75, exploratory: 90 },
    exploratory: { quick: 75, deliberate: 80, selective: 90, exploratory: 80 },
  };
  
  score = patternPairs[viewer.swipePattern]?.[target.swipePattern] || 50;
  
  // Peak hours overlap
  const overlap = viewer.peakActiveHours.filter(h => target.peakActiveHours.includes(h)).length;
  if (overlap >= 3) score += 15;
  else if (overlap >= 1) score += 5;
  
  // Emotional availability match
  const eaDiff = Math.abs(viewer.emotionalAvailability - target.emotionalAvailability);
  if (eaDiff < 20) score += 10;
  else if (eaDiff > 40) score -= 10;

  return Math.max(0, Math.min(100, score));
}

function computeTimingCompatibility(viewer: MatchmakingSignal, target: MatchmakingSignal): number {
  const overlap = viewer.peakActiveHours.filter(h => target.peakActiveHours.includes(h)).length;
  const totalUnique = new Set([...viewer.peakActiveHours, ...target.peakActiveHours]).size;
  
  if (totalUnique === 0) return 50;
  return Math.min(100, (overlap / totalUnique) * 100 + 20);
}

function computeLocationCompatibility(viewer: any, target: any): number {
  // Same city
  if (viewer.city && target.city && viewer.city.toLowerCase() === target.city.toLowerCase()) {
    return 100;
  }
  // Same country
  if (viewer.location && target.location && viewer.location === target.location) {
    return 70;
  }
  // Has coordinates for distance calculation
  if (viewer.latitude && viewer.longitude && target.latitude && target.longitude) {
    const distance = calculateDistance(
      viewer.latitude, viewer.longitude,
      target.latitude, target.longitude
    );
    if (distance < 10) return 90;
    if (distance < 50) return 70;
    if (distance < 100) return 50;
    if (distance < 500) return 30;
    return 10;
  }
  return 30;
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

function generateConversationStarters(
  sharedInterests: string[],
  viewer: any,
  target: any
): string[] {
  const starters: string[] = [];
  
  if (sharedInterests.length > 0) {
    starters.push(`I see you're into ${sharedInterests[0]} — what got you started with that?`);
    if (sharedInterests.length > 1) {
      starters.push(`We both like ${sharedInterests[1]}! Any recommendations?`);
    }
  }
  
  if (target.bio && target.bio.length > 30) {
    starters.push("Your bio caught my attention — tell me more about that?");
  }
  
  if (target.occupation) {
    starters.push(`What's the most interesting part of working in ${target.occupation}?`);
  }
  
  if (target.city) {
    starters.push(`How long have you been in ${target.city}? Any hidden gems I should know about?`);
  }
  
  // Fallback starters
  starters.push(
    "What's the best thing that happened to you this week?",
    "If you could teleport anywhere right now, where would you go?",
    "What's something you're really passionate about?"
  );
  
  return starters.slice(0, 5);
}

/**
 * Get AI-powered match suggestions for a user
 */
export async function getAIMatchSuggestions(
  viewerUid: string,
  limit: number = 20
): Promise<MatchmakingCandidate[]> {
  const db = getDB();
  const viewer = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(viewerUid).first();
  if (!viewer) return [];

  const viewerBehavior = await analyzeUserBehavior(viewerUid);
  
  // Get candidate pool
  const candidates = await db.prepare(`
    SELECT p.uid, p.full_name, p.age, p.bio, p.city, p.location, p.interests, p.verified, p.looking_for,
           p.latitude, p.longitude, p.photos, p.last_seen_at,
           (SELECT COUNT(*) FROM blocks b WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid) OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)) as is_blocked
    FROM profiles p
    WHERE p.uid != ?
      AND p.moderation_status = 'clear'
      AND COALESCE(p.incognito, 0) = 0
      AND p.is_blocked = 0
      AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid)
    ORDER BY p.last_seen_at DESC
    LIMIT 100
  `).bind(viewerUid, viewerUid, viewerUid, viewerUid).all();

  const results: MatchmakingCandidate[] = [];
  
  for (const cand of candidates.results || []) {
    const compatibility = await computeCompatibility(viewerUid, cand.uid);
    if (!compatibility) continue;
    
    const viewerInterests = new Set<string>(JSON.parse(String(viewer.interests || "[]")).map((i: string) => i.toLowerCase()));
    const candidateInterests = new Set<string>(JSON.parse(String(cand.interests || "[]")).map((i: string) => i.toLowerCase()));
    // Set.intersection() is not available in the configured lib target; compute it explicitly.
    const mutualInterests = Array.from(viewerInterests).filter(i => candidateInterests.has(i));
    
    let distanceKm = 999;
    if (viewer.latitude && viewer.longitude && cand.latitude && cand.longitude) {
      distanceKm = calculateDistance(viewer.latitude, viewer.longitude, cand.latitude, cand.longitude);
    }
    
    const lastActive = cand.last_seen_at ? new Date(cand.last_seen_at).getTime() : 0;
    const isOnline = Date.now() - lastActive < 5 * 60 * 1000;
    
    // Match probability based on compatibility and activity
    const matchProbability = compatibility.overallScore / 100 * (isOnline ? 1.2 : 0.8) * (cand.verified === "verified" ? 1.1 : 1.0);
    
    results.push({
      uid: cand.uid,
      profile: {
        fullName: cand.full_name,
        age: cand.age,
        city: cand.city,
        photos: JSON.parse(cand.photos || "[]"),
        bio: cand.bio,
        interests: JSON.parse(cand.interests || "[]"),
        verified: cand.verified,
        lookingFor: cand.looking_for,
      },
      compatibility,
      mutualFriends: 0, // Would query social graph
      mutualInterests: Array.from(mutualInterests),
      distanceKm,
      lastActive: cand.last_seen_at || "",
      isOnline,
      matchProbability: Math.min(1, matchProbability),
    });
  }
  
  // Sort by match probability and compatibility
  results.sort((a, b) => b.matchProbability - a.matchProbability || b.compatibility.overallScore - a.compatibility.overallScore);
  
  return results.slice(0, limit);
}

/**
 * Real-time compatibility check for a specific profile (used in deck)
 */
export async function getQuickCompatibility(viewerUid: string, targetUid: string): Promise<{
  score: number;
  topReasons: string[];
  matchProbability: number;
} | null> {
  const full = await computeCompatibility(viewerUid, targetUid);
  if (!full) return null;
  
  return {
    score: full.overallScore,
    topReasons: full.reasons.slice(0, 3),
    matchProbability: full.aiConfidence * (full.overallScore / 100),
  };
}

/**
 * Register AI matchmaking routes
 */
export function registerAIMatchmakingRoutes(app: any): void {
  app.get("/api/ai/matchmaking/suggestions", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limited = await checkRateLimit(getDB(), `ai-matchmaking:${auth.uid}`, 20, 60 * 60 * 1000);
    if (!limited) return err("Rate limit exceeded. Try again later.", 429);
    
    const limit = Math.min(50, Math.max(1, Number(c.req.query("limit") || 20)));
    const suggestions = await getAIMatchSuggestions(auth.uid, limit);
    
    return json({ suggestions });
  });

  app.get("/api/ai/matchmaking/compatibility/:targetUid", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("targetUid");
    if (!targetUid || targetUid === auth.uid) return err("Invalid target", 400);
    
    const compatibility = await computeCompatibility(auth.uid, targetUid);
    if (!compatibility) return err("Could not compute compatibility", 404);
    
    return json({ compatibility });
  });

  app.get("/api/ai/matchmaking/quick/:targetUid", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("targetUid");
    if (!targetUid || targetUid === auth.uid) return err("Invalid target", 400);
    
    const quick = await getQuickCompatibility(auth.uid, targetUid);
    if (!quick) return err("Could not compute quick compatibility", 404);
    
    return json({ quick });
  });

  app.post("/api/ai/matchmaking/analyze", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limited = await checkRateLimit(getDB(), `ai-analyze:${auth.uid}`, 5, 60 * 60 * 1000);
    if (!limited) return err("Rate limit exceeded", 429);
    
    const behavior = await analyzeUserBehavior(auth.uid);
    return json({ behavior });
  });
}