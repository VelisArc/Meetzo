package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

/**
 * Mobile-specific API Service for device-specific features.
 * Includes device security, location intelligence, analytics, push scheduling, and sync.
 */
interface MobileApiService {

    // -------------------------------------------------------------------------
    // Device Security API
    // -------------------------------------------------------------------------

    @GET("api/mobile/security/{deviceId}")
    suspend fun analyzeDeviceSecurity(
        @Path("deviceId") deviceId: String
    ): Response<DeviceSecurityProfileResponse>

    @POST("api/mobile/security/{deviceId}")
    suspend fun updateDeviceSecurityProfile(
        @Path("deviceId") deviceId: String,
        @Body request: UpdateDeviceSecurityRequest
    ): Response<DeviceSecurityUpdateResponse>

    // -------------------------------------------------------------------------
    // Location Intelligence API
    // -------------------------------------------------------------------------

    @GET("api/mobile/location")
    suspend fun getLocationIntelligence(): Response<LocationIntelligenceResponse>

    @POST("api/mobile/location")
    suspend fun updateLocationIntelligence(
        @Body request: LocationIntelligenceUpdateRequest
    ): Response<LocationIntelligenceResponse>

    // -------------------------------------------------------------------------
    // Mobile Analytics API
    // -------------------------------------------------------------------------

    @GET("api/mobile/analytics")
    suspend fun getMobileAnalytics(): Response<MobileAnalyticsResponse>

    // -------------------------------------------------------------------------
    // Account Analytics Dashboard API
    // -------------------------------------------------------------------------

    @GET("api/mobile/account-analytics")
    suspend fun getAccountAnalytics(): Response<AccountAnalyticsResponse>

    // -------------------------------------------------------------------------
    // Push Notification Scheduling API
    // -------------------------------------------------------------------------

    @POST("api/mobile/push/schedule")
    suspend fun schedulePushNotification(
        @Body notification: ScheduledNotificationRequest
    ): Response<ScheduledNotificationResponse>

    @GET("api/mobile/push/schedule")
    suspend fun getScheduledNotifications(): Response<PushNotificationListResponse>

    @DELETE("api/mobile/push/schedule/{id}")
    suspend fun cancelScheduledNotification(
        @Path("id") notificationId: String
    ): Response<ScheduledNotificationCancelResponse>

    // -------------------------------------------------------------------------
    // Cross-Device Sync API
    // -------------------------------------------------------------------------

    @GET("api/mobile/sync")
    suspend fun getCrossDeviceSync(): Response<CrossDeviceSyncResponse>

    @PATCH("api/mobile/sync/preferences")
    suspend fun updateCrossDevicePreferences(
        @Body preferences: CrossDevicePreferencesRequest
    ): Response<CrossDevicePreferencesResponse>

    // -------------------------------------------------------------------------
    // Device Management API
    // -------------------------------------------------------------------------

    @GET("api/mobile/devices")
    suspend fun getRegisteredDevices(): Response<DevicesListResponse>

    @DELETE("api/mobile/devices/{deviceId}")
    suspend fun unregisterDevice(
        @Path("deviceId") deviceId: String
    ): Response<Unit>

    // -------------------------------------------------------------------------
    // Activity Log API
    // -------------------------------------------------------------------------

    @GET("api/mobile/activity")
    suspend fun getMobileActivityLog(
        @Query("limit") limit: Int = 50,
        @Query("deviceId") deviceId: String? = null
    ): Response<MobileActivityResponse>

    // -------------------------------------------------------------------------
    // Profile Export API
    // -------------------------------------------------------------------------

    @GET("api/mobile/export/profile")
    suspend fun exportProfile(): Response<ProfileExportResponse>

    // -------------------------------------------------------------------------
    // Push Preferences API  
    // -------------------------------------------------------------------------

    @GET("api/mobile/push-prefs")
    suspend fun getPushPreferences(): Response<PushPreferencesResponse>

    @PATCH("api/mobile/push-prefs")
    suspend fun updatePushPreferences(
        @Body prefs: PushPreferencesUpdateRequest
    ): Response<PushPreferencesResponse>
}

// ============================================================================
// Data Classes for Mobile API
// ============================================================================

@Serializable
data class DeviceSecurityProfile(
    @SerialName("uid") val uid: String? = null,
    @SerialName("deviceId") val deviceId: String? = null,
    @SerialName("platform") val platform: String? = null,
    @SerialName("securityScore") val securityScore: Int? = null,
    @SerialName("lastScanAt") val lastScanAt: String? = null,
    @SerialName("encryptionStatus") val encryptionStatus: String? = null,
    @SerialName("biometricsStatus") val biometricsStatus: String? = null,
    @SerialName("osVersionStatus") val osVersionStatus: String? = null,
    @SerialName("appVersionStatus") val appVersionStatus: String? = null,
    @SerialName("locationServices") val locationServices: String? = null,
    @SerialName("notificationSettings") val notificationSettings: String? = null,
    @SerialName("firstSeenAt") val firstSeenAt: String? = null
)

@Serializable
data class UpdateDeviceSecurityRequest(
    @SerialName("securityScore") val securityScore: Int? = null,
    @SerialName("encryptionStatus") val encryptionStatus: String? = null,
    @SerialName("biometricsStatus") val biometricsStatus: String? = null,
    @SerialName("osVersionStatus") val osVersionStatus: String? = null,
    @SerialName("appVersionStatus") val appVersionStatus: String? = null,
    @SerialName("locationServices") val locationServices: String? = null,
    @SerialName("notificationSettings") val notificationSettings: String? = null
)

@Serializable
data class DeviceSecurityProfileResponse(
    @SerialName("profile") val profile: DeviceSecurityProfile? = null
)

@Serializable
data class DeviceSecurityUpdateResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("profile") val profile: DeviceSecurityProfile? = null
)

@Serializable
data class LocationIntelligenceResponse(
    @SerialName("intelligence") val intelligence: LocationIntelligenceDto? = null
)

@Serializable
data class LocationIntelligenceDto(
    @SerialName("uid") val uid: String? = null,
    @SerialName("lastKnownLocation") val lastKnownLocation: LocationDto? = null,
    @SerialName("frequentPlaces") val frequentPlaces: List<FrequentPlaceDto>? = null,
    @SerialName("travelPatterns") val travelPatterns: TravelPatternsDto? = null
)

@Serializable
data class LocationDto(
    @SerialName("city") val city: String? = null,
    @SerialName("country") val country: String? = null,
    @SerialName("timestamp") val timestamp: String? = null,
    @SerialName("accuracy") val accuracy: Double? = null
)

@Serializable
data class FrequentPlaceDto(
    @SerialName("type") val type: String? = null,
    @SerialName("city") val city: String? = null,
    @SerialName("country") val country: String? = null,
    @SerialName("lastSeen") val lastSeen: String? = null,
    @SerialName("count") val count: Int? = null
)

@Serializable
data class TravelPatternsDto(
    @SerialName("weeklyTravelDays") val weeklyTravelDays: Int? = null,
    @SerialName("distanceTraveledKm") val distanceTraveledKm: Double? = null,
    @SerialName("homeCity") val homeCity: String? = null,
    @SerialName("activeCities") val activeCities: List<String>? = null
)

@Serializable
data class LocationIntelligenceUpdateRequest(
    @SerialName("lastKnownLocation") val lastKnownLocation: LocationDto? = null,
    @SerialName("frequentPlaces") val frequentPlaces: List<FrequentPlaceDto>? = null,
    @SerialName("travelPatterns") val travelPatterns: TravelPatternsDto? = null
)

@Serializable
data class MobileAnalyticsResponse(
    @SerialName("analytics") val analytics: MobileAnalyticsDto? = null
)

@Serializable
data class MobileAnalyticsDto(
    @SerialName("uid") val uid: String? = null,
    @SerialName("appSessions") val appSessions: List<AppSessionDto>? = null,
    @SerialName("engagementMetrics") val engagementMetrics: EngagementMetricsDto? = null,
    @SerialName("featureUsage") val featureUsage: FeatureUsageDto? = null
)

@Serializable
data class AppSessionDto(
    @SerialName("sessionId") val sessionId: String? = null,
    @SerialName("startedAt") val startedAt: String? = null,
    @SerialName("endedAt") val endedAt: String? = null,
    @SerialName("durationSeconds") val durationSeconds: Int? = null,
    @SerialName("networkType") val networkType: String? = null,
    @SerialName("batteryStart") val batteryStart: Int? = null,
    @SerialName("batteryEnd") val batteryEnd: Int? = null
)

@Serializable
data class EngagementMetricsDto(
    @SerialName("dailyActive") val dailyActive: Int? = null,
    @SerialName("weeklyActive") val weeklyActive: Int? = null,
    @SerialName("monthlyActive") val monthlyActive: Int? = null,
    @SerialName("averageSessionDuration") val averageSessionDuration: Int? = null,
    @SerialName("peakHour") val peakHour: Int? = null
)

@Serializable
data class FeatureUsageDto(
    @SerialName("swiping") val swiping: Int? = null,
    @SerialName("matching") val matching: Int? = null,
    @SerialName("messaging") val messaging: Int? = null,
    @SerialName("videoCalls") val videoCalls: Int? = null,
    @SerialName("gifts") val gifts: Int? = null,
    @SerialName("events") val events: Int? = null
)

@Serializable
data class AccountAnalyticsResponse(
    @SerialName("analytics") val analytics: AccountAnalyticsDto? = null
)

@Serializable
data class AccountAnalyticsDto(
    @SerialName("uid") val uid: String? = null,
    @SerialName("overview") val overview: AccountOverviewDto? = null,
    @SerialName("deviceMetrics") val deviceMetrics: DeviceMetricsDto? = null,
    @SerialName("engagement") val engagement: EngagementScoreDto? = null,
    @SerialName("security") val security: SecurityReviewDto? = null
)

@Serializable
data class AccountOverviewDto(
    @SerialName("accountAgeDays") val accountAgeDays: Int? = null,
    @SerialName("totalSwipes") val totalSwipes: Int? = null,
    @SerialName("totalMatches") val totalMatches: Int? = null,
    @SerialName("totalMessages") val totalMessages: Int? = null,
    @SerialName("responseRate") val responseRate: Double? = null
)

@Serializable
data class DeviceMetricsDto(
    @SerialName("activeDevices") val activeDevices: Int? = null,
    @SerialName("primaryPlatform") val primaryPlatform: String? = null,
    @SerialName("lastUsedPlatform") val lastUsedPlatform: String? = null
)

@Serializable
data class EngagementScoreDto(
    @SerialName("dailyScore") val dailyScore: Int? = null,
    @SerialName("weeklyScore") val weeklyScore: Int? = null,
    @SerialName("monthlyScore") val monthlyScore: Int? = null,
    @SerialName("streak") val streak: Int? = null
)

@Serializable
data class SecurityReviewDto(
    @SerialName("passcodes") val passcodes: Int? = null,
    @SerialName("twoFactor") val twoFactor: Boolean? = null,
    @SerialName("recoveryMethods") val recoveryMethods: Int? = null,
    @SerialName("lastSecurityReview") val lastSecurityReview: String? = null
)

@Serializable
data class ScheduledNotificationRequest(
    @SerialName("title") val title: String,
    @SerialName("body") val body: String,
    @SerialName("scheduledFor") val scheduledFor: String,
    @SerialName("channel") val channel: String,
    @SerialName("priority") val priority: String? = null
)

@Serializable
data class ScheduledNotificationResponse(
    @SerialName("id") val id: String,
    @SerialName("scheduledAt") val scheduledAt: String
)

@Serializable
data class ScheduledNotificationCancelResponse(
    @SerialName("ok") val ok: Boolean = false
)

@Serializable
data class PushNotificationListResponse(
    @SerialName("uid") val uid: String? = null,
    @SerialName("scheduledNotifications") val scheduledNotifications: List<ScheduledNotificationDto>? = null
)

@Serializable
data class ScheduledNotificationDto(
    @SerialName("id") val id: String? = null,
    @SerialName("title") val title: String? = null,
    @SerialName("body") val body: String? = null,
    @SerialName("scheduledFor") val scheduledFor: String? = null,
    @SerialName("channel") val channel: String? = null,
    @SerialName("priority") val priority: String? = null,
    @SerialName("sentAt") val sentAt: String? = null,
    @SerialName("deliveredAt") val deliveredAt: String? = null,
    @SerialName("status") val status: String? = null
)

@Serializable
data class CrossDeviceSyncResponse(
    @SerialName("sync") val sync: CrossDeviceSyncDto? = null
)

@Serializable
data class CrossDeviceSyncDto(
    @SerialName("uid") val uid: String? = null,
    @SerialName("devices") val devices: List<DeviceSyncDto>? = null,
    @SerialName("unifiedPreferences") val unifiedPreferences: UnifiedPreferencesDto? = null
)

@Serializable
data class DeviceSyncDto(
    @SerialName("deviceId") val deviceId: String? = null,
    @SerialName("platform") val platform: String? = null,
    @SerialName("lastSync") val lastSync: String? = null,
    @SerialName("syncStatus") val syncStatus: String? = null,
    @SerialName("pendingChanges") val pendingChanges: Int? = null
)

@Serializable
data class UnifiedPreferencesDto(
    @SerialName("theme") val theme: String? = null,
    @SerialName("language") val language: String? = null,
    @SerialName("notificationSettings") val notificationSettings: Map<String, Boolean>? = null,
    @SerialName("swipeSensitivity") val swipeSensitivity: Int? = null
)

@Serializable
data class CrossDevicePreferencesRequest(
    @SerialName("theme") val theme: String? = null,
    @SerialName("language") val language: String? = null,
    @SerialName("notificationSettings") val notificationSettings: Map<String, Boolean>? = null,
    @SerialName("swipeSensitivity") val swipeSensitivity: Int? = null
)

@Serializable
data class CrossDevicePreferencesResponse(
    @SerialName("ok") val ok: Boolean = false
)

@Serializable
data class DevicesListResponse(
    @SerialName("devices") val devices: List<RegisteredDeviceDto>? = null
)

@Serializable
data class RegisteredDeviceDto(
    @SerialName("deviceId") val deviceId: String? = null,
    @SerialName("platform") val platform: String? = null,
    @SerialName("model") val model: String? = null,
    @SerialName("appVersion") val appVersion: String? = null,
    @SerialName("registeredAt") val registeredAt: String? = null
)

@Serializable
data class MobileActivityResponse(
    @SerialName("activity") val activity: List<MobileActivityDto>? = null
)

@Serializable
data class MobileActivityDto(
    @SerialName("event") val event: String? = null,
    @SerialName("timestamp") val timestamp: String? = null,
    @SerialName("data") val data: Map<String, String>? = null
)

@Serializable
data class ProfileExportActivitySummaryDto(
    @SerialName("swipeUps") val swipeUps: Int = 0,
    @SerialName("swipeDowns") val swipeDowns: Int = 0,
    @SerialName("likesSent") val likesSent: Int = 0,
    @SerialName("likesReceived") val likesReceived: Int = 0,
    @SerialName("messagesSent") val messagesSent: Int = 0,
    @SerialName("messagesReceived") val messagesReceived: Int = 0
)

@Serializable
data class ProfileExportResponse(
    @SerialName("uid") val uid: String? = null,
    @SerialName("email") val email: String? = null,
    @SerialName("fullName") val fullName: String? = null,
    @SerialName("age") val age: Int? = null,
    @SerialName("gender") val gender: String? = null,
    @SerialName("location") val location: String? = null,
    @SerialName("bio") val bio: String? = null,
    @SerialName("interests") val interests: List<String> = emptyList(),
    @SerialName("photos") val photos: List<String> = emptyList(),
    @SerialName("createdAt") val createdAt: String? = null,
    @SerialName("lastActive") val lastActive: String? = null,
    @SerialName("matchesCount") val matchesCount: Int = 0,
    @SerialName("messagesCount") val messagesCount: Int = 0,
    @SerialName("activitySummary") val activitySummary: ProfileExportActivitySummaryDto? = null,
    @SerialName("exportUrl") val exportUrl: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null
)

@Serializable
data class PushPreferencesResponse(
    @SerialName("enabled") val enabled: Boolean? = null,
    @SerialName("channels") val channels: PushChannelPreferences? = null
)

@Serializable
data class PushChannelPreferences(
    @SerialName("matches") val matches: Boolean? = null,
    @SerialName("messages") val messages: Boolean? = null,
    @SerialName("events") val events: Boolean? = null,
    @SerialName("gifts") val gifts: Boolean? = null,
    @SerialName("anniversary") val anniversary: Boolean? = null
)

@Serializable
data class PushPreferencesUpdateRequest(
    @SerialName("enabled") val enabled: Boolean? = null,
    @SerialName("channels") val channels: PushChannelPreferences? = null
)
