import { useQuery, useMutation } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";

// Types
export type LoyaltyTier = "bronze" | "silver" | "gold" | "platinum" | "diamond";

export interface LoyaltyBalance {
  uid?: string;
  points?: number;
  tier?: LoyaltyTier;
  tierProgress?: number;
  nextTierPoints?: number;
  totalLifetimePoints?: number;
  anniversaryStreak?: number;
  dailyLoginClaimed?: boolean;
  nextDailyLoginReward?: number;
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

// Tier definitions
export const TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, multiplier: 1.0, features: ["Profile badges"] },
  { id: "silver", name: "Silver", minPoints: 100, multiplier: 1.2, features: ["Extra boost credits", "Priority matching"] },
  { id: "gold", name: "Gold", minPoints: 500, multiplier: 1.5, features: ["Daily Super Like", "VIP support", "Exclusive events"] },
  { id: "platinum", name: "Platinum", minPoints: 1000, multiplier: 2.0, features: ["Weekly boost", "Free compliments", "Early access features"] },
  { id: "diamond", name: "Diamond", minPoints: 2500, multiplier: 3.0, features: ["Unlimited Super Likes", "Personal matchmaker", "IRL events"] },
];

// API Functions
const getLoyaltyStatusApi = async (): Promise<LoyaltyBalance> => {
  const response = await apiFetch("/api/loyalty/status");
  if (!response.ok) return { points: 0, tier: "bronze", tierProgress: 0, nextTierPoints: 100, totalLifetimePoints: 0, anniversaryStreak: 0, monthlyEarnings: 0, features: [], nextTierName: "Silver" };
  return response.json();
};

const getLoyaltyTransactionsApi = async (limit = 20, offset = 0): Promise<{ transactions: PointTransaction[]; hasMore: boolean }> => {
  const response = await apiFetch(`/api/loyalty/transactions?limit=${limit}&offset=${offset}`);
  if (!response.ok) return { transactions: [], hasMore: false };
  return response.json();
};

const claimAchievementApi = async (achievement: string): Promise<AchievementResponse> => {
  const response = await apiFetch("/api/loyalty/achievements", {
    method: "POST",
    body: JSON.stringify({ achievement }),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => ({})));
    return { claimed: false, points: 0, reason: error.error || "Failed to claim" };
  }
  return response.json();
};

const recordDailyLoginApi = async (): Promise<DailyLoginResponse> => {
  const response = await apiFetch("/api/loyalty/daily-login", {
    method: "POST",
  });
  if (!response.ok) throw new Error(`Daily check-in failed (${response.status})`);
  return response.json();
};

// Hooks
export function useLoyaltyStatus() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["loyalty-status", user?.uid],
    queryFn: getLoyaltyStatusApi,
    enabled: Boolean(user?.uid),
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useLoyaltyTransactions(limit = 20, offset = 0) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["loyalty-transactions", user?.uid, limit, offset],
    queryFn: () => getLoyaltyTransactionsApi(limit, offset),
    enabled: Boolean(user?.uid),
    staleTime: 60 * 1000, // 1 minute
  });
}

export function useAchievementBonuses() {
  return useMutation({
    mutationFn: claimAchievementApi,
  });
}

export function useDailyLogin() {
  return useMutation({
    mutationFn: recordDailyLoginApi,
  });
}

// Helper functions
export function calculateTierProgress(points: number): number {
  const currentTierEntry = TIERS.find(t => t.minPoints <= points);
  const nextTierEntry = TIERS.find(t => t.minPoints > points);
  
  if (!currentTierEntry) return 0;
  if (!nextTierEntry) return 100;
  
  const range = nextTierEntry.minPoints - currentTierEntry.minPoints;
  const earned = points - currentTierEntry.minPoints;
  return Math.min(100, Math.round((earned / range) * 100));
}

export function checkVIPBenefits(): { qualified: boolean; tier: string; benefits: string[] } {
  // This would be called with actual status data
  return { qualified: false, tier: "bronze", benefits: [] };
}
