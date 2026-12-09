@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Events, Community Events & Speed Dating API endpoints matching
 * `meetzo-server/src/server/integratedFeatures.ts` & `ecosystem.ts`.
 */
interface EventsApiService {

    @GET("api/events")
    @Headers("Content-Type: application/json")
    suspend fun getEvents(
        @Query("category") category: String? = null,
        @Query("near_location") nearLocation: String? = null,
        @Query("limit") limit: Int = 50
    ): Response<EventsResponse>

    @POST("api/events/checkin")
    @Headers("Content-Type: application/json")
    suspend fun checkinToEvent(@Body request: EventCheckinRequest): Response<EventCheckinResponse>

    // Community Events
    @GET("api/community/events/discover")
    @Headers("Content-Type: application/json")
    suspend fun discoverCommunityEvents(
        @Query("q") city: String? = null,
        @Query("mode") category: String? = null
    ): Response<CommunityEventsResponse>

    @GET("api/community/events")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityEvents(): Response<List<EventDto>>

    @POST("api/community/events")
    @Headers("Content-Type: application/json")
    suspend fun createCommunityEvent(@Body request: CreateCommunityEventRequest): Response<CommunityEventResponse>

    @PATCH("api/community/events/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateCommunityEvent(
        @Path("id") id: String,
        @Body request: CreateCommunityEventRequest
    ): Response<CommunityEventResponse>

    @POST("api/community/events/{id}/cancel")
    @Headers("Content-Type: application/json")
    suspend fun cancelCommunityEvent(@Path("id") id: String): Response<OkResponse>

    @POST("api/community/events/{id}/rsvp")
    @Headers("Content-Type: application/json")
    suspend fun rsvpCommunityEvent(
        @Path("id") id: String,
        @Body request: EventRsvpRequest
    ): Response<OkResponse>

    @GET("api/community/events/{id}/attendees")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityEventAttendees(@Path("id") id: String): Response<List<EventAttendeeDto>>

    @GET("api/community/events/{id}/chat")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityEventChat(@Path("id") id: String): Response<List<EventChatMessageDto>>

    @POST("api/community/events/{id}/chat")
    @Headers("Content-Type: application/json")
    suspend fun postCommunityEventChat(
        @Path("id") id: String,
        @Body request: EventChatPostRequest
    ): Response<OkResponse>

    @POST("api/community/events/{id}/checkin")
    @Headers("Content-Type: application/json")
    suspend fun checkinCommunityEvent(
        @Path("id") id: String,
        @Body request: CommunityEventCheckinRequest
    ): Response<EventCheckinResponse>

    @POST("api/community/events/{id}/checkin-token")
    @Headers("Content-Type: application/json")
    suspend fun issueCheckinToken(@Path("id") id: String): Response<CheckinTokenResponse>

    @POST("api/community/events/{id}/interest")
    @Headers("Content-Type: application/json")
    suspend fun expressEventInterest(
        @Path("id") id: String,
        @Body request: EventInterestRequest
    ): Response<OkResponse>

    // Speed Dating
    @POST("api/speed-dating")
    @Headers("Content-Type: application/json")
    suspend fun createSpeedDatingSession(@Body request: CreateSpeedDatingRequest): Response<SpeedDatingSessionResponse>

    @GET("api/speed-dating/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getSpeedDatingSession(@Path("id") id: String): Response<SpeedDatingSessionResponse>

    @POST("api/speed-dating/{id}/join")
    @Headers("Content-Type: application/json")
    suspend fun joinSpeedDating(@Path("id") id: String): Response<OkResponse>

    @POST("api/speed-dating/{id}/leave")
    @Headers("Content-Type: application/json")
    suspend fun leaveSpeedDating(@Path("id") id: String): Response<OkResponse>

    @POST("api/speed-dating/{id}/start")
    @Headers("Content-Type: application/json")
    suspend fun startSpeedDating(@Path("id") id: String): Response<OkResponse>

    @POST("api/speed-dating/{id}/vote")
    @Headers("Content-Type: application/json")
    suspend fun voteSpeedDating(
        @Path("id") id: String,
        @Body request: SpeedDatingVoteRequest
    ): Response<OkResponse>
}

@Serializable
data class EventDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("category") val category: String = "",
    @JsonNames("venue_label") @SerialName("location") val location: String = "",
    @SerialName("city") val city: String? = null,
    @JsonNames("starts_at") @SerialName("startsAt") val startsAt: String = "",
    @JsonNames("ends_at") @SerialName("endsAt") val endsAt: String? = null,
    @JsonNames("max_attendees", "capacity") @SerialName("maxAttendees") val maxAttendees: Int? = null,
    @JsonNames("is_active") @SerialName("isActive") val isActiveRaw: JsonElement? = null,
    @JsonNames("cover_image_url") @SerialName("coverImageUrl") val coverImageUrl: String? = null,
    @JsonNames("rsvp_type") @SerialName("rsvpType") val rsvpType: String = "open",
    @JsonNames("rsvp_count") @SerialName("rsvpCount") val rsvpCount: Int = 0,
    @JsonNames("going_count") @SerialName("goingCount") val goingCount: Int = 0,
    @JsonNames("checked_in_count") @SerialName("checkedInCount") val checkedInCount: Int = 0,
    @JsonNames("my_rsvp") @SerialName("myRsvp") val myRsvp: String? = null
) {
    val isActive: Boolean
        get() {
            val raw = isActiveRaw?.toString()?.trim('"')?.lowercase() ?: return true
            return raw == "true" || raw == "1"
        }
}

@Serializable
data class EventsResponse(
    @SerialName("events") val events: List<EventDto> = emptyList()
)

@Serializable
data class CommunityEventsResponse(
    @JsonNames("items") @SerialName("events") val events: List<EventDto> = emptyList()
)

@Serializable
data class CommunityEventResponse(
    @SerialName("event") val event: EventDto? = null
)

@Serializable
data class CreateCommunityEventRequest(
    @SerialName("title") val title: String,
    @SerialName("description") val description: String,
    @SerialName("category") val category: String = "social",
    @SerialName("location") val location: String,
    @SerialName("city") val city: String? = null,
    @SerialName("startsAt") val startsAt: String,
    @SerialName("endsAt") val endsAt: String? = null,
    @SerialName("maxAttendees") val maxAttendees: Int? = null,
    @SerialName("venueLabel") val venueLabel: String = location,
    @SerialName("capacity") val capacity: Int? = maxAttendees
)

@Serializable
data class EventCheckinRequest(
    @SerialName("eventId") val eventId: String,
    @SerialName("location") val location: String? = null
)

@Serializable
data class CommunityEventCheckinRequest(
    @SerialName("token") val token: String? = null,
    @SerialName("code") val code: String? = null
)

@Serializable
data class EventCheckinResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("checkinId") val checkinId: String? = null,
    @SerialName("alreadyCheckedIn") val alreadyCheckedIn: Boolean = false,
    @SerialName("checkedInAt") val checkedInAt: String? = null
)

@Serializable
data class CheckinTokenResponse(
    @SerialName("token") val token: String = "",
    @SerialName("expiresAt") val expiresAt: String? = null
)

@Serializable
data class EventRsvpRequest(
    @SerialName("status") val status: String = "going",
    @SerialName("action") val action: String = if (status == "cancel") "cancel" else "join"
)

@Serializable
data class EventAttendeeDto(
    @SerialName("uid") val uid: String = "",
    @JsonNames("full_name") @SerialName("fullName") val fullName: String = "",
    @SerialName("name") val name: String? = null,
    @SerialName("photo") val photo: String? = null,
    @SerialName("status") val status: String = "going"
)

@Serializable
data class EventAttendeesResponse(
    @SerialName("attendees") val attendees: List<EventAttendeeDto> = emptyList()
)

@Serializable
data class EventChatMessageDto(
    @SerialName("id") val id: String = "",
    @JsonNames("sender_uid") @SerialName("uid") val uid: String = "",
    @JsonNames("full_name", "sender_name") @SerialName("name") val name: String = "",
    @JsonNames("content") @SerialName("message") val message: String = "",
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class EventChatResponse(
    @SerialName("messages") val messages: List<EventChatMessageDto> = emptyList()
)

@Serializable
data class EventChatPostRequest(
    @SerialName("message") val message: String,
    @SerialName("content") val content: String = message
)

@Serializable
data class EventInterestRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("choice") val choice: String = "interested"
)

@Serializable
data class CreateSpeedDatingRequest(
    @SerialName("title") val title: String,
    @SerialName("roundMinutes") val roundMinutes: Int = 5
)

@Serializable
data class SpeedDatingSessionDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("status") val status: String = "lobby",
    @SerialName("roundMinutes") val roundMinutes: Int = 5,
    @SerialName("participantsCount") val participantsCount: Int = 0
)

@Serializable
data class SpeedDatingSessionResponse(
    @SerialName("session") val session: SpeedDatingSessionDto? = null
)

@Serializable
data class SpeedDatingVoteRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("interested") val interested: Boolean
)
