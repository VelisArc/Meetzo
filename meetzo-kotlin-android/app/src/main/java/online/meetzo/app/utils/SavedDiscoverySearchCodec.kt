package online.meetzo.app.utils

import kotlinx.serialization.json.*

/** Shared fields match the web search format. The extension preserves native
 * discovery settings that have no equivalent in the web search form. */
object SavedDiscoverySearchCodec {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    private fun valid(state: DiscoverFilterState): Boolean =
        state.distance in 1..200 && state.heightMin in 140..210 && state.heightMax in state.heightMin..210 &&
            (state.ageMin == null || state.ageMin in 18..60) && (state.ageMax == null || state.ageMax in (state.ageMin ?: 18)..60) &&
            state.gender in setOf("", "everyone", "woman", "man", "non_binary") &&
            state.locationTarget in setOf("country", "location") && state.effectiveCountries().size <= 20 &&
            (state.interests + state.preferences).size <= 40 &&
            (state.interests + state.preferences + state.effectiveCountries()).all { it.isNotBlank() && it.length <= 100 }

    fun encode(filters: DiscoverFilterState): JsonObject {
        val state = filters.normalized()
        val countries = state.effectiveCountries()
        return buildJsonObject {
            put("androidDiscovery", json.encodeToJsonElement(state))
            if (!state.anywhere && state.locationTarget == "country" && countries.isNotEmpty()) put("countries", json.encodeToJsonElement(countries))
            if (!state.anywhere && state.locationTarget == "location") put("distance", state.distance)
            if (state.verifiedOnly) put("verified", true)
            if (state.activeRecently) put("activeRecently", true)
            state.ageMin?.let { put("ageMin", it) }
            state.ageMax?.let { put("ageMax", it) }
            if (state.gender in setOf("woman", "man", "non_binary")) put("gender", json.encodeToJsonElement(listOf(state.gender)))
            if (state.heightMin > 140) put("heightMin", state.heightMin)
            if (state.heightMax < 210) put("heightMax", state.heightMax)
            if (state.interests.isNotEmpty()) put("interests", json.encodeToJsonElement(state.interests))
            if (state.preferences.isNotEmpty()) put("preferences", json.encodeToJsonElement(state.preferences))
        }
    }

    /** Returns null when a web search contains criteria the discovery sheet
     * cannot represent, so applying it never silently drops filters. */
    fun decode(filters: JsonObject): DiscoverFilterState? = runCatching {
        filters["androidDiscovery"]?.let {
            val state = json.decodeFromJsonElement<DiscoverFilterState>(it)
            return@runCatching state.takeIf(::valid)?.normalized()
        }
        val supported = setOf("location", "countries", "distance", "radius", "interests", "preferences", "activeRecently", "heightMin", "heightMax", "ageMin", "ageMax", "gender", "verified", "orderBy", "limit", "offset")
        if (filters.any { (key, value) -> key !in supported && value !is JsonNull && !(value is JsonArray && value.isEmpty()) }) return@runCatching null
        fun string(key: String) = (filters[key] as? JsonPrimitive)?.contentOrNull?.trim().orEmpty()
        fun number(key: String) = (filters[key] as? JsonPrimitive)?.intOrNull
        if (string("orderBy").isNotEmpty() && string("orderBy") != "newest") return@runCatching null
        if (listOf("distance", "radius", "heightMin", "heightMax", "ageMin", "ageMax").any { filters[it] != null && filters[it] !is JsonNull && number(it) == null }) return@runCatching null
        if (filters["interests"] != null && filters["interests"] !is JsonArray) return@runCatching null
        if (filters["verified"] != null && (filters["verified"] as? JsonPrimitive)?.booleanOrNull == null) return@runCatching null
        if (filters["activeRecently"] != null && (filters["activeRecently"] as? JsonPrimitive)?.booleanOrNull == null) return@runCatching null
        if (listOf("countries", "preferences", "gender").any { filters[it] != null && filters[it] !is JsonArray }) return@runCatching null
        val location = string("location")
        val country = if (location.isEmpty()) "" else ProfileOptions.countries.firstOrNull { it.equals(location, ignoreCase = true) }
            ?: return@runCatching null
        val countries = ((filters["countries"] as? JsonArray)?.map { item ->
            val name = (item as? JsonPrimitive)?.contentOrNull ?: return@runCatching null
            ProfileOptions.countries.firstOrNull { it.equals(name, ignoreCase = true) } ?: return@runCatching null
        }.orEmpty() + listOfNotNull(country.takeIf { it.isNotEmpty() })).distinct()
        if (countries.size > 20) return@runCatching null
        val distance = number("distance") ?: number("radius")
        if (distance != null && (distance !in 1..200 || countries.isNotEmpty())) return@runCatching null
        val min = number("heightMin") ?: 140
        val max = number("heightMax") ?: 210
        if (min !in 140..210 || max !in min..210) return@runCatching null
        val interests = (filters["interests"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.trim()?.takeIf(String::isNotEmpty) }?.take(20).orEmpty()
        val genders = (filters["gender"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
        val preferences = (filters["preferences"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.orEmpty()
        val columns = setOf("kids", "drinking", "smoking", "exercise", "diet", "chronotype", "education", "religion", "politics", "ethnicity", "languages", "zodiac")
        if (preferences.size > 40 || preferences.any { tag ->
            val parts = tag.split(":")
            parts.size != 2 || parts[0] !in columns || !parts[1].matches(Regex("[a-zA-Z0-9_]+"))
        }) return@runCatching null
        if (genders.size > 1 || genders.any { it !in setOf("woman", "man", "non_binary") }) return@runCatching null
        val ageMin = number("ageMin")
        val ageMax = number("ageMax")
        if ((ageMin != null && ageMin !in 18..60) || (ageMax != null && ageMax !in (ageMin ?: 18)..60)) return@runCatching null
        DiscoverFilterState(
            ageMin = ageMin, ageMax = ageMax, gender = genders.firstOrNull() ?: "everyone",
            anywhere = countries.isEmpty() && distance == null,
            locationTarget = if (distance != null) "location" else "country",
            country = if (countries.size == 1) countries.first() else "",
            countries = countries,
            distance = distance ?: 50,
            verifiedOnly = (filters["verified"] as? JsonPrimitive)?.booleanOrNull ?: false,
            heightMin = min, heightMax = max, interests = interests, preferences = preferences,
            activeRecently = (filters["activeRecently"] as? JsonPrimitive)?.booleanOrNull ?: false
        ).normalized()
    }.getOrNull()
}
