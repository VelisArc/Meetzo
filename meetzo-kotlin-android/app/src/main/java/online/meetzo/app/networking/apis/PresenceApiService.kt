package online.meetzo.app.networking.apis

import kotlinx.serialization.json.JsonElement

import retrofit2.Response
import retrofit2.http.*

/**
 * Real-time Presence API Service
 * Manages user online/offline status, typing indicators, activity tracking
 */
interface PresenceApiService {

    /**
     * Get own presence
     */
    @GET("/api/presence/me")
    suspend fun getMyPresence(): Response<PresenceResponse>

    /**
     * Update own presence
     */
    @PATCH("/api/presence/me")
    suspend fun updateMyPresence(
        @Body updates: PresenceUpdateRequest
    ): Response<PresenceResponse>

    /**
     * Get presence for multiple users
     */
    @POST("/api/presence/bulk")
    suspend fun getBulkPresence(
        @Body request: BulkPresenceRequest
    ): Response<BulkPresenceResponse>

    /**
     * Get specific user's presence
     */
    @GET("/api/presence/{uid}")
    suspend fun getUserPresence(
        @Path("uid") uid: String
    ): Response<PresenceResponse>

    /**
     * Start typing indicator
     */
    @POST("/api/presence/typing/start")
    suspend fun startTyping(
        @Body request: TypingStartRequest
    ): Response<OkResponse>

    /**
     * Stop typing indicator
     */
    @POST("/api/presence/typing/stop")
    suspend fun stopTyping(
        @Body request: TypingStopRequest
    ): Response<OkResponse>

    /**
     * Get typing indicators for a match
     */
    @GET("/api/presence/typing/{matchId}")
    suspend fun getTypingIndicators(
        @Path("matchId") matchId: String
    ): Response<TypingIndicatorsResponse>

    /**
     * Subscribe to presence updates
     */
    @POST("/api/presence/subscribe")
    suspend fun subscribeToPresence(
        @Body request: SubscribeRequest
    ): Response<OkResponse>

    /**
     * Unsubscribe from presence updates
     */
    @DELETE("/api/presence/subscribe/{targetUid}")
    suspend fun unsubscribeFromPresence(
        @Path("targetUid") targetUid: String
    ): Response<OkResponse>

    /**
     * Get subscriptions
     */
    @GET("/api/presence/subscriptions")
    suspend fun getSubscriptions(): Response<SubscriptionsResponse>

    /**
     * Get presence configuration
     */
    @GET("/api/presence/config")
    suspend fun getPresenceConfig(): Response<PresenceConfigResponse>

    /**
     * Update presence configuration
     */
    @PATCH("/api/presence/config")
    suspend fun updatePresenceConfig(
        @Body updates: PresenceConfigUpdate
    ): Response<PresenceConfigResponse>

    /**
     * Record activity event
     */
    @POST("/api/presence/activity")
    suspend fun recordActivity(
        @Body event: ActivityEventRequest
    ): Response<OkResponse>

    /**
     * Get activity history
     */
    @GET("/api/presence/activity")
    suspend fun getActivity(
        @Query("limit") limit: Int = 100
    ): Response<ActivityHistoryResponse>

    /**
     * Get activity analytics
     */
    @GET("/api/presence/analytics")
    suspend fun getActivityAnalytics(
        @Query("days") days: Int = 7
    ): Response<ActivityAnalyticsResponse>

    /**
     * Get active sessions
     */
    @GET("/api/presence/sessions")
    suspend fun getSessions(): Response<SessionsResponse>

    /**
     * Revoke session
     */
    @DELETE("/api/presence/sessions/{sessionId}")
    suspend fun revokeSession(
        @Path("sessionId") sessionId: String
    ): Response<OkResponse>
}

data class PresenceUpdateRequest(
    val status: String? = null, // "online" | "away" | "busy" | "offline" | "invisible"
    val platform: String? = null, // "web" | "android" | "ios"
    val deviceId: String? = null,
    val appVersion: String? = null,
    val customStatus: String? = null,
    val showOnline: Boolean? = null
)

data class BulkPresenceRequest(
    val uids: List<String>
)

data class BulkPresenceResponse(
    val presences: Map<String, UserPresence>
)

data class TypingStartRequest(
    val matchId: String
)

data class TypingStopRequest(
    val matchId: String
)

data class TypingIndicatorsResponse(
    val typing: List<TypingIndicator>
)


data class SubscriptionsResponse(
    val subscriptions: List<Subscription>
)

data class Subscription(
    val targetUid: String,
    val notifyOnOnline: Boolean,
    val notifyOnOffline: Boolean,
    val notifyOnTyping: Boolean
)

data class PresenceConfigUpdate(
    val showOnlineStatus: Boolean? = null,
    val showLastSeen: Boolean? = null,
    val showTypingIndicator: Boolean? = null,
    val autoAwayMinutes: Int? = null,
    val busyModeEnabled: Boolean? = null,
    val invisibleMode: Boolean? = null
)

data class PresenceConfigResponse(
    val config: PresenceConfig
)

data class ActivityEventRequest(
    val eventType: String, // "app_open" | "app_close" | "screen_view" | "swipe" | "match" | "message" | "call_start" | "call_end"
    val metadata: Map<String, JsonElement>? = null,
    val platform: String, // "web" | "android" | "ios"
    val deviceId: String,
    val sessionId: String
)

data class ActivityHistoryResponse(
    val activity: List<ActivityEvent>
)

data class ActivityAnalyticsResponse(
    val analytics: ActivityAnalytics
)

data class SessionsResponse(
    val sessions: List<SessionInfo>
)


data class PresenceResponse(
    val presence: UserPresence
)

// Re-export models from PresenceModels.kt
typealias UserPresence = online.meetzo.app.model.PresenceModels.UserPresence
typealias PresenceConfig = online.meetzo.app.model.PresenceModels.PresenceConfig
typealias TypingIndicator = online.meetzo.app.model.PresenceModels.TypingIndicator
typealias ActivityEvent = online.meetzo.app.model.PresenceModels.ActivityEvent
typealias ActivityAnalytics = online.meetzo.app.model.PresenceModels.ActivityAnalytics
typealias SessionInfo = online.meetzo.app.model.PresenceModels.SessionInfo
