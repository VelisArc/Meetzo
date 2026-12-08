package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Events, Community Events, Check-in & Speed Dating.
 */
@Singleton
class EventsRepository @Inject constructor() : BaseRepository() {

    private val api: EventsApiService = apiClient.eventsApi()

    suspend fun getEvents(category: String? = null, nearLocation: String? = null): Result<List<EventDto>> =
        safeApiCall("Failed to load events") { api.getEvents(category, nearLocation) }.map { it.events }

    suspend fun discoverCommunityEvents(city: String? = null, category: String? = null): Result<List<EventDto>> =
        safeApiCall("Failed to discover community events") {
            api.discoverCommunityEvents(city, category)
        }.map { it.events }

    suspend fun getCommunityEvents(): Result<List<EventDto>> =
        safeApiCall("Failed to load my events") { api.getCommunityEvents() }.map { it.events }

    suspend fun createCommunityEvent(request: CreateCommunityEventRequest): Result<EventDto?> =
        safeApiCall("Failed to create event") { api.createCommunityEvent(request) }.map { it.event }

    suspend fun rsvpCommunityEvent(eventId: String, status: String = "going"): Result<Unit> =
        safeUnitCall("Failed to update RSVP") {
            api.rsvpCommunityEvent(eventId, EventRsvpRequest(status))
        }

    suspend fun checkinToEvent(eventId: String, location: String? = null): Result<EventCheckinResponse> =
        safeApiCall("Check-in failed") { api.checkinToEvent(EventCheckinRequest(eventId, location)) }

    suspend fun checkinCommunityEvent(eventId: String, token: String): Result<EventCheckinResponse> =
        safeApiCall("Event check-in failed") {
            api.checkinCommunityEvent(eventId, CommunityEventCheckinRequest(token = token))
        }

    suspend fun getEventChat(eventId: String): Result<List<EventChatMessageDto>> =
        safeApiCall("Failed to load event chat") { api.getCommunityEventChat(eventId) }.map { it.messages }

    suspend fun postEventChat(eventId: String, message: String): Result<Unit> =
        safeUnitCall("Failed to send message") { api.postCommunityEventChat(eventId, EventChatPostRequest(message)) }

    suspend fun createSpeedDating(title: String, roundMinutes: Int = 5): Result<SpeedDatingSessionDto?> =
        safeApiCall("Failed to create speed dating") {
            api.createSpeedDatingSession(CreateSpeedDatingRequest(title, roundMinutes))
        }.map { it.session }

    suspend fun joinSpeedDating(id: String): Result<Unit> =
        safeUnitCall("Failed to join speed dating") { api.joinSpeedDating(id) }
}
