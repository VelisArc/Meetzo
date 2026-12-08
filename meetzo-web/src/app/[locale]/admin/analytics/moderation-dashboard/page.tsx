"use client";

// Moderation metrics — is the queue healthy?
//
// The case queues themselves live in the ops console (signals, reports,
// appeals, tickets) and in the dedicated reports/appeals consoles. This page
// is the metrics view over the same data: 30-day volume, SLA, severity mix,
// recent worker runs and the analytics alerts that fire when the queue moves
// the wrong way. It reads the trust payload read-only and never duplicates
// the action buttons that live on the consoles.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BellRing,
  CheckCheck,
  Gauge,
  ShieldAlert,
  Timer,
  TrendingDown,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  DataTable,
  EmptyState,
  LoadingBlock,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import {
  acknowledgeAdminAlert,
  getAdminAlertInstances,
  getAdminEcosystemTrust,
  resolveAdminAlert,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

function MiniBars({ title, entries }: { title: string; entries: Array<[string, number]> }) {
  const max = Math.max(...entries.map(([, value]) => value), 1);
  return (
    <Panel title={title} icon={Gauge}>
      {entries.length === 0 ? (
        <EmptyState icon={<Gauge size={18} />} label="Nothing recorded" hint="No rows in this dimension yet." />
      ) : (
        <div className="space-y-2">
          {entries.map(([label, value]) => (
            <div key={label} className="flex items-center gap-3">
              <span className="w-28 shrink-0 truncate font-mono text-[11px] text-slate-600" title={label}>{label}</span>
              <div className="h-3.5 flex-1 bg-slate-50">
                <div className="h-full bg-slate-900" style={{ width: `${Math.max(2, (value / max) * 100)}%` }} />
              </div>
              <span className="w-12 shrink-0 text-right font-mono text-[11px] text-slate-700">{fmtNum(value)}</span>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export default function ModerationDashboardPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"overview" | "signals" | "alerts" | "jobs">("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [trust, setTrust] = useState<Awaited<ReturnType<typeof getAdminEcosystemTrust>> | null>(null);
  const [alerts, setAlerts] = useState<Row[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [trustPayload, alertPayload] = await Promise.all([
        getAdminEcosystemTrust(),
        getAdminAlertInstances().catch(() => ({ alertInstances: [] })),
      ]);
      setTrust(trustPayload);
      setAlerts(alertPayload.alertInstances || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load moderation metrics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const metrics = trust?.metrics || {};
  const signals = useMemo(() => trust?.signals || [], [trust]);

  const bySeverity = useMemo(() => {
    const map = new Map<string, number>();
    for (const signal of signals) map.set(str(signal.severity) || "unset", (map.get(str(signal.severity) || "unset") || 0) + 1);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [signals]);

  const bySource = useMemo(() => {
    const map = new Map<string, number>();
    for (const signal of signals) map.set(str(signal.source) || "unknown", (map.get(str(signal.source) || "unknown") || 0) + 1);
    return [...map.entries()].sort(([, a], [, b]) => b - a);
  }, [signals]);

  async function alertAction(id: string, action: "acknowledge" | "resolve") {
    setBusyId(id);
    try {
      if (action === "acknowledge") await acknowledgeAdminAlert(id);
      else await resolveAdminAlert(id);
      toast(`Alert ${action}d`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Alert action failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  const reports30 = num(metrics.reports_30d);
  const dismissed30 = num(metrics.dismissed_30d);
  const dismissalRate = reports30 > 0 ? dismissed30 / reports30 : 0;
  const openCases = signals.length + (trust?.reports || []).length + (trust?.appeals || []).length + (trust?.tickets || []).length;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Moderation metrics unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Open cases" value={fmtNum(openCases)} icon={ShieldAlert} tone={openCases > 0 ? "warn" : "ok"}
          hint={`${signals.length} signals · ${(trust?.reports || []).length} reports`} />
        <StatTile label="Reports · 30d" value={fmtNum(reports30)} icon={Activity}
          hint={`${fmtNum(dismissed30)} dismissed (${(dismissalRate * 100).toFixed(0)}%)`} />
        <StatTile label="Appeal SLA 72h" value={fmtNum(num(metrics.appeals_sla_72h))} icon={Timer} tone="ok"
          hint={`${fmtNum(num(metrics.appeals_30d))} appeals in 30 days`} />
        <StatTile label="Alert instances" value={fmtNum(alerts.length)} icon={BellRing} tone={alerts.length > 0 ? "warn" : "ok"}
          hint="fired by analytics alert rules" />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: "Overview" },
          { id: "signals", label: "Signal mix", count: signals.length },
          { id: "alerts", label: "Alerts", count: alerts.length },
          { id: "jobs", label: "Worker runs", count: (trust?.jobs || []).length },
        ]}
      />

      {tab === "overview" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="30-day volume" icon={Activity}>
            <DataTable
              rows={[
                { label: "Reports filed", value: reports30, hint: "members reporting members" },
                { label: "Reports dismissed", value: dismissed30, hint: "no action taken" },
                { label: "Appeals filed", value: num(metrics.appeals_30d), hint: "decisions challenged" },
                { label: "Appeals inside 72h", value: num(metrics.appeals_sla_72h), hint: "answered within SLA" },
                { label: "Community events", value: num(metrics.events_30d), hint: "events that started" },
                { label: "Speed-date votes", value: num(metrics.speed_votes_30d), hint: "rounds voted in" },
              ]}
              rowKey={(row) => row.label}
              columns={[
                { key: "label", label: "Measure", render: (row) => <span className="font-medium text-slate-800">{row.label}</span> },
                { key: "value", label: "Count", align: "right", render: (row) => fmtNum(row.value) },
                { key: "hint", label: "", render: (row) => <span className="text-[11px] text-slate-500">{row.hint}</span> },
              ]}
            />
          </Panel>
          <Panel title="What to watch" icon={TrendingDown}>
            <ul className="space-y-2 text-[13px] leading-relaxed text-slate-600">
              <li className="flex gap-2"><span className="font-mono text-slate-400">1.</span> A dismissal rate near 100% usually means reports are being filed without cause — read the reasons on the reports console, not the count.</li>
              <li className="flex gap-2"><span className="font-mono text-slate-400">2.</span> Appeals answered outside 72 hours are the SLA the platform promises; the ops console triages by priority.</li>
              <li className="flex gap-2"><span className="font-mono text-slate-400">3.</span> Rising signals with a flat report count means automated detection is finding more than members are reporting.</li>
              <li className="flex gap-2"><span className="font-mono text-slate-400">4.</span> Alert instances here are the same ones the notification centre exposes — acknowledge where you work.</li>
            </ul>
          </Panel>
        </div>
      )}

      {tab === "signals" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <MiniBars title="Open signals by severity" entries={bySeverity} />
          <MiniBars title="Open signals by source" entries={bySource} />
          <Panel title="Open signals" icon={ShieldAlert} className="lg:col-span-2" hint="Case actions live on the ops console">
            {signals.length === 0 ? (
              <EmptyState icon={<ShieldAlert size={18} />} label="No open signals" hint="Nothing is waiting on automated review." />
            ) : (
              <DataTable
                rows={signals.slice(0, 25)}
                rowKey={(row) => str(row.id)}
                columns={[
                  { key: "member", label: "Member", render: (row) => <span className="font-medium">{str(row.full_name) || str(row.uid).slice(0, 10)}</span> },
                  { key: "signal", label: "Signal", render: (row) => <span className="font-mono text-[11px]">{str(row.signal_code)}</span> },
                  { key: "source", label: "Source", render: (row) => str(row.source) },
                  { key: "severity", label: "Severity", render: (row) => <StatusChip status={str(row.severity)} /> },
                  { key: "repeat", label: "Repeat", align: "right", render: (row) => fmtNum(num(row.repeat_signals)) },
                  { key: "age", label: "Age", render: (row) => relTime(str(row.created_at) || null) },
                ]}
              />
            )}
          </Panel>
        </div>
      )}

      {tab === "alerts" && (
        <Panel title="Alert instances" icon={BellRing} hint="Raised by analytics alert rules — acknowledge or resolve here">
          {alerts.length === 0 ? (
            <EmptyState icon={<BellRing size={18} />} label="No open alerts" hint="No rule has fired in the recorded window." />
          ) : (
            <DataTable
              rows={alerts.slice(0, 25)}
              rowKey={(row) => str(row.id)}
              columns={[
                { key: "rule", label: "Rule", render: (row) => <span className="font-mono text-[11px]">{str(row.rule_id)}</span> },
                { key: "message", label: "Message", width: "40%", render: (row) => <span className="line-clamp-2">{str(row.message)}</span> },
                { key: "severity", label: "Severity", render: (row) => <StatusChip status={str(row.severity)} /> },
                { key: "status", label: "Status", render: (row) => <StatusChip status={str(row.status)} /> },
                { key: "raised", label: "Raised", render: (row) => relTime(str(row.created_at) || null) },
                { key: "actions", label: "", align: "right", render: (row) => (
                  <div className="flex justify-end gap-1.5">
                    <Btn size="xs" variant="secondary" icon={<CheckCheck size={12} />} disabled={busyId === str(row.id)} onClick={() => void alertAction(str(row.id), "acknowledge")}>Ack</Btn>
                    <Btn size="xs" variant="ghost" disabled={busyId === str(row.id)} onClick={() => void alertAction(str(row.id), "resolve")}>Resolve</Btn>
                  </div>
                ) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "jobs" && (
        <Panel title="Recent worker runs" icon={Activity} hint="The ecosystem worker records a row per sweep">
          {(trust?.jobs || []).length === 0 ? (
            <EmptyState icon={<Activity size={18} />} label="No worker runs recorded" hint="Runs appear once the ecosystem worker completes a sweep." />
          ) : (
            <DataTable
              rows={(trust?.jobs || []).slice(0, 25)}
              rowKey={(row) => str(row.id)}
              columns={[
                { key: "worker", label: "Worker", render: (row) => str(row.worker) },
                { key: "status", label: "Status", render: (row) => <StatusChip status={str(row.status)} /> },
                { key: "processed", label: "Processed", align: "right", render: (row) => fmtNum(num(row.processed)) },
                { key: "error", label: "Error", render: (row) => <span className="font-mono text-[10px] text-rose-700">{str(row.error_code) || "—"}</span> },
                { key: "started", label: "Started", render: (row) => fmtDateTime(str(row.started_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}
      {loading && <LoadingBlock label="Loading moderation metrics…" />}
    </div>
  );
}
