package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Streaming

/**
 * Time Capsule endpoints matching `meetzo-server/src/server/timeCapsules.ts`.
 *
 * A sealed capsule hides its message from the recipient. The sender can still
 * read and edit their own sealed message; once delivered, the recipient can
 * open it through the same server-enforced state transition as the web client.
 */
interface TimeCapsulesApiService {

    @GET("api/capsules")
    @Headers("Content-Type: application/json")
    suspend fun list(
        @Query("box") box: String = "inbox",
        @Query("status") status: String? = null,
        @Query("limit") limit: Int = 50
    ): Response<TimeCapsuleListResponse>

    @POST("api/capsules")
    @Headers("Content-Type: application/json")
    suspend fun create(@Body request: CreateTimeCapsuleRequest): Response<TimeCapsuleResponse>

    @GET("api/capsules/stats")
    @Headers("Content-Type: application/json")
    suspend fun stats(): Response<TimeCapsuleStatsResponse>

    @GET("api/capsules/{id}")
    @Headers("Content-Type: application/json")
    suspend fun get(@Path("id") id: String): Response<TimeCapsuleResponse>

    @PATCH("api/capsules/{id}")
    @Headers("Content-Type: application/json")
    suspend fun update(
        @Path("id") id: String,
        @Body request: UpdateTimeCapsuleRequest
    ): Response<TimeCapsuleResponse>

    @DELETE("api/capsules/{id}")
    @Headers("Content-Type: application/json")
    suspend fun cancel(@Path("id") id: String): Response<OkResponse>

    @POST("api/capsules/{id}/open")
    @Headers("Content-Type: application/json")
    suspend fun open(@Path("id") id: String): Response<TimeCapsuleResponse>

    @POST("api/capsules/{id}/reaction")
    @Headers("Content-Type: application/json")
    suspend fun react(
        @Path("id") id: String,
        @Body request: TimeCapsuleReactionRequest
    ): Response<OkResponse>

    @GET("api/capsules/{id}/media")
    @Streaming
    suspend fun media(@Path("id") id: String): Response<ResponseBody>

    @DELETE("api/capsules/{id}/media")
    @Headers("Content-Type: application/json")
    suspend fun removeMedia(@Path("id") id: String): Response<OkResponse>
}

@Serializable
data class TimeCapsulePersonDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("photo") val photo: String? = null
)

@Serializable
data class TimeCapsuleDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("theme") val theme: String = "rose",
    @SerialName("unlockAt") val unlockAt: String = "",
    @SerialName("status") val status: String = "sealed",
    @SerialName("deliveredAt") val deliveredAt: String? = null,
    @SerialName("openedAt") val openedAt: String? = null,
    @SerialName("reaction") val reaction: String? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("sender") val sender: TimeCapsulePersonDto = TimeCapsulePersonDto(),
    @SerialName("recipient") val recipient: TimeCapsulePersonDto = TimeCapsulePersonDto(),
    @SerialName("isSender") val isSender: Boolean = false,
    @SerialName("isRecipient") val isRecipient: Boolean = false,
    @SerialName("locked") val locked: Boolean = true,
    @SerialName("unlockDue") val unlockDue: Boolean = false,
    @SerialName("canOpen") val canOpen: Boolean = false,
    @SerialName("canEdit") val canEdit: Boolean = false,
    @SerialName("canCancel") val canCancel: Boolean = false,
    @SerialName("canReact") val canReact: Boolean = false,
    @SerialName("hasMedia") val hasMedia: Boolean = false,
    @SerialName("message") val message: String? = null
)

@Serializable
data class TimeCapsuleCountsDto(
    @SerialName("sealedSent") val sealedSent: Int = 0,
    @SerialName("sealedReceived") val sealedReceived: Int = 0,
    @SerialName("awaitingOpen") val awaitingOpen: Int = 0,
    @SerialName("opened") val opened: Int = 0
)

@Serializable
data class TimeCapsuleListResponse(
    @SerialName("items") val items: List<TimeCapsuleDto> = emptyList(),
    @SerialName("total") val total: Int = 0,
    @SerialName("nextOffset") val nextOffset: Int? = null,
    @SerialName("counts") val counts: TimeCapsuleCountsDto = TimeCapsuleCountsDto()
)

@Serializable
data class TimeCapsuleResponse(
    @SerialName("capsule") val capsule: TimeCapsuleDto? = null
)

@Serializable
data class TimeCapsuleStatsDto(
    @SerialName("sealedSent") val sealedSent: Int = 0,
    @SerialName("deliveredSent") val deliveredSent: Int = 0,
    @SerialName("sealedReceived") val sealedReceived: Int = 0,
    @SerialName("awaitingOpen") val awaitingOpen: Int = 0,
    @SerialName("openedReceived") val openedReceived: Int = 0,
    @SerialName("reacted") val reacted: Int = 0,
    @SerialName("nextUnlockAt") val nextUnlockAt: String? = null,
    @SerialName("nextUnlockTitle") val nextUnlockTitle: String? = null
)

@Serializable
data class TimeCapsuleIdeaDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("prompt") val prompt: String = ""
)

@Serializable
data class TimeCapsuleStatsResponse(
    @SerialName("stats") val stats: TimeCapsuleStatsDto = TimeCapsuleStatsDto(),
    @SerialName("ideas") val ideas: List<TimeCapsuleIdeaDto> = emptyList()
)

@Serializable
data class CreateTimeCapsuleRequest(
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("recipientUid") val recipientUid: String? = null,
    @SerialName("spaceId") val spaceId: String? = null,
    @SerialName("title") val title: String,
    @SerialName("message") val message: String,
    @SerialName("unlockAt") val unlockAt: String,
    @SerialName("theme") val theme: String = "rose"
)

@Serializable
data class UpdateTimeCapsuleRequest(
    @SerialName("title") val title: String? = null,
    @SerialName("message") val message: String? = null,
    @SerialName("unlockAt") val unlockAt: String? = null,
    @SerialName("theme") val theme: String? = null
)

@Serializable
data class TimeCapsuleReactionRequest(
    @SerialName("reaction") val reaction: String
)
