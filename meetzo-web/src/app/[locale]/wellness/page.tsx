"use client";

import { useState } from "react";
import { useMoodCheckin, useMoodAnalytics, useWellnessInsights, useDailyMoodStats } from "@/hooks/useWellness";
import { MoodCheckinForm } from "@/components/MoodCheckinForm";
import { MoodAnalyticsChart } from "@/components/MoodAnalyticsChart";
import { WellnessInsightsList } from "@/components/WellnessInsightsList";
import { DailyMoodCalendar } from "@/components/DailyMoodCalendar";
import { useAuth } from "@/components/AuthProvider";
import { useIsMounted } from "@/hooks/useIsMounted";
import { Loader2, BarChart3 as _BarChart3, Lightbulb as _Lightbulb, Calendar as _Calendar } from "lucide-react";

export default function WellnessPage() {
  const { user } = useAuth();
  const _isMounted = useIsMounted();
  
  const [activeTab, setActiveTab] = useState<"checkin" | "analytics" | "insights" | "calendar">("checkin");
  
  // Use the wellness hooks
  const { mutateAsync: checkinAsync, isPending: isCheckinPending } = useMoodCheckin();
  const { data: analytics, isLoading: isAnalyticsLoading } = useMoodAnalytics();
  const { data: insights, isLoading: isInsightsLoading } = useWellnessInsights();
  const { data: dailyStats, isLoading: isDailyStatsLoading } = useDailyMoodStats();

  if (!user) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Sign in Required
        </h2>
        <p className="text-gray-600 dark:text-gray-400">
          Please sign in to track your wellness and view insights.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-1 flex gap-2">
        <button
          onClick={() => setActiveTab("checkin")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "checkin"
              ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Daily Check-in
        </button>
        <button
          onClick={() => setActiveTab("analytics")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "analytics"
              ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Analytics
        </button>
        <button
          onClick={() => setActiveTab("insights")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "insights"
              ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Insights
        </button>
        <button
          onClick={() => setActiveTab("calendar")}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
            activeTab === "calendar"
              ? "bg-blue-100 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300"
              : "text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          Calendar
        </button>
      </div>

      {/* Daily Check-in Tab */}
      {activeTab === "checkin" && (
        <MoodCheckinForm 
          onSubmit={(data) => {
            checkinAsync(data);
          }}
          isSubmitting={isCheckinPending}
        />
      )}

      {/* Analytics Tab */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          {isAnalyticsLoading ? (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 flex justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : (
            <MoodAnalyticsChart analytics={analytics} />
          )}
        </div>
      )}

      {/* Insights Tab */}
      {activeTab === "insights" && (
        <div className="space-y-6">
          {isInsightsLoading ? (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 flex justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : (
            <WellnessInsightsList insights={insights} />
          )}
        </div>
      )}

      {/* Calendar Tab */}
      {activeTab === "calendar" && (
        <div className="space-y-6">
          {isDailyStatsLoading ? (
            <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 flex justify-center">
              <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
            </div>
          ) : (
            <DailyMoodCalendar dailyStats={dailyStats} />
          )}
        </div>
      )}
    </div>
  );
}