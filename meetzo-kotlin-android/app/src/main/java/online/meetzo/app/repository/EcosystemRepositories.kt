package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.toRequestBody
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Couple Space & Couple Rankings.
 */
@Singleton
class CoupleSpaceRepository @Inject constructor() : BaseRepository() {
    private val api: CoupleSpaceApiService = apiClient.coupleSpaceApi()

    suspend fun getSpaces(): Result<List<CoupleSpaceDto>> =
        safeApiCall("Failed to load couple spaces") { api.getSpaces() }.map { it.spaces }

    suspend fun createSpace(matchId: String, title: String?, theme: String = "rose", anniversaryOn: String? = null): Result<CoupleSpaceDto?> =
        safeApiCall("Failed to create couple space") {
            api.createSpace(CreateCoupleSpaceRequest(matchId, title, theme, anniversaryOn))
        }.map { it.space }

    suspend fun getEligibleMatches(): Result<List<EligibleMatchDto>> =
        safeApiCall("Failed to load eligible matches") { api.getEligibleMatches() }.map { it.allMatches }

    suspend fun getSpaceDetail(id: String): Result<CoupleSpaceDetailResponse> =
        safeApiCall("Failed to load couple space") { api.getSpaceDetail(id) }

    suspend fun respondConsent(id: String, decision: String): Result<Unit> =
        safeUnitCall("Failed to respond") { api.respondConsent(id, CoupleConsentRequest(decision)) }

    suspend fun pauseSpace(id: String): Result<Unit> = safeUnitCall("Failed to pause") { api.pauseSpace(id) }
    suspend fun resumeSpace(id: String): Result<Unit> = safeUnitCall("Failed to resume") { api.resumeSpace(id) }
    suspend fun endSpace(id: String): Result<Unit> = safeUnitCall("Failed to end space") { api.endSpace(id) }

    suspend fun updateSpace(id: String, request: UpdateCoupleSpaceRequest): Result<CoupleSpaceDto?> =
        safeApiCall("Failed to update couple space") { api.updateSpace(id, request) }.map { it.space }

    suspend fun getMemories(id: String): Result<List<CoupleMemoryDto>> =
        safeApiCall("Failed to load memories") { api.getMemories(id) }.map { it.memories }

    suspend fun createMemory(id: String, title: String, description: String, memoryOn: String, place: String, photo: ByteArray? = null): Result<Unit> =
        safeUnitCall("Failed to add memory") {
            if (photo == null) {
                api.createMemory(id, CreateCoupleMemoryRequest(title, description, memoryOn, place))
            } else {
                val text = "text/plain".toMediaType()
                val file = MultipartBody.Part.createFormData("file", "memory.jpg", photo.toRequestBody("image/jpeg".toMediaType()))
                api.createPhotoMemory(id, title.toRequestBody(text), description.toRequestBody(text),
                    memoryOn.toRequestBody(text), place.toRequestBody(text), file)
            }
        }

    suspend fun updateMemory(memoryId: String, request: UpdateCoupleMemoryRequest): Result<Unit> =
        safeUnitCall("Failed to update memory") { api.updateMemory(memoryId, request) }

    suspend fun deleteMemory(memoryId: String): Result<Unit> =
        safeUnitCall("Failed to delete memory") { api.deleteMemory(memoryId) }

    suspend fun getMilestones(id: String): Result<List<CoupleMilestoneDto>> =
        safeApiCall("Failed to load milestones") { api.getMilestones(id) }.map { it.milestones }

    suspend fun createMilestone(
        id: String,
        title: String,
        happenedOn: String,
        description: String = "",
        recurrence: String = "none",
        category: String = "other"
    ): Result<Unit> {
        val recurrenceValue = if (recurrence == "once") "none" else recurrence
        return safeUnitCall("Failed to add milestone") {
            api.createMilestone(
                id,
                CreateCoupleMilestoneRequest(title, description, happenedOn, recurrenceValue, category)
            )
        }
    }

    suspend fun updateMilestone(milestoneId: String, request: UpdateCoupleMilestoneRequest): Result<Unit> =
        safeUnitCall("Failed to update milestone") { api.updateMilestone(milestoneId, request) }

    suspend fun deleteMilestone(milestoneId: String): Result<Unit> =
        safeUnitCall("Failed to delete milestone") { api.deleteMilestone(milestoneId) }

    suspend fun getGoals(id: String): Result<List<CoupleGoalDto>> =
        safeApiCall("Failed to load goals") { api.getGoals(id) }.map { it.goals }

    suspend fun createGoal(id: String, title: String, targetOn: String? = null): Result<Unit> =
        safeUnitCall("Failed to add goal") { api.createGoal(id, CreateCoupleGoalRequest(title = title, targetOn = targetOn)) }

    suspend fun updateGoalStatus(goalId: String, status: String): Result<Unit> {
        val normalizedStatus = when (status) {
            "completed" -> "done"
            "open" -> "idea"
            else -> status
        }
        return safeUnitCall("Failed to update goal") {
            api.updateGoal(goalId, UpdateCoupleGoalRequest(normalizedStatus))
        }
    }

    suspend fun deleteGoal(goalId: String): Result<Unit> =
        safeUnitCall("Failed to delete goal") { api.deleteGoal(goalId) }

    suspend fun submitCheckin(id: String, mood: String, score: Int, note: String = ""): Result<Unit> =
        safeUnitCall("Failed to submit check-in") {
            api.submitCheckin(id, CoupleCheckinRequest(mood, score, note))
        }

    suspend fun getCheckins(id: String, weeks: Int = 12): Result<CoupleCheckinsResponse> =
        safeApiCall("Failed to load check-ins") { api.getCheckins(id, weeks) }

    suspend fun getTodayPrompt(id: String): Result<CouplePromptDto?> =
        safeApiCall("Failed to load today's prompt") { api.getTodayPrompt(id) }.map { it.prompt }

    suspend fun answerPrompt(id: String, promptId: String, answer: String): Result<Unit> =
        safeUnitCall("Failed to answer prompt") {
            api.answerPrompt(id, promptId, CouplePromptAnswerRequest(answer))
        }

    suspend fun getTimeline(id: String): Result<List<CoupleActivityDto>> =
        safeApiCall("Failed to load timeline") { api.getTimeline(id) }.map { it.items }

    suspend fun getSpaceStats(id: String): Result<CoupleStatsDto> =
        safeApiCall("Failed to load couple stats") { api.getSpaceStats(id) }.map { it.stats }

    suspend fun getPulse(id: String, periods: Int = 8): Result<CouplePulseResponse> =
        safeApiCall("Failed to load couple pulse") { api.getPulse(id, periods) }

    suspend fun submitPulse(id: String, request: CreateCouplePulseRequest): Result<CouplePulseSubmitResponse> =
        safeApiCall("Failed to submit couple pulse") { api.submitPulse(id, request) }

    suspend fun updatePulseAction(actionId: String, status: String): Result<CouplePulseActionUpdateResponse> =
        safeApiCall("Failed to update couple pulse action") {
            api.updatePulseAction(actionId, UpdateCouplePulseActionRequest(status))
        }

    suspend fun getCalendarToken(): Result<CoupleCalendarTokenResponse> =
        safeApiCall("Failed to load calendar status") { api.getCalendarToken() }

    suspend fun createCalendarToken(): Result<CoupleCalendarTokenResponse> =
        safeApiCall("Failed to enable calendar feed") { api.createCalendarToken() }

    suspend fun revokeCalendarToken(): Result<Unit> =
        safeUnitCall("Failed to disable calendar feed") { api.revokeCalendarToken() }

    suspend fun downloadCalendarFeed(token: String): Result<String> =
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            safeApiCall("Failed to download couple calendar feed") { api.downloadCalendarFeed(token) }
                .map { body -> body.use { it.string() } }
        }

    suspend fun getRanking(period: String = "week", country: String = "", page: Int = 1): Result<CoupleRankingResponse> =
        safeApiCall("Failed to load couple rankings") { api.getRanking(period, country, page) }

    suspend fun updateRankingOptIn(spaceId: String, enabled: Boolean, shareProfile: Boolean? = null): Result<OkResponse> =
        safeApiCall("Failed to update ranking opt-in") { api.updateRankingOptIn(CoupleRankingOptInRequest(spaceId, enabled, shareProfile)) }
}

/**
 * Repository for Meetup Concierge (Venues, Availability, Ideas, Proposals).
 */
@Singleton
class MeetupConciergeRepository @Inject constructor() : BaseRepository() {
    private val api: MeetupConciergeApiService = apiClient.meetupConciergeApi()

    suspend fun getVenueDetail(id: String): Result<MeetupVenueDto> =
        safeApiCall("Failed to load venue") { api.getVenueDetail(id) }

    suspend fun getProposals(view: String = "all"): Result<List<MeetupProposalDto>> =
        safeApiCall("Failed to load date proposals") { api.getProposals(view) }.map { it.items }

    suspend fun getProposalDetail(id: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load date proposal") { api.getProposalDetail(id) }

    suspend fun createProposal(request: CreateMeetupProposalRequest): Result<MeetupProposalDto?> =
        safeApiCall("Failed to create proposal") { api.createProposal(request) }.map { it.proposal }

    suspend fun actOnProposal(id: String, action: String, req: MeetupProposalActionRequest = MeetupProposalActionRequest()): Result<Unit> =
        safeUnitCall("Action failed") { api.actOnProposal(id, action, req) }

    suspend fun getVenues(query: String? = null, city: String? = null): Result<List<MeetupVenueDto>> =
        safeApiCall("Failed to load venues") { api.getVenues(query, city) }.map { it.items }

    suspend fun createVenue(req: CreateMeetupVenueRequest): Result<MeetupVenueDto?> =
        safeApiCall("Failed to submit venue") { api.createVenue(req) }.map { it.venue }

    suspend fun getFavoriteVenues(): Result<List<MeetupVenueDto>> =
        safeApiCall("Failed to load favorites") { api.getFavoriteVenues() }.map { it.items }

    suspend fun favoriteVenue(id: String): Result<Unit> = safeUnitCall("Failed to favorite") { api.favoriteVenue(id) }
    suspend fun unfavoriteVenue(id: String): Result<Unit> = safeUnitCall("Failed to unfavorite") { api.unfavoriteVenue(id) }

    suspend fun getAvailability(): Result<List<AvailabilityWindowDto>> =
        safeApiCall("Failed to load availability") { api.getAvailability() }.map { it.windows }

    suspend fun getAvailabilityOverlap(uid: String): Result<MeetupAvailabilityOverlapResponse> =
        safeApiCall("Failed to compare availability") { api.getAvailabilityOverlap(uid) }

    suspend fun saveAvailability(windows: List<AvailabilityWindowDto>): Result<List<AvailabilityWindowDto>> =
        safeApiCall("Failed to save availability") { api.saveAvailability(SaveMeetupAvailabilityRequest(windows)) }
            .map { it.windows }

    suspend fun getIdeas(matchId: String): Result<MeetupIdeasResponse> =
        safeApiCall("Failed to load date ideas") { api.getIdeas(matchId) }

    suspend fun getStats(): Result<MeetupStatsDto> =
        safeApiCall("Failed to load stats") { api.getStats() }

    suspend fun downloadCalendarFeed(token: String): Result<String> = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
        safeApiCall("Failed to download calendar feed") { api.downloadCalendarFeed(token) }
            .map { body -> body.use { it.string() } }
    }
}

/**
 * Repository for Date Safety Plans, Trusted Contacts, Emergency Contacts, SOS & Safety Score.
 */
@Singleton
class SafetyRepository @Inject constructor() : BaseRepository() {
    private val api: SafetyApiService = apiClient.safetyApi()

    suspend fun getDatingPause(): Result<DatingPauseDto?> =
        safeApiCall("Failed to load dating break") { api.getDatingPause() }.map { it.active }

    suspend fun startDatingPause(durationDays: Int, noticeToMatches: Boolean): Result<DatingPauseDto?> =
        safeApiCall("Failed to start dating break") {
            api.startDatingPause(DatingPauseStartRequest(durationDays, noticeToMatches))
        }.map { it.pause }

    suspend fun extendDatingPause(addDays: Int): Result<DatingPauseDto?> =
        safeApiCall("Failed to extend dating break") {
            api.extendDatingPause(DatingPauseExtendRequest(addDays))
        }.map { it.pause }

    suspend fun resumeDatingPause(): Result<Unit> =
        safeUnitCall("Failed to resume discovery") { api.resumeDatingPause() }

    suspend fun getDatePlans(matchId: String? = null): Result<List<DatePlanDto>> =
        safeApiCall("Failed to load date plans") { api.getDatePlans(matchId) }

    suspend fun getSharedDatePlan(token: String): Result<SharedDatePlanResponse> =
        safeApiCall("Failed to load shared safety plan") { api.getSharedDatePlan(token) }

    suspend fun createDatePlan(req: CreateDatePlanRequest): Result<DatePlanDto?> =
        safeApiCall("Failed to create date plan") { api.createDatePlan(req) }.map { it.plan }

    suspend fun actOnDatePlan(id: String, action: String): Result<Unit> =
        safeUnitCall("Action failed") { api.actOnDatePlan(id, action) }

    suspend fun shareDatePlanWithContact(
        id: String,
        contactId: String,
        enableEscalation: Boolean
    ): Result<ShareDatePlanResponse> =
        safeApiCall("Failed to share date plan") {
            api.shareDatePlanWithContact(id, ShareDatePlanRequest(contactId, enableEscalation))
        }

    suspend fun getTrustedContacts(): Result<List<TrustedContactDto>> =
        safeApiCall("Failed to load trusted contacts") { api.getTrustedContacts() }

    suspend fun addTrustedContact(name: String, email: String?, phone: String?): Result<TrustedContactDto?> =
        safeApiCall("Failed to add trusted contact") {
            api.addTrustedContact(CreateTrustedContactRequest(name, email, phone))
        }

    suspend fun deleteTrustedContact(id: String): Result<Unit> =
        safeUnitCall("Failed to remove contact") { api.deleteTrustedContact(id) }

    suspend fun acceptTrustedContact(token: String): Result<Unit> =
        safeUnitCall("Failed to accept trusted contact invite") {
            api.acceptTrustedContact(AcceptTrustedContactRequest(token))
        }

    suspend fun getSafetyScore(): Result<SafetyScoreResponse> =
        safeApiCall("Failed to load safety score") { api.getSafetyScore() }

    suspend fun getSafetyResources(): Result<List<SafetyResourceDto>> =
        safeApiCall("Failed to load resources") { api.getSafetyResources() }.map { it.resources }

    suspend fun trackSafetyResourceInteraction(
        resourceId: String,
        interactionType: String,
        timeSpentSeconds: Int? = null
    ): Result<Unit> = safeUnitCall("Failed to save resource activity") {
        api.trackSafetyResourceInteraction(
            SafetyResourceInteractionRequest(resourceId, interactionType, timeSpentSeconds)
        )
    }

    suspend fun getEmergencyContacts(): Result<List<EmergencyContactDto>> =
        safeApiCall("Failed to load emergency contacts") { api.getEmergencyContacts() }.map { it.allContacts }

    suspend fun addEmergencyContact(request: CreateEmergencyContactRequest): Result<Unit> =
        safeUnitCall("Failed to add emergency contact") { api.addEmergencyContact(request) }

    suspend fun verifyEmergencyContact(contactId: String, code: String): Result<Unit> =
        safeUnitCall("Failed to verify emergency contact") {
            api.verifyEmergencyContact(contactId, VerifyEmergencyContactRequest(code))
        }

    suspend fun updateEmergencyContact(
        contactId: String,
        request: UpdateEmergencyContactRequest
    ): Result<Unit> = safeUnitCall("Failed to update emergency contact") {
        api.updateEmergencyContact(contactId, request)
    }

    suspend fun deleteEmergencyContact(contactId: String): Result<Unit> =
        safeUnitCall("Failed to delete emergency contact") { api.deleteEmergencyContact(contactId) }

    suspend fun getSosAlerts(): Result<List<SosAlertDto>> =
        safeApiCall("Failed to load SOS alerts") { api.getSosAlerts() }.map { it.allAlerts }

    suspend fun triggerSos(lat: Double?, lng: Double?, notes: String?): Result<SosAlertDto?> =
        safeApiCall("SOS trigger failed") { api.triggerSos(TriggerSosRequest(lat, lng, notes)) }.map { it.resolvedAlert }

    suspend fun resolveSos(sosId: String): Result<Unit> =
        resolveSos(sosId, "resolved")

    suspend fun acknowledgeSos(sosId: String): Result<Unit> =
        safeUnitCall("Failed to acknowledge SOS") { api.acknowledgeSos(sosId) }

    suspend fun resolveSos(sosId: String, resolution: String, notes: String = ""): Result<Unit> =
        safeUnitCall("Failed to resolve SOS") { api.resolveSos(sosId, ResolveSosRequest(resolution, notes)) }

    suspend fun getLocationShares(): Result<List<LocationShareDto>> =
        safeApiCall("Failed to load location shares") { api.getLocationShares() }.map { it.allShares }

    suspend fun startLocationShare(request: StartLocationShareRequest): Result<LocationShareDto?> =
        safeApiCall("Failed to start location share") { api.startLocationShare(request) }.map { it.resolvedShare }

    suspend fun startLocationShare(durationMinutes: Int, lat: Double?, lng: Double?): Result<LocationShareDto?> =
        Result.failure(IllegalArgumentException(
            "Choose a match, verified emergency contact, and start/end time before sharing location"
        ))

    suspend fun updateLocationShare(shareId: String, latitude: Double, longitude: Double): Result<Unit> =
        safeUnitCall("Failed to update shared location") {
            api.updateLocationShare(shareId, LocationShareUpdateRequest(latitude, longitude))
        }

    suspend fun getConsentRecords(): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load consent records") { api.getConsentRecords() }

    suspend fun updateConsent(request: SafetyConsentRequest): Result<Unit> =
        safeUnitCall("Failed to update consent") { api.updateConsent(request) }

    suspend fun getConsentStatus(consentType: String? = null): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load consent status") { api.getConsentStatus(consentType) }

    suspend fun getVideoVerificationStatus(): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load video verification status") { api.getVideoVerificationStatus() }

    suspend fun requestVideoVerification(): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to request video verification") { api.requestVideoVerification() }

    suspend fun createDateCheckin(request: CreateSafetyDateCheckinRequest): Result<DateCheckinDto?> =
        safeApiCall("Failed to schedule date check-in") { api.createDateCheckin(request) }.map { it.checkin }

    suspend fun getDateCheckins(
        planId: String? = null,
        matchId: String? = null,
        limit: Int = 50
    ): Result<List<DateCheckinDto>> =
        safeApiCall("Failed to load date check-ins") { api.getDateCheckins(planId, matchId, limit) }
            .map { it.checkins }

    suspend fun respondToDateCheckin(checkinId: String, request: RespondSafetyDateCheckinRequest): Result<Unit> =
        safeUnitCall("Failed to submit date check-in") { api.respondToDateCheckin(checkinId, request) }

    suspend fun endLocationShare(shareId: String): Result<Unit> =
        safeUnitCall("Failed to stop location share") { api.endLocationShare(shareId) }
}

/**
 * Repository for Relationship Depth Prompts, Private Albums & Spotlight.
 */
@Singleton
class RelationshipRepository @Inject constructor() : BaseRepository() {
    private val api: RelationshipApiService = apiClient.relationshipApi()

    suspend fun getCoupleRelationships(): Result<List<RelationshipCoupleDto>> =
        safeApiCall("Failed to load couple relationships") { api.getCoupleRelationships() }

    suspend fun getCoupleInvitations(): Result<List<RelationshipCoupleInvitationDto>> =
        safeApiCall("Failed to load couple invitations") { api.getCoupleInvitations() }.map { it.invitations }

    suspend fun getMatchesForCouples(): Result<List<MatchData>> =
        safeApiCall("Failed to load matches") { apiClient.matchApi().getMatches() }

    suspend fun requestCoupleRelationship(uidB: String): Result<RelationshipCoupleInvitationActionResponse> =
        safeApiCall("Failed to send couple invitation") {
            api.requestCoupleRelationship(RelationshipCoupleInvitationRequest(uidB))
        }

    suspend fun respondToCoupleInvitation(id: String, response: String): Result<RelationshipCoupleInvitationActionResponse> =
        safeApiCall("Failed to respond to couple invitation") {
            api.respondToCoupleInvitation(id, RelationshipCoupleInvitationResponseRequest(response))
        }

    suspend fun cancelCoupleInvitation(id: String): Result<Unit> =
        safeUnitCall("Failed to cancel couple invitation") { api.cancelCoupleInvitation(id) }

    suspend fun getPrompts(): Result<List<RelationshipPromptDto>> =
        safeApiCall("Failed to load prompts") { api.getRelationshipPrompts() }.map { it.prompts }

    suspend fun answerPrompt(promptId: String, answer: String): Result<Unit> =
        safeUnitCall("Failed to save answer") {
            api.answerRelationshipPrompt(promptId, RelationshipPromptAnswerRequest(answer))
        }

    suspend fun flagPrompt(answerId: String, request: kotlinx.serialization.json.JsonElement): Result<Unit> =
        safeUnitCall("Failed to report prompt") { api.flagRelationshipPrompt(answerId, request) }

    suspend fun useIcebreaker(icebreakerId: String): Result<Unit> =
        safeUnitCall("Failed to record icebreaker") { api.useRelationshipIcebreaker(icebreakerId) }

    suspend fun submitIcebreakerFeedback(
        icebreakerId: String,
        request: kotlinx.serialization.json.JsonElement
    ): Result<Unit> = safeUnitCall("Failed to submit icebreaker feedback") {
        api.submitIcebreakerFeedback(icebreakerId, request)
    }

    suspend fun getAlbums(): Result<List<PrivateAlbumDto>> =
        safeApiCall("Failed to load albums") { api.getAlbums() }.map { it.albums }

    suspend fun createAlbum(title: String, description: String = ""): Result<PrivateAlbumDto?> =
        safeApiCall("Failed to create album") {
            api.createAlbum(CreatePrivateAlbumRequest(title, description))
        }.map { it.album }

    suspend fun updateAlbum(
        albumId: String,
        request: kotlinx.serialization.json.JsonElement
    ): Result<PrivateAlbumDto?> = safeApiCall("Failed to update album") {
        api.updateAlbum(albumId, request)
    }.map { it.album }

    suspend fun deleteAlbum(albumId: String): Result<Unit> =
        safeUnitCall("Failed to delete album") { api.deleteAlbum(albumId) }

    suspend fun getAlbumItems(albumId: String): Result<List<AlbumItemDto>> =
        safeApiCall("Failed to load album items") { api.getAlbumItems(albumId) }.map { it.items }

    suspend fun addAlbumItem(albumId: String, url: String, caption: String = ""): Result<Unit> =
        safeUnitCall("Failed to add album item") {
            api.addAlbumItem(albumId, AddAlbumItemRequest(url, caption))
        }

    suspend fun deleteAlbumItem(albumId: String, itemId: String): Result<Unit> =
        safeUnitCall("Failed to delete album item") { api.deleteAlbumItem(albumId, itemId) }

    suspend fun getAlbumAudit(albumId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load album activity") { api.getAlbumAudit(albumId) }

    suspend fun requestAlbumAccess(albumId: String): Result<Unit> =
        safeUnitCall("Failed to request album access") { api.requestAlbumAccess(albumId) }

    suspend fun updateAlbumGrant(grantId: String, status: String): Result<Unit> =
        safeUnitCall("Failed to update album access") {
            api.updateAlbumGrant(grantId, AlbumGrantUpdateRequest(status))
        }

    suspend fun revokeAlbumGrant(grantId: String): Result<Unit> =
        safeUnitCall("Failed to revoke album access") { api.revokeAlbumGrant(grantId) }

    suspend fun getSpotlight(): Result<SpotlightStatusResponse> =
        safeApiCall("Failed to load spotlight") { api.getSpotlight() }

    suspend fun activateSpotlight(durationMinutes: Int = 30): Result<SpotlightStatusResponse> =
        safeApiCall("Failed to activate spotlight") {
            api.activateSpotlight(ActivateSpotlightRequest(durationMinutes))
        }

    suspend fun cancelSpotlight(): Result<Unit> =
        safeUnitCall("Failed to cancel spotlight") { api.cancelSpotlight() }

    suspend fun getConnectionReadiness(): Result<ConnectionReadinessResponse> =
        safeApiCall("Failed to load connection readiness") { api.getConnectionReadiness() }

    suspend fun submitConnectionReadiness(answers: List<Int>): Result<ConnectionReadinessSubmissionResponse> =
        safeApiCall("Failed to save connection readiness") {
            api.submitConnectionReadiness(ConnectionReadinessRequest(answers))
        }

    suspend fun getValuesQuizQuestions(): Result<ValuesQuizQuestionsResponse> =
        safeApiCall("Failed to load values quiz") { api.getValuesQuizQuestions() }

    suspend fun getMyValuesQuiz(): Result<ValuesQuizMeResponse> =
        safeApiCall("Failed to load your values profile") { api.getMyValuesQuiz() }

    suspend fun submitValuesQuiz(answers: List<ValuesAnswerItem>): Result<ValuesQuizMeResponse> =
        safeApiCall("Failed to save values quiz") { api.submitValuesQuiz(SubmitValuesQuizRequest(answers)) }

    suspend fun getMatchCompatibility(matchId: String): Result<ConnectionCompatibilityResponse> =
        safeApiCall("Failed to compute compatibility") { api.getMatchCompatibility(matchId) }

    suspend fun getGhostingRadar(): Result<GhostingRadarResponse> =
        safeApiCall("Failed to load conversation pulse") { api.getGhostingRadar() }

    suspend fun nudgeGhostingMatch(matchId: String): Result<GhostingNudgeResponse> =
        safeApiCall("Failed to send nudge") { api.nudgeGhostingMatch(matchId) }

    suspend fun getPulseInsights(): Result<PulseInsightsResponse> =
        safeApiCall("Failed to load pulse insights") { api.getPulseInsights() }

    suspend fun getSlowDating(): Result<SlowDatingResponse> =
        safeApiCall("Failed to load slow dating preferences") { api.getSlowDatingPreferences() }

    suspend fun updateSlowDating(enabled: Boolean, maxPerWeek: Int, minDays: Int): Result<SlowDatingResponse> =
        safeApiCall("Failed to save slow dating preferences") {
            api.updateSlowDatingPreferences(SlowDatingUpdateRequest(enabled, maxPerWeek, minDays))
        }

    suspend fun getConnectionSummary(): Result<ConnectionSummaryResponse> =
        safeApiCall("Failed to load connection summary") { api.getConnectionSummary() }

    suspend fun getPersonalityCatalog(): Result<PersonalityCatalogResponse> =
        safeApiCall("Failed to load personality questions") { api.getPersonalityQuestions() }

    suspend fun getMyPersonality(): Result<PersonalityProfileDto> =
        safeApiCall("Failed to load personality profile") { api.getMyPersonality() }

    suspend fun submitPersonality(request: PersonalityAssessmentRequest): Result<PersonalityProfileDto> =
        safeApiCall("Failed to save personality assessment") { api.submitPersonalityAssessment(request) }

    suspend fun getPersonalityInsights(): Result<List<PersonalityInsightDto>> =
        safeApiCall("Failed to load personality insights") { api.getPersonalityInsights() }

    suspend fun markPersonalityInsightRead(id: String): Result<Unit> =
        safeUnitCall("Failed to mark insight read") { api.markPersonalityInsightRead(id) }
}
