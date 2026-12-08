package online.meetzo.app.utils

import android.content.Context
import android.os.Build
import android.provider.Settings
import online.meetzo.app.MeetzoApplication
import java.util.UUID

/**
 * Device and platform information for API headers and analytics.
 */
object DeviceInfo {

    @Volatile
    private var appContext: Context? = null

    fun initialize(context: Context) {
        appContext = context.applicationContext
    }

    fun getClientPlatform(): String = "android"

    fun isNativePlatform(): Boolean = true

    fun getPlatform(): String = "android"

    fun getDeviceId(): String {
        val storage = SecureStorage.getInstanceOrNull()
        if (storage != null) return storage.getDeviceId()

        val context = appContext ?: MeetzoApplication.getInstanceOrNull() ?: return UUID.randomUUID().toString()
        val prefs = context.getSharedPreferences("meetzo_prefs", Context.MODE_PRIVATE)
        val existing = prefs.getString("meetzo.device.id", null)
        if (existing != null && existing.length in 8..128) return existing

        val newId = UUID.randomUUID().toString()
        prefs.edit().putString("meetzo.device.id", newId).apply()
        return newId
    }

    fun getDeviceModel(): String = "${Build.MANUFACTURER} ${Build.MODEL}"

    fun getAndroidVersion(): String = Build.VERSION.RELEASE

    fun getAndroidSdk(): Int = Build.VERSION.SDK_INT

    fun getAppVersion(): String {
        return try {
            val context = appContext ?: MeetzoApplication.getInstance()
            context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "unknown"
        } catch (e: Exception) {
            "unknown"
        }
    }

    fun getAppVersionCode(): Long {
        return try {
            val context = appContext ?: MeetzoApplication.getInstance()
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
        } catch (e: Exception) {
            0L
        }
    }

    fun getUniqueDeviceId(): String {
        return try {
            val context = appContext ?: MeetzoApplication.getInstance()
            Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
                ?: UUID.randomUUID().toString()
        } catch (e: Exception) {
            UUID.randomUUID().toString()
        }
    }
}
