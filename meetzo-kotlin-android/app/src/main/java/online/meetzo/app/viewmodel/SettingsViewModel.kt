package online.meetzo.app.viewmodel

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.repository.AuthRepository
import online.meetzo.app.repository.MobileRepository
import online.meetzo.app.repository.NotificationsRepository
import online.meetzo.app.repository.Result
import online.meetzo.app.repository.SettingsRepository
import online.meetzo.app.repository.UserRepository
import javax.inject.Inject

/**
 * ViewModel for Settings, Privacy Control Center, Push Devices, Data Export,
 * Activity Log, Rate Limits, Spotlight Analytics, Accessibility, Integrations, Support & Account Deletion.
 * Also handles Mobile Ecosystem features: Device Security, Location Intelligence,
 * Account Analytics, Push Scheduling, Cross-Device Sync, and Profile Export.
 */
@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val settingsRepo: SettingsRepository,
    private val userRepo: UserRepository,
    private val authRepo: AuthRepository,
    private val notificationsRepo: NotificationsRepository,
    private val mobileRepo: MobileRepository  // Added: MobileRepository for ecosystem features
) : ViewModel() {

    val blockedUsers: LiveData<List<BlockedUser>> = userRepo.blockedUsers
    val myProfile: LiveData<ProfileUserData?> = userRepo.myProfile

    // Mobile Ecosystem LiveData holders
    private val _deviceSecurityProfile = MutableLiveData<DeviceSecurityProfile?>(null)
    val deviceSecurityProfile: LiveData<DeviceSecurityProfile?> = _deviceSecurityProfile

    private val _locationIntelligence = MutableLiveData<LocationIntelligenceResponse?>(null)
    val locationIntelligence: LiveData<LocationIntelligenceResponse?> = _locationIntelligence

    private val _mobileAnalytics = MutableLiveData<MobileAnalyticsResponse?>(null)
    val mobileAnalytics: LiveData<MobileAnalyticsResponse?> = _mobileAnalytics

    private val _accountAnalytics = MutableLiveData<AccountAnalyticsResponse?>(null)
    val accountAnalytics: LiveData<AccountAnalyticsResponse?> = _accountAnalytics

    private val _crossDeviceSync = MutableLiveData<CrossDeviceSyncResponse?>(null)
    val crossDeviceSync: LiveData<CrossDeviceSyncResponse?> = _crossDeviceSync

    private val _pushPreferences = MutableLiveData<PushPreferencesResponse?>(null)
    val pushPreferences: LiveData<PushPreferencesResponse?> = _pushPreferences

    private val _registeredDevices = MutableLiveData<List<RegisteredDeviceDto>>(emptyList())
    val registeredDevices: LiveData<List<RegisteredDeviceDto>> = _registeredDevices

    private val _scheduledNotifications = MutableLiveData<List<ScheduledNotificationDto>>(emptyList())
    val scheduledNotifications: LiveData<List<ScheduledNotificationDto>> = _scheduledNotifications

    private val _profileExport = MutableLiveData<ProfileExportResponse?>(null)
    val profileExport: LiveData<ProfileExportResponse?> = _profileExport

    private val _mobileActivityLog = MutableLiveData<List<MobileActivityDto>>(emptyList())
    val mobileActivityLog: LiveData<List<MobileActivityDto>> = _mobileActivityLog

    private val _privacyCenter = MutableLiveData<PrivacyControlCenterResponse?>()
    val privacyCenter: LiveData<PrivacyControlCenterResponse?> = _privacyCenter

    private val _authSessions = MutableLiveData<AuthSessionsResponse?>()
    val authSessions: LiveData<AuthSessionsResponse?> = _authSessions

    private val _securityEvents = MutableLiveData<List<SecurityEventDto>>(emptyList())
    val securityEvents: LiveData<List<SecurityEventDto>> = _securityEvents

    private val _securityEventsError = MutableLiveData<String?>(null)
    val securityEventsError: LiveData<String?> = _securityEventsError
    private val _securityEventsTotal = MutableLiveData(0)
    val securityEventsTotal: LiveData<Int> = _securityEventsTotal
    private val _securityEventsLoading = MutableLiveData(false)
    val securityEventsLoading: LiveData<Boolean> = _securityEventsLoading
    private val _securityEventsHasMore = MutableLiveData(false)
    val securityEventsHasMore: LiveData<Boolean> = _securityEventsHasMore
    private var securityEventsOffset = 0

    private val _passwordStrength = MutableLiveData<PasswordStrengthResponse?>(null)
    val passwordStrength: LiveData<PasswordStrengthResponse?> = _passwordStrength
    private var passwordStrengthJob: Job? = null

    private val _pushDevices = MutableLiveData<List<PushDeviceDto>>(emptyList())
    val pushDevices: LiveData<List<PushDeviceDto>> = _pushDevices

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    private val _isSaving = MutableLiveData(false)
    val isSaving: LiveData<Boolean> = _isSaving

    private val _message = MutableLiveData<String?>(null)
    val message: LiveData<String?> = _message

    private val _accountDeleted = MutableLiveData(false)
    val accountDeleted: LiveData<Boolean> = _accountDeleted

    fun load() {
        viewModelScope.launch {
            _isLoading.value = true
            userRepo.loadMyProfile()
            userRepo.loadBlockedUsers()
            settingsRepo.getPrivacyControlCenter().onSuccess { _privacyCenter.postValue(it) }
            settingsRepo.getAuthSessions().onSuccess { _authSessions.postValue(it) }
            loadSecurityEvents()
            notificationsRepo.getPushDevices().onSuccess { _pushDevices.postValue(it) }
            _isLoading.value = false
        }
    }

    fun loadSecurityEvents(append: Boolean = false) {
        if (_securityEventsLoading.value == true) return
        _securityEventsLoading.value = true
        _securityEventsError.value = null
        val offset = if (append) securityEventsOffset else 0
        viewModelScope.launch {
            try {
                settingsRepo.getSecurityEvents(limit = 25, offset = offset)
                    .onSuccess { page ->
                        val previous = if (append) _securityEvents.value.orEmpty() else emptyList()
                        _securityEvents.value = (previous + page.events).distinctBy { it.id }
                        securityEventsOffset = page.offset + page.events.size
                        _securityEventsTotal.value = page.total
                        _securityEventsHasMore.value = page.events.isNotEmpty() && securityEventsOffset < page.total
                    }
                    .onFailure {
                        _securityEventsError.value = it.message ?: "Failed to load account security activity"
                    }
            } finally {
                _securityEventsLoading.value = false
            }
        }
    }

    fun updatePrivacyCenter(discoverable: Boolean, locationVisibility: String, chatRetentionDays: Int) =
        save("Privacy controls saved") {
            settingsRepo.updatePrivacyControlCenter(discoverable, locationVisibility, chatRetentionDays)
        }

    fun revokeAllSessions() = save("Signed out everywhere") {
        settingsRepo.revokeAllSessions().onSuccess {
            _privacyCenter.postValue(_privacyCenter.value?.copy(sessions = emptyList()))
            _authSessions.postValue(_authSessions.value?.copy(sessions = emptyList(), activeCount = 0))
        }
    }

    fun revokeSession(id: String) = save("Session signed out") {
        settingsRepo.revokeSession(id).onSuccess {
            _privacyCenter.postValue(_privacyCenter.value?.let { center ->
                center.copy(sessions = center.sessions.filterNot { it.id == id })
            })
            _authSessions.postValue(_authSessions.value?.let { response ->
                response.copy(
                    sessions = response.sessions.filterNot { it.id == id },
                    activeCount = (response.activeCount - 1).coerceAtLeast(0)
                )
            })
        }
    }

    fun revokeOtherSessions() {
        viewModelScope.launch {
            _isSaving.value = true
            settingsRepo.revokeOtherSessions().onSuccess { result ->
                _authSessions.value = _authSessions.value?.let { current ->
                    val retained = current.sessions.filter { it.isCurrent }
                    current.copy(sessions = retained, activeCount = retained.size)
                }
                _privacyCenter.value = _privacyCenter.value?.copy(sessions = emptyList())
                _message.value = if (result.revokedCount == 0) "No other active devices found" else "${result.revokedCount} other device(s) signed out"
            }.onFailure { error ->
                _message.value = error.message ?: "Could not sign out other devices"
            }
            _isSaving.value = false
        }
    }

    fun removePushDevice(id: String) = save("Device removed") {
        notificationsRepo.removePushDevice(id).onSuccess {
            _pushDevices.postValue(_pushDevices.value.orEmpty().filterNot { it.id == id })
        }
    }

    fun sendTestPush() = save("Test push notification sent") {
        notificationsRepo.sendTestPush()
    }

    fun changePassword(currentPassword: String?, newPassword: String) = save("Password updated") {
        authRepo.changePassword(currentPassword, newPassword)
    }

    fun assessPasswordStrength(password: String) {
        passwordStrengthJob?.cancel()
        if (password.isEmpty() || password.length > 256) {
            _passwordStrength.value = null
            return
        }
        _passwordStrength.value = null
        passwordStrengthJob = viewModelScope.launch {
            delay(350)
            authRepo.assessPasswordStrength(password).onSuccess {
                _passwordStrength.postValue(it)
            }.onFailure {
                _passwordStrength.postValue(null)
            }
        }
    }

    fun clearPasswordStrength() {
        passwordStrengthJob?.cancel()
        _passwordStrength.value = null
    }

    fun unblockUser(uid: String) = save("User unblocked") {
        userRepo.unblockUser(uid)
    }

    suspend fun sendDeleteOtp(): Result<Unit> = authRepo.sendDeleteOtp()

    fun confirmDeleteWithOtp(code: String) {
        viewModelScope.launch {
            _isSaving.value = true
            val proofRes = authRepo.verifyDeleteOtp(code)
            proofRes.onSuccess { proof ->
                val delRes = userRepo.deleteAccountWithProof(proof)
                delRes.onSuccess {
                    _accountDeleted.value = true
                    _message.value = "Account deletion requested. Self-reactivation is available for 30 days."
                }.onFailure {
                    _message.value = it.message ?: "Account deletion failed"
                }
            }.onFailure {
                _message.value = it.message ?: "Invalid verification code"
            }
            _isSaving.value = false
        }
    }

    suspend fun exportAccountJson() = userRepo.exportAccountData()
    suspend fun getDataExportManifest() = settingsRepo.getDataExportManifest()
    suspend fun getTwoFactorStatus() = settingsRepo.getTwoFactorStatus()
    suspend fun setupTwoFactor() = settingsRepo.setupTwoFactor()
    suspend fun enableTwoFactor(code: String) = settingsRepo.enableTwoFactor(code)
    suspend fun disableTwoFactor(code: String) = settingsRepo.disableTwoFactor(code)
    suspend fun regenerateTwoFactorBackupCodes(code: String) = settingsRepo.regenerateTwoFactorBackupCodes(code)
    suspend fun verifyTwoFactor(code: String) = settingsRepo.verifyTwoFactor(code)
    suspend fun requestDataExport(format: String = "json") = settingsRepo.requestDataExport(format)
    suspend fun getPrivacyRequests() = settingsRepo.getPrivacyRequests()
    suspend fun requestPrivacyExport(type: String, format: String) = settingsRepo.requestPrivacyExport(type, format)
    suspend fun withdrawPrivacyRequest(id: String) = settingsRepo.withdrawPrivacyRequest(id)
    suspend fun savePrivacyExport(id: String, resolver: android.content.ContentResolver, destination: android.net.Uri) =
        settingsRepo.saveDataExport(id, resolver, destination, privacyRequest = true)
    suspend fun downloadDataExport(exportId: String) = settingsRepo.downloadDataExportText(exportId)

    suspend fun saveDataExport(
        exportId: String,
        resolver: android.content.ContentResolver,
        destination: android.net.Uri
    ) = settingsRepo.saveDataExport(exportId, resolver, destination)
    suspend fun getActivityLog(limit: Int = 50, offset: Int = 0, action: String? = null, cursor: String? = null) = settingsRepo.getActivityLog(limit, offset, action, cursor)
    suspend fun getActivityStats() = settingsRepo.getActivityStats()
    suspend fun getRateLimits() = settingsRepo.getRateLimits()
    suspend fun getSpotlightAnalytics() = settingsRepo.getSpotlightAnalytics()
    suspend fun getSupportTickets() = settingsRepo.getSupportTickets()
    suspend fun createSupportTicket(
        subject: String,
        category: String,
        message: String,
        attachments: List<String> = emptyList()
    ) =
        settingsRepo.createSupportTicket(subject, category, message, attachments)
    suspend fun getSupportTicketDetail(id: String) = settingsRepo.getSupportTicketDetail(id)
    suspend fun replySupportTicket(
        id: String,
        message: String,
        attachments: List<String> = emptyList()
    ) = settingsRepo.replySupportTicket(id, message, attachments)
    suspend fun getAccessibilityPreferences() = settingsRepo.getAccessibilityPreferences()
    suspend fun updateAccessibilityPreferences(req: AccessibilityPrefsUpdateRequest) = settingsRepo.updateAccessibilityPreferences(req)
    suspend fun getAccessibilityPresets() = settingsRepo.getAccessibilityPresets()
    suspend fun applyAccessibilityPreset(key: String) = settingsRepo.applyAccessibilityPreset(key)
    suspend fun getWebhooks() = settingsRepo.getWebhooks()
    suspend fun createWebhook(url: String, events: List<String>) = settingsRepo.createWebhook(url, events)
    suspend fun deleteWebhook(id: String) = settingsRepo.deleteWebhook(id)
    suspend fun testWebhook(id: String) = settingsRepo.testWebhook(id)
    suspend fun rotateWebhookSecret(id: String) = settingsRepo.rotateWebhookSecret(id)
    suspend fun getWebhookDeliveries() = settingsRepo.getWebhookDeliveries()
    suspend fun retryWebhookDelivery(id: String) = settingsRepo.retryWebhookDelivery(id)
    suspend fun getApiKeys() = settingsRepo.getApiKeys()
    suspend fun createApiKey(name: String, scopes: List<String>) = settingsRepo.createApiKey(name, scopes)
    suspend fun deleteApiKey(id: String) = settingsRepo.deleteApiKey(id)
    suspend fun getConsentPreferences() = settingsRepo.getConsentPreferences()
    suspend fun getConsentHistory(limit: Int = 50) = settingsRepo.getConsentHistory(limit)
    suspend fun getDsarRequests() = settingsRepo.getDsarRequests()
    suspend fun submitDsarRequest(requestType: String, format: String = "json") = settingsRepo.submitDsarRequest(requestType, format)
    suspend fun withdrawDsarRequest(id: String) = settingsRepo.withdrawDsarRequest(id)

    fun clearMessage() {
        _message.value = null
    }

    // ========================================================================
    // MOBILE ECOSYSTEM FEATURES (via MobileRepository)
    // ========================================================================

    /**
     * Load device security profile for the current device
     */
    fun loadDeviceSecurity(deviceId: String) {
        viewModelScope.launch {
            mobileRepo.analyzeDeviceSecurity(deviceId)?.let {
                _deviceSecurityProfile.postValue(it)
            }
        }
    }

    /**
     * Update device security profile
     */
    fun updateDeviceSecurity(deviceId: String, request: UpdateDeviceSecurityRequest) = save("Security profile updated") {
        if (mobileRepo.updateDeviceSecurityProfile(deviceId, request) != null) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to update security profile"))
    }

    /**
     * Load location intelligence data
     */
    fun loadLocationIntelligence() {
        viewModelScope.launch {
            mobileRepo.getLocationIntelligence()?.let {
                _locationIntelligence.postValue(it)
            }
        }
    }

    /**
     * Update location intelligence
     */
    fun updateLocationIntelligence(request: LocationIntelligenceUpdateRequest) = save("Location updated") {
        if (mobileRepo.updateLocationIntelligence(request) != null) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to update location"))
    }

    /**
     * Load mobile analytics dashboard data
     */
    fun loadMobileAnalytics() {
        viewModelScope.launch {
            mobileRepo.getMobileAnalytics()?.let {
                _mobileAnalytics.postValue(it)
            }
        }
    }

    /**
     * Load account analytics dashboard data
     */
    fun loadAccountAnalytics() {
        viewModelScope.launch {
            mobileRepo.getAccountAnalytics()?.let {
                _accountAnalytics.postValue(it)
            }
        }
    }

    /**
     * Load cross-device sync status
     */
    fun loadCrossDeviceSync() {
        viewModelScope.launch {
            mobileRepo.getCrossDeviceSync()?.let {
                _crossDeviceSync.postValue(it)
            }
        }
    }

    /**
     * Update cross-device preferences
     */
    fun updateCrossDevicePreferences(preferences: CrossDevicePreferencesRequest) = save("Preferences synced") {
        if (mobileRepo.updateCrossDevicePreferences(preferences) != null) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to sync preferences"))
    }

    /**
     * Load registered devices
     */
    fun loadRegisteredDevices() {
        viewModelScope.launch {
            mobileRepo.getRegisteredDevices()?.devices?.let { devices ->
                _registeredDevices.postValue(devices)
            }
        }
    }

    /**
     * Unregister a device
     */
    fun unregisterDevice(deviceId: String) = save("Device removed") {
        if (mobileRepo.unregisterDevice(deviceId)) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to remove device"))
    }

    /**
     * Schedule a push notification
     */
    fun schedulePushNotification(notification: ScheduledNotificationRequest) = save("Notification scheduled") {
        if (mobileRepo.schedulePushNotification(notification) != null) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to schedule notification"))
    }

    /**
     * Get scheduled notifications
     */
    fun loadScheduledNotifications() {
        viewModelScope.launch {
            mobileRepo.getScheduledNotifications()?.scheduledNotifications?.let { notifications ->
                _scheduledNotifications.postValue(notifications)
            }
        }
    }

    /**
     * Cancel a scheduled notification
     */
    fun cancelScheduledNotification(notificationId: String) = save("Notification cancelled") {
        if (mobileRepo.cancelScheduledNotification(notificationId)) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to cancel notification"))
    }

    /**
     * Load push preferences
     */
    fun loadPushPreferences() {
        viewModelScope.launch {
            mobileRepo.getPushPreferences()?.let {
                _pushPreferences.postValue(it)
            }
        }
    }

    /**
     * Update push preferences
     */
    fun updatePushPreferences(prefs: PushPreferencesUpdateRequest) = save("Preferences updated") {
        if (mobileRepo.updatePushPreferences(prefs) != null) Result.success(Unit)
        else Result.failure<Unit>(Exception("Failed to update preferences"))
    }

    /**
     * Export profile data (GDPR Article 20)
     */
    suspend fun exportProfile() = mobileRepo.exportProfile()

    /**
     * Load mobile activity log
     */
    fun loadMobileActivityLog(limit: Int = 50, deviceId: String? = null) {
        viewModelScope.launch {
            mobileRepo.getMobileActivityLog(limit, deviceId)?.activity?.let { activity ->
                _mobileActivityLog.postValue(activity)
            }
        }
    }

    // ========================================================================
    // PRIVATE HELPERS
    // ========================================================================

    private fun save(successMessage: String, block: suspend () -> Result<*>) {
        viewModelScope.launch {
            _isSaving.value = true
            val result = block()
            result.onSuccess { _message.value = successMessage }
                .onFailure { _message.value = it.message ?: "Something went wrong" }
            _isSaving.value = false
        }
    }
}
