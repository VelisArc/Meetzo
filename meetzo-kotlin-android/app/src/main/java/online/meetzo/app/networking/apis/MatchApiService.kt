package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Match & Icebreaker API endpoints matching `meetzo-server/src/server/api.ts`
 * and `meetzo-server/src/server/icebreakers.ts`.
 */
interface MatchApiService {

    @GET("api/matches")
    @Headers("Content-Type: application/json")
    suspend fun getMatches(): Response<List<MatchData>>

    @POST("api/match/{matchId}/unmatch")
    @Headers("Content-Type: application/json")
    suspend fun unmatch(@Path("matchId") matchId: String): Response<OkResponse>

    @POST("api/match/{matchId}/read")
    @Headers("Content-Type: application/json")
    suspend fun markMatchRead(@Path("matchId") matchId: String): Response<OkResponse>

    @POST("api/messages/read")
    @Headers("Content-Type: application/json")
    suspend fun markMessagesRead(@Body request: MarkMatchMessagesReadRequest): Response<OkResponse>

    @GET("api/icebreakers")
    @Headers("Content-Type: application/json")
    suspend fun getIcebreakers(
        @Query("targetUid") targetUid: String? = null,
        @Query("limit") limit: Int = 10
    ): Response<IcebreakersListResponse>

    @POST("api/icebreakers/use")
    @Headers("Content-Type: application/json")
    suspend fun useIcebreaker(@Body request: UseIcebreakerRequest): Response<OkResponse>

    @POST("api/icebreakers/feedback")
    @Headers("Content-Type: application/json")
    suspend fun submitIcebreakerFeedback(@Body request: IcebreakerFeedbackRequest): Response<OkResponse>
}

@Serializable
data class MatchData(
    @SerialName("id") val id: String = "",
    @SerialName("users") val users: List<String> = emptyList(),
    @SerialName("partner") val partner: String = "",
    @SerialName("partnerUid") val partnerUid: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("lastMessageAt") val lastMessageAt: String? = null,
    @SerialName("lastMessage") val lastMessage: String? = null,
    @SerialName("unreadBy") val unreadBy: List<String> = emptyList(),
    @SerialName("hiddenBy") val hiddenBy: List<String> = emptyList(),
    @SerialName("viaSuperLike") val viaSuperLike: Boolean = false
) {
    fun resolvePartnerUid(myUid: String?): String {
        if (partnerUid.isNotBlank()) return partnerUid
        if (partner.isNotBlank()) return partner
        return users.firstOrNull { it != myUid } ?: users.firstOrNull().orEmpty()
    }
}

@Serializable
data class MarkMatchMessagesReadRequest(
    @SerialName("matchId") val matchId: String
)

@Serializable
data class IcebreakerItem(
    @SerialName("id") val id: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("intimacy") val intimacy: Int = 1
)

@Serializable
data class IcebreakersListResponse(
    @SerialName("icebreakers") val icebreakers: List<IcebreakerItem> = emptyList(),
    @SerialName("context") val context: JsonElement? = null,
    @SerialName("intimacy") val intimacy: Int = 1,
    @SerialName("maxIntimacy") val maxIntimacy: Int = 5
)

@Serializable
data class UseIcebreakerRequest(
    @SerialName("icebreakerId") val icebreakerId: String,
    @SerialName("targetUid") val targetUid: String? = null
)

@Serializable
data class IcebreakerFeedbackRequest(
    @SerialName("icebreakerId") val icebreakerId: String,
    @SerialName("verdict") val verdict: String? = null,
    @SerialName("gotReply") val gotReply: Boolean? = null
)
