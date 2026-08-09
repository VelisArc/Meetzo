export const profileGenders = ["woman", "man", "non_binary", "prefer_not_to_say"] as const;
export const lookingForOptions = ["woman", "man", "everyone"] as const;
export const smokingOptions = ["no", "yes_occasionally", "yes_regularly", "prefer_not_to_say"] as const;
export const drinkingOptions = ["no", "socially", "regularly", "prefer_not_to_say"] as const;

export type ProfileGender = (typeof profileGenders)[number];
export type LookingFor = (typeof lookingForOptions)[number];
export type SmokingOption = (typeof smokingOptions)[number];
export type DrinkingOption = (typeof drinkingOptions)[number];
export type VerificationStatus = "unverified" | "pending" | "verified" | "rejected";
export type BillingPlan = "free" | "premium_monthly" | "premium_yearly";
export type PremiumStatus = "inactive" | "active" | "expired";
export type ModerationStatus = "clear" | "suspended" | "banned";

export interface UserProfile {
  uid: string;
  email: string | null;
  fullName: string;
  age: number | null;
  gender: ProfileGender | null;
  lookingFor: LookingFor;
  bio: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  height: number | null;
  occupation: string;
  education: string;
  interests: string[];
  photos: string[];
  verified: VerificationStatus;
  smoking: SmokingOption;
  drinking: DrinkingOption;
  planTier: BillingPlan;
  premiumStatus: PremiumStatus;
  premiumExpiresAt: string | null;
  boostActive: boolean;
  boostExpiresAt: string | null;
  moderationStatus: ModerationStatus;
  likesRemaining: number;
  dailyLikesReset: string | null;
  publicKey: string | null;
  createdAt: string;
  updatedAt: string;
}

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

export const defaultInterests = [
  "Travel", "Music", "Movies", "Photography", "Cooking", "Fitness",
  "Reading", "Gaming", "Art", "Dancing", "Hiking", "Yoga",
  "Food", "Pets", "Fashion", "Technology", "Sports", "Nature",
];

export function createDefaultProfile(uid: string, email: string | null, displayName?: string | null): UserProfile {
  const now = new Date().toISOString();
  return {
    uid,
    email,
    fullName: displayName?.trim() || "New User",
    age: null,
    gender: null,
    lookingFor: "everyone",
    bio: "",
    location: "",
    latitude: null,
    longitude: null,
    height: null,
    occupation: "",
    education: "",
    interests: [],
    photos: [],
    verified: "unverified",
    smoking: "prefer_not_to_say",
    drinking: "prefer_not_to_say",
    planTier: "free",
    premiumStatus: "inactive",
    premiumExpiresAt: null,
    boostActive: false,
    boostExpiresAt: null,
    moderationStatus: "clear",
    likesRemaining: 10,
    dailyLikesReset: null,
    publicKey: null,
    createdAt: now,
    updatedAt: now,
  };
}
