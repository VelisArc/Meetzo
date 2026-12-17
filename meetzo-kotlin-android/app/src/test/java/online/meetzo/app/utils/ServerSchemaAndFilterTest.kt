package online.meetzo.app.utils

import kotlinx.serialization.json.Json
import online.meetzo.app.networking.apis.MatchData
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.PublicConfigResponse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ServerSchemaAndFilterTest {

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
    }

    @Test
    fun `parses server profile payload cleanly`() {
        val raw = """
            {
              "uid": "user_1",
              "fullName": "Aarav Sharma",
              "age": 25,
              "gender": "man",
              "lookingFor": "woman",
              "bio": "Coffee & mountains",
              "location": "India",
              "city": "Bengaluru",
              "photos": ["https://api.meetzo.online/photos/1.jpg"],
              "interests": ["Coffee", "Hiking"],
              "verified": "verified",
              "planTier": "premium_monthly",
              "premiumStatus": "active",
              "likesRemaining": 10
            }
        """.trimIndent()
        val profile = json.decodeFromString(ProfileUserData.serializer(), raw)
        assertEquals("user_1", profile.uid)
        assertEquals("Aarav Sharma", profile.fullName)
        assertTrue(profile.isVerified)
        assertEquals(1, profile.photos.size)
    }

    @Test
    fun `parses bare matches array payload cleanly`() {
        val raw = """
            [
              {
                "id": "u1_u2",
                "users": ["u1", "u2"],
                "partner": "u2",
                "partnerUid": "u2",
                "createdAt": "2026-12-01T10:00:00Z",
                "lastMessage": "Hey!",
                "unreadBy": ["u1"]
              }
            ]
        """.trimIndent()
        val matches = json.decodeFromString(kotlinx.serialization.builtins.ListSerializer(MatchData.serializer()), raw)
        assertEquals(1, matches.size)
        assertEquals("u2", matches.first().resolvePartnerUid("u1"))
    }

    @Test
    fun `parses public config announcement`() {
        val raw = """
            {
              "productName": "Meetzo",
              "signupOpen": true,
              "premiumEnabled": true,
              "maintenanceMode": false,
              "announcement": { "text": "Welcome to Meetzo 2.33!", "level": "info" }
            }
        """.trimIndent()
        val cfg = json.decodeFromString(PublicConfigResponse.serializer(), raw)
        assertEquals("Meetzo", cfg.productName)
        assertFalse(cfg.maintenanceMode)
        assertEquals("Welcome to Meetzo 2.33!", cfg.announcement?.text)
    }

    @Test
    fun `discover filter count matches active controls`() {
        val empty = DiscoverFilterState()
        assertEquals(0, empty.countActive())
        assertEquals(true, empty.anywhere)

        val active = DiscoverFilterState(
            anywhere = false,
            country = "India",
            verifiedOnly = true,
            heightMin = 160,
            interests = listOf("Music")
        )
        assertEquals(4, active.countActive())

        val deduped = DiscoverFilterState(
            anywhere = false,
            country = "India",
            countries = listOf("India")
        )
        assertEquals(1, deduped.countActive())

        val emptyCountryNormalized = DiscoverFilterState(anywhere = false, locationTarget = "country").normalized()
        assertEquals(true, emptyCountryNormalized.anywhere)
    }
}
