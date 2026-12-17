"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  BellRing,
  CheckCircle2,
  Gauge,
  HeartPulse,
  Plus,
  RefreshCw,
  ScrollText,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  EmptyState,
  Field,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Progress,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  fmtDateTime,
  fmtNum,
  inputCls,
  relTime,
  selectCls,
} from "@/components/admin/ui";
import {
  acknowledgeAdminObservabilityAlert,
  createAdminAlertRule,
  deleteAdminAlertRule,
  getAdminDetailedHealth,
  getAdminObservabilityAlertRules,
  getAdminObservabilityAlerts,
  getAdminObservabilityHealth,
  getAdminObservabilityLogs,
  getAdminObservabilitySLOs,
  getAdminObservabilityTraces,
  updateAdminAlertRule,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
type ObsTab = "health" | "alerts" | "rules" | "traces" | "logs";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export default function AdminObservabilityPage() {
  const { can, toast } = useAdmin();
  const canManage = can("observability.manage");

  const [tab, setTab] = useState<ObsTab>("health");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [detailedHealth, setDetailedHealth] = useState<{ status: string; timestamp: string; checks: Row[] } | null>(null);
  const [checks, setChecks] = useState<Row[]>([]);
  const [slos, setSlos] = useState<Row[]>([]);
  const [alerts, setAlerts] = useState<Row[]>([]);
  const [rules, setRules] = useState<Row[]>([]);
  const [traces, setTraces] = useState<Row[]>([]);
  const [logs, setLogs] = useState<Row[]>([]);
  const [logLevel, setLogLevel] = useState<string>("");

  // New rule modal
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleName, setRuleName] = useState("");
  const [ruleMetric, setRuleMetric] = useState("http_requests_total{status=~\"5..\"}");
  const [ruleCondition, setRuleCondition] = useState<"gt" | "lt" | "gte" | "lte" | "eq" | "neq">("gt");
  const [ruleThreshold, setRuleThreshold] = useState("0.05");
  const [ruleSeverity, setRuleSeverity] = useState<"info" | "warning" | "critical">("warning");

  const load = useCallback(async () => {
    setError("");
    try {
      const [hDet, hObs, sloRes, alertRes, ruleRes, traceRes, logRes] = await Promise.allSettled([
        getAdminDetailedHealth(),
        getAdminObservabilityHealth(),
        getAdminObservabilitySLOs(),
        getAdminObservabilityAlerts(),
        getAdminObservabilityAlertRules(),
        getAdminObservabilityTraces({ limit: 50 }),
        getAdminObservabilityLogs({ level: logLevel || undefined, limit: 100 }),
      ]);
      if (hDet.status === "fulfilled") setDetailedHealth(hDet.value);
      if (hObs.status === "fulfilled") setChecks(hObs.value.checks || []);
      if (sloRes.status === "fulfilled") setSlos(sloRes.value.slos || []);
      if (alertRes.status === "fulfilled") setAlerts(alertRes.value.alerts || []);
      if (ruleRes.status === "fulfilled") setRules(ruleRes.value.rules || []);
      if (traceRes.status === "fulfilled") setTraces(traceRes.value.traces || []);
      if (logRes.status === "fulfilled") setLogs(logRes.value.logs || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Observability telemetry unavailable");
    } finally {
      setLoading(false);
    }
  }, [logLevel]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  async function ackAlert(id: string) {
    setBusyId(id);
    try {
      await acknowledgeAdminObservabilityAlert(id);
      toast("Alert acknowledged", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Acknowledge failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function toggleRule(rule: Row) {
    const id = str(rule.id);
    setBusyId(id);
    try {
      await updateAdminAlertRule(id, { enabled: !Boolean(rule.enabled) });
      toast("Alert rule updated", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Rule update failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function removeRule(id: string) {
    setBusyId(id);
    try {
      await deleteAdminAlertRule(id);
      toast("Alert rule deleted", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Delete failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function submitRule() {
    if (!ruleName.trim() || !ruleMetric.trim()) return;
    setBusyId("create-rule");
    try {
      await createAdminAlertRule({
        name: ruleName.trim(),
        metric: ruleMetric.trim(),
        condition: ruleCondition,
        threshold: Number(ruleThreshold) || 0,
        severity: ruleSeverity,
        enabled: true,
      });
      toast("Alert rule created", "ok");
      setRuleOpen(false);
      setRuleName("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not create alert rule", "danger");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  const firingCount = alerts.filter((a) => str(a.status) === "firing").length;
  const breachedSlos = slos.filter((s) => str(s.status) === "breached").length;
  const effectiveChecks = detailedHealth?.checks?.length ? detailedHealth.checks : checks;

  return (
    <div className="space-y-6">
      <PageHeader
        title="SRE, observability &amp; SLOs"
        description="Live service health probes, service-level objective error budgets, deterministic alert rules, distributed traces, and structured server logs."
        actions={
          <Btn size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => void load()}>
            Refresh
          </Btn>
        }
      />

      {error && <Notice tone="danger" title="Telemetry degraded">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Service status" value={str(detailedHealth?.status || "healthy").toUpperCase()} icon={HeartPulse} tone={detailedHealth?.status === "unhealthy" ? "danger" : "ok"} hint={`${effectiveChecks.length} probes active`} />
        <StatTile label="Firing alerts" value={fmtNum(firingCount)} icon={BellRing} tone={firingCount > 0 ? "danger" : "ok"} hint={`${alerts.length} total alert records`} />
        <StatTile label="SLOs tracked" value={fmtNum(slos.length)} icon={Gauge} tone={breachedSlos > 0 ? "warn" : "info"} hint={`${breachedSlos} breached`} />
        <StatTile label="Recent traces" value={fmtNum(traces.length)} icon={Activity} tone="violet" hint={`${logs.length} buffered log entries`} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "health", label: "Health & SLOs", count: slos.length },
          { id: "alerts", label: "Active Alerts", count: firingCount },
          { id: "rules", label: "Alert Rules", count: rules.length },
          { id: "traces", label: "Traces", count: traces.length },
          { id: "logs", label: "Structured Logs", count: logs.length },
        ]}
      />

      {tab === "health" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Subsystem health probes" icon={HeartPulse} bodyClassName="space-y-2.5 p-4">
            {effectiveChecks.length === 0 ? (
              <EmptyState icon={<HeartPulse size={18} />} label="No health probes reported" />
            ) : (
              effectiveChecks.map((chk, idx) => (
                <div key={str(chk.name) || idx} className="flex items-center justify-between rounded-xl border border-border bg-surface-muted/40 px-3.5 py-2.5">
                  <div>
                    <p className="text-[13px] font-semibold text-primary">{str(chk.name)}</p>
                    <p className="text-[11px] text-primary-muted">Latency: {num(chk.latencyMs)} ms · {relTime(str(chk.timestamp))}</p>
                  </div>
                  <StatusChip status={str(chk.status)} />
                </div>
              ))
            )}
          </Panel>

          <Panel title="Service Level Objectives (SLOs)" icon={Gauge} bodyClassName="space-y-3 p-4">
            {slos.length === 0 ? (
              <EmptyState icon={<Gauge size={18} />} label="No SLOs defined" />
            ) : (
              slos.map((slo) => {
                const target = num(slo.target);
                const current = num(slo.currentValue);
                const budget = Math.max(0, Math.min(100, num(slo.errorBudgetRemaining)));
                return (
                  <div key={str(slo.id)} className="rounded-xl border border-border bg-surface p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold text-primary">{str(slo.name)}</p>
                        <p className="font-mono text-[11px] text-primary-muted">{str(slo.service)} · window {str(slo.window)}</p>
                      </div>
                      <StatusChip status={str(slo.status)} />
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-[12px]">
                      <span>Observed: <strong>{(current * 100).toFixed(2)}%</strong> (target {(target * 100).toFixed(2)}%)</span>
                      <span>Error budget: <strong>{budget.toFixed(1)}%</strong></span>
                    </div>
                    <div className="mt-1.5">
                      <Progress value={budget} />
                    </div>
                  </div>
                );
              })
            )}
          </Panel>
        </div>
      )}

      {tab === "alerts" && (
        <Panel title="Alert instances" icon={BellRing} bodyClassName="space-y-2.5 p-4">
          {alerts.length === 0 ? (
            <EmptyState icon={<CheckCircle2 size={18} />} label="All clear — no alerts firing" />
          ) : (
            alerts.map((alert) => {
              const id = str(alert.id);
              const status = str(alert.status);
              return (
                <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-muted/40 p-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <Chip tone={str(alert.severity) === "critical" ? "danger" : str(alert.severity) === "warning" ? "warn" : "info"}>
                        {str(alert.severity)}
                      </Chip>
                      <span className="text-[13px] font-semibold text-primary">{str(alert.ruleName)}</span>
                      <StatusChip status={status} />
                    </div>
                    <p className="mt-1 text-[12px] text-primary-muted">{str(alert.message)}</p>
                    <p className="mt-0.5 text-[11px] text-primary-muted">Started {fmtDateTime(str(alert.startsAt))}</p>
                  </div>
                  {canManage && status === "firing" && (
                    <Btn size="xs" variant="primary" disabled={busyId === id} onClick={() => void ackAlert(id)}>
                      Acknowledge
                    </Btn>
                  )}
                </div>
              );
            })
          )}
        </Panel>
      )}

      {tab === "rules" && (
        <Panel
          title="Deterministic alert rules"
          icon={BellRing}
          action={
            canManage ? (
              <Btn size="sm" variant="primary" icon={<Plus size={13} />} onClick={() => setRuleOpen(true)}>
                New alert rule
              </Btn>
            ) : undefined
          }
          bodyClassName="space-y-2.5 p-4"
        >
          {rules.length === 0 ? (
            <EmptyState icon={<BellRing size={18} />} label="No alert rules configured" />
          ) : (
            rules.map((rule) => {
              const id = str(rule.id);
              const enabled = Boolean(rule.enabled);
              return (
                <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3.5">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] font-semibold text-primary">{str(rule.name)}</span>
                      <Chip tone={enabled ? "ok" : "neutral"}>{enabled ? "enabled" : "disabled"}</Chip>
                      <Chip tone={str(rule.severity) === "critical" ? "danger" : "warn"}>{str(rule.severity)}</Chip>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-primary-muted">
                      {str(rule.metric)} {str(rule.condition)} {str(rule.threshold)} · cooldown {num(rule.cooldown)}s
                    </p>
                  </div>
                  {canManage && (
                    <div className="flex gap-2">
                      <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void toggleRule(rule)}>
                        {enabled ? "Disable" : "Enable"}
                      </Btn>
                      <Btn size="xs" variant="danger" icon={<Trash2 size={12} />} disabled={busyId === id} onClick={() => void removeRule(id)}>
                        Delete
                      </Btn>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </Panel>
      )}

      {tab === "traces" && (
        <Panel title="Distributed trace spans" icon={Activity} bodyClassName="space-y-2 p-4">
          {traces.length === 0 ? (
            <EmptyState icon={<Activity size={18} />} label="No trace spans captured yet" />
          ) : (
            traces.map((span, idx) => (
              <div key={str(span.spanId) || idx} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted/40 px-3 py-2 text-[12px]">
                <div>
                  <span className="font-semibold text-primary">{str(span.operationName)}</span>
                  <span className="ms-2 font-mono text-[11px] text-primary-muted">{str(span.serviceName)} · {str(span.traceId).slice(0, 12)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-primary-muted">{Math.round(num(span.duration) / 1000)} ms</span>
                  <StatusChip status={str(span.status)} />
                </div>
              </div>
            ))
          )}
        </Panel>
      )}

      {tab === "logs" && (
        <Panel
          title="Structured server logs"
          icon={ScrollText}
          action={
            <select className={selectCls} value={logLevel} onChange={(e) => setLogLevel(e.target.value)}>
              <option value="">All levels</option>
              <option value="info">info</option>
              <option value="warn">warn</option>
              <option value="error">error</option>
              <option value="fatal">fatal</option>
            </select>
          }
          bodyClassName="space-y-1.5 p-4"
        >
          {logs.length === 0 ? (
            <EmptyState icon={<ScrollText size={18} />} label="No buffered log entries match this filter" />
          ) : (
            logs.slice().reverse().map((entry, idx) => (
              <div key={idx} className="rounded-lg border border-border bg-surface-muted/40 px-3 py-2 font-mono text-[11px]">
                <span className="font-semibold uppercase text-accent">[{str(entry.level)}]</span>{" "}
                <span className="text-primary-muted">{str(entry.timestamp)}</span>{" "}
                <span className="text-primary">{str(entry.message)}</span>
              </div>
            ))
          )}
        </Panel>
      )}

      <Modal open={ruleOpen} onClose={() => setRuleOpen(false)} title="Create alert rule">
        <div className="space-y-3">
          <Field label="Rule name" value={<input className={inputCls} value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="e.g. Elevated API 5xx" />} />
          <Field label="Metric expression" value={<input className={inputCls} value={ruleMetric} onChange={(e) => setRuleMetric(e.target.value)} />} />
          <div className="grid grid-cols-3 gap-2">
            <Field
              label="Condition"
              value={
                <select className={selectCls} value={ruleCondition} onChange={(e) => setRuleCondition(e.target.value as typeof ruleCondition)}>
                  <option value="gt">&gt;</option>
                  <option value="gte">&gt;=</option>
                  <option value="lt">&lt;</option>
                  <option value="lte">&lt;=</option>
                </select>
              }
            />
            <Field label="Threshold" value={<input className={inputCls} type="number" step="0.01" value={ruleThreshold} onChange={(e) => setRuleThreshold(e.target.value)} />} />
            <Field
              label="Severity"
              value={
                <select className={selectCls} value={ruleSeverity} onChange={(e) => setRuleSeverity(e.target.value as typeof ruleSeverity)}>
                  <option value="info">info</option>
                  <option value="warning">warning</option>
                  <option value="critical">critical</option>
                </select>
              }
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setRuleOpen(false)}>Cancel</Btn>
            <Btn variant="primary" disabled={!ruleName.trim() || busyId === "create-rule"} onClick={() => void submitRule()}>
              Create rule
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
