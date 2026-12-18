"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Calendar, CheckCircle, RefreshCw, Gift } from "lucide-react";
import type { DailyLoginResponse } from "@/hooks/useLoyalty";

interface DailyLoginButtonProps {
  streak?: number;
  reward?: number;
  claimedToday?: boolean;
  disabled?: boolean;
  onClaim: () => Promise<DailyLoginResponse>;
}

export function DailyLoginButton({ streak = 0, reward = 10, claimedToday = false, disabled = false, onClaim }: DailyLoginButtonProps) {
  const t = useTranslations("gamification");
  const [isClaiming, setIsClaiming] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleClaim = async () => {
    setIsClaiming(true);
    setStatusMsg(null);
    try {
      const res = await onClaim();
      if (res.alreadyLoggedIn || res.reward === 0) {
        setStatusMsg(t("dailyLogin.alreadyCheckedIn"));
      } else if (res.reward) {
        setStatusMsg(t("dailyLogin.pointsAwarded", { points: res.reward }));
      }
    } catch {
      setStatusMsg(t("dailyLogin.checkInFailed"));
    } finally {
      setIsClaiming(false);
    }
  };

  const isMilestone = claimedToday && streak > 0 && (streak % 7 === 0 || streak % 30 === 0 || streak === 100);

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <div className="flex items-center gap-4">
        {/* Streak Counter */}
        <div className="flex-shrink-0 text-center">
          <div className="w-12 h-12 rounded-full bg-blue-100 dark:bg-blue-900/20 flex items-center justify-center">
            <Calendar className="h-6 w-6 text-blue-600" />
          </div>
          <p className="mt-2 text-sm font-semibold text-gray-900 dark:text-white">
            {streak}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">{t("dailyLogin.dayStreak")}</p>
        </div>
        
        {/* Info */}
        <div className="flex-1">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
            {t("dailyLogin.title")}
          </h3>
          {statusMsg ? (
            <p role="status" className="text-sm font-medium">{statusMsg}</p>
          ) : isMilestone ? (
            <p className="text-amber-700 text-sm font-medium">
              {t("dailyLogin.milestoneReached")}
            </p>
          ) : (
            <p className="text-gray-600 text-sm">
              {t("dailyLogin.dailyHint")}
            </p>
          )}
        </div>
        
        {/* Claim Button */}
        <button
          onClick={() => void handleClaim()}
          disabled={disabled || isClaiming || claimedToday}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${
            claimedToday
              ? "bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-300 cursor-default"
              : isClaiming
              ? "bg-gray-100 dark:bg-gray-700 text-gray-400 cursor-not-allowed"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          {claimedToday ? (
            <>
              <CheckCircle className="h-4 w-4" />
              <span>{t("dailyLogin.claimed")}</span>
            </>
          ) : isClaiming ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>{t("dailyLogin.processing")}</span>
            </>
          ) : (
            <>
              <Gift className="h-4 w-4" />
              <span>{t("dailyLogin.points", { points: reward })}</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
