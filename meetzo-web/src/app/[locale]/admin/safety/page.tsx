"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Radar,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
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
  createAdminModerationAction,
  getAdminSafetyDashboard,
  getAdminSafetyIncidents,
  getAdminSafetyThreats,
  getAdminUserTrustScore,
  mitigateAdminThreat,
  runAdminThreatScan,
  updateAdminSafetyIncident,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
type SafetyTab = "incidents" | "threats" | "trust";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

export default function AdminSafetyPage() {
  const { can, toast } = useAdmin();
  const canManage = can("safety.manage") || can("reports.manage");

  const [tab, setTab] = useState<SafetyTab>("incidents");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<Awaited<ReturnType<typeof getAdminSafetyDashboard>> | null>(null);
  const [incidents, setIncidents] = useState<Row[]>([]);
  const [incidentStatus, setIncidentStatus] = useState<string>("open");
  const [threats, setThreats] = useState<Row[]>([]);

  // Trust score lookup
  const [trustUid, setTrustUid] = useState("");
  const [trustResult, setTrustResult] = useState<Row | null>(null);

  // Action modal
  const [actionIncident, setActionIncident] = useState<Row | null>(null);
  const [actionType, setActionType] = useState<"warning" | "temp_suspension" | "perm_ban" | "shadow_ban" | "verification_required">("warning");
  const [actionReason, setActionReason] = useState("");
  const [actionHours, setActionHours] = useState("24");

  const load = useCallback(async () => {
    setError("");
    try {
      const [dashRes, incRes, thrRes] = await Promise.allSettled([
        getAdminSafetyDashboard(),
        getAdminSafetyIncidents({ status: incidentStatus || undefined, limit: 100 }),
        getAdminSafetyThreats({ limit: 100 }),
      ]);
      if (dashRes.status === "fulfilled") setDashboard(dashRes.value);
      if (incRes.status === "fulfilled") setIncidents(incRes.value.incidents || []);
      if (thrRes.status === "fulfilled") setThreats(thrRes.value.detections || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Safety platform unavailable");
    } finally {
      setLoading(false);
    }
  }, [incidentStatus]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  async function resolveIncident(id: string, status: "investigating" | "resolved" | "dismissed" | "escalated") {
    setBusyId(id);
    try {
      await updateAdminSafetyIncident(id, { status });
      toast(`Incident marked ${status}`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Update failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function triggerScan() {
    setBusyId("scan");
    try {
      const res = await runAdminThreatScan();
      toast(`Threat scan complete (${(res.detections || []).length} signal(s) found)`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Threat scan failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function mitigate(id: string) {
    setBusyId(id);
    try {
      await mitigateAdminThreat(id, { action: "mitigated", notes: "Mitigated from Safety Command Center" });
      toast("Threat mitigated", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Mitigation failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function submitAction() {
    if (!actionIncident || !actionReason.trim()) return;
    const id = str(actionIncident.id);
    setBusyId(id);
    try {
      await createAdminModerationAction({
        incidentId: id,
        type: actionType,
        targetUid: str(actionIncident.reportedUid),
        reason: actionReason.trim(),
        duration: actionType === "temp_suspension" ? Math.max(1, Number(actionHours) || 24) : undefined,
      });
      toast("Moderation action enforced and incident resolved", "ok");
      setActionIncident(null);
      setActionReason("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Enforcement failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function lookupTrust() {
    if (!trustUid.trim()) return;
    setBusyId("trust");
    try {
      const res = await getAdminUserTrustScore(trustUid.trim());
      setTrustResult(res.trustScore || null);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Trust lookup failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Safety &amp; threat intelligence"
        description="Triage safety incidents, enforce moderation actions, run deterministic threat scans, and inspect member trust scores."
        actions={
          <div className="flex gap-2">
            <Btn size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => void load()}>
              Refresh
            </Btn>
            {canManage && (
              <Btn size="sm" variant="primary" icon={<Radar size={13} />} disabled={busyId === "scan"} onClick={() => void triggerScan()}>
                {busyId === "scan" ? "Scanning…" : "Run threat scan"}
              </Btn>
            )}
          </div>
        }
      />

      {error && <Notice tone="danger" title="Safety telemetry unavailable">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Open incidents" value={fmtNum(dashboard?.summary.openIncidents ?? 0)} icon={ShieldAlert} tone={(dashboard?.summary.openIncidents ?? 0) > 0 ? "warn" : "ok"} />
        <StatTile label="Critical incidents" value={fmtNum(dashboard?.summary.criticalIncidents ?? 0)} icon={AlertTriangle} tone={(dashboard?.summary.criticalIncidents ?? 0) > 0 ? "danger" : "ok"} />
        <StatTile label="Active threats" value={fmtNum(dashboard?.summary.activeThreats ?? 0)} icon={Radar} tone={(dashboard?.summary.activeThreats ?? 0) > 0 ? "danger" : "ok"} />
        <StatTile label="Actions (24h)" value={fmtNum(dashboard?.summary.recentActions24h ?? 0)} icon={ShieldCheck} tone="info" />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "incidents", label: "Safety Incidents", count: incidents.length },
          { id: "threats", label: "Threat Detections", count: threats.length },
          { id: "trust", label: "Trust Distribution & Lookup" },
        ]}
      />

      {tab === "incidents" && (
        <Panel
          title="Safety incident queue"
          icon={ShieldAlert}
          action={
            <select className={selectCls} value={incidentStatus} onChange={(e) => setIncidentStatus(e.target.value)}>
              <option value="open">Open</option>
              <option value="investigating">Investigating</option>
              <option value="escalated">Escalated</option>
              <option value="resolved">Resolved</option>
              <option value="dismissed">Dismissed</option>
              <option value="">All</option>
            </select>
          }
          bodyClassName="space-y-3 p-4"
        >
          {incidents.length === 0 ? (
            <EmptyState icon={<CheckCircle2 size={18} />} label="No incidents in this view" />
          ) : (
            incidents.map((inc) => {
              const id = str(inc.id);
              return (
                <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone={str(inc.severity) === "critical" || str(inc.severity) === "high" ? "danger" : "warn"}>
                        {str(inc.severity)}
                      </Chip>
                      <span className="text-[13px] font-semibold text-primary">{str(inc.type).replace(/_/g, " ")}</span>
                      <StatusChip status={str(inc.status)} />
                    </div>
                    <span className="text-[11px] text-primary-muted">SLA {fmtDateTime(str(inc.slaDeadline))}</span>
                  </div>
                  <p className="mt-1.5 text-[13px] text-primary">{str(inc.description)}</p>
                  <p className="mt-1 font-mono text-[11px] text-primary-muted">
                    Reporter: {str(inc.reporterUid)} → Reported: {str(inc.reportedUid)} · {relTime(str(inc.createdAt))}
                  </p>
                  {canManage && !["resolved", "dismissed"].includes(str(inc.status)) && (
                    <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-2.5">
                      <Btn size="xs" variant="primary" onClick={() => setActionIncident(inc)}>
                        Enforce action
                      </Btn>
                      <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void resolveIncident(id, "investigating")}>
                        Investigate
                      </Btn>
                      <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void resolveIncident(id, "escalated")}>
                        Escalate
                      </Btn>
                      <Btn size="xs" variant="danger" disabled={busyId === id} onClick={() => void resolveIncident(id, "dismissed")}>
                        Dismiss
                      </Btn>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </Panel>
      )}

      {tab === "threats" && (
        <Panel title="Threat intelligence detections" icon={Radar} bodyClassName="space-y-3 p-4">
          {threats.length === 0 ? (
            <EmptyState icon={<ShieldCheck size={18} />} label="No threats detected" />
          ) : (
            threats.map((thr) => {
              const id = str(thr.id);
              const status = str(thr.status);
              return (
                <div key={id} className="rounded-xl border border-border bg-surface p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Chip tone={str(thr.severity) === "critical" || str(thr.severity) === "high" ? "danger" : "warn"}>
                        {str(thr.severity)}
                      </Chip>
                      <span className="text-[13px] font-semibold text-primary">{str(thr.type).replace(/_/g, " ")}</span>
                      <StatusChip status={status} />
                    </div>
                    <span className="text-[12px] font-semibold tabular-nums">Confidence {(num(thr.confidence) * 100).toFixed(0)}%</span>
                  </div>
                  <p className="mt-1 text-[12px] text-primary-muted">
                    Affected accounts: {Array.isArray(thr.affectedUids) ? thr.affectedUids.length : 0} · Detected {relTime(str(thr.detectedAt))}
                  </p>
                  {canManage && status !== "mitigated" && (
                    <div className="mt-2.5 border-t border-border pt-2.5">
                      <Btn size="xs" variant="primary" disabled={busyId === id} onClick={() => void mitigate(id)}>
                        Mitigate threat
                      </Btn>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </Panel>
      )}

      {tab === "trust" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Trust tier distribution" icon={Shield} bodyClassName="space-y-2.5 p-4">
            {(dashboard?.trustDistribution || []).length === 0 ? (
              <EmptyState icon={<Shield size={18} />} label="No trust scores calculated yet" />
            ) : (
              (dashboard?.trustDistribution || []).map((row) => (
                <div key={row.tier} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[13px]">
                  <span className="font-medium capitalize">{row.tier.replace(/_/g, " ")}</span>
                  <span className="font-semibold tabular-nums">{fmtNum(row.count)}</span>
                </div>
              ))
            )}
          </Panel>

          <Panel title="Member trust score lookup" icon={Search} bodyClassName="space-y-3 p-4">
            <div className="flex gap-2">
              <input className={inputCls} value={trustUid} onChange={(e) => setTrustUid(e.target.value)} placeholder="Enter member UID" />
              <Btn variant="primary" disabled={!trustUid.trim() || busyId === "trust"} onClick={() => void lookupTrust()}>
                Lookup
              </Btn>
            </div>
            {trustResult && (
              <div className="rounded-xl border border-border bg-surface-muted/40 p-3.5 text-[13px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Overall trust score</span>
                  <span className="text-[18px] font-bold tabular-nums">{num(trustResult.overall ?? trustResult.overall_score ?? trustResult.score)} / 1000</span>
                </div>
                <p className="mt-1 text-[12px] text-primary-muted">
                  Risk level: <strong>{str(trustResult.riskLevel ?? trustResult.risk_level ?? "low")}</strong> · Trend: {str(trustResult.trend || "stable")}
                </p>
              </div>
            )}
          </Panel>
        </div>
      )}

      <Modal open={Boolean(actionIncident)} onClose={() => setActionIncident(null)} title="Enforce moderation action">
        <div className="space-y-3">
          <Field
            label="Action type"
            value={
              <select className={selectCls} value={actionType} onChange={(e) => setActionType(e.target.value as typeof actionType)}>
                <option value="warning">Formal warning</option>
                <option value="temp_suspension">Temporary suspension</option>
                <option value="perm_ban">Permanent ban</option>
                <option value="shadow_ban">Shadow ban</option>
                <option value="verification_required">Require verification</option>
              </select>
            }
          />
          {actionType === "temp_suspension" && (
            <Field label="Duration (hours)" value={<input className={inputCls} type="number" min={1} value={actionHours} onChange={(e) => setActionHours(e.target.value)} />} />
          )}
          <Field label="Reason (audited)" value={<input className={inputCls} value={actionReason} onChange={(e) => setActionReason(e.target.value)} placeholder="Explain enforcement reason" />} />
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setActionIncident(null)}>Cancel</Btn>
            <Btn variant="danger" disabled={!actionReason.trim() || Boolean(busyId)} onClick={() => void submitAction()}>
              Enforce &amp; resolve
            </Btn>
          </div>
        </div>
      </Modal>
    </div>
  );
}
