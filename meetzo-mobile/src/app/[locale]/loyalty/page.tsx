"use client";

import { useAuth } from "@/components/AuthProvider";
import { getLoyaltyStatus, getLoyaltyTransactions, recordDailyLogin } from "@/lib/loyalty";
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

const TIERS = [
  { id: "bronze", name: "Bronze", minPoints: 0, color: "bg-amber-600" },
  { id: "silver", name: "Silver", minPoints: 100, color: "bg-gray-400" },
  { id: "gold", name: "Gold", minPoints: 500, color: "bg-yellow-400" },
  { id: "platinum", name: "Platinum", minPoints: 1000, color: "bg-indigo-500" },
  { id: "diamond", name: "Diamond", minPoints: 2500, color: "bg-violet-600" },
];

export default function LoyaltyPage() {
  const { user, loading } = useAuth();
  const isAuthenticated = Boolean(user);
  const router = useRouter();
  const t = useTranslations("loyalty");

  const [status, setStatus] = useState<{
    points: number;
    tier: string;
    tierProgress: number;
    nextTierPoints: number;
    features: string[];
    nextTierName: string;
    totalLifetimePoints: number;
    anniversaryStreak: number;
  }>({
    points: 0,
    tier: "bronze",
    tierProgress: 0,
    nextTierPoints: 100,
    features: [],
    nextTierName: "Silver",
    totalLifetimePoints: 0,
    anniversaryStreak: 0,
  });

  const [transactions, setTransactions] = useState<Array<{
    id: string;
    amount: number;
    type: string;
    description: string;
    createdAt: string;
  }>>([]);

  const loadStatus = useCallback(async () => {
    try {
      const data = await getLoyaltyStatus();
      if (data) {
        setStatus({
          points: data.points,
          tier: data.tier,
          tierProgress: data.tierProgress,
          nextTierPoints: data.nextTierPoints,
          features: data.features,
          nextTierName: data.nextTierName,
          totalLifetimePoints: data.totalLifetimePoints,
          anniversaryStreak: data.anniversaryStreak,
        });
      }
    } catch {}
  }, []);

  const loadTransactions = useCallback(async () => {
    try {
      const data = await getLoyaltyTransactions();
      setTransactions(data.transactions);
    } catch {}
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    void loadStatus();
    void loadTransactions();
  }, [loading, user, loadStatus, loadTransactions, router]);

  const [dailyNotice, setDailyNotice] = useState<string | null>(null);

  async function handleDailyLogin() {
    setDailyNotice(null);
    try {
      const data = await recordDailyLogin();
      const reward = Number(data.reward || 0);
      if (reward > 0) {
        setDailyNotice(`+${reward} pts earned!`);
      } else {
        setDailyNotice("Daily check-in already claimed today.");
      }
      await Promise.all([loadStatus(), loadTransactions()]);
    } catch {
      setDailyNotice("Could not claim daily check-in right now.");
    }
  }

  if (loading || !isAuthenticated) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <p>Redirecting to sign in...</p>
      </div>
    );
  }

  const currentTier = TIERS.find(t => t.id === status.tier);
  const nextTier = TIERS.find(t => t.minPoints > status.points);

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold mb-4">{t("title")}</h1>

      {/* Current Tier Banner */}
      <div className={`p-6 rounded-lg mb-6 text-center ${currentTier?.color || "bg-gray-500"} text-white`}>
        <h2 className="text-3xl font-bold mb-2">{currentTier?.name || "Bronze"}</h2>
        <p className="text-2xl mb-2">{status.points.toLocaleString()} pts</p>
        <p className="text-sm opacity-90">
          {nextTier ? `${status.nextTierPoints - status.points} pts to ${nextTier.name}` : "Maximum tier!"}
        </p>
      </div>

      {/* Tier Progress */}
      <div className="mb-6">
        <div className="h-3 bg-gray-200 rounded-full overflow-hidden">
          <div 
            className="h-full bg-primary transition-all" 
            style={{ width: `${status.tierProgress}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground mt-1">
          {status.tierProgress.toFixed(0)}% to {status.nextTierName}
        </p>
      </div>

      {/* VIP Badge for Diamond */}
      {status.tier === "diamond" && (
        <div className="mb-6 p-3 bg-violet-100 border border-violet-300 rounded-lg">
          <h3 className="font-bold text-violet-800">🏆 Diamond Member</h3>
          <p className="text-sm text-violet-700">You have access to VIP benefits!</p>
        </div>
      )}

      {/* Benefits */}
      <section className="mb-6">
        <h2 className="text-lg font-semibold mb-3">Your Benefits</h2>
        <ul className="space-y-2">
          {status.features.map(feat => (
            <li key={feat} className="flex items-center gap-2">
              <span className="text-green-500">✓</span>
              <span>{feat}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* Quick Actions */}
      <section className="mb-6">
        <h2 className="text-lg font-semibold mb-3">Quick Actions</h2>
        <button
          onClick={handleDailyLogin}
          className="w-full p-3 rounded-lg border-2 border-dashed mb-2"
        >
          <span className="text-lg">📅</span> Daily Login
          <p className="text-xs text-muted-foreground">Earn points for logging in</p>
        </button>

        {dailyNotice && (
          <p className="text-xs text-center text-gray-600 mb-2" role="status">{dailyNotice}</p>
        )}
        
        {status.anniversaryStreak > 0 && (
          <div className="p-3 rounded-lg bg-amber-100 mb-2">
            <p className="text-sm">🔥 {status.anniversaryStreak}-day login streak!</p>
          </div>
        )}
      </section>

      {/* Transaction History */}
      <section>
        <h2 className="text-lg font-semibold mb-3">Recent Activity</h2>
        {transactions.length === 0 ? (
          <p className="text-muted-foreground text-sm">No activity yet</p>
        ) : (
          <div className="space-y-2">
            {transactions.slice(0, 10).map(tx => (
              <div key={tx.id} className="p-3 rounded-lg border">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-medium">{tx.description}</p>
                    <p className="text-xs text-muted-foreground">{tx.type}</p>
                  </div>
                  <div className="text-right">
                    <p className={`font-medium ${tx.amount > 0 ? "text-green-600" : "text-red-600"}`}>
                      {tx.amount > 0 ? "+" : ""}{tx.amount} pts
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(tx.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
