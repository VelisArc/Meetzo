package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

interface VirtualEventsApiService {

    @GET("api/virtual-events")
    suspend fun getEvents(
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0,
        @Query("status") status: String = "scheduled",
        @Query("category") category: String = "",
        @Query("eventType") eventType: String = "",
        @Query("search") search: String = "",
        @Query("upcoming") upcoming: Boolean = true
    ): Response<VirtualEventsResponse>

    @GET("api/virtual-events/{eventId}")
    suspend fun getEventDetail(@Path("eventId") eventId: String): Response<EventDetailResponse>

    @POST("api/virtual-events/{eventId}/register")
    suspend fun registerForEvent(@Path("eventId") eventId: String): Response<RegistrationResponse>

    @DELETE("api/virtual-events/{eventId}/register")
    suspend fun cancelRegistration(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/checkin")
    suspend fun checkIn(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events")
    suspend fun createEvent(@Body request: CreateEventRequest): Response<EventResponse>

    @PATCH("api/virtual-events/{eventId}")
    suspend fun updateEvent(@Path("eventId") eventId: String, @Body request: CreateEventRequest): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/cancel")
    suspend fun cancelEvent(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/start")
    suspend fun startEvent(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/end")
    suspend fun endEvent(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/room/join")
    suspend fun joinRoom(@Path("eventId") eventId: String): Response<RoomJoinResponse>

    @POST("api/virtual-events/{eventId}/room/leave")
    suspend fun leaveRoom(@Path("eventId") eventId: String): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/speed-dating/start")
    suspend fun startSpeedDating(@Path("eventId") eventId: String, @Query("duration") duration: Int = 300): Response<EmptyResponse>

    @POST("api/virtual-events/{eventId}/speed-dating/rounds/{roundId}/interest")
    suspend fun expressInterest(@Path("eventId") eventId: String, @Path("roundId") roundId: String, @Body request: InterestRequest): Response<InterestResponse>

    @POST("api/virtual-events/{eventId}/feedback")
    suspend fun submitFeedback(@Path("eventId") eventId: String, @Body request: FeedbackRequest): Response<EmptyResponse>

    @GET("api/virtual-events/{eventId}/analytics")
    suspend fun getAnalytics(@Path("eventId") eventId: String): Response<AnalyticsResponse>


    @Serializable
    data class VirtualEventsResponse(
        val events: List<VirtualEvent> = emptyList(),
        val total: Int = 0,
        val hasMore: Boolean = false
    )

    @Serializable
    data class EventDetailResponse(
        val event: VirtualEvent = VirtualEvent(),
        val registrations: List<EventRegistration> = emptyList(),
        val userRegistration: UserRegistration? = null
    )


    @Serializable
    data class RegistrationResponse(
        val status: String = ""
    )

    @Serializable
    data class RoomJoinResponse(
        val roomId: String = ""
    )

    @Serializable
    data class InterestRequest(
        val interested: Boolean
    )

    @Serializable
    data class InterestResponse(
        val matched: Boolean = false
    )



    @Serializable
    data class FeedbackAnalytics(
        val averageRating: Double = 0.0,
        val totalFeedback: Int = 0,
        val recommendRate: Int = 0
    )

    @Serializable
    data class SpeedDatingAnalytics(
        val totalRounds: Int = 0,
        val totalMatches: Int = 0,
        val matchRate: Int = 0
    )

    @Serializable
    data class AnalyticsResponse(
        val eventId: String = "",
        val registrations: Map<String, Int> = emptyMap(),
        val feedback: FeedbackAnalytics? = null,
        val speedDating: SpeedDatingAnalytics? = null
    )


    @Serializable
    data class VirtualEvent(
        val id: String = "",
        val hostUid: String = "",
        val hostName: String = "",
        val hostPhotos: List<String> = emptyList(),
        val title: String = "",
        val description: String = "",
        val eventType: String = "mixer",
        val category: String = "social",
        val tags: List<String> = emptyList(),
        val startTime: String = "",
        val endTime: String = "",
        val timezone: String = "UTC",
        val maxParticipants: Int = 20,
        val currentParticipants: Int = 0,
        val registeredCount: Int = 0,
        val isPublic: Boolean = true,
        val requiresApproval: Boolean = false,
        val entryFeeCredits: Int = 0,
        val minAge: Int? = null,
        val maxAge: Int? = null,
        val genderPreference: String = "any",
        val location: String? = null,
        val thumbnailUrl: String? = null,
        val status: String = "scheduled",
        val settings: EventSettings = EventSettings(),
        val createdAt: String = "",
        val updatedAt: String = "",
        val attendeeStatus: String? = null
    )

    @Serializable
    data class EventSettings(
        val allowChat: Boolean = true,
        val allowVideo: Boolean = true,
        val allowScreenShare: Boolean = false,
        val matchmakingEnabled: Boolean = false,
        val icebreakersEnabled: Boolean = true,
        val recordingEnabled: Boolean = false,
        val waitlistEnabled: Boolean = true,
        val reminderMinutes: List<Int> = emptyList(),
        val coHosts: List<String> = emptyList(),
        val moderators: List<String> = emptyList()
    )

    @Serializable
    data class EventRegistration(
        val userId: String = "",
        val status: String = "",
        val registeredAt: String = "",
        val attendedAt: String? = null,
        val name: String = "",
        val photos: List<String> = emptyList(),
        val age: Int? = null,
        val city: String? = null
    )

    @Serializable
    data class UserRegistration(
        val status: String = "",
        val registeredAt: String = ""
    )

}

@Serializable
data class CreateEventRequest(
    val title: String,
    val description: String = "",
    val eventType: String = "mixer",
    val category: String = "social",
    val tags: List<String> = emptyList(),
    val startTime: String,
    val endTime: String,
    val timezone: String = "UTC",
    val maxParticipants: Int = 20,
    val isPublic: Boolean = true,
    val requiresApproval: Boolean = false,
    val entryFeeCredits: Int = 0,
    val minAge: Int? = null,
    val maxAge: Int? = null,
    val genderPreference: String = "any",
    val location: String? = null,
    val thumbnailUrl: String? = null
)

@Serializable
data class EventResponse(
    val event: VirtualEventsApiService.VirtualEvent? = null
)
