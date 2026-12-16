@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

/**
 * Retrofit contract for Travel Mode & Destination Safety (`travelMode.ts`).
 */
interface TravelApiService {

    @GET("api/travel/summary")
    @Headers("Content-Type: application/json")
    suspend fun getTravelSummary(): Response<TravelSummaryResponse>

    @GET("api/travel/profile")
    @Headers("Content-Type: application/json")
    suspend fun getTravelProfile(): Response<TravelProfileDto>

    @POST("api/travel/profile")
    @Headers("Content-Type: application/json")
    suspend fun upsertTravelProfile(@Body request: TravelProfileUpsertRequest): Response<TravelProfileDto>

    @GET("api/travel/discover")
    @Headers("Content-Type: application/json")
    suspend fun discoverDestination(@Query("city") city: String? = null): Response<TravelDiscoverResponse>

    @GET("api/travel/trips")
    @Headers("Content-Type: application/json")
    suspend fun getTrips(): Response<List<TravelTripDto>>

    @POST("api/travel/trips")
    @Headers("Content-Type: application/json")
    suspend fun createTrip(@Body request: CreateTravelTripRequest): Response<TravelTripDto>

    @PATCH("api/travel/trips/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateTrip(
        @Path("id") tripId: String,
        @Body request: UpdateTravelTripRequest
    ): Response<TravelTripDto>

    @DELETE("api/travel/trips/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteTrip(@Path("id") tripId: String): Response<OkResponse>

    @GET("api/travel/trips/{id}/alerts")
    @Headers("Content-Type: application/json")
    suspend fun getTripAlerts(@Path("id") tripId: String): Response<List<TravelSafetyAlertDto>>

    @PATCH("api/travel/alerts/{id}/read")
    @Headers("Content-Type: application/json")
    suspend fun markAlertRead(@Path("id") alertId: String): Response<OkResponse>

    @POST("api/travel/trips/{id}/checkin")
    @Headers("Content-Type: application/json")
    suspend fun createTripCheckin(
        @Path("id") tripId: String,
        @Body request: TravelSafetyCheckinRequest
    ): Response<TravelSafetyCheckinDto>

    @GET("api/travel/trips/{id}/checkins")
    @Headers("Content-Type: application/json")
    suspend fun getTripCheckins(@Path("id") tripId: String): Response<List<TravelSafetyCheckinDto>>
}

@Serializable
data class TravelProfileDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("home_city") val homeCity: String? = null,
    @SerialName("home_country") val homeCountry: String? = null,
    @SerialName("current_city") val currentCity: String? = null,
    @SerialName("current_country") val currentCountry: String? = null,
    @SerialName("travel_mode") val travelMode: Int = 0,
    @SerialName("travel_start_date") val travelStartDate: String? = null,
    @SerialName("travel_end_date") val travelEndDate: String? = null,
    @SerialName("privacy_level") val privacyLevel: String = "city",
    @SerialName("auto_expand_matches") val autoExpandMatches: Int = 1
)

@Serializable
data class TravelProfileUpsertRequest(
    @SerialName("home_city") val homeCity: String? = null,
    @SerialName("home_country") val homeCountry: String? = null,
    @SerialName("current_city") val currentCity: String? = null,
    @SerialName("current_country") val currentCountry: String? = null,
    @SerialName("travel_mode") val travelMode: Int = 0,
    @SerialName("travel_start_date") val travelStartDate: String? = null,
    @SerialName("travel_end_date") val travelEndDate: String? = null,
    @SerialName("destination_cities") val destinationCities: List<String> = emptyList(),
    @SerialName("privacy_level") val privacyLevel: String = "city",
    @SerialName("auto_expand_matches") val autoExpandMatches: Int = 1
)

@Serializable
data class TravelTripDto(
    @SerialName("id") val id: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("destination_city") val destinationCity: String = "",
    @SerialName("destination_country") val destinationCountry: String = "",
    @SerialName("start_date") val startDate: String = "",
    @SerialName("end_date") val endDate: String = "",
    @SerialName("purpose") val purpose: String = "leisure",
    @SerialName("status") val status: String = "planned",
    @SerialName("is_public") val isPublic: Int = 0,
    @SerialName("notes") val notes: String? = null
)

@Serializable
data class CreateTravelTripRequest(
    @SerialName("title") val title: String,
    @SerialName("destination_city") val destinationCity: String,
    @SerialName("destination_country") val destinationCountry: String,
    @SerialName("start_date") val startDate: String,
    @SerialName("end_date") val endDate: String,
    @SerialName("purpose") val purpose: String = "leisure",
    @SerialName("is_public") val isPublic: Boolean = false,
    @SerialName("notes") val notes: String? = null
)

@Serializable
data class UpdateTravelTripRequest(
    @SerialName("status") val status: String? = null,
    @SerialName("title") val title: String? = null,
    @SerialName("notes") val notes: String? = null
)

@Serializable
data class TravelSafetyAlertDto(
    @SerialName("id") val id: String = "",
    @SerialName("trip_id") val tripId: String = "",
    @SerialName("alert_type") val alertType: String = "",
    @SerialName("severity") val severity: String = "low",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String? = null,
    @SerialName("is_read") val isRead: Int = 0,
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class TravelSafetyCheckinRequest(
    @SerialName("status") val status: String = "safe",
    @SerialName("location_label") val locationLabel: String? = null,
    @SerialName("note") val note: String? = null
)

@Serializable
data class TravelSafetyCheckinDto(
    @SerialName("id") val id: String = "",
    @SerialName("trip_id") val tripId: String = "",
    @SerialName("status") val status: String = "safe",
    @SerialName("location_label") val locationLabel: String? = null,
    @SerialName("note") val note: String? = null,
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class TravelCountsDto(
    @SerialName("total") val total: Int = 0,
    @SerialName("planned") val planned: Int = 0,
    @SerialName("ongoing") val ongoing: Int = 0,
    @SerialName("completed") val completed: Int = 0,
    @SerialName("unreadAlerts") val unreadAlerts: Int = 0
)

@Serializable
data class TravelSummaryResponse(
    @SerialName("profile") val profile: TravelProfileDto = TravelProfileDto(),
    @SerialName("counts") val counts: TravelCountsDto = TravelCountsDto(),
    @SerialName("activeTrip") val activeTrip: TravelTripDto? = null
)

@Serializable
data class TravelDiscoverMatchDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("fullName") val fullName: String = "",
    @SerialName("age") val age: Int? = null,
    @SerialName("city") val city: String = "",
    @SerialName("country") val country: String? = null,
    @SerialName("bio") val bio: String = "",
    @SerialName("photo") val photo: String? = null,
    @SerialName("verified") val verified: Boolean = false
)

@Serializable
data class TravelDiscoverVenueDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("address") val address: String = "",
    @SerialName("city") val city: String = ""
)

@Serializable
data class TravelDiscoverResponse(
    @SerialName("city") val city: String = "",
    @SerialName("matches") val matches: List<TravelDiscoverMatchDto> = emptyList(),
    @SerialName("venues") val venues: List<TravelDiscoverVenueDto> = emptyList()
)
