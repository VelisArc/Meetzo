@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Streaming
import retrofit2.http.PUT
import retrofit2.http.Path

/**
 * Relationship Depth, Prompts, Private Albums & Spotlight API endpoints
 * matching `meetzo-server/src/server/relationshipDepth.ts`.
 */
interface RelationshipApiService {

    // Connection intelligence: the server owns the question ids, attempt
    // limits, score, archetype, and guidance returned by this assessment.
    @GET("api/connection/readiness")
    suspend fun getConnectionReadiness(): Response<ConnectionReadinessResponse>

    @POST("api/connection/readiness")
    suspend fun submitConnectionReadiness(
        @Body request: ConnectionReadinessRequest
    ): Response<ConnectionReadinessSubmissionResponse>

    @GET("api/connection/values-quiz/questions")
    suspend fun getValuesQuizQuestions(): Response<ValuesQuizQuestionsResponse>

    @GET("api/connection/values-quiz/me")
    suspend fun getMyValuesQuiz(): Response<ValuesQuizMeResponse>

    @PUT("api/connection/values-quiz")
    suspend fun submitValuesQuiz(@Body request: SubmitValuesQuizRequest): Response<ValuesQuizMeResponse>

    @GET("api/connection/compatibility/{matchId}")
    suspend fun getMatchCompatibility(@Path("matchId") matchId: String): Response<ConnectionCompatibilityResponse>

    @GET("api/connection/ghosting")
    suspend fun getGhostingRadar(): Response<GhostingRadarResponse>

    @POST("api/connection/ghosting/{matchId}/nudge")
    suspend fun nudgeGhostingMatch(@Path("matchId") matchId: String): Response<GhostingNudgeResponse>

    @GET("api/connection/pulse-insights")
    suspend fun getPulseInsights(): Response<PulseInsightsResponse>

    @GET("api/connection/slow-dating")
    suspend fun getSlowDatingPreferences(): Response<SlowDatingResponse>

    @PUT("api/connection/slow-dating")
    suspend fun updateSlowDatingPreferences(@Body request: SlowDatingUpdateRequest): Response<SlowDatingResponse>

    @GET("api/connection/summary")
    suspend fun getConnectionSummary(): Response<ConnectionSummaryResponse>

    @GET("api/personality/questions")
    suspend fun getPersonalityQuestions(): Response<PersonalityCatalogResponse>

    @GET("api/personality/me")
    suspend fun getMyPersonality(): Response<PersonalityProfileDto>

    @POST("api/personality/assessment")
    suspend fun submitPersonalityAssessment(@Body request: PersonalityAssessmentRequest): Response<PersonalityProfileDto>

    @GET("api/personality/insights")
    suspend fun getPersonalityInsights(): Response<List<PersonalityInsightDto>>

    @PATCH("api/personality/insights/{id}/read")
    suspend fun markPersonalityInsightRead(@Path("id") id: String): Response<OkResponse>

    @GET("api/relationship/prompts")
    @Headers("Content-Type: application/json")
    suspend fun getRelationshipPrompts(): Response<RelationshipPromptsResponse>

    @PUT("api/relationship/prompts/{promptId}")
    @Headers("Content-Type: application/json")
    suspend fun answerRelationshipPrompt(
        @Path("promptId") promptId: String,
        @Body request: RelationshipPromptAnswerRequest
    ): Response<OkResponse>

    @DELETE("api/relationship/prompts/{promptId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteRelationshipPrompt(@Path("promptId") promptId: String): Response<OkResponse>

    @POST("api/relationship/prompts/{answerId}/flag")
    @Headers("Content-Type: application/json")
    suspend fun flagRelationshipPrompt(
        @Path("answerId") answerId: String,
        @Body request: JsonElement
    ): Response<OkResponse>

    @POST("api/relationship/icebreakers/{icebreakerId}/use")
    @Headers("Content-Type: application/json")
    suspend fun useRelationshipIcebreaker(@Path("icebreakerId") icebreakerId: String): Response<OkResponse>

    @POST("api/relationship/icebreakers/{icebreakerId}/feedback")
    @Headers("Content-Type: application/json")
    suspend fun submitIcebreakerFeedback(
        @Path("icebreakerId") icebreakerId: String,
        @Body request: JsonElement
    ): Response<OkResponse>

    @GET("api/relationship/couples")
    @Headers("Content-Type: application/json")
    suspend fun getCoupleRelationships(): Response<List<RelationshipCoupleDto>>

    @POST("api/relationship/couple")
    @Headers("Content-Type: application/json")
    suspend fun requestCoupleRelationship(
        @Body request: RelationshipCoupleInvitationRequest
    ): Response<RelationshipCoupleInvitationActionResponse>

    @GET("api/relationship/couple-invitations")
    @Headers("Content-Type: application/json")
    suspend fun getCoupleInvitations(): Response<RelationshipCoupleInvitationsResponse>

    @POST("api/relationship/couple-invitations/{id}/respond")
    @Headers("Content-Type: application/json")
    suspend fun respondToCoupleInvitation(
        @Path("id") id: String,
        @Body request: RelationshipCoupleInvitationResponseRequest
    ): Response<RelationshipCoupleInvitationActionResponse>

    @POST("api/relationship/couple-invitations/{id}/cancel")
    @Headers("Content-Type: application/json")
    suspend fun cancelCoupleInvitation(@Path("id") id: String): Response<OkResponse>

    // Private Albums
    @GET("api/relationship/albums")
    @Headers("Content-Type: application/json")
    suspend fun getAlbums(): Response<PrivateAlbumsResponse>

    @POST("api/relationship/albums")
    @Headers("Content-Type: application/json")
    suspend fun createAlbum(@Body request: CreatePrivateAlbumRequest): Response<PrivateAlbumResponse>

    @PATCH("api/relationship/albums/{albumId}")
    @Headers("Content-Type: application/json")
    suspend fun updateAlbum(
        @Path("albumId") albumId: String,
        @Body request: JsonElement
    ): Response<PrivateAlbumResponse>

    @DELETE("api/relationship/albums/{albumId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteAlbum(@Path("albumId") albumId: String): Response<OkResponse>

    @GET("api/relationship/albums/{albumId}/items")
    @Headers("Content-Type: application/json")
    suspend fun getAlbumItems(@Path("albumId") albumId: String): Response<AlbumItemsResponse>

    @POST("api/relationship/albums/{albumId}/items")
    @Headers("Content-Type: application/json")
    suspend fun addAlbumItem(
        @Path("albumId") albumId: String,
        @Body request: AddAlbumItemRequest
    ): Response<OkResponse>

    @DELETE("api/relationship/albums/{albumId}/items/{itemId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteAlbumItem(
        @Path("albumId") albumId: String,
        @Path("itemId") itemId: String
    ): Response<OkResponse>

    @Streaming
    @GET("api/relationship/albums/{albumId}/items/{itemId}/content")
    suspend fun getAlbumItemContent(
        @Path("albumId") albumId: String,
        @Path("itemId") itemId: String
    ): Response<ResponseBody>

    @GET("api/relationship/albums/{albumId}/audit")
    @Headers("Content-Type: application/json")
    suspend fun getAlbumAudit(@Path("albumId") albumId: String): Response<JsonElement>

    @POST("api/relationship/albums/{albumId}/request")
    @Headers("Content-Type: application/json")
    suspend fun requestAlbumAccess(@Path("albumId") albumId: String): Response<OkResponse>

    @PATCH("api/relationship/albums/grants/{grantId}")
    @Headers("Content-Type: application/json")
    suspend fun updateAlbumGrant(
        @Path("grantId") grantId: String,
        @Body request: AlbumGrantUpdateRequest
    ): Response<OkResponse>

    @DELETE("api/relationship/albums/grants/{grantId}")
    @Headers("Content-Type: application/json")
    suspend fun revokeAlbumGrant(@Path("grantId") grantId: String): Response<OkResponse>

    // Spotlight
    @GET("api/relationship/spotlight")
    @Headers("Content-Type: application/json")
    suspend fun getSpotlight(): Response<SpotlightStatusResponse>

    @POST("api/relationship/spotlight")
    @Headers("Content-Type: application/json")
    suspend fun activateSpotlight(@Body request: ActivateSpotlightRequest = ActivateSpotlightRequest()): Response<SpotlightStatusResponse>

    @POST("api/relationship/spotlight/cancel")
    @Headers("Content-Type: application/json")
    suspend fun cancelSpotlight(): Response<OkResponse>
}

@Serializable
data class ConnectionReadinessRequest(val answers: List<Int>)

@Serializable
data class ConnectionReadinessLatest(
    val id: String = "",
    val score: Int = 0,
    val archetype: String = "",
    val tips: List<String> = emptyList(),
    val createdAt: String = ""
)

@Serializable
data class ConnectionReadinessResponse(
    val questions: List<String> = emptyList(),
    val latest: ConnectionReadinessLatest? = null,
    val attempts: Int = 0,
    val error: String? = null
)

@Serializable
data class ConnectionReadinessSubmissionResponse(
    val ok: Boolean = false,
    val id: String = "",
    val score: Int = 0,
    val archetype: String = "",
    val tips: List<String> = emptyList(),
    val createdAt: String = "",
    val error: String? = null
)

@Serializable
data class RelationshipPromptDto(
    @SerialName("id") val id: String = "",
    @JsonNames("promptText") @SerialName("question") val question: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("answer") val answer: String? = null
)

@Serializable
data class RelationshipPromptsResponse(
    @SerialName("prompts") val prompts: List<RelationshipPromptDto> = emptyList()
)

@Serializable
data class RelationshipCoupleDto(
    @SerialName("id") val id: String = "",
    @SerialName("uid_a") val uidA: String = "",
    @SerialName("uid_b") val uidB: String = "",
    @SerialName("status") val status: String = "active",
    @SerialName("started_at") val startedAt: String = "",
    @SerialName("updated_at") val updatedAt: String? = null
)

@Serializable
data class RelationshipCoupleInvitationDto(
    @SerialName("id") val id: String = "",
    @SerialName("requester_uid") val requesterUid: String = "",
    @SerialName("invitee_uid") val inviteeUid: String = "",
    @SerialName("other_uid") val otherUid: String = "",
    @SerialName("direction") val direction: String = "incoming",
    @SerialName("status") val status: String = "pending",
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("updated_at") val updatedAt: String = "",
    @SerialName("responded_at") val respondedAt: String? = null
)

@Serializable
data class RelationshipCoupleInvitationsResponse(
    @SerialName("invitations") val invitations: List<RelationshipCoupleInvitationDto> = emptyList()
)

@Serializable
data class RelationshipCoupleInvitationRequest(
    @SerialName("uid_b") val uidB: String
)

@Serializable
data class RelationshipCoupleInvitationResponseRequest(
    @SerialName("response") val response: String
)

@Serializable
data class RelationshipCoupleInvitationActionResponse(
    @SerialName("id") val id: String = "",
    @SerialName("status") val status: String = "pending",
    @SerialName("couple") val couple: RelationshipCoupleDto? = null
)

@Serializable
data class RelationshipPromptAnswerRequest(
    @SerialName("answer") val answer: String
)

@Serializable
data class PrivateAlbumDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("itemCount") val itemCount: Int = 0,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class PrivateAlbumsResponse(
    @SerialName("albums") val albums: List<PrivateAlbumDto> = emptyList()
)

@Serializable
data class PrivateAlbumResponse(
    @SerialName("album") val album: PrivateAlbumDto? = null
)

@Serializable
data class CreatePrivateAlbumRequest(
    @SerialName("title") val title: String,
    @SerialName("description") val description: String = ""
)

@Serializable
data class AlbumItemDto(
    @SerialName("id") val id: String = "",
    @SerialName("url") val url: String = "",
    @SerialName("caption") val caption: String = ""
)

@Serializable
data class AlbumItemsResponse(
    @SerialName("items") val items: List<AlbumItemDto> = emptyList()
)

@Serializable
data class AddAlbumItemRequest(
    @SerialName("url") val url: String,
    @SerialName("caption") val caption: String = ""
)

@Serializable
data class AlbumGrantUpdateRequest(
    @SerialName("status") val status: String, // "approved" | "declined" | "revoked"
    @SerialName("decision") val decision: String = status
)

@Serializable
data class SpotlightStatusResponse(
    @SerialName("active") val activeRaw: JsonElement? = null,
    @SerialName("endsAt") val endsAt: String? = null,
    @SerialName("coins") val coins: Int = 0,
    @SerialName("creditsRemaining") val creditsRemaining: Int = 0
) {
    val active: Boolean
        get() = when (val raw = activeRaw) {
            null -> false
            is JsonObject -> true
            is JsonPrimitive -> raw.content.equals("true", ignoreCase = true)
            else -> false
        }
}

@Serializable
data class ActivateSpotlightRequest(
    @SerialName("durationMinutes") val durationMinutes: Int = 30
)

@Serializable
data class ValuesQuestionDto(
    val id: String = "",
    val dimension: String = "",
    val position: Int = 0
)

@Serializable
data class ValuesQuizQuestionsResponse(
    val version: Int = 1,
    val dimensions: List<String> = emptyList(),
    val questions: List<ValuesQuestionDto> = emptyList()
)

@Serializable
data class ValuesAnswerItem(val id: String, val value: Int)

@Serializable
data class SubmitValuesQuizRequest(val answers: List<ValuesAnswerItem>)

@Serializable
data class ValuesQuizMeResponse(
    val completed: Boolean = false,
    val overall: Int = 0,
    val archetype: String? = null,
    val dimensions: Map<String, Int> = emptyMap(),
    val answers: Map<String, Int> = emptyMap(),
    val updatedAt: String? = null
)

@Serializable
data class PersonalityCompatSummaryDto(
    val score: Int = 0,
    val bigFiveSimilarity: Int = 0,
    val attachmentSynergy: Int = 0,
    val loveLanguageMatch: Boolean = false
)

@Serializable
data class ConnectionCompatibilityResponse(
    val overall: Int = 0,
    val valuesAlignment: Int? = null,
    val interestsAlignment: Int = 0,
    val personalityCompatibility: PersonalityCompatSummaryDto? = null,
    val sharedInterests: List<String> = emptyList(),
    val strengths: List<String> = emptyList(),
    val watchouts: List<String> = emptyList(),
    val actionableTips: List<String> = emptyList()
)

@Serializable
data class GhostingConversationDto(
    val matchId: String = "",
    val partnerUid: String = "",
    val daysSilent: Int = 0,
    val lastSender: String = "me",
    val myMessages: Int = 0,
    val theirMessages: Int = 0,
    val risk: String = "watch",
    val suggestedOpener: String = ""
)

@Serializable
data class GhostingRadarResponse(
    val conversations: List<GhostingConversationDto> = emptyList(),
    val stableCount: Int = 0
)

@Serializable
data class GhostingNudgeResponse(
    val ok: Boolean = false,
    val message: String = ""
)

@Serializable
data class PulseInsightsResponse(
    val totalMatches: Int = 0,
    val activeThreads: Int = 0,
    val balancedThreads: Int = 0,
    val quietThreads: Int = 0,
    val avgReciprocity: Int = 0,
    val overallMomentumScore: Int = 0,
    val recentNudges30d: Int = 0,
    val topTip: String = ""
)

@Serializable
data class SlowDatingPrefsDto(
    val enabled: Boolean = false,
    val maxNewConversationsPerWeek: Int = 3,
    val minDaysBetweenNewMatches: Int = 2
)

@Serializable
data class SlowDatingStatusDto(
    val newConversationsThisWeek: Int = 0,
    val remainingThisWeek: Int = 0,
    val overBudget: Boolean = false
)

@Serializable
data class SlowDatingResponse(
    val preferences: SlowDatingPrefsDto = SlowDatingPrefsDto(),
    val status: SlowDatingStatusDto = SlowDatingStatusDto()
)

@Serializable
data class SlowDatingUpdateRequest(
    val enabled: Boolean,
    val maxNewConversationsPerWeek: Int,
    val minDaysBetweenNewMatches: Int
)

@Serializable
data class ConnectionQuizSummaryDto(
    val completed: Boolean = false,
    val archetype: String? = null
)

@Serializable
data class ConnectionSummaryResponse(
    val quiz: ConnectionQuizSummaryDto = ConnectionQuizSummaryDto(),
    val readiness: ConnectionReadinessLatest? = null,
    val compatibilityReports: Int = 0,
    val slowDating: SlowDatingResponse = SlowDatingResponse()
)

@Serializable
data class PersonalityQuestionDto(
    val id: String = "",
    val trait: String = "",
    val reverse: Boolean = false
)

@Serializable
data class PersonalityCatalogResponse(
    val questions: List<PersonalityQuestionDto> = emptyList(),
    val attachmentStyles: List<String> = emptyList(),
    val loveLanguages: List<String> = emptyList(),
    val communicationStyles: List<String> = emptyList(),
    val conflictStyles: List<String> = emptyList()
)

@Serializable
data class PersonalityProfileDto(
    @SerialName("extraversion") val extraversion: Double = 50.0,
    @SerialName("agreeableness") val agreeableness: Double = 50.0,
    @SerialName("conscientiousness") val conscientiousness: Double = 50.0,
    @SerialName("neuroticism") val neuroticism: Double = 50.0,
    @SerialName("openness") val openness: Double = 50.0,
    @SerialName("attachment_style") val attachmentStyle: String = "secure",
    @SerialName("love_language_primary") val loveLanguagePrimary: String = "quality_time",
    @SerialName("love_language_secondary") val loveLanguageSecondary: String = "words_of_affirmation",
    @SerialName("communication_style") val communicationStyle: String = "direct",
    @SerialName("conflict_style") val conflictStyle: String = "collaborative",
    @SerialName("mbti_type") val mbtiType: String? = null
)

@Serializable
data class PersonalityAssessmentRequest(
    @SerialName("answers") val answers: Map<String, Int>? = null,
    @SerialName("extraversion") val extraversion: Int? = null,
    @SerialName("agreeableness") val agreeableness: Int? = null,
    @SerialName("conscientiousness") val conscientiousness: Int? = null,
    @SerialName("neuroticism") val neuroticism: Int? = null,
    @SerialName("openness") val openness: Int? = null,
    @SerialName("attachment_style") val attachmentStyle: String = "secure",
    @SerialName("love_language_primary") val loveLanguagePrimary: String = "quality_time",
    @SerialName("love_language_secondary") val loveLanguageSecondary: String = "words_of_affirmation",
    @SerialName("communication_style") val communicationStyle: String = "direct",
    @SerialName("conflict_style") val conflictStyle: String = "collaborative"
)

@Serializable
data class PersonalityInsightDto(
    @SerialName("id") val id: String = "",
    @SerialName("insight_type") val insightType: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("content") val content: String = "",
    @SerialName("strength") val strength: String = "medium",
    @SerialName("is_read") val isRead: Int = 0
)
