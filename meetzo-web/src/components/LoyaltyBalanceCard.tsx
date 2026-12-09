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
    <div className="rounded-2xl border border-amber-200/70 bg-gradient-to-br from-white via-amber-50/30 to-white shadow-sm p-6">
      <div className="flex items-start gap-4">
        {/* Tier Badge */}
        <div className="flex-shrink-0">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-black text-slate-900 shadow-sm ring-1 ring-black/10"
               style={{ background: getTierGradient(tier) }}>
            {tier.toUpperCase()[0]}
          </div>
        </div>
        
        {/* Balance Info */}
        <div className="flex-1">
          <div className="flex items-baseline gap-2 mb-2">
            <h2 className="text-2xl font-bold text-gray-900 tabular-nums">
              {points.toLocaleString()}
              <span className="text-base font-medium text-gray-500"> pts</span>
            </h2>
            <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-amber-100 text-amber-900">
              {currentTierEntry.name} Tier
            </span>
          </div>
          
          {/* Progress to Next Tier */}
          {nextTierEntry && (
            <div className="mb-3">
              <div className="flex justify-between text-xs text-gray-600 mb-1">
                <span>Next: {nextTierEntry.name}</span>
                <span className="tabular-nums font-medium">{nextTierEntry.minPoints - points} pts needed</span>
              </div>
              <div
                className="h-2.5 w-full overflow-hidden rounded-full bg-gray-200"
                role="progressbar"
                aria-valuenow={Math.round(progress)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progress to ${nextTierEntry.name}`}
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-rose-500 transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>
          )}
          
          {/* Features */}
          <div className="flex flex-wrap gap-2 mt-2">
            {currentTierEntry.features.map(f => (
              <span key={f} className="text-xs font-medium bg-amber-50 text-amber-900 border border-amber-200/70 px-2.5 py-0.5 rounded-full">
                {f}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function getTierGradient(tier: LoyaltyTier): string {
  const colors: Record<LoyaltyTier, string> = {
    bronze: "linear-gradient(135deg, #E6B17E, #B87333)",
    silver: "linear-gradient(135deg, #F1F5F9, #94A3B8)",
    gold: "linear-gradient(135deg, #FDE68A, #D4AF37)",
    platinum: "linear-gradient(135deg, #F8FAFC, #CBD5E1)",
    diamond: "linear-gradient(135deg, #CFFAFE, #67E8F9)",
  };
  return colors[tier] || "linear-gradient(135deg, #E5E7EB, #9CA3AF)";
}