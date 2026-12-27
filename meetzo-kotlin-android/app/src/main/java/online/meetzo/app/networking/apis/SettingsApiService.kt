@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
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
 * Privacy Control Center, Data Export, Activity Log, Rate Limits, Spotlight Analytics,
 * Accessibility, Integrations & Support API endpoints.
 */
interface SettingsApiService {

    // Account security: TOTP enrollment and recovery codes (accountSecurity.ts)
    @GET("api/auth/2fa/status")
    suspend fun getTwoFactorStatus(): Response<TwoFactorStatusDto>

    @POST("api/auth/2fa/setup")
    suspend fun setupTwoFactor(): Response<TwoFactorSetupDto>

    @POST("api/auth/2fa/enable")
    suspend fun enableTwoFactor(@Body request: TwoFactorCodeRequest): Response<TwoFactorBackupCodesDto>

    @POST("api/auth/2fa/disable")
    suspend fun disableTwoFactor(@Body request: TwoFactorCodeRequest): Response<OkResponse>

    @POST("api/auth/2fa/backup-codes")
    suspend fun regenerateTwoFactorBackupCodes(@Body request: TwoFactorCodeRequest): Response<TwoFactorBackupCodesDto>

    @POST("api/auth/2fa/verify")
    suspend fun verifyTwoFactor(@Body request: TwoFactorCodeRequest): Response<TwoFactorVerifyDto>

    // Privacy Control Center (ecosystem.ts)
    @GET("api/privacy/control-center")
    @Headers("Content-Type: application/json")
    suspend fun getPrivacyControlCenter(): Response<PrivacyControlCenterResponse>

    @PUT("api/privacy/control-center")
    @Headers("Content-Type: application/json")
    suspend fun updatePrivacyControlCenter(@Body request: PrivacyControlCenterUpdateRequest): Response<OkResponse>

    @POST("api/privacy/sessions/revoke-all")
    @Headers("Content-Type: application/json")
    suspend fun revokeAllSessions(): Response<OkResponse>

    @DELETE("api/privacy/sessions/{id}")
    @Headers("Content-Type: application/json")
    suspend fun revokeSession(@Path("id") id: String): Response<OkResponse>

    @GET("api/auth/sessions")
    @Headers("Content-Type: application/json")
    suspend fun getAuthSessions(): Response<AuthSessionsResponse>

    @GET("api/auth/security/events")
    @Headers("Content-Type: application/json")
    suspend fun getSecurityEvents(
        @Query("limit") limit: Int = 25,
        @Query("offset") offset: Int = 0
    ): Response<SecurityEventsResponse>

    @POST("api/auth/sessions/revoke-others")
    @Headers("Content-Type: application/json")
    suspend fun revokeOtherSessions(): Response<RevokeOtherSessionsResponse>

    // Data Governance & Privacy Rights (dataGovernance.ts)
    @GET("api/privacy/consent")
    @Headers("Content-Type: application/json")
    suspend fun getConsentPreferences(): Response<Map<String, JsonElement>>

    @GET("api/privacy/consent/history")
    @Headers("Content-Type: application/json")
    suspend fun getConsentHistory(
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): Response<ConsentHistoryResponse>

    @GET("api/privacy/dsar")
    @Headers("Content-Type: application/json")
    suspend fun getDsarRequests(
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0
    ): Response<DsarListResponse>

    @POST("api/privacy/dsar")
    @Headers("Content-Type: application/json")
    suspend fun submitDsarRequest(@Body request: SubmitDsarRequest): Response<DsarSubmitResponse>

    @POST("api/privacy/dsar/{id}/withdraw")
    @Headers("Content-Type: application/json")
    suspend fun withdrawDsarRequest(@Path("id") id: String): Response<OkResponse>

    // Mobile Ecosystem (mobileEcosystem.ts)
    @GET("api/me/data-export")
    @Headers("Content-Type: application/json")
    suspend fun getDataExportManifest(): Response<DataExportManifestResponse>

    @POST("api/me/data-export")
    @Headers("Content-Type: application/json")
    suspend fun requestDataExport(@Body request: DataExportRequest): Response<DataExportResponse>

    @retrofit2.http.Streaming
    @GET("api/me/data-export/{exportId}/download")
    suspend fun downloadDataExport(
        @Path("exportId") exportId: String,
        @retrofit2.http.Query("complete") complete: Boolean = true
    ): Response<okhttp3.ResponseBody>

    @GET("api/privacy/dsar")
    suspend fun getPrivacyRequests(): Response<PrivacyRequestsResponse>

    @POST("api/privacy/dsar")
    suspend fun requestPrivacyExport(@Body request: PrivacyExportRequest): Response<PrivacyExportResponse>

    @POST("api/privacy/dsar/{id}/withdraw")
    suspend fun withdrawPrivacyRequest(@Path("id") id: String): Response<PrivacyWithdrawResponse>

    @retrofit2.http.Streaming
    @GET("api/privacy/dsar/{id}/download")
    suspend fun downloadPrivacyExport(@Path("id") id: String): Response<okhttp3.ResponseBody>

    @GET("api/me/activity-log")
    @Headers("Content-Type: application/json")
    suspend fun getActivityLog(
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0,
        @Query("action") action: String? = null,
        @Query("cursor") cursor: String? = null
    ): Response<ActivityLogResponse>

    @GET("api/me/activity-stats")
    suspend fun getActivityStats(): Response<ActivityStatsDto>

    @GET("api/me/rate-limits")
    @Headers("Content-Type: application/json")
    suspend fun getRateLimits(): Response<RateLimitsResponse>

    @GET("api/me/spotlight-analytics")
    @Headers("Content-Type: application/json")
    suspend fun getSpotlightAnalytics(): Response<SpotlightAnalyticsResponse>

    @GET("api/mobile/devices")
    @Headers("Content-Type: application/json")
    suspend fun getMobileDevices(): Response<MobileDevicesResponse>

    @DELETE("api/mobile/devices/{deviceId}")
    @Headers("Content-Type: application/json")
    suspend fun removeMobileDevice(@Path("deviceId") deviceId: String): Response<OkResponse>

    // Support Tickets (ecosystem.ts)
    @GET("api/support/tickets")
    @Headers("Content-Type: application/json")
    suspend fun getSupportTickets(): Response<List<SupportTicketDto>>

    @POST("api/support/tickets")
    @Headers("Content-Type: application/json")
    suspend fun createSupportTicket(@Body request: CreateSupportTicketRequest): Response<SupportTicketDto>

    @GET("api/support/tickets/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getSupportTicket(@Path("id") id: String): Response<SupportTicketDetailResponse>

    @POST("api/support/tickets/{id}")
    @Headers("Content-Type: application/json")
    suspend fun replySupportTicket(
        @Path("id") id: String,
        @Body request: SupportTicketReplyRequest
    ): Response<OkResponse>

    // Accessibility (accessibility.ts)
    @GET("api/accessibility/preferences")
    @Headers("Content-Type: application/json")
    suspend fun getAccessibilityPreferences(): Response<AccessibilityPrefsResponse>

    @PUT("api/accessibility/preferences")
    @Headers("Content-Type: application/json")
    suspend fun updateAccessibilityPreferences(@Body request: AccessibilityPrefsUpdateRequest): Response<AccessibilityPrefsResponse>

    @GET("api/accessibility/presets")
    @Headers("Content-Type: application/json")
    suspend fun getAccessibilityPresets(): Response<AccessibilityPresetsResponse>

    @POST("api/accessibility/presets/{presetKey}/apply")
    @Headers("Content-Type: application/json")
    suspend fun applyAccessibilityPreset(@Path("presetKey") presetKey: String): Response<AccessibilityPrefsResponse>

    // Webhooks & Integrations (apiIntegrations.ts)
    @GET("api/integrations/webhooks")
    @Headers("Content-Type: application/json")
    suspend fun getWebhooks(): Response<WebhooksResponse>

    @POST("api/integrations/webhooks")
    @Headers("Content-Type: application/json")
    suspend fun createWebhook(@Body request: CreateWebhookRequest): Response<WebhookDetailResponse>

    @DELETE("api/integrations/webhooks/{subscriptionId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteWebhook(@Path("subscriptionId") subscriptionId: String): Response<OkResponse>

    @POST("api/integrations/webhooks/{subscriptionId}/test")
    @Headers("Content-Type: application/json")
    suspend fun testWebhook(@Path("subscriptionId") subscriptionId: String): Response<OkResponse>

    @POST("api/integrations/webhooks/{subscriptionId}/rotate-secret")
    @Headers("Content-Type: application/json")
    suspend fun rotateWebhookSecret(@Path("subscriptionId") subscriptionId: String): Response<WebhookSecretResponse>

    @GET("api/integrations/webhooks/deliveries")
    @Headers("Content-Type: application/json")
    suspend fun getWebhookDeliveries(): Response<WebhookDeliveriesResponse>

    @POST("api/integrations/webhooks/deliveries/{deliveryId}/retry")
    @Headers("Content-Type: application/json")
    suspend fun retryWebhookDelivery(@Path("deliveryId") deliveryId: String): Response<OkResponse>

    @GET("api/integrations/api-keys")
    @Headers("Content-Type: application/json")
    suspend fun getApiKeys(): Response<ApiKeysResponse>

    @POST("api/integrations/api-keys")
    @Headers("Content-Type: application/json")
    suspend fun createApiKey(@Body request: CreateApiKeyRequest): Response<ApiKeyCreateResponse>

    @DELETE("api/integrations/api-keys/{keyId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteApiKey(@Path("keyId") keyId: String): Response<OkResponse>

    @GET("api/feature-flags")
    @Headers("Content-Type: application/json")
    suspend fun getFeatureFlags(): Response<Map<String, JsonElement>>

    @GET("api/health")
    @Headers("Content-Type: application/json")
    suspend fun getHealth(): Response<Map<String, JsonElement>>
}

@Serializable
data class PrivacyCenterPrefsDto(
    @SerialName("discoverable") val discoverable: JsonElement? = null,
    @SerialName("location_visibility") val locationVisibility: String = "city",
    @SerialName("chat_retention_days") val chatRetentionDays: Int = 365
) {
    val isDiscoverable: Boolean
        get() {
            val raw = discoverable?.toString()?.trim('"') ?: return true
            return raw == "1" || raw == "true"
        }
}

@Serializable
data class ConnectedMobileDeviceDto(
    @SerialName("device_id") val deviceId: String = "",
    @SerialName("platform") val platform: String = "",
    @SerialName("first_seen") val firstSeen: String = "",
    @SerialName("last_seen") val lastSeen: String = ""
)

@Serializable
data class LoginSessionDto(
    @SerialName("id") val id: String = "",
    @SerialName("device_info") val deviceInfo: String = "",
    @SerialName("platform") val platform: String = "",
    @SerialName("app_version") val appVersion: String = "",
    @SerialName("started_at") val startedAt: String = "",
    @SerialName("last_seen_at") val lastSeenAt: String = "",
    @SerialName("expires_at") val expiresAt: String? = null
)

@Serializable
data class PrivacyControlCenterResponse(
    @SerialName("preferences") val preferences: PrivacyCenterPrefsDto? = null,
    @SerialName("sessions") val sessions: List<LoginSessionDto> = emptyList()
)

@Serializable
data class AuthDeviceSessionDto(
    @SerialName("id") val id: String = "",
    @SerialName("deviceInfo") val deviceInfo: String = "",
    @SerialName("platform") val platform: String = "",
    @SerialName("appVersion") val appVersion: String = "unknown",
    @SerialName("startedAt") val startedAt: String? = null,
    @SerialName("lastActiveAt") val lastActiveAt: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("isCurrent") val isCurrent: Boolean = false
)

@Serializable
data class AuthSessionsResponse(
    @SerialName("sessions") val sessions: List<AuthDeviceSessionDto> = emptyList(),
    @SerialName("activeCount") val activeCount: Int = 0,
    @SerialName("canManageOtherSessions") val canManageOtherSessions: Boolean = false
)

@Serializable
data class SecurityEventDto(
    @SerialName("id") val id: String = "",
    @SerialName("type") val type: String = "",
    @SerialName("at") val at: String? = null,
    @SerialName("ip") val ip: String? = null,
    @SerialName("device") val device: String? = null,
    @SerialName("country") val country: String? = null
)

@Serializable
data class SecurityEventsResponse(
    @SerialName("events") val events: List<SecurityEventDto> = emptyList(),
    @SerialName("total") val total: Int = 0,
    @SerialName("limit") val limit: Int = 25,
    @SerialName("offset") val offset: Int = 0
)

@Serializable
data class RevokeOtherSessionsResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("revokedCount") val revokedCount: Int = 0
)

@Serializable
data class TwoFactorStatusDto(
    @SerialName("enabled") val enabled: Boolean = false,
    @SerialName("method") val method: String? = null,
    @SerialName("backupCodesRemaining") val backupCodesRemaining: Int = 0,
    @SerialName("enabledAt") val enabledAt: String? = null,
    @SerialName("lastVerifiedAt") val lastVerifiedAt: String? = null,
    @SerialName("lockedUntil") val lockedUntil: String? = null
)

@Serializable
data class TwoFactorSetupDto(
    @SerialName("secret") val secret: String = "",
    @SerialName("otpauthUrl") val otpauthUrl: String = "",
    @SerialName("expiresInSeconds") val expiresInSeconds: Int = 0
)

@Serializable
data class TwoFactorCodeRequest(@SerialName("code") val code: String)

@Serializable
data class TwoFactorBackupCodesDto(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("backupCodes") val backupCodes: List<String> = emptyList()
)

@Serializable
data class TwoFactorVerifyDto(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("via") val via: String? = null
)

@Serializable
data class PrivacyControlCenterUpdateRequest(
    @SerialName("discoverable") val discoverable: Boolean,
    @SerialName("locationVisibility") val locationVisibility: String,
    @SerialName("chatRetentionDays") val chatRetentionDays: Int
)

@Serializable
data class DataExportItemDto(
    @SerialName("id") val id: String = "",
    @SerialName("format") val format: String = "json",
    @SerialName("status") val status: String = "completed",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class PrivacyExportRequest(
    @SerialName("requestType") val requestType: String,
    @SerialName("format") val format: String = "json"
)

@Serializable
data class PrivacyExportResponse(val id: String = "")

@Serializable
data class PrivacyWithdrawResponse(val ok: Boolean = false)

@Serializable
data class PrivacyRequestDto(
    val id: String = "",
    @SerialName("request_type") val requestType: String = "",
    val status: String = "",
    @SerialName("response_format") val format: String = "json",
    @SerialName("download_ready") val downloadReady: Int = 0
)

@Serializable
data class PrivacyRequestsResponse(val requests: List<PrivacyRequestDto> = emptyList())

@Serializable
data class DataExportManifestResponse(
    @SerialName("exports") val exports: List<DataExportItemDto> = emptyList()
)

@Serializable
data class DataExportRequest(
    @SerialName("format") val format: String = "json"
)

@Serializable
data class DataExportResponse(
    @SerialName("export") val export: DataExportItemDto? = null,
    @SerialName("exportId") val exportId: String? = null
)

@Serializable
data class ActivityLogEntryDto(
    @SerialName("id") val id: String = "",
    @SerialName("action") val action: String = "",
    @SerialName("detail") val detail: String? = null,
    @SerialName("platform") val platform: String? = null,
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("createdAt") val createdAtCamel: String = ""
) {
    val timestamp: String get() = createdAtCamel.ifBlank { createdAt }
}

@Serializable
data class ActivityLogResponse(
    @SerialName("activities") val activities: List<ActivityLogEntryDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false,
    @SerialName("nextCursor") val nextCursor: String? = null
)

@Serializable
data class ActivityStatsDto(
    @SerialName("actionCounts") val actionCounts: Map<String, Int> = emptyMap(),
    @SerialName("total") val total: Int = 0,
    @SerialName("period") val period: String = ""
)

@Serializable
data class RateLimitBucketDto(
    @SerialName("key") val key: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("remaining") val remaining: Int = 0,
    @SerialName("limit") val limit: Int = 0,
    @SerialName("resetsAt") val resetsAt: String? = null
)

@Serializable
data class RateLimitsResponse(
    @SerialName("uid") val uid: String = "",
    @SerialName("limits") val limits: JsonElement? = null
)

@Serializable
data class SpotlightSummaryDto(
    @SerialName("impressions") val impressions: Int = 0,
    @SerialName("likes") val likes: Int = 0,
    @SerialName("matches") val matches: Int = 0,
    @SerialName("active") val active: Boolean = false,
    @SerialName("endsAt") val endsAt: String? = null
)

@Serializable
data class SpotlightAnalyticsResponse(
    @SerialName("summary") val summary: SpotlightSummaryDto? = null,
    @SerialName("history") val history: List<Map<String, JsonElement>> = emptyList()
)

@Serializable
data class MobileDevicesResponse(
    @SerialName("devices") val devices: List<ConnectedMobileDeviceDto> = emptyList()
)

@Serializable
data class SupportTicketDto(
    @SerialName("id") val id: String = "",
    @SerialName("subject") val subject: String = "",
    @SerialName("category") val category: String = "general",
    @SerialName("status") val status: String = "open",
    @SerialName("priority") val priority: String = "normal",
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = "",
    @JsonNames("updated_at") @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class SupportTicketMessageDto(
    @SerialName("id") val id: String = "",
    @JsonNames("author_role") @SerialName("sender") val sender: String = "",
    @SerialName("message") val message: String = "",
    @SerialName("attachments") val attachments: List<String> = emptyList(),
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class SupportTicketsResponse(
    @SerialName("tickets") val tickets: List<SupportTicketDto> = emptyList()
)

@Serializable
data class SupportTicketResponse(
    @SerialName("ticket") val ticket: SupportTicketDto? = null
)

@Serializable
data class SupportTicketDetailResponse(
    @SerialName("ticket") val ticket: SupportTicketDto? = null,
    @SerialName("messages") val messages: List<SupportTicketMessageDto> = emptyList()
)

@Serializable
data class CreateSupportTicketRequest(
    @SerialName("subject") val subject: String,
    @SerialName("category") val category: String = "general",
    @SerialName("message") val message: String,
    @SerialName("attachments") val attachments: List<String> = emptyList()
)

@Serializable
data class SupportTicketReplyRequest(
    @SerialName("message") val message: String,
    @SerialName("attachments") val attachments: List<String> = emptyList()
)

internal object FlexibleBoolSerializer : KSerializer<Boolean> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("FlexibleBool", PrimitiveKind.BOOLEAN)

    override fun serialize(encoder: Encoder, value: Boolean) {
        encoder.encodeBoolean(value)
    }

    override fun deserialize(decoder: Decoder): Boolean {
        if (decoder is JsonDecoder) {
            val raw = decoder.decodeJsonElement().toString().trim('"').lowercase()
            return raw == "true" || raw == "1"
        }
        return decoder.decodeBoolean()
    }
}

/** Accept SQLite numeric scales and older boolean large-text responses. */
internal object AccessibilityFontScaleSerializer : KSerializer<Float> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("AccessibilityFontScale", PrimitiveKind.FLOAT)
    override fun serialize(encoder: Encoder, value: Float) = encoder.encodeFloat(value)
    override fun deserialize(decoder: Decoder): Float {
        if (decoder is JsonDecoder) {
            val raw = decoder.decodeJsonElement().toString().trim('"')
            return when (raw) {
                "true" -> 1.2f
                "false" -> 1.0f
                else -> raw.toFloatOrNull()?.takeIf { it.isFinite() }?.coerceIn(0.75f, 2.5f) ?: 1.0f
            }
        }
        return decoder.decodeFloat().coerceIn(0.75f, 2.5f)
    }
}

@Serializable
data class AccessibilityPrefsDto(
    @Serializable(with = FlexibleBoolSerializer::class)
    @JsonNames("high_contrast_mode") @SerialName("highContrast") val highContrast: Boolean = false,
    @Serializable(with = FlexibleBoolSerializer::class)
    @JsonNames("reduced_motion") @SerialName("reducedMotion") val reducedMotion: Boolean = false,
    @Serializable(with = AccessibilityFontScaleSerializer::class)
    @JsonNames("font_scale", "largeText") @SerialName("fontScale") val fontScale: Float = 1.0f,
    @Serializable(with = FlexibleBoolSerializer::class)
    @JsonNames("screen_reader_optimized") @SerialName("screenReaderHints") val screenReaderHints: Boolean = false,
    @Serializable(with = FlexibleBoolSerializer::class)
    @JsonNames("caption_enabled") @SerialName("captionsAlways") val captionsAlways: Boolean = false,
    @JsonNames("color_blind_mode") @SerialName("colorBlindMode") val colorBlindMode: String? = "none"
) {
    val largeText: Boolean get() = fontScale > 1.05f
}

@Serializable
data class AccessibilityPrefsResponse(
    @SerialName("preferences") val preferences: AccessibilityPrefsDto = AccessibilityPrefsDto()
)

@Serializable
data class AccessibilityPrefsUpdateRequest(
    @SerialName("highContrast") val highContrast: Boolean? = null,
    @SerialName("reducedMotion") val reducedMotion: Boolean? = null,
    @SerialName("largeText") val largeText: Boolean? = null,
    @SerialName("font_scale") val fontScale: Float? = null,
    @SerialName("screenReaderHints") val screenReaderHints: Boolean? = null,
    @SerialName("captionsAlways") val captionsAlways: Boolean? = null,
    @SerialName("colorBlindMode") val colorBlindMode: String? = null
)

@Serializable
data class AccessibilityPresetDto(
    @SerialName("key") val key: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = ""
)

@Serializable
data class AccessibilityPresetsResponse(
    @SerialName("presets") val presets: List<AccessibilityPresetDto> = emptyList()
)

@Serializable
data class WebhookDto(
    @SerialName("id") val id: String = "",
    @SerialName("url") val url: String = "",
    @SerialName("events") val events: List<String> = emptyList(),
    @JsonNames("is_active") @SerialName("active") val activeRaw: JsonElement? = null,
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = ""
) {
    val active: Boolean
        get() {
            val raw = activeRaw?.toString()?.trim('"')?.lowercase() ?: return true
            return raw == "true" || raw == "1"
        }
}

@Serializable
data class WebhooksResponse(
    @SerialName("webhooks") val webhooks: List<WebhookDto> = emptyList(),
    @SerialName("subscriptions") val subscriptions: List<WebhookDto> = emptyList()
) {
    val allWebhooks: List<WebhookDto> get() = if (webhooks.isNotEmpty()) webhooks else subscriptions
}

@Serializable
data class CreateWebhookRequest(
    @SerialName("url") val url: String,
    @SerialName("events") val events: List<String> = listOf("match.created", "message.received")
)

@Serializable
data class WebhookDetailResponse(
    @SerialName("webhook") val webhook: WebhookDto? = null,
    @SerialName("secret") val secret: String? = null
)

@Serializable
data class WebhookSecretResponse(
    @SerialName("secret") val secret: String = ""
)

@Serializable
data class WebhookDeliveryDto(
    @SerialName("id") val id: String = "",
    @JsonNames("event_type") @SerialName("event") val event: String = "",
    @SerialName("status") val status: String = "",
    @JsonNames("response_status") @SerialName("statusCode") val statusCode: Int? = null,
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class WebhookDeliveriesResponse(
    @SerialName("deliveries") val deliveries: List<WebhookDeliveryDto> = emptyList()
)

@Serializable
data class ApiKeyDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("prefix") val prefix: String = "",
    @SerialName("scopes") val scopes: List<String> = emptyList(),
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("lastUsedAt") val lastUsedAt: String? = null,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class ApiKeysResponse(
    @SerialName("keys") val keys: List<ApiKeyDto> = emptyList()
)

@Serializable
data class CreateApiKeyRequest(
    @SerialName("name") val name: String,
    @SerialName("scopes") val scopes: List<String> = listOf("profile:read")
)

@Serializable
data class ApiKeyCreateResponse(
    @SerialName("key") val key: ApiKeyDto? = null,
    @SerialName("rawKey") val rawKey: String? = null
)

@Serializable
data class ConsentHistoryItemDto(
    @SerialName("id") val id: String = "",
    @SerialName("consent_type") val consentType: String = "",
    @SerialName("previous_status") val previousStatus: String? = null,
    @SerialName("new_status") val newStatus: String = "",
    @SerialName("change_reason") val changeReason: String = "",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class ConsentHistoryResponse(
    @SerialName("history") val history: List<ConsentHistoryItemDto> = emptyList(),
    @SerialName("total") val total: Int = 0
)

@Serializable
data class DsarRequestDto(
    @SerialName("id") val id: String = "",
    @SerialName("request_type") val requestType: String = "",
    @SerialName("status") val status: String = "",
    @SerialName("priority") val priority: String = "normal",
    @SerialName("sla_deadline") val slaDeadline: String = "",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class DsarListResponse(
    @SerialName("requests") val requests: List<DsarRequestDto> = emptyList(),
    @SerialName("total") val total: Int = 0
)

@Serializable
data class SubmitDsarRequest(
    @SerialName("requestType") val requestType: String,
    @SerialName("format") val format: String = "json"
)

@Serializable
data class DsarSubmitResponse(
    @SerialName("id") val id: String = "",
    @SerialName("requestType") val requestType: String = "",
    @SerialName("status") val status: String = "",
    @SerialName("slaDeadline") val slaDeadline: String = ""
)
