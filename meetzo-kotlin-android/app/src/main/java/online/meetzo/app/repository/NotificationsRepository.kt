package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Notifications & Push Devices matching `meetzo-server/src/server/notifications.ts`.
 */
@Singleton
class NotificationsRepository @Inject constructor() : BaseRepository() {

    private val api: NotificationsApiService = apiClient.notificationsApi()

    private val _notifications = MutableLiveData<List<NotificationDto>>(emptyList())
    val notifications: LiveData<List<NotificationDto>> = _notifications

    private val _unreadCount = MutableLiveData(0)
    val unreadCount: LiveData<Int> = _unreadCount

    private val _claimableRewards = MutableLiveData(0)
    val claimableRewards: LiveData<Int> = _claimableRewards

    suspend fun notificationRevision(): String? =
        safeApiCall("Failed to check notification changes") { api.getNotificationRevision() }
            .dataOrNull?.nextCursor

    suspend fun loadNotifications(
        category: String? = null,
        unreadOnly: Boolean? = null,
        cursor: String? = null
    ): Result<NotificationsResponse> =
        safeApiCall("Failed to load notifications") {
            api.getNotifications(
                category = category,
                unread = if (unreadOnly == true) "1" else null,
                cursor = cursor
            )
        }.onSuccess { resp ->
            val list = resp.resolvedItems
            if (cursor == null) {
                _notifications.postValue(list)
            } else {
                _notifications.postValue((_notifications.value.orEmpty() + list).distinctBy { it.id })
            }
            _unreadCount.postValue(resp.unreadCount)
        }

    suspend fun loadUnreadCount(): Result<Int> =
        safeApiCall("Failed to load unread count") { api.getUnreadCount() }
            .onSuccess {
                _unreadCount.postValue(it.resolvedCount)
                _claimableRewards.postValue(it.resolvedClaimableRewards)
            }
            .map { it.resolvedCount }

    suspend fun markAsRead(id: String): Result<Unit> {
        val result = safeApiCall("Failed to mark read") { api.markAsRead(id) }
        result.onSuccess { res ->
                val now = java.time.Instant.now().toString()
                _notifications.postValue(_notifications.value.orEmpty().map {
                    if (it.id == id) it.copy(readAt = it.readAt ?: now) else it
                })
                res.unreadCount?.let { _unreadCount.postValue(it) }
            }
        if (result.isSuccess && result.dataOrNull?.unreadCount == null) loadUnreadCount()
        return result.map { Unit }
    }

    suspend fun markAsSeen(id: String): Result<Unit> =
        safeUnitCall("Failed to mark seen") { api.markAsSeen(id) }

    suspend fun markAllAsRead(): Result<Unit> =
        safeApiCall("Failed to mark all read") { api.markAllAsRead() }
            .onSuccess {
                val now = java.time.Instant.now().toString()
                _notifications.postValue(_notifications.value.orEmpty().map { it.copy(readAt = it.readAt ?: now) })
                _unreadCount.postValue(0)
            }.map { }

    suspend fun archiveNotification(id: String): Result<Unit> =
        safeApiCall("Failed to archive") { api.archiveNotification(id) }
            .onSuccess { res ->
                _notifications.postValue(_notifications.value.orEmpty().filterNot { it.id == id })
                res.unreadCount?.let { _unreadCount.postValue(it) }
            }.map { }

    suspend fun deleteNotification(id: String): Result<Unit> =
        safeApiCall("Failed to delete") { api.deleteNotification(id) }
            .onSuccess { res ->
                _notifications.postValue(_notifications.value.orEmpty().filterNot { it.id == id })
                res.unreadCount?.let { _unreadCount.postValue(it) }
            }.map { }

    suspend fun deleteSelected(ids: List<String>): Result<Unit> =
        safeApiCall("Failed to delete selected") {
            api.deleteSelected(DeleteSelectedNotificationsRequest(ids))
        }.onSuccess { res ->
            val idSet = ids.toSet()
            _notifications.postValue(_notifications.value.orEmpty().filterNot { it.id in idSet })
            res.unreadCount?.let { _unreadCount.postValue(it) }
        }.map { }

    suspend fun deleteAllNotifications(): Result<Unit> =
        safeUnitCall("Failed to clear notifications") { api.deleteAllNotifications() }
            .onSuccess {
                _notifications.postValue(emptyList())
                _unreadCount.postValue(0)
            }

    suspend fun getPreferences(): Result<NotificationPreferencesResponse> =
        safeApiCall("Failed to load preferences") { api.getPreferences() }

    suspend fun updatePreferences(req: NotificationPreferencesUpdateRequest): Result<NotificationPreferencesResponse> =
        safeApiCall("Failed to save preferences") { api.updatePreferences(req) }

    suspend fun getPushDevices(): Result<List<PushDeviceDto>> =
        safeApiCall("Failed to load push devices") { api.getPushDevices() }.map { it.devices }

    suspend fun registerPushToken(token: String): Result<Unit> =
        safeUnitCall("Failed to register push device") {
            api.registerPushDevice(PushDeviceRegisterRequest(kind = "fcm", platform = "android", token = token))
        }

    suspend fun removePushDevice(id: String): Result<Unit> =
        safeUnitCall("Failed to remove device") { api.removePushDevice(id) }

    suspend fun sendTestPush(): Result<PushTestResponse> =
        safeApiCall("Test push failed") { api.sendTestPush() }
}
