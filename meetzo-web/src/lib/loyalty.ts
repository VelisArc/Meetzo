// Meetzo Web - Loyalty Program API Client
// Tiered rewards system, point accumulation, VIP benefits

import { getApiUrl } from "./api";

export interface LoyaltyBalance {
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

export interface PointTransaction {
  id?: string;
  uid?: string;
  amount?: number;
  type?: string;
  description?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
}

export interface DailyLoginResponse {
  streak?: number;
  reward?: number;
  alreadyLoggedIn?: boolean;
}

export interface AchievementResponse {
  claimed?: boolean;
  points?: number;
  reason?: string;
  error?: string;
}

/**
 * Get user's loyalty status
 */
export async function getLoyaltyStatus(): Promise<LoyaltyBalance> {
  const res = await fetch(getApiUrl("/api/loyalty/status"), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return { points: 0, tier: "bronze", tierProgress: 0, nextTierPoints: 100, totalLifetimePoints: 0, anniversaryStreak: 0, monthlyEarnings: 0, features: [], nextTierName: "Silver" };
  return res.json() as Promise<LoyaltyBalance>;
}

/**
 * Get loyalty transaction history
 */
export async function getLoyaltyTransactions(limit = 20, offset = 0): Promise<{ transactions: PointTransaction[]; hasMore: boolean }> {
  const res = await fetch(getApiUrl(`/api/loyalty/transactions?limit=${limit}&offset=${offset}`), {
    method: "GET",
    credentials: "include"
  });
  if (!res.ok) return { transactions: [], hasMore: false };
  const data = await res.json() as Promise<{ transactions: PointTransaction[]; hasMore: boolean }>;
  return data;
}

/**
 * Claim an achievement bonus
 */
export async function claimAchievement(achievement: string): Promise<AchievementResponse> {
  const res = await fetch(getApiUrl("/api/loyalty/achievements"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ achievement }),
    credentials: "include"
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    return { claimed: false, points: 0, reason: error.error || "Failed to claim" };
  }
  return res.json() as Promise<AchievementResponse>;
}

/**
 * Record daily login bonus
 */
export async function recordDailyLogin(): Promise<DailyLoginResponse> {
  const res = await fetch(getApiUrl("/api/loyalty/daily-login"), {
    method: "POST",
    credentials: "include"
  });
  if (!res.ok) return { streak: 0, reward: 0 };
  return res.json() as Promise<DailyLoginResponse>;
}

/**
 * Process anniversary gift
 */
export async function processAnniversaryGift(): Promise<{ giftType: string; points: number } | null> {
  const res = await fetch(getApiUrl("/api/loyalty/anniversary-gift"), {
    method: "POST",
    credentials: "include"
  });
  if (!res.ok) return null;
  return res.json() as Promise<{ giftType: string; points: number } | null>;
}

// Tier definitions
export const TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, multiplier: 1.0, features: ["Profile badges"] },
  { id: "silver", name: "Silver", minPoints: 100, multiplier: 1.2, features: ["Extra boost credits", "Priority matching"] },
  { id: "gold", name: "Gold", minPoints: 500, multiplier: 1.5, features: ["Daily Super Like", "VIP support", "Exclusive events"] },
  { id: "platinum", name: "Platinum", minPoints: 1000, multiplier: 2.0, features: ["Weekly boost", "Free compliments", "Early access"] },
  { id: "diamond", name: "Diamond", minPoints: 2500, multiplier: 3.0, features: ["Premium VIP", "Meetzo team support", "Beta features"] },
];

/**
 * Check if user qualifies for VIP benefits
 */
export async function checkVIPBenefits(): Promise<{ qualified: boolean; tier: string; benefits: string[] }> {
  const status = await getLoyaltyStatus();
  if (!status.tier) return { qualified: false, tier: "bronze", benefits: [] };
  
  const isVIP = status.tier === "diamond";
  return {
    qualified: isVIP,
    tier: status.tier,
    benefits: isVIP ? status.features || [] : [],
  };
}

/**
 * Calculate tier progress percentage
 */
export function calculateTierProgress(points: number): number {
  const currentTierEntry = TIERS.find(t => t.minPoints <= points);
  const nextTierEntry = TIERS.find(t => t.minPoints > points);
  
  if (!currentTierEntry) return 0;
  if (!nextTierEntry) return 100;
  
  const range = nextTierEntry.minPoints - currentTierEntry.minPoints;
  const earned = points - currentTierEntry.minPoints;
  return Math.min(100, Math.round((earned / range) * 100));
}