package online.meetzo.app.ui.theme

import online.meetzo.app.utils.AppPreferences
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ThemeStateTest {

    @After
    fun reset() {
        ThemeState.update(AppPreferences.THEME_SYSTEM)
    }

    @Test
    fun `system mode follows the device`() {
        ThemeState.update(AppPreferences.THEME_SYSTEM)
        assertTrue(ThemeState.isDark(systemDark = true))
        assertFalse(ThemeState.isDark(systemDark = false))
    }

    @Test
    fun `explicit modes override the device`() {
        ThemeState.update(AppPreferences.THEME_DARK)
        assertTrue(ThemeState.isDark(systemDark = false))

        ThemeState.update(AppPreferences.THEME_LIGHT)
        assertFalse(ThemeState.isDark(systemDark = true))
    }
}
