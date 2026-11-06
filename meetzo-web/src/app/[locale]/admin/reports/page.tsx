"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Check, Eye, Flag, ShieldAlert, X } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { getAdminReports, updateAdminReport, updateAdminUser } from "@/lib/adminApi";
import type { ReportRow } from "@/components/admin/types";
import {
  Btn,
  Chip,
  ConfirmButton,
  DataTable,
  Drawer,
  EmptyState,
  Notice,
  Panel,
  SearchInput,
  Segmented,
  SelectionBar,
  SkeletonList,
  StatTile,
  StatusChip,
  fmtDateTime,
  relTime,
  type Column,
} from "@/components/admin/ui";

type Status = "all" | "open" | "reviewing" | "resolved" | "dismissed";

export default function ReportsPage() {
  const { can, overview, refreshOverview, toast, prefs } = useAdmin();
  const confirm = useConfirmAction();
  const [status, setStatus] = useState<Status>("open");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<ReportRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<ReportRow | null>(null);
  const [userUid, setUserUid] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await getAdminReports({ status, q: applied || undefined, limit: 200 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load reports");
    } finally {
      setLoading(false);
    }
  }, [status, applied]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const changeStatus = async (report: ReportRow, next: ReportRow["status"]) => {
    setBusy(String(report.id));
    try {
      await updateAdminReport(report.id, next);
      toast(`Report marked ${next}`, "ok");
      if (active?.id === report.id) setActive({ ...report, status: next });
      await load();
      await refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update report", "danger");
    } finally {
      setBusy(null);
    }
  };

  const askStatus = (report: ReportRow, next: ReportRow["status"]) => confirm({
    title: next === "resolved" ? "Resolve this report?" : next === "dismissed" ? "Dismiss this report?" : "Start reviewing this report?",
    description: next === "resolved"
      ? "Resolving closes the report as handled. It disappears from the open queue."
      : next === "dismissed"
        ? "Dismissing closes the report without any action against the reported member."
        : "Reviewing moves the report into the active queue so other admins can see it is being handled.",
    details: [
      { label: "Report", value: `#${report.id}` },
      { label: "Member", value: report.reported_name || report.reported_uid },
      { label: "Reason", value: report.reason },
    ],
    confirmLabel: next === "resolved" ? "Yes, resolve" : next === "dismissed" ? "Yes, dismiss" : "Start reviewing",
    tone: next === "resolved" ? "success" : next === "dismissed" ? "warn" : "primary",
  });

  const askBulk = (next: ReportRow["status"]) => confirm({
    title: `${next === "resolved" ? "Resolve" : "Dismiss"} ${selected.size} reports?`,
    description: `All ${selected.size} selected reports will be marked ${next} in one pass.`,
    details: [
      { label: "Selected", value: `${selected.size} reports` },
      { label: "New status", value: next },
    ],
    confirmLabel: `Yes, ${next === "resolved" ? "resolve" : "dismiss"} ${selected.size}`,
    tone: next === "resolved" ? "success" : "warn",
    finalNote: "Reports that already changed elsewhere may fail; the toast counts them separately.",
  });

  const banReported = async (report: ReportRow) => {
    setBusy(String(report.id));
    try {
      await updateAdminUser(report.reported_uid, { moderationStatus: "banned" });
      toast("Reported account banned", "ok");
      await refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not ban account", "danger");
    } finally {
      setBusy(null);
    }
  };

  const bulk = async (next: ReportRow["status"]) => {
    if (selected.size === 0) return;
    let failed = 0;
    for (const id of selected) {
      try { await updateAdminReport(id, next); } catch { failed += 1; }
    }
    toast(failed ? `${selected.size - failed} updated, ${failed} failed` : `${selected.size} reports ${next}`, failed ? "danger" : "ok");
    setSelected(new Set());
    await load();
    await refreshOverview();
  };

  const columns: Column<ReportRow>[] = [
    {
      key: "select",
      label: "",
      width: "34px",
      render: (row) => (
        <input
          type="checkbox"
          checked={selected.has(String(row.id))}
          onChange={() => {
            setSelected((current) => {
              const next = new Set(current);
              if (next.has(String(row.id))) next.delete(String(row.id)); else next.add(String(row.id));
              return next;
            });
          }}
          onClick={(event) => event.stopPropagation()}
          className="h-3.5 w-3.5 cursor-pointer accent-primary"
          aria-label="Select report"
        />
      ),
    },
    {
      key: "reported",
      label: "Reported member",
      width: "22%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-primary">{row.reported_name || row.reported_uid?.slice(0, 8)}</p>
          <p className="truncate text-[11px] text-primary-muted">by {row.reporter_name || row.reporter_uid?.slice(0, 8)}</p>
        </div>
      ),
    },
    {
      key: "reason",
      label: "Reason",
      width: "34%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12px] font-medium text-primary">{row.reason}</p>
          {row.details && <p className="truncate text-[11px] text-primary-muted">{row.details}</p>}
        </div>
      ),
    },
    { key: "status", label: "Status", width: "110px", render: (row) => <StatusChip status={row.status} /> },
    { key: "age", label: "Filed", width: "92px", render: (row) => <span className="whitespace-nowrap text-[11px] text-primary-muted">{relTime(row.created_at)}</span> },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (row) => (
        <div className="flex justify-end gap-1.5" onClick={(event) => event.stopPropagation()}>
          {can("reports.manage") && row.status === "open" && (
            <Btn size="xs" variant="secondary" onClick={async () => { if (await askStatus(row, "reviewing")) void changeStatus(row, "reviewing"); }} disabled={busy === String(row.id)}>Review</Btn>
          )}
          {can("reports.manage") && row.status !== "resolved" && (
            <ConfirmButton
              variant="successSoft"
              size="xs"
              icon={<Check size={10} />}
              onConfirm={() => void changeStatus(row, "resolved")}
              disabled={busy === String(row.id)}
              confirmTitle="Resolve this report?"
              confirmDetails={[
                { label: "Report", value: `#${row.id}` },
                { label: "Member", value: row.reported_name || row.reported_uid },
                { label: "Reason", value: row.reason },
              ]}
            >
              Resolve
            </ConfirmButton>
          )}
          <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={() => setActive(row)}>Open</Btn>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Open" value={overview?.stats.openReports ?? rows.filter((r) => r.status === "open").length} icon={Flag} tone="danger" hint="awaiting a decision" />
        <StatTile label="All-time" value={overview?.stats.totalReports ?? "—"} icon={ShieldAlert} tone="neutral" hint="reports filed" />
        <StatTile label="In this view" value={rows.length} icon={Eye} tone="info" hint={status === "all" ? "every status" : status} />
        <StatTile label="Selected" value={selected.size} icon={Check} tone="violet" hint="bulk actions" />
      </div>

      <Panel
        title="Report queue"
        icon={Flag}
        hint={loading ? "Loading…" : `${rows.length} reports`}
        bodyClassName="p-0"
      >
        <div className="space-y-3 border-b border-black/[0.05] p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Reason, details, member name or UID…" className="min-w-[220px] flex-1" />
        </div>
        <Segmented
          value={status}
          onChange={(next) => { setStatus(next); setSelected(new Set()); }}
          options={[
            { id: "open", label: "Open" },
            { id: "reviewing", label: "Reviewing" },
            { id: "resolved", label: "Resolved" },
            { id: "dismissed", label: "Dismissed" },
            { id: "all", label: "All" },
          ]}
        />
        {selected.size > 0 && can("reports.manage") && (
          <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
            <Btn size="xs" variant="successSoft" icon={<Check size={12} />} onClick={async () => { if (await askBulk("resolved")) void bulk("resolved"); }}>Resolve selected</Btn>
            <Btn size="xs" variant="ghost" onClick={async () => { if (await askBulk("dismissed")) void bulk("dismissed"); }}>Dismiss selected</Btn>
          </SelectionBar>
        )}
        {error && <Notice tone="danger" title="Could not load reports">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>}
        </div>
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<Flag size={20} />} label="No reports here" hint="Try another status or clear the search." /></div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => String(row.id)} onRowClick={setActive} density={prefs.density} />
        )}
        <div className="border-t border-black/[0.05] px-3.5 py-2.5 text-[11px] text-primary-muted">
          Showing all matching reports (up to 200). Narrow the filters for an older queue.
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-xl"
        title={`Report #${active?.id ?? ""}`}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <StatusChip status={active.status} />}<span>{fmtDateTime(active?.created_at)}</span></div>}
        header={
          active && can("reports.manage") ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {active.status === "open" && <Btn size="xs" variant="secondary" onClick={async () => { if (await askStatus(active, "reviewing")) void changeStatus(active, "reviewing"); }}>Start reviewing</Btn>}
              <ConfirmButton
                size="xs"
                variant="successSoft"
                icon={<Check size={11} />}
                onConfirm={() => void changeStatus(active, "resolved")}
                confirmTitle="Resolve this report?"
                confirmDetails={[
                  { label: "Report", value: `#${active.id}` },
                  { label: "Member", value: active.reported_name || active.reported_uid },
                ]}
              >
                Resolve
              </ConfirmButton>
              <Btn size="xs" variant="ghost" icon={<X size={11} />} onClick={async () => { if (await askStatus(active, "dismissed")) void changeStatus(active, "dismissed"); }}>Dismiss</Btn>
              <ConfirmButton
                size="xs"
                variant="dangerSoft"
                icon={<Ban size={11} />}
                onConfirm={() => void banReported(active)}
                confirmTitle="Ban the reported account?"
                confirmDescription="The member is banned immediately and loses access to the app."
                confirmDetails={[
                  { label: "Member", value: active.reported_name || active.reported_uid },
                  { label: "Report", value: `#${active.id}` },
                ]}
              >
                Ban reported account
              </ConfirmButton>
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => setUserUid(active.reported_uid)} className="rounded-lg border border-black/[0.06] bg-surface p-3 text-left hover:border-black/20">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reported member</p>
                <p className="mt-1 truncate text-[12px] font-semibold text-primary">{active.reported_name || active.reported_uid}</p>
                <p className="mt-0.5 font-mono text-[11px] text-primary-muted">{active.reported_uid}</p>
              </button>
              <button type="button" onClick={() => setUserUid(active.reporter_uid)} className="rounded-lg border border-black/[0.06] bg-surface p-3 text-left hover:border-black/20">
                <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reported by</p>
                <p className="mt-1 truncate text-[12px] font-semibold text-primary">{active.reporter_name || active.reporter_uid}</p>
                <p className="mt-0.5 font-mono text-[11px] text-primary-muted">{active.reporter_uid}</p>
              </button>
            </div>
            <div className="rounded-lg border border-black/[0.06] bg-surface p-3.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reason</p>
              <p className="mt-1 text-[12px] font-semibold text-primary">{active.reason}</p>
              {active.details && <p className="mt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-primary-muted">{active.details}</p>}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Chip tone="neutral">id {String(active.id)}</Chip>
              {active.resolved_at && <Chip tone="ok">closed {fmtDateTime(active.resolved_at)}</Chip>}
              {active.resolved_by && <Chip tone="neutral">by {active.resolved_by.slice(0, 8)}</Chip>}
            </div>
          </div>
        )}
      </Drawer>

      <UserDrawer
        uid={userUid}
        onClose={() => setUserUid(null)}
        canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")}
        onChanged={() => { void load(); void refreshOverview(); }}
      />
    </div>
  );
}
