package online.meetzo.app.data.entities

import androidx.room.Entity
import androidx.room.PrimaryKey
import kotlinx.serialization.Serializable

@Entity(tableName = "profiles")
@Serializable
data class ProfileEntity(
    @PrimaryKey
    val uid: String,
    val email: String? = null,
    val name: String? = null,
    val displayName: String? = null,
    val bio: String? = null,
    val age: Int? = null,
    val gender: String? = null,
    val interestedIn: String = "[]", // JSON array
    val location: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val photos: String = "[]", // JSON array
    val prompts: String = "[]", // JSON array
    val verified: Boolean = false,
    val premium: Boolean = false,
    val premiumTier: String? = null,
    val online: Boolean = false,
    val lastSeen: String? = null,
    val createdAt: String? = null,
    val interests: String = "[]", // JSON array
    val education: String? = null,
    val occupation: String? = null,
    val height: Int? = null,
    val drinking: String? = null,
    val smoking: String? = null,
    val exercise: String? = null,
    val relationshipType: String? = null,
    val zodiacSign: String? = null,
    val politics: String? = null,
    val religion: String? = null,
    val languages: String = "[]", // JSON array
    val pets: String? = null,
    val children: String? = null,
    val covidVaccinated: Boolean? = null,
    val profileCompleteness: Int = 0,
    val spotlightActive: Boolean = false,
    val spotlightEndsAt: String? = null,
    val updatedAt: Long = System.currentTimeMillis()
)