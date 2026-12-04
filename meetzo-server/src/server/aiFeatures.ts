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
  const match = await db.prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first<Record<string, unknown>>();
  if (!match) return null;
  
  // Get profiles for context
  const [profile1, profile2] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(match.host_uid || uid).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(match.target_uid || (match.users ? JSON.parse(String(match.users))[0] : "")).first<Record<string, unknown>>(),
  ]);
  
  // Check if user already has a recent suggestion
  const existing = await db.prepare(
    "SELECT prompt, suggested_reply, confidence, created_at FROM ai_conversation_suggestions WHERE sender_uid = ? AND match_id = ? AND created_at > datetime('now', '-1 hour')"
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
  const suggestions = [];
  
  // Generate based on interests
  if (targetProfile?.interests) {
    const interests = JSON.parse(String(targetProfile.interests) || "[]");
    if (interests.length > 0) {
      const randomInterest = interests[Math.floor(Math.random() * interests.length)];
      suggestions.push(`Ask about ${randomInterest} - seems like a shared interest!`);
    }
  }
  
  // Generate based on location
  if (targetProfile?.location) {
    suggestions.push(`Comment on their location - ${targetProfile.location} is a great place!`);
  }
  
  // Generate based on bio
  if (typeof targetProfile?.bio === "string" && targetProfile.bio.length > 50) {
    const bio = String(targetProfile.bio);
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
  
  const hostUid = typeof match.host_uid === "string" ? match.host_uid : "";
  const targetUid = typeof match.target_uid === "string" ? match.target_uid : "";
  const recipientUid = hostUid === uid ? targetUid : hostUid;
  if (!recipientUid || recipientUid === uid) return suggestion;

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
  
  // Check if there's an existing match
  const users = [uid, targetUid].sort();
  const matchId = `${users[0]}_${users[1]}`;
  
  const match = await db.prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first<Record<string, unknown>>();
  
  if (!match) {
    // Generate first date suggestion
    const insight: AIMatchingInsight = {
      matchId: matchId,
      insightType: "compatibility",
      content: "You both matched! This is a great opportunity to start a conversation.",
      confidence: 0.95,
      suggestedApproach: "Send a friendly opening message referencing something from their profile.",
      createdAt: nowIso(),
    };
    return insight;
  }
  
  // Get recent conversation context
  const messages = await db.prepare(
    "SELECT * FROM messages WHERE match_id = ? ORDER BY timestamp DESC LIMIT 10"
  ).bind(matchId).all<Record<string, unknown>>();
  
  const recentMessages = messages.results || [];
  
  if (recentMessages.length === 0) {
    const insight: AIMatchingInsight = {
      matchId,
      insightType: "icebreaker",
      content: "You've matched but haven't started chatting yet",
      confidence: 0.9,
      suggestedApproach: "Try asking about their interests or a shared topic from your profiles.",
      createdAt: nowIso(),
    };
    return insight;
  }
  
  // Analyze conversation
  const latestMessage = recentMessages[0];
  const hasReplied = recentMessages.length > 1;
  
  if (!hasReplied) {
    return {
      matchId,
      insightType: "follow_up",
      content: "You sent a message but haven't received a reply yet",
      confidence: 0.85,
      suggestedApproach: "Give it some time - people may be busy. If no reply in a day or two, consider moving on.",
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
  
  const interests = JSON.parse(String(profile.interests || "[]") || "[]").slice(0, 10);
  
  // Calculate avg message length
  const msgStats = await db.prepare(`
    SELECT AVG(LENGTH(content)) as avgLength, COUNT(*) as count
    FROM messages WHERE sender_uid = ?
  `).bind(uid).first<{ avgLength: number; count: number }>();
  
  // Determine communication style
  let style: "direct" | "thoughtful" | "playful" | "reserved" = "thoughtful";
  const avgLen = msgStats?.avgLength || 0;
  if (avgLen < 50) style = "direct";
  else if (avgLen < 100) style = "thoughtful";
  else if (avgLen > 200) style = "reserved";
  else style = "playful";
  
  const personalityProfile: AIPersonalityProfile = {
    uid,
    communicationStyle: style,
    interests,
    conversationTopics: interests.slice(0, 5),
    messagingPatterns: {
      avgMessageLength: Math.round(avgLen),
      responseRate: stats?.response_rate_percent ? Number(stats.response_rate_percent) / 100 : 0.5,
      preferredTimeOfDay: "evening", // Would be computed from actual data
    },
    sentimentTrend: "neutral", // Would be computed from message analysis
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
  const photos: string[] = JSON.parse(String(profile.photos || "[]") || "[]");
  if (photos.length >= 3) score += 2;
  else if (photos.length < 1) improvements.push("Add at least 3 profile photos");
  else score += 1;
  
  // Check verified
  if (profile.verified === "verified") score += 1;
  else improvements.push("Verify your profile for more visibility");
  
  // Check interests
  const interests: string[] = JSON.parse(String(profile.interests || "[]") || "[]");
  if (interests.length >= 3) score += 2;
  else improvements.push("List at least 3 interests");
  
  // Check occupation/education
  if (profile.occupation && String(profile.occupation).trim()) score += 1;
  else improvements.push("Add your occupation");
  
  if (profile.education && String(profile.education).trim()) score += 1;
  else improvements.push("Add your education");
  
  // Calculate percentage
  const maxScore = 12;
  const strength = Math.round((score / maxScore) * 100);
  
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
    const context = (c.req.query("context") as string) || "message_idea";
    
    const suggestion = await generateConversationSuggestion(auth.uid, matchId, context as any);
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
