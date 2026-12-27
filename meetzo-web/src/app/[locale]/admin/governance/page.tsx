"use client";

export const dynamic = "force-static";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileDown,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Scale,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  ConfirmButton,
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
  textareaCls,
} from "@/components/admin/ui";
import {
  assignAdminDsarRequest,
  assignAdminRetentionTable,
  createAdminLegalHold,
  createAdminProcessingActivity,
  createAdminRetentionPolicy,
  deleteAdminRetentionPolicy,
  deleteAdminRetentionAssignment,
  dryRunAdminRetentionPolicy,
  executeAdminRetentionPolicy,
  getAdminComplianceAudit,
  getAdminDsarRequests,
  getAdminExportJobs,
  getAdminGovernanceDashboard,
  getAdminLegalHolds,
  getAdminProcessingRegister,
  getAdminRetentionExecutions,
  getAdminRetentionPolicies,
  getAdminRetentionAssignments,
  getAdminUserConsentHistory,
  liftAdminLegalHold,
  updateAdminDsarRequest,
  updateAdminRetentionPolicy,
  type GovernanceDashboardPayload,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
type GovTab = "dsar" | "retention" | "holds" | "ropa" | "exports" | "audit";

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number(v) || 0);

const RETENTION_CATEGORIES = [
  "messages",
  "chat_media",
  "call_recordings",
  "analytics",
  "logs",
  "audit",
  "billing",
  "verification",
  "safety",
  "marketing",
  "legal",
  "custom",
] as const;

export default function DataGovernancePage() {
  const { can, toast } = useAdmin();
  const canManage = can("governance.manage");

  const [tab, setTab] = useState<GovTab>("dsar");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<GovernanceDashboardPayload | null>(null);
  const [dsars, setDsars] = useState<Row[]>([]);
  const [dsarStatusFilter, setDsarStatusFilter] = useState<string>("");
  const [dsarOverdueOnly, setDsarOverdueOnly] = useState(false);

  const [policies, setPolicies] = useState<Row[]>([]);
  const [executions, setExecutions] = useState<Row[]>([]);
  const [dryRunResult, setDryRunResult] = useState<{ policyName: string; result: Row } | null>(null);

  const [holds, setHolds] = useState<Row[]>([]);
  const [ropa, setRopa] = useState<Row[]>([]);
  const [exports, setExports] = useState<Row[]>([]);
  const [auditEntries, setAuditEntries] = useState<Row[]>([]);
  const [auditFilter, setAuditFilter] = useState({ eventType: "", resourceType: "", targetUid: "" });

  // Consent lookup
  const [consentUid, setConsentUid] = useState("");
  const [consentPayload, setConsentPayload] = useState<{
    history: Row[];
    preferences: Row | null;
    records: Row[];
  } | null>(null);
  const [consentLoading, setConsentLoading] = useState(false);

  // DSAR review modal
  const [activeDsar, setActiveDsar] = useState<Row | null>(null);
  const [dsarForm, setDsarForm] = useState({ status: "", priority: "normal", assignedTo: "", adminNotes: "", rejectionReason: "" });

  // Create retention policy modal
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [newPolicy, setNewPolicy] = useState({
    name: "",
    description: "",
    category: "logs",
    retentionDays: "90",
    retentionType: "fixed",
    legalBasis: "legitimate_interest",
    appliesToRegions: "global",
  });

  // Table assignment modal
  const [assignPolicyId, setAssignPolicyId] = useState<string | null>(null);
  const [tableAssign, setTableAssign] = useState({ tableName: "", columnName: "created_at", priority: "0", condition: "" });
  const [assignments, setAssignments] = useState<Row[]>([]);
  async function openAssignments(id: string) {
    setAssignPolicyId(id);
    setAssignments([]);
    try {
      const result = await getAdminRetentionAssignments(id);
      setAssignments(result.assignments);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not load assignments", "danger");
    }
  }
  async function removeAssignment(id: string) {
    try {
      await deleteAdminRetentionAssignment(id);
      setAssignments((rows) => rows.filter((row) => str(row.id) !== id));
      await load();
      toast("Assignment removed", "ok");
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not remove assignment", "danger");
    }
  }

  // Legal hold modal
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [newHold, setNewHold] = useState({
    name: "",
    description: "",
    holdType: "litigation",
    scopeUid: "",
    authorityReference: "",
    effectiveUntil: "",
  });

  // Lift hold modal
  const [liftingHold, setLiftingHold] = useState<Row | null>(null);
  const [liftReason, setLiftReason] = useState("");

  // ROPA modal
  const [ropaModalOpen, setRopaModalOpen] = useState(false);
  const [newRopa, setNewRopa] = useState({
    activityName: "",
    purpose: "",
    legalBasis: "consent",
    controller: "Meetzo Technologies",
    processor: "",
    dataCategories: "profile,messages,location",
    retentionPeriodDays: "365",
    dpiaRequired: false,
    dpiaReference: "",
  });

  const load = useCallback(async () => {
    setError("");
    try {
      const [dash, dsarRes, polRes, execRes, holdRes, ropaRes, expRes, audRes] = await Promise.allSettled([
        getAdminGovernanceDashboard(),
        getAdminDsarRequests({ status: dsarStatusFilter || undefined, overdue: dsarOverdueOnly ? "true" : undefined, limit: 100 }),
        getAdminRetentionPolicies(),
        getAdminRetentionExecutions({ limit: 50 }),
        getAdminLegalHolds({ limit: 100 }),
        getAdminProcessingRegister({ limit: 100 }),
        getAdminExportJobs({ limit: 100 }),
        getAdminComplianceAudit({
          eventType: auditFilter.eventType || undefined,
          resourceType: auditFilter.resourceType || undefined,
          targetUid: auditFilter.targetUid || undefined,
          limit: 100,
        }),
      ]);
      if (dash.status === "fulfilled") setDashboard(dash.value);
      if (dsarRes.status === "fulfilled") setDsars(dsarRes.value.requests || []);
      if (polRes.status === "fulfilled") setPolicies(polRes.value.policies || []);
      if (execRes.status === "fulfilled") setExecutions(execRes.value.executions || []);
      if (holdRes.status === "fulfilled") setHolds(holdRes.value.holds || []);
      if (ropaRes.status === "fulfilled") setRopa(ropaRes.value.entries || []);
      if (expRes.status === "fulfilled") setExports(expRes.value.jobs || []);
      if (audRes.status === "fulfilled") setAuditEntries(audRes.value.entries || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load governance data");
    } finally {
      setLoading(false);
    }
  }, [dsarStatusFilter, dsarOverdueOnly, auditFilter]);

  useEffect(() => {
    void load();
  }, [load]);
  useAdminRefreshSignal(load);

  async function submitDsarUpdate(e: FormEvent) {
    e.preventDefault();
    if (!activeDsar || !canManage) return;
    const id = str(activeDsar.id);
    setBusyId(id);
    try {
      await updateAdminDsarRequest(id, {
        status: dsarForm.status || undefined,
        priority: dsarForm.priority || undefined,
        assignedTo: dsarForm.assignedTo.trim() || undefined,
        adminNotes: dsarForm.adminNotes.trim() || undefined,
        rejectionReason: dsarForm.rejectionReason.trim() || undefined,
      });
      toast("DSAR updated and requester notified", "ok");
      setActiveDsar(null);
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Failed to update DSAR", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function claimDsar(id: string) {
    if (!canManage) return;
    setBusyId(id);
    try {
      await assignAdminDsarRequest(id, "self");
      toast("Assigned to reviewer", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not assign DSAR", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreatePolicy(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setBusyId("new-policy");
    try {
      await createAdminRetentionPolicy({
        name: newPolicy.name.trim(),
        description: newPolicy.description.trim() || undefined,
        category: newPolicy.category,
        retentionDays: Math.max(1, Number(newPolicy.retentionDays) || 90),
        retentionType: newPolicy.retentionType,
        legalBasis: newPolicy.legalBasis.trim() || undefined,
        appliesToRegions: newPolicy.appliesToRegions.trim() || "global",
      });
      toast("Retention policy created", "ok");
      setPolicyModalOpen(false);
      setNewPolicy({ name: "", description: "", category: "logs", retentionDays: "90", retentionType: "fixed", legalBasis: "legitimate_interest", appliesToRegions: "global" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not create policy", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTogglePolicy(policy: Row) {
    if (!canManage) return;
    const id = str(policy.id);
    const active = num(policy.is_active) === 1;
    setBusyId(id);
    try {
      await updateAdminRetentionPolicy(id, { isActive: !active });
      toast(`Policy ${active ? "paused" : "activated"}`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Failed to update policy", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDryRun(policy: Row) {
    if (!canManage) return;
    const id = str(policy.id);
    setBusyId(`dry-${id}`);
    try {
      const res = await dryRunAdminRetentionPolicy(id);
      setDryRunResult({ policyName: str(policy.name), result: res.result || {} });
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Dry run failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleExecutePolicy(policy: Row) {
    if (!canManage) return;
    const id = str(policy.id);
    setBusyId(`exec-${id}`);
    try {
      const res = await executeAdminRetentionPolicy(id);
      const status = str(res.result?.status);
      toast(`Retention ${status}: ${num(res.result?.recordsAffected)} records affected`,
        status === "failed" ? "danger" : "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Retention execution failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePolicy(id: string) {
    if (!canManage) return;
    setBusyId(`del-${id}`);
    try {
      await deleteAdminRetentionPolicy(id);
      toast("Policy deleted", "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Cannot delete policy", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleAssignTable(e: FormEvent) {
    e.preventDefault();
    if (!assignPolicyId || !canManage) return;
    setBusyId("assign-table");
    try {
      const condition = tableAssign.condition.trim() ? JSON.parse(tableAssign.condition) : undefined;
      if (condition !== undefined && (!condition || typeof condition !== "object" || Array.isArray(condition) ||
          Object.values(condition).some((value) => value !== null && typeof value !== "string" && typeof value !== "number"))) {
        throw new Error("Filters must be a JSON object with scalar values.");
      }
      await assignAdminRetentionTable({
        policyId: assignPolicyId,
        tableName: tableAssign.tableName.trim(),
        columnName: tableAssign.columnName.trim() || undefined,
        condition,
        priority: Number(tableAssign.priority) || 0,
      });
      toast("Table assignment linked to policy", "ok");
      setAssignPolicyId(null);
      setTableAssign({ tableName: "", columnName: "created_at", priority: "0", condition: "" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not assign table", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateHold(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setBusyId("new-hold");
    try {
      await createAdminLegalHold({
        name: newHold.name.trim(),
        description: newHold.description.trim() || undefined,
        holdType: newHold.holdType,
        scope: newHold.scopeUid.trim() ? { uids: [newHold.scopeUid.trim()] } : { global: true },
        authorityReference: newHold.authorityReference.trim() || undefined,
        effectiveUntil: newHold.effectiveUntil.trim() || undefined,
      });
      toast("Legal hold placed", "ok");
      setHoldModalOpen(false);
      setNewHold({ name: "", description: "", holdType: "litigation", scopeUid: "", authorityReference: "", effectiveUntil: "" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not place legal hold", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleLiftHold(e: FormEvent) {
    e.preventDefault();
    if (!liftingHold || !canManage) return;
    const id = str(liftingHold.id);
    setBusyId(id);
    try {
      await liftAdminLegalHold(id, liftReason.trim() || undefined);
      toast("Legal hold lifted", "ok");
      setLiftingHold(null);
      setLiftReason("");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not lift legal hold", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateRopa(e: FormEvent) {
    e.preventDefault();
    if (!canManage) return;
    setBusyId("new-ropa");
    try {
      await createAdminProcessingActivity({
        activityName: newRopa.activityName.trim(),
        purpose: newRopa.purpose.trim(),
        legalBasis: newRopa.legalBasis.trim(),
        controller: newRopa.controller.trim(),
        processor: newRopa.processor.trim() || undefined,
        dataCategories: newRopa.dataCategories.split(",").map((s) => s.trim()).filter(Boolean),
        retentionPeriodDays: Number(newRopa.retentionPeriodDays) || undefined,
        dpiaRequired: newRopa.dpiaRequired,
        dpiaReference: newRopa.dpiaReference.trim() || undefined,
      });
      toast("Processing activity registered", "ok");
      setRopaModalOpen(false);
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not register activity", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function lookupUserConsent(e: FormEvent) {
    e.preventDefault();
    if (!consentUid.trim()) return;
    setConsentLoading(true);
    try {
      const res = await getAdminUserConsentHistory(consentUid.trim());
      setConsentPayload(res);
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Consent history unavailable", "danger");
    } finally {
      setConsentLoading(false);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Data Governance & Privacy Compliance"
        description="Manage GDPR/CCPA DSAR lifecycles, data retention policies, legal holds, Article 30 processing registers, exports, and immutable compliance audits."
        actions={
          <div className="flex flex-wrap gap-2">
            <Btn variant="secondary" size="sm" icon={<RefreshCw size={14} />} onClick={() => void load()}>
              Refresh
            </Btn>
            {canManage && (
              <>
                <Btn variant="secondary" size="sm" icon={<Scale size={14} />} onClick={() => setHoldModalOpen(true)}>
                  Place legal hold
                </Btn>
                <Btn variant="primary" size="sm" icon={<Plus size={14} />} onClick={() => setPolicyModalOpen(true)}>
                  New retention policy
                </Btn>
              </>
            )}
          </div>
        }
      />

      {error && <Notice tone="danger" title="Governance load warning">{error}</Notice>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <StatTile label="Open DSARs" value={fmtNum(dashboard?.dsar?.open)} icon={ClipboardList} tone={(dashboard?.dsar?.open || 0) > 0 ? "info" : "neutral"} hint={`${fmtNum(dashboard?.dsar?.completed)} completed`} />
        <StatTile label="Overdue SLAs" value={fmtNum(dashboard?.dsar?.overdue)} icon={AlertTriangle} tone={(dashboard?.dsar?.overdue || 0) > 0 ? "danger" : "ok"} hint="Statutory response deadlines" />
        <StatTile label="Retention policies" value={fmtNum(dashboard?.retention?.activePolicies)} icon={Archive} tone="violet" hint={`${fmtNum(dashboard?.retention?.totalPolicies)} total configured`} />
        <StatTile label="Active legal holds" value={fmtNum(dashboard?.legalHolds?.activeHolds)} icon={Lock} tone={(dashboard?.legalHolds?.activeHolds || 0) > 0 ? "warn" : "neutral"} hint="Protected from purge" />
        <StatTile label="Compliance events" value={fmtNum(dashboard?.audit?.total)} icon={ShieldCheck} tone="ok" hint={`${fmtNum(dashboard?.consent?.usersWithConsent)} consented members`} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "dsar", label: "DSAR queue", count: dsars.length },
          { id: "retention", label: "Retention policies", count: policies.length },
          { id: "holds", label: "Legal holds", count: holds.filter((h) => str(h.status) === "active").length },
          { id: "ropa", label: "Processing register", count: ropa.length },
          { id: "exports", label: "Exports & consent", count: exports.length },
          { id: "audit", label: "Compliance audit", count: auditEntries.length },
        ]}
      />

      {tab === "dsar" && (
        <Panel
          title="Data Subject Access & Erasure Requests"
          hint="Review statutory member requests, verify identity, assign owners, and enforce SLA deadlines."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <select className={selectCls} value={dsarStatusFilter} onChange={(e) => setDsarStatusFilter(e.target.value)} aria-label="Filter DSAR status">
                <option value="">All statuses</option>
                <option value="submitted">Submitted</option>
                <option value="verified">Verified</option>
                <option value="in_progress">In progress</option>
                <option value="escalated">Escalated</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected</option>
              </select>
              <label className="flex items-center gap-1.5 text-[12px] font-medium text-primary">
                <input type="checkbox" checked={dsarOverdueOnly} onChange={(e) => setDsarOverdueOnly(e.target.checked)} />
                Overdue only
              </label>
            </div>
          }
        >
          {dsars.length === 0 ? (
            <EmptyState icon={<ClipboardList size={18} />} label="No DSAR requests match" hint="Member access, portability, and erasure requests appear here when submitted." />
          ) : (
            <div className="space-y-3">
              {dsars.map((row) => {
                const id = str(row.id);
                const deadline = str(row.sla_deadline);
                const isOverdue = Boolean(deadline) && Date.parse(deadline) < Date.now() && !["completed", "rejected", "withdrawn"].includes(str(row.status));
                return (
                  <div key={id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-surface-muted/40 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primary capitalize">{str(row.request_type).replace(/_/g, " ")}</span>
                        <StatusChip status={str(row.status)} />
                        <Chip tone={str(row.priority) === "urgent" ? "danger" : str(row.priority) === "high" ? "warn" : "neutral"}>{str(row.priority)}</Chip>
                        {isOverdue && <Chip tone="danger" dot>SLA overdue</Chip>}
                      </div>
                      <p className="text-[12px] text-primary-muted">
                        Member: <strong className="text-primary">{str(row.requester_name) || str(row.uid)}</strong>
                        {row.requester_email ? ` (${str(row.requester_email)})` : ""} · Format: {str(row.response_format || "json").toUpperCase()}
                      </p>
                      <p className="text-[12px] text-primary-muted">
                        Submitted {relTime(str(row.created_at))} · SLA deadline: <span className={isOverdue ? "font-semibold text-rose-700" : ""}>{fmtDateTime(deadline)}</span>
                        {row.assigned_to ? ` · Assigned: ${str(row.assigned_to)}` : ""}
                      </p>
                      {Boolean(row.admin_notes) && <p className="mt-1 rounded-md bg-white px-2.5 py-1.5 text-[12px] text-slate-700 border border-slate-200">{str(row.admin_notes)}</p>}
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2">
                        {!row.assigned_to && (
                          <Btn size="xs" variant="secondary" disabled={busyId === id} onClick={() => void claimDsar(id)}>
                            Claim
                          </Btn>
                        )}
                        <Btn
                          size="xs"
                          variant="primary"
                          onClick={() => {
                            setActiveDsar(row);
                            setDsarForm({
                              status: str(row.status),
                              priority: str(row.priority) || "normal",
                              assignedTo: str(row.assigned_to),
                              adminNotes: str(row.admin_notes),
                              rejectionReason: str(row.rejection_reason),
                            });
                          }}
                        >
                          Review & update
                        </Btn>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "retention" && (
        <div className="space-y-4">
          {dryRunResult && (
            <Notice
              tone="info"
              title={`Dry-run preview: ${dryRunResult.policyName}`}
              action={<Btn size="xs" variant="ghost" onClick={() => setDryRunResult(null)}>Dismiss</Btn>}
            >
              {str(dryRunResult.result.status) === "failed"
                ? `Preview failed: ${str(dryRunResult.result.errorMessage) || "Check policy assignments."}`
                : str(dryRunResult.result.status) === "skipped_hold"
                  ? `Preview includes ${num(dryRunResult.result.recordsAffected)} eligible records. One or more tables are on hold.`
                  : `Preview includes ${num(dryRunResult.result.recordsAffected)} eligible records.`}
            </Notice>
          )}

          <Panel title="Retention policies" hint="Configure automatic purge schedules, test impact with dry-run, and execute legal-hold-aware sweeps.">
            {policies.length === 0 ? (
              <EmptyState icon={<Archive size={18} />} label="No retention policies" hint="Create a retention policy to define category lifetimes and compliance schedules." />
            ) : (
              <div className="space-y-3">
                {policies.map((pol) => {
                  const id = str(pol.id);
                  const active = num(pol.is_active) === 1;
                  return (
                    <div key={id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-4">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-primary">{str(pol.name)}</span>
                          <Chip tone="violet">{str(pol.category)}</Chip>
                          <Chip tone={active ? "ok" : "neutral"}>{active ? "active" : "paused"}</Chip>
                          <Chip tone="info">{num(pol.retention_days)} days</Chip>
                        </div>
                        <p className="text-[12px] text-primary-muted">
                          {str(pol.description) || "No description"} · Type: {str(pol.retention_type)} · Basis: {str(pol.legal_basis) || "unspecified"} · Tables linked: {num(pol.assignmentCount)}
                        </p>
                      </div>
                      {canManage && (
                        <div className="flex flex-wrap gap-2">
                          <Btn size="xs" variant="secondary" onClick={() => void openAssignments(id)}>Manage tables</Btn>
                          <Btn size="xs" variant="secondary" disabled={busyId === `dry-${id}`} onClick={() => void handleDryRun(pol)}>Dry-run</Btn>
                          <ConfirmButton
                            size="xs"
                            variant="dangerSoft"
                            icon={<Play size={12} />}
                            disabled={busyId === `exec-${id}`}
                            confirmTitle={`Execute retention policy "${str(pol.name)}"?`}
                            confirmDescription="Records exceeding the retention window (and not protected by active legal holds) will be purged or anonymized."
                            onConfirm={() => void handleExecutePolicy(pol)}
                          >
                            Execute
                          </ConfirmButton>
                          <Btn size="xs" variant="outline" disabled={busyId === id} onClick={() => void handleTogglePolicy(pol)}>
                            {active ? "Pause" : "Activate"}
                          </Btn>
                          {num(pol.assignmentCount) === 0 && (
                            <ConfirmButton
                              size="xs"
                              variant="ghost"
                              icon={<Trash2 size={12} />}
                              confirmTitle="Delete retention policy?"
                              onConfirm={() => void handleDeletePolicy(id)}
                            >
                              Delete
                            </ConfirmButton>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel title="Recent retention executions" hint="Immutable execution log of scheduled and manual retention runs.">
            {executions.length === 0 ? (
              <EmptyState icon={<Clock size={18} />} label="No retention executions yet" hint="Run a dry-run or execute a policy to inspect enforcement records." />
            ) : (
              <div className="space-y-2">
                {executions.map((ex) => (
                  <div key={str(ex.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5 text-[12px]">
                    <div>
                      <strong className="text-primary">{str(ex.policy_name) || str(ex.policy_id)}</strong>
                      <span className="ml-2 text-primary-muted">({str(ex.category) || "general"})</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusChip status={str(ex.status)} />
                      <span>Deleted: <strong>{num(ex.records_deleted)}</strong></span>
                      <span>Held: <strong>{num(ex.records_held)}</strong></span>
                      <span className="text-primary-muted">{fmtDateTime(str(ex.created_at))}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "holds" && (
        <Panel title="Legal holds" hint="Preserve member records beyond standard retention schedules for litigation, audits, or regulatory inquiries.">
          {holds.length === 0 ? (
            <EmptyState icon={<Scale size={18} />} label="No legal holds" hint="Place a legal hold whenever records must be frozen against automated retention purges." />
          ) : (
            <div className="space-y-3">
              {holds.map((hold) => {
                const id = str(hold.id);
                const isActive = str(hold.status) === "active";
                return (
                  <div key={id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-primary">{str(hold.name)}</span>
                        <StatusChip status={str(hold.status)} />
                        <Chip tone="info">{str(hold.hold_type)}</Chip>
                      </div>
                      {Boolean(hold.description) && <p className="text-[12px] text-primary-muted">{str(hold.description)}</p>}
                      <p className="text-[12px] text-primary-muted">
                        Authority: {str(hold.authority_reference) || "Internal"} · Issued {fmtDateTime(str(hold.effective_from || hold.created_at))}
                        {hold.effective_until ? ` · Until ${fmtDateTime(str(hold.effective_until))}` : ""}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">Scope: {str(hold.scope_json)}</p>
                    </div>
                    {canManage && isActive && (
                      <Btn size="xs" variant="secondary" icon={<Unlock size={12} />} onClick={() => setLiftingHold(hold)}>
                        Lift hold
                      </Btn>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      )}

      {tab === "ropa" && (
        <Panel
          title="GDPR Article 30 Processing Register"
          hint="Canonical inventory of data processing activities, legal bases, controllers, and DPIA references."
          action={
            canManage ? (
              <Btn size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => setRopaModalOpen(true)}>
                Register activity
              </Btn>
            ) : undefined
          }
        >
          {ropa.length === 0 ? (
            <EmptyState icon={<CheckCircle2 size={18} />} label="No processing activities recorded" hint="Document personal data processing flows to maintain Article 30 compliance." />
          ) : (
            <div className="space-y-3">
              {ropa.map((entry) => (
                <div key={str(entry.id)} className="rounded-xl border border-border p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-primary">{str(entry.activity_name)}</span>
                      <Chip tone="info">{str(entry.legal_basis)}</Chip>
                      {num(entry.dpia_required) === 1 && <Chip tone="warn">DPIA required</Chip>}
                    </div>
                    <StatusChip status={str(entry.status)} />
                  </div>
                  <p className="text-[12px] text-primary-muted">{str(entry.purpose)}</p>
                  <p className="text-[12px] text-primary-muted">
                    Controller: <strong className="text-primary">{str(entry.controller)}</strong>
                    {entry.processor ? ` · Processor: ${str(entry.processor)}` : ""}
                    {entry.retention_period_days ? ` · Retention: ${num(entry.retention_period_days)} days` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {tab === "exports" && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Data export jobs" hint="Recent member portability and DSAR archive jobs.">
            {exports.length === 0 ? (
              <EmptyState icon={<FileDown size={18} />} label="No export jobs" hint="Member export requests will appear here with status and expiry." />
            ) : (
              <div className="space-y-2">
                {exports.map((job) => (
                  <div key={str(job.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-[12px]">
                    <div>
                      <p className="font-semibold text-primary">{str(job.requester_name) || str(job.uid)}</p>
                      <p className="text-primary-muted">{str(job.request_type)} · {str(job.format).toUpperCase()} · {fmtDateTime(str(job.created_at))}</p>
                    </div>
                    <StatusChip status={str(job.status)} />
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Member consent ledger lookup" hint="Inspect current consent state and full change history for any member UID.">
            <form onSubmit={(e) => void lookupUserConsent(e)} className="flex gap-2 mb-4">
              <input className={inputCls} value={consentUid} onChange={(e) => setConsentUid(e.target.value)} placeholder="Enter member UID…" required />
              <Btn type="submit" variant="primary" icon={<Search size={14} />} disabled={consentLoading}>
                {consentLoading ? "Loading…" : "Lookup"}
              </Btn>
            </form>
            {consentPayload && (
              <div className="space-y-3">
                {consentPayload.preferences && (
                  <div className="rounded-lg border border-border bg-surface-muted/50 p-3 text-[12px]">
                    <p className="font-semibold text-primary mb-1">Current preferences</p>
                    <pre className="whitespace-pre-wrap text-[11px] text-slate-700">{JSON.stringify(consentPayload.preferences, null, 2)}</pre>
                  </div>
                )}
                <div className="space-y-2">
                  <p className="text-[12px] font-semibold text-primary">Consent history ({consentPayload.history.length})</p>
                  {consentPayload.history.length === 0 ? (
                    <p className="text-[12px] text-primary-muted">No consent mutations recorded for this UID.</p>
                  ) : (
                    consentPayload.history.map((h) => (
                      <div key={str(h.id)} className="rounded-lg border border-border p-2.5 text-[12px]">
                        <div className="flex justify-between">
                          <strong>{str(h.consent_type)}</strong>
                          <span className="text-primary-muted">{fmtDateTime(str(h.created_at))}</span>
                        </div>
                        <p className="text-primary-muted">{str(h.previous_status) || "unset"} → <strong className="text-primary">{str(h.new_status)}</strong> · {str(h.change_reason)}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === "audit" && (
        <Panel
          title="Compliance audit trail"
          hint="Append-only record of governance, DSAR, legal hold, and retention actions."
          action={
            <div className="flex flex-wrap gap-2">
              <input
                className={`${inputCls} w-44`}
                placeholder="Event type…"
                value={auditFilter.eventType}
                onChange={(e) => setAuditFilter((p) => ({ ...p, eventType: e.target.value }))}
              />
              <input
                className={`${inputCls} w-40`}
                placeholder="Target UID…"
                value={auditFilter.targetUid}
                onChange={(e) => setAuditFilter((p) => ({ ...p, targetUid: e.target.value }))}
              />
            </div>
          }
        >
          {auditEntries.length === 0 ? (
            <EmptyState icon={<ShieldCheck size={18} />} label="No compliance audit entries" hint="Governance actions are automatically written to this ledger." />
          ) : (
            <div className="space-y-2">
              {auditEntries.map((entry) => (
                <div key={str(entry.id)} className="rounded-lg border border-border p-3 text-[12px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Chip tone="info">{str(entry.event_type)}</Chip>
                      <span className="font-semibold text-primary">{str(entry.actor_name) || str(entry.actor_uid)}</span>
                      <span className="text-primary-muted">({str(entry.actor_role)})</span>
                    </div>
                    <span className="text-primary-muted">{fmtDateTime(str(entry.created_at))}</span>
                  </div>
                  <p className="mt-1 text-primary-muted">
                    Resource: {str(entry.resource_type)} / {str(entry.resource_id)}
                    {entry.target_uid ? ` · Target: ${str(entry.target_name) || str(entry.target_uid)}` : ""}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      )}

      {/* DSAR Review Modal */}
      <Modal open={Boolean(activeDsar)} onClose={() => setActiveDsar(null)} title="Update DSAR request">
        {activeDsar && (
          <form onSubmit={(e) => void submitDsarUpdate(e)} className="space-y-3">
            <Field label="Request ID" value={<span className="font-mono text-[12px]">{str(activeDsar.id)}</span>} />
            <Field label="Member" value={str(activeDsar.requester_name) || str(activeDsar.uid)} />
            <label className="block text-[12px] font-semibold text-primary-muted">
              Status
              <select className={`${selectCls} mt-1 w-full`} value={dsarForm.status} onChange={(e) => setDsarForm((p) => ({ ...p, status: e.target.value }))}>
                <option value="submitted">Submitted</option>
                <option value="verified">Verified</option>
                <option value="in_progress">In progress</option>
                <option value="escalated">Escalated</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Priority
              <select className={`${selectCls} mt-1 w-full`} value={dsarForm.priority} onChange={(e) => setDsarForm((p) => ({ ...p, priority: e.target.value }))}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Assigned staff UID
              <input className={`${inputCls} mt-1`} value={dsarForm.assignedTo} onChange={(e) => setDsarForm((p) => ({ ...p, assignedTo: e.target.value }))} placeholder="Staff UID" />
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Admin notes
              <textarea className={`${textareaCls} mt-1`} rows={3} value={dsarForm.adminNotes} onChange={(e) => setDsarForm((p) => ({ ...p, adminNotes: e.target.value }))} />
            </label>
            {dsarForm.status === "rejected" && (
              <label className="block text-[12px] font-semibold text-primary-muted">
                Rejection reason
                <input className={`${inputCls} mt-1`} value={dsarForm.rejectionReason} onChange={(e) => setDsarForm((p) => ({ ...p, rejectionReason: e.target.value }))} required />
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="secondary" onClick={() => setActiveDsar(null)}>Cancel</Btn>
              <Btn type="submit" variant="primary" disabled={busyId === str(activeDsar.id)}>Save changes</Btn>
            </div>
          </form>
        )}
      </Modal>

      {/* New Retention Policy Modal */}
      <Modal open={policyModalOpen} onClose={() => setPolicyModalOpen(false)} title="Create retention policy">
        <form onSubmit={(e) => void handleCreatePolicy(e)} className="space-y-3">
          <label className="block text-[12px] font-semibold text-primary-muted">
            Policy name
            <input className={`${inputCls} mt-1`} required value={newPolicy.name} onChange={(e) => setNewPolicy((p) => ({ ...p, name: e.target.value }))} placeholder="e.g. Ephemeral telemetry purge" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-primary-muted">
              Category
              <select className={`${selectCls} mt-1 w-full`} value={newPolicy.category} onChange={(e) => setNewPolicy((p) => ({ ...p, category: e.target.value }))}>
                {RETENTION_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Retention (days)
              <input type="number" min={1} className={`${inputCls} mt-1`} required value={newPolicy.retentionDays} onChange={(e) => setNewPolicy((p) => ({ ...p, retentionDays: e.target.value }))} />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-primary-muted">
              Type
              <select className={`${selectCls} mt-1 w-full`} value={newPolicy.retentionType} onChange={(e) => setNewPolicy((p) => ({ ...p, retentionType: e.target.value }))}>
                <option value="fixed">Fixed</option>
                <option value="event_based">Event-based</option>
                <option value="consent_based">Consent-based</option>
                <option value="legal_hold_aware">Legal-hold aware</option>
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Regions
              <input className={`${inputCls} mt-1`} value={newPolicy.appliesToRegions} onChange={(e) => setNewPolicy((p) => ({ ...p, appliesToRegions: e.target.value }))} />
            </label>
          </div>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Legal basis
            <input className={`${inputCls} mt-1`} value={newPolicy.legalBasis} onChange={(e) => setNewPolicy((p) => ({ ...p, legalBasis: e.target.value }))} />
          </label>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Description
            <textarea className={`${textareaCls} mt-1`} rows={2} value={newPolicy.description} onChange={(e) => setNewPolicy((p) => ({ ...p, description: e.target.value }))} />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setPolicyModalOpen(false)}>Cancel</Btn>
            <Btn type="submit" variant="primary" disabled={busyId === "new-policy"}>Create policy</Btn>
          </div>
        </form>
      </Modal>

      {/* Assign Table Modal */}
      <Modal open={Boolean(assignPolicyId)} onClose={() => setAssignPolicyId(null)} title="Link table to retention policy">
        <div className="mb-4 space-y-2">
          {assignments.map((row) => (
            <div key={str(row.id)} className="flex items-center justify-between gap-2 rounded-lg border border-border p-2">
              <span className="text-[12px]">{str(row.table_name)} · {str(row.column_name) || "created_at"} · {str(row.condition_json) || "All rows"}</span>
              <ConfirmButton size="xs" variant="ghost" confirmTitle="Remove this assignment?" onConfirm={() => void removeAssignment(str(row.id))}>Remove</ConfirmButton>
            </div>
          ))}
        </div>
        <form onSubmit={(e) => void handleAssignTable(e)} className="space-y-3">
          <label className="block text-[12px] font-semibold text-primary-muted">
            Table name
            <input className={`${inputCls} mt-1`} required value={tableAssign.tableName} onChange={(e) => setTableAssign((p) => ({ ...p, tableName: e.target.value }))} placeholder="e.g. traffic_log" />
          </label>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Equality filters as JSON, optional
            <input className={`${inputCls} mt-1`} value={tableAssign.condition} onChange={(e) => setTableAssign((p) => ({ ...p, condition: e.target.value }))} placeholder={'{"path":"/example"}'} />
          </label>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Timestamp column
            <input className={`${inputCls} mt-1`} value={tableAssign.columnName} onChange={(e) => setTableAssign((p) => ({ ...p, columnName: e.target.value }))} placeholder="created_at" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setAssignPolicyId(null)}>Cancel</Btn>
            <Btn type="submit" variant="primary" disabled={busyId === "assign-table"}>Save assignment</Btn>
          </div>
        </form>
      </Modal>

      {/* Place Legal Hold Modal */}
      <Modal open={holdModalOpen} onClose={() => setHoldModalOpen(false)} title="Place legal hold">
        <form onSubmit={(e) => void handleCreateHold(e)} className="space-y-3">
          <label className="block text-[12px] font-semibold text-primary-muted">
            Hold title
            <input className={`${inputCls} mt-1`} required value={newHold.name} onChange={(e) => setNewHold((p) => ({ ...p, name: e.target.value }))} placeholder="Case / Regulatory reference" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-primary-muted">
              Hold type
              <select className={`${selectCls} mt-1 w-full`} value={newHold.holdType} onChange={(e) => setNewHold((p) => ({ ...p, holdType: e.target.value }))}>
                <option value="litigation">Litigation</option>
                <option value="regulatory">Regulatory</option>
                <option value="investigation">Investigation</option>
                <option value="audit">Audit</option>
                <option value="custom">Custom</option>
              </select>
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Target UID (optional)
              <input className={`${inputCls} mt-1`} value={newHold.scopeUid} onChange={(e) => setNewHold((p) => ({ ...p, scopeUid: e.target.value }))} placeholder="Leave blank for global" />
            </label>
          </div>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Authority reference
            <input className={`${inputCls} mt-1`} value={newHold.authorityReference} onChange={(e) => setNewHold((p) => ({ ...p, authorityReference: e.target.value }))} />
          </label>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Description
            <textarea className={`${textareaCls} mt-1`} rows={2} value={newHold.description} onChange={(e) => setNewHold((p) => ({ ...p, description: e.target.value }))} />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setHoldModalOpen(false)}>Cancel</Btn>
            <Btn type="submit" variant="primary" disabled={busyId === "new-hold"}>Place hold</Btn>
          </div>
        </form>
      </Modal>

      {/* Lift Hold Modal */}
      <Modal open={Boolean(liftingHold)} onClose={() => setLiftingHold(null)} title="Lift legal hold">
        <form onSubmit={(e) => void handleLiftHold(e)} className="space-y-3">
          <p className="text-[13px] text-primary-muted">Lifting hold <strong>{str(liftingHold?.name)}</strong> restores standard retention eligibility.</p>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Lift reason
            <textarea className={`${textareaCls} mt-1`} rows={2} required value={liftReason} onChange={(e) => setLiftReason(e.target.value)} placeholder="Matter closed / preservation no longer required" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setLiftingHold(null)}>Cancel</Btn>
            <Btn type="submit" variant="danger" disabled={busyId === str(liftingHold?.id)}>Confirm lift</Btn>
          </div>
        </form>
      </Modal>

      {/* New ROPA Modal */}
      <Modal open={ropaModalOpen} onClose={() => setRopaModalOpen(false)} title="Register processing activity (Art. 30)">
        <form onSubmit={(e) => void handleCreateRopa(e)} className="space-y-3">
          <label className="block text-[12px] font-semibold text-primary-muted">
            Activity name
            <input className={`${inputCls} mt-1`} required value={newRopa.activityName} onChange={(e) => setNewRopa((p) => ({ ...p, activityName: e.target.value }))} />
          </label>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Purpose
            <textarea className={`${textareaCls} mt-1`} rows={2} required value={newRopa.purpose} onChange={(e) => setNewRopa((p) => ({ ...p, purpose: e.target.value }))} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[12px] font-semibold text-primary-muted">
              Legal basis
              <input className={`${inputCls} mt-1`} required value={newRopa.legalBasis} onChange={(e) => setNewRopa((p) => ({ ...p, legalBasis: e.target.value }))} />
            </label>
            <label className="block text-[12px] font-semibold text-primary-muted">
              Controller
              <input className={`${inputCls} mt-1`} required value={newRopa.controller} onChange={(e) => setNewRopa((p) => ({ ...p, controller: e.target.value }))} />
            </label>
          </div>
          <label className="block text-[12px] font-semibold text-primary-muted">
            Data categories (comma-separated)
            <input className={`${inputCls} mt-1`} value={newRopa.dataCategories} onChange={(e) => setNewRopa((p) => ({ ...p, dataCategories: e.target.value }))} />
          </label>
          <label className="flex items-center gap-2 text-[12px] font-semibold text-primary">
            <input type="checkbox" checked={newRopa.dpiaRequired} onChange={(e) => setNewRopa((p) => ({ ...p, dpiaRequired: e.target.checked }))} />
            DPIA required
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Btn variant="secondary" onClick={() => setRopaModalOpen(false)}>Cancel</Btn>
            <Btn type="submit" variant="primary" disabled={busyId === "new-ropa"}>Save activity</Btn>
          </div>
        </form>
      </Modal>
    </div>
  );
}
