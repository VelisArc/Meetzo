package online.meetzo.app.utils

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat
import com.google.android.gms.common.api.ResolvableApiException
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.LocationSettingsRequest
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.coroutines.resume
import kotlin.math.roundToInt

enum class GpsErrorCode {
    UNSUPPORTED,
    PERMISSION,
    GPS_OFF,
    LOW_ACCURACY,
    TIMEOUT,
    UNAVAILABLE
}

class GpsException(
    val code: GpsErrorCode,
    override val message: String,
    val accuracyMeters: Int? = null,
    val resolvable: ResolvableApiException? = null
) : Exception(message)

data class GpsFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Int,
    val timestampMs: Long
)

data class GeoAddress(
    val city: String = "",
    val state: String = "",
    val country: String = "",
    val displayName: String = "",
    val countryCode: String = ""
)

/**
 * High-precision GPS helper matching `meetzo-mobile/src/lib/geo.ts`.
 * Distinguishes missing location permissions from device GPS toggled OFF,
 * rejects coarse (> 1000m) fixes, and reverse-geocodes coordinates.
 */
object GeoHelper {

    const val MAX_ACCURACY_METERS = 1000
    const val PINPOINT_ACCURACY_METERS = 100

    private val geoHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .build()
    }

    fun hasLocationPermission(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    fun isDeviceLocationEnabled(context: Context): Boolean {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
        return runCatching {
            manager.isLocationEnabled
        }.getOrElse {
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        }
    }

    fun formatAccuracy(meters: Int): String {
        return if (meters >= 1000) {
            val km = meters / 1000.0
            if (km >= 10) "${km.roundToInt()} km" else String.format("%.1f km", km)
        } else {
            "$meters m"
        }
    }

    fun formatDistance(distanceKm: Double?, unit: String = AppPreferences.UNIT_KM): String? {
        if (distanceKm == null || !distanceKm.isFinite()) return null
        return if (unit == AppPreferences.UNIT_MI) {
            val miles = (distanceKm * 0.621371).roundToInt().coerceAtLeast(1)
            "$miles mi away"
        } else {
            val km = distanceKm.roundToInt().coerceAtLeast(1)
            "$km km away"
        }
    }

    @SuppressLint("MissingPermission")
    suspend fun getAccuratePosition(context: Context, timeoutMs: Long = 20_000L): Result<GpsFix> = withContext(Dispatchers.Main) {
        if (!hasLocationPermission(context)) {
            return@withContext Result.failure(
                GpsException(
                    GpsErrorCode.PERMISSION,
                    "Location permission denied. Please allow location access in settings."
                )
            )
        }

        if (!isDeviceLocationEnabled(context)) {
            return@withContext Result.failure(
                GpsException(
                    GpsErrorCode.GPS_OFF,
                    "Device GPS / Location is turned OFF. Please turn ON Location in Quick Settings."
                )
            )
        }

        // Check Play Services LocationSettings so we surface ResolvableApiException if GPS hardware is off
        val locationRequest = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1500L)
            .setMinUpdateDistanceMeters(0f)
            .build()
        val settingsRequest = LocationSettingsRequest.Builder()
            .addLocationRequest(locationRequest)
            .setAlwaysShow(true)
            .build()

        val settingsCheck = runCatching {
            suspendCancellableCoroutine<Result<Unit>> { cont ->
                LocationServices.getSettingsClient(context)
                    .checkLocationSettings(settingsRequest)
                    .addOnSuccessListener { if (cont.isActive) cont.resume(Result.success(Unit)) }
                    .addOnFailureListener { err -> if (cont.isActive) cont.resume(Result.failure(err)) }
            }
        }.getOrElse { Result.failure(it) }

        if (settingsCheck.isFailure) {
            val err = settingsCheck.exceptionOrNull()
            if (err is ResolvableApiException) {
                return@withContext Result.failure(
                    GpsException(
                        GpsErrorCode.GPS_OFF,
                        "Device GPS / Location is turned OFF. Please enable Location.",
                        resolvable = err
                    )
                )
            }
        }

        val fusedClient = LocationServices.getFusedLocationProviderClient(context)
        val location: Location? = withTimeoutOrNull(timeoutMs) {
            suspendCancellableCoroutine<Location?> { cont ->
                val cts = CancellationTokenSource()
                cont.invokeOnCancellation { cts.cancel() }
                fusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
                    .addOnSuccessListener { loc ->
                        if (cont.isActive) cont.resume(loc)
                    }
                    .addOnFailureListener {
                        if (cont.isActive) cont.resume(null)
                    }
            }
        }

        if (location == null) {
            return@withContext Result.failure(
                GpsException(
                    GpsErrorCode.TIMEOUT,
                    "GPS signal timed out. Please step near a window or turn on High Accuracy GPS."
                )
            )
        }

        val accuracy = if (location.hasAccuracy()) location.accuracy.roundToInt() else Int.MAX_VALUE
        if (accuracy > MAX_ACCURACY_METERS) {
            return@withContext Result.failure(
                GpsException(
                    GpsErrorCode.LOW_ACCURACY,
                    "Location accuracy is too low (${formatAccuracy(accuracy)}). Please turn ON GPS for precision under 1 km.",
                    accuracyMeters = accuracy
                )
            )
        }

        Result.success(
            GpsFix(
                latitude = location.latitude,
                longitude = location.longitude,
                accuracyMeters = accuracy,
                timestampMs = location.time
            )
        )
    }

    suspend fun reverseGeocode(lat: Double, lng: Double, requireCountry: Boolean = false): GeoAddress? = withContext(Dispatchers.IO) {
        // 1. BigDataCloud Client API
        runCatching {
            val req = Request.Builder()
                .url("https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=$lat&longitude=$lng&localityLanguage=en")
                .build()
            geoHttpClient.newCall(req).execute().use { res ->
                if (res.isSuccessful) {
                    val body = res.body?.string().orEmpty()
                    val json = JSONObject(body)
                    val city = json.optString("city").ifBlank {
                        json.optString("locality").ifBlank { json.optString("principalSubdivision") }
                    }
                    val country = json.optString("countryName")
                    val countryCode = json.optString("countryCode")
                    val state = json.optString("principalSubdivision")
                    if (country.isNotBlank() || countryCode.isNotBlank() || (!requireCountry && city.isNotBlank())) {
                        return@withContext GeoAddress(
                            city = city,
                            state = state,
                            country = country,
                            displayName = listOf(city, state, country).filter { it.isNotBlank() }.joinToString(", "),
                            countryCode = countryCode
                        )
                    }
                }
            }
        }

        // 2. OpenStreetMap Nominatim fallback
        runCatching {
            val req = Request.Builder()
                .url("https://nominatim.openstreetmap.org/reverse?lat=$lat&lon=$lng&format=json&accept-language=en")
                .header("Accept", "application/json")
                .header("User-Agent", "MeetzoAndroid/2.33.2")
                .build()
            geoHttpClient.newCall(req).execute().use { res ->
                if (res.isSuccessful) {
                    val json = JSONObject(res.body?.string().orEmpty())
                    val addr = json.optJSONObject("address") ?: JSONObject()
                    val city = addr.optString("city")
                        .ifBlank { addr.optString("town") }
                        .ifBlank { addr.optString("village") }
                        .ifBlank { addr.optString("suburb") }
                        .ifBlank { addr.optString("county") }
                    val country = addr.optString("country")
                    val state = addr.optString("state")
                    return@withContext GeoAddress(
                        city = city,
                        state = state,
                        country = country,
                        displayName = json.optString("display_name"),
                        countryCode = addr.optString("country_code")
                    )
                }
            }
        }
        null
    }
}
