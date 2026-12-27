package online.meetzo.app.ui.theme

import android.content.Context
import android.content.SharedPreferences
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
    private var accessibilityStore: SharedPreferences? = null
    private var accessibilityUid: String? = null

    /** Restore the last confirmed settings immediately, including while offline. */
    fun selectAccessibilityAccount(context: Context, uid: String?) {
        accessibilityStore = context.applicationContext.getSharedPreferences("accessibility_runtime", Context.MODE_PRIVATE)
        accessibilityUid = uid?.takeIf { it.isNotBlank() }
        val key = accessibilityUid
        val store = accessibilityStore
        highContrast = key != null && store?.getBoolean("$key:contrast", false) == true
        reducedMotion = key != null && store?.getBoolean("$key:motion", false) == true
        textScale = if (key == null) 1.0f else (store?.getFloat("$key:scale", 1.0f) ?: 1.0f).coerceIn(0.75f, 2.5f)
    }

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
        this.textScale = textScale.coerceIn(0.75f, 2.5f)
        accessibilityUid?.let { key ->
            accessibilityStore?.edit()
                ?.putBoolean("$key:contrast", this.highContrast)
                ?.putBoolean("$key:motion", this.reducedMotion)
                ?.putFloat("$key:scale", this.textScale)
                ?.apply()
        }
        this.thickFocusIndicator = thickFocusIndicator
    }

    fun isDark(systemDark: Boolean): Boolean = when (mode) {
        AppPreferences.THEME_DARK -> true
        AppPreferences.THEME_LIGHT -> false
        else -> systemDark
    }
}
