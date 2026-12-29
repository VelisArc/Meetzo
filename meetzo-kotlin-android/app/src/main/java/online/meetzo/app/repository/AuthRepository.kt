package online.meetzo.app.repository

import android.util.Log
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.*
import online.meetzo.app.socket.ChatSocketManager
import online.meetzo.app.utils.SecureStorage
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for authentication, session management, OTP password reset & deletion proof.
 */
@Singleton
class AuthRepository @Inject constructor() : BaseRepository() {

    private val authApi: AuthApiService = apiClient.authApi()
    private val notificationsApi: NotificationsApiService = apiClient.notificationsApi()
    private val secureStorage = SecureStorage.getInstance()

    private val _authState = MutableLiveData<AuthState>()
    val authState: LiveData<AuthState> = _authState

    private val _userData = MutableLiveData<UserData?>()
    val userData: LiveData<UserData?> = _userData

    private val _publicConfig = MutableLiveData<PublicConfigResponse?>()
    val publicConfig: LiveData<PublicConfigResponse?> = _publicConfig

    // Pending password-login 2FA challenge (server-issued, short-lived).
    // applyAuthResponse publishes it instead of discarding it behind a
    // generic failure — previously any account with 2FA enabled could
    // never sign in on Android, because verifyTwoFactorLogin had no caller
    // and the challenge was thrown away.
    private val _twoFactorChallenge = MutableLiveData<String?>(null)
    val twoFactorChallenge: LiveData<String?> = _twoFactorChallenge

    private val _pendingDeletionChallenge = MutableLiveData<PendingDeletionChallenge?>(null)
    val pendingDeletionChallenge: LiveData<PendingDeletionChallenge?> = _pendingDeletionChallenge

    fun clearTwoFactorChallenge() {
        _twoFactorChallenge.postValue(null)
    }

    fun clearPendingDeletionChallenge() {
        _pendingDeletionChallenge.postValue(null)
    }

    init {
        if (secureStorage.hasValidSession()) {
            _authState.value = AuthState.Authenticated
            val cachedUid = secureStorage.getUserId()
            if (!cachedUid.isNullOrBlank()) {
                _userData.value = UserData(
                    uid = cachedUid,
                    email = secureStorage.getUserEmail(),
                    name = secureStorage.getUserName()
                )
            }
            scope.launch {
                loadCurrentUser()
                loadPublicConfig()
            }
        } else {
            _authState.value = AuthState.Unauthenticated
            scope.launch { loadPublicConfig() }
        }
        scope.launch {
            ApiClient.authExpired.collect {
                clearSession()
            }
        }
    }

    fun isAuthenticated(): Boolean = secureStorage.hasValidSession()

    suspend fun loadPublicConfig(): Result<PublicConfigResponse> = safeApiCall("Failed to load config") {
        authApi.getPublicConfig()
    }.onSuccess { config ->
        _publicConfig.postValue(config)
    }

    suspend fun loadCurrentUser(): UserData? = withContext(Dispatchers.IO) {
        try {
            val response = authApi.getCurrentUser()
            if (response.isSuccessful && response.body()?.user != null) {
                val user = response.body()!!.user!!.toUserData()
                secureStorage.setUserId(user.uid)
                secureStorage.setUserProfileSummary(user.email, user.name)
                _userData.postValue(user)
                _authState.postValue(AuthState.Authenticated)
                connectRealtime(user.uid)
                syncFcmTokenIfPresent()
                user
            } else if (response.code() == 401 || response.code() == 403) {
                when (apiClient.refreshAccessTokenWithOutcome()) {
                    is ApiClient.RefreshOutcome.Success -> {
                        val retry = authApi.getCurrentUser()
                        if (retry.isSuccessful && retry.body()?.user != null) {
                            val user = retry.body()!!.user!!.toUserData()
                            secureStorage.setUserId(user.uid)
                            secureStorage.setUserProfileSummary(user.email, user.name)
                            _userData.postValue(user)
                            _authState.postValue(AuthState.Authenticated)
                            connectRealtime(user.uid)
                            syncFcmTokenIfPresent()
                            return@withContext user
                        }
                        if (retry.code() == 401) clearSession()
                        null
                    }
                    is ApiClient.RefreshOutcome.InvalidSession -> {
                        clearSession()
                        null
                    }
                    is ApiClient.RefreshOutcome.TransientError -> null
                }
            } else {
                null
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Failed to load current user: ${e.message}")
            null
        }
    }

    private fun connectRealtime(uid: String) {
        if (uid.isBlank()) return
        ChatSocketManager.getInstance().connect(uid) {
            secureStorage.getAccessToken().orEmpty()
        }
    }

    private fun syncFcmTokenIfPresent() {
        val fcm = secureStorage.getFcmToken()
        if (!fcm.isNullOrBlank() && fcm.length >= 20) {
            registerFcmToken(fcm)
            return
        }
        runCatching {
            val ctx = MeetzoApplication.getInstanceOrNull() ?: return
            if (FirebaseApp.getApps(ctx).isEmpty()) return
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (token.isNotBlank() && token.length >= 20) {
                    secureStorage.setFcmToken(token)
                    registerFcmToken(token)
                }
            }
        }
    }

    private fun registerFcmToken(token: String) {
        scope.launch {
            runCatching {
                notificationsApi.registerPushDevice(
                    PushDeviceRegisterRequest(kind = "fcm", platform = "android", token = token)
                )
            }
        }
    }

    suspend fun sendEmailSignIn(email: String, signup: Boolean = false): Result<Unit> =
        safeUnitCall("Failed to send verification code") {
            authApi.emailSend(EmailRequest(email = email, signup = signup, reset = false))
        }

    suspend fun requestPasswordReset(email: String): Result<Unit> =
        safeUnitCall("Failed to send reset code") {
            authApi.emailSend(EmailRequest(email = email, reset = true))
        }

    private suspend fun executeAuthResponseCall(
        fallbackError: String,
        call: suspend () -> retrofit2.Response<AuthResponse>
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val response = call()
            val body = response.body()
            if (response.isSuccessful && body != null) {
                return@withContext applyAuthResponse(body)
            }
            if (response.code() == 403) {
                val raw = runCatching { response.errorBody()?.string() }.getOrNull().orEmpty()
                val json = runCatching { org.json.JSONObject(raw) }.getOrNull()
                if (json != null && json.optBoolean("requiresSupport", false)) {
                    val token = json.optString("supportToken").trim()
                    if (token.isNotBlank()) {
                        _pendingDeletionChallenge.postValue(PendingDeletionChallenge(
                            reactivationToken = "", supportToken = token,
                            deletionScheduledAt = json.optString("deletionScheduledAt").ifBlank { null }
                        ))
                        return@withContext Result.failure(Exception("Support is required to reactivate this account."))
                    }
                }
                if (json != null && json.optBoolean("requiresReactivation", false)) {
                    val reactToken = json.optString("reactivationToken").trim()
                    if (reactToken.isNotBlank()) {
                        _pendingDeletionChallenge.postValue(
                            PendingDeletionChallenge(
                                reactivationToken = reactToken,
                                deletionRequestedAt = json.optString("deletionRequestedAt").ifBlank { null },
                                deletionScheduledAt = json.optString("deletionScheduledAt").ifBlank { null },
                                daysRemaining = json.optInt("daysRemaining", 7).coerceAtLeast(1),
                                email = json.optString("email").ifBlank { null }
                            )
                        )
                    }
                    return@withContext Result.failure(
                        Exception(json.optString("error").ifBlank {
                            "Account is scheduled for deletion. Activate your account to restore profile access."
                        })
                    )
                }
            }
            Result.failure(Exception(parseErrorMessage(response, fallbackError)))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun verifyEmailOtp(
        email: String,
        code: String,
        password: String? = null,
        fullName: String? = null
    ): Result<Unit> = executeAuthResponseCall("Verification failed") {
        authApi.verifyEmail(
            EmailVerifyRequest(
                email = email,
                code = code,
                password = password,
                fullName = fullName,
                name = fullName
            )
        )
    }

    suspend fun signInWithPassword(email: String, password: String): Result<Unit> =
        executeAuthResponseCall("Invalid email or password") {
            authApi.passwordLogin(PasswordLoginRequest(email = email, password = password))
        }

    suspend fun verifyTwoFactorLogin(challenge: String, code: String): Result<Unit> =
        executeAuthResponseCall("Invalid two-factor code") {
            authApi.twoFactorLogin(TwoFactorLoginRequest(challenge = challenge, code = code))
        }

    suspend fun reactivateAccount(reactivationToken: String): Result<Unit> =
        executeAuthResponseCall("Unable to reactivate account") {
            authApi.reactivateAccount(ReactivateAccountRequest(reactivationToken = reactivationToken))
        }.onSuccess {
            _pendingDeletionChallenge.postValue(null)
        }

    suspend fun requestReactivationSupport(token: String): Result<Unit> =
        safeUnitCall("Could not request account support") {
            authApi.requestReactivationSupport(ReactivationSupportRequest(token))
        }.onSuccess { _pendingDeletionChallenge.postValue(null) }

    suspend fun resetPassword(email: String, code: String, password: String): Result<Unit> =
        executeAuthResponseCall("Password reset failed") {
            authApi.resetPassword(PasswordResetRequest(email = email, code = code, password = password))
        }

    suspend fun changePassword(currentPassword: String?, newPassword: String): Result<Unit> =
        safeApiCall("Failed to change password") {
            authApi.changePassword(
                PasswordChangeRequest(currentPassword = currentPassword, newPassword = newPassword)
            )
        }.map { body ->
            body.accessToken?.let { secureStorage.setAccessToken(it) }
            body.refreshToken?.let { secureStorage.setRefreshToken(it) }
        }

    suspend fun assessPasswordStrength(password: String): Result<PasswordStrengthResponse> =
        safeApiCall("Failed to assess password strength") {
            authApi.assessPasswordStrength(PasswordStrengthRequest(password = password))
        }

    suspend fun signInWithGoogle(idToken: String): Result<Unit> =
        executeAuthResponseCall("Google sign-in failed") {
            authApi.googleNativeSignIn(GoogleSignInRequest(idToken = idToken))
        }

    suspend fun exchangeGoogleHandoff(code: String, codeVerifier: String): Result<Unit> =
        executeAuthResponseCall("Google sign-in failed") {
            authApi.googleExchange(GoogleExchangeRequest(code = code, codeVerifier = codeVerifier))
        }

    private fun applyAuthResponse(authResponse: AuthResponse): Result<Unit> {
        if (authResponse.twoFactorRequired) {
            val challenge = authResponse.challenge
            if (!challenge.isNullOrBlank()) {
                // postValue: applyAuthResponse runs on Dispatchers.IO.
                _twoFactorChallenge.postValue(challenge)
            }
            return Result.failure(
                Exception("Two-factor authentication is enabled on this account. Please enter your 2FA code.")
            )
        }
        _twoFactorChallenge.postValue(null)
        val token = authResponse.accessToken
        val user = authResponse.user?.toUserData()
        if (token.isNullOrBlank() || user?.uid.isNullOrBlank()) {
            return Result.failure(Exception(authResponse.error ?: "Authentication did not return a valid session"))
        }
        try {
            secureStorage.clearTokens()
            secureStorage.setTokens(token, authResponse.refreshToken)
        } catch (e: Exception) {
            return Result.failure(SecurityException("Secure session storage unavailable. Please restart the app and try again.", e))
        }
        user?.uid?.let {
            secureStorage.setUserId(it)
            secureStorage.setUserProfileSummary(user.email, user.name)
            connectRealtime(it)
        }
        _userData.postValue(user)
        _authState.postValue(AuthState.Authenticated)
        syncFcmTokenIfPresent()
        return Result.success(Unit)
    }

    suspend fun signOut(): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching { authApi.signOut(secureStorage.getRefreshToken()) }
        ChatSocketManager.getInstance().disconnect()
        clearSession()
        Result.success(Unit)
    }

    suspend fun sendDeleteOtp(): Result<Unit> = safeUnitCall("Failed to send OTP") {
        authApi.deleteOtpSend(DeleteOtpRequest(email = _userData.value?.email))
    }

    suspend fun verifyDeleteOtp(code: String): Result<String> =
        safeApiCall("Invalid OTP") {
            authApi.deleteOtpVerify(DeleteOtpVerifyRequest(code = code, email = _userData.value?.email))
        }.flatMap { body ->
            val proof = body.proof
            if (proof.isNullOrBlank()) Result.failure(Exception("Missing verification proof"))
            else Result.success(proof)
        }

    suspend fun getBillingProviders(): Result<BillingProvidersResponse> =
        safeApiCall("Failed to get billing providers") { authApi.getBillingProviders() }

    suspend fun refreshAccessToken(): String? = apiClient.refreshAccessToken()

    fun clearSession() {
        apiClient.isProfileSetupComplete = false
        secureStorage.clearTokens()
        secureStorage.setUserId(null)
        secureStorage.setUserProfileSummary(null, null)
        _userData.postValue(null)
        _authState.postValue(AuthState.Unauthenticated)
    }

    private fun AuthUser.toUserData(): UserData {
        return UserData(
            uid = uid.orEmpty(),
            email = email,
            name = name,
            hasPassword = hasPassword,
            emailVerified = emailVerified,
            createdAt = createdAt
        )
    }
}

sealed class AuthState {
    object Authenticated : AuthState()
    object Unauthenticated : AuthState()
    object Loading : AuthState()
}

data class UserData(
    val uid: String,
    val email: String? = null,
    val name: String? = null,
    val hasPassword: Boolean = false,
    val emailVerified: Boolean = false,
    val createdAt: String? = null
)
