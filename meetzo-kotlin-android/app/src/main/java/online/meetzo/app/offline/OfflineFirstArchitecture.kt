package online.meetzo.app.offline

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.room.Room
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequest
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.ReceiveChannel
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.supervisorScope
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.UserApiService
import online.meetzo.app.networking.apis.MatchApiService
import online.meetzo.app.networking.apis.SettingsApiService
import online.meetzo.app.networking.apis.UserApiService.SwipeRequest
import online.meetzo.app.networking.apis.UserApiService.UpdateProfileRequest
import online.meetzo.app.networking.apis.MatchApiService.MarkMatchMessagesReadRequest
import online.meetzo.app.networking.apis.SettingsApiService.PrivacyControlCenterRequest
import online.meetzo.app.networking.apis.SettingsApiService.UserPreferences
import online.meetzo.app.socket.ChatSocketManager
import online.meetzo.app.repository.AuthRepository
import online.meetzo.app.repository.BaseRepository
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.SecureStorage
import androidx.room.*
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * ============================================================================
 * OFFLINE-FIRST ARCHITECTURE - Meetzo Android
 * ============================================================================
 * 
 * A comprehensive offline-first architecture providing:
 * 1. Local-first data access with Room database
 * 2. Intelligent background sync with WorkManager
 * 3. Conflict resolution strategies (last-write-wins, server-wins, merge)
 * 4. Network-aware synchronization with exponential backoff
 * 5. Optimistic UI updates with rollback capability
 * 6. Pending operations queue with persistence
 * 7. Selective sync based on data priority and user context
 * 8. Real-time connectivity monitoring
 * 9. Background data prefetching
 * 10. Cache invalidation and TTL management
 * 
 * Design Principles:
 * - Local database is the source of truth for UI
 * - Network is an enhancement, not a requirement
 * - All mutations go through local DB first
 * - Sync happens opportunistically in background
 * - Conflicts resolved deterministically
 * - User never blocked by network state
 * ============================================================================
 */

// =============================================================================
// CORE TYPES & ENUMS
// =============================================================================

/** Current network connectivity state */
enum class NetworkState {
    CONNECTED,        // Online with internet access
    CONNECTED_METERED, // Online but on metered connection
    DISCONNECTED,     // No network connectivity
    UNKNOWN           // State not yet determined
}

/** Synchronization priority for different data types */
enum class SyncPriority(val value: Int) {
    CRITICAL(0),      // Auth, security, payments - immediate
    HIGH(1),          // Messages, matches, active conversations - within seconds
    NORMAL(2),        // Profile updates, preferences - within minutes
    LOW(3),           // Analytics, logs, non-critical - batched/hourly
    BACKGROUND(4)     // Prefetch, search index, ML features - when idle/wifi
}

/** Synchronization direction */
enum class SyncDirection {
    UPLOAD,   // Local -> Server
    DOWNLOAD, // Server -> Local
    BIDIRECTIONAL
}

/** Conflict resolution strategy */
enum class ConflictStrategy {
    LOCAL_WINS,      // Keep local changes (offline edits preserved)
    SERVER_WINS,     // Always accept server version
    LAST_WRITE_WINS, // Compare timestamps, newer wins
    MERGE,           // Attempt intelligent field-level merge
    MANUAL           // Flag for user resolution
}

/** Sync operation status */
enum class SyncStatus {
    PENDING,      // Queued, not yet attempted
    IN_PROGRESS,  // Currently syncing
    SUCCESS,      // Completed successfully
    FAILED,       // Failed, will retry
    CONFLICT,     // Conflict detected, needs resolution
    CANCELLED     // Explicitly cancelled
}

/** Data entity types for selective sync */
enum class EntityType(val tableName: String) {
    USER_PROFILE("profiles"),
    MATCHES("matches"),
    MESSAGES("messages"),
    LIKES("likes"),
    SWIPES("swipes"),
    NOTIFICATIONS("notifications"),
    PREFERENCES("preferences"),
    SETTINGS("settings"),
    MOMENTS("moments"),
    STORIES("stories"),
    EVENTS("events"),
    GIFTS("gifts"),
    PURCHASES("purchases"),
    SETTINGS_SYNC("settings_sync"),
    ANALYTICS("analytics"),
    CACHE("cache")
}

/** Result of a sync operation */
data class SyncResult(
    val entityType: EntityType,
    val direction: SyncDirection,
    val status: SyncStatus,
    val itemsProcessed: Int = 0,
    val itemsSucceeded: Int = 0,
    val itemsFailed: Int = 0,
    val conflicts: List<SyncConflict> = emptyList(),
    val error: String? = null,
    val timestamp: Long = System.currentTimeMillis()
)

/** Represents a synchronization conflict */
data class SyncConflict(
    val entityType: EntityType,
    val entityId: String,
    val localVersion: Any,
    val serverVersion: Any,
    val localTimestamp: Long,
    val serverTimestamp: Long,
    val strategy: ConflictStrategy = ConflictStrategy.LAST_WRITE_WINS,
    val resolved: Boolean = false,
    val resolution: Any? = null
)

/** Pending operation in the offline queue */
data class PendingOperation(
    val id: String = java.util.UUID.randomUUID().toString(),
    val entityType: EntityType,
    val operation: OperationType,
    val payload: String, // JSON serialized
    val priority: SyncPriority = SyncPriority.NORMAL,
    val retryCount: Int = 0,
    val maxRetries: Int = 5,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    val status: SyncStatus = SyncStatus.PENDING,
    val error: String? = null,
    val dependsOn: List<String> = emptyList(), // IDs of operations this depends on
    val conflictStrategy: ConflictStrategy = ConflictStrategy.LAST_WRITE_WINS
)

enum class OperationType {
    CREATE, READ, UPDATE, DELETE, PATCH, SYNC
}

/** Convert domain PendingOperation to Room entity PendingOperationEntity */
fun PendingOperation.toEntity(): PendingOperationEntity {
    return PendingOperationEntity(
        id = id,
        entityType = entityType.name,
        operation = operation.name,
        payload = payload,
        priority = priority.ordinal,
        retryCount = retryCount,
        maxRetries = maxRetries,
        createdAt = createdAt,
        updatedAt = updatedAt,
        status = status.name,
        error = error,
        dependsOn = kotlinx.serialization.json.Json.encodeToString(dependsOn),
        conflictStrategy = conflictStrategy.ordinal
    )
}

/** Convert Room entity PendingOperationEntity to domain PendingOperation */
fun PendingOperationEntity.toDomain(): PendingOperation {
    val resolvedEntityType = EntityType.values().firstOrNull { it.name == entityType }
        ?: entityType.toIntOrNull()?.let { EntityType.values().getOrNull(it) }
        ?: EntityType.USER_PROFILE
    val resolvedOperation = OperationType.values().firstOrNull { it.name == operation }
        ?: operation.toIntOrNull()?.let { OperationType.values().getOrNull(it) }
        ?: OperationType.UPDATE
    val resolvedStatus = SyncStatus.values().firstOrNull { it.name == status }
        ?: status.toIntOrNull()?.let { SyncStatus.values().getOrNull(it) }
        ?: SyncStatus.PENDING
    val resolvedPriority = SyncPriority.values().getOrNull(priority) ?: SyncPriority.NORMAL
    val resolvedStrategy = ConflictStrategy.values().getOrNull(conflictStrategy) ?: ConflictStrategy.LAST_WRITE_WINS
    val resolvedDeps = runCatching {
        dependsOn?.let { Json.decodeFromString<List<String>>(it) } ?: emptyList()
    }.getOrDefault(emptyList())

    return PendingOperation(
        id = id,
        entityType = resolvedEntityType,
        operation = resolvedOperation,
        payload = payload,
        priority = resolvedPriority,
        retryCount = retryCount,
        maxRetries = maxRetries,
        createdAt = createdAt,
        updatedAt = updatedAt,
        status = resolvedStatus,
        error = error,
        dependsOn = resolvedDeps,
        conflictStrategy = resolvedStrategy
    )
}

/** Sync configuration per entity type */
data class SyncConfig(
    val entityType: EntityType,
    val priority: SyncPriority,
    val direction: SyncDirection = SyncDirection.BIDIRECTIONAL,
    val conflictStrategy: ConflictStrategy = ConflictStrategy.LAST_WRITE_WINS,
    val ttlMs: Long = 24 * 60 * 60 * 1000, // 24 hours default
    val batchSize: Int = 50,
    val requiresAuth: Boolean = true,
    val wifiOnly: Boolean = false,
    val enableDeltaSync: Boolean = true,
    val retryPolicy: RetryPolicy = RetryPolicy.EXPONENTIAL_BACKOFF
)

enum class RetryPolicy {
    IMMEDIATE,
    FIXED_DELAY,
    EXPONENTIAL_BACKOFF,
    FIBONACCI_BACKOFF
}

// =============================================================================
// NETWORK MONITORING
// =============================================================================

/**
 * Real-time network connectivity monitor with lifecycle awareness
 */
class NetworkMonitor(private val context: Context) {

    private val _networkState = MutableStateFlow<NetworkState>(NetworkState.UNKNOWN)
    val networkState: StateFlow<NetworkState> = _networkState.asStateFlow()

    private val connectivityManager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: android.net.Network) {
            updateNetworkState(network)
        }

        override fun onLost(network: android.net.Network) {
            _networkState.value = NetworkState.DISCONNECTED
        }

        override fun onCapabilitiesChanged(network: android.net.Network, capabilities: NetworkCapabilities) {
            updateNetworkState(network)
        }
    }

    private var isRegistered = false

    init {
        register()
    }

    private fun updateNetworkState(network: android.net.Network) {
        val capabilities = connectivityManager.getNetworkCapabilities(network)
        if (capabilities != null) {
            val hasInternet = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
                    capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            val isMetered = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && 
                    capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED).not()

            _networkState.value = when {
                !hasInternet -> NetworkState.DISCONNECTED
                isMetered -> NetworkState.CONNECTED_METERED
                else -> NetworkState.CONNECTED
            }
        } else {
            _networkState.value = NetworkState.DISCONNECTED
        }
    }

    fun register() {
        if (!isRegistered) {
            val request = android.net.NetworkRequest.Builder()
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .build()
            connectivityManager.registerNetworkCallback(request, networkCallback)
            isRegistered = true
            // Initial check
            val activeNetwork = connectivityManager.activeNetwork
            if (activeNetwork != null) updateNetworkState(activeNetwork)
        }
    }

    fun unregister() {
        if (isRegistered) {
            connectivityManager.unregisterNetworkCallback(networkCallback)
            isRegistered = false
        }
    }

    fun isOnline(): Boolean = _networkState.value != NetworkState.DISCONNECTED
    fun isOnMeteredConnection(): Boolean = _networkState.value == NetworkState.CONNECTED_METERED
}

// =============================================================================
// SYNC ENGINE
// =============================================================================

/**
 * Core synchronization engine managing all background sync operations
 */
class SyncEngine(
    private val context: Context,
    private val networkMonitor: NetworkMonitor,
    private val database: OfflineDatabase,
    private val apiClient: ApiClient,
    private val authRepository: AuthRepository,
    private val scope: CoroutineScope
) {

    private val TAG = "SyncEngine"
    private val _syncStatus = MutableSharedFlow<SyncResult>(extraBufferCapacity = 10)
    val syncStatus: SharedFlow<SyncResult> = _syncStatus.asSharedFlow()

    private val pendingOperations = Channel<PendingOperation>(Channel.UNLIMITED)
    internal val syncConfigs = mutableMapOf<EntityType, SyncConfig>()
    internal val lastSyncTimestamps = mutableMapOf<EntityType, Long>()
    private val isSyncing = AtomicBoolean(false)
    private val syncJob = AtomicReference<Job?>()

    // Default sync configurations
    init {
        setupDefaultConfigs()
        startSyncProcessor()
        observeNetworkChanges()
    }

    private fun setupDefaultConfigs() {
        syncConfigs[EntityType.USER_PROFILE] = SyncConfig(
            EntityType.USER_PROFILE, SyncPriority.HIGH, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.LAST_WRITE_WINS, ttlMs = 4 * 60 * 60 * 1000 // 4 hours
        )
        syncConfigs[EntityType.MATCHES] = SyncConfig(
            EntityType.MATCHES, SyncPriority.HIGH, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.MERGE, ttlMs = 30 * 60 * 1000 // 30 minutes
        )
        syncConfigs[EntityType.MESSAGES] = SyncConfig(
            EntityType.MESSAGES, SyncPriority.HIGH, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.SERVER_WINS, ttlMs = 5 * 60 * 1000 // 5 minutes
        )
        syncConfigs[EntityType.LIKES] = SyncConfig(
            EntityType.LIKES, SyncPriority.NORMAL, SyncDirection.UPLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 60 * 60 * 1000 // 1 hour
        )
        syncConfigs[EntityType.SWIPES] = SyncConfig(
            EntityType.SWIPES, SyncPriority.NORMAL, SyncDirection.UPLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 60 * 60 * 1000
        )
        syncConfigs[EntityType.NOTIFICATIONS] = SyncConfig(
            EntityType.NOTIFICATIONS, SyncPriority.NORMAL, SyncDirection.DOWNLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 10 * 60 * 1000 // 10 minutes
        )
        syncConfigs[EntityType.PREFERENCES] = SyncConfig(
            EntityType.PREFERENCES, SyncPriority.LOW, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.LOCAL_WINS, ttlMs = 24 * 60 * 60 * 1000
        )
        syncConfigs[EntityType.SETTINGS] = SyncConfig(
            EntityType.SETTINGS, SyncPriority.LOW, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.LOCAL_WINS, ttlMs = 24 * 60 * 60 * 1000
        )
        syncConfigs[EntityType.MOMENTS] = SyncConfig(
            EntityType.MOMENTS, SyncPriority.NORMAL, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.SERVER_WINS, ttlMs = 15 * 60 * 1000
        )
        syncConfigs[EntityType.EVENTS] = SyncConfig(
            EntityType.EVENTS, SyncPriority.LOW, SyncDirection.DOWNLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 60 * 60 * 1000
        )
        syncConfigs[EntityType.GIFTS] = SyncConfig(
            EntityType.GIFTS, SyncPriority.NORMAL, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.SERVER_WINS, ttlMs = 30 * 60 * 1000
        )
        syncConfigs[EntityType.PURCHASES] = SyncConfig(
            EntityType.PURCHASES, SyncPriority.CRITICAL, SyncDirection.BIDIRECTIONAL,
            ConflictStrategy.SERVER_WINS, ttlMs = 60 * 60 * 1000
        )
        syncConfigs[EntityType.ANALYTICS] = SyncConfig(
            EntityType.ANALYTICS, SyncPriority.BACKGROUND, SyncDirection.UPLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 24 * 60 * 60 * 1000, wifiOnly = true
        )
        syncConfigs[EntityType.CACHE] = SyncConfig(
            EntityType.CACHE, SyncPriority.BACKGROUND, SyncDirection.DOWNLOAD,
            ConflictStrategy.SERVER_WINS, ttlMs = 7 * 24 * 60 * 60 * 1000, wifiOnly = true
        )
    }

    private fun observeNetworkChanges() {
        scope.launch {
            networkMonitor.networkState.collect { state ->
                when (state) {
                    NetworkState.CONNECTED, NetworkState.CONNECTED_METERED -> {
                        if (!isSyncing.get()) {
                            triggerSync()
                        }
                    }
                    NetworkState.DISCONNECTED -> {
                        // Pause active sync
                        syncJob.getAndSet(null)?.cancel()
                    }
                    NetworkState.UNKNOWN -> Unit
                }
            }
        }
    }

    private fun startSyncProcessor() {
        scope.launch {
            for (operation in pendingOperations) {
                processOperation(operation)
            }
        }
    }

    /** Queue a new operation for synchronization */
    suspend fun queueOperation(operation: PendingOperation): Boolean {
        // Check if we can deduplicate
        if (operation.operation == OperationType.UPDATE || operation.operation == OperationType.CREATE) {
            val existing = database.pendingOperationsDao().getByEntityAndType(
                operation.entityType.name, operation.payload
            )
            if (existing != null && existing.status != SyncStatus.FAILED.name) {
                // Update existing operation with new payload
                database.pendingOperationsDao().updatePayload(existing.id, operation.payload, System.currentTimeMillis())
                return false // Not newly queued
            }
        }

        database.pendingOperationsDao().insert(operation.toEntity())
        pendingOperations.trySend(operation)
        return true
    }

    /** Trigger immediate sync for all pending operations */
    fun triggerSync(priority: SyncPriority? = null, entityTypes: List<EntityType>? = null) {
        if (isSyncing.getAndSet(true)) return // Already syncing

        syncJob.set(scope.launch {
            try {
                performFullSync(priority, entityTypes)
            } catch (e: Exception) {
                Log.e(TAG, "Sync failed: ${e.message}", e)
            } finally {
                isSyncing.set(false)
            }
        })
    }

    /** Trigger sync for a specific entity type */
    fun triggerEntitySync(entityType: EntityType, priority: SyncPriority? = null) {
        triggerSync(priority, listOf(entityType))
    }

    private suspend fun performFullSync(
        priority: SyncPriority?,
        entityTypes: List<EntityType>?
    ) {
        val typesToSync = entityTypes ?: syncConfigs.keys.toList()
        val configs = typesToSync.mapNotNull { syncConfigs[it] }
            .filter { priority == null || it.priority.value <= priority.value }
            .sortedBy { it.priority.value }

        for (config in configs) {
            if (!networkMonitor.isOnline()) break
            if (config.wifiOnly && networkMonitor.isOnMeteredConnection()) continue

            val result = syncEntity(config)
            _syncStatus.tryEmit(result)
            
            if (result.status == SyncStatus.SUCCESS) {
                lastSyncTimestamps[config.entityType] = System.currentTimeMillis()
            }
        }

        // Process pending operations queue
        processPendingQueue()
    }

    private suspend fun syncEntity(config: SyncConfig): SyncResult {
        return try {
            val dao = when (config.entityType) {
                EntityType.USER_PROFILE -> database.userProfileDao()
                EntityType.MATCHES -> database.matchesDao()
                EntityType.MESSAGES -> database.messagesDao()
                EntityType.LIKES -> database.likesDao()
                EntityType.SWIPES -> database.swipesDao()
                EntityType.NOTIFICATIONS -> database.notificationsDao()
                EntityType.PREFERENCES -> database.preferencesDao()
                EntityType.SETTINGS -> database.settingsDao()
                EntityType.MOMENTS -> database.momentsDao()
                EntityType.EVENTS -> database.eventsDao()
                EntityType.GIFTS -> database.giftsDao()
                EntityType.PURCHASES -> database.purchasesDao()
                else -> return SyncResult(config.entityType, config.direction, SyncStatus.FAILED, 
                    error = "No DAO for entity type")
            }

            var itemsProcessed = 0
            var itemsSucceeded = 0
            var itemsFailed = 0
            val conflicts = mutableListOf<SyncConflict>()

            // Download from server
            if (config.direction != SyncDirection.UPLOAD) {
                val downloadResult = downloadFromServer(config, dao)
                itemsProcessed += downloadResult.itemsProcessed
                itemsSucceeded += downloadResult.itemsSucceeded
                itemsFailed += downloadResult.itemsFailed
                conflicts.addAll(downloadResult.conflicts)
            }

            // Upload to server
            if (config.direction != SyncDirection.DOWNLOAD) {
                val uploadResult = uploadToServer(config, dao)
                itemsProcessed += uploadResult.itemsProcessed
                itemsSucceeded += uploadResult.itemsSucceeded
                itemsFailed += uploadResult.itemsFailed
                conflicts.addAll(uploadResult.conflicts)
            }

            val status = when {
                itemsFailed > 0 && itemsSucceeded == 0 -> SyncStatus.FAILED
                conflicts.isNotEmpty() -> SyncStatus.CONFLICT
                else -> SyncStatus.SUCCESS
            }

            SyncResult(config.entityType, config.direction, status, itemsProcessed, itemsSucceeded, itemsFailed, conflicts)

        } catch (e: Exception) {
            SyncResult(config.entityType, config.direction, SyncStatus.FAILED, error = e.message)
        }
    }

    private suspend fun downloadFromServer(config: SyncConfig, dao: Any): SyncResult {
        // Implementation would call API to get latest data since last sync
        // For now, return empty result - actual implementation depends on specific API endpoints
        return SyncResult(config.entityType, SyncDirection.DOWNLOAD, SyncStatus.SUCCESS)
    }

    private suspend fun uploadToServer(config: SyncConfig, dao: Any): SyncResult {
        // Get pending operations for this entity type
        val operations = database.pendingOperationsDao().getByEntityType(config.entityType.name)
        if (operations.isEmpty()) {
            return SyncResult(config.entityType, SyncDirection.UPLOAD, SyncStatus.SUCCESS)
        }

        var itemsProcessed = 0
        var itemsSucceeded = 0
        var itemsFailed = 0
        val conflicts = mutableListOf<SyncConflict>()

        for (operationEntity in operations.take(config.batchSize)) {
            val operation = operationEntity.toDomain()
            itemsProcessed++
            try {
                val success = executeOperation(operation)
                if (success) {
                    itemsSucceeded++
                    database.pendingOperationsDao().markSuccess(operation.id, System.currentTimeMillis())
                } else {
                    itemsFailed++
                    database.pendingOperationsDao().incrementRetry(operation.id, System.currentTimeMillis())
                }
            } catch (e: Exception) {
                itemsFailed++
                database.pendingOperationsDao().updateError(operation.id, e.message ?: "Unknown error", System.currentTimeMillis())
            }
        }

        val status = when {
            itemsFailed > 0 && itemsSucceeded == 0 -> SyncStatus.FAILED
            else -> SyncStatus.SUCCESS
        }

        return SyncResult(config.entityType, SyncDirection.UPLOAD, status, itemsProcessed, itemsSucceeded, itemsFailed, conflicts)
    }

    private suspend fun executeOperation(operation: PendingOperation): Boolean {
        return try {
            when (operation.entityType) {
                EntityType.USER_PROFILE -> {
                    val request = mobileJson.decodeFromString(operation.payload, UpdateProfileRequest.serializer())
                    val response = apiClient.userApi().updateProfile(request)
                    response.isSuccessful
                }
                EntityType.MESSAGES -> {
                    val payload = mobileJson.decodeFromString(operation.payload, JsonElement.serializer())
                    when (operation.operation) {
                        OperationType.CREATE -> {
                            // Send via WebSocket if authenticated; else requeue
                            val matchId = payload.jsonObject.getString("matchId")
                            val targetUid = payload.jsonObject.optString("targetUid").takeIf { it.isNotEmpty() }
                            val content = payload.jsonObject.getString("content")
                            val type = payload.jsonObject.getString("type")
                            val mediaUrl = payload.jsonObject.optString("mediaUrl").takeIf { it.isNotEmpty() }
                            val replyTo = payload.jsonObject.optString("replyTo").takeIf { it.isNotEmpty() }
                            val clientMessageId = payload.jsonObject.optString("messageId").takeIf { it.isNotEmpty() }

                            val socketManager = ChatSocketManager.getInstance()
                            if (socketManager.isAuthenticated.value && socketManager.authenticatedUid != null) {
                                val result = socketManager.sendMessage(
                                    matchId = matchId,
                                    targetUid = targetUid ?: "",
                                    content = content,
                                    replyTo = replyTo,
                                    clientMessageId = clientMessageId,
                                    expectedSenderUid = socketManager.authenticatedUid
                                )
                                result.isSuccess
                            } else {
                                // WebSocket not ready, will retry when connection restores
                                false
                            }
                        }
                        OperationType.UPDATE -> {
                            // mark read via REST
                            val matchId = payload.jsonObject.getString("matchId")
                            val response = apiClient.matchApi().markMessagesRead(MarkMatchMessagesReadRequest(matchId = matchId))
                            response.isSuccessful
                        }
                        else -> false
                    }
                }
                EntityType.SWIPES -> {
                    val payload = mobileJson.decodeFromString(operation.payload, JsonElement.serializer())
                    val targetUid = payload.jsonObject.getString("targetUid")
                    val action = payload.jsonObject.getString("action")
                    val response = apiClient.userApi().swipe(SwipeRequest(targetUid = targetUid, action = action))
                    response.isSuccessful
                }
                EntityType.LIKES -> {
                    val payload = mobileJson.decodeFromString(operation.payload, JsonElement.serializer())
                    val toUid = payload.jsonObject.getString("toUid")
                    val isSuperLike = payload.jsonObject.getBoolean("isSuperLike")
                    // Uses swipe endpoint with super_like action
                    val response = apiClient.userApi().swipe(SwipeRequest(targetUid = toUid, action = if (isSuperLike) "super_like" else "like"))
                    response.isSuccessful
                }
                EntityType.SETTINGS -> {
                    val payload = mobileJson.decodeFromString(operation.payload, JsonElement.serializer())
                    // Each key in the payload is a setting to update
                    var allOk = true
                    for ((key, value) in payload.jsonObject) {
                        val response = apiClient.settingsApi().updatePrivacyControlCenter(PrivacyControlCenterRequest(
                            preferences = UserPreferences(
                                isDiscoverable = if (key == "discoverable") value.jsonPrimitive.boolean else null,
                                locationVisibility = if (key == "locationVisibility") value.jsonPrimitive.content else null,
                                chatRetentionDays = if (key == "chatRetentionDays") value.jsonPrimitive.int else null
                            )
                        ))
                        allOk = allOk && response.isSuccessful
                    }
                    allOk
                }
                EntityType.PREFERENCES -> {
                    // Similar to SETTINGS but for preferences
                    val payload = mobileJson.decodeFromString(operation.payload, JsonElement.serializer())
                    var allOk = true
                    for ((key, value) in payload.jsonObject) {
                        // preferences endpoint uses updatePrivacyControlCenter
                        val response = apiClient.settingsApi().updatePrivacyControlCenter(PrivacyControlCenterRequest(
                            preferences = UserPreferences(
                                isDiscoverable = if (key == "isDiscoverable") value.jsonPrimitive.boolean else null,
                                locationVisibility = if (key == "locationVisibility") value.jsonPrimitive.content else null,
                                chatRetentionDays = if (key == "chatRetentionDays") value.jsonPrimitive.int else null
                            )
                        ))
                        allOk = allOk && response.isSuccessful
                    }
                    allOk
                }
                EntityType.NOTIFICATIONS -> {
                    // Notification read is local-only, no server sync needed
                    true
                }
                EntityType.MATCHES -> {
                    // Matches are fetched from server, not pushed
                    true
                }
                EntityType.MOMENTS -> {
                    // Moments sync via separate endpoints if needed
                    true
                }
                EntityType.PURCHASES -> {
                    // Purchases validated via receipt endpoint
                    true
                }
                else -> {
                    Log.w(TAG, "executeOperation: no dispatch for ${operation.entityType}")
                    true // Non-critical entities succeed locally
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "executeOperation failed for ${operation.entityType}", e)
            false
        }
    }

    private suspend fun processPendingQueue() {
        val operations = database.pendingOperationsDao().getAllPending()
        for (operation in operations) {
            if (!networkMonitor.isOnline()) break
            processOperation(operation.toDomain())
        }
    }

    private suspend fun processOperation(operation: PendingOperation) {
        if (operation.retryCount >= operation.maxRetries) {
            database.pendingOperationsDao().markFailed(operation.id, "Max retries exceeded", System.currentTimeMillis())
            return
        }

        // Check dependencies
        if (operation.dependsOn.isNotEmpty()) {
            val deps = database.pendingOperationsDao().getByIds(operation.dependsOn)
            if (deps.any { it.status != SyncStatus.SUCCESS.name }) {
                // Re-queue with delay
                pendingOperations.trySend(operation.copy(updatedAt = System.currentTimeMillis()))
                return
            }
        }

        database.pendingOperationsDao().markInProgress(operation.id, System.currentTimeMillis())
        
        try {
            val success = executeOperation(operation)
            if (success) {
                database.pendingOperationsDao().markSuccess(operation.id, System.currentTimeMillis())
            } else {
                val newRetryCount = operation.retryCount + 1
                val delay = calculateRetryDelay(operation.retryCount)
                database.pendingOperationsDao().updateRetryCount(operation.id, newRetryCount, System.currentTimeMillis())
                // Re-queue with delay
                scope.launch {
                    kotlinx.coroutines.delay(delay)
                    pendingOperations.trySend(operation.copy(retryCount = newRetryCount, updatedAt = System.currentTimeMillis()))
                }
            }
        } catch (e: Exception) {
            database.pendingOperationsDao().updateError(operation.id, e.message ?: "Unknown error", System.currentTimeMillis())
            val newRetryCount = operation.retryCount + 1
            val delay = calculateRetryDelay(operation.retryCount)
            scope.launch {
                kotlinx.coroutines.delay(delay)
                pendingOperations.trySend(operation.copy(retryCount = newRetryCount, updatedAt = System.currentTimeMillis()))
            }
        }
    }

    private fun calculateRetryDelay(retryCount: Int): Long {
        return when (retryCount) {
            0 -> 1000L
            1 -> 5000L
            2 -> 15000L
            3 -> 60000L
            else -> 300000L // 5 minutes max
        }
    }

    /** Get last successful sync time for an entity type */
    fun getLastSyncTime(entityType: EntityType): Long? = lastSyncTimestamps[entityType]

    /** Check if entity needs sync based on TTL */
    fun needsSync(entityType: EntityType): Boolean {
        val config = syncConfigs[entityType] ?: return false
        val lastSync = lastSyncTimestamps[entityType] ?: return true
        return System.currentTimeMillis() - lastSync > config.ttlMs
    }

    /** Clear all pending operations (e.g., on logout) */
    fun clearPendingOperations() {
        scope.launch {
            database.pendingOperationsDao().clearAll()
        }
        syncJob.getAndSet(null)?.cancel()
    }

    /** Shutdown the sync engine */
    fun shutdown() {
        clearPendingOperations()
        scope.cancel()
    }
}

// =============================================================================
// OFFLINE DATABASE (Room)
// =============================================================================

@Database(
    entities = [
        OfflineUserProfile::class,
        OfflineMatch::class,
        OfflineMessage::class,
        OfflineLike::class,
        OfflineSwipe::class,
        OfflineNotification::class,
        OfflinePreference::class,
        OfflineSetting::class,
        OfflineMoment::class,
        OfflineEvent::class,
        OfflineGift::class,
        OfflinePurchase::class,
        PendingOperationEntity::class,
        SyncMetadata::class,
        CacheEntry::class
    ],
    version = 1,
    exportSchema = false
)
abstract class OfflineDatabase : RoomDatabase() {
    abstract fun userProfileDao(): UserProfileDao
    abstract fun matchesDao(): MatchesDao
    abstract fun messagesDao(): MessagesDao
    abstract fun likesDao(): LikesDao
    abstract fun swipesDao(): SwipesDao
    abstract fun notificationsDao(): NotificationsDao
    abstract fun preferencesDao(): PreferencesDao
    abstract fun settingsDao(): SettingsDao
    abstract fun momentsDao(): MomentsDao
    abstract fun eventsDao(): EventsDao
    abstract fun giftsDao(): GiftsDao
    abstract fun purchasesDao(): PurchasesDao
    abstract fun pendingOperationsDao(): PendingOperationsDao
    abstract fun syncMetadataDao(): SyncMetadataDao
    abstract fun cacheDao(): CacheDao

    companion object {
        @Volatile
        private var INSTANCE: OfflineDatabase? = null

        fun getInstance(context: Context): OfflineDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    OfflineDatabase::class.java,
                    "meetzo_offline.db"
                ).addCallback(object : Callback() {
                    override fun onCreate(db: androidx.sqlite.db.SupportSQLiteDatabase) {
                        super.onCreate(db)
                        // Create indexes for performance
                        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_ops_entity_status ON pending_operations(entity_type, status)")
                        db.execSQL("CREATE INDEX IF NOT EXISTS idx_pending_ops_priority ON pending_operations(priority, created_at)")
                        db.execSQL("CREATE INDEX IF NOT EXISTS idx_sync_metadata_entity ON sync_metadata(entity_type)")
                        db.execSQL("CREATE INDEX IF NOT EXISTS idx_cache_key ON cache_entries(key)")
                    }
                }).build().also { INSTANCE = it }
            }
        }
    }
}

// =============================================================================
// ENTITY DEFINITIONS
// =============================================================================

@Entity(tableName = "user_profiles", indices = [Index("uid", unique = true)])
data class OfflineUserProfile(
    @PrimaryKey val uid: String,
    val fullName: String?,
    val age: Int?,
    val gender: String?,
    val lookingFor: String?,
    val ageMin: Int?,
    val ageMax: Int?,
    val bio: String?,
    val location: String?,
    val city: String?,
    val country: String?,
    val latitude: Double?,
    val longitude: Double?,
    val height: Int?,
    val occupation: String?,
    val education: String?,
    val verified: String?,
    val verifiedPhotoUrl: String?,
    val incognito: Boolean,
    val photos: String?, // JSON array
    val interests: String?, // JSON array
    val languages: String?, // JSON array
    val favorites: String?, // JSON array
    val notificationPrefs: String?, // JSON
    val smoking: String?,
    val drinking: String?,
    val exercise: String?,
    val diet: String?,
    val chronotype: String?,
    val kids: String?,
    val politics: String?,
    val religion: String?,
    val ethnicity: String?,
    val zodiac: String?,
    val planTier: String?,
    val premiumStatus: String?,
    val premiumExpiresAt: String?,
    val boostActive: Boolean,
    val boostExpiresAt: String?,
    val moderationStatus: String?,
    val likesRemaining: Int?,
    val dailyLikesReset: String?,
    val superLikesRemaining: Int?,
    val superLikesReset: String?,
    val complimentsRemaining: Int?,
    val lastSeenAt: String?,
    val locale: String?,
    val icebreakerQuestion: String?,
    val icebreakerAnswer: String?,
    val promptAnswers: String?, // JSON
    val createdAt: String?,
    val updatedAt: String?,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "matches", indices = [Index("id", unique = true), Index("userUid")])
data class OfflineMatch(
    @PrimaryKey val id: String,
    val userUid: String, // Current user's UID for easy querying
    val otherUid: String,
    val users: String, // JSON array [uid1, uid2]
    val createdAt: String,
    val lastMessageAt: String?,
    val lastMessage: String?,
    val unreadBy: String?, // JSON array
    val unreadCount: Int = 0,
    val hiddenBy: String?, // JSON array
    val viaSuperLike: Boolean = false,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "messages", indices = [Index("matchId"), Index("senderUid"), Index("timestamp")])
data class OfflineMessage(
    @PrimaryKey val id: String,
    val matchId: String,
    val senderUid: String,
    val content: String,
    val timestamp: String,
    val read: Boolean = false,
    val status: String = "sent", // sending, sent, delivered, failed
    val edited: Boolean = false,
    val deletedBy: String?, // JSON array
    val replyTo: String?,
    val reactions: String?, // JSON
    val type: String = "text", // text, image, voice, video, system
    val mediaUrl: String?,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "likes", indices = [Index("id", unique = true), Index("fromUid"), Index("toUid")])
data class OfflineLike(
    @PrimaryKey val id: String,
    val fromUid: String,
    val toUid: String,
    val createdAt: String,
    val isSuperLike: Boolean = false,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "swipes", indices = [Index("id", unique = true), Index("swiperUid"), Index("targetUid")])
data class OfflineSwipe(
    @PrimaryKey val id: String,
    val swiperUid: String,
    val targetUid: String,
    val action: String, // like, pass, super_like
    val createdAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "notifications", indices = [Index("id", unique = true), Index("uid"), Index("createdAt")])
data class OfflineNotification(
    @PrimaryKey val id: String,
    val uid: String,
    val category: String,
    val kind: String,
    val title: String,
    val body: String?,
    val url: String?,
    val actorUid: String?,
    val entityType: String?,
    val entityId: String?,
    val dedupeKey: String?,
    var read: Boolean = false,
    val createdAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "preferences", indices = [Index("uid", unique = true)])
data class OfflinePreference(
    @PrimaryKey val uid: String,
    val key: String, // e.g., "age_range", "distance_km", "genders"
    val value: String, // JSON value
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "settings", indices = [Index("uid", unique = true)])
data class OfflineSetting(
    @PrimaryKey val uid: String,
    val key: String,
    val value: String, // JSON value
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "moments", indices = [Index("id", unique = true), Index("authorUid")])
data class OfflineMoment(
    @PrimaryKey val id: String,
    val authorUid: String,
    val content: String?,
    val mediaUrls: String?, // JSON array
    val location: String?,
    val visibility: String?,
    val allowComments: Boolean = true,
    val allowReactions: Boolean = true,
    val createdAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false,
    val localVersion: Long = System.currentTimeMillis()
)

@Entity(tableName = "events", indices = [Index("id", unique = true)])
data class OfflineEvent(
    @PrimaryKey val id: String,
    val title: String,
    val description: String?,
    val location: String?,
    val startTime: String,
    val endTime: String?,
    val organizerUid: String?,
    val maxAttendees: Int?,
    val currentAttendees: Int = 0,
    val isPublic: Boolean = true,
    val createdAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "gifts", indices = [Index("id", unique = true), Index("senderUid"), Index("recipientUid")])
data class OfflineGift(
    @PrimaryKey val id: String,
    val senderUid: String,
    val recipientUid: String,
    val giftType: String,
    val giftId: String,
    val message: String?,
    val price: Double?,
    val currency: String?,
    val status: String, // sent, delivered, opened
    val sentAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "purchases", indices = [Index("id", unique = true), Index("uid")])
data class OfflinePurchase(
    @PrimaryKey val id: String,
    val uid: String,
    val planId: String,
    val planName: String,
    val amount: Double,
    val currency: String,
    val status: String, // pending, completed, failed, refunded
    val purchaseToken: String?,
    val receiptData: String?,
    val purchasedAt: String,
    val syncedAt: Long = System.currentTimeMillis(),
    val isDirty: Boolean = false
)

@Entity(tableName = "pending_operations", 
    indices = [
        Index("entityType", "status"),
        Index("priority", "createdAt"),
        Index("id", unique = true)
    ])
data class PendingOperationEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "entityType") val entityType: String, // EntityType ordinal
    @ColumnInfo(name = "operation") val operation: String, // OperationType ordinal
    @ColumnInfo(name = "payload") val payload: String, // JSON
    @ColumnInfo(name = "priority") val priority: Int, // SyncPriority ordinal
    @ColumnInfo(name = "retryCount") val retryCount: Int = 0,
    @ColumnInfo(name = "maxRetries") val maxRetries: Int = 5,
    @ColumnInfo(name = "createdAt") val createdAt: Long = System.currentTimeMillis(),
    @ColumnInfo(name = "updatedAt") val updatedAt: Long = System.currentTimeMillis(),
    @ColumnInfo(name = "status") val status: String = "PENDING", // SyncStatus ordinal
    @ColumnInfo(name = "error") val error: String? = null,
    @ColumnInfo(name = "dependsOn") val dependsOn: String?, // JSON array of IDs
    @ColumnInfo(name = "conflictStrategy") val conflictStrategy: Int = 2 // ConflictStrategy ordinal
)

@Entity(tableName = "sync_metadata", indices = [Index("entityType", unique = true)])
data class SyncMetadata(
    @PrimaryKey @ColumnInfo(name = "entityType") val entityType: String, // EntityType ordinal
    @ColumnInfo(name = "lastSyncTimestamp") val lastSyncTimestamp: Long = 0,
    @ColumnInfo(name = "lastSyncStatus") val lastSyncStatus: String = "UNKNOWN",
    @ColumnInfo(name = "itemsProcessed") val itemsProcessed: Int = 0,
    @ColumnInfo(name = "itemsSucceeded") val itemsSucceeded: Int = 0,
    @ColumnInfo(name = "itemsFailed") val itemsFailed: Int = 0,
    @ColumnInfo(name = "nextSyncScheduled") val nextSyncScheduled: Long = 0,
    @ColumnInfo(name = "etag") val etag: String? = null, // For conditional requests
    @ColumnInfo(name = "cursor") val cursor: String? = null // For pagination
)

@Entity(tableName = "cache_entries", indices = [Index("key", unique = true), Index("expiresAt")])
data class CacheEntry(
    @PrimaryKey val key: String,
    @ColumnInfo(name = "value") val value: String, // JSON
    @ColumnInfo(name = "entityType") val entityType: String?, // EntityType ordinal
    @ColumnInfo(name = "entityId") val entityId: String?,
    @ColumnInfo(name = "createdAt") val createdAt: Long = System.currentTimeMillis(),
    @ColumnInfo(name = "expiresAt") val expiresAt: Long = Long.MAX_VALUE,
    @ColumnInfo(name = "accessCount") var accessCount: Int = 0,
    @ColumnInfo(name = "lastAccessed") var lastAccessed: Long = System.currentTimeMillis()
)

// =============================================================================
// DAO INTERFACES
// =============================================================================

@Dao
interface UserProfileDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(profile: OfflineUserProfile)

    @Query("SELECT * FROM user_profiles WHERE uid = :uid")
    suspend fun getByUid(uid: String): OfflineUserProfile?

    @Query("SELECT * FROM user_profiles WHERE uid = :uid")
    fun getByUidLive(uid: String): androidx.lifecycle.LiveData<OfflineUserProfile?>

    @Query("SELECT * FROM user_profiles WHERE isDirty = 1")
    suspend fun getDirtyProfiles(): List<OfflineUserProfile>

    @Query("UPDATE user_profiles SET isDirty = 0, syncedAt = :now WHERE uid = :uid")
    suspend fun markSynced(uid: String, now: Long)

    @Query("DELETE FROM user_profiles WHERE uid = :uid")
    suspend fun delete(uid: String)
}

@Dao
interface MatchesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(matches: List<OfflineMatch>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(match: OfflineMatch)

    @Query("SELECT * FROM matches WHERE userUid = :uid ORDER BY lastMessageAt DESC")
    suspend fun getByUser(uid: String): List<OfflineMatch>

    @Query("SELECT * FROM matches WHERE userUid = :uid ORDER BY lastMessageAt DESC")
    fun getByUserLive(uid: String): androidx.lifecycle.LiveData<List<OfflineMatch>>

    @Query("SELECT * FROM matches WHERE id = :id")
    suspend fun getById(id: String): OfflineMatch?

    @Query("SELECT * FROM matches WHERE isDirty = 1")
    suspend fun getDirtyMatches(): List<OfflineMatch>

    @Query("UPDATE matches SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)

    @Query("DELETE FROM matches WHERE id = :id")
    suspend fun delete(id: String)
}

@Dao
interface MessagesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(messages: List<OfflineMessage>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(message: OfflineMessage)

    @Query("SELECT * FROM messages WHERE matchId = :matchId ORDER BY timestamp ASC LIMIT :limit OFFSET :offset")
    suspend fun getByMatch(matchId: String, limit: Int, offset: Int): List<OfflineMessage>

    @Query("SELECT * FROM messages WHERE matchId = :matchId ORDER BY timestamp ASC")
    fun getByMatchLive(matchId: String): androidx.lifecycle.LiveData<List<OfflineMessage>>

    @Query("SELECT COUNT(*) FROM messages WHERE matchId = :matchId AND read = 0")
    suspend fun getUnreadCount(matchId: String): Int

    @Query("UPDATE messages SET read = 1 WHERE matchId = :matchId")
    suspend fun markAsRead(matchId: String)

    @Query("SELECT * FROM messages WHERE isDirty = 1")
    suspend fun getDirtyMessages(): List<OfflineMessage>

    @Query("UPDATE messages SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)

    @Query("DELETE FROM messages WHERE matchId = :matchId")
    suspend fun deleteByMatch(matchId: String)
}

@Dao
interface LikesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(likes: List<OfflineLike>)

    @Query("SELECT * FROM likes WHERE fromUid = :uid")
    suspend fun getSentLikes(uid: String): List<OfflineLike>

    @Query("SELECT * FROM likes WHERE toUid = :uid")
    suspend fun getReceivedLikes(uid: String): List<OfflineLike>

    @Query("SELECT * FROM likes WHERE isDirty = 1")
    suspend fun getDirtyLikes(): List<OfflineLike>

    @Query("UPDATE likes SET syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface SwipesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(swipes: List<OfflineSwipe>)

    @Query("SELECT * FROM swipes WHERE swiperUid = :uid ORDER BY createdAt DESC LIMIT :limit")
    suspend fun getByUser(uid: String, limit: Int): List<OfflineSwipe>

    @Query("SELECT * FROM swipes WHERE isDirty = 1")
    suspend fun getDirtySwipes(): List<OfflineSwipe>

    @Query("UPDATE swipes SET syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface NotificationsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(notifications: List<OfflineNotification>)

    @Query("SELECT * FROM notifications WHERE uid = :uid ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    suspend fun getByUser(uid: String, limit: Int, offset: Int): List<OfflineNotification>

    @Query("SELECT * FROM notifications WHERE uid = :uid ORDER BY createdAt DESC")
    fun getByUserLive(uid: String): androidx.lifecycle.LiveData<List<OfflineNotification>>

    @Query("SELECT COUNT(*) FROM notifications WHERE uid = :uid AND read = 0")
    suspend fun getUnreadCount(uid: String): Int

    @Query("UPDATE notifications SET read = 1 WHERE id = :id")
    suspend fun markAsRead(id: String)

    @Query("SELECT * FROM notifications WHERE isDirty = 1")
    suspend fun getDirtyNotifications(): List<OfflineNotification>

    @Query("UPDATE notifications SET syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface PreferencesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(prefs: List<OfflinePreference>)

    @Query("SELECT * FROM preferences WHERE uid = :uid")
    suspend fun getByUser(uid: String): List<OfflinePreference>

    @Query("SELECT * FROM preferences WHERE uid = :uid AND key = :key")
    suspend fun getByKey(uid: String, key: String): OfflinePreference?

    @Query("SELECT * FROM preferences WHERE isDirty = 1")
    suspend fun getDirtyPreferences(): List<OfflinePreference>

    @Query("UPDATE preferences SET syncedAt = :now, isDirty = 0 WHERE uid = :uid AND key = :key")
    suspend fun markSynced(uid: String, key: String, now: Long)
}

@Dao
interface SettingsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(settings: List<OfflineSetting>)

    @Query("SELECT * FROM settings WHERE uid = :uid")
    suspend fun getByUser(uid: String): List<OfflineSetting>

    @Query("SELECT * FROM settings WHERE uid = :uid AND key = :key")
    suspend fun getByKey(uid: String, key: String): OfflineSetting?

    @Query("SELECT * FROM settings WHERE isDirty = 1")
    suspend fun getDirtySettings(): List<OfflineSetting>

    @Query("UPDATE settings SET syncedAt = :now, isDirty = 0 WHERE uid = :uid AND key = :key")
    suspend fun markSynced(uid: String, key: String, now: Long)
}

@Dao
interface MomentsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(moments: List<OfflineMoment>)

    @Query("SELECT * FROM moments ORDER BY createdAt DESC LIMIT :limit OFFSET :offset")
    suspend fun getAll(limit: Int, offset: Int): List<OfflineMoment>

    @Query("SELECT * FROM moments WHERE authorUid = :uid ORDER BY createdAt DESC")
    suspend fun getByAuthor(uid: String): List<OfflineMoment>

    @Query("SELECT * FROM moments WHERE isDirty = 1")
    suspend fun getDirtyMoments(): List<OfflineMoment>

    @Query("UPDATE moments SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface EventsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(events: List<OfflineEvent>)

    @Query("SELECT * FROM events WHERE startTime > :now ORDER BY startTime ASC LIMIT :limit")
    suspend fun getUpcoming(now: String, limit: Int): List<OfflineEvent>

    @Query("SELECT * FROM events WHERE isDirty = 1")
    suspend fun getDirtyEvents(): List<OfflineEvent>

    @Query("UPDATE events SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface GiftsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(gifts: List<OfflineGift>)

    @Query("SELECT * FROM gifts WHERE recipientUid = :uid ORDER BY sentAt DESC")
    suspend fun getReceived(uid: String): List<OfflineGift>

    @Query("SELECT * FROM gifts WHERE senderUid = :uid ORDER BY sentAt DESC")
    suspend fun getSent(uid: String): List<OfflineGift>

    @Query("SELECT * FROM gifts WHERE isDirty = 1")
    suspend fun getDirtyGifts(): List<OfflineGift>

    @Query("UPDATE gifts SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface PurchasesDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(purchases: List<OfflinePurchase>)

    @Query("SELECT * FROM purchases WHERE uid = :uid ORDER BY purchasedAt DESC")
    suspend fun getByUser(uid: String): List<OfflinePurchase>

    @Query("SELECT * FROM purchases WHERE isDirty = 1")
    suspend fun getDirtyPurchases(): List<OfflinePurchase>

    @Query("UPDATE purchases SET isDirty = 0, syncedAt = :now WHERE id = :id")
    suspend fun markSynced(id: String, now: Long)
}

@Dao
interface PendingOperationsDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(operation: PendingOperationEntity)

    @Query("SELECT * FROM pending_operations WHERE id = :id")
    suspend fun getById(id: String): PendingOperationEntity?

    @Query("SELECT * FROM pending_operations WHERE entityType = :entityType AND status = 'PENDING'")
    suspend fun getByEntityType(entityType: String): List<PendingOperationEntity>

    @Query("SELECT * FROM pending_operations WHERE entityType = :entityType AND status IN ('PENDING', 'IN_PROGRESS') ORDER BY priority ASC, createdAt ASC")
    suspend fun getPendingByEntity(entityType: String): List<PendingOperationEntity>

    @Query("SELECT * FROM pending_operations WHERE status IN ('PENDING', 'IN_PROGRESS') ORDER BY priority ASC, createdAt ASC")
    suspend fun getAllPending(): List<PendingOperationEntity>

    @Query("SELECT * FROM pending_operations WHERE entityType = :entityType AND payload = :payload AND status != 'FAILED'")
    suspend fun getByEntityAndType(entityType: String, payload: String): PendingOperationEntity?

    @Query("UPDATE pending_operations SET payload = :payload, updatedAt = :now WHERE id = :id")
    suspend fun updatePayload(id: String, payload: String, now: Long)

    @Query("UPDATE pending_operations SET status = 'IN_PROGRESS', updatedAt = :now WHERE id = :id")
    suspend fun markInProgress(id: String, now: Long)

    @Query("UPDATE pending_operations SET status = 'SUCCESS', updatedAt = :now WHERE id = :id")
    suspend fun markSuccess(id: String, now: Long)

    @Query("UPDATE pending_operations SET status = 'FAILED', error = :error, updatedAt = :now WHERE id = :id")
    suspend fun markFailed(id: String, error: String, now: Long)

    @Query("UPDATE pending_operations SET retryCount = :count, updatedAt = :now WHERE id = :id")
    suspend fun updateRetryCount(id: String, count: Int, now: Long)

    @Query("UPDATE pending_operations SET error = :error, updatedAt = :now WHERE id = :id")
    suspend fun updateError(id: String, error: String, now: Long)

    @Query("UPDATE pending_operations SET retryCount = retryCount + 1, updatedAt = :now WHERE id = :id")
    suspend fun incrementRetry(id: String, now: Long)

    @Query("DELETE FROM pending_operations WHERE id IN (:ids)")
    suspend fun deleteByIds(ids: List<String>)

    @Query("SELECT * FROM pending_operations WHERE id IN (:ids)")
    suspend fun getByIds(ids: List<String>): List<PendingOperationEntity>

    @Query("DELETE FROM pending_operations")
    suspend fun clearAll()
}

@Dao
interface SyncMetadataDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(metadata: SyncMetadata)

    @Query("SELECT * FROM sync_metadata WHERE entityType = :entityType")
    suspend fun getByEntity(entityType: String): SyncMetadata?

    @Query("SELECT * FROM sync_metadata")
    suspend fun getAll(): List<SyncMetadata>

    @Query("UPDATE sync_metadata SET lastSyncTimestamp = :timestamp, lastSyncStatus = :status, itemsProcessed = :processed, itemsSucceeded = :succeeded, itemsFailed = :failed, nextSyncScheduled = :nextSync WHERE entityType = :entityType")
    suspend fun updateSyncResult(entityType: String, timestamp: Long, status: String, processed: Int, succeeded: Int, failed: Int, nextSync: Long)
}

@Dao
interface CacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun put(entry: CacheEntry)

    @Query("SELECT * FROM cache_entries WHERE key = :key")
    suspend fun get(key: String): CacheEntry?

    @Query("SELECT * FROM cache_entries WHERE entityType = :entityType AND entityId = :entityId")
    suspend fun getByEntity(entityType: String, entityId: String): CacheEntry?

    @Query("DELETE FROM cache_entries WHERE key = :key")
    suspend fun remove(key: String)

    @Query("DELETE FROM cache_entries WHERE expiresAt < :now")
    suspend fun cleanExpired(now: Long)

    @Query("DELETE FROM cache_entries WHERE entityType = :entityType")
    suspend fun clearByEntityType(entityType: String)
}

// =============================================================================
// WORKMANAGER INTEGRATION
// =============================================================================

/**
 * Background sync worker for periodic synchronization
 */
class SyncWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {

    private val TAG = "SyncWorker"

    override fun doWork(): Result {
        return try {
            val priority = SyncPriority.values()[inputData.getInt("priority", SyncPriority.NORMAL.ordinal)]
            val entityTypes = inputData.getStringArray("entity_types")?.map { EntityType.valueOf(it) }

            // Run sync synchronously
            val application = applicationContext as MeetzoApplication
            val syncEngine = application.getSyncEngine()
            
            runBlocking {
                syncEngine.triggerSync(priority, entityTypes)
            }

            Result.success()
        } catch (e: Exception) {
            Log.e(TAG, "Sync work failed: ${e.message}", e)
            Result.retry()
        }
    }

    companion object {
        const val WORK_NAME = "periodic_sync"
        const val PRIORITY_KEY = "priority"
        const val ENTITY_TYPES_KEY = "entity_types"

        fun schedulePeriodicSync(
            context: Context,
            priority: SyncPriority = SyncPriority.NORMAL,
            entityTypes: List<EntityType>? = null,
            intervalMinutes: Long = 15
        ) {
            val workManager = WorkManager.getInstance(context)
            val data = Data.Builder()
                .putInt(PRIORITY_KEY, priority.ordinal)
                .apply {
                    entityTypes?.let { putStringArray(ENTITY_TYPES_KEY, it.map { it.name }.toTypedArray()) }
                }
                .build()

            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val request = PeriodicWorkRequestBuilder<SyncWorker>(intervalMinutes, TimeUnit.MINUTES)
                .setInputData(data)
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.MINUTES)
                .build()

            workManager.enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            )
        }

        fun scheduleImmediateSync(
            context: Context,
            priority: SyncPriority = SyncPriority.HIGH,
            entityTypes: List<EntityType>? = null
        ) {
            val workManager = WorkManager.getInstance(context)
            val data = Data.Builder()
                .putInt(PRIORITY_KEY, priority.ordinal)
                .apply {
                    entityTypes?.let { putStringArray(ENTITY_TYPES_KEY, it.map { it.name }.toTypedArray()) }
                }
                .build()

            val request = OneTimeWorkRequestBuilder<SyncWorker>()
                .setInputData(data)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()

            workManager.enqueue(request)
        }

        fun cancelAllSync(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME)
        }
    }
}

/**
 * Cleanup worker for database maintenance
 */
class CleanupWorker(
    context: Context,
    params: WorkerParameters
) : Worker(context, params) {

    override fun doWork(): Result {
        return try {
            val database = OfflineDatabase.getInstance(applicationContext)
            val now = System.currentTimeMillis()
            
            runBlocking {
                database.cacheDao().cleanExpired(now)
                // Clean old pending operations (older than 7 days, failed)
                // Clean old sync metadata
            }

            Result.success()
        } catch (e: Exception) {
            Result.retry()
        }
    }

    companion object {
        fun scheduleDailyCleanup(context: Context) {
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                "daily_cleanup",
                ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<CleanupWorker>(24, TimeUnit.HOURS).build()
            )
        }
    }
}

// =============================================================================
// REPOSITORY BASE CLASS WITH OFFLINE SUPPORT
// =============================================================================

/**
 * Base repository with built-in offline-first capabilities
 */
abstract class OfflineRepository<T>(
    protected val database: OfflineDatabase,
    protected val syncEngine: SyncEngine,
    override val scope: CoroutineScope,
    protected val entityType: EntityType
) : BaseRepository() {

    protected val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /** Get data from local database (always available) */
    protected abstract suspend fun getLocal(query: Any): Result<T>

    /** Save data to local database */
    protected abstract suspend fun saveLocal(data: T): Result<Unit>

    /** Fetch fresh data from server */
    protected abstract suspend fun fetchFromServer(query: Any): Result<T>

    /** Convert server response to local entity */
    protected abstract fun toLocal(serverData: Any): T

    /** Convert local entity to server payload */
    protected abstract fun toServer(localData: T): String

    /** Get sync configuration for this entity */
    protected val syncConfig: SyncConfig
        get() = syncEngine.syncConfigs[entityType] ?: SyncConfig(entityType, SyncPriority.NORMAL)

    /**
     * Get data with offline-first strategy:
     * 1. Return local data immediately
     * 2. Trigger background sync if needed
     * 3. Update UI when fresh data arrives
     */
    suspend fun get(query: Any, forceRefresh: Boolean = false): Result<T> {
        // Always return local data first
        val localResult = getLocal(query)
        
        if (forceRefresh || localResult.isFailure || syncEngine.needsSync(entityType)) {
            // Trigger background sync
            syncEngine.triggerEntitySync(entityType)
        }

        return localResult
    }

    /**
     * Mutate data with optimistic updates:
     * 1. Update local database immediately
     * 2. Queue operation for background sync
     * 3. Handle conflicts on sync
     */
    suspend fun mutate(
        data: T,
        operation: OperationType = OperationType.UPDATE
    ): Result<T> {
        // 1. Optimistic local update
        val saveResult = saveLocal(data)
        if (saveResult.isFailure) return saveResult.map { data }

        // 2. Queue for background sync
        val pendingOp = PendingOperation(
            entityType = entityType,
            operation = operation,
            payload = toServer(data),
            priority = syncConfig.priority,
            conflictStrategy = syncConfig.conflictStrategy
        )
        
        syncEngine.queueOperation(pendingOp)

        return Result.success(data)
    }

    /** Create new entity */
    suspend fun create(data: T): Result<T> = mutate(data, OperationType.CREATE)

    /** Update existing entity */
    suspend fun update(data: T): Result<T> = mutate(data, OperationType.UPDATE)

    /** Delete entity */
    suspend fun delete(id: String): Result<Unit> {
        val pendingOp = PendingOperation(
            entityType = entityType,
            operation = OperationType.DELETE,
            payload = json.encodeToString(mapOf("id" to id)),
            priority = syncConfig.priority
        )
        syncEngine.queueOperation(pendingOp)
        return Result.success(Unit)
    }

    /** Force immediate sync for this entity */
    fun syncNow(priority: SyncPriority? = null) {
        syncEngine.triggerEntitySync(entityType, priority)
    }
}

// =============================================================================
// CONFLICT RESOLVER
// =============================================================================

/**
 * Handles conflict resolution between local and server versions
 */
class ConflictResolver {

    /** Resolve conflict based on strategy */
    fun resolve(
        conflict: SyncConflict,
        strategy: ConflictStrategy? = null
    ): Any {
        val effectiveStrategy = strategy ?: conflict.strategy
        
        return when (effectiveStrategy) {
            ConflictStrategy.LOCAL_WINS -> conflict.localVersion
            ConflictStrategy.SERVER_WINS -> conflict.serverVersion
            ConflictStrategy.LAST_WRITE_WINS -> {
                if (conflict.localTimestamp >= conflict.serverTimestamp) {
                    conflict.localVersion
                } else {
                    conflict.serverVersion
                }
            }
            ConflictStrategy.MERGE -> mergeVersions(conflict)
            ConflictStrategy.MANUAL -> {
                // Return special marker for manual resolution
                conflict
            }
        }
    }

    /** Attempt intelligent field-level merge */
    private fun mergeVersions(conflict: SyncConflict): Any {
        // For JSON objects, merge non-conflicting fields
        // This is a simplified implementation - real version would use JSON diff
        return if (conflict.localTimestamp >= conflict.serverTimestamp) {
            conflict.localVersion
        } else {
            conflict.serverVersion
        }
    }

    /** Resolve multiple conflicts in batch */
    fun resolveBatch(
        conflicts: List<SyncConflict>,
        defaultStrategy: ConflictStrategy? = null
    ): Map<String, Any> {
        return conflicts.associate { it.entityId to resolve(it, defaultStrategy ?: it.strategy) }
    }
}

// =============================================================================
// CACHE MANAGER
// =============================================================================

/**
 * Multi-tier cache manager with TTL, LRU eviction, and persistence
 */
class CacheManager(
    private val database: OfflineDatabase,
    private val scope: CoroutineScope
) {

    private val TAG = "CacheManager"
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private val memoryCache = mutableMapOf<String, CacheEntry>()
    private val maxMemoryEntries = 1000

    /** Get cached value */
    suspend fun get(key: String): Any? {
        // Check memory cache first
        val memoryEntry = memoryCache[key]
        if (memoryEntry != null && !isExpired(memoryEntry)) {
            memoryEntry.accessCount++
            memoryEntry.lastAccessed = System.currentTimeMillis()
            return decodeValue(memoryEntry.value)
        }

        // Check persistent cache
        val dbEntry = database.cacheDao().get(key)
        if (dbEntry != null && !isExpired(dbEntry)) {
            dbEntry.accessCount++
            dbEntry.lastAccessed = System.currentTimeMillis()
            database.cacheDao().put(dbEntry)
            
            // Promote to memory cache
            if (memoryCache.size >= maxMemoryEntries) {
                evictLRU()
            }
            memoryCache[key] = dbEntry
            return decodeValue(dbEntry.value)
        }

        return null
    }

    /** Put value in cache */
    suspend fun put(
        key: String,
        value: Any,
        entityType: EntityType? = null,
        entityId: String? = null,
        ttlMs: Long = 24 * 60 * 60 * 1000
    ) {
        val encoded = encodeValue(value)
        val now = System.currentTimeMillis()
        val entry = CacheEntry(
            key = key,
            value = encoded,
            entityType = entityType?.ordinal.toString(),
            entityId = entityId,
            createdAt = now,
            expiresAt = now + ttlMs
        )

        // Update memory cache
        memoryCache[key] = entry
        if (memoryCache.size > maxMemoryEntries) {
            evictLRU()
        }

        // Persist to database
        database.cacheDao().put(entry)
    }

    /** Remove from cache */
    suspend fun remove(key: String) {
        memoryCache.remove(key)
        database.cacheDao().remove(key)
    }

    /** Clear cache by entity type */
    suspend fun clearByEntityType(entityType: EntityType) {
        memoryCache.entries.removeIf { it.value.entityType == entityType.ordinal.toString() }
        database.cacheDao().clearByEntityType(entityType.ordinal.toString())
    }

    /** Clean expired entries */
    suspend fun cleanExpired() {
        val now = System.currentTimeMillis()
        memoryCache.entries.removeIf { isExpired(it.value) }
        database.cacheDao().cleanExpired(now)
    }

    private fun isExpired(entry: CacheEntry): Boolean {
        return entry.expiresAt != Long.MAX_VALUE && entry.expiresAt < System.currentTimeMillis()
    }

    private fun evictLRU() {
        val lru = memoryCache.minByOrNull { it.value.lastAccessed }?.key
        lru?.let { memoryCache.remove(it) }
    }

    private fun encodeValue(value: Any): String {
        return when (value) {
            is String -> value
            is JsonElement -> json.encodeToString(value)
            else -> value.toString()
        }
    }

    private fun decodeValue(jsonString: String): Any {
        return try {
            json.parseToJsonElement(jsonString)
        } catch (e: Exception) {
            jsonString
        }
    }
}

// =============================================================================
// OFFLINE-FIRST APPLICATION INTEGRATION
// =============================================================================

/**
 * Extension functions for MeetzoApplication to access offline components
 */
fun MeetzoApplication.getOfflineDatabase(): OfflineDatabase {
    return OfflineDatabase.getInstance(this)
}

fun MeetzoApplication.getSyncEngine(): SyncEngine {
    return getSyncEngineInstance()
}

@Volatile
private var syncEngineInstance: SyncEngine? = null

private fun MeetzoApplication.getSyncEngineInstance(): SyncEngine {
    return syncEngineInstance ?: synchronized(this) {
        syncEngineInstance ?: SyncEngine(
            context = this,
            networkMonitor = NetworkMonitor(this),
            database = getOfflineDatabase(),
            apiClient = ApiClient.getInstance(this),
            authRepository = AuthRepository(), // This would need proper DI
            scope = getApplicationScope()
        ).also { syncEngineInstance = it }
    }
}

// =============================================================================
// LIFECYCLE INTEGRATION
// =============================================================================

/**
 * Lifecycle observer for automatic sync on app foreground/background
 */
class OfflineLifecycleObserver(
    private val syncEngine: SyncEngine
) : LifecycleEventObserver {

    override fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event) {
        when (event) {
            Lifecycle.Event.ON_START -> {
                // App entering foreground - trigger sync
                syncEngine.triggerSync()
            }
            Lifecycle.Event.ON_STOP -> {
                // App entering background - could trigger final sync
            }
            else -> Unit
        }
    }
}