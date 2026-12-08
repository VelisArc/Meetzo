"use client";

import { type MoodInsight, MOOD_EMOJIS as _MOOD_EMOJIS } from "@/hooks/useWellness";
import { Lightbulb, AlertTriangle, CheckCircle, Clock } from "lucide-react";

interface WellnessInsightsListProps {
  insights?: MoodInsight[];
}

const INSIGHT_ICONS = {
  pattern: Lightbulb,
  suggestion: AlertTriangle,
  achievement: CheckCircle,
  concern: AlertTriangle,
};

const PRIORITY_COLORS = {
  high: "border-red-500 bg-red-50 dark:bg-red-900/20",
  medium: "border-yellow-500 bg-yellow-50 dark:bg-yellow-900/20",
  low: "border-green-500 bg-green-50 dark:bg-green-900/20",
};

export function WellnessInsightsList({ insights = [] }: WellnessInsightsListProps) {
  if (insights.length === 0) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Your Insights
        </h3>
        <p className="text-gray-600 dark:text-gray-400">
          Complete some mood check-ins to receive personalized wellness insights based on your patterns.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
        Your Insights
      </h3>
      
      {insights.map((insight) => {
        const Icon = INSIGHT_ICONS[insight.insightType];
        return (
          <div
            key={insight.id}
            className={`border-l-4 p-4 rounded-lg ${PRIORITY_COLORS[insight.priority]}`}
          >
            <div className="flex items-start gap-3">
              <Icon className="h-5 w-5 mt-0.5" />
              <div className="flex-1">
                <h4 className="font-semibold text-gray-900 dark:text-white mb-1">
                  {insight.title}
                </h4>
                <p className="text-gray-600 dark:text-gray-400 text-sm mb-2">
                  {insight.description}
                </p>
                <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
                  <span className="flex items-center gap-1">
                    <Clock size={12} />
                    {new Date(insight.createdAt).toLocaleDateString()}
                  </span>
                  <span>{insight.category.replace("_", " ")}</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}