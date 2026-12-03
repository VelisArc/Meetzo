/**
 * AI Conversation Engine Frontend Library
 * Provides client-side utilities for AI-powered conversation features
 * 
 * NEW MODULE - AGGRESSIVE EXPANSION
 */

import { getApiUrl } from "./api";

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
  senderUid: string,
  recipientUid: string,
  category: "icebreaker" | "deep_talk" | "fun" | "general" = "icebreaker"
): Promise<AISuggestion | null> {
  try {
    const response = await fetch(
      getApiUrl(`/internal/ai/suggestion/${matchId}?sender=${encodeURIComponent(senderUid)}&recipient=${encodeURIComponent(recipientUid)}&category=${category}`),
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
        },
      }
    );

    if (!response.ok) {
      console.error("Failed to fetch AI suggestion:", response.status);
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error("Error getting AI suggestion:", error);
    return null;
  }
}

// Get conversation templates
export async function getAITemplates(
  category?: "icebreaker" | "deep_talk" | "fun" | "general"
): Promise<ConversationTemplate[]> {
  try {
    const url = category
      ? getApiUrl(`/internal/ai/templates?category=${category}`)
      : getApiUrl("/internal/ai/templates");

    const response = await fetch(url, {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      console.error("Failed to fetch AI templates:", response.status);
      return [];
    }

    const data = await response.json();
    return data.templates || [];
  } catch (error) {
    console.error("Error getting AI templates:", error);
    return [];
  }
}

// Track AI suggestion usage
export async function trackAISuggestionUsage(
  suggestionId: string,
  accepted: boolean = true
): Promise<boolean> {
  try {
    const response = await fetch(
      getApiUrl(`/internal/ai/suggestion/${suggestionId}/use`),
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ accepted }),
      }
    );

    return response.ok;
  } catch (error) {
    console.error("Error tracking AI suggestion usage:", error);
    return false;
  }
}

// Get AI analytics
export async function getAIAnalytics(): Promise<AIAnalytics | null> {
  try {
    const response = await fetch(getApiUrl("/internal/ai/analytics"), {
      method: "GET",
      headers: {
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) {
      console.error("Failed to fetch AI analytics:", response.status);
      return null;
    }

    return await response.json();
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

const aiConversationApi = {
  getAISuggestion,
  getAITemplates,
  trackAISuggestionUsage,
  getAIAnalytics,
  generateIcebreaker,
  getConversationStarter,
};

export default aiConversationApi;
