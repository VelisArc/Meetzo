/**
 * AI Features Module
 * 
 * AI-powered features for enhanced matching, conversation, and recommendations.
 * This module implements the AI Assistant, conversation suggestions, and
 * advanced matching algorithms.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

export interface AIConversationSuggestion {
  matchId: string;
  suggestion: string;
  context: "message_idea" | "follow_up" | "icebreaker";
  confidence: number;
  createdAt: string;
}

export interface AIMatchingInsight {
  matchId: string;
  insightType: "compatibility" | "conversation_topics" | "first_message" | "icebreaker" | "follow_up";
  content: string;
  confidence: number;
  suggestedApproach: string;
  createdAt: string;
}

export interface AIPersonalityProfile {
  uid: string;
  communicationStyle: "direct" | "thoughtful" | "playful" | "reserved";
  interests: string[];
  conversationTopics: string[];
  messagingPatterns: {
    avgMessageLength: number;
    responseRate: number;
    preferredTimeOfDay: string;
  };
  sentimentTrend: "positive" | "neutral" | "negative";
  lastUpdated: string;
}

export function safeJsonArray(value: unknown): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function safeJsonObject(value: unknown): Record<string, unknown> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(String(value));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Generate AI-powered conversation suggestion
 */
export async function generateConversationSuggestion(
  uid: string,
  matchId: string,
  context: "message_idea" | "follow_up" | "icebreaker" = "message_idea"
): Promise<AIConversationSuggestion | null> {
  const db = getDB();
  
  // Get match details
  const match = await db.prepare("SELECT id, users FROM matches WHERE id = ?").bind(matchId).first<Record<string, unknown>>();
  if (!match) return null;

  const participants = safeJsonArray(match.users);
  if (!participants.includes(uid)) return null;
  const recipientUid = participants.find((participant) => participant !== uid) || "";
  if (!recipientUid) return null;
  
  // Get profiles for context
  const [profile1, profile2] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(recipientUid).first<Record<string, unknown>>(),
  ]);
  
  // Check if user already has a recent suggestion
  const existing = await db.prepare(
    "SELECT prompt, suggested_reply, confidence, created_at FROM ai_conversation_suggestions WHERE sender_uid = ? AND match_id = ? AND created_at > datetime('now', '-1 hour') ORDER BY created_at DESC LIMIT 1"
  ).bind(uid, matchId).first<{ prompt: string; suggested_reply: string; confidence: number; created_at: string }>();
  if (existing) return {
    matchId,
    suggestion: existing.suggested_reply,
    context,
    confidence: existing.confidence,
    createdAt: existing.created_at,
  };
  
  // Generate a contextual suggestion based on profile data
  const targetProfile = profile2 || profile1;
  const suggestions: string[] = [];
  
  // Generate based on interests
  const interests = safeJsonArray(targetProfile?.interests);
  if (interests.length > 0) {
    const viewerInterests = new Set(safeJsonArray(profile1?.interests).map((i) => i.toLowerCase()));
    const shared = interests.find((i) => viewerInterests.has(i.toLowerCase()));
    if (shared) {
      suggestions.push(`Ask about ${shared} - seems like a shared interest!`);
    } else {
      suggestions.push(`Ask what sparked their interest in ${interests[0]}!`);
    }
  }
  
  // Generate based on location
  if (typeof targetProfile?.location === "string" && targetProfile.location.trim()) {
    suggestions.push(`Comment on their location - ${targetProfile.location.trim()} is a great place!`);
  }
  
  // Generate based on bio
  if (typeof targetProfile?.bio === "string" && targetProfile.bio.length > 50) {
    const bio = targetProfile.bio.toLowerCase();
    if (bio.includes("travel")) {
      suggestions.push("Ask about their favorite travel destinations!");
    } else if (bio.includes("music") || bio.includes("song")) {
      suggestions.push("Ask what music they're into - great conversation starter!");
    }
  }
  
  if (suggestions.length === 0) {
    suggestions.push("What do you think about their profile? Find something unique to comment on.");
  }
  
  const suggestion: AIConversationSuggestion = {
    matchId,
    suggestion: suggestions[0],
    context,
    confidence: 0.85,
    createdAt: nowIso(),
  };

  // Store the suggestion using the canonical conversation schema.
  await db.prepare(`
    INSERT INTO ai_conversation_suggestions (id, match_id, sender_uid, recipient_uid, prompt, suggested_reply, category, confidence, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'general', ?, ?)
  `).bind(
    crypto.randomUUID(),
    matchId,
    uid,
    recipientUid,
    suggestion.context,
    suggestion.suggestion,
    suggestion.confidence,
    suggestion.createdAt
  ).run();
  
  return suggestion;
}

/**
 * Get AI matching insights
 */
export async function getMatchingInsights(
  uid: string,
  targetUid: string
): Promise<AIMatchingInsight | null> {
  const db = getDB();
  
  // Resolve existing match containing both users
  const match = await db.prepare(`
    SELECT m.id FROM matches m
    WHERE EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END)
      WHERE value = ?
    )
    AND EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END)
      WHERE value = ?
    )
    LIMIT 1
  `).bind(uid, targetUid).first<{ id: string }>();

  const users = [uid, targetUid].sort();
  const matchId = match?.id || `${users[0]}_${users[1]}`;
  
  if (!match) {
    return {
      matchId,
      insightType: "compatibility",
      content: "Check compatibility and shared interests before breaking the ice.",
      confidence: 0.85,
      suggestedApproach: "Send a friendly opening message referencing something from their profile.",
      createdAt: nowIso(),
    };
  }
  
  // Get recent conversation context
  const messages = await db.prepare(
    "SELECT sender_uid, timestamp FROM messages WHERE match_id = ? ORDER BY timestamp DESC LIMIT 10"
  ).bind(matchId).all<{ sender_uid: string; timestamp: string }>();
  
  const recentMessages = messages.results || [];
  
  if (recentMessages.length === 0) {
    return {
      matchId,
      insightType: "icebreaker",
      content: "You've matched but haven't started chatting yet",
      confidence: 0.9,
      suggestedApproach: "Try asking about their interests or a shared topic from your profiles.",
      createdAt: nowIso(),
    };
  }
  
  const hasTwoWayReply = recentMessages.some((m) => m.sender_uid === uid)
    && recentMessages.some((m) => m.sender_uid !== uid);
  const lastFromViewer = recentMessages[0]?.sender_uid === uid;
  
  if (!hasTwoWayReply && lastFromViewer) {
    return {
      matchId,
      insightType: "follow_up",
      content: "You sent a message and are waiting for a reply",
      confidence: 0.85,
      suggestedApproach: "Give it some time or follow up later with an open-ended question about their day.",
      createdAt: nowIso(),
    };
  }
  
  // Conversation is flowing
  return {
    matchId,
    insightType: "conversation_topics",
    content: "Great conversation flow! Keep building on the topics you've discussed.",
    confidence: 0.9,
    suggestedApproach: "Ask follow-up questions about things you've both mentioned. Share something personal too!",
    createdAt: nowIso(),
  };
}

/**
 * Analyze user's messaging patterns for AI insights
 */
export async function analyzeMessagingPatterns(uid: string): Promise<AIPersonalityProfile | null> {
  const db = getDB();
  
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const stats = await db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!profile) return null;
  
  const interests = safeJsonArray(profile.interests).slice(0, 10);
  
  // Calculate avg message length and inspect recent timestamps/content
  const [msgStats, recentRows] = await Promise.all([
    db.prepare(`
      SELECT AVG(LENGTH(content)) as avgLength, COUNT(*) as count
      FROM messages WHERE sender_uid = ?
    `).bind(uid).first<{ avgLength: number | null; count: number }>(),
    db.prepare(`
      SELECT content, timestamp
      FROM messages
      WHERE sender_uid = ?
      ORDER BY timestamp DESC
      LIMIT 100
    `).bind(uid).all<{ content: string | null; timestamp: string | null }>(),
  ]);
  
  // Determine communication style
  let style: "direct" | "thoughtful" | "playful" | "reserved" = "thoughtful";
  const avgLen = msgStats?.avgLength || 0;
  if (avgLen > 0 && avgLen < 50) style = "direct";
  else if (avgLen >= 50 && avgLen < 120) style = "thoughtful";
  else if (avgLen > 200) style = "reserved";
  else if (avgLen >= 120) style = "playful";

  const bucketCounts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
  let sentimentScore = 0;
  for (const row of recentRows.results || []) {
    if (row.timestamp) {
      const parsed = Date.parse(row.timestamp);
      if (Number.isFinite(parsed)) {
        const hour = new Date(parsed).getUTCHours();
        if (hour >= 5 && hour < 12) bucketCounts.morning++;
        else if (hour >= 12 && hour < 17) bucketCounts.afternoon++;
        else if (hour >= 17 && hour < 22) bucketCounts.evening++;
        else bucketCounts.night++;
      }
    }
    const text = String(row.content || "").toLowerCase();
    if (/\b(love|great|happy|awesome|amazing|thanks|thank|haha|lol|excited|glad|nice|fun)\b|[😊😄❤️😍😂🙌🎉]/.test(text)) {
      sentimentScore++;
    }
    if (/\b(sorry|bad|sad|angry|upset|hate|boring|annoying|tired|ugh)\b/.test(text)) {
      sentimentScore--;
    }
  }

  let preferredTimeOfDay = "evening";
  let topBucket = 0;
  for (const [bucket, count] of Object.entries(bucketCounts)) {
    if (count > topBucket) {
      topBucket = count;
      preferredTimeOfDay = bucket;
    }
  }
  const sentimentTrend: "positive" | "neutral" | "negative" =
    sentimentScore > 1 ? "positive" : sentimentScore < -1 ? "negative" : "neutral";
  
  const personalityProfile: AIPersonalityProfile = {
    uid,
    communicationStyle: style,
    interests,
    conversationTopics: interests.slice(0, 5),
    messagingPatterns: {
      avgMessageLength: Math.round(avgLen),
      responseRate: stats?.response_rate_percent ? Number(stats.response_rate_percent) / 100 : 0.5,
      preferredTimeOfDay,
    },
    sentimentTrend,
    lastUpdated: nowIso(),
  };
  
  return personalityProfile;
}

/**
 * Get AI-powered profile insights
 */
export async function getProfileInsights(uid: string): Promise<{
  profileStrength: number;
  suggestedImprovements: string[];
  conversationStarter: string;
  matchingTips: string[];
}> {
  const db = getDB();
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  if (!profile) {
    return {
      profileStrength: 0,
      suggestedImprovements: ["Complete your profile to get better matches"],
      conversationStarter: "Tell us about yourself!",
      matchingTips: ["Update your interests for better matching"],
    };
  }
  
  const improvements: string[] = [];
  let score = 0;
  
  // Check bio
  const bio = String(profile.bio || "");
  if (bio.length >= 50) score += 2;
  else if (bio.length < 20) improvements.push("Write a more detailed bio (at least 50 characters)");
  else score += 1;
  
  // Check photos
  const photos = safeJsonArray(profile.photos);
  if (photos.length >= 3) score += 2;
  else if (photos.length < 1) improvements.push("Add at least 3 profile photos");
  else score += 1;
  
  // Check verified
  if (profile.verified === "verified") score += 1;
  else improvements.push("Verify your profile for more visibility");
  
  // Check interests
  const interests = safeJsonArray(profile.interests);
  if (interests.length >= 3) score += 2;
  else improvements.push("List at least 3 interests");
  
  // Check occupation/education
  if (profile.occupation && String(profile.occupation).trim()) score += 1;
  else improvements.push("Add your occupation");
  
  if (profile.education && String(profile.education).trim()) score += 1;
  else improvements.push("Add your education");
  
  // Max possible score from the checks above is 9
  const maxScore = 9;
  const strength = Math.min(100, Math.round((score / maxScore) * 100));
  
  // Generate conversation starter
  const starters = [
    "What's something you're passionate about?",
    "Tell me about a recent adventure you've been on",
    "What's the best book you've read lately?",
    "If you could travel anywhere tomorrow, where would you go?",
    "What's something unique about your hometown?",
  ];
  
  const conversationStarter = starters[Math.floor(Math.random() * starters.length)];
  
  // Matching tips
  const tips = [
    "Your profile indicates you like " + (interests[0] || "diverse interests"),
    "Consider updating your preferences to see more compatible matches",
    "Add more photos to increase your visibility",
    "A longer bio helps others learn more about you",
  ];
  
  return {
    profileStrength: strength,
    suggestedImprovements: improvements.length ? improvements : ["Your profile looks great!"],
    conversationStarter,
    matchingTips: tips.slice(0, 3),
  };
}

/**
 * Register AI features routes
 */
export function registerAIFeaturesRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Conversation suggestions
  app.get("/api/ai/suggestions/:matchId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const matchId = c.req.param("matchId");
    const rawContext = c.req.query("context") || "message_idea";
    const context = (rawContext === "follow_up" || rawContext === "icebreaker" || rawContext === "message_idea")
      ? rawContext
      : "message_idea";
    
    const suggestion = await generateConversationSuggestion(auth.uid, matchId, context);
    if (!suggestion) return err("Match not found", 404);
    return json({ suggestion });
  });
  
  // Matching insights
  app.get("/api/ai/insights/:targetUid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("targetUid");
    const insight = await getMatchingInsights(auth.uid, targetUid);
    return json({ insight });
  });
  
  // Profile insights
  app.get("/api/ai/profile-insights", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const insights = await getProfileInsights(auth.uid);
    return json(insights);
  });
  
  // Messaging patterns analysis
  app.get("/api/ai/messaging-patterns", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const profile = await analyzeMessagingPatterns(auth.uid);
    return json({ profile });
  });
}

export const AI_FEATURES_MODULE = {
  version: "1.0.0",
  description: "AI-powered matching and conversation features",
  endpoints: [
    "/api/ai/suggestions/:matchId",
    "/api/ai/insights/:targetUid",
    "/api/ai/profile-insights",
    "/api/ai/messaging-patterns",
  ],
};

export const _aiFeaturesModule = AI_FEATURES_MODULE;
