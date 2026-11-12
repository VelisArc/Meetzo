"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Eye, Inbox, Undo2, XCircle } from "lucide-react";
import { useAdmin } from "@/components/admin/AdminProvider";
import { useAdminRefreshSignal } from "@/components/admin/AdminShell";
import { UserDrawer } from "@/components/admin/UserDrawer";
import { decideAdminRefundRequest, getAdminRefundRequests, AdminApiError } from "@/lib/adminApi";
import { PLANS } from "@/lib/plans";
import type { AdminRefundRequestRow } from "@/lib/adminApi";
import {
  Btn,
  ConfirmButton,
  DataTable,
  Drawer,
  EmptyState,
  Field,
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
  fmtMoney,
  selectCls,
  textareaCls,
  type Column,
} from "@/components/admin/ui";

type QueueStatus = "pending" | "approved" | "declined" | "cancelled" | "all";

export default function RefundRequestsPage() {
  const { can, toast, prefs, refreshOverview } = useAdmin();
  const [status, setStatus] = useState<QueueStatus>("pending");
  const [rows, setRows] = useState<AdminRefundRequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<AdminRefundRequestRow | null>(null);
  const [userUid, setUserUid] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [revokeMode, setRevokeMode] = useState<"auto" | "always" | "never">("auto");
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setApplied(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getAdminRefundRequests({ status, limit: 100 });
      setRows(data.items);
      setTotal(data.total);
      setPendingCount(data.pendingCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load refund requests");
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => { void load(); }, [load]);
  useAdminRefreshSignal(load);

  const open = (row: AdminRefundRequestRow) => {
    setActive(row);
    setNote(row.adminNote || "");
    setRevokeMode("auto");
  };

  const decide = async (row: AdminRefundRequestRow, decision: "approve" | "decline") => {
    if (busy) return;
    setBusy(row.id);
    try {
      const result = await decideAdminRefundRequest(row.id, {
        decision,
        note: note.trim() || undefined,
        revoke: decision === "approve" ? revokeMode : undefined,
      });
      toast(
        decision === "approve"
          ? `Refunded ${fmtMoney(result.refundedAmount ?? row.amount)} · ${result.revokedSummary || "purchase taken back"}`
          : "Request declined",
        "ok",
      );
      setActive(null);
      setNote("");
      await load();
      void refreshOverview();
    } catch (err) {
      toast(err instanceof AdminApiError ? err.message : "Decision failed", "danger");
    } finally {
      setBusy(null);
    }
  };

  const filtered = applied
    ? rows.filter((row) =>
        [row.uid, row.planId || "", row.reason, row.paymentId].some((value) =>
          value.toLowerCase().includes(applied.toLowerCase()),
        ))
    : rows;
  const waitingOnYou = filtered.filter((row) => row.status === "pending").reduce((sum, row) => sum + Math.max(0, row.amount - row.refundedAmount), 0);

  const columns: Column<AdminRefundRequestRow>[] = [
    {
      key: "member",
      label: "Member",
      width: "20%",
      render: (row) => <span className="font-mono text-[12px] font-medium text-primary">{row.uid.slice(0, 14)}{row.uid.length > 14 ? "…" : ""}</span>,
    },
    {
      key: "plan",
      label: "Plan",
      width: "18%",
      render: (row) => <span className="text-[12px] text-primary">{row.planId || "—"}</span>,
    },
    {
      key: "amount",
      label: "Amount",
      width: "110px",
      align: "right",
      render: (row) => (
        <span className="text-[12px] font-semibold tabular-nums text-primary">
          {fmtMoney(row.amount)}
          {row.refundedAmount > 0 && <span className="block text-[10px] font-normal text-amber-600">−{fmtMoney(row.refundedAmount)} refunded</span>}
        </span>
      ),
    },
    {
      key: "reason",
      label: "Reason",
      render: (row) => <span className="line-clamp-1 text-[12px] text-primary-muted">{row.reason}</span>,
    },
    { key: "status", label: "Status", width: "110px", render: (row) => <StatusChip status={row.status} /> },
    { key: "created", label: "Filed", width: "125px", render: (row) => <span className="whitespace-nowrap text-[12px] text-primary-muted">{fmtDateTime(row.createdAt)}</span> },
    {
      key: "actions",
      label: "",
      align: "right",
      render: (row) => <Btn size="xs" variant="ghost" icon={<Eye size={10} />} onClick={(event) => { event.stopPropagation(); open(row); }}>Open</Btn>,
    },
  ];

  const activePlan = active?.planId ? PLANS.find((entry) => entry.id === active.planId) : undefined;
  const activeRemaining = active ? Math.max(0, active.amount - active.refundedAmount) : 0;
  const activePlanIsSubscription = activePlan?.type === "subscription";

  const revLabel = (mode: "auto" | "always" | "never") =>
    mode === "auto" ? "Auto (full subscription refund / any pack)"
      : mode === "always" ? "Always, even if another plan is active"
        : "Never — keep access";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatTile label="Waiting on review" value={pendingCount} icon={Inbox} tone="warn" hint="pending refund requests" />
        <StatTile label="Value waiting" value={fmtMoney(waitingOnYou)} icon={Undo2} tone="gold" hint="of the pending queue" />
        <StatTile label="Total in view" value={total} icon={Eye} tone="neutral" hint={status === "all" ? "across all statuses" : `status: ${status}`} />
      </div>

      <Panel
        title="Refund requests"
        icon={Undo2}
        hint={loading ? "Loading…" : `${filtered.length} shown · ${pendingCount} pending`}
        bodyClassName="p-0"
      >
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="UID, plan, reason…" className="min-w-[200px] flex-1" />
          <Segmented
            value={status}
            onChange={(value) => setStatus(value)}
            options={[
              { id: "pending", label: "Pending", count: pendingCount },
              { id: "approved", label: "Approved" },
              { id: "declined", label: "Declined" },
              { id: "cancelled", label: "Cancelled" },
              { id: "all", label: "All" },
            ]}
          />
        </Toolbar>
        {error && (
          <div className="px-3.5 pt-3">
            <Notice tone="danger" title="Could not load refund requests">{error} <button type="button" className="font-semibold underline" onClick={() => void load()}>Retry</button></Notice>
          </div>
        )}
        {loading && rows.length === 0 ? (
          <div className="p-3.5"><SkeletonList rows={5} /></div>
        ) : filtered.length === 0 ? (
          <div className="p-3.5"><EmptyState icon={<Undo2 size={20} />} label="No refund requests" hint="Member refund requests land here the moment they're filed." /></div>
        ) : (
          <DataTable columns={columns} rows={filtered} rowKey={(row) => row.id} onRowClick={(row) => open(row)} density={prefs.density} />
        )}
        <div className="border-t border-slate-100 px-3.5 py-2.5 text-[12px] text-primary-muted">
          Approving refunds the full remaining balance through Razorpay and claws back what was bought.
        </div>
      </Panel>

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        width="max-w-lg"
        title={active ? fmtMoney(active.amount) : "Refund request"}
        subtitle={<div className="flex flex-wrap items-center gap-1.5">{active && <StatusChip status={active.status} />}<span>{active ? fmtDateTime(active.createdAt) : ""}</span></div>}
        header={
          active ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <Btn size="xs" variant="secondary" onClick={() => setUserUid(active.uid)}>Open member</Btn>
              {active.planId && <span className="rounded-md border border-slate-200 bg-surface px-2 py-1 text-[11px] font-mono text-primary">{active.planId}</span>}
            </div>
          ) : undefined
        }
      >
        {active && (
          <div className="space-y-5">
            <Panel title="Request" bodyClassName="px-3.5 py-1">
              <Field label="Member" value={<span className="font-mono text-[12px]">{active.uid}</span>} />
              <Field label="Plan" value={activePlan?.label ? `${activePlan.label} · ${activePlanIsSubscription ? "subscription" : "pack"} · ${active.planId}` : active.planId || "—"} />
              <Field label="Provider" value={active.provider === "revenuecat" ? "Google Play / App Store" : active.provider === "payu" ? "PayU" : "Razorpay"} />
              <Field label="Amount" value={fmtMoney(active.amount)} />
              <Field label="Already refunded" value={active.refundedAmount > 0 ? fmtMoney(active.refundedAmount) : "—"} />
              <Field label="Remaining refundable" value={<span className="font-semibold text-amber-700">{fmtMoney(activeRemaining)}</span>} />
              <Field label="Filed" value={fmtDateTime(active.createdAt)} />
              <Field label="Payment state" value={<StatusChip status={active.paymentStatus || "unknown"} />} />
            </Panel>

            <div className="rounded-lg border border-slate-200/70 bg-surface p-3.5">
              <p className={LABEL}>Member&apos;s reason</p>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-primary">{active.reason}</p>
            </div>

            {active.status === "pending" && can("payments.refund") ? (
              <Panel title="Decide" icon={Undo2} bodyClassName="px-3.5 py-3 space-y-3">
                <p className="text-[12px] leading-relaxed text-primary-muted">
                  Approving sends <span className="font-semibold text-primary">{fmtMoney(activeRemaining)}</span> back through Razorpay and takes back the purchase.
                  A note is optional and is emailed to the member either way.
                </p>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary-muted">Note to member <span className="font-normal normal-case">(optional)</span></span>
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} rows={2} placeholder="e.g. accidental renewal on 3 Nov…" className={textareaCls} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-primary-muted">Take back the purchase</span>
                  <select value={revokeMode} onChange={(e) => setRevokeMode(e.target.value as "auto" | "always" | "never")} className={selectCls} aria-label="Take back the purchase">
                    <option value="auto">Auto — full subscription refund / any pack</option>
                    <option value="always">Always — even if another plan is active now</option>
                    <option value="never">Never — keep access</option>
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                  <ConfirmButton
                    variant="successSoft"
                    size="sm"
                    icon={<CheckCircle2 size={12} />}
                    disabled={busy === active.id}
                    confirmTitle="Approve and refund?"
                    confirmDescription="Money goes back to the member through Razorpay immediately. Depending on the take-back choice, the purchased access is revoked at the same time."
                    confirmDetails={[
                      { label: "Amount", value: fmtMoney(activeRemaining) },
                      { label: "Take back", value: revLabel(revokeMode) },
                      { label: "Member", value: <span className="font-mono text-[11px]">{active.uid}</span> },
                    ]}
                    confirmLabel="Yes, refund"
                    onConfirm={() => void decide(active, "approve")}
                  >
                    Approve & refund
                  </ConfirmButton>
                  <ConfirmButton
                    variant="dangerSoft"
                    size="sm"
                    icon={<XCircle size={12} />}
                    disabled={busy === active.id}
                    confirmTitle="Decline this request?"
                    confirmDescription="The member is emailed with your note (if any). Money does not move and access stays as-is."
                    confirmDetails={[
                      { label: "Member", value: <span className="font-mono text-[11px]">{active.uid}</span> },
                    ]}
                    confirmLabel="Yes, decline"
                    onConfirm={() => void decide(active, "decline")}
                  >
                    Decline
                  </ConfirmButton>
                </div>
              </Panel>
            ) : active.status === "pending" ? (
              <Notice tone="info" title="Refund approval is owner/admin only">
                Your role can view this queue but cannot approve or decline requests.
              </Notice>
            ) : (
              <Panel title="Outcome" bodyClassName="px-3.5 py-1">
                <Field label="Decided" value={<StatusChip status={active.status} />} />
                <Field label="Decided at" value={fmtDateTime(active.decidedAt)} />
                <Field label="Decided by" value={active.decidedBy ? <span className="font-mono text-[12px]">{active.decidedBy}</span> : null} />
                {active.refundLedgerId && <Field label="Refund id" value={<span className="font-mono text-[12px]">{active.refundLedgerId}</span>} />}
                {active.adminNote && <Field label="Note to member" value={active.adminNote} />}
              </Panel>
            )}
          </div>
        )}
      </Drawer>

      <UserDrawer uid={userUid} onClose={() => setUserUid(null)} canModerate={can("users.moderate")} canVerify={can("verifications.manage")} />
    </div>
  );
}
