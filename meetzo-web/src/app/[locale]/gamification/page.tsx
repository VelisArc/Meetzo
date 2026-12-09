"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/api";
import { useRouter } from "@/i18n/navigation";
import { Trophy, Target, Flame, Zap, Star, Crown, Gem, Coins, TrendingUp, Award, Medal, Sparkles as _Sparkles, Loader2, Calendar, Clock as _Clock, CheckCircle, Circle, Lock as _Lock, ArrowRight, Shield, Heart, MessageSquare, Users, Gamepad2 as _Gamepad2, Coffee as _Coffee, BookOpen as _BookOpen, Dumbbell, Trophy as _TrophyIcon, Crown as CrownIcon } from "lucide-react";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */
interface UserLevel {
  level: number;
  xp: number;
  totalXp: number;
  xpToNext: number;
  prestige: number;
  progressPercent: number;
}

interface Currency {
  coins: number;
  credits: number;
  gems: number;
}

interface Streak {
  type: string;
  current: number;
  longest: number;
  lastActivity: string;
  isActive: boolean;
  freezes: number;
}

interface Quest {
  id: string;
  questId: string;
  name: string;
  description: string;
  icon: string;
  type: string;
  status: string;
  progress: Record<string, number>;
  objectives: QuestObjective[];
  rewards: QuestReward[];
  startedAt?: string;
  completedAt?: string;
  expiresAt?: string;
}

interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  rarity: string;
  points: number;
  category: string;
  earnedAt: string;
}

interface QuestObjective {
  id: string;
  description: string;
  target: number;
}

interface QuestReward {
  type: string;
  value: number | string;
  itemId?: string;
}

interface LeaderboardRewardTier {
  rank: number;
  rankEnd?: number;
  rewards: QuestReward[];
}

interface LeaderboardMeta {
  key: string;
  name: string;
  description: string;
  period: string;
  max_entries?: number;
}

interface LeaderboardEntry {
  userId: string;
  rank: number;
  score: number;
  userName: string;
  userPhotos: string[];
  userLevel: number;
}

const QUEST_TYPE_COLORS = {
  daily: "bg-blue-100 text-blue-700",
  weekly: "bg-purple-100 text-purple-700",
  monthly: "bg-pink-100 text-pink-700",
  seasonal: "bg-amber-100 text-amber-700",
  one_time: "bg-green-100 text-green-700",
  chain: "bg-indigo-100 text-indigo-700",
};

const RARITY_COLORS = {
  common: "bg-gray-100 text-gray-700 border-gray-200",
  uncommon: "bg-green-100 text-green-700 border-green-200",
  rare: "bg-blue-100 text-blue-700 border-blue-200",
  epic: "bg-purple-100 text-purple-700 border-purple-200",
  legendary: "bg-amber-100 text-amber-700 border-amber-200",
};

const RARITY_ICONS = {
  common: Circle,
  uncommon: CheckCircle,
  rare: Star,
  epic: Crown,
  legendary: Trophy,
};

const STREAK_TYPES = [
  { type: "login", label: "Daily Login", icon: Calendar, color: "blue" },
  { type: "swipe", label: "Daily Swipe", icon: Flame, color: "orange" },
  { type: "message", label: "Daily Message", icon: MessageSquare, color: "green" },
  { type: "match", label: "Weekly Match", icon: Heart, color: "pink" },
  { type: "date", label: "Monthly Date", icon: Calendar, color: "purple" },
  { type: "event", label: "Event Attendance", icon: Users, color: "indigo" },
  { type: "wellness", label: "Wellness", icon: Dumbbell, color: "emerald" },
];

export default function GamificationPage() {
  const t = useTranslations("gamification");
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [level, setLevel] = useState<UserLevel | null>(null);
  const [currency, setCurrency] = useState<Currency>({ coins: 0, credits: 0, gems: 0 });
  const [streaks, setStreaks] = useState<Streak[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [achievements, setAchievements] = useState<{ earned: Achievement[]; inProgress: Achievement[] }>({ earned: [], inProgress: [] });
  const [leaderboards, setLeaderboards] = useState<LeaderboardMeta[]>([]);
  const [selectedLeaderboard, setSelectedLeaderboard] = useState<string | null>(null);
  const [leaderboardData, setLeaderboardData] = useState<{ entries: LeaderboardEntry[]; userRank: number | null; userEntry: LeaderboardEntry | null; rewards: LeaderboardRewardTier[] } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<"overview" | "quests" | "achievements" | "leaderboards">("overview");
  const [claimingQuest, setClaimingQuest] = useState<string | null>(null);

  const fetchDashboard = async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch("/api/gamification/dashboard");
      if (res.ok) {
        const data = await res.json();
        setLevel(data.level);
        setCurrency(data.currency);
        setStreaks(data.streaks);
        setQuests(data.quests);
        setAchievements(data.achievements);
        setLeaderboards(data.leaderboards);
      }
    } catch (err) {
      console.error("Failed to fetch dashboard:", err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const claimQuest = async (questId: string) => {
    setClaimingQuest(questId);
    try {
      const res = await apiFetch(`/api/gamification/challenges/${questId}/claim`, { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        alert(`${t("claimed")}! ${data.rewards?.map((r: QuestReward) => `${r.value} ${r.type}`).join(", ")}`);
        fetchDashboard();
      } else {
        const err = await res.json();
        alert(err.error || t("claimFailed"));
      }
    } catch (err) {
      console.error("Claim quest failed:", err);
    } finally {
      setClaimingQuest(null);
    }
  };

  const claimDailyBonus = async () => {
    try {
      const res = await apiFetch("/api/gamification/wallet/daily-bonus", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        alert(`${t("dailyBonusClaimed")}! +${data.coins} ${t("coins")}, +${data.xp} XP`);
        fetchDashboard();
      } else {
        const err = await res.json();
        alert(err.error || t("claimFailed"));
      }
    } catch (err) {
      console.error("Daily bonus failed:", err);
    }
  };

  const updateStreak = async (type: string) => {
    try {
      const res = await apiFetch("/api/gamification/streaks/update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type }),
      });
      if (res.ok) {
        fetchDashboard();
      }
    } catch (err) {
      console.error("Update streak failed:", err);
    }
  };

  const fetchLeaderboard = async (key: string) => {
    setSelectedLeaderboard(key);
    try {
      const res = await apiFetch(`/api/gamification/leaderboards?key=${encodeURIComponent(key)}`);
      if (res.ok) {
        const data = await res.json();
        setLeaderboardData(data);
      }
    } catch (err) {
      console.error("Fetch leaderboard failed:", err);
    }
  };

  const getRarityColor = (rarity: string) => RARITY_COLORS[rarity as keyof typeof RARITY_COLORS] || RARITY_COLORS.common;

  const getQuestTypeColor = (type: string) => QUEST_TYPE_COLORS[type as keyof typeof QUEST_TYPE_COLORS] || "bg-gray-100 text-gray-700";

  const formatTimeRemaining = (expiresAt: string) => {
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (diff <= 0) return t("expired");
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    if (hours > 0) return `${hours}h ${minutes}m ${t("remaining")}`;
    return `${minutes}m ${t("remaining")}`;
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case "completed": return <CheckCircle className="w-5 h-5 text-green-500" />;
      case "in_progress": return <Flame className="w-5 h-5 text-orange-500 animate-pulse" />;
      case "available": return <Target className="w-5 h-5 text-blue-500" />;
      case "claimed": return <Trophy className="w-5 h-5 text-amber-500" />;
      default: return <Circle className="w-5 h-5 text-gray-400" />;
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-primary mb-2">{t("signInRequired")}</h2>
          <p className="text-primary/60 mb-4">{t("signInRequiredDesc")}</p>
          <button
            onClick={() => router.push("/auth?returnUrl=/gamification")}
            className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            {t("signIn")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-primary flex items-center gap-2">
              <Trophy className="w-10 h-10 text-primary" />
              {t("title")}
            </h1>
            <p className="text-primary/60 mt-1">{t("subtitle")}</p>
          </div>
          <button
            onClick={claimDailyBonus}
            className="px-6 py-3 text-sm font-semibold text-white bg-gradient-to-r from-amber-500 to-orange-500 rounded-xl hover:from-amber-600 hover:to-orange-600 transition-all flex items-center gap-2"
          >
            <Calendar className="w-5 h-5" />
            {t("dailyBonus")}
          </button>
        </div>
      </div>

      {/* Level & Currency Bar */}
      {level && (
        <div className="mb-8 grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2 bg-gradient-to-r from-primary/10 to-primary/5 rounded-2xl p-6 border border-primary/10">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="p-3 rounded-xl bg-primary/20">
                  <Crown className="w-6 h-6 text-primary" />
                </div>
                <div>
                  <p className="text-sm text-primary/60">{t("level")}</p>
                  <p className="text-3xl font-bold text-primary">{level.level}</p>
                </div>
              </div>
              {level.prestige > 0 && (
                <div className="flex items-center gap-2 text-amber-500">
                  <CrownIcon className="w-5 h-5" />
                  <span className="font-bold">Prestige {level.prestige}</span>
                </div>
              )}
            </div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm text-primary/70">{t("xpToNextLevel")}</span>
              <span className="text-sm font-semibold text-primary">{level.xp}/{level.xp + level.xpToNext} XP</span>
            </div>
            <div className="h-3 bg-primary/10 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-full transition-all"
                style={{ width: `${level.progressPercent}%` }}
              />
            </div>
            <p className="text-xs text-primary/60 mt-2">{t("totalXp")}: {level.totalXp.toLocaleString()} XP</p>
          </div>

          <div className="bg-white border border-primary/10 rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-xl bg-amber-100">
                <Coins className="w-5 h-5 text-amber-600" />
              </div>
              <div>
                <p className="text-sm text-primary/60">{t("coins")}</p>
                <p className="text-2xl font-bold text-primary">{currency.coins.toLocaleString()}</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-xl bg-purple-100">
                <Gem className="w-5 h-5 text-purple-600" />
              </div>
              <div>
                <p className="text-sm text-primary/60">{t("gems")}</p>
                <p className="text-2xl font-bold text-primary">{currency.gems.toLocaleString()}</p>
              </div>
            </div>
          </div>

          <div className="bg-white border border-primary/10 rounded-2xl p-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-xl bg-blue-100">
                <Shield className="w-5 h-5 text-blue-600" />
              </div>
              <div>
                <p className="text-sm text-primary/60">{t("credits")}</p>
                <p className="text-2xl font-bold text-primary">{currency.credits.toLocaleString()}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("quests")}
              className="w-full mt-4 px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              {t("getMore")}
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="mb-6 border-b border-primary/10">
        <nav className="flex gap-1" aria-label="Tabs">
          <button
            onClick={() => setActiveTab("overview")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "overview" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Zap className="w-4 h-4 inline mr-1" />
            {t("tabs.overview")}
          </button>
          <button
            onClick={() => setActiveTab("quests")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "quests" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Target className="w-4 h-4 inline mr-1" />
            {t("tabs.quests")} ({quests.filter(q => q.status === "completed").length})
          </button>
          <button
            onClick={() => setActiveTab("achievements")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "achievements" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <Award className="w-4 h-4 inline mr-1" />
            {t("tabs.achievements")} ({achievements.earned.length})
          </button>
          <button
            onClick={() => setActiveTab("leaderboards")}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              activeTab === "leaderboards" ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
            }`}
          >
            <TrendingUp className="w-4 h-4 inline mr-1" />
            {t("tabs.leaderboards")}
          </button>
        </nav>
      </div>

      {/* Tab Content */}
      <div className="bg-white border border-primary/10 rounded-2xl overflow-hidden">
        {isLoading && (
          <div className="p-12 text-center">
            <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto mb-4" />
            <p className="text-primary/60">{t("loading")}</p>
          </div>
        )}

        {/* Overview Tab */}
        {activeTab === "overview" && !isLoading && (
          <div className="p-6 space-y-8">
            {/* Streaks */}
            <div>
              <h3 className="font-semibold text-primary mb-4 flex items-center gap-2">
                <Flame className="w-5 h-5" />
                {t("streaks")}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {STREAK_TYPES.map(streakType => {
                  const streak = streaks.find(s => s.type === streakType.type);
                  const StreakIcon = streakType.icon;
                  const isActive = streak?.isActive;
                  const current = streak?.current || 0;
                  const longest = streak?.longest || 0;

                  return (
                    <div key={streakType.type} className={`p-4 rounded-xl border-2 transition-all ${isActive ? "border-green-200 bg-green-50" : "border-primary/10"}`}>
                      <div className="flex items-center justify-between mb-3">
                        <div className={`p-3 rounded-xl ${isActive ? "bg-green-100" : "bg-primary/10"}`}>
                          <StreakIcon className={`w-6 h-6 ${isActive ? `text-${streakType.color}-600` : "text-primary/50"}`} />
                        </div>
                        {isActive && <Flame className="w-5 h-5 text-orange-500 animate-pulse" />}
                      </div>
                      <h4 className="font-semibold text-primary mb-1">{streakType.label}</h4>
                      <div className="flex items-baseline gap-1 mb-1">
                        <span className="text-3xl font-bold text-primary">{current}</span>
                        <span className="text-primary/60">{t("days")}</span>
                      </div>
                      <p className="text-sm text-primary/60">{t("longest")}: {longest} {t("days")}</p>
                      {(streak?.freezes ?? 0) > 0 && (
                        <p className="text-xs text-amber-600 mt-1 flex items-center gap-1">
                          <Shield className="w-3 h-3" />
                          {streak?.freezes} {t("freezesAvailable")}
                        </p>
                      )}
                      {isActive && (
                        <button
                          onClick={() => updateStreak(streakType.type)}
                          className="w-full mt-3 px-3 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
                        >
                          {t("markComplete")}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Active Quests */}
            <div>
              <h3 className="font-semibold text-primary mb-4 flex items-center gap-2">
                <Target className="w-5 h-5" />
                {t("activeQuests")}
              </h3>
              <div className="space-y-3">
                {quests
                  .filter(q => q.status !== "claimed" && q.status !== "expired")
                  .slice(0, 5)
                  .map(quest => {
                    const objectives = quest.objectives;
                    const progress = quest.progress;
                    const completedCount = objectives.filter((obj) => (progress[obj.id] || 0) >= obj.target).length;
                    const totalCount = objectives.length;
                    const isCompleted = quest.status === "completed";

                    return (
                      <div key={quest.id} className={`p-4 rounded-xl border-2 ${isCompleted ? "border-green-200 bg-green-50" : "border-primary/10"}`}>
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-3">
                            <span className="text-3xl">{quest.icon}</span>
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-semibold text-primary">{quest.name}</h4>
                                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getQuestTypeColor(quest.type)}`}>
                                  {t(`questType.${quest.type}`)}
                                </span>
                                {getStatusIcon(quest.status)}
                              </div>
                              <p className="text-sm text-primary/60">{quest.description}</p>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="w-32 h-2 bg-primary/10 rounded-full overflow-hidden mb-2">
                              <div
                                className="h-full bg-primary rounded-full transition-all"
                                style={{ width: `${(completedCount / totalCount) * 100}%` }}
                              />
                            </div>
                            <p className="text-xs text-primary/60">{completedCount}/{totalCount} {t("objectives")}</p>
                            {quest.expiresAt && (
                              <p className="text-xs text-amber-600">{formatTimeRemaining(quest.expiresAt)}</p>
                            )}
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          {objectives.map((obj) => (
                            <div key={obj.id} className="flex items-center gap-2 text-sm">
                              <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${(progress[obj.id] || 0) >= obj.target ? "border-green-500 bg-green-500 text-white" : "border-primary/20 text-primary/50"}`}>
                                {(progress[obj.id] || 0) >= obj.target ? <CheckCircle className="w-3 h-3" /> : (progress[obj.id] || 0)}
                              </span>
                              <span className="truncate">{obj.description}</span>
                            </div>
                          ))}
                        </div>
                        {isCompleted && claimingQuest !== quest.id && (
                          <button
                            onClick={() => claimQuest(quest.id)}
                            className="w-full mt-3 px-4 py-2 rounded-xl bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition-colors"
                          >
                            {t("claimRewards")}
                          </button>
                        )}
                        {claimingQuest === quest.id && (
                          <div className="w-full mt-3 px-4 py-2 rounded-xl bg-primary/10 text-primary text-sm font-medium text-center">
                            <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
                            {t("claiming")}
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>

            {/* Recent Achievements */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-primary flex items-center gap-2">
                  <Medal className="w-5 h-5" />
                  {t("recentAchievements")}
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {achievements.earned.slice(0, 8).map(ach => {
                  const RarityIcon = RARITY_ICONS[ach.rarity as keyof typeof RARITY_ICONS] || Circle;
                  return (
                    <div key={ach.id} className={`p-3 rounded-xl border ${getRarityColor(ach.rarity)}`}>
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-white/50">
                          <span className="text-2xl">{ach.icon}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-primary truncate">{ach.name}</p>
                          <p className="text-xs text-primary/60 truncate">{ach.description}</p>
                        </div>
                        <RarityIcon className="w-5 h-5 text-primary/50" />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Quests Tab */}
        {activeTab === "quests" && !isLoading && (
          <div className="p-6">
            <div className="space-y-4">
              {["daily", "weekly", "monthly", "one_time"].map(type => {
                const typeQuests = quests.filter(q => q.type === type);
                if (typeQuests.length === 0) return null;

                return (
                  <div key={type}>
                    <h4 className="font-semibold text-primary mb-3 flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getQuestTypeColor(type)}`}>
                        {t(`questType.${type}`)}
                      </span>
                      ({typeQuests.filter(q => q.status === "completed").length}/{typeQuests.length})
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {typeQuests.map(quest => {
                        const objectives = quest.objectives;
                        const progress = quest.progress;
                        const completedCount = objectives.filter((obj) => (progress[obj.id] || 0) >= obj.target).length;
                        const totalCount = objectives.length;
                        const isCompleted = quest.status === "completed";

                        return (
                          <div key={quest.id} className={`p-4 rounded-xl border-2 ${isCompleted ? "border-green-200 bg-green-50" : "border-primary/10"}`}>
                            <div className="flex items-start justify-between mb-3">
                              <div className="flex items-center gap-3">
                                <span className="text-3xl">{quest.icon}</span>
                                <div>
                                  <h4 className="font-semibold text-primary">{quest.name}</h4>
                                  <p className="text-sm text-primary/60">{quest.description}</p>
                                </div>
                              </div>
                              {getStatusIcon(quest.status)}
                            </div>
                            <div className="mb-3">
                              <div className="w-full h-2 bg-primary/10 rounded-full overflow-hidden mb-1">
                                <div
                                  className="h-full bg-primary rounded-full transition-all"
                                  style={{ width: `${(completedCount / totalCount) * 100}%` }}
                                />
                              </div>
                              <p className="text-xs text-primary/60">{completedCount}/{totalCount} {t("objectives")}</p>
                            </div>
                            <div className="space-y-1">
                              {objectives.map((obj) => (
                                <div key={obj.id} className="flex items-center gap-2 text-sm">
                                  <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${(progress[obj.id] || 0) >= obj.target ? "border-green-500 bg-green-500 text-white" : "border-primary/20 text-primary/50"}`}>
                                    {(progress[obj.id] || 0) >= obj.target ? <CheckCircle className="w-3 h-3" /> : (progress[obj.id] || 0)}
                                  </span>
                                  <span className="truncate">{obj.description}</span>
                                </div>
                              ))}
                            </div>
                            <div className="mt-3 pt-3 border-t border-primary/10">
                              <div className="flex items-center justify-between text-sm text-primary/60">
                                <span>{t("rewards")}:</span>
                                <span>{quest.rewards.map((r) => `+${r.value} ${r.type}`).join(", ")}</span>
                              </div>
                            </div>
                            {isCompleted && claimingQuest !== quest.id && (
                              <button
                                onClick={() => claimQuest(quest.id)}
                                className="w-full mt-3 px-4 py-2 rounded-xl bg-green-500 text-white text-sm font-medium hover:bg-green-600 transition-colors"
                              >
                                {t("claimRewards")}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Achievements Tab */}
        {activeTab === "achievements" && !isLoading && (
          <div className="p-6">
            <div className="mb-6 flex items-center justify-between">
              <h3 className="font-semibold text-primary flex items-center gap-2">
                <Award className="w-5 h-5" />
                {t("allAchievements")}
              </h3>
              <div className="text-sm text-primary/60">
                {achievements.earned.length} / {achievements.earned.length + achievements.inProgress.length} {t("unlocked")}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[...achievements.earned, ...achievements.inProgress]
                .sort((a, b) => {
                  const rarityOrder = { legendary: 5, epic: 4, rare: 3, uncommon: 2, common: 1 };
                  return (rarityOrder[b.rarity as keyof typeof rarityOrder] || 0) - (rarityOrder[a.rarity as keyof typeof rarityOrder] || 0);
                })
                .map(ach => {
                  const isEarned = achievements.earned.some(e => e.id === ach.id);
                  const RarityIcon = RARITY_ICONS[ach.rarity as keyof typeof RARITY_ICONS] || Circle;

                  return (
                    <div key={ach.id} className={`p-4 rounded-xl border-2 transition-all ${isEarned ? getRarityColor(ach.rarity) : "border-primary/10 opacity-60"}`}>
                      <div className="flex items-start gap-3">
                        <div className={`p-3 rounded-xl ${isEarned ? "bg-white/50" : "bg-primary/5"}`}>
                          <span className="text-3xl">{ach.icon}</span>
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1">
                            <h4 className="font-semibold text-primary">{ach.name}</h4>
                            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${getRarityColor(ach.rarity)}`}>
                              {t(`rarity.${ach.rarity}`)}
                            </span>
                          </div>
                          <p className="text-sm text-primary/60 mb-2">{ach.description}</p>
                          <div className="flex items-center gap-2 text-xs text-primary/50">
                            <span className="flex items-center gap-1">
                              <Star className="w-3 h-3" />
                              {ach.points} XP
                            </span>
                            <span className="flex items-center gap-1">
                              <Shield className="w-3 h-3" />
                              {t(`category.${ach.category}`)}
                            </span>
                          </div>
                          {isEarned && ach.earnedAt && (
                            <p className="text-xs text-primary/50 mt-2">
                              {t("earnedOn")} {new Date(ach.earnedAt).toLocaleDateString()}
                            </p>
                          )}
                        </div>
                        <RarityIcon className={`w-6 h-6 ${isEarned ? "text-primary" : "text-primary/30"}`} />
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* Leaderboards Tab */}
        {activeTab === "leaderboards" && !isLoading && (
          <div className="p-6">
            <div className="mb-6">
              <h3 className="font-semibold text-primary mb-4 flex items-center gap-2">
                <TrendingUp className="w-5 h-5" />
                {t("leaderboards")}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {leaderboards.map(lb => (
                  <button
                    key={lb.key}
                    onClick={() => fetchLeaderboard(lb.key)}
                    className={`p-4 rounded-xl border-2 text-left transition-all ${selectedLeaderboard === lb.key ? "border-primary bg-primary/5" : "border-primary/10 hover:border-primary/30"}`}
                  >
                    <div className="flex items-center gap-3 mb-2">
                      <div className="p-2 rounded-xl bg-primary/10">
                        <Trophy className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-primary">{lb.name}</h4>
                        <p className="text-xs text-primary/60 capitalize">{lb.period}</p>
                      </div>
                    </div>
                    <p className="text-sm text-primary/60">{lb.description}</p>
                    <div className="mt-3 pt-3 border-t border-primary/10 flex items-center justify-between">
                      <span className="text-xs text-primary/60">{lb.max_entries} {t("topPlayers")}</span>
                      <ArrowRight className="w-4 h-4 text-primary/50" />
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {selectedLeaderboard && leaderboardData && (
              <div className="border-t border-primary/10 pt-6">
                <div className="flex items-center justify-between mb-4">
                  <h4 className="font-semibold text-primary">{leaderboards.find(l => l.key === selectedLeaderboard)?.name}</h4>
                  {leaderboardData.userRank && (
                    <div className="flex items-center gap-4 text-sm">
                      <span className="text-primary/60">{t("yourRank")}: </span>
                      <span className="font-bold text-primary">#{leaderboardData.userRank}</span>
                      <span className="text-primary/60">({leaderboardData.userEntry?.score.toLocaleString()} {t("points")})</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {leaderboardData.entries.slice(0, 50).map((entry, index) => (
                    <div key={entry.userId} className={`p-3 rounded-xl flex items-center gap-3 ${entry.userId === user?.uid ? "bg-primary/5 border border-primary/20" : "bg-primary/5"}`}>
                      <div className={`w-10 text-center font-bold ${index < 3 ? "text-amber-500" : "text-primary/60"}`}>
                        {index < 3 ? (
                          <Medal className="w-5 h-5 mx-auto" />
                        ) : (
                          `#${index + 1}`
                        )}
                      </div>
                      <img
                        src={entry.userPhotos[0] || "/default-avatar.png"}
                        alt={entry.userName}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                      <div className="flex-1 min-w-0">
                        <p className="font-medium text-primary truncate">{entry.userName}</p>
                        <p className="text-xs text-primary/60">Level {entry.userLevel}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-bold text-primary">{entry.score.toLocaleString()}</p>
                        <p className="text-xs text-primary/60">{t("points")}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {leaderboardData.rewards && leaderboardData.rewards.length > 0 && (
                  <div className="mt-6 p-4 rounded-xl bg-primary/5 border border-primary/10">
                    <h4 className="font-semibold text-primary mb-3">{t("rewards")}</h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {leaderboardData.rewards.map((reward, i) => (
                        <div key={i} className="p-3 rounded-xl bg-white border border-primary/10">
                          <p className="font-medium text-primary">
                            {reward.rankEnd ? `${t("rank")} ${reward.rank}-${reward.rankEnd}` : `${t("rank")} ${reward.rank}`}
                          </p>
                          <p className="text-sm text-primary/60">
                            {reward.rewards.map((r) => `${r.value} ${r.type}${r.itemId ? ` (${r.itemId})` : ""}`).join(", ")}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}