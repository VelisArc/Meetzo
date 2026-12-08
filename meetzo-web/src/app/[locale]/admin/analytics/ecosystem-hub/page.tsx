"use client";

// Experiments & flags — the analytics half of staged releases.
//
// The ops console (/admin/ecosystem) answers "which flags are live and is the
// worker healthy". This page answers the experiment question it cannot: what
// did a variant actually do. It drives the analytics experiment endpoints —
// results, compute, start/stop — and the analytics feature-flag registry with
// per-flag evaluation, none of which had any UI.

import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Beaker,
  Flag,
  Play,
  Square,
  Calculator,
  UserCheck,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  Field,
  Modal,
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
  computeAdminAnalyticsExperiment,
  createAdminAnalyticsExperiment,
  evaluateAdminAnalyticsFeatureFlag,
  getAdminAnalyticsExperiments,
  getAdminAnalyticsExperimentResults,
  getAdminAnalyticsFeatureFlags,
  startAdminAnalyticsExperiment,
  stopAdminAnalyticsExperiment,
} from "@/lib/adminApi";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

export default function EcosystemHubPage() {
  const { toast } = useAdmin();
  const [tab, setTab] = useState<"experiments" | "flags">("experiments");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [experiments, setExperiments] = useState<Row[]>([]);
  const [flags, setFlags] = useState<Row[]>([]);
  const [resultsFor, setResultsFor] = useState<Row | null>(null);
  const [results, setResults] = useState<Row[]>([]);
  const [loadingResults, setLoadingResults] = useState(false);
  const [creating, setCreating] = useState(false);
  const [evaluatingFlag, setEvaluatingFlag] = useState<Row | null>(null);
  const [evaluation, setEvaluation] = useState<Row | null>(null);
  const [draft, setDraft] = useState({ name: "", featureKey: "", primaryMetric: "meaningful_conversation", variants: "control:50,treatment:50" });
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [experimentPayload, flagPayload] = await Promise.all([
        getAdminAnalyticsExperiments(),
        getAdminAnalyticsFeatureFlags(),
      ]);
      setExperiments(experimentPayload.experiments || []);
      setFlags(flagPayload.flags || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load experiments and flags");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const running = experiments.filter((row) => str(row.status) === "running");

  async function createExperiment() {
    if (!draft.name.trim() || !draft.featureKey.trim()) return;
    setBusyId("create");
    try {
      await createAdminAnalyticsExperiment({
        name: draft.name.trim(),
        featureKey: draft.featureKey.trim(),
        primaryMetric: draft.primaryMetric.trim() || "meaningful_conversation",
        variants: draft.variants.trim(),
      });
      toast("Experiment created as draft", "ok");
      setCreating(false);
      setDraft({ name: "", featureKey: "", primaryMetric: "meaningful_conversation", variants: "control:50,treatment:50" });
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not create experiment", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function transition(id: string, action: "start" | "stop" | "compute") {
    setBusyId(id);
    try {
      if (action === "start") await startAdminAnalyticsExperiment(id);
      if (action === "stop") await stopAdminAnalyticsExperiment(id);
      if (action === "compute") await computeAdminAnalyticsExperiment(id);
      toast(`Experiment ${action === "compute" ? "results recomputed" : `${action}ned`}`, "ok");
      await load();
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Action failed", "danger");
    } finally {
      setBusyId(null);
    }
  }

  async function openResults(experiment: Row) {
    setResultsFor(experiment);
    setLoadingResults(true);
    setResults([]);
    try {
      const payload = await getAdminAnalyticsExperimentResults(str(experiment.id));
      const rows = Array.isArray(payload.results) ? payload.results : [];
      setResults(rows as Row[]);
      if (rows.length === 0) {
        toast("No computed results yet — run Compute first", "info");
      }
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Could not load results", "danger");
    } finally {
      setLoadingResults(false);
    }
  }

  async function evaluateFlag(flag: Row) {
    setEvaluatingFlag(flag);
    setEvaluation(null);
    try {
      setEvaluation(await evaluateAdminAnalyticsFeatureFlag(str(flag.key)));
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Evaluation failed", "danger");
      setEvaluatingFlag(null);
    }
  }

  if (loading) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Experiment data unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Experiments" value={fmtNum(experiments.length)} icon={Beaker} tone="info"
          hint={`${running.length} running`} />
        <StatTile label="Drafts" value={fmtNum(experiments.filter((row) => str(row.status) === "draft").length)} icon={Flag} hint="not yet exposing members" />
        <StatTile label="Analytics flags" value={fmtNum(flags.length)} icon={BarChart3}
          hint={`${flags.filter((row) => num(row.enabled) === 1 || row.enabled === true).length} enabled`} />
        <StatTile label="Stopped" value={fmtNum(experiments.filter((row) => str(row.status) === "stopped").length)} icon={Square} tone="neutral"
          hint="kept for the record" />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "experiments", label: "Experiments", count: experiments.length },
          { id: "flags", label: "Feature flags", count: flags.length },
        ]}
      />

      {tab === "experiments" && (
        <>
          <Panel
            title="Experiments"
            icon={Beaker}
            hint="Results are computed from recorded events — compute before reading"
            action={<Btn size="sm" variant="primary" icon={<Beaker size={13} />} onClick={() => setCreating(true)}>New experiment</Btn>}
          >
            {experiments.length === 0 ? (
              <EmptyState icon={<Beaker size={18} />} label="No experiments" hint="Create a draft, start it, then compute results after enough traffic." />
            ) : (
              <DataTable
                rows={experiments}
                rowKey={(row) => str(row.id)}
                columns={[
                  { key: "name", label: "Experiment", render: (row) => (
                    <div>
                      <p className="font-medium text-slate-900">{str(row.name)}</p>
                      <p className="font-mono text-[10px] text-slate-400">{str(row.feature_key)} · {str(row.primary_metric)}</p>
                    </div>
                  ) },
                  { key: "status", label: "Status", render: (row) => <StatusChip status={str(row.status)} /> },
                  { key: "assigned", label: "Assigned", align: "right", render: (row) => fmtNum(num(row.assigned_count ?? row.assigned)) },
                  { key: "events", label: "Primary events", align: "right", render: (row) => fmtNum(num(row.primary_events)) },
                  { key: "window", label: "Window", render: (row) => `${fmtDateTime(str(row.starts_at) || null)} → ${fmtDateTime(str(row.ends_at) || null)}` },
                  { key: "actions", label: "", align: "right", render: (row) => {
                    const status = str(row.status);
                    return (
                      <div className="flex justify-end gap-1.5">
                        <Btn size="xs" variant="secondary" disabled={busyId === str(row.id)} onClick={() => void openResults(row)}>Results</Btn>
                        {status === "draft" && <Btn size="xs" variant="primary" icon={<Play size={11} />} disabled={busyId === str(row.id)} onClick={() => void transition(str(row.id), "start")}>Start</Btn>}
                        {status === "running" && <Btn size="xs" variant="ghost" icon={<Square size={11} />} disabled={busyId === str(row.id)} onClick={() => void transition(str(row.id), "stop")}>Stop</Btn>}
                        {status !== "draft" && <Btn size="xs" variant="ghost" icon={<Calculator size={11} />} disabled={busyId === str(row.id)} onClick={() => void transition(str(row.id), "compute")}>Compute</Btn>}
                      </div>
                    );
                  } },
                ]}
              />
            )}
          </Panel>

          {resultsFor && (
            <Panel title={`Results — ${str(resultsFor.name)}`} icon={BarChart3} hint={loadingResults ? "computing…" : "per-variant outcome for the primary metric"}>
              {results.length === 0 ? (
                <EmptyState icon={<BarChart3 size={18} />} label="No computed results" hint="Run Compute, then reopen this panel." />
              ) : (
                <DataTable
                  rows={results}
                  rowKey={(row) => str(row.variant) || str(row.id) || String(Math.random())}
                  columns={[
                    { key: "variant", label: "Variant", render: (row) => <span className="font-medium">{str(row.variant)}</span> },
                    { key: "assigned", label: "Assigned", align: "right", render: (row) => fmtNum(num(row.assigned_count)) },
                    { key: "converted", label: "Converted", align: "right", render: (row) => fmtNum(num(row.converted_count)) },
                    { key: "rate", label: "Rate", align: "right", render: (row) => `${(num(row.conversion_rate) * 100).toFixed(2)}%` },
                    { key: "lift", label: "Lift", align: "right", render: (row) => `${(num(row.lift) * 100).toFixed(1)}%` },
                    { key: "confidence", label: "Confidence", align: "right", render: (row) => `${(num(row.confidence) * 100).toFixed(1)}%` },
                    { key: "significant", label: "Significant", render: (row) => (num(row.is_significant) === 1 || row.is_significant === true ? <Chip label="yes" variant="ok" /> : <Chip label="not yet" variant="neutral" />) },
                  ]}
                />
              )}
            </Panel>
          )}
        </>
      )}

      {tab === "flags" && (
        <Panel title="Analytics feature flags" icon={Flag} hint="Evaluate a flag to see the decision for a member or context">
          {flags.length === 0 ? (
            <EmptyState icon={<Flag size={18} />} label="No analytics flags" hint="Flags created in the analytics registry appear here." />
          ) : (
            <DataTable
              rows={flags}
              rowKey={(row) => str(row.key) || str(row.id)}
              columns={[
                { key: "key", label: "Flag", render: (row) => <span className="font-mono text-[11px]">{str(row.key)}</span> },
                { key: "description", label: "Description", width: "30%", render: (row) => <span className="text-slate-600">{str(row.description) || "—"}</span> },
                { key: "rollout", label: "Rollout", align: "right", render: (row) => `${num(row.rollout_percent ?? row.rolloutPercent)}%` },
                { key: "enabled", label: "Enabled", render: (row) => (num(row.enabled) === 1 || row.enabled === true ? <Chip label="on" variant="ok" /> : <Chip label="off" variant="neutral" />) },
                { key: "updated", label: "Updated", render: (row) => relTime(str(row.updated_at) || null) },
                { key: "actions", label: "", align: "right", render: (row) => (
                  <Btn size="xs" variant="secondary" icon={<UserCheck size={12} />} onClick={() => void evaluateFlag(row)}>Evaluate</Btn>
                ) },
              ]}
            />
          )}
        </Panel>
      )}

      {creating && (
        <Modal open title="New experiment" onClose={() => setCreating(false)}>
          <div className="space-y-3">
            <Field label="Name" value={<input className="w-full" value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Deeper onboarding v2" />} />
            <Field label="Feature key" value={<input className="w-full font-mono" value={draft.featureKey} onChange={(event) => setDraft((current) => ({ ...current, featureKey: event.target.value }))} placeholder="onboarding_v2" />} />
            <Field label="Primary metric" value={<input className="w-full font-mono" value={draft.primaryMetric} onChange={(event) => setDraft((current) => ({ ...current, primaryMetric: event.target.value }))} />} />
            <Field label="Variants" value={<input className="w-full font-mono" value={draft.variants} onChange={(event) => setDraft((current) => ({ ...current, variants: event.target.value }))} />} />
            <p className="text-[12px] text-slate-500">Variants are name:weight pairs. Save as a draft, start when ready, compute after traffic accumulates.</p>
            <div className="flex justify-end gap-2 pt-2">
              <Btn variant="ghost" onClick={() => setCreating(false)}>Cancel</Btn>
              <Btn variant="primary" disabled={busyId === "create" || !draft.name.trim() || !draft.featureKey.trim()} onClick={() => void createExperiment()}>
                {busyId === "create" ? "Saving…" : "Save draft"}
              </Btn>
            </div>
          </div>
        </Modal>
      )}

      {evaluatingFlag && (
        <Modal open title={`Evaluate — ${str(evaluatingFlag.key)}`} onClose={() => { setEvaluatingFlag(null); setEvaluation(null); }}>
          {evaluation ? (
            <div className="space-y-2">
              <Field label="Decision" value={<Chip label={String(evaluation.enabled ?? evaluation.decision ?? "—")} variant="info" />} />
              <Field label="Reason" value={<span className="text-[13px]">{str(evaluation.reason) || "—"}</span>} />
              <Field label="Variant" value={<span className="font-mono text-[12px]">{str(evaluation.variant) || "—"}</span>} />
              <Field label="Rollout" value={<span className="font-mono text-[12px]">{`${num(evaluation.rollout_percent ?? evaluation.rolloutPercent)}%`}</span>} />
            </div>
          ) : (
            <p className="text-[13px] text-slate-500">Evaluating…</p>
          )}
        </Modal>
      )}
    </div>
  );
}