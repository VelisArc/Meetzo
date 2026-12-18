"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BellRing,
  Bug,
  CheckCircle2,
  EyeOff,
  Gauge,
  HeartPulse,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import type { AdminObservabilityErrorsPayload, ErrorEventRow } from "@/components/admin/types";
import {
  Btn,
  Chip,
  CopyButton,
  Drawer,
  EmptyState,
  Field,
  LABEL,
  Modal,
  Notice,
  PageHeader,
  Panel,
  Progress,
  SearchInput,
  Segmented,
  SkeletonPage,
  StatTile,
  StatusChip,
  Tabs,
  Toolbar,
  fmtDateTime,
  fmtNum,
  inputCls,
  relTime,
  selectCls,
  textareaCls,
} from "@/components/admin/ui";
import {
  acknowledgeAdminObservabilityAlert,
  createAdminAlertRule,
  deleteAdminAlertRule,
  getAdminDetailedHealth,
  getAdminObservabilityAlertRules,
  getAdminObservabilityAlerts,
  getAdminObservabilityErrors,
  getAdminObservabilityHealth,
  getAdminObservabilityLogs,
  getAdminObservabilitySLOs,
  getAdminObservabilityTraces,
  updateAdminAlertRule,
  updateAdminObservabilityError,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
type ObsTab = "errors" | "health" | "alerts" | "rules" | "traces" | "logs";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export default function AdminObservabilityPage() {
  const { can, toast } = useAdmin();
  const canManage = can("observability.manage");

  const [tab, setTab] = useState<ObsTab>("errors");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [errPayload, setErrPayload] = useState<AdminObservabilityErrorsPayload | null>(null);
  const [errStatus, setErrStatus] = useState<"all" | "open" | "investigating" | "resolved" | "ignored">("open");
  const [errSource, setErrSource] = useState<string>("all");
  const [errSearch, setErrSearch] = useState("");
  const [errApplied, setErrApplied] = useState("");
  const [errDays, setErrDays] = useState<7 | 30>(7);
  const [errView, setErrView] = useState<"http" | "runtime">("http");
  const [statusCodeFilter, setStatusCodeFilter] = useState<number | null>(null);
  const [selectedErr, setSelectedErr] = useState<ErrorEventRow | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");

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

  useEffect(() => {
    const timer = setTimeout(() => setErrApplied(errSearch.trim()), 300);
    return () => clearTimeout(timer);
  }, [errSearch]);

  const loadErrors = useCallback(async () => {
    try {
      const res = await getAdminObservabilityErrors({
        status: errStatus,
        source: errSource,
        q: errApplied || undefined,
        days: errDays,
        limit: 150,
      });
      setErrPayload(res);
    } catch {
      /* handled in overall load if unavailable */
    }
  }, [errStatus, errSource, errApplied, errDays]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [errRes, hDet, hObs, sloRes, alertRes, ruleRes, traceRes, logRes] = await Promise.allSettled([
        getAdminObservabilityErrors({ status: errStatus, source: errSource, q: errApplied || undefined, days: errDays, limit: 150 }),
        getAdminDetailedHealth(),
        getAdminObservabilityHealth(),
        getAdminObservabilitySLOs(),
        getAdminObservabilityAlerts(),
        getAdminObservabilityAlertRules(),
        getAdminObservabilityTraces({ limit: 50 }),
        getAdminObservabilityLogs({ level: logLevel || undefined, limit: 100 }),
      ]);
      if (errRes.status === "fulfilled") setErrPayload(errRes.value);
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
  }, [errStatus, errSource, errApplied, errDays, logLevel]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  async function setErrorIssueStatus(item: ErrorEventRow, nextStatus: ErrorEventRow["status"]) {
    setBusyId(item.id);
    try {
      await updateAdminObservabilityError(item.id, {
        status: nextStatus,
        resolutionNote: resolutionNote.trim() || undefined,
      });
      toast(`Marked ${nextStatus}`, "ok");
      setSelectedErr((prev) => prev?.id === item.id ? { ...prev, status: nextStatus, resolution_note: resolutionNote.trim() || prev.resolution_note } : prev);
      await loadErrors();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not update error status", "danger");
    } finally {
      setBusyId(null);
    }
  }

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
  const errSummary = errPayload?.summary ?? { totalIssues: 0, openIssues: 0, criticalOpen: 0, totalOccurrences: 0, affectedUsers: 0 };
  const errList = errPayload?.errors ?? [];
  const trafficSummary = errPayload?.trafficSummary ?? { days: errDays, totalErrors: 0, errors4xx: 0, errors5xx: 0, uniqueEndpoints: 0 };
  const trafficByStatus = errPayload?.trafficByStatus ?? [];
  const trafficErrors = (errPayload?.trafficErrors ?? []).filter((item) => statusCodeFilter == null || item.status === statusCodeFilter);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Error Monitor, SRE &amp; Observability"
        description="Complete visibility into every HTTP 4xx/5xx error (matching Overview error totals), runtime exceptions, client crashes, health probes, SLO error budgets, alerts, traces, and logs."
        actions={
          <Btn size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => void load()}>
            Refresh
          </Btn>
        }
      />

      {error && <Notice tone="danger" title="Telemetry degraded">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label={`HTTP Errors (${trafficSummary.days}d)`} value={fmtNum(trafficSummary.totalErrors)} icon={AlertTriangle} tone={trafficSummary.totalErrors > 0 ? "warn" : "ok"} hint={`${fmtNum(trafficSummary.errors4xx)} 4xx · ${fmtNum(trafficSummary.errors5xx)} 5xx`} />
        <StatTile label="Open Runtime Issues" value={fmtNum(errSummary.openIssues)} icon={Bug} tone={errSummary.openIssues > 0 ? "danger" : "ok"} hint={`${fmtNum(errSummary.criticalOpen)} critical · ${fmtNum(errSummary.totalOccurrences)} hits`} />
        <StatTile label="Service status" value={str(detailedHealth?.status || "healthy").toUpperCase()} icon={HeartPulse} tone={detailedHealth?.status === "unhealthy" ? "danger" : "ok"} hint={`${effectiveChecks.length} probes · ${breachedSlos} SLO breached`} />
        <StatTile label="Firing alerts" value={fmtNum(firingCount)} icon={BellRing} tone={firingCount > 0 ? "warn" : "info"} hint={`${traces.length} traces · ${logs.length} logs`} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "errors", label: "Error Tracker", count: trafficSummary.totalErrors || errSummary.openIssues },
          { id: "health", label: "Health & SLOs", count: slos.length },
          { id: "alerts", label: "Active Alerts", count: firingCount },
          { id: "rules", label: "Alert Rules", count: rules.length },
          { id: "traces", label: "Traces", count: traces.length },
          { id: "logs", label: "Structured Logs", count: logs.length },
        ]}
      />

      {tab === "errors" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Segmented
              value={errView}
              onChange={setErrView}
              options={[
                { id: "http", label: `All Period HTTP Errors (${fmtNum(trafficSummary.totalErrors)})` },
                { id: "runtime", label: `Runtime & Client Exceptions (${fmtNum(errSummary.openIssues)})` },
              ]}
            />
            {errView === "http" && (
              <Segmented
                value={String(errDays) as "7" | "30"}
                onChange={(v) => setErrDays(v === "30" ? 30 : 7)}
                options={[
                  { id: "7", label: "Last 7 days" },
                  { id: "30", label: "Last 30 days" },
                ]}
              />
            )}
          </div>

          {errView === "http" && (
            <>
              {trafficByStatus.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStatusCodeFilter(null)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                      statusCodeFilter == null
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-border bg-surface text-primary hover:bg-surface-muted/60"
                    }`}
                  >
                    All Codes ({fmtNum(trafficSummary.totalErrors)})
                  </button>
                  {trafficByStatus.map((bucket) => (
                    <button
                      key={bucket.status}
                      type="button"
                      onClick={() => setStatusCodeFilter((cur) => cur === bucket.status ? null : bucket.status)}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        statusCodeFilter === bucket.status
                          ? "border-rose-500 bg-rose-50 text-rose-800"
                          : "border-border bg-surface text-primary hover:bg-surface-muted/60"
                      }`}
                    >
                      <span className={bucket.status >= 500 ? "text-rose-700 font-bold" : "text-amber-800 font-bold"}>
                        HTTP {bucket.status}
                      </span>
                      <span className="rounded-md bg-slate-900/10 px-1.5 py-0.5 text-[11px]">{fmtNum(bucket.hits)}×</span>
                    </button>
                  ))}
                </div>
              )}

              <Panel
                title={`HTTP Traffic Error Log (4xx & 5xx · ${errDays} days)`}
                icon={AlertTriangle}
                hint={`${trafficErrors.length} failing endpoints · ${fmtNum(trafficSummary.totalErrors)} total responses`}
                bodyClassName="p-0"
              >
                <Toolbar>
                  <SearchInput
                    value={errSearch}
                    onChange={setErrSearch}
                    placeholder="Filter by API path, HTTP method, or status code (e.g. 401, 404, 500)…"
                    className="min-w-[240px] flex-1"
                  />
                </Toolbar>
                <div className="divide-y divide-border p-3.5 space-y-2">
                  {trafficErrors.length === 0 ? (
                    <EmptyState icon={<CheckCircle2 size={20} />} label="No HTTP errors recorded in this period" />
                  ) : (
                    trafficErrors.map((row, idx) => (
                      <div key={`${row.method}:${row.path}:${row.status}:${idx}`} className="rounded-xl border border-border bg-surface p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Chip tone={row.status >= 500 ? "danger" : row.status === 401 || row.status === 403 ? "warn" : "info"}>
                              HTTP {row.status}
                            </Chip>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                              {row.method}
                            </span>
                            <span className="font-mono text-[13px] font-semibold text-primary break-all">{row.path}</span>
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="rounded-lg bg-rose-100 px-2 py-0.5 font-bold text-rose-900">
                              {fmtNum(row.hits)}× hits
                            </span>
                            <span className="text-primary-muted">avg {row.avgMs} ms</span>
                            <span className="text-primary-muted">{relTime(row.lastSeenAt)}</span>
                          </div>
                        </div>
                        <div className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                          <span className="font-bold">Why it happened: </span>
                          <span>{row.rootCause}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Panel>
            </>
          )}

          {errView === "runtime" && (
            <>
              {(errPayload?.bySource?.length || 0) > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {errPayload?.bySource.map((src) => (
                    <button
                      key={src.source}
                      type="button"
                      onClick={() => setErrSource((cur) => cur === src.source ? "all" : src.source)}
                      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        errSource === src.source
                          ? "border-rose-500 bg-rose-50 text-rose-800"
                          : "border-border bg-surface text-primary hover:bg-surface-muted/60"
                      }`}
                    >
                      <span className="uppercase">{src.source}</span>
                      <span className="rounded-md bg-slate-900/10 px-1.5 py-0.5 text-[11px]">{src.issues} issues · {src.occurrences}×</span>
                    </button>
                  ))}
                </div>
              )}

              <Panel title="Root-cause Error Monitor (Exceptions &amp; Detailed Captures)" icon={Bug} hint={`${errList.length} matching groups`} bodyClassName="p-0">
                <Toolbar>
                  <SearchInput
                    value={errSearch}
                    onChange={setErrSearch}
                    placeholder="Search error message, root cause, API path, or user UID…"
                    className="min-w-[240px] flex-1"
                  />
                  <select
                    className={selectCls}
                    value={errSource}
                    onChange={(e) => setErrSource(e.target.value)}
                    aria-label="Filter by source"
                  >
                    <option value="all">All sources</option>
                    <option value="server">Server</option>
                    <option value="web">Web</option>
                    <option value="android">Android</option>
                    <option value="worker">Worker</option>
                  </select>
                  <Segmented
                    value={errStatus}
                    onChange={setErrStatus}
                    options={[
                      { id: "open", label: "Open" },
                      { id: "investigating", label: "Investigating" },
                      { id: "resolved", label: "Resolved" },
                      { id: "ignored", label: "Ignored" },
                      { id: "all", label: "All" },
                    ]}
                  />
                </Toolbar>

                <div className="divide-y divide-border p-3.5 space-y-2.5">
                  {errList.length === 0 ? (
                    <EmptyState icon={<CheckCircle2 size={20} />} label="No runtime error captures match these filters" hint="Also inspect All Period HTTP Errors for aggregated 4xx/5xx telemetry." />
                  ) : (
                    errList.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => { setSelectedErr(item); setResolutionNote(item.resolution_note || ""); }}
                        className="w-full text-left rounded-xl border border-border bg-surface p-3.5 transition-colors hover:border-rose-300 hover:bg-rose-50/20 cursor-pointer"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Chip tone={item.level === "fatal" ? "danger" : item.level === "error" ? "warn" : "info"}>
                              {item.level.toUpperCase()}
                            </Chip>
                            <Chip tone="neutral">{item.source.toUpperCase()}</Chip>
                            <StatusChip status={item.status} />
                            <span className="font-mono text-xs font-bold text-primary">{item.error_name}</span>
                            {item.http_status ? (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-rose-800">
                                HTTP {item.http_status}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <span className="rounded-lg bg-amber-100 px-2 py-0.5 font-bold text-amber-900">
                              ×{item.occurrences}
                            </span>
                            <span className="text-primary-muted">{relTime(item.last_seen_at)}</span>
                          </div>
                        </div>

                        <p className="mt-1.5 text-[13px] font-semibold text-primary break-words">{item.message}</p>

                        <div className="mt-2 rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                          <span className="font-bold">Why it happened: </span>
                          <span>{item.root_cause}</span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-primary-muted">
                          {(item.http_method || item.http_path) && (
                            <span className="font-mono">{[item.http_method, item.http_path].filter(Boolean).join(" ")}</span>
                          )}
                          {(item.user_email || item.user_name || item.uid) && (
                            <span>User: {item.user_name || item.user_email || item.uid}</span>
                          )}
                          {(item.platform || item.app_version) && (
                            <span>Client: {[item.platform, item.app_version ? `v${item.app_version}` : null].filter(Boolean).join(" ")}</span>
                          )}
                        </div>
                      </button>
                    ))
                  )}
                </div>
              </Panel>
            </>
          )}
        </div>
      )}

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

      <Drawer
        open={Boolean(selectedErr)}
        onClose={() => setSelectedErr(null)}
        width="max-w-2xl"
        title={selectedErr ? `${selectedErr.error_name}${selectedErr.http_status ? ` (HTTP ${selectedErr.http_status})` : ""}` : "Error detail"}
        subtitle={
          selectedErr ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone={selectedErr.level === "fatal" ? "danger" : selectedErr.level === "error" ? "warn" : "info"}>{selectedErr.level.toUpperCase()}</Chip>
              <Chip tone="neutral">{selectedErr.source.toUpperCase()}</Chip>
              <StatusChip status={selectedErr.status} />
              <span>×{selectedErr.occurrences} occurrences · last seen {fmtDateTime(selectedErr.last_seen_at)}</span>
            </div>
          ) : undefined
        }
      >
        {selectedErr && (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <p className={LABEL}>Exact Error Message</p>
              <p className="mt-1 font-mono text-xs text-rose-950 break-words">{selectedErr.message}</p>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                <AlertTriangle size={14} />
                Root Cause Diagnosis (Why it occurred)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-amber-950">{selectedErr.root_cause}</p>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface-muted/40 p-3.5 text-xs">
              <div>
                <span className="font-semibold text-primary">Endpoint / Screen:</span>{" "}
                <span className="font-mono">{[selectedErr.http_method, selectedErr.http_path].filter(Boolean).join(" ") || "N/A"}</span>
              </div>
              <div>
                <span className="font-semibold text-primary">Error Code:</span>{" "}
                <span className="font-mono">{selectedErr.error_code || "none"}</span>
              </div>
              <div>
                <span className="font-semibold text-primary">First Seen:</span>{" "}
                {fmtDateTime(selectedErr.first_seen_at)}
              </div>
              <div>
                <span className="font-semibold text-primary">Last Seen:</span>{" "}
                {fmtDateTime(selectedErr.last_seen_at)}
              </div>
              <div>
                <span className="font-semibold text-primary">Member:</span>{" "}
                {selectedErr.user_name || selectedErr.user_email || selectedErr.uid || "Anonymous"}
              </div>
              <div>
                <span className="font-semibold text-primary">Client / Version:</span>{" "}
                {[selectedErr.platform, selectedErr.app_version ? `v${selectedErr.app_version}` : null].filter(Boolean).join(" ") || "server"}
              </div>
              {selectedErr.device_info && (
                <div className="col-span-2 truncate font-mono text-[11px] text-primary-muted">
                  Device: {selectedErr.device_info}
                </div>
              )}
            </div>

            {selectedErr.stack && (
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <p className={LABEL}>Stack Trace</p>
                  <CopyButton value={selectedErr.stack} label="Copy stack" />
                </div>
                <pre className="max-h-64 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100 whitespace-pre-wrap break-words">
                  {selectedErr.stack}
                </pre>
              </div>
            )}

            {selectedErr.context && (
              <div>
                <p className={`mb-1 ${LABEL}`}>Structured Context</p>
                <pre className="max-h-48 overflow-auto rounded-xl border border-border bg-surface-muted/40 p-3 font-mono text-[11px] text-primary whitespace-pre-wrap break-words">
                  {JSON.stringify(selectedErr.context, null, 2)}
                </pre>
              </div>
            )}

            {canManage && (
              <div className="border-t border-border pt-3 space-y-3">
                <div>
                  <label className={`mb-1 block ${LABEL}`}>Resolution Note</label>
                  <textarea
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    rows={2}
                    placeholder="Record what fixed this issue or why it is ignored…"
                    className={textareaCls}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Btn size="xs" variant="secondary" icon={<Search size={12} />} disabled={busyId === selectedErr.id} onClick={() => void setErrorIssueStatus(selectedErr, "investigating")}>
                    Investigating
                  </Btn>
                  <Btn size="xs" variant="primary" icon={<CheckCircle2 size={12} />} disabled={busyId === selectedErr.id} onClick={() => void setErrorIssueStatus(selectedErr, "resolved")}>
                    Mark Resolved
                  </Btn>
                  <Btn size="xs" variant="ghost" icon={<EyeOff size={12} />} disabled={busyId === selectedErr.id} onClick={() => void setErrorIssueStatus(selectedErr, "ignored")}>
                    Ignore
                  </Btn>
                  {selectedErr.status !== "open" && (
                    <Btn size="xs" variant="danger" disabled={busyId === selectedErr.id} onClick={() => void setErrorIssueStatus(selectedErr, "open")}>
                      Reopen
                    </Btn>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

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
