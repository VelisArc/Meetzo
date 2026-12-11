package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/** API contract for the activity inbox and private saved-profile list. */
interface ActivityApiService {
    @GET("api/likes")
    @Headers("Content-Type: application/json")
    suspend fun getLikes(@Query("type") type: String? = null): Response<List<LikeActivity>>

    @GET("api/profile-views")
    @Headers("Content-Type: application/json")
    suspend fun getProfileViews(): Response<List<ProfileViewActivity>>

    @DELETE("api/profile-views")
    @Headers("Content-Type: application/json")
    suspend fun clearProfileViews(): Response<OkResponse>

    @GET("api/compliments")
    @Headers("Content-Type: application/json")
    suspend fun getCompliments(): Response<List<ComplimentActivity>>

    @POST("api/compliment")
    @Headers("Content-Type: application/json")
    suspend fun sendCompliment(@Body request: SendComplimentRequest): Response<SendComplimentResponse>

    @GET("api/saved-profiles")
    @Headers("Content-Type: application/json")
    suspend fun getSavedProfiles(
        @Query("offset") offset: Int = 0,
        @Query("limit") limit: Int = 40
    ): Response<SavedProfilesResponse>

    @PUT("api/saved-profiles")
    @Headers("Content-Type: application/json")
    suspend fun saveProfile(@Body request: SaveProfileRequest): Response<SavedStatusResponse>

    @DELETE("api/saved-profiles/{targetUid}")
    @Headers("Content-Type: application/json")
    suspend fun removeSavedProfile(@Path("targetUid") targetUid: String): Response<SavedStatusResponse>
}

@Serializable
data class LikeActivity(
    @SerialName("id") val idRaw: JsonElement? = null,
    @SerialName("fromUid") val fromUid: String = "",
    @SerialName("toUid") val toUid: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("isSuperLike") val isSuperLike: Boolean = false
) {
    val id: String
        get() = (idRaw as? JsonPrimitive)?.content ?: ""
}

@Serializable
data class ProfileViewActivity(
    @SerialName("viewerUid") val viewerUid: String = "",
    @SerialName("viewedAt") val viewedAt: String = ""
)

@Serializable
data class ComplimentActivity(
    @SerialName("id") val idRaw: JsonElement? = null,
    @SerialName("fromUid") val fromUid: String = "",
    @SerialName("toUid") val toUid: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("sent") val sent: Boolean = false
) {
    val id: String
        get() = (idRaw as? JsonPrimitive)?.content ?: ""
}

@Serializable
data class SendComplimentRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("text") val text: String
)

@Serializable
data class SendComplimentResponse(
    @SerialName("matched") val matched: Boolean = false,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("id") val id: String? = null,
    @SerialName("likesRemaining") val likesRemaining: Int? = null
)

