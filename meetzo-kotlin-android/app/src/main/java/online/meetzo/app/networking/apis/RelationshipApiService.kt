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
