package online.meetzo.app.auth

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Base64
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.NoCredentialException
import androidx.lifecycle.lifecycleScope
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import kotlinx.coroutines.launch
import online.meetzo.app.BuildConfig
import online.meetzo.app.R
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Locale

/**
 * Native Google sign-in using Android Credential Manager.
 * Returns Google's ID token without creating a Firebase Auth session; the token
 * is sent to `POST /api/auth/google/native` for Meetzo backend JWKS verification.
 */
class GoogleSignInHelper(
    private val activity: ComponentActivity,
    private val webClientId: String = resolveClientId(activity)
) {
    companion object {
        const val TAG = "GoogleSignInHelper"
        private const val PKCE_PREFS = "meetzo_oauth_pkce"
        private const val KEY_VERIFIER = "code_verifier"
        private const val KEY_CREATED_AT = "created_at"

        private fun resolveClientId(activity: ComponentActivity): String {
            val buildCfg = BuildConfig.GOOGLE_WEB_CLIENT_ID.trim()
            if (buildCfg.endsWith(".apps.googleusercontent.com")) return buildCfg
            return runCatching {
                val resVal = activity.getString(R.string.default_web_client_id).trim()
                if (resVal.endsWith(".apps.googleusercontent.com")) resVal else ""
            }.getOrDefault("")
        }

        fun consumePendingPkceVerifier(context: Context): String? {
            val prefs = context.getSharedPreferences(PKCE_PREFS, Context.MODE_PRIVATE)
            val verifier = prefs.getString(KEY_VERIFIER, null)
            val createdAt = prefs.getLong(KEY_CREATED_AT, 0L)
            prefs.edit().clear().apply()
            if (verifier.isNullOrBlank()) return null
            if (System.currentTimeMillis() - createdAt > 10 * 60_000L) return null
            return verifier
        }

        fun startBrowserGoogleOAuth(context: Context) {
            val random = ByteArray(48)
            SecureRandom().nextBytes(random)
            val verifier = Base64.encodeToString(
                random,
                Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
            )
            val digest = MessageDigest.getInstance("SHA-256")
                .digest(verifier.toByteArray(Charsets.US_ASCII))
            val challenge = Base64.encodeToString(
                digest,
                Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
            )
            context.getSharedPreferences(PKCE_PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_VERIFIER, verifier)
                .putLong(KEY_CREATED_AT, System.currentTimeMillis())
                .apply()

            val apiBase = BuildConfig.API_URL.trimEnd('/')
            val authUrl = "$apiBase/api/auth/google?native=1&code_challenge=${Uri.encode(challenge)}"
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(authUrl)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
    }

    private val credentialManager = CredentialManager.create(activity)

    fun beginGoogleSignIn(callback: GoogleSignInCallback) {
        if (webClientId.isBlank() || !webClientId.endsWith(".apps.googleusercontent.com")) {
            callback.onError(IllegalStateException("Google web client ID is not configured"))
            return
        }

        activity.lifecycleScope.launch {
            try {
                val signInWithGoogleOption = GetSignInWithGoogleOption.Builder(webClientId).build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(signInWithGoogleOption)
                    .build()

                val result = try {
                    credentialManager.getCredential(context = activity, request = request)
                } catch (noCred: NoCredentialException) {
                    val googleIdOption = GetGoogleIdOption.Builder()
                        .setFilterByAuthorizedAccounts(false)
                        .setServerClientId(webClientId)
                        .setAutoSelectEnabled(false)
                        .build()
                    val fallbackReq = GetCredentialRequest.Builder()
                        .addCredentialOption(googleIdOption)
                        .build()
                    credentialManager.getCredential(context = activity, request = fallbackReq)
                }

                val credential = result.credential
                if (credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleIdToken = GoogleIdTokenCredential.createFrom(credential.data)
                    val token = googleIdToken.idToken
                    if (token.isBlank()) {
                        callback.onError(IllegalStateException("Google returned an empty ID token"))
                    } else {
                        callback.onSignInSuccess(token)
                    }
                } else {
                    callback.onError(IllegalStateException("Unexpected credential type: ${credential.type}"))
                }
            } catch (_: GetCredentialCancellationException) {
                callback.onSignInCancelled()
            } catch (e: NoCredentialException) {
                Log.w(TAG, "NoCredentialException: ${e.message}")
                callback.onError(IllegalStateException("No Google credential returned on this device (${e.message ?: "NoCredential"}). You can continue with Google via browser instead."))
            } catch (e: GetCredentialException) {
                val kind = e.javaClass.simpleName
                val detail = e.errorMessage?.toString() ?: e.message ?: kind
                Log.e(TAG, "Credential Manager error [$kind]: $detail")
                val friendly = when {
                    kind.lowercase(Locale.ROOT).contains("providerconfiguration") ->
                        "Google Credential Manager is not available or misconfigured ($detail). Try Google Browser sign-in."
                    else -> "Google sign-in failed ($kind: $detail)"
                }
                callback.onError(IllegalStateException(friendly, e))
            } catch (e: Exception) {
                Log.e(TAG, "Google sign-in failed: ${e.message}", e)
                callback.onError(e)
            }
        }
    }

    fun signOut(callback: () -> Unit) {
        clearCredentialState(callback)
    }

    fun clearCredentialState(callback: () -> Unit) {
        activity.lifecycleScope.launch {
            runCatching {
                credentialManager.clearCredentialState(ClearCredentialStateRequest())
            }
            callback()
        }
    }
}

interface GoogleSignInCallback {
    fun onSignInSuccess(idToken: String)
    fun onSignInCancelled()
    fun onError(error: Exception)
}
