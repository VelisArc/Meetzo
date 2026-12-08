/**
 * AI Dating Coach API Client
 * 
 * Client for the AI Dating Coach backend endpoints
 */

import { getApiUrl } from "./api";
import { apiFetch } from "./database";

export interface ProfileOptimization {
  score: number;
  missingFields: string[];
  strengths: string[];
  improvements: ProfileImprovement[];
  photoRecommendations: PhotoRecommendation[];
  bioSuggestions: string[];
  promptRecommendations: PromptRecommendation[];
  completedAt: string;
}

export interface ProfileImprovement {
  field: string;
  currentValue: string | null;
  suggestedValue: string;
  priority: "high" | "medium" | "low";
  reason: string;
  impactScore: number;
}

export interface PhotoRecommendation {
  slot: number;
  currentPhotoUrl: string | null;
  recommendation: string;
  priority: "high" | "medium" | "low";
  reason: string;
}

export interface PromptRecommendation {
  promptId: string;
  currentAnswer: string | null;
  suggestedAnswer: string;
  reason: string;
}

export interface ConversationAnalysis {
  matchId: string;
  overallScore: number;
  metrics: ConversationMetrics;
  insights: ConversationInsight[];
  suggestions: ConversationSuggestion[];
  redFlags: RedFlag[];
  greenFlags: GreenFlag[];
  analyzedAt: string;
}

export interface ConversationMetrics {
  messageCount: number;
  avgResponseTimeMinutes: number;
  avgMessageLength: number;
  questionRatio: number;
  emojiUsage: number;
  initiatorRatio: number;
  conversationBalance: number;
  engagementTrend: "increasing" | "stable" | "decreasing";
}

export interface ConversationInsight {
  type: "pattern" | "opportunity" | "concern" | "strength";
  title: string;
  description: string;
  confidence: number;
  actionable: boolean;
}

export interface ConversationSuggestion {
  type: "topic" | "question" | "approach" | "timing";
  suggestion: string;
  reasoning: string;
  priority: number;
}

export interface RedFlag {
  type: "ghosting_risk" | "low_effort" | "inconsistent" | "boundary_crossing" | "love_bombing";
  severity: "low" | "medium" | "high";
  description: string;
  evidence: string[];
}

export interface GreenFlag {
  type: "responsive" | "thoughtful" | "consistent" | "respectful" | "engaged" | "vulnerable";
  description: string;
  evidence: string[];
}

export interface DatePlan {
  id: string;
  matchId: string;
  title: string;
  description: string;
  category: "food" | "activity" | "culture" | "outdoor" | "relaxed" | "adventure";
  estimatedCost: "free" | "low" | "medium" | "high";
  durationMinutes: number;
  locationType: "specific" | "area" | "flexible";
  suggestedLocation?: string;
  tips: string[];
  conversationStarters: string[];
  createdAt: string;
}

export interface DatingStrategy {
  uid: string;
  goals: string[];
  currentApproach: string;
  recommendedApproach: string;
  focusAreas: StrategyFocusArea[];
  weeklyActions: WeeklyAction[];
  metricsToTrack: string[];
  updatedAt: string;
}

export interface StrategyFocusArea {
  area: "profile" | "swiping" | "messaging" | "dates" | "boundaries" | "communication";
  priority: number;
  currentState: string;
  targetState: string;
  actions: string[];
}

export interface WeeklyAction {
  week: number;
  focus: string;
  actions: string[];
  successMetrics: string[];
}

export interface CoachMessage {
  role: "user" | "coach";
  content: string;
  type?: string;
}

export interface CoachSession {
  sessionId: string;
  history: CoachMessage[];
}

export interface QuickInsight {
  type: "profile" | "matches" | "messages" | "conversation";
  priority: "high" | "medium" | "low";
  title: string;
  message: string;
  action: string;
  actionUrl: string;
}

export interface QuickInsightsResponse {
  insights: QuickInsight[];
  profileScore: number;
  matchCount: number;
  unreadCount: number;
}

// Profile Optimization
export async function getProfileOptimization(): Promise<ProfileOptimization> {
  const response = await apiFetch(getApiUrl("/api/coach/profile-optimization"));
  if (!response.ok) throw new Error("Failed to fetch profile optimization");
  const data = await response.json();
  return data.optimization;
}

// Conversation Analysis
export async function getConversationAnalysis(matchId: string): Promise<ConversationAnalysis> {
  const response = await apiFetch(getApiUrl(`/api/coach/conversation-analysis/${matchId}`));
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to fetch conversation analysis");
  }
  const data = await response.json();
  return data.analysis;
}

// Date Plans
export async function getDatePlans(matchId: string, limit: number = 5): Promise<DatePlan[]> {
  const response = await apiFetch(getApiUrl(`/api/coach/date-plans/${matchId}?limit=${limit}`));
  if (!response.ok) throw new Error("Failed to fetch date plans");
  const data = await response.json();
  return data.plans;
}

// Dating Strategy
export async function getDatingStrategy(): Promise<DatingStrategy> {
  const response = await apiFetch(getApiUrl("/api/coach/strategy"));
  if (!response.ok) throw new Error("Failed to fetch dating strategy");
  const data = await response.json();
  return data.strategy;
}

// Coach Chat
export async function createCoachSession(): Promise<string> {
  const response = await apiFetch(getApiUrl("/api/coach/session"), { method: "POST" });
  if (!response.ok) throw new Error("Failed to create coach session");
  const data = await response.json();
  return data.sessionId;
}

export async function sendCoachMessage(sessionId: string, message: CoachMessage): Promise<string> {
  const response = await apiFetch(getApiUrl(`/api/coach/session/${sessionId}/message`), {
    method: "POST",
    body: JSON.stringify(message),
  });
  if (!response.ok) throw new Error("Failed to send message");
  const data = await response.json();
  return data.response;
}

export async function getCoachHistory(sessionId: string, limit: number = 20): Promise<CoachMessage[]> {
  const response = await apiFetch(getApiUrl(`/api/coach/session/${sessionId}/history?limit=${limit}`));
  if (!response.ok) throw new Error("Failed to fetch coach history");
  const data = await response.json();
  return data.history;
}

// Quick Insights
export async function getQuickInsights(): Promise<QuickInsightsResponse> {
  const response = await apiFetch(getApiUrl("/api/coach/quick-insights"));
  if (!response.ok) throw new Error("Failed to fetch quick insights");
  return response.json();
}