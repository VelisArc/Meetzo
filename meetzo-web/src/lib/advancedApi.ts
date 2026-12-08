/**
 * Advanced API Client Library
 *
 * Provides TypeScript client for advanced ecosystem features including:
 * - Feature flags and experiments
 * - API key management
 * - Analytics and events
 * - Creator economy
 * - Virtual economy
 * - Compatibility scoring
 * - Community recommendations
 * - User insights
 * - Moderation tools
 */

import { getApiUrl } from "./api";

export type FeatureFlag = {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  targeting?: {
    users?: string[];
    cohorts?: string[];
  };
  startDate?: string;
  endDate?: string;
  percentage?: number;
  conditions?: FeatureCondition[];
};

export type FeatureCondition = {
  field: string;
  operator: "equals" | "contains" | "greater_than" | "less_than" | "exists";
  value: unknown;
};

export type APIKey = {
  id: string;
  name: string;
  type: "api-key";
  scopes: string[];
  active: boolean;
  createdAt: string;
  lastUsedAt?: string;
};

export type AnalyticsEvent = {
  eventName: string;
  uid: string;
  properties?: Record<string, unknown>;
  sessionId?: string;
  platform: "web" | "android" | "ios";
  deviceId?: string;
};

export type CreatorProfile = {
  id: string;
  uid: string;
  displayName: string;
  bio: string;
  specialties: string[];
  rating: number;
  reviewCount: number;
  monthlyEarnings: number;
  sessionCount: number;
  verified: boolean;
};

export type VirtualCurrency = {
  id: string;
  name: string;
  symbol: string;
  balance: number;
  type: "earned" | "purchased" | "gift";
  source: string;
};

export type TransactionHistory = {
  id: string;
  currencyId: string;
  amount: number;
  type: "earn" | "spend" | "transfer";
  referenceId: string;
  description: string;
  createdAt: string;
};

export type CompatibilityScore = {
  total: number;
  factors: {
    communicationStyle: number;
    conflictResolution: number;
    valuesAlignment: number;
    growthMindset: number;
    supportiveness: number;
  };
  confidence: number;
  recommendations: string[];
};

export type CommunityRecommendation = {
  id: string;
  name: string;
  description: string;
  category: string;
  memberCount: number;
  activityScore: number;
  tags: string[];
  joined: boolean;
  recommendedReasons: string[];
};

export type UserInsight = {
  id: string;
  type: string;
  title: string;
  description: string;
  strength: "low" | "medium" | "high";
  createdAt: string;
  expiresAt?: string;
  actionSuggested?: string;
};

export type FunnelAnalysis = {
  funnelName: string;
  steps: {
    step: number;
    name: string;
    count: number;
    conversionRate: number;
    dropoff: number;
  }[];
  startDate: string;
  endDate: string;
  totalParticipants: number;
  completionRate: number;
};

export type ABTest = {
  id: string;
  name: string;
  key: string;
  enabled: boolean;
  variants: {
    id: string;
    name: string;
    weight: number;
    config?: Record<string, unknown>;
  }[];
  startDate: string;
  endDate?: string;
  metrics: {
    primaryMetric: string;
    secondaryMetrics: string[];
    sampleSize: number;
  };
};

// ---------------------------------------------------------------------------
// Feature Flags API
// ---------------------------------------------------------------------------

export async function getFeatureFlags(keys?: string[]): Promise<FeatureFlag[]> {
  const url = getApiUrl(`/api/features${keys ? `?keys=${keys.join(',')}` : ''}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch feature flags: ${response.status}`);
  return response.json();
}

export async function isFeatureEnabled(key: string): Promise<boolean> {
  const url = getApiUrl(`/api/features/${key}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to check feature flag: ${response.status}`);
  const data = await response.json();
  return data.enabled;
}

// ---------------------------------------------------------------------------
// API Key Management API
// ---------------------------------------------------------------------------

export async function createApiKey(
  name: string,
  scopes: string[]
): Promise<{ apiKey: string; keyId: string }> {
  const url = getApiUrl("/api/integration/keys");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name, scopes })
  });
  if (!response.ok) throw new Error(`Failed to create API key: ${response.status}`);
  return response.json();
}

export async function listApiKeys(): Promise<APIKey[]> {
  const url = getApiUrl("/api/integration/keys");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to list API keys: ${response.status}`);
  const data = await response.json();
  return data.map((key: Omit<APIKey, 'type'>) => ({ ...key, type: 'api-key' }));
}

export async function revokeApiKey(keyId: string): Promise<void> {
  const url = getApiUrl(`/api/integration/keys/${keyId}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to revoke API key: ${response.status}`);
}

// ---------------------------------------------------------------------------
// Analytics Events API
// ---------------------------------------------------------------------------

export async function trackEvent(event: AnalyticsEvent): Promise<void> {
  const url = getApiUrl("/api/analytics/events");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(event)
  });
  // Don't throw - tracking failures shouldn't break the app
  if (!response.ok) console.warn(`Failed to track event: ${response.status}`);
}

export async function getEvents(
  uid: string,
  eventName?: string,
  limit: number = 100
): Promise<AnalyticsEvent[]> {
  const params = new URLSearchParams({ user_id: uid, limit: String(limit) });
  if (eventName) params.append("event_name", eventName);
  const url = getApiUrl(`/api/analytics/events?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch events: ${response.status}`);
  const payload = await response.json();
  return Array.isArray(payload) ? payload : (payload?.events ?? []);
}

// ---------------------------------------------------------------------------
// Funnel Analysis API
// ---------------------------------------------------------------------------

export async function analyzeFunnel(
  name: string,
  steps: string[],
  startDate: string,
  endDate: string
): Promise<FunnelAnalysis> {
  const params = new URLSearchParams({
    steps: JSON.stringify(steps),
    start_date: startDate,
    end_date: endDate
  });
  const url = getApiUrl(`/api/analytics/funnels/${name}?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to analyze funnel: ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------------------
// Creator Economy API
// ---------------------------------------------------------------------------

export async function searchCreators(
  filters: {
    specialty?: string;
    minRating?: number;
    limit?: number;
    offset?: number;
  } = {}
): Promise<CreatorProfile[]> {
  const params = new URLSearchParams();
  if (filters.specialty) params.append("specialty", filters.specialty);
  if (filters.minRating !== undefined) params.append("minRating", String(filters.minRating));
  if (filters.limit) params.append("limit", String(filters.limit));

  const url = getApiUrl(`/api/advanced/creators?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to search creators: ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------------------
// Virtual Economy API
// ---------------------------------------------------------------------------

export async function getVirtualCurrencies(uid: string): Promise<VirtualCurrency[]> {
  const url = getApiUrl(`/api/advanced/currencies?uid=${uid}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch currencies: ${response.status}`);
  return response.json();
}

export async function recordTransaction(
  uid: string,
  currencyId: string,
  amount: number,
  type: "earn" | "spend" | "transfer",
  referenceId: string,
  description: string
): Promise<void> {
  const url = getApiUrl("/api/advanced/transactions");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ uid, currencyId, amount, type, referenceId, description })
  });
  if (!response.ok) throw new Error(`Failed to record transaction: ${response.status}`);
}

// ---------------------------------------------------------------------------
// Compatibility Scoring API
// ---------------------------------------------------------------------------

export async function calculateCompatibility(
  uidA: string,
  uidB: string
): Promise<CompatibilityScore | null> {
  const url = getApiUrl(`/api/advanced/compatibility/${uidA}/${uidB}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) return null;
  return response.json();
}

// ---------------------------------------------------------------------------
// Community Recommendations API
// ---------------------------------------------------------------------------

export async function getCommunityRecommendations(
  uid: string,
  limit: number = 20
): Promise<CommunityRecommendation[]> {
  const url = getApiUrl(`/api/advanced/communities/recommendations?uid=${uid}&limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch community recommendations: ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------------------
// User Insights API
// ---------------------------------------------------------------------------

export async function getUserInsights(uid: string): Promise<UserInsight[]> {
  const url = getApiUrl(`/api/advanced/insights/${uid}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch user insights: ${response.status}`);
  return response.json();
}

// ---------------------------------------------------------------------------
// Experiments API
// ---------------------------------------------------------------------------

export async function listExperiments(): Promise<ABTest[]> {
  const url = getApiUrl("/api/experiments");
  const response = await fetch(url, { method: "GET", credentials: "include" });
  if (!response.ok) return [];
  const data = await response.json();
  if (Array.isArray(data)) return data as ABTest[];
  return Array.isArray(data?.experiments) ? data.experiments as ABTest[] : [];
}

export async function getExperiment(key: string): Promise<ABTest | null> {
  const url = getApiUrl(`/api/experiments/${key}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) return null;
  return response.json();
}

export async function assignExperimentVariant(
  experimentKey: string,
  userId: string
): Promise<string | null> {
  const url = getApiUrl(`/api/experiments/${experimentKey}/assign`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ userId })
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data.variant;
}

// ---------------------------------------------------------------------------
// Health Check API
// ---------------------------------------------------------------------------

export async function getAdvancedHealthStatus(): Promise<{
  status: string;
  version: string;
  database: {
    profiles: number;
    matches: number;
    messages: number;
    events: number;
    apiCalls: number;
  };
  features: {
    apiKeys: boolean;
    featureFlags: boolean;
    experiments: boolean;
    analytics: boolean;
  };
}> {
  const url = getApiUrl("/api/health/advanced");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  if (!response.ok) throw new Error(`Failed to fetch health status: ${response.status}`);
  return response.json();
}