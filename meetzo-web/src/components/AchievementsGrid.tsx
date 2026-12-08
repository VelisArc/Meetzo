"use client";

import { useState } from "react";
import { Award, CheckCircle, Clock as _Clock, User, Heart, MessageCircle, Star, Zap } from "lucide-react";

interface AchievementsGridProps {
  claimed?: boolean;
  onClaim?: (achievement: string) => void;
}

const ACHIEVEMENTS = [
  {
    id: "first_match",
    title: "First Match",
    description: "Get your first match on Meetzo",
    icon: Heart,
    points: 50,
  },
  {
    id: "first_message",
    title: "First Message",
    description: "Send your first message to a match",
    icon: MessageCircle,
    points: 20,
  },
  {
    id: "profile_complete",
    title: "Profile Complete",
    description: "Fill out all profile sections",
    icon: User,
    points: 200,
  },
  {
    id: "verified_account",
    title: "Verified Account",
    description: "Get your profile verified",
    icon: CheckCircle,
    points: 150,
  },
  {
    id: "first_super_like",
    title: "Super Like Star",
    description: "Send your first Super Like",
    icon: Zap,
    points: 30,
  },
  {
    id: "100_total_likes",
    title: "Like Pro",
    description: "Send 100 total likes",
    icon: Star,
    points: 100,
  },
  {
    id: "500_total_likes",
    title: "Love Enthusiast",
    description: "Send 500 total likes",
    icon: Heart,
    points: 250,
  },
  {
    id: "100_messages",
    title: "Chatty Companion",
    description: "Send 100 messages",
    icon: MessageCircle,
    points: 150,
  },
  {
    id: "5_referrals",
    title: "Friend Builder",
    description: "Get 5 successful referrals",
    icon: Award,
    points: 500,
  },
  {
    id: "first_referral",
    title: "Helper Hero",
    description: "Successfully refer a friend",
    icon: Award,
    points: 100,
  },
];

export function AchievementsGrid({ claimed = false, onClaim }: AchievementsGridProps) {
  const [claiming, setClaiming] = useState<string | null>(null);
  
  const handleClaim = (id: string) => {
    if (!onClaim) return;
    setClaiming(id);
    onClaim(id);
    setTimeout(() => setClaiming(null), 1000);
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
        Achievements
      </h3>
      
      {claimed && (
        <div className="mb-4 p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
          <p className="text-sm text-yellow-800 dark:text-yellow-200">
            🎉 Keep building your streak to unlock more achievements!
          </p>
        </div>
      )}
      
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ACHIEVEMENTS.map((achievement) => {
          const Icon = achievement.icon;
          const isClaiming = claiming === achievement.id;
          
          return (
            <div
              key={achievement.id}
              className="border border-gray-200 dark:border-gray-700 rounded-lg p-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
                  <Icon className="h-5 w-5 text-gray-600 dark:text-gray-300" />
                </div>
                <div className="flex-1">
                  <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
                    {achievement.title}
                  </h4>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    {achievement.description}
                  </p>
                  <div className="flex items-center justify-between mt-2">
                    <span className="text-xs font-medium text-gray-600 dark:text-gray-300">
                      {achievement.points} pts
                    </span>
                    <button
                      onClick={() => handleClaim(achievement.id)}
                      disabled={isClaiming || claimed}
                      className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                        isClaiming
                          ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                          : claimed
                          ? "bg-green-100 text-green-700 cursor-default"
                          : "bg-blue-600 text-white hover:bg-blue-700"
                      }`}
                    >
                      {isClaiming ? "Claiming…" : claimed ? "Claimed" : "Claim"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      
      {!claimed && (
        <div className="mt-4 text-center text-gray-500 dark:text-gray-400 text-sm">
          <p>Achievements unlock as you use the app</p>
        </div>
      )}
    </div>
  );
}