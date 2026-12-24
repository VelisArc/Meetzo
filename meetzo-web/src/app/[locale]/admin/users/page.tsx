"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Ban,
  Check,
  Columns3,
  Download,
  RotateCcw,
  Save,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { useConfirmAction } from "@/components/admin/confirm";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { countries as ALL_COUNTRIES } from "@/lib/countries";
import { deleteAdminUser, getAdminUsers, updateAdminUser } from "@/lib/adminApi";
import { formatProfileLocation } from "@/lib/profileLocation";
import type { UserProfile } from "@/types/profile";
import {
  Avatar,
  Btn,
  Chip,
  ConfirmButton,
  DataTable,
  Dropdown,
  EmptyState,
  LABEL,
  Modal,
  Notice,
  Pagination,
  Panel,
  SearchInput,
  Segmented,
  SelectionBar,
  SkeletonList,
  Toolbar,
  fmtDate,
  fmtDateTime,
  fmtNum,
  inputCls,
  selectCls,
  type Column,
} from "@/components/admin/ui";

const COUNTRY_SET: ReadonlySet<string> = new Set(ALL_COUNTRIES);

type StatusFilter = "all" | "active" | "dead" | "incomplete" | "banned" | "warned" | "verified" | "unverified" | "pending";
type PlanFilter = "all" | "free" | "premium" | "premium_weekly" | "premium_monthly" | "premium_yearly";
type SortKey = "newest" | "oldest" | "name" | "last_seen";

const STATUS_OPTIONS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "dead", label: "Dormant" },
  { id: "incomplete", label: "Incomplete" },
  { id: "banned", label: "Banned" },
  { id: "warned", label: "Warned" },
  { id: "verified", label: "Verified" },
  { id: "unverified", label: "Unverified" },
  { id: "pending", label: "Pending check" },
];

const PLAN_OPTIONS: Array<{ id: PlanFilter; label: string }> = [
  { id: "all", label: "All plans" },
  { id: "free", label: "Free" },
  { id: "premium", label: "Any premium" },
  { id: "premium_weekly", label: "Weekly" },
  { id: "premium_monthly", label: "Monthly" },
  { id: "premium_yearly", label: "Yearly" },
];

const COLUMN_DEFS = [
  { key: "member", label: "Member" },
  { key: "plan", label: "Plan" },
  { key: "location", label: "Location" },
  { key: "status", label: "Status" },
  { key: "joined", label: "Joined" },
  { key: "lastSeen", label: "Last seen" },
  { key: "actions", label: "Actions" },
];

export default function UsersPage() {
  return (
    <Suspense fallback={<SkeletonList rows={6} />}>
      <UsersInner />
    </Suspense>
  );
}

function UsersInner() {
  const searchParams = useSearchParams();
  const { can, prefs, updatePrefs, saveView, deleteView, toast, refreshOverview } = useAdmin();
  const confirm = useConfirmAction();

  const initialQ = searchParams?.get("q") || "";
  const initialStatus = (searchParams?.get("status") as StatusFilter) || "all";

  const [search, setSearch] = useState(initialQ);
  const [appliedQ, setAppliedQ] = useState(initialQ);
  const [status, setStatus] = useState<StatusFilter>(initialStatus);
  const [plan, setPlan] = useState<PlanFilter>("all");
  const [gender, setGender] = useState("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [offset, setOffset] = useState(0);
  const [rows, setRows] = useState<UserProfile[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [drawerUid, setDrawerUid] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState("");

  const pageSize = prefs.pageSize;
  const visibleKeys = prefs.columns.users?.length ? prefs.columns.users : COLUMN_DEFS.map((c) => c.key);
  const visibleSet = new Set(visibleKeys);

  useEffect(() => {
    const timer = setTimeout(() => {
      setAppliedQ(search.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminUsers({
        q: appliedQ || undefined,
        status,
        plan,
        gender,
        sort,
        limit: pageSize,
        offset,
      });
      setRows(data.rows);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load members");
    } finally {
      setLoading(false);
    }
  }, [appliedQ, status, plan, gender, sort, pageSize, offset]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setOffset(0); }, [pageSize]);
  useAdminRefreshSignal(load);

  const resetFilters = () => {
    setSearch("");
    setAppliedQ("");
    setStatus("all");
    setPlan("all");
    setGender("all");
    setSort("newest");
    setOffset(0);
    setSelected(new Set());
  };

  const applyView = (query: Record<string, string>) => {
    setSearch(query.q || "");
    setAppliedQ(query.q || "");
    setStatus((query.status as StatusFilter) || "all");
    setPlan((query.plan as PlanFilter) || "all");
    setGender(query.gender || "all");
    setSort((query.sort as SortKey) || "newest");
    setOffset(0);
  };

  const currentQuery = useMemo<Record<string, string>>(() => {
    const query: Record<string, string> = { status, plan, gender, sort };
    if (appliedQ) query.q = appliedQ;
    return query;
  }, [appliedQ, status, plan, gender, sort]);

  const toggleSelected = (uid: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(uid)) next.delete(uid); else next.add(uid);
      return next;
    });
  };

  const bulkModerate = async (moderationStatus: "banned" | "clear") => {
    if (selected.size === 0) return;
    setBulkBusy(true);
    let failed = 0;
    for (const uid of selected) {
      try {
        await updateAdminUser(uid, { moderationStatus });
      } catch {
        failed += 1;
      }
    }
    setBulkBusy(false);
    setSelected(new Set());
    toast(
      failed > 0
        ? `${selected.size - failed} updated, ${failed} failed`
        : `${selected.size} ${moderationStatus === "banned" ? "banned" : "unbanned"}`,
      failed > 0 ? "danger" : "ok",
    );
    await load();
    await refreshOverview();
  };

  const exportCsv = () => {
    if (!can("users.export")) {
      toast("Your role cannot export member data", "danger");
      return;
    }
    const header = ["uid", "name", "email", "plan", "verified", "moderation", "city", "country", "last_seen", "created"];
    const lines = rows.map((row) => [
      row.uid, row.fullName || "", row.email || "", row.planTier, row.verified, row.moderationStatus,
      row.city || "", row.country || "", row.lastSeenAt || "", row.createdAt,
    ]);
    const csv = [header, ...lines]
      .map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meetzo-members-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} rows`, "ok");
  };

  const allVisibleSelected = rows.length > 0 && rows.every((row) => selected.has(row.uid));

  const toggleAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current);
      if (allVisibleSelected) rows.forEach((row) => next.delete(row.uid));
      else rows.forEach((row) => next.add(row.uid));
      return next;
    });
  };

  const toggleColumn = (key: string) => {
    const next = visibleSet.has(key) ? visibleKeys.filter((k) => k !== key) : [...visibleKeys, key];
    updatePrefs({ columns: { ...prefs.columns, users: next } });
  };

  const columns: Column<UserProfile>[] = [];
  if (visibleSet.has("member")) {
    columns.push({
      key: "select",
      label: "",
      width: "34px",
      render: (row) => (
        <input
          type="checkbox"
          checked={selected.has(row.uid)}
          onChange={() => toggleSelected(row.uid)}
          onClick={(event) => event.stopPropagation()}
          className="h-3.5 w-3.5 cursor-pointer accent-slate-900"
          aria-label={`Select ${row.fullName || row.uid}`}
        />
      ),
    });
    columns.push({
      key: "member",
      label: "Member",
      render: (row) => (
        <div className="flex min-w-0 items-center gap-2">
          <Avatar size="sm" src={row.photos?.[0]} name={row.fullName} />
          <div className="min-w-0">
            <p className="max-w-[180px] truncate text-[13px] font-semibold text-primary">{row.fullName || "Unnamed"}</p>
            <p className="max-w-[180px] truncate text-[11px] text-primary-muted">{row.email || row.uid}</p>
          </div>
        </div>
      ),
    });
  }
  if (visibleSet.has("plan")) {
    columns.push({
      key: "plan",
      label: "Plan",
      render: (row) => <Chip tone={row.planTier !== "free" ? "gold" : "neutral"}>{row.planTier.replace(/_/g, " ")}</Chip>,
    });
  }
  if (visibleSet.has("location")) {
    columns.push({
      key: "location",
      label: "Location",
      render: (row) => {
        const location = formatProfileLocation(row);
        const hasLocation = Boolean(row.city || row.location);
        const bad = hasLocation && !COUNTRY_SET.has(row.country || "");
        return (
          <div className="flex items-center gap-1.5">
            <span className="max-w-[120px] truncate text-[12px] text-primary-muted">{location || "—"}</span>
            {bad && <Chip tone="warn" title={`"${row.country || "empty"}" is not a country — discovery filters skip this row`}>⚠ loc</Chip>}
          </div>
        );
      },
    });
  }
  if (visibleSet.has("status")) {
    columns.push({
      key: "status",
      label: "Status",
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {(!row.fullName?.trim() || row.fullName.trim().toLowerCase() === "new user" ||
            row.age === null || !row.gender || !row.location || !row.photos?.length) &&
            <Chip tone="warn" size="sm" dot>Incomplete</Chip>}
          <Chip tone={row.verified === "verified" ? "info" : "neutral"} size="sm" dot>{row.verified}</Chip>
          <Chip tone={row.moderationStatus === "banned" ? "danger" : row.moderationStatus === "warned" ? "warn" : "ok"} size="sm" dot>{row.moderationStatus}</Chip>
        </div>
      ),
    });
  }
  if (visibleSet.has("joined")) {
    columns.push({
      key: "joined",
      label: "Joined",
      render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{fmtDate(row.createdAt)}</span>,
    });
  }
  if (visibleSet.has("lastSeen")) {
    columns.push({
      key: "lastSeen",
      label: "Last seen",
      render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{fmtDateTime(row.lastSeenAt)}</span>,
    });
  }
  if (visibleSet.has("actions") && can("users.moderate")) {
    columns.push({
      key: "actions",
      label: "Actions",
      align: "right",
      className: "whitespace-nowrap sticky end-0 bg-surface",
      render: (row) => {
        const banned = row.moderationStatus === "banned";
        return (
          <div className="inline-flex items-center gap-1.5">
            <ConfirmButton
              size="xs"
              variant={banned ? "successSoft" : "dangerSoft"}
              icon={<Ban size={11} />}
              onConfirm={async () => {
                try {
                  await updateAdminUser(row.uid, { moderationStatus: banned ? "clear" : "banned" });
                  toast(banned ? "Account unbanned" : "Account banned", "ok");
                  await load();
                  await refreshOverview();
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Action failed", "danger");
                }
              }}
              confirmTitle={banned ? "Unban this account?" : "Ban this account?"}
              confirmDescription={banned ? "The member regains access to the app immediately." : "The member is signed out and cannot use the app until unbanned."}
              confirmDetails={[
                { label: "Member", value: row.fullName || row.email || row.uid },
                { label: "New state", value: banned ? "clear" : "banned" },
              ]}
            >
              {banned ? "Unban" : "Ban"}
            </ConfirmButton>
            <ConfirmButton
              size="xs"
              variant="danger"
              icon={<Trash2 size={11} />}
              onConfirm={async () => {
                try {
                  await deleteAdminUser(row.uid, "permanent", "admin_directory_manual_delete");
                  toast("Account permanently deleted", "ok");
                  await load();
                  await refreshOverview();
                } catch (err) {
                  toast(err instanceof Error ? err.message : "Delete failed", "danger");
                }
              }}
              confirmTitle="Permanently delete this account?"
              confirmDescription="Immediately erases profile, photos, matches, messages, and sessions. Cannot be undone."
              confirmDetails={[
                { label: "Member", value: row.fullName || row.email || row.uid },
                { label: "UID", value: row.uid },
              ]}
              confirmLabel="Delete permanently"
            >
              Delete
            </ConfirmButton>
          </div>
        );
      },
    });
  }

  const savedViews = prefs.savedViews.filter((view) => view.page === "users");

  return (
    <div className="space-y-5">
      <Panel
        title="Member directory"
        icon={Users}
        hint={loading ? "Loading members…" : `${fmtNum(total)} matching members`}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <Dropdown label={<><Columns3 size={12} /> Columns</>}>
              {COLUMN_DEFS.map((column) => (
                <label key={column.key} className="flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-[13px] text-primary hover:bg-slate-100">
                  <input
                    type="checkbox"
                    checked={visibleSet.has(column.key)}
                    onChange={() => toggleColumn(column.key)}
                    className="h-3.5 w-3.5 accent-slate-900"
                  />
                  {column.label}
                </label>
              ))}
            </Dropdown>
            <Btn size="sm" variant="secondary" icon={<Save size={12} />} onClick={() => setSaveOpen(true)}>Save view</Btn>
            {can("users.export") && (
              <Btn size="sm" variant="secondary" icon={<Download size={12} />} onClick={exportCsv}>CSV</Btn>
            )}
          </div>
        }
        bodyClassName="p-0"
      >
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Name, email, city, country or UID…" className="min-w-[160px] flex-1" />
          <select value={sort} onChange={(e) => { setSort(e.target.value as SortKey); setOffset(0); }} className={selectCls} aria-label="Sort">
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="last_seen">Recently active</option>
          </select>
          <select value={gender} onChange={(e) => { setGender(e.target.value); setOffset(0); }} className={selectCls} aria-label="Gender">
            <option value="all">All genders</option>
            <option value="woman">Women</option>
            <option value="man">Men</option>
            <option value="other">Other</option>
          </select>
          <select value={plan} onChange={(e) => { setPlan(e.target.value as PlanFilter); setOffset(0); }} className={selectCls} aria-label="Plan">
            {PLAN_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
          </select>
          <select
            value={String(pageSize)}
            onChange={(e) => updatePrefs({ pageSize: Number(e.target.value) })}
            className={selectCls}
            aria-label="Page size"
          >
            {[25, 50, 100, 200].map((size) => <option key={size} value={size}>{size} / page</option>)}
          </select>
          <Btn size="sm" variant="ghost" icon={<RotateCcw size={12} />} onClick={resetFilters}>Reset</Btn>
        </Toolbar>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 bg-surface-muted/40 px-3.5 py-2.5">
          <Segmented value={status} options={STATUS_OPTIONS} onChange={(next) => { setStatus(next); setOffset(0); }} />
          {savedViews.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">Saved views</span>
              {savedViews.map((view) => (
                <span key={view.id} className="rounded-lg inline-flex items-center gap-1 border border-slate-200 bg-surface px-2 py-1 text-[12px] font-semibold text-primary">
                  <button type="button" onClick={() => applyView(view.query)} className="hover:text-slate-700">{view.name}</button>
                  <button type="button" onClick={() => deleteView(view.id)} className="text-slate-400 hover:text-rose-600" aria-label={`Delete ${view.name}`}>
                    <X size={10} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {selected.size === 0 && rows.length > 0 && (
            <button type="button" onClick={toggleAllVisible} className="ml-auto shrink-0 text-[12px] font-semibold text-slate-400 hover:text-primary">
              {allVisibleSelected ? "Deselect page" : `Select all ${rows.length} on this page`}
            </button>
          )}
        </div>

        {selected.size > 0 && (
          <div className="px-3.5 pt-3">
            <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
              {can("users.moderate") && (
                <>
                  <ConfirmButton
                    variant="dangerSoft"
                    icon={<Ban size={11} />}
                    disabled={bulkBusy}
                    onConfirm={() => void bulkModerate("banned")}
                    confirmTitle={`Ban ${selected.size} selected members?`}
                    confirmDescription="Every selected account loses access immediately."
                    confirmDetails={[{ label: "Selected", value: `${selected.size} members` }, { label: "New state", value: "banned" }]}
                  >
                    Ban selected
                  </ConfirmButton>
                  <Btn
                    size="xs"
                    variant="successSoft"
                    icon={<Check size={11} />}
                    disabled={bulkBusy}
                    onClick={async () => {
                      const ok = await confirm({
                        title: `Unban ${selected.size} selected members?`,
                        description: "Every selected account regains access immediately.",
                        details: [{ label: "Selected", value: `${selected.size} members` }, { label: "New state", value: "clear" }],
                        confirmLabel: `Yes, unban ${selected.size}`,
                        tone: "success",
                      });
                      if (ok) void bulkModerate("clear");
                    }}
                  >
                    Unban selected
                  </Btn>
                  <ConfirmButton
                    variant="danger"
                    icon={<Trash2 size={11} />}
                    disabled={bulkBusy}
                    onConfirm={async () => {
                      const uids = [...selected];
                      setBulkBusy(true);
                      try {
                        let okCount = 0;
                        for (const targetUid of uids) {
                          await deleteAdminUser(targetUid, "permanent", "admin_bulk_manual_delete");
                          okCount++;
                        }
                        toast(`Permanently deleted ${okCount} account(s)`, "ok");
                        setSelected(new Set());
                        await load();
                        await refreshOverview();
                      } catch (err) {
                        toast(err instanceof Error ? err.message : "Bulk delete failed", "danger");
                      } finally {
                        setBulkBusy(false);
                      }
                    }}
                    confirmTitle={`Permanently delete ${selected.size} account(s)?`}
                    confirmDescription="Immediately erases every selected member profile, media, matches, messages, and sessions. This cannot be undone."
                    confirmDetails={[{ label: "Selected", value: `${selected.size} accounts` }]}
                    confirmLabel="Yes, delete permanently"
                  >
                    Delete selected
                  </ConfirmButton>
                </>
              )}
            </SelectionBar>
          </div>
        )}

        {error && (
          <div className="px-3.5 pt-3">
            <Notice tone="danger" title="Could not load members">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>
          </div>
        )}

        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={6} /></div>
        ) : rows.length === 0 ? (
          <div className="p-3.5">
            <EmptyState icon={<Users size={20} />} label="No members match" hint="Try a different search term or filter combination." action={<Btn size="sm" variant="secondary" icon={<RotateCcw size={12} />} onClick={resetFilters}>Reset filters</Btn>} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            density={prefs.density}
            rowKey={(row) => row.uid}
            onRowClick={(row) => setDrawerUid(row.uid)}
          />
        )}

        <div className="border-t border-slate-100 p-2.5">
          <Pagination total={total} limit={pageSize} offset={offset} onPage={setOffset} label="Members" />
        </div>
      </Panel>

      <UserDrawer
        uid={drawerUid}
        onClose={() => setDrawerUid(null)}
        canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")}
        onChanged={() => { void load(); void refreshOverview(); }}
      />

      <Modal
        open={saveOpen}
        onClose={() => setSaveOpen(false)}
        title="Save this view"
        footer={
          <div className="flex justify-end gap-2">
            <Btn size="sm" variant="ghost" onClick={() => setSaveOpen(false)}>Cancel</Btn>
            <Btn
              size="sm"
              variant="primary"
              icon={<Save size={12} />}
              disabled={!viewName.trim()}
              onClick={() => {
                saveView("users", viewName, currentQuery);
                setViewName("");
                setSaveOpen(false);
                toast("View saved", "ok");
              }}
            >
              Save view
            </Btn>
          </div>
        }
      >
        <label className={`mb-1 block ${LABEL}`}>Name</label>
        <input
          autoFocus
          value={viewName}
          onChange={(e) => setViewName(e.target.value)}
          placeholder="e.g. Dormant premium members"
          className={inputCls}
        />
        <p className="mt-2 text-[12px] leading-relaxed text-primary-muted">
          Saves the current search, status, plan, gender and sort in this browser. Columns and page size are already personal.
        </p>
      </Modal>

    </div>
  );
}
