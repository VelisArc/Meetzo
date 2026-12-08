package online.meetzo.app.data.entities

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

@Entity(
    tableName = "messages",
    indices = [
        Index(value = ["matchId"]),
        Index(value = ["senderUid"]),
        Index(value = ["createdAt"])
    ]
)
@Serializable
data class MessageEntity(
    @PrimaryKey
    val id: String,
    val matchId: String,
    val senderUid: String,
    val senderName: String? = null,
    val senderPhoto: String? = null,
    val content: String,
    val type: String = "text", // text, image, video, audio, location, contact, icebreaker, gift, system
    val mediaId: String? = null,
    val mediaUrl: String? = null,
    val mediaThumbnailUrl: String? = null,
    val mediaType: String? = null,
    val mediaWidth: Int? = null,
    val mediaHeight: Int? = null,
    val mediaDuration: Double? = null,
    val replyTo: String? = null,
    val reactions: String = "{}", // JSON map
    val pinned: Boolean = false,
    val edited: Boolean = false,
    val editedAt: String? = null,
    val deleted: Boolean = false,
    val readBy: String = "[]", // JSON array
    val deliveredTo: String = "[]", // JSON array
    val tempId: String? = null,
    val createdAt: String,
    val updatedAt: String? = null
)