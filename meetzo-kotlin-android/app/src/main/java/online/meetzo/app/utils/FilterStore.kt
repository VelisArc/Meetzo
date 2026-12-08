package online.meetzo.app.utils

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
data class DiscoveryFilters(
    val globalMode: Boolean = false,
    val nearbyMode: String = "country", // "country" | "radius"
    val maxDistanceKm: Int = 50,
    val countries: List<String> = emptyList(),
    val verifiedOnly: Boolean = false,
    val activeRecently: Boolean = false,
    val heightMin: Int = 140,
    val heightMax: Int = 210,
    val interests: List<String> = emptyList(),
    val education: String = "",
    val smoking: String = "",
    val drinking: String = "",
    val exercise: String = "",
    val diet: String = "",
    val chronotype: String = "",
    val kids: String = "",
    val politics: String = "",
    val religion: String = "",
    val zodiac: String = "",
    val ethnicity: String = ""
) {
    fun countActiveFilters(): Int {
        var count = 0
        if (globalMode) count++
        if (!globalMode && nearbyMode == "radius") count++
        if (globalMode && countries.isNotEmpty()) count++
        if (verifiedOnly) count++
        if (activeRecently) count++
        if (heightMin > 140 || heightMax < 210) count++
        if (interests.isNotEmpty()) count++
        if (education.isNotBlank()) count++
        if (smoking.isNotBlank()) count++
        if (drinking.isNotBlank()) count++
        if (exercise.isNotBlank()) count++
        if (diet.isNotBlank()) count++
        if (chronotype.isNotBlank()) count++
        if (kids.isNotBlank()) count++
        if (politics.isNotBlank()) count++
        if (religion.isNotBlank()) count++
        if (zodiac.isNotBlank()) count++
        if (ethnicity.isNotBlank()) count++
        return count
    }

    fun preferencesJson(): String? {
        val map = buildMap {
            if (smoking.isNotBlank()) put("smoking", smoking)
            if (drinking.isNotBlank()) put("drinking", drinking)
            if (exercise.isNotBlank()) put("exercise", exercise)
            if (diet.isNotBlank()) put("diet", diet)
            if (chronotype.isNotBlank()) put("chronotype", chronotype)
            if (kids.isNotBlank()) put("kids", kids)
            if (politics.isNotBlank()) put("politics", politics)
            if (religion.isNotBlank()) put("religion", religion)
            if (zodiac.isNotBlank()) put("zodiac", zodiac)
            if (ethnicity.isNotBlank()) put("ethnicity", ethnicity)
        }
        return if (map.isEmpty()) null else FilterStore.json.encodeToString(map)
    }
}

object FilterStore {
    internal val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun load(context: Context, uid: String): DiscoveryFilters {
        val raw = AppPreferences(context).getDiscoveryFiltersJson(uid) ?: return DiscoveryFilters()
        return runCatching { json.decodeFromString<DiscoveryFilters>(raw) }.getOrDefault(DiscoveryFilters())
    }

    fun save(context: Context, uid: String, filters: DiscoveryFilters) {
        AppPreferences(context).setDiscoveryFiltersJson(uid, json.encodeToString(filters))
    }

    fun reset(context: Context, uid: String): DiscoveryFilters {
        val defaults = DiscoveryFilters()
        save(context, uid, defaults)
        return defaults
    }
}
