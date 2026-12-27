"use client";

import { useState } from "react";
import { apiFetch } from "@/lib/database";

type Finding = { id?: string; payment_id?: string; uid: string; plan_id: string; created_at: string };
type Report = {
  capturedWithoutClaim: Finding[];
  claimWithoutLedger: Finding[];
  staleStoreClaims: Finding[];
  subscriptionReviews: Array<Finding & { provider: string; reason: string }>;
  checkedAt: string;
};

function SubscriptionReview({ finding, onResolved }: { finding: Report["subscriptionReviews"][number]; onResolved: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resolve() {
    if (note.trim().length < 5) return;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch(`/api/admin/ecosystem/billing-reconciliation/reviews/${encodeURIComponent(finding.id || "")}/resolve`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }),
      });
      if (!response.ok) throw new Error("Could not record the review.");
      onResolved();
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not record the review."); }
    finally { setBusy(false); }
  }
  return <li className="rounded-xl bg-gray-50 p-3 text-xs">
    <p className="font-semibold">{finding.uid} · {finding.provider} · {finding.plan_id}</p>
    <p>{finding.id} · {finding.reason} · {finding.created_at}</p>
    <input className="mt-2 w-full rounded border p-2" value={note} maxLength={1000}
      onChange={(event) => setNote(event.target.value)} placeholder="Record the review outcome" />
    <button type="button" className="mt-2 rounded border px-3 py-1" disabled={busy || note.trim().length < 5}
      onClick={() => void resolve()}>Mark reviewed</button>
    {error && <p role="alert" className="text-rose-700">{error}</p>}
  </li>;
}

export default function BillingReconciliation() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function inspect() {
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/admin/ecosystem/billing-reconciliation");
      if (!response.ok) throw new Error(response.status === 403 ? "Administrator access is required." : "Reconciliation could not be loaded.");
      setReport(await response.json() as Report);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Reconciliation could not be loaded.");
    } finally { setBusy(false); }
  }

  const groups = report ? [
    ["Captured payments without a claim", report.capturedWithoutClaim],
    ["Claims without a payment ledger", report.claimWithoutLedger],
    ["Stale store claims", report.staleStoreClaims],
  ] as const : [];
  return <section className="mt-4 rounded-3xl border bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">Billing reconciliation</h2>
      <button type="button" disabled={busy} onClick={() => void inspect()} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50">
        {busy ? "Checking…" : "Check ledger"}
      </button>
    </div>
    <p className="mt-2 text-xs text-gray-600">Review findings against provider records and account entitlements before making changes.</p>
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
    {report && <div className="mt-3 space-y-3">
      <p className="text-xs text-gray-500">Checked {report.checkedAt} · Up to 100 findings per category</p>
      <details className="rounded-xl bg-gray-50 p-3 text-xs">
        <summary className="cursor-pointer font-semibold">Subscription reviews · {report.subscriptionReviews?.length || 0}</summary>
        <p className="my-2">Check provider records and current access before recording a review outcome.</p>
        <ul className="space-y-2">{(report.subscriptionReviews || []).map((finding) =>
          <SubscriptionReview key={finding.id} finding={finding} onResolved={() => void inspect()} />)}</ul>
      </details>
      {groups.map(([label, findings]) => <details key={label} className="rounded-xl bg-gray-50 p-3 text-xs">
        <summary className="cursor-pointer font-semibold">{label} · {findings.length}</summary>
        <ul className="mt-2 space-y-1">{findings.map((finding) => <li key={finding.id || finding.payment_id}>
          {finding.uid} · {finding.payment_id || finding.id} · {finding.plan_id} · {finding.created_at}
        </li>)}</ul>
      </details>)}
    </div>}
  </section>;
}
