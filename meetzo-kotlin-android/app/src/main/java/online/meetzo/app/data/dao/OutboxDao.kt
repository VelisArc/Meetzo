package online.meetzo.app.data.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import kotlinx.coroutines.flow.Flow
import online.meetzo.app.data.entities.OutboxMessageEntity

@Dao
interface OutboxDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entry: OutboxMessageEntity)

    @Query("SELECT * FROM chat_outbox WHERE matchId = :matchId AND senderUid = :senderUid ORDER BY createdAtMs ASC")
    fun observeForMatch(matchId: String, senderUid: String): Flow<List<OutboxMessageEntity>>

    @Query("SELECT * FROM chat_outbox WHERE senderUid = :senderUid ORDER BY createdAtMs ASC")
    suspend fun getAllPending(senderUid: String): List<OutboxMessageEntity>

    @Query("SELECT * FROM chat_outbox ORDER BY createdAtMs ASC")
    suspend fun getAllPendingLegacy(): List<OutboxMessageEntity>

    @Query("SELECT * FROM chat_outbox WHERE matchId = :matchId AND senderUid = :senderUid ORDER BY createdAtMs ASC")
    suspend fun getForMatch(matchId: String, senderUid: String): List<OutboxMessageEntity>

    @Query("SELECT * FROM chat_outbox WHERE clientMessageId = :id AND senderUid = :senderUid LIMIT 1")
    suspend fun getById(id: String, senderUid: String): OutboxMessageEntity?

    @Query("UPDATE chat_outbox SET status = 'sending', lastError = NULL WHERE clientMessageId = :id AND senderUid = :senderUid")
    suspend fun markSending(id: String, senderUid: String)

    @Query("UPDATE chat_outbox SET status = :status, retryCount = retryCount + 1, lastError = :error WHERE clientMessageId = :id")
    suspend fun markFailed(id: String, status: String = "failed", error: String? = null)

    @Query("DELETE FROM chat_outbox WHERE clientMessageId = :id")
    suspend fun deleteById(id: String)

    @Query("DELETE FROM chat_outbox WHERE matchId = :matchId")
    suspend fun deleteForMatch(matchId: String)
}
