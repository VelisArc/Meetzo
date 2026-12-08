"use client";

// AI insights — what the analytics layer actually recorded.
//
// The previous page invented suggestions, templates and acceptance rates.
// This one reads the recorded metric keys and daily metrics, lists real
// funnels, and says plainly when a surface has no data yet. An empty chart
// here means nobody has emitted the event — not that the number is zero.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  Filter,
  FlaskConical,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  LoadingBlock,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  Tabs,
  fmtDateTime,
  fmtNum,
} from "@/components/admin/ui";
import {
  getAdminAnalyticsMetrics,
  getAdminFunnelSnapshot,
  getAdminFunnels,
  getAdminMetricKeys,
  type DailyMetricRow,
  type FunnelRow,
} from "@/lib/adminApi";

type Snapshot = Record<string, unknown>;
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

/** Metrics whose keys name an AI surface. Only used to preselect a filter. */
const AI_KEY_PATTERN = /(ai|icebreaker|coach|starter|suggestion|compatibility|prompt|translat|transcri)/i;

function MetricSeries({ rows, label }: { rows: DailyMetricRow[]; label: string }) {
  const series = useMemo(() => {
    const byDate = new Map<string, number>();
    for (const row of rows) {
      const date = String(row.date || row.created_at || "").slice(0, 10);
      if (!date) continue;
      byDate.set(date, (byDate.get(date) || 0) + num(row.value));
    }
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);

  if (series.length === 0) {
    return <EmptyState icon={<BarChart3 size={18} />} label={`No ${label} recorded`} hint="This metric has no rows in the selected window." />;
  }

  const max = Math.max(...series.map(([, value]) => value), 1);

  return (
    <div className="space-y-2">
      {series.map(([date, value]) => (
        <div key={date} className="flex items-center gap-3">
          <span className="w-24 shrink-0 font-mono text-[11px] text-slate-500">{date}</span>
          <div className="h-4 flex-1 bg-slate-50">
            <div className="h-full bg-slate-900" style={{ width: `${Math.max(2, (value / max) * 100)}%` }} />
          </div>
          <span className="w-16 shrink-0 text-right font-mono text-[11px] text-slate-700">{fmtNum(value)}</span>
        </div>
      ))}
    </div>
  );
}

export default function AIInsightsPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"metrics" | "funnels">("metrics");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [metricKeys, setMetricKeys] = useState<string[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [metrics, setMetrics] = useState<DailyMetricRow[]>([]);
  const [funnels, setFunnels] = useState<FunnelRow[]>([]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [snapshotFor, setSnapshotFor] = useState<string>("");

  const aiKeys = useMemo(() => metricKeys.filter((key) => AI_KEY_PATTERN.test(key)), [metricKeys]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [keysPayload, funnelPayload] = await Promise.all([
        getAdminMetricKeys().catch(() => ({ metricKeys: [] })),
        getAdminFunnels().catch(() => ({ funnels: [] })),
      ]);
      setMetricKeys(keysPayload.metricKeys || []);
      setFunnels(funnelPayload.funnels || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load analytics keys");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  useEffect(() => {
    if (!selectedKey && aiKeys.length > 0) setSelectedKey(aiKeys[0]);
  }, [aiKeys, selectedKey]);

  useEffect(() => {
    if (!selectedKey) return;
    let cancelled = false;
    setLoading(true);
    getAdminAnalyticsMetrics({ metric_key: selectedKey, limit: 200 })
      .then((payload) => { if (!cancelled) setMetrics(payload.metrics || []); })
      .catch((cause: unknown) => { if (!cancelled) setError(cause instanceof Error ? cause.message : "Could not load metric rows"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selectedKey]);

  async function loadSnapshot(funnelId: string) {
    setSnapshotFor(funnelId);
    try {
      const payload = await getAdminFunnelSnapshot(funnelId);
      setSnapshot(payload);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not load funnel snapshot", "danger");
    } finally {
      setSnapshotFor("");
    }
  }

  if (loading && metricKeys.length === 0) return <SkeletonPage />;

  const totalValue = metrics.reduce((sum, row) => sum + num(row.value), 0);
  const latest = metrics[0];

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Analytics unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Recorded metric keys" value={fmtNum(metricKeys.length)} icon={Sparkles}
          hint={`${aiKeys.length} name an AI surface`} />
        <StatTile label="AI-related keys" value={fmtNum(aiKeys.length)} icon={Target} tone={aiKeys.length ? "info" : "neutral"}
          hint={aiKeys.slice(0, 3).join(", ") || "none recorded yet"} />
        <StatTile label="Funnels defined" value={fmtNum(funnels.length)} icon={Filter}
          hint={`${funnels.filter((funnel) => num(funnel.is_active) === 1).length} active`} />
        <StatTile label={selectedKey ? `${selectedKey} · total` : "Selected metric"} value={fmtNum(totalValue)} icon={TrendingUp}
          hint={latest ? `latest ${fmtDateTime(String(latest.date))}` : "no rows"} />
      </div>

      <Tabs value={tab} onChange={setTab} items={[{ id: "metrics", label: "Recorded metrics" }, { id: "funnels", label: "Funnels", count: funnels.length }]} />

      {tab === "metrics" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="Metric keys" icon={Sparkles} hint="Everything the analytics layer has recorded">
            {metricKeys.length === 0 ? (
              <EmptyState icon={<Sparkles size={18} />} label="No metric keys recorded" hint="The API records metrics as members move through the product." />
            ) : (
              <div className="flex max-h-[420px] flex-wrap gap-1.5 overflow-y-auto">
                {metricKeys.map((key) => (
                  <button key={key} type="button" onClick={() => setSelectedKey(key)}
                    className={`rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors ${selectedKey === key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-400"}`}>
                    {key}
                  </button>
                ))}
              </div>
            )}
          </Panel>
          <Panel title={selectedKey || "Select a metric"} icon={BarChart3} className="lg:col-span-2"
            hint="Daily totals from the recorded window">
            {!selectedKey ? (
              <EmptyState icon={<BarChart3 size={18} />} label="Pick a metric key" hint="Choose a key on the left to plot its daily totals." />
            ) : metrics.length === 0 ? (
              <EmptyState icon={<BarChart3 size={18} />} label={`No rows for ${selectedKey}`} hint="Nothing has emitted this metric in the recorded window." />
            ) : (
              <MetricSeries rows={metrics} label={selectedKey} />
            )}
          </Panel>
        </div>
      )}

      {tab === "funnels" && (
        <div className="space-y-4">
          <Panel title="Funnels" icon={Filter} hint="Snapshot a funnel to see conversion by step">
            {funnels.length === 0 ? (
              <EmptyState icon={<Filter size={18} />} label="No funnels defined" hint="Define a funnel in the console to track a multi-step journey." />
            ) : (
              <DataTable
                rows={funnels}
                rowKey={(row) => String(row.id ?? row.key)}
                columns={[
                  { key: "name", label: "Funnel", render: (row) => (
                    <div>
                      <p className="font-medium text-slate-900">{String(row.name ?? "—")}</p>
                      <p className="font-mono text-[10px] text-slate-400">{String(row.key ?? "")}</p>
                    </div>
                  ) },
                  { key: "steps", label: "Steps", render: (row) => (Array.isArray(row.steps) ? row.steps.length : "—") },
                  { key: "active", label: "Active", render: (row) => (num(row.is_active) === 1 ? <Chip label="live" variant="ok" /> : <Chip label="paused" variant="neutral" />) },
                  { key: "actions", label: "", align: "right", render: (row) => (
                    <Btn size="xs" variant="secondary" disabled={snapshotFor === String(row.id)} onClick={() => void loadSnapshot(String(row.id))}>
                      {snapshotFor === String(row.id) ? "Loading…" : "Snapshot"}
                    </Btn>
                  ) },
                ]}
              />
            )}
          </Panel>
          {snapshot && (
            <Panel title="Latest snapshot" icon={FlaskConical}>
              <DataTable
                rows={(Array.isArray(snapshot.snapshots) ? snapshot.snapshots : []) as Snapshot[]}
                rowKey={(row) => String(row.id ?? Math.random())}
                columns={[
                  { key: "date", label: "Date", render: (row) => fmtDateTime(String(row.snapshot_date ?? row.created_at ?? "")) },
                  { key: "entered", label: "Entered", align: "right", render: (row) => fmtNum(num(row.entered_count)) },
                  { key: "completed", label: "Completed", align: "right", render: (row) => fmtNum(num(row.completed_count)) },
                  { key: "conversion", label: "Conversion", align: "right", render: (row) => `${(num(row.conversion_rate) * 100).toFixed(1)}%` },
                  { key: "median", label: "Median time", align: "right", render: (row) => `${Math.round(num(row.median_time_to_convert_seconds))}s` },
                ]}
              />
            </Panel>
          )}
        </div>
      )}
      {loading && metrics.length === 0 && tab === "metrics" && <LoadingBlock label="Loading metric rows…" />}
    </div>
  );
}