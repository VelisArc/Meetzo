export interface BillingPlan {
  id: string;
  label: string;
  price: string;
  period: string;
  amount: number;
  type: "subscription" | "consumable";
  features: string[];
  popular?: boolean;
  savings?: string;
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
    price: "₹89",
    period: "/week",
    amount: 8900,
    type: "subscription",
    durationDays: 7,
    features: ["Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Verified badge"],
  },
  {
    id: "premium_monthly",
    label: "Monthly",
    price: "₹297",
    period: "/month",
    amount: 29700,
    type: "subscription",
    durationDays: 30,
    popular: true,
    savings: "Best value weekly",
    features: ["Unlimited likes", "See who liked you", "5 Super Likes weekly", "Advanced filters", "Verified badge", "Priority matching"],
  },
  {
    id: "premium_yearly",
    label: "Yearly",
    price: "₹2970",
    period: "/year",
    amount: 297000,
    type: "subscription",
    durationDays: 365,
    savings: "10× monthly · 2 months free",
    features: ["Everything in Monthly", "5 Super Likes weekly", "Profile boost weekly", "Read receipts", "Incognito mode"],
  },
];

export const CONSUMABLE_PACKS: BillingPlan[] = [
  {
    id: "pack_superlikes_5",
    label: "5 Super Likes",
    price: "₹49",
    period: "one-time",
    amount: 4900,
    type: "consumable",
    features: ["5 Direct Priority Super Likes"],
    consumableCredits: { superLikes: 5 },
  },
  {
    id: "pack_superlikes_15",
    label: "15 Super Likes",
    price: "₹129",
    period: "one-time",
    amount: 12900,
    type: "consumable",
    savings: "Save 12%",
    features: ["15 Direct Priority Super Likes"],
    consumableCredits: { superLikes: 15 },
  },
  {
    id: "pack_boost_1",
    label: "24-Hour Boost",
    price: "₹79",
    period: "one-time",
    amount: 7900,
    type: "consumable",
    features: ["1x Top Profile Boost (24h)"],
    consumableCredits: { boosts: 1 },
  },
  {
    id: "pack_boost_5",
    label: "5-Pack Boosts",
    price: "₹299",
    period: "one-time",
    amount: 29900,
    type: "consumable",
    savings: "Save 25%",
    features: ["5x Top Profile Boosts"],
    consumableCredits: { boosts: 5 },
  },
  {
    id: "pack_compliments_5",
    label: "5 Compliments",
    price: "₹39",
    period: "one-time",
    amount: 3900,
    type: "consumable",
    features: ["5 Direct Compliments before Match"],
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
  if (profile.premiumExpiresAt) {
    const expires = new Date(profile.premiumExpiresAt).getTime();
    if (Number.isFinite(expires) && expires < Date.now()) return false;
  }
  return true;
}
