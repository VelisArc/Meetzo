/**
 * Mobile Native API URL Resolver.
 * Because native Capacitor apps execute from capacitor://localhost,
 * all endpoints must resolve to the live backend server:
 * https://api.meetzo.online
 */
function apiOrigin(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl) return envUrl.replace(/\/+$/, "");
  return "https://api.meetzo.online";
}

export function getApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }

  const cleanPath = path.startsWith("/") ? path : `/${path}`;

  // Always resolve to backend on native platforms or dev
  return `${apiOrigin()}${cleanPath}`;
}

// ---------------------------------------------------------------------------
// AI-Powered Features
// ---------------------------------------------------------------------------

export async function getAICoachRecommendations(): Promise<AICoachRecommendations> {
  const response = await fetch(getApiUrl("/api/insights"), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function getConversationPrompt(matchId: string, type?: 'question' | 'topic' | 'activity'): Promise<AConversationPrompt> {
  const types = type === 'question' ? ['question'] : type === 'topic' ? ['shared_interest'] : type === 'activity' ? ['situational', 'playful'] : undefined;
  const response = await fetch(getApiUrl("/api/ai/conversation-starters"), {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ matchId, count: 1, types }),
  });
  if (!response.ok) throw new Error("Failed to get conversation prompt");
  const data = await response.json() as { starters?: Array<{ id: string; type: string; text: string }> };
  const starter = data.starters?.[0];
  if (!starter) throw new Error("No conversation prompt is available for this match");
  return { id: starter.id, type: starter.type, title: starter.text, description: starter.text };
}
export async function analyzeMatch(matchId: string): Promise<IMatchAnalysis> {
  const response = await fetch(getApiUrl(`/api/ai/analyze?matchId=${encodeURIComponent(matchId)}`), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

// ---------------------------------------------------------------------------
// Virtual Gifts Features
// ---------------------------------------------------------------------------

export async function getGiftsCatalog(category?: string): Promise<IGiftsCatalog> {
  const params = category ? `?category=${category}` : "";
  const response = await fetch(getApiUrl(`/api/gifts${params}`), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function getGiftInventory(): Promise<IGiftInventory> {
  const response = await fetch(getApiUrl("/api/gifts/inventory"), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function sendGift(toUid: string, giftId: string, matchId?: string, message?: string): Promise<IGiftSendResult> {
  const body: Record<string, unknown> = { toUid, giftId };
  if (matchId) body.matchId = matchId;
  if (message) body.message = message;
  
  const response = await fetch(getApiUrl("/api/gifts/send"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${await getIdToken()}`
    },
    body: JSON.stringify(body)
  });
  return response.json();
}

export async function getCollectionProgress(): Promise<ICollectionProgress> {
  const response = await fetch(getApiUrl("/api/gifts/collection"), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

// ---------------------------------------------------------------------------
// Community Features
// ---------------------------------------------------------------------------

export async function getCommunityFeed(limit?: number, tag?: string): Promise<ICommunityFeed> {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (tag) params.set("tag", tag);
  
  const response = await fetch(getApiUrl(`/api/community/feed?${params.toString()}`), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function createCommunityPost(title: string, content: string, tags?: string[]): Promise<ICommunityPost> {
  const response = await fetch(getApiUrl("/api/community/post"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${await getIdToken()}`
    },
    body: JSON.stringify({ title, content, tags })
  });
  return response.json();
}

export async function likeCommunityPost(postId: string): Promise<ILikeResult> {
  const response = await fetch(getApiUrl(`/api/community/post/${postId}/like`), {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function findMentors(specialty?: string): Promise<IMentorsList> {
  const params = specialty ? `?specialty=${specialty}` : "";
  const response = await fetch(getApiUrl(`/api/mentors${params}`), {
    method: "GET",
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  });
  return response.json();
}

export async function requestMentorship(mentorUid: string, goals?: string[]): Promise<IMentorshipRequest> {
  const response = await fetch(getApiUrl("/api/mentorship/request"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${await getIdToken()}`
    },
    body: JSON.stringify({ mentorUid, goals })
  });
  return response.json();
}

// ---------------------------------------------------------------------------
// Utility Types and Helper Functions
// ---------------------------------------------------------------------------

interface AICoachRecommendations {
  recommendations: Array<{
    id: string;
    type: string;
    title: string;
    description: string;
    action: string;
    priority: number;
  }>;
}

interface AConversationPrompt {
  id: string;
  type: string;
  title: string;
  description: string;
}

interface IMatchAnalysis {
  matchId: string;
  compatibility: number;
  healthScore: number;
  suggestions: string[];
}

interface IGiftsCatalog {
  gifts: Array<{
    id: string;
    name: string;
    description: string;
    rarity: string;
    price: number;
    currency: string;
    userOwned: number;
  }>;
}

interface IGiftInventory {
  uid: string;
  inventory: Array<{
    giftId: string;
    quantity: number;
    gift: {
      id: string;
      name: string;
      rarity: string;
      description: string;
    };
    value: number;
  }>;
  collection: {
    totalGifts: number;
    collectedTypes: number;
    rarityCounts: Record<string, number>;
    nextMilestone?: {
      rarity: string;
      required: number;
      current: number;
      reward: string;
    };
  };
}

interface IGiftSendResult {
  ok: boolean;
  id: string;
  gift: { id: string; name: string; rarity: string };
}

interface ICollectionProgress {
  totalGifts: number;
  collectedTypes: number;
  rarityCounts: Record<string, number>;
  nextMilestone?: {
    rarity: string;
    required: number;
    current: number;
    reward: string;
  };
}

interface ICommunityFeed {
  posts: Array<{
    id: string;
    authorUid: string;
    title: string;
    content: string;
    tags: string[];
    likes: number;
    comments: number;
    authorName: string;
    authorAvatar: string;
    createdAt: string;
  }>;
}

interface ICommunityPost {
  id: string;
  title: string;
  content: string;
}

interface ILikeResult {
  liked: boolean;
}

interface IMentorsList {
  mentors: Array<{
    uid: string;
    name: string;
    avatar: string | null;
    role: string;
    expertise: string[];
    verified: boolean;
  }>;
}

interface IMentorshipRequest {
  ok: boolean;
  request: {
    id: string;
    mentorUid: string;
    menteeUid: string;
    goals: string[];
    status: string;
  };
}

async function getIdToken(): Promise<string> {
  // This should be implemented based on the app's auth system
  const token = localStorage.getItem('idToken') || '';
  return token;
}

export async function getApiInit(): Promise<RequestInit> {
  return {
    headers: {
      "Authorization": `Bearer ${await getIdToken()}`
    }
  };
}

// ---------------------------------------------------------------------------
// Types for Ecosystem Expansion Features
// ---------------------------------------------------------------------------

interface Activity {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  ip_address: string;
  user_agent: string | null;
  created_at: string;
}

interface ActivityLogResponse {
  activities: Activity[];
  hasMore: boolean;
  limit: number;
  offset: number;
}

interface DataExport {
  id: string;
  status: "pending" | "processing" | "completed" | "failed";
  format: "json" | "csv";
  size_bytes: number | null;
  file_key: string | null;
  completed_at: string | null;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DataExportManifest {
  exports: DataExport[];
  activeCount: number;
  canRequest: boolean;
}

interface DataExportResponse {
  ok: boolean;
  exportId: string;
  status: string;
}

interface RateLimitUsage {
  uid: string;
  scope: string;
  identifier: string;
  window_start: string;
  requests: number;
  limit: number;
  remaining: number;
  last_reset: string;
  created_at: string;
  updated_at: string;
}

interface UserRateLimitResponse {
  limits: RateLimitUsage[];
  uid: string;
}

interface ApiHealthMetrics {
  totalRequests: number;
  errorCount: number;
  errorRate: number;
  avgResponseTime: number;
  endpoints: string[];
  methods: string[];
  statusCodes: number[];
  endpointStats: Array<{ endpoint: string; avgTime: number }>;
  generatedAt: string;
}

interface SpotlightStats {
  totalImpressions: number;
  uniqueViewers: number;
  profileViews: number;
}

interface SpotlightAnalyticsResponse {
  stats?: SpotlightStats;
  spotlights?: Array<{ id: string; status: string; duration_min: number; impressions: number; taps: number; started_at: string }>;
  periodDays: number;
}

interface SwipeRewindStatsResponse {
  stats: {
    totalUsage: number;
    premiumUsage: number;
    successfullyConsumed: number;
  };
  dailyUsage: Array<{ day: string; count: number }>;
  periodDays: number;
}

interface BusinessNameIdeas {
  tech: string[];
  lifestyle: string[];
  creative: string[];
  professional: string[];
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// New Ecosystem Expansion Features
// ---------------------------------------------------------------------------

export async function getActivityLog(action?: string): Promise<ActivityLogResponse> {
  const url = new URL(getApiUrl("/api/me/activity-log"));
  if (action) url.searchParams.set("action", action);
  
  const response = await fetch(url.toString(), await getApiInit());
  if (!response.ok) throw new Error("Failed to fetch activity log");
  return response.json();
}

export async function requestDataExport(format: "json" | "csv" = "json"): Promise<DataExportResponse> {
  const response = await fetch(getApiUrl("/api/me/data-export"), {
    method: "POST",
    headers: { 
      "Content-Type": "application/json",
      "Authorization": `Bearer ${await getIdToken()}`
    },
    body: JSON.stringify({ format }),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to request data export");
  return response.json();
}

export async function getDataExportManifest(): Promise<DataExportManifest> {
  const response = await fetch(getApiUrl("/api/me/data-export"), { 
    ...await getApiInit(),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch data export manifest");
  return response.json();
}

export async function getUserRateLimits(): Promise<UserRateLimitResponse> {
  const response = await fetch(getApiUrl("/api/me/rate-limits"), { 
    ...await getApiInit(),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch rate limits");
  return response.json();
}

export async function getApiHealth(endpoint?: string): Promise<ApiHealthMetrics> {
  const url = new URL(getApiUrl("/api/health/analytics"));
  if (endpoint) url.searchParams.set("endpoint", endpoint);
  
  const response = await fetch(url.toString(), { 
    ...await getApiInit(),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch API health");
  return response.json();
}

export async function getSpotlightAnalytics(spotlightId?: string): Promise<SpotlightAnalyticsResponse> {
  const url = new URL(getApiUrl("/api/me/spotlight-analytics"));
  if (spotlightId) url.searchParams.set("spotlightId", spotlightId);
  
  const response = await fetch(url.toString(), { 
    ...await getApiInit(),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch spotlight analytics");
  return response.json();
}

export async function getSwipaRewindStats(days: number = 30): Promise<SwipeRewindStatsResponse> {
  const url = new URL(getApiUrl("/api/me/swipe-rewind-stats"));
  url.searchParams.set("days", days.toString());
  
  const response = await fetch(url.toString(), { 
    ...await getApiInit(),
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch swipe rewind stats");
  return response.json();
}

export async function generateBusinessNameIdeas(): Promise<BusinessNameIdeas> {
  const response = await fetch(getApiUrl("/api/me/business-name-ideas"), {
    ...await getApiInit(),
    credentials: "include",
  });
  if (!response.ok) throw new Error("Failed to generate business names");
  return response.json();
}

// ---------------------------------------------------------------------------
// Enhanced API Client with AI Features
// ---------------------------------------------------------------------------

export const api = {
  // Original API methods extended with new features
  getApiUrl,
  
  // AI Features
  ai: {
    getRecommendations: getAICoachRecommendations,
    getPrompt: getConversationPrompt,
    analyzeMatch: analyzeMatch
  },
  
  // Gifts
  gifts: {
    getCatalog: getGiftsCatalog,
    getInventory: getGiftInventory,
    send: sendGift,
    getCollectionProgress: getCollectionProgress
  },
  
  // Community
  community: {
    getFeed: getCommunityFeed,
    createPost: createCommunityPost,
    likePost: likeCommunityPost
  },
  
  // Mentorship
  mentors: {
    find: findMentors,
    request: requestMentorship
  },
  
  // Ecosystem Expansion
  activity: {
    getLog: getActivityLog
  },
  data: {
    requestExport: requestDataExport,
    getExportManifest: getDataExportManifest
  },
  rateLimits: {
    getUser: getUserRateLimits
  },
  health: {
    getApiHealth: getApiHealth
  },
  spotlight: {
    getAnalytics: getSpotlightAnalytics
  },
  misc: {
    getSwipaRewindStats,
    generateBusinessNames: generateBusinessNameIdeas,
  }
};
