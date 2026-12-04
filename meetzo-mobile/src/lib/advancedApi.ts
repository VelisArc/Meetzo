/**
 * Advanced API Extensions for Mobile Client
 * Enhanced discovery, analytics, and social features
 */

import { getApiInit, getApiUrl } from "./api";

type BehaviorInsightsResult = {
  uid: string;
  behavioralSignal: { uid: string; engagementScore: number; responseRate: number; conversationDepth: number; preferenceMatch: number; calculatedAt: string };
  insights: string[];
  recommendations: string[];
};
type PremiumFeatureResult = { key: string; name: string; description: string; isEnabled: boolean; usageCount: number };
type ScheduledMessageResult = { id: string; recipient_uid: string; match_id: string; content: string; deliver_at: string; status: string; created_at: string };
type ProfileEnhancementResult = {
  currentScore: number; maxScore: number; completion: string;
  missingElements: Array<{ field: string; weight: number; title: string; description: string }>;
  quickWins: Array<{ id: string; title: string; description: string; effort: "low" | "medium" | "high"; impact: "low" | "medium" | "high" }>;
  aiSuggestions: Array<{ id: string; title: string; suggestion: string }>;
};

async function apiFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const auth = await getApiInit();
  const headers = new Headers(auth.headers);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return fetch(url, { ...auth, ...init, credentials: init.credentials ?? "include", headers });
}

export interface DiscoveryRecommendation {
  uid: string;
  fullName: string;
  age: number;
  bio: string;
  interests: string[];
  photos: string[];
  verified: string;
  planTier: string;
  engagementScore?: number;
}

export interface CompatibilityScore {
  overallScore: number;
  dimensions: Record<string, unknown>;
  cached: boolean;
  modelVersion: string;
  computedAt: string;
  expiresAt: string;
}

export interface PremiumAnalytics {
  analytics: {
    totalMatches: number;
    totalLikesSent: number;
    uniqueLikesSent: number;
    totalMessagesSent: number;
    activeConversations: number;
    superLikesGiven: number;
    totalSwipes: number;
    engagementScore: number;
    profileBoostActive: boolean;
  };
}

export interface VirtualGiftCatalog {
  gifts: Array<{
    id: string;
    name: string;
    description: string;
    icon: string;
    category: string;
    rarity: string;
    price: number;
    isPremium: boolean;
    isActive: boolean;
  }>;
  credits: number;
  total: number;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  category: string;
  location: string;
  locationLat?: number;
  locationLng?: number;
  startsAt: string;
  endsAt: string;
  maxAttendees?: number;
  isActive: boolean;
  coverImageUrl?: string;
  rsvpType: 'open' | 'request' | 'approval';
  rsvpCount: number;
  goingCount: number;
  checkedInCount: number;
  myRsvp?: string;
  myWaitlistPosition?: number;
}

export interface CheckinResponse {
  ok: boolean;
  checkinId: string;
  alreadyCheckedIn?: boolean;
  checkedInAt?: string;
}

export interface AdminAnalytics {
  overview: {
    totalUsers: number;
    newUsers30d: number;
    activeUsers7d: number;
    totalMatches: number;
    totalMessages: number;
    revenue30d: number;
    churnRate: number;
  };
  engagement: {
    activeMatches: number;
    dailyLikes: number;
    dailyMessages: number;
  };
}

export interface EnhancedExport {
  exportId: string;
  data: {
    exportId: string;
    exportedAt: string;
    profile: unknown;
    statistics: Record<string, number>;
    data: {
      matches: unknown[];
      messages: unknown[];
      swipes: unknown[];
      likes: unknown[];
      compliments: unknown[];
      blocks: unknown[];
      reports: unknown[];
      payments: unknown[];
      activitySummary: unknown[];
    };
  };
}

// Advanced Discovery API
export async function getDiscoveryRecommendations(
  limit: number = 20,
  excludeUid?: string
): Promise<DiscoveryRecommendation[]> {
  let url = getApiUrl(`/api/discovery/recommendations?limit=${limit}`);
  if (excludeUid) url += `&exclude_uid=${excludeUid}`;
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch recommendations");
  const data = await response.json();
  return data.recommendations as DiscoveryRecommendation[];
}

// Advanced Compatibility API
export async function getAdvancedCompatibility(targetUid: string): Promise<CompatibilityScore | null> {
  const url = getApiUrl(`/api/advanced/compatibility?target_uid=${encodeURIComponent(targetUid)}`);
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.compatibility as CompatibilityScore | null;
}

// Premium Analytics API (requires premium)
export async function getPremiumAnalytics(): Promise<PremiumAnalytics | null> {
  const url = getApiUrl("/api/premium/analytics");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.analytics as PremiumAnalytics;
}

// Virtual Gift System
export async function getVirtualGiftsCatalog(): Promise<VirtualGiftCatalog> {
  const url = getApiUrl("/api/gifts/catalog");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch gifts catalog");
  return response.json();
}

export async function sendVirtualGift(
  recipientUid: string,
  giftId: string,
  message?: string
): Promise<boolean> {
  const url = getApiUrl("/api/gifts/send");
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recipientUid, giftId, message }),
  });
  
  if (!response.ok) return false;
  const data = await response.json();
  return data.ok === true;
}

// Event System
export async function getEvents(
  category?: string,
  nearLocation?: string,
  limit: number = 50
): Promise<Event[]> {
  let url = getApiUrl(`/api/events?limit=${limit}`);
  if (category) url += `&category=${encodeURIComponent(category)}`;
  if (nearLocation) url += `&near_location=${encodeURIComponent(nearLocation)}`;
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch events");
  const data = await response.json();
  return data.events as Event[];
}

export async function checkinToEvent(eventId: string, location?: string): Promise<CheckinResponse> {
  const url = getApiUrl("/api/events/checkin");
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ eventId, location }),
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to check in");
  }
  
  return response.json();
}

// Social Connections
export async function getMutualConnections(targetUid: string): Promise<{ mutualMatches: unknown[]; count: number }> {
  const url = getApiUrl(`/api/social/mutual-connections?uid=${encodeURIComponent(targetUid)}`);
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch connections");
  return response.json();
}

// Admin Analytics (requires admin access)
export async function getAdminAnalytics(): Promise<AdminAnalytics> {
  const url = getApiUrl("/api/admin/analytics/dashboard");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch analytics");
  const data = await response.json();
  return data as AdminAnalytics;
}

// Enhanced Data Export
export async function requestDataExport(): Promise<string> {
  const url = getApiUrl("/api/profile/export/enhanced");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to request export");
  const data = await response.json();
  return data.exportId;
}

export async function getEnhancedExport(exportId: string): Promise<EnhancedExport> {
  const url = getApiUrl(`/api/profile/export/enhanced?exportId=${encodeURIComponent(exportId)}`);
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to get export");
  return response.json();
}

// Feature Flags
export async function getFeatureFlags(): Promise<Record<string, boolean>> {
  const url = getApiUrl("/api/feature-flags");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch feature flags");
  const data = await response.json();
  return data.flags as Record<string, boolean>;
}

// Seasons / Battle Pass
export async function getCurrentSeason(): Promise<{
  id: string;
  name: string;
  theme: string;
  description: string;
  startsAt: string;
  endsAt: string;
  tiers: unknown[];
  progress: {
    tier: number;
    xp: number;
    hasPremiumPass: boolean;
    claimedTiers: string[];
  };
} | null> {
  const url = getApiUrl("/api/gamification/season");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  const data = await response.json() as { season?: Record<string, unknown> | null };
  const season = data.season;
  if (!season) return null;
  const progress = season.progress as Record<string, unknown> | undefined;
  return {
    id: String(season.id || ""),
    name: String(season.name || ""),
    theme: String(season.theme || ""),
    description: String(season.description || ""),
    startsAt: String(season.starts_at || ""),
    endsAt: String(season.ends_at || ""),
    tiers: Array.isArray(season.battlePassTiers) ? season.battlePassTiers : [],
    progress: {
      tier: Number(progress?.tier || 0),
      xp: Number(progress?.xp || 0),
      hasPremiumPass: Boolean(progress?.hasPremiumPass ?? progress?.has_premium_pass),
      claimedTiers: Array.isArray(progress?.claimedTiers) ? progress.claimedTiers as string[] : [],
    },
  };
}

// Leaderboards
export async function getLeaderboards(period: 'daily' | 'weekly' | 'monthly' | 'all_time' = 'weekly'): Promise<Array<{
  id: string;
  name: string;
  description: string;
  entries: Array<{
    rank: number;
    score: number;
    uid: string;
    fullName: string;
    photos: string[];
    verified: string;
  }>;
  userRank: { rank: number; score: number } | null;
}>> {
  const url = getApiUrl(`/api/gamification/leaderboards?period=${encodeURIComponent(period)}`);
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch leaderboards");
  const data = await response.json() as { leaderboards?: Array<Record<string, unknown>> };
  return (data.leaderboards || []).map((leaderboard) => ({
    id: String(leaderboard.id || ""),
    name: String(leaderboard.name || ""),
    description: String(leaderboard.description || ""),
    entries: Array.isArray(leaderboard.entries) ? leaderboard.entries.map((entry: Record<string, unknown>) => ({
      rank: Number(entry.rank || 0), score: Number(entry.score || 0), uid: String(entry.uid || ""),
      fullName: String(entry.fullName || entry.full_name || ""),
      photos: Array.isArray(entry.photos) ? entry.photos.map(String) : [], verified: String(entry.verified || "false"),
    })) : [],
    userRank: leaderboard.userRank && typeof leaderboard.userRank === "object"
      ? { rank: Number((leaderboard.userRank as Record<string, unknown>).rank || 0), score: Number((leaderboard.userRank as Record<string, unknown>).score || 0) }
      : null,
  }));
}

// Rewards
export async function getRewards(): Promise<Array<{
  id: string;
  name: string;
  type: string;
  costXp: number;
  costCoins: number;
  rewardData: unknown;
  claimed: boolean;
}>> {
  const url = getApiUrl("/api/gamification/rewards");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch rewards");
  const data = await response.json() as { rewards?: Array<Record<string, unknown>> };
  return (data.rewards || []).map((reward) => {
    let rewardData = reward.rewardData;
    if (rewardData === undefined && typeof reward.reward_data_json === "string") {
      try { rewardData = JSON.parse(reward.reward_data_json); } catch { rewardData = {}; }
    }
    return {
      id: String(reward.id || ""), name: String(reward.name || ""), type: String(reward.type || ""),
      costXp: Number(reward.cost_xp ?? reward.costXp ?? 0), costCoins: Number(reward.cost_coins ?? reward.costCoins ?? 0),
      rewardData: rewardData ?? {}, claimed: Boolean(reward.claimed),
    };
  });
}

export async function claimReward(rewardId: string): Promise<{ ok: boolean; reward: unknown }> {
  const url = getApiUrl(`/api/gamification/rewards/${encodeURIComponent(rewardId)}/claim`);
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || "Failed to claim reward");
  }
  
  return response.json();
}

// User Behavior Insights
export async function getUserBehaviorInsights(): Promise<{
  uid: string;
  behavioralSignal: BehaviorInsightsResult["behavioralSignal"];
  insights: string[];
  recommendations: string[];
} | null> {
  const url = getApiUrl("/api/analytics/behavioral");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  return response.json() as Promise<BehaviorInsightsResult>;
}

// Premium Features Check
export async function getPremiumFeatures(): Promise<Array<{
  key: string;
  name: string;
  description: string;
  isEnabled: boolean;
  usageCount: number;
}>> {
  const url = getApiUrl("/api/premium/features");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) throw new Error("Failed to fetch premium features");
  const data = await response.json() as { features?: PremiumFeatureResult[] };
  return Array.isArray(data.features) ? data.features : [];
}

// Scheduled Messages
export async function getScheduledMessages(): Promise<Array<{
  id: string;
  recipient: { uid: string; fullName: string; photos: string[] };
  content: string;
  deliverAt: string;
  status: string;
  createdAt: string;
}> | null> {
  const url = getApiUrl("/api/chat/scheduled");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  const data: unknown = await response.json();
  if (!Array.isArray(data)) return null;
  return data.map((row: ScheduledMessageResult) => ({
    id: row.id,
    recipient: { uid: row.recipient_uid, fullName: "", photos: [] },
    content: row.content,
    deliverAt: row.deliver_at,
    status: row.status,
    createdAt: row.created_at,
  }));
}

export async function scheduleMessage(
  matchId: string,
  recipientUid: string,
  content: string,
  deliverAt: string
): Promise<{ id: string; deliverAt: string; status: string } | null> {
  const url = getApiUrl("/api/chat/scheduled");
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matchId, recipientUid, content, deliverAt }),
  });
  
  if (!response.ok) return null;
  return response.json();
}

// Profile Enhancement Suggestions
export async function getProfileEnhancement(): Promise<{
  currentScore: number;
  maxScore: number;
  completion: string;
  missingElements: Array<{
    field: string;
    weight: number;
    title: string;
    description: string;
  }>;
  quickWins: Array<{
    id: string;
    title: string;
    description: string;
    effort: 'low' | 'medium' | 'high';
    impact: 'low' | 'medium' | 'high';
  }>;
  aiSuggestions: Array<{
    id: string;
    title: string;
    suggestion: string;
  }>;
} | null> {
  const url = getApiUrl("/api/profile/enhancement");
  
  const response = await apiFetch(url, {
    method: "GET",
    headers: {
      "Content-Type": "application/json",
    },
  });
  
  if (!response.ok) return null;
  const data = await response.json() as ProfileEnhancementResult;
  return data;
}

// Translation Service
export async function translateMessage(
  matchId: string,
  text: string,
  targetLanguage: string
): Promise<{ translatedText: string; sourceLanguage: string | null; targetLanguage: string } | null> {
  const url = getApiUrl("/api/chat/translate");
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matchId, text, targetLanguage }),
  });
  
  if (!response.ok) return null;
  return response.json();
}

// Voice Transcription
export async function transcribeVoice(
  matchId: string,
  audioBase64: string,
  mimeType: string,
  languageCode?: string
): Promise<{ transcript: string; languageCode: string } | null> {
  const url = getApiUrl("/api/chat/transcribe");
  
  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matchId, audioBase64, mimeType, languageCode }),
  });
  
  if (!response.ok) return null;
  return response.json();
}
