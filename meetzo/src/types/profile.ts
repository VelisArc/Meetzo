export const profileGenders = ["woman", "man", "non_binary", "prefer_not_to_say"] as const;
export const matchPreferences = ["everyone", "women", "men"] as const;

export type ProfileGender = (typeof profileGenders)[number];
export type MatchPreference = (typeof matchPreferences)[number];
export type VerificationStatus = "unverified" | "failed" | "verified";
export type BillingPlan = "free" | "premium_monthly" | "premium_yearly";
export type PremiumStatus = "inactive" | "active" | "expired";
export type ModerationStatus = "clear" | "verification_suspended" | "banned";

export type UserProfile = {
  uid: string;
  email: string | null;
  fullName: string;
  gender: ProfileGender | null;
  matchPreference: MatchPreference;
  isVerified: boolean;
  verificationStatus: VerificationStatus;
  verificationMethod: string | null;
  verificationNote: string | null;
  verificationConfidence: number | null;
  verificationCompletedAt: string | null;
  verificationPhotoPath: string | null;
  verificationVideoPath: string | null;
  verificationVideoUrl: string | null;
  avatarUrl: string | null;
  avatarLocked: boolean;
  planTier: BillingPlan;
  premiumStatus: PremiumStatus;
  premiumActivatedAt: string | null;
  premiumExpiresAt: string | null;
  canUseGenderFilter: boolean;
  canUseSpecialReports: boolean;
  moderationStatus: ModerationStatus;
  moderationSummary: string | null;
  verificationSuspendedAt: string | null;
  bannedAt: string | null;
  identityReportCount: number;
  identityStrikeCount: number;
  createdAt: string;
  updatedAt: string;
};

type AuthSeed = {
  uid: string;
  email: string | null;
  displayName?: string | null;
};

const defaultProfileAdjectives = ["Bright", "Calm", "Swift", "Kind", "Nova", "Echo", "Sunny", "Bold"] as const;
const defaultProfileNouns = ["Fox", "River", "Panda", "Falcon", "Maple", "Comet", "Harbor", "Cedar"] as const;

function getSeedIndex(seed: string, modulo: number, offset = 0) {
  let hash = offset;

  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 33 + seed.charCodeAt(index)) % 1_000_003;
  }

  return Math.abs(hash) % modulo;
}

export function createDefaultDisplayName(user: AuthSeed) {
  const seed = user.uid || user.email || "guest";
  const adjective = defaultProfileAdjectives[getSeedIndex(seed, defaultProfileAdjectives.length)];
  const noun = defaultProfileNouns[getSeedIndex(seed, defaultProfileNouns.length, 17)];
  return `${adjective} ${noun}`;
}

export function createDefaultProfile(user: AuthSeed): UserProfile {
  const now = new Date().toISOString();

  return {
    uid: user.uid,
    email: user.email,
    fullName: user.displayName?.trim() || createDefaultDisplayName(user),
    gender: null,
    matchPreference: "everyone",
    isVerified: false,
    verificationStatus: "unverified",
    verificationMethod: null,
    verificationNote: null,
    verificationConfidence: null,
    verificationCompletedAt: null,
    verificationPhotoPath: null,
    verificationVideoPath: null,
    verificationVideoUrl: null,
    avatarUrl: null,
    avatarLocked: false,
    planTier: "free",
    premiumStatus: "inactive",
    premiumActivatedAt: null,
    premiumExpiresAt: null,
    canUseGenderFilter: false,
    canUseSpecialReports: false,
    moderationStatus: "clear",
    moderationSummary: null,
    verificationSuspendedAt: null,
    bannedAt: null,
    identityReportCount: 0,
    identityStrikeCount: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeProfile(data: Partial<UserProfile> | undefined, user: AuthSeed): UserProfile {
  const base = createDefaultProfile(user);

  return {
    ...base,
    ...data,
    uid: user.uid,
    email: user.email,
    fullName:
      typeof data?.fullName === "string" && data.fullName.trim()
        ? data.fullName.trim()
        : typeof user.displayName === "string" && user.displayName.trim()
          ? user.displayName.trim()
          : base.fullName,
    gender: profileGenders.includes(data?.gender as ProfileGender) ? (data?.gender as ProfileGender) : base.gender,
    matchPreference: matchPreferences.includes(data?.matchPreference as MatchPreference)
      ? (data?.matchPreference as MatchPreference)
      : base.matchPreference,
    isVerified: Boolean(data?.isVerified),
    verificationStatus:
      data?.verificationStatus === "verified" || data?.verificationStatus === "failed"
        ? data.verificationStatus
        : base.verificationStatus,
    avatarLocked: Boolean(data?.avatarLocked),
    planTier:
      data?.planTier === "premium_monthly" || data?.planTier === "premium_yearly" ? data.planTier : base.planTier,
    premiumStatus:
      data?.premiumStatus === "active" || data?.premiumStatus === "expired" ? data.premiumStatus : base.premiumStatus,
    premiumActivatedAt: typeof data?.premiumActivatedAt === "string" ? data.premiumActivatedAt : base.premiumActivatedAt,
    premiumExpiresAt: typeof data?.premiumExpiresAt === "string" ? data.premiumExpiresAt : base.premiumExpiresAt,
    canUseGenderFilter: Boolean(data?.canUseGenderFilter),
    canUseSpecialReports: Boolean(data?.canUseSpecialReports),
    moderationStatus:
      data?.moderationStatus === "verification_suspended" || data?.moderationStatus === "banned"
        ? data.moderationStatus
        : base.moderationStatus,
    moderationSummary: typeof data?.moderationSummary === "string" ? data.moderationSummary : base.moderationSummary,
    verificationSuspendedAt:
      typeof data?.verificationSuspendedAt === "string" ? data.verificationSuspendedAt : base.verificationSuspendedAt,
    bannedAt: typeof data?.bannedAt === "string" ? data.bannedAt : base.bannedAt,
    identityReportCount: Number.isFinite(Number(data?.identityReportCount)) ? Number(data?.identityReportCount) : 0,
    identityStrikeCount: Number.isFinite(Number(data?.identityStrikeCount)) ? Number(data?.identityStrikeCount) : 0,
    createdAt: typeof data?.createdAt === "string" ? data.createdAt : base.createdAt,
    updatedAt: typeof data?.updatedAt === "string" ? data.updatedAt : base.updatedAt,
  };
}

export function toPersistedProfile(profile: UserProfile) {
  return {
    uid: profile.uid,
    email: profile.email,
    fullName: profile.fullName,
    gender: profile.gender,
    matchPreference: profile.matchPreference,
    isVerified: profile.isVerified,
    verificationStatus: profile.verificationStatus,
    verificationMethod: profile.verificationMethod,
    verificationNote: profile.verificationNote,
    verificationConfidence: profile.verificationConfidence,
    verificationCompletedAt: profile.verificationCompletedAt,
    verificationPhotoPath: profile.verificationPhotoPath,
    verificationVideoPath: profile.verificationVideoPath,
    verificationVideoUrl: profile.verificationVideoUrl,
    avatarUrl: profile.avatarUrl,
    avatarLocked: profile.avatarLocked,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  } satisfies Partial<UserProfile>;
}

export const genderOptions: Array<{ label: string; value: ProfileGender }> = [
  { label: "Woman", value: "woman" },
  { label: "Man", value: "man" },
  { label: "Non-binary", value: "non_binary" },
  { label: "Prefer not to say", value: "prefer_not_to_say" },
];

export const matchPreferenceOptions: Array<{ label: string; value: MatchPreference }> = [
  { label: "Everyone", value: "everyone" },
  { label: "Women", value: "women" },
  { label: "Men", value: "men" },
];
