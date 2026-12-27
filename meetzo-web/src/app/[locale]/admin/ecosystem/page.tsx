"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  Coins,
  Flag,
  Play,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
  Sparkles,
  Users,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { SupportQueue } from "@/components/admin/SupportQueue";
import {
  Btn,
  Chip,
  ConfirmButton,
  EmptyState,
  Notice,
  PageHeader,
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
  decideAdminEcosystemCase,
  getAdminEcosystemFlags,
  getAdminEcosystemOverview,
  getAdminEcosystemTrust,
  getAdminExperiments,
  getAdminReliability,
  retryAllAdminDurableJobs,
  retryAdminDurableJob,
  runAdminEcosystemWorker,
} from "@/lib/adminApi";
import { FeatureFlagManager } from "./components/FeatureFlagManager";
import { ExperimentsManager } from "./components/ExperimentsManager";
import { CreatorDashboard } from "./components/CreatorDashboard";
import { VirtualEconomyDashboard } from "./components/VirtualEconomyDashboard";

type EcoTab = "overview" | "trust" | "features" | "experiments" | "creators" | "economy" | "reliability";

const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

const WORKER_OPTIONS = [
  { key: "all", label: "Run full sweep" },
  { key: "messages", label: "Scheduled messages" },
  { key: "checkins", label: "Date check-ins" },
  { key: "push_notify", label: "Push retries" },
  { key: "media_delete", label: "Private media cleanup" },
  { key: "notifications", label: "Broadcasts & digests" },
  { key: "meetups", label: "Meetup reminders" },
  { key: "webhooks", label: "Webhook deliveries" },
  { key: "spotlight", label: "Spotlight & albums" },
  { key: "time_capsules", label: "Time capsules" },
  { key: "dating_pauses", label: "Dating pauses" },
  { key: "dsar_slas", label: "DSAR SLA sweep" },
  { key: "legal_holds", label: "Legal hold expiry" },
  { key: "retention_policies", label: "Retention policies" },
] as const;

export default function AdminEcosystemPage() {
  const { can, toast, role } = useAdmin();
  const canManageEco = can("ecosystem.manage");
  const canModerate = can("reports.manage");
  const canManageSupport = role === "owner" || role === "admin";
  const queryClient = useQueryClient();

  const [tab, setTab] = useState<EcoTab>("overview");

  const { data: overview, isLoading: overviewLoading, refetch: refetchOverview } = useQuery({
    queryKey: ["admin-ecosystem-overview"],
    queryFn: getAdminEcosystemOverview,
    staleTime: 30_000,
  });

  const { data: featureFlags = [], isLoading: flagsLoading, refetch: refetchFlags } = useQuery({
    queryKey: ["admin-feature-flags"],
    queryFn: async () => {
      const res = await getAdminEcosystemFlags();
      return res.flags.map((f) => ({
        id: f.key,
        name: f.description || f.key,
        key: f.key,
        enabled: Boolean(f.enabled),
        percentage: Number(f.rollout_percent ?? 100),
        revision: Number(f.revision ?? 0),
        rules: f.rules_json || "{}",
      }));
    },
    staleTime: 30_000,
  });

  const { data: experiments = [], isLoading: experimentsLoading, refetch: refetchExperiments } = useQuery({
    queryKey: ["admin-experiments"],
    queryFn: async () => {
      const res = await getAdminExperiments();
      return Array.isArray(res.experiments) ? res.experiments : [];
    },
    staleTime: 30_000,
  });

  const { data: trust, isLoading: trustLoading, refetch: refetchTrust } = useQuery({
    queryKey: ["admin-ecosystem-trust"],
    queryFn: getAdminEcosystemTrust,
    staleTime: 30_000,
  });

  const { data: reliability, isLoading: reliabilityLoading, refetch: refetchReliability } = useQuery({
    queryKey: ["admin-ecosystem-reliability"],
    queryFn: getAdminReliability,
    staleTime: 30_000,
  });

  useAdminRefreshSignal(() => {
    void refetchOverview();
    void refetchFlags();
    void refetchExperiments();
    void refetchTrust();
    void refetchReliability();
  });

  const caseMutation = useMutation({
    mutationFn: decideAdminEcosystemCase,
    onSuccess: async () => {
      toast("Case decision recorded in moderation audit", "ok");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-trust"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-support-queue"] }),
        queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-overview"] }),
      ]);
    },
    onError: (cause: Error) => toast(cause.message || "Could not decide case", "danger"),
  });

  const retryJobMutation = useMutation({
    mutationFn: retryAdminDurableJob,
    onSuccess: async () => {
      toast("Job re-queued for execution", "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-reliability"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-overview"] });
    },
    onError: (cause: Error) => toast(cause.message || "Retry failed", "danger"),
  });

  const retryAllMutation = useMutation({
    mutationFn: retryAllAdminDurableJobs,
    onSuccess: async (res) => {
      toast(`Re-queued ${res.requeued} failed/dead job(s)`, "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-reliability"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-overview"] });
    },
    onError: (cause: Error) => toast(cause.message || "Bulk retry failed", "danger"),
  });

  const runWorkerMutation = useMutation({
    mutationFn: runAdminEcosystemWorker,
    onSuccess: async (res) => {
      toast(`Worker "${res.worker}" finished (${res.status}) · ${res.processed} processed`, res.status === "failed" ? "danger" : "ok");
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-reliability"] });
      await queryClient.invalidateQueries({ queryKey: ["admin-ecosystem-overview"] });
    },
    onError: (cause: Error) => toast(cause.message || "Worker run failed", "danger"),
  });

  if (overviewLoading && !overview) return <SkeletonPage />;

  const trustOpenCount = trust
    ? (trust.signals?.length || 0) + (trust.reports?.length || 0) + (trust.appeals?.length || 0) + (trust.tickets?.length || 0) + (trust.verifications?.length || 0)
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ecosystem command center"
        description="Unified control plane for creators, virtual economy, staged rollouts, trust triage, and durable background workers."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/safety" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-surface-muted">
              <ShieldAlert size={14} /> Safety Center
            </Link>
            <Link href="/admin/governance" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-surface-muted">
              Governance
            </Link>
            <Link href="/admin/content" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[13px] font-semibold text-primary hover:bg-surface-muted">
              <Sparkles size={14} /> Content &amp; Venues
            </Link>
          </div>
        }
      />

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "overview", label: "Overview" },
          { id: "trust", label: "Trust & Triage", count: trustOpenCount },
          { id: "features", label: "Feature Flags", count: featureFlags.length },
          { id: "experiments", label: "Experiments", count: experiments.length },
          { id: "creators", label: "Creators" },
          { id: "economy", label: "Virtual Economy" },
          { id: "reliability", label: "Workers & DLQ", count: overview?.platform.deadJobs ?? 0 },
        ]}
      />

      {tab === "overview" && overview && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Creators" value={fmtNum(overview.creators.total)} icon={Users} tone="violet" hint={`${overview.creators.verified} verified`} onClick={() => setTab("creators")} />
            <StatTile label="Virtual economy" value={fmtNum(overview.economy.transactions24h)} icon={Coins} tone="gold" hint={`${overview.economy.activeCurrencies} currencies · ${overview.economy.activeItems} items`} onClick={() => setTab("economy")} />
            <StatTile label="Safety & moderation" value={fmtNum(overview.safety.openIncidents + overview.safety.openModSignals)} icon={ShieldAlert} tone={overview.safety.criticalIncidents > 0 ? "danger" : "warn"} hint={`${overview.safety.activeThreats} active threats · ${overview.safety.flaggedPrompts} prompt flags`} onClick={() => setTab("trust")} />
            <StatTile label="Background queue" value={fmtNum(overview.platform.queuedJobs)} icon={Server} tone={overview.platform.deadJobs > 0 ? "danger" : "ok"} hint={`${overview.platform.deadJobs} dead/failed jobs`} onClick={() => setTab("reliability")} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Connected sub-ecosystems" icon={Activity} bodyClassName="grid gap-2.5 p-4 sm:grid-cols-2">
              {[
                { title: "Data Governance & GDPR", detail: `${overview.governance.openDsars} open DSARs · ${overview.governance.activeLegalHolds} legal holds`, href: "/admin/governance", tone: (overview.governance.overdueDsars > 0 ? "danger" : "ok") as "danger" | "ok" },
                { title: "Safety & Threat Intel", detail: `${overview.safety.openIncidents} incidents · ${overview.safety.activeThreats} threats`, href: "/admin/safety", tone: (overview.safety.criticalIncidents > 0 ? "danger" : "info") as "danger" | "info" },
                { title: "Content & Relationships", detail: `${overview.community.activeCoupleSpaces} couple spaces · ${overview.community.pendingVenues} pending venues`, href: "/admin/content", tone: "violet" as const },
                { title: "SRE & Observability", detail: `${overview.platform.activeFlags} live flags · ${overview.platform.runningExperiments} experiments`, href: "/admin/observability", tone: "info" as const },
              ].map((card) => (
                <Link key={card.href} href={card.href} className="rounded-xl border border-border bg-surface-muted/40 p-3.5 hover:border-accent/50 hover:bg-surface-muted">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-primary">{card.title}</span>
                    <Chip tone={card.tone}>Open</Chip>
                  </div>
                  <p className="mt-1.5 text-[12px] text-primary-muted">{card.detail}</p>
                </Link>
              ))}
            </Panel>

            <Panel title="Recent worker executions" icon={CheckCircle2} bodyClassName="p-4">
              {overview.recentRuns.length === 0 ? (
                <EmptyState icon={<Server size={18} />} label="No worker runs recorded yet" />
              ) : (
                <div className="space-y-2">
                  {overview.recentRuns.slice(0, 6).map((run, idx) => (
                    <div key={str(run.id) || idx} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-[12px]">
                      <div>
                        <span className="font-semibold text-primary">{str(run.worker)}</span>
                        <span className="ms-2 text-primary-muted">{relTime(str(run.started_at))}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-primary-muted">{num(run.processed)} processed</span>
                        <StatusChip status={str(run.status)} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === "trust" && (
        <div className="space-y-4">
          {trustLoading ? (
            <Notice tone="info" title="Loading trust queues…" />
          ) : !trust ? (
            <Notice tone="danger" title="Trust queues unavailable" action={<Btn size="xs" onClick={() => void refetchTrust()}>Retry</Btn>} />
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title={`Moderation signals (${trust.signals.length})`} icon={ShieldAlert} bodyClassName="space-y-2 p-4">
                {trust.signals.length === 0 ? (
                  <EmptyState icon={<CheckCircle2 size={18} />} label="No open signals" />
                ) : (
                  trust.signals.slice(0, 12).map((signal) => {
                    const id = str(signal.id);
                    return (
                      <div key={id} className="rounded-xl border border-border bg-surface-muted/40 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold text-primary">
                            {str(signal.signal_code)} · {str(signal.full_name) || str(signal.uid).slice(0, 10)}
                          </span>
                          <Chip tone={num(signal.severity) >= 4 ? "danger" : "warn"}>Severity {num(signal.severity)}/5</Chip>
                        </div>
                        <p className="mt-1 text-[12px] text-primary-muted">
                          Source: {str(signal.source)} · {num(signal.repeat_signals)} open signals · {relTime(str(signal.created_at))}
                        </p>
                        {canModerate && (
                          <div className="mt-2 flex gap-2">
                            <Btn size="xs" variant="secondary" disabled={caseMutation.isPending} onClick={() => caseMutation.mutate({ action: "signal", id, status: "dismissed", severity: num(signal.severity) } as never)}>
                              Dismiss
                            </Btn>
                            <Btn size="xs" variant="primary" disabled={caseMutation.isPending} onClick={() => caseMutation.mutate({ action: "signal", id, status: "actioned", severity: num(signal.severity) } as never)}>
                              Mark actioned
                            </Btn>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </Panel>

              <Panel title={`Pending verifications & tickets (${trust.verifications.length + trust.tickets.length})`} icon={Users} bodyClassName="space-y-2 p-4">
                {trust.verifications.length === 0 && trust.tickets.length === 0 ? (
                  <EmptyState icon={<CheckCircle2 size={18} />} label="Queue clear" />
                ) : (
                  <>
                    {trust.verifications.slice(0, 8).map((req) => {
                      const id = str(req.id);
                      return (
                        <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/40 p-3">
                          <div>
                            <p className="text-[13px] font-semibold">{str(req.full_name) || str(req.uid)}</p>
                            <p className="text-[11px] text-primary-muted">{str(req.kind)} · {relTime(str(req.created_at))}</p>
                          </div>
                          {canModerate && (
                            <div className="flex gap-1.5">
                              <Btn size="xs" variant="primary" disabled={caseMutation.isPending} onClick={() => caseMutation.mutate({ action: "verification", id, status: "verified" })}>
                                Approve
                              </Btn>
                              <Btn size="xs" variant="danger" disabled={caseMutation.isPending} onClick={() => caseMutation.mutate({ action: "verification", id, status: "rejected" })}>
                                Reject
                              </Btn>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {canManageSupport && <SupportQueue busy={caseMutation.isPending}
                      onSubmit={async (id, message, status) => { await caseMutation.mutateAsync({ action: "ticket", id, message, status } as never); }} />}
                    {!canManageSupport && trust.tickets.map((ticket) => (
                      <div key={str(ticket.id)} className="rounded-xl border border-border bg-surface-muted/40 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-semibold">{str(ticket.subject)}</span>
                          <StatusChip status={str(ticket.priority)} />
                        </div>
                        <p className="mt-1 text-[11px] text-primary-muted">
                          {str(ticket.category)} · {str(ticket.status)} · {relTime(str(ticket.updated_at))}
                        </p>
                      </div>
                    ))}
                  </>
                )}
              </Panel>
            </div>
          )}
        </div>
      )}

      {tab === "features" && (
        flagsLoading ? <SkeletonPage /> : <FeatureFlagManager initialFlags={featureFlags} />
      )}

      {tab === "experiments" && (
        experimentsLoading ? <SkeletonPage /> : <ExperimentsManager initialExperiments={experiments} />
      )}

      {tab === "creators" && <CreatorDashboard />}

      {tab === "economy" && <VirtualEconomyDashboard />}

      {tab === "reliability" && (
        <div className="space-y-4">
          {reliabilityLoading ? (
            <Notice tone="info" title="Loading worker & queue state…" />
          ) : !reliability ? (
            <Notice tone="danger" title="Reliability metrics unavailable" action={<Btn size="xs" onClick={() => void refetchReliability()}>Retry</Btn>} />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(reliability.queue || []).map((q) => (
                  <StatTile
                    key={q.status}
                    label={`${q.status} jobs`}
                    value={fmtNum(q.count)}
                    icon={Server}
                    tone={q.status === "dead" || q.status === "failed" ? "danger" : q.status === "done" ? "ok" : "info"}
                  />
                ))}
              </div>

              {canManageEco && (
                <Panel title="On-demand worker sweeps" hint="Trigger a compliance or maintenance worker cycle immediately" icon={Play} bodyClassName="flex flex-wrap gap-2 p-4">
                  {WORKER_OPTIONS.map((opt) => (
                    <Btn
                      key={opt.key}
                      size="xs"
                      variant={opt.key === "all" ? "primary" : "secondary"}
                      icon={<Play size={12} />}
                      disabled={runWorkerMutation.isPending}
                      onClick={() => runWorkerMutation.mutate(opt.key)}
                    >
                      {opt.label}
                    </Btn>
                  ))}
                </Panel>
              )}

              <Panel
                title={`Dead-letter & failed jobs (${reliability.failed.length})`}
                icon={RotateCcw}
                action={
                  <div className="flex gap-2">
                    <Btn size="xs" variant="secondary" icon={<RefreshCw size={12} />} onClick={() => void refetchReliability()}>
                      Refresh
                    </Btn>
                    {canManageEco && reliability.failed.length > 0 && (
                      <ConfirmButton
                        variant="primary"
                        icon={<RotateCcw size={12} />}
                        disabled={retryAllMutation.isPending}
                        onConfirm={() => retryAllMutation.mutate()}
                        confirmTitle="Re-queue recoverable jobs?"
                        confirmDescription="Retries up to 500 jobs with temporary failures. Terminal failures remain unchanged."
                        confirmLabel="Re-queue recoverable"
                      >
                        Retry recoverable
                      </ConfirmButton>
                    )}
                  </div>
                }
                bodyClassName="space-y-2 p-4"
              >
                {reliability.failed.length === 0 ? (
                  <EmptyState icon={<CheckCircle2 size={18} />} label="No failed or dead-letter jobs" />
                ) : (
                  reliability.failed.map((job) => {
                    const id = str(job.id);
                    return (
                      <div key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface-muted/40 p-3">
                        <div>
                          <p className="text-[13px] font-semibold text-primary">{str(job.kind)} · {str(job.last_error) || "error"}</p>
                          <p className="text-[11px] text-primary-muted">
                            {num(job.attempts)}/{num(job.max_attempts)} attempts · updated {fmtDateTime(str(job.updated_at))}
                          </p>
                        </div>
                        {canManageEco && Number(job.retryable) === 1 && (
                          <Btn size="xs" variant="secondary" icon={<RotateCcw size={12} />} disabled={retryJobMutation.isPending} onClick={() => retryJobMutation.mutate(id)}>
                            Retry job
                          </Btn>
                        )}
                      </div>
                    );
                  })
                )}
              </Panel>

              <Panel title="Provider configuration & recent migrations" icon={Flag} bodyClassName="space-y-3 p-4">
                <div className="flex flex-wrap gap-2">
                  {Object.entries(reliability.providerConfiguration || {}).map(([key, ready]) => (
                    <Chip key={key} tone={ready ? "ok" : "neutral"}>
                      {key}: {ready ? "configured" : "not configured"}
                    </Chip>
                  ))}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(reliability.migrations || []).slice(0, 6).map((m) => (
                    <div key={str(m.name)} className="rounded-lg border border-border bg-surface-muted/40 px-3 py-2 text-[12px]">
                      <span className="font-mono font-medium">{str(m.name)}</span>
                      <span className="ms-2 text-primary-muted">{fmtDateTime(str(m.applied_at))}</span>
                    </div>
                  ))}
                </div>
              </Panel>
            </>
          )}
        </div>
      )}
    </div>
  );
}
