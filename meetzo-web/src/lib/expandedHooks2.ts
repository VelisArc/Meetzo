/**
 * Meetzo Web - Expanded Ecosystem React Hooks (part 2)
 * Relationship Health, Video Calling, Live Streaming, Marketplace,
 * Time Capsules, Travel Mode, Smart Date Planner, Date Debrief,
 * Advanced Gamification, Social Proof, Group Chats.
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { advancedApi } from "./expandedApi";

// ---------- Relationship Health ----------
export function useCouples() {
  return useQuery({ queryKey: ["couples"], queryFn: () => advancedApi.listCouples() });
}
export function useCouple(id: string) {
  return useQuery({ queryKey: ["couple", id], queryFn: () => advancedApi.getCouple(id), enabled: !!id });
}
export function useCreateCouple() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCouple,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["couples"] }),
  });
}
export function useHealthAssessment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.submitHealthAssessment,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coupleHealth"] }),
  });
}
export function useCoupleHealth(coupleId: string) {
  return useQuery({
    queryKey: ["coupleHealth", coupleId],
    queryFn: () => advancedApi.listCoupleHealth(coupleId),
    enabled: !!coupleId,
  });
}
export function useLogConflict() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.logConflict,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coupleHealth"] }),
  });
}
export function useIntimacyCheckin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.intimacyCheckin,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["coupleHealth"] }),
  });
}
export function useCreateRelationshipGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createRelationshipGoal,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["relationshipGoals"] }),
  });
}
export function useRelationshipGoals(coupleId: string) {
  return useQuery({
    queryKey: ["relationshipGoals", coupleId],
    queryFn: () => advancedApi.listRelationshipGoals(coupleId),
    enabled: !!coupleId,
  });
}
export function useCreateCheckinSession() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createCheckinSession,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["checkinSessions"] }),
  });
}
export function useRelationshipInsights(params?: { couple_id?: string; limit?: number }) {
  return useQuery({
    queryKey: ["relationshipInsights", params],
    queryFn: () => advancedApi.listRelationshipInsights(params),
  });
}
export function useCreateRelationshipInsight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createRelationshipInsight,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["relationshipInsights"] }),
  });
}
export function useMarkRelationshipInsightRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.markRelationshipInsightRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["relationshipInsights"] }),
  });
}

// ---------- Video Calling ----------
export function useInitiateCall() {
  return useMutation({ mutationFn: advancedApi.initiateCall });
}
export function useTurnCredentials() {
  return useQuery({ queryKey: ["turnCredentials"], queryFn: () => advancedApi.getTurnCredentials() });
}
export function useUpdateCallStatus() {
  return useMutation({ mutationFn: ({ callId, body }: { callId: string; body: { status: string; duration_seconds?: number; quality_score?: number } }) =>
    advancedApi.updateCallStatus(callId, body) });
}
export function useCallHistory(limit?: number) {
  return useQuery({
    queryKey: ["callHistory", limit],
    queryFn: () => advancedApi.listCallHistory(limit),
  });
}
export function usePostCallQuality() {
  return useMutation({ mutationFn: ({ callId, body }: { callId: string; body: Record<string, unknown> }) =>
    advancedApi.postCallQuality(callId, body) });
}
export function useAddCallParticipant() {
  return useMutation({ mutationFn: ({ callId, body }: { callId: string; body: { participant_uid: string } }) =>
    advancedApi.addCallParticipant(callId, body) });
}
export function useCallParticipants(callId: string) {
  return useQuery({
    queryKey: ["callParticipants", callId],
    queryFn: () => advancedApi.listCallParticipants(callId),
    enabled: !!callId,
  });
}

// ---------- Live Streaming ----------
export function useLiveStreams(params?: { status?: string; limit?: number }) {
  return useQuery({
    queryKey: ["liveStreams", params],
    queryFn: () => advancedApi.listLiveStreams(params),
  });
}
export function useLiveStream(id: string) {
  return useQuery({ queryKey: ["liveStream", id], queryFn: () => advancedApi.getLiveStream(id), enabled: !!id });
}
export function useStartLiveStream() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.startLiveStream,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["liveStreams"] }),
  });
}
export function useGoLive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.goLive,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["liveStreams"] }),
  });
}
export function useEndLiveStream() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.endLiveStream,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["liveStreams"] }),
  });
}
export function useStreamChat(id: string, limit?: number) {
  return useQuery({
    queryKey: ["streamChat", id, limit],
    queryFn: () => advancedApi.listStreamChat(id, limit),
    enabled: !!id,
  });
}
export function useSendStreamChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { message: string } }) =>
      advancedApi.sendStreamChat(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["streamChat"] }),
  });
}
export function useSendStreamGift() {
  return useMutation({ mutationFn: ({ id, body }: { id: string; body: { gift_type: string; amount: number; message?: string } }) =>
    advancedApi.sendStreamGift(id, body) });
}
export function useStreamViewers(id: string) {
  return useQuery({
    queryKey: ["streamViewers", id],
    queryFn: () => advancedApi.listStreamViewers(id),
    enabled: !!id,
  });
}
export function useJoinStreamViewer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.joinStreamViewer,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["streamViewers"] }),
  });
}

// ---------- Marketplace ----------
export function useMarketplaceListings(params?: { category?: string; status?: string; limit?: number; offset?: number }) {
  return useQuery({
    queryKey: ["marketplaceListings", params],
    queryFn: () => advancedApi.listMarketplaceListings(params),
  });
}
export function useMarketplaceListing(id: string) {
  return useQuery({ queryKey: ["marketplaceListing", id], queryFn: () => advancedApi.getMarketplaceListing(id), enabled: !!id });
}
export function useCreateMarketplaceListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createMarketplaceListing,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["marketplaceListings"] }),
  });
}
export function useUpdateMarketplaceListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      advancedApi.updateMarketplaceListing(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["marketplaceListings"] }),
  });
}
export function useDeleteMarketplaceListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.deleteMarketplaceListing,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["marketplaceListings"] }),
  });
}
export function useMyMarketplaceListings() {
  return useQuery({ queryKey: ["myMarketplaceListings"], queryFn: () => advancedApi.listMyMarketplaceListings() });
}
export function useCreateMarketplaceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createMarketplaceOrder,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["myOrders"] }),
  });
}
export function useMyOrders() {
  return useQuery({ queryKey: ["myOrders"], queryFn: () => advancedApi.listMyOrders() });
}
export function useMySales() {
  return useQuery({ queryKey: ["mySales"], queryFn: () => advancedApi.listMySales() });
}
export function useUpdateMarketplaceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      advancedApi.updateMarketplaceOrder(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["myOrders"] });
      qc.invalidateQueries({ queryKey: ["mySales"] });
    },
  });
}
export function useCreateMarketplaceReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createMarketplaceReview,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["myOrders"] }),
  });
}

// ---------- Time Capsules ----------
export function useTimeCapsules(limit?: number) {
  return useQuery({
    queryKey: ["timeCapsules", limit],
    queryFn: () => advancedApi.listTimeCapsules(limit),
  });
}
export function useTimeCapsule(id: string) {
  return useQuery({ queryKey: ["timeCapsule", id], queryFn: () => advancedApi.getTimeCapsule(id), enabled: !!id });
}
export function useCreateTimeCapsule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createTimeCapsule,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["timeCapsules"] }),
  });
}
export function useOpenTimeCapsule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.openTimeCapsule,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["timeCapsules"] }),
  });
}
export function usePublicTimeCapsules(limit?: number) {
  return useQuery({
    queryKey: ["publicTimeCapsules", limit],
    queryFn: () => advancedApi.listPublicTimeCapsules(limit),
  });
}
export function useDeleteTimeCapsule() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.deleteTimeCapsule,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["timeCapsules"] }),
  });
}

// ---------- Travel Mode ----------
export function useTravelProfile() {
  return useQuery({ queryKey: ["travelProfile"], queryFn: () => advancedApi.getTravelProfile() });
}
export function useSetTravelProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.setTravelProfile,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["travelProfile"] }),
  });
}
export function useTravelTrips() {
  return useQuery({ queryKey: ["travelTrips"], queryFn: () => advancedApi.listTravelTrips() });
}
export function useCreateTravelTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createTravelTrip,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["travelTrips"] }),
  });
}
export function useTravelTrip(id: string) {
  return useQuery({ queryKey: ["travelTrip", id], queryFn: () => advancedApi.getTravelTrip(id), enabled: !!id });
}
export function useTripAlerts(tripId: string) {
  return useQuery({
    queryKey: ["tripAlerts", tripId],
    queryFn: () => advancedApi.listTripAlerts(tripId),
    enabled: !!tripId,
  });
}
export function useCreateTripAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tripId, body }: { tripId: string; body: Record<string, unknown> }) =>
      advancedApi.createTripAlert(tripId, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tripAlerts"] }),
  });
}
export function useMarkTripAlertRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.markTripAlertRead,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["tripAlerts"] }),
  });
}

// ---------- Smart Date Planner ----------
export function useDatePlans() {
  return useQuery({ queryKey: ["datePlans"], queryFn: () => advancedApi.listDatePlans() });
}
export function useDatePlan(id: string) {
  return useQuery({ queryKey: ["datePlan", id], queryFn: () => advancedApi.getDatePlan(id), enabled: !!id });
}
export function useCreateDatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createDatePlan,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datePlans"] }),
  });
}
export function useRespondDatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) =>
      advancedApi.respondDatePlan(id, accept),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datePlans"] }),
  });
}
export function useUpdateDatePlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      advancedApi.updateDatePlan(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["datePlans"] }),
  });
}
export function useDateVenues(params?: { city?: string; venue_type?: string; limit?: number }) {
  return useQuery({
    queryKey: ["dateVenues", params],
    queryFn: () => advancedApi.listDateVenues(params),
  });
}
export function useCreateDateVenue() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createDateVenue,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dateVenues"] }),
  });
}

// ---------- Date Debrief ----------
export function useDateDebriefs() {
  return useQuery({ queryKey: ["dateDebriefs"], queryFn: () => advancedApi.listDateDebriefs() });
}
export function useDateDebrief(id: string) {
  return useQuery({ queryKey: ["dateDebrief", id], queryFn: () => advancedApi.getDateDebrief(id), enabled: !!id });
}
export function useSubmitDateDebrief() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.submitDateDebrief,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["dateDebriefs"] }),
  });
}
export function useDateDebriefsAboutMe() {
  return useQuery({ queryKey: ["dateDebriefsAboutMe"], queryFn: () => advancedApi.listDateDebriefsAboutMe() });
}
export function useDateDebriefStats() {
  return useQuery({ queryKey: ["dateDebriefStats"], queryFn: () => advancedApi.getDateDebriefStats() });
}

// ---------- Advanced Gamification ----------
export function useGamificationBadges() {
  return useQuery({ queryKey: ["gamificationBadges"], queryFn: () => advancedApi.listGamificationBadges() });
}
export function useMyBadges() {
  return useQuery({ queryKey: ["myBadges"], queryFn: () => advancedApi.listMyBadges() });
}
export function useAwardBadge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.awardBadge,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["myBadges"] }),
  });
}
export function useGamificationLevel() {
  return useQuery({ queryKey: ["gamificationLevel"], queryFn: () => advancedApi.getGamificationLevel() });
}
export function useAddGamificationPoints() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.addGamificationPoints,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gamificationLevel"] }),
  });
}
export function useStreaks() {
  return useQuery({ queryKey: ["streaks"], queryFn: () => advancedApi.listStreaks() });
}
export function useUpdateStreak() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.updateStreak,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["streaks"] }),
  });
}
export function useChallenges() {
  return useQuery({ queryKey: ["challenges"], queryFn: () => advancedApi.listChallenges() });
}
export function useJoinChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.joinChallenge,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["challenges"] }),
  });
}
export function useMyChallenges() {
  return useQuery({ queryKey: ["myChallenges"], queryFn: () => advancedApi.listMyChallenges() });
}

// ---------- Social Proof ----------
export function useRecordProfileView() {
  return useMutation({ mutationFn: advancedApi.recordProfileView });
}
export function useProfileViews(limit?: number) {
  return useQuery({
    queryKey: ["profileViews", limit],
    queryFn: () => advancedApi.listProfileViews(limit),
  });
}
export function useProfileStats() {
  return useQuery({ queryKey: ["profileStats"], queryFn: () => advancedApi.getProfileStats() });
}
export function useSpotlightFeatures(limit?: number) {
  return useQuery({
    queryKey: ["spotlightFeatures", limit],
    queryFn: () => advancedApi.listSpotlightFeatures(limit),
  });
}
export function useMySpotlightFeatures() {
  return useQuery({ queryKey: ["mySpotlightFeatures"], queryFn: () => advancedApi.listMySpotlightFeatures() });
}
export function useCreateSpotlightFeature() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createSpotlightFeature,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["spotlightFeatures"] }),
  });
}
export function useTapSpotlightFeature() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.tapSpotlightFeature,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["spotlightFeatures"] }),
  });
}
export function useSocialProofSignals() {
  return useQuery({ queryKey: ["socialProofSignals"], queryFn: () => advancedApi.listSocialProofSignals() });
}
export function useCreateSocialProofSignal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createSocialProofSignal,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["socialProofSignals"] }),
  });
}
export function useSpotlightAnalytics(featureId: string) {
  return useQuery({
    queryKey: ["spotlightAnalytics", featureId],
    queryFn: () => advancedApi.listSpotlightAnalytics(featureId),
    enabled: !!featureId,
  });
}

// ---------- Group Chats ----------
export function useGroupChats() {
  return useQuery({ queryKey: ["groupChats"], queryFn: () => advancedApi.listGroupChats() });
}
export function useGroupChat(id: string) {
  return useQuery({ queryKey: ["groupChat", id], queryFn: () => advancedApi.getGroupChat(id), enabled: !!id });
}
export function useCreateGroupChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.createGroupChat,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groupChats"] }),
  });
}
export function useGroupChatMembers(id: string) {
  return useQuery({
    queryKey: ["groupChatMembers", id],
    queryFn: () => advancedApi.listGroupChatMembers(id),
    enabled: !!id,
  });
}
export function useAddGroupChatMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: { member_uid: string; role?: string } }) =>
      advancedApi.addGroupChatMember(id, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groupChatMembers"] }),
  });
}
export function useLeaveGroupChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.leaveGroupChat,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["groupChats"] }),
  });
}
export function useCreateGroupCollab() {
  return useMutation({ mutationFn: ({ id, body }: { id: string; body: { collab_type: string } }) =>
    advancedApi.createGroupCollab(id, body) });
}
export function useGroupCollabs(id: string) {
  return useQuery({
    queryKey: ["groupCollabs", id],
    queryFn: () => advancedApi.listGroupCollabs(id),
    enabled: !!id,
  });
}
export function usePresence() {
  return useQuery({ queryKey: ["presence"], queryFn: () => advancedApi.getPresence() });
}
export function useSetPresence() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: advancedApi.setPresence,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["presence"] }),
  });
}
