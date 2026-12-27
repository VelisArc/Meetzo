package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.map
import androidx.lifecycle.liveData
import androidx.room.withTransaction
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.model.ChatMessage
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.AccountAnalyticsDto
import online.meetzo.app.networking.apis.AccountAnalyticsResponse
import online.meetzo.app.networking.apis.AccountOverviewDto
import online.meetzo.app.networking.apis.CrossDevicePreferencesRequest
import online.meetzo.app.networking.apis.CrossDevicePreferencesResponse
import online.meetzo.app.networking.apis.CrossDeviceSyncDto
import online.meetzo.app.networking.apis.CrossDeviceSyncResponse
import online.meetzo.app.networking.apis.DeviceMetricsDto
import online.meetzo.app.networking.apis.DeviceSecurityProfile
import online.meetzo.app.networking.apis.DeviceSecurityProfileResponse
import online.meetzo.app.networking.apis.DeviceSecurityUpdateResponse
import online.meetzo.app.networking.apis.DevicesListResponse
import online.meetzo.app.networking.apis.EngagementMetricsDto
import online.meetzo.app.networking.apis.EngagementScoreDto
import online.meetzo.app.networking.apis.FeatureUsageDto
import online.meetzo.app.networking.apis.LocationDto
import online.meetzo.app.networking.apis.LocationIntelligenceDto
import online.meetzo.app.networking.apis.LocationIntelligenceResponse
import online.meetzo.app.networking.apis.LocationIntelligenceUpdateRequest
import online.meetzo.app.networking.apis.MatchData
import online.meetzo.app.networking.apis.MobileActivityDto
import online.meetzo.app.networking.apis.MobileActivityResponse
import online.meetzo.app.networking.apis.MobileAnalyticsDto
import online.meetzo.app.networking.apis.MobileAnalyticsResponse
import online.meetzo.app.networking.apis.MobileApiService
import online.meetzo.app.networking.apis.NotificationDto
import online.meetzo.app.networking.apis.ProfileExportResponse
import online.meetzo.app.networking.apis.ProfilePromptAnswerDto
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.PushChannelPreferences
import online.meetzo.app.networking.apis.PushNotificationListResponse
import online.meetzo.app.networking.apis.PushPreferencesResponse
import online.meetzo.app.networking.apis.PushPreferencesUpdateRequest
import online.meetzo.app.networking.apis.RegisteredDeviceDto
import online.meetzo.app.networking.apis.ScheduledNotificationDto
import online.meetzo.app.networking.apis.ScheduledNotificationRequest
import online.meetzo.app.networking.apis.ScheduledNotificationResponse
import online.meetzo.app.networking.apis.SecurityReviewDto
import online.meetzo.app.networking.apis.UpdateDeviceSecurityRequest
import online.meetzo.app.networking.apis.UpdateProfileRequest
import online.meetzo.app.offline.CacheManager
import online.meetzo.app.offline.ConflictResolver
import online.meetzo.app.offline.ConflictStrategy
import online.meetzo.app.offline.EntityType
import online.meetzo.app.offline.NetworkMonitor
import online.meetzo.app.offline.NetworkState
import online.meetzo.app.offline.OfflineMatch
import online.meetzo.app.offline.OfflineMessage
import online.meetzo.app.offline.OfflineNotification
import online.meetzo.app.offline.OfflinePreference
import online.meetzo.app.offline.OfflineSetting
import online.meetzo.app.offline.OfflineSwipe
import online.meetzo.app.offline.OfflineUserProfile
import online.meetzo.app.offline.OperationType
import online.meetzo.app.offline.PendingOperation
import online.meetzo.app.offline.SyncPriority
import online.meetzo.app.offline.SyncResult
import online.meetzo.app.offline.getOfflineDatabase
import online.meetzo.app.offline.getSyncEngine
import online.meetzo.app.offline.isSupportedPrivacySetting
import online.meetzo.app.utils.SecureStorage
import javax.inject.Inject
import javax.inject.Singleton

private val mobileJson = Json {
    ignoreUnknownKeys = true
    isLenient = true
    encodeDefaults = true
}

/**
 * Unified offline-first coordinator backed by Room (`OfflineDatabase`), `SyncEngine`,
 * and `CacheManager`, delegating network/auth operations to the canonical API services
 * and specialized repositories.
 */
@Singleton
class MobileRepository @Inject constructor(private val chatRepository: ChatRepository) {

    private val application = MeetzoApplication.getInstance()
    private val apiClient = ApiClient.getInstance(application)
    private val offlineDatabase = application.getOfflineDatabase()
    private val networkMonitor = NetworkMonitor(application)
    private val syncEngine = application.getSyncEngine()
    private val cacheManager = CacheManager(offlineDatabase, application.getApplicationScope())
    @Suppress("unused")
    private val conflictResolver = ConflictResolver()
    private val scope = application.getApplicationScope()

    private val authRepository by lazy { AuthRepository() }

    val authState = authRepository.authState
    val userData = authRepository.userData
    val publicConfig = authRepository.publicConfig

    val networkState: StateFlow<NetworkState> = networkMonitor.networkState
    val syncStatus: SharedFlow<SyncResult> = syncEngine.syncStatus

    // ========================================================================
    // AUTHENTICATION DELEGATION
    // ========================================================================

    suspend fun loadPublicConfig() = authRepository.loadPublicConfig()
    suspend fun loadCurrentUser() = authRepository.loadCurrentUser()
    suspend fun sendEmailSignIn(email: String, signup: Boolean = false) = authRepository.sendEmailSignIn(email, signup)
    suspend fun requestPasswordReset(email: String) = authRepository.requestPasswordReset(email)
    suspend fun verifyEmailOtp(email: String, code: String, password: String? = null, fullName: String? = null) =
        authRepository.verifyEmailOtp(email, code, password, fullName)
    suspend fun signInWithPassword(email: String, password: String) = authRepository.signInWithPassword(email, password)
    suspend fun resetPassword(email: String, code: String, password: String) = authRepository.resetPassword(email, code, password)
    suspend fun changePassword(currentPassword: String?, newPassword: String) =
        authRepository.changePassword(currentPassword, newPassword)
    suspend fun signInWithGoogle(idToken: String) = authRepository.signInWithGoogle(idToken)
    suspend fun exchangeGoogleHandoff(code: String, codeVerifier: String) =
        authRepository.exchangeGoogleHandoff(code, codeVerifier)
    suspend fun signOut() = authRepository.signOut()
    suspend fun sendDeleteOtp() = authRepository.sendDeleteOtp()
    suspend fun verifyDeleteOtp(code: String) = authRepository.verifyDeleteOtp(code)
    suspend fun getBillingProviders() = authRepository.getBillingProviders()
    suspend fun refreshAccessToken() = authRepository.refreshAccessToken()
    fun clearSession() = authRepository.clearSession()

    // ========================================================================
    // USER PROFILE OPERATIONS (Offline-First)
    // ========================================================================

    suspend fun getMyProfile(forceRefresh: Boolean = false): Result<ProfileUserData?> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val localProfile = offlineDatabase.userProfileDao().getByUid(uid)
        if (localProfile != null && (localProfile.isDirty || !forceRefresh)) {
            if (syncEngine.needsSync(EntityType.USER_PROFILE)) {
                syncEngine.triggerEntitySync(EntityType.USER_PROFILE)
            }
            return Result.success(localProfile.toProfileUserData())
        }

        return try {
            val response = apiClient.userApi().getProfile(uid)
            if (response.isSuccessful && response.body() != null) {
                val profile = response.body()!!
                if (profile.uid != uid || SecureStorage.getInstance().getUserId() != uid) {
                    return Result.failure(IllegalStateException("Account changed during profile refresh"))
                }
                saveProfileLocally(profile)
                Result.success(profile)
            } else {
                localProfile?.toProfileUserData()?.let { Result.success(it) }
                    ?: Result.failure(Exception("Failed to load profile"))
            }
        } catch (e: Exception) {
            localProfile?.toProfileUserData()?.let { Result.success(it) }
                ?: Result.failure(e)
        }
    }

    suspend fun updateMyProfile(request: UpdateProfileRequest): Result<ProfileUserData> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))
        return try {
            val updated = offlineDatabase.withTransaction {
                val local = offlineDatabase.userProfileDao().getByUid(uid)
                val profile = (local ?: emptyOfflineUserProfile(uid)).applyUpdates(request)
                offlineDatabase.userProfileDao().insert(profile)
                check(SecureStorage.getInstance().getUserId() == uid) { "Account changed" }
                syncEngine.queueOperation(PendingOperation(
                    entityType = EntityType.USER_PROFILE,
                    operation = OperationType.UPDATE,
                    payload = mobileJson.encodeToString(request),
                    priority = SyncPriority.HIGH,
                    conflictStrategy = ConflictStrategy.LAST_WRITE_WINS
                ))
                profile
            }
            Result.success(updated.toProfileUserData())
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    private suspend fun saveProfileLocally(profile: ProfileUserData) {
        offlineDatabase.userProfileDao().insertIfClean(profile.toOfflineEntity())
    }

    // ========================================================================
    // MATCH OPERATIONS (Offline-First)
    // ========================================================================

    suspend fun getMatches(forceRefresh: Boolean = false): Result<List<MatchData>> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val localMatches = offlineDatabase.matchesDao().getByUser(uid)
        if (localMatches.isNotEmpty() && !forceRefresh) {
            if (syncEngine.needsSync(EntityType.MATCHES)) {
                syncEngine.triggerEntitySync(EntityType.MATCHES)
            }
            return Result.success(localMatches.map { it.toMatchData() })
        }

        return try {
            val response = apiClient.matchApi().getMatches()
            if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
            if (response.isSuccessful && response.body() != null) {
                val matches = response.body()!!
                saveMatchesLocally(uid, matches)
                Result.success(matches)
            } else {
                Result.success(localMatches.map { it.toMatchData() })
            }
        } catch (e: Exception) {
            Result.success(localMatches.map { it.toMatchData() })
        }
    }

    fun getMatchesLiveData(): LiveData<List<MatchData>> {
        val uid = SecureStorage.getInstance().getUserId() ?: return MutableLiveData(emptyList())
        return offlineDatabase.matchesDao().getByUserLive(uid).map { matches ->
            matches.map { it.toMatchData() }
        }
    }

    suspend fun getMatch(matchId: String, forceRefresh: Boolean = false): Result<MatchData?> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(IllegalStateException("Not authenticated"))
        val localMatch = offlineDatabase.matchesDao().getById(matchId)?.takeIf { it.userUid == uid }
        if (localMatch != null && !forceRefresh) {
            return Result.success(localMatch.toMatchData())
        }

        return try {
            val response = apiClient.matchApi().getMatches()
            if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
            if (response.isSuccessful && response.body() != null) {
                val matches = response.body()!!
                saveMatchesLocally(uid, matches)
                Result.success(matches.firstOrNull { it.id == matchId } ?: localMatch?.toMatchData())
            } else {
                Result.success(localMatch?.toMatchData())
            }
        } catch (e: Exception) {
            localMatch?.toMatchData()?.let { Result.success(it) } ?: Result.failure(e)
        }
    }

    private suspend fun saveMatchesLocally(uid: String, matches: List<MatchData>) {
        matches.forEach { match ->
            offlineDatabase.matchesDao().insert(match.toOfflineEntity(uid))
        }
    }

    // ========================================================================
    // CHAT/MESSAGING OPERATIONS (Offline-First)
    // ========================================================================

    suspend fun getMessages(matchId: String, limit: Int = 50, offset: Int = 0): Result<List<ChatMessageData>> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(IllegalStateException("Not authenticated"))
        val match = offlineDatabase.matchesDao().getById(matchId)?.takeIf { it.userUid == uid }
            ?: return Result.failure(IllegalStateException("Match unavailable for this account"))
        if (limit < 1 || offset < 0) return Result.failure(IllegalArgumentException("Invalid pagination"))
        val messages = chatRepository.loadHistory(match.id, (limit.toLong() + offset).coerceAtMost(1000).toInt(), uid)
        if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
        return Result.success(messages.drop(offset).take(limit).map { it.toMobileMessageData() })
    }

    fun getMessagesLiveData(matchId: String): LiveData<List<ChatMessageData>> {
        return liveData {
            val uid = SecureStorage.getInstance().getUserId() ?: return@liveData
            val match = offlineDatabase.matchesDao().getById(matchId)?.takeIf { it.userUid == uid } ?: return@liveData
            emitSource(chatRepository.getMessagesLiveData(matchId).map { messages ->
                messages.filter { it.senderUid == uid || it.senderUid == match.otherUid }.map { it.toMobileMessageData() }
            })
        }
    }

    suspend fun sendMessage(
        matchId: String,
        content: String,
        type: String = "text",
        mediaUrl: String? = null,
        replyTo: String? = null
    ): Result<ChatMessageData> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val match = offlineDatabase.matchesDao().getById(matchId)?.takeIf { it.userUid == uid }
            ?: return Result.failure(IllegalStateException("Match unavailable for this account"))
        val wireContent = when (type) {
            "text" -> content
            "image" -> if (mediaUrl.isNullOrBlank()) return Result.failure(IllegalArgumentException("Image URL required")) else
                buildJsonObject { put("type", "image"); put("url", mediaUrl); if (content.isNotBlank()) put("caption", content) }.toString()
            "audio", "voice" -> if (mediaUrl.isNullOrBlank()) return Result.failure(IllegalArgumentException("Audio URL required")) else
                buildJsonObject { put("type", "audio"); put("url", mediaUrl); put("duration", 0) }.toString()
            else -> return Result.failure(IllegalArgumentException("Unsupported message type"))
        }
        return chatRepository.sendTextMessage(matchId, match.otherUid, uid, wireContent, replyTo).map { id ->
            ChatMessageData(id, matchId, uid, content, java.time.Instant.now().toString(), status = "sent", replyTo = replyTo, type = type, mediaUrl = mediaUrl)
        }
    }

    suspend fun markMessagesRead(matchId: String): Result<Unit> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(IllegalStateException("Not authenticated"))
        val match = offlineDatabase.matchesDao().getById(matchId)?.takeIf { it.userUid == uid }
            ?: return Result.failure(IllegalStateException("Match unavailable for this account"))
        val messages = chatRepository.loadHistory(matchId, 100, uid)
        if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
        val unreadIds = messages.filter { it.senderUid != uid && !it.read }.map { it.id }
        return chatRepository.markMatchRead(matchId, match.otherUid, unreadIds)
    }

    // ========================================================================
    // DISCOVERY/SWIPE OPERATIONS
    // ========================================================================

    suspend fun discoverProfiles(filters: DiscoverFilters, limit: Int = 20): Result<List<ProfileUserData>> {
        return try {
            val response = apiClient.userApi().getDiscover(
                limit = limit,
                country = filters.country,
                countries = filters.countries.takeIf { it.isNotEmpty() }?.joinToString(","),
                verifiedOnly = filters.verifiedOnly.takeIf { it },
                activeRecently = filters.activeRecently.takeIf { it },
                heightMin = filters.heightMin,
                heightMax = filters.heightMax,
                interests = filters.interests.takeIf { it.isNotEmpty() }?.joinToString(","),
                education = filters.education,
                preferences = filters.preferences.takeIf { it.isNotEmpty() }?.joinToString(","),
                maxDistanceKm = filters.maxDistanceKm
            )
            if (response.isSuccessful && response.body() != null) {
                Result.success(response.body()!!)
            } else {
                Result.failure(Exception("Discovery failed"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    suspend fun recordSwipe(targetUid: String, action: String): Result<SwipeResult> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val swipe = OfflineSwipe(
            id = "swipe_${System.currentTimeMillis()}_${kotlin.random.Random.nextInt(10000)}",
            swiperUid = uid,
            targetUid = targetUid,
            action = action,
            createdAt = java.time.Instant.now().toString(),
            isDirty = true
        )
        offlineDatabase.swipesDao().insertAll(listOf(swipe))

        val pendingOp = PendingOperation(
            entityType = EntityType.SWIPES,
            operation = OperationType.CREATE,
            payload = mobileJson.encodeToString(mapOf("targetUid" to targetUid, "action" to action)),
            priority = SyncPriority.NORMAL,
            conflictStrategy = ConflictStrategy.SERVER_WINS
        )
        syncEngine.queueOperation(pendingOp)

        return Result.success(SwipeResult(matched = false, match = null, limited = false))
    }

    // ========================================================================
    // NOTIFICATIONS
    // ========================================================================

    suspend fun getNotifications(limit: Int = 50, offset: Int = 0): Result<List<NotificationData>> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val local = offlineDatabase.notificationsDao().getByUser(uid, limit, offset)
        if (local.isNotEmpty()) {
            if (syncEngine.needsSync(EntityType.NOTIFICATIONS)) {
                syncEngine.triggerEntitySync(EntityType.NOTIFICATIONS)
            }
            return Result.success(local.map { it.toNotificationData() })
        }

        return try {
            val response = apiClient.notificationsApi().getNotifications(limit = limit)
            if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
            if (response.isSuccessful && response.body() != null) {
                val items = response.body()!!.resolvedItems.map { it.toNotificationData() }
                saveNotificationsLocally(uid, items)
                Result.success(items)
            } else {
                Result.success(local.map { it.toNotificationData() })
            }
        } catch (e: Exception) {
            Result.success(local.map { it.toNotificationData() })
        }
    }

    fun getNotificationsLiveData(): LiveData<List<NotificationData>> {
        val uid = SecureStorage.getInstance().getUserId() ?: return MutableLiveData(emptyList())
        return offlineDatabase.notificationsDao().getByUserLive(uid).map { notifications ->
            notifications.map { it.toNotificationData() }
        }
    }

    suspend fun markNotificationRead(notificationId: String): Result<Unit> {
        offlineDatabase.notificationsDao().markAsRead(notificationId)
        return Result.success(Unit)
    }

    private suspend fun saveNotificationsLocally(uid: String, notifications: List<NotificationData>) {
        offlineDatabase.notificationsDao().insertAll(notifications.map { it.toOfflineEntity(uid) })
    }

    // ========================================================================
    // SETTINGS & PREFERENCES (Offline-First)
    // ========================================================================

    suspend fun getSettings(): Result<SettingsData> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))

        val localSettings = offlineDatabase.settingsDao().getByUser(uid)
        val localPrefs = offlineDatabase.preferencesDao().getByUser(uid)

        if (localSettings.isNotEmpty() || localPrefs.isNotEmpty()) {
            if (syncEngine.needsSync(EntityType.SETTINGS) || syncEngine.needsSync(EntityType.PREFERENCES)) {
                syncEngine.triggerEntitySync(EntityType.SETTINGS)
                syncEngine.triggerEntitySync(EntityType.PREFERENCES)
            }
            return Result.success(SettingsData.fromLocal(localSettings, localPrefs))
        }

        return try {
            val response = apiClient.settingsApi().getPrivacyControlCenter()
            if (SecureStorage.getInstance().getUserId() != uid) return Result.failure(IllegalStateException("Account changed"))
            if (response.isSuccessful && response.body() != null) {
                val center = response.body()!!
                val prefs = center.preferences
                val settings = SettingsData(
                    settings = mapOf(
                        "discoverable" to JsonPrimitive(prefs?.isDiscoverable ?: true),
                        "locationVisibility" to JsonPrimitive(prefs?.locationVisibility ?: "city"),
                        "chatRetentionDays" to JsonPrimitive(prefs?.chatRetentionDays ?: 365)
                    )
                )
                saveSettingsLocally(uid, settings)
                Result.success(settings)
            } else {
                Result.success(SettingsData.fromLocal(localSettings, localPrefs))
            }
        } catch (e: Exception) {
            Result.success(SettingsData.fromLocal(localSettings, localPrefs))
        }
    }

    suspend fun updateSetting(key: String, value: JsonElement): Result<Unit> {
        val uid = SecureStorage.getInstance().getUserId() ?: return Result.failure(Exception("Not authenticated"))
        if (!isSupportedPrivacySetting(key, value)) return Result.failure(IllegalArgumentException("Unsupported setting or value"))
        val canonicalKey = if (key == "isDiscoverable") "discoverable" else key

        val jsonValue = mobileJson.encodeToString(JsonElement.serializer(), value)
        val setting = OfflineSetting(
            uid = uid,
            key = canonicalKey,
            value = jsonValue,
            isDirty = true,
            localVersion = System.currentTimeMillis()
        )
        return try {
            offlineDatabase.withTransaction {
                offlineDatabase.settingsDao().insertAll(listOf(setting))
                check(SecureStorage.getInstance().getUserId() == uid) { "Account changed" }
                syncEngine.queueOperation(PendingOperation(
                    entityType = EntityType.SETTINGS,
                    operation = OperationType.UPDATE,
                    payload = mobileJson.encodeToString(mapOf(canonicalKey to value)),
                    priority = SyncPriority.LOW,
                    conflictStrategy = ConflictStrategy.LOCAL_WINS
                ))
            }
            Result.success(Unit)
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            Result.failure(error)
        }
    }

    private suspend fun saveSettingsLocally(uid: String, settings: SettingsData) {
        val settingEntities = settings.settings.map { (key, value) ->
            OfflineSetting(
                uid = uid,
                key = key,
                value = mobileJson.encodeToString(JsonElement.serializer(), value),
                isDirty = false
            )
        }
        if (settingEntities.isNotEmpty()) {
            offlineDatabase.settingsDao().insertIfClean(settingEntities)
        }
        val prefEntities = settings.preferences.map { (key, value) ->
            OfflinePreference(
                uid = uid,
                key = key,
                value = mobileJson.encodeToString(JsonElement.serializer(), value),
                isDirty = false
            )
        }
        if (prefEntities.isNotEmpty()) {
            offlineDatabase.preferencesDao().insertAll(prefEntities)
        }
    }

    // ========================================================================
    // SYNC CONTROL
    // ========================================================================

    fun syncAllNow(priority: SyncPriority = SyncPriority.NORMAL) {
        syncEngine.triggerSync(priority)
    }

    fun syncEntities(entityTypes: List<EntityType>, priority: SyncPriority = SyncPriority.NORMAL) {
        entityTypes.forEach { syncEngine.triggerEntitySync(it, priority) }
    }

    fun needsSync(entityType: EntityType): Boolean = syncEngine.needsSync(entityType)

    fun getLastSyncTime(entityType: EntityType): Long? = syncEngine.getLastSyncTime(entityType)

    fun isOnline(): Boolean = networkMonitor.isOnline()

    fun isOnMeteredConnection(): Boolean = networkMonitor.isOnMeteredConnection()

    // ========================================================================
    // CACHE MANAGEMENT
    // ========================================================================

    suspend fun cacheGet(key: String): Any? = cacheManager.get(key)

    suspend fun cachePut(
        key: String,
        value: Any,
        entityType: EntityType? = null,
        entityId: String? = null,
        ttlMs: Long = 24 * 60 * 60 * 1000
    ) {
        cacheManager.put(key, value, entityType, entityId, ttlMs)
    }

    suspend fun cacheRemove(key: String) = cacheManager.remove(key)

    suspend fun clearEntityCache(entityType: EntityType) = cacheManager.clearByEntityType(entityType)

    // ========================================================================
    // SHUTDOWN
    // ========================================================================

    fun shutdown() {
        syncEngine.shutdown()
        scope.cancel()
    }

    // ========================================================================
    // MOBILE ECOSYSTEM API DELEGATION
    // ========================================================================

    // --- Device Security ---
    suspend fun analyzeDeviceSecurity(deviceId: String): DeviceSecurityProfile? =
        runCatching { apiClient.mobileApi().analyzeDeviceSecurity(deviceId) }
            .map { it.body()?.profile }
            .getOrNull()

    suspend fun updateDeviceSecurityProfile(
        deviceId: String,
        request: UpdateDeviceSecurityRequest
    ): DeviceSecurityUpdateResponse? =
        runCatching { apiClient.mobileApi().updateDeviceSecurityProfile(deviceId, request) }
            .map { it.body() }
            .getOrNull()

    // --- Location Intelligence ---
    suspend fun getLocationIntelligence(): LocationIntelligenceResponse? =
        runCatching { apiClient.mobileApi().getLocationIntelligence() }
            .map { it.body() }
            .getOrNull()

    suspend fun updateLocationIntelligence(
        request: LocationIntelligenceUpdateRequest
    ): LocationIntelligenceResponse? =
        runCatching { apiClient.mobileApi().updateLocationIntelligence(request) }
            .map { it.body() }
            .getOrNull()

    // --- Mobile Analytics ---
    suspend fun getMobileAnalytics(): MobileAnalyticsResponse? =
        runCatching { apiClient.mobileApi().getMobileAnalytics() }
            .map { it.body() }
            .getOrNull()

    // --- Account Analytics ---
    suspend fun getAccountAnalytics(): AccountAnalyticsResponse? =
        runCatching { apiClient.mobileApi().getAccountAnalytics() }
            .map { it.body() }
            .getOrNull()

    // --- Push Notification Scheduling ---
    suspend fun schedulePushNotification(
        notification: ScheduledNotificationRequest
    ): ScheduledNotificationResponse? =
        runCatching { apiClient.mobileApi().schedulePushNotification(notification) }
            .map { it.body() }
            .getOrNull()

    suspend fun getScheduledNotifications(): PushNotificationListResponse? =
        runCatching { apiClient.mobileApi().getScheduledNotifications() }
            .map { it.body() }
            .getOrNull()

    suspend fun cancelScheduledNotification(notificationId: String): Boolean =
        runCatching { apiClient.mobileApi().cancelScheduledNotification(notificationId) }
            .map { it.body()?.ok == true }
            .getOrDefault(false)

    // --- Cross-Device Sync ---
    suspend fun getCrossDeviceSync(): CrossDeviceSyncResponse? =
        runCatching { apiClient.mobileApi().getCrossDeviceSync() }
            .map { it.body() }
            .getOrNull()

    suspend fun updateCrossDevicePreferences(
        preferences: CrossDevicePreferencesRequest
    ): CrossDevicePreferencesResponse? =
        runCatching { apiClient.mobileApi().updateCrossDevicePreferences(preferences) }
            .map { it.body() }
            .getOrNull()

    // --- Device Management ---
    suspend fun getRegisteredDevices(): DevicesListResponse? =
        runCatching { apiClient.mobileApi().getRegisteredDevices() }
            .map { it.body() }
            .getOrNull()

    suspend fun unregisterDevice(deviceId: String): Boolean =
        runCatching { apiClient.mobileApi().unregisterDevice(deviceId) }
            .map { it.isSuccessful }
            .getOrDefault(false)

    // --- Activity Log ---
    suspend fun getMobileActivityLog(limit: Int = 50, deviceId: String? = null): MobileActivityResponse? =
        runCatching { apiClient.mobileApi().getMobileActivityLog(limit, deviceId) }
            .map { it.body() }
            .getOrNull()

    // --- Profile Export ---
    suspend fun exportProfile(): ProfileExportResponse? =
        runCatching { apiClient.mobileApi().exportProfile() }
            .map { it.body() }
            .getOrNull()

    // --- Push Preferences ---
    suspend fun getPushPreferences(): PushPreferencesResponse? =
        runCatching { apiClient.mobileApi().getPushPreferences() }
            .map { it.body() }
            .getOrNull()

    suspend fun updatePushPreferences(
        prefs: PushPreferencesUpdateRequest
    ): PushPreferencesResponse? =
        runCatching { apiClient.mobileApi().updatePushPreferences(prefs) }
            .map { it.body() }
            .getOrNull()
}

// =============================================================================
// OFFLINE-SPECIFIC DATA MODELS
// =============================================================================

data class ChatMessageData(
    val id: String,
    val matchId: String,
    val senderUid: String,
    val content: String,
    val timestamp: String,
    val read: Boolean = false,
    val status: String = "sent",
    val edited: Boolean = false,
    val deletedBy: List<String> = emptyList(),
    val replyTo: String? = null,
    val reactions: Map<String, String> = emptyMap(),
    val type: String = "text",
    val mediaUrl: String? = null
)

data class SwipeResult(
    val matched: Boolean,
    val match: MatchData? = null,
    val limited: Boolean = false,
    val likesRemaining: Int? = null,
    val superLikesRemaining: Int? = null,
    val error: String? = null
)

data class DiscoverFilters(
    val verifiedOnly: Boolean = false,
    val activeRecently: Boolean = false,
    val heightMin: Int? = null,
    val heightMax: Int? = null,
    val interests: List<String> = emptyList(),
    val smoking: String? = null,
    val drinking: String? = null,
    val exercise: String? = null,
    val kids: String? = null,
    val education: String? = null,
    val preferences: List<String> = emptyList(),
    val maxDistanceKm: Int? = null,
    val country: String? = null,
    val countries: List<String> = emptyList()
)

data class NotificationData(
    val id: String,
    val category: String,
    val kind: String,
    val title: String,
    val body: String? = null,
    val url: String? = null,
    val actorUid: String? = null,
    val entityType: String? = null,
    val entityId: String? = null,
    val dedupeKey: String? = null,
    var read: Boolean = false,
    val createdAt: String
)

data class SettingsData(
    val settings: Map<String, JsonElement> = emptyMap(),
    val preferences: Map<String, JsonElement> = emptyMap()
) {
    companion object {
        fun fromLocal(settings: List<OfflineSetting>, prefs: List<OfflinePreference>): SettingsData {
            return SettingsData(
                settings = settings.associate {
                    it.key to runCatching { mobileJson.parseToJsonElement(it.value) }.getOrDefault(JsonPrimitive(it.value))
                },
                preferences = prefs.associate {
                    it.key to runCatching { mobileJson.parseToJsonElement(it.value) }.getOrDefault(JsonPrimitive(it.value))
                }
            )
        }
    }
}

private fun emptyOfflineUserProfile(uid: String) = OfflineUserProfile(
    uid = uid,
    fullName = null,
    age = null,
    gender = null,
    lookingFor = null,
    ageMin = null,
    ageMax = null,
    bio = null,
    location = null,
    city = null,
    country = null,
    latitude = null,
    longitude = null,
    height = null,
    occupation = null,
    education = null,
    verified = null,
    verifiedPhotoUrl = null,
    incognito = false,
    photos = null,
    interests = null,
    languages = null,
    favorites = null,
    notificationPrefs = null,
    smoking = null,
    drinking = null,
    exercise = null,
    diet = null,
    chronotype = null,
    kids = null,
    politics = null,
    religion = null,
    ethnicity = null,
    zodiac = null,
    planTier = null,
    premiumStatus = null,
    premiumExpiresAt = null,
    boostActive = false,
    boostExpiresAt = null,
    moderationStatus = null,
    likesRemaining = null,
    dailyLikesReset = null,
    superLikesRemaining = null,
    superLikesReset = null,
    complimentsRemaining = null,
    lastSeenAt = null,
    locale = null,
    icebreakerQuestion = null,
    icebreakerAnswer = null,
    promptAnswers = null,
    createdAt = null,
    updatedAt = null
)

private fun OfflineUserProfile.toProfileUserData(): ProfileUserData {
    return ProfileUserData(
        uid = uid,
        fullName = fullName.orEmpty(),
        age = age,
        gender = gender,
        lookingFor = lookingFor,
        ageMin = ageMin,
        ageMax = ageMax,
        bio = bio.orEmpty(),
        location = location.orEmpty(),
        city = city.orEmpty(),
        country = country,
        latitude = latitude,
        longitude = longitude,
        height = height,
        occupation = occupation.orEmpty(),
        education = education.orEmpty(),
        verified = verified ?: "unverified",
        verifiedPhotoUrl = verifiedPhotoUrl,
        incognito = incognito,
        photos = photos?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        interests = interests?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        languages = languages?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        favorites = favorites?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        notificationPrefs = notificationPrefs?.let {
            runCatching { mobileJson.decodeFromString<Map<String, JsonElement>>(it) }.getOrNull()
        },
        smoking = smoking,
        drinking = drinking,
        exercise = exercise,
        diet = diet,
        chronotype = chronotype,
        kids = kids,
        politics = politics,
        religion = religion,
        ethnicity = ethnicity,
        zodiac = zodiac,
        planTier = planTier ?: "free",
        premiumStatus = premiumStatus ?: "inactive",
        premiumExpiresAt = premiumExpiresAt,
        boostActive = boostActive,
        boostExpiresAt = boostExpiresAt,
        moderationStatus = moderationStatus ?: "clear",
        likesRemaining = likesRemaining ?: 0,
        dailyLikesReset = dailyLikesReset,
        superLikesRemaining = superLikesRemaining,
        superLikesReset = superLikesReset,
        complimentsRemaining = complimentsRemaining,
        lastSeenAt = lastSeenAt,
        locale = locale,
        icebreakerQuestion = icebreakerQuestion,
        icebreakerAnswer = icebreakerAnswer,
        promptAnswers = promptAnswers?.let {
            runCatching { mobileJson.decodeFromString<List<ProfilePromptAnswerDto>>(it) }.getOrNull()
        } ?: emptyList(),
        createdAt = createdAt.orEmpty(),
        updatedAt = updatedAt.orEmpty()
    )
}

private fun OfflineUserProfile.applyUpdates(request: UpdateProfileRequest): OfflineUserProfile {
    return copy(
        fullName = request.fullName ?: fullName,
        age = request.age ?: age,
        gender = request.gender ?: gender,
        lookingFor = request.lookingFor ?: lookingFor,
        ageMin = request.ageMin ?: ageMin,
        ageMax = request.ageMax ?: ageMax,
        bio = request.bio ?: bio,
        location = request.location ?: location,
        city = request.city ?: city,
        country = request.country ?: country,
        latitude = request.latitude ?: latitude,
        longitude = request.longitude ?: longitude,
        height = request.height ?: height,
        occupation = request.occupation ?: occupation,
        education = request.education ?: education,
        photos = request.photos?.let { mobileJson.encodeToString(it) } ?: photos,
        interests = request.interests?.let { mobileJson.encodeToString(it) } ?: interests,
        languages = request.languages?.let { mobileJson.encodeToString(it) } ?: languages,
        favorites = request.favorites?.let { mobileJson.encodeToString(it) } ?: favorites,
        notificationPrefs = request.notificationPrefs?.let { mobileJson.encodeToString(it) } ?: notificationPrefs,
        smoking = request.smoking ?: smoking,
        drinking = request.drinking ?: drinking,
        exercise = request.exercise ?: exercise,
        diet = request.diet ?: diet,
        chronotype = request.chronotype ?: chronotype,
        kids = request.kids ?: kids,
        politics = request.politics ?: politics,
        religion = request.religion ?: religion,
        ethnicity = request.ethnicity ?: ethnicity,
        zodiac = request.zodiac ?: zodiac,
        incognito = request.incognito ?: incognito,
        isDirty = true,
        localVersion = System.currentTimeMillis(),
        updatedAt = java.time.Instant.now().toString()
    )
}

internal fun ProfileUserData.toOfflineEntity(): OfflineUserProfile {
    return OfflineUserProfile(
        uid = uid,
        fullName = fullName,
        age = age,
        gender = gender,
        lookingFor = lookingFor,
        ageMin = ageMin,
        ageMax = ageMax,
        bio = bio,
        location = location,
        city = city,
        country = country,
        latitude = latitude,
        longitude = longitude,
        height = height,
        occupation = occupation,
        education = education,
        verified = verified,
        verifiedPhotoUrl = verifiedPhotoUrl,
        incognito = incognito,
        photos = mobileJson.encodeToString(photos),
        interests = mobileJson.encodeToString(interests),
        languages = mobileJson.encodeToString(languages),
        favorites = mobileJson.encodeToString(favorites),
        notificationPrefs = notificationPrefs?.let { mobileJson.encodeToString(it) },
        smoking = smoking,
        drinking = drinking,
        exercise = exercise,
        diet = diet,
        chronotype = chronotype,
        kids = kids,
        politics = politics,
        religion = religion,
        ethnicity = ethnicity,
        zodiac = zodiac,
        planTier = planTier,
        premiumStatus = premiumStatus,
        premiumExpiresAt = premiumExpiresAt,
        boostActive = boostActive,
        boostExpiresAt = boostExpiresAt,
        moderationStatus = moderationStatus,
        likesRemaining = likesRemaining,
        dailyLikesReset = dailyLikesReset,
        superLikesRemaining = superLikesRemaining,
        superLikesReset = superLikesReset,
        complimentsRemaining = complimentsRemaining,
        lastSeenAt = lastSeenAt,
        locale = locale,
        icebreakerQuestion = icebreakerQuestion,
        icebreakerAnswer = icebreakerAnswer,
        promptAnswers = mobileJson.encodeToString(promptAnswers),
        createdAt = createdAt,
        updatedAt = updatedAt,
        syncedAt = System.currentTimeMillis(),
        isDirty = false,
        localVersion = System.currentTimeMillis()
    )
}

private fun OfflineMatch.toMatchData(): MatchData {
    val usersList = runCatching { mobileJson.decodeFromString<List<String>>(users) }.getOrDefault(emptyList())
    return MatchData(
        id = id,
        users = usersList,
        createdAt = createdAt,
        lastMessageAt = lastMessageAt,
        lastMessage = lastMessage,
        unreadBy = unreadBy?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        hiddenBy = hiddenBy?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        viaSuperLike = viaSuperLike
    )
}

internal fun MatchData.toOfflineEntity(uid: String): OfflineMatch {
    return OfflineMatch(
        id = id,
        userUid = uid,
        otherUid = users.firstOrNull { it != uid } ?: "",
        users = mobileJson.encodeToString(users),
        createdAt = createdAt,
        lastMessageAt = lastMessageAt,
        lastMessage = lastMessage,
        unreadBy = mobileJson.encodeToString(unreadBy),
        unreadCount = 0,
        hiddenBy = mobileJson.encodeToString(hiddenBy),
        viaSuperLike = viaSuperLike,
        syncedAt = System.currentTimeMillis(),
        isDirty = false,
        localVersion = System.currentTimeMillis()
    )
}

private fun ChatMessage.toMobileMessageData(): ChatMessageData {
    val payload = runCatching { mobileJson.parseToJsonElement(content) as? kotlinx.serialization.json.JsonObject }.getOrNull()
    val mediaType = (payload?.get("type") as? JsonPrimitive)?.content?.takeIf { it == "image" || it == "audio" }
    val mediaUrl = if (mediaType != null) (payload?.get("url") as? JsonPrimitive)?.content else null
    return ChatMessageData(
        id = id, matchId = matchId, senderUid = senderUid,
        content = if (mediaType != null && mediaUrl != null) (payload?.get("caption") as? JsonPrimitive)?.content.orEmpty() else content,
        timestamp = timestamp, read = read, status = status?.name?.lowercase() ?: "sent", edited = edited,
        deletedBy = deletedBy.orEmpty(), replyTo = replyTo, reactions = reactions.orEmpty(),
        type = mediaType?.takeIf { mediaUrl != null } ?: "text", mediaUrl = mediaUrl,
    )
}

private fun OfflineMessage.toChatMessageData(): ChatMessageData {
    return ChatMessageData(
        id = id,
        matchId = matchId,
        senderUid = senderUid,
        content = content,
        timestamp = timestamp,
        read = read,
        status = status,
        edited = edited,
        deletedBy = deletedBy?.let { runCatching { mobileJson.decodeFromString<List<String>>(it) }.getOrNull() } ?: emptyList(),
        replyTo = replyTo,
        reactions = reactions?.let { runCatching { mobileJson.decodeFromString<Map<String, String>>(it) }.getOrNull() } ?: emptyMap(),
        type = type,
        mediaUrl = mediaUrl
    )
}

private fun OfflineNotification.toNotificationData(): NotificationData {
    return NotificationData(
        id = id,
        category = category,
        kind = kind,
        title = title,
        body = body,
        url = url,
        actorUid = actorUid,
        entityType = entityType,
        entityId = entityId,
        dedupeKey = dedupeKey,
        read = read,
        createdAt = createdAt
    )
}

internal fun NotificationDto.toNotificationData(): NotificationData {
    return NotificationData(
        id = id,
        category = category,
        kind = "notification",
        title = title,
        body = body,
        url = url,
        read = isRead,
        createdAt = createdAt
    )
}

internal fun NotificationData.toOfflineEntity(uid: String): OfflineNotification {
    return OfflineNotification(
        id = id,
        uid = uid,
        category = category,
        kind = kind,
        title = title,
        body = body,
        url = url,
        actorUid = actorUid,
        entityType = entityType,
        entityId = entityId,
        dedupeKey = dedupeKey,
        read = read,
        createdAt = createdAt,
        syncedAt = System.currentTimeMillis(),
        isDirty = false
    )
}
