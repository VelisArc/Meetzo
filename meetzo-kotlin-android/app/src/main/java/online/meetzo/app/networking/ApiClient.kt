package online.meetzo.app.networking

import android.content.Context
import android.content.Intent
import android.util.Base64
import android.util.Log
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.Route
import okhttp3.logging.HttpLoggingInterceptor
import online.meetzo.app.BuildConfig
import online.meetzo.app.networking.apis.ActivityApiService
import online.meetzo.app.networking.apis.AdminApiService
import online.meetzo.app.networking.apis.AiApiService
import online.meetzo.app.networking.apis.AiCoachApiService
import online.meetzo.app.networking.apis.AuthApiService
import online.meetzo.app.networking.apis.BillingApiService
import online.meetzo.app.networking.apis.ChatApiService
import online.meetzo.app.networking.apis.CommunityApiService
import online.meetzo.app.networking.apis.CoupleSpaceApiService
import online.meetzo.app.networking.apis.EventsApiService
import online.meetzo.app.networking.apis.GamificationApiService
import online.meetzo.app.networking.apis.GiftsApiService
import online.meetzo.app.networking.apis.GroupChatsApiService
import online.meetzo.app.networking.apis.MatchApiService
import online.meetzo.app.networking.apis.MatchQuestionsApiService
import online.meetzo.app.networking.apis.MarketplaceApiService
import online.meetzo.app.networking.apis.MeetupConciergeApiService
import online.meetzo.app.networking.apis.MentorshipApiService
import online.meetzo.app.networking.apis.MomentsApiService
import online.meetzo.app.networking.apis.NotificationsApiService
import online.meetzo.app.networking.apis.RefreshTokenRequest
import online.meetzo.app.networking.apis.DebriefApiService
import online.meetzo.app.networking.apis.RelationshipApiService
import online.meetzo.app.networking.apis.TimeCapsulesApiService
import online.meetzo.app.networking.apis.TravelApiService
import online.meetzo.app.networking.apis.SafetyApiService
import online.meetzo.app.networking.apis.SettingsApiService
import online.meetzo.app.networking.apis.MobileApiService
import online.meetzo.app.networking.apis.SocialProofApiService
import online.meetzo.app.networking.apis.UserApiService
import online.meetzo.app.networking.apis.VirtualEventsApiService
import online.meetzo.app.networking.apis.VoiceVideoApiService
import online.meetzo.app.networking.apis.WellnessApiService
import online.meetzo.app.utils.DeviceInfo
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.utils.SecureStorage
import org.json.JSONObject
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

/**
 * Central API client for the Meetzo Hono backend (`https://api.meetzo.online`).
 * Uses `kotlinx.serialization` so every `@SerialName` annotation on DTOs is respected,
 * and handles single-flight JWT refresh via OkHttp [Authenticator].
 */
@Singleton
class ApiClient(
    @ApplicationContext private val context: Context
) {

    companion object {
        const val TAG = "ApiClient"
        private const val DEFAULT_API_URL = "https://api.meetzo.online"

        private val _authExpired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
        val authExpired: SharedFlow<Unit> = _authExpired.asSharedFlow()

        private val _profileSetupRequired = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
        val profileSetupRequired: SharedFlow<Unit> = _profileSetupRequired.asSharedFlow()

        private val SAFE_READ_METHODS = setOf("GET", "HEAD", "OPTIONS")
        private val INCOMPLETE_PROFILE_ALLOWED_EXACT_PATHS = setOf(
            "/api/profile",
            "/api/photo",
            "/api/account",
            "/api/account/delete",
            "/api/account/reactivate",
            "/api/account/export",
            "/api/privacy/control-center",
            "/api/privacy/exports",
            "/api/privacy/dsar",
            "/api/push/devices",
            "/api/events",
            "/api/errors/report",
            "/api/login-log",
            "/api/analytics/track",
            "/api/analytics/events/batch",
            "/api/appeal",
            "/api/notifications/read-all",
            "/api/notifications/delete-selected",
            "/api/notifications/delete-all",
        )
        private val INCOMPLETE_PROFILE_ALLOWED_PREFIXES = listOf(
            "/api/privacy/dsar/",
            "/api/auth/",
            "/api/otp/",
            "/api/account/export/",
            "/api/governance/",
            "/api/accessibility/",
            "/api/push/devices/",
        )

        @Volatile
        private var instance: ApiClient? = null

        fun getInstance(context: Context): ApiClient {
            return instance ?: synchronized(this) {
                instance ?: ApiClient(context.applicationContext).also { instance = it }
            }
        }
    }

    @OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
    val json: Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        isLenient = true
        encodeDefaults = true
        explicitNulls = false
    }

    private val apiUrl: String = BuildConfig.API_URL.ifBlank { DEFAULT_API_URL }.trimEnd('/')
    private val apiOrigin = apiUrl.toHttpUrl()
    private val refreshLock = Any()

    @Volatile
    var isProfileSetupComplete: Boolean = false

    fun notifyProfileSetupRequired() {
        _profileSetupRequired.tryEmit(Unit)
    }

    private fun isIncompleteProfileMutationAllowed(method: String, path: String): Boolean {
        if (method.uppercase() in SAFE_READ_METHODS) return true
        val normalized = if (path.length > 1) path.trimEnd('/') else path
        if (normalized in INCOMPLETE_PROFILE_ALLOWED_EXACT_PATHS) return true
        return INCOMPLETE_PROFILE_ALLOWED_PREFIXES.any { normalized.startsWith(it) }
    }

    private fun isApiOrigin(url: HttpUrl): Boolean =
        apiOrigin.scheme == url.scheme && apiOrigin.host == url.host && apiOrigin.port == url.port

    internal fun isApiMediaUrl(url: String): Boolean = url.toHttpUrlOrNull()?.let { isApiOrigin(it) } == true

    val okHttpClient: OkHttpClient = createOkHttpClient()

    private val retrofit: Retrofit = Retrofit.Builder()
        .baseUrl("$apiUrl/")
        .client(okHttpClient)
        .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
        .build()

    // Dedicated unauthenticated Retrofit without the 401 authenticator for token refresh
    private val refreshRetrofit: Retrofit by lazy {
        val plainClient = OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(20, TimeUnit.SECONDS)
            .build()
        Retrofit.Builder()
            .baseUrl("$apiUrl/")
            .client(plainClient)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
    }

    fun getApiUrl(path: String): String {
        if (path.startsWith("http://") || path.startsWith("https://")) return path
        val cleanPath = if (path.startsWith("/")) path else "/$path"
        return "$apiUrl$cleanPath"
    }

    private fun createOkHttpClient(): OkHttpClient {
        val loggingInterceptor = HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG) HttpLoggingInterceptor.Level.BASIC
            else HttpLoggingInterceptor.Level.NONE
        }

        val headerInterceptor = Interceptor { chain ->
            val original = chain.request()
            if (!isApiOrigin(original.url)) return@Interceptor chain.proceed(original)
            val builder = original.newBuilder()
                .header("Origin", "https://localhost")
                .header("x-meetzo-platform", DeviceInfo.getClientPlatform())
                .header("Accept-Language", I18nManager.currentLocale)

            val storage = SecureStorage.getInstanceOrNull()
            if (storage != null) {
                val deviceId = storage.getDeviceId()
                if (deviceId.isNotEmpty()) {
                    builder.header("x-meetzo-device-id", deviceId)
                }
                if (original.header("Authorization") == null && !isPublicAuthPath(original.url.encodedPath)) {
                    storage.getAccessToken()?.let { token ->
                        if (token.isNotBlank()) {
                            builder.header("Authorization", "Bearer $token")
                        }
                    }
                }
            }

            val request = builder.build()
            if (request.url.encodedPath == "/api/story-media") {
                chain.withReadTimeout(120, TimeUnit.SECONDS).proceed(request)
            } else {
                chain.proceed(request)
            }
        }

        val profileSetupGateInterceptor = Interceptor { chain ->
            val request = chain.request()
            if (isApiOrigin(request.url) &&
                !isProfileSetupComplete &&
                !isIncompleteProfileMutationAllowed(request.method, request.url.encodedPath) &&
                !SecureStorage.getInstanceOrNull()?.getAccessToken().isNullOrBlank()
            ) {
                notifyProfileSetupRequired()
                val bodyJson = """{"error":"Please complete your profile setup first.","code":"profile_incomplete","requiresProfileSetup":true}"""
                return@Interceptor Response.Builder()
                    .request(request)
                    .protocol(Protocol.HTTP_1_1)
                    .code(403)
                    .message("Forbidden")
                    .body(bodyJson.toResponseBody("application/json; charset=utf-8".toMediaType()))
                    .build()
            }
            val response = chain.proceed(request)
            if (response.code == 403 && isApiOrigin(request.url)) {
                val peek = runCatching { response.peekBody(2048).string() }.getOrNull().orEmpty()
                if (peek.contains("profile_incomplete")) {
                    isProfileSetupComplete = false
                    notifyProfileSetupRequired()
                }
            }
            response
        }

        val tokenAuthenticator = Authenticator { _: Route?, response: Response ->
            if (!isApiOrigin(response.request.url) || responseCount(response) >= 2) {
                return@Authenticator null
            }
            val path = response.request.url.encodedPath
            if (isPublicAuthPath(path)) {
                return@Authenticator null
            }

            val storage = SecureStorage.getInstanceOrNull() ?: return@Authenticator null
            val requestToken = response.request.header("Authorization")?.removePrefix("Bearer ")?.trim()

            synchronized(refreshLock) {
                val latestToken = storage.getAccessToken()
                if (!latestToken.isNullOrBlank() && latestToken != requestToken) {
                    return@synchronized response.request.newBuilder()
                        .header("Authorization", "Bearer $latestToken")
                        .build()
                }

                when (val outcome = refreshAccessTokenBlockingWithOutcome()) {
                    is RefreshOutcome.Success -> {
                        return@synchronized response.request.newBuilder()
                            .header("Authorization", "Bearer ${outcome.accessToken}")
                            .build()
                    }
                    is RefreshOutcome.InvalidSession -> {
                        Log.w(TAG, "401 and refresh token rejected, clearing session")
                        invalidateSession()
                        return@synchronized null
                    }
                    is RefreshOutcome.TransientError -> {
                        Log.w(TAG, "401 and refresh hit transient failure; keeping stored tokens")
                        return@synchronized null
                    }
                }
            }
        }

        return OkHttpClient.Builder()
            .addInterceptor(loggingInterceptor)
            .addInterceptor(headerInterceptor)
            .addInterceptor(profileSetupGateInterceptor)
            .authenticator(tokenAuthenticator)
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(60, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    private fun isPublicAuthPath(path: String): Boolean =
        path.endsWith("/api/auth/token") ||
            path.endsWith("/api/auth/password/login") ||
            path.endsWith("/api/auth/password/reset") ||
            path.endsWith("/api/auth/email/send") ||
            path.endsWith("/api/auth/email/verify") ||
            path.endsWith("/api/auth/google/native") ||
            path.endsWith("/api/auth/google/exchange")

    private fun responseCount(response: Response): Int {
        var result = 1
        var prior = response.priorResponse
        while (prior != null) {
            result++
            prior = prior.priorResponse
        }
        return result
    }

    // ==================== API services ====================

    fun authApi(): AuthApiService = retrofit.create(AuthApiService::class.java)
    fun userApi(): UserApiService = retrofit.create(UserApiService::class.java)
    fun matchApi(): MatchApiService = retrofit.create(MatchApiService::class.java)
    fun chatApi(): ChatApiService = retrofit.create(ChatApiService::class.java)
    fun momentsApi(): MomentsApiService = retrofit.create(MomentsApiService::class.java)
    fun eventsApi(): EventsApiService = retrofit.create(EventsApiService::class.java)
    fun giftsApi(): GiftsApiService = retrofit.create(GiftsApiService::class.java)
    fun aiApi(): AiApiService = retrofit.create(AiApiService::class.java)
    fun communityApi(): CommunityApiService = retrofit.create(CommunityApiService::class.java)
    fun mentorshipApi(): MentorshipApiService = retrofit.create(MentorshipApiService::class.java)
    fun gamificationApi(): GamificationApiService = retrofit.create(GamificationApiService::class.java)
    fun notificationsApi(): NotificationsApiService = retrofit.create(NotificationsApiService::class.java)
    fun settingsApi(): SettingsApiService = retrofit.create(SettingsApiService::class.java)
    fun billingApi(): BillingApiService = retrofit.create(BillingApiService::class.java)
    fun activityApi(): ActivityApiService = retrofit.create(ActivityApiService::class.java)
    fun coupleSpaceApi(): CoupleSpaceApiService = retrofit.create(CoupleSpaceApiService::class.java)
    fun timeCapsulesApi(): TimeCapsulesApiService = retrofit.create(TimeCapsulesApiService::class.java)
    fun groupChatsApi(): GroupChatsApiService = retrofit.create(GroupChatsApiService::class.java)
    fun debriefApi(): DebriefApiService = retrofit.create(DebriefApiService::class.java)
    fun meetupConciergeApi(): MeetupConciergeApiService = retrofit.create(MeetupConciergeApiService::class.java)
    fun relationshipApi(): RelationshipApiService = retrofit.create(RelationshipApiService::class.java)
    fun matchQuestionsApi(): MatchQuestionsApiService = retrofit.create(MatchQuestionsApiService::class.java)
    fun marketplaceApi(): MarketplaceApiService = retrofit.create(MarketplaceApiService::class.java)
    fun safetyApi(): SafetyApiService = retrofit.create(SafetyApiService::class.java)
    fun wellnessApi(): WellnessApiService = retrofit.create(WellnessApiService::class.java)
    fun adminApi(): AdminApiService = retrofit.create(AdminApiService::class.java)
    fun aiCoachApi(): AiCoachApiService = retrofit.create(AiCoachApiService::class.java)
    fun virtualEventsApi(): VirtualEventsApiService = retrofit.create(VirtualEventsApiService::class.java)
    fun socialProofApi(): SocialProofApiService = retrofit.create(SocialProofApiService::class.java)
    fun travelApi(): TravelApiService = retrofit.create(TravelApiService::class.java)
    fun mobileApi(): MobileApiService = retrofit.create(MobileApiService::class.java)
    fun voiceVideoApi(): VoiceVideoApiService = retrofit.create(VoiceVideoApiService::class.java)

    sealed class RefreshOutcome {
        data class Success(val accessToken: String) : RefreshOutcome()
        object InvalidSession : RefreshOutcome()
        object TransientError : RefreshOutcome()
    }

    private fun refreshAccessTokenBlockingWithOutcome(): RefreshOutcome {
        val storage = SecureStorage.getInstanceOrNull() ?: return RefreshOutcome.InvalidSession
        val refreshToken = storage.getRefreshToken() ?: return RefreshOutcome.InvalidSession
        return try {
            val service = refreshRetrofit.create(AuthApiService::class.java)
            val response = kotlinx.coroutines.runBlocking {
                service.refreshToken(RefreshTokenRequest(refreshToken))
            }
            val body = response.body()
            val access = body?.accessToken
            when {
                response.isSuccessful && !access.isNullOrBlank() -> {
                    storage.setTokens(access, body.refreshToken ?: refreshToken)
                    RefreshOutcome.Success(access)
                }
                response.code() == 401 || response.code() == 403 -> RefreshOutcome.InvalidSession
                else -> RefreshOutcome.TransientError
            }
        } catch (e: Exception) {
            Log.e(TAG, "Blocking token refresh transient error: ${e.message}")
            RefreshOutcome.TransientError
        }
    }

    suspend fun refreshAccessTokenWithOutcome(): RefreshOutcome {
        val storage = SecureStorage.getInstanceOrNull() ?: return RefreshOutcome.InvalidSession
        val refreshToken = storage.getRefreshToken() ?: return RefreshOutcome.InvalidSession
        return kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            synchronized(refreshLock) {
                refreshAccessTokenBlockingWithOutcome()
            }
        }
    }

    fun invalidateSession() {
        synchronized(refreshLock) {
            isProfileSetupComplete = false
            SecureStorage.getInstanceOrNull()?.clearTokens()
            _authExpired.tryEmit(Unit)
            context.sendBroadcast(Intent("meetzo:auth-expired"))
        }
    }

    suspend fun refreshAccessToken(): String? {
        return when (val outcome = refreshAccessTokenWithOutcome()) {
            is RefreshOutcome.Success -> outcome.accessToken
            is RefreshOutcome.InvalidSession -> {
                SecureStorage.getInstanceOrNull()?.clearTokens()
                null
            }
            is RefreshOutcome.TransientError -> null
        }
    }

    suspend fun getValidAccessToken(): String {
        val storage = SecureStorage.getInstanceOrNull() ?: return ""
        val current = storage.getAccessToken()
        if (current != null && isAccessTokenFresh(current)) return current
        val refreshed = refreshAccessToken()
        if (!refreshed.isNullOrBlank()) return refreshed
        return current ?: ""
    }

    private fun isAccessTokenFresh(token: String): Boolean {
        val expiry = try {
            val payload = token.split(".").getOrNull(1)
            if (payload.isNullOrEmpty()) return false
            val decoded = Base64.decode(payload, Base64.URL_SAFE or Base64.NO_PADDING)
            val jsonObj = JSONObject(String(decoded))
            jsonObj.optLong("exp", 0L) * 1000L
        } catch (_: Exception) {
            return false
        }
        return expiry - System.currentTimeMillis() > 30_000L
    }
}
