/**
 * Meetzo Web - Advanced API Client
 * Centralized typed client for all expanded ecosystem modules:
 * AI Dating Coach, AI Personality, Social Graph, Creator Economy,
 * Predictive Analytics, Relationship Health, Video Calling, Live Streaming,
 * Marketplace, Time Capsules, Travel Mode, Smart Date Planner, Date Debrief,
 * Advanced Gamification, Social Proof, Group Chats.
 */

import { useAppStore } from "@/lib/store";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "https://api.meetzo.online";

export interface ApiError { error: string; status: number; }

function getApiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path.slice(1) : path;
  return `${API_URL}/${cleanPath}`;
}

async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error(error.error || `API request failed: ${response.status}`);
  }
  return response.json();
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  headers?: Record<string, string>
): Promise<T> {
  const token = typeof window !== "undefined" ? useAppStore.getState().idToken : null;
  return handleResponse<T>(await fetch(getApiUrl(path), {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
  }));
}

export const advancedApi = {
  // ---------- AI Dating Coach ----------
  createCoachSession: (body: { session_type: string; topic?: string; context_payload?: Record<string, unknown> }) =>
    request<{ id: string; uid: string; session_type: string; status: string; topic?: string; created_at: string }>(
      "/api/coach/sessions", { method: "POST", body: JSON.stringify(body) }),
  listCoachSessions: (limit?: number) =>
    request<Array<{ id: string; session_type: string; status: string; topic?: string; created_at: string; updated_at?: string; completed_at?: string }>>(
      `/api/coach/sessions${limit ? `?limit=${limit}` : ""}`),
  getCoachSession: (id: string) =>
    request<{ id: string; uid: string; session_type: string; status: string; topic?: string; context_payload: string; ai_response: string; created_at: string; updated_at: string; completed_at?: string }>(`/api/coach/sessions/${id}`),
  submitProfileReview: (body: { session_id: string; overall_score: number; category_scores?: Record<string, unknown>; strengths?: string[]; growth_areas?: string[]; actionable_tips?: string[]; ai_summary?: string }) =>
    request(`/api/coach/profile-review`, { method: "POST", body: JSON.stringify(body) }),
  submitMessageAnalysis: (body: { session_id: string; message_text: string; emotional_tone?: string; attachment_signals?: string[]; improvement_suggestions?: string[]; analysis_payload?: Record<string, unknown> }) =>
    request(`/api/coach/message-analysis`, { method: "POST", body: JSON.stringify(body) }),
  submitDatePrep: (body: { session_id: string; conversation_starters?: string[]; topics_to_explore?: string[]; topics_to_avoid?: string[]; preparation_checklist?: string[]; mindset_reminders?: string[]; safety_plan?: Record<string, unknown> }) =>
    request(`/api/coach/date-prep`, { method: "POST", body: JSON.stringify(body) }),
  submitRelationshipAdvice: (body: { session_id: string; relationship_stage: string; guidance?: string[]; exercises?: string[]; resources?: string[]; follow_up_scheduled_at?: string }) =>
    request(`/api/coach/relationship-advice`, { method: "POST", body: JSON.stringify(body) }),
  submitBreakupSupport: (body: { session_id: string; stage: string; personalized_advice?: string[]; daily_practices?: string[]; warning_signs?: string[]; professional_help_guidance?: string[] }) =>
    request(`/api/coach/breakup-support`, { method: "POST", body: JSON.stringify(body) }),
  submitCoachFeedback: (body: { session_id: string; rating: number; comment?: string }) =>
    request(`/api/coach/feedback`, { method: "POST", body: JSON.stringify(body) }),
  listCoachInsights: (limit?: number, unread?: boolean) =>
    request<Array<{ id: string; insight_type: string; title: string; content: string; strength: string; is_read: number; expires_at?: string; created_at: string }>>(
      `/api/coach/insights?${new URLSearchParams({ limit: String(limit ?? 20), unread: String(unread ?? false) })}`),
  markCoachInsightRead: (id: string) =>
    request(`/api/coach/insights/${id}/read`, { method: "PATCH" }),

  // ---------- AI Personality ----------
  submitPersonalityAssessment: (body: Record<string, unknown>) =>
    request(`/api/personality/assessment`, { method: "POST", body: JSON.stringify(body) }),
  getMyPersonality: () =>
    request(`/api/personality/me`),
  listPersonalityInsights: (limit?: number) =>
    request<Array<{ id: string; insight_type: string; title: string; content: string; strength: string; is_read: number; created_at: string }>>(
      `/api/personality/insights${limit ? `?limit=${limit}` : ""}`),
  getPersonalityCompatibility: (uidB: string) =>
    request<{ id: string; uid_a: string; uid_b: string; personality_score: number; attachment_score: number; love_language_score: number; communication_score: number; conflict_score: number; lifestyle_score: number; values_score: number; total_score: number; confidence: number; created_at: string }>(
      `/api/personality/compatibility/${encodeURIComponent(uidB)}`),
  listPersonalityRecommendations: (limit?: number) =>
    request<Array<{ uid_b: string; total_score: number; confidence: number; created_at: string }>>(
      `/api/personality/recommendations${limit ? `?limit=${limit}` : ""}`),

  // ---------- Social Graph ----------
  sendFriendRequest: (body: { friend_uid: string; connection_type?: string }) =>
    request(`/api/social/friend-request`, { method: "POST", body: JSON.stringify(body) }),
  respondFriendRequest: (id: string, action: "accept" | "decline" | "block") =>
    request(`/api/social/friend-request/${id}/respond`, { method: "POST", body: JSON.stringify({ action }) }),
  listFriends: () =>
    request<Array<{ id: string; uid: string; connection_type: string; status: string; created_at: string }>>(`/api/social/friends`),
  listFriendRequests: () =>
    request<Array<{ id: string; from_uid: string; connection_type: string; status: string; created_at: string }>>(`/api/social/friend-requests`),
  createCircle: (body: Record<string, unknown>) =>
    request(`/api/social/circles`, { method: "POST", body: JSON.stringify(body) }),
  listCircles: () =>
    request<Array<{ id: string; name: string; description?: string; circle_type: string; owner_uid: string; member_count: number; tags: string[]; category?: string; created_at: string; my_role?: string }>>(`/api/social/circles`),
  joinCircle: (id: string) =>
    request(`/api/social/circles/${id}/join`, { method: "POST", body: JSON.stringify({}) }),
  postActivity: (body: Record<string, unknown>) =>
    request(`/api/social/activity`, { method: "POST", body: JSON.stringify(body) }),
  getActivityFeed: (limit?: number) =>
    request(`/api/social/activity${limit ? `?limit=${limit}` : ""}`),
  listFriendRecommendations: (limit?: number) =>
    request<Array<{ uid: string; algorithm: string; score: number; reason: string; created_at: string }>>(
      `/api/social/recommendations${limit ? `?limit=${limit}` : ""}`),
  listGroupActivities: (limit?: number) =>
    request(`/api/social/group-activities${limit ? `?limit=${limit}` : ""}`),
  createGroupActivity: (body: Record<string, unknown>) =>
    request(`/api/social/group-activities`, { method: "POST", body: JSON.stringify(body) }),
  rsvpGroupActivity: (id: string, rsvp_status: string) =>
    request(`/api/social/group-activities/${id}/rsvp`, { method: "POST", body: JSON.stringify({ rsvp_status }) }),

  // ---------- Creator Economy ----------
  listCreators: (params?: { category?: string; limit?: number; offset?: number }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>)}` : "";
    return request(`/api/creators${qs}`);
  },
  getCreator: (id: string) => request(`/api/creators/${id}`),
  createCreatorProfile: (body: { display_name: string; bio?: string; category: string; settings?: Record<string, unknown> }) =>
    request(`/api/creators/profile`, { method: "POST", body: JSON.stringify(body) }),
  listCreatorTiers: (creatorId: string) =>
    request(`/api/creators/${creatorId}/tiers`),
  createCreatorTier: (body: Record<string, unknown>) =>
    request(`/api/creators/tiers`, { method: "POST", body: JSON.stringify(body) }),
  listCreatorContent: (creatorId: string) =>
    request(`/api/creators/${creatorId}/content`),
  createCreatorContent: (body: Record<string, unknown>) =>
    request(`/api/creators/content`, { method: "POST", body: JSON.stringify(body) }),
  subscribeCreator: (body: { creator_id: string; tier_id: string }) =>
    request(`/api/creators/subscribe`, { method: "POST", body: JSON.stringify(body) }),
  tipCreator: (body: { creator_id: string; amount: number; currency?: string; message?: string; is_anonymous?: boolean; content_id?: string }) =>
    request(`/api/creators/tip`, { method: "POST", body: JSON.stringify(body) }),
  listCreatorEarnings: (creatorId: string) =>
    request(`/api/creators/${creatorId}/earnings`),
  getCreatorAnalytics: (creatorId: string) =>
    request(`/api/creators/${creatorId}/analytics`),

  // ---------- Predictive Analytics ----------
  getChurnPrediction: () => request(`/api/analytics/churn`),
  getMatchPrediction: (uidB: string) => request(`/api/analytics/match-prediction/${encodeURIComponent(uidB)}`),
  getRevenueForecast: (period?: string) =>
    request(`/api/analytics/revenue-forecast${period ? `?period=${period}` : ""}`),
  getEngagementPrediction: () => request(`/api/analytics/engagement`),
  getLtvPrediction: () => request(`/api/analytics/ltv`),
  getAbTestPredictions: (experimentId: string) =>
    request(`/api/analytics/ab-test-predictions/${encodeURIComponent(experimentId)}`),
  trackRevenueEvent: (body: { source: string; amount: number; currency?: string }) =>
    request(`/api/analytics/revenue-event`, { method: "POST", body: JSON.stringify(body) }),

  // ---------- Relationship Health ----------
  createCouple: (body: { uid_b: string }) =>
    request(`/api/relationship/couple`, { method: "POST", body: JSON.stringify(body) }),
  listCouples: () =>
    request<Array<{ id: string; uid_a: string; uid_b: string; status: string; started_at: string }>>(`/api/relationship/couples`),
  getCouple: (id: string) => request(`/api/relationship/couple/${id}`),
  submitHealthAssessment: (body: Record<string, unknown>) =>
    request(`/api/relationship/health-assessment`, { method: "POST", body: JSON.stringify(body) }),
  listCoupleHealth: (coupleId: string) =>
    request(`/api/relationship/couple/${encodeURIComponent(coupleId)}/health`),
  logConflict: (body: Record<string, unknown>) =>
    request(`/api/relationship/conflict`, { method: "POST", body: JSON.stringify(body) }),
  intimacyCheckin: (body: Record<string, unknown>) =>
    request(`/api/relationship/intimacy-checkin`, { method: "POST", body: JSON.stringify(body) }),
  createRelationshipGoal: (body: Record<string, unknown>) =>
    request(`/api/relationship/goals`, { method: "POST", body: JSON.stringify(body) }),
  listRelationshipGoals: (coupleId: string) =>
    request(`/api/relationship/couple/${encodeURIComponent(coupleId)}/goals`),
  createCheckinSession: (body: Record<string, unknown>) =>
    request(`/api/relationship/checkin`, { method: "POST", body: JSON.stringify(body) }),
  listRelationshipInsights: (params?: { couple_id?: string; limit?: number }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>)}` : "";
    return request(`/api/relationship/insights${qs}`);
  },
  createRelationshipInsight: (body: Record<string, unknown>) =>
    request(`/api/relationship/insights`, { method: "POST", body: JSON.stringify(body) }),
  markRelationshipInsightRead: (id: string) =>
    request(`/api/relationship/insights/${id}/read`, { method: "PATCH" }),

  // ---------- Video Calling ----------
  initiateCall: (body: { callee_uid: string; call_type?: string }) =>
    request(`/api/calls/initiate`, { method: "POST", body: JSON.stringify(body) }),
  getTurnCredentials: () => request(`/api/calls/turn-credentials`),
  updateCallStatus: (callId: string, body: { status: string; duration_seconds?: number; quality_score?: number }) =>
    request(`/api/calls/${encodeURIComponent(callId)}/status`, { method: "PATCH", body: JSON.stringify(body) }),
  listCallHistory: (limit?: number) =>
    request(`/api/calls/history${limit ? `?limit=${limit}` : ""}`),
  postCallQuality: (callId: string, body: Record<string, unknown>) =>
    request(`/api/calls/${encodeURIComponent(callId)}/quality`, { method: "POST", body: JSON.stringify(body) }),
  addCallParticipant: (callId: string, body: { participant_uid: string }) =>
    request(`/api/calls/${encodeURIComponent(callId)}/participants`, { method: "POST", body: JSON.stringify(body) }),
  listCallParticipants: (callId: string) =>
    request(`/api/calls/${encodeURIComponent(callId)}/participants`),

  // ---------- Live Streaming ----------
  listLiveStreams: (params?: { status?: string; limit?: number }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>)}` : "";
    return request(`/api/live/streams${qs}`);
  },
  getLiveStream: (id: string) => request(`/api/live/streams/${id}`),
  startLiveStream: (body: { title: string; description?: string; category?: string; is_private?: boolean }) =>
    request(`/api/live/streams`, { method: "POST", body: JSON.stringify(body) }),
  goLive: (id: string) => request(`/api/live/streams/${encodeURIComponent(id)}/go-live`, { method: "PATCH" }),
  endLiveStream: (id: string) => request(`/api/live/streams/${encodeURIComponent(id)}/end`, { method: "PATCH" }),
  listStreamChat: (id: string, limit?: number) =>
    request(`/api/live/streams/${encodeURIComponent(id)}/chat${limit ? `?limit=${limit}` : ""}`),
  sendStreamChat: (id: string, body: { message: string }) =>
    request(`/api/live/streams/${encodeURIComponent(id)}/chat`, { method: "POST", body: JSON.stringify(body) }),
  sendStreamGift: (id: string, body: { gift_type: string; amount: number; message?: string }) =>
    request(`/api/live/streams/${encodeURIComponent(id)}/gifts`, { method: "POST", body: JSON.stringify(body) }),
  listStreamViewers: (id: string) =>
    request(`/api/live/streams/${encodeURIComponent(id)}/viewers`),
  joinStreamViewer: (id: string) =>
    request(`/api/live/streams/${encodeURIComponent(id)}/viewers`, { method: "POST", body: JSON.stringify({}) }),

  // ---------- Marketplace ----------
  listMarketplaceListings: (params?: { category?: string; status?: string; limit?: number; offset?: number }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>)}` : "";
    return request(`/api/marketplace/listings${qs}`);
  },
  getMarketplaceListing: (id: string) => request(`/api/marketplace/listings/${id}`),
  createMarketplaceListing: (body: Record<string, unknown>) =>
    request(`/api/marketplace/listings`, { method: "POST", body: JSON.stringify(body) }),
  updateMarketplaceListing: (id: string, body: Record<string, unknown>) =>
    request(`/api/marketplace/listings/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMarketplaceListing: (id: string) =>
    request(`/api/marketplace/listings/${id}`, { method: "DELETE" }),
  listMyMarketplaceListings: () =>
    request(`/api/marketplace/my-listings`),
  createMarketplaceOrder: (body: { listing_id: string; quantity?: number; shipping_address?: Record<string, unknown> }) =>
    request(`/api/marketplace/orders`, { method: "POST", body: JSON.stringify(body) }),
  listMyOrders: () =>
    request(`/api/marketplace/my-orders`),
  listMySales: () =>
    request(`/api/marketplace/my-sales`),
  updateMarketplaceOrder: (id: string, body: { status?: string; tracking_number?: string }) =>
    request(`/api/marketplace/orders/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  createMarketplaceReview: (body: { order_id: string; rating: number; comment?: string }) =>
    request(`/api/marketplace/reviews`, { method: "POST", body: JSON.stringify(body) }),

  // ---------- Time Capsules ----------
  listTimeCapsules: (limit?: number) =>
    request(`/api/capsules${limit ? `?limit=${limit}` : ""}`),
  getTimeCapsule: (id: string) => request(`/api/capsules/${id}`),
  createTimeCapsule: (body: Record<string, unknown>) =>
    request(`/api/capsules`, { method: "POST", body: JSON.stringify(body) }),
  openTimeCapsule: (id: string) =>
    request(`/api/capsules/${id}/open`, { method: "POST", body: JSON.stringify({}) }),
  listPublicTimeCapsules: (limit?: number) =>
    request(`/api/capsules/public${limit ? `?limit=${limit}` : ""}`),
  deleteTimeCapsule: (id: string) =>
    request(`/api/capsules/${id}`, { method: "DELETE" }),

  // ---------- Travel Mode ----------
  getTravelProfile: () => request(`/api/travel/profile`),
  setTravelProfile: (body: Record<string, unknown>) =>
    request(`/api/travel/profile`, { method: "POST", body: JSON.stringify(body) }),
  listTravelTrips: () =>
    request(`/api/travel/trips`),
  createTravelTrip: (body: Record<string, unknown>) =>
    request(`/api/travel/trips`, { method: "POST", body: JSON.stringify(body) }),
  getTravelTrip: (id: string) => request(`/api/travel/trips/${id}`),
  listTripAlerts: (tripId: string) =>
    request(`/api/travel/trips/${encodeURIComponent(tripId)}/alerts`),
  createTripAlert: (tripId: string, body: Record<string, unknown>) =>
    request(`/api/travel/trips/${encodeURIComponent(tripId)}/alerts`, { method: "POST", body: JSON.stringify(body) }),
  markTripAlertRead: (id: string) =>
    request(`/api/travel/alerts/${id}/read`, { method: "PATCH" }),

  // ---------- Smart Date Planner ----------
  listDatePlans: () =>
    request(`/api/dates/plans`),
  getDatePlan: (id: string) => request(`/api/dates/plans/${id}`),
  createDatePlan: (body: Record<string, unknown>) =>
    request(`/api/dates/plans`, { method: "POST", body: JSON.stringify(body) }),
  respondDatePlan: (id: string, accept: boolean) =>
    request(`/api/dates/plans/${id}/respond`, { method: "POST", body: JSON.stringify({ accept }) }),
  updateDatePlan: (id: string, body: Record<string, unknown>) =>
    request(`/api/dates/plans/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  listDateVenues: (params?: { city?: string; venue_type?: string; limit?: number }) => {
    const qs = params ? `?${new URLSearchParams(params as Record<string, string>)}` : "";
    return request(`/api/dates/venues${qs}`);
  },
  createDateVenue: (body: Record<string, unknown>) =>
    request(`/api/dates/venues`, { method: "POST", body: JSON.stringify(body) }),

  // ---------- Date Debrief ----------
  listDateDebriefs: () =>
    request(`/api/dates/debriefs`),
  getDateDebrief: (id: string) => request(`/api/dates/debriefs/${id}`),
  submitDateDebrief: (body: Record<string, unknown>) =>
    request(`/api/dates/debriefs`, { method: "POST", body: JSON.stringify(body) }),
  listDateDebriefsAboutMe: () =>
    request(`/api/dates/debriefs/about-me`),
  getDateDebriefStats: () =>
    request(`/api/dates/debriefs/stats`),

  // ---------- Advanced Gamification ----------
  listGamificationBadges: () =>
    request(`/api/gamification/badges`),
  listMyBadges: () =>
    request(`/api/gamification/badges/me`),
  awardBadge: (body: { badge_id: string }) =>
    request(`/api/gamification/badges/award`, { method: "POST", body: JSON.stringify(body) }),
  getGamificationLevel: () =>
    request(`/api/gamification/level`),
  addGamificationPoints: (body: { points: number }) =>
    request(`/api/gamification/points`, { method: "POST", body: JSON.stringify(body) }),
  listStreaks: () =>
    request(`/api/gamification/streaks`),
  updateStreak: (body: { streak_type: string }) =>
    request(`/api/gamification/streaks`, { method: "POST", body: JSON.stringify(body) }),
  listChallenges: () =>
    request(`/api/gamification/challenges`),
  joinChallenge: (id: string) =>
    request(`/api/gamification/challenges/${encodeURIComponent(id)}/join`, { method: "POST", body: JSON.stringify({}) }),
  listMyChallenges: () =>
    request(`/api/gamification/challenges/me`),

  // ---------- Social Proof ----------
  recordProfileView: (body: { profile_uid: string; viewer_uid?: string; view_type?: string; source?: string }) =>
    request(`/api/social-proof/profile-views`, { method: "POST", body: JSON.stringify(body) }),
  listProfileViews: (limit?: number) =>
    request(`/api/social-proof/profile-views${limit ? `?limit=${limit}` : ""}`),
  getProfileStats: () =>
    request(`/api/social-proof/profile-stats`),
  listSpotlightFeatures: (limit?: number) =>
    request(`/api/social-proof/spotlight${limit ? `?limit=${limit}` : ""}`),
  listMySpotlightFeatures: () =>
    request(`/api/social-proof/spotlight/me`),
  createSpotlightFeature: (body: Record<string, unknown>) =>
    request(`/api/social-proof/spotlight`, { method: "POST", body: JSON.stringify(body) }),
  tapSpotlightFeature: (id: string) =>
    request(`/api/social-proof/spotlight/${id}/tap`, { method: "POST", body: JSON.stringify({}) }),
  listSocialProofSignals: () =>
    request(`/api/social-proof/signals`),
  createSocialProofSignal: (body: Record<string, unknown>) =>
    request(`/api/social-proof/signals`, { method: "POST", body: JSON.stringify(body) }),
  listSpotlightAnalytics: (featureId: string) =>
    request(`/api/social-proof/spotlight/${encodeURIComponent(featureId)}/analytics`),

  // ---------- Group Chats ----------
  listGroupChats: () =>
    request(`/api/group-chats`),
  getGroupChat: (id: string) => request(`/api/group-chats/${id}`),
  createGroupChat: (body: Record<string, unknown>) =>
    request(`/api/group-chats`, { method: "POST", body: JSON.stringify(body) }),
  listGroupChatMembers: (id: string) =>
    request(`/api/group-chats/${encodeURIComponent(id)}/members`),
  addGroupChatMember: (id: string, body: { member_uid: string; role?: string }) =>
    request(`/api/group-chats/${encodeURIComponent(id)}/members`, { method: "POST", body: JSON.stringify(body) }),
  leaveGroupChat: (id: string) =>
    request(`/api/group-chats/${encodeURIComponent(id)}/leave`, { method: "POST", body: JSON.stringify({}) }),
  createGroupCollab: (id: string, body: { collab_type: string }) =>
    request(`/api/group-chats/${encodeURIComponent(id)}/collab`, { method: "POST", body: JSON.stringify(body) }),
  listGroupCollabs: (id: string) =>
    request(`/api/group-chats/${encodeURIComponent(id)}/collab`),
  getPresence: () =>
    request(`/api/presence`),
  setPresence: (body: { status?: string; current_activity?: string; current_group_id?: string }) =>
    request(`/api/presence`, { method: "POST", body: JSON.stringify(body) }),
};
