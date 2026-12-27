"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/database";

type Run = { id: string; worker: string; started_at: string; status: string; processed: number; error_code?: string; details_json?: string | null };
type Cursor = { before: string; beforeId: string };
type Page = { runs: Run[]; next: Cursor | null };

async function fetchRuns(status: string, cursor?: Cursor): Promise<Page> {
  const query = new URLSearchParams({ limit: "50" });
  if (status) query.set("status", status);
  if (cursor) {
    query.set("before", cursor.before);
    query.set("beforeId", cursor.beforeId);
  }
  const response = await apiFetch(`/api/admin/ecosystem/worker-runs?${query}`);
  if (!response.ok) throw new Error("Could not load worker history.");
  return response.json() as Promise<Page>;
}

function RunDetails({ value }: { value?: string | null }) {
  let rows: Array<{ worker: string; count: number; durationMs: number; degraded: boolean; errorCode?: string; reconciliationQueued?: number }> = [];
  try {
    const parsed: unknown = value ? JSON.parse(value) : [];
    if (Array.isArray(parsed)) rows = parsed.filter((item) => item && typeof item.worker === "string" && typeof item.count === "number");
  } catch { return null; }
  if (!rows.length) return null;
  return <details className="mt-2"><summary className="cursor-pointer font-semibold">Worker breakdown</summary>
    <ul className="mt-2 space-y-1">{rows.map((row) => <li key={row.worker} className={row.degraded ? "text-rose-700" : "text-gray-600"}>
      {row.worker} · {row.count} processed · {row.durationMs} ms{typeof row.reconciliationQueued === "number" && row.reconciliationQueued > 0 ? ` · ${row.reconciliationQueued} recovery jobs queued` : ""}{row.degraded ? ` · degraded ${row.errorCode || ""}` : ""}
    </li>)}</ul>
  </details>;
}

export default function WorkerRunHistory() {
  const [status, setStatus] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [next, setNext] = useState<Cursor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setRuns([]);
    setNext(null);
    void fetchRuns(status).then((page) => {
      if (active) { setRuns(page.runs); setNext(page.next); }
    }).catch(() => { if (active) setError("Could not load worker history."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [status, revision]);

  async function loadMore() {
    if (!next || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await fetchRuns(status, next);
      setRuns((previous) => [...previous, ...page.runs]);
      setNext(page.next);
    } catch { setError("Could not load older worker runs."); }
    finally { setLoading(false); }
  }

  return <section className="mt-4 rounded-3xl border bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-bold">Worker run history</h2>
      <div className="flex items-center gap-2">
        <select aria-label="Filter worker run status" disabled={loading} value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-lg border p-2 text-xs">
          <option value="">All statuses</option>
          {["running", "ok", "degraded", "failed"].map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <button type="button" disabled={loading} onClick={() => setRevision((value) => value + 1)} className="rounded-lg border p-2 text-xs">Refresh</button>
      </div>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}
    {!loading && !error && !runs.length && <p className="mt-2 text-sm text-gray-500">No runs found.</p>}
    <ul className="mt-3 space-y-2">{runs.map((run) => <li key={run.id} className="rounded-xl bg-gray-50 p-3 text-xs">
      <span className={run.status === "failed" || run.status === "degraded" ? "font-semibold text-rose-700" : "font-semibold"}>{run.worker} · {run.status}</span>
      <span className="ml-2 text-gray-600">{run.processed} processed · {run.started_at}</span>
      {run.error_code && <span className="ml-2 text-rose-700">{run.error_code}</span>}
      <RunDetails value={run.details_json} />
    </li>)}</ul>
    {next && <button type="button" disabled={loading} onClick={() => void loadMore()} className="mt-3 rounded-lg border px-3 py-2 text-xs disabled:opacity-50">Load older runs</button>}
    {loading && <p role="status" className="mt-2 text-xs">Loading…</p>}
  </section>;
}
