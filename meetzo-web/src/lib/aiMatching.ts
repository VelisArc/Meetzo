/**
 * Meetzo Web - AI Matching Engine Client
 * 
 * TypeScript client for the AI-powered matching engine including
 * compatibility scoring, recommendations, and preference management
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export interface CompatibilityFactors {
  communicationStyle: number;
  conflictResolution: number;
  valuesAlignment: number;
  growthMindset: number;
  supportiveness: number;
  lifestyleCompatibility: number;
  interestOverlap: number;
  personalityMatch: number;
  attachmentStyle: number;
  longTermGoals: number;
}

export interface MatchRecommendation {
  targetUid: string;
  compatibilityScore: number;
  confidence: number;
  factors: CompatibilityFactors;
  reasons: string[];
  conversationStarters: string[];
  predictedResponseRate: number;
  predictedMatchLongevity: number;
  mutualInterests: string[];
  dealBreakers: string[];
  rankingFeatures: Record<string, number>;
}

export interface UserPreferences {
  uid: string;
  ageRange: { min: number; max: number };
  distanceKm: number;
  genders: string[];
  relationshipGoals: string[];
  dealBreakers: string[];
  mustHaves: string[];
  weightFactors: {
    appearance: number;
    personality: number;
    values: number;
    lifestyle: number;
    location: number;
  };
  updatedAt: string;
}

export interface SwipeFeedback {
  targetUid: string;
  action: "like" | "pass" | "superlike";
  matchResult?: "matched" | "unmatched" | "pending";
  conversationStarted?: boolean;
  conversationLength?: number;
  dateOccurred?: boolean;
  relationshipFormed?: boolean;
}

export interface MatchingModelMetrics {
  modelVersion: string;
  accuracy: number;
  precision: number;
  recall: number;
  f1Score: number;
  auc: number;
  trainingSamples: number;
  lastTrained: string;
  featureImportance: Record<string, number>;
}

// ============================================================================
// MATCH RECOMMENDATIONS
// ============================================================================

/**
 * Get AI-powered match recommendations
 */
export async function getMatchRecommendations(params: {
  limit?: number;
  offset?: number;
  minCompatibility?: number;
} = {}): Promise<{ recommendations: MatchRecommendation[] }> {
  const queryParams = new URLSearchParams();
  if (params.limit) queryParams.set("limit", params.limit.toString());
  if (params.offset) queryParams.set("offset", params.offset.toString());
  if (params.minCompatibility) queryParams.set("minCompat", params.minCompatibility.toString());
  
  const url = getApiUrl(`/api/ai/matches/recommendations?${queryParams.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get recommendations: ${response.status}`);
  return response.json();
}

/**
 * Get detailed compatibility with a specific user
 */
export async function getCompatibility(targetUid: string): Promise<{ compatibility: MatchRecommendation }> {
  const url = getApiUrl(`/api/ai/matches/compatibility/${targetUid}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get compatibility: ${response.status}`);
  return response.json();
}

/**
 * Batch get compatibility scores for multiple users
 */
export async function getBatchCompatibility(targetUids: string[]): Promise<Record<string, MatchRecommendation>> {
  const results: Record<string, MatchRecommendation> = {};
  
  // Process in batches of 10 to avoid rate limits
  for (let i = 0; i < targetUids.length; i += 10) {
    const batch = targetUids.slice(i, i + 10);
    await Promise.all(batch.map(async (uid) => {
      try {
        const result = await getCompatibility(uid);
        results[uid] = result.compatibility;
      } catch (e) {
        console.warn(`Failed to get compatibility for ${uid}:`, e);
      }
    }));
  }
  
  return results;
}

// ============================================================================
// PREFERENCES MANAGEMENT
// ============================================================================

/**
 * Get user's matching preferences
 */
export async function getMatchingPreferences(): Promise<{ preferences: UserPreferences | null }> {
  const url = getApiUrl("/api/ai/preferences");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get preferences: ${response.status}`);
  return response.json();
}

/**
 * Update matching preferences
 */
export async function updateMatchingPreferences(prefs: Partial<UserPreferences>): Promise<{ preferences: UserPreferences }> {
  const url = getApiUrl("/api/ai/preferences");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(prefs)
  });
  
  if (!response.ok) throw new Error(`Failed to update preferences: ${response.status}`);
  return response.json();
}

/**
 * Reset preferences to defaults
 */
export async function resetMatchingPreferences(): Promise<{ preferences: UserPreferences }> {
  return updateMatchingPreferences({
    ageRange: { min: 18, max: 99 },
    distanceKm: 50,
    genders: [],
    relationshipGoals: [],
    dealBreakers: [],
    mustHaves: [],
    weightFactors: {
      appearance: 0.2,
      personality: 0.3,
      values: 0.2,
      lifestyle: 0.2,
      location: 0.1
    }
  });
}

// ============================================================================
// EMBEDDING MANAGEMENT
// ============================================================================

/**
 * Refresh user embedding (trigger re-computation)
 */
export async function refreshEmbedding(): Promise<{ embedding: number[] }> {
  const url = getApiUrl("/api/ai/embeddings/refresh");
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to refresh embedding: ${response.status}`);
  return response.json();
}

/**
 * Check if embedding needs refresh
 */
export async function checkEmbeddingFreshness(maxAgeHours: number = 24): Promise<{ needsRefresh: boolean; ageHours: number | null; version?: number | null; modelVersion?: string | null; updatedAt?: string | null }> {
  const safeHours = Number.isFinite(maxAgeHours) ? Math.max(1, Math.min(720, Math.round(maxAgeHours))) : 24;
  const url = getApiUrl(`/api/ai/embeddings/status?maxAgeHours=${encodeURIComponent(String(safeHours))}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include",
  });

  if (!response.ok) throw new Error(`Failed to check embedding freshness: ${response.status}`);
  return response.json();
}

// ============================================================================
// FEEDBACK & LEARNING
// ============================================================================

/**
 * Record swipe feedback for ML training
 */
export async function recordSwipeFeedback(feedback: SwipeFeedback): Promise<{ ok: boolean }> {
  const url = getApiUrl("/api/ai/feedback/swipe");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(feedback)
  });
  
  if (!response.ok) throw new Error(`Failed to record feedback: ${response.status}`);
  return response.json();
}

/**
 * Record match outcome
 */
export async function recordMatchOutcome(targetUid: string, outcome: "matched" | "unmatched" | "conversation_started" | "date_occurred" | "relationship_formed"): Promise<{ ok: boolean }> {
  return recordSwipeFeedback({
    targetUid,
    action: "like",
    matchResult: outcome === "matched" ? "matched" : undefined,
    conversationStarted: outcome === "conversation_started",
    dateOccurred: outcome === "date_occurred",
    relationshipFormed: outcome === "relationship_formed"
  });
}

// ============================================================================
// MODEL METRICS (ADMIN)
// ============================================================================

/**
 * Get matching model metrics (admin only)
 */
export async function getModelMetrics(): Promise<{ metrics: MatchingModelMetrics | null }> {
  const url = getApiUrl("/api/ai/model/metrics");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) {
    if (response.status === 403) return { metrics: null };
    throw new Error(`Failed to get model metrics: ${response.status}`);
  }
  return response.json();
}

/**
 * Trigger model retraining (admin only)
 */
export async function retrainModel(): Promise<{ metrics: MatchingModelMetrics; message: string }> {
  const url = getApiUrl("/api/ai/model/retrain");
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to retrain model: ${response.status}`);
  return response.json();
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Format compatibility score for display
 */
export function formatCompatibilityScore(score: number): string {
  if (score >= 90) return `${score}% - Exceptional Match`;
  if (score >= 80) return `${score}% - Highly Compatible`;
  if (score >= 70) return `${score}% - Good Match`;
  if (score >= 60) return `${score}% - Moderate Compatibility`;
  if (score >= 50) return `${score}% - Some Compatibility`;
  return `${score}% - Low Compatibility`;
}

/**
 * Get compatibility color for UI
 */
export function getCompatibilityColor(score: number): string {
  if (score >= 80) return "text-green-600 bg-green-50";
  if (score >= 65) return "text-blue-600 bg-blue-50";
  if (score >= 50) return "text-yellow-600 bg-yellow-50";
  return "text-gray-600 bg-gray-50";
}

/**
 * Sort recommendations by compatibility
 */
export function sortRecommendations(recommendations: MatchRecommendation[], sortBy: "score" | "confidence" | "responseRate" | "longevity" = "score"): MatchRecommendation[] {
  const sorted = [...recommendations];
  
  switch (sortBy) {
    case "score":
      return sorted.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
    case "confidence":
      return sorted.sort((a, b) => b.confidence - a.confidence);
    case "responseRate":
      return sorted.sort((a, b) => b.predictedResponseRate - a.predictedResponseRate);
    case "longevity":
      return sorted.sort((a, b) => b.predictedMatchLongevity - a.predictedMatchLongevity);
  }
}

/**
 * Filter recommendations by criteria
 */
export function filterRecommendations(
  recommendations: MatchRecommendation[],
  filters: {
    minScore?: number;
    maxScore?: number;
    minConfidence?: number;
    hasMutualInterests?: boolean;
    noDealBreakers?: boolean;
  }
): MatchRecommendation[] {
  return recommendations.filter(r => {
    if (filters.minScore && r.compatibilityScore < filters.minScore) return false;
    if (filters.maxScore && r.compatibilityScore > filters.maxScore) return false;
    if (filters.minConfidence && r.confidence < filters.minConfidence) return false;
    if (filters.hasMutualInterests && r.mutualInterests.length === 0) return false;
    if (filters.noDealBreakers && r.dealBreakers.length > 0) return false;
    return true;
  });
}

/**
 * Get top conversation starters
 */
export function getTopConversationStarters(recommendation: MatchRecommendation, count: number = 3): string[] {
  return recommendation.conversationStarters.slice(0, count);
}

/**
 * Calculate match quality tier
 */
export function getMatchTier(score: number): "platinum" | "gold" | "silver" | "bronze" | "basic" {
  if (score >= 90) return "platinum";
  if (score >= 80) return "gold";
  if (score >= 70) return "silver";
  if (score >= 60) return "bronze";
  return "basic";
}

export type {
};