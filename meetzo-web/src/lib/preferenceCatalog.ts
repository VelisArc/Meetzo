// `labelKey` maps to a translated string (filters namespace). Tags without a
// key fall back to their literal label so the catalogue can grow without
// shipping 20 locale files at once.
export interface PreferenceTag { labelKey?: string; label?: string; value: string }
export interface PreferenceGroup { id: string; labelKey?: string; label?: string; tags: PreferenceTag[] }

export const PREFERENCE_GROUPS: PreferenceGroup[] = [
  {
    id: "lifestyle",
    labelKey: "lifestyle",
    tags: [
      // Family plans
      { labelKey: "noKids", value: "kids:dont_want_kids" },
      { labelKey: "wantKids", value: "kids:want_kids" },
      { labelKey: "haveKids", value: "kids:have_kids" },
      // Drinking
      { labelKey: "noDrinking", value: "drinking:no" },
      { labelKey: "socialDrinker", value: "drinking:socially" },
      { labelKey: "regularDrinker", value: "drinking:regularly" },
      // Smoking
      { labelKey: "nonSmoker", value: "smoking:no" },
      { labelKey: "occasionalSmoker", value: "smoking:yes_occasionally" },
      { label: "Regular smoker", value: "smoking:yes_regularly" },
      // Fitness
      { labelKey: "everydayFitness", value: "exercise:everyday" },
      { labelKey: "oftenActive", value: "exercise:often" },
      { labelKey: "sometimesActive", value: "exercise:sometimes" },
      // Food
      { label: "Vegan", value: "diet:vegan" },
      { label: "Vegetarian", value: "diet:vegetarian" },
      { label: "Non-veg", value: "diet:omnivore" },
      { label: "Pescatarian", value: "diet:pescatarian" },
      { label: "Halal", value: "diet:halal" },
      { label: "Kosher", value: "diet:kosher" },
      // Daily rhythm
      { label: "Early bird", value: "chronotype:lion" },
      { label: "Night owl", value: "chronotype:wolf" },
      { label: "Balanced sleeper", value: "chronotype:bear" },
      { label: "Light sleeper", value: "chronotype:dolphin" },
    ],
  },
  {
    id: "identity",
    labelKey: "identity",
    tags: [
      // Faith
      { labelKey: "spiritual", value: "religion:spiritual" },
      { labelKey: "christian", value: "religion:christianity" },
      { labelKey: "hindu", value: "religion:hinduism" },
      { labelKey: "muslim", value: "religion:islam" },
      { label: "Buddhist", value: "religion:buddhism" },
      { label: "Sikh", value: "religion:sikhism" },
      { label: "Jewish", value: "religion:judaism" },
      { label: "Jain", value: "religion:jainism" },
      { label: "Agnostic", value: "religion:agnostic" },
      { label: "Atheist", value: "religion:atheist" },
      // Outlook
      { labelKey: "notPolitical", value: "politics:not_political" },
      { labelKey: "liberal", value: "politics:liberal" },
      { label: "Moderate", value: "politics:moderate" },
      { label: "Conservative", value: "politics:conservative" },
      // Roots
      { label: "Asian", value: "ethnicity:asian" },
      { label: "Black", value: "ethnicity:black" },
      { label: "Hispanic / Latino", value: "ethnicity:hispanic_latino" },
      { label: "Middle Eastern", value: "ethnicity:middle_eastern" },
      { label: "White", value: "ethnicity:white" },
      { label: "Multiracial", value: "ethnicity:multiracial" },
    ],
  },
  {
    id: "more",
    label: "More",
    tags: [
      // Languages
      { label: "English", value: "languages:english" },
      { label: "Hindi", value: "languages:hindi" },
      { label: "Spanish", value: "languages:spanish" },
      { label: "French", value: "languages:french" },
      { label: "Arabic", value: "languages:arabic" },
      { label: "Bengali", value: "languages:bengali" },
      { label: "Portuguese", value: "languages:portuguese" },
      { label: "Russian", value: "languages:russian" },
      { label: "Urdu", value: "languages:urdu" },
      { label: "German", value: "languages:german" },
      { label: "Japanese", value: "languages:japanese" },
      { label: "Korean", value: "languages:korean" },
      { label: "Tamil", value: "languages:tamil" },
      { label: "Telugu", value: "languages:telugu" },
      { label: "Punjabi", value: "languages:punjabi" },
      // Astrology
      { label: "Aries", value: "zodiac:aries" },
      { label: "Taurus", value: "zodiac:taurus" },
      { label: "Gemini", value: "zodiac:gemini" },
      { label: "Cancer", value: "zodiac:cancer" },
      { label: "Leo", value: "zodiac:leo" },
      { label: "Virgo", value: "zodiac:virgo" },
      { label: "Libra", value: "zodiac:libra" },
      { label: "Scorpio", value: "zodiac:scorpio" },
      { label: "Sagittarius", value: "zodiac:sagittarius" },
      { label: "Capricorn", value: "zodiac:capricorn" },
      { label: "Aquarius", value: "zodiac:aquarius" },
      { label: "Pisces", value: "zodiac:pisces" },
    ],
  },
];
