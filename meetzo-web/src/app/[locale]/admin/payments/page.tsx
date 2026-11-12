"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CreditCard, Download, Eye, IndianRupee, RotateCcw, ShieldX, TrendingUp, Wallet } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { getAdminPayments, issueAdminRefund, revokeAdminPayment, AdminApiError } from "@/lib/adminApi";
import { PLANS } from "@/lib/plans";
import type { AdminPaymentsPayload, PaymentRow } from "@/components/admin/types";
import {
  Btn,
  Chip,
  ConfirmButton,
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
  const [refundAmount, setRefundAmount] = useState("");
  const [refundReason, setRefundReason] = useState("");
  const [revokeMode, setRevokeMode] = useState<"auto" | "always" | "never">("auto");
  const [revokeForce, setRevokeForce] = useState(false);
  const [busy, setBusy] = useState(false);

  const activeRefunded = active?.refundedAmount ?? 0;
  const activeRemaining = active && active.amount > 0 ? Math.max(0, active.amount - activeRefunded) : 0;
  const activeRevoked = Number(active?.entitlement_revoked) === 1;
  const activePlan = active?.plan_id ? PLANS.find((entry) => entry.id === active.plan_id) : undefined;
  const activeIsSubscription = activePlan?.type === "subscription";

  // Reset the refund form whenever another row is opened and prefill the
  // amount with everything that is still refundable. The effect reads these
  // three primitives rather than the `active` object, so it never closes over
  // a stale row and it does not fire when an unrelated field of the row
  // changes identity.
  const activeId = active?.id;
  const activeAmount = active?.amount ?? 0;
  const activeRefundedAmount = active?.refundedAmount ?? 0;

  useEffect(() => {
    setRefundReason("");
    setRevokeMode("auto");
    setRevokeForce(false);
    setRefundAmount(activeAmount > 0 ? (Math.max(0, activeAmount - activeRefundedAmount) / 100).toFixed(2) : "");
  }, [activeId, activeAmount, activeRefundedAmount]);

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

  const applyPaymentMutation = (paymentId: string, patch: Partial<PaymentRow>) => {
    setData((prev) => prev ? {
      ...prev,
      recent: prev.recent.map((row) => (row.id === paymentId ? { ...row, ...patch } : row)),
    } : prev);
    setActive((prev) => (prev && prev.id === paymentId ? { ...prev, ...patch } : prev));
  };

  const submitRefund = async () => {
    if (!active || busy) return;
    const amountPaise = Math.round(Number(refundAmount) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      toast("Enter a valid refund amount", "danger");
      return;
    }
    if (amountPaise > activeRemaining) {
      toast(`Only ${fmtMoney(activeRemaining)} is still refundable`, "danger");
      return;
    }
    setBusy(true);
    try {
      const result = await issueAdminRefund({
        paymentRowId: active.id,
        amount: amountPaise,
        reason: refundReason.trim() || undefined,
        revoke: revokeMode,
      });
      applyPaymentMutation(active.id, {
        status: result.fullyRefunded ? "refunded" : "partially_refunded",
        refundedAmount: result.refundedTotal,
        entitlement_revoked: result.entitlementRevoked ? 1 : 0,
      });
      toast(`Refunded ${fmtMoney(result.refundedAmount)} · ${result.revokedSummary}`, "ok");
      void load();
    } catch (err) {
      toast(err instanceof AdminApiError ? err.message : "Refund failed", "danger");
    } finally {
      setBusy(false);
    }
  };

  const submitRevoke = async () => {
    if (!active || busy) return;
    setBusy(true);
    try {
      const result = await revokeAdminPayment({ paymentRowId: active.id, force: revokeForce });
      applyPaymentMutation(active.id, { entitlement_revoked: result.entitlementRevoked ? 1 : 0 });
      toast(result.revokedSummary || "Purchase revoked", "ok");
      void load();
    } catch (err) {
      toast(err instanceof AdminApiError ? err.message : "Could not revoke purchase", "danger");
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    if (!can("payments.export")) {
      toast("Your role cannot export payment data", "danger");
      return;
    }
    const rows = data?.recent ?? [];
    const header = ["id", "uid", "provider", "order_id", "payment_id", "plan", "amount_paise", "currency", "status", "created", "paid", "refund_of", "refund_reason", "refunded_paise", "entitlement_revoked"];
    const lines = rows.map((row) => [
      row.id, row.uid, row.provider || "unknown", row.order_id || "", row.rzp_payment_id || "", row.plan_id || "",
      row.amount, row.currency || "INR", row.status, row.created_at, row.paid_at || "",
      row.refund_of || "", row.refund_reason || "", row.refundedAmount ?? 0, row.entitlement_revoked ?? 0,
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
      width: "120px",
      align: "right",
      render: (row) => (
        <span className="text-[13px] font-semibold tabular-nums text-primary">
          {fmtMoney(row.amount)}
          {(row.refundedAmount ?? 0) > 0 && (
            <span className="block text-[10px] font-normal text-rose-500">−{fmtMoney(row.refundedAmount ?? 0)} refunded</span>
          )}
        </span>
      ),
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

  const revokeLabel = revokeMode === "auto"
    ? "Auto — full subscription refund / any consumable pack"
    : revokeMode === "always"
      ? "Always — even if another plan is active now"
      : "Never — money back, keep access";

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

      <Panel title="Payment ledger" icon={CreditCard} hint={loading ? "Loading…" : `${data?.filteredCount ?? 0} matching payments${(data?.refundCount ?? 0) > 0 ? ` · ${fmtMoney(data?.refundedTotal ?? 0)} refunded (${data?.refundCount})` : ""}`} bodyClassName="p-0">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="UID, order, payment or plan…" className="min-w-[220px] flex-1" />
          <select value={status} onChange={(e) => { setStatus(e.target.value); setOffset(0); }} className={selectCls} aria-label="Status">
            <option value="all">All statuses</option>
            <option value="captured">Captured</option>
            <option value="authorized">Authorized</option>
            <option value="created">Created</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            <option value="partially_refunded">Partially refunded</option>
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
              {active.amount > 0 && (activeRevoked
                ? <Chip tone="ok">Access revoked</Chip>
                : <Chip tone="warn">Access granted</Chip>)}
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
              {active.amount > 0 && activeRefunded > 0 && (
                <Field label="Refunded" value={<span className="font-semibold text-rose-600">−{fmtMoney(activeRefunded)} · {fmtMoney(activeRemaining)} still refundable</span>} />
              )}
              {active.refund_of && (
                <Field label="Refund of" value={<span className="font-mono text-[12px]">{active.refund_of}</span>} />
              )}
              {active.refund_reason && <Field label="Refund reason" value={active.refund_reason} />}
              <Field label="Status" value={<StatusChip status={active.status} />} />
              {active.amount > 0 && (
                <Field label="Purchased access" value={activeRevoked
                  ? <Chip tone="ok">Revoked — taken back</Chip>
                  : <Chip tone="warn">Still granted to the member</Chip>} />
              )}
              <Field label="Created" value={fmtDateTime(active.created_at)} />
              <Field label="Paid" value={fmtDateTime(active.paid_at)} />
              <Field label="Member UID" value={<span className="font-mono text-[12px]">{active.uid}</span>} />
            </Panel>

            {active.amount < 0 ? (
              <Notice tone="info" title="This is a refund entry">
                {fmtMoney(-active.amount)} was returned to the member{active.refund_of ? <> against payment <span className="font-mono text-[11px]">{active.refund_of}</span></> : null}.
                {active.refund_reason ? <> Reason: <span className="font-medium">{active.refund_reason}</span>.</> : null}
              </Notice>
            ) : !can("payments.refund") ? (
              <Notice tone="info" title="Refunds are owner/admin only">
                Your role can view this ledger but cannot move money or take purchases back. Ask an owner or admin.
              </Notice>
            ) : (
              <Panel title="Refund & clawback" icon={RotateCcw} bodyClassName="px-3.5 py-3">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-[12px] leading-relaxed text-primary-muted">
                      Remaining refundable:{" "}
                      <span className="font-semibold text-primary">{fmtMoney(activeRemaining)}</span>
                      {activeRefunded > 0 && <> · already refunded {fmtMoney(activeRefunded)}</>}
                    </p>
                    {activePlan && (
                      <Chip tone="neutral">{activePlan.label}{activeIsSubscription ? " subscription" : " pack"}</Chip>
                    )}
                  </div>

                  {activeRemaining > 0 && (active.provider || "razorpay").toLowerCase() === "razorpay" && (
                    <>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary-muted">Refund amount (₹)</span>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={0.01}
                            step={0.01}
                            max={activeRemaining / 100}
                            value={refundAmount}
                            onChange={(e) => setRefundAmount(e.target.value)}
                            inputMode="decimal"
                            aria-label="Refund amount in rupees"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-surface px-2.5 text-[13px] tabular-nums text-primary outline-none focus:border-slate-400"
                          />
                          <Btn size="xs" variant="ghost" onClick={() => setRefundAmount((activeRemaining / 100).toFixed(2))}>Full</Btn>
                          <Btn size="xs" variant="ghost" onClick={() => setRefundAmount((activeRemaining / 200).toFixed(2))}>50%</Btn>
                        </div>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary-muted">Reason <span className="font-normal normal-case">(kept in the audit log)</span></span>
                        <input
                          value={refundReason}
                          maxLength={500}
                          onChange={(e) => setRefundReason(e.target.value)}
                          placeholder="e.g. accidental renewal, user request…"
                          className="h-9 w-full rounded-lg border border-slate-200 bg-surface px-2.5 text-[13px] text-primary outline-none focus:border-slate-400"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary-muted">Take back the purchase</span>
                        <select value={revokeMode} onChange={(e) => setRevokeMode(e.target.value as "auto" | "always" | "never")} className={selectCls} aria-label="Take back the purchase">
                          <option value="auto">Auto — full subscription refund / any consumable pack</option>
                          <option value="always">Always — even if another plan is active now</option>
                          <option value="never">Never — money back, keep access</option>
                        </select>
                      </label>
                    </>
                  )}

                  {activeRemaining > 0 && (active.provider || "razorpay").toLowerCase() !== "razorpay" && (
                    <Notice tone="info" title={`Sell this on ${(active.provider || "store").toUpperCase()}`}>
                      Money must go back through the {active.provider === "payu" ? "PayU" : "store"} dashboard — this console cannot move it. Once you refund there, take the purchased access back here.
                    </Notice>
                  )}

                  <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                    {activeRemaining > 0 && (active.provider || "razorpay").toLowerCase() === "razorpay" && (
                      <ConfirmButton
                        variant="danger"
                        size="sm"
                        icon={<RotateCcw size={12} />}
                        disabled={busy}
                        confirmTitle="Refund this payment?"
                        confirmDescription="Money goes back to the member through Razorpay immediately. Depending on the take-back choice, the purchased access is revoked at the same time."
                        confirmDetails={[
                          { label: "Amount", value: fmtMoney(Math.round(Number(refundAmount) * 100) || 0) },
                          { label: "Plan", value: active.plan_name || active.plan_id || "—" },
                          { label: "Take back", value: revokeLabel },
                          { label: "Member", value: <span className="font-mono text-[11px]">{active.uid}</span> },
                        ]}
                        confirmLabel="Yes, refund"
                        onConfirm={() => void submitRefund()}
                      >
                        Refund & revoke purchase
                      </ConfirmButton>
                    )}
                    {!activeRevoked && (
                      <ConfirmButton
                        variant="dangerSoft"
                        size="sm"
                        icon={<ShieldX size={12} />}
                        disabled={busy}
                        confirmTitle="Take back this purchase?"
                        confirmDescription="No money moves — use this when the refund was already issued elsewhere (Razorpay/PayU dashboard, store, chargeback) or the purchase was granted by mistake."
                        confirmDetails={[
                          { label: "Plan", value: active.plan_name || active.plan_id || "—" },
                          { label: "Member", value: <span className="font-mono text-[11px]">{active.uid}</span> },
                        ]}
                        confirmLabel="Yes, revoke access"
                        onConfirm={() => void submitRevoke()}
                      >
                        Revoke purchase only
                      </ConfirmButton>
                    )}
                  </div>
                  {activeIsSubscription && !activeRevoked && (
                    <label className="flex items-center gap-2 text-[11px] text-primary-muted">
                      <input type="checkbox" checked={revokeForce} onChange={(e) => setRevokeForce(e.target.checked)} className="h-3.5 w-3.5 accent-slate-900" />
                      Force take-back even if a different plan is now active
                    </label>
                  )}
                  {activeRemaining <= 0 && (
                    <Notice tone="ok" title="Fully refunded">
                      The complete {fmtMoney(Math.abs(active.amount))} has been returned{activeRevoked ? " and the purchased access was taken back." : ". The purchased access is still granted — revoke it above if the refund happened outside this console."}
                    </Notice>
                  )}
                </div>
              </Panel>
            )}
          </div>
        )}
      </Drawer>

      <UserDrawer uid={userUid} onClose={() => setUserUid(null)} canModerate={can("users.moderate")}
        canVerify={can("verifications.manage")} />
    </div>
  );
}
