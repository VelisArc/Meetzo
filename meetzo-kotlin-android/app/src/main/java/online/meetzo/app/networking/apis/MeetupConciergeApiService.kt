package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import okhttp3.ResponseBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Streaming

/**
 * Meetup Concierge (Venues, Availability, Ideas, Date Proposals, iCal) API endpoints
 * matching `meetzo-server/src/server/meetupConcierge.ts`.
 */
interface MeetupConciergeApiService {

    @GET("api/meetup/proposals")
    @Headers("Content-Type: application/json")
    suspend fun getProposals(@Query("view") view: String = "all"): Response<MeetupProposalsResponse>

    @GET("api/meetup/proposals/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getProposalDetail(@Path("id") id: String): Response<JsonElement>

    @POST("api/meetup/proposals")
    @Headers("Content-Type: application/json")
    suspend fun createProposal(@Body request: CreateMeetupProposalRequest): Response<MeetupProposalResponse>

    @POST("api/meetup/proposals/{id}/{action}")
    @Headers("Content-Type: application/json")
    suspend fun actOnProposal(
        @Path("id") id: String,
        @Path("action") action: String, // accept, decline, cancel, counter, feedback
        @Body request: MeetupProposalActionRequest = MeetupProposalActionRequest()
    ): Response<OkResponse>

    @GET("api/meetup/venues")
    @Headers("Content-Type: application/json")
    suspend fun getVenues(
        @Query("q") query: String? = null,
        @Query("city") city: String? = null,
        @Query("limit") limit: Int = 40
    ): Response<MeetupVenuesResponse>

    @GET("api/meetup/venues/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getVenueDetail(@Path("id") id: String): Response<MeetupVenueDto>

    @POST("api/meetup/venues")
    @Headers("Content-Type: application/json")
    suspend fun createVenue(@Body request: CreateMeetupVenueRequest): Response<MeetupVenueResponse>

    @GET("api/meetup/venues/favorites")
    @Headers("Content-Type: application/json")
    suspend fun getFavoriteVenues(): Response<MeetupVenuesResponse>

    @POST("api/meetup/venues/{id}/favorite")
    @Headers("Content-Type: application/json")
    suspend fun favoriteVenue(@Path("id") id: String): Response<OkResponse>

    @DELETE("api/meetup/venues/{id}/favorite")
    @Headers("Content-Type: application/json")
    suspend fun unfavoriteVenue(@Path("id") id: String): Response<OkResponse>

    @GET("api/meetup/availability")
    @Headers("Content-Type: application/json")
    suspend fun getAvailability(): Response<MeetupAvailabilityResponse>

    @GET("api/meetup/availability/overlap/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun getAvailabilityOverlap(@Path("uid") uid: String): Response<MeetupAvailabilityOverlapResponse>

    @PUT("api/meetup/availability")
    @Headers("Content-Type: application/json")
    suspend fun saveAvailability(@Body request: SaveMeetupAvailabilityRequest): Response<MeetupAvailabilityResponse>

    @GET("api/meetup/ideas")
    @Headers("Content-Type: application/json")
    suspend fun getIdeas(@Query("matchId") matchId: String): Response<MeetupIdeasResponse>

    @GET("api/meetup/stats")
    @Headers("Content-Type: application/json")
    suspend fun getStats(): Response<MeetupStatsDto>

    @GET("api/meetup/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun getCalendarToken(): Response<CoupleCalendarTokenResponse>

    @POST("api/meetup/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun createCalendarToken(): Response<CoupleCalendarTokenResponse>

    @DELETE("api/meetup/calendar-token")
    @Headers("Content-Type: application/json")
    suspend fun revokeCalendarToken(): Response<OkResponse>

    @Streaming
    @GET("api/meetup/calendar/{token}")
    suspend fun downloadCalendarFeed(@Path("token") token: String): Response<ResponseBody>
}

@Serializable
data class MeetupVenueInfoDto(
    @SerialName("id") val id: String? = null,
    @SerialName("label") val label: String = "",
    @SerialName("address") val address: String = "",
    @SerialName("url") val url: String? = null
)

@Serializable
data class MeetupProposalDto(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("role") val role: String = "proposer",
    @SerialName("counterpartName") val counterpartName: String = "",
    @SerialName("counterpartPhoto") val counterpartPhoto: String? = null,
    @SerialName("scheduledAt") val scheduledAt: String = "",
    @SerialName("durationMinutes") val durationMinutes: Int = 90,
    @SerialName("activity") val activity: String = "coffee",
    @SerialName("note") val note: String = "",
    @SerialName("status") val status: String = "pending",
    @SerialName("venue") val venue: MeetupVenueInfoDto = MeetupVenueInfoDto()
)

@Serializable
data class MeetupProposalsResponse(
    @SerialName("items") val items: List<MeetupProposalDto> = emptyList()
)

@Serializable
data class MeetupProposalResponse(
    @SerialName("proposal") val proposal: MeetupProposalDto? = null
)

@Serializable
data class CreateMeetupProposalRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("scheduledAt") val scheduledAt: String,
    @SerialName("durationMinutes") val durationMinutes: Int = 90,
    @SerialName("activity") val activity: String = "coffee",
    @SerialName("venueId") val venueId: String? = null,
    @SerialName("venueLabel") val venueLabel: String = "",
    @SerialName("venueAddress") val venueAddress: String = "",
    @SerialName("venueUrl") val venueUrl: String? = null,
    @SerialName("note") val note: String = ""
)

@Serializable
data class MeetupProposalActionRequest(
    @SerialName("scheduledAt") val scheduledAt: String? = null,
    @SerialName("note") val note: String? = null,
    @SerialName("rating") val rating: Int? = null
)

@Serializable
data class MeetupVenueDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("category") val category: String = "cafe",
    @SerialName("address") val address: String = "",
    @SerialName("city") val city: String = "",
    @SerialName("country") val country: String = "",
    @SerialName("website") val website: String? = null,
    @SerialName("photoUrl") val photoUrl: String? = null,
    @SerialName("priceLevel") val priceLevel: Int = 2,
    @SerialName("rating") val rating: Double = 0.0,
    @SerialName("verified") val verified: Boolean = false
)

@Serializable
data class MeetupVenuesResponse(
    @SerialName("items") val items: List<MeetupVenueDto> = emptyList()
)

@Serializable
data class MeetupVenueResponse(
    @SerialName("venue") val venue: MeetupVenueDto? = null
)

@Serializable
data class CreateMeetupVenueRequest(
    @SerialName("name") val name: String,
    @SerialName("city") val city: String,
    @SerialName("country") val country: String = "",
    @SerialName("address") val address: String = "",
    @SerialName("category") val category: String = "cafe",
    @SerialName("description") val description: String = "",
    @SerialName("priceLevel") val priceLevel: Int = 2
)

@Serializable
data class AvailabilityWindowDto(
    @SerialName("weekday") val weekday: Int = 6,
    @SerialName("startMinute") val startMinute: Int = 1080,
    @SerialName("endMinute") val endMinute: Int = 1260,
    @SerialName("timezone") val timezone: String = "UTC"
)

@Serializable
data class MeetupAvailabilityResponse(
    @SerialName("windows") val windows: List<AvailabilityWindowDto> = emptyList()
)

@Serializable
data class MeetupAvailabilityOverlapResponse(
    @SerialName("uid") val uid: String = "",
    @SerialName("slots") val slots: List<MeetupIdeaSlot> = emptyList()
)

@Serializable
data class SaveMeetupAvailabilityRequest(
    @SerialName("windows") val windows: List<AvailabilityWindowDto>
)

@Serializable
data class MeetupIdeaSlot(
    @SerialName("start") val start: String = "",
    @SerialName("end") val end: String = "",
    @SerialName("minutes") val minutes: Int = 60
)

@Serializable
data class MeetupIdeasPartner(
    @SerialName("name") val name: String = ""
)

@Serializable
data class MeetupIdeasResponse(
    @SerialName("city") val city: String = "",
    @SerialName("partner") val partner: MeetupIdeasPartner = MeetupIdeasPartner(),
    @SerialName("hasAvailability") val hasAvailability: Boolean = false,
    @SerialName("slots") val slots: List<MeetupIdeaSlot> = emptyList(),
    @SerialName("venues") val venues: List<MeetupVenueDto> = emptyList()
)

@Serializable
data class MeetupStatsDto(
    @SerialName("total") val total: Int = 0,
    @SerialName("favoriteVenues") val favoriteVenues: Int = 0,
    @SerialName("feedbackGiven") val feedbackGiven: Int = 0,
    @SerialName("averageRatingReceived") val averageRatingReceived: Double? = null
)
