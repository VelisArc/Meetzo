"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { getApiUrl } from "@/lib/api";
import { useAppStore } from "@/lib/store";
import { 
  Brain, Users, DollarSign, TrendingUp, Heart, Shield, 
  MessageCircle, Award, AlertCircle, 
  CheckCircle as _CheckCircle, Loader2 
} from "lucide-react";

interface PersonalityAssessment {
  bigFive: {
    openness: number;
    conscientiousness: number;
    extraversion: number;
    agreeableness: number;
    neuroticism: number;
  };
  mbtiType: string;
  attachmentStyle: string;
  loveLanguage: string;
  communicationStyle: string;
  conflictResolution: string;
  insights: Array<{
    category: string;
    title: string;
    description: string;
    priority: string;
  }>;
}

interface FriendRecommendation {
  targetUid: string;
  reason: string;
  score: number;
  explanation: string;
  sharedInterests: string[];
  mutualFriends: number;
}

interface CreatorAnalytics {
  metrics: {
    totalSubscribers: number;
    totalRevenue: number;
    churnRate: number;
    topContent: Array<{ title: string; views: number; earnings: number }>;
  };
}

interface ChurnPrediction {
  riskLevel: string;
  probability: number;
  keyFactors: Array<{ factor: string; impact: string; description: string }>;
  recommendedActions: string[];
}

interface RelationshipHealth {
  overallScore: number;
  dimensions: Array<{ name: string; score: number; trend: string }>;
  alerts: Array<{ type: string; message: string; severity: number }>;
}

interface SafetyScore {
  overallScore: number;
  factors: Array<{ factor: string; score: number; status: string }>;
  badges: Array<{ name: string; description: string; icon: string; tier: string }>;
}

export function EcosystemFeaturesDemo() {
  const t = useTranslations("ecosystemDemo");
  const [activeTab, setActiveTab] = useState<"personality" | "social" | "creator" | "analytics" | "health" | "safety">("personality");
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<{
    personality?: PersonalityAssessment;
    friends?: FriendRecommendation[];
    creator?: CreatorAnalytics;
    churn?: ChurnPrediction;
    health?: RelationshipHealth;
    safety?: SafetyScore;
  }>({});

  const tabs = [
    { id: "personality", label: t("tabPersonality"), icon: Brain, color: "text-purple-600" },
    { id: "social", label: t("tabSocial"), icon: Users, color: "text-blue-600" },
    { id: "creator", label: t("tabCreator"), icon: DollarSign, color: "text-green-600" },
    { id: "analytics", label: t("tabAnalytics"), icon: TrendingUp, color: "text-orange-600" },
    { id: "health", label: t("tabHealth"), icon: Heart, color: "text-pink-600" },
    { id: "safety", label: t("tabSafety"), icon: Shield, color: "text-red-600" },
  ];

  const fetchData = useCallback(async (tab: typeof activeTab) => {
    setLoading(true);
    try {
      switch (tab) {
        case "personality":
          const personalityRes = await fetch(getApiUrl("/api/personality/me"), {
            headers: { Authorization: `Bearer ${useAppStore.getState().idToken ?? ""}` },
          });
          if (personalityRes.ok) {
            const result = await personalityRes.json();
            setData({ personality: result.assessment || result });
          }
          break;
        case "social":
          const friendsRes = await fetch(getApiUrl("/api/social/recommendations?limit=5"), {
            headers: { Authorization: `Bearer ${useAppStore.getState().idToken ?? ""}` },
          });
          if (friendsRes.ok) {
            const result = await friendsRes.json();
            setData({ friends: Array.isArray(result) ? result : result.recommendations });
          }
          break;
        case "creator":
          const creatorRes = await fetch(getApiUrl("/api/creators/me/analytics?period=month"), {
            headers: { Authorization: `Bearer ${useAppStore.getState().idToken ?? ""}` },
          });
          if (creatorRes.ok) {
            const result = await creatorRes.json();
            setData({ creator: result.analytics });
          }
          break;
        case "analytics":
          const churnRes = await fetch(getApiUrl("/api/predictions/churn"), {
            headers: { Authorization: `Bearer ${useAppStore.getState().idToken ?? ""}` },
          });
          if (churnRes.ok) {
            const result = await churnRes.json();
            setData({ churn: result.prediction });
          }
          break;
        case "health":
          // Would need coupleId from context
          break;
        case "safety":
          const safetyRes = await fetch(getApiUrl("/api/safety/score"), {
            headers: { Authorization: `Bearer ${useAppStore.getState().idToken ?? ""}` },
          });
          if (safetyRes.ok) {
            const result = await safetyRes.json();
            setData({ safety: result.score });
          }
          break;
      }
    } catch (error) {
      console.error(`Failed to fetch ${tab} data:`, error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(activeTab);
  }, [activeTab, fetchData]);

  const renderPersonality = () => {
    const p = data.personality;
    if (!p) return <div className="text-center py-8 text-gray-500">{t("personalityEmpty")}</div>;

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {[
            { label: t("traitOpenness"), value: p.bigFive.openness, color: "bg-purple-500" },
            { label: t("traitConscientiousness"), value: p.bigFive.conscientiousness, color: "bg-blue-500" },
            { label: t("traitExtraversion"), value: p.bigFive.extraversion, color: "bg-green-500" },
            { label: t("traitAgreeableness"), value: p.bigFive.agreeableness, color: "bg-yellow-500" },
            { label: t("traitEmotionalStability"), value: 100 - p.bigFive.neuroticism, color: "bg-pink-500" },
          ].map((trait) => (
            <div key={trait.label} className="bg-white rounded-lg p-4 border">
              <div className="flex items-center justify-between mb-2">
                <span className="font-medium">{trait.label}</span>
                <span className="text-2xl font-bold">{trait.value}</span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className={`h-full ${trait.color} rounded-full transition-all`} style={{ width: `${trait.value}%` }} />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          {[
            { label: t("mbtiType"), value: p.mbtiType, icon: Award },
            { label: t("attachmentStyle"), value: p.attachmentStyle.replace("_", " "), icon: Heart },
            { label: t("loveLanguage"), value: p.loveLanguage.replace("_", " "), icon: MessageCircle },
            { label: t("communication"), value: p.communicationStyle, icon: MessageCircle },
            { label: t("conflictStyle"), value: p.conflictResolution.replace("_", " "), icon: AlertCircle },
          ].map((item) => (
            <div key={item.label} className="bg-white rounded-lg p-4 border flex items-center gap-3">
              <item.icon className="text-gray-400" size={20} />
              <div>
                <p className="text-sm text-gray-500">{item.label}</p>
                <p className="font-medium capitalize">{item.value}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <h3 className="font-semibold">{t("personalizedInsights")}</h3>
          {p.insights.map((insight, i) => (
            <div key={i} className="bg-white rounded-lg p-4 border border-l-4 border-purple-500">
              <div className="flex items-start gap-3">
                <span className={`px-2 py-1 text-xs rounded-full ${insight.priority === "high" ? "bg-red-100 text-red-700" : insight.priority === "medium" ? "bg-yellow-100 text-yellow-700" : "bg-green-100 text-green-700"}`}>
                  {insight.priority}
                </span>
                <div className="flex-1">
                  <p className="font-medium">{insight.title}</p>
                  <p className="text-sm text-gray-600 mt-1">{insight.description}</p>
                  <p className="text-xs text-gray-500 mt-1">{t("categoryLabel", { category: insight.category })}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderSocial = () => {
    const friends = data.friends;
    if (!friends || friends.length === 0) return <div className="text-center py-8 text-gray-500">{t("noFriendRecs")}</div>;

    return (
      <div className="space-y-4">
        <h3 className="font-semibold">{t("recommendedConnections")}</h3>
        {friends.map((friend, i) => (
          <div key={i} className="bg-white rounded-lg p-4 border flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-lg">
              {String.fromCharCode(65 + (i % 26))}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-medium">{t("userLabel", { id: friend.targetUid.slice(0, 8) })}</span>
                <span className={`px-2 py-1 text-xs rounded-full ${getReasonColor(friend.reason)}`}>
                  {friend.reason.replace("_", " ")}
                </span>
                <span className="text-sm text-gray-500">{t("matchScore", { score: Math.round(friend.score) })}</span>
              </div>
              <p className="text-sm text-gray-600">{friend.explanation}</p>
              {friend.sharedInterests.length > 0 && (
                <div className="flex gap-1 mt-2 flex-wrap">
                  {friend.sharedInterests.slice(0, 3).map((interest, j) => (
                    <span key={j} className="px-2 py-0.5 text-xs bg-gray-100 rounded">{interest}</span>
                  ))}
                </div>
              )}
            </div>
            <button className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition">
              {t("connect")}
            </button>
          </div>
        ))}
      </div>
    );
  };

  const renderCreator = () => {
    const c = data.creator;
    if (!c) return <div className="text-center py-8 text-gray-500">{t("creatorEmpty")}</div>;

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: t("subscribers"), value: c.metrics.totalSubscribers.toLocaleString(), icon: Users, color: "text-blue-600" },
            { label: t("revenue"), value: `$${(c.metrics.totalRevenue / 100).toLocaleString()}`, icon: DollarSign, color: "text-green-600" },
            { label: t("churnRate"), value: `${(c.metrics.churnRate * 100).toFixed(1)}%`, icon: TrendingUp, color: c.metrics.churnRate > 0.1 ? "text-red-600" : "text-green-600" },
            { label: t("topContent"), value: c.metrics.topContent.length.toString(), icon: Award, color: "text-purple-600" },
          ].map((stat) => (
            <div key={stat.label} className="bg-white rounded-lg p-4 border flex items-center gap-3">
              <div className={`p-2 rounded-lg bg-opacity-10 ${stat.color}bg`}><stat.icon /></div>
              <div>
                <p className="text-sm text-gray-500">{stat.label}</p>
                <p className="text-2xl font-bold">{stat.value}</p>
              </div>
            </div>
          ))}
        </div>

        <div>
          <h3 className="font-semibold mb-3">{t("topPerformingContent")}</h3>
          <div className="space-y-2">
            {c.metrics.topContent.map((content, i) => (
              <div key={i} className="bg-white rounded-lg p-3 border flex items-center justify-between">
                <div>
                  <p className="font-medium">{content.title}</p>
                  <p className="text-sm text-gray-500">{t("contentStats", { views: content.views, earnings: (content.earnings / 100).toFixed(2) })}</p>
                </div>
                <span className="text-green-600 font-medium">${(content.earnings / 100).toFixed(2)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const renderAnalytics = () => {
    const churn = data.churn;
    if (!churn) return <div className="text-center py-8 text-gray-500">{t("loadingChurn")}</div>;

    const riskColors = { low: "text-green-600 bg-green-100", medium: "text-yellow-600 bg-yellow-100", high: "text-orange-600 bg-orange-100", critical: "text-red-600 bg-red-100" };

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-lg p-6 border">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xl font-bold">{t("churnRiskTitle")}</h3>
              <p className="text-gray-600">{t("churnRiskDesc")}</p>
            </div>
            <div className={`px-4 py-2 rounded-full ${riskColors[churn.riskLevel as keyof typeof riskColors]}`}>
              {churn.riskLevel.toUpperCase()} - {Math.round(churn.probability * 100)}%
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <h4 className="font-semibold mb-3">{t("keyRiskFactors")}</h4>
            <div className="space-y-2">
              {churn.keyFactors.map((factor, i) => (
                <div key={i} className="bg-white rounded-lg p-3 border flex items-center gap-3">
                  <span className={`px-2 py-1 text-xs rounded-full ${factor.impact === "negative" ? "bg-red-100 text-red-700" : "bg-green-100 text-green-700"}`}>
                    {factor.impact}
                  </span>
                  <div className="flex-1">
                    <p className="font-medium">{factor.factor.replace("_", " ")}</p>
                    <p className="text-sm text-gray-600">{factor.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="font-semibold mb-3">{t("recommendedActions")}</h4>
            <div className="space-y-2">
              {churn.recommendedActions.map((action, i) => (
                <div key={i} className="bg-white rounded-lg p-3 border flex items-center gap-3">
                  <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-bold">{i + 1}</span>
                  <p className="text-gray-700">{action}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderHealth = () => {
    const health = data.health;
    if (!health) return (
      <div className="text-center py-8 text-gray-500">
        <Heart className="mx-auto mb-4 text-gray-300" size={48} />
        <p>{t("healthEmptyTitle")}</p>
        <p className="text-sm">{t("healthEmptyDesc")}</p>
      </div>
    );

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-lg p-6 border">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xl font-bold">{t("healthScoreTitle")}</h3>
              <p className="text-gray-600">{t("healthScoreDesc")}</p>
            </div>
            <div className="text-4xl font-bold text-pink-600">{health.overallScore}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {health.dimensions.map((dim) => (
            <div key={dim.name} className="bg-white rounded-lg p-4 border">
              <div className="flex items-center justify-between mb-2">
                <span className="font-medium capitalize">{dim.name.replace("_", " ")}</span>
                <span className={`text-sm ${dim.trend === "improving" ? "text-green-600" : dim.trend === "declining" ? "text-red-600" : "text-gray-500"}`}>
                  {dim.trend === "improving" ? "↑" : dim.trend === "declining" ? "↓" : "→"}
                </span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className={`h-full rounded-full transition-all ${dim.score >= 70 ? "bg-green-500" : dim.score >= 40 ? "bg-yellow-500" : "bg-red-500"}`} style={{ width: `${dim.score}%` }} />
              </div>
              <p className="text-2xl font-bold text-center mt-2">{dim.score}</p>
            </div>
          ))}
        </div>

        {health.alerts.length > 0 && (
          <div>
            <h3 className="font-semibold mb-3">{t("activeAlerts")}</h3>
            <div className="space-y-2">
              {health.alerts.map((alert, i) => (
                <div key={i} className="bg-white rounded-lg p-3 border border-l-4 border-red-500 flex items-center gap-3">
                  <AlertCircle className="text-red-500" size={20} />
                  <div>
                    <p className="font-medium">{alert.message}</p>
                    <p className="text-sm text-gray-500">{t("severityLabel", { severity: alert.severity })}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const renderSafety = () => {
    const safety = data.safety;
    if (!safety) return <div className="text-center py-8 text-gray-500">{t("loadingSafety")}</div>;

    return (
      <div className="space-y-6">
        <div className="bg-white rounded-lg p-6 border">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-xl font-bold">{t("safetyScoreTitle")}</h3>
              <p className="text-gray-600">{t("safetyScoreDesc")}</p>
            </div>
            <div className={`text-4xl font-bold ${safety.overallScore >= 70 ? "text-green-600" : safety.overallScore >= 40 ? "text-yellow-600" : "text-red-600"}`}>
              {safety.overallScore}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {safety.factors.map((factor) => (
            <div key={factor.factor} className="bg-white rounded-lg p-4 border">
              <div className="flex items-center justify-between mb-2">
                <span className="font-medium">{factor.factor.replace("_", " ")}</span>
                <span className={`px-2 py-1 text-xs rounded-full ${factor.status === "good" ? "bg-green-100 text-green-700" : factor.status === "warning" ? "bg-yellow-100 text-yellow-700" : "bg-red-100 text-red-700"}`}>
                  {factor.status}
                </span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${factor.score >= 70 ? "bg-green-500" : factor.score >= 40 ? "bg-yellow-500" : "bg-red-500"}`} style={{ width: `${factor.score}%` }} />
              </div>
              <p className="text-sm text-gray-600 mt-1">{t("scoreLabel", { score: factor.score })}</p>
            </div>
          ))}
        </div>

        {safety.badges.length > 0 && (
          <div>
            <h3 className="font-semibold mb-3">{t("earnedBadges")}</h3>
            <div className="flex flex-wrap gap-3">
              {safety.badges.map((badge, i) => (
                <div key={i} className="bg-white rounded-lg p-3 border flex items-center gap-3">
                  <div className={`p-2 rounded-lg ${badge.tier === "gold" ? "bg-yellow-100" : badge.tier === "silver" ? "bg-gray-100" : "bg-amber-100"}`}>
                    <span className="text-2xl">{getBadgeIcon(badge.icon)}</span>
                  </div>
                  <div>
                    <p className="font-medium">{badge.name}</p>
                    <p className="text-sm text-gray-600">{badge.description}</p>
                    <span className={`text-xs px-2 py-0.5 rounded ${badge.tier === "gold" ? "bg-yellow-100 text-yellow-700" : badge.tier === "silver" ? "bg-gray-100 text-gray-700" : "bg-amber-100 text-amber-700"}`}>
                      {badge.tier}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const getReasonColor = (reason: string) => {
    const colors: Record<string, string> = {
      mutual_friends: "bg-blue-100 text-blue-700",
      shared_interests: "bg-green-100 text-green-700",
      same_circle: "bg-purple-100 text-purple-700",
      same_location: "bg-orange-100 text-orange-700",
      similar_lifestyle: "bg-pink-100 text-pink-700",
      mutual_matches: "bg-red-100 text-red-700",
    };
    return colors[reason] || "bg-gray-100 text-gray-700";
  };

  const getBadgeIcon = (icon: string) => {
    const icons: Record<string, string> = {
      "shield-check": "🛡️",
      "badge-check": "✅",
      "phone": "📞",
      "bell": "🔔",
    };
    return icons[icon] || "🏆";
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <span className="text-sm text-gray-500">{t("requiresAuth")}</span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all whitespace-nowrap ${
              activeTab === tab.id
                ? `bg-${tab.color.replace("text-", "").replace("-600", "-100")} text-${tab.color.replace("text-", "").replace("-600", "-700")}`
                : "bg-gray-100 text-gray-600 hover:bg-gray-200"
            }`}
          >
            <tab.icon size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-xl border p-6 min-h-[400px]">
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="animate-spin text-blue-600" size={32} />
            <span className="ml-3 text-gray-600">{t("loading")}</span>
          </div>
        ) : (
          <>
            {activeTab === "personality" && renderPersonality()}
            {activeTab === "social" && renderSocial()}
            {activeTab === "creator" && renderCreator()}
            {activeTab === "analytics" && renderAnalytics()}
            {activeTab === "health" && renderHealth()}
            {activeTab === "safety" && renderSafety()}
          </>
        )}
      </div>

      <div className="text-center text-sm text-gray-500">
        <p>{t("footerNote")}</p>
      </div>
    </div>
  );
}

export default EcosystemFeaturesDemo;