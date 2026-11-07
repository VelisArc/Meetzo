"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CreditCard, Download, Eye, IndianRupee, TrendingUp, Wallet } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { getAdminPayments } from "@/lib/adminApi";
import { PLANS } from "@/lib/plans";
import type { AdminPaymentsPayload, PaymentRow } from "@/components/admin/types";
import {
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
  StatusChip,
  Toolbar,
  fmtDateTime,
  fmtMoney,
  selectCls,
  type Column,
} from "@/components/admin/ui";

export default function PaymentsPage() {
  const { can, toast, prefs } = useAdmin();
  const [data, setData] = useState<AdminPaymentsPayload | null>(null);
  const [status, setStatus] = useState("all");
  const [plan, setPlan] = useState("all");
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<PaymentRow | null>(null);
  const [userUid, setUserUid] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setApplied(search.trim()); setOffset(0); }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  const pageSize = prefs.pageSize;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getAdminPayments({
        status, plan, q: applied || undefined, from: from || undefined, to: to || undefined,
        limit: pageSize, offset,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load payments");
    } finally {
      setLoading(false);
    }
  }, [status, plan, applied, from, to, pageSize, offset]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const exportCsv = () => {
    if (!can("payments.export")) {
      toast("Your role cannot export payment data", "danger");
      return;
    }
    const rows = data?.recent ?? [];
    const header = ["id", "uid", "provider", "order_id", "payment_id", "plan", "amount_paise", "currency", "status", "created", "paid"];
    const lines = rows.map((row) => [
      row.id, row.uid, row.provider || "unknown", row.order_id || "", row.rzp_payment_id || "", row.plan_id || "",
      row.amount, row.currency || "INR", row.status, row.created_at, row.paid_at || "",
    ]);
    const csv = [header, ...lines].map((line) => line.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `meetzo-payments-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${rows.length} payments`, "ok");
  };

  const columns: Column<PaymentRow>[] = [
    {
      key: "member",
      label: "Member",
      width: "22%",
      render: (row) => <span className="font-mono text-[13px] font-medium text-primary">{row.uid}</span>,
    },
    {
      key: "plan",
      label: "Plan",
      width: "18%",
      render: (row) => <span className="text-[13px] text-primary">{row.plan_name || row.plan_id || "—"}</span>,
    },
    {
      key: "amount",
      label: "Amount",
      width: "110px",
      align: "right",
      render: (row) => <span className="text-[13px] font-semibold tabular-nums text-primary">{fmtMoney(row.amount)}</span>,
    },
    { key: "status", label: "Status", width: "110px", render: (row) => <StatusChip status={row.status} /> },
    { key: "created", label: "Created", width: "150px", render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{fmtDateTime(row.created_at)}</span> },
    { key: "paid", label: "Paid", width: "150px", render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{fmtDateTime(row.paid_at)}</span> },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (row) => <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={(event) => { event.stopPropagation(); setActive(row); }}>Open</Btn>,
    },
  ];

  const plans = PLANS.map((entry) => ({ id: entry.id, label: `${entry.label} · ${entry.price}` }));

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatTile label="Revenue · all time" value={data ? fmtMoney(data.totalRevenue) : "—"} icon={IndianRupee} tone="ok" hint={`${data?.totalPayments ?? 0} captured payments`} />
        <StatTile label="Revenue · this month" value={data ? fmtMoney(data.monthRevenue) : "—"} icon={TrendingUp} tone="gold" hint={`${data?.monthPayments ?? 0} payments`} />
        <StatTile label="Filtered revenue" value={data ? fmtMoney(data.filteredRevenue) : "—"} icon={Wallet} tone="info" hint={`${data?.filteredCount ?? 0} matching rows`} />
        <StatTile
          label="Average payment"
          value={data && data.totalPayments > 0 ? fmtMoney(Math.round(data.totalRevenue / data.totalPayments)) : "—"}
          icon={CreditCard}
          tone="neutral"
          hint="per captured payment"
        />
      </div>

      <Panel title="Payment ledger" icon={CreditCard} hint={loading ? "Loading…" : `${data?.filteredCount ?? 0} matching payments`} bodyClassName="p-0">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="UID, order, payment or plan…" className="min-w-[220px] flex-1" />
          <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} className={selectCls} aria-label="Status">
            <option value="all">All statuses</option>
            <option value="captured">Captured</option>
            <option value="authorized">Authorized</option>
            <option value="created">Created</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
          <select value={plan} onChange={(e) => { setPlan(e.target.value); setOffset(0); }} className={selectCls} aria-label="Plan">
            <option value="all">All plans</option>
            {plans.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
          <div className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-surface px-2.5 text-primary-muted">
            <CalendarDays size={12} className="shrink-0" />
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setOffset(0); }} aria-label="From date" className="h-full bg-transparent text-[13px] text-primary outline-none" />
            <span aria-hidden className="text-slate-300">–</span>
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setOffset(0); }} aria-label="To date" className="h-full bg-transparent text-[13px] text-primary outline-none" />
          </div>
          {can("payments.export") && <Btn size="sm" variant="secondary" icon={<Download size={12} />} onClick={exportCsv}>CSV</Btn>}
        </Toolbar>
        {error && (
          <div className="px-3.5 pt-3">
            <Notice tone="danger" title="Could not load payments">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>
          </div>
        )}
        {loading && !data ? (
          <div className="p-3.5"><SkeletonList rows={6} /></div>
        ) : (data?.recent.length ?? 0) === 0 ? (
          <div className="p-3.5"><EmptyState icon={<Wallet size={20} />} label="No payments match" hint="Try a different status, plan or date range." /></div>
        ) : (
          <DataTable columns={columns} rows={data?.recent ?? []} rowKey={(row) => row.id} onRowClick={setActive} density={prefs.density} />
        )}
        <div className="border-t border-slate-100 p-2.5">
          <Pagination total={data?.filteredCount ?? 0} limit={pageSize} offset={offset} onPage={setOffset} label="Payments" />
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-lg"
        title={active ? fmtMoney(active.amount) : "Payment"}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <StatusChip status={active.status} />}<span>{fmtDateTime(active?.created_at)}</span></div>}
        header={
          active ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Btn size="xs" variant="secondary" onClick={() => setUserUid(active.uid)}>Open member</Btn>
              <Chip tone="neutral">{active.currency || "INR"}</Chip>
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-5">
            <Panel title="Transaction" bodyClassName="px-3.5 py-1">
              <Field label="Payment id" value={<span className="font-mono text-[12px]">{active.id}</span>} />
              <Field label="Provider" value={active.provider || "Razorpay"} />
              <Field label="Order id" value={active.order_id} />
              <Field label="Provider payment" value={active.rzp_payment_id} />
              <Field label="Plan id" value={active.plan_id} />
              <Field label="Plan name" value={active.plan_name} />
              <Field label="Amount" value={fmtMoney(active.amount)} />
              <Field label="Status" value={<StatusChip status={active.status} />} />
              <Field label="Created" value={fmtDateTime(active.created_at)} />
              <Field label="Paid" value={fmtDateTime(active.paid_at)} />
              <Field label="Member UID" value={<span className="font-mono text-[12px]">{active.uid}</span>} />
            </Panel>
            <Notice tone="info" title={`Settled by ${active.provider || "Razorpay"}`}>
              This ledger is read-only. Refunds are handled by the payment provider and appear here as a new status on the next sync.
            </Notice>
          </div>
        )}
      </Drawer>

      <UserDrawer uid={userUid} onClose={() => setUserUid(null)} canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")} />
    </div>
  );
}
