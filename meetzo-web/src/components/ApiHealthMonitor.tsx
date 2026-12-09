"use client";

import { useTranslations } from "next-intl";
import { Activity, AlertCircle, AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { useApiHealth, useHealthSummary } from "@/hooks/useApiHealth";

interface ApiHealthMonitorProps {
  showEndpoints?: boolean;
  className?: string;
}

export function ApiHealthMonitor({ showEndpoints = false, className = "" }: ApiHealthMonitorProps) {
  const t = useTranslations("settingsHub.health");
  const { data: health, isLoading, error } = useApiHealth();
  const { data: summary } = useHealthSummary();

  if (isLoading) {
    return (
      <div className={`rounded-xl border border-slate-200 bg-white p-5 ${className}`}>
        <h3 className="mb-4 text-base font-semibold text-slate-900">{t("title")}</h3>
        <div className="animate-pulse space-y-3">
          <div className="h-6 w-40 rounded bg-slate-200" />
          <div className="grid grid-cols-3 gap-3">
            {[...Array(3)].map((_, index) => (
              <div key={index} className="h-16 rounded bg-slate-200" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  const hasSamples = Boolean(health?.hasSamples && health.totalRequests > 0);
  const isHealthy = health?.status === "healthy";
  const isDegraded = health?.status === "degraded";

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-5 ${className}`}>
      <div className="mb-4 flex items-center gap-2">
        <Activity className="h-5 w-5 text-slate-500" />
        <h3 className="text-base font-semibold text-slate-900">{t("title")}</h3>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          {t("loadFailed")}
        </div>
      )}

      {health ? (
        <>
          {summary && (
            <div className="mb-4 flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>{t("requestsLastHour", { count: summary.responsesInLastHour.toLocaleString() })}</span>
              {summary.hasSamples && <span>{t("uptime", { percent: summary.uptime.toFixed(1) })}</span>}
              {summary.slowestEndpoint && <span>{t("slowest", { endpoint: summary.slowestEndpoint })}</span>}
            </div>
          )}

          {!hasSamples && (
            <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
              {t("empty")}
            </div>
          )}

          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <div className="rounded-lg bg-slate-50 p-4 text-center">
              <p className="text-2xl font-bold text-slate-900">{(health.totalRequests ?? 0).toLocaleString()}</p>
              <p className="mt-1 text-xs text-slate-500">{t("totalRequests")}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 text-center">
              <p className="text-2xl font-bold text-slate-900">{hasSamples ? `${Math.round(health.avgResponseTime ?? 0)} ms` : "—"}</p>
              <p className="mt-1 text-xs text-slate-500">{t("avgResponse")}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 text-center">
              <p className={`text-2xl font-bold ${health.status === "critical" ? "text-rose-600" : health.status === "degraded" ? "text-amber-600" : "text-emerald-600"}`}>
                {hasSamples ? `${(health.errorRate ?? 0).toFixed(1)}%` : "—"}
              </p>
              <p className="mt-1 text-xs text-slate-500">{t("errorRate")}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 text-center">
              <p className="text-2xl font-bold text-slate-900">{health.latencySamples > 0 ? `${Math.round(health.p95ResponseTime)} ms` : "—"}</p>
              <p className="mt-1 text-xs text-slate-500">P95</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-4 text-center">
              <p className="text-2xl font-bold text-slate-900">{health.latencySamples > 0 ? `${Math.round(health.p99ResponseTime)} ms` : "—"}</p>
              <p className="mt-1 text-xs text-slate-500">P99</p>
            </div>
          </div>

          {hasSamples && (
            <div className="mb-4 flex items-center justify-center gap-2 py-2">
              {isHealthy ? <CheckCircle2 className="h-6 w-6 text-emerald-500" /> : isDegraded ? <AlertCircle className="h-6 w-6 text-amber-500" /> : <AlertTriangle className="h-6 w-6 text-rose-500" />}
              <span className="text-lg font-bold text-slate-900">
                {isHealthy ? t("statusHealthy") : isDegraded ? t("statusDegraded") : t("statusDown")}
              </span>
            </div>
          )}

          {hasSamples && (health.errorCount ?? 0) > 0 && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3">
              <p className="text-sm text-rose-700">{t("errorsLastHour", { count: health.errorCount })}</p>
            </div>
          )}

          {showEndpoints && health.endpoints && health.endpoints.length > 0 && (
            <div>
              <h4 className="mb-2 text-sm font-medium text-slate-700">{t("monitored")}</h4>
              <div className="space-y-1.5">
                {health.endpoints.slice(0, 12).map((endpoint) => (
                  <div key={endpoint} className="flex items-center justify-between rounded bg-slate-50 p-2">
                    <code className="font-mono text-[11px] text-slate-700">{endpoint}</code>
                    <span className="text-[11px] text-slate-400">{t("endpointActive")}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="py-8 text-center">
          <Clock className="mx-auto mb-3 h-10 w-10 text-slate-300" />
          <p className="text-sm text-slate-500">{t("empty")}</p>
        </div>
      )}
    </div>
  );
}
