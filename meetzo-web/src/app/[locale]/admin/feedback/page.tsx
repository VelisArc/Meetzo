"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, ImageIcon, Inbox, MessageSquare, Send, X } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { getAdminFeedback, updateAdminFeedback } from "@/lib/adminApi";
import type { FeedbackRow } from "@/components/admin/types";
import {
  Btn,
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

type Status = "all" | "open" | "replied" | "dismissed";

export default function FeedbackPage() {
  const { can, overview, refreshOverview, toast, settings, prefs } = useAdmin();
  const confirm = useConfirmAction();
  const [status, setStatus] = useState<Status>("open");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [rows, setRows] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<FeedbackRow | null>(null);
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await getAdminFeedback({ status, q: applied || undefined, limit: 200 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load feedback");
    } finally {
      setLoading(false);
    }
  }, [status, applied]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const act = async (row: FeedbackRow, next: FeedbackRow["status"], adminReply?: string) => {
    setBusy(row.id);
    try {
      await updateAdminFeedback(row.id, next, adminReply);
      toast(next === "replied" ? "Reply saved" : "Feedback dismissed", "ok");
      setActive((current) => current?.id === row.id ? { ...current, status: next, admin_reply: adminReply || current.admin_reply } : current);
      if (next !== "open") setReply("");
      await load();
      await refreshOverview();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update feedback", "danger");
    } finally {
      setBusy(null);
    }
  };

  const slaHours = settings?.settings.business.supportSlaHours ?? 48;
  const slaMs = slaHours * 3_600_000;
  const overdue = rows.filter((row) => row.status === "open" && Date.now() - new Date(row.created_at).getTime() > slaMs).length;

  const columns: Column<FeedbackRow>[] = [
    {
      key: "member",
      label: "From",
      width: "20%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12.5px] font-semibold text-primary">{row.full_name || row.email || row.uid?.slice(0, 8)}</p>
          <p className="truncate text-[11px] text-primary-muted">{row.email || row.uid}</p>
        </div>
      ),
    },
    {
      key: "message",
      label: "Feedback",
      width: "48%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[12px] font-semibold text-primary">{row.subject || "No subject"}</p>
          <p className="truncate text-[11px] text-primary-muted">{row.message}</p>
        </div>
      ),
    },
    { key: "status", label: "Status", width: "100px", render: (row) => <StatusChip status={row.status} /> },
    { key: "image", label: "", width: "40px", render: (row) => row.image_url ? <ImageIcon size={13} className="text-primary/40" /> : null },
    { key: "age", label: "Received", width: "92px", render: (row) => <span className="whitespace-nowrap text-[11px] text-primary-muted">{relTime(row.created_at)}</span> },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (row) => (
        <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={(event) => { event.stopPropagation(); setActive(row); setReply(row.admin_reply || ""); }}>
          Open
        </Btn>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Open" value={overview?.stats.openFeedback ?? rows.filter((r) => r.status === "open").length} icon={Inbox} tone="warn" hint="needs a reply" />
        <StatTile label="Past SLA" value={overdue} icon={MessageSquare} tone={overdue > 0 ? "danger" : "ok"} hint={`older than ${slaHours}h`} />
        <StatTile label="In this view" value={rows.length} icon={Eye} tone="info" hint={status === "all" ? "every status" : status} />
        <StatTile label="Replied here" value={rows.filter((r) => r.status === "replied").length} icon={CheckCircle2} tone="ok" hint="answers sent" />
      </div>

      <Panel title="Feedback inbox" icon={MessageSquare} hint={loading ? "Loading…" : `${rows.length} messages`} bodyClassName="p-0">
        <div className="space-y-3 border-b border-black/[0.05] p-3.5">
        <SearchInput value={search} onChange={setSearch} placeholder="Subject, message, name, email or UID…" />
        <Segmented
          value={status}
          onChange={setStatus}
          options={[
            { id: "open", label: "Open" },
            { id: "replied", label: "Replied" },
            { id: "dismissed", label: "Dismissed" },
            { id: "all", label: "All" },
          ]}
        />
        {error && <Notice tone="danger" title="Could not load feedback">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>}
        </div>
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<MessageSquare size={20} />} label="No feedback here" hint="Try another status or clear the search." /></div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={(row) => { setActive(row); setReply(row.admin_reply || ""); }} density={prefs.density} />
        )}
        <div className="border-t border-black/[0.05] px-3.5 py-2.5 text-[11px] text-primary-muted">
          Showing all matching messages (up to 200). Narrow the filters for an older queue.
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-xl"
        title={active?.subject || "Feedback"}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <StatusChip status={active.status} />}<span>{fmtDateTime(active?.created_at)}</span></div>}
        header={
          active && can("feedback.manage") && active.status === "open" ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <ConfirmButton
                size="xs"
                variant="successSoft"
                icon={<CheckCircle2 size={11} />}
                onConfirm={() => void act(active, "replied", reply || undefined)}
                confirmTitle="Save this reply?"
                confirmDescription={reply.trim() ? "The reply is emailed to the member and the thread is marked replied." : "The thread is marked replied without a message."}
                confirmDetails={[
                  { label: "From", value: active.full_name || active.email || active.uid },
                  { label: "Reply", value: reply.trim() ? (reply.length > 120 ? `${reply.slice(0, 120)}…` : reply) : "no text" },
                ]}
                confirmLabel="Yes, save reply"
              >
                Save reply
              </ConfirmButton>
              <Btn
                size="xs"
                variant="ghost"
                icon={<X size={11} />}
                onClick={async () => {
                  const ok = await confirm({
                    title: "Dismiss this feedback?",
                    description: "The thread closes without a reply. The member can still send new feedback later.",
                    details: [
                      { label: "From", value: active.full_name || active.email || active.uid },
                      { label: "Subject", value: active.subject || "No subject" },
                    ],
                    confirmLabel: "Yes, dismiss",
                    tone: "warn",
                  });
                  if (ok) void act(active, "dismissed");
                }}
              >
                Dismiss
              </Btn>
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-4">
            <div className="rounded-lg border border-black/[0.06] bg-surface p-3.5">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Message</p>
              <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-primary">{active.message}</p>
              {active.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={active.image_url} alt="Feedback attachment" className="rounded-lg mt-2 max-h-56 border border-black/[0.06] bg-surface-muted object-contain" />
              )}
            </div>
            {active.admin_reply && (
              <div className="border border-emerald-500/20 bg-emerald-500/[0.07] p-3 text-[12px] text-emerald-700">
                <p className="font-semibold">Reply already sent</p>
                <p className="mt-1 whitespace-pre-wrap">{active.admin_reply}</p>
              </div>
            )}
            <p className="text-[11px] text-primary-muted">
              From {active.full_name || active.email || active.uid} · {active.email || active.uid}
              {active.status === "open" && Date.now() - new Date(active.created_at).getTime() > slaMs && (
                <span className="ml-1 font-semibold text-rose-600">· past the {slaHours}h reply target</span>
              )}
            </p>
            {can("feedback.manage") && active.status === "open" && (
              <div>
                <label className="mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.1em] text-primary-muted">Reply</label>
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} placeholder="Write the reply visible to the member…" className={inputCls} />
                <Btn
                  size="sm"
                  variant="secondary"
                  className="mt-2"
                  icon={<Send size={12} />}
                  disabled={!reply.trim() || busy === active.id}
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Send this reply?",
                      description: "The reply is emailed to the member and the thread moves to replied.",
                      details: [
                        { label: "To", value: active.email || active.full_name || active.uid },
                        { label: "Reply", value: reply.length > 120 ? `${reply.slice(0, 120)}…` : reply },
                      ],
                      confirmLabel: "Yes, send reply",
                      tone: "success",
                    });
                    if (ok) void act(active, "replied", reply);
                  }}
                >
                  Send reply
                </Btn>
              </div>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
}
