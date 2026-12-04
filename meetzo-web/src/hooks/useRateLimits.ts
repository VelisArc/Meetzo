import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/database";

interface RateLimitUsage {
  uid: string;
  scope: string;
  identifier: string;
  window_start: string;
  requests: number;
  limit: number;
  remaining: number;
  last_reset: string;
  created_at: string;
  updated_at: string;
}

interface ScopeSummary {
  scope: string;
  unique_users: number;
  avg_requests: number;
  max_requests: number;
  first_request: string;
  latest_request: string;
}

interface RateLimitDashboardResponse {
  scopes: ScopeSummary[];
  period: string;
  generatedAt: string;
}

interface UserRateLimitResponse {
  limits: RateLimitUsage[];
  uid: string;
}

const fetchUserRateLimits = async (): Promise<UserRateLimitResponse> => {
  const response = await apiFetch("/api/me/rate-limits");
  if (!response.ok) throw new Error("Failed to fetch rate limits");
  return response.json();
};

const fetchAdminRateLimits = async (scope?: string): Promise<RateLimitDashboardResponse> => {
  const params = scope ? `?scope=${encodeURIComponent(scope)}` : "";
  const response = await apiFetch(`/api/admin/rate-limits${params}`);
  if (!response.ok) throw new Error("Failed to fetch rate limit dashboard");
  return response.json();
};

export function useUserRateLimits() {
  return useQuery({
    queryKey: ["user-rate-limits"],
    queryFn: fetchUserRateLimits,
    staleTime: 30 * 1000, // 30 seconds
  });
}

export function useAdminRateLimits(scope?: string) {
  return useQuery({
    queryKey: ["admin-rate-limits", scope],
    queryFn: () => fetchAdminRateLimits(scope),
    staleTime: 60 * 1000, // 1 minute
  });
}

export interface RateLimitStatus {
  remaining: number;
  limit: number;
  usage: number;
  percentage: number;
  isLow: boolean;
  isCritical: boolean;
}

export function getRateLimitStatus(remaining: number, limit: number): RateLimitStatus {
  const safeLimit = Math.max(1, limit);
  const safeRemaining = Math.max(0, Math.min(safeLimit, remaining));
  const usage = safeLimit - safeRemaining;
  const percentage = Math.round((usage / safeLimit) * 100);
  const isLow = safeRemaining <= safeLimit * 0.25;
  const isCritical = safeRemaining <= safeLimit * 0.1;

  return { remaining: safeRemaining, limit: safeLimit, usage, percentage, isLow, isCritical };
}

export function getRateLimitScopeLabel(scope: string): string {
  const labels: Record<string, string> = {
    "login": "Login Attempts",
    "token_refresh": "Token Refresh",
    "google_signin": "Google Sign-in",
    "otp": "OTP Verifications",
    "photo": "Photo Uploads",
    "profile": "Profile Updates",
    "swipe": "Swipes/Likes",
    "message": "Messages",
    "match": "Match Actions",
    "push": "Push Notifications",
    "rate-requests": "Rate Requests",
    "rate-limit": "General Rate Limit",
  };
  return labels[scope] || scope.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
}

export function getRateLimitColor(isCritical: boolean, isLow: boolean): string {
  if (isCritical) return "bg-red-500";
  if (isLow) return "bg-yellow-500";
  return "bg-green-500";
}

export interface RateLimitWarning {
  scope: string;
  message: string;
  remaining: number;
  limit: number;
}

export function checkRateLimitWarnings(limits: RateLimitUsage[]): RateLimitWarning[] {
  const warnings: RateLimitWarning[] = [];
  
  // Aggregate by scope
  const scopeLimits = new Map<string, RateLimitUsage[]>();
  for (const limit of limits) {
    if (!scopeLimits.has(limit.scope)) {
      scopeLimits.set(limit.scope, []);
    }
    scopeLimits.get(limit.scope)!.push(limit);
  }

  for (const [scope, usages] of scopeLimits) {
    const totalUsed = usages.reduce((sum, u) => sum + (u.limit - u.remaining), 0);
    const totalLimit = usages.reduce((sum, u) => sum + u.limit, 0);
    const totalRemaining = totalLimit - totalUsed;
    
    if (totalLimit > 0) {
      const usagePercent = (totalUsed / totalLimit) * 100;
      if (usagePercent >= 90) {
        warnings.push({
          scope,
          message: `High usage: ${totalUsed}/${totalLimit} requests in current window`,
          remaining: totalRemaining,
          limit: totalLimit,
        });
      }
    }
  }

  return warnings;
}