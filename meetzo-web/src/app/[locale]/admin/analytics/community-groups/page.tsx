"use client";

// Community groups — lifecycle and cohort health.
//
// Previously a mock. Now it reads the real lifecycle events, cohort
// definitions and recorded metric series that name community surfaces, so
// the answer to "is the community side alive" is a query result, not a
// invented number.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarRange,
  CircleUser,
  Compass,
  Group,
  LineChart,
  Users,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  Tabs,
  fmtDate,
  fmtDateTime,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import {
  getAdminAnalyticsMetrics,
  getAdminCohorts,
  getAdminLifecycle,
  type DailyMetricRow,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

const COMMUNITY_KEY_PATTERN = /(circle|community|event|group|post|meetup|speed)/i;

export default function CommunityGroupsPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"lifecycle" | "cohorts" | "metrics">("lifecycle");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lifecycle, setLifecycle] = useState<Row[]>([]);
  const [cohorts, setCohorts] = useState<Row[]>([]);
  const [metrics, setMetrics] = useState<DailyMetricRow[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [lifecyclePayload, cohortPayload, metricPayload] = await Promise.all([
        getAdminLifecycle({ limit: 100 }),
        getAdminCohorts(),
        getAdminAnalyticsMetrics({ limit: 200 }),
      ]);
      setLifecycle(lifecyclePayload.events || []);
      setCohorts(cohortPayload.cohorts || []);
      setMetrics(metricPayload.metrics || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load community analytics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const communityMetrics = useMemo(
    () => metrics.filter((row) => COMMUNITY_KEY_PATTERN.test(str(row.metric_key))),
    [metrics],
  );

  const eventsByType = useMemo(() => {
    const map = new Map<string, number>();
    for (const event of lifecycle) {
      const type = str(event.event_type) || "unknown";
      map.set(type, (map.get(type) || 0) + 1);
    }
    return [...map.entries()].sort(([, a], [, b]) => b - a);
  }, [lifecycle]);

  const activeCohorts = cohorts.filter((cohort) => str(cohort.status) === "active" || str(cohort.status) === "running");

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Community analytics unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Lifecycle events" value={fmtNum(lifecycle.length)} icon={Compass}
          hint={`${eventsByType.length} distinct event types`} />
        <StatTile label="Community metrics" value={fmtNum(communityMetrics.length)} icon={LineChart}
          hint={communityMetrics.slice(0, 3).map((row) => str(row.metric_key)).join(", ") || "none recorded"} />
        <StatTile label="Cohorts" value={fmtNum(cohorts.length)} icon={Users} tone="info"
          hint={`${activeCohorts.length} active`} />
        <StatTile label="Top event" value={eventsByType[0] ? str(eventsByType[0][0]) : "—"} icon={CalendarRange}
          hint={eventsByType[0] ? `${fmtNum(eventsByType[0][1])} occurrences` : "no events recorded"} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "lifecycle", label: "Lifecycle events", count: lifecycle.length },
          { id: "cohorts", label: "Cohorts", count: cohorts.length },
          { id: "metrics", label: "Recorded metrics", count: communityMetrics.length },
        ]}
      />

      {tab === "lifecycle" && (
        <Panel title="Recent lifecycle events" icon={Compass} hint="Newest first — activation, retention and community milestones">
          {lifecycle.length === 0 ? (
            <EmptyState icon={<Compass size={18} />} label="No lifecycle events recorded" hint="The API records lifecycle events as members move through onboarding and first actions." />
          ) : (
            <DataTable
              rows={lifecycle.slice(0, 40)}
              rowKey={(event) => str(event.id) || `${str(event.uid)}-${str(event.created_at)}`}
              columns={[
                { key: "member", label: "Member", render: (event) => <span className="font-mono text-[11px]">{str(event.uid).slice(0, 12) || "—"}</span> },
                { key: "event", label: "Event", render: (event) => <Chip label={str(event.event_type)} variant="info" /> },
                { key: "properties", label: "Properties", width: "35%", render: (event) => (
                  <span className="line-clamp-2 font-mono text-[10px] text-slate-500">{event.properties_json ? str(event.properties_json) : "—"}</span>
                ) },
                { key: "at", label: "At", render: (event) => relTime(str(event.created_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "cohorts" && (
        <Panel title="Cohorts" icon={Users} hint="Cohort definitions used for retention analysis">
          {cohorts.length === 0 ? (
            <EmptyState icon={<Users size={18} />} label="No cohorts defined" hint="Cohorts appear once they are created in the analytics console." />
          ) : (
            <DataTable
              rows={cohorts}
              rowKey={(cohort) => str(cohort.id)}
              columns={[
                { key: "name", label: "Cohort", render: (cohort) => (
                  <div>
                    <p className="font-medium text-slate-900">{str(cohort.name)}</p>
                    <p className="font-mono text-[10px] text-slate-400">{str(cohort.key)}</p>
                  </div>
                ) },
                { key: "period", label: "Period", render: (cohort) => <Chip label={str(cohort.cohort_period)} variant="neutral" /> },
                { key: "status", label: "Status", render: (cohort) => <Chip label={str(cohort.status)} variant={str(cohort.status) === "active" ? "ok" : "neutral"} /> },
                { key: "definition", label: "Definition", width: "35%", render: (cohort) => (
                  <span className="line-clamp-2 font-mono text-[10px] text-slate-500">{cohort.definition ? JSON.stringify(cohort.definition) : "—"}</span>
                ) },
                { key: "created", label: "Created", render: (cohort) => fmtDate(str(cohort.created_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "metrics" && (
        <Panel title="Recorded community metrics" icon={LineChart} hint="Daily series whose key names a community surface">
          {communityMetrics.length === 0 ? (
            <EmptyState icon={<LineChart size={18} />} label="No community metrics recorded" hint="Metrics appear once circles, events and posts emit analytics events." />
          ) : (
            <DataTable
              rows={communityMetrics.slice(0, 40)}
              rowKey={(row) => String(row.id ?? `${row.metric_key}-${row.date}`)}
              columns={[
                { key: "date", label: "Date", render: (row) => fmtDate(str(row.date) || null) },
                { key: "metric", label: "Metric", render: (row) => <span className="font-mono text-[11px]">{str(row.metric_key)}</span> },
                { key: "value", label: "Value", align: "right", render: (row) => fmtNum(num(row.value)) },
                { key: "dimension", label: "Dimension", render: (row) => (
                  <span className="font-mono text-[10px] text-slate-500">{row.dimension ? JSON.stringify(row.dimension) : "—"}</span>
                ) },
                { key: "recorded", label: "Recorded", render: (row) => fmtDateTime(str(row.created_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      <Panel title="Where members actually gather" icon={Group}>
        <div className="flex flex-wrap gap-2">
          {eventsByType.slice(0, 12).map(([type, count]) => (
            <span key={type} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[12px] text-slate-700">
              <CircleUser size={12} className="text-slate-400" /> {type}
              <span className="font-mono text-slate-400">{fmtNum(count)}</span>
            </span>
          ))}
          {eventsByType.length === 0 && <p className="text-[13px] text-slate-500">No lifecycle events recorded yet.</p>}
        </div>
        <div className="mt-3">
          <Btn size="xs" variant="ghost" onClick={() => { void load(); toast("Refreshed from the API", "ok"); }}>Refresh</Btn>
        </div>
      </Panel>
    </div>
  );
}