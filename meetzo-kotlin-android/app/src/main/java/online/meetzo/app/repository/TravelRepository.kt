package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Travel Mode, trips, safety check-ins, and destination discovery.
 */
@Singleton
class TravelRepository @Inject constructor() : BaseRepository() {
    private val api: TravelApiService = apiClient.travelApi()

    suspend fun getSummary(): Result<TravelSummaryResponse> =
        safeApiCall("Failed to load travel summary") { api.getTravelSummary() }

    suspend fun getProfile(): Result<TravelProfileDto> =
        safeApiCall("Failed to load travel profile") { api.getTravelProfile() }

    suspend fun upsertProfile(request: TravelProfileUpsertRequest): Result<TravelProfileDto> =
        safeApiCall("Failed to save travel passport") { api.upsertTravelProfile(request) }

    suspend fun discover(city: String? = null): Result<TravelDiscoverResponse> =
        safeApiCall("Failed to explore destination") { api.discoverDestination(city) }

    suspend fun getTrips(): Result<List<TravelTripDto>> =
        safeApiCall("Failed to load trips") { api.getTrips() }

    suspend fun createTrip(request: CreateTravelTripRequest): Result<TravelTripDto> =
        safeApiCall("Failed to create trip") { api.createTrip(request) }

    suspend fun updateTripStatus(tripId: String, status: String): Result<TravelTripDto> =
        safeApiCall("Failed to update trip") { api.updateTrip(tripId, UpdateTravelTripRequest(status = status)) }

    suspend fun deleteTrip(tripId: String): Result<Unit> =
        safeUnitCall("Failed to delete trip") { api.deleteTrip(tripId) }

    suspend fun getTripAlerts(tripId: String): Result<List<TravelSafetyAlertDto>> =
        safeApiCall("Failed to load trip alerts") { api.getTripAlerts(tripId) }

    suspend fun markAlertRead(alertId: String): Result<Unit> =
        safeUnitCall("Failed to mark alert read") { api.markAlertRead(alertId) }

    suspend fun checkInSafe(tripId: String, status: String = "safe", note: String? = null): Result<TravelSafetyCheckinDto> =
        safeApiCall("Failed to record safety check-in") {
            api.createTripCheckin(tripId, TravelSafetyCheckinRequest(status = status, note = note))
        }
}
