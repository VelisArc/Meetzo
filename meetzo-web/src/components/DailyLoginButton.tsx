"use client";

import { useState } from "react";
import { Calendar, CheckCircle, RefreshCw, Gift } from "lucide-react";

interface DailyLoginButtonProps {
  streak?: number;
  reward?: number;
  onClaim?: () => Promise<{ streak?: number; reward?: number; alreadyLoggedIn?: boolean } | void> | void;
}

export function DailyLoginButton({ streak = 0, reward = 10, onClaim }: DailyLoginButtonProps) {
  const [isClaiming, setIsClaiming] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleClaim = async () => {
    if (!onClaim) return;
    setIsClaiming(true);
    setStatusMsg(null);
    try {
      const res = await onClaim();
      setClaimed(true);
      if (res && Number(res.streak ?? 0) === 0) {
        setStatusMsg("Already checked in today!");
      } else if (res?.reward) {
        setStatusMsg(`+${res.reward} pts awarded!`);
      }
    } catch {
      setStatusMsg("Could not check in right now.");
    } finally {
      setIsClaiming(false);
    }
  };

  // Milestone rewards
  const getMilestoneReward = (currentStreak: number): number => {
    if (currentStreak % 100 === 0) return 1000;
    if (currentStreak % 30 === 0) return 200;
    if (currentStreak % 7 === 0) return 50;
    return reward;
  };

  const milestoneReward = getMilestoneReward(streak);
  const isMilestone = streak > 0 && (streak % 7 === 0 || streak % 30 === 0 || streak % 100 === 0);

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
          <p className="text-xs text-gray-500 dark:text-gray-400">Day Streak</p>
        </div>
        
        {/* Info */}
        <div className="flex-1">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
            Daily Login Bonus
          </h3>
          {statusMsg ? (
            <p className="text-emerald-700 text-sm font-medium">{statusMsg}</p>
          ) : isMilestone ? (
            <p className="text-amber-700 text-sm font-medium">
              🎉 Milestone reached! Claim your bonus reward!
            </p>
          ) : (
            <p className="text-gray-600 text-sm">
              Log in every day to earn points and build your streak
            </p>
          )}
        </div>
        
        {/* Claim Button */}
        <button
          onClick={() => void handleClaim()}
          disabled={isClaiming || claimed}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium transition-colors ${
            claimed
              ? "bg-green-100 dark:bg-green-900/20 text-green-700 dark:text-green-300 cursor-default"
              : isClaiming
              ? "bg-gray-100 dark:bg-gray-700 text-gray-400 cursor-not-allowed"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          {claimed ? (
            <>
              <CheckCircle className="h-4 w-4" />
              <span>Claimed!</span>
            </>
          ) : isClaiming ? (
            <>
              <RefreshCw className="h-4 w-4 animate-spin" />
              <span>Processing...</span>
            </>
          ) : (
            <>
              <Gift className="h-4 w-4" />
              <span>+{milestoneReward} pts</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}