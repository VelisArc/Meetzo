package online.meetzo.app.repository

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Privacy Control Center, Sessions, Data Export, Activity Log,
 * Rate Limits, Spotlight Analytics, Support Tickets, Accessibility, Feature Flags & Integrations.
 */
@Singleton
class SettingsRepository @Inject constructor() : BaseRepository() {

    private val api: SettingsApiService = apiClient.settingsApi()

    suspend fun getTwoFactorStatus(): Result<TwoFactorStatusDto> =
        safeApiCall("Failed to load two-factor status") { api.getTwoFactorStatus() }

    suspend fun setupTwoFactor(): Result<TwoFactorSetupDto> =
        safeApiCall("Failed to start two-factor setup") { api.setupTwoFactor() }

    suspend fun enableTwoFactor(code: String): Result<TwoFactorBackupCodesDto> =
        safeApiCall("Could not enable two-factor authentication") { api.enableTwoFactor(TwoFactorCodeRequest(code)) }

    suspend fun disableTwoFactor(code: String): Result<Unit> =
        safeUnitCall("Could not disable two-factor authentication") { api.disableTwoFactor(TwoFactorCodeRequest(code)) }

    suspend fun regenerateTwoFactorBackupCodes(code: String): Result<TwoFactorBackupCodesDto> =
        safeApiCall("Could not regenerate recovery codes") { api.regenerateTwoFactorBackupCodes(TwoFactorCodeRequest(code)) }

    suspend fun verifyTwoFactor(code: String): Result<TwoFactorVerifyDto> =
        safeApiCall("Code verification failed") { api.verifyTwoFactor(TwoFactorCodeRequest(code)) }

    suspend fun getPrivacyControlCenter(): Result<PrivacyControlCenterResponse> =
        safeApiCall("Failed to load privacy controls") { api.getPrivacyControlCenter() }

    suspend fun updatePrivacyControlCenter(
        discoverable: Boolean,
        locationVisibility: String,
        chatRetentionDays: Int
    ): Result<Unit> = safeUnitCall("Failed to save privacy controls") {
        api.updatePrivacyControlCenter(
            PrivacyControlCenterUpdateRequest(discoverable, locationVisibility, chatRetentionDays)
        )
    }

    suspend fun revokeAllSessions(): Result<Unit> =
        safeUnitCall("Failed to revoke sessions") { api.revokeAllSessions() }

    suspend fun revokeSession(id: String): Result<Unit> =
        safeUnitCall("Failed to revoke session") { api.revokeSession(id) }

    suspend fun getAuthSessions(): Result<AuthSessionsResponse> =
        safeApiCall("Failed to load device sessions") { api.getAuthSessions() }

    suspend fun getSecurityEvents(limit: Int = 25, offset: Int = 0): Result<SecurityEventsResponse> =
        safeApiCall("Failed to load account security activity") { api.getSecurityEvents(limit, offset) }

    suspend fun revokeOtherSessions(): Result<RevokeOtherSessionsResponse> =
        safeApiCall("Failed to sign out other devices") { api.revokeOtherSessions() }

    suspend fun getDataExportManifest(): Result<List<DataExportItemDto>> =
        safeApiCall("Failed to load exports") { api.getDataExportManifest() }.map { it.exports }

    suspend fun requestDataExport(format: String = "json"): Result<DataExportResponse> =
        safeApiCall("Failed to request export") { api.requestDataExport(DataExportRequest(format)) }

    suspend fun getPrivacyRequests(): Result<List<PrivacyRequestDto>> =
        safeApiCall("Failed to load privacy requests") { api.getPrivacyRequests() }.map { it.requests }

    suspend fun requestPrivacyExport(type: String, format: String): Result<PrivacyExportResponse> =
        safeApiCall("Failed to request privacy export") { api.requestPrivacyExport(PrivacyExportRequest(type, format)) }

    suspend fun withdrawPrivacyRequest(id: String): Result<PrivacyWithdrawResponse> =
        safeApiCall("Failed to withdraw privacy request") { api.withdrawPrivacyRequest(id) }

    suspend fun downloadDataExportText(exportId: String): Result<String> = withContext(Dispatchers.IO) {
        try {
            val response = api.downloadDataExport(exportId)
            if (response.isSuccessful) {
                Result.success(response.body()?.string().orEmpty())
            } else {
                Result.failure(Exception("Export download failed (${response.code()})"))
            }
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    suspend fun saveDataExport(
        exportId: String,
        resolver: android.content.ContentResolver,
        destination: android.net.Uri,
        privacyRequest: Boolean = false
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val response = if (privacyRequest) api.downloadPrivacyExport(exportId) else api.downloadDataExport(exportId)
            if (!response.isSuccessful) {
                response.errorBody()?.close()
                return@withContext Result.failure(Exception("Export download failed (${response.code()})"))
            }
            val body = response.body() ?: return@withContext Result.failure(Exception("Empty export response"))
            body.use { source ->
                val output = resolver.openOutputStream(destination, "wt")
                    ?: throw IllegalStateException("Could not open the selected file")
                output.use { source.byteStream().copyTo(it) }
            }
            Result.success(Unit)
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    suspend fun getActivityLog(limit: Int = 50, offset: Int = 0, action: String? = null, cursor: String? = null): Result<ActivityLogResponse> =
        safeApiCall("Failed to load activity log") { api.getActivityLog(limit, offset, action, cursor) }

    suspend fun getActivityStats() = safeApiCall("Failed to load activity statistics") { api.getActivityStats() }

    suspend fun getRateLimits(): Result<RateLimitsResponse> =
        safeApiCall("Failed to load rate limits") { api.getRateLimits() }

    suspend fun getSpotlightAnalytics(): Result<SpotlightAnalyticsResponse> =
        safeApiCall("Failed to load spotlight analytics") { api.getSpotlightAnalytics() }

    suspend fun getMobileDevices(): Result<List<ConnectedMobileDeviceDto>> =
        safeApiCall("Failed to load devices") { api.getMobileDevices() }.map { it.devices }

    suspend fun removeMobileDevice(deviceId: String): Result<Unit> =
        safeUnitCall("Failed to remove device") { api.removeMobileDevice(deviceId) }

    // Support Tickets
    suspend fun getSupportTickets(): Result<List<SupportTicketDto>> =
        safeApiCall("Failed to load support tickets") { api.getSupportTickets() }

    suspend fun createSupportTicket(
        subject: String,
        category: String,
        message: String,
        attachments: List<String> = emptyList()
    ): Result<SupportTicketDto?> =
        safeApiCall("Failed to create support ticket") {
            api.createSupportTicket(CreateSupportTicketRequest(subject, category, message, attachments))
        }

    suspend fun getSupportTicketDetail(id: String): Result<SupportTicketDetailResponse> =
        safeApiCall("Failed to load ticket") { api.getSupportTicket(id) }

    suspend fun replySupportTicket(
        id: String,
        message: String,
        attachments: List<String> = emptyList()
    ): Result<Unit> =
        safeUnitCall("Failed to send reply") {
            api.replySupportTicket(id, SupportTicketReplyRequest(message, attachments))
        }

    // Accessibility
    suspend fun getAccessibilityPreferences(): Result<AccessibilityPrefsDto> =
        safeApiCall("Failed to load accessibility preferences") { api.getAccessibilityPreferences() }
            .map { it.preferences }

    suspend fun updateAccessibilityPreferences(req: AccessibilityPrefsUpdateRequest): Result<AccessibilityPrefsDto> =
        safeApiCall("Failed to save accessibility preferences") { api.updateAccessibilityPreferences(req) }
            .map { it.preferences }

    suspend fun getAccessibilityPresets(): Result<List<AccessibilityPresetDto>> =
        safeApiCall("Failed to load presets") { api.getAccessibilityPresets() }.map { it.presets }

    suspend fun applyAccessibilityPreset(presetKey: String): Result<AccessibilityPrefsDto> =
        safeApiCall("Failed to apply preset") { api.applyAccessibilityPreset(presetKey) }
            .map { it.preferences }

    // Integrations & Webhooks
    suspend fun getWebhooks(): Result<List<WebhookDto>> =
        safeApiCall("Failed to load webhooks") { api.getWebhooks() }.map { it.allWebhooks }

    suspend fun createWebhook(url: String, events: List<String>): Result<WebhookDetailResponse> =
        safeApiCall("Failed to create webhook") { api.createWebhook(CreateWebhookRequest(url, events)) }

    suspend fun deleteWebhook(id: String): Result<Unit> =
        safeUnitCall("Failed to delete webhook") { api.deleteWebhook(id) }

    suspend fun testWebhook(id: String): Result<Unit> =
        safeUnitCall("Webhook test failed") { api.testWebhook(id) }

    suspend fun rotateWebhookSecret(id: String): Result<String> =
        safeApiCall("Failed to rotate secret") { api.rotateWebhookSecret(id) }.map { it.secret }

    suspend fun getWebhookDeliveries(): Result<List<WebhookDeliveryDto>> =
        safeApiCall("Failed to load deliveries") { api.getWebhookDeliveries() }.map { it.deliveries }

    suspend fun retryWebhookDelivery(id: String): Result<Unit> =
        safeUnitCall("Retry failed") { api.retryWebhookDelivery(id) }

    suspend fun getApiKeys(): Result<List<ApiKeyDto>> =
        safeApiCall("Failed to load API keys") { api.getApiKeys() }.map { it.keys }

    suspend fun createApiKey(name: String, scopes: List<String>): Result<ApiKeyCreateResponse> =
        safeApiCall("Failed to create API key") { api.createApiKey(CreateApiKeyRequest(name, scopes)) }

    suspend fun deleteApiKey(id: String): Result<Unit> =
        safeUnitCall("Failed to delete API key") { api.deleteApiKey(id) }

    suspend fun getFeatureFlags(): Result<Map<String, JsonElement>> =
        safeApiCall("Failed to load feature flags") { api.getFeatureFlags() }

    // Data Governance & DSAR
    suspend fun getConsentPreferences(): Result<Map<String, JsonElement>> =
        safeApiCall("Failed to load consent preferences") { api.getConsentPreferences() }

    suspend fun getConsentHistory(limit: Int = 50, offset: Int = 0): Result<List<ConsentHistoryItemDto>> =
        safeApiCall("Failed to load consent history") { api.getConsentHistory(limit, offset) }.map { it.history }

    suspend fun getDsarRequests(limit: Int = 20, offset: Int = 0): Result<List<DsarRequestDto>> =
        safeApiCall("Failed to load data requests") { api.getDsarRequests(limit, offset) }.map { it.requests }

    suspend fun submitDsarRequest(requestType: String, format: String = "json"): Result<DsarSubmitResponse> =
        safeApiCall("Could not submit data request") { api.submitDsarRequest(SubmitDsarRequest(requestType, format)) }

    suspend fun withdrawDsarRequest(id: String): Result<Unit> =
        safeUnitCall("Could not withdraw request") { api.withdrawDsarRequest(id) }
}
