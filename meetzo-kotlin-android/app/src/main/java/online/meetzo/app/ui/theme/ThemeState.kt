package online.meetzo.app.ui.theme

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import online.meetzo.app.utils.AppPreferences

/**
 * App-wide theme and accessibility runtime state.
 * Compose observes these mutable states so changing appearance or accessibility
 * settings updates the UI immediately across the app.
 */
object ThemeState {

    var mode by mutableStateOf(AppPreferences.THEME_SYSTEM)
        private set

    var highContrast by mutableStateOf(false)
        private set

    var reducedMotion by mutableStateOf(false)
        private set

    var reducedTransparency by mutableStateOf(false)
        private set

    var readingMode by mutableStateOf(false)
        private set

    var textScale by mutableFloatStateOf(1.0f)
        private set

    var thickFocusIndicator by mutableStateOf(false)
        private set

    fun update(mode: String) {
        this.mode = mode
    }

    fun updateAccessibility(
        highContrast: Boolean = this.highContrast,
        reducedMotion: Boolean = this.reducedMotion,
        reducedTransparency: Boolean = this.reducedTransparency,
        readingMode: Boolean = this.readingMode,
        textScale: Float = this.textScale,
        thickFocusIndicator: Boolean = this.thickFocusIndicator
    ) {
        this.highContrast = highContrast
        this.reducedMotion = reducedMotion
        this.reducedTransparency = reducedTransparency
        this.readingMode = readingMode
        this.textScale = textScale.coerceIn(1.0f, 2.0f)
        this.thickFocusIndicator = thickFocusIndicator
    }

    fun isDark(systemDark: Boolean): Boolean = when (mode) {
        AppPreferences.THEME_DARK -> true
        AppPreferences.THEME_LIGHT -> false
        else -> systemDark
    }
}
