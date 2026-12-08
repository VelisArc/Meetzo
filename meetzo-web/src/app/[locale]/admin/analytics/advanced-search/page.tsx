"use client";

// Member search — every filter the members API accepts, in one surface.
//
// The members console (/admin/users) is built for triage: search, inspect,
// moderate. This page is built for slicing: narrow the whole community by
// status, plan, gender and country, page through the result and hand the
// operator a CSV of exactly what they are looking at. It reads the same
// /api/admin/users route and adds no server surface.

import { useCallback, useEffect, useState } from "react";
import { Download, Search, SlidersHorizontal, UserSearch } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn,
  Chip,
  DataTable,
  EmptyState,
  Notice,
  Pagination,
  Panel,
  SearchInput,
  SkeletonPage,
  StatTile,
  Toolbar,
  fmtDate,
  fmtNum,
  relTime,
} from "@/components/admin/ui";
import { getAdminUsers, type UserQuery } from "@/lib/adminApi";
import type { AdminUserRow } from "@/components/admin/types";

const STATUS_OPTIONS = ["", "active", "banned", "deleted", "incomplete"];
const GENDER_OPTIONS = ["", "male", "female", "nonbinary"];
const PLAN_OPTIONS = ["", "free", "premium"];
const SORT_OPTIONS = [
  { value: "created_at:desc", label: "Newest first" },
  { value: "created_at:asc", label: "Oldest first" },
  { value: "last_seen_at:desc", label: "Recently active" },
  { value: "full_name:asc", label: "Name A–Z" },
];
const PAGE_SIZE = 25;

function csvEscape(value: unknown): string {
  const text = value == null ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export default function AdvancedSearchPage() {
  const { toast } = useAdmin();
  const [query, setQuery] = useState<UserQuery>({ limit: PAGE_SIZE, offset: 0, sort: "created_at:desc" });
  const [draft, setDraft] = useState<UserQuery>({ q: "", status: "", gender: "", plan: "", country: "" });
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const payload = await getAdminUsers(query);
      // The members endpoint selects raw profile columns (snake_case), while
      // the shared client profile type is the camelCase render shape. The page
      // renders the admin columns, so narrow the payload to the admin row type
      // here instead of weakening the shared type for every other console.
      setRows(Array.isArray(payload.rows) ? (payload.rows as unknown as AdminUserRow[]) : []);
      setTotal(Number(payload.total) || 0);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Search failed");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  function applyFilters() {
    setQuery((current) => ({ ...current, offset: 0, limit: PAGE_SIZE, ...draft }));
  }

  function resetFilters() {
    const cleared: UserQuery = { q: "", status: "", gender: "", plan: "", country: "" };
    setDraft(cleared);
    setQuery((current) => ({ ...current, offset: 0, ...cleared }));
  }

  function exportCsv() {
    const header = ["uid", "full_name", "email", "gender", "country", "city", "status", "plan", "premium_expires_at", "created_at", "last_seen_at"];
    const lines = rows.map((row) => [
      row.uid, row.full_name, row.email, row.gender, row.country, row.city,
      row.moderation_status, row.plan_tier, row.premium_expires_at, row.created_at, row.last_seen_at,
    ].map(csvEscape).join(","));
    const blob = new Blob([[header.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `meetzo-members-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} rows`, "ok");
  }

  const page = Math.floor((query.offset ?? 0) / PAGE_SIZE) + 1;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (loading && rows.length === 0) return <SkeletonPage />;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Search failed">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <StatTile label="Matching members" value={fmtNum(total)} icon={UserSearch} tone="info" hint={`${rows.length} rows on this page`} />
        <StatTile label="Active filters" value={fmtNum(Object.values(draft).filter(Boolean).length)} icon={SlidersHorizontal} hint="status · gender · plan · country · text" />
        <StatTile label="Page" value={`${page}/${pageCount}`} icon={Search} hint={`${PAGE_SIZE} per page`} />
      </div>

      <Panel title="Filters" icon={SlidersHorizontal}>
        <Toolbar>
          <SearchInput
            value={draft.q ?? ""}
            onChange={(value) => setDraft((current) => ({ ...current, q: value }))}
            placeholder="Name, email or uid"
          />
          <select aria-label="Status" className="h-9 border border-slate-300 px-2 text-[13px]" value={draft.status ?? ""}
            onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value }))}>
            {STATUS_OPTIONS.map((option) => <option key={option} value={option}>{option || "Any status"}</option>)}
          </select>
          <select aria-label="Gender" className="h-9 border border-slate-300 px-2 text-[13px]" value={draft.gender ?? ""}
            onChange={(event) => setDraft((current) => ({ ...current, gender: event.target.value }))}>
            {GENDER_OPTIONS.map((option) => <option key={option} value={option}>{option || "Any gender"}</option>)}
          </select>
          <select aria-label="Plan" className="h-9 border border-slate-300 px-2 text-[13px]" value={draft.plan ?? ""}
            onChange={(event) => setDraft((current) => ({ ...current, plan: event.target.value }))}>
            {PLAN_OPTIONS.map((option) => <option key={option} value={option}>{option || "Any plan"}</option>)}
          </select>
          <input aria-label="Country" className="h-9 w-36 border border-slate-300 px-2 text-[13px]" placeholder="Country" value={draft.country ?? ""}
            onChange={(event) => setDraft((current) => ({ ...current, country: event.target.value }))} />
          <select aria-label="Sort" className="h-9 border border-slate-300 px-2 text-[13px]" value={query.sort ?? "created_at:desc"}
            onChange={(event) => setQuery((current) => ({ ...current, sort: event.target.value, offset: 0 }))}>
            {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <Btn variant="primary" onClick={applyFilters}>Apply</Btn>
          <Btn variant="ghost" onClick={resetFilters}>Reset</Btn>
          <Btn variant="secondary" icon={<Download size={13} />} disabled={rows.length === 0} onClick={exportCsv}>Export CSV</Btn>
        </Toolbar>
      </Panel>

      <Panel title="Members" icon={UserSearch} hint={`${fmtNum(total)} members match · page ${page} of ${pageCount}`}>
        {rows.length === 0 ? (
          <EmptyState icon={<UserSearch size={18} />} label="No members match these filters" hint="Widen the filters or clear the text query." />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(row) => row.uid}
            columns={[
              { key: "name", label: "Member", render: (row) => (
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{row.full_name || "—"}</p>
                  <p className="truncate font-mono text-[10px] text-slate-400">{row.uid}</p>
                </div>
              ) },
              { key: "email", label: "Email", render: (row) => <span className="text-slate-600">{row.email || "—"}</span> },
              { key: "location", label: "Location", render: (row) => (
                <span className="text-slate-600">{[row.city, row.country].filter(Boolean).join(", ") || "—"}</span>
              ) },
              { key: "plan", label: "Plan", render: (row) => (
                row.plan_tier && row.plan_tier !== "free"
                  ? <Chip label={row.premium_expires_at ? `${row.plan_tier} · ${fmtDate(row.premium_expires_at)}` : String(row.plan_tier)} variant="gold" />
                  : <Chip label="free" variant="neutral" />
              ) },
              { key: "status", label: "Status", render: (row) => <Chip label={String(row.moderation_status ?? row.status ?? "—")} variant={row.moderation_status === "banned" ? "danger" : row.moderation_status === "active" ? "ok" : "neutral"} /> },
              { key: "joined", label: "Joined", render: (row) => fmtDate(row.created_at ?? null) },
              { key: "seen", label: "Last seen", render: (row) => relTime(row.last_seen_at ?? null) },
            ]}
          />
        )}
        {pageCount > 1 && (
          <Pagination
            total={total}
            limit={PAGE_SIZE}
            offset={query.offset ?? 0}
            onPage={(offset) => setQuery((current) => ({ ...current, offset, limit: PAGE_SIZE }))}
          />
        )}
      </Panel>
    </div>
  );
}