// Advanced Matching Engine
// Enhanced matching algorithms with AI-powered recommendations

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso, parseDbTimestamp } from "../shared/common.js";
import crypto from "node:crypto";

type AppContext = Context<{ Variables: AppVariables }>;

interface AdvancedMatchConfig {
  algorithm: "mutual_interest" | "behavioral_similarity" | "lifestyle_compatibility" | "long_term_potential";
  weight: number;
  enabled: boolean;
}

interface BehavioralSignal {
  uid: string;
  engagementScore: number;
  responseRate: number;
  conversationDepth: number;
  preferenceMatch: number;
  calculatedAt: string;
}

interface MatchRecommendation {
  uid: string;
  score: number;
  confidence: number;
  reasoning: string[];
  suggestedOpening: string;
  compatibilityDimensions: Record<string, number>;
}

// Advanced behavioral analysis
export async function handleGetBehavioralAnalysis(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const rl = await checkRateLimit(db, `behavioral_analysis:${uid}`, 6, 3600_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const signal = await calculateBehavioralSignal(uid, db);
  
  return json({
    uid,
    behavioralSignal: signal,
    insights: generateBehavioralInsights(signal),
    recommendations: generateBehavioralRecommendations(signal)
  });
}

// Profile enhancement suggestions
export async function handleGetProfileEnhancement(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const profile = await db.prepare(`
    SELECT * FROM profiles WHERE uid = ?
  `).bind(uid).first();

  if (!profile) return err("Profile not found", 404);

  const enhancement = analyzeProfileForEnhancement(profile);

  return json({
    uid,
    currentScore: enhancement.currentScore,
    maxScore: 100,
    missingElements: enhancement.missingElements,
    quickWins: enhancement.quickWins,
    aiSuggestions: enhancement.aiSuggestions
  });
}

// Get advanced matching recommendations
export async function handleGetAdvancedMatches(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const algorithm = c.req.query("algorithm") || "mutual_interest";
  const limit = Math.min(Math.max(1, Number(c.req.query("limit") || 20)), 50);

  const rl = await checkRateLimit(db, `advanced_matches:${uid}:${algorithm}`, 10, 3600_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  // Generate personalized recommendations based on algorithm
  const recommendations = await generateMatchRecommendations(uid, algorithm, limit, db);

  return json({
    recommendations,
    algorithm,
    total: recommendations.length
  });
}

// Get matching configuration
export async function handleGetMatchConfig(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const config = await db.prepare(`
    SELECT * FROM user_matching_preferences WHERE uid = ?
  `).bind(uid).first();

  if (!config) {
    return json({
      uid,
      preferences: {
        algorithmWeights: {
          mutual_interest: 0.4,
          behavioral_similarity: 0.25,
          lifestyle_compatibility: 0.2,
          long_term_potential: 0.15
        },
        preferredAgeRange: { min: 18, max: 60 },
        maxDistanceKm: 1200,
        showVerifiedOnly: false,
        showOnlineFirst: true,
        hideRecentlyAdded: false
      }
    });
  }

  return json({ uid, preferences: config });
}

// Update matching preferences
export async function handleUpdateMatchConfig(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const body = await c.req.json().catch(() => ({})) as any;

  const algorithmWeights: Record<string, number> = body.algorithmWeights || {
    mutual_interest: 0.4,
    behavioral_similarity: 0.25,
    lifestyle_compatibility: 0.2,
    long_term_potential: 0.15
  };

  // Normalize weights
  const totalWeight = Object.values(algorithmWeights).reduce((a, b) => a + b, 0);
  if (totalWeight > 0) {
    for (const key of Object.keys(algorithmWeights)) {
      algorithmWeights[key] = algorithmWeights[key] / totalWeight;
    }
  }

  const now = nowIso();

  await db.prepare(`
    INSERT INTO user_matching_preferences 
    (uid, algorithm_weights, preferred_min_age, preferred_max_age, max_distance_km,
     show_verified_only, show_online_first, hide_recently_added, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      algorithm_weights = excluded.algorithm_weights,
      preferred_min_age = excluded.preferred_min_age,
      preferred_max_age = excluded.preferred_max_age,
      max_distance_km = excluded.max_distance_km,
      show_verified_only = excluded.show_verified_only,
      show_online_first = excluded.show_online_first,
      hide_recently_added = excluded.hide_recently_added,
      updated_at = excluded.updated_at
  `).bind(
    uid,
    JSON.stringify(algorithmWeights),
    body.preferredMinAge || 18,
    body.preferredMaxAge || 60,
    body.maxDistanceKm || 1200,
    body.showVerifiedOnly ? 1 : 0,
    body.showOnlineFirst ? 1 : 0,
    body.hideRecentlyAdded ? 1 : 0,
    now
  ).run();

  return json({ ok: true, message: "Matching preferences updated successfully" });
}

// Get matching experiments
export async function handleGetMatchingExperiments(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();

  const experiments = await db.prepare(`
    SELECT 
      m.id,
      m.name,
      m.description,
      m.algorithm,
      m.is_active,
      me.participation_status,
      me.results_json,
      me.completed_at
    FROM matching_experiments m
    LEFT JOIN user_matching_experiments me ON me.experiment_id = m.id AND me.uid = ?
    WHERE m.is_active = 1 OR me.uid = ?
    ORDER BY m.created_at DESC
  `).bind(uid, uid).all();

  return json({
    uid,
    experiments: experiments.results || [],
    canParticipate: await canParticipateInExperiments(uid, db)
  });
}

// Enroll in matching experiment
export async function handleEnrollExperiment(c: AppContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const uid = auth.uid;
  const db = getDB();
  const experimentId = c.req.param("id");

  const experiment = await db.prepare(`
    SELECT * FROM matching_experiments WHERE id = ? AND is_active = 1
  `).bind(experimentId).first();

  if (!experiment) return err("Experiment not found or not active", 404);

  const now = nowIso();
  await db.prepare(`
    INSERT INTO user_matching_experiments (uid, experiment_id, participation_status, enrolled_at)
    VALUES (?, ?, 'enrolled', ?)
    ON CONFLICT(uid, experiment_id) DO UPDATE SET
      participation_status = 'enrolled',
      enrolled_at = excluded.enrolled_at
  `).bind(uid, experimentId, now).run();

  return json({ ok: true, experimentId, enrolledAt: now });
}

// Helper functions
async function calculateBehavioralSignal(uid: string, db: any): Promise<BehavioralSignal> {
  const now = Date.now();
  const oneWeekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const oneMonthAgo = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [messages, profileViews, swipes, likesReceived] = await Promise.all([
    db.prepare(`
      SELECT COUNT(*) as count, AVG(LENGTH(content)) as avg_depth
      FROM messages WHERE sender_uid = ? AND created_at >= ?
    `).bind(uid, oneMonthAgo).first(),
    
    db.prepare(`
      SELECT COUNT(*) as count FROM profile_views 
      WHERE viewer_uid = ? AND viewed_at >= ?
    `).bind(uid, oneWeekAgo).first(),
    
    db.prepare(`
      SELECT COUNT(*) as count FROM swipes 
      WHERE swiper_uid = ? AND created_at >= ?
    `).bind(uid, oneWeekAgo).first(),
    
    db.prepare(`
      SELECT COUNT(*) as count FROM likes 
      WHERE to_uid = ? AND created_at >= ?
    `).bind(uid, oneWeekAgo).first()
  ]);

  const messageCount = Number(messages?.count || 0);
  const messageDepth = Number(messages?.avg_depth || 0);
  const profileViewsCount = Number(profileViews?.count || 0);
  const swipeCount = Number(swipes?.count || 0);
  const likesReceivedCount = Number(likesReceived?.count || 0);

  const engagementScore = Math.min(100, (swipeCount * 2) + profileViewsCount + (likesReceivedCount * 3));
  const responseRate = swipeCount > 0 ? Math.min(100, (messageCount / swipeCount) * 100 * 3) : 0;
  const conversationDepth = Math.min(100, (messageDepth / 100) * 50);
  const preferenceMatch = Math.min(100, (likesReceivedCount / 50) * 100);

  return {
    uid,
    engagementScore,
    responseRate,
    conversationDepth,
    preferenceMatch,
    calculatedAt: nowIso()
  };
}

function generateBehavioralInsights(signal: BehavioralSignal): any[] {
  const insights = [];

  if (signal.engagementScore < 30) {
    insights.push({
      type: "opportunity",
      priority: "high",
      title: "Increase Your Activity",
      description: "Try swiping on a few more profiles to increase your visibility in the algorithm."
    });
  }

  if (signal.responseRate < 10) {
    insights.push({
      type: "suggestion",
      priority: "medium",
      title: "Start Conversations",
      description: `You've sent ${Math.round(signal.responseRate)}% as many messages as swipes. Starting conversations helps build connections.`
    });
  }

  if (signal.conversationDepth < 20) {
    insights.push({
      type: "learning",
      priority: "low",
      title: "Deeper Conversations",
      description: "Longer messages often lead to better matches. Share more about your interests and experiences."
    });
  }

  return insights;
}

function generateBehavioralRecommendations(signal: BehavioralSignal): any[] {
  const recommendations = [];

  if (signal.engagementScore < 50) {
    recommendations.push({
      action: "swipe_daily",
      target: 20,
      current: Math.min(20, Math.floor(signal.engagementScore / 5)),
      message: "Swipe on 20+ profiles daily to maximize your matching potential"
    });
  }

  if (signal.responseRate < 20) {
    recommendations.push({
      action: "message_open_rate",
      target: 30,
      current: Math.round(signal.responseRate),
      message: "Send at least 3 messages for every 10 swipes you make"
    });
  }

  return recommendations;
}

interface Profile {
  uid?: string;
  full_name?: string;
  bio?: string;
  age?: number;
  gender?: string;
  looking_for?: string;
  age_min?: number;
  age_max?: number;
  location?: string;
  city?: string;
  latitude?: number;
  longitude?: number;
  occupation?: string;
  education?: string;
  interests?: string[];
  photos?: string[];
  verified?: string;
  height?: number;
  smoking?: string;
  drinking?: string;
  exercise?: string;
  diet?: string;
  chronotype?: string;
  kids?: string;
  politics?: string;
  religion?: string;
  ethnicity?: string;
  languages?: string[];
  zodiac?: string;
  favorites?: string[];
  verified_photo?: boolean;
  plan_tier?: string;
  premium_status?: string;
  premium_expires_at?: string;
  boost_active?: number;
  boost_expires_at?: string;
  moderation_status?: string;
  likes_remaining?: number;
  daily_likes_reset?: string;
  super_likes_remaining?: number;
  super_likes_reset?: string;
  compliments_remaining?: number;
  last_seen_at?: string;
  locale?: string;
  notification_prefs?: string;
  icebreaker_question?: string;
  icebreaker_answer?: string;
  public_key?: string;
  e2ee_key_backup?: string;
}

function analyzeProfileForEnhancement(profile: Profile & Record<string, any>): any {
  const checks = [
    { field: "photos", weight: 20, check: () => (profile.photos?.length || 0) >= 3 },
    { field: "bio", weight: 20, check: () => (profile.bio?.length || 0) >= 50 },
    { field: "verified", weight: 15, check: () => profile.verified === "verified" },
    { field: "interests", weight: 15, check: () => (profile.interests?.length || 0) >= 3 },
    { field: "location", weight: 10, check: () => !!profile.location },
    { field: "occupation", weight: 5, check: () => !!profile.occupation },
    { field: "education", weight: 5, check: () => !!profile.education },
    { field: "height", weight: 5, check: () => profile.height !== null },
    { field: "lifestyle", weight: 5, check: () => 
      profile.smoking && profile.drinking && profile.exercise
    },
  ];

  let score = 0;
  const missingElements = [];
  const quickWins = [];
  const aiSuggestions = [];

  for (const check of checks) {
    if (check.check()) {
      score += check.weight;
    } else {
      missingElements.push({
        field: check.field,
        weight: check.weight,
        title: `Enhance your ${check.field.replace("_", " ")}`,
        description: getFieldDescription(check.field)
      });
    }
  }

  // Quick wins
  if (!profile.verified) {
    quickWins.push({
      id: "verify_profile",
      title: "Get Verified",
      description: "Get a verified badge to increase your matching chances",
      effort: "low",
      impact: "high"
    });
  }

  if ((profile.photos?.length || 0) < 3) {
    quickWins.push({
      id: "add_photos",
      title: "Add More Photos",
      description: "Add 1-2 more high-quality photos",
      effort: "low",
      impact: "medium"
    });
  }

  if ((profile.bio?.length || 0) < 50) {
    quickWins.push({
      id: "write_bio",
      title: "Expand Your Bio",
      description: "Write a more detailed bio to give others insight into who you are",
      effort: "medium",
      impact: "high"
    });
  }

  // AI Suggestions
  aiSuggestions.push({
    id: "conversation_starters",
    title: "Ask a Question in Your Bio",
    suggestion: "Consider ending your bio with a question to encourage messages"
  });

  aiSuggestions.push({
    id: "photo_diversity",
    title: "Photo Variety",
    suggestion: "Include at least one clear face photo, one activity photo, and one group photo"
  });

  return {
    currentScore: score,
    maxScore: 100,
    missingElements,
    quickWins,
    aiSuggestions,
    completion: `${Math.round(score)}% complete`,
    nextSteps: quickWins.slice(0, 3)
  };
}

function generateMatchRecommendations(uid: string, algorithm: string, limit: number, db: any): Promise<MatchRecommendation[]> {
  // This is a placeholder - actual implementation would use the matching algorithms
  return Promise.resolve([]);
}

function getFieldDescription(field: string): string {
  const descriptions: Record<string, string> = {
    "photos": "Add 3+ high-quality photos showing different aspects of your life",
    "bio": "Write a detailed bio that tells your story and sparks conversations",
    "verified": "Get verified to build trust with other members",
    "interests": "List at least 3 interests to help find compatible matches",
    "location": "Add your city to connect with nearby members",
    "occupation": "Share what you do for work or study to find like-minded people",
    "education": "Share your education background for deeper connections",
    "height": "Share your height for transparency in matching",
    "lifestyle": "Complete your lifestyle answers (smoking, drinking, exercise)"
  };
  return descriptions[field] || `Complete your ${field.replace("_", " ")}`;
}

function canParticipateInExperiments(uid: string, db: any): Promise<boolean> {
  return db.prepare(`
    SELECT COUNT(*) FROM matching_experiments 
    WHERE is_active = 1 AND (experiment_type IS NULL OR experiment_type != 'premium')
  `).first().then(r => (r?.count || 0) > 0);
}

// Register routes
export function registerAdvancedMatchingRoutes(app: any): void {
  app.get("/api/matches/advanced", handleGetAdvancedMatches);
  app.get("/api/matches/config", handleGetMatchConfig);
  app.put("/api/matches/config", handleUpdateMatchConfig);
  app.get("/api/matches/experiments", handleGetMatchingExperiments);
  app.post("/api/matches/experiments/:id/enroll", handleEnrollExperiment);
  app.get("/api/profile/enhancement", handleGetProfileEnhancement);
  app.get("/api/analytics/behavioral", handleGetBehavioralAnalysis);
}
