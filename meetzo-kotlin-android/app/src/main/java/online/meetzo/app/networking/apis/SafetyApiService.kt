@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Date Safety Plans, Trusted Contacts, SOS, Emergency Contacts, Live Location Share & Safety Score
 * API endpoints matching `meetzo-server/src/server/api.ts`, `ecosystem.ts`, `safetyEnhancements.ts`.
 */
interface SafetyApiService {

    @GET("api/dating-pause")
    @Headers("Content-Type: application/json")
    suspend fun getDatingPause(): Response<DatingPauseStateResponse>

    @POST("api/dating-pause/start")
    @Headers("Content-Type: application/json")
    suspend fun startDatingPause(@Body request: DatingPauseStartRequest): Response<DatingPauseMutationResponse>

    @POST("api/dating-pause/extend")
    @Headers("Content-Type: application/json")
    suspend fun extendDatingPause(@Body request: DatingPauseExtendRequest): Response<DatingPauseMutationResponse>

    @POST("api/dating-pause/resume")
    @Headers("Content-Type: application/json")
    suspend fun resumeDatingPause(): Response<JsonElement>

    // Date Safety Plans (api.ts & ecosystem.ts)
    @GET("api/safety/date-plans")
    @Headers("Content-Type: application/json")
    suspend fun getDatePlans(@Query("matchId") matchId: String? = null): Response<List<DatePlanDto>>

    @GET("api/safety/date-plan-share")
    suspend fun getSharedDatePlan(@Query("token") token: String): Response<SharedDatePlanResponse>

    @POST("api/safety/date-plans")
    @Headers("Content-Type: application/json")
    suspend fun createDatePlan(@Body request: CreateDatePlanRequest): Response<DatePlanResponse>

    @POST("api/safety/date-plans/{id}/{action}")
    @Headers("Content-Type: application/json")
    suspend fun actOnDatePlan(
        @Path("id") id: String,
        @Path("action") action: String // check-in or cancel
    ): Response<OkResponse>

    @POST("api/safety/date-plans/{id}/share-contact")
    @Headers("Content-Type: application/json")
    suspend fun shareDatePlanWithContact(
        @Path("id") id: String,
        @Body request: ShareDatePlanRequest
    ): Response<ShareDatePlanResponse>

    @GET("api/safety/video-verification")
    @Headers("Content-Type: application/json")
    suspend fun getVideoVerificationStatus(): Response<JsonElement>

    @POST("api/safety/video-verification")
    @Headers("Content-Type: application/json")
    suspend fun requestVideoVerification(): Response<JsonElement>

    @POST("api/safety/video-verification/{verificationId}/start")
    @Headers("Content-Type: application/json")
    suspend fun startVideoVerification(@Path("verificationId") verificationId: String): Response<JsonElement>

    @POST("api/safety/video-verification/{verificationId}/complete")
    @Headers("Content-Type: application/json")
    suspend fun completeVideoVerification(@Path("verificationId") verificationId: String): Response<OkResponse>

    // Trusted Contacts (ecosystem.ts)
    @GET("api/safety/trusted-contacts")
    @Headers("Content-Type: application/json")
    suspend fun getTrustedContacts(): Response<List<TrustedContactDto>>

    @POST("api/safety/trusted-contacts")
    @Headers("Content-Type: application/json")
    suspend fun addTrustedContact(@Body request: CreateTrustedContactRequest): Response<TrustedContactDto>

    @DELETE("api/safety/trusted-contacts/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteTrustedContact(@Path("id") id: String): Response<OkResponse>

    @POST("api/safety/emergency-contacts/{contactId}/verify")
    @Headers("Content-Type: application/json")
    suspend fun verifyEmergencyContact(
        @Path("contactId") contactId: String,
        @Body request: VerifyEmergencyContactRequest
    ): Response<OkResponse>

    @PUT("api/safety/emergency-contacts/{contactId}")
    @Headers("Content-Type: application/json")
    suspend fun updateEmergencyContact(
        @Path("contactId") contactId: String,
        @Body request: UpdateEmergencyContactRequest
    ): Response<OkResponse>

    @POST("api/safety/trusted-contact/accept")
    @Headers("Content-Type: application/json")
    suspend fun acceptTrustedContact(@Body request: AcceptTrustedContactRequest): Response<OkResponse>

    // Safety Enhancements (safetyEnhancements.ts)
    @GET("api/safety/score")
    @Headers("Content-Type: application/json")
    suspend fun getSafetyScore(): Response<SafetyScoreResponse>

    @GET("api/safety/resources")
    @Headers("Content-Type: application/json")
    suspend fun getSafetyResources(): Response<SafetyResourcesResponse>

    @GET("api/safety/sos")
    @Headers("Content-Type: application/json")
    suspend fun getSosAlerts(): Response<SosAlertsResponse>

    @POST("api/safety/sos")
    @Headers("Content-Type: application/json")
    suspend fun triggerSos(@Body request: TriggerSosRequest): Response<SosAlertResponse>

    @POST("api/safety/sos/{sosId}/acknowledge")
    @Headers("Content-Type: application/json")
    suspend fun acknowledgeSos(@Path("sosId") sosId: String): Response<OkResponse>

    @POST("api/safety/sos/{sosId}/resolve")
    @Headers("Content-Type: application/json")
    suspend fun resolveSos(
        @Path("sosId") sosId: String,
        @Body request: ResolveSosRequest
    ): Response<OkResponse>

    @GET("api/safety/emergency-contacts")
    @Headers("Content-Type: application/json")
    suspend fun getEmergencyContacts(): Response<EmergencyContactsResponse>

    @POST("api/safety/emergency-contacts")
    @Headers("Content-Type: application/json")
    suspend fun addEmergencyContact(@Body request: CreateEmergencyContactRequest): Response<OkResponse>

    @DELETE("api/safety/emergency-contacts/{contactId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteEmergencyContact(@Path("contactId") contactId: String): Response<OkResponse>

    @GET("api/safety/location-shares")
    @Headers("Content-Type: application/json")
    suspend fun getLocationShares(): Response<LocationSharesResponse>

    @POST("api/safety/location-share")
    @Headers("Content-Type: application/json")
    suspend fun startLocationShare(@Body request: StartLocationShareRequest): Response<LocationShareResponse>

    @PUT("api/safety/location-share/{shareId}/location")
    @Headers("Content-Type: application/json")
    suspend fun updateLocationShare(
        @Path("shareId") shareId: String,
        @Body request: LocationShareUpdateRequest
    ): Response<OkResponse>

    @POST("api/safety/location-share/{shareId}/end")
    @Headers("Content-Type: application/json")
    suspend fun endLocationShare(@Path("shareId") shareId: String): Response<OkResponse>

    @POST("api/safety/background-check")
    @Headers("Content-Type: application/json")
    suspend fun requestBackgroundCheck(): Response<JsonElement>

    @GET("api/safety/background-check/{checkId}")
    @Headers("Content-Type: application/json")
    suspend fun getBackgroundCheckStatus(@Path("checkId") checkId: String): Response<JsonElement>

    @GET("api/safety/consent")
    @Headers("Content-Type: application/json")
    suspend fun getConsentRecords(): Response<JsonElement>

    @POST("api/safety/consent")
    @Headers("Content-Type: application/json")
    suspend fun updateConsent(@Body request: SafetyConsentRequest): Response<OkResponse>

    @GET("api/safety/consent/status")
    @Headers("Content-Type: application/json")
    suspend fun getConsentStatus(@Query("consent_type") consentType: String? = null): Response<JsonElement>

    @POST("api/safety/resources/interaction")
    @Headers("Content-Type: application/json")
    suspend fun trackSafetyResourceInteraction(@Body request: SafetyResourceInteractionRequest): Response<OkResponse>

    @POST("api/safety/date-checkin")
    @Headers("Content-Type: application/json")
    suspend fun createDateCheckin(@Body request: CreateSafetyDateCheckinRequest): Response<DateCheckinResponse>

    @GET("api/safety/date-checkins")
    @Headers("Content-Type: application/json")
    suspend fun getDateCheckins(
        @Query("planId") planId: String? = null,
        @Query("matchId") matchId: String? = null,
        @Query("limit") limit: Int = 50
    ): Response<DateCheckinsResponse>

    @POST("api/safety/date-checkin/{checkinId}/respond")
    @Headers("Content-Type: application/json")
    suspend fun respondToDateCheckin(
        @Path("checkinId") checkinId: String,
        @Body request: RespondSafetyDateCheckinRequest
    ): Response<OkResponse>
}

@Serializable
data class DatePlanDto(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("scheduledAt") val scheduledAt: String = "",
    @SerialName("venueLabel") val venueLabel: String = "",
    @SerialName("status") val status: String = "planned",
    @SerialName("checkedInAt") val checkedInAt: String? = null,
    @SerialName("shareExpiresAt") val shareExpiresAt: String? = null,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class DatingPauseDto(
    @SerialName("id") val id: String = "",
    @SerialName("status") val status: String = "active",
    @SerialName("endsAt") val endsAt: String = "",
    @SerialName("remainingDays") val remainingDays: Int = 0,
    @SerialName("durationDays") val durationDays: Int = 0
)

@Serializable
data class DatingPauseStateResponse(
    @SerialName("active") val active: DatingPauseDto? = null
)

@Serializable
data class DatingPauseMutationResponse(
    @SerialName("pause") val pause: DatingPauseDto? = null
)

@Serializable
data class DatingPauseStartRequest(
    @SerialName("durationDays") val durationDays: Int,
    @SerialName("noticeToMatches") val noticeToMatches: Boolean = false
)

@Serializable
data class DatingPauseExtendRequest(
    @SerialName("addDays") val addDays: Int
)

@Serializable
data class SharedDatePlanResponse(
    @SerialName("kind") val kind: String = "date_safety",
    @SerialName("scheduledAt") val scheduledAt: String? = null,
    @SerialName("venueLabel") val venueLabel: String? = null,
    @SerialName("status") val status: String? = null,
    @SerialName("checkedInAt") val checkedInAt: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("title") val title: String? = null,
    @SerialName("description") val description: String? = null,
    @SerialName("venueUrl") val venueUrl: String? = null,
    @SerialName("customSafetyItems") val customSafetyItems: List<String> = emptyList()
)

@Serializable
data class DatePlanResponse(
    @SerialName("plan") val plan: DatePlanDto? = null
)

@Serializable
data class CreateDatePlanRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("scheduledAt") val scheduledAt: String,
    @SerialName("venueLabel") val venueLabel: String = ""
)

@Serializable
data class ShareDatePlanRequest(
    @SerialName("contactId") val contactId: String,
    @SerialName("enableEscalation") val enableEscalation: Boolean = false
)

@Serializable
data class ShareDatePlanResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("inviteSent") val inviteSent: Boolean = false,
    @SerialName("escalationEnabled") val escalationEnabled: Boolean = false,
    @SerialName("shareExpiresAt") val shareExpiresAt: String? = null
)

@Serializable
data class TrustedContactDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("email") val email: String? = null,
    @SerialName("phone") val phone: String? = null,
    @SerialName("status") val status: String = "pending",
    @JsonNames("accepted_at") @SerialName("acceptedAt") val acceptedAt: String? = null
)

@Serializable
data class TrustedContactsResponse(
    @SerialName("contacts") val contacts: List<TrustedContactDto> = emptyList()
)

@Serializable
data class TrustedContactResponse(
    @SerialName("contact") val contact: TrustedContactDto? = null
)

@Serializable
data class CreateTrustedContactRequest(
    @SerialName("name") val name: String,
    @SerialName("email") val email: String? = null,
    @SerialName("phone") val phone: String? = null
)

@Serializable
data class AcceptTrustedContactRequest(
    @SerialName("token") val token: String
)

@Serializable
data class SafetyScoreResponse(
    @SerialName("safetyScore") val safetyScore: SafetyScoreData = SafetyScoreData()
) {
    val score: Int get() = safetyScore.overallScore
    val level: String get() = when {
        score >= 80 -> "excellent"
        score >= 60 -> "good"
        score >= 40 -> "fair"
        else -> "needs_attention"
    }
    val recommendations: List<String> get() = emptyList()
}

@Serializable
data class SafetyScoreData(
    @JsonNames("overall_score") @SerialName("overallScore") val overallScore: Int = 0,
    @JsonNames("verification_score") @SerialName("verificationScore") val verificationScore: Int = 0,
    @JsonNames("behavior_score") @SerialName("behaviorScore") val behaviorScore: Int = 0,
    @JsonNames("engagement_score") @SerialName("engagementScore") val engagementScore: Int = 0,
    @JsonNames("community_score") @SerialName("communityScore") val communityScore: Int = 0
)

@Serializable
data class SafetyResourceDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("url") val url: String? = null,
    @SerialName("phone") val phone: String? = null
)

@Serializable
data class SafetyResourcesResponse(
    @SerialName("resources") val resources: List<SafetyResourceDto> = emptyList()
)

@Serializable
data class SosAlertDto(
    @SerialName("id") val id: String = "",
    @SerialName("status") val status: String = "active",
    @JsonNames("message") @SerialName("notes") val notes: String? = null,
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = "",
    @SerialName("alertLevel") val alertLevel: String? = null,
    @SerialName("trigger_type") val triggerType: String? = null,
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null
)

@Serializable
data class SosAlertsResponse(
    @SerialName("sosAlerts") val sosAlerts: List<SosAlertDto> = emptyList(),
    @SerialName("alerts") val alerts: List<SosAlertDto> = emptyList()
) {
    val allAlerts: List<SosAlertDto> get() = if (sosAlerts.isNotEmpty()) sosAlerts else alerts
}

@Serializable
data class SosAlertResponse(
    @SerialName("sosAlert") val sosAlert: SosAlertDto? = null,
    @SerialName("alert") val alert: SosAlertDto? = null
) {
    val resolvedAlert: SosAlertDto? get() = sosAlert ?: alert
}

@Serializable
data class TriggerSosRequest(
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null,
    @SerialName("notes") val notes: String? = null,
    @SerialName("message") val message: String? = notes,
    @SerialName("triggerType") val triggerType: String = "manual"
)

@Serializable
data class ResolveSosRequest(
    @SerialName("resolution") val resolution: String = "resolved",
    @SerialName("notes") val notes: String = ""
)

@Serializable
data class EmergencyContactsResponse(
    @SerialName("emergencyContacts") val emergencyContacts: List<EmergencyContactDto> = emptyList(),
    @SerialName("contacts") val contacts: List<EmergencyContactDto> = emptyList()
) {
    val allContacts: List<EmergencyContactDto> get() = if (emergencyContacts.isNotEmpty()) emergencyContacts else contacts
}

@Serializable
data class EmergencyContactDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("phone") val phone: String = "",
    @SerialName("email") val email: String? = null,
    @SerialName("relationship") val relationship: String = "friend",
    @SerialName("priority") val priority: Int = 1,
    @JsonNames("canReceiveLocation") @SerialName("can_receive_location") @Serializable(with = FlexibleBoolSerializer::class) val canReceiveLocation: Boolean = true,
    @JsonNames("canReceiveSosAlerts") @SerialName("can_receive_sos_alerts") @Serializable(with = FlexibleBoolSerializer::class) val canReceiveSosAlerts: Boolean = true,
    @JsonNames("isVerified") @SerialName("is_verified") @Serializable(with = FlexibleBoolSerializer::class) val isVerified: Boolean = false,
    @JsonNames("verifiedAt") @SerialName("verified_at") val verifiedAt: String? = null,
    @JsonNames("createdAt") @SerialName("created_at") val createdAt: String? = null,
    @JsonNames("updatedAt") @SerialName("updated_at") val updatedAt: String? = null
)

@Serializable
data class CreateEmergencyContactRequest(
    @SerialName("name") val name: String,
    @SerialName("phone") val phone: String,
    @SerialName("email") val email: String,
    @SerialName("relationship") val relationship: String = "friend",
    @SerialName("priority") val priority: Int = 1,
    @SerialName("canReceiveLocation") val canReceiveLocation: Boolean = true,
    @SerialName("canReceiveSosAlerts") val canReceiveSosAlerts: Boolean = true
)

@Serializable
data class VerifyEmergencyContactRequest(
    @SerialName("code") val code: String
)

@Serializable
data class UpdateEmergencyContactRequest(
    @SerialName("name") val name: String? = null,
    @SerialName("phone") val phone: String? = null,
    @SerialName("email") val email: String? = null,
    @SerialName("relationship") val relationship: String? = null,
    @SerialName("priority") val priority: Int? = null,
    @SerialName("canReceiveLocation") val canReceiveLocation: Boolean? = null,
    @SerialName("canReceiveSosAlerts") val canReceiveSosAlerts: Boolean? = null
)

@Serializable
data class LocationShareDto(
    @SerialName("id") val id: String = "",
    @SerialName("status") val status: String = "active",
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("shareType") val shareType: String? = null,
    @SerialName("shareStartAt") val shareStartAt: String? = null,
    @SerialName("shareEndAt") val shareEndAt: String? = null,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("share_type") val rawShareType: String? = null,
    @SerialName("share_start_at") val rawShareStartAt: String? = null,
    @SerialName("share_end_at") val rawShareEndAt: String? = null,
    @SerialName("match_id") val rawMatchId: String? = null
) {
    val resolvedShareType: String? get() = shareType ?: rawShareType
    val resolvedShareStartAt: String? get() = shareStartAt ?: rawShareStartAt
    val resolvedShareEndAt: String? get() = shareEndAt ?: rawShareEndAt
    val resolvedMatchId: String? get() = matchId ?: rawMatchId
}

@Serializable
data class LocationSharesResponse(
    @SerialName("ownShares") val ownShares: List<LocationShareDto> = emptyList(),
    @SerialName("contactShares") val contactShares: List<LocationShareDto> = emptyList(),
    @SerialName("shares") val shares: List<LocationShareDto> = emptyList()
) {
    val allShares: List<LocationShareDto> get() = ownShares + contactShares + shares
}

@Serializable
data class LocationShareResponse(
    @SerialName("locationShare") val locationShare: LocationShareDto? = null,
    @SerialName("share") val share: LocationShareDto? = null
) {
    val resolvedShare: LocationShareDto? get() = locationShare ?: share
}

@Serializable
data class StartLocationShareRequest(
    @SerialName("dateSafetyPlanId") val dateSafetyPlanId: String? = null,
    @SerialName("matchId") val matchId: String,
    @SerialName("shareType") val shareType: String = "live_continuous",
    @SerialName("trustedContactIds") val trustedContactIds: List<String>,
    @SerialName("shareStartAt") val shareStartAt: String,
    @SerialName("shareEndAt") val shareEndAt: String,
    @SerialName("checkInSchedule") val checkInSchedule: List<SafetyCheckInScheduleItem> = emptyList(),
    @SerialName("autoSosOnMissedCheckins") val autoSosOnMissedCheckins: Int = 3
)

@Serializable
data class SafetyCheckInScheduleItem(
    @SerialName("time") val time: String,
    @SerialName("required") val required: Boolean = true
)

@Serializable
data class LocationShareUpdateRequest(
    @SerialName("latitude") val latitude: Double,
    @SerialName("longitude") val longitude: Double,
    @SerialName("accuracyMeters") val accuracyMeters: Double? = null,
    @SerialName("batteryLevel") val batteryLevel: Int? = null,
    @SerialName("networkType") val networkType: String? = null
)

@Serializable
data class SafetyConsentRequest(
    @SerialName("consentType") val consentType: String,
    @SerialName("status") val status: String,
    @SerialName("version") val version: String = "1.0",
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("metadata") val metadata: JsonElement? = null
)

@Serializable
data class SafetyResourceInteractionRequest(
    @SerialName("resourceId") val resourceId: String,
    @SerialName("interactionType") val interactionType: String,
    @SerialName("timeSpentSeconds") val timeSpentSeconds: Int? = null
)

@Serializable
data class CreateSafetyDateCheckinRequest(
    @SerialName("dateSafetyPlanId") val dateSafetyPlanId: String,
    @SerialName("checkinType") val checkinType: String,
    @SerialName("scheduledAt") val scheduledAt: String
)

@Serializable
data class DateCheckinDto(
    @SerialName("id") val id: String = "",
    @SerialName("dateSafetyPlanId") val dateSafetyPlanId: String = "",
    @SerialName("scheduledAt") val scheduledAt: String = "",
    @SerialName("checkinType") val checkinType: String = "arrival",
    @SerialName("status") val status: String = "pending",
    @SerialName("respondedAt") val respondedAt: String? = null,
    @SerialName("reminderSentAt") val reminderSentAt: String? = null,
    @SerialName("missedAt") val missedAt: String? = null
)

@Serializable
data class DateCheckinResponse(
    @SerialName("checkin") val checkin: DateCheckinDto? = null
)

@Serializable
data class DateCheckinsResponse(
    @SerialName("checkins") val checkins: List<DateCheckinDto> = emptyList()
)

@Serializable
data class RespondSafetyDateCheckinRequest(
    @SerialName("status") val status: String,
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null,
    @SerialName("accuracy") val accuracy: Double? = null,
    @SerialName("responseMethod") val responseMethod: String = "app_button",
    @SerialName("batteryLevel") val batteryLevel: Int? = null,
    @SerialName("networkType") val networkType: String? = null,
    @SerialName("notes") val notes: String? = null
)
