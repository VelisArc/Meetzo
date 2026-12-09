package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Wellness Mood Check-ins, Analytics, Insights, Plans, Breakup Support
 * & Relationship Health.
 */
@Singleton
class WellnessRepository @Inject constructor() : BaseRepository() {

    private val api: WellnessApiService = apiClient.wellnessApi()

    suspend fun submitMoodCheckin(mood: String, intensity: Int, note: String? = null): Result<MoodCheckinResponse> =
        safeApiCall("Failed to log mood") {
            api.submitMoodCheckin(MoodCheckinRequest(mood = mood, intensity = intensity, note = note))
        }

    suspend fun getMoodAnalytics(period: String = "weekly"): Result<MoodAnalyticsResponse> =
        safeApiCall("Failed to load mood analytics") { api.getMoodAnalytics(period) }

    suspend fun getDailyStats(days: Int = 30): Result<List<DailyMoodStatDto>> =
        safeApiCall("Failed to load daily mood stats") { api.getDailyMoodStats(days) }
            .map { it.dailyStats }

    suspend fun getInsights(includeAcknowledged: Boolean = false): Result<List<WellnessInsightDto>> =
        safeApiCall("Failed to load wellness insights") { api.getWellnessInsights(includeAcknowledged) }
            .map { it.insights }

    suspend fun acknowledgeInsight(id: String): Result<Unit> =
        safeUnitCall("Failed to acknowledge insight") { api.acknowledgeInsight(id) }

    suspend fun getPlan(): Result<WellnessPlanDto?> =
        safeApiCall("Failed to load wellness plan") { api.getWellnessPlan() }.map { it.plan }

    suspend fun startPlan(goal: String, dailyTarget: String): Result<WellnessPlanDto?> =
        safeApiCall("Failed to start wellness plan") {
            api.startWellnessPlan(StartWellnessPlanRequest(goal, dailyTarget))
        }.map { it.plan }

    suspend fun getBreakupSupport(): Result<BreakupSupportResponse> =
        safeApiCall("Failed to load breakup support") { api.getBreakupSupport() }

    suspend fun getRelationshipHealth(): Result<RelationshipHealthResponse> =
        safeApiCall("Failed to load relationship health") { api.getRelationshipHealth() }

    suspend fun updateRelationshipHealth(comm: Int, trust: Int, qualityTime: Int): Result<RelationshipHealthResponse> =
        safeApiCall("Failed to update relationship health") {
            api.updateRelationshipHealth(RelationshipHealthUpdateRequest(comm, trust, qualityTime))
        }
}
