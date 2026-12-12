package online.meetzo.app.utils

import java.util.Locale

/**
 * Shared profile, lifestyle, language, interest, and country catalogs
 * matching `meetzo-mobile/src/lib/countries.ts` & onboarding/profile options.
 */
object ProfileCatalog {

    val countries = listOf(
        "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Argentina",
        "Armenia", "Australia", "Austria", "Azerbaijan", "Bahamas", "Bahrain",
        "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin",
        "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil",
        "Brunei", "Bulgaria", "Burkina Faso", "Burundi", "Cambodia", "Cameroon",
        "Canada", "Central African Republic", "Chad", "Chile", "China",
        "Colombia", "Comoros", "Congo", "Costa Rica", "Croatia", "Cuba",
        "Cyprus", "Czech Republic", "Denmark", "Djibouti", "Dominica",
        "Dominican Republic", "East Timor", "Ecuador", "Egypt", "El Salvador",
        "Equatorial Guinea", "Eritrea", "Estonia", "Ethiopia", "Fiji", "Finland",
        "France", "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece",
        "Grenada", "Guatemala", "Guinea", "Guinea-Bissau", "Guyana", "Haiti",
        "Honduras", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq",
        "Ireland", "Israel", "Italy", "Ivory Coast", "Jamaica", "Japan",
        "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait",
        "Kyrgyzstan", "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia",
        "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar",
        "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands",
        "Mauritania", "Mauritius", "Mexico", "Micronesia", "Moldova", "Monaco",
        "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia",
        "Nauru", "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger",
        "Nigeria", "North Korea", "North Macedonia", "Norway", "Oman", "Pakistan",
        "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru",
        "Philippines", "Poland", "Portugal", "Qatar", "Romania", "Russia",
        "Rwanda", "Saint Kitts and Nevis", "Saint Lucia",
        "Saint Vincent and the Grenadines", "Samoa", "San Marino",
        "Sao Tome and Principe", "Saudi Arabia", "Senegal", "Serbia", "Seychelles",
        "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands",
        "Somalia", "South Africa", "South Korea", "South Sudan", "Spain",
        "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland", "Syria",
        "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Togo", "Tonga",
        "Trinidad and Tobago", "Tunisia", "Turkey", "Turkmenistan", "Tuvalu",
        "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom",
        "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City",
        "Venezuela", "Vietnam", "Yemen", "Zambia", "Zimbabwe"
    )

    private val countryCodeAliases = mapOf(
        "CI" to "Ivory Coast",
        "CZ" to "Czech Republic",
        "TL" to "East Timor",
        "TR" to "Turkey",
        "VA" to "Vatican City"
    )

    fun countryFromGeocode(country: String, countryCode: String): String? {
        val code = countryCode.trim().uppercase(Locale.ROOT)
        val displayCountry = countryCodeAliases[code] ?: Locale("", code).getDisplayCountry(Locale.ENGLISH)
        return countries.firstOrNull { it.equals(country.trim(), ignoreCase = true) }
            ?: countries.firstOrNull { it.equals(displayCountry, ignoreCase = true) }
    }

    val genders = listOf(
        "woman" to "Woman",
        "man" to "Man",
        "non_binary" to "Non-binary",
        "prefer_not_to_say" to "Prefer not to say"
    )

    val lookingForOptions = listOf(
        "everyone" to "Everyone",
        "woman" to "Women",
        "man" to "Men"
    )

    val smokingOptions = listOf("no", "yes_occasionally", "yes_regularly")
    val drinkingOptions = listOf("no", "socially", "regularly")
    val exerciseOptions = listOf("everyday", "often", "sometimes", "never")
    val dietOptions = listOf("omnivore", "vegetarian", "vegan", "pescatarian", "halal", "kosher", "carnivore")
    val chronotypeOptions = listOf("lion", "bear", "wolf", "dolphin", "unsure")
    val kidsOptions = listOf("want_kids", "have_kids", "dont_want_kids", "not_sure")
    val politicsOptions = listOf("liberal", "moderate", "conservative", "not_political")
    val religionOptions = listOf(
        "hinduism", "christianity", "islam", "buddhism", "sikhism", "judaism",
        "jainism", "spiritual", "agnostic", "atheist", "other"
    )
    val ethnicityOptions = listOf(
        "asian", "black", "hispanic_latino", "middle_eastern", "native_american",
        "pacific_islander", "white", "multiracial", "other", "prefer_not_to_say"
    )
    val zodiacOptions = listOf(
        "aries", "taurus", "gemini", "cancer", "leo", "virgo",
        "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"
    )

    val interests = listOf(
        "Travel", "Coffee", "Photography", "Music", "Cooking", "Fitness",
        "Movies", "Reading", "Art", "Gaming", "Hiking", "Yoga",
        "Foodie", "Dancing", "Pets", "Tech", "Cycling", "Volunteering",
        "Startups", "Podcasts", "Writing", "Fashion", "Board Games", "Meditation",
        "Gardening", "Astrology", "Sports", "Museums"
    )

    val favorites = listOf(
        "Coffee Dates", "Road Trips", "Late Night Talks", "Sunset Walks",
        "Home Cooked Meals", "Live Music", "Bookstores", "Street Food",
        "Beach Days", "Mountain Views", "Indie Cinema", "Cozy Rainy Days",
        "Dog Parks", "Museum Hopping", "Stargazing"
    )

    val languages = listOf(
        "english", "hindi", "spanish", "french", "german", "portuguese",
        "italian", "russian", "arabic", "mandarin", "japanese", "korean",
        "turkish", "indonesian", "vietnamese", "thai", "bengali", "tamil",
        "telugu", "urdu", "marathi", "gujarati", "punjabi", "malayalam",
        "kannada", "dutch", "polish", "swedish", "norwegian", "danish",
        "finnish", "greek", "hebrew", "persian", "swahili", "tagalog",
        "malay", "ukrainian", "czech", "romanian", "hungarian", "nepali",
        "sinhala", "burmese", "khmer", "lao", "mongolian", "cantonese", "asl"
    )

    private val prettyMap = mapOf(
        "woman" to "Women",
        "man" to "Men",
        "everyone" to "Everyone",
        "non_binary" to "Non-binary",
        "no" to "No",
        "yes_occasionally" to "Occasionally",
        "yes_regularly" to "Regularly",
        "socially" to "Socially",
        "regularly" to "Regularly",
        "everyday" to "Every day",
        "often" to "Often",
        "sometimes" to "Sometimes",
        "never" to "Never",
        "lion" to "Early Bird (Lion)",
        "bear" to "Steady (Bear)",
        "wolf" to "Night Owl (Wolf)",
        "dolphin" to "Light Sleeper (Dolphin)",
        "unsure" to "Not sure",
        "have_kids" to "Have kids",
        "want_kids" to "Want kids",
        "dont_want_kids" to "Don't want kids",
        "not_sure" to "Not sure yet",
        "not_political" to "Not political",
        "hispanic_latino" to "Hispanic / Latino",
        "middle_eastern" to "Middle Eastern",
        "native_american" to "Native American",
        "pacific_islander" to "Pacific Islander",
        "prefer_not_to_say" to "Prefer not to say"
    )

    fun formatLabel(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return prettyMap[raw] ?: raw.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}
