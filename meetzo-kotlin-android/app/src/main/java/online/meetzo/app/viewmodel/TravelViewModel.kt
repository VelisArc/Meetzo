package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.CreateTravelTripRequest
import online.meetzo.app.networking.apis.TravelProfileUpsertRequest
import online.meetzo.app.repository.TravelRepository
import javax.inject.Inject

@HiltViewModel
class TravelViewModel @Inject constructor(
    private val repo: TravelRepository
) : ViewModel() {
    suspend fun getSummary() = repo.getSummary()
    suspend fun upsertProfile(request: TravelProfileUpsertRequest) = repo.upsertProfile(request)
    suspend fun discover(city: String? = null) = repo.discover(city)
    suspend fun getTrips() = repo.getTrips()
    suspend fun createTrip(request: CreateTravelTripRequest) = repo.createTrip(request)
    suspend fun updateTripStatus(tripId: String, status: String) = repo.updateTripStatus(tripId, status)
    suspend fun deleteTrip(tripId: String) = repo.deleteTrip(tripId)
    suspend fun getTripAlerts(tripId: String) = repo.getTripAlerts(tripId)
    suspend fun markAlertRead(alertId: String) = repo.markAlertRead(alertId)
    suspend fun checkInSafe(tripId: String, status: String = "safe", note: String? = null) =
        repo.checkInSafe(tripId, status, note)
}
