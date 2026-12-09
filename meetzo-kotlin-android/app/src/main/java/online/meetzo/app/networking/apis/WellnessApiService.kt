package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Wellness, Mood Tracking, Breakup Support & Relationship Health API endpoints
 * matching `meetzo-server/src/server/ecosystem.ts` & `wellness.ts`.
 */
interface WellnessApiService {

    @POST("api/wellness/mood")
    @Headers("Content-Type: application/json")
    suspend fun submitMoodCheckin(@Body request: MoodCheckinRequest): Response<MoodCheckinResponse>

    @GET("api/wellness/mood/analytics")
    @Headers("Content-Type: application/json")
    suspend fun getMoodAnalytics(@Query("period") period: String = "weekly"): Response<MoodAnalyticsResponse>

    @GET("api/wellness/mood/daily")
    @Headers("Content-Type: application/json")
    suspend fun getDailyMoodStats(@Query("days") days: Int = 30): Response<DailyMoodStatsResponse>

    @GET("api/wellness/insights")
    @Headers("Content-Type: application/json")
    suspend fun getWellnessInsights(@Query("includeAcknowledged") includeAcknowledged: Boolean = false): Response<WellnessInsightsResponse>

    @POST("api/wellness/insights/{id}/acknowledge")
    @Headers("Content-Type: application/json")
    suspend fun acknowledgeInsight(@Path("id") insightId: String): Response<OkResponse>

    @GET("api/wellness/plan")
    @Headers("Content-Type: application/json")
    suspend fun getWellnessPlan(): Response<WellnessPlanResponse>

    @POST("api/wellness/plan")
    @Headers("Content-Type: application/json")
    suspend fun startWellnessPlan(@Body request: StartWellnessPlanRequest): Response<WellnessPlanResponse>

    @GET("api/wellness/breakup-support")
    @Headers("Content-Type: application/json")
    suspend fun getBreakupSupport(): Response<BreakupSupportResponse>

    @GET("api/wellness/relationship-health")
    @Headers("Content-Type: application/json")
    suspend fun getRelationshipHealth(): Response<RelationshipHealthResponse>

    @POST("api/wellness/relationship-health")
    @Headers("Content-Type: application/json")
    suspend fun updateRelationshipHealth(@Body request: RelationshipHealthUpdateRequest): Response<RelationshipHealthResponse>
}

@Serializable
data class MoodCheckinRequest(
    @SerialName("mood") val mood: String,
    @SerialName("intensity") val intensity: Int = 5,
    @SerialName("note") val note: String? = null,
    @SerialName("categories") val categories: List<String> = emptyList(),
    @SerialName("category") val category: String = categories.firstOrNull() ?: "general"
)

@Serializable
data class MoodCheckinResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("id") val id: String? = null
)

@Serializable
data class MoodAnalyticsResponse(
    @SerialName("totalCheckins") val totalCheckins: Int = 0,
    @SerialName("moodDistribution") val moodDistribution: Map<String, Int> = emptyMap(),
    @SerialName("avgIntensity") val avgIntensity: Double = 5.0,
    @SerialName("trend") val trend: String = "stable",
    @SerialName("streak") val streak: Int = 0
)

@Serializable
data class DailyMoodStatDto(
    @SerialName("date") val date: String = "",
    @SerialName("mood") val mood: String = "",
    @SerialName("avgIntensity") val avgIntensity: Double = 5.0,
    @SerialName("count") val count: Int = 0
)

@Serializable
data class DailyMoodStatsResponse(
    @SerialName("dailyStats") val dailyStats: List<DailyMoodStatDto> = emptyList()
)

@Serializable
data class WellnessInsightDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("acknowledged") val acknowledged: Boolean = false
)

@Serializable
data class WellnessInsightsResponse(
    @SerialName("insights") val insights: List<WellnessInsightDto> = emptyList()
)

@Serializable
data class WellnessPlanDto(
    @SerialName("id") val id: String = "",
    @SerialName("goal") val goal: String = "",
    @SerialName("status") val status: String = "active",
    @SerialName("dailyTarget") val dailyTarget: String = ""
)

@Serializable
data class WellnessPlanResponse(
    @SerialName("plan") val plan: WellnessPlanDto? = null
)

@Serializable
data class StartWellnessPlanRequest(
    @SerialName("goal") val goal: String,
    @SerialName("dailyTarget") val dailyTarget: String = "10 min mindfulness"
)

@Serializable
data class BreakupSupportResponse(
    @SerialName("tips") val tips: List<String> = emptyList(),
    @SerialName("resources") val resources: List<SafetyResourceDto> = emptyList()
)

@Serializable
data class RelationshipHealthResponse(
    @SerialName("score") val score: Int = 0,
    @SerialName("summary") val summaryRaw: JsonElement? = null,
    @SerialName("pillars") val pillars: Map<String, Int> = emptyMap()
) {
    val summary: String
        get() = when (val raw = summaryRaw) {
            null -> ""
            is JsonPrimitive -> raw.contentOrNull ?: ""
            is JsonObject -> {
                val status = raw["status"]?.jsonPrimitive?.contentOrNull
                val count = raw["totalAssessments"]?.jsonPrimitive?.contentOrNull
                listOfNotNull(
                    status?.let { "Status: $it" },
                    count?.let { "$it assessments" }
                ).joinToString(" · ")
            }
            else -> ""
        }
}

@Serializable
data class RelationshipHealthUpdateRequest(
    @SerialName("communication") val communication: Int = 5,
    @SerialName("trust") val trust: Int = 5,
    @SerialName("qualityTime") val qualityTime: Int = 5
)
