package online.meetzo.app.viewmodel

import androidx.lifecycle.LiveData
import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.*
import online.meetzo.app.repository.*
import javax.inject.Inject

@HiltViewModel
class NotificationsViewModel @Inject constructor(
    private val repo: NotificationsRepository
) : ViewModel() {
    suspend fun notificationRevision(): String? = repo.notificationRevision()
    val notifications: LiveData<List<NotificationDto>> = repo.notifications
    val unreadCount: LiveData<Int> = repo.unreadCount
    val claimableRewards: LiveData<Int> = repo.claimableRewards

    suspend fun load(category: String? = null, unreadOnly: Boolean? = null) = repo.loadNotifications(category, unreadOnly)
    suspend fun loadUnreadCount() = repo.loadUnreadCount()
    suspend fun markAsRead(id: String) = repo.markAsRead(id)
    suspend fun markAllAsRead() = repo.markAllAsRead()
    suspend fun archive(id: String) = repo.archiveNotification(id)
    suspend fun delete(id: String) = repo.deleteNotification(id)
    suspend fun deleteSelected(ids: List<String>) = repo.deleteSelected(ids)
    suspend fun deleteAll() = repo.deleteAllNotifications()
    suspend fun getPreferences() = repo.getPreferences()
    suspend fun updatePreferences(req: NotificationPreferencesUpdateRequest) = repo.updatePreferences(req)
}

@HiltViewModel
class BillingGiftsViewModel @Inject constructor(
    private val billingRepo: BillingRepository,
    private val giftsRepo: GiftsRepository,
    private val userRepo: UserRepository
) : ViewModel() {
    suspend fun getBillingProviders() = billingRepo.getProviders()
    suspend fun validateCoupon(code: String, planId: String? = null) = billingRepo.validateCoupon(code, planId)
    suspend fun createOrder(planId: String, uid: String? = null, couponCode: String? = null) =
        billingRepo.createOrder(planId, uid, couponCode)
    suspend fun verifyPayment(request: VerifyPaymentRequest) = billingRepo.verifyPayment(request)
    suspend fun getPurchaseHistory() = billingRepo.getPurchaseHistory()
    suspend fun requestRefund(paymentId: String, reason: String) = billingRepo.requestRefund(paymentId, reason)
    suspend fun cancelRefundRequest(id: String) = billingRepo.cancelRefundRequest(id)

    suspend fun getReferralStats() = userRepo.getReferralStats()
    suspend fun getReferralProgram() = userRepo.getReferralProgram()
    suspend fun applyReferral(code: String) = userRepo.applyReferral(code)
    suspend fun ackReferralTrial() = userRepo.ackReferralTrial()

    suspend fun getGiftsCatalog(category: String? = null) = giftsRepo.getCatalog(category)
    suspend fun getGiftBalance() = giftsRepo.getBalance()
    suspend fun getGiftInventory() = giftsRepo.getInventory()
    suspend fun getGiftRecipients() = giftsRepo.getRecipients()
    suspend fun sendGift(request: SendGiftRequest) = giftsRepo.sendGift(request)
    suspend fun getGiftHistory() = giftsRepo.getHistory()
    suspend fun getGiftCollection() = giftsRepo.getCollection()
}

@HiltViewModel
class SocialViewModel @Inject constructor(
    private val coupleRepo: CoupleSpaceRepository,
    private val meetupRepo: MeetupConciergeRepository,
    private val eventsRepo: EventsRepository,
    private val communityRepo: CommunityRepository,
    private val mentorshipRepo: MentorshipRepository
) : ViewModel() {
    // Couple Space
    suspend fun getSpaces() = coupleRepo.getSpaces()
    suspend fun createSpace(matchId: String, title: String?, theme: String = "rose", anniversaryOn: String? = null) =
        coupleRepo.createSpace(matchId, title, theme, anniversaryOn)
    suspend fun getEligibleMatches() = coupleRepo.getEligibleMatches()
    suspend fun getSpaceDetail(id: String) = coupleRepo.getSpaceDetail(id)
    suspend fun respondConsent(id: String, decision: String) = coupleRepo.respondConsent(id, decision)
    suspend fun pauseSpace(id: String) = coupleRepo.pauseSpace(id)
    suspend fun resumeSpace(id: String) = coupleRepo.resumeSpace(id)
    suspend fun endSpace(id: String) = coupleRepo.endSpace(id)
    suspend fun updateSpace(id: String, request: UpdateCoupleSpaceRequest) = coupleRepo.updateSpace(id, request)
    suspend fun getMemories(id: String) = coupleRepo.getMemories(id)
    suspend fun createMemory(id: String, title: String, body: String, memoryOn: String, place: String, photo: ByteArray? = null) =
        coupleRepo.createMemory(id, title, body, memoryOn, place, photo)
    suspend fun deleteMemory(memoryId: String) = coupleRepo.deleteMemory(memoryId)
    suspend fun getMilestones(id: String) = coupleRepo.getMilestones(id)
    suspend fun createMilestone(id: String, title: String, happenedOn: String, description: String = "", recurrence: String = "none", category: String = "other") =
        coupleRepo.createMilestone(id, title, happenedOn, description, recurrence, category)
    suspend fun deleteMilestone(milestoneId: String) = coupleRepo.deleteMilestone(milestoneId)
    suspend fun getGoals(id: String) = coupleRepo.getGoals(id)
    suspend fun createGoal(id: String, title: String, targetOn: String? = null) = coupleRepo.createGoal(id, title, targetOn)
    suspend fun updateGoalStatus(goalId: String, status: String) = coupleRepo.updateGoalStatus(goalId, status)
    suspend fun deleteGoal(goalId: String) = coupleRepo.deleteGoal(goalId)
    suspend fun submitCheckin(id: String, mood: String, score: Int, note: String = "") =
        coupleRepo.submitCheckin(id, mood, score, note)
    suspend fun answerPrompt(id: String, promptId: String, answer: String) = coupleRepo.answerPrompt(id, promptId, answer)
    suspend fun getTimeline(id: String) = coupleRepo.getTimeline(id)
    suspend fun getCouplePulse(id: String, periods: Int = 8) = coupleRepo.getPulse(id, periods)
    suspend fun submitCouplePulse(id: String, request: CreateCouplePulseRequest) =
        coupleRepo.submitPulse(id, request)
    suspend fun updateCouplePulseAction(actionId: String, status: String) =
        coupleRepo.updatePulseAction(actionId, status)
    suspend fun getCalendarToken() = coupleRepo.getCalendarToken()
    suspend fun createCalendarToken() = coupleRepo.createCalendarToken()
    suspend fun revokeCalendarToken() = coupleRepo.revokeCalendarToken()
    suspend fun getCoupleRanking(period: String = "week", country: String = "", page: Int = 1) =
        coupleRepo.getRanking(period, country, page)
    suspend fun updateRankingOptIn(spaceId: String, enabled: Boolean, shareProfile: Boolean? = null) =
        coupleRepo.updateRankingOptIn(spaceId, enabled, shareProfile)

    // Meetup Concierge
    suspend fun getProposals(view: String = "all") = meetupRepo.getProposals(view)
    suspend fun createProposal(request: CreateMeetupProposalRequest) = meetupRepo.createProposal(request)
    suspend fun actOnProposal(id: String, action: String, req: MeetupProposalActionRequest = MeetupProposalActionRequest()) =
        meetupRepo.actOnProposal(id, action, req)
    suspend fun getVenues(query: String? = null, city: String? = null) = meetupRepo.getVenues(query, city)
    suspend fun createVenue(req: CreateMeetupVenueRequest) = meetupRepo.createVenue(req)
    suspend fun getFavoriteVenues() = meetupRepo.getFavoriteVenues()
    suspend fun favoriteVenue(id: String) = meetupRepo.favoriteVenue(id)
    suspend fun unfavoriteVenue(id: String) = meetupRepo.unfavoriteVenue(id)
    suspend fun getAvailability() = meetupRepo.getAvailability()
    suspend fun saveAvailability(windows: List<AvailabilityWindowDto>) = meetupRepo.saveAvailability(windows)
    suspend fun getMeetupIdeas(matchId: String) = meetupRepo.getIdeas(matchId)
    suspend fun getMeetupStats() = meetupRepo.getStats()

    // Events & Speed Dating
    suspend fun getEvents(category: String? = null, nearLocation: String? = null) = eventsRepo.getEvents(category, nearLocation)
    suspend fun discoverCommunityEvents(city: String? = null) = eventsRepo.discoverCommunityEvents(city)
    suspend fun createCommunityEvent(req: CreateCommunityEventRequest) = eventsRepo.createCommunityEvent(req)
    suspend fun rsvpCommunityEvent(id: String, status: String = "going") = eventsRepo.rsvpCommunityEvent(id, status)
    suspend fun checkinToEvent(eventId: String, location: String? = null) = eventsRepo.checkinToEvent(eventId, location)
    suspend fun checkinCommunityEvent(eventId: String, token: String) = eventsRepo.checkinCommunityEvent(eventId, token)
    suspend fun createSpeedDating(title: String, roundMinutes: Int = 5) = eventsRepo.createSpeedDating(title, roundMinutes)

    // Community & Mentorship
    suspend fun getCommunityFeed(tag: String? = null) = communityRepo.getFeed(30, tag)
    suspend fun createCommunityPost(title: String, content: String, tags: List<String> = emptyList()) =
        communityRepo.createPost(title, content, tags)
    suspend fun likeCommunityPost(postId: String) = communityRepo.likePost(postId)
    suspend fun getCommunities() = communityRepo.getCommunities()
    suspend fun createCommunity(name: String, description: String) = communityRepo.createCommunity(name, description)
    suspend fun joinCommunity(id: String) = communityRepo.joinCommunity(id)
    suspend fun leaveCommunity(id: String) = communityRepo.leaveCommunity(id)
    suspend fun getCommunityChallenges() = communityRepo.getChallenges()
    suspend fun joinCommunityChallenge(id: String) = communityRepo.joinChallenge(id)
    suspend fun getMentors(specialty: String? = null) = mentorshipRepo.getMentors(specialty)
    suspend fun getMentorshipRequests() = mentorshipRepo.getRequests()
    suspend fun requestMentorship(mentorUid: String, goals: List<String> = emptyList()) =
        mentorshipRepo.requestMentorship(mentorUid, goals)
}

@HiltViewModel
class WellnessSafetyViewModel @Inject constructor(
    private val wellnessRepo: WellnessRepository,
    private val safetyRepo: SafetyRepository,
    private val relationshipRepo: RelationshipRepository,
    private val gamificationRepo: GamificationRepository
) : ViewModel() {
    // Wellness
    suspend fun submitMood(mood: String, intensity: Int, note: String? = null) =
        wellnessRepo.submitMoodCheckin(mood, intensity, note)
    suspend fun getMoodAnalytics(period: String = "weekly") = wellnessRepo.getMoodAnalytics(period)
    suspend fun getDailyMoodStats(days: Int = 30) = wellnessRepo.getDailyStats(days)
    suspend fun getWellnessInsights() = wellnessRepo.getInsights()
    suspend fun acknowledgeWellnessInsight(id: String) = wellnessRepo.acknowledgeInsight(id)
    suspend fun getWellnessPlan() = wellnessRepo.getPlan()
    suspend fun startWellnessPlan(goal: String, dailyTarget: String) = wellnessRepo.startPlan(goal, dailyTarget)
    suspend fun getBreakupSupport() = wellnessRepo.getBreakupSupport()
    suspend fun getRelationshipHealth() = wellnessRepo.getRelationshipHealth()
    suspend fun updateRelationshipHealth(c: Int, t: Int, q: Int) = wellnessRepo.updateRelationshipHealth(c, t, q)

    // Safety
    suspend fun getDatingPause() = safetyRepo.getDatingPause()
    suspend fun startDatingPause(durationDays: Int, noticeToMatches: Boolean) =
        safetyRepo.startDatingPause(durationDays, noticeToMatches)
    suspend fun extendDatingPause(addDays: Int) = safetyRepo.extendDatingPause(addDays)
    suspend fun resumeDatingPause() = safetyRepo.resumeDatingPause()
    suspend fun getDatePlans(matchId: String? = null) = safetyRepo.getDatePlans(matchId)
    suspend fun getSharedDatePlan(token: String) = safetyRepo.getSharedDatePlan(token)
    suspend fun createDatePlan(req: CreateDatePlanRequest) = safetyRepo.createDatePlan(req)
    suspend fun actOnDatePlan(id: String, action: String) = safetyRepo.actOnDatePlan(id, action)
    suspend fun shareDatePlan(id: String, contactId: String, enableEscalation: Boolean = false) =
        safetyRepo.shareDatePlanWithContact(id, contactId, enableEscalation)
    suspend fun createDateCheckin(request: CreateSafetyDateCheckinRequest) = safetyRepo.createDateCheckin(request)
    suspend fun getDateCheckins(planId: String? = null, matchId: String? = null, limit: Int = 50) =
        safetyRepo.getDateCheckins(planId, matchId, limit)
    suspend fun respondToDateCheckin(checkinId: String, request: RespondSafetyDateCheckinRequest) =
        safetyRepo.respondToDateCheckin(checkinId, request)
    suspend fun getTrustedContacts() = safetyRepo.getTrustedContacts()
    suspend fun addTrustedContact(name: String, email: String?, phone: String?) =
        safetyRepo.addTrustedContact(name, email, phone)
    suspend fun deleteTrustedContact(id: String) = safetyRepo.deleteTrustedContact(id)
    suspend fun acceptTrustedContact(token: String) = safetyRepo.acceptTrustedContact(token)
    suspend fun getSafetyScore() = safetyRepo.getSafetyScore()
    suspend fun getSafetyResources() = safetyRepo.getSafetyResources()
    suspend fun triggerSos(lat: Double?, lng: Double?, notes: String?) = safetyRepo.triggerSos(lat, lng, notes)
    suspend fun startLocationShare(durationMinutes: Int, lat: Double?, lng: Double?) =
        safetyRepo.startLocationShare(durationMinutes, lat, lng)
    suspend fun endLocationShare(shareId: String) = safetyRepo.endLocationShare(shareId)

    // Relationship Hub
    suspend fun getCoupleRelationships() = relationshipRepo.getCoupleRelationships()
    suspend fun getCoupleInvitations() = relationshipRepo.getCoupleInvitations()
    suspend fun getMatchesForCouples() = relationshipRepo.getMatchesForCouples()
    suspend fun requestCoupleRelationship(uidB: String) = relationshipRepo.requestCoupleRelationship(uidB)
    suspend fun respondToCoupleInvitation(id: String, response: String) =
        relationshipRepo.respondToCoupleInvitation(id, response)
    suspend fun cancelCoupleInvitation(id: String) = relationshipRepo.cancelCoupleInvitation(id)
    suspend fun getRelationshipPrompts() = relationshipRepo.getPrompts()
    suspend fun answerRelationshipPrompt(promptId: String, answer: String) = relationshipRepo.answerPrompt(promptId, answer)
    suspend fun getAlbums() = relationshipRepo.getAlbums()
    suspend fun createAlbum(title: String, description: String = "") = relationshipRepo.createAlbum(title, description)
    suspend fun deleteAlbum(albumId: String) = relationshipRepo.deleteAlbum(albumId)
    suspend fun getAlbumItems(albumId: String) = relationshipRepo.getAlbumItems(albumId)
    suspend fun addAlbumItem(albumId: String, url: String, caption: String = "") = relationshipRepo.addAlbumItem(albumId, url, caption)
    suspend fun getSpotlight() = relationshipRepo.getSpotlight()
    suspend fun activateSpotlight(minutes: Int = 30) = relationshipRepo.activateSpotlight(minutes)
    suspend fun cancelSpotlight() = relationshipRepo.cancelSpotlight()
    suspend fun getConnectionReadiness() = relationshipRepo.getConnectionReadiness()
    suspend fun submitConnectionReadiness(answers: List<Int>) = relationshipRepo.submitConnectionReadiness(answers)
    suspend fun getValuesQuizQuestions() = relationshipRepo.getValuesQuizQuestions()
    suspend fun getMyValuesQuiz() = relationshipRepo.getMyValuesQuiz()
    suspend fun submitValuesQuiz(answers: List<ValuesAnswerItem>) = relationshipRepo.submitValuesQuiz(answers)
    suspend fun getMatchCompatibility(matchId: String) = relationshipRepo.getMatchCompatibility(matchId)
    suspend fun getGhostingRadar() = relationshipRepo.getGhostingRadar()
    suspend fun nudgeGhostingMatch(matchId: String) = relationshipRepo.nudgeGhostingMatch(matchId)
    suspend fun getPulseInsights() = relationshipRepo.getPulseInsights()
    suspend fun getSlowDating() = relationshipRepo.getSlowDating()
    suspend fun updateSlowDating(enabled: Boolean, maxPerWeek: Int, minDays: Int) =
        relationshipRepo.updateSlowDating(enabled, maxPerWeek, minDays)
    suspend fun getConnectionSummary() = relationshipRepo.getConnectionSummary()
    suspend fun getPersonalityCatalog() = relationshipRepo.getPersonalityCatalog()
    suspend fun getMyPersonality() = relationshipRepo.getMyPersonality()
    suspend fun submitPersonality(request: PersonalityAssessmentRequest) = relationshipRepo.submitPersonality(request)
    suspend fun getPersonalityInsights() = relationshipRepo.getPersonalityInsights()
    suspend fun markPersonalityInsightRead(id: String) = relationshipRepo.markPersonalityInsightRead(id)

    // Gamification & Loyalty
    suspend fun getGamificationDashboard() = gamificationRepo.getDashboard()
    suspend fun getChallenges() = gamificationRepo.getChallenges()
    suspend fun claimChallenge(id: String) = gamificationRepo.claimChallenge(id)
    suspend fun getAchievements() = gamificationRepo.getAchievements()
    suspend fun getBadges() = gamificationRepo.getBadges()
    suspend fun updateDisplayBadges(ids: List<String>) = gamificationRepo.updateDisplayBadges(ids)
    suspend fun getWallet() = gamificationRepo.getWallet()
    suspend fun claimDailyBonus() = gamificationRepo.claimDailyBonus()
    suspend fun getShop() = gamificationRepo.getShop()
    suspend fun purchaseShopItem(id: String, price: Int) = gamificationRepo.purchaseShopItem(id, price)
    suspend fun getLeaderboards(period: String = "weekly") = gamificationRepo.getLeaderboards(period)
    suspend fun getRewards() = gamificationRepo.getRewards()
    suspend fun claimReward(reward: RewardDto) = gamificationRepo.claimReward(reward)
    suspend fun getLoyaltyStatus() = gamificationRepo.getLoyaltyStatus()
    suspend fun getLoyaltyTransactions() = gamificationRepo.getLoyaltyTransactions()
    suspend fun claimLoyaltyDailyLogin() = gamificationRepo.claimLoyaltyDailyLogin()
    suspend fun claimAnniversaryGift() = gamificationRepo.claimAnniversaryGift()
}

@HiltViewModel
class ProfileCoachViewModel @Inject constructor(
    private val aiRepo: AiRepository,
    private val userRepo: UserRepository
) : ViewModel() {
    suspend fun getInsights() = aiRepo.getInsights()
    suspend fun getMemberCoachInsights() = aiRepo.getMemberCoachInsights()
    suspend fun markMemberCoachInsightRead(id: String) = aiRepo.markMemberCoachInsightRead(id)
    suspend fun getProfileEnhancement() = aiRepo.getProfileEnhancement()
    suspend fun getCompleteness() = userRepo.getCompleteness()
    suspend fun getSmartMatches() = aiRepo.getSmartMatches()
    suspend fun getCompatibility(targetUid: String) = aiRepo.getAdvancedCompatibility(targetUid)
}

@HiltViewModel
class AdminViewModel @Inject constructor(
    private val adminApi: AdminApiService
) : ViewModel() {
    suspend fun checkAdmin() = runCatching {
        val res = adminApi.checkAdmin()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getStats() = runCatching {
        val res = adminApi.getStats()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getEcosystemFlags() = runCatching {
        val res = adminApi.getEcosystemFlags()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getEcosystemOverview() = runCatching {
        val res = adminApi.getEcosystemOverview()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getGovernanceDashboard() = runCatching {
        val res = adminApi.getGovernanceDashboard()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getSpotlightStats() = runCatching {
        val res = adminApi.getSpotlightStats()
        if (res.isSuccessful) res.body() else null
    }
    suspend fun getAdminFeedback(status: String = "open") = runCatching {
        val res = adminApi.getAdminFeedback(status = status)
        if (res.isSuccessful) res.body().orEmpty() else emptyList()
    }
    suspend fun getObservabilityErrors(status: String = "open", days: Int = 7) = runCatching {
        val res = adminApi.getObservabilityErrors(status = status, days = days)
        if (res.isSuccessful) res.body() else null
    }
    suspend fun deleteAdminUser(uid: String, mode: String = "permanent"): Result<Unit> {
        return try {
            val res = adminApi.deleteAdminUser(uid.trim(), mode)
            if (res.isSuccessful) Result.success(Unit)
            else Result.failure(Exception(res.errorBody()?.string()?.take(200) ?: "Failed (${res.code()})"))
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
