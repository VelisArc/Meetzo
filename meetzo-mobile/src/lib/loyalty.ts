// Meetzo Mobile - Loyalty Program Client API
// Tiered rewards system, point accumulation, VIP benefits

import { apiFetch } from "./database";
import type { LoyaltyBalance, PointTransaction } from "@/types";

const LOYALTY_TIERS = new Set<LoyaltyBalance["tier"]>(["bronze", "silver", "gold", "platinum", "diamond"]);

function normalizeLoyaltyTier(value: string | undefined): LoyaltyBalance["tier"] {
  return value && LOYALTY_TIERS.has(value as LoyaltyBalance["tier"])
    ? value as LoyaltyBalance["tier"]
    : "bronze";
}

export interface LoyaltyStatusResponse {
  uid?: string;
  points?: number;
  tier?: string;
  tierProgress?: number;
  nextTierPoints?: number;
  totalLifetimePoints?: number;
  anniversaryStreak?: number;
  monthlyEarnings?: number;
  features?: string[];
  nextTierName?: string;
}

export interface AchievementResponse {
  claimed?: boolean;
  points?: number;
  reason?: string;
}

export interface DailyLoginResponse {
  streak?: number;
  reward?: number;
}

/**
 * Get user's loyalty status
 */
export async function getLoyaltyStatus(): Promise<LoyaltyBalance | null> {
  try {
    const res = await apiFetch("/api/loyalty/status", { method: "GET" });
    if (!res.ok) return null;
    const data = await res.json() as LoyaltyStatusResponse;
    const tier = normalizeLoyaltyTier(data.tier);
    return {
      uid: data.uid || "",
      points: data.points ?? 0,
      tier,
      tierProgress: data.tierProgress ?? 0,
      nextTierPoints: data.nextTierPoints ?? 0,
      totalLifetimePoints: data.totalLifetimePoints ?? 0,
      anniversaryStreak: data.anniversaryStreak ?? 0,
      monthlyEarnings: data.monthlyEarnings ?? 0,
      features: data.features || [],
      nextTierName: data.nextTierName || "Bronze",
    };
  } catch {
    return null;
  }
}

/**
 * Get loyalty transaction history
 */
export async function getLoyaltyTransactions(limit = 20, offset = 0): Promise<{ transactions: PointTransaction[]; hasMore: boolean }> {
  try {
    const res = await apiFetch(`/api/loyalty/transactions?limit=${limit}&offset=${offset}`, { method: "GET" });
    if (!res.ok) return { transactions: [], hasMore: false };
    const data = await res.json() as { transactions: PointTransaction[]; hasMore: boolean };
    return data;
  } catch {
    return { transactions: [], hasMore: false };
  }
}

/**
 * Claim an achievement bonus
 */
export async function claimAchievement(achievement: string): Promise<AchievementResponse> {
  try {
    const res = await apiFetch("/api/loyalty/achievements", {
      method: "POST",
      body: JSON.stringify({ achievement }),
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({}));
      return { claimed: false, points: 0, reason: error.error || "Failed to claim" };
    }
    return await res.json() as AchievementResponse;
  } catch {
    return { claimed: false, points: 0, reason: "Network error" };
  }
}

/**
 * Record daily login
 */
export async function recordDailyLogin(): Promise<DailyLoginResponse> {
  try {
    const res = await apiFetch("/api/loyalty/daily-login", { method: "POST" });
    if (!res.ok) return { streak: 0, reward: 0 };
    return await res.json() as DailyLoginResponse;
  } catch {
    return { streak: 0, reward: 0 };
  }
}

/**
 * Process anniversary gift
 */
export async function processAnniversaryGift(): Promise<{ giftType: string; points: number } | null> {
  try {
    const res = await apiFetch("/api/loyalty/anniversary-gift", { method: "POST" });
    if (!res.ok) return null;
    return await res.json() as { giftType: string; points: number } | null;
  } catch {
    return null;
  }
}

/**
 * Check if user qualifies for VIP benefits
 */
export async function checkVIPBenefits(): Promise<{ qualified: boolean; tier: string; benefits: string[] }> {
  const status = await getLoyaltyStatus();
  if (!status) return { qualified: false, tier: "bronze", benefits: [] };
  
  const isVIP = status.tier === "diamond";
  return {
    qualified: isVIP,
    tier: status.tier,
    benefits: isVIP ? ["Bonus Super Likes", "Compliments credits", "Early feature access"] : (status.features || []),
  };
}
