package online.meetzo.app.utils

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SavedDiscoverySearchCodecTest {
    @Test fun nativeFiltersRoundTrip() {
        val original = DiscoverFilterState(
            anywhere = false, locationTarget = "country", countries = listOf("India", "Canada"),
            ageMin = 24, ageMax = 38, gender = "everyone", activeRecently = true,
            interests = listOf("Music"), verifiedOnly = true
        ).normalized()
        assertEquals(original, SavedDiscoverySearchCodec.decode(SavedDiscoverySearchCodec.encode(original)))
    }

    @Test fun webFiltersAreAppliedWithoutDroppingCriteria() {
        val filters = Json.parseToJsonElement("""{"ageMin":25,"ageMax":40,"gender":["woman"],"verified":true,"orderBy":"newest"}""").jsonObject
        val decoded = SavedDiscoverySearchCodec.decode(filters)
        assertEquals(25, decoded?.ageMin)
        assertEquals(40, decoded?.ageMax)
        assertEquals("woman", decoded?.gender)
        assertNull(SavedDiscoverySearchCodec.decode(Json.parseToJsonElement("""{"query":"artist"}""").jsonObject))
    }
}
