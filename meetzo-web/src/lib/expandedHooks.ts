/**
 * Meetzo Web - Expanded Ecosystem React Hooks
 * React Query hooks wrapping all expanded API modules.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { advancedApi } from "./expandedApi";

// ---------- AI Dating Coach ----------
export function useCoachSessions(limit?: number) {
  return useQuery({
    queryKey: ["coachSessions", limit],
    queryFn: () => advancedApi.listCoachSessions(limit),
  });
}
export function useCoachSession(id: string) {
  return useQuery({
    queryKey: ["coachSession", id],
    queryFn: () => advancedApi.getCoachSession(id),
    enabled: !!id,
  });
}
export function useCreateCoachSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCoachSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coachSessions"] }),
  });
}
export function useSubmitProfileReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.submitProfileReview,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coachSessions"] }),
  });
}
export function useSubmitMessageAnalysis() {
  return useMutation({ mutationFn: advancedApi.submitMessageAnalysis });
}
export function useSubmitDatePrep() {
  return useMutation({ mutationFn: advancedApi.submitDatePrep });
}
export function useSubmitRelationshipAdvice() {
  return useMutation({ mutationFn: advancedApi.submitRelationshipAdvice });
}
export function useSubmitBreakupSupport() {
  return useMutation({ mutationFn: advancedApi.submitBreakupSupport });
}
export function useSubmitCoachFeedback() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.submitCoachFeedback,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coachSessions"] }),
  });
}
export function useCoachInsights(limit?: number, unread?: boolean) {
  return useQuery({
    queryKey: ["coachInsights", limit, unread],
    queryFn: () => advancedApi.listCoachInsights(limit, unread),
  });
}
type CoachInsight = Awaited<ReturnType<typeof advancedApi.listCoachInsights>>[number];

export function useMarkCoachInsightRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.markCoachInsightRead,
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["coachInsights"] });
      const previous = qc.getQueryData<CoachInsight[]>(["coachInsights"]);
      qc.setQueryData(["coachInsights"], (old: CoachInsight[] | undefined) =>
        old?.map((i) => i.id === id ? { ...i, is_read: 1 } : i)
      );
      return { previous };
    },
    onError: (_err, id, ctx) => {
      qc.setQueryData(["coachInsights"], ctx?.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["coachInsights"] }),
  });
}

// ---------- AI Personality ----------
export function usePersonalityAssessment(body: Record<string, unknown>) {
  return useMutation({ mutationFn: () => advancedApi.submitPersonalityAssessment(body) });
}
export function useMyPersonality() {
  return useQuery({ queryKey: ["myPersonality"], queryFn: () => advancedApi.getMyPersonality() });
}
export function usePersonalityInsights(limit?: number) {
  return useQuery({
    queryKey: ["personalityInsights", limit],
    queryFn: () => advancedApi.listPersonalityInsights(limit),
  });
}
export function usePersonalityCompatibility(uidB: string) {
  return useQuery({
    queryKey: ["personalityCompatibility", uidB],
    queryFn: () => advancedApi.getPersonalityCompatibility(uidB),
    enabled: !!uidB,
  });
}
export function usePersonalityRecommendations(limit?: number) {
  return useQuery({
    queryKey: ["personalityRecommendations", limit],
    queryFn: () => advancedApi.listPersonalityRecommendations(limit),
  });
}

// ---------- Social Graph ----------
export function useFriends() {
  return useQuery({ queryKey: ["friends"], queryFn: () => advancedApi.listFriends() });
}
export function useFriendRequests() {
  return useQuery({ queryKey: ["friendRequests"], queryFn: () => advancedApi.listFriendRequests() });
}
export function useSendFriendRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.sendFriendRequest,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["friends"] });
      qc.invalidateQueries({ queryKey: ["friendRequests"] });
    },
  });
}
export function useRespondFriendRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: "accept" | "decline" | "block" }) =>
      advancedApi.respondFriendRequest(id, action),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["friends"] });
      qc.invalidateQueries({ queryKey: ["friendRequests"] });
    },
  });
}
export function useCircles() {
  return useQuery({ queryKey: ["circles"], queryFn: () => advancedApi.listCircles() });
}
export function useCreateCircle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCircle,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["circles"] }),
  });
}
export function useJoinCircle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.joinCircle,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["circles"] }),
  });
}
export function useActivityFeed(limit?: number) {
  return useQuery({
    queryKey: ["activityFeed", limit],
    queryFn: () => advancedApi.getActivityFeed(limit),
  });
}
export function usePostActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.postActivity,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["activityFeed"] }),
  });
}
export function useFriendRecommendations(limit?: number) {
  return useQuery({
    queryKey: ["friendRecommendations", limit],
    queryFn: () => advancedApi.listFriendRecommendations(limit),
  });
}
export function useGroupActivities(limit?: number) {
  return useQuery({
    queryKey: ["groupActivities", limit],
    queryFn: () => advancedApi.listGroupActivities(limit),
  });
}
export function useCreateGroupActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createGroupActivity,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groupActivities"] }),
  });
}
export function useRsvpGroupActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, rsvp_status }: { id: string; rsvp_status: string }) =>
      advancedApi.rsvpGroupActivity(id, rsvp_status),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groupActivities"] }),
  });
}

// ---------- Creator Economy ----------
export function useCreators(params?: { category?: string; limit?: number; offset?: number }) {
  return useQuery({
    queryKey: ["creators", params],
    queryFn: () => advancedApi.listCreators(params),
  });
}
export function useCreator(id: string) {
  return useQuery({ queryKey: ["creator", id], queryFn: () => advancedApi.getCreator(id), enabled: !!id });
}
export function useCreateCreatorProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCreatorProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["creators"] }),
  });
}
export function useCreatorTiers(creatorId: string) {
  return useQuery({
    queryKey: ["creatorTiers", creatorId],
    queryFn: () => advancedApi.listCreatorTiers(creatorId),
    enabled: !!creatorId,
  });
}
export function useCreateCreatorTier() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCreatorTier,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["creators"] }),
  });
}
export function useCreatorContent(creatorId: string) {
  return useQuery({
    queryKey: ["creatorContent", creatorId],
    queryFn: () => advancedApi.listCreatorContent(creatorId),
    enabled: !!creatorId,
  });
}
export function useCreateCreatorContent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCreatorContent,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["creatorContent"] }),
  });
}
export function useSubscribeCreator() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.subscribeCreator,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["creators"] });
      qc.invalidateQueries({ queryKey: ["creatorContent"] });
    },
  });
}
export function useTipCreator() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.tipCreator,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["creators"] }),
  });
}

// ---------- Predictive Analytics ----------
export function useChurnPrediction() {
  return useQuery({ queryKey: ["churnPrediction"], queryFn: () => advancedApi.getChurnPrediction() });
}
export function useMatchPrediction(uidB: string) {
  return useQuery({
    queryKey: ["matchPrediction", uidB],
    queryFn: () => advancedApi.getMatchPrediction(uidB),
    enabled: !!uidB,
  });
}
export function useRevenueForecast(period?: string) {
  return useQuery({
    queryKey: ["revenueForecast", period],
    queryFn: () => advancedApi.getRevenueForecast(period),
  });
}
export function useEngagementPrediction() {
  return useQuery({ queryKey: ["engagementPrediction"], queryFn: () => advancedApi.getEngagementPrediction() });
}
export function useLtvPrediction() {
  return useQuery({ queryKey: ["ltvPrediction"], queryFn: () => advancedApi.getLtvPrediction() });
}
export function useTrackRevenueEvent() {
  return useMutation({ mutationFn: advancedApi.trackRevenueEvent });
}
