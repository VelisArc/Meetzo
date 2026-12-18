package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.Multipart
import retrofit2.http.Part
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Streaming

/**
 * Couple Space & Rankings API endpoints matching `meetzo-server/src/server/coupleSpace.ts`
 * & `coupleRanking.ts`.
 */
interface CoupleSpaceApiService {

    @GET("api/couple/spaces")
    @Headers("Content-Type: application/json")
    suspend fun getSpaces(): Response<CoupleSpacesResponse>

    @POST("api/couple/spaces")
    @Headers("Content-Type: application/json")
    suspend fun createSpace(@Body request: CreateCoupleSpaceRequest): Response<CoupleSpaceResponse>

    @GET("api/couple/eligible-matches")
    @Headers("Content-Type: application/json")
    suspend fun getEligibleMatches(): Response<EligibleMatchesResponse>

    @GET("api/couple/spaces/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getSpaceDetail(@Path("id") id: String): Response<CoupleSpaceDetailResponse>

    @PATCH("api/couple/spaces/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateSpace(
        @Path("id") id: String,
        @Body request: UpdateCoupleSpaceRequest
    ): Response<CoupleSpaceResponse>

    @DELETE("api/couple/spaces/{id}")
    @Headers("Content-Type: application/json")
    suspend fun endSpace(@Path("id") id: String): Response<OkResponse>

    @POST("api/couple/spaces/{id}/consent")
    @Headers("Content-Type: application/json")
    suspend fun respondConsent(
        @Path("id") id: String,
        @Body request: CoupleConsentRequest
    ): Response<OkResponse>

    @POST("api/couple/spaces/{id}/pause")
    @Headers("Content-Type: application/json")
    suspend fun pauseSpace(@Path("id") id: String): Response<OkResponse>

    @POST("api/couple/spaces/{id}/resume")
    @Headers("Content-Type: application/json")
    suspend fun resumeSpace(@Path("id") id: String): Response<OkResponse>

    @GET("api/couple/spaces/{id}/memories")
    @Headers("Content-Type: application/json")
    suspend fun getMemories(
        @Path("id") id: String,
        @Query("limit") limit: Int = 100
    ): Response<CoupleMemoriesResponse>

    @PATCH("api/couple/memories/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateMemory(
        @Path("id") memoryId: String,
        @Body request: UpdateCoupleMemoryRequest
    ): Response<OkResponse>

    @POST("api/couple/spaces/{id}/memories")
    @Headers("Content-Type: application/json")
    suspend fun createMemory(
        @Path("id") id: String,
        @Body request: CreateCoupleMemoryRequest
    ): Response<OkResponse>

    @Multipart
    @POST("api/couple/spaces/{id}/memories")
    suspend fun createPhotoMemory(
        @Path("id") id: String,
        @Part("title") title: RequestBody,
        @Part("body") body: RequestBody,
        @Part("memoryOn") memoryOn: RequestBody,
        @Part("place") place: RequestBody,
        @Part file: MultipartBody.Part
    ): Response<OkResponse>

    @DELETE("api/couple/memories/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteMemory(@Path("id") memoryId: String): Response<OkResponse>

    @GET("api/couple/spaces/{id}/milestones")
    @Headers("Content-Type: application/json")
    suspend fun getMilestones(
        @Path("id") id: String,
        @Query("limit") limit: Int = 100
    ): Response<CoupleMilestonesResponse>

    @PATCH("api/couple/milestones/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateMilestone(
        @Path("id") milestoneId: String,
        @Body request: UpdateCoupleMilestoneRequest
    ): Response<OkResponse>

    @POST("api/couple/spaces/{id}/milestones")
    @Headers("Content-Type: application/json")
    suspend fun createMilestone(
        @Path("id") id: String,
        @Body request: CreateCoupleMilestoneRequest
    ): Response<OkResponse>

    @DELETE("api/couple/milestones/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteMilestone(@Path("id") milestoneId: String): Response<OkResponse>

    @GET("api/couple/spaces/{id}/goals")
    @Headers("Content-Type: application/json")
    suspend fun getGoals(@Path("id") id: String): Response<CoupleGoalsResponse>

    @POST("api/couple/spaces/{id}/goals")
    @Headers("Content-Type: application/json")
    suspend fun createGoal(
        @Path("id") id: String,
        @Body request: CreateCoupleGoalRequest
    ): Response<OkResponse>

    @PATCH("api/couple/goals/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateGoal(
        @Path("id") goalId: String,
        @Body request: UpdateCoupleGoalRequest
    ): Response<OkResponse>

    @DELETE("api/couple/goals/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteGoal(@Path("id") goalId: String): Response<OkResponse>

    @POST("api/couple/spaces/{id}/checkins")
    @Headers("Content-Type: application/json")
    suspend fun submitCheckin(
        @Path("id") id: String,
        @Body request: CoupleCheckinRequest
    ): Response<OkResponse>

    @GET("api/couple/spaces/{id}/checkins")
    @Headers("Content-Type: application/json")
    suspend fun getCheckins(
        @Path("id") id: String,
        @Query("weeks") weeks: Int = 12
    ): Response<CoupleCheckinsResponse>

    @GET("api/couple/spaces/{id}/prompts/today")
    @Headers("Content-Type: application/json")
    suspend fun getTodayPrompt(@Path("id") id: String): Response<CoupleTodayPromptResponse>

    @POST("api/couple/spaces/{id}/prompts/{promptId}/answer")
    @Headers("Content-Type: application/json")
    suspend fun answerPrompt(
        @Path("id") id: String,
        @Path("promptId") promptId: String,
        @Body request: CouplePromptAnswerRequest
    ): Response<OkResponse>

    @GET("api/couple/spaces/{id}/timeline")
    @Headers("Content-Type: application/json")
    suspend fun getTimeline(
        @Path("id") id: String,
        @Query("limit") limit: Int = 50
    ): Response<CoupleTimelineResponse>

    @GET("api/couple/spaces/{id}/stats")
    @Headers("Content-Type: application/json")
    suspend fun getSpaceStats(@Path("id") id: String): Response<CoupleStatsResponse>

    @GET("api/couple/spaces/{id}/pulse")
    @Headers("Content-Type: application/json")
    suspend fun getPulse(
        @Path("id") id: String,
        @Query("periods") periods: Int = 8
    ): Response<CouplePulseResponse>

    @POST("api/couple/spaces/{id}/pulse")
    @Headers("Content-Type: application/json")
    suspend fun submitPulse(
        @Path("id") id: String,
        @Body request: CreateCouplePulseRequest
    ): Response<CouplePulseSubmitResponse>

    @PATCH("api/couple/pulse/actions/{actionId}")
    @Headers("Content-Type: application/json")
    suspend fun updatePulseAction(
        @Path("actionId") actionId: String,
        @Body request: UpdateCouplePulseActionRequest
    ): Response<CouplePulseActionUpdateResponse>

    @GET("api/couple/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun getCalendarToken(): Response<CoupleCalendarTokenResponse>

    @POST("api/couple/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun createCalendarToken(): Response<CoupleCalendarTokenResponse>

    @DELETE("api/couple/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun revokeCalendarToken(): Response<OkResponse>

    @Streaming
    @GET("api/couple/calendar/{token}")
    suspend fun downloadCalendarFeed(@Path("token") token: String): Response<ResponseBody>

    @GET("api/couple/ranking")
    @Headers("Content-Type: application/json")
    suspend fun getRanking(
        @Query("period") period: String = "week",
        @Query("country") country: String = "",
        @Query("page") page: Int = 1
    ): Response<CoupleRankingResponse>

    @POST("api/couple/ranking")
    @Headers("Content-Type: application/json")
    suspend fun updateRankingOptIn(@Body request: CoupleRankingOptInRequest): Response<OkResponse>
}

@Serializable
data class CouplePartnerDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("photo") val photo: String? = null,
    @SerialName("city") val city: String = ""
)

@Serializable
data class CoupleStatsDto(
    @SerialName("daysTogether") val daysTogether: Int = 0,
    @SerialName("memories") val memories: Int = 0,
    @SerialName("milestones") val milestones: Int = 0,
    @SerialName("goals") val goals: Int = 0,
    @SerialName("goalsDone") val goalsDone: Int = 0,
    @SerialName("checkins") val checkins: Int = 0,
    @SerialName("weeklyStreak") val weeklyStreak: Int = 0
)

@Serializable
data class CoupleSpaceDto(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("status") val status: String = "pending",
    @SerialName("title") val title: String = "",
    @SerialName("theme") val theme: String = "rose",
    @SerialName("timezone") val timezone: String = "UTC",
    @SerialName("anniversaryOn") val anniversaryOn: String? = null,
    @SerialName("myConsent") val myConsent: String = "",
    @SerialName("partnerConsent") val partnerConsent: String? = null,
    @SerialName("partner") val partner: CouplePartnerDto? = null,
    @SerialName("stats") val stats: CoupleStatsDto = CoupleStatsDto()
)

@Serializable
data class CoupleSpacesResponse(
    @SerialName("spaces") val spaces: List<CoupleSpaceDto> = emptyList()
)

@Serializable
data class CoupleSpaceResponse(
    @SerialName("space") val space: CoupleSpaceDto? = null
)

@Serializable
data class CreateCoupleSpaceRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("title") val title: String? = null,
    @SerialName("theme") val theme: String = "rose",
    @SerialName("anniversaryOn") val anniversaryOn: String? = null
)

@Serializable
data class UpdateCoupleSpaceRequest(
    @SerialName("title") val title: String? = null,
    @SerialName("theme") val theme: String? = null,
    @SerialName("anniversaryOn") val anniversaryOn: String? = null,
    @SerialName("timezone") val timezone: String? = null
)

@Serializable
data class EligibleMatchDto(
    @SerialName("matchId") val matchId: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("partner") val partner: CouplePartnerDto = CouplePartnerDto()
)

@Serializable
data class EligibleMatchesResponse(
    @SerialName("matches") val matches: List<EligibleMatchDto> = emptyList(),
    @SerialName("eligible") val eligible: List<EligibleMatchDto> = emptyList()
) {
    val allMatches: List<EligibleMatchDto> get() = if (matches.isNotEmpty()) matches else eligible
}

@Serializable
data class CouplePromptDto(
    @SerialName("id") val id: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("myAnswer") val myAnswer: String? = null,
    @SerialName("partnerAnswered") val partnerAnswered: Boolean = false,
    @SerialName("partnerAnswer") val partnerAnswer: String? = null
)

@Serializable
data class CoupleActivityDto(
    @SerialName("id") val id: String = "",
    @SerialName("action") val action: String = "",
    @SerialName("summary") val summary: String = "",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class CoupleSpaceDetailResponse(
    @SerialName("space") val space: CoupleSpaceDto? = null,
    @SerialName("readOnly") val readOnly: Boolean = false,
    @SerialName("activity") val activity: List<CoupleActivityDto> = emptyList(),
    @SerialName("prompt") val prompt: CouplePromptDto? = null
)

@Serializable
data class CoupleConsentRequest(
    @SerialName("decision") val decision: String // "accept" or "decline"
)

@Serializable
data class CoupleMemoryDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("body") val body: String = "",
    @SerialName("memoryOn") val memoryOn: String = "",
    @SerialName("place") val place: String = "",
    @SerialName("photoUrl") val photoUrl: String? = null
)

@Serializable
data class CoupleMemoriesResponse(
    @SerialName("memories") val memories: List<CoupleMemoryDto> = emptyList()
)

@Serializable
data class CreateCoupleMemoryRequest(
    @SerialName("title") val title: String,
    @SerialName("body") val body: String,
    @SerialName("memoryOn") val memoryOn: String,
    @SerialName("place") val place: String = ""
)

@Serializable
data class UpdateCoupleMemoryRequest(
    @SerialName("title") val title: String? = null,
    @SerialName("body") val body: String? = null,
    @SerialName("memoryOn") val memoryOn: String? = null,
    @SerialName("mood") val mood: String? = null,
    @SerialName("place") val place: String? = null,
    @SerialName("photoUrl") val photoUrl: String? = null,
    @SerialName("tags") val tags: List<String>? = null
)

@Serializable
data class CoupleMilestoneDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("happenedOn") val happenedOn: String = "",
    @SerialName("recurrence") val recurrence: String = "none"
)

@Serializable
data class CoupleMilestonesResponse(
    @SerialName("milestones") val milestones: List<CoupleMilestoneDto> = emptyList()
)

@Serializable
data class CreateCoupleMilestoneRequest(
    @SerialName("title") val title: String,
    @SerialName("description") val description: String = "",
    @SerialName("happenedOn") val happenedOn: String,
    @SerialName("recurrence") val recurrence: String = "none",
    @SerialName("category") val category: String = "other"
)

@Serializable
data class UpdateCoupleMilestoneRequest(
    @SerialName("title") val title: String? = null,
    @SerialName("description") val description: String? = null,
    @SerialName("category") val category: String? = null,
    @SerialName("happenedOn") val happenedOn: String? = null,
    @SerialName("isAnniversary") val isAnniversary: Boolean? = null,
    @SerialName("recurrence") val recurrence: String? = null
)

@Serializable
data class CoupleGoalDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("status") val status: String = "idea",
    @SerialName("targetOn") val targetOn: String? = null
)

@Serializable
data class CoupleGoalsResponse(
    @SerialName("goals") val goals: List<CoupleGoalDto> = emptyList()
)

@Serializable
data class CreateCoupleGoalRequest(
    @SerialName("title") val title: String,
    @SerialName("targetOn") val targetOn: String? = null,
    @SerialName("category") val category: String = "bucket_list",
    @SerialName("status") val status: String = "idea",
    @SerialName("description") val description: String = ""
)

@Serializable
data class UpdateCoupleGoalRequest(
    @SerialName("status") val status: String
)

@Serializable
data class CoupleCheckinRequest(
    @SerialName("mood") val mood: String,
    @SerialName("connectionScore") val connectionScore: Int,
    @SerialName("note") val note: String = ""
)

@Serializable
data class CoupleCheckinDto(
    @SerialName("id") val id: String = "",
    @SerialName("spaceId") val spaceId: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("weekKey") val weekKey: String = "",
    @SerialName("mood") val mood: String = "",
    @SerialName("connectionScore") val connectionScore: Int = 0,
    @SerialName("note") val note: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class CoupleCheckinsResponse(
    @SerialName("currentWeek") val currentWeek: String = "",
    @SerialName("checkins") val checkins: List<CoupleCheckinDto> = emptyList(),
    @SerialName("mine") val mine: List<CoupleCheckinDto> = emptyList(),
    @SerialName("partner") val partner: List<CoupleCheckinDto> = emptyList()
)

@Serializable
data class CoupleTodayPromptResponse(
    @SerialName("prompt") val prompt: CouplePromptDto? = null
)

@Serializable
data class CouplePromptAnswerRequest(
    @SerialName("answer") val answer: String
)

@Serializable
data class CoupleTimelineResponse(
    @SerialName("items") val items: List<CoupleActivityDto> = emptyList()
)

@Serializable
data class CoupleStatsResponse(
    @SerialName("stats") val stats: CoupleStatsDto = CoupleStatsDto()
)

@Serializable
data class CoupleCalendarTokenResponse(
    @SerialName("enabled") val enabled: Boolean = false,
    @SerialName("feedUrl") val feedUrl: String? = null
)

@Serializable
data class CoupleRankingProfileDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("photo") val photo: String? = null,
    @SerialName("verified") val verified: Boolean = false,
    @SerialName("age") val age: Int? = null
)

@Serializable
data class CoupleRankingEntryDto(
    @SerialName("rank") val rank: Int = 0,
    @SerialName("alias") val alias: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("score") val score: Int = 0,
    @SerialName("own") val own: Boolean = false,
    @SerialName("countries") val countries: List<String> = emptyList(),
    @SerialName("profiles") val profiles: List<CoupleRankingProfileDto> = emptyList(),
    @SerialName("daysTogether") val daysTogether: Int = 0,
    @SerialName("loyaltyIndex") val loyaltyIndex: Int = 0,
    @SerialName("tier") val tier: String = ""
) {
    val displayTitle: String
        get() = when {
            profiles.isNotEmpty() -> profiles.joinToString(" & ") { it.name.ifBlank { "Member" } }
            title.isNotBlank() -> title
            own -> "Your Couple (${alias.ifBlank { "You" }})"
            alias.isNotBlank() -> "Couple #$alias"
            else -> "Couple #$rank"
        }
}

@Serializable
data class CoupleRankingResponse(
    @SerialName("joined") val joined: List<String> = emptyList(),
    @SerialName("sharing") val sharing: List<String> = emptyList(),
    @SerialName("countries") val countries: List<String> = emptyList(),
    @SerialName("total") val total: Int = 0,
    @SerialName("optedIn") val optedIn: Boolean = false,
    @SerialName("entries") val entries: List<CoupleRankingEntryDto> = emptyList(),
    @SerialName("rankings") val rankings: List<CoupleRankingEntryDto> = emptyList(),
    @SerialName("mySpace") val mySpace: JsonElement? = null
) {
    val allEntries: List<CoupleRankingEntryDto> get() = if (entries.isNotEmpty()) entries else rankings
}

@Serializable
data class CoupleRankingOptInRequest(
    @SerialName("spaceId") val spaceId: String,
    @SerialName("enabled") val enabled: Boolean,
    @SerialName("shareProfile") val shareProfile: Boolean? = null
)

@Serializable
data class CouplePulseDimensionDto(
    @SerialName("mine") val mine: Double? = null,
    @SerialName("partner") val partner: Double? = null,
    @SerialName("average") val average: Double? = null,
    @SerialName("gap") val gap: Double? = null
)

@Serializable
data class CouplePulseDimensionsDto(
    @SerialName("connection") val connection: CouplePulseDimensionDto = CouplePulseDimensionDto(),
    @SerialName("communication") val communication: CouplePulseDimensionDto = CouplePulseDimensionDto(),
    @SerialName("trust") val trust: CouplePulseDimensionDto = CouplePulseDimensionDto(),
    @SerialName("support") val support: CouplePulseDimensionDto = CouplePulseDimensionDto(),
    @SerialName("fun") val funValue: CouplePulseDimensionDto = CouplePulseDimensionDto(),
    @SerialName("growth") val growth: CouplePulseDimensionDto = CouplePulseDimensionDto()
)

@Serializable
data class CouplePulseEntryDto(
    @SerialName("id") val id: String = "",
    @SerialName("period") val period: String = "",
    @SerialName("connection") val connection: Double? = null,
    @SerialName("communication") val communication: Double? = null,
    @SerialName("trust") val trust: Double? = null,
    @SerialName("support") val support: Double? = null,
    @SerialName("fun") val funValue: Double? = null,
    @SerialName("growth") val growth: Double? = null,
    @SerialName("gratitude") val gratitude: String? = null,
    @SerialName("concern") val concern: String? = null,
    @SerialName("shareWithPartner") val shareWithPartner: Boolean? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class CouplePulseReflectionDto(
    @SerialName("gratitude") val gratitude: String = "",
    @SerialName("concern") val concern: String = ""
)

@Serializable
data class CouplePulseReflectionsDto(
    @SerialName("mine") val mine: CouplePulseReflectionDto? = null,
    @SerialName("partner") val partner: CouplePulseReflectionDto? = null
)

@Serializable
data class CouplePulseConversationStarterDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("priority") val priority: String = "low"
)

@Serializable
data class CouplePulseActionDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("assignedTo") val assignedTo: String? = null,
    @SerialName("status") val status: String = "open",
    @SerialName("completedAt") val completedAt: String? = null
)

@Serializable
data class CouplePulseHistoryDto(
    @SerialName("period") val period: String = "",
    @SerialName("score") val score: Double? = null,
    @SerialName("participantCount") val participantCount: Int = 0,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class CouplePulseResponse(
    @SerialName("period") val period: String = "",
    @SerialName("status") val status: String = "needs_input",
    @SerialName("score") val score: Double? = null,
    @SerialName("trend") val trend: String = "new",
    @SerialName("dimensions") val dimensions: CouplePulseDimensionsDto = CouplePulseDimensionsDto(),
    @SerialName("mine") val mine: CouplePulseEntryDto? = null,
    @SerialName("partner") val partner: CouplePulseEntryDto? = null,
    @SerialName("reflections") val reflections: CouplePulseReflectionsDto = CouplePulseReflectionsDto(),
    @SerialName("conversationStarters") val conversationStarters: List<CouplePulseConversationStarterDto> = emptyList(),
    @SerialName("actions") val actions: List<CouplePulseActionDto> = emptyList(),
    @SerialName("history") val history: List<CouplePulseHistoryDto> = emptyList()
)

@Serializable
data class CreateCouplePulseRequest(
    @SerialName("connection") val connection: Int,
    @SerialName("communication") val communication: Int,
    @SerialName("trust") val trust: Int,
    @SerialName("support") val support: Int,
    @SerialName("fun") val funValue: Int,
    @SerialName("growth") val growth: Int,
    @SerialName("gratitude") val gratitude: String = "",
    @SerialName("concern") val concern: String = "",
    @SerialName("privateNote") val privateNote: String = "",
    @SerialName("shareWithPartner") val shareWithPartner: Boolean
)

@Serializable
data class CouplePulseSubmitResponse(
    @SerialName("entry") val entry: CouplePulseEntryDto? = null,
    @SerialName("pulse") val pulse: CouplePulseResponse = CouplePulseResponse()
)

@Serializable
data class UpdateCouplePulseActionRequest(
    @SerialName("status") val status: String
)

@Serializable
data class CouplePulseActionUpdateResponse(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("assignedTo") val assignedTo: String? = null,
    @SerialName("status") val status: String = "open",
    @SerialName("completedAt") val completedAt: String? = null,
    @SerialName("action") val action: CouplePulseActionDto? = null
)
