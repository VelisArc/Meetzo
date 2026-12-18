export const profileGenders = ["woman", "man", "non_binary", "prefer_not_to_say"] as const;
export const lookingForOptions = ["woman", "man", "everyone"] as const;
export const smokingOptions = ["no", "yes_occasionally", "yes_regularly", "prefer_not_to_say"] as const;
export const drinkingOptions = ["no", "socially", "regularly", "prefer_not_to_say"] as const;
export const exerciseOptions = ["everyday", "often", "sometimes", "never"] as const;
export const dietOptions = ["vegan", "vegetarian", "pescatarian", "kosher", "halal", "carnivore", "omnivore", "other"] as const;
export const chronotypeOptions = ["lion", "bear", "wolf", "dolphin", "unsure"] as const;
export const kidsOptions = ["have_kids", "want_kids", "dont_want_kids", "not_sure"] as const;
export const politicsOptions = ["liberal", "moderate", "conservative", "not_political", "other"] as const;
export const religionOptions = [
  "christianity", "islam", "hinduism", "buddhism", "sikhism", "judaism",
  "jainism", "shinto", "taoism", "bahai", "zoroastrianism", "spiritual",
  "agnostic", "atheist", "other", "prefer_not_to_say"
] as const;
export const ethnicityOptions = [
  "asian", "black", "hispanic_latino", "middle_eastern", "native_american",
  "pacific_islander", "white", "multiracial", "other", "prefer_not_to_say"
] as const;
export const languageOptions = [
  "english", "hindi", "spanish", "french", "arabic", "bengali", "portuguese",
  "russian", "urdu", "indonesian", "german", "japanese", "swahili", "marathi",
  "telugu", "turkish", "tamil", "chinese", "italian", "korean", "vietnamese",
  "hausa", "thai", "persian", "filipino", "polish", "ukrainian", "punjabi",
  "kannada", "malayalam", "gujarati", "odia", "burmese", "sinhala", "nepali",
  "amharic", "finnish", "dutch", "greek", "czech", "swedish", "hungarian",
  "romanian", "bulgarian", "croatian", "slovak", "serbian", "danish", "norwegian",
  "other"
] as const;
export const zodiacOptions = [
  "aries", "taurus", "gemini", "cancer", "leo", "virgo",
  "libra", "scorpio", "sagittarius", "capricorn", "aquarius", "pisces"
] as const;

export type ProfileGender = (typeof profileGenders)[number];
export type LookingFor = (typeof lookingForOptions)[number];
export type SmokingOption = (typeof smokingOptions)[number];
export type DrinkingOption = (typeof drinkingOptions)[number];
export type ExerciseOption = (typeof exerciseOptions)[number];
export type DietOption = (typeof dietOptions)[number];
export type ChronotypeOption = (typeof chronotypeOptions)[number];
export type KidsOption = (typeof kidsOptions)[number];
export type PoliticsOption = (typeof politicsOptions)[number];
export type ReligionOption = (typeof religionOptions)[number];
export type EthnicityOption = (typeof ethnicityOptions)[number];
export type LanguageOption = (typeof languageOptions)[number];
export type ZodiacOption = (typeof zodiacOptions)[number];
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";
export type BillingPlan = "free" | "premium_weekly" | "premium_monthly" | "premium_yearly";
export type PremiumStatus = "inactive" | "active" | "expired";
export type ModerationStatus = "clear" | "warned" | "banned";

export interface UserProfile {
  uid: string;
  email: string | null;
  fullName: string;
  age: number | null;
  gender: ProfileGender | null;
  lookingFor: LookingFor | null;
  ageMin: number | null;
  ageMax: number | null;
  bio: string;
  location: string;
  city: string;
  country?: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number | null;
  height: number | null;
  occupation: string;
  education: string;
  interests: string[];
  photos: string[];
  verified: VerificationStatus;
  verifiedPhotoUrl: string | null;
  incognito: boolean;
  referralCode: string | null;
  referredBy: string | null;
  fcmToken: string | null;
  pushSubscription: string | null;
  smoking: SmokingOption | null;
  drinking: DrinkingOption | null;
  exercise: ExerciseOption | null;
  diet: DietOption | null;
  chronotype: ChronotypeOption | null;
  kids: KidsOption | null;
  politics: PoliticsOption | null;
  religion: ReligionOption | null;
  ethnicity: EthnicityOption | null;
  languages: LanguageOption[];
  zodiac: ZodiacOption | null;
  favorites: string[];
  verifiedPhoto: boolean;
  planTier: BillingPlan;
  premiumStatus: PremiumStatus;
  premiumExpiresAt: string | null;
  boostActive: boolean;
  boostExpiresAt: string | null;
  moderationStatus: ModerationStatus;
  likesRemaining: number;
  dailyLikesReset: string | null;
  superLikesRemaining?: number;
  superLikesReset?: string | null;
  complimentsRemaining?: number;
  /** UI language chosen by the user; drives localized push/email deep links. */
  locale?: string | null;
  lastSeenAt: string | null;
  notificationPrefs?: NotificationPreferences | null;
  icebreakerQuestion?: string | null;
  icebreakerAnswer?: string | null;
  promptAnswers?: ProfilePromptAnswer[];
  voiceIntroUrl?: string | null;
  voiceIntroMime?: string | null;
  /** Telegram link created through the bot. The API only sends these to the
      account owner (mapProfileRow gates them on isOwnerOrAdmin). */
  telegramId?: string | null;
  telegramUsername?: string | null;
  telegramVisible?: boolean;
  deletionRequestedAt?: string | null;
  deletionScheduledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfilePromptAnswer {
  promptId: string;
  promptText: string;
  answerText: string;
  category: string;
  displayOrder: number;
  status?: "published" | "hidden" | "flagged";
  updatedAt?: string;
}

export interface NotificationQuietHours {
  enabled: boolean;
  start: string;
  end: string;
  timeZone: string;
}

export type NotificationPreferences = Record<string, boolean | NotificationQuietHours>;

export const genderLabels: Record<ProfileGender, string> = {
  woman: "Woman",
  man: "Man",
  non_binary: "Non-binary",
  prefer_not_to_say: "Prefer not to say",
};

export const lookingForLabels: Record<LookingFor, string> = {
  woman: "Women",
  man: "Men",
  everyone: "Everyone",
};

export const smokingLabels: Record<SmokingOption, string> = {
  no: "No",
  yes_occasionally: "Occasionally",
  yes_regularly: "Regularly",
  prefer_not_to_say: "Prefer not to say",
};

export const drinkingLabels: Record<DrinkingOption, string> = {
  no: "No",
  socially: "Socially",
  regularly: "Regularly",
  prefer_not_to_say: "Prefer not to say",
};

export const exerciseLabels: Record<ExerciseOption, string> = {
  everyday: "Every day",
  often: "Often",
  sometimes: "Sometimes",
  never: "Never",
};

export const dietLabels: Record<DietOption, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  pescatarian: "Pescatarian",
  kosher: "Kosher",
  halal: "Halal",
  carnivore: "Carnivore",
  omnivore: "Omnivore",
  other: "Other",
};

export const chronotypeLabels: Record<ChronotypeOption, string> = {
  lion: "Lion (Early Riser)",
  bear: "Bear (Solar Aligned)",
  wolf: "Wolf (Night Owl)",
  dolphin: "Dolphin (Light Sleeper)",
  unsure: "Not Sure",
};

export const kidsLabels: Record<KidsOption, string> = {
  have_kids: "Have kids",
  want_kids: "Want kids someday",
  dont_want_kids: "Don't want kids",
  not_sure: "Not sure yet",
};

export const politicsLabels: Record<PoliticsOption, string> = {
  liberal: "Liberal",
  moderate: "Moderate",
  conservative: "Conservative",
  not_political: "Not political",
  other: "Other",
};

export const religionLabels: Record<ReligionOption, string> = {
  christianity: "Christianity",
  islam: "Islam",
  hinduism: "Hinduism",
  buddhism: "Buddhism",
  sikhism: "Sikhism",
  judaism: "Judaism",
  jainism: "Jainism",
  shinto: "Shinto",
  taoism: "Taoism",
  bahai: "Bahá'í",
  zoroastrianism: "Zoroastrianism",
  spiritual: "Spiritual",
  agnostic: "Agnostic",
  atheist: "Atheist",
  other: "Other",
  prefer_not_to_say: "Prefer not to say",
};

export const ethnicityLabels: Record<EthnicityOption, string> = {
  asian: "Asian",
  black: "Black",
  hispanic_latino: "Hispanic / Latino",
  middle_eastern: "Middle Eastern",
  native_american: "Native American",
  pacific_islander: "Pacific Islander",
  white: "White",
  multiracial: "Multiracial",
  other: "Other",
  prefer_not_to_say: "Prefer not to say",
};

export const languageLabels: Record<LanguageOption, string> = {
  english: "English",
  hindi: "Hindi",
  spanish: "Spanish",
  french: "French",
  arabic: "Arabic",
  bengali: "Bengali",
  portuguese: "Portuguese",
  russian: "Russian",
  urdu: "Urdu",
  indonesian: "Indonesian",
  german: "German",
  japanese: "Japanese",
  swahili: "Swahili",
  marathi: "Marathi",
  telugu: "Telugu",
  turkish: "Turkish",
  tamil: "Tamil",
  chinese: "Chinese",
  italian: "Italian",
  korean: "Korean",
  vietnamese: "Vietnamese",
  hausa: "Hausa",
  thai: "Thai",
  persian: "Persian",
  filipino: "Filipino",
  polish: "Polish",
  ukrainian: "Ukrainian",
  punjabi: "Punjabi",
  kannada: "Kannada",
  malayalam: "Malayalam",
  gujarati: "Gujarati",
  odia: "Odia",
  burmese: "Burmese",
  sinhala: "Sinhala",
  nepali: "Nepali",
  amharic: "Amharic",
  finnish: "Finnish",
  dutch: "Dutch",
  greek: "Greek",
  czech: "Czech",
  swedish: "Swedish",
  hungarian: "Hungarian",
  romanian: "Romanian",
  bulgarian: "Bulgarian",
  croatian: "Croatian",
  slovak: "Slovak",
  serbian: "Serbian",
  danish: "Danish",
  norwegian: "Norwegian",
  other: "Other",
};

export const zodiacLabels: Record<ZodiacOption, string> = {
  aries: "Aries (Mar 21 - Apr 19)",
  taurus: "Taurus (Apr 20 - May 20)",
  gemini: "Gemini (May 21 - Jun 20)",
  cancer: "Cancer (Jun 21 - Jul 22)",
  leo: "Leo (Jul 23 - Aug 22)",
  virgo: "Virgo (Aug 23 - Sep 22)",
  libra: "Libra (Sep 23 - Oct 22)",
  scorpio: "Scorpio (Oct 23 - Nov 21)",
  sagittarius: "Sagittarius (Nov 22 - Dec 21)",
  capricorn: "Capricorn (Dec 22 - Jan 19)",
  aquarius: "Aquarius (Jan 20 - Feb 18)",
  pisces: "Pisces (Feb 19 - Mar 20)",
};

export const defaultInterests = [
  "Travel", "Music", "Movies", "Photography", "Cooking", "Fitness",
  "Reading", "Gaming", "Art", "Dancing", "Hiking", "Yoga",
  "Food", "Pets", "Fashion", "Technology", "Sports", "Nature",
  "Meditation", "Writing", "Podcasts", "Board Games", "Gardening",
  "Astronomy", "Volunteering", "DIY", "Sustainability", "Anime",
  "K-pop", "Bollywood", "Soccer", "Basketball", "Tennis", "Swimming",
  "Running", "Cycling", "Skiing", "Surfing", "Rock Climbing",
  "Museums", "Theater", "Comedy", "Wine Tasting", "Coffee",
  "Baking", "BBQ", "Street Food", "Fine Dining", "Vegan Food",
  "Dogs", "Cats", "Birds", "Horses", "Aquariums",
  "Sneakers", "Streetwear", "Vintage", "Minimalism", "Luxury",
  "Startups", "Investing", "Crypto", "AI", "Robotics",
  "Football", "Cricket", "Badminton", "Table Tennis", "Golf",
  "Marathon", "CrossFit", "Pilates", "Martial Arts", "Dance",
  "Piano", "Guitar", "Singing", "DJ", "Rapping",
  "Painting", "Sculpture", "Pottery", "Calligraphy", "Design",
  "Novels", "Poetry", "Philosophy", "Psychology", "History",
  "Documentaries", "Reality TV", "Sci-Fi", "Fantasy", "Horror",
  "Fashion Design", "Makeup", "Skincare", "Nail Art", "Tattoos",
  "Campsite", "Road Trips", "Beach", "Mountains", "City Life",
];

/**
 * A local placeholder for an account that has not been loaded from the API
 * yet. It deliberately knows nothing about the sign-in identity: the Gmail
 * display name used to be copied in here as `fullName`, which made the
 * onboarding form look already answered and let people finish signup without
 * ever typing their own name. The name, the photos and every preference come
 * from the member, or they stay empty.
 */
export function createDefaultProfile(uid: string, email: string | null): UserProfile {
  const now = new Date().toISOString();
  return {
    uid,
    email,
    fullName: "",
    age: null,
    gender: null,
    lookingFor: null,
    ageMin: null,
    ageMax: null,
    bio: "",
    location: "",
    city: "",
    latitude: null,
    longitude: null,
    distanceKm: null,
    height: null,
    occupation: "",
    education: "",
    interests: [],
    photos: [],
    verified: "unverified",
    verifiedPhotoUrl: null,
    incognito: false,
    referralCode: null,
    referredBy: null,
    fcmToken: null,
    pushSubscription: null,
    smoking: null,
    drinking: null,
    exercise: null,
    diet: null,
    chronotype: null,
    kids: null,
    politics: null,
    religion: null,
    ethnicity: null,
    languages: [],
    zodiac: null,
    favorites: [],
    verifiedPhoto: false,
    planTier: "free",
    premiumStatus: "inactive",
    premiumExpiresAt: null,
    boostActive: false,
    boostExpiresAt: null,
    moderationStatus: "clear",
    likesRemaining: 10,
    dailyLikesReset: null,
    superLikesRemaining: 0,
    superLikesReset: null,
    lastSeenAt: null,
    notificationPrefs: null,
    createdAt: now,
    updatedAt: now,
  };
}
