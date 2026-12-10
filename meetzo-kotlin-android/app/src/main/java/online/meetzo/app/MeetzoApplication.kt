package online.meetzo.app

import android.app.Application
import android.util.Log
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.decode.VideoFrameDecoder
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import dagger.hilt.android.HiltAndroidApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import online.meetzo.app.firebase.MeetzoFirebaseMessagingService
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.ui.theme.ThemeState
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.DeviceInfo
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.utils.SecureStorage

/**
 * Application entry point. Initializes process-wide services before any
 * activity or repository is created.
 */
@HiltAndroidApp
class MeetzoApplication : Application(), ImageLoaderFactory {

    companion object {
        const val TAG = "MeetzoApplication"

        @Volatile
        private var instance: MeetzoApplication? = null

        fun getInstance(): MeetzoApplication {
            return instance ?: throw IllegalStateException("Application not initialized")
        }

        fun getInstanceOrNull(): MeetzoApplication? = instance
    }

    private val applicationScope = CoroutineScope(Dispatchers.Default + SupervisorJob())

    override fun onCreate() {
        super.onCreate()
        instance = this

        SecureStorage.init(this)
        DeviceInfo.initialize(this)
        I18nManager.init(this)
        ThemeState.update(AppPreferences(this).themeMode)
        MeetzoFirebaseMessagingService.ensureNotificationChannels(this)
        initializeFirebase()
        fetchAndCacheFcmToken()

        Log.d(TAG, "Meetzo Application created")
    }

    private fun initializeFirebase() {
        try {
            if (FirebaseApp.getApps(this).isNotEmpty()) return

            val apiKey = BuildConfig.FIREBASE_API_KEY
            val appId = BuildConfig.FIREBASE_APP_ID
            val projectId = BuildConfig.FIREBASE_PROJECT_ID
            val senderId = BuildConfig.FIREBASE_SENDER_ID
            if (apiKey.isBlank() || appId.isBlank() || projectId.isBlank() || senderId.isBlank()) {
                Log.i(TAG, "Firebase config is absent; push notifications are unavailable in this build")
                return
            }

            val options = com.google.firebase.FirebaseOptions.Builder()
                .setApiKey(apiKey)
                .setApplicationId(appId)
                .setProjectId(projectId)
                .setGcmSenderId(senderId)
                .build()
            FirebaseApp.initializeApp(this, options)
            Log.d(TAG, "Firebase initialized")
        } catch (e: Exception) {
            Log.w(TAG, "Firebase initialization failed: ${e.message}")
        }
    }

    private fun fetchAndCacheFcmToken() {
        runCatching {
            if (FirebaseApp.getApps(this).isEmpty()) return
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (token.isNotBlank() && token.length >= 20) {
                    SecureStorage.getInstanceOrNull()?.setFcmToken(token)
                }
            }
        }.onFailure {
            Log.w(TAG, "Unable to fetch FCM token: ${it.message}")
        }
    }

    fun getApplicationScope(): CoroutineScope = applicationScope

    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient { ApiClient.getInstance(this).okHttpClient }
            .components {
                add(VideoFrameDecoder.Factory())
            }
            .crossfade(true)
            .build()
    }

    override fun onTerminate() {
        super.onTerminate()
        applicationScope.cancel()
        instance = null
    }
}
