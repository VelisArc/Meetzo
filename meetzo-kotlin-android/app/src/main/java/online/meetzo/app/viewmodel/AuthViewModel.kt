package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.BillingProvidersResponse
import online.meetzo.app.networking.apis.PendingDeletionChallenge
import online.meetzo.app.networking.apis.PublicConfigResponse
import online.meetzo.app.repository.AuthRepository
import online.meetzo.app.repository.AuthState
import online.meetzo.app.repository.Result
import online.meetzo.app.repository.UserData
import javax.inject.Inject

/**
 * ViewModel for authentication, password reset, and public config.
 */
@HiltViewModel
class AuthViewModel @Inject constructor(
    application: Application,
    private val repository: AuthRepository
) : AndroidViewModel(application) {

    val authState: LiveData<AuthState> = repository.authState
    val userData: LiveData<UserData?> = repository.userData
    val publicConfig: LiveData<PublicConfigResponse?> = repository.publicConfig
    val twoFactorChallenge: LiveData<String?> = repository.twoFactorChallenge
    val pendingDeletionChallenge: LiveData<PendingDeletionChallenge?> = repository.pendingDeletionChallenge

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    private val _errorMessage = MutableLiveData<String?>(null)
    val errorMessage: LiveData<String?> = _errorMessage

    private val _statusMessage = MutableLiveData<String?>(null)
    val statusMessage: LiveData<String?> = _statusMessage

    val isAuthenticated: Boolean get() = repository.isAuthenticated()

    private fun runAction(successMessage: String? = null, block: suspend () -> Result<Unit>) {
        viewModelScope.launch {
            _isLoading.value = true
            _errorMessage.value = null
            val result = block()
            result.onSuccess {
                if (successMessage != null) _statusMessage.value = successMessage
            }.onFailure { exception ->
                _errorMessage.value = exception.message ?: "Something went wrong"
            }
            _isLoading.value = false
        }
    }

    fun sendEmailSignIn(email: String, signup: Boolean = false) {
        runAction { repository.sendEmailSignIn(email, signup) }
    }

    suspend fun sendEmailSignInSuspend(email: String, signup: Boolean = false): Result<Unit> {
        _isLoading.value = true
        _errorMessage.value = null
        val res = repository.sendEmailSignIn(email, signup)
        res.onFailure { _errorMessage.value = it.message ?: "Failed to send verification code" }
        _isLoading.value = false
        return res
    }

    fun verifyEmailOtp(email: String, code: String, password: String? = null, fullName: String? = null) {
        runAction { repository.verifyEmailOtp(email, code, password, fullName) }
    }

    fun signInWithPassword(email: String, password: String) {
        runAction { repository.signInWithPassword(email, password) }
    }

    fun verifyTwoFactorLogin(code: String) {
        val challenge = repository.twoFactorChallenge.value
        if (challenge.isNullOrBlank()) {
            _errorMessage.value = "Your two-factor session expired. Please sign in again."
            return
        }
        runAction { repository.verifyTwoFactorLogin(challenge, code.trim()) }
    }

    fun clearTwoFactorChallenge() {
        repository.clearTwoFactorChallenge()
        clearError()
    }

    fun reactivateAccount() {
        val token = repository.pendingDeletionChallenge.value?.reactivationToken
        if (token.isNullOrBlank()) {
            _errorMessage.value = "Reactivation session expired. Sign in again."
            return
        }
        runAction("Account reactivated! Deletion request cancelled.") {
            repository.reactivateAccount(token)
        }
    }

    fun requestReactivationSupport() {
        val token = repository.pendingDeletionChallenge.value?.supportToken
        if (token.isNullOrBlank()) {
            _errorMessage.value = "Sign in again to request support."
            return
        }
        runAction("Your request was added to the support queue.") {
            repository.requestReactivationSupport(token)
        }
    }

    fun clearPendingDeletionChallenge() {
        repository.clearPendingDeletionChallenge()
        clearError()
    }

    fun requestPasswordReset(email: String) {
        runAction("Reset code sent to $email") { repository.requestPasswordReset(email) }
    }

    suspend fun requestPasswordResetSuspend(email: String): Result<Unit> {
        _isLoading.value = true
        _errorMessage.value = null
        val res = repository.requestPasswordReset(email)
        res.onFailure { _errorMessage.value = it.message ?: "Failed to send reset code" }
        _isLoading.value = false
        return res
    }

    suspend fun resetPassword(email: String, code: String, newPassword: String): Result<Unit> {
        _isLoading.value = true
        val res = repository.resetPassword(email, code, newPassword)
        res.onFailure { _errorMessage.value = it.message ?: "Password reset failed" }
        _isLoading.value = false
        return res
    }

    fun signInWithGoogle(idToken: String) {
        runAction { repository.signInWithGoogle(idToken) }
    }

    fun exchangeGoogleHandoff(code: String, codeVerifier: String) {
        runAction { repository.exchangeGoogleHandoff(code, codeVerifier) }
    }

    fun reportError(message: String) {
        _errorMessage.value = message
    }

    fun signOut() {
        viewModelScope.launch { repository.signOut() }
    }

    suspend fun sendDeleteOtp(): Result<Unit> = repository.sendDeleteOtp()
    suspend fun verifyDeleteOtp(code: String): Result<String> = repository.verifyDeleteOtp(code)
    suspend fun getPublicConfig(): Result<PublicConfigResponse> = repository.loadPublicConfig()
    suspend fun getBillingProviders(): Result<BillingProvidersResponse> = repository.getBillingProviders()
    suspend fun loadCurrentUser(): UserData? = repository.loadCurrentUser()
    suspend fun refreshToken(): String? = repository.refreshAccessToken()

    fun clearError() {
        _errorMessage.value = null
        _statusMessage.value = null
    }
}
