package online.meetzo.app.utils

import android.content.Context
import androidx.core.content.edit

/**
 * Device-local preferences store for UI theme, locale, distance unit, pinned chats,
 * cached onboarding progress, and discovery filters.
 */
class AppPreferences(context: Context) {

    private val prefs = context.applicationContext
        .getSharedPreferences(FILE_NAME, Context.MODE_PRIVATE)

    var themeMode: String
        get() = prefs.getString(KEY_THEME_MODE, THEME_SYSTEM) ?: THEME_SYSTEM
        set(value) = prefs.edit { putString(KEY_THEME_MODE, value) }

    var localeCode: String
        get() = prefs.getString(KEY_LOCALE, "en") ?: "en"
        set(value) = prefs.edit { putString(KEY_LOCALE, value) }

    var distanceUnit: String
        get() = prefs.getString(KEY_DISTANCE_UNIT, UNIT_KM) ?: UNIT_KM
        set(value) = prefs.edit { putString(KEY_DISTANCE_UNIT, value) }

    var trialCelebrated: Boolean
        get() = prefs.getBoolean(KEY_TRIAL_CELEBRATED, false)
        set(value) = prefs.edit { putBoolean(KEY_TRIAL_CELEBRATED, value) }

    fun getPinnedMatchIds(uid: String): Set<String> {
        return prefs.getStringSet("${KEY_PINNED_PREFIX}$uid", emptySet()) ?: emptySet()
    }

    fun setPinnedMatchIds(uid: String, ids: Set<String>) {
        prefs.edit { putStringSet("${KEY_PINNED_PREFIX}$uid", ids) }
    }

    fun getDiscoveryFiltersJson(uid: String): String? {
        return prefs.getString("${KEY_FILTERS_PREFIX}$uid", null)
    }

    fun setDiscoveryFiltersJson(uid: String, json: String?) {
        prefs.edit {
            if (json == null) remove("${KEY_FILTERS_PREFIX}$uid")
            else putString("${KEY_FILTERS_PREFIX}$uid", json)
        }
    }

    fun getOnboardingProgressJson(uid: String): String? {
        return prefs.getString("${KEY_ONBOARDING_PREFIX}$uid", null)
    }

    fun setOnboardingProgressJson(uid: String, json: String?) {
        prefs.edit {
            if (json == null) remove("${KEY_ONBOARDING_PREFIX}$uid")
            else putString("${KEY_ONBOARDING_PREFIX}$uid", json)
        }
    }

    var accessibilityJson: String?
        get() = prefs.getString(KEY_ACCESSIBILITY, null)
        set(value) = prefs.edit {
            if (value == null) remove(KEY_ACCESSIBILITY)
            else putString(KEY_ACCESSIBILITY, value)
        }

    companion object {
        const val THEME_SYSTEM = "system"
        const val THEME_LIGHT = "light"
        const val THEME_DARK = "dark"
        const val UNIT_KM = "km"
        const val UNIT_MI = "mi"

        private const val FILE_NAME = "meetzo_device_prefs"
        private const val KEY_THEME_MODE = "theme_mode"
        private const val KEY_LOCALE = "locale_code"
        private const val KEY_DISTANCE_UNIT = "distance_unit"
        private const val KEY_TRIAL_CELEBRATED = "trial_celebrated"
        private const val KEY_PINNED_PREFIX = "pinned_matches_"
        private const val KEY_FILTERS_PREFIX = "discovery_filters_"
        private const val KEY_ONBOARDING_PREFIX = "onboarding_v2_"
        private const val KEY_ACCESSIBILITY = "accessibility_prefs"
    }
}
