/**
 * AI Conversation Engine
 * Provides AI-powered conversation starters, suggestions, and moderation
 * 
 * NEW MODULE - AGGRESSIVE EXPANSION
 */

import { Hono } from "hono";
import crypto from "node:crypto";
import { config } from "../config.js";
import { getDB, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

interface ConversationContext {
  matchId: string;
  senderUid: string;
  recipientUid: string;
  profileA: {
    uid: string;
    interests: string[];
    prompts: Record<string, string>;
    photos: number;
  };
  profileB: {
    uid: string;
    interests: string[];
    prompts: Record<string, string>;
    photos: number;
  };
  matchHistory: {
    firstContact: string;
    messageCount: number;
    lastMessage: string | null;
  };
}

interface AISuggestion {
  conversationId: string;
  prompt: string;
  suggestedReply: string;
  confidence: number;
  category: string;
  timestamp: string;
}

interface ConversationTemplate {
  category: string;
  templates: string[];
  contexts: string[];
}

// AI Model Configurations (placeholder for actual LLM integration)
const AI_CONFIG = {
  model: process.env.AI_MODEL || "gpt-4",
  temperature: Number(process.env.AI_TEMPERATURE) || 0.7,
  maxTokens: Number(process.env.AI_MAX_TOKENS) || 256,
  topP: Number(process.env.AI_TOP_P) || 0.9,
};

// Conversation templates organized by category
const CONVERSATION_TEMPLATES: ConversationTemplate[] = [
  {
    category: "icebreaker",
    templates: [
      "I noticed we have similar interests in {interest}. What got you into that?",
      "Your profile caught my eye because of {prompt}. I have a similar story...",
      "If you could travel anywhere tomorrow, where would you go?",
    ],
    contexts: ["first_message", "introduction", "break_the_ic"],
  },
  {
    category: "deep_talk",
    templates: [
      "What's something you're passionate about that most people don't know?",
      "If you had a superpower for a day, what would you choose and why?",
      "What's the best advice you've ever received?",
    ],
    contexts: ["connection_building", "emotional_depth", "getting_closer"],
  },
  {
    category: "fun",
    templates: [
      "What's your go-to karaoke song?",
      "If you could only eat one cuisine for the rest of your life, what would it be?",
      "What's the weirdest food you've ever tried?",
    ],
    contexts: ["light_conversation", "fun_moment", "playing_around"],
  },
];

// Simple keyword analysis for conversation context
function analyzeConversationContext(context: ConversationContext): {
  commonInterests: string[];
  missingTopics: string[];
  conversationStage: "first" | "warm" | "deep";
} {
  const interestA = context.profileA.interests;
  const interestB = context.profileB.interests;
  
  const commonInterests = interestA.filter(i => interestB.includes(i));
  
  const allInterests = [...new Set([...interestA, ...interestB])];
  const missingTopics = allInterests.slice(0, 3); // Simplified
  
  const messageCount = context.matchHistory.messageCount;
  const conversationStage = messageCount === 0 ? "first" : messageCount < 5 ? "warm" : "deep";
  
  return { commonInterests, missingTopics, conversationStage };
}

function parseArray(value: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function parseObject(value: string | null): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, string> : {};
  } catch {
    return {};
  }
}

function countPhotos(value: string | null): number {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

// Generate AI suggestion based on conversation context
function generateSuggestion(context: ConversationContext, category: string): AISuggestion {
  const templates = CONVERSATION_TEMPLATES.find(t => t.category === category);
  
  if (!templates || templates.templates.length === 0) {
    return {
      conversationId: context.matchId,
      prompt: "Generate a conversation starter",
      suggestedReply: "Hey! How's your day going?",
      confidence: 0.5,
      category: "general",
      timestamp: nowIso(),
    };
  }
  
  const template = templates.templates[
    crypto.createHash('md5').update(context.senderUid + context.recipientUid).digest().readUInt32BE(0) % templates.templates.length
  ];
  
  const interest = context.profileA.interests[
    crypto.createHash('md5').update(context.recipientUid).digest().readUInt32BE(0) % Math.max(1, context.profileA.interests.length)
  ] || "travel";
  
  const prompt = template.replace("{interest}", interest);
  
  const conversationStage = analyzeConversationContext(context).conversationStage;
  
  return {
    conversationId: context.matchId,
    prompt,
    suggestedReply: prompt,
    confidence: 0.85,
    category,
    timestamp: nowIso(),
  };
}

// AI Conversation Engine Routes
export function registerAIConversationRoutes(app: Hono<{ Variables: AppVariables }>) {
  // Get AI suggestions for a conversation
  app.get("/internal/ai/suggestion/:matchId", async (c) => {
    try {
      const { matchId } = c.req.param();
      const senderUid = c.req.query("sender");
      const recipientUid = c.req.query("recipient");
      const category = c.req.query("category") || "icebreaker";
      
      if (!senderUid || !recipientUid) {
        return c.json({ error: "Missing sender or recipient UID" }, 400);
      }
      
      const db = getDB();
      
      // Fetch profile data
      const profileA = await db.prepare(`
        SELECT uid, interests, prompts, photos FROM profiles WHERE uid = ?
      `).bind(senderUid).first<{ uid: string; interests: string | null; prompts: string | null; photos: string | null }>();
      
      const profileB = await db.prepare(`
        SELECT uid, interests, prompts, photos FROM profiles WHERE uid = ?
      `).bind(recipientUid).first<{ uid: string; interests: string | null; prompts: string | null; photos: string | null }>();
      
      if (!profileA || !profileB) {
        return c.json({ error: "Profile not found" }, 404);
      }
      
      // Fetch match history
      const matchHistory = await db.prepare(`
        SELECT 
          created_at as first_contact,
          (SELECT COUNT(*) FROM messages WHERE match_id = ? AND sender_uid = ?) as message_count,
          (SELECT content FROM messages WHERE match_id = ? ORDER BY timestamp DESC LIMIT 1) as last_message
        FROM matches WHERE id = ?
      `).bind(matchId, senderUid, matchId, matchId).first<{
        first_contact: string;
        message_count: number;
        last_message: string | null;
      }>();
      
      const context: ConversationContext = {
        matchId,
        senderUid,
        recipientUid,
        profileA: {
          uid: profileA.uid,
          interests: parseArray(profileA.interests),
          prompts: parseObject(profileA.prompts),
          photos: countPhotos(profileA.photos),
        },
        profileB: {
          uid: profileB.uid,
          interests: parseArray(profileB.interests),
          prompts: parseObject(profileB.prompts),
          photos: countPhotos(profileB.photos),
        },
        matchHistory: {
          firstContact: matchHistory?.first_contact || nowIso(),
          messageCount: matchHistory?.message_count || 0,
          lastMessage: matchHistory?.last_message,
        },
      };
      
      const suggestion = generateSuggestion(context, category);
      
      // Store suggestion in database for tracking
      await db.prepare(`
        INSERT INTO ai_conversation_suggestions
          (id, match_id, sender_uid, recipient_uid, prompt, suggested_reply, category, confidence, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).bind(
        crypto.randomUUID(),
        matchId,
        senderUid,
        recipientUid,
        suggestion.prompt,
        suggestion.suggestedReply,
        category,
        suggestion.confidence,
        nowIso()
      ).run();
      
      return c.json(suggestion);
    } catch (error) {
      console.error("Failed to generate AI suggestion:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Get conversation templates
  app.get("/internal/ai/templates", async (c) => {
    try {
      const category = c.req.query("category");
      
      if (category) {
        const filtered = CONVERSATION_TEMPLATES.filter(t => t.category === category);
        return c.json({ templates: filtered });
      }
      
      return c.json({ templates: CONVERSATION_TEMPLATES });
    } catch (error) {
      console.error("Failed to fetch templates:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Track AI suggestion usage
  app.post("/internal/ai/suggestion/:id/use", async (c) => {
    try {
      const { id } = c.req.param();
      const body = await c.req.json();
      
      const db = getDB();
      await db.prepare(`
        UPDATE ai_conversation_suggestions 
        SET used = 1, used_at = ?, accepted = ?
        WHERE id = ?
      `).bind(nowIso(), body.accepted ? 1 : 0, id).run();
      
      return c.json({ success: true });
    } catch (error) {
      console.error("Failed to track AI suggestion usage:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
  
  // Get AI suggestion analytics
  app.get("/internal/ai/analytics", async (c) => {
    try {
      const db = getDB();
      
      const stats = await db.prepare(`
        SELECT 
          COUNT(*) as total_suggestions,
          SUM(CASE WHEN used = 1 THEN 1 ELSE 0 END) as used_suggestions,
          AVG(confidence) as avg_confidence,
          COUNT(DISTINCT match_id) as unique_matches
        FROM ai_conversation_suggestions WHERE created_at >= datetime('now', '-7 days')
      `).first<{
        total_suggestions: number;
        used_suggestions: number;
        avg_confidence: number;
        unique_matches: number;
      }>();
      
      return c.json({
        totalSuggestions: stats?.total_suggestions || 0,
        usedSuggestions: stats?.used_suggestions || 0,
        acceptanceRate: stats && stats.total_suggestions > 0 
          ? ((stats.used_suggestions / stats.total_suggestions) * 100).toFixed(2) 
          : "0",
        avgConfidence: stats?.avg_confidence || 0,
        uniqueMatches: stats?.unique_matches || 0,
        generatedAt: nowIso(),
      });
    } catch (error) {
      console.error("Failed to fetch AI analytics:", error);
      return c.json({ error: "Internal error" }, 500);
    }
  });
}

// Helper function to get AI-powered icebreaker
export async function getAIcebreaker(matchId: string, senderUid: string, recipientUid: string): Promise<string> {
  // This would be called by the chat server to provide suggestions in real-time
  const suggestion = generateSuggestion({
    matchId,
    senderUid,
    recipientUid,
    profileA: { uid: senderUid, interests: [], prompts: {}, photos: 0 },
    profileB: { uid: recipientUid, interests: [], prompts: {}, photos: 0 },
    matchHistory: { firstContact: nowIso(), messageCount: 0, lastMessage: null },
  }, "icebreaker");
  
  return suggestion.prompt;
}

// Helper function to get all templates for a category
export function getAITemplates(category?: string): ConversationTemplate[] {
  if (category) {
    return CONVERSATION_TEMPLATES.filter(t => t.category === category);
  }
  return CONVERSATION_TEMPLATES;
}
