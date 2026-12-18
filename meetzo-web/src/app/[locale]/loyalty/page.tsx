"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { useLoyaltyStatus, useLoyaltyTransactions, useDailyLogin, useAchievementBonuses } from "@/hooks/useLoyalty";
import { LoyaltyBalanceCard } from "@/components/LoyaltyBalanceCard";
import { TransactionHistory } from "@/components/TransactionHistory";
import { DailyLoginButton } from "@/components/DailyLoginButton";
import { AchievementsGrid } from "@/components/AchievementsGrid";
import { useAuth } from "@/components/AuthProvider";
import { useOnboarding } from "@/components/onboarding/OnboardingContext";
import { Loader2, Award, History as _History, LogIn as _LogIn } from "lucide-react";

const TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, multiplier: 1.0, features: ["Profile badges"] },
  { id: "silver", name: "Silver", minPoints: 100, multiplier: 1.2, features: ["Extra boost credits", "Priority matching"] },
  { id: "gold", name: "Gold", minPoints: 500, multiplier: 1.5, features: ["Daily Super Like", "VIP support", "Exclusive events"] },
  { id: "platinum", name: "Platinum", minPoints: 1000, multiplier: 2.0, features: ["Weekly boost", "Free compliments", "Early access features"] },
  { id: "diamond", name: "Diamond", minPoints: 2500, multiplier: 3.0, features: ["Unlimited Super Likes", "Personal matchmaker", "IRL events"] },
];

export default function LoyaltyPage() {
  const t = useTranslations("loyalty");
  const td = useTranslations("discover");
  const { user, needsOnboarding } = useAuth();
  const { openOnboarding } = useOnboarding();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<"status" | "transactions" | "achievements" | "daily">("status");

  const { data: status, isLoading: isLoadingStatus } = useLoyaltyStatus();
  const { data: transactions, isLoading: isLoadingTransactions } = useLoyaltyTransactions();
  const { mutateAsync: claimAchievement } = useAchievementBonuses();
  const { mutateAsync: recordDailyLogin } = useDailyLogin();

  const handleDailyLogin = async () => {
    const res = await recordDailyLogin();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["loyalty-status"] }),
      queryClient.invalidateQueries({ queryKey: ["loyalty-transactions"] }),
    ]);
    return res;
  };

  const handleClaimAchievement = async (achievement: string) => {
    const res = await claimAchievement(achievement);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["loyalty-status"] }),
      queryClient.invalidateQueries({ queryKey: ["loyalty-transactions"] }),
    ]);
    return res;
  };

  if (!user) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t("signInRequiredTitle")}
        </h2>
        <p className="text-gray-600 dark:text-gray-400">
          {t("signInRequiredDesc")}
        </p>
      </div>
    );
  }

  const currentTier = TIERS.find(t => t.id === status?.tier) || TIERS[0];

  return (
    <div className="space-y-6">
      {needsOnboarding && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/25 bg-amber-50 px-4 py-3 text-amber-950">
          <p className="text-xs font-semibold">{td("browseOnlyBanner")}</p>
          <button
            type="button"
            onClick={openOnboarding}
            className="shrink-0 rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary/90"
          >
            {td("completeProfileCta")}
          </button>
        </div>
      )}
      {/* Tier Progress Card */}
      {isLoadingStatus ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 flex justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
        </div>
      ) : (
        <LoyaltyBalanceCard 
          balance={status}
          tierData={currentTier}
        />
      )}

      {/* Tab Navigation */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-1 flex gap-2">
        <button
          onClick={() => setActiveTab("status")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "status"
              ? "bg-yellow-100 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Status
        </button>
        <button
          onClick={() => setActiveTab("daily")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "daily"
              ? "bg-yellow-100 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Daily Login
        </button>
        <button
          onClick={() => setActiveTab("achievements")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "achievements"
              ? "bg-yellow-100 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Achievements
        </button>
        <button
          onClick={() => setActiveTab("transactions")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "transactions"
              ? "bg-yellow-100 dark:bg-yellow-900/20 text-yellow-700 dark:text-yellow-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          History
        </button>
      </div>

      {/* Status Tab */}
      {activeTab === "status" && (
        <div className="grid gap-6 md:grid-cols-2">
          {/* Daily Login Button */}
          <DailyLoginButton
            key={user.uid}
            streak={status?.anniversaryStreak}
            reward={status?.nextDailyLoginReward}
            claimedToday={status?.dailyLoginClaimed}
            disabled={needsOnboarding}
            onClaim={handleDailyLogin}
          />
          
          {/* VIP Benefits for Diamond tier */}
          {status?.tier === "diamond" && (
            <div className="bg-gradient-to-r from-yellow-400 to-orange-500 dark:from-yellow-600 dark:to-orange-600 rounded-xl shadow-lg p-6 text-white">
              <h3 className="text-lg font-semibold mb-2">{t("diamondBenefitsTitle")}</h3>
              <p className="mb-4">{t("diamondUnlocked")}</p>
              <ul className="space-y-2">
                {currentTier.features.map(f => (
                  <li key={f} className="flex items-center gap-2">
                    <Award className="h-4 w-4" />
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Daily Login Tab */}
      {activeTab === "daily" && (
        <DailyLoginButton
          key={user.uid}
          streak={status?.anniversaryStreak}
          reward={status?.nextDailyLoginReward}
          claimedToday={status?.dailyLoginClaimed}
          disabled={needsOnboarding}
          onClaim={handleDailyLogin}
        />
      )}

      {/* Achievements Tab */}
      {activeTab === "achievements" && (
        <AchievementsGrid
          disabled={needsOnboarding}
          onClaim={handleClaimAchievement}
        />
      )}

      {/* Transactions Tab */}
      {activeTab === "transactions" && (
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
            Transaction History
          </h3>
          {isLoadingTransactions ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : (
            <TransactionHistory transactions={transactions?.transactions || []} />
          )}
        </div>
      )}
    </div>
  );
}
