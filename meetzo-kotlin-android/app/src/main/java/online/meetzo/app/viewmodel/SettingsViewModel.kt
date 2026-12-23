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
import online.meetzo.app.repository.NotificationsRepository
import online.meetzo.app.repository.Result
import online.meetzo.app.repository.SettingsRepository
import online.meetzo.app.repository.UserRepository
import javax.inject.Inject

/**
 * ViewModel for Settings, Privacy Control Center, Push Devices, Data Export,
 * Activity Log, Rate Limits, Spotlight Analytics, Accessibility, Integrations, Support & Account Deletion.
 */
@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val settingsRepo: SettingsRepository,
    private val userRepo: UserRepository,
    private val authRepo: AuthRepository,
    private val notificationsRepo: NotificationsRepository
) : ViewModel() {

    val blockedUsers: LiveData<List<BlockedUser>> = userRepo.blockedUsers
    val myProfile: LiveData<ProfileUserData?> = userRepo.myProfile

    private val _privacyCenter = MutableLiveData<PrivacyControlCenterResponse?>()
    val privacyCenter: LiveData<PrivacyControlCenterResponse?> = _privacyCenter

    private val _authSessions = MutableLiveData<AuthSessionsResponse?>()
    val authSessions: LiveData<AuthSessionsResponse?> = _authSessions

    private val _securityEvents = MutableLiveData<List<SecurityEventDto>>(emptyList())
    val securityEvents: LiveData<List<SecurityEventDto>> = _securityEvents

    private val _securityEventsError = MutableLiveData<String?>(null)
    val securityEventsError: LiveData<String?> = _securityEventsError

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
            settingsRepo.getSecurityEvents()
                .onSuccess {
                    _securityEvents.postValue(it)
                    _securityEventsError.postValue(null)
                }
                .onFailure {
                    _securityEvents.postValue(emptyList())
                    _securityEventsError.postValue(it.message ?: "Failed to load account security activity")
                }
            notificationsRepo.getPushDevices().onSuccess { _pushDevices.postValue(it) }
            _isLoading.value = false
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
                    _message.value = "Account scheduled for deletion (7-day grace window)"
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
    suspend fun downloadDataExport(exportId: String) = settingsRepo.downloadDataExportText(exportId)
    suspend fun getActivityLog(limit: Int = 50, offset: Int = 0) = settingsRepo.getActivityLog(limit, offset)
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
