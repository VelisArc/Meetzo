package online.meetzo.app.ads

import android.app.Activity
import android.content.Context
import android.util.Log
import com.google.android.libraries.ads.mobile.sdk.MobileAds
import com.google.android.libraries.ads.mobile.sdk.initialization.InitializationConfig
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.UserMessagingPlatform
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import online.meetzo.app.BuildConfig

/** Collects ad consent before initializing the ads SDK or requesting an ad. */
object AdsConsentManager {
    private const val TAG = "MeetzoAds"

    private val lock = Any()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var consentRequestStarted = false
    private var sdkInitializationStarted = false
    private var consentInformation: ConsentInformation? = null

    private val _canRequestAds = MutableStateFlow(false)
    val canRequestAds: StateFlow<Boolean> = _canRequestAds.asStateFlow()

    private val _adsSdkReady = MutableStateFlow(false)
    val adsSdkReady: StateFlow<Boolean> = _adsSdkReady.asStateFlow()

    private val _privacyOptionsRequired = MutableStateFlow(false)
    val privacyOptionsRequired: StateFlow<Boolean> = _privacyOptionsRequired.asStateFlow()

    fun requestConsent(activity: Activity) {
        if (BuildConfig.ADMOB_APP_ID.isBlank() || BuildConfig.ADMOB_BANNER_AD_UNIT_ID.isBlank()) return

        synchronized(lock) {
            if (consentRequestStarted) return
            consentRequestStarted = true
        }

        val info = UserMessagingPlatform.getConsentInformation(activity)
        consentInformation = info
        info.requestConsentInfoUpdate(
            activity,
            ConsentRequestParameters.Builder().build(),
            {
                publishPrivacyOptionsRequirement(info)
                UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity) { formError ->
                    formError?.let { Log.w(TAG, "Consent form unavailable: ${it.message}") }
                    publishPrivacyOptionsRequirement(info)
                    updateAdRequestState(activity.applicationContext, info)
                }
            },
            { requestError ->
                Log.w(TAG, "Consent info update failed: ${requestError.message}")
                publishPrivacyOptionsRequirement(info)
                updateAdRequestState(activity.applicationContext, info)
            }
        )
    }

    fun showPrivacyOptionsForm(activity: Activity) {
        val info = consentInformation
            ?: UserMessagingPlatform.getConsentInformation(activity).also { consentInformation = it }

        UserMessagingPlatform.showPrivacyOptionsForm(activity) { formError ->
            formError?.let { Log.w(TAG, "Privacy options form unavailable: ${it.message}") }
            publishPrivacyOptionsRequirement(info)
            updateAdRequestState(activity.applicationContext, info)
        }
    }

    private fun publishPrivacyOptionsRequirement(info: ConsentInformation) {
        _privacyOptionsRequired.value = info.privacyOptionsRequirementStatus ==
            ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED
    }

    private fun updateAdRequestState(context: Context, info: ConsentInformation) {
        val allowed = info.canRequestAds()
        _canRequestAds.value = allowed
        if (allowed) initializeAdsSdk(context)
    }

    private fun initializeAdsSdk(context: Context) {
        synchronized(lock) {
            if (sdkInitializationStarted) return
            sdkInitializationStarted = true
        }

        scope.launch {
            try {
                MobileAds.initialize(
                    context.applicationContext,
                    InitializationConfig.Builder(BuildConfig.ADMOB_APP_ID).build()
                ) {
                    _adsSdkReady.value = true
                }
            } catch (error: Exception) {
                Log.w(TAG, "Google Mobile Ads initialization failed", error)
            }
        }
    }
}
