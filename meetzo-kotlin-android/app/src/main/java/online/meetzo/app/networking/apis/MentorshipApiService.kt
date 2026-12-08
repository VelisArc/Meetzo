package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Mentorship & Experts API endpoints matching `meetzo-server/src/server/mentorship.ts`.
 */
interface MentorshipApiService {

    @GET("api/mentors")
    @Headers("Content-Type: application/json")
    suspend fun getMentors(@Query("specialty") specialty: String? = null): Response<MentorsListResponse>

    @GET("api/experts/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun getExpert(@Path("uid") uid: String): Response<ExpertResponse>

    @GET("api/mentorship/requests")
    @Headers("Content-Type: application/json")
    suspend fun getRequests(): Response<MentorshipRequestsResponse>

    @POST("api/mentorship/request")
    @Headers("Content-Type: application/json")
    suspend fun requestMentorship(@Body request: CreateMentorshipRequest): Response<MentorshipRequestResponse>

    @POST("api/mentorship/{id}/accept")
    @Headers("Content-Type: application/json")
    suspend fun acceptMentorship(@Path("id") id: String): Response<OkResponse>

    @POST("api/mentorship/{id}/complete")
    @Headers("Content-Type: application/json")
    suspend fun completeMentorship(@Path("id") id: String): Response<OkResponse>
}

@Serializable
data class MentorDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String? = null,
    @SerialName("avatar") val avatar: String? = null,
    @SerialName("role") val role: String = "mentor",
    @SerialName("specialty") val specialty: List<String> = emptyList(),
    @SerialName("expertise") val expertise: List<String> = emptyList(),
    @SerialName("verified") val verified: Boolean = false,
    @SerialName("verificationBadge") val verificationBadge: Boolean = false,
    @SerialName("rating") val rating: Double = 0.0,
    @SerialName("reviews") val reviews: Int = 0,
    @SerialName("availability") val availability: String? = null,
    @SerialName("bio") val bio: String? = null
) {
    val displayExpertise: List<String> get() = if (expertise.isNotEmpty()) expertise else specialty
    val isVerified: Boolean get() = verified || verificationBadge
}

@Serializable
data class MentorsListResponse(
    @SerialName("mentors") val mentors: List<MentorDto> = emptyList()
)

@Serializable
data class ExpertResponse(
    @SerialName("expert") val expert: MentorDto? = null
)

@Serializable
data class CreateMentorshipRequest(
    @SerialName("mentorUid") val mentorUid: String,
    @SerialName("goals") val goals: List<String> = emptyList()
)

@Serializable
data class MentorshipRequestDto(
    @SerialName("id") val id: String = "",
    @SerialName("mentorUid") val mentorUid: String = "",
    @SerialName("menteeUid") val menteeUid: String = "",
    @SerialName("mentorName") val mentorName: String? = null,
    @SerialName("status") val status: String = "pending",
    @SerialName("goals") val goals: List<String> = emptyList(),
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class MentorshipRequestResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("request") val request: MentorshipRequestDto? = null
)

@Serializable
data class MentorshipRequestsResponse(
    @SerialName("requests") val requests: List<MentorshipRequestDto> = emptyList()
)
