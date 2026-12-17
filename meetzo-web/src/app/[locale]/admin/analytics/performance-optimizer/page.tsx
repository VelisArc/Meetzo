"use client";

// Performance optimizer — real rows from the performance subsystem.
//
// This surface previously rendered hard-coded numbers that looked like a
// dashboard and told an operator nothing about the API. It now reads the
// cache, slow-query, job, budget, capacity and index endpoints the API has
// served since the scaling work, and shows an honest empty state when a
// subsystem has not recorded anything yet.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Database,
  Gauge,
  HardDrive,
  Layers,
  ListChecks,
  RefreshCw,
  Server,
  Timer,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  DataTable,
  EmptyState,
  LoadingBlock as _LoadingBlock,
  Notice,
  Panel,
  Progress,
  SkeletonPage,
  StatTile,
  Tabs,
  fmtBytes,
  fmtDateTime,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import {
  getAdminBudgetViolations,
  getAdminCacheStats,
  getAdminCapacityMetrics,
  getAdminConnectionPool,
  getAdminIndexUsage,
  getAdminJobQueues,
  getAdminMaterializedViews,
  getAdminPerformanceAssets,
  getAdminPerformanceBudgets,
  getAdminPerformanceEdgeScripts,
  getAdminPerformanceJobDefinitions,
  getAdminPerformanceJobExecutions,
  getAdminPerformanceViewRefreshes,
  getAdminQueryStats,
  getAdminSlowQueries,
  getAdminWorkers,
  refreshAdminMaterializedView,
  updateAdminIndexStats,
} from "@/lib/adminApi";

type SlowQuery = {
  id: string;
  query_hash?: string;
  query_text?: string;
  avg_duration_ms?: number;
  max_duration_ms?: number;
  execution_count?: number;
  last_executed_at?: string | null;
  tableNames?: unknown;
};

type QueueRow = { id: string; name: string; status?: string; priority?: number; retryPolicy?: unknown; pending_jobs?: number };

type WorkerRow = { id: string; name: string; status: string; last_heartbeat_at?: string | null; queues?: unknown };

type BudgetRow = { id: string; name: string; resource_type?: string; threshold_value?: number; severity?: string; is_active?: number };

type ViolationRow = {
  id: string;
  budget_id?: string;
  resource_identifier?: string;
  observed_value?: number;
  threshold_value?: number;
  severity?: string;
  created_at?: string;
};

type CapacityRow = {
  id: string;
  resource_type: string;
  resource_identifier?: string;
  utilization_percent?: number;
  recorded_at?: string;
};

type PoolRow = { id: string; pool_name: string; active_connections?: number; idle_connections?: number; waiting_requests?: number; recorded_at?: string };

type ViewRow = { name: string; status?: string; last_refreshed_at?: string | null; refresh_interval_minutes?: number; dependsOnViews?: unknown };

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

export default function PerformanceOptimizerPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"overview" | "queries" | "jobs" | "budgets" | "capacity">("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshingView, setRefreshingView] = useState<string | null>(null);

  const [cache, setCache] = useState<{ totalEntries: number; expiredEntries: number; totalSizeBytes: number } | null>(null);
  const [queryStats, setQueryStats] = useState<{ stats: Record<string, unknown>; byEndpoint: Array<Record<string, unknown>> }>({ stats: {}, byEndpoint: [] });
  const [slowQueries, setSlowQueries] = useState<SlowQuery[]>([]);
  const [queues, setQueues] = useState<QueueRow[]>([]);
  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [budgets, setBudgets] = useState<BudgetRow[]>([]);
  const [violations, setViolations] = useState<ViolationRow[]>([]);
  const [capacity, setCapacity] = useState<CapacityRow[]>([]);
  const [pools, setPools] = useState<PoolRow[]>([]);
  const [views, setViews] = useState<ViewRow[]>([]);
  const [indexes, setIndexes] = useState<Array<Record<string, unknown>>>([]);
  const [viewRefreshes, setViewRefreshes] = useState<Array<Record<string, unknown>>>([]);
  const [jobDefinitions, setJobDefinitions] = useState<Array<Record<string, unknown>>>([]);
  const [jobExecutions, setJobExecutions] = useState<Array<Record<string, unknown>>>([]);
  const [edgeScripts, setEdgeScripts] = useState<Array<Record<string, unknown>>>([]);
  const [assetJobs, setAssetJobs] = useState<Array<Record<string, unknown>>>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const results = await Promise.allSettled([
        getAdminCacheStats(),
        getAdminQueryStats(),
        getAdminSlowQueries({ threshold_ms: 200, limit: 25 }),
        getAdminJobQueues(),
        getAdminWorkers(),
        getAdminPerformanceBudgets(),
        getAdminBudgetViolations(),
        getAdminCapacityMetrics(),
        getAdminConnectionPool(),
        getAdminMaterializedViews(),
        getAdminIndexUsage(),
        getAdminPerformanceViewRefreshes(),
        getAdminPerformanceJobDefinitions(),
        getAdminPerformanceJobExecutions(),
        getAdminPerformanceEdgeScripts(),
        getAdminPerformanceAssets(),
      ]);
      const settled = <T,>(index: number, fallback: T): T => {
        const result = results[index];
        return result.status === "fulfilled" ? (result.value as T) : fallback;
      };
      setCache(settled(0, null));
      setQueryStats(settled(1, { stats: {}, byEndpoint: [] }));
      setSlowQueries(settled(2, { queries: [] }).queries as SlowQuery[]);
      setQueues(settled(3, { queues: [] }).queues as QueueRow[]);
      setWorkers(settled(4, { workers: [] }).workers as WorkerRow[]);
      setBudgets(settled(5, { budgets: [] }).budgets as BudgetRow[]);
      setViolations(settled(6, { violations: [] }).violations as ViolationRow[]);
      setCapacity(settled(7, { metrics: [] }).metrics as CapacityRow[]);
      setPools(settled(8, { metrics: [] }).metrics as PoolRow[]);
      setViews(settled(9, { views: [] }).views as ViewRow[]);
      setIndexes(settled(10, { indexes: [] }).indexes);
      setViewRefreshes(settled(11, { refreshes: [] }).refreshes);
      setJobDefinitions(settled(12, { definitions: [] }).definitions);
      setJobExecutions(settled(13, { executions: [] }).executions);
      setEdgeScripts(settled(14, { scripts: [] }).scripts);
      setAssetJobs(settled(15, { jobs: [] }).jobs);
      if (results.every((result) => result.status === "rejected")) {
        throw new Error("No performance subsystem responded. Check API health and admin scope.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load performance data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const totals = useMemo(() => {
    const stats = queryStats.stats || {};
    return {
      requests: num(stats.total_requests ?? stats.requests),
      avgMs: num(stats.avg_duration_ms ?? stats.avg_response_ms),
      p95Ms: num(stats.p95_duration_ms ?? stats.p95_response_ms),
      errorRate: num(stats.error_rate),
      slowCount: slowQueries.length,
      violationCount: violations.length,
    };
  }, [queryStats, slowQueries, violations]);

  async function refreshView(name: string) {
    setRefreshingView(name);
    try {
      await refreshAdminMaterializedView(name);
      toast("View refresh queued", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Refresh failed", "danger");
    } finally {
      setRefreshingView(null);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Performance data unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Cached entries" value={fmtNum(cache?.totalEntries ?? 0)} icon={HardDrive} tone="info"
          hint={cache ? `${fmtBytes(cache.totalSizeBytes)} in cache` : "cache subsystem idle"} />
        <StatTile label="Avg response" value={`${Math.round(totals.avgMs)} ms`} icon={Timer} tone="neutral"
          hint={`p95 ${Math.round(totals.p95Ms)} ms`} />
        <StatTile label="Slow queries" value={fmtNum(totals.slowCount)} icon={Database} tone={totals.slowCount > 0 ? "warn" : "ok"}
          hint="over 200 ms threshold" />
        <StatTile label="Budget violations" value={fmtNum(totals.violationCount)} icon={AlertTriangle} tone={totals.violationCount > 0 ? "danger" : "ok"}
          hint={budgets.length ? `${budgets.length} active budgets` : "no budgets configured"} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: "Overview" },
          { id: "queries", label: "Queries", count: slowQueries.length },
          { id: "jobs", label: "Jobs & workers", count: queues.length + workers.length },
          { id: "budgets", label: "Budgets", count: violations.length },
          { id: "capacity", label: "Capacity" },
        ]}
      />

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Request profile" icon={Gauge} hint={totals.requests ? `${fmtNum(totals.requests)} recorded requests` : "no requests recorded yet"}>
            {queryStats.byEndpoint.length === 0 ? (
              <EmptyState icon={<Gauge size={18} />} label="No endpoint timings recorded" hint="The API records timings as traffic flows through the observability middleware." />
            ) : (
              <DataTable
                rows={queryStats.byEndpoint.slice(0, 12)}
                rowKey={(row) => String(row.endpoint ?? row.id ?? Math.random())}
                columns={[
                  { key: "endpoint", label: "Endpoint", render: (row) => <span className="font-mono text-[11px]">{String(row.endpoint ?? "—")}</span> },
                  { key: "count", label: "Requests", align: "right", render: (row) => fmtNum(num(row.request_count ?? row.count)) },
                  { key: "avg", label: "Avg ms", align: "right", render: (row) => Math.round(num(row.avg_duration_ms)) },
                  { key: "p95", label: "p95 ms", align: "right", render: (row) => Math.round(num(row.p95_duration_ms)) },
                ]}
              />
            )}
          </Panel>

          <Panel title="Materialized views" icon={Layers} hint="Rebuild a view without touching the database by hand">
            {views.length === 0 ? (
              <EmptyState icon={<Layers size={18} />} label="No materialized views registered" hint="Views appear here once the scaling migration registers them." />
            ) : (
              <div className="space-y-2">
                {views.map((view) => (
                  <div key={view.name} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[12px] font-medium text-slate-900">{view.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {view.status ?? "idle"} · refreshed {relTime(view.last_refreshed_at ?? null)}
                        {view.refresh_interval_minutes ? ` · every ${view.refresh_interval_minutes}m` : ""}
                      </p>
                    </div>
                    <Btn size="xs" variant="secondary" icon={<RefreshCw size={12} />} disabled={refreshingView === view.name}
                      onClick={() => void refreshView(view.name)}>
                      Refresh
                    </Btn>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Index usage" icon={Database} hint="Unused indexes cost write throughput">
            {indexes.length === 0 ? (
              <EmptyState icon={<Database size={18} />} label="No index statistics recorded" hint="Record index statistics from the database maintenance run." />
            ) : (
              <DataTable
                rows={indexes.slice(0, 15)}
                rowKey={(row) => String(row.name ?? Math.random())}
                columns={[
                  { key: "name", label: "Index", render: (row) => <span className="font-mono text-[11px]">{String(row.name ?? row.index_name ?? "—")}</span> },
                  { key: "table", label: "Table", render: (row) => <span className="font-mono text-[11px]">{String(row.table_name ?? "—")}</span> },
                  { key: "scans", label: "Scans", align: "right", render: (row) => fmtNum(num(row.scans ?? row.usage_count)) },
                  { key: "size", label: "Size", align: "right", render: (row) => fmtBytes(num(row.size_bytes)) },
                  { key: "action", label: "Sync", align: "right", render: (row) => (
                    <Btn size="xs" variant="ghost" onClick={async () => {
                      try {
                        await updateAdminIndexStats({
                          tableName: String(row.table_name ?? ""),
                          indexName: String(row.index_name ?? row.name ?? ""),
                          rowsScanned: num(row.rows_scanned ?? row.scans ?? 0),
                          rowsReturned: num(row.rows_returned ?? 0),
                          indexSizeBytes: num(row.size_bytes ?? 0),
                        });
                        toast("Index stats synced", "ok");
                      } catch { toast("Could not sync index", "danger"); }
                    }}>Sync</Btn>
                  ) },
                ]}
              />
            )}
          </Panel>

          <Panel title="Connection pool" icon={Server}>
            {pools.length === 0 ? (
              <EmptyState icon={<Server size={18} />} label="No pool samples recorded" hint="The API records pool samples on the maintenance interval." />
            ) : (
              <DataTable
                rows={pools.slice(0, 12)}
                rowKey={(row) => String(row.id ?? row.pool_name)}
                columns={[
                  { key: "pool", label: "Pool", render: (row) => String(row.pool_name ?? "default") },
                  { key: "active", label: "Active", align: "right", render: (row) => fmtNum(num(row.active_connections)) },
                  { key: "idle", label: "Idle", align: "right", render: (row) => fmtNum(num(row.idle_connections)) },
                  { key: "waiting", label: "Waiting", align: "right", render: (row) => fmtNum(num(row.waiting_requests)) },
                  { key: "at", label: "Recorded", render: (row) => relTime(row.recorded_at ?? null) },
                ]}
              />
            )}
          </Panel>
        </div>
      )}

      {tab === "queries" && (
        <Panel title="Slow queries" icon={Database} hint="Queries above the 200 ms threshold, newest first">
          {slowQueries.length === 0 ? (
            <EmptyState icon={<Database size={18} />} label="No slow queries recorded" hint="Nothing crossed the threshold in the recorded window." />
          ) : (
            <DataTable
              rows={slowQueries}
              rowKey={(row) => String(row.id ?? row.query_hash ?? Math.random())}
              columns={[
                { key: "query", label: "Query", width: "45%", render: (row) => (
                  <span className="line-clamp-2 font-mono text-[11px] text-slate-700">{String(row.query_text ?? row.query_hash ?? "—")}</span>
                ) },
                { key: "avg", label: "Avg ms", align: "right", render: (row) => Math.round(num(row.avg_duration_ms)) },
                { key: "max", label: "Max ms", align: "right", render: (row) => Math.round(num(row.max_duration_ms)) },
                { key: "runs", label: "Runs", align: "right", render: (row) => fmtNum(num(row.execution_count)) },
                { key: "tables", label: "Tables", render: (row) => {
                  const tables = Array.isArray(row.tableNames) ? row.tableNames.join(", ") : "—";
                  return <span className="font-mono text-[10px] text-slate-500">{tables}</span>;
                } },
                { key: "last", label: "Last run", render: (row) => relTime(row.last_executed_at ?? null) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "jobs" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Queues" icon={ListChecks}>
            {queues.length === 0 ? (
              <EmptyState icon={<ListChecks size={18} />} label="No job queues registered" hint="Durable job queues appear here once created." />
            ) : (
              <DataTable
                rows={queues}
                rowKey={(row) => String(row.id ?? row.name)}
                columns={[
                  { key: "name", label: "Queue", render: (row) => <span className="font-medium">{String(row.name ?? "—")}</span> },
                  { key: "status", label: "Status", render: (row) => String(row.status ?? "active") },
                  { key: "pending", label: "Pending", align: "right", render: (row) => fmtNum(num(row.pending_jobs)) },
                  { key: "priority", label: "Priority", align: "right", render: (row) => String(row.priority ?? "—") },
                ]}
              />
            )}
          </Panel>
          <Panel title="Workers" icon={Server} hint="Heartbeats older than five minutes mean a stalled worker">
            {workers.length === 0 ? (
              <EmptyState icon={<Server size={18} />} label="No workers registered" hint="Workers register when the ecosystem worker starts." />
            ) : (
              <DataTable
                rows={workers}
                rowKey={(row) => String(row.id ?? row.name)}
                columns={[
                  { key: "name", label: "Worker", render: (row) => <span className="font-medium">{String(row.name ?? "—")}</span> },
                  { key: "status", label: "Status", render: (row) => <span className={row.status === "active" ? "text-emerald-700" : "text-amber-700"}>{String(row.status ?? "—")}</span> },
                  { key: "queues", label: "Queues", render: (row) => (Array.isArray(row.queues) ? row.queues.join(", ") : "—") },
                  { key: "heartbeat", label: "Heartbeat", render: (row) => relTime(row.last_heartbeat_at ?? null) },
                ]}
              />
            )}
          </Panel>
          <Panel title="Job definitions & executions" icon={ListChecks}>
            <p className="mb-2 text-xs text-primary-muted">{jobDefinitions.length} registered job definitions · {jobExecutions.length} recent executions · {viewRefreshes.length} view refreshes</p>
            {jobExecutions.length === 0 ? (
              <EmptyState icon={<ListChecks size={18} />} label="No job executions recorded" hint="Scheduled and queued job runs appear here." />
            ) : (
              <DataTable
                rows={jobExecutions.slice(0, 15)}
                rowKey={(row) => String(row.id ?? Math.random())}
                columns={[
                  { key: "job", label: "Job", render: (row) => <span className="font-mono text-[11px]">{String(row.job_key ?? row.job_id ?? "—")}</span> },
                  { key: "status", label: "Status", render: (row) => String(row.status ?? "—") },
                  { key: "duration", label: "Duration", align: "right", render: (row) => `${num(row.duration_ms)} ms` },
                ]}
              />
            )}
          </Panel>
          <Panel title="Edge scripts & asset optimization" icon={Layers}>
            <p className="mb-2 text-xs text-primary-muted">{edgeScripts.length} active edge scripts · {assetJobs.length} asset optimization jobs</p>
            {edgeScripts.length === 0 && assetJobs.length === 0 ? (
              <EmptyState icon={<Layers size={18} />} label="No edge scripts or asset jobs" hint="Deploy edge scripts or enqueue optimization jobs to track them here." />
            ) : (
              <div className="space-y-2 text-xs">
                {edgeScripts.slice(0, 8).map((s) => (
                  <div key={String(s.id)} className="flex justify-between rounded border px-3 py-2">
                    <span className="font-semibold">{String(s.name)}</span>
                    <span className="font-mono text-primary-muted">v{num(s.version)}</span>
                  </div>
                ))}
                {assetJobs.slice(0, 8).map((a) => (
                  <div key={String(a.id)} className="flex justify-between rounded border px-3 py-2">
                    <span className="font-mono">{String(a.asset_url ?? a.id)}</span>
                    <span>{String(a.status)}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "budgets" && (
        <div className="space-y-4">
          <Panel title="Violations" icon={AlertTriangle}>
            {violations.length === 0 ? (
              <EmptyState icon={<AlertTriangle size={18} />} label="No budget violations" hint="Recorded budgets are within their thresholds." />
            ) : (
              <DataTable
                rows={violations.slice(0, 30)}
                rowKey={(row) => String(row.id ?? Math.random())}
                columns={[
                  { key: "budget", label: "Budget", render: (row) => <span className="font-mono text-[11px]">{String(row.budget_id ?? "—")}</span> },
                  { key: "resource", label: "Resource", render: (row) => String(row.resource_identifier ?? "—") },
                  { key: "observed", label: "Observed", align: "right", render: (row) => fmtNum(num(row.observed_value)) },
                  { key: "threshold", label: "Threshold", align: "right", render: (row) => fmtNum(num(row.threshold_value)) },
                  { key: "severity", label: "Severity", render: (row) => String(row.severity ?? "warn") },
                  { key: "at", label: "Recorded", render: (row) => fmtDateTime(row.created_at ?? null) },
                ]}
              />
            )}
          </Panel>
          <Panel title="Configured budgets" icon={Gauge}>
            {budgets.length === 0 ? (
              <EmptyState icon={<Gauge size={18} />} label="No budgets configured" hint="Add performance budgets to get alerted before members notice." />
            ) : (
              <DataTable
                rows={budgets}
                rowKey={(row) => String(row.id ?? row.name)}
                columns={[
                  { key: "name", label: "Budget", render: (row) => <span className="font-medium">{String(row.name ?? "—")}</span> },
                  { key: "resource", label: "Resource", render: (row) => String(row.resource_type ?? "—") },
                  { key: "threshold", label: "Threshold", align: "right", render: (row) => fmtNum(num(row.threshold_value)) },
                  { key: "severity", label: "Severity", render: (row) => String(row.severity ?? "warn") },
                  { key: "active", label: "Active", render: (row) => (num(row.is_active) === 1 ? "yes" : "paused") },
                ]}
              />
            )}
          </Panel>
        </div>
      )}

      {tab === "capacity" && (
        <Panel title="Capacity metrics" icon={Server} hint="Latest recorded utilisation per resource">
          {capacity.length === 0 ? (
            <EmptyState icon={<Server size={18} />} label="No capacity samples recorded" hint="The API records CPU, memory and disk samples on the maintenance interval." />
          ) : (
            <div className="space-y-4">
              {capacity.slice(0, 12).map((row) => (
                <div key={String(row.id)} className="space-y-1.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="font-medium text-slate-800">{String(row.resource_identifier ?? row.resource_type)}</span>
                    <span className="font-mono text-slate-500">{relTime(row.recorded_at ?? null)}</span>
                  </div>
                  <Progress value={Math.min(100, num(row.utilization_percent))} tone={num(row.utilization_percent) > 85 ? "danger" : num(row.utilization_percent) > 65 ? "warn" : "ok"} />
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}