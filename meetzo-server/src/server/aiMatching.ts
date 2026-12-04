import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, requireInternal } from "./env.js";
import { nowIso, parseDbTimestamp } from "../shared/common.js";
import type { AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

interface AIMatchPrediction {
  uid: string;
  targetUid: string;
  compatibilityScore: number;
  confidence: number;
  factors: {
    interests: number;
    lifestyle: number;
    profileCompleteness: number;
    location: number;
    activity: number;
    mutuals: number;
  };
  explanation: string[];
  timestamp: string;
}

interface CompatibilityReport {
  uid: string;
  targetUid: string;
  overallScore: number;
  strengths: string[];
  opportunities: string[];
  compatibilityLevel: 'poor' | 'low' | 'fair' | 'good' | 'excellent';
  suggestedIcebreakers: string[];
  conversationStarter: string;
}

interface AIPersonalityProfile {
  uid: string;
  occupation?: string;
  communicationStyle: 'direct' | 'thoughtful' | 'playful' | 'romantic' | 'adventurous' | 'intellectual';
  responsePatterns: {
    avgResponseTimeSeconds: number;
    preferredHour: number;
    messageLengthAvg: number;
    emojiUsage: number;
  };
  interests: string[];
  values: string[];
  compatibilityTraits: string[];
  confidence: number;
  updated: string;
}

/**
 * AI-Powered Matching Engine
 * 
 * Provides advanced compatibility analysis, personality profiling,
 * and intelligent match suggestions using behavioral data.
 */

// ---------------------------------------------------------------------------
// Compatibility Analysis
// ---------------------------------------------------------------------------

export async function calculateCompatibility(
  viewerUid: string, 
  targetUid: string
): Promise<AIMatchPrediction> {
  const db = getDB();
  const timestamp = nowIso();
  
  // Get profile data for both users
  const viewer = await db.prepare(`
    SELECT uid, interests, json_object('smoking',smoking,'drinking',drinking,'exercise',exercise,'diet',diet) AS lifestyle_answers, bio, age, gender, looking_for,
           occupation, education, city, location, verified
    FROM profiles
    WHERE uid = ?
  `).bind(viewerUid).first<{ 
    uid: string; 
    interests: string | null; 
    lifestyle_answers: string | null;
    bio: string | null; 
    age: number | null; 
    gender: string | null; 
    looking_for: string | null;
    occupation: string | null;
    education: string | null;
    city: string | null;
    location: string | null;
    verified: string | null;
  }>();
  
  const target = await db.prepare(`
    SELECT uid, interests, json_object('smoking',smoking,'drinking',drinking,'exercise',exercise,'diet',diet) AS lifestyle_answers, bio, age, gender, looking_for,
           occupation, education, city, location, verified
    FROM profiles
    WHERE uid = ?
  `).bind(targetUid).first<{ 
    uid: string; 
    interests: string | null; 
    lifestyle_answers: string | null;
    bio: string | null; 
    age: number | null; 
    gender: string | null; 
    looking_for: string | null;
    occupation: string | null;
    education: string | null;
    city: string | null;
    location: string | null;
    verified: string | null;
  }>();
  
  if (!viewer || !target) {
    throw new Error("One or both profiles not found");
  }
  
  // Parse interests
  const parseArray = (v: string | null): string[] => {
    if (!v) return [];
    try {
      return JSON.parse(v);
    } catch {
      return [];
    }
  };
  
  const viewerInterests = parseArray(viewer.interests);
  const targetInterests = parseArray(target.interests);
  
  // Calculate interest overlap
  const interestSimilarity = viewerInterests.length && targetInterests.length
    ? jaccardSimilarity(viewerInterests, targetInterests)
    : 0;
  
  // Lifestyle compatibility
  const lifestyleScore = calculateLifestyleCompatibility(
    viewer.lifestyle_answers, 
    target.lifestyle_answers
  );
  
  // Profile completeness
  const viewerCompleteness = calculateProfileCompleteness(viewerBioLength(viewer.bio));
  const targetCompleteness = calculateProfileCompleteness(viewerBioLength(target.bio));
  
  // Location compatibility
  const locationScore = target.city && viewer.city 
    ? target.city === viewer.city ? 1 : 0.3 
    : 0.5;
  
  // Activity score from match history
  const activityScore = await calculateActivityCompatibility(viewerUid, targetUid);
  
  // Mutual connections
  const mutualConnections = await calculateMutualConnections(viewerUid, targetUid);
  
  // Weight factors
  const factors = {
    interests: interestSimilarity,
    lifestyle: lifestyleScore,
    profileCompleteness: (viewerCompleteness + targetCompleteness) / 2,
    location: locationScore,
    activity: activityScore,
    mutuals: mutualConnections
  };
  
  // Weighted compatibility score
  const weights = { interests: 0.25, lifestyle: 0.2, profileCompleteness: 0.15, location: 0.1, activity: 0.2, mutuals: 0.1 };
  const compatibilityScore = clamp01(
    factors.interests * weights.interests +
    factors.lifestyle * weights.lifestyle +
    factors.profileCompleteness * weights.profileCompleteness +
    factors.location * weights.location +
    factors.activity * weights.activity +
    factors.mutuals * weights.mutuals
  );
  
  // Confidence based on available data
  const dataPoints = Object.values(factors).filter(v => v > 0).length;
  const confidence = clamp01(dataPoints / Object.keys(factors).length);
  
  // Generate explanation
  const explanation: string[] = [];
  if (interestSimilarity > 0.5) {
    explanation.push("Shared interests in " + viewerInterests.filter(i => targetInterests.includes(i)).slice(0, 3).join(", "));
  }
  if (lifestyleScore > 0.7) {
    explanation.push("Similar lifestyle preferences");
  }
  if (mutualConnections > 0) {
    explanation.push(`${Math.round(mutualConnections * 10)}% shared social circles`);
  }
  if (locationScore > 0.8) {
    explanation.push("Located in the same area");
  }
  
  const generatedExplanation = explanation.length > 0 
    ? explanation.join(" • ")
    : "New user with potential";
  
  return {
    uid: viewerUid,
    targetUid,
    compatibilityScore,
    confidence,
    factors,
    explanation: [generatedExplanation],
    timestamp
  };
}

function jaccardSimilarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setA = new Set(a.map(s => s.toLowerCase()));
  const setB = new Set(b.map(s => s.toLowerCase()));
  const intersection = [...setA].filter(x => setB.has(x)).length;
  const union = new Set([...setA, ...setB]).size;
  return union > 0 ? intersection / union : 0;
}

function calculateLifestyleCompatibility(aAnswers: string | null, bAnswers: string | null): number {
  if (!aAnswers || !bAnswers) return 0.5;
  
  try {
    const a = JSON.parse(aAnswers);
    const b = JSON.parse(bAnswers);
    
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return 0.5;
    
    let compatible = 0;
    let total = 0;
    
    const lifestyleFields = ['smoking', 'drinking', 'exercise', 'diet', 'kids', 'politics', 'religion'];
    
    for (const field of lifestyleFields) {
      if (a[field] && b[field]) {
        total++;
        const aVal = a[field].toLowerCase();
        const bVal = b[field].toLowerCase();
        if (aVal === bVal || 
            (aVal === 'any' || bVal === 'any') ||
            (aVal === 'not_sure' || bVal === 'not_sure') ||
            (aVal === 'omnivore' && bVal === 'omnivore') ||
            (aVal === 'sometimes' && bVal === 'sometimes')) {
          compatible++;
        }
      }
    }
    
    return total > 0 ? compatible / total : 0.5;
  } catch {
    return 0.5;
  }
}

function viewerBioLength(bio: string | null): number {
  return bio?.length || 0;
}

function calculateProfileCompleteness(bioLength: number): number {
  const bioScore = bioLength > 50 ? 1 : Math.min(1, bioLength / 50);
  return bioScore;
}

async function calculateActivityCompatibility(uidA: string, uidB: string): Promise<number> {
  const db = getDB();
  
  // Check recent activity levels
  const activityA = await db.prepare(`
    SELECT COUNT(*) as count FROM likes WHERE from_uid = ? AND created_at > datetime('now', '-7 days')
  `).bind(uidA).first<{ count: number }>();
  
  const activityB = await db.prepare(`
    SELECT COUNT(*) as count FROM likes WHERE from_uid = ? AND created_at > datetime('now', '-7 days')
  `).bind(uidB).first<{ count: number }>();
  
  const scoreA = Math.min(1, ((activityA?.count || 0) / 50));
  const scoreB = Math.min(1, ((activityB?.count || 0) / 50));
  
  // Both active = higher compatibility
  if (scoreA > 0.3 && scoreB > 0.3) return 1;
  if (scoreA > 0.1 && scoreB > 0.1) return 0.7;
  return 0.4;
}

async function calculateMutualConnections(uidA: string, uidB: string): Promise<number> {
  const db = getDB();
  
  // Check for shared connections or mutual likes
  const mutualLikes = await db.prepare(`
    SELECT COUNT(*) as count FROM likes l1
    JOIN likes l2 ON l1.to_uid = l2.to_uid
    WHERE l1.from_uid = ? AND l2.from_uid = ? AND l1.to_uid NOT IN (?, ?)
  `).bind(uidA, uidB, uidA, uidB).first<{ count: number }>();
  
  // This is a simplified metric - in production, would check actual social graph
  const rawCount = mutualLikes?.count || 0;
  return clamp01(rawCount / 10);
}

// ---------------------------------------------------------------------------
// Personality Profiling
// ---------------------------------------------------------------------------

const parseArray = (v: string | null): string[] => {
  if (!v) return [];
  try {
    const parsed: unknown = JSON.parse(v);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

export async function buildPersonalityProfile(uid: string): Promise<AIPersonalityProfile> {
  const db = getDB();
  const timestamp = nowIso();
  
  // Analyze messaging patterns
  const messages = await db.prepare(`
    SELECT m.id, m.match_id, m.sender_uid, m.timestamp, m.content,
           CASE WHEN LENGTH(m.content) < 50 THEN 1 ELSE 0 END as short_msg,
           CASE WHEN m.content LIKE '%😊%' OR m.content LIKE '%😂%' OR m.content LIKE '%❤️%' 
                THEN 1 ELSE 0 END as has_emoji
    FROM messages m
    WHERE m.sender_uid = ?
    ORDER BY m.timestamp DESC
    LIMIT 200
  `).bind(uid).all<{
    id: string;
    match_id: string;
    sender_uid: string;
    timestamp: string;
    content: string;
    short_msg: number;
    has_emoji: number;
  }>();
  
  const msgArray = messages.results || [];
  
  // Calculate response time metrics
  let totalResponseTime = 0;
  let responseCount = 0;
  
  for (let i = 0; i < msgArray.length - 1; i++) {
    const curr = parseDbTimestamp(msgArray[i].timestamp);
    const next = parseDbTimestamp(msgArray[i + 1].timestamp);
    if (curr && next && curr > next) {
      totalResponseTime += Math.abs(curr - next);
      responseCount++;
    }
  }
  
  const avgResponseTime = responseCount > 0 ? totalResponseTime / responseCount / 1000 : 3600; // Default 1 hour
  const avgMsgLength = msgArray.reduce((sum, m) => sum + (m.content?.length || 0), 0) / (msgArray.length || 1);
  const emojiUsage = msgArray.reduce((sum, m) => sum + m.has_emoji, 0) / (msgArray.length || 1);
  
  // Determine communication style
  let communicationStyle: AIPersonalityProfile['communicationStyle'] = 'thoughtful';
  if (avgMsgLength < 80 && emojiUsage > 0.3) {
    communicationStyle = 'playful';
  } else if (avgMsgLength > 150) {
    communicationStyle = 'direct';
  } else if (avgResponseTime < 300) {
    communicationStyle = 'romantic';
  } else if (avgResponseTime > 10000) {
    communicationStyle = 'adventurous';
  }
  
  // Get interests and values
  const profile = await db.prepare(`
    SELECT interests, bio, occupation, education
    FROM profiles
    WHERE uid = ?
  `).bind(uid).first<{ 
    interests: string | null; 
    bio: string | null; 
    occupation: string | null; 
    education: string | null;
  }>();
  
  const interests = [];
  try {
    if (profile?.interests) {
      const parsed = JSON.parse(profile.interests);
      interests.push(...(Array.isArray(parsed) ? parsed : []));
    }
  } catch {}
  
  const profileText = `${profile?.bio || ''} ${profile?.occupation || ''} ${profile?.education || ''}`.toLowerCase();
  
  const values: string[] = [];
  if (profileText.includes('help') || profileText.includes('charity')) values.push('altruistic');
  if (profileText.includes('adventure') || profileText.includes('travel')) values.push('adventurous');
  if (profileText.includes('family') || profileText.includes('home')) values.push('family-oriented');
  if (profileText.includes('career') || profileText.includes('success')) values.push('ambitious');
  if (profileText.includes('fun') || profileText.includes('laugh')) values.push('fun-loving');
  if (profileText.includes('thoughtful') || profileText.includes('read')) values.push('intellectual');
  
  if (values.length === 0) values.push('well-rounded');
  
  // Derive compatibility traits
  const compatibilityTraits: string[] = [];
  if (communicationStyle === 'thoughtful') compatibilityTraits.push('detailed communicator');
  if (communicationStyle === 'playful') compatibilityTraits.push('fun personality');
  if (communicationStyle === 'romantic') compatibilityTraits.push('expression-oriented');
  if (avgResponseTime > 86400) compatibilityTraits.push('takes time to respond');
  else if (avgResponseTime < 1800) compatibilityTraits.push('quick responder');
  
  // Determine preferred active hour from message history
  const hourCounts = new Array<number>(24).fill(0);
  for (const m of msgArray) {
    const ts = parseDbTimestamp(m.timestamp);
    if (ts) {
      const hour = new Date(ts).getUTCHours();
      if (hour >= 0 && hour < 24) hourCounts[hour]++;
    }
  }
  let preferredHour = 19;
  let maxHourCount = 0;
  for (let h = 0; h < 24; h++) {
    if (hourCounts[h] > maxHourCount) {
      maxHourCount = hourCounts[h];
      preferredHour = h;
    }
  }
  
  return {
    uid,
    occupation: profile?.occupation || undefined,
    communicationStyle,
    responsePatterns: {
      avgResponseTimeSeconds: Math.round(avgResponseTime),
      preferredHour,
      messageLengthAvg: Math.round(avgMsgLength),
      emojiUsage: Math.round(emojiUsage * 100)
    },
    interests,
    values,
    compatibilityTraits,
    confidence: Math.min(1, msgArray.length / 100),
    updated: timestamp
  };
}

// ---------------------------------------------------------------------------
// Compatibility Reports
// ---------------------------------------------------------------------------

export async function generateCompatibilityReport(viewerUid: string, targetUid: string): Promise<CompatibilityReport> {
  const prediction = await calculateCompatibility(viewerUid, targetUid);
  const personality = await buildPersonalityProfile(viewerUid);
  const targetPersonality = await buildPersonalityProfile(targetUid);
  
  const overallScore = prediction.compatibilityScore;
  const level = overallScore >= 0.8 ? 'excellent' 
            : overallScore >= 0.6 ? 'good' 
            : overallScore >= 0.4 ? 'fair'
            : overallScore >= 0.2 ? 'low'
            : 'poor';
  
  const strengths: string[] = [];
  const opportunities: string[] = [];
  const suggestedIcebreakers: string[] = [];
  
  // Analyze strengths
  if (prediction.factors.interests > 0.5) {
    strengths.push("Strong shared interest foundation");
    const shared = personality.interests.filter(i => targetPersonality.interests.includes(i));
    if (shared.length > 0) {
      suggestedIcebreakers.push(`Ask about your shared love for ${shared.slice(0, 2).join(' and ')}`);
    }
  }
  
  if (prediction.factors.lifestyle > 0.6) {
    strengths.push("Compatible lifestyle preferences");
  }
  
  if (prediction.factors.location > 0.7) {
    strengths.push("Geographic proximity");
    suggestedIcebreakers.push("Ask about local spots or events");
  }
  
  // Opportunities
  if (prediction.factors.activity < 0.5) {
    opportunities.push("Both users have active match histories");
    suggestedIcebreakers.push("Share something interesting about yourself");
  }
  
  if (!strengths.length) {
    strengths.push("Potential for fresh connection");
  }
  
  if (!opportunities.length) {
    opportunities.push("Good conversation starter opportunities");
  }
  
  // Generate conversation starter
  const starters = [
    `I noticed we both enjoy ${personality.interests[0] || 'new experiences'}! What got you into that?`,
    `Your profile caught my eye - what's the most interesting thing about your ${personality.occupation || 'work'}?`,
    `If you could travel anywhere right now, where would you go?`,
    `What's something people always get wrong about you?`,
    `I'm curious about your take on [current events topic]`
  ];
  
  const conversationStarter = starters[Math.floor(Math.random() * starters.length)];
  
  return {
    uid: viewerUid,
    targetUid,
    overallScore,
    strengths,
    opportunities,
    compatibilityLevel: level,
    suggestedIcebreakers,
    conversationStarter
  };
}

// ---------------------------------------------------------------------------
// API Handlers
// ---------------------------------------------------------------------------

export async function handleCompatibilityCheck(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const targetUid = c.req.query("targetUid");
  
  if (!targetUid) return err("targetUid required", 400, origin);
  
  try {
    const prediction = await calculateCompatibility(auth.uid, targetUid);
    return json(prediction, 200, origin);
  } catch (error) {
    return err("Compatibility check failed", 500, origin);
  }
}

export async function handleCompatibilityReport(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const targetUid = c.req.query("targetUid");
  
  if (!targetUid) return err("targetUid required", 400, origin);
  
  try {
    const report = await generateCompatibilityReport(auth.uid, targetUid);
    return json(report, 200, origin);
  } catch (error) {
    return err("Report generation failed", 500, origin);
  }
}

export async function handleMatchAnalysis(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin") || null;
  const matchId = c.req.query("matchId")?.trim();
  if (!matchId || matchId.length > 160) return err("Valid matchId required", 400, origin);

  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?")
    .bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404, origin);

  let participants: string[];
  try {
    const parsed: unknown = JSON.parse(match.users);
    participants = Array.isArray(parsed) ? parsed.filter((uid): uid is string => typeof uid === "string") : [];
  } catch {
    return err("Match participants are unavailable", 409, origin);
  }
  if (!participants.includes(auth.uid)) return err("You are not a participant in this match", 403, origin);
  const targetUid = participants.find((uid) => uid !== auth.uid);
  if (!targetUid) return err("Match participants are unavailable", 409, origin);

  try {
    const [prediction, report] = await Promise.all([
      calculateCompatibility(auth.uid, targetUid),
      generateCompatibilityReport(auth.uid, targetUid),
    ]);
    return json({
      matchId,
      compatibility: Math.round(prediction.compatibilityScore * 100),
      healthScore: Math.round(report.overallScore * 100),
      suggestions: [...report.opportunities, ...report.suggestedIcebreakers],
    }, 200, origin);
  } catch {
    return err("Match analysis failed", 500, origin);
  }
}
export async function handlePersonalityProfile(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const uid = c.req.query("uid") || auth.uid;
  
  try {
    const profile = await buildPersonalityProfile(uid);
    return json(profile, 200, origin);
  } catch (error) {
    return err("Profile generation failed", 500, origin);
  }
}

export async function handleSmartMatches(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  
  const origin = c.req.header("origin") || null;
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20)), 50);
  
  const db = getDB();
  
  // Get user's current preferences
  const preferences = await db.prepare(`
    SELECT age_min, age_max, location FROM profiles WHERE uid = ?
  `).bind(auth.uid).first<{ age_min: number | null; age_max: number | null; location: string | null }>();
  
  // Find potential matches with AI scoring
  // This is a simplified version - production would use more sophisticated ranking
  
  const matches = await db.prepare(`
    SELECT uid, age, gender, bio, interests, verified, location
    FROM profiles
    WHERE uid != ? 
      AND moderation_status = 'clear'
      AND incognito = 0
      AND age BETWEEN ? AND ?
    ORDER BY RANDOM()
    LIMIT ?
  `).bind(auth.uid, preferences?.age_min || 18, preferences?.age_max || 60, limit).all<{
    uid: string;
    age: number | null;
    gender: string | null;
    bio: string | null;
    interests: string | null;
    verified: string | null;
    location: string | null;
  }>();
  
  // Score each potential match
  const scoredMatches = [];
  for (const match of (matches.results || [])) {
    try {
      const prediction = await calculateCompatibility(auth.uid, match.uid);
      scoredMatches.push({
        uid: match.uid,
        age: match.age,
        gender: match.gender,
        bio: match.bio?.slice(0, 100),
        interests: parseArray(match.interests).slice(0, 5),
        verified: match.verified,
        compatibility: prediction.compatibilityScore,
        confidence: prediction.confidence,
        explanation: prediction.explanation
      });
    } catch {
      // Skip if compatibility check fails
    }
  }
  
  // Sort by compatibility score
  scoredMatches.sort((a, b) => b.compatibility - a.compatibility);
  
  return json({
    uid: auth.uid,
    matches: scoredMatches.slice(0, limit),
    generatedAt: nowIso()
  }, 200, origin);
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

import type { Hono } from "hono";

export function registerAIMatchingRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/ai/compatibility", handleCompatibilityCheck);
  app.get("/api/ai/analyze", handleMatchAnalysis);
  app.get("/api/ai/report", handleCompatibilityReport);
  app.get("/api/ai/personality", handlePersonalityProfile);
  app.get("/api/ai/smart-matches", handleSmartMatches);
  app.post("/api/internal/ai/personality", handlePersonalityProfileInternal);
}

export async function handlePersonalityProfileInternal(c: Context<{ Variables: AppVariables }>): Promise<Response> {
  if (!requireInternal(c)) return err("Forbidden", 403);
  
  const body = await c.req.json().catch(() => ({})) as { uid?: string };
  if (!body.uid) return c.json({ error: "uid required" }, 400);
  
  try {
    const profile = await buildPersonalityProfile(body.uid);
    return c.json(profile, 200);
  } catch {
    return c.json({ error: "Failed to generate profile" }, 500);
  }
}
