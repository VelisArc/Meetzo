package online.meetzo.app.utils

import org.junit.Assert.assertEquals
import org.junit.Test

class ConvertersTest {

    private val converters = Converters()

    @Test
    fun `list round trips through json`() {
        val list = listOf("music", "hiking")
        assertEquals(list, converters.fromStringToList(converters.fromListToString(list)))
    }

    @Test
    fun `null list decodes to empty list`() {
        assertEquals(emptyList<String>(), converters.fromStringToList(null))
    }

    @Test
    fun `map round trips through json`() {
        val map = mapOf("interests" to listOf("a", "b"))
        assertEquals(map, converters.fromStringToMap(converters.fromMapToString(map)))
    }

    @Test
    fun `null map decodes to empty map`() {
        assertEquals(emptyMap<String, List<String>>(), converters.fromStringToMap(null))
    }
}
