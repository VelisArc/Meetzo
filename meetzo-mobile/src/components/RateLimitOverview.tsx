import { useUserRateLimits, getRateLimitScopeLabel, getRateLimitColor, getRateLimitStatus } from "@/hooks/useRateLimits";
import { ActivityIndicator, Text, View } from "react-native-web";
import { AlertCircle, Shield, Clock, Image, MessageCircle, Users, TrendingUp } from "lucide-react";

const SCOPE_PRIORITY: string[] = [
  "login", "otp", "token_refresh", "google_signin",
  "swipe", "profile", "message", "photo", "push",
  "match", "rate-requests"
];

const SCOPE_ICONS: Record<string, React.ElementType> = {
  login: Shield,
  otp: Clock,
  token_refresh: Shield,
  google_signin: Users,
  swipe: TrendingUp,
  profile: Shield,
  message: MessageCircle,
  photo: Image,
  push: () => <AlertCircle className="w-4 h-4" />,
  match: Users,
  "rate-requests": AlertCircle,
};

export function RateLimitOverview() {
  const { data, isLoading, error } = useUserRateLimits();

  if (isLoading) {
    return (
      <View className="bg-white dark:bg-gray-900 rounded-xl p-6">
        <ActivityIndicator size="large" color="#3b82f6" />
        <Text className="text-center text-gray-600 dark:text-gray-400 mt-2">
          Loading rate limits...
        </Text>
      </View>
    );
  }

  const limits = data?.limits || [];
  const groupedLimits = limits.reduce((acc, limit) => {
    if (!acc[limit.scope]) {
      acc[limit.scope] = [];
    }
    acc[limit.scope].push(limit);
    return acc;
  }, {} as Record<string, typeof limits>);

  // Get most recent limit for each scope
  const latestByScope = Object.fromEntries(
    Object.entries(groupedLimits).map(([scope, scopeLimits]) => [
      scope,
      (scopeLimits as typeof limits).sort((a, b) => 
        new Date(b.window_start).getTime() - new Date(a.window_start).getTime()
      )[0]
    ])
  );

  // Sort by priority
  const sortedScopes = Object.keys(latestByScope).sort((a, b) => {
    const aIndex = SCOPE_PRIORITY.indexOf(a);
    const bIndex = SCOPE_PRIORITY.indexOf(b);
    if (aIndex === -1 && bIndex === -1) return 0;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  return (
    <View className="bg-white dark:bg-gray-900 rounded-xl p-4 mb-4">
      <View className="flex-row items-center mb-4">
        <Shield className="w-5 h-5 text-blue-500 mr-2" />
        <Text className="text-lg font-semibold text-gray-900 dark:text-white">
          Rate Limits
        </Text>
      </View>

      {error && (
        <View className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-3">
          <Text className="text-red-600 dark:text-red-400 text-sm">
            Failed to load rate limit information
          </Text>
        </View>
      )}

      {sortedScopes.length === 0 ? (
        <Text className="text-gray-500 dark:text-gray-400 text-sm">
          No rate limit data available
        </Text>
      ) : (
        <View className="space-y-3">
          {sortedScopes.map(scope => {
            const limit = latestByScope[scope];
            if (!limit) return null;
            
            const status = getRateLimitStatus(
              Number(limit.remaining) || 0,
              Number(limit.limit) || 1
            );

            const IconComponent = SCOPE_ICONS[scope];
            
            return (
              <View key={scope} className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
                <View className="flex-row items-center">
                  <View className="w-10 h-10 bg-white dark:bg-gray-900 rounded-full flex items-center justify-center">
                    {IconComponent && <IconComponent className="w-5 h-5 text-blue-500" />}
                  </View>
                  
                  <View className="flex-1 ml-3">
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="font-medium text-gray-900 dark:text-white text-sm">
                        {getRateLimitScopeLabel(scope)}
                      </Text>
                      <Text className={`text-xs font-medium ${
                        status.isCritical ? "text-red-600" : 
                        status.isLow ? "text-yellow-600" : "text-green-600"
                      }`}>
                        {status.remaining}/{status.limit}
                      </Text>
                    </View>
                    
                    <View className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
                      <View 
                        className="h-2 rounded-full"
                        style={{ 
                          backgroundColor: getRateLimitColor(status.isCritical, status.isLow),
                          width: `${status.percentage}%` 
                        }}
                      />
                    </View>
                  </View>
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
