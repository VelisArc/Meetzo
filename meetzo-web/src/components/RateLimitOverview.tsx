import { useUserRateLimits, getRateLimitScopeLabel, getRateLimitColor, getRateLimitStatus } from "@/hooks/useRateLimits";
import { AlertCircle, Shield, Clock, Image, MessageCircle, Users, TrendingUp } from "lucide-react";

interface RateLimitBadgeProps {
  remaining: number;
  limit: number;
  scope: string;
}

function RateLimitBadge({ remaining, limit, scope }: RateLimitBadgeProps) {
  const status = getRateLimitStatus(remaining, limit);

  return (
    <div className="flex-1">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-medium text-gray-600 dark:text-gray-400">
          {getRateLimitScopeLabel(scope)}
        </span>
        <span className={`text-xs font-medium ${status.isCritical ? "text-red-600" : status.isLow ? "text-yellow-600" : "text-green-600"}`}>
          {remaining}/{limit}
        </span>
      </div>
      <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2">
        <div 
          className={`h-2 rounded-full transition-all ${getRateLimitColor(status.isCritical, status.isLow)}`}
          style={{ width: `${status.percentage}%` }}
        />
      </div>
    </div>
  );
}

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
  push: AlertCircle,
  match: Users,
  "rate-requests": AlertCircle,
};

export function RateLimitOverview() {
  const { data, isLoading, error } = useUserRateLimits();

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
        <div className="animate-pulse space-y-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Rate Limits</h3>
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-8 bg-gray-200 dark:bg-gray-700 rounded"></div>
          ))}
        </div>
      </div>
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
    <div className="bg-white dark:bg-gray-800 rounded-xl shadow-lg p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center">
          <Shield className="w-5 h-5 mr-2 text-blue-500" />
          Rate Limits
        </h3>
        <button className="text-xs text-blue-600 hover:underline">
          View Details
        </button>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3 mb-4">
          <p className="text-red-600 dark:text-red-400 text-sm">
            Failed to load rate limit information
          </p>
        </div>
      )}

      {sortedScopes.length === 0 ? (
        <p className="text-gray-500 dark:text-gray-400 text-sm">
          No rate limit data available
        </p>
      ) : (
        <div className="space-y-3">
          {sortedScopes.map(scope => {
            const limit = latestByScope[scope];
            if (!limit) return null;
            
            const status = getRateLimitStatus(
              Number(limit.remaining) || 0,
              Number(limit.limit) || 1
            );
            const ScopeIcon = SCOPE_ICONS[scope];

            return (
              <div key={scope} className="p-3 bg-gray-50 dark:bg-gray-700 rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 bg-white dark:bg-gray-800 rounded-full flex items-center justify-center">
                    {ScopeIcon && <ScopeIcon className="w-5 h-5 text-blue-500" />}
                  </div>
                  <RateLimitBadge 
                    remaining={status.remaining} 
                    limit={status.limit} 
                    scope={scope}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
