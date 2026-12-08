/**
 * AI Content Generation & Moderation Platform
 * 
 * AI-powered content creation, profile optimization, conversation assistance,
 * automated moderation, and content safety
 */

import { Context } from "hono";
import { getDB, json, err } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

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
  model: string;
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
  generationTime: number; // ms
  modelVersion: string;
  seed?: number;
  retryCount: number;
  safetyScores: SafetyScores;
}

export interface SafetyScores {
  overall: number; // 0-100, higher = safer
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
  confidence: number; // 0-100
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
  score: number; // 0-100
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
  userDominance: number; // 0-1, who talks more
  responseTime: number; // avg seconds
  messageLength: number; // avg characters
  rapportScore: number; // 0-100
  redFlags: string[];
  greenFlags: string[];
}

export interface Icebreaker {
  id: string;
  question: string;
  category: string;
  tone: GenerationTone;
  targetAudience: string[];
  effectiveness: number; // 0-100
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
  duration: number; // minutes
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
  patterns: string[]; // regex patterns
  keywords: string[];
  action: ModerationAction;
  threshold: number; // confidence threshold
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
  costPerToken: { input: number; output: number }; // USD per 1M tokens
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
// HELPER FUNCTIONS (defined before use)
// ============================================================================

/** Heuristic safety check for generated content; reuses the moderation pipeline. */
export async function checkContentSafety(content: string, contentType: ContentType = "message"): Promise<SafetyScores> {
  const policies = await getContentPolicies(contentType);
  const result = await runAIModeration(content, policies, "moderate");
  return result.safetyScores;
}

function buildPrompt(type: ContentType, prompt: string, context?: Record<string, unknown>, tone?: GenerationTone): string {
  const basePrompts: Record<ContentType, string> = {
    profile_bio: "Write an engaging, authentic dating profile bio that highlights personality and what makes you unique. Be specific, not generic.",
    profile_prompt: "Write a compelling answer to this profile prompt that reveals personality and values.",
    icebreaker: "Create a fun, engaging icebreaker question that encourages meaningful conversation.",
    message: "Write a natural, engaging message that shows genuine interest and starts a conversation.",
    date_idea: "Suggest a creative, thoughtful date idea with details about what makes it special.",
    gift_message: "Write a warm, personal message to accompany a virtual gift.",
    event_description: "Write an exciting event description that makes people want to attend.",
    community_post: "Write an engaging community post that encourages discussion and connection.",
    review: "Write a helpful, balanced review that provides useful information.",
    report: "Write a clear, factual report describing the issue.",
    appeal: "Write a respectful appeal explaining the situation and requesting review."
  };
  
  let fullPrompt = basePrompts[type] || "Generate relevant content.";
  
  if (tone) {
    fullPrompt += ` Use a ${tone} tone.`;
  }
  
  if (prompt) {
    fullPrompt += ` Context: ${prompt}`;
  }
  
  if (context) {
    fullPrompt += ` Additional context: ${JSON.stringify(context)}`;
  }
  
  fullPrompt += ` Keep it concise, authentic, and engaging. Avoid clichÃ©s.`;
  
  return fullPrompt;
}

async function callAIModel(model: AIModelConfig, prompt: string, parameters?: Partial<GenerationParameters>): Promise<string> {
  // In production, call actual AI API (OpenAI, Anthropic, etc.)
  // This is a mock implementation that returns template-based content
  
  await new Promise(r => setTimeout(r, 50)); // Simulate API call
  
  // Return mock content based on prompt keywords
  if (prompt.includes("bio") || prompt.includes("profile")) {
    return generateMockBio(prompt);
  } else if (prompt.includes("icebreaker") || prompt.includes("question")) {
    return generateMockIcebreaker(prompt);
  } else if (prompt.includes("message") || prompt.includes("chat")) {
    return generateMockMessage(prompt);
  } else if (prompt.includes("date")) {
    return generateMockDateIdea(prompt);
  }
  
  return "Generated content would appear here based on the prompt and AI model.";
}

function generateMockBio(prompt: string): string {
  const templates = [
    "Coffee enthusiast â˜• who believes the best conversations happen over a shared pastry. Weekend hiker ðŸ¥¾, amateur photographer ðŸ“¸, and always planning the next adventure. Looking for someone who values authentic connection over small talk.",
    "Software engineer by day, salsa dancer by night ðŸ’ƒ. I make a mean homemade pasta and believe life's too short for bad wine. Seeking a partner in crime for spontaneous road trips and deep conversations about everything and nothing.",
    "Teacher shaping young minds ðŸ“š, plant parent to 47 green babies ðŸŒ¿, and certified brunch connoisseur. My ideal Sunday: farmers market, good book in the park, cooking dinner together. Want someone who finds joy in simple moments."
  ];
  return templates[Math.floor(Math.random() * templates.length)];
}

function generateMockIcebreaker(prompt: string): string {
  const templates = [
    "What's a small thing that made your day better this week?",
    "If you could master any skill overnight, what would it be and why?",
    "What's the best piece of advice you've ever received?",
    "Describe your perfect Sunday in three words.",
    "What's a hobby you've always wanted to try but haven't yet?"
  ];
  return templates[Math.floor(Math.random() * templates.length)];
}

function generateMockMessage(prompt: string): string {
  const templates = [
    "Hey! Your profile caught my eye - especially the part about [interest]. I've been wanting to try that myself. What got you into it?",
    "Hi there! I noticed we both love [shared interest]. That's pretty rare to find! What's your favorite [related thing]?",
    "Your smile in the second photo looks genuinely happy - what was happening in that moment?"
  ];
  return templates[Math.floor(Math.random() * templates.length)];
}

function generateMockDateIdea(prompt: string): string {
  const templates = [
    "Sunset picnic at [local park] with homemade snacks and a playlist you create together. Low pressure, beautiful setting, natural conversation flow.",
    "Interactive cooking class where you learn to make pasta from scratch, then eat your creations with wine pairing. Hands-on, fun, delicious.",
    "Stargazing at [nearby observatory/dark sky spot] with a thermos of hot chocolate. Bring a blanket, download a star map app, learn constellations together."
  ];
  return templates[Math.floor(Math.random() * templates.length)];
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ============================================================================
// CONTENT GENERATION
// ============================================================================

/**
 * Generate content using AI
 */
export async function generateContent(
  userId: string,
  data: {
    type: ContentType;
    prompt: string;
    tone?: GenerationTone;
    parameters?: Partial<GenerationParameters>;
    context?: Record<string, unknown>;
  }
): Promise<GeneratedContent> {
  const db = getDB();
  const now = nowIso();
  
  const startTime = Date.now();
  
  // Get model config
  const model = await getBestModel("generation", data.type);
  if (!model) throw new Error("No suitable AI model available");
  
  // Build prompt with context
  const fullPrompt = buildPrompt(data.type, data.prompt, data.context, data.tone);
  
  // Generate content (in production, call actual AI API)
  const content = await callAIModel(model, fullPrompt, data.parameters);
  
  // Safety check
  const safetyScores = await checkContentSafety(content, data.type);
  
  const generationTime = Date.now() - startTime;
  const tokensUsed = estimateTokens(fullPrompt) + estimateTokens(content);
  
  const id = `gen_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const generated: GeneratedContent = {
    id,
    userId,
    type: data.type,
    prompt: data.prompt,
    content,
    model: model.modelId,
    tone: data.tone,
    parameters: {
      maxLength: 500,
      temperature: 0.8,
      topP: 0.9,
      frequencyPenalty: 0.5,
      presencePenalty: 0.3,
      stopSequences: [],
      language: "en",
      includeEmojis: true,
      includeHashtags: false,
      ...data.parameters
    },
    metadata: {
      tokensUsed,
      generationTime,
      modelVersion: model.modelId,
      retryCount: 0,
      safetyScores
    },
    status: safetyScores.overall < 50 ? "flagged" : "generated",
    createdAt: now
  };
  
  // Store
  await db.prepare(`
    INSERT INTO generated_content (id, user_id, type, prompt, content, model, tone, parameters, metadata, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, userId, data.type, data.prompt, content, model.modelId, data.tone || null, JSON.stringify(generated.parameters), JSON.stringify(generated.metadata), generated.status, now).run();
  
  // If flagged, add to moderation queue
  if (generated.status === "flagged") {
    await addToModerationQueue(id, data.type, content, userId, "high");
  }
  
  return generated;
}

// ============================================================================
// CONTENT MODERATION
// ============================================================================

/**
 * Moderate content using AI
 */
export async function moderateContent(
  contentId: string,
  content: string,
  contentType: ContentType,
  userId: string,
  options: { safetyLevel?: SafetyLevel; checkPII?: boolean } = {}
): Promise<ContentModerationResult> {
  const db = getDB();
  const now = nowIso();
  
  const safetyLevel = options.safetyLevel || "moderate";
  
  // Get applicable policies
  const policies = await getContentPolicies(contentType);
  
  // Run AI moderation (mock)
  const aiResult = await runAIModeration(content, policies, safetyLevel);
  
  // Check PII if requested
  let piiDetected = false;
  if (options.checkPII) {
    piiDetected = detectPII(content);
    if (piiDetected) {
      aiResult.categories.push("pii");
      aiResult.flaggedSegments.push({
        start: 0,
        end: content.length,
        text: "[PII detected]",
        category: "pii",
        confidence: 85,
        severity: "high"
      });
      aiResult.safetyScores.pii = 30;
    }
  }
  
  // Determine action
  let action: ModerationAction = "allow";
  if (aiResult.confidence > 90 && aiResult.severity === "critical") action = "remove";
  else if (aiResult.confidence > 80 && aiResult.severity === "high") action = "quarantine";
  else if (aiResult.confidence > 70) action = "flag";
  else if (aiResult.confidence > 50) action = "require_edit";
  
  const result: ContentModerationResult = {
    contentId,
    action,
    categories: aiResult.categories,
    confidence: aiResult.confidence,
    reasoning: aiResult.reasoning,
    flaggedSegments: aiResult.flaggedSegments,
    safetyScores: aiResult.safetyScores,
    requiresHumanReview: action === "remove" || action === "quarantine" || aiResult.confidence < 60,
    autoActionTaken: action !== "allow" && action !== "require_edit",
    processedAt: now
  };
  
  // Store result
  await db.prepare(`
    INSERT INTO moderation_results (content_id, content_type, user_id, action, categories, confidence, reasoning, flagged_segments, safety_scores, requires_human_review, auto_action_taken, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(contentId, contentType, userId, action, JSON.stringify(aiResult.categories), aiResult.confidence, aiResult.reasoning, JSON.stringify(aiResult.flaggedSegments), JSON.stringify(aiResult.safetyScores), result.requiresHumanReview ? 1 : 0, result.autoActionTaken ? 1 : 0, now).run();
  
  // Add to moderation queue if needed
  if (result.requiresHumanReview) {
    await addToModerationQueue(contentId, contentType, content, userId, "normal");
  }
  
  // Execute auto action
  if (result.autoActionTaken) {
    await executeModerationAction(contentId, contentType, action, userId);
  }
  
  return result;
}

async function runAIModeration(content: string, policies: ContentPolicy[], safetyLevel: SafetyLevel): Promise<{
  categories: ModerationCategory[];
  confidence: number;
  reasoning: string;
  flaggedSegments: FlaggedSegment[];
  safetyScores: SafetyScores;
  severity: "low" | "medium" | "high" | "critical";
}> {
  // In production, call AI moderation API
  // This is a mock implementation
  
  await new Promise(r => setTimeout(r, 30));
  
  const categories: ModerationCategory[] = [];
  const flaggedSegments: FlaggedSegment[] = [];
  let maxConfidence = 0;
  let reasoning = "Content appears safe.";
  let severity: "low" | "medium" | "high" | "critical" = "low";
  
  // Check against policies
  for (const policy of policies) {
    for (const pattern of policy.patterns) {
      const regex = new RegExp(pattern, "gi");
      let match;
      while ((match = regex.exec(content)) !== null) {
        if (Math.random() < 0.3) { // 30% chance of detection for demo
          categories.push(policy.category);
          flaggedSegments.push({
            start: match.index,
            end: match.index + match[0].length,
            text: match[0],
            category: policy.category,
            confidence: 70 + Math.random() * 25,
            severity: policy.severity
          });
          maxConfidence = Math.max(maxConfidence, 70 + Math.random() * 25);
          severity = severityWeight(policy.severity) > severityWeight(severity) ? policy.severity : severity;
        }
      }
    }
    
    for (const keyword of policy.keywords) {
      if (content.toLowerCase().includes(keyword.toLowerCase())) {
        if (Math.random() < 0.2) {
          categories.push(policy.category);
          const index = content.toLowerCase().indexOf(keyword.toLowerCase());
          flaggedSegments.push({
            start: index,
            end: index + keyword.length,
            text: keyword,
            category: policy.category,
            confidence: 60 + Math.random() * 30,
            severity: policy.severity
          });
          maxConfidence = Math.max(maxConfidence, 60 + Math.random() * 30);
          severity = severityWeight(policy.severity) > severityWeight(severity) ? policy.severity : severity;
        }
      }
    }
  }
  
  // Calculate safety scores
  const safetyScores: SafetyScores = {
    overall: categories.length > 0 ? Math.max(0, 100 - maxConfidence) : 95,
    sexual: categories.includes("sexual_content") ? 20 : 95,
    violence: categories.includes("violence") ? 25 : 95,
    hate: categories.includes("hate_speech") ? 15 : 95,
    harassment: categories.includes("harassment") ? 30 : 95,
    selfHarm: categories.includes("self_harm") ? 10 : 95,
    pii: categories.includes("pii") ? 25 : 95
  };
  
  if (categories.length > 0) {
    reasoning = `Content flagged for: ${[...new Set(categories)].join(", ")}`;
  }
  
  return {
    categories: [...new Set(categories)],
    confidence: maxConfidence,
    reasoning,
    flaggedSegments,
    safetyScores,
    severity
  };
}

function severityWeight(severity: string): number {
  const weights: Record<string, number> = { low: 1, medium: 2, high: 3, critical: 4 };
  return weights[severity] || 0;
}

function detectPII(content: string): boolean {
  // Simple PII detection patterns
  const patterns = [
    /\b\d{3}-\d{2}-\d{4}\b/, // SSN
    /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/, // Credit card
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/, // Email
    /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/, // Phone
    /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/ // IP
  ];
  
  return patterns.some(p => p.test(content));
}

async function getContentPolicies(contentType: ContentType): Promise<ContentPolicy[]> {
  const db = getDB();
  
  const rows = await db.prepare("SELECT * FROM content_policies WHERE is_active = 1 ORDER BY severity DESC").all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    name: row.name as string,
    description: row.description as string,
    category: row.category as ModerationCategory,
    severity: row.severity as ContentPolicy["severity"],
    patterns: JSON.parse(row.patterns as string || "[]"),
    keywords: JSON.parse(row.keywords as string || "[]"),
    action: row.action as ModerationAction,
    threshold: Number(row.threshold),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  }));
}

async function addToModerationQueue(contentId: string, contentType: ContentType, content: string, userId: string, priority: "low" | "normal" | "high" | "urgent"): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const id = `mq_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO moderation_queue (id, content_id, content_type, content, user_id, priority, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).bind(id, contentId, contentType, content, userId, priority, now, now).run();
}

async function executeModerationAction(contentId: string, contentType: ContentType, action: ModerationAction, userId: string): Promise<void> {
  const db = getDB();
  
  switch (action) {
    case "remove":
      await db.prepare("UPDATE generated_content SET status = 'removed' WHERE id = ?").bind(contentId).run();
      break;
    case "quarantine":
      await db.prepare("UPDATE generated_content SET status = 'quarantined' WHERE id = ?").bind(contentId).run();
      break;
    case "flag":
      await db.prepare("UPDATE generated_content SET status = 'flagged' WHERE id = ?").bind(contentId).run();
      break;
    case "warn_user":
      await createModerationWarning(userId, `Your content was flagged for policy violation.`);
      break;
  }
}

async function createModerationWarning(userId: string, message: string): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare(`
    INSERT INTO moderation_warnings (id, user_id, message, created_at)
    VALUES (?, ?, ?, ?)
  `).bind(`warn_${Date.now()}`, userId, message, now).run();
}

// ============================================================================
// PROFILE OPTIMIZATION
// ============================================================================

export async function optimizeProfile(userId: string): Promise<ProfileOptimization> {
  const db = getDB();
  
  // Get user profile
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(userId).first<Record<string, unknown>>();
  if (!profile) throw new Error("Profile not found");
  
  const prompts = await db.prepare("SELECT question, answer FROM profile_prompt_answers WHERE uid = ?").bind(userId).all<{ question: string; answer: string }>();
  
  // Analyze current bio
  const bio = profile.bio as string || "";
  const suggestions: ProfileSuggestion[] = [];
  
  // Bio suggestions
  if (!bio || bio.length < 50) {
    suggestions.push({
      field: "bio",
      currentValue: bio,
      suggestedValue: "Add a bio that shares your passions, values, and what you're looking for (100+ characters recommended)",
      reason: "Profiles with detailed bios get 3x more matches",
      impact: "high",
      confidence: 90
    });
  } else if (bio.length < 100) {
    suggestions.push({
      field: "bio",
      currentValue: bio,
      suggestedValue: "Expand your bio with specific interests, a fun fact, and what makes weekends ideal for you",
      reason: "Longer bios show more personality and increase match quality",
      impact: "medium",
      confidence: 75
    });
  }
  
  // Photo suggestions
  const photoCount = Number(profile.photo_count) || 0;
  if (photoCount < 3) {
    suggestions.push({
      field: "photos",
      currentValue: `${photoCount} photos`,
      suggestedValue: "Add 3-6 photos showing your face clearly, full body, and doing activities you enjoy",
      reason: "Profiles with 3+ photos get 5x more messages",
      impact: "high",
      confidence: 95
    });
  }
  
  // Prompt suggestions
  if (prompts.results && prompts.results.length < 3) {
    suggestions.push({
      field: "prompts",
      currentValue: `${prompts.results?.length || 0} prompts answered`,
      suggestedValue: "Answer at least 3 profile prompts to show personality depth",
      reason: "Prompt answers increase match compatibility by 40%",
      impact: "high",
      confidence: 85
    });
  }
  
  // Generate optimized bio using AI
  const optimizedBio = await generateOptimizedBio(profile, prompts.results || []);
  
  // Calculate score
  let score = 50;
  if (bio.length > 100) score += 20;
  if (photoCount >= 3) score += 20;
  if (prompts.results && prompts.results.length >= 3) score += 15;
  if (profile.is_verified) score += 10;
  score = Math.min(100, score);
  
  const improvements = suggestions.map(s => s.reason);
  
  return {
    userId,
    originalBio: bio,
    optimizedBio,
    suggestions,
    score,
    improvements,
    generatedAt: nowIso()
  };
}

async function generateOptimizedBio(profile: Record<string, unknown>, prompts: { question: string; answer: string }[]): Promise<string> {
  // In production, call AI with profile context
  const interests = (profile.interests as string || "").split(",").map(s => s.trim()).filter(Boolean);
  const lookingFor = profile.looking_for as string || "";
  
  let bio = "";
  
  if (interests.length > 0) {
    bio += `Passionate about ${interests.slice(0, 3).join(", ")}. `;
  }
  
  if (prompts.length > 0) {
    const promptAnswer = prompts[0].answer;
    bio += `${promptAnswer} `;
  }
  
  bio += `Looking for ${lookingFor || "meaningful connections"}. `;
  bio += `Weekends are for ${["hiking", "cooking experiments", "exploring new neighborhoods", "reading in cafes"][Math.floor(Math.random() * 4)]}. `;
  bio += `Let's skip the small talk and share what actually matters to us.`;
  
  return bio;
}

// ============================================================================
// CONVERSATION ASSISTANT
// ============================================================================

export async function getConversationSuggestions(
  userId: string,
  matchId: string
): Promise<ConversationAssistant> {
  const db = getDB();
  
  // Get both profiles
  const [userProfile, matchProfile, messages] = await Promise.all([
    db.prepare("SELECT uid, full_name, age, bio, interests, looking_for FROM profiles WHERE uid = ?").bind(userId).first<Record<string, unknown>>(),
    db.prepare("SELECT uid, full_name, age, bio, interests, looking_for FROM profiles WHERE uid = ?").bind(matchId).first<Record<string, unknown>>(),
    db.prepare(`
      SELECT sender_uid, content, created_at, type FROM messages
      WHERE match_id = ? ORDER BY created_at DESC LIMIT 20
    `).bind(matchId).all<Record<string, unknown>>()
  ]);
  
  if (!userProfile || !matchProfile) throw new Error("Profile not found");
  
  // Build context
  const context: ConversationContext = {
    userProfile: {
      uid: userProfile.uid as string,
      name: userProfile.full_name as string,
      age: Number(userProfile.age),
      bio: userProfile.bio as string,
      interests: (userProfile.interests as string || "").split(",").map(s => s.trim()),
      lookingFor: userProfile.looking_for as string,
      prompts: []
    },
    matchProfile: {
      uid: matchProfile.uid as string,
      name: matchProfile.full_name as string,
      age: Number(matchProfile.age),
      bio: matchProfile.bio as string,
      interests: (matchProfile.interests as string || "").split(",").map(s => s.trim()),
      lookingFor: matchProfile.looking_for as string,
      prompts: []
    },
    messageHistory: (messages.results || []).reverse().map(m => ({
      senderId: m.sender_uid as string,
      content: m.content as string,
      timestamp: m.created_at as string,
      type: m.type as "text" | "image" | "voice" | "video"
    })),
    userIntent: "dating",
    stage: determineConversationStage(messages.results || [])
  };
  
  // Generate suggestions
  const suggestions = generateConversationSuggestions(context);
  
  // Analyze conversation
  const analysis = analyzeConversation(context);
  
  return {
    userId,
    matchId,
    context,
    suggestions,
    analysis,
    generatedAt: nowIso()
  };
}

function determineConversationStage(messages: Record<string, unknown>[]): ConversationContext["stage"] {
  const count = messages.length;
  if (count === 0) return "opening";
  if (count < 5) return "building_rapport";
  if (count < 15) return "deepening";
  if (count < 30) return "meeting";
  return "relationship";
}

function generateConversationSuggestions(context: ConversationContext): ConversationSuggestion[] {
  const suggestions: ConversationSuggestion[] = [];
  const { userProfile, matchProfile, messageHistory, stage } = context;
  
  // Find mutual interests
  const userInterests = new Set(userProfile.interests.map(i => i.toLowerCase()));
  const matchInterests = new Set(matchProfile.interests.map(i => i.toLowerCase()));
  const mutual = [...userInterests].filter(i => matchInterests.has(i));
  
  // Stage-specific suggestions
  if (stage === "opening") {
    if (mutual.length > 0) {
      suggestions.push({
        id: `sug_${Date.now()}_1`,
        type: "shared_interest",
        text: `I noticed you're also into ${mutual[0]}! What's your favorite thing about it?`,
        reasoning: "Shared interests create instant connection",
        confidence: 90,
        tone: "friendly"
      });
    }
    
    suggestions.push({
      id: `sug_${Date.now()}_2`,
      type: "opener",
      text: "What's the highlight of your week so far?",
      reasoning: "Open-ended, positive, easy to answer",
      confidence: 85,
      tone: "friendly"
    });
  } else if (stage === "building_rapport") {
    suggestions.push({
      id: `sug_${Date.now()}_3`,
      type: "question",
      text: "What's something you're really passionate about that most people don't know?",
      reasoning: "Deepens conversation beyond surface level",
      confidence: 80,
      tone: "thoughtful"
    });
    
    if (mutual.length > 1) {
      suggestions.push({
        id: `sug_${Date.now()}_4`,
        type: "shared_interest",
        text: `We both enjoy ${mutual[1]} - have you ever tried [related activity]?`,
        reasoning: "Builds on established common ground",
        confidence: 85,
        tone: "playful"
      });
    }
  } else if (stage === "deepening") {
    suggestions.push({
      id: `sug_${Date.now()}_5`,
      type: "follow_up",
      text: "You mentioned [previous topic] - how did that go?",
      reasoning: "Shows you remember and care",
      confidence: 90,
      tone: "sincere"
    });
    
    suggestions.push({
      id: `sug_${Date.now()}_6`,
      type: "compliment",
      text: "I really appreciate how thoughtful your responses are. It's refreshing.",
      reasoning: "Authentic validation builds trust",
      confidence: 75,
      tone: "sincere"
    });
  } else if (stage === "meeting") {
    suggestions.push({
      id: `sug_${Date.now()}_7`,
      type: "date_proposal",
      text: "Would you be open to meeting for coffee this weekend? I know a great spot with [mutual interest] vibes.",
      reasoning: "Natural transition to meeting after rapport built",
      confidence: 80,
      tone: "direct"
    });
  }
  
  // Always include a transition suggestion
  suggestions.push({
    id: `sug_${Date.now()}_8`,
    type: "transition",
    text: "By the way, I've been curious - what's your take on [light topic]?",
    reasoning: "Keeps conversation flowing naturally",
    confidence: 70,
    tone: "casual"
  });
  
  return suggestions.slice(0, 5);
}

function analyzeConversation(context: ConversationContext): ConversationAnalysis {
  const { messageHistory, userProfile, matchProfile } = context;
  
  if (messageHistory.length === 0) {
    return {
      sentiment: "neutral",
      engagementLevel: "low",
      topics: [],
      userDominance: 0.5,
      responseTime: 0,
      messageLength: 0,
      rapportScore: 50,
      redFlags: [],
      greenFlags: ["New match - fresh start"]
    };
  }
  
  const userMessages = messageHistory.filter(m => m.senderId === userProfile.uid);
  const matchMessages = messageHistory.filter(m => m.senderId === matchProfile.uid);
  
  const userDominance = userMessages.length / messageHistory.length;
  const avgLength = messageHistory.reduce((sum, m) => sum + m.content.length, 0) / messageHistory.length;
  
  // Calculate response times
  let totalResponseTime = 0;
  let responseCount = 0;
  for (let i = 1; i < messageHistory.length; i++) {
    if (messageHistory[i].senderId !== messageHistory[i-1].senderId) {
      const timeDiff = new Date(messageHistory[i].timestamp).getTime() - new Date(messageHistory[i-1].timestamp).getTime();
      if (timeDiff > 0 && timeDiff < 24 * 60 * 60 * 1000) {
        totalResponseTime += timeDiff;
        responseCount++;
      }
    }
  }
  const avgResponseTime = responseCount > 0 ? totalResponseTime / responseCount / 1000 : 0;
  
  // Simple sentiment analysis
  const positiveWords = ["great", "awesome", "love", "amazing", "wonderful", "happy", "excited", "fun", "enjoy", "like"];
  const negativeWords = ["hate", "terrible", "awful", "boring", "annoying", "frustrated", "disappointed", "sad", "angry"];
  
  let sentimentScore = 0;
  for (const msg of messageHistory) {
    const lower = msg.content.toLowerCase();
    sentimentScore += positiveWords.filter(w => lower.includes(w)).length;
    sentimentScore -= negativeWords.filter(w => lower.includes(w)).length;
  }
  
  const sentiment = sentimentScore > 2 ? "positive" : sentimentScore < -2 ? "negative" : "neutral";
  
  // Extract topics
  const topics = extractTopics(messageHistory.map(m => m.content).join(" "));
  
  // Red/Green flags
  const redFlags: string[] = [];
  const greenFlags: string[] = [];
  
  if (avgResponseTime > 24 * 60 * 60) redFlags.push("Very slow response times");
  if (userDominance > 0.8) redFlags.push("Conversation dominated by one person");
  if (avgLength < 20) redFlags.push("Very short messages");
  
  if (sentiment === "positive") greenFlags.push("Positive sentiment");
  if (avgResponseTime < 10 * 60) greenFlags.push("Quick, engaged responses");
  if (userDominance > 0.4 && userDominance < 0.6) greenFlags.push("Balanced conversation");
  if (topics.length > 3) greenFlags.push("Diverse topics discussed");
  
  const rapportScore = Math.max(0, Math.min(100, 50 + sentimentScore * 5 + (topics.length * 5) + (avgLength > 50 ? 10 : 0) - (avgResponseTime / 3600)));
  
  return {
    sentiment,
    engagementLevel: messageHistory.length > 20 ? "high" : messageHistory.length > 5 ? "medium" : "low",
    topics,
    userDominance,
    responseTime: avgResponseTime,
    messageLength: avgLength,
    rapportScore,
    redFlags,
    greenFlags
  };
}

function extractTopics(text: string): string[] {
  const topicKeywords = {
    "travel": ["travel", "trip", "vacation", "visit", "flight", "hotel"],
    "food": ["food", "restaurant", "cook", "meal", "eat", "cuisine", "recipe"],
    "music": ["music", "concert", "song", "band", "artist", "playlist", "album"],
    "movies": ["movie", "film", "cinema", "watch", "series", "show", "netflix"],
    "sports": ["sport", "game", "team", "play", "match", "workout", "gym", "run"],
    "work": ["work", "job", "career", "office", "meeting", "project", "deadline"],
    "hobbies": ["hobby", "craft", "diy", "garden", "paint", "write", "read", "learn"],
    "family": ["family", "mom", "dad", "sister", "brother", "parent", "child", "kid"],
    "friends": ["friend", "hangout", "party", "social", "meetup", "gathering"],
    "health": ["health", "doctor", "exercise", "fitness", "wellness", "meditation", "therapy"]
  };
  
  const found: string[] = [];
  const lower = text.toLowerCase();
  
  for (const [topic, keywords] of Object.entries(topicKeywords)) {
    if (keywords.some(k => lower.includes(k))) found.push(topic);
  }
  
  return found;
}

// ============================================================================
// ICEBREAKERS & DATE IDEAS
// ============================================================================

export async function generateIcebreakers(count: number = 10, category?: string, tone?: GenerationTone): Promise<Icebreaker[]> {
  const db = getDB();
  const now = nowIso();
  
  const icebreakers: Icebreaker[] = [];
  
  for (let i = 0; i < count; i++) {
    const question = await generateSingleIcebreaker(category, tone);
    
    const id = `ib_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    
    const icebreaker: Icebreaker = {
      id,
      question,
      category: category || "general",
      tone: tone || "friendly",
      targetAudience: ["all"],
      effectiveness: 50 + Math.random() * 40,
      usageCount: 0,
      createdBy: "ai",
      createdAt: now
    };
    
    icebreakers.push(icebreaker);
    
    // Store
    await db.prepare(`
      INSERT INTO icebreakers (id, question, category, tone, target_audience, effectiveness, usage_count, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, 'ai', ?)
    `).bind(id, question, icebreaker.category, icebreaker.tone, JSON.stringify(icebreaker.targetAudience), icebreaker.effectiveness, now).run();
  }
  
  return icebreakers;
}

async function generateSingleIcebreaker(category?: string, tone?: GenerationTone): Promise<string> {
  // In production, call AI
  const templates: Record<string, string[]> = {
    general: [
      "What's the best thing that happened to you this week?",
      "If you could teleport anywhere right now, where would you go?",
      "What's a skill you've always wanted to learn?"
    ],
    travel: [
      "What's the most memorable place you've visited?",
      "Beach vacation or mountain adventure?",
      "What's your travel style: planned or spontaneous?"
    ],
    food: [
      "What's your favorite cuisine and why?",
      "Cook at home or order takeout?",
      "What's the best meal you've ever had?"
    ],
    deep: [
      "What's a belief you held strongly but changed your mind about?",
      "What would you do if you knew you couldn't fail?",
      "What's the best advice you've ever received?"
    ],
    fun: [
      "What's your most useless talent?",
      "If animals could talk, which would be the rudest?",
      "What's the weirdest food combination you enjoy?"
    ]
  };
  
  const cat = category || "general";
  const questions = templates[cat] || templates.general;
  return questions[Math.floor(Math.random() * questions.length)];
}

export async function generateDateIdeas(count: number = 5, filters?: { locationType?: DateIdea["locationType"]; budget?: DateIdea["budget"]; category?: string }): Promise<DateIdea[]> {
  const db = getDB();
  const now = nowIso();
  
  const ideas: DateIdea[] = [];
  
  for (let i = 0; i < count; i++) {
    const idea = generateSingleDateIdea(filters);
    
    const id = `di_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    
    const dateIdea: DateIdea = {
      id,
      title: idea.title,
      description: idea.description,
      category: idea.category,
      locationType: idea.locationType,
      budget: idea.budget,
      duration: idea.duration,
      seasonality: idea.seasonality,
      tags: idea.tags,
      aiGenerated: true,
      createdAt: now
    };
    
    ideas.push(dateIdea);
    
    await db.prepare(`
      INSERT INTO date_ideas (id, title, description, category, location_type, budget, duration, seasonality, tags, ai_generated, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).bind(id, idea.title, idea.description, idea.category, idea.locationType, idea.budget, idea.duration, JSON.stringify(idea.seasonality), JSON.stringify(idea.tags), now).run();
  }
  
  return ideas;
}

function generateSingleDateIdea(filters?: { locationType?: DateIdea["locationType"]; budget?: DateIdea["budget"]; category?: string }): { title: string; description: string; category: string; locationType: DateIdea["locationType"]; budget: DateIdea["budget"]; duration: number; seasonality: string[]; tags: string[] } {
  const templates = [
    {
      title: "Sunset Picnic & Stargazing",
      description: "Pack a basket with local cheeses, fruit, and wine. Find a hill with a view, watch the sunset, then download a star map app to identify constellations together.",
      category: "romantic",
      locationType: "outdoor" as const,
      budget: "low" as const,
      duration: 180,
      seasonality: ["spring", "summer", "fall"],
      tags: ["picnic", "stargazing", "sunset", "wine"]
    },
    {
      title: "Interactive Cooking Class",
      description: "Book a couples cooking class (pasta, sushi, or pastry). Learn together, laugh at mistakes, then enjoy your creations with paired wines.",
      category: "activity",
      locationType: "indoor" as const,
      budget: "medium" as const,
      duration: 150,
      seasonality: ["all"],
      tags: ["cooking", "hands-on", "food", "learning"]
    },
    {
      title: "Museum Scavenger Hunt",
      description: "Create a list of things to find in a museum (a blue painting, a sculpture with a dog, something from 1500s). Race or work together, then discuss favorites over coffee.",
      category: "cultural",
      locationType: "indoor" as const,
      budget: "low" as const,
      duration: 120,
      seasonality: ["all"],
      tags: ["museum", "game", "art", "exploration"]
    },
    {
      title: "Virtual Reality Arcade Date",
      description: "Visit a VR arcade for cooperative games (escape rooms, space missions, rhythm games). Great for breaking the ice with shared laughter.",
      category: "entertainment",
      locationType: "indoor" as const,
      budget: "medium" as const,
      duration: 90,
      seasonality: ["all"],
      tags: ["vr", "gaming", "tech", "cooperative"]
    },
    {
      title: "Sunrise Hike & Breakfast",
      description: "Early morning hike to a viewpoint for sunrise, then breakfast at a local cafe. Energizing, beautiful, and shows commitment.",
      category: "adventure",
      locationType: "outdoor" as const,
      budget: "low" as const,
      duration: 240,
      seasonality: ["spring", "summer", "fall"],
      tags: ["hiking", "sunrise", "breakfast", "nature"]
    }
  ];
  
  // Filter based on criteria
  let filtered = templates;
  if (filters?.locationType) filtered = filtered.filter(t => t.locationType === filters.locationType);
  if (filters?.budget) filtered = filtered.filter(t => t.budget === filters.budget);
  if (filters?.category) filtered = filtered.filter(t => t.category === filters.category);
  
  return filtered[Math.floor(Math.random() * filtered.length)];
}

// ============================================================================
// MODEL MANAGEMENT
// ============================================================================

async function getBestModel(task: "generation" | "moderation", contentType: ContentType): Promise<AIModelConfig | null> {
  const db = getDB();
  
  const capability = task === "generation" ? "generation" : "moderation";
  
  const row = await db.prepare(`
    SELECT * FROM ai_models 
    WHERE is_active = 1 AND capabilities LIKE ?
    ORDER BY 
      CASE WHEN quality = 'premium' THEN 4 WHEN quality = 'high' THEN 3 WHEN quality = 'medium' THEN 2 ELSE 1 END DESC,
      cost_per_token_input ASC
    LIMIT 1
  `).bind(`%"${capability}"%`).first<Record<string, unknown>>();
  
  if (!row) return null;
  
  return {
    id: row.id as string,
    name: row.name as string,
    provider: row.provider as AIModelConfig["provider"],
    modelId: row.model_id as string,
    apiKey: row.api_key as string,
    endpoint: row.endpoint as string | undefined,
    parameters: JSON.parse(row.parameters as string),
    capabilities: JSON.parse(row.capabilities as string),
    costPerToken: JSON.parse(row.cost_per_token as string),
    rateLimit: JSON.parse(row.rate_limit as string),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  };
}

// ============================================================================
// MODERATION QUEUE
// ============================================================================

export async function getModerationQueue(filters: { status?: string; priority?: string; assignedTo?: string; limit?: number } = {}): Promise<ModerationQueue[]> {
  const db = getDB();
  
  let where = "WHERE 1=1";
  const params: unknown[] = [];
  
  if (filters.status) { where += " AND status = ?"; params.push(filters.status); }
  if (filters.priority) { where += " AND priority = ?"; params.push(filters.priority); }
  if (filters.assignedTo) { where += " AND assigned_to = ?"; params.push(filters.assignedTo); }
  
  const limit = Math.min(100, Math.max(1, filters.limit || 50));
  
  const rows = await db.prepare(`SELECT * FROM moderation_queue ${where} ORDER BY 
    CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
    created_at ASC LIMIT ?`).bind(...params, limit).all<Record<string, unknown>>();
  
  return (rows.results || []).map(row => ({
    id: row.id as string,
    contentId: row.content_id as string,
    contentType: row.content_type as ContentType,
    content: row.content as string,
    userId: row.user_id as string,
    reporterId: row.reporter_id as string | undefined,
    priority: row.priority as ModerationQueue["priority"],
    status: row.status as ModerationQueue["status"],
    assignedTo: row.assigned_to as string | undefined,
    aiResult: row.ai_result ? JSON.parse(row.ai_result as string) : undefined,
    humanDecision: row.human_decision ? JSON.parse(row.human_decision as string) : undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string
  }));
}

export async function resolveModerationItem(queueId: string, moderatorId: string, decision: ModerationDecision): Promise<ModerationQueue | null> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare(`
    UPDATE moderation_queue SET status = 'resolved', human_decision = ?, assigned_to = ?, updated_at = ? WHERE id = ?
  `).bind(JSON.stringify(decision), moderatorId, now, queueId).run();
  
  const row = await db.prepare("SELECT * FROM moderation_queue WHERE id = ?").bind(queueId).first<Record<string, unknown>>();
  if (!row) return null;
  
  // Execute decision
  await executeModerationDecision(row.content_id as string, row.content_type as ContentType, decision.action, row.user_id as string);
  
  return {
    id: row.id as string,
    contentId: row.content_id as string,
    contentType: row.content_type as ContentType,
    content: row.content as string,
    userId: row.user_id as string,
    reporterId: row.reporter_id as string | undefined,
    priority: row.priority as ModerationQueue["priority"],
    status: "resolved",
    assignedTo: moderatorId,
    aiResult: row.ai_result ? JSON.parse(row.ai_result as string) : undefined,
    humanDecision: decision,
    createdAt: row.created_at as string,
    updatedAt: now
  };
}

async function executeModerationDecision(contentId: string, contentType: ContentType, action: ModerationAction, userId: string): Promise<void> {
  const db = getDB();
  
  switch (action) {
    case "remove":
    case "quarantine":
      await db.prepare("UPDATE generated_content SET status = ? WHERE id = ?").bind(action === "remove" ? "removed" : "quarantined", contentId).run();
      break;
    case "warn_user":
      await createModerationWarning(userId, "Content removed for policy violation.");
      break;
    case "suspend_user":
      await db.prepare("UPDATE users SET suspended = 1, suspension_reason = ? WHERE uid = ?").bind("Policy violation", userId).run();
      break;
    case "ban_user":
      await db.prepare("UPDATE users SET banned = 1, ban_reason = ? WHERE uid = ?").bind("Policy violation", userId).run();
      break;
  }
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerAIContentRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Content Generation
  app.post("/api/ai/generate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const content = await generateContent(auth.uid, body);
    return json(c, { content }, 201);
  });
  
  app.get("/api/ai/generate/history", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "20")));
    const rows = await getDB().prepare("SELECT * FROM generated_content WHERE user_id = ? ORDER BY created_at DESC LIMIT ?").bind(auth.uid, limit).all<Record<string, unknown>>();
    return json(c, { history: rows.results || [] });
  });
  
  // Content Moderation
  app.post("/api/ai/moderate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const result = await moderateContent(body.contentId, body.content, body.contentType, auth.uid, body.options);
    return json(c, { result });
  });
  
  // Profile Optimization
  app.post("/api/ai/profile/optimize", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const optimization = await optimizeProfile(auth.uid);
    return json(c, { optimization });
  });
  
  // Conversation Assistant
  app.get("/api/ai/conversation/:matchId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const assistant = await getConversationSuggestions(auth.uid, c.req.param("matchId"));
    return json(c, { assistant });
  });
  
  // Icebreakers
  app.post("/api/ai/icebreakers", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const icebreakers = await generateIcebreakers(body.count || 10, body.category, body.tone);
    return json(c, { icebreakers });
  });
  
  // Date Ideas
  app.post("/api/ai/date-ideas", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const ideas = await generateDateIdeas(body.count || 5, body.filters);
    return json(c, { ideas });
  });
  
  // Moderation Queue (admin)
  app.get("/api/admin/moderation/queue", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await getDB().prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const status = c.req.query("status");
    const priority = c.req.query("priority");
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
    
    const queue = await getModerationQueue({ status, priority, limit });
    return json(c, { queue });
  });
  
  app.post("/api/admin/moderation/queue/:id/resolve", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await getDB().prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const item = await resolveModerationItem(c.req.param("id"), auth.uid, body.decision);
    return json(c, { item });
  });
  
  // Models (admin)
  app.post("/api/admin/ai/models", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await getDB().prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const id = `model_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
    const now = nowIso();
    
    await getDB().prepare(`
      INSERT INTO ai_models (id, name, provider, model_id, api_key, endpoint, parameters, capabilities, cost_per_token, rate_limit, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).bind(id, body.name, body.provider, body.modelId, body.apiKey, body.endpoint || null, JSON.stringify(body.parameters), JSON.stringify(body.capabilities), JSON.stringify(body.costPerToken), JSON.stringify(body.rateLimit), now, now).run();
    
    return json(c, { id }, 201);
  });
  
  app.get("/api/admin/ai/models", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await getDB().prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const models = await getDB().prepare("SELECT * FROM ai_models ORDER BY created_at DESC").all<Record<string, unknown>>();
    return json(c, { models: models.results || [] });
  });
}

