"use client";

import { useState, useEffect, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl } from "@/lib/api";
import { Sparkles, Zap, TrendingUp, Users, Heart, Star, RefreshCw, Loader2 as _Loader2 } from "lucide-react";
import type { UserProfile } from "@/types/profile";

/* eslint-disable @next/next/no-img-element -- member-uploaded images come from arbitrary CDN/R2 URLs; next/image would need a remotePatterns entry per host */
export interface AIRecommendation {
  id: string;
  type: "profile" | "event" | "circle" | "content" | "gift" | "icebreaker" | "match";
  score: number;
  confidence: number;
  reasons: string[];
  metadata: Record<string, unknown>;
  strategy: "collaborative" | "content" | "hybrid" | "popularity" | "trending" | "cold_start" | "diversity";
  explanation: string;
}

export interface RecommendationContext {
  surface: "discover" | "matches" | "feed" | "explore" | "notifications" | "email" | "push";
  filters?: Record<string, unknown>;
  limit: number;
  offset: number;
}

interface AIRecommendationsProps {
  surface?: RecommendationContext["surface"];
  limit?: number;
  onRecommendationClick?: (rec: AIRecommendation) => void;
  className?: string;
}

export function AIRecommendations({
  surface = "discover",
  limit = 10,
  onRecommendationClick,
  className = "",
}: AIRecommendationsProps) {
  const t = useTranslations("aiRecommendations");
  const { user, getIdToken } = useAuth();
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const fetchRecommendations = useCallback(async (isRefresh = false) => {
    if (!user) return;
    
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const idToken = await getIdToken();
      const response = await fetch(getApiUrl("/api/recommendations"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          surface,
          limit,
          offset: 0,
          filters: {},
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch recommendations: ${response.status}`);
      }

      const data = await response.json();
      setRecommendations(data.recommendations || []);
    } catch (err) {
      console.error("Failed to fetch AI recommendations:", err);
      setError(err instanceof Error ? err.message : "Failed to load recommendations");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, getIdToken, surface, limit]);

  useEffect(() => {
    fetchRecommendations();
  }, [fetchRecommendations]);

  const handleFeedback = async (recommendationId: string, action: "click" | "dismiss" | "like" | "pass") => {
    if (!user) return;
    
    try {
      const idToken = await getIdToken();
      await fetch(getApiUrl("/api/recommendations/feedback"), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          recommendationId,
          action,
          surface,
        }),
      });
    } catch (err) {
      console.error("Failed to send feedback:", err);
    }
  };

  if (loading) {
    return (
      <div className={`space-y-4 ${className}`}>
        {[...Array(3)].map((_, i) => (
          <AIRecommendationSkeleton key={i} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className={`p-4 rounded-xl bg-rose-50 border border-rose-200 ${className}`}>
        <p className="text-rose-700 text-sm">{t("error", { message: error })}</p>
        <button
          onClick={() => fetchRecommendations(true)}
          className="mt-2 text-xs font-semibold text-primary hover:underline"
        >
          {t("retry")}
        </button>
      </div>
    );
  }

  return (
    <div className={`space-y-4 ${className}`}>
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-primary">{t("title")}</h3>
        <button
          onClick={() => fetchRecommendations(true)}
          disabled={refreshing}
          className="flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 disabled:opacity-50"
          aria-label={t("refresh")}
        >
          <RefreshCw size={14} className={refreshing ? "animate-spin" : ""} />
          {t("refresh")}
        </button>
      </div>

      {recommendations.length === 0 ? (
        <div className="text-center py-8 text-primary/60">
          <Sparkles size={32} className="mx-auto mb-2 opacity-50" />
          <p className="text-sm">{t("noRecommendations")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {recommendations.map((rec) => (
            <AIRecommendationCard
              key={rec.id}
              recommendation={rec}
              onClick={() => {
                handleFeedback(rec.id, "click");
                onRecommendationClick?.(rec);
              }}
              onDismiss={() => handleFeedback(rec.id, "dismiss")}
              onLike={() => handleFeedback(rec.id, "like")}
              onPass={() => handleFeedback(rec.id, "pass")}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AIRecommendationCard({
  recommendation,
  onClick,
  onDismiss,
  onLike,
  onPass,
}: {
  recommendation: AIRecommendation;
  onClick: () => void;
  onDismiss: () => void;
  onLike: () => void;
  onPass: () => void;
}) {
  const t = useTranslations("aiRecommendations");
  const profile = recommendation.metadata.profile as UserProfile | undefined;

  const strategyIcons = {
    collaborative: Users,
    content: Heart,
    hybrid: Sparkles,
    popularity: TrendingUp,
    trending: Zap,
    cold_start: Star,
    diversity: Users,
  };

  const StrategyIcon = strategyIcons[recommendation.strategy] || Sparkles;

  return (
    <div
      className="group relative p-4 rounded-2xl bg-white border border-primary/10 shadow-sm hover:shadow-md transition-all duration-200"
      onClick={onClick}
    >
      <div className="flex gap-3">
        {profile?.photos?.[0] ? (
          <img
            src={profile.photos[0]}
            alt={profile.fullName}
            className="w-16 h-16 rounded-xl object-cover flex-shrink-0"
          />
        ) : (
          <div className="w-16 h-16 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Sparkles size={24} className="text-primary/50" />
          </div>
        )}

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="flex-1">
              <h4 className="font-semibold text-primary truncate">
                {profile?.fullName || "Unknown"}
                {profile?.age && <span className="ml-2 text-sm text-primary/60">{profile.age}</span>}
              </h4>
              {profile?.city && (
                <p className="text-xs text-primary/50 mt-0.5">{profile.city}</p>
              )}
            </div>
            <button
              onClick={(e) => { e.stopPropagation(); onDismiss(); }}
              className="p-1.5 rounded-lg text-primary/40 hover:text-primary hover:bg-primary/10 transition-colors flex-shrink-0"
              aria-label={t("dismiss")}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {recommendation.reasons.slice(0, 3).map((reason, i) => (
              <span
                key={i}
                className="px-2 py-0.5 text-[10px] font-medium bg-primary/10 text-primary/80 rounded-full"
              >
                {reason}
              </span>
            ))}
            {recommendation.reasons.length > 3 && (
              <span className="px-2 py-0.5 text-[10px] font-medium bg-primary/10 text-primary/60 rounded-full">
                +{recommendation.reasons.length - 3} more
              </span>
            )}
          </div>

          <div className="mt-3 flex items-center gap-3 text-xs text-primary/50">
            <span className="flex items-center gap-1">
              <StrategyIcon size={12} />
              {recommendation.strategy.replace("_", " ")}
            </span>
            <span className="flex items-center gap-1">
              <Zap size={12} />
              {Math.round(recommendation.score)}% match
            </span>
            <span className="flex items-center gap-1">
              <Star size={12} fill="currentColor" className="text-amber-500" />
              {Math.round(recommendation.confidence * 100)}% confidence
            </span>
          </div>
        </div>
      </div>

      <div className="mt-3 pt-3 border-t border-primary/5 flex items-center justify-end gap-2">
        <button
          onClick={(e) => { e.stopPropagation(); onPass(); }}
          className="px-3 py-1.5 text-xs font-semibold text-primary/60 hover:bg-primary/5 rounded-lg transition-colors"
        >
          {t("pass")}
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onLike(); }}
          className="px-3 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-emerald-500 to-teal-600 hover:opacity-90 rounded-lg transition-all"
        >
          {t("like")}
        </button>
      </div>

      {recommendation.explanation && (
        <details className="group-open:mt-3">
          <summary className="text-xs text-primary/50 cursor-pointer hover:text-primary/70 flex items-center gap-1">
            <span>{t("whyThisRecommendation")}</span>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="transition-transform group-open:rotate-180">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </summary>
          <p className="mt-2 text-xs text-primary/60 bg-primary/5 p-2 rounded-lg">{recommendation.explanation}</p>
        </details>
      )}
    </div>
  );
}

function AIRecommendationSkeleton() {
  return (
    <div className="p-4 rounded-2xl bg-white border border-primary/10 animate-pulse">
      <div className="flex gap-3">
        <div className="w-16 h-16 rounded-xl bg-primary/10 flex-shrink-0" />
        <div className="flex-1 space-y-3">
          <div className="h-4 w-3/4 bg-primary/10 rounded" />
          <div className="h-3 w-1/2 bg-primary/10 rounded" />
          <div className="flex gap-1.5">
            <span className="px-2 py-0.5 h-5 bg-primary/10 rounded-full" />
            <span className="px-2 py-0.5 h-5 bg-primary/10 rounded-full" />
          </div>
          <div className="flex gap-3">
            <div className="h-3 w-24 bg-primary/10 rounded" />
            <div className="h-3 w-20 bg-primary/10 rounded" />
            <div className="h-3 w-24 bg-primary/10 rounded" />
          </div>
        </div>
      </div>
    </div>
  );
}