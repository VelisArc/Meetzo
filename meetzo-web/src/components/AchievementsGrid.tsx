"use client";

import { useState } from "react";
import { Award, CheckCircle, Clock as _Clock, User, Heart, MessageCircle, Star, Zap } from "lucide-react";

interface AchievementsGridProps {
  claimedIds?: string[];
  onClaim?: (achievement: string) => Promise<{ claimed?: boolean; points?: number; reason?: string } | void> | void;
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

export function AchievementsGrid({ claimedIds = [], onClaim }: AchievementsGridProps) {
  const [claiming, setClaiming] = useState<string | null>(null);
  const [localClaimed, setLocalClaimed] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleClaim = async (id: string) => {
    if (!onClaim) return;
    setClaiming(id);
    setFeedback(null);
    try {
      const res = await onClaim(id);
      if (!res || res.claimed) {
        setLocalClaimed((prev) => (prev.includes(id) ? prev : [...prev, id]));
        if (res?.points) setFeedback(`Claimed +${res.points} loyalty points!`);
      } else {
        if (/already/i.test(res.reason || "")) {
          setLocalClaimed((prev) => (prev.includes(id) ? prev : [...prev, id]));
        }
        if (res.reason) setFeedback(res.reason);
      }
    } catch {
      setFeedback("Unable to claim right now.");
    } finally {
      setClaiming(null);
    }
  };

  const claimedSet = new Set([...claimedIds, ...localClaimed]);

  return (
    <div className="bg-white rounded-2xl border border-black/[0.07] shadow-sm p-6">
      <h3 className="text-lg font-semibold text-gray-900 mb-4">
        Achievements
      </h3>

      {feedback && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-xl text-sm text-amber-900">
          {feedback}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ACHIEVEMENTS.map((achievement) => {
          const Icon = achievement.icon;
          const isClaiming = claiming === achievement.id;
          const isClaimed = claimedSet.has(achievement.id);

          return (
            <div
              key={achievement.id}
              className="border border-gray-200 rounded-xl p-4 hover:border-gray-300 transition-colors"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-50 flex items-center justify-center">
                  <Icon className="h-5 w-5 text-amber-600" />
                </div>
                <div className="flex-1">
                  <h4 className="text-sm font-semibold text-gray-900">
                    {achievement.title}
                  </h4>
                  <p className="text-xs text-gray-500 mt-1">
                    {achievement.description}
                  </p>
                  <div className="flex items-center justify-between mt-3">
                    <span className="text-xs font-semibold text-amber-700">
                      +{achievement.points} pts
                    </span>
                    <button
                      onClick={() => void handleClaim(achievement.id)}
                      disabled={isClaiming || isClaimed}
                      className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                        isClaiming
                          ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                          : isClaimed
                          ? "bg-emerald-100 text-emerald-800 cursor-default"
                          : "bg-primary text-white hover:bg-primary/90"
                      }`}
                    >
                      {isClaiming ? "Claiming…" : isClaimed ? "Claimed" : "Claim"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-4 text-center text-gray-500 text-xs">
        <p>Complete milestones to claim bonus loyalty points.</p>
      </div>
    </div>
  );
}