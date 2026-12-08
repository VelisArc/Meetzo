"use client";

import { TIERS, type LoyaltyBalance, type LoyaltyTier } from "@/hooks/useLoyalty";
import { Award as _Award } from "lucide-react";

interface LoyaltyBalanceCardProps {
  balance?: LoyaltyBalance;
  tierData?: typeof TIERS[number];
}

export function LoyaltyBalanceCard({ balance, tierData }: LoyaltyBalanceCardProps) {
  const points = balance?.points || 0;
  const tier = balance?.tier || "bronze";
  const currentTierEntry = tierData || TIERS.find(t => t.id === tier) || TIERS[0];
  const nextTierEntry = TIERS.find(t => t.minPoints > points);

  const tierSpan = nextTierEntry ? nextTierEntry.minPoints - currentTierEntry.minPoints : 0;
  const progress = nextTierEntry && tierSpan > 0
    ? Math.min(100, Math.max(0, ((points - currentTierEntry.minPoints) / tierSpan) * 100))
    : 100;

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <div className="flex items-start gap-4">
        {/* Tier Badge */}
        <div className="flex-shrink-0">
          <div className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-bold text-white"
               style={{ backgroundColor: getTierColor(tier) }}>
            {tier.toUpperCase()[0]}
          </div>
        </div>
        
        {/* Balance Info */}
        <div className="flex-1">
          <div className="flex items-baseline gap-2 mb-2">
            <h2 className="text-2xl font-bold text-gray-900 dark:text-white">
              {points.toLocaleString()}
              <span className="text-base font-medium text-gray-500 dark:text-gray-400"> pts</span>
            </h2>
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
              {currentTierEntry.name}
            </span>
          </div>
          
          {/* Progress to Next Tier */}
          {nextTierEntry && (
            <div className="mb-3">
              <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mb-1">
                <span>Next: {nextTierEntry.name}</span>
                <span>{nextTierEntry.minPoints - points} pts needed</span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full bg-gray-200 dark:bg-gray-700"
                role="progressbar"
                aria-valuenow={Math.round(progress)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progress to ${nextTierEntry.name}`}
              >
                <div
                  className="h-full rounded-full bg-primary transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
          
          {/* Features */}
          <div className="flex flex-wrap gap-2 mt-2">
            {currentTierEntry.features.map(f => (
              <span key={f} className="text-xs bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded">
                {f}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function getTierColor(tier: LoyaltyTier): string {
  const colors: Record<LoyaltyTier, string> = {
    bronze: "#CD7F32",
    silver: "#C0C0C0",
    gold: "#FFD700",
    platinum: "#E5E4E2",
    diamond: "#B9F2FF",
  };
  return colors[tier] || "#808080";
}