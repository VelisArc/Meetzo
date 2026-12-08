package online.meetzo.app.utils

import androidx.compose.ui.unit.LayoutDirection
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class I18nManagerTest {

    @Test
    fun `flattenJson flattens nested objects into dotted keys`() {
        val sample = """
            {
              "common": {
                "appName": "Meetzo",
                "retryCount": 3
              },
              "nav": {
                "discover": "Discover"
              }
            }
        """.trimIndent()
        val flat = I18nManager.flattenJson(sample)
        assertEquals("Meetzo", flat["common.appName"])
        assertEquals("3", flat["common.retryCount"])
        assertEquals("Discover", flat["nav.discover"])
    }

    @Test
    fun `supportedLocales contains all 20 languages and marks arabic and urdu RTL`() {
        assertEquals(20, I18nManager.supportedLocales.size)
        val byCode = I18nManager.supportedLocales.associateBy { it.code }
        assertTrue(byCode.containsKey("hi"))
        assertTrue(byCode.containsKey("ja"))
        assertTrue(byCode["ar"]!!.isRtl)
        assertTrue(byCode["ur"]!!.isRtl)
        assertFalse(byCode["en"]!!.isRtl)
        assertFalse(byCode["hi"]!!.isRtl)
    }

    @Test
    fun `t interpolates placeholder params on fallback`() {
        val rendered = I18nManager.t(
            key = "missing.sample.key",
            fallback = "Within {distance} km",
            params = mapOf("distance" to 25)
        )
        assertEquals("Within 25 km", rendered)
        assertEquals(LayoutDirection.Ltr, I18nManager.layoutDirection())
    }
}
