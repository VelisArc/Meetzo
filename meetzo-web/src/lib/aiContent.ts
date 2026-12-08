/**
 * Meetzo Web - AI Content Generation & Moderation Client
 * 
 * TypeScript client for AI-powered content creation, profile optimization,
 * conversation assistance, and automated moderation
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ContentType = "profile_bio" | "profile_prompt" | "icebreaker" | "message" | "date_idea" | "gift_message" | "event_description" | "community_post" | "review" | "report" | "appeal";
export type ModerationAction = "allow" | "flag" | "shadow_ban" | "remove" | "quarantine" | "require_edit" | "warn_user" | "suspend_user" | "ban_user";
export type ModerationCategory = "spam" | "harassment" | "hate_speech" | "sexual_content" | "violence" | "illegal_activity" | "pii" | "scam" | "misinformation" | "self_harm" | "child_safety" | "copyright" | "impersonation";
export type AIModel = "gpt-4" | "gpt-3.5-turbo" | "claude-3" | "llama-3" | "custom";
export type GenerationTone = "friendly" | "flirty" | "professional" | "casual" | "romantic" | "humorous" | "thoughtful" | "direct" | "playful" | "sincere";
export type SafetyLevel = "strict" | "moderate" | "permissive";

export interface GeneratedContent {
  id: string;
  userId: string;
  type: ContentType;
  prompt: string;
  content: string;
  model: AIModel;
  tone?: GenerationTone;
  parameters: GenerationParameters;
  metadata: GenerationMetadata;
  status: "generated" | "accepted" | "rejected" | "edited" | "flagged";
  createdAt: string;
}

export interface GenerationParameters {
  maxLength: number;
  temperature: number;
  topP: number;
  frequencyPenalty: number;
  presencePenalty: number;
  stopSequences: string[];
  tone?: GenerationTone;
  language: string;
  includeEmojis: boolean;
  includeHashtags: boolean;
}

export interface GenerationMetadata {
  tokensUsed: number;
  generationTime: number;
  modelVersion: string;
  seed?: number;
  retryCount: number;
  safetyScores: SafetyScores;
}

export interface SafetyScores {
  overall: number;
  sexual: number;
  violence: number;
  hate: number;
  harassment: number;
  selfHarm: number;
  pii: number;
}

export interface ContentModerationResult {
  contentId: string;
  action: ModerationAction;
  categories: ModerationCategory[];
  confidence: number;
  reasoning: string;
  flaggedSegments: FlaggedSegment[];
  safetyScores: SafetyScores;
  requiresHumanReview: boolean;
  autoActionTaken: boolean;
  processedAt: string;
}

export interface FlaggedSegment {
  start: number;
  end: number;
  text: string;
  category: ModerationCategory;
  confidence: number;
  severity: "low" | "medium" | "high" | "critical";
}

export interface ProfileOptimization {
  userId: string;
  originalBio: string;
  optimizedBio: string;
  suggestions: ProfileSuggestion[];
  score: number;
  improvements: string[];
  generatedAt: string;
}

export interface ProfileSuggestion {
  field: string;
  currentValue: string;
  suggestedValue: string;
  reason: string;
  impact: "high" | "medium" | "low";
  confidence: number;
}

export interface ConversationAssistant {
  userId: string;
  matchId: string;
  context: ConversationContext;
  suggestions: ConversationSuggestion[];
  analysis: ConversationAnalysis;
  generatedAt: string;
}

export interface ConversationContext {
  userProfile: UserProfileSummary;
  matchProfile: UserProfileSummary;
  messageHistory: MessageSummary[];
  userIntent: "casual" | "dating" | "friendship" | "networking" | "unclear";
  stage: "opening" | "building_rapport" | "deepening" | "meeting" | "relationship";
}

export interface UserProfileSummary {
  uid: string;
  name: string;
  age: number;
  bio: string;
  interests: string[];
  lookingFor: string;
  prompts: PromptSummary[];
}

export interface PromptSummary {
  question: string;
  answer: string;
}

export interface MessageSummary {
  senderId: string;
  content: string;
  timestamp: string;
  type: "text" | "image" | "voice" | "video";
}

export interface ConversationSuggestion {
  id: string;
  type: "opener" | "follow_up" | "question" | "compliment" | "shared_interest" | "date_proposal" | "transition";
  text: string;
  reasoning: string;
  confidence: number;
  tone: GenerationTone;
}

export interface ConversationAnalysis {
  sentiment: "positive" | "neutral" | "negative";
  engagementLevel: "low" | "medium" | "high";
  topics: string[];
  userDominance: number;
  responseTime: number;
  messageLength: number;
  rapportScore: number;
  redFlags: string[];
  greenFlags: string[];
}

export interface Icebreaker {
  id: string;
  question: string;
  category: string;
  tone: GenerationTone;
  targetAudience: string[];
  effectiveness: number;
  usageCount: number;
  createdBy: "ai" | "human";
  createdAt: string;
}

export interface DateIdea {
  id: string;
  title: string;
  description: string;
  category: string;
  locationType: "indoor" | "outdoor" | "virtual" | "hybrid";
  budget: "free" | "low" | "medium" | "high" | "luxury";
  duration: number;
  seasonality: string[];
  tags: string[];
  aiGenerated: boolean;
  createdAt: string;
}

export interface ModerationQueue {
  id: string;
  contentId: string;
  contentType: ContentType;
  content: string;
  userId: string;
  reporterId?: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "pending" | "in_review" | "resolved" | "escalated";
  assignedTo?: string;
  aiResult?: ContentModerationResult;
  humanDecision?: ModerationDecision;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationDecision {
  action: ModerationAction;
  categories: ModerationCategory[];
  reasoning: string;
  decidedBy: string;
  decidedAt: string;
  notes?: string;
}

export interface ContentPolicy {
  id: string;
  name: string;
  description: string;
  category: ModerationCategory;
  severity: "low" | "medium" | "high" | "critical";
  patterns: string[];
  keywords: string[];
  action: ModerationAction;
  threshold: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AIModelConfig {
  id: string;
  name: string;
  provider: "openai" | "anthropic" | "google" | "meta" | "custom";
  modelId: string;
  apiKey: string;
  endpoint?: string;
  parameters: ModelParameters;
  capabilities: ModelCapability[];
  costPerToken: { input: number; output: number };
  rateLimit: { rpm: number; tpm: number };
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ModelParameters {
  maxTokens: number;
  temperature: number;
  topP: number;
  frequencyPenalty: number;
  presencePenalty: number;
  stopSequences: string[];
}

export interface ModelCapability {
  type: "generation" | "moderation" | "embedding" | "classification" | "summarization" | "translation";
  languages: string[];
  maxContextLength: number;
  quality: "low" | "medium" | "high" | "premium";
}

// ============================================================================
// CONTENT GENERATION
// ============================================================================

/**
 * Generate content using AI
 */
export async function generateContent(data: {
  type: ContentType;
  prompt: string;
  tone?: GenerationTone;
  parameters?: Partial<GenerationParameters>;
  context?: Record<string, unknown>;
}): Promise<GeneratedContent> {
  const url = getApiUrl("/api/ai/generate");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to generate content: ${response.status}`);
  const data_ = await response.json();
  return data_.content;
}

/**
 * Get generation history
 */
export async function getGenerationHistory(limit: number = 20): Promise<GeneratedContent[]> {
  const url = getApiUrl(`/api/ai/generate/history?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.history || [];
}

/**
 * Accept generated content
 */
export async function acceptGeneratedContent(_contentId: string): Promise<void> {
  // This would update the status on the server
}

/**
 * Reject generated content
 */
export async function rejectGeneratedContent(_contentId: string): Promise<void> {
  // This would update the status on the server
}

/**
 * Edit generated content
 */
export async function editGeneratedContent(_contentId: string, _editedContent: string): Promise<void> {
  // This would update the content on the server
}

// ============================================================================
// CONTENT MODERATION
// ============================================================================

/**
 * Moderate content
 */
export async function moderateContent(data: {
  contentId: string;
  content: string;
  contentType: ContentType;
  options?: { safetyLevel?: SafetyLevel; checkPII?: boolean };
}): Promise<ContentModerationResult> {
  const url = getApiUrl("/api/ai/moderate");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to moderate content: ${response.status}`);
  return response.json();
}

/**
 * Check content safety
 */
export async function checkContentSafety(_content: string): Promise<SafetyScores> {
  // This would call the moderation endpoint with check only
  return {
    overall: 95,
    sexual: 95,
    violence: 95,
    hate: 95,
    harassment: 95,
    selfHarm: 95,
    pii: 95
  };
}

/**
 * Get safety score color
 */
export function getSafetyScoreColor(score: number): string {
  if (score >= 90) return "text-green-600";
  if (score >= 70) return "text-yellow-600";
  if (score >= 50) return "text-orange-600";
  return "text-red-600";
}

/**
 * Get moderation action color
 */
export function getModerationActionColor(action: ModerationAction): string {
  const colors: Record<ModerationAction, string> = {
    allow: "text-green-600",
    flag: "text-yellow-600",
    shadow_ban: "text-orange-600",
    remove: "text-red-600",
    quarantine: "text-red-600",
    require_edit: "text-blue-600",
    warn_user: "text-yellow-600",
    suspend_user: "text-red-600",
    ban_user: "text-red-600"
  };
  return colors[action] || "text-gray-600";
}

// ============================================================================
// PROFILE OPTIMIZATION
// ============================================================================

/**
 * Optimize profile
 */
export async function optimizeProfile(): Promise<ProfileOptimization> {
  const url = getApiUrl("/api/ai/profile/optimize");
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to optimize profile: ${response.status}`);
  return response.json();
}

/**
 * Get profile optimization suggestions
 */
export async function getProfileSuggestions(): Promise<ProfileSuggestion[]> {
  const optimization = await optimizeProfile();
  return optimization.suggestions;
}

/**
 * Get optimized bio
 */
export async function getOptimizedBio(): Promise<string> {
  const optimization = await optimizeProfile();
  return optimization.optimizedBio;
}

/**
 * Get profile score
 */
export async function getProfileScore(): Promise<number> {
  const optimization = await optimizeProfile();
  return optimization.score;
}

/**
 * Format profile score for display
 */
export function formatProfileScore(score: number): { label: string; color: string } {
  if (score >= 90) return { label: "Excellent", color: "text-green-600" };
  if (score >= 75) return { label: "Great", color: "text-green-600" };
  if (score >= 60) return { label: "Good", color: "text-blue-600" };
  if (score >= 40) return { label: "Needs Improvement", color: "text-yellow-600" };
  return { label: "Poor", color: "text-red-600" };
}

/**
 * Get suggestion impact color
 */
export function getSuggestionImpactColor(impact: ProfileSuggestion["impact"]): string {
  switch (impact) {
    case "high": return "text-red-600";
    case "medium": return "text-yellow-600";
    case "low": return "text-blue-600";
  }
}

/**
 * Format suggestion for display
 */
export function formatSuggestion(suggestion: ProfileSuggestion): string {
  return `${suggestion.field}: ${suggestion.reason} (${suggestion.impact} impact)`;
}

// ============================================================================
// CONVERSATION ASSISTANT
// ============================================================================

/**
 * Get conversation suggestions
 */
export async function getConversationSuggestions(matchId: string): Promise<ConversationAssistant> {
  const url = getApiUrl(`/api/ai/conversation/${matchId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get suggestions: ${response.status}`);
  return response.json();
}

/**
 * Get conversation suggestions by type
 */
export async function getSuggestionsByType(matchId: string, type: ConversationSuggestion["type"]): Promise<ConversationSuggestion[]> {
  const assistant = await getConversationSuggestions(matchId);
  return assistant.suggestions.filter(s => s.type === type);
}

/**
 * Get opening suggestions
 */
export async function getOpeners(matchId: string): Promise<ConversationSuggestion[]> {
  return getSuggestionsByType(matchId, "opener");
}

/**
 * Get follow-up suggestions
 */
export async function getFollowUps(matchId: string): Promise<ConversationSuggestion[]> {
  return getSuggestionsByType(matchId, "follow_up");
}

/**
 * Get question suggestions
 */
export async function getQuestions(matchId: string): Promise<ConversationSuggestion[]> {
  return getSuggestionsByType(matchId, "question");
}

/**
 * Get date proposals
 */
export async function getDateProposals(matchId: string): Promise<ConversationSuggestion[]> {
  return getSuggestionsByType(matchId, "date_proposal");
}

/**
 * Get conversation analysis
 */
export async function getConversationAnalysis(matchId: string): Promise<ConversationAnalysis> {
  const assistant = await getConversationSuggestions(matchId);
  return assistant.analysis;
}

/**
 * Get rapport score
 */
export async function getRapportScore(matchId: string): Promise<number> {
  const analysis = await getConversationAnalysis(matchId);
  return analysis.rapportScore;
}

/**
 * Get conversation stage
 */
export async function getConversationStage(matchId: string): Promise<ConversationContext["stage"]> {
  const assistant = await getConversationSuggestions(matchId);
  return assistant.context.stage;
}

/**
 * Format sentiment for display
 */
export function formatSentiment(sentiment: ConversationAnalysis["sentiment"]): { label: string; color: string; icon: string } {
  const styles: Record<ConversationAnalysis["sentiment"], { label: string; color: string; icon: string }> = {
    positive: { label: "Positive", color: "text-green-600", icon: "😊" },
    neutral: { label: "Neutral", color: "text-gray-600", icon: "😐" },
    negative: { label: "Negative", color: "text-red-600", icon: "😟" }
  };
  return styles[sentiment] || styles.neutral;
}

/**
 * Format engagement level for display
 */
export function formatEngagementLevel(level: ConversationAnalysis["engagementLevel"]): { label: string; color: string } {
  const styles: Record<ConversationAnalysis["engagementLevel"], { label: string; color: string }> = {
    low: { label: "Low", color: "text-red-600" },
    medium: { label: "Medium", color: "text-yellow-600" },
    high: { label: "High", color: "text-green-600" }
  };
  return styles[level] || styles.low;
}

/**
 * Format suggestion type for display
 */
export function formatSuggestionType(type: ConversationSuggestion["type"]): { label: string; icon: string } {
  const styles: Record<ConversationSuggestion["type"], { label: string; icon: string }> = {
    opener: { label: "Opener", icon: "💬" },
    follow_up: { label: "Follow-up", icon: "🔄" },
    question: { label: "Question", icon: "❓" },
    compliment: { label: "Compliment", icon: "💝" },
    shared_interest: { label: "Shared Interest", icon: "🤝" },
    date_proposal: { label: "Date Idea", icon: "💑" },
    transition: { label: "Transition", icon: "➡️" }
  };
  return styles[type] || { label: type, icon: "💬" };
}

/**
 * Get suggestion confidence color
 */
export function getConfidenceColor(confidence: number): string {
  if (confidence >= 80) return "text-green-600";
  if (confidence >= 60) return "text-yellow-600";
  return "text-red-600";
}

// ============================================================================
// ICEBREAKERS
// ============================================================================

/**
 * Generate icebreakers
 */
export async function generateIcebreakers(count: number = 10, category?: string, tone?: GenerationTone): Promise<Icebreaker[]> {
  const url = getApiUrl("/api/ai/icebreakers");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ count, category, tone })
  });
  
  if (!response.ok) throw new Error(`Failed to generate icebreakers: ${response.status}`);
  const data = await response.json();
  return data.icebreakers;
}

/**
 * Get random icebreaker
 */
export async function getRandomIcebreaker(category?: string, tone?: GenerationTone): Promise<Icebreaker> {
  const icebreakers = await generateIcebreakers(1, category, tone);
  return icebreakers[0];
}

/**
 * Get icebreaker categories
 */
export function getIcebreakerCategories(): { value: string; label: string }[] {
  return [
    { value: "general", label: "General" },
    { value: "travel", label: "Travel" },
    { value: "food", label: "Food & Drink" },
    { value: "deep", label: "Deep & Meaningful" },
    { value: "fun", label: "Fun & Lighthearted" }
  ];
}

/**
 * Format icebreaker for display
 */
export function formatIcebreaker(icebreaker: Icebreaker): string {
  return icebreaker.question;
}

/**
 * Get icebreaker tone badge
 */
export function getIcebreakerToneBadge(tone: GenerationTone): { label: string; color: string } {
  const badges: Record<GenerationTone, { label: string; color: string }> = {
    friendly: { label: "Friendly", color: "text-blue-600 bg-blue-50" },
    flirty: { label: "Flirty", color: "text-pink-600 bg-pink-50" },
    professional: { label: "Professional", color: "text-gray-600 bg-gray-50" },
    casual: { label: "Casual", color: "text-green-600 bg-green-50" },
    romantic: { label: "Romantic", color: "text-pink-600 bg-pink-50" },
    humorous: { label: "Humorous", color: "text-yellow-600 bg-yellow-50" },
    thoughtful: { label: "Thoughtful", color: "text-purple-600 bg-purple-50" },
    direct: { label: "Direct", color: "text-red-600 bg-red-50" },
    playful: { label: "Playful", color: "text-orange-600 bg-orange-50" },
    sincere: { label: "Sincere", color: "text-blue-600 bg-blue-50" }
  };
  return badges[tone] || badges.friendly;
}

// ============================================================================
// DATE IDEAS
// ============================================================================

/**
 * Generate date ideas
 */
export async function generateDateIdeas(count: number = 5, filters?: { locationType?: DateIdea["locationType"]; budget?: DateIdea["budget"]; category?: string }): Promise<DateIdea[]> {
  const url = getApiUrl("/api/ai/date-ideas");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ count, filters })
  });
  
  if (!response.ok) throw new Error(`Failed to generate date ideas: ${response.status}`);
  const data = await response.json();
  return data.ideas;
}

/**
 * Get random date idea
 */
export async function getRandomDateIdea(filters?: { locationType?: DateIdea["locationType"]; budget?: DateIdea["budget"]; category?: string }): Promise<DateIdea> {
  const ideas = await generateDateIdeas(1, filters);
  return ideas[0];
}

/**
 * Format date idea for display
 */
export function formatDateIdea(idea: DateIdea): string {
  return `${idea.title}: ${idea.description}`;
}

/**
 * Format date idea budget for display
 */
export function formatBudget(budget: DateIdea["budget"]): { label: string; color: string; icon: string } {
  const styles: Record<DateIdea["budget"], { label: string; color: string; icon: string }> = {
    free: { label: "Free", color: "text-green-600", icon: "🆓" },
    low: { label: "Low ($10-30)", color: "text-green-600", icon: "💚" },
    medium: { label: "Medium ($30-80)", color: "text-yellow-600", icon: "💛" },
    high: { label: "High ($80-150)", color: "text-orange-600", icon: "🧡" },
    luxury: { label: "Luxury ($150+)", color: "text-purple-600", icon: "💜" }
  };
  return styles[budget] || styles.medium;
}

/**
 * Format date idea location type for display
 */
export function formatLocationType(type: DateIdea["locationType"]): { label: string; icon: string } {
  const styles: Record<DateIdea["locationType"], { label: string; icon: string }> = {
    indoor: { label: "Indoor", icon: "🏠" },
    outdoor: { label: "Outdoor", icon: "🌳" },
    virtual: { label: "Virtual", icon: "💻" },
    hybrid: { label: "Hybrid", icon: "🔄" }
  };
  return styles[type] || styles.indoor;
}

/**
 * Format duration for display
 */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  
  if (hours > 0) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  }
  return `${mins}m`;
}

/**
 * Check if date idea matches season
 */
export function isSeasonal(idea: DateIdea, season: string): boolean {
  return idea.seasonality.includes("all") || idea.seasonality.includes(season);
}

// ============================================================================
// MODERATION QUEUE (ADMIN)
// ============================================================================

/**
 * Get moderation queue
 */
export async function getModerationQueue(filters: { status?: string; priority?: string; limit?: number } = {}): Promise<ModerationQueue[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.priority) params.set("priority", filters.priority);
  if (filters.limit) params.set("limit", filters.limit.toString());
  
  const url = getApiUrl(`/api/admin/moderation/queue?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.queue || [];
}

/**
 * Resolve moderation item
 */
export async function resolveModerationItem(queueId: string, decision: ModerationDecision): Promise<ModerationQueue> {
  const url = getApiUrl(`/api/admin/moderation/queue/${queueId}/resolve`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ decision })
  });
  
  if (!response.ok) throw new Error(`Failed to resolve: ${response.status}`);
  const data = await response.json();
  return data.item;
}

/**
 * Get moderation action badge
 */
export function getModerationActionBadge(action: ModerationAction): { label: string; color: string } {
  const badges: Record<ModerationAction, { label: string; color: string }> = {
    allow: { label: "Allow", color: "text-green-600 bg-green-50" },
    flag: { label: "Flag", color: "text-yellow-600 bg-yellow-50" },
    shadow_ban: { label: "Shadow Ban", color: "text-orange-600 bg-orange-50" },
    remove: { label: "Remove", color: "text-red-600 bg-red-50" },
    quarantine: { label: "Quarantine", color: "text-red-600 bg-red-50" },
    require_edit: { label: "Require Edit", color: "text-blue-600 bg-blue-50" },
    warn_user: { label: "Warn User", color: "text-yellow-600 bg-yellow-50" },
    suspend_user: { label: "Suspend", color: "text-red-600 bg-red-50" },
    ban_user: { label: "Ban", color: "text-red-600 bg-red-50" }
  };
  return badges[action] || badges.allow;
}

/**
 * Get moderation category badge
 */
export function getModerationCategoryBadge(category: ModerationCategory): { label: string; color: string } {
  const badges: Record<ModerationCategory, { label: string; color: string }> = {
    spam: { label: "Spam", color: "text-gray-600 bg-gray-50" },
    harassment: { label: "Harassment", color: "text-red-600 bg-red-50" },
    hate_speech: { label: "Hate Speech", color: "text-red-600 bg-red-50" },
    sexual_content: { label: "Sexual Content", color: "text-pink-600 bg-pink-50" },
    violence: { label: "Violence", color: "text-red-600 bg-red-50" },
    illegal_activity: { label: "Illegal Activity", color: "text-red-600 bg-red-50" },
    pii: { label: "PII", color: "text-blue-600 bg-blue-50" },
    scam: { label: "Scam", color: "text-orange-600 bg-orange-50" },
    misinformation: { label: "Misinformation", color: "text-yellow-600 bg-yellow-50" },
    self_harm: { label: "Self Harm", color: "text-red-600 bg-red-50" },
    child_safety: { label: "Child Safety", color: "text-red-600 bg-red-50" },
    copyright: { label: "Copyright", color: "text-gray-600 bg-gray-50" },
    impersonation: { label: "Impersonation", color: "text-orange-600 bg-orange-50" }
  };
  return badges[category] || badges.spam;
}

/**
 * Format moderation priority for display
 */
export function formatPriority(priority: ModerationQueue["priority"]): { label: string; color: string; icon: string } {
  const styles: Record<ModerationQueue["priority"], { label: string; color: string; icon: string }> = {
    low: { label: "Low", color: "text-blue-600", icon: "🔵" },
    normal: { label: "Normal", color: "text-yellow-600", icon: "🟡" },
    high: { label: "High", color: "text-orange-600", icon: "🟠" },
    urgent: { label: "Urgent", color: "text-red-600", icon: "🔴" }
  };
  return styles[priority] || styles.normal;
}

/**
 * Format moderation status for display
 */
export function formatModerationStatus(status: ModerationQueue["status"]): { label: string; color: string } {
  const styles: Record<ModerationQueue["status"], { label: string; color: string }> = {
    pending: { label: "Pending", color: "text-yellow-600" },
    in_review: { label: "In Review", color: "text-blue-600" },
    resolved: { label: "Resolved", color: "text-green-600" },
    escalated: { label: "Escalated", color: "text-red-600" }
  };
  return styles[status] || styles.pending;
}

// ============================================================================
// MODEL MANAGEMENT (ADMIN)
// ============================================================================

/**
 * Create AI model config
 */
export async function createAIModel(data: {
  name: string;
  provider: "openai" | "anthropic" | "google" | "meta" | "custom";
  modelId: string;
  apiKey: string;
  endpoint?: string;
  parameters: ModelParameters;
  capabilities: ModelCapability[];
  costPerToken: { input: number; output: number };
  rateLimit: { rpm: number; tpm: number };
}): Promise<{ id: string }> {
  const url = getApiUrl("/api/admin/ai/models");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create model: ${response.status}`);
  return response.json();
}

/**
 * Get AI models
 */
export async function getAIModels(): Promise<AIModelConfig[]> {
  const url = getApiUrl("/api/admin/ai/models");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.models || [];
}

/**
 * Format model quality badge
 */
export function getModelQualityBadge(quality: ModelCapability["quality"]): { label: string; color: string } {
  const badges: Record<ModelCapability["quality"], { label: string; color: string }> = {
    low: { label: "Low", color: "text-gray-600 bg-gray-50" },
    medium: { label: "Medium", color: "text-yellow-600 bg-yellow-50" },
    high: { label: "High", color: "text-green-600 bg-green-50" },
    premium: { label: "Premium", color: "text-purple-600 bg-purple-50" }
  };
  return badges[quality] || badges.medium;
}

/**
 * Format model capability for display
 */
export function formatCapability(capability: ModelCapability): string {
  return `${capability.type} (${capability.quality}) - ${capability.languages.join(", ")} - ${capability.maxContextLength} tokens`;
}

export type {
};