package online.meetzo.app.offline

import android.util.Log
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.data.database.AppDatabase
import online.meetzo.app.data.entities.OutboxMessageEntity
import java.util.concurrent.TimeUnit

/**
 * Migration utility to move from legacy Outbox to new Offline-First architecture
 */
class LegacyOutboxMigration(
    private val legacyDb: AppDatabase,
    private val offlineDb: OfflineDatabase,
    private val scope: CoroutineScope
) {

    private val TAG = "LegacyOutboxMigration"
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    /**
     * Migrate all pending outbox operations to new pending operations table
     */
    suspend fun migrate(): MigrationResult {
        return withContext(Dispatchers.IO) {
            val outboxDao = legacyDb.outboxDao()
            val pendingOpsDao = offlineDb.pendingOperationsDao()
            
            val legacyOperations = outboxDao.getAllPendingLegacy()
            var migrated = 0
            var failed = 0
            val errors = mutableListOf<String>()

            for (legacyOp in legacyOperations) {
                try {
                    val pendingOp = convertLegacyOperation(legacyOp)
                    pendingOpsDao.insert(pendingOp)
                    
                    // Remove migrated legacy outbox row
                    outboxDao.deleteById(legacyOp.clientMessageId)
                    migrated++
                } catch (e: Exception) {
                    failed++
                    errors.add("Failed to migrate ${legacyOp.clientMessageId}: ${e.message}")
                    Log.e(TAG, "Migration failed for ${legacyOp.clientMessageId}", e)
                }
            }

            MigrationResult(migrated, failed, errors)
        }
    }

    /**
     * Convert legacy outbox operation to new pending operation
     */
    private fun convertLegacyOperation(legacyOp: OutboxMessageEntity): PendingOperationEntity {
        val entityType = EntityType.MESSAGES
        val operationType = OperationType.CREATE
        val priority = determinePriority(entityType)
        val conflictStrategy = determineConflictStrategy(entityType)
        val payloadJson = json.encodeToString(
            mapOf(
                "clientMessageId" to legacyOp.clientMessageId,
                "matchId" to legacyOp.matchId,
                "senderUid" to legacyOp.senderUid,
                "targetUid" to legacyOp.targetUid,
                "content" to legacyOp.content,
                "replyTo" to (legacyOp.replyTo ?: "")
            )
        )

        return PendingOperationEntity(
            id = legacyOp.clientMessageId,
            entityType = entityType.name,
            operation = operationType.name,
            payload = payloadJson,
            priority = priority.ordinal,
            retryCount = legacyOp.retryCount,
            maxRetries = 5,
            createdAt = legacyOp.createdAtMs,
            updatedAt = System.currentTimeMillis(),
            status = SyncStatus.PENDING.name,
            error = legacyOp.lastError,
            dependsOn = "[]",
            conflictStrategy = conflictStrategy.ordinal
        )
    }

    private fun mapLegacyActionToEntityType(action: String): EntityType {
        return when (action) {
            "create_profile", "update_profile" -> EntityType.USER_PROFILE
            "create_match", "update_match" -> EntityType.MATCHES
            "send_message", "mark_read" -> EntityType.MESSAGES
            "create_like" -> EntityType.LIKES
            "create_swipe" -> EntityType.SWIPES
            "create_notification" -> EntityType.NOTIFICATIONS
            "update_preferences" -> EntityType.PREFERENCES
            "update_settings" -> EntityType.SETTINGS
            "create_moment" -> EntityType.MOMENTS
            "create_event" -> EntityType.EVENTS
            "send_gift" -> EntityType.GIFTS
            "create_purchase" -> EntityType.PURCHASES
            else -> EntityType.USER_PROFILE // Default fallback
        }
    }

    private fun mapLegacyActionToOperationType(action: String): OperationType {
        return when (action) {
            "create_profile", "create_match", "send_message", "create_like",
            "create_swipe", "create_notification", "create_moment", "create_event",
            "send_gift", "create_purchase" -> OperationType.CREATE
            "update_profile", "update_match", "mark_read", "update_preferences",
            "update_settings" -> OperationType.UPDATE
            else -> OperationType.UPDATE
        }
    }

    private fun determinePriority(entityType: EntityType): SyncPriority {
        return when (entityType) {
            EntityType.USER_PROFILE, EntityType.MATCHES, EntityType.MESSAGES -> SyncPriority.HIGH
            EntityType.LIKES, EntityType.SWIPES, EntityType.NOTIFICATIONS,
            EntityType.GIFTS, EntityType.PURCHASES -> SyncPriority.NORMAL
            EntityType.PREFERENCES, EntityType.SETTINGS, EntityType.MOMENTS,
            EntityType.EVENTS -> SyncPriority.LOW
            else -> SyncPriority.NORMAL
        }
    }

    private fun determineConflictStrategy(entityType: EntityType): ConflictStrategy {
        return when (entityType) {
            EntityType.MESSAGES -> ConflictStrategy.SERVER_WINS
            EntityType.LIKES, EntityType.SWIPES, EntityType.PURCHASES -> ConflictStrategy.SERVER_WINS
            EntityType.PREFERENCES, EntityType.SETTINGS -> ConflictStrategy.LOCAL_WINS
            else -> ConflictStrategy.LAST_WRITE_WINS
        }
    }

    /**
     * Run migration on app startup if needed
     */
    fun runIfNeeded() {
        scope.launch {
            val prefs = MeetzoApplication.getInstance().getSharedPreferences("migration_prefs", 0)
            val hasMigrated = prefs.getBoolean("legacy_outbox_migrated", false)
            
            if (!hasMigrated) {
                Log.i(TAG, "Starting legacy outbox migration...")
                val result = migrate()
                
                Log.i(TAG, "Migration complete: ${result.migrated} migrated, ${result.failed} failed")
                if (result.errors.isNotEmpty()) {
                    result.errors.forEach { Log.e(TAG, it) }
                }
                
                prefs.edit().putBoolean("legacy_outbox_migrated", true).apply()
            }
        }
    }
}

data class MigrationResult(
    val migrated: Int,
    val failed: Int,
    val errors: List<String>
)

/**
 * Lifecycle observer to trigger migration on app start
 */
class MigrationLifecycleObserver(
    private val migration: LegacyOutboxMigration
) : LifecycleEventObserver {

    override fun onStateChanged(source: LifecycleOwner, event: Lifecycle.Event) {
        if (event == Lifecycle.Event.ON_CREATE) {
            migration.runIfNeeded()
        }
    }
}