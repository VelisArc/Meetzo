import { getValidAccessToken, refreshAccessToken } from "./session";
import { getClientPlatform, getDeviceId } from "./device";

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

async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const buildHeaders = async (): Promise<Record<string, string>> => {
    const token = await getValidAccessToken();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined),
      "x-meetzo-platform": getClientPlatform(),
    };
    const deviceId = getDeviceId();
    if (deviceId) headers["x-meetzo-device-id"] = deviceId;
    if (token) headers["Authorization"] = `Bearer ${token}`;
    if (typeof init.body === "string" && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    return headers;
  };

  let response = await fetch(getApiUrl(path), {
    ...init,
    headers: await buildHeaders(),
    credentials: "include",
  });

  if (response.status === 401) {
    const refreshed = await refreshAccessToken().catch(() => null);
    if (refreshed) {
      response = await fetch(getApiUrl(path), {
        ...init,
        headers: await buildHeaders(),
        credentials: "include",
      });
    }
  }

  return response;
}

async function readJsonOrThrow<T>(response: Response, fallbackMessage: string): Promise<T> {
  if (!response.ok) {
    const payload = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(payload.error || fallbackMessage);
  }
  return response.json() as Promise<T>;
}

// ---------------------------------------------------------------------------
// AI-Powered Features
// ---------------------------------------------------------------------------

export async function getAICoachRecommendations(): Promise<AICoachRecommendations> {
  const response = await authFetch("/api/insights", { method: "GET" });
  const data = await readJsonOrThrow<{
    recommendations?: AICoachRecommendations["recommendations"];
    suggestions?: Array<{
      id?: string;
      type?: string;
      title?: string;
      description?: string;
      action?: string;
      priority?: number;
      confidence?: number;
    }>;
  }>(response, "Failed to load AI coach recommendations");

  if (Array.isArray(data.recommendations)) {
    return { recommendations: data.recommendations };
  }

  return {
    recommendations: (data.suggestions || []).map((item, index) => ({
      id: item.id || `insight-${index}`,
      type: item.type || "insight",
      title: item.title || "Coaching insight",
      description: item.description || "",
      action: item.action || "Explore",
      priority: typeof item.priority === "number" ? item.priority : Math.round((item.confidence ?? 0.5) * 10),
    })),
  };
}

export async function getConversationPrompt(matchId: string, type?: 'question' | 'topic' | 'activity'): Promise<AConversationPrompt> {
  const types = type === 'question' ? ['question'] : type === 'topic' ? ['shared_interest'] : type === 'activity' ? ['situational', 'playful'] : undefined;
  const response = await authFetch("/api/ai/conversation-starters", {
    method: "POST",
    body: JSON.stringify({ matchId, count: 1, types }),
  });
  const data = await readJsonOrThrow<{ starters?: Array<{ id: string; type: string; text: string }> }>(
    response,
    "Failed to get conversation prompt"
  );
  const starter = data.starters?.[0];
  if (!starter) throw new Error("No conversation prompt is available for this match");
  return { id: starter.id, type: starter.type, title: starter.text, description: starter.text };
}

export async function analyzeMatch(matchId: string): Promise<IMatchAnalysis> {
  const response = await authFetch(`/api/ai/analyze?matchId=${encodeURIComponent(matchId)}`, {
    method: "GET",
  });
  return readJsonOrThrow<IMatchAnalysis>(response, "Failed to analyze match");
}

// ---------------------------------------------------------------------------
// Virtual Gifts Features
// ---------------------------------------------------------------------------

export async function getGiftsCatalog(category?: string): Promise<IGiftsCatalog> {
  const params = category ? `?category=${encodeURIComponent(category)}` : "";
  const response = await authFetch(`/api/gifts${params}`, { method: "GET" });
  return readJsonOrThrow<IGiftsCatalog>(response, "Failed to load virtual gifts");
}

export async function getGiftInventory(): Promise<IGiftInventory> {
  const response = await authFetch("/api/gifts/inventory", { method: "GET" });
  return readJsonOrThrow<IGiftInventory>(response, "Failed to load gift inventory");
}

export async function sendGift(toUid: string, giftId: string, matchId?: string, message?: string): Promise<IGiftSendResult> {
  const body: Record<string, unknown> = { toUid, giftId };
  if (matchId) body.matchId = matchId;
  if (message) body.message = message;

  const response = await authFetch("/api/gifts/send", {
    method: "POST",
    body: JSON.stringify(body),
  });
  const data = await readJsonOrThrow<IGiftSendResult & { transactionId?: string }>(response, "Failed to send gift");
  return {
    ...data,
    id: data.id || data.transactionId || "",
  };
}

export async function getCollectionProgress(): Promise<ICollectionProgress> {
  const response = await authFetch("/api/gifts/collection", { method: "GET" });
  return readJsonOrThrow<ICollectionProgress>(response, "Failed to load gift collection");
}

// ---------------------------------------------------------------------------
// Community Features
// ---------------------------------------------------------------------------

export async function getCommunityFeed(limit?: number, tag?: string): Promise<ICommunityFeed> {
  const params = new URLSearchParams();
  if (limit) params.set("limit", String(limit));
  if (tag) params.set("tag", tag);

  const query = params.toString();
  const response = await authFetch(`/api/community/feed${query ? `?${query}` : ""}`, { method: "GET" });
  return readJsonOrThrow<ICommunityFeed>(response, "Failed to load community feed");
}

export async function createCommunityPost(title: string, content: string, tags?: string[]): Promise<ICommunityPost> {
  const response = await authFetch("/api/community/post", {
    method: "POST",
    body: JSON.stringify({ title, content, tags }),
  });
  const data = await readJsonOrThrow<ICommunityPost | { post: ICommunityPost }>(
    response,
    "Failed to create community post"
  );
  if ("post" in data) return data.post;
  return data;
}

export async function likeCommunityPost(postId: string): Promise<ILikeResult> {
  const response = await authFetch(`/api/community/post/${encodeURIComponent(postId)}/like`, {
    method: "POST",
  });
  return readJsonOrThrow<ILikeResult>(response, "Failed to update post like");
}

export async function findMentors(specialty?: string): Promise<IMentorsList> {
  const params = specialty ? `?specialty=${encodeURIComponent(specialty)}` : "";
  const response = await authFetch(`/api/mentors${params}`, { method: "GET" });
  const data = await readJsonOrThrow<{
    mentors?: Array<{
      uid: string;
      name: string | null;
      avatar: string | null;
      role?: string;
      specialty?: string[];
      expertise?: string[];
      verified?: boolean;
      verificationBadge?: boolean;
      rating?: number;
      reviews?: number;
      availability?: string;
      bio?: string | null;
    }>;
  }>(response, "Failed to find mentors");
  return {
    mentors: (data.mentors || []).map((m) => ({
      uid: m.uid,
      name: m.name || "Mentor",
      avatar: m.avatar || null,
      role: m.role || "mentor",
      expertise: m.expertise || m.specialty || [],
      verified: Boolean(m.verified ?? m.verificationBadge),
    })),
  };
}

export async function requestMentorship(mentorUid: string, goals?: string[]): Promise<IMentorshipRequest> {
  const response = await authFetch("/api/mentorship/request", {
    method: "POST",
    body: JSON.stringify({ mentorUid, goals }),
  });
  return readJsonOrThrow<IMentorshipRequest>(response, "Failed to request mentorship");
}

export async function listMentorshipRequests(): Promise<IMentorshipRequestsResponse> {
  const response = await authFetch("/api/mentorship/requests", { method: "GET" });
  return readJsonOrThrow<IMentorshipRequestsResponse>(response, "Failed to load mentorship requests");
}

export async function acceptMentorship(id: string): Promise<{ accepted: boolean }> {
  const response = await authFetch(`/api/mentorship/${encodeURIComponent(id)}/accept`, { method: "POST" });
  return readJsonOrThrow<{ accepted: boolean }>(response, "Failed to accept mentorship request");
}

export async function completeMentorship(id: string): Promise<{ completed: boolean }> {
  const response = await authFetch(`/api/mentorship/${encodeURIComponent(id)}/complete`, { method: "POST" });
  return readJsonOrThrow<{ completed: boolean }>(response, "Failed to complete mentorship");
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

interface IMentorshipRequestsResponse {
  requests: Array<{
    id: string;
    mentorUid: string;
    menteeUid: string;
    matchId: string | null;
    goals: string[];
    status: string;
    startDate: string | null;
    endDate: string | null;
    createdAt: string;
  }>;
}

async function getIdToken(): Promise<string> {
  return (await getValidAccessToken()) || "";
}

export async function getApiInit(): Promise<RequestInit> {
  const token = await getIdToken();
  const deviceId = getDeviceId();
  const headers: Record<string, string> = {
    "x-meetzo-platform": getClientPlatform(),
  };
  if (deviceId) headers["x-meetzo-device-id"] = deviceId;
  if (token) headers["Authorization"] = `Bearer ${token}`;
  return {
    headers,
    credentials: "include",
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
  const query = action ? `?action=${encodeURIComponent(action)}` : "";
  const response = await authFetch(`/api/me/activity-log${query}`, { method: "GET" });
  return readJsonOrThrow<ActivityLogResponse>(response, "Failed to fetch activity log");
}

export async function requestDataExport(format: "json" | "csv" = "json"): Promise<DataExportResponse> {
  const response = await authFetch("/api/me/data-export", {
    method: "POST",
    body: JSON.stringify({ format }),
  });
  return readJsonOrThrow<DataExportResponse>(response, "Failed to request data export");
}

export async function getDataExportManifest(): Promise<DataExportManifest> {
  const response = await authFetch("/api/me/data-export", { method: "GET" });
  return readJsonOrThrow<DataExportManifest>(response, "Failed to fetch data export manifest");
}

export async function getUserRateLimits(): Promise<UserRateLimitResponse> {
  const response = await authFetch("/api/me/rate-limits", { method: "GET" });
  return readJsonOrThrow<UserRateLimitResponse>(response, "Failed to fetch rate limits");
}

export async function getApiHealth(endpoint?: string): Promise<ApiHealthMetrics> {
  const query = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : "";
  const response = await authFetch(`/api/health/analytics${query}`, { method: "GET" });
  return readJsonOrThrow<ApiHealthMetrics>(response, "Failed to fetch API health");
}

export async function getSpotlightAnalytics(spotlightId?: string): Promise<SpotlightAnalyticsResponse> {
  const query = spotlightId ? `?spotlightId=${encodeURIComponent(spotlightId)}` : "";
  const response = await authFetch(`/api/me/spotlight-analytics${query}`, { method: "GET" });
  return readJsonOrThrow<SpotlightAnalyticsResponse>(response, "Failed to fetch spotlight analytics");
}

export async function getSwipaRewindStats(days: number = 30): Promise<SwipeRewindStatsResponse> {
  const response = await authFetch(`/api/me/swipe-rewind-stats?days=${encodeURIComponent(String(days))}`, { method: "GET" });
  return readJsonOrThrow<SwipeRewindStatsResponse>(response, "Failed to fetch swipe rewind stats");
}

export async function generateBusinessNameIdeas(): Promise<BusinessNameIdeas> {
  const response = await authFetch("/api/me/business-name-ideas", { method: "GET" });
  return readJsonOrThrow<BusinessNameIdeas>(response, "Failed to generate business names");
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
    request: requestMentorship,
    listRequests: listMentorshipRequests,
    accept: acceptMentorship,
    complete: completeMentorship,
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
