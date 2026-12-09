"use client";

// Premium economics — revenue metrics and the payment ledger.
//
// Previously a mock. Now it reads the recorded revenue metrics (per metric
// type, newest first) beside the payment ledger the API already serves, so
// an operator sees what members actually paid rather than a slide.

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeIndianRupee,
  CreditCard,
  Crown,
  LineChart,
  Receipt,
  RefreshCw,
  Undo2,
} from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import {
  Btn as _Btn,
  Chip,
  DataTable,
  EmptyState,
  Notice,
  Panel,
  SkeletonPage,
  StatTile,
  Tabs,
  fmtDate,
  fmtMoney,
  fmtNum,
} from "@/components/admin/ui";
import {
  getAdminPayments,
  getAdminRevenueMetrics,
  getAdminRefundRequests,
} from "@/lib/adminApi";
import type { AdminPaymentsPayload, PaymentRow } from "@/components/admin/types";

type Row = Record<string, unknown>;
const str = (value: unknown): string => (typeof value === "string" ? value : value == null ? "" : String(value));
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : Number(value) || 0);

export default function PremiumSuperPage() {
  const { toast: _toast } = useAdmin();
  const [tab, setTab] = useState<"revenue" | "payments" | "refunds">("revenue");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revenue, setRevenue] = useState<Row[]>([]);
  const [payments, setPayments] = useState<AdminPaymentsPayload | null>(null);
  const [refunds, setRefunds] = useState<Row[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [revenuePayload, paymentPayload, refundPayload] = await Promise.all([
        getAdminRevenueMetrics({ limit: 200 }),
        getAdminPayments({}),
        getAdminRefundRequests().catch(() => ({ items: [], total: 0 })),
      ]);
      setRevenue((revenuePayload.metrics || []) as unknown as Row[]);
      setPayments(paymentPayload);
      const refundBody = refundPayload as unknown as { items?: Row[] };
      setRefunds(refundBody.items || []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load revenue data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const revenueByType = useMemo(() => {
    const map = new Map<string, { total: number; rows: Row[] }>();
    for (const row of revenue) {
      const type = str(row.metric_type) || "unknown";
      const entry = map.get(type) || { total: 0, rows: [] };
      entry.total += num(row.value);
      entry.rows.push(row);
      map.set(type, entry);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [revenue]);

  if (loading) return <SkeletonPage />;

  const refundOpen = refunds.filter((row) => {
    const status = str(row.status);
    return status === "pending" || status === "requested" || status === "open";
  }).length;

  return (
    <div className="space-y-6">
      {error && <Notice tone="danger" title="Revenue data unavailable">{error}</Notice>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Total revenue" value={fmtMoney(payments?.totalRevenue ?? 0)} icon={BadgeIndianRupee} tone="ok"
          hint={`${fmtNum(payments?.totalPayments ?? 0)} payments all time`} />
        <StatTile label="This month" value={fmtMoney(payments?.monthRevenue ?? 0)} icon={LineChart}
          hint={`${fmtNum(payments?.monthPayments ?? 0)} payments`} />
        <StatTile label="Refunded" value={fmtMoney(payments?.refundedTotal ?? 0)} icon={Undo2} tone={num(payments?.refundedTotal) > 0 ? "warn" : "ok"}
          hint={`${fmtNum(payments?.refundCount ?? 0)} refunds · ${refundOpen} open requests`} />
        <StatTile label="Recorded revenue series" value={fmtNum(revenue.length)} icon={Receipt}
          hint={revenueByType.map(([type]) => type).slice(0, 3).join(", ") || "no series recorded"} />
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: "revenue", label: "Revenue metrics", count: revenue.length },
          { id: "payments", label: "Payments", count: payments?.recent?.length ?? 0 },
          { id: "refunds", label: "Refund requests", count: refunds.length },
        ]}
      />

      {tab === "revenue" && (
        <Panel title="Recorded revenue metrics" icon={LineChart} hint="Daily series by metric type, newest first">
          {revenue.length === 0 ? (
            <EmptyState icon={<LineChart size={18} />} label="No revenue series recorded" hint="The API records a revenue series per day once payments flow through the verified webhook." />
          ) : (
            <DataTable
              rows={revenue.slice(0, 40)}
              rowKey={(row) => String(row.id ?? `${row.metric_type}-${row.date}`)}
              columns={[
                { key: "date", label: "Date", render: (row) => fmtDate(str(row.date) || null) },
                { key: "type", label: "Metric", render: (row) => <span className="font-mono text-[11px]">{str(row.metric_type)}</span> },
                { key: "value", label: "Value", align: "right", render: (row) => fmtMoney(num(row.value)) },
                { key: "dimension", label: "Dimension", render: (row) => (
                  <span className="font-mono text-[10px] text-slate-500">{row.dimension ? JSON.stringify(row.dimension) : "—"}</span>
                ) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "payments" && (
        <Panel title="Recent payments" icon={CreditCard}>
          {(payments?.recent || []).length === 0 ? (
            <EmptyState icon={<CreditCard size={18} />} label="No payments recorded" hint="Verified gateway payments appear here within seconds." />
          ) : (
            <DataTable
              rows={(payments?.recent || []).slice(0, 30)}
              rowKey={(row) => String(row.id ?? Math.random())}
              columns={[
                { key: "member", label: "Member", render: (row: PaymentRow) => <span className="font-medium">{String(row.uid ?? "").slice(0, 10) || "—"}</span> },
                { key: "plan", label: "Plan", render: (row: PaymentRow) => {
                  const plan = row.plan_name;
                  return typeof plan === "string" ? <Chip label={plan} variant="gold" /> : <Chip label={String(plan ?? "—")} variant="neutral" />;
                } },
                { key: "amount", label: "Amount", align: "right", render: (row: PaymentRow) => fmtMoney(num((row as unknown as Row).amount_paise ?? (row as unknown as Row).amount)) },
                { key: "status", label: "Status", render: (row: PaymentRow) => <Chip label={String(row.status ?? "—")} variant={row.status === "captured" ? "ok" : "neutral"} /> },
                { key: "at", label: "At", render: (row: PaymentRow) => fmtDate(str(row.created_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      {tab === "refunds" && (
        <Panel title="Refund requests" icon={Undo2} hint="Decisions live on the Refund requests console">
          {refunds.length === 0 ? (
            <EmptyState icon={<Undo2 size={18} />} label="No refund requests" hint="Members have not asked for money back." />
          ) : (
            <DataTable
              rows={refunds.slice(0, 30)}
              rowKey={(row) => String(row.id ?? Math.random())}
              columns={[
                { key: "member", label: "Member", render: (row) => <span className="font-medium">{str(row.full_name) || str(row.uid).slice(0, 10)}</span> },
                { key: "reason", label: "Reason", width: "35%", render: (row) => <span className="line-clamp-2">{str(row.reason)}</span> },
                { key: "amount", label: "Amount", align: "right", render: (row) => fmtMoney(num(row.amount_paise ?? row.amount)) },
                { key: "status", label: "Status", render: (row) => <Chip label={str(row.status)} variant={str(row.status) === "approved" ? "ok" : "neutral"} /> },
                { key: "at", label: "Requested", render: (row) => fmtDate(str(row.created_at) || null) },
              ]}
            />
          )}
        </Panel>
      )}

      <Panel title="Premium entitlements" icon={Crown}>
        <ul className="space-y-1.5 text-[13px] text-slate-600">
          <li className="flex gap-2"><RefreshCw size={13} className="mt-1 shrink-0 text-slate-400" /> Revenue series complement the payment ledger: the ledger answers “who paid”, the series answers “how much per day”.</li>
          <li className="flex gap-2"><RefreshCw size={13} className="mt-1 shrink-0 text-slate-400" /> A captured payment writes both rows from the verified webhook — a mismatch between them means a webhook was missed.</li>
          <li className="flex gap-2"><RefreshCw size={13} className="mt-1 shrink-0 text-slate-400" /> Refund decisions grant or claw back the same entitlement term; approve from Refund requests so the audit trail stays in one place.</li>
        </ul>
      </Panel>
    </div>
  );
}