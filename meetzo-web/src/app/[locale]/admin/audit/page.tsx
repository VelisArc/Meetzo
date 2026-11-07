"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Clock, Eye, ScrollText } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { getAdminAudit } from "@/lib/adminApi";
import type { AuditEntry, AuditPayload } from "@/components/admin/types";
import {
  Avatar,
  Btn,
  Chip,
  DataTable,
  Drawer,
  EmptyState,
  Field,
  Notice,
  Pagination,
  Panel,
  SearchInput,
  SkeletonList,
  StatTile,
  Toolbar,
  fmtDateTime,
  relTime,
  selectCls,
  type Column,
} from "@/components/admin/ui";

const ACTION_TONE = (action: string) => {
  if (action.startsWith("team.") || action.startsWith("permissions.")) return "gold" as const;
  if (action.startsWith("settings.") || action.startsWith("coupon.")) return "violet" as const;
  if (action.startsWith("email.") || action.startsWith("template.")) return "info" as const;
  if (action.startsWith("payment.") || action.startsWith("refund.")) return "danger" as const;
  if (action.includes("ban") || action.includes("delete") || action.includes("revoke")) return "danger" as const;
  if (action.startsWith("report.") || action.startsWith("appeal.") || action.startsWith("feedback.") || action.startsWith("referral.")) return "warn" as const;
  return "neutral" as const;
};

export default function AuditPage() {
  const { prefs } = useAdmin();
  const [data, setData] = useState<AuditPayload | null>(null);
  const [q, setQ] = useState("");
  const [applied, setApplied] = useState("");
  const [action, setAction] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<AuditEntry | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setApplied(q.trim()); setOffset(0); }, 350);
    return () => clearTimeout(timer);
  }, [q]);

  const pageSize = Math.min(200, Math.max(25, prefs.pageSize));

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAdminAudit({
        q: applied || undefined,
        action,
        from: from || undefined,
        to: to || undefined,
        limit: pageSize,
        offset,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the audit log");
    } finally {
      setLoading(false);
    }
  }, [applied, action, from, to, pageSize, offset]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const columns: Column<AuditEntry>[] = [
    {
      key: "actor",
      label: "Actor",
      width: "22%",
      render: (row) => (
        <div className="flex min-w-0 items-center gap-2">
          <Avatar size="xs" src={row.actor_photos ? safeFirstPhoto(row.actor_photos) : null} name={row.actor_name || row.actor_uid} />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold text-primary">{row.actor_name || row.actor_uid.slice(0, 10)}</p>
            <p className="truncate text-[11px] text-primary-muted">{row.actor_role || "role unknown"}</p>
          </div>
        </div>
      ),
    },
    {
      key: "action",
      label: "Action",
      width: "170px",
      render: (row) => <Chip tone={ACTION_TONE(row.action)}>{row.action}</Chip>,
    },
    {
      key: "detail",
      label: "Detail",
      width: "38%",
      render: (row) => (
        <div className="min-w-0">
          <p className="truncate text-[13px] text-primary">{row.detail || "—"}</p>
          {row.target_id && <p className="truncate font-mono text-[11px] text-primary-muted">{row.target_type || "target"} · {row.target_id}</p>}
        </div>
      ),
    },
    { key: "when", label: "When", width: "140px", render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted" title={fmtDateTime(row.created_at)}>{relTime(row.created_at)}</span> },
    {
      key: "open",
      label: "",
      align: "right",
      render: (row) => <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={() => setActive(row)}>Open</Btn>,
    },
  ];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Entries" value={data?.total ?? "—"} icon={ScrollText} tone="neutral" hint="matching this filter" />
        <StatTile label="Action types" value={data?.actions.length ?? "—"} icon={Eye} tone="info" hint="distinct in the log" />
        <StatTile label="In this view" value={data?.entries.length ?? "—"} icon={Eye} tone="violet" hint={`${pageSize} per page`} />
        <StatTile
          label="Latest entry"
          value={data?.entries[0]?.created_at ? relTime(data.entries[0].created_at) : "—"}
          icon={Clock}
          tone="ok"
          hint="most recent action"
        />
      </div>

      <Panel title="Audit trail" icon={ScrollText} hint={loading ? "Loading…" : `${data?.total ?? 0} entries`} bodyClassName="p-0">
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Action, detail, target or actor UID…" className="min-w-[220px] flex-1" />
          <select value={action} onChange={(e) => { setAction(e.target.value); setOffset(0); }} className={selectCls} aria-label="Action">
            <option value="all">All actions</option>
            {(data?.actions ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
          <div className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-2.5 text-primary-muted">
            <CalendarDays size={12} className="shrink-0" />
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setOffset(0); }} aria-label="From date" className="h-full bg-transparent text-[13px] text-primary outline-none" />
            <span aria-hidden className="text-slate-300">–</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setOffset(0); }} aria-label="To date" className="h-full bg-transparent text-[13px] text-primary outline-none" />
          </div>
          <Btn size="sm" variant="secondary" onClick={() => { setQ(""); setAction("all"); setFrom(""); setTo(""); setOffset(0); }}>Reset</Btn>
        </Toolbar>
        {error && (
          <div className="px-3.5 pt-3">
            <Notice tone="danger" title="Could not load audit log">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>
          </div>
        )}
        {loading && !data ? (
          <div className="p-3.5"><SkeletonList rows={7} /></div>
        ) : (data?.entries.length ?? 0) === 0 ? (
          <div className="p-3.5"><EmptyState icon={<ScrollText size={20} />} label="No audit entries" hint="Console actions are recorded automatically — this list fills up as the team works." /></div>
        ) : (
          <DataTable columns={columns} rows={data?.entries ?? []} rowKey={(row) => String(row.id)} onRowClick={setActive} density={prefs.density} />
        )}
        <div className="border-t border-slate-100 p-2.5">
          <Pagination total={data?.total ?? 0} limit={pageSize} offset={offset} onPage={setOffset} label="Entries" />
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-lg"
        title={active?.action || "Audit entry"}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <Chip tone={ACTION_TONE(active.action)}>{active.action}</Chip>}<span>{fmtDateTime(active?.created_at)}</span></div>}
      >
        {active && (
          <Panel title="Entry" bodyClassName="px-3.5 py-1">
            <Field label="Actor" value={active.actor_name || active.actor_uid} />
            <Field label="Actor UID" value={<span className="font-mono text-[12px]">{active.actor_uid}</span>} />
            <Field label="Role" value={active.actor_role} />
            <Field label="Action" value={active.action} />
            <Field label="Target type" value={active.target_type} />
            <Field label="Target" value={active.target_id} />
            <Field label="Detail" value={active.detail} />
            <Field label="When" value={fmtDateTime(active.created_at)} />
            <Field label="Entry id" value={String(active.id)} />
          </Panel>
        )}
      </Drawer>
    </div>
  );
}

function safeFirstPhoto(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && typeof parsed[0] === "string" ? parsed[0] : null;
  } catch {
    return null;
  }
}
