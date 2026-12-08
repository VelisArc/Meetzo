"use client";

import { useTranslations } from "next-intl";
import { AlertCircle, Clock, Image as ImageIcon, MessageCircle, Shield, TrendingUp, Users } from "lucide-react";
import { getRateLimitStatus, useUserRateLimits } from "@/hooks/useRateLimits";

const SCOPE_ICONS: Record<string, React.ElementType> = {
  login: Shield,
  otp: Clock,
  token_refresh: Shield,
  google_signin: Users,
  swipe: TrendingUp,
  profile: Shield,
  message: MessageCircle,
  photo: ImageIcon,
  push: AlertCircle,
  match: Users,
  "rate-requests": AlertCircle,
};

const SCOPE_PRIORITY = [
  "login", "otp", "token_refresh", "google_signin",
  "swipe", "profile", "message", "photo", "push",
  "match", "rate-requests",
];

export function RateLimitOverview() {
  const t = useTranslations("settingsHub.limits");
  const { data, isLoading, error } = useUserRateLimits();

  if (isLoading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="mb-4 text-base font-semibold text-slate-900">{t("title")}</h3>
        <div className="animate-pulse space-y-3">
          {[...Array(5)].map((_, index) => (
            <div key={index} className="h-8 rounded bg-slate-200" />
          ))}
        </div>
      </div>
    );
  }

  const limits = data?.limits || [];
  const latestByScope = new Map<string, (typeof limits)[number]>();
  for (const limit of limits) {
    const current = latestByScope.get(limit.scope);
    if (!current || new Date(limit.window_start).getTime() > new Date(current.window_start).getTime()) {
      latestByScope.set(limit.scope, limit);
    }
  }
  const scopes = [...latestByScope.keys()].sort((a, b) => {
    const aIndex = SCOPE_PRIORITY.indexOf(a);
    const bIndex = SCOPE_PRIORITY.indexOf(b);
    if (aIndex === -1 && bIndex === -1) return 0;
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  const scopeLabel = (scope: string): string => {
    try {
      return t(`scopes.${scope}`);
    } catch {
      return scope.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center gap-2">
        <Shield className="h-5 w-5 text-slate-500" />
        <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {t("loadFailed")}
        </div>
      )}

      {scopes.length === 0 ? (
        <p className="text-sm text-slate-500">{t("empty")}</p>
      ) : (
        <div className="space-y-3">
          {scopes.map((scope) => {
            const limit = latestByScope.get(scope);
            if (!limit) return null;
            const status = getRateLimitStatus(Number(limit.remaining) || 0, Number(limit.limit) || 1);
            const ScopeIcon = SCOPE_ICONS[scope];
            const barTone = status.isCritical ? "bg-rose-500" : status.isLow ? "bg-amber-500" : "bg-emerald-500";
            const countTone = status.isCritical ? "text-rose-600" : status.isLow ? "text-amber-600" : "text-emerald-600";

            return (
              <div key={scope} className="rounded-lg bg-slate-50 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white">
                    {ScopeIcon ? <ScopeIcon className="h-5 w-5 text-slate-500" /> : <Shield className="h-5 w-5 text-slate-500" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-slate-600">{scopeLabel(scope)}</span>
                      <span className={`shrink-0 font-mono text-xs font-medium ${countTone}`}>
                        {status.remaining}/{status.limit}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-slate-200">
                      <div className={`h-2 rounded-full transition-all ${barTone}`} style={{ width: `${status.percentage}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-xs leading-relaxed text-slate-500">{t("hint")}</p>
    </div>
  );
}