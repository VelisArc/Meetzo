"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Activity, AlertCircle, Loader2, RefreshCw } from "lucide-react";
import { apiFetch } from "@/lib/database";

type UsageDays = 7 | 30 | 90;
type UsageMeasures = {
  requests: number;
  successful: number;
  rateLimited: number;
  clientErrors: number;
  serverErrors: number;
};
type DailyUsage = UsageMeasures & { date: string };
type EndpointUsage = UsageMeasures & { endpoint: string };
type UsageResponse = {
  error?: string;
  keyId?: string;
  days?: number;
  retentionDays?: number;
  lastRequestedAt?: string | null;
  totals?: UsageMeasures;
  daily?: DailyUsage[];
  endpoints?: EndpointUsage[];
};
type UsageKey = { id: string; name: string; prefix: string; isActive: boolean; expiresAt: string | null };

const PERIODS: UsageDays[] = [7, 30, 90];
const EMPTY_TOTALS: UsageMeasures = { requests: 0, successful: 0, rateLimited: 0, clientErrors: 0, serverErrors: 0 };

function localDateLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" })
    .format(new Date(date + "T12:00:00"));
}

export default function DeveloperApiUsagePanel({ keys }: { keys: UsageKey[] }) {
  const t = useTranslations("developerApiKeys");
  const locale = useLocale();
  const numberFormat = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const [selectedKeyId, setSelectedKeyId] = useState(() => keys.find((key) => key.isActive)?.id || keys[0]?.id || "");
  const [days, setDays] = useState<UsageDays>(30);
  const [data, setData] = useState<UsageResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const requestSequence = useRef(0);

  useEffect(() => {
    if (!keys.some((key) => key.id === selectedKeyId)) {
      setSelectedKeyId(keys.find((key) => key.isActive)?.id || keys[0]?.id || "");
    }
  }, [keys, selectedKeyId]);

  const load = useCallback(async () => {
    const requestId = ++requestSequence.current;
    if (!selectedKeyId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setData(null);
    try {
      const path = "/api/integrations/api-keys/" + encodeURIComponent(selectedKeyId) + "/usage?days=" + days;
      const response = await apiFetch(path, { cache: "no-store" });
      const payload = await response.json().catch(() => ({})) as UsageResponse;
      if (!response.ok) throw new Error(payload.error || t("usageLoadFailed"));
      if (requestId !== requestSequence.current) return;
      setData(payload);
    } catch {
      if (requestId !== requestSequence.current) return;
      setData(null);
      setError(t("usageLoadFailed"));
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [days, selectedKeyId, t]);

  useEffect(() => {
    void load();
    return () => { requestSequence.current += 1; };
  }, [load]);

  const dailySeries = useMemo(() => {
    const byDate = new Map((data?.daily || []).map((item) => [item.date, item]));
    const today = new Date();
    return Array.from({ length: days }, (_, index) => {
      const offset = days - index - 1;
      const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset))
        .toISOString().slice(0, 10);
      return byDate.get(date) || { date, ...EMPTY_TOTALS };
    });
  }, [data, days]);

  const totals = data?.totals || EMPTY_TOTALS;
  const maxRequests = Math.max(1, ...dailySeries.map((item) => item.requests));
  const selectedKey = keys.find((key) => key.id === selectedKeyId);

  if (keys.length === 0) return null;

  return (
    <section aria-labelledby="developer-api-usage-title" className="mt-5 rounded-2xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/5 text-primary"><Activity size={17} /></div>
          <div className="min-w-0"><h3 id="developer-api-usage-title" className="font-bold text-primary">{t("usageTitle")}</h3><p className="mt-0.5 text-[11px] leading-5 text-gray-500">{t("usageHint")}</p></div>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading || !selectedKeyId} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"><RefreshCw size={13} className={loading ? "animate-spin" : ""} />{t("usageRefresh")}</button>
      </header>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-gray-700">
          <span className="shrink-0">{t("usageKey")}</span>
          <select value={selectedKeyId} onChange={(event) => setSelectedKeyId(event.target.value)} className="min-h-9 max-w-[min(72vw,24rem)] rounded-lg border border-gray-200 bg-white px-2 text-xs font-medium">
            {keys.map((key) => <option key={key.id} value={key.id}>{key.name} · {key.prefix}</option>)}
          </select>
        </label>
        <div role="group" aria-label={t("usagePeriod")} className="inline-flex rounded-lg border border-gray-200 p-0.5">
          {PERIODS.map((period) => <button key={period} type="button" aria-pressed={days === period} onClick={() => setDays(period)} className={"min-h-8 rounded-md px-2.5 text-[11px] font-semibold " + (days === period ? "bg-primary text-white" : "text-gray-600 hover:bg-gray-50")}>{period} {t("days")}</button>)}
        </div>
      </div>

      {error && <div role="alert" className="mt-4 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2.5 text-xs text-rose-800"><AlertCircle size={15} />{error}<button type="button" onClick={() => void load()} className="ml-auto font-semibold underline">{t("usageRetry")}</button></div>}
      {loading && !data ? <div className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500"><Loader2 size={17} className="animate-spin" />{t("usageLoading")}</div>
        : data && <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[
              [t("usageRequests"), totals.requests, "text-primary"],
              [t("usageSuccessful"), totals.successful, "text-emerald-700"],
              [t("usageLimited"), totals.rateLimited, "text-amber-700"],
              [t("usageClientErrors"), totals.clientErrors, "text-orange-700"],
              [t("usageServerErrors"), totals.serverErrors, "text-rose-700"],
            ].map(([label, value, tone]) => <div key={String(label)} className="rounded-xl bg-gray-50 px-3 py-2.5"><p className="text-[10px] leading-4 text-gray-500">{label}</p><p className={"mt-0.5 text-lg font-bold " + tone}>{numberFormat.format(Number(value))}</p></div>)}
          </div>

          <div className="mt-5 rounded-xl border border-gray-100 p-3">
            <div className="flex items-center justify-between gap-3"><h4 className="text-xs font-semibold text-gray-800">{t("usageDaily")}</h4><span className="text-[10px] text-gray-500">{days} {t("days")}</span></div>
            <div role="img" aria-label={t("usageChartDescription", { requests: numberFormat.format(totals.requests), days })} className="mt-3 flex h-28 items-end gap-[3px]" style={{ minWidth: 0 }}>
              {dailySeries.map((item) => {
                const height = item.requests === 0 ? "2px" : Math.max(5, (item.requests / maxRequests) * 100) + "%";
                return <div key={item.date} title={localDateLabel(item.date, locale) + ": " + numberFormat.format(item.requests)} className="group flex h-full min-w-0 flex-1 items-end">
                  <div className="w-full rounded-t-sm bg-sky-600 transition-opacity group-hover:bg-sky-800" style={{ height }} />
                </div>;
              })}
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-gray-500"><span>{dailySeries[0] ? localDateLabel(dailySeries[0].date, locale) : ""}</span><span>{dailySeries[dailySeries.length - 1] ? localDateLabel(dailySeries[dailySeries.length - 1].date, locale) : ""}</span></div>
            <p className="sr-only">{dailySeries.map((item) => localDateLabel(item.date, locale) + ": " + item.requests).join("; ")}</p>
          </div>

          <div className="mt-5">
            <h4 className="mb-2 text-xs font-semibold text-gray-800">{t("usageBreakdown")}</h4>
            {data.endpoints?.length ? <div className="overflow-x-auto rounded-xl border border-gray-100">
              <table className="w-full min-w-[620px] text-left text-[11px]">
                <thead className="bg-gray-50 text-gray-500"><tr><th className="px-3 py-2 font-semibold">{t("usageEndpoint")}</th><th className="px-3 py-2 text-right font-semibold">{t("usageRequests")}</th><th className="px-3 py-2 text-right font-semibold">{t("usageSuccessful")}</th><th className="px-3 py-2 text-right font-semibold">{t("usageLimited")}</th><th className="px-3 py-2 text-right font-semibold">{t("usageClientErrors")}</th><th className="px-3 py-2 text-right font-semibold">{t("usageServerErrors")}</th></tr></thead>
                <tbody className="divide-y divide-gray-100">{data.endpoints.map((endpoint) => <tr key={endpoint.endpoint}><th scope="row" className="px-3 py-2.5 font-mono font-medium text-gray-800">{endpoint.endpoint}</th><td className="px-3 py-2.5 text-right tabular-nums">{numberFormat.format(endpoint.requests)}</td><td className="px-3 py-2.5 text-right tabular-nums">{numberFormat.format(endpoint.successful)}</td><td className="px-3 py-2.5 text-right tabular-nums">{numberFormat.format(endpoint.rateLimited)}</td><td className="px-3 py-2.5 text-right tabular-nums">{numberFormat.format(endpoint.clientErrors)}</td><td className="px-3 py-2.5 text-right tabular-nums">{numberFormat.format(endpoint.serverErrors)}</td></tr>)}</tbody>
              </table>
            </div> : <p className="rounded-xl border border-dashed border-gray-200 px-3 py-5 text-center text-xs text-gray-500">{t("usageEmpty")}</p>}
          </div>

          <p className="mt-4 text-[10px] leading-5 text-gray-500">{t("usageRetention", { days: data.retentionDays || 90 })}{selectedKey && !selectedKey.isActive ? " " + t("usageRevokedKey") : ""}</p>
        </>}
    </section>
  );
}
