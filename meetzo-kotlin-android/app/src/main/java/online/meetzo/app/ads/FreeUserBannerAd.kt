package online.meetzo.app.ads

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.util.Log
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.android.libraries.ads.mobile.sdk.banner.AdSize
import com.google.android.libraries.ads.mobile.sdk.banner.AdView
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAd
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAdRequest
import com.google.android.libraries.ads.mobile.sdk.common.AdLoadCallback
import com.google.android.libraries.ads.mobile.sdk.common.LoadAdError
import online.meetzo.app.BuildConfig

@Composable
fun FreeUserBannerAd(modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val activity = context.findActivity() ?: return
    val adUnitId = BuildConfig.ADMOB_BANNER_AD_UNIT_ID
    if (adUnitId.isBlank()) return

    val screenWidthDp = LocalConfiguration.current.screenWidthDp.coerceAtLeast(1)
    val adSize = remember(activity, screenWidthDp) {
        AdSize.getLargeAnchoredAdaptiveBannerAdSize(activity, screenWidthDp)
    }
    val adView = remember(activity, adUnitId, adSize) { AdView(activity) }
    var loaded by remember(adView) { mutableStateOf(false) }

    DisposableEffect(adView) {
        var active = true
        adView.loadAd(
            BannerAdRequest.Builder(adUnitId, adSize).build(),
            object : AdLoadCallback<BannerAd> {
                override fun onAdLoaded(ad: BannerAd) {
                    if (active) loaded = true
                }

                override fun onAdFailedToLoad(adError: LoadAdError) {
                    if (active) loaded = false
                    if (BuildConfig.DEBUG) Log.d("MeetzoAds", "Banner not available: ${adError.message}")
                }
            }
        )
        onDispose {
            active = false
            adView.destroy()
        }
    }

    if (loaded) {
        Box(
            modifier = modifier.fillMaxWidth().padding(vertical = 4.dp),
            contentAlignment = Alignment.Center
        ) {
            AndroidView(modifier = Modifier.wrapContentSize(), factory = { adView })
        }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
