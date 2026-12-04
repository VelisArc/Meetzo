import { useQuery } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/api";
import { TrendingUp, Users, Eye } from "lucide-react";

interface SpotlightStats {
  totalImpressions: number;
  uniqueViewers: number;
  profileViews: number;
}

interface SpotlightAnalyticsProps {
  spotlightId: string;
  periodDays: number;
}

async function fetchSpotlightStats(spotlightId: string, periodDays: number): Promise<{
  stats: SpotlightStats;
  periodDays: number;
}> {
  const url = new URL(getApiUrl(`/api/me/spotlight-analytics/${encodeURIComponent(spotlightId)}`));
  url.searchParams.set("days", String(periodDays));
  const response = await fetch(url, {
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch spotlight analytics");
  return response.json();
}

export function SpotlightAnalytics({ spotlightId, periodDays }: SpotlightAnalyticsProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["spotlight-analytics", spotlightId, periodDays],
    queryFn: () => fetchSpotlightStats(spotlightId, periodDays),
    staleTime: 60 * 1000,
  });

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Spotlight Analytics</h3>
        <div className="animate-pulse space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="text-center">
                <div className="h-8 bg-gray-200 dark:bg-gray-700 rounded mb-2"></div>
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded"></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Spotlight Analytics</h3>
        <p className="text-red-600 text-sm">Failed to load analytics</p>
      </div>
    );
  }

  if (!data) return null;

  const { stats } = data;

  const metrics = [
    { label: "Impressions", value: stats.totalImpressions.toLocaleString(), icon: Eye, color: "text-blue-600" },
    { label: "Unique Viewers", value: stats.uniqueViewers.toLocaleString(), icon: Users, color: "text-green-600" },
    { label: "Profile Views", value: stats.profileViews.toLocaleString(), icon: Eye, color: "text-purple-600" },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 space-y-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center">
        <TrendingUp className="w-5 h-5 mr-2 text-orange-500" />
        Spotlight Analytics
      </h3>

      {/* Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
            <metric.icon className={`w-6 h-6 mx-auto mb-1 ${metric.color}`} />
            <p className={`text-2xl font-bold ${metric.color}`}>{metric.value}</p>
            <p className="text-xs text-gray-600 dark:text-gray-400">{metric.label}</p>
          </div>
        ))}
      </div>

      <div className="rounded-lg bg-gray-50 p-4 dark:bg-gray-700">
        <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300">Engagement rate</h4>
        <p className="mt-1 text-2xl font-bold text-gray-900 dark:text-white">
          {stats.totalImpressions ? ((stats.profileViews / stats.totalImpressions) * 100).toFixed(1) : "0.0"}%
        </p>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Profile clicks divided by impressions for the selected period.</p>
      </div>
    </div>
  );
}
