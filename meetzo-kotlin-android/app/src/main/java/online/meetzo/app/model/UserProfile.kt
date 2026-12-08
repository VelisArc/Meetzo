package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import java.util.Date

/**
 * User profile data model.
 */
data class UserProfile(
    val uid: String = "",
    val email: String? = null,
    val fullName: String = "",
    val age: Int? = null,
    val gender: Gender? = null,
    val lookingFor: LookingFor? = null,
    val ageMin: Int? = null,
    val ageMax: Int? = null,
    val bio: String = "",
    val location: String = "",
    val city: String = "",
    val country: String? = null,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val distanceKm: Double? = null,
    val height: Int? = null,
    val occupation: String = "",
    val education: String = "",
    val interests: List<String> = emptyList(),
    val photos: List<String> = emptyList(),
    val verified: VerificationStatus = VerificationStatus.UNVERIFIED,
    val verifiedPhotoUrl: String? = null,
    val incognito: Boolean = false,
    val referralCode: String? = null,
    val referredBy: String? = null,
    val fcmToken: String? = null,
    val pushSubscription: String? = null,
    val smoking: SmokingOption? = null,
    val drinking: DrinkingOption? = null,
    val exercise: ExerciseOption? = null,
    val diet: DietOption? = null,
    val chronotype: ChronotypeOption? = null,
    val kids: KidsOption? = null,
    val politics: PoliticsOption? = null,
    val religion: ReligionOption? = null,
    val ethnicity: EthnicityOption? = null,
    val languages: List<String> = emptyList(),
    val zodiac: ZodiacOption? = null,
    val favorites: List<String> = emptyList(),
    val verifiedPhoto: Boolean = false,
    val planTier: BillingPlan = BillingPlan.FREE,
    val premiumStatus: PremiumStatus = PremiumStatus.INACTIVE,
    val premiumExpiresAt: String? = null,
    val boostActive: Boolean = false,
    val boostExpiresAt: String? = null,
    val moderationStatus: ModerationStatus = ModerationStatus.CLEAR,
    val likesRemaining: Int = 10,
    val dailyLikesReset: String? = null,
    val superLikesRemaining: Int? = null,
    val superLikesReset: String? = null,
    val complimentsRemaining: Int? = null,
    val locale: String? = null,
    val lastSeenAt: String? = null,
    val notificationPrefs: NotificationPreferences? = null,
    val icebreakerQuestion: String? = null,
    val icebreakerAnswer: String? = null,
    val promptAnswers: List<ProfilePromptAnswer>? = null,
    val voiceIntroUrl: String? = null,
    val voiceIntroMime: String? = null,
    val telegramId: String? = null,
    val telegramUsername: String? = null,
    val telegramVisible: Boolean? = null,
    val createdAt: String = Date().toString(),
    val updatedAt: String = Date().toString()
)

// Enums
enum class Gender {
    WOMAN, MAN, NON_BINARY, PREFER_NOT_TO_SAY
}

enum class LookingFor {
    WOMEN, MEN, EVERYONE
}

enum class SmokingOption {
    NO, YES_OCCASIONALLY, YES_REGULARLY, PREFER_NOT_TO_SAY
}

enum class DrinkingOption {
    NO, SOCIALLY, REGULARLY, PREFER_NOT_TO_SAY
}

enum class ExerciseOption {
    EVERYDAY, OFTEN, SOMETIMES, NEVER
}

enum class DietOption {
    VEGAN, VEGETARIAN, PESCATARIAN, KOSHER, HALAL, CARNIVORE, OMNIVORE, OTHER
}

enum class ChronotypeOption {
    LION, BEAR, WOLF, DOLPHIN, UNSURE
}

enum class KidsOption {
    HAVE_KIDS, WANT_KIDS, DONT_WANT_KIDS, NOT_SURE
}

enum class PoliticsOption {
    LIBERAL, MODERATE, CONSERVATIVE, NOT_POLITICAL, OTHER
}

enum class ReligionOption {
    CHRISTIANITY, ISLAM, HINDUISM, BUDDHISM, SIKHISM, JUDAISM,
    JAINISM, SHINTO, TAOISM, BAHAI, ZOROASTRIANISM, SPIRITUAL,
    AGNOSTIC, ATHEIST, OTHER, PREFER_NOT_TO_SAY
}

enum class EthnicityOption {
    ASIAN, BLACK, HISPANIC_LATINO, MIDDLE_EASTERN, NATIVE_AMERICAN,
    PACIFIC_ISLANDER, WHITE, MULIRRACIAL, OTHER, PREFER_NOT_TO_SAY
}

enum class LanguageOption {
    ENGLISH, HINDI, SPANISH, FRENCH, ARABIC, BENGALI, PORTUGUESE,
    RUSSIAN, URDU, INDONESIAN, GERMAN, JAPANESE, SWAHILI, MARATHI,
    TELEGU, TURKISH, TAMIL, CHINESE, ITALIAN, KOREAN, VIETNAMESE,
    HAUSA, THAI, PERSIAN, FILIPINO, POLISH, UKRAINIAN, PUNJABI,
    KANNADA, MALAYALAM, GUJARATI, OWDA, BURMESE, SINGHALA, NEPALI,
    AMHARIC, FINNISH, DUTCH, GREEK, CZECH, SWEDISH, HUNGARIAN,
    ROMANIAN, BULGARIAN, CROATIAN, SLOVAK, SERBIAN, DANISH, NORWEGIAN,
    OTHER
}

enum class ZodiacOption {
    ARIES, TAURUS, GEMINI, CANCER, LEO, VIRGO,
    LINDRA, SCORPION, SAGITTARIUS, CAPRICORN, AQUARIUS, PISCES
}

enum class VerificationStatus {
    UNVERIFIED, PENDING, VERIFIED, REJECTED
}

enum class BillingPlan {
    FREE, PREMIUM_WEEKLY, PREMIUM_MONTHLY, PREMIUM_YEARLY
}

enum class PremiumStatus {
    INACTIVE, ACTIVE, EXPIRED
}

enum class ModerationStatus {
    CLEAR, WARNINGD, BANNED
}

data class ProfilePromptAnswer(
    val promptId: String,
    val promptText: String,
    val answerText: String,
    val category: String,
    val displayOrder: Int,
    val status: AnswerStatus? = null,
    val updatedAt: String? = null
)

enum class AnswerStatus {
    PUBLISHED, HIDDEN, FLAGGED
}

typealias NotificationPreferences = Map<String, JsonElement>