package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object PresenceModels {

/**
 * Real-time Presence Models
 * Data classes for user presence, typing indicators, activity tracking
 */

@Serializable
data class UserPresence(
    val uid: String,
    val status: String, // "online" | "away" | "busy" | "offline" | "invisible"
    val lastActive: String,
    val platform: String, // "web" | "android" | "ios"
    val deviceId: String,
    val appVersion: String,
    val isTyping: Boolean,
    val typingInMatch: String? = null,
    val customStatus: String? = null,
    val showOnline: Boolean,
    val updatedAt: String
)

@Serializable
data class PresenceConfig(
    val uid: String,
    val showOnlineStatus: Boolean,
    val showLastSeen: Boolean,
    val showTypingIndicator: Boolean,
    val autoAwayMinutes: Int,
    val busyModeEnabled: Boolean,
    val invisibleMode: Boolean,
    val updatedAt: String
)

@Serializable
data class TypingIndicator(
    val matchId: String,
    val userId: String,
    val userName: String,
    val startedAt: String,
    val expiresAt: String
)

@Serializable
data class ActivityEvent(
    val uid: String,
    val eventType: String, // "app_open" | "app_close" | "screen_view" | "swipe" | "match" | "message" | "call_start" | "call_end"
    val timestamp: String,
    val metadata: Map<String, JsonElement>? = null,
    val platform: String, // "web" | "android" | "ios"
    val deviceId: String,
    val sessionId: String
)

@Serializable
data class ActivityAnalytics(
    val dailyActive: List<Int>,
    val eventsByType: Map<String, Int>,
    val sessionCount: Int,
    val avgSessionDuration: Double,
    val peakHours: List<Int>
)

@Serializable
data class SessionInfo(
    val sessionId: String,
    val platform: String,
    val deviceId: String,
    val connectedAt: String
)

@Serializable
data class Subscription(
    val targetUid: String,
    val notifyOnOnline: Boolean,
    val notifyOnOffline: Boolean,
    val notifyOnTyping: Boolean,
    val subscribedAt: String
)
}
