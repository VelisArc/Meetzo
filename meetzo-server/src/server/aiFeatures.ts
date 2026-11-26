// Meetzo AI Features Module
// AI-powered profile optimization, smart matching, conversation starters, content moderation

import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((entry): entry is string => typeof entry === "string");
  if (typeof value !== "string" || !value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// AI Profile Analysis
// ---------------------------------------------------------------------------

export interface ProfileAnalysisRequest {
  uid: string;
  analysisTypes: Array<'photo_quality' | 'bio_optimization' | 'completeness' | 'authenticity' | 'attractiveness' | 'safety'>;
}

export interface ProfileAnalysisResult {
  id: string;
  uid: string;
  analysisType: string;
  score: number;
  insights: Record<string, unknown>;
  recommendations: Array<{ type: string; title: string; description: string; priority: 'high' | 'medium' | 'low' }>;
  modelVersion: string;
  createdAt: string;
  expiresAt: string;
}

async function analyzeBio(bio: string): Promise<{ score: number; insights: Record<string, unknown>; recommendations: Array<{ type: string; title: string; description: string; priority: 'high' | 'medium' | 'low' }> }> {
  const length = bio.trim().length;
  const hasEmoji = /[\u{1F600}-\u{1F64F}]/u.test(bio);
  const hasQuestion = /\?/.test(bio);
  const hasCallToAction = /(message|chat|talk|dm|reach out|hit me up)/i.test(bio);

  let score = Math.min(100, length * 2);
  const insights: Record<string, unknown> = {
    length,
    wordCount: bio.trim().split(/\s+/).filter(Boolean).length,
    hasEmoji,
    hasQuestion,
    hasCallToAction,
    readabilityScore: length > 50 ? 80 : length > 20 ? 60 : 40
  };

  const recommendations = [];
  if (length < 20) {
    recommendations.push({ type: 'length', title: 'Expand your bio', description: 'Add more details about yourself (aim for 50+ characters)', priority: 'high' as const });
  }
  if (!hasQuestion) {
    recommendations.push({ type: 'engagement', title: 'Add a question', description: 'End with a question to encourage messages', priority: 'medium' as const });
  }
  if (!hasCallToAction) {
    recommendations.push({ type: 'engagement', title: 'Add a call to action', description: 'Invite people to message you', priority: 'low' as const });
  }
  if (!hasEmoji && length > 30) {
    recommendations.push({ type: 'personality', title: 'Add some personality', description: 'An emoji or two can make your bio more approachable', priority: 'low' as const });
  }

  return { score, insights, recommendations };
}

async function analyzeCompleteness(profile: Record<string, unknown>): Promise<{ score: number; insights: Record<string, unknown> }> {
  const checks = [
    { key: 'photos', weight: 20, check: (p: Record<string, unknown>) => parseStringArray(p.photos).length >= 3 },
    { key: 'bio', weight: 20, check: (p: Record<string, unknown>) => (p.bio as string)?.length >= 50 },
    { key: 'verified', weight: 15, check: (p: Record<string, unknown>) => p.verified === 'verified' },
    { key: 'interests', weight: 15, check: (p: Record<string, unknown>) => parseStringArray(p.interests).length >= 3 },
    { key: 'location', weight: 10, check: (p: Record<string, unknown>) => !!(p.location || p.city) },
    { key: 'occupation', weight: 5, check: (p: Record<string, unknown>) => !!p.occupation },
    { key: 'education', weight: 5, check: (p: Record<string, unknown>) => !!p.education },
    { key: 'height', weight: 5, check: (p: Record<string, unknown>) => p.height !== null && p.height !== undefined },
    { key: 'lifestyle', weight: 5, check: (p: Record<string, unknown>) => !!(p.smoking && p.drinking && p.exercise) },
  ];

  let score = 0;
  const insights: Record<string, unknown> = { completed: [], missing: [] };

  for (const c of checks) {
    if (c.check(profile)) {
      score += c.weight;
      (insights.completed as string[]).push(c.key);
    } else {
      (insights.missing as string[]).push(c.key);
    }
  }

  return { score, insights };
}

export async function handleAnalyzeProfile(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `ai:analyze_profile:${auth.uid}`, 10, 3600_000);
  if (!rl.allowed) return err("Rate limit exceeded. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as ProfileAnalysisRequest;
  const analysisTypes = body.analysisTypes || ['completeness', 'bio_optimization'];
  if (!Array.isArray(analysisTypes) || analysisTypes.length === 0 || analysisTypes.length > 6) {
    return err("analysisTypes must contain between 1 and 6 values", 400);
  }
  const allowedTypes = new Set(["photo_quality", "bio_optimization", "completeness", "authenticity", "attractiveness", "safety"]);
  if (analysisTypes.some((type) => typeof type !== "string" || !allowedTypes.has(type))) return err("analysisTypes contains an unsupported value", 400);
  if (analysisTypes.some((type) => ['photo_quality', 'authenticity', 'attractiveness'].includes(type))) {
    return err("Photo quality and authenticity analysis require a configured vision provider", 503);
  }

  const profile = await getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!profile) return err("Profile not found", 404);

  const results: ProfileAnalysisResult[] = [];
  const modelVersion = "meetzo-profile-rules-v1";
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  for (const type of analysisTypes) {
    let score = 0;
    let insights: Record<string, unknown> = {};
    let recommendations: Array<{ type: string; title: string; description: string; priority: 'high' | 'medium' | 'low' }> = [];

    switch (type) {
      case 'photo_quality':
      case 'authenticity':
      case 'attractiveness':
        return err("This analysis requires a configured vision provider", 503);
      case 'bio_optimization': {
        const analysis = await analyzeBio(profile.bio as string || '');
        score = analysis.score;
        insights = analysis.insights;
        recommendations = analysis.recommendations;
        break;
      }
      case 'completeness': {
        const analysis = await analyzeCompleteness(profile);
        score = analysis.score;
        insights = analysis.insights;
        break;
      }
      case 'safety': {
        // Check for risky patterns
        const bio = profile.bio as string || '';
        const hasContactInfo = /\b(whatsapp|telegram|signal|phone|email|instagram|snapchat|@)\b/i.test(bio);
        const hasFinancialTerms = /\b(money|invest|crypto|bitcoin|gift card|transfer|payment|bank)\b/i.test(bio);

        score = 100;
        insights = { hasContactInfo, hasFinancialTerms };
        if (hasContactInfo) {
          score -= 30;
          recommendations.push({ type: 'safety', title: 'Remove contact info', description: 'Keep conversations on the platform for safety', priority: 'high' });
        }
        if (hasFinancialTerms) {
          score -= 40;
          recommendations.push({ type: 'safety', title: 'Avoid financial terms', description: 'Mentioning money can attract scammers', priority: 'high' });
        }
        break;
      }
    }

    const id = crypto.randomUUID();
    const createdAt = nowIso();

    await getDB().prepare(`
      INSERT INTO ai_profile_analyses (id, uid, analysis_type, score, insights_json, recommendations_json, model_version, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, auth.uid, type, score, JSON.stringify(insights), JSON.stringify(recommendations), modelVersion, createdAt, expiresAt).run();

    results.push({ id, uid: auth.uid, analysisType: type, score, insights, recommendations, modelVersion, createdAt, expiresAt });
  }

  return json({ results });
}

// ---------------------------------------------------------------------------
// AI Conversation Starters
// ---------------------------------------------------------------------------

export interface ConversationStarterRequest {
  matchId: string;
  count?: number;
  types?: Array<'question' | 'compliment' | 'shared_interest' | 'playful' | 'deep' | 'situational'>;
}

export async function handleGenerateConversationStarters(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `ai:conversation_starters:${auth.uid}`, 20, 3600_000);
  if (!rl.allowed) return err("Rate limit exceeded. Try again later.", 429);

  const body = await c.req.json().catch(() => ({})) as ConversationStarterRequest;
  const { matchId, count = 5, types = ['question', 'shared_interest', 'playful'] } = body;
  const allowedTypes = new Set(["question", "compliment", "shared_interest", "playful", "deep", "situational"]);
  if (typeof matchId !== "string" || !matchId || !Number.isInteger(count) || count < 1 || count > 10) return err("matchId and a count from 1 to 10 are required", 400);
  if (!Array.isArray(types) || types.length === 0 || types.some((type) => typeof type !== "string" || !allowedTypes.has(type))) return err("types contains an unsupported value", 400);

  // Verify match exists and user is part of it
  const match = await getDB().prepare("SELECT id, users FROM matches WHERE id = ?").bind(matchId).first<{ id: string; users: string }>();
  if (!match) return err("Match not found", 404);

  const users = parseStringArray(match.users);
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  const partnerUid = users.find(u => u !== auth.uid);
  if (!partnerUid) return err("Invalid match", 400);

  // A durable match row can outlive a safety block. Do not use a blocked
  // member's profile to build new prompts, even if the chat UI is still open.
  const blocked = await getDB().prepare(
    "SELECT 1 FROM blocks WHERE (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1",
  ).bind(auth.uid, partnerUid, partnerUid, auth.uid).first();
  if (blocked) return err("Conversation unavailable", 404);

  // Get both profiles for context
  const [myProfile, partnerProfile] = await Promise.all([
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>(),
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(partnerUid).first<Record<string, unknown>>()
  ]);

  if (!myProfile || !partnerProfile) return err("Profile not found", 404);

  // Generate contextual starters
  const starters = generateContextualStarters(myProfile, partnerProfile, types, count);

  const modelVersion = "meetzo-contextual-templates-v1";
  const createdAt = nowIso();
  const results = [];

  for (const starter of starters) {
    const id = crypto.randomUUID();
    await getDB().prepare(`
      INSERT INTO ai_conversation_starters (id, match_id, sender_uid, starter_text, starter_type, context_json, ai_model, confidence_score, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, matchId, auth.uid, starter.text, starter.type, JSON.stringify(starter.context), modelVersion, starter.confidence, createdAt).run();

    results.push({ id, text: starter.text, type: starter.type, confidence: starter.confidence, context: starter.context });
  }

  return json({ starters: results });
}

function generateContextualStarters(
  myProfile: Record<string, unknown>,
  partnerProfile: Record<string, unknown>,
  types: string[],
  count: number
): Array<{ text: string; type: string; context: Record<string, unknown>; confidence: number }> {
  const starters: Array<{ text: string; type: string; context: Record<string, unknown>; confidence: number }> = [];

  const myInterests = parseStringArray(myProfile.interests);
  const partnerInterests = parseStringArray(partnerProfile.interests);
  const sharedInterests = myInterests.filter(i => partnerInterests.includes(i));

  const myCity = myProfile.city as string || '';
  const partnerCity = partnerProfile.city as string || '';
  const sameCity = myCity && myCity === partnerCity;

  // Shared interest starters
  if (types.includes('shared_interest') && sharedInterests.length > 0) {
    for (const interest of sharedInterests.slice(0, 2)) {
      starters.push({
        text: `I noticed you're into ${interest} too! What's your favorite thing about it?`,
        type: 'shared_interest',
        context: { sharedInterest: interest },
        confidence: 0.9
      });
    }
  }

  // Question starters
  if (types.includes('question')) {
    const questions = [
      "What's the best thing that happened to you this week?",
      "If you could travel anywhere right now, where would you go?",
      "What's a hobby you've always wanted to try but haven't yet?",
      "What's your ideal Sunday morning look like?",
      "What's something you're really passionate about?"
    ];
    for (const q of questions.slice(0, Math.ceil(count / 3))) {
      starters.push({ text: q, type: 'question', context: {}, confidence: 0.75 });
    }
  }

  // Compliment starters
  if (types.includes('compliment')) {
    const compliments = [
      "Your smile in your photos is contagious! 😊",
      "You have great taste in [interest] - I can tell from your profile!",
      "Your bio made me smile - love your sense of humor!",
      "You seem like someone who'd be really fun to talk to."
    ];
    for (const c of compliments.slice(0, Math.ceil(count / 4))) {
      starters.push({ text: c, type: 'compliment', context: {}, confidence: 0.7 });
    }
  }

  // Playful starters
  if (types.includes('playful')) {
    const playful = [
      "Two truths and a lie - you go first! 🎭",
      "Quick question: pancakes or waffles? 🥞",
      "If you were a superhero, what would your power be? 🦸‍♀️",
      "Rate your week from 1-10 and tell me why! 📊"
    ];
    for (const p of playful.slice(0, Math.ceil(count / 4))) {
      starters.push({ text: p, type: 'playful', context: {}, confidence: 0.8 });
    }
  }

  // Deep starters
  if (types.includes('deep')) {
    const deep = [
      "What's a value that's really important to you in relationships?",
      "What's something you've changed your mind about recently?",
      "What does a perfect day look like for you?"
    ];
    for (const d of deep.slice(0, Math.ceil(count / 5))) {
      starters.push({ text: d, type: 'deep', context: {}, confidence: 0.65 });
    }
  }

  // Situational starters
  if (types.includes('situational')) {
    const situational = [];
    if (sameCity) {
      situational.push({ text: `I see you're in ${partnerCity} too! Any favorite local spots? 📍`, context: { city: partnerCity }, confidence: 0.85 });
    }
    if (partnerProfile.occupation) {
      situational.push({ text: `What's the most interesting part about being a ${partnerProfile.occupation}? 💼`, context: { occupation: partnerProfile.occupation }, confidence: 0.8 });
    }
    for (const s of situational.slice(0, Math.ceil(count / 4))) {
      starters.push(s);
    }
  }

  // Shuffle and limit
  for (let index = starters.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [starters[index], starters[swapIndex]] = [starters[swapIndex], starters[index]];
  }
  return starters.slice(0, count);
}

// ---------------------------------------------------------------------------
// AI Compatibility Scores
// ---------------------------------------------------------------------------

export async function handleGetCompatibility(c: Ctx): Promise<Response> {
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

  // Check if we have a recent cached result
  const cached = await getDB().prepare(`
    SELECT * FROM ai_compatibility_scores
    WHERE ((uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?))
    AND expires_at > ?
    ORDER BY computed_at DESC LIMIT 1
  `).bind(auth.uid, targetUid, targetUid, auth.uid, nowIso()).first<Record<string, unknown>>();

  if (cached) {
    return json({ compatibility: cached, cached: true });
  }

  // This version is an explainable rules score. It intentionally does not
  // invent personality, attraction, or communication predictions.
  const compatibility = await computeCompatibility(auth.uid, targetUid);

  const computedAt = nowIso();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const modelVersion = "meetzo-compatibility-rules-v1";

  const [uidA, uidB] = [auth.uid, targetUid].sort();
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

async function computeCompatibility(uidA: string, uidB: string): Promise<{
  overallScore: number;
  dimensions: Record<string, unknown>;
  personalityMatch: number | null;
  valuesAlignment: number;
  lifestyleCompatibility: number;
  communicationStyleMatch: number | null;
  attractionIndicators: number | null;
  longTermPotential: number | null;
}> {
  // Fetch profiles
  const [profileA, profileB] = await Promise.all([
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidA).first<Record<string, unknown>>(),
    getDB().prepare("SELECT * FROM profiles WHERE uid = ?").bind(uidB).first<Record<string, unknown>>()
  ]);

  if (!profileA || !profileB) {
    throw new Error("Profile not found");
  }

  // Calculate various compatibility dimensions
  const dimensions: Record<string, unknown> = {};

  // Lifestyle compatibility
  const lifestyleFields = ['smoking', 'drinking', 'exercise', 'diet', 'chronotype', 'kids', 'politics', 'religion'];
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
  const lifestyleCompatibility = lifestyleTotal > 0 ? (lifestyleMatches / lifestyleTotal) * 100 : 50;
  dimensions.lifestyle = { score: lifestyleCompatibility, matches: lifestyleMatches, total: lifestyleTotal };

  // Interest overlap
  const interestsA = parseStringArray(profileA.interests);
  const interestsB = parseStringArray(profileB.interests);
  const sharedInterests = interestsA.filter(i => interestsB.includes(i));
  const totalInterestCount = interestsA.length + interestsB.length;
  const interestScore = totalInterestCount > 0 ? (2 * sharedInterests.length / totalInterestCount) * 100 : 50;
  dimensions.interests = { score: interestScore, shared: sharedInterests.length, totalA: interestsA.length, totalB: interestsB.length };

  // Age compatibility
  const ageA = profileA.age as number;
  const ageB = profileB.age as number;
  const ageDiff = Math.abs((ageA || 0) - (ageB || 0));
  let ageScore = 100;
  if (ageDiff > 10) ageScore = 70;
  else if (ageDiff > 5) ageScore = 85;
  dimensions.age = { score: ageScore, difference: ageDiff };

  // Verification trust
  const verifiedA = profileA.verified === 'verified';
  const verifiedB = profileB.verified === 'verified';
  const verificationScore = (verifiedA && verifiedB) ? 90 : (verifiedA || verifiedB) ? 70 : 50;
  dimensions.verification = { score: verificationScore, bothVerified: verifiedA && verifiedB };

  // Profile completeness
  const completenessA = calculateCompleteness(profileA);
  const completenessB = calculateCompleteness(profileB);
  const completenessScore = (completenessA + completenessB) / 2;
  dimensions.completeness = { score: completenessScore, userA: completenessA, userB: completenessB };

  // Overall weighted score
  const measuredScores = [lifestyleCompatibility, interestScore, ageScore, verificationScore, completenessScore];
  const overallScore = Math.round(measuredScores.reduce((sum, value) => sum + value, 0) / measuredScores.length);

  return {
    overallScore: Math.min(100, Math.max(0, overallScore)),
    dimensions,
    personalityMatch: null,
    valuesAlignment: lifestyleCompatibility,
    lifestyleCompatibility,
    communicationStyleMatch: null,
    attractionIndicators: null,
    longTermPotential: null
  };
}

function calculateCompleteness(profile: Record<string, unknown>): number {
  const checks = [
    parseStringArray(profile.photos).length >= 3,
    (profile.bio as string)?.length >= 50,
    profile.verified === 'verified',
    parseStringArray(profile.interests).length >= 3,
    !!(profile.location || profile.city),
    !!profile.occupation,
    !!profile.education,
    profile.height !== null && profile.height !== undefined,
    profile.smoking !== 'prefer_not_to_say' && profile.drinking !== 'prefer_not_to_say' && profile.exercise !== 'sometimes'
  ];
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

// ---------------------------------------------------------------------------
// AI Content Moderation
// ---------------------------------------------------------------------------

export interface ModerationRequest {
  contentId: string;
  contentType: 'message' | 'profile_bio' | 'profile_photo' | 'event_description' | 'circle_description' | 'support_ticket';
  content: string;
  uid: string;
}

export async function handleModerateContent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Automated moderation is unavailable until a configured classifier and review queue are available", 503);
}

// ---------------------------------------------------------------------------
// AI Smart Notifications Preferences
// ---------------------------------------------------------------------------

export async function handleGetNotificationPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const prefs = await getDB().prepare("SELECT * FROM ai_notification_preferences WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();

  if (!prefs) {
    // Return defaults
    return json({
      optimalSendTimes: [],
      preferredChannels: ['push', 'email'],
      frequencyPreference: 'normal',
      quietHoursStart: 22,
      quietHoursEnd: 8,
      timezone: 'UTC',
      personalizedContent: true,
      abTestVariant: null
    });
  }

  return json({
    optimalSendTimes: JSON.parse(prefs.optimal_send_times_json as string),
    preferredChannels: JSON.parse(prefs.preferred_channels_json as string),
    frequencyPreference: prefs.frequency_preference,
    quietHoursStart: prefs.quiet_hours_start,
    quietHoursEnd: prefs.quiet_hours_end,
    timezone: prefs.timezone,
    personalizedContent: Boolean(prefs.personalized_content),
    abTestVariant: prefs.ab_test_variant
  });
}

export async function handleUpdateNotificationPreferences(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const updatedAt = nowIso();

  await getDB().prepare(`
    INSERT INTO ai_notification_preferences (uid, optimal_send_times_json, preferred_channels_json, frequency_preference, quiet_hours_start, quiet_hours_end, timezone, personalized_content, ab_test_variant, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      optimal_send_times_json = excluded.optimal_send_times_json,
      preferred_channels_json = excluded.preferred_channels_json,
      frequency_preference = excluded.frequency_preference,
      quiet_hours_start = excluded.quiet_hours_start,
      quiet_hours_end = excluded.quiet_hours_end,
      timezone = excluded.timezone,
      personalized_content = excluded.personalized_content,
      ab_test_variant = excluded.ab_test_variant,
      updated_at = excluded.updated_at
  `).bind(
    auth.uid,
    JSON.stringify(body.optimalSendTimes || []),
    JSON.stringify(body.preferredChannels || ['push', 'email']),
    body.frequencyPreference || 'normal',
    body.quietHoursStart ?? 22,
    body.quietHoursEnd ?? 8,
    body.timezone || 'UTC',
    body.personalizedContent ?? 1,
    body.abTestVariant || null,
    updatedAt
  ).run();

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerAIFeaturesRoutes(app: any): void {
  app.post("/api/ai/analyze-profile", handleAnalyzeProfile);
  app.post("/api/ai/conversation-starters", handleGenerateConversationStarters);
  app.get("/api/ai/compatibility", handleGetCompatibility);
  app.post("/api/ai/moderate", handleModerateContent);
  app.get("/api/ai/notification-preferences", handleGetNotificationPreferences);
  app.put("/api/ai/notification-preferences", handleUpdateNotificationPreferences);
}
