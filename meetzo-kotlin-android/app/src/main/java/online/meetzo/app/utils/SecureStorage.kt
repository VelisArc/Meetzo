package online.meetzo.app.utils

import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.util.*
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Secure storage for sensitive data using EncryptedSharedPreferences
 * and additional AES-GCM encryption for tokens.
 */
class SecureStorage private constructor(private val context: Context) {
    
    companion object {
        const val TAG = "SecureStorage"
        private const val PREFS_NAME = "meetzo_secure_prefs"
        private const val FALLBACK_PREFS_NAME = "meetzo_fallback_prefs"
        
        @Volatile
        private var INSTANCE: SecureStorage? = null
        
        fun init(context: Context) {
            INSTANCE = SecureStorage(context.applicationContext)
        }
        
        fun getInstance(): SecureStorage {
            return INSTANCE ?: throw IllegalStateException("SecureStorage not initialized. Call init() first.")
        }
        
        fun getInstanceOrNull(): SecureStorage? = INSTANCE
    }
    
    // EncryptedSharedPreferences for general secure storage
    private val transientDeviceId = UUID.randomUUID().toString()
    private val encryptedPrefs: SharedPreferences? by lazy {
        // Old releases stored the AES key and tokens together in ordinary
        // preferences. Erase that fallback rather than restoring an unsafe session.
        try {
            check(context.getSharedPreferences(FALLBACK_PREFS_NAME, Context.MODE_PRIVATE)
                .edit().clear().commit()) { "Unable to remove insecure legacy data" }
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            runCatching { clearLegacyTokens() }
            Log.e(TAG, "Secure storage unavailable; sign-in will require working Android Keystore")
            null
        }
    }
    
    private fun requireEncryptedPrefs(): SharedPreferences =
        encryptedPrefs ?: throw SecurityException("Secure storage unavailable. Please restart the app and try again.")

    // Additional AES-GCM encryption for tokens (double encryption)
    private fun tokenEncryptionKey(): SecretKeySpec = SecretKeySpec(getOrCreateTokenEncryptionKey(), "AES")

    @Synchronized
    private fun getOrCreateTokenEncryptionKey(): ByteArray {
        val prefs = requireEncryptedPrefs()
        val keyString = prefs.getString("token_encryption_key", null)
        return if (keyString != null) {
            Base64.decode(keyString, Base64.NO_WRAP)
        } else {
            val key = ByteArray(32)
            java.security.SecureRandom().nextBytes(key)
            val encoded = Base64.encodeToString(key, Base64.NO_WRAP)
            check(prefs.edit().putString("token_encryption_key", encoded).commit()) { "Could not store token encryption key" }
            key
        }
    }
    
    // Token keys
    private val KEY_ACCESS_TOKEN = "access_token"
    private val KEY_REFRESH_TOKEN = "refresh_token"
    private val KEY_TOKEN_EXPIRY = "token_expiry"
    private val KEY_DEVICE_ID = "device_id"
    private val KEY_USER_ID = "user_id"
    private val KEY_USER_EMAIL = "user_email"
    private val KEY_USER_NAME = "user_name"
    private val KEY_BIOMETRIC_ENABLED = "biometric_enabled"
    private val KEY_LAST_SYNC = "last_sync"
    private val KEY_FCM_TOKEN = "fcm_token"
    private val KEY_APP_LOCK_ENABLED = "app_lock_enabled"

    // Legacy keys for migration
    private val LEGACY_ACCESS_TOKEN = "meetzo.accessToken"
    private val LEGACY_REFRESH_TOKEN = "meetzo.refreshToken"
    
    /**
     * Encrypt a string using AES-GCM
     */
    private fun encrypt(plainText: String): String {
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val iv = ByteArray(12)
            java.security.SecureRandom().nextBytes(iv)
            val spec = GCMParameterSpec(128, iv)
            cipher.init(Cipher.ENCRYPT_MODE, tokenEncryptionKey(), spec)
            val cipherText = cipher.doFinal(plainText.toByteArray(Charsets.UTF_8))
            // Prepend IV to ciphertext
            val result = ByteArray(iv.size + cipherText.size)
            System.arraycopy(iv, 0, result, 0, iv.size)
            System.arraycopy(cipherText, 0, result, iv.size, cipherText.size)
            Base64.encodeToString(result, Base64.NO_WRAP)
        } catch (e: Exception) {
            Log.e(TAG, "Encryption failed: ${e.message}")
            throw SecurityException("Failed to encrypt data", e)
        }
    }
    
    /**
     * Decrypt a string using AES-GCM
     */
    private fun decrypt(encryptedText: String): String {
        return try {
            val data = Base64.decode(encryptedText, Base64.NO_WRAP)
            val iv = data.copyOfRange(0, 12)
            val cipherText = data.copyOfRange(12, data.size)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            val spec = GCMParameterSpec(128, iv)
            cipher.init(Cipher.DECRYPT_MODE, tokenEncryptionKey(), spec)
            val plainText = cipher.doFinal(cipherText)
            String(plainText, Charsets.UTF_8)
        } catch (e: Exception) {
            Log.e(TAG, "Decryption failed: ${e.message}")
            throw SecurityException("Failed to decrypt data", e)
        }
    }
    
    // ==================== Token Management ====================
    
    fun getAccessToken(): String? {
        val prefs = encryptedPrefs ?: return null
        val encrypted = runCatching { prefs.getString(KEY_ACCESS_TOKEN, null) }.getOrElse { return null }
        return if (encrypted != null) {
            try {
                decrypt(encrypted)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to decrypt access token, clearing only access token: ${e.message}")
                prefs.edit().remove(KEY_ACCESS_TOKEN).apply()
                null
            }
        } else {
            runCatching { migrateLegacyTokens() }.getOrNull()
        }
    }
    
    fun getRefreshToken(): String? {
        val encrypted = runCatching { encryptedPrefs?.getString(KEY_REFRESH_TOKEN, null) }.getOrElse { return null }
        return if (encrypted != null) {
            try {
                decrypt(encrypted)
            } catch (e: Exception) {
                Log.w(TAG, "Failed to decrypt refresh token, clearing: ${e.message}")
                clearTokens()
                null
            }
        } else {
            null
        }
    }
    
    fun setTokens(accessToken: String?, refreshToken: String?) {
        val editor = requireEncryptedPrefs().edit()
        accessToken?.let { editor.putString(KEY_ACCESS_TOKEN, encrypt(it)) }
        refreshToken?.let { editor.putString(KEY_REFRESH_TOKEN, encrypt(it)) }
        check(editor.commit()) { "Could not save session tokens" }
    }
    
    fun setAccessToken(token: String) {
        check(requireEncryptedPrefs().edit().putString(KEY_ACCESS_TOKEN, encrypt(token)).commit()) { "Could not save access token" }
    }
    
    fun setRefreshToken(token: String) {
        check(requireEncryptedPrefs().edit().putString(KEY_REFRESH_TOKEN, encrypt(token)).commit()) { "Could not save refresh token" }
    }
    
    fun getTokenExpiry(): Long {
        return encryptedPrefs?.getLong(KEY_TOKEN_EXPIRY, 0) ?: 0
    }
    
    fun setTokenExpiry(expiry: Long) {
        encryptedPrefs?.edit()?.putLong(KEY_TOKEN_EXPIRY, expiry)?.apply()
    }
    
    fun clearTokens() {
        encryptedPrefs?.edit()
            ?.remove(KEY_ACCESS_TOKEN)
            ?.remove(KEY_REFRESH_TOKEN)
            ?.remove(KEY_TOKEN_EXPIRY)
            ?.apply()
        runCatching { clearLegacyTokens() }
    }
    
    fun hasValidSession(): Boolean {
        val accessToken = getAccessToken()
        val refreshToken = getRefreshToken()
        return (accessToken != null || refreshToken != null)
    }
    
    // ==================== Device ID ====================
    
    fun getDeviceId(): String {
        val prefs = encryptedPrefs ?: return transientDeviceId
        val id = prefs.getString(KEY_DEVICE_ID, null)
        if (id != null && id.length in 8..128) return id
        
        val newId = transientDeviceId
        prefs.edit().putString(KEY_DEVICE_ID, newId).apply()
        return newId
    }
    
    // ==================== User ID ====================
    
    fun getUserId(): String? {
        return encryptedPrefs?.getString(KEY_USER_ID, null)
    }
    
    fun setUserId(userId: String?) {
        userId?.let { encryptedPrefs?.edit()?.putString(KEY_USER_ID, it)?.apply() }
            ?: encryptedPrefs?.edit()?.remove(KEY_USER_ID)?.apply()
    }

    fun setUserProfileSummary(email: String?, name: String?) {
        val editor = encryptedPrefs?.edit() ?: return
        if (email.isNullOrBlank()) editor.remove(KEY_USER_EMAIL) else editor.putString(KEY_USER_EMAIL, email)
        if (name.isNullOrBlank()) editor.remove(KEY_USER_NAME) else editor.putString(KEY_USER_NAME, name)
        editor.apply()
    }

    fun getUserEmail(): String? = encryptedPrefs?.getString(KEY_USER_EMAIL, null)

    fun getUserName(): String? = encryptedPrefs?.getString(KEY_USER_NAME, null)
    
    // ==================== Biometric ====================
    
    fun isBiometricEnabled(): Boolean {
        return encryptedPrefs?.getBoolean(KEY_BIOMETRIC_ENABLED, false) ?: false
    }
    
    fun setBiometricEnabled(enabled: Boolean) {
        encryptedPrefs?.edit()?.putBoolean(KEY_BIOMETRIC_ENABLED, enabled)?.apply()
    }
    
    // ==================== App Lock ====================
    
    fun isAppLockEnabled(): Boolean {
        return encryptedPrefs?.getBoolean(KEY_APP_LOCK_ENABLED, false) ?: true
    }
    
    fun setAppLockEnabled(enabled: Boolean) {
        encryptedPrefs?.edit()?.putBoolean(KEY_APP_LOCK_ENABLED, enabled)?.apply()
    }
    
    // ==================== Last Sync ====================
    
    fun getLastSync(): Long {
        return encryptedPrefs?.getLong(KEY_LAST_SYNC, 0) ?: 0
    }
    
    fun setLastSync(timestamp: Long) {
        encryptedPrefs?.edit()?.putLong(KEY_LAST_SYNC, timestamp)?.apply()
    }
    
    // ==================== FCM Token ====================
    
    fun getFcmToken(): String? {
        return encryptedPrefs?.getString(KEY_FCM_TOKEN, null)
    }
    
    fun setFcmToken(token: String?) {
        token?.let { encryptedPrefs?.edit()?.putString(KEY_FCM_TOKEN, it)?.apply() }
            ?: encryptedPrefs?.edit()?.remove(KEY_FCM_TOKEN)?.apply()
    }
    
    // ==================== Legacy Migration ====================
    
    private fun clearLegacyTokens() {
        context.getSharedPreferences("meetzo_prefs", Context.MODE_PRIVATE).edit()
            .remove(LEGACY_ACCESS_TOKEN).remove(LEGACY_REFRESH_TOKEN).commit()
    }

    private fun migrateLegacyTokens(): String? {
        val legacyPrefs = context.getSharedPreferences("meetzo_prefs", Context.MODE_PRIVATE)
        
        val legacyAccess = legacyPrefs.getString(LEGACY_ACCESS_TOKEN, null)
        val legacyRefresh = legacyPrefs.getString(LEGACY_REFRESH_TOKEN, null)
        
        if (legacyAccess != null || legacyRefresh != null) {
            Log.i(TAG, "Migrating legacy tokens...")
            setTokens(legacyAccess, legacyRefresh)
            legacyPrefs.edit()
                .remove(LEGACY_ACCESS_TOKEN)
                .remove(LEGACY_REFRESH_TOKEN)
                .apply()
        }
        return legacyAccess
    }
    
    // ==================== Clear All ====================
    
    fun clearAll() {
        encryptedPrefs?.edit()?.clear()?.apply()
        context.getSharedPreferences(FALLBACK_PREFS_NAME, Context.MODE_PRIVATE).edit().clear().commit()
        context.getSharedPreferences("meetzo_prefs", Context.MODE_PRIVATE).edit().clear().commit()
    }
    
}
