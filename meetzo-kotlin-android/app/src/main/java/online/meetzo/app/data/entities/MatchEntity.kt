package online.meetzo.app.data.entities

import androidx.room.Entity
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

@Entity(tableName = "matches")
@Serializable
data class MatchEntity(
    @PrimaryKey
    val id: String,
    val userUid: String,
    val userName: String,
    val userAge: Int? = null,
    val userPhotos: String = "[]", // JSON array
    val userPrompts: String = "[]", // JSON array
    val userInterests: String = "[]", // JSON array
    val userVerified: Boolean = false,
    val userPremium: Boolean = false,
    val userOnline: Boolean = false,
    val userLastSeen: String? = null,
    val userBio: String? = null,
    val userLocation: String? = null,
    val compatibility: Int? = null,
    val relationshipDepth: String = "{}", // JSON object
    val sharedInterests: String = "[]", // JSON array
    val icebreakersUsed: Int = 0,
    val createdAt: String? = null,
    val lastMessageAt: String? = null,
    val unreadCount: Int = 0,
    val updatedAt: Long = System.currentTimeMillis()
)