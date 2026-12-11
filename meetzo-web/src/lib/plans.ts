export interface BillingPlan {
  id: string;
  /** English fallback used by server-side surfaces (Telegram, invoices). */
  label: string;
  /** i18n key (inside the `premium` namespace) for the plan name. */
  nameKey: string;
  price: string;
  /** English fallback; UI renders `periodKey` instead. */
  period: string;
  periodKey: string;
  amount: number;
  type: "subscription" | "consumable";
  /** English fallback; UI renders `featureKeys` instead. */
  features: string[];
  featureKeys: string[];
  popular?: boolean;
  savings?: string;
  savingsKey?: string;
  durationDays?: number;
  consumableCredits?: {
    superLikes?: number;
    boosts?: number;
    compliments?: number;
  };
}

export const SUBSCRIPTION_PLANS: BillingPlan[] = [
  {
    id: "premium_weekly",
    label: "Weekly",
    nameKey: "plans.premium_weekly",
    price: "₹89",
    period: "/week",
    periodKey: "plans.perWeek",
    amount: 8900,
    type: "subscription",
    durationDays: 7,
    features: ["Unlimited matches", "Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Premium badge", "Global discovery across countries", "Ad-free Meetzo app"],
    featureKeys: [
      "planFeatures.unlimitedMatches",
      "planFeatures.unlimitedLikes",
      "planFeatures.seeWhoLiked",
      "planFeatures.superLikesWeekly",
      "planFeatures.advancedFilters",
      "planFeatures.premiumBadge",
      "planFeatures.globalDiscovery",
      "planFeatures.adFree",
    ],
  },
  {
    id: "premium_monthly",
    label: "Monthly",
    nameKey: "plans.premium_monthly",
    price: "₹297",
    period: "/month",
    periodKey: "plans.perMonth",
    amount: 29700,
    type: "subscription",
    durationDays: 30,
    popular: true,
    savings: "Best value",
    savingsKey: "plans.bestValue",
    features: ["Unlimited matches", "Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Premium badge", "Priority matching", "Global discovery across countries", "Ad-free Meetzo app"],
    featureKeys: [
      "planFeatures.unlimitedMatches",
      "planFeatures.unlimitedLikes",
      "planFeatures.seeWhoLiked",
      "planFeatures.superLikesWeekly",
      "planFeatures.advancedFilters",
      "planFeatures.premiumBadge",
      "planFeatures.priorityMatching",
      "planFeatures.globalDiscovery",
      "planFeatures.adFree",
    ],
  },
  {
    id: "premium_yearly",
    label: "Yearly",
    nameKey: "plans.premium_yearly",
    price: "₹2970",
    period: "/year",
    periodKey: "plans.perYear",
    amount: 297000,
    type: "subscription",
    durationDays: 365,
    savings: "10× monthly · 2 months free",
    savingsKey: "plans.yearlySavings",
    features: ["Everything in Monthly", "5 Super Likes weekly", "24-hour profile boost included", "Read receipts", "Incognito mode", "Global discovery across countries", "Ad-free Meetzo app"],
    featureKeys: [
      "planFeatures.everythingMonthly",
      "planFeatures.superLikesWeekly",
      "planFeatures.boostIncluded",
      "planFeatures.readReceipts",
      "planFeatures.incognitoMode",
      "planFeatures.globalDiscovery",
      "planFeatures.adFree",
    ],
  },
];

export const CONSUMABLE_PACKS: BillingPlan[] = [
  {
    id: "pack_superlikes_5",
    label: "5 Super Likes",
    nameKey: "plans.pack_superlikes_5",
    price: "₹49",
    period: "one-time",
    periodKey: "plans.oneTime",
    amount: 4900,
    type: "consumable",
    features: ["5 Direct Priority Super Likes"],
    featureKeys: ["planFeatures.superLikes5"],
    consumableCredits: { superLikes: 5 },
  },
  {
    id: "pack_superlikes_15",
    label: "15 Super Likes",
    nameKey: "plans.pack_superlikes_15",
    price: "₹129",
    period: "one-time",
    periodKey: "plans.oneTime",
    amount: 12900,
    type: "consumable",
    savings: "Save 12%",
    savingsKey: "plans.save12",
    features: ["15 Direct Priority Super Likes"],
    featureKeys: ["planFeatures.superLikes15"],
    consumableCredits: { superLikes: 15 },
  },
  {
    id: "pack_boost_1",
    label: "24-Hour Boost",
    nameKey: "plans.pack_boost_1",
    price: "₹79",
    period: "one-time",
    periodKey: "plans.oneTime",
    amount: 7900,
    type: "consumable",
    features: ["1x Top Profile Boost (24h)"],
    featureKeys: ["planFeatures.boost1"],
    consumableCredits: { boosts: 1 },
  },
  {
    id: "pack_boost_5",
    label: "5-Pack Boosts",
    nameKey: "plans.pack_boost_5",
    price: "₹299",
    period: "one-time",
    periodKey: "plans.oneTime",
    amount: 29900,
    type: "consumable",
    savings: "Save 25%",
    savingsKey: "plans.save25",
    features: ["5x Top Profile Boosts"],
    featureKeys: ["planFeatures.boost5"],
    consumableCredits: { boosts: 5 },
  },
  {
    id: "pack_compliments_5",
    label: "5 Compliments",
    nameKey: "plans.pack_compliments_5",
    price: "₹39",
    period: "one-time",
    periodKey: "plans.oneTime",
    amount: 3900,
    type: "consumable",
    features: ["5 Direct Compliments before Match"],
    featureKeys: ["planFeatures.compliments5"],
    consumableCredits: { compliments: 5 },
  },
];

export const PLANS: BillingPlan[] = [...SUBSCRIPTION_PLANS, ...CONSUMABLE_PACKS];

export const PLANS_BY_ID: Record<string, BillingPlan> = Object.fromEntries(
  PLANS.map((p) => [p.id, p])
);

export function isValidPlanId(planId: string): boolean {
  return Boolean(planId && PLANS_BY_ID[planId]);
}

export function getPlanAmountCents(planId: string): number | null {
  return PLANS_BY_ID[planId]?.amount ?? null;
}

export function getPlanDurationDays(planId: string): number {
  return PLANS_BY_ID[planId]?.durationDays ?? 30;
}

export function isConsumablePlan(planId: string): boolean {
  return PLANS_BY_ID[planId]?.type === "consumable";
}

type PremiumLike = {
  planTier?: string | null;
  premiumStatus?: string | null;
  premiumExpiresAt?: string | null;
} | null | undefined;

/**
 * Single source of truth for premium entitlements on the client. Mirrors the
 * worker's isPremiumActive(): a paid tier alone is not enough — the
 * subscription must still be active and unexpired. Using only
 * `planTier !== "free"` let expired subscribers keep premium UI while the
 * server silently stripped their premium filters.
 */
export function isPremiumActive(profile: PremiumLike): boolean {
  if (!profile || !profile.planTier || profile.planTier === "free") return false;
  if (profile.premiumStatus !== "active") return false;
  // The server requires a parseable, future expiry. A missing one used to be
  // treated as "lifetime" here while the API silently stripped premium, so the
  // UI advertised access the account did not actually have.
  if (!profile.premiumExpiresAt) return false;
  const raw = profile.premiumExpiresAt.trim();
  if (!raw) return false;
  const sqlTimestamp = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw);
  const iso = raw.replace(" ", "T");
  const expires = new Date(
    sqlTimestamp ? (/:\d{2}:\d{2}(?:\.\d+)?$/.test(iso) ? `${iso}Z` : `${iso}:00Z`) : raw
  ).getTime();
  if (!Number.isFinite(expires) || expires <= Date.now()) return false;
  return true;
}
