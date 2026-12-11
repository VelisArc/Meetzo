"use client";

import { useTranslations } from "next-intl";
import { MOOD_EMOJIS, MOOD_COLORS, type Mood, type MoodAnalytics } from "@/hooks/useWellness";
import { BarChart3 as _BarChart3, TrendingUp, TrendingDown, Smile } from "lucide-react";

interface MoodAnalyticsChartProps {
  analytics?: MoodAnalytics & {
    trend?: "improving" | "declining" | "stable";
  };
}

const TREND_COLORS = {
  improving: "text-green-500",
  declining: "text-red-500",
  stable: "text-yellow-500",
};

export function MoodAnalyticsChart({ analytics }: MoodAnalyticsChartProps) {
  const t = useTranslations("wellness");
  if (!analytics) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t("analytics.noDataTitle")}
        </h3>
        <p className="text-gray-600 dark:text-gray-400">
          {t("analytics.noDataDesc")}
        </p>
      </div>
    );
  }

  const moods = Object.entries(analytics.moodDistribution || {});
  const total = Object.values(analytics.moodDistribution || {}).reduce((a, b) => a + b, 0);
  const trend = analytics.trend || "stable";

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-4 text-center">
          <h4 className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t("analytics.totalCheckins")}</h4>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{analytics.totalCheckins || 0}</p>
        </div>
        
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-4 text-center">
          <h4 className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t("analytics.avgIntensity")}</h4>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{analytics.avgIntensity?.toFixed(1) || "—"}</p>
        </div>
        
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-4 text-center">
          <h4 className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t("analytics.streak")}</h4>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">{analytics.streak || 0}</p>
        </div>
        
        <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-4 text-center">
          <h4 className="text-sm text-gray-600 dark:text-gray-400 mb-1">{t("analytics.trend")}</h4>
          <div className="flex items-center justify-center gap-1">
            {trend === "improving" && <TrendingUp className={`h-5 w-5 ${TREND_COLORS.improving}`} />}
            {trend === "declining" && <TrendingDown className={`h-5 w-5 ${TREND_COLORS.declining}`} />}
            {trend === "stable" && <Smile className={`h-5 w-5 ${TREND_COLORS.stable}`} />}
            <span className={`font-medium ${TREND_COLORS[trend]}`}>{t(`analytics.trend${trend === "improving" ? "Improving" : trend === "declining" ? "Declining" : "Stable"}`)}</span>
          </div>
        </div>
      </div>

      {/* Mood Distribution Chart */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          {t("analytics.moodDistribution")}
        </h3>

        {moods.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400 text-center py-8">
            {t("analytics.noMoodData")}
          </p>
        ) : (
          <div className="space-y-3">
            {moods.map(([mood, count]) => {
              const m = mood as Mood;
              const percentage = total > 0 ? ((count as number) / total) * 100 : 0;
              return (
                <div key={mood}>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-2xl">{MOOD_EMOJIS[m]}</span>
                    <span className="text-sm text-gray-600 dark:text-gray-400">
                      {t.has(`moods.${m}`) ? t(`moods.${m}`) : mood.replace("_", " ").replace(/\b\w/g, l => l.toUpperCase())}
                    </span>
                    <span className="text-sm font-medium text-gray-900 dark:text-white">
                      {count} ({percentage.toFixed(1)}%)
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                    <div
                      className="h-2 rounded-full transition-all"
                      style={{
                        width: `${percentage}%`,
                        backgroundColor: MOOD_COLORS[m],
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}