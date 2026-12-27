package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Notifications & Push Device API endpoints matching
 * `meetzo-server/src/server/notifications.ts` & `api.ts`.
 */
interface NotificationsApiService {

    @GET("api/sync")
    suspend fun getNotificationRevision(
        @Query("clientId") clientId: String = "android-notification-view",
        @Query("entityTypes") entityTypes: String = "notification",
        @Query("cursor") cursor: String = "latest"
    ): Response<NotificationRevisionResponse>

    @GET("api/notifications")
    @Headers("Content-Type: application/json")
    suspend fun getNotifications(
        @Query("limit") limit: Int = 40,
        @Query("cursor") cursor: String? = null,
        @Query("category") category: String? = null,
        @Query("unread") unread: String? = null
    ): Response<NotificationsResponse>

    @GET("api/notifications/unread-count")
    @Headers("Content-Type: application/json")
    suspend fun getUnreadCount(): Response<UnreadCountResponse>

    @POST("api/notifications/{id}/read")
    @Headers("Content-Type: application/json")
    suspend fun markAsRead(@Path("id") notificationId: String): Response<NotificationActionResponse>

    @POST("api/notifications/{id}/seen")
    @Headers("Content-Type: application/json")
    suspend fun markAsSeen(@Path("id") notificationId: String): Response<NotificationActionResponse>

    @POST("api/notifications/{id}/archive")
    @Headers("Content-Type: application/json")
    suspend fun archiveNotification(@Path("id") notificationId: String): Response<NotificationActionResponse>

    @POST("api/notifications/read-all")
    @Headers("Content-Type: application/json")
    suspend fun markAllAsRead(@Body body: Map<String, String> = emptyMap()): Response<NotificationActionResponse>

    @DELETE("api/notifications/{id}")
    @Headers("Content-Type: application/json")
    suspend fun deleteNotification(@Path("id") notificationId: String): Response<NotificationActionResponse>

    @POST("api/notifications/delete-selected")
    @Headers("Content-Type: application/json")
    suspend fun deleteSelected(@Body request: DeleteSelectedNotificationsRequest): Response<NotificationActionResponse>

    @POST("api/notifications/delete-all")
    @Headers("Content-Type: application/json")
    suspend fun deleteAllNotifications(@Body request: DeleteAllNotificationsRequest = DeleteAllNotificationsRequest()): Response<NotificationActionResponse>

    @GET("api/notifications/preferences")
    @Headers("Content-Type: application/json")
    suspend fun getPreferences(): Response<NotificationPreferencesResponse>

    @PUT("api/notifications/preferences")
    @Headers("Content-Type: application/json")
    suspend fun updatePreferences(@Body request: NotificationPreferencesUpdateRequest): Response<NotificationPreferencesResponse>

    // Push devices (api.ts)
    @GET("api/push/devices")
    @Headers("Content-Type: application/json")
    suspend fun getPushDevices(): Response<PushDevicesResponse>

    @POST("api/push/devices")
    @Headers("Content-Type: application/json")
    suspend fun registerPushDevice(@Body request: PushDeviceRegisterRequest): Response<OkResponse>

    @DELETE("api/push/devices/{id}")
    @Headers("Content-Type: application/json")
    suspend fun removePushDevice(@Path("id") id: String): Response<OkResponse>

    @POST("api/push/test")
    @Headers("Content-Type: application/json")
    suspend fun sendTestPush(): Response<PushTestResponse>
}

@Serializable
data class NotificationRevisionResponse(val nextCursor: String? = null)

@Serializable
data class NotificationDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "system",
    @SerialName("kind") val kind: String = "",
    @SerialName("priority") val priority: Int = 0,
    @SerialName("title") val title: String = "",
    @SerialName("body") val body: String = "",
    @SerialName("url") val url: String = "/notifications",
    @SerialName("imageUrl") val imageUrl: String? = null,
    @SerialName("actorUid") val actorUid: String? = null,
    @SerialName("actorName") val actorName: String? = null,
    @SerialName("actorPhoto") val actorPhoto: String? = null,
    @SerialName("actorVerified") val actorVerified: Boolean = false,
    @SerialName("entityType") val entityType: String? = null,
    @SerialName("entityId") val entityId: String? = null,
    @SerialName("data") val data: Map<String, JsonElement> = emptyMap(),
    @SerialName("isOfficial") val isOfficialFlag: Boolean = false,
    @SerialName("readAt") val readAt: String? = null,
    @SerialName("seenAt") val seenAt: String? = null,
    @SerialName("archivedAt") val archivedAt: String? = null,
    @SerialName("createdAt") val createdAt: String = ""
) {
    val isRead: Boolean get() = !readAt.isNullOrBlank()
    val isArchived: Boolean get() = !archivedAt.isNullOrBlank()
    val avatarUrl: String? get() = actorPhoto?.takeIf { it.isNotBlank() } ?: imageUrl?.takeIf { it.isNotBlank() }
    val isOfficial: Boolean
        get() = isOfficialFlag || priority >= 5 || category in OFFICIAL_NOTIFICATION_CATEGORIES ||
            kind == "broadcast" || kind.startsWith("company_") ||
            data["official"]?.toString()?.trim('"') == "true" ||
            data["highlight"]?.toString()?.trim('"') == "true"

    companion object {
        private val OFFICIAL_NOTIFICATION_CATEGORIES = setOf(
            "announcement",
            "system_broadcast",
            "company_trial_offer",
            "company_trial_unlocked",
            "company_deletion_scheduled",
            "company_reactivated",
            "feedback_reply"
        )
    }
}

@Serializable
data class NotificationsResponse(
    @SerialName("items") val items: List<NotificationDto> = emptyList(),
    @SerialName("notifications") val notifications: List<NotificationDto> = emptyList(),
    @SerialName("nextCursor") val nextCursor: String? = null,
    @SerialName("unreadCount") val unreadCount: Int = 0
) {
    val resolvedItems: List<NotificationDto> get() = items.ifEmpty { notifications }
}

@Serializable
data class NotificationActionResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("unreadCount") val unreadCount: Int? = null
)

@Serializable
data class UnreadCountResponse(
    @SerialName("total") val total: Int = 0,
    @SerialName("count") val count: Int = 0,
    @SerialName("unreadCount") val unreadCount: Int = 0,
    @SerialName("claimableRewards") val claimableRewards: Int = 0,
    @SerialName("menuTotal") val menuTotal: Int = 0,
    @SerialName("byCategory") val byCategory: Map<String, Int> = emptyMap()
) {
    val resolvedCount: Int get() = maxOf(total, maxOf(count, unreadCount))
    val resolvedClaimableRewards: Int get() = claimableRewards.coerceAtLeast(0)
    val resolvedMenuTotal: Int get() = if (menuTotal > 0) menuTotal else resolvedCount + resolvedClaimableRewards
}

@Serializable
data class DeleteSelectedNotificationsRequest(
    @SerialName("ids") val ids: List<String>
)

@Serializable
data class DeleteAllNotificationsRequest(
    @SerialName("category") val category: String? = null,
    @SerialName("archived") val archived: Boolean? = null,
    @SerialName("unread") val unread: Boolean? = null
)

@Serializable
data class NotificationPreferencesResponse(
    @SerialName("inApp") val inApp: Map<String, Boolean> = emptyMap(),
    @SerialName("push") val push: Map<String, Boolean> = emptyMap(),
    @SerialName("email") val email: Map<String, Boolean> = emptyMap(),
    @SerialName("digestFrequency") val digestFrequency: String = "off",
    @SerialName("digestHour") val digestHour: Int = 9,
    @SerialName("updatedAt") val updatedAt: String? = null
)

@Serializable
data class NotificationPreferencesUpdateRequest(
    @SerialName("inApp") val inApp: Map<String, Boolean>? = null,
    @SerialName("push") val push: Map<String, Boolean>? = null,
    @SerialName("email") val email: Map<String, Boolean>? = null,
    @SerialName("digestFrequency") val digestFrequency: String? = null,
    @SerialName("digestHour") val digestHour: Int? = null
)

@Serializable
data class PushDeviceDto(
    @SerialName("id") val id: String = "",
    @SerialName("kind") val kind: String = "fcm",
    @SerialName("platform") val platform: String = "android",
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("last_seen_at") val lastSeenAt: String = ""
)

@Serializable
data class PushDevicesResponse(
    @SerialName("devices") val devices: List<PushDeviceDto> = emptyList()
)

@Serializable
data class PushDeviceRegisterRequest(
    @SerialName("kind") val kind: String = "fcm",
    @SerialName("platform") val platform: String = "android",
    @SerialName("token") val token: String
)

@Serializable
data class PushTestResponse(
    @SerialName("deliveredFcmCount") val deliveredFcmCount: Int = 0,
    @SerialName("deliveredWebCount") val deliveredWebCount: Int = 0
)
