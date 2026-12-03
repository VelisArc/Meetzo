import { useQuery } from "@tanstack/react-query";
import { getUserRateLimits } from "@/lib/api";

export function useUserRateLimits() {
  return useQuery({
    queryKey: ["user-rate-limits"],
    queryFn: getUserRateLimits,
    staleTime: 30_000,
  });
}

const SCOPE_LABELS: Record<string, string> = {
  login: "Sign in",
  otp: "Email codes",
  token_refresh: "Session refresh",
  google_signin: "Google sign in",
  swipe: "Swipes",
  profile: "Profile updates",
  message: "Messages",
  photo: "Photo uploads",
  push: "Push notifications",
  match: "Matching",
  "rate-requests": "API requests",
};

export function getRateLimitScopeLabel(scope: string): string {
  return SCOPE_LABELS[scope] || scope.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function getRateLimitColor(isCritical: boolean, isLow: boolean): string {
  if (isCritical) return "#dc2626";
  if (isLow) return "#d97706";
  return "#16a34a";
}

export function getRateLimitStatus(remaining: number, limit: number) {
  const safeLimit = Math.max(1, limit);
  const safeRemaining = Math.max(0, Math.min(safeLimit, remaining));
  const percentage = Math.round((safeRemaining / safeLimit) * 100);
  return {
    remaining: safeRemaining,
    limit: safeLimit,
    percentage,
    isCritical: percentage <= 10,
    isLow: percentage > 10 && percentage <= 25,
  };
}
