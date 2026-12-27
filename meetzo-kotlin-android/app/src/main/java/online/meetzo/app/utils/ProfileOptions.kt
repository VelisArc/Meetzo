package online.meetzo.app.utils

/**
 * Canonical profile options, filter defaults, countries, interests, and billing plans
 * matching `meetzo-mobile/src/types/profile.ts`, `lib/filters.ts`, and `lib/plans.ts`.
 */
object ProfileOptions {
    val genders = listOf(
        "woman" to "Woman",
        "man" to "Man",
        "non_binary" to "Non-binary",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val lookingFor = listOf(
        "woman" to "Women",
        "man" to "Men",
        "everyone" to "Everyone"
    )

    val smoking = listOf(
        "no" to "No",
        "yes_occasionally" to "Occasionally",
        "yes_regularly" to "Regularly",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val drinking = listOf(
        "no" to "No",
        "socially" to "Socially",
        "regularly" to "Regularly",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val exercise = listOf(
        "everyday" to "Every day",
        "often" to "Often",
        "sometimes" to "Sometimes",
        "never" to "Never"
    )

    val diet = listOf(
        "omnivore" to "Omnivore",
        "vegetarian" to "Vegetarian",
        "vegan" to "Vegan",
        "pescatarian" to "Pescatarian",
        "halal" to "Halal",
        "kosher" to "Kosher",
        "carnivore" to "Carnivore",
        "other" to "Other"
    )

    val chronotypes = listOf(
        "lion" to "Lion (Early Riser)",
        "bear" to "Bear (Solar Aligned)",
        "wolf" to "Wolf (Night Owl)",
        "dolphin" to "Dolphin (Light Sleeper)",
        "unsure" to "Not Sure"
    )

    val kids = listOf(
        "want_kids" to "Want kids someday",
        "dont_want_kids" to "Don't want kids",
        "have_kids" to "Have kids",
        "not_sure" to "Not sure yet"
    )

    val politics = listOf(
        "liberal" to "Liberal",
        "moderate" to "Moderate",
        "conservative" to "Conservative",
        "not_political" to "Not political",
        "other" to "Other"
    )

    val religions = listOf(
        "hinduism" to "Hinduism",
        "islam" to "Islam",
        "christianity" to "Christianity",
        "sikhism" to "Sikhism",
        "buddhism" to "Buddhism",
        "jainism" to "Jainism",
        "judaism" to "Judaism",
        "spiritual" to "Spiritual",
        "agnostic" to "Agnostic",
        "atheist" to "Atheist",
        "other" to "Other",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val ethnicities = listOf(
        "asian" to "Asian",
        "black" to "Black",
        "hispanic_latino" to "Hispanic / Latino",
        "middle_eastern" to "Middle Eastern",
        "native_american" to "Native American",
        "pacific_islander" to "Pacific Islander",
        "white" to "White",
        "multiracial" to "Multiracial",
        "other" to "Other",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val languages = listOf(
        "english" to "English",
        "hindi" to "Hindi",
        "spanish" to "Spanish",
        "french" to "French",
        "arabic" to "Arabic",
        "bengali" to "Bengali",
        "portuguese" to "Portuguese",
        "russian" to "Russian",
        "urdu" to "Urdu",
        "indonesian" to "Indonesian",
        "german" to "German",
        "japanese" to "Japanese",
        "korean" to "Korean",
        "marathi" to "Marathi",
        "telugu" to "Telugu",
        "tamil" to "Tamil",
        "punjabi" to "Punjabi",
        "gujarati" to "Gujarati",
        "kannada" to "Kannada",
        "malayalam" to "Malayalam",
        "italian" to "Italian",
        "turkish" to "Turkish",
        "chinese" to "Chinese",
        "other" to "Other"
    )

    val zodiacs = listOf(
        "aries" to "Aries",
        "taurus" to "Taurus",
        "gemini" to "Gemini",
        "cancer" to "Cancer",
        "leo" to "Leo",
        "virgo" to "Virgo",
        "libra" to "Libra",
        "scorpio" to "Scorpio",
        "sagittarius" to "Sagittarius",
        "capricorn" to "Capricorn",
        "aquarius" to "Aquarius",
        "pisces" to "Pisces"
    )

    /** Values use the same column prefixes accepted by discovery and advanced search. */
    val discoveryPreferenceGroups: List<Triple<String, String, List<Pair<String, String>>>>
        get() = listOf(
            Triple("kids", "Family plans", kids),
            Triple("drinking", "Drinking", drinking),
            Triple("smoking", "Smoking", smoking),
            Triple("exercise", "Exercise", exercise),
            Triple("diet", "Diet", diet),
            Triple("chronotype", "Daily rhythm", chronotypes),
            Triple("religion", "Religion", religions),
            Triple("politics", "Politics", politics),
            Triple("ethnicity", "Ethnicity", ethnicities),
            Triple("languages", "Languages", languages),
            Triple("zodiac", "Zodiac", zodiacs)
        )

    fun optionLabelKey(value: String): String = when (value) {
        "yes_occasionally" -> "occasionally"
        "yes_regularly" -> "yes_regularly"
        "everyday" -> "everyDay"
        "unsure" -> "notSure"
        "have_kids" -> "haveKids"
        "want_kids" -> "wantKids"
        "dont_want_kids" -> "dontWantKids"
        "not_sure" -> "notSureYet"
        "not_political" -> "notPolitical"
        "hispanic_latino" -> "hispanicLatino"
        "middle_eastern" -> "middleEastern"
        "native_american" -> "nativeAmerican"
        "pacific_islander" -> "pacificIslander"
        "prefer_not_to_say" -> "preferNotToSay"
        else -> value
    }

    val popularInterests = listOf(
        "Travel", "Music", "Coffee", "Fitness", "Cooking", "Photography",
        "Movies", "Reading", "Art", "Gaming", "Hiking", "Yoga",
        "Dancing", "Foodie", "Tech", "Pets", "Podcasts", "Cycling",
        "Fashion", "Writing", "Volunteering", "Cricket", "Football"
    )

    val popularFavorites = listOf(
        "Chai & Rain", "Late Night Drives", "Indie Music", "Street Food",
        "Sci-Fi Movies", "Beach Sunsets", "Stand-up Comedy", "Board Games",
        "Mountains", "Brunch Dates", "Bookstores", "Live Concerts"
    )

    val countries = ProfileCatalog.countries

    val reportReasons = listOf(
        "fake_profile" to "Fake profile / spam",
        "harassment" to "Harassment or abusive behavior",
        "inappropriate_content" to "Inappropriate photos or bio",
        "scam" to "Scam or financial solicitation",
        "underage" to "Suspected underage user",
        "other" to "Other safety concern"
    )

    data class PlanSpec(
        val id: String,
        val name: String,
        val price: String,
        val period: String,
        val badge: String?,
        val features: List<String>
    )

    val subscriptionPlans = listOf(
        PlanSpec(
            id = "premium_weekly",
            name = "Weekly",
            price = "₹89",
            period = "/week",
            badge = null,
            features = listOf("Unlimited matches", "Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Premium badge", "Ad-free Meetzo app")
        ),
        PlanSpec(
            id = "premium_monthly",
            name = "Monthly",
            price = "₹297",
            period = "/month",
            badge = "Best value",
            features = listOf("Unlimited matches", "Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Premium badge", "Priority matching", "Ad-free Meetzo app")
        ),
        PlanSpec(
            id = "premium_yearly",
            name = "Yearly",
            price = "₹2970",
            period = "/year",
            badge = "2 months free",
            features = listOf("Everything in Monthly", "5 Super Likes weekly", "24-hour profile boost", "Read receipts", "Incognito mode", "Ad-free Meetzo app")
        )
    )

    val consumablePacks = listOf(
        PlanSpec("pack_superlikes_5", "5 Super Likes", "₹49", "one-time", null, listOf("5 Direct Priority Super Likes")),
        PlanSpec("pack_superlikes_15", "15 Super Likes", "₹129", "one-time", "Save 12%", listOf("15 Direct Priority Super Likes")),
        PlanSpec("pack_boost_1", "24-Hour Boost", "₹79", "one-time", null, listOf("1x Top Profile Boost (24h)")),
        PlanSpec("pack_boost_5", "5-Pack Boosts", "₹299", "one-time", "Save 25%", listOf("5x Top Profile Boosts")),
        PlanSpec("pack_compliments_5", "5 Compliments", "₹39", "one-time", null, listOf("5 Direct Compliments before Match"))
    )

    fun labelFor(options: List<Pair<String, String>>, key: String?): String {
        if (key.isNullOrBlank()) return ""
        return options.firstOrNull { it.first == key }?.second ?: key.replace('_', ' ')
            .replaceFirstChar { it.uppercase() }
    }
}

@kotlinx.serialization.Serializable
data class DiscoverFilterState(
    val distance: Int = 50,
    val ageMin: Int? = null,
    val ageMax: Int? = null,
    val gender: String = "",
    val anywhere: Boolean = true,
    val locationTarget: String = "country", // "country" | "location"
    val country: String = "",
    val countries: List<String> = emptyList(),
    val verifiedOnly: Boolean = false,
    val activeRecently: Boolean = false,
    val heightMin: Int = 140,
    val heightMax: Int = 210,
    val interests: List<String> = emptyList(),
    val preferences: List<String> = emptyList()
) {
    fun effectiveCountries(): List<String> =
        (countries + listOfNotNull(country.takeIf { it.isNotBlank() }))
            .map { it.trim() }
            .filter { it.isNotBlank() }
            .distinct()
            .take(20)

    fun normalized(): DiscoverFilterState {
        val targetCountries = effectiveCountries()
        val normalizedLocation = when {
            anywhere && targetCountries.isNotEmpty() -> copy(
                anywhere = false,
                locationTarget = "country",
                countries = targetCountries,
                country = if (targetCountries.size == 1) targetCountries.first() else ""
            )
            anywhere -> copy(
                anywhere = true,
                locationTarget = "country",
                country = "",
                countries = emptyList()
            )
            locationTarget == "location" -> copy(
                anywhere = false,
                locationTarget = "location",
                distance = distance.coerceIn(1, 200),
                country = "",
                countries = emptyList()
            )
            targetCountries.isEmpty() -> copy(
                anywhere = true,
                locationTarget = "country",
                country = "",
                countries = emptyList()
            )
            else -> copy(
                anywhere = false,
                locationTarget = "country",
                countries = targetCountries,
                country = if (targetCountries.size == 1) targetCountries.first() else ""
            )
        }
        val lower = ageMin?.coerceIn(18, 60)
        val upper = ageMax?.coerceIn(18, 60)
        return normalizedLocation.copy(
            ageMin = if (lower != null && upper != null) minOf(lower, upper) else lower,
            ageMax = if (lower != null && upper != null) maxOf(lower, upper) else upper,
            gender = gender.takeIf { it in setOf("everyone", "woman", "man", "non_binary") }.orEmpty()
        )
    }

    fun countActive(): Int {
        var count = 0
        if (ageMin != null || ageMax != null) count++
        if (gender.isNotBlank()) count++
        val targetCountries = effectiveCountries()
        val radiusActive = !anywhere && locationTarget == "location"
        val countryActive = (!anywhere && locationTarget == "country" && targetCountries.isNotEmpty()) ||
            (anywhere && targetCountries.isNotEmpty())
        if (radiusActive || countryActive) count++
        if (verifiedOnly) count++
        if (activeRecently) count++
        if (heightMin > 140 || heightMax < 210) count++
        if (interests.isNotEmpty()) count++
        if (preferences.isNotEmpty()) count++
        return count
    }
}
