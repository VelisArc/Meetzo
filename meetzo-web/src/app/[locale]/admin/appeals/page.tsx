"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Eye, Gavel, Send, ShieldCheck, X } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { getAdminAppeals, updateAdminAppeal } from "@/lib/adminApi";
import type { AppealRow } from "@/components/admin/types";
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
  SkeletonList,
  StatTile,
  StatusChip,
  fmtDateTime,
  inputCls,
  relTime,
  type Column,
} from "@/components/admin/ui";

type Status = "all" | "open" | "resolved" | "dismissed";

export default function AppealsPage() {
  const { can, overview, refreshOverview, toast, prefs } = useAdmin();
  const confirm = useConfirmAction();
  const [status, setStatus] = useState<Status>("open");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<AppealRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [active, setActive] = useState<AppealRow | null>(null);
  const [reply, setReply] = useState("");
  const [userUid, setUserUid] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await getAdminAppeals({ status, q: applied || undefined, limit: 200 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load appeals");
    } finally {
      setLoading(false);
    }
  }, [status, applied]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const decide = async (appeal: AppealRow, next: AppealRow["status"], action?: string, adminReply?: string) => {
    setBusy(appeal.id);
    try {
      await updateAdminAppeal(appeal.id, next, { action, adminReply });
      toast(
        next === "resolved"
          ? action === "unban" ? "Appeal resolved and account unbanned" : "Appeal resolved"
          : "Appeal dismissed",
        "ok",
      );
      setActive(next === "open" ? appeal : { ...appeal, status: next, action: action || appeal.action, admin_reply: adminReply || appeal.admin_reply });
      if (next !== "open") setReply("");
      await load();
      await refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update appeal", "danger");
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<AppealRow>[] = [
    {
      key: "member",
      label: "Member",
      width: "22%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-primary">{row.full_name || row.uid?.slice(0, 8)}</p>
          <p className="truncate text-[11px] text-primary-muted">{row.email || row.uid}</p>
        </div>
      ),
    },
    {
      key: "reason",
      label: "Appeal",
      width: "38%",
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
          {can("appeals.manage") && row.status === "open" && (
            <ConfirmButton
              size="xs"
              variant="successSoft"
              icon={<Check size={10} />}
              onConfirm={() => void decide(row, "resolved", "unban")}
              disabled={busy === row.id}
              confirmTitle="Resolve this appeal and unban?"
              confirmDescription="The appeal is closed and the member's account is restored immediately."
              confirmDetails={[
                { label: "Member", value: row.full_name || row.uid },
                { label: "Reason", value: row.reason },
              ]}
            >
              Resolve + unban
            </ConfirmButton>
          )}
          <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={() => { setActive(row); setReply(row.admin_reply || ""); }}>Open</Btn>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Open" value={overview?.stats.openAppeals ?? rows.filter((r) => r.status === "open").length} icon={Gavel} tone="violet" hint="awaiting a decision" />
        <StatTile label="In this view" value={rows.length} icon={Eye} tone="info" hint={status === "all" ? "every status" : status} />
        <StatTile label="Resolved here" value={rows.filter((r) => r.status === "resolved").length} icon={ShieldCheck} tone="ok" hint="unban applied when chosen" />
        <StatTile label="Dismissed here" value={rows.filter((r) => r.status === "dismissed").length} icon={X} tone="neutral" hint="no account change" />
      </div>

      <Panel title="Appeal queue" icon={Gavel} hint={loading ? "Loading…" : `${rows.length} appeals`} bodyClassName="p-0">
        <div className="space-y-3 border-b border-black/[0.05] p-3.5">
        <SearchInput value={search} onChange={setSearch} placeholder="Reason, details, name, email or UID…" />
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Open" },
            { id: "resolved", label: "Resolved" },
            { id: "dismissed", label: "Dismissed" },
            { id: "all", label: "All" },
          ]}
        />
        {error && <Notice tone="danger" title="Could not load appeals">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>}
        </div>
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<Gavel size={20} />} label="No appeals here" hint="Try another status or clear the search." /></div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={(row) => { setActive(row); setReply(row.admin_reply || ""); }} density={prefs.density} />
        )}
        <div className="border-t border-black/[0.05] px-3.5 py-2.5 text-[11px] text-primary-muted">
          Showing all matching appeals (up to 200). Narrow the filters for an older queue.
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-xl"
        title={active?.full_name || "Appeal"}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <StatusChip status={active.status} />}<span>{fmtDateTime(active?.created_at)}</span></div>}
        header={
          active && can("appeals.manage") && active.status === "open" ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <ConfirmButton
                size="xs"
                variant="successSoft"
                icon={<Check size={11} />}
                onConfirm={() => void decide(active, "resolved", "unban", reply || undefined)}
                confirmTitle="Resolve this appeal and unban?"
                confirmDetails={[
                  { label: "Member", value: active.full_name || active.uid },
                  { label: "Reply", value: reply.trim() ? "included with the decision" : "none" },
                ]}
              >
                Resolve + unban
              </ConfirmButton>
              <ConfirmButton
                size="xs"
                variant="dangerSoft"
                icon={<X size={11} />}
                onConfirm={() => void decide(active, "dismissed", undefined, reply || undefined)}
                confirmTitle="Dismiss this appeal?"
                confirmDescription="The appeal is closed without restoring the account."
                confirmDetails={[
                  { label: "Member", value: active.full_name || active.uid },
                  { label: "Reason", value: active.reason },
                ]}
              >
                Dismiss
              </ConfirmButton>
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-4">
            <button type="button" onClick={() => setUserUid(active.uid)} className="rounded-lg w-full border border-black/[0.06] bg-surface p-3 text-left hover:border-black/20">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Member</p>
              <p className="mt-1 truncate text-[12px] font-semibold text-primary">{active.full_name || active.uid}</p>
              <p className="mt-0.5 text-[11px] text-primary-muted">{active.email || active.uid}</p>
            </button>
            <div className="rounded-lg border border-black/[0.06] bg-surface p-3.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reason</p>
              <p className="mt-1 text-[12px] font-semibold text-primary">{active.reason}</p>
              {active.details && <p className="mt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-primary-muted">{active.details}</p>}
            </div>
            {active.admin_reply && (
              <div className="border border-emerald-500/20 bg-emerald-500/[0.07] p-3 text-[12px] text-emerald-700">
                <p className="font-semibold">Reply already sent</p>
                <p className="mt-1 whitespace-pre-wrap">{active.admin_reply}</p>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {active.action && <Chip tone="neutral">action {active.action}</Chip>}
              {active.resolved_at && <Chip tone="ok">closed {fmtDateTime(active.resolved_at)}</Chip>}
            </div>
            {can("appeals.manage") && active.status === "open" && (
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reply (optional)</label>
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} placeholder="Explain the decision to the member…" className={inputCls} />
                <Btn
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  icon={<Send size={12} />}
                  disabled={!reply.trim() || busy === active.id}
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Send this reply and resolve?",
                      description: "The member receives the reply and the appeal is closed in the same step.",
                      details: [
                        { label: "Member", value: active.full_name || active.uid },
                        { label: "Reply", value: reply.length > 120 ? `${reply.slice(0, 120)}…` : reply },
                      ],
                      confirmLabel: "Yes, send & resolve",
                      tone: "success",
                    });
                    if (ok) void decide(active, "resolved", active.action || undefined, reply);
                  }}
                >
                  Save reply and resolve
                </Btn>
              </div>
            )}
          </div>
        )}
      </Drawer>

      <UserDrawer uid={userUid} onClose={() => setUserUid(null)} canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")} onChanged={() => { void load(); void refreshOverview(); }} />
    </div>
  );
}
