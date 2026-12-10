package online.meetzo.app.firebase

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import online.meetzo.app.R
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.PushDeviceRegisterRequest
import online.meetzo.app.ui.MainActivity
import online.meetzo.app.utils.SecureStorage

class MeetzoFirebaseMessagingService : FirebaseMessagingService() {

    companion object {
        const val TAG = "MeetzoFCM"
        const val CHANNEL_ID = "meetzo_default"
        const val CHANNEL_MESSAGES_ID = "meetzo-messages"
        const val CHANNEL_NAME = "Meetzo Notifications"
        const val CHANNEL_MESSAGES_NAME = "Meetzo Messages"
        const val CHANNEL_DESCRIPTION = "Notifications for matches, messages, calls, and updates"

        fun ensureNotificationChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val defaultChannel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = CHANNEL_DESCRIPTION
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 250, 250, 250)
            }
            val messagesChannel = NotificationChannel(
                CHANNEL_MESSAGES_ID,
                CHANNEL_MESSAGES_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "Real-time chat messages and call alerts"
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 250, 250, 250)
            }
            manager.createNotificationChannel(defaultChannel)
            manager.createNotificationChannel(messagesChannel)
        }

        fun showLocalNotification(
            context: Context,
            title: String,
            body: String,
            matchId: String? = null,
            url: String? = null,
            notificationId: Int = (System.currentTimeMillis() % Int.MAX_VALUE).toInt()
        ) {
            ensureNotificationChannels(context)
            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                if (!matchId.isNullOrBlank()) {
                    action = "OPEN_CHAT"
                    putExtra("matchId", matchId)
                } else if (!url.isNullOrBlank()) {
                    action = Intent.ACTION_VIEW
                    data = android.net.Uri.parse(url)
                }
            }
            val pendingIntent = PendingIntent.getActivity(
                context,
                notificationId,
                intent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val notification = NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setContentIntent(pendingIntent)
                .setColor(context.getColor(R.color.primary))
                .build()
            try {
                NotificationManagerCompat.from(context).notify(notificationId, notification)
            } catch (e: SecurityException) {
                Log.w(TAG, "Local notification permission missing: ${e.message}")
            }
        }
    }

    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "Refreshed FCM token")
        SecureStorage.getInstanceOrNull()?.setFcmToken(token)
        registerTokenIfAuthenticated(token)
    }

    private fun registerTokenIfAuthenticated(token: String) {
        val storage = SecureStorage.getInstanceOrNull() ?: return
        if (!storage.hasValidSession() || token.length < 20) return
        serviceScope.launch {
            runCatching {
                ApiClient.getInstance(applicationContext)
                    .notificationsApi()
                    .registerPushDevice(
                        PushDeviceRegisterRequest(
                            kind = "fcm",
                            platform = "android",
                            token = token
                        )
                    )
            }.onFailure {
                Log.w(TAG, "Failed to sync FCM token: ${it.message}")
            }
        }
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        if (remoteMessage.data.isNotEmpty()) {
            handleDataMessage(remoteMessage.data)
        } else {
            remoteMessage.notification?.let {
                sendNotification(it.title ?: "Meetzo", it.body ?: "", remoteMessage.data)
            }
        }
    }

    private fun handleDataMessage(data: Map<String, String>) {
        val type = data["type"] ?: data["kind"] ?: "general"
        val title = data["title"]
        val body = data["body"]
        when (type) {
            "match" -> {
                val matchName = data["matchName"] ?: data["name"] ?: "Someone"
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_MATCH"
                    putExtra("matchId", data["matchId"].orEmpty())
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: "New match", body ?: "You matched with $matchName!", data, intent)
            }
            "message", "chat" -> {
                val matchId = data["matchId"].orEmpty()
                val senderName = data["senderName"] ?: data["name"] ?: "Someone"
                val content = data["content"] ?: body ?: "New message"
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_CHAT"
                    putExtra("matchId", matchId)
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: senderName, content, data, intent)
            }
            "call" -> {
                val matchId = data["matchId"].orEmpty()
                val callerName = data["callerName"] ?: data["name"] ?: "Incoming call"
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_CHAT"
                    putExtra("matchId", matchId)
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: callerName, body ?: "Incoming call on Meetzo", data, intent)
            }
            "gift" -> {
                val giftName = data["giftName"] ?: "a gift"
                val senderName = data["senderName"] ?: "Someone"
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_GIFTS"
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: "New gift", body ?: "$senderName sent you $giftName", data, intent)
            }
            "event" -> {
                val eventTitle = data["eventTitle"] ?: "Event"
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_EVENTS"
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: "Event reminder", body ?: "$eventTitle is starting soon", data, intent)
            }
            "safety" -> {
                val intent = Intent(this, MainActivity::class.java).apply {
                    action = "OPEN_SAFETY"
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                sendNotification(title ?: "Safety Alert", body ?: "Check your safety notifications", data, intent)
            }
            else -> {
                val url = data["url"] ?: data["actionUrl"]
                val intent = Intent(this, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    if (!url.isNullOrBlank()) {
                        this.data = android.net.Uri.parse(url)
                        this.action = Intent.ACTION_VIEW
                    }
                }
                sendNotification(title ?: "Meetzo", body ?: "You have a new notification", data, intent)
            }
        }
    }

    private fun sendNotification(
        title: String,
        body: String,
        data: Map<String, String>,
        intent: Intent? = null
    ) {
        createNotificationChannel()
        val notificationIntent = intent ?: Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        data.forEach { (key, value) -> notificationIntent.putExtra(key, value) }

        val pendingIntent = PendingIntent.getActivity(
            this,
            System.currentTimeMillis().toInt(),
            notificationIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setContentIntent(pendingIntent)
            .setColor(getColor(R.color.primary))
            .build()

        try {
            NotificationManagerCompat.from(this)
                .notify(System.currentTimeMillis().toInt(), notification)
        } catch (e: SecurityException) {
            Log.w(TAG, "Notification permission missing: ${e.message}")
        }
    }

    private fun createNotificationChannel() {
        ensureNotificationChannels(this)
    }
}
