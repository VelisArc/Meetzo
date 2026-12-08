package online.meetzo.app.utils

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.os.Build
import androidx.core.content.ContextCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.coroutines.resume

/**
 * Hardware GPS & location resolver matching `meetzo-mobile/src/lib/geo.ts`.
 * Distinguishes permission denial from device GPS being turned OFF (`GpsDisabled`).
 */
sealed interface GeoLocationResult {
    data class Success(
        val latitude: Double,
        val longitude: Double,
        val city: String,
        val country: String
    ) : GeoLocationResult

    data object PermissionDenied : GeoLocationResult
    data object GpsDisabled : GeoLocationResult
    data class Error(val message: String) : GeoLocationResult
}

object LocationHelper {

    fun hasLocationPermission(context: Context): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    fun isLocationEnabled(context: Context): Boolean {
        val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            manager.isLocationEnabled
        } else {
            @Suppress("DEPRECATION")
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER) ||
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        }
    }

    suspend fun getAccuratePosition(context: Context): GeoLocationResult {
        if (!hasLocationPermission(context)) return GeoLocationResult.PermissionDenied
        if (!isLocationEnabled(context)) return GeoLocationResult.GpsDisabled

        val client = LocationServices.getFusedLocationProviderClient(context)
        val location = suspendCancellableCoroutine<Location?> { cont ->
            val cts = CancellationTokenSource()
            cont.invokeOnCancellation { cts.cancel() }
            try {
                client.getCurrentLocation(Priority.PRIORITY_BALANCED_POWER_ACCURACY, cts.token)
                    .addOnSuccessListener { loc ->
                        if (loc != null) {
                            cont.resume(loc)
                        } else {
                            client.lastLocation
                                .addOnSuccessListener { last -> cont.resume(last) }
                                .addOnFailureListener { cont.resume(null) }
                        }
                    }
                    .addOnFailureListener {
                        cont.resume(null)
                    }
            } catch (_: SecurityException) {
                cont.resume(null)
            }
        } ?: return GeoLocationResult.Error("Could not determine current location. Please try again outdoors or select city manually.")

        val (city, country) = reverseGeocode(context, location.latitude, location.longitude)
        return GeoLocationResult.Success(
            latitude = location.latitude,
            longitude = location.longitude,
            city = city,
            country = country
        )
    }

    private suspend fun reverseGeocode(
        context: Context,
        latitude: Double,
        longitude: Double
    ): Pair<String, String> = withContext(Dispatchers.IO) {
        runCatching {
            val geocoder = Geocoder(context, Locale.getDefault())
            @Suppress("DEPRECATION")
            val results = geocoder.getFromLocation(latitude, longitude, 1)
            val address = results?.firstOrNull()
            val city = address?.locality ?: address?.subAdminArea ?: address?.adminArea ?: ""
            val country = address?.countryName ?: ""
            city to country
        }.getOrDefault("" to "")
    }
}
