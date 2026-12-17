"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Bug, CheckCircle2, ExternalLink, Eye, ImageIcon, Inbox, MessageSquare, Send, Smartphone, Star, X } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { getAdminFeedback, updateAdminFeedback } from "@/lib/adminApi";
import type { FeedbackRow } from "@/components/admin/types";
import {
  Avatar,
  Btn,
  Chip,
  ConfirmButton,
  CopyButton,
  DataTable,
  Drawer,
  EmptyState,
  LABEL,
  Notice,
  Panel,
  SearchInput,
  Segmented,
  SkeletonList,
  StatTile,
  StatusChip,
  Toolbar,
  fmtDateTime,
  relTime,
  selectCls,
  textareaCls,
  type Column,
} from "@/components/admin/ui";

type Status = "all" | "open" | "replied" | "dismissed";
type CategoryFilter = "all" | "general" | "bug" | "feature" | "safety" | "billing";

function categoryTone(cat?: string | null): "danger" | "warn" | "violet" | "info" | "neutral" {
  switch ((cat || "").toLowerCase()) {
    case "bug": return "danger";
    case "safety": return "warn";
    case "billing": return "violet";
    case "feature": return "info";
    default: return "neutral";
  }
}

function senderLabel(row: FeedbackRow): string {
  return row.sender_display || row.sender_name || row.full_name || row.email || (row.uid ? `Member ${row.uid.slice(0, 8)}` : "Member");
}

export default function FeedbackPage() {
  const { can, overview, refreshOverview, toast, settings, prefs } = useAdmin();
  const confirm = useConfirmAction();
  const [status, setStatus] = useState<Status>("open");
  const [category, setCategory] = useState<CategoryFilter>("all");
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
      setRows(await getAdminFeedback({
        status,
        category: category === "all" ? undefined : category,
        q: applied || undefined,
        limit: 200,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load feedback");
    } finally {
      setLoading(false);
    }
  }, [status, category, applied]);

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

  const bugCount = rows.filter((row) => (row.category || "").toLowerCase() === "bug" || (row.category || "").toLowerCase() === "safety").length;

  const columns: Column<FeedbackRow>[] = [
    {
      key: "member",
      label: "Sender Identity",
      width: "28%",
      render: (row) => {
        const display = senderLabel(row);
        const avatar = row.sender_photos?.[0] || null;
        return (
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={display} src={avatar} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1">
                <p className="truncate text-[13px] font-semibold text-primary">{display}</p>
                {row.sender_verified && <BadgeCheck size={13} className="shrink-0 text-sky-600" />}
                {row.sender_plan_tier && row.sender_plan_tier !== "free" && (
                  <Chip tone="violet">{row.sender_plan_tier.toUpperCase()}</Chip>
                )}
              </div>
              <p className="truncate text-[11px] text-primary-muted">
                {row.email || "No email"} · <span className="font-mono">{row.uid.slice(0, 10)}</span>
                {typeof row.sender_total_feedback === "number" && row.sender_total_feedback > 1 && (
                  <span className="ml-1 font-semibold text-amber-700">({row.sender_total_feedback} msgs)</span>
                )}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      key: "message",
      label: "Feedback & Diagnostics",
      width: "38%",
      render: (row) => (
        <div className="min-w-0">
          <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
            <Chip tone={categoryTone(row.category)}>{(row.category || "general").toUpperCase()}</Chip>
            {typeof row.rating === "number" && row.rating > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-amber-600">
                <Star size={11} className="fill-amber-400 text-amber-500" />
                {row.rating}/5
              </span>
            )}
            {row.platform && (
              <span className="text-[10px] font-mono uppercase text-primary-muted">
                {row.platform}{row.app_version ? ` v${row.app_version}` : ""}
              </span>
            )}
          </div>
          <p className="truncate text-[13px] font-semibold text-primary">{row.subject || "No subject"}</p>
          <p className="truncate text-[12px] text-primary-muted">{row.message}</p>
        </div>
      ),
    },
    { key: "status", label: "Status", width: "96px", render: (row) => <StatusChip status={row.status} /> },
    { key: "image", label: "", width: "36px", render: (row) => row.image_url ? <ImageIcon size={13} className="text-slate-400" /> : null },
    { key: "age", label: "Received", width: "88px", render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{relTime(row.created_at)}</span> },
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
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Open" value={overview?.stats.openFeedback ?? rows.filter((r) => r.status === "open").length} icon={Inbox} tone="warn" hint="needs a reply" />
        <StatTile label="Past SLA" value={overdue} icon={MessageSquare} tone={overdue > 0 ? "danger" : "ok"} hint={`older than ${slaHours}h`} />
        <StatTile label="Bugs / Safety" value={bugCount} icon={Bug} tone={bugCount > 0 ? "danger" : "info"} hint="in active queue" />
        <StatTile label="Replied here" value={rows.filter((r) => r.status === "replied").length} icon={CheckCircle2} tone="ok" hint="answers sent" />
      </div>

      <Panel title="Feedback inbox" icon={MessageSquare} hint={loading ? "Loading…" : `${rows.length} messages`} bodyClassName="p-0">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Subject, message, sender name, email or UID…" className="min-w-[220px] flex-1" />
          <select
            className={selectCls}
            value={category}
            onChange={(e) => setCategory(e.target.value as CategoryFilter)}
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            <option value="bug">Bug reports</option>
            <option value="safety">Safety</option>
            <option value="billing">Billing &amp; VIP</option>
            <option value="feature">Feature requests</option>
            <option value="general">General</option>
          </select>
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
        </Toolbar>
        {error && (
          <div className="px-3.5 pt-3">
            <Notice tone="danger" title="Could not load feedback">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>
          </div>
        )}
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<MessageSquare size={20} />} label="No feedback here" hint="Try another status or clear the search." /></div>
        ) : (
          <DataTable columns={columns} rows={rows} rowKey={(row) => row.id} onRowClick={(row) => { setActive(row); setReply(row.admin_reply || ""); }} density={prefs.density} />
        )}
        <div className="border-t border-slate-100 px-3.5 py-2.5 text-[12px] text-primary-muted">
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
          <div className="space-y-5">
            {/* Full Sender Profile & Device Context */}
            <div className="rounded-xl border border-slate-200 bg-surface-muted/40 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={senderLabel(active)} src={active.sender_photos?.[0] || null} size="lg" ring />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="text-sm font-bold text-primary truncate">{senderLabel(active)}</p>
                      {active.sender_verified && <BadgeCheck size={15} className="text-sky-600 shrink-0" />}
                      {active.sender_plan_tier && active.sender_plan_tier !== "free" && (
                        <Chip tone="violet">{active.sender_plan_tier.toUpperCase()}</Chip>
                      )}
                      <Chip tone={categoryTone(active.category)}>{(active.category || "general").toUpperCase()}</Chip>
                    </div>
                    <p className="text-xs text-primary-muted truncate">{active.email || "Email unavailable"}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-primary-muted">
                      <span className="font-mono">UID: {active.uid}</span>
                      <CopyButton value={active.uid} label="Copy UID" />
                      {active.email && <CopyButton value={active.email} label="Copy email" />}
                    </div>
                  </div>
                </div>
                <Link
                  href={`/admin/users?q=${encodeURIComponent(active.uid)}`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-primary hover:bg-slate-50"
                >
                  Inspect user
                  <ExternalLink size={11} />
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-2.5 text-[11px] text-primary-muted">
                <div>
                  <span className="font-semibold text-primary">Profile:</span>{" "}
                  {[active.sender_gender, active.sender_age ? `${active.sender_age}y` : null, active.sender_location].filter(Boolean).join(" · ") || "Not set"}
                </div>
                <div>
                  <span className="font-semibold text-primary">History:</span>{" "}
                  {active.sender_total_feedback ?? 1} submission(s)
                  {active.sender_joined_at ? ` · joined ${relTime(active.sender_joined_at)}` : ""}
                </div>
                <div className="flex items-center gap-1">
                  <Smartphone size={12} className="shrink-0" />
                  <span>{active.platform || "unknown"}{active.app_version ? ` v${active.app_version}` : ""}</span>
                  {active.source_screen ? ` · ${active.source_screen}` : ""}
                </div>
                <div>
                  <span className="font-semibold text-primary">Rating:</span>{" "}
                  {typeof active.rating === "number" && active.rating > 0 ? `${active.rating} / 5 stars` : "Not rated"}
                </div>
              </div>
              {active.device_info && (
                <p className="truncate font-mono text-[10px] text-primary-muted">Device: {active.device_info}</p>
              )}
            </div>

            <div className="rounded-lg border border-slate-200/70 bg-surface p-3.5">
              <p className={LABEL}>Message</p>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-primary">{active.message}</p>
              {active.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={active.image_url} alt="Feedback attachment" className="rounded-lg mt-2 max-h-56 border border-slate-200/70 bg-surface-muted object-contain" />
              )}
            </div>
            {active.admin_reply && (
              <div className="border border-emerald-500/20 bg-emerald-500/[0.07] p-3 text-[13px] text-emerald-700">
                <p className="font-semibold">Reply already sent</p>
                <p className="mt-1 whitespace-pre-wrap">{active.admin_reply}</p>
              </div>
            )}
            <p className="text-[12px] text-primary-muted">
              From {senderLabel(active)} · {active.email || active.uid}
              {active.status === "open" && Date.now() - new Date(active.created_at).getTime() > slaMs && (
                <span className="ml-1 font-semibold text-rose-600">· past the {slaHours}h reply target</span>
              )}
            </p>
            {can("feedback.manage") && active.status === "open" && (
              <div>
                <label className={`mb-1 block ${LABEL}`}>Reply</label>
                <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={4} placeholder="Write the reply visible to the member…" className={textareaCls} />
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
