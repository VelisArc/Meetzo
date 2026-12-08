package online.meetzo.app.data.entities

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.ColumnInfo

/**
 * Durable plaintext chat outbox record.
 * Every outgoing message is persisted here BEFORE any WebSocket/network send,
 * matching the Meetzo plaintext chat contract.
 */
@Entity(
    tableName = "chat_outbox",
    indices = [Index(value = ["matchId"]), Index(value = ["createdAtMs"])]
)
data class OutboxMessageEntity(
    @PrimaryKey
    val clientMessageId: String,
    val matchId: String,
    @ColumnInfo(defaultValue = "''")
    val senderUid: String = "",
    val targetUid: String,
    val content: String,
    val replyTo: String? = null,
    val status: String = "pending", // pending, sending, failed
    val retryCount: Int = 0,
    val createdAtMs: Long = System.currentTimeMillis(),
    val lastError: String? = null
)
