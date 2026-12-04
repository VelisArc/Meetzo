/**
 * AI Conversation Engine Frontend Library
 * Provides client-side utilities for AI-powered conversation features
 * 
 * NEW MODULE - AGGRESSIVE EXPANSION
 */

import { apiFetch } from "./database";

export interface AISuggestion {
  conversationId: string;
  prompt: string;
  suggestedReply: string;
  confidence: number;
  category: string;
  timestamp: string;
}

export interface ConversationTemplate {
  category: string;
  templates: string[];
  contexts: string[];
}

export interface AIAnalytics {
  totalSuggestions: number;
  usedSuggestions: number;
  acceptanceRate: string;
  avgConfidence: number;
  uniqueMatches: number;
}

// Get AI suggestion for a conversation
export async function getAISuggestion(
  matchId: string,
  _senderUid: string,
  _recipientUid: string,
  category: "icebreaker" | "deep_talk" | "fun" | "general" = "icebreaker"
): Promise<AISuggestion | null> {
  try {
    const context = category === "deep_talk" ? "follow_up" : category === "icebreaker" ? "icebreaker" : "message_idea";
    const response = await apiFetch(
      `/api/ai/suggestions/${encodeURIComponent(matchId)}?context=${encodeURIComponent(context)}`,
      { method: "GET" }
    );

    if (!response.ok) {
      return null;
    }

    const payload = await response.json() as {
      suggestion?: {
        matchId?: string;
        suggestion?: string;
        context?: string;
        confidence?: number;
        createdAt?: string;
      };
    };
    const s = payload.suggestion;
    if (!s?.suggestion) return null;
    return {
      conversationId: s.matchId || matchId,
      prompt: s.context || category,
      suggestedReply: s.suggestion,
      confidence: typeof s.confidence === "number" ? s.confidence : 0.85,
      category: s.context || category,
      timestamp: s.createdAt || new Date().toISOString(),
    };
  } catch (error) {
    console.error("Error getting AI suggestion:", error);
    return null;
  }
}

// Track AI conversation starter usage
export async function trackAISuggestionUsage(
  matchId: string,
  starterId: string
): Promise<boolean> {
  try {
    const response = await apiFetch("/api/ai/conversation-starters/use", {
      method: "POST",
      body: JSON.stringify({ matchId, starterId }),
    });
    return response.ok;
  } catch (error) {
    console.error("Error tracking AI suggestion usage:", error);
    return false;
  }
}

// Get user messaging pattern insights
export async function getAIAnalytics(): Promise<AIAnalytics | null> {
  try {
    const response = await apiFetch("/api/ai/messaging-patterns", { method: "GET" });
    if (!response.ok) return null;
    const data = await response.json() as {
      profile?: { messagingPatterns?: { responseRate?: number; avgMessageLength?: number } };
    };
    const rate = data.profile?.messagingPatterns?.responseRate ?? 0;
    return {
      totalSuggestions: 0,
      usedSuggestions: 0,
      acceptanceRate: `${Math.round(rate * 100)}%`,
      avgConfidence: 0.85,
      uniqueMatches: 0,
    };
  } catch (error) {
    console.error("Error getting AI analytics:", error);
    return null;
  }
}

// Generate icebreaker text
export function generateIcebreaker(
  interests: string[] = [],
  prompts: Record<string, string> = {},
  name: string = ""
): string {
  const templates = [
    `Hey ${name}! I noticed we both like ${interests[0] || "adventure"}. What do you like most about it?`,
    `Hi there! Your ${Object.keys(prompts)[0] || "profile"} caught my attention. Tell me more about it?`,
    "What's something you're passionate about that most people don't know?",
    `If you could travel anywhere tomorrow, where would you go, ${name}?`,
    "I'm curious - what's your favorite way to spend a relaxing weekend?",
  ];

  return templates[Math.floor(Math.random() * templates.length)];
}

// Get AI-powered conversation starter
export function getConversationStarter(
  context: "first_message" | "introduction" | "deep_talk" | "fun" = "first_message"
): string {
  const starters: Record<string, string[]> = {
    first_message: [
      "Hey! I saw your profile and thought we might have a lot in common. What's something you're really into right now?",
      "Hi! I'm always looking to connect with interesting people. What's the best thing that happened to you this week?",
      "Hello! I'm new to this app and I'm excited to meet people. What do you like to do for fun?",
    ],
    introduction: [
      "I noticed we have similar interests. What got you into that hobby?",
      "Tell me about yourself - what's something unique about your background?",
      "I'm curious about your story. What's something most people don't know about you?",
    ],
    deep_talk: [
      "What's something you've always wanted to learn or try?",
      "If you could have dinner with anyone, living or dead, who would it be and why?",
      "What's the best advice you've ever received, and who gave it to you?",
    ],
    fun: [
      "What's your go-to karaoke song when you're feeling bold?",
      "If you could instantly master any skill, what would you choose?",
      "What's the most interesting movie you've seen recently?",
    ],
  };

  const options = starters[context] || starters.first_message;
  return options[Math.floor(Math.random() * options.length)];
}

export function getAITemplates(
  category?: "icebreaker" | "deep_talk" | "fun" | "general"
): ConversationTemplate[] {
  const templates: ConversationTemplate[] = [
    {
      category: "icebreaker",
      templates: [
        "What's the best thing that happened to you this week?",
        "If you could travel anywhere tomorrow, where would you go?",
      ],
      contexts: ["first_message"],
    },
    {
      category: "deep_talk",
      templates: [
        "What's something you've always wanted to learn or try?",
        "What's the best advice you've ever received?",
      ],
      contexts: ["ongoing_chat"],
    },
    {
      category: "fun",
      templates: [
        "What's your go-to karaoke song when you're feeling bold?",
        "If you could instantly master any skill, what would you choose?",
      ],
      contexts: ["playful"],
    },
  ];
  return category ? templates.filter((t) => t.category === category) : templates;
}

const aiConversationApi = {
  getAISuggestion,
  getAITemplates,
  trackAISuggestionUsage,
  getAIAnalytics,
  generateIcebreaker,
  getConversationStarter,
};

export default aiConversationApi;
