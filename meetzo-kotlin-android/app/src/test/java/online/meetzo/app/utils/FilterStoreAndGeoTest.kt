package online.meetzo.app.utils

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FilterStoreAndGeoTest {

    @Test
    fun `default discovery filters have zero active count`() {
        val filters = DiscoveryFilters()
        assertEquals(0, filters.countActiveFilters())
        assertNull(filters.preferencesJson())
    }

    @Test
    fun `active filter counting includes radius, height, interests and lifestyle`() {
        val filters = DiscoveryFilters(
            globalMode = false,
            nearbyMode = "radius",
            verifiedOnly = true,
            heightMin = 165,
            interests = listOf("Travel", "Music"),
            drinking = "never"
        )
        assertEquals(5, filters.countActiveFilters())
        assertTrue(filters.preferencesJson()?.contains("\"drinking\":\"never\"") == true)
    }

    @Test
    fun `geoHelper formats accuracy and distance cleanly`() {
        assertEquals("24 m", GeoHelper.formatAccuracy(24))
        assertEquals("1.5 km", GeoHelper.formatAccuracy(1500))
        assertEquals("10 km away", GeoHelper.formatDistance(10.2, AppPreferences.UNIT_KM))
        assertEquals("6 mi away", GeoHelper.formatDistance(10.0, AppPreferences.UNIT_MI))
        assertNull(GeoHelper.formatDistance(null))
    }
}
