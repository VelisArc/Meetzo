import { useQuery } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/api";
import { TrendingUp, Users, Eye, MessageCircle, Star } from "lucide-react";

interface SpotlightStats {
  totalImpressions: number;
  uniqueProfiles: number;
  uniqueViewers: number;
  profileViews: number;
  matchesGenerated: number;
}

interface TopProfile {
  profile_uid: string;
  impressions: number;
  full_name: string | null;
  age: number | null;
  city: string | null;
  profileViews: number;
}

interface SpotlightAnalyticsProps {
  spotlightId: string;
}

async function fetchSpotlightStats(spotlightId: string): Promise<{
  stats: SpotlightStats;
  topProfiles: TopProfile[];
  periodDays: number;
}> {
  const response = await fetch(getApiUrl(`/api/me/spotlight-analytics/${spotlightId}`), {
    credentials: "include"
  });
  if (!response.ok) throw new Error("Failed to fetch spotlight analytics");
  return response.json();
}

export function SpotlightAnalytics({ spotlightId }: SpotlightAnalyticsProps) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["spotlight-analytics", spotlightId],
    queryFn: () => fetchSpotlightStats(spotlightId),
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

  const { stats, topProfiles } = data;

  const metrics = [
    { label: "Impressions", value: stats.totalImpressions.toLocaleString(), icon: Eye, color: "text-blue-600" },
    { label: "Profiles Seen", value: stats.uniqueProfiles.toLocaleString(), icon: Users, color: "text-green-600" },
    { label: "Profile Views", value: stats.profileViews.toLocaleString(), icon: Eye, color: "text-purple-600" },
    { label: "Matches Generated", value: stats.matchesGenerated.toLocaleString(), icon: MessageCircle, color: "text-pink-600" },
    { label: "Unique Viewers", value: stats.uniqueViewers.toLocaleString(), icon: Users, color: "text-indigo-600" },
  ];

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6 space-y-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center">
        <TrendingUp className="w-5 h-5 mr-2 text-orange-500" />
        Spotlight Analytics
      </h3>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {metrics.map((metric) => (
          <div key={metric.label} className="text-center p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
            <metric.icon className={`w-6 h-6 mx-auto mb-1 ${metric.color}`} />
            <p className={`text-2xl font-bold ${metric.color}`}>{metric.value}</p>
            <p className="text-xs text-gray-600 dark:text-gray-400">{metric.label}</p>
          </div>
        ))}
      </div>

      {/* Conversion Metrics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Engagement Rate</h4>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">
            {stats.totalImpressions > 0
              ? ((stats.profileViews / stats.totalImpressions) * 100).toFixed(1)
              : "0.0"}
            %
          </p>
        </div>

        <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-4">
          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Match Rate</h4>
          <p className="text-2xl font-bold text-gray-900 dark:text-white">
            {stats.totalImpressions > 0
              ? ((stats.matchesGenerated / stats.totalImpressions) * 100).toFixed(1)
              : "0.0"}
            %
          </p>
        </div>
      </div>

      {/* Top Profiles */}
      {topProfiles.length > 0 && (
        <div>
          <h4 className="text-sm font-medium text-gray-700 dark:text-gray-300 mb-3 flex items-center">
            <Star className="w-4 h-4 mr-2 text-yellow-500" />
            Top Profile Views
          </h4>
          <div className="space-y-3">
            {topProfiles.map((profile, index) => (
              <div key={profile.profile_uid} className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                <div className="flex items-center space-x-3">
                  <span className="w-6 h-6 rounded-full bg-yellow-100 dark:bg-yellow-900 flex items-center justify-center text-sm font-medium">
                    {index + 1}
                  </span>
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">
                      {profile.full_name || "Anonymous"}
                    </p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {profile.age ? `${profile.age} • ` : ""}
                      {profile.city || "Unknown location"}
                    </p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="font-semibold text-gray-900 dark:text-white">
                    {profile.impressions.toLocaleString()}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">
                    {profile.profileViews} profile views
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
