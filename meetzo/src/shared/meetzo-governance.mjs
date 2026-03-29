export const planCatalog = Object.freeze({
  free: {
    id: "free",
    label: "Free",
    amount: 0,
    currency: "INR",
    cycle: "forever",
    durationDays: 0,
    priceLabel: "Free",
    shortLabel: "Free access",
    description: "Identity verification is available, but gender filters and advanced reporting stay locked.",
  },
  premium_monthly: {
    id: "premium_monthly",
    label: "Premium Monthly",
    amount: 9900,
    currency: "INR",
    cycle: "month",
    durationDays: 30,
    priceLabel: "Rs 99 / month",
    shortLabel: "Rs 99 monthly",
    description: "Unlock gender filters, premium reporting, and stronger account controls for 30 days.",
  },
  premium_yearly: {
    id: "premium_yearly",
    label: "Premium Yearly",
    amount: 99900,
    currency: "INR",
    cycle: "year",
    durationDays: 365,
    priceLabel: "Rs 999 / year",
    shortLabel: "Rs 999 yearly",
    description: "Get the same premium moderation and filter controls with a lower yearly effective price.",
  },
});

export const premiumPlanIds = Object.freeze(["premium_monthly", "premium_yearly"]);

export const standardReportReasons = Object.freeze([
  "Harassment or threats",
  "Hate speech or abusive slurs",
  "Sexual content or nudity",
  "Spam, scams, or impersonation",
  "Suspected underage user",
  "Other rule violation",
]);

export const premiumReportReasons = Object.freeze([
  "Wrong gender claim",
  "Identity mismatch after verification",
  "Repeated deceptive behavior",
]);

export const allPremiumReportReasons = Object.freeze([...standardReportReasons, ...premiumReportReasons]);

export const moderationThresholds = Object.freeze({
  suspendDistinctReports: 3,
  banDistinctReports: 5,
});

const billingStatuses = new Set(["inactive", "active", "expired"]);
const moderationStatuses = new Set(["clear", "verification_suspended", "banned"]);

const baseGovernanceState = Object.freeze({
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
  lastPaymentId: null,
  lastOrderId: null,
  lastPlanPurchaseAt: null,
});

export function getPlanById(planId) {
  return planCatalog[planId] ?? null;
}

export function isPremiumPlan(planId) {
  return premiumPlanIds.includes(planId);
}

export function isIdentitySensitiveReason(reason) {
  return premiumReportReasons.includes(reason);
}

export function calculatePlanExpiry(planId, activatedAtIso = new Date().toISOString()) {
  const plan = getPlanById(planId);

  if (!plan || !isPremiumPlan(planId)) {
    return null;
  }

  const activationDate = new Date(activatedAtIso);
  activationDate.setUTCDate(activationDate.getUTCDate() + plan.durationDays);
  return activationDate.toISOString();
}

export function normalizeGovernanceState(input = {}) {
  const normalized = {
    ...baseGovernanceState,
    ...input,
  };

  normalized.planTier = planCatalog[normalized.planTier] ? normalized.planTier : "free";
  normalized.premiumStatus = billingStatuses.has(normalized.premiumStatus) ? normalized.premiumStatus : "inactive";
  normalized.moderationStatus = moderationStatuses.has(normalized.moderationStatus)
    ? normalized.moderationStatus
    : "clear";
  normalized.premiumActivatedAt =
    typeof normalized.premiumActivatedAt === "string" ? normalized.premiumActivatedAt : null;
  normalized.premiumExpiresAt = typeof normalized.premiumExpiresAt === "string" ? normalized.premiumExpiresAt : null;
  normalized.moderationSummary = typeof normalized.moderationSummary === "string" ? normalized.moderationSummary : null;
  normalized.verificationSuspendedAt =
    typeof normalized.verificationSuspendedAt === "string" ? normalized.verificationSuspendedAt : null;
  normalized.bannedAt = typeof normalized.bannedAt === "string" ? normalized.bannedAt : null;
  normalized.lastPaymentId = typeof normalized.lastPaymentId === "string" ? normalized.lastPaymentId : null;
  normalized.lastOrderId = typeof normalized.lastOrderId === "string" ? normalized.lastOrderId : null;
  normalized.lastPlanPurchaseAt = typeof normalized.lastPlanPurchaseAt === "string" ? normalized.lastPlanPurchaseAt : null;
  normalized.identityReportCount = Number.isFinite(Number(normalized.identityReportCount))
    ? Number(normalized.identityReportCount)
    : 0;
  normalized.identityStrikeCount = Number.isFinite(Number(normalized.identityStrikeCount))
    ? Number(normalized.identityStrikeCount)
    : 0;

  const activeSubscription =
    normalized.premiumStatus === "active" &&
    isPremiumPlan(normalized.planTier) &&
    typeof normalized.premiumExpiresAt === "string" &&
    Number.isFinite(Date.parse(normalized.premiumExpiresAt)) &&
    Date.parse(normalized.premiumExpiresAt) > Date.now();

  if (!activeSubscription && normalized.premiumStatus === "active") {
    normalized.premiumStatus = isPremiumPlan(normalized.planTier) ? "expired" : "inactive";
  }

  const moderationClear = normalized.moderationStatus === "clear";
  normalized.canUseGenderFilter = activeSubscription && moderationClear;
  normalized.canUseSpecialReports = activeSubscription && moderationClear;

  if (!isPremiumPlan(normalized.planTier) && normalized.premiumStatus !== "inactive") {
    normalized.premiumStatus = "inactive";
  }

  return normalized;
}

export function toPublicGovernancePatch(input = {}) {
  return normalizeGovernanceState(input);
}

export function buildActivatedPlanState(planId, meta = {}) {
  const activatedAt = meta.activatedAt ?? new Date().toISOString();
  const expiresAt = calculatePlanExpiry(planId, activatedAt);

  return normalizeGovernanceState({
    planTier: planId,
    premiumStatus: isPremiumPlan(planId) ? "active" : "inactive",
    premiumActivatedAt: activatedAt,
    premiumExpiresAt: expiresAt,
    moderationStatus: meta.moderationStatus ?? "clear",
    moderationSummary: meta.moderationSummary ?? null,
    verificationSuspendedAt: meta.verificationSuspendedAt ?? null,
    bannedAt: meta.bannedAt ?? null,
    identityReportCount: meta.identityReportCount ?? 0,
    identityStrikeCount: meta.identityStrikeCount ?? 0,
    lastPaymentId: meta.lastPaymentId ?? null,
    lastOrderId: meta.lastOrderId ?? null,
    lastPlanPurchaseAt: activatedAt,
  });
}

export function applyModerationThresholds(currentState = {}, distinctIdentityReports = 0) {
  const now = new Date().toISOString();
  const normalized = normalizeGovernanceState(currentState);
  let action = "none";
  let nextState = {
    ...normalized,
    identityReportCount: Math.max(normalized.identityReportCount, distinctIdentityReports),
  };

  if (distinctIdentityReports >= moderationThresholds.banDistinctReports) {
    action = "account_banned";
    nextState = {
      ...nextState,
      moderationStatus: "banned",
      moderationSummary:
        "Account access has been closed after repeated identity-related reports from multiple premium members.",
      verificationSuspendedAt: nextState.verificationSuspendedAt ?? now,
      bannedAt: now,
      identityStrikeCount: Math.max(nextState.identityStrikeCount, 2),
    };
  } else if (distinctIdentityReports >= moderationThresholds.suspendDistinctReports) {
    action = "verification_suspended";
    nextState = {
      ...nextState,
      moderationStatus: "verification_suspended",
      moderationSummary:
        "Identity verification is temporarily suspended while repeated identity-related reports are reviewed.",
      verificationSuspendedAt: nextState.verificationSuspendedAt ?? now,
      bannedAt: null,
      identityStrikeCount: Math.max(nextState.identityStrikeCount, 1),
    };
  }

  return {
    action,
    nextState: normalizeGovernanceState(nextState),
  };
}

export function getModerationBlockMessage(input = {}) {
  const state = normalizeGovernanceState(input);

  if (state.moderationStatus === "banned") {
    return "Your account is blocked after repeated identity-related reports. Contact support to appeal.";
  }

  if (state.moderationStatus === "verification_suspended") {
    return "Your verification is temporarily suspended after repeated premium-member reports. Contact support to continue.";
  }

  return null;
}
