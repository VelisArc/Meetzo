"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { Activity, BarChart3, Check, CircleAlert, Loader2, RefreshCw, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { apiFetch } from "@/lib/database";
import { useAuth } from "@/components/AuthProvider";
import WorkerRunHistory from "@/components/WorkerRunHistory";
import BillingReconciliation from "@/components/BillingReconciliation";

type Row = Record<string, unknown>;
type Tab = "trust" | "rollout" | "experiments" | "reliability";
const workerOptions = ["all", "messages", "checkins", "scheduled_checkins", "message_retention",
  "push_notify", "media_delete", "notification_email", "billing_notification", "notifications", "broadcasts", "digests", "notification_retention",
  "meetups", "meetup_reminders", "meetup_expiry", "webhooks", "spotlight", "album_grants",
  "stories", "time_capsules", "dating_pauses", "legal_holds", "dsar_slas",
  "retention_policies", "account_deletions", "run_history_retention", "export_expiry"];
const str = (row: Row, key: string) => typeof row[key] === "string" || typeof row[key] === "number" ? String(row[key]) : "";
const num = (row: Row, key: string) => Number(row[key] || 0);
const pretty = (value: string) => value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export default function EcosystemAdmin() {
  const t = useTranslations("ecosystemAdmin");
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("trust");
  const [trust, setTrust] = useState<Row>({});
  const [flags, setFlags] = useState<Row[]>([]);
  const [experiments, setExperiments] = useState<Row[]>([]);
  const [reliability, setReliability] = useState<Row>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [selectedWorker, setSelectedWorker] = useState("all");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [newExperiment, setNewExperiment] = useState({ name: "", featureKey: "", primaryMetric: "meaningful_conversation", variants: "control:50,treatment:50" });

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true); setError("");
    try {
      const [trustRes, flagsRes, experimentsRes, reliabilityRes] = await Promise.all([
        apiFetch("/api/admin/ecosystem/trust"), apiFetch("/api/admin/ecosystem/flags"),
        apiFetch("/api/admin/ecosystem/experiments"), apiFetch("/api/admin/ecosystem/reliability"),
      ]);
      const responses = [trustRes, flagsRes, experimentsRes, reliabilityRes];
      const data = await Promise.all(responses.map((response) => response.json().catch(() => ({})) as Promise<Row>));
      const denied = responses.findIndex((response) => response.status === 403);
      if (denied >= 0) throw new Error("This account does not have staff access to the Trust & Safety console.");
      if (responses.some((response) => !response.ok)) throw new Error("Some admin data could not be loaded. Check the server migration state and try again.");
      setTrust(data[0] || {}); setFlags(Array.isArray(data[1]) ? data[1] as unknown as Row[] : []);
      setExperiments(Array.isArray(data[2]?.experiments) ? data[2].experiments as Row[] : []); setReliability(data[3] || {});
    } catch (e) { setError(e instanceof Error ? e.message : "Admin data could not be loaded."); }
    finally { setLoading(false); }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  async function post(path: string, body: Row, method = "POST") {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await apiFetch(path, { method, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({})) as { error?: string; ok?: boolean };
      if (!response.ok || data.ok === false) throw new Error(data.error || "Action could not be completed.");
      setNotice("Saved and recorded in the staff audit trail."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Action could not be completed."); }
    finally { setBusy(false); }
  }

  async function flagUpdate(flag: Row, patch: Partial<{ enabled: boolean; rolloutPercent: number }>) {
    const enabled = patch.enabled ?? num(flag, "enabled") === 1;
    const rolloutPercent = patch.rolloutPercent ?? num(flag, "rollout_percent");
    await post("/api/admin/ecosystem/flags", { key: str(flag, "key"), description: str(flag, "description"), enabled, rolloutPercent }, "PUT");
  }

  async function createExperiment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const variants = newExperiment.variants.split(",").map((part) => {
      const [name, weight] = part.trim().split(":"); return { name: name.trim(), weight: Number(weight) };
    });
    await post("/api/admin/ecosystem/experiments", { ...newExperiment, variants, status: "draft" });
    setNewExperiment({ name: "", featureKey: "", primaryMetric: "meaningful_conversation", variants: "control:50,treatment:50" });
  }

  const tabs: Array<{ id: Tab; label: string; icon: typeof ShieldCheck }> = [
    { id: "trust", label: "Trust & Safety", icon: ShieldCheck }, { id: "rollout", label: "Feature flags", icon: SlidersHorizontal },
    { id: "experiments", label: "Experiments", icon: BarChart3 }, { id: "reliability", label: "Reliability", icon: Activity },
  ];
  if (!user) return <main className="px-5 py-16 text-center">{t("signInRequired")}</main>;

  return <main className="min-h-screen bg-gray-50 px-4 pb-28 pt-[calc(env(safe-area-inset-top)+1.5rem)] sm:px-6"><div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-rose-600">{t("restrictedWorkspace")}</p><h1 className="text-3xl font-black">{t("operationsTitle")}</h1><p className="mt-1 text-sm text-gray-600">{t("operationsSubtitle")}</p></div><button onClick={() => void load()} className="inline-flex min-h-10 items-center gap-2 rounded-full border bg-white px-4 text-sm font-semibold"><RefreshCw size={15} />Refresh</button></div>
    {(error || notice) && <p role={error ? "alert" : "status"} className={`mt-4 rounded-xl p-3 text-sm ${error ? "bg-rose-100 text-rose-900" : "bg-emerald-100 text-emerald-900"}`}>{error || notice}</p>}
    <div className="mt-5 flex gap-2 overflow-x-auto pb-1">{tabs.map(({ id, label, icon: Icon }) => <button key={id} onClick={() => setTab(id)} className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold ${tab === id ? "bg-gray-900 text-white" : "border bg-white text-gray-700"}`}><Icon size={16} />{label}</button>)}</div>
    {tab === "reliability" && <><WorkerRunHistory /><BillingReconciliation /></>}
    {loading ? <div className="flex justify-center py-20"><Loader2 className="animate-spin" /></div> : tab === "trust" ? <section className="mt-5 space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">{[["30d reports",num(trust.metrics as Row || {},"reports_30d")],["Appeals within 72h",num(trust.metrics as Row || {},"appeals_sla_72h")],["Dismissed reports",num(trust.metrics as Row || {},"dismissed_30d")]].map(([label,value]) => <article key={label} className="rounded-2xl border bg-white p-4"><p className="text-xs text-gray-500">{label}</p><strong className="mt-1 block text-2xl">{value}</strong></article>)}</div>
      <div className="grid gap-4 lg:grid-cols-2">{([["signals","Abuse signals"],["reports","Member reports"],["appeals","Appeals"],["tickets","Support queue"]] as const).map(([key,label]) => <article key={key} className="rounded-3xl border bg-white p-4"><h2 className="font-bold">{label} <span className="ml-1 text-xs font-normal text-gray-500">{Array.isArray(trust[key]) ? (trust[key] as Row[]).length : 0} open</span></h2><div className="mt-3 space-y-2">{(Array.isArray(trust[key]) ? trust[key] as Row[] : []).map((item) => { const id = str(item,"id"); return <div key={id} className="rounded-2xl border border-gray-100 bg-gray-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{str(item,"subject") || str(item,"signal_code") || `${str(item,"reason")} · ${str(item,"full_name") || str(item,"uid").slice(0,8)}`}</strong><span className="rounded-full bg-white px-2 py-1 text-[10px]">{str(item,"status") || `${str(item,"repeat_signals")} signals`}</span></div><p className="mt-1 text-xs leading-relaxed text-gray-600">{str(item,"details") || str(item,"source")} {item.severity ? `· Severity ${str(item,"severity")}/5` : ""} · {str(item,"created_at")}</p>{key === "tickets" ? <TicketActions busy={busy} onSubmit={(message,status) => void post("/api/admin/ecosystem/trust",{ action:"ticket",id,message,status })} /> : <div className="mt-2 flex flex-wrap gap-2">{key === "signals" ? <><button disabled={busy} onClick={() => void post("/api/admin/ecosystem/trust",{action:"signal",id,status:"dismissed",severity:num(item,"severity"),note:"Reviewed by staff"})} className="rounded-full border bg-white px-3 py-2 text-xs">Dismiss</button><button disabled={busy} onClick={() => void post("/api/admin/ecosystem/trust",{action:"signal",id,status:"actioned",severity:num(item,"severity"),note:"Reviewed by staff"})} className="rounded-full bg-gray-900 px-3 py-2 text-xs text-white">Action after review</button></> : key === "reports" ? <>{["dismissed","reviewed","actioned"].map((status) => <button key={status} disabled={busy} onClick={() => void post("/api/admin/ecosystem/trust",{action:"report",id,status,note:"Reviewed by staff"})} className="rounded-full border bg-white px-3 py-2 text-xs">{pretty(status)}</button>)}</> : key === "appeals" ? <>{["granted","denied"].map((decision) => <button key={decision} disabled={busy} onClick={() => void post("/api/admin/ecosystem/trust",{action:"appeal",id,status:decision,note:"Reviewed by staff"})} className="rounded-full border bg-white px-3 py-2 text-xs">{pretty(decision)}</button>)}</> : null}</div>}</div>; })}{(!Array.isArray(trust[key]) || (trust[key] as Row[]).length === 0) && <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">No open cases.</p>}</div></article>)}</div>
      <article className="rounded-3xl border bg-white p-4"><h2 className="font-bold">{t("recentAudit")}</h2><div className="mt-2 space-y-2">{(Array.isArray(trust.audit) ? trust.audit as Row[] : []).map((row) => <p key={str(row,"id")} className="rounded-xl bg-gray-50 p-3 text-xs">{str(row,"action")} · {str(row,"target_type")} {str(row,"target_id")} · {str(row,"created_at")}</p>)}</div><p className="mt-2 flex items-center gap-2 text-xs text-gray-500"><CircleAlert size={14} />{t("signalsNote")}</p></article>
    </section> : tab === "rollout" ? <section className="mt-5 space-y-3">{flags.map((flag) => <article key={str(flag,"key")} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-white p-4"><div className="min-w-48 flex-1"><h2 className="font-bold">{pretty(str(flag,"key"))}</h2><p className="mt-1 text-xs text-gray-500">{str(flag,"description")}</p></div><label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={num(flag,"enabled") === 1} onChange={(e) => void flagUpdate(flag,{enabled:e.target.checked})} />Enabled</label><label className="w-36 text-xs font-semibold">Rollout {num(flag,"rollout_percent")}%<input type="range" min="0" max="100" value={num(flag,"rollout_percent")} onChange={(e) => setFlags((rows) => rows.map((r) => str(r,"key") === str(flag,"key") ? {...r,rollout_percent:Number(e.target.value)} : r))} onMouseUp={(e) => void flagUpdate(flag,{rolloutPercent:Number((e.target as HTMLInputElement).value)})} onTouchEnd={(e) => void flagUpdate(flag,{rolloutPercent:Number((e.target as HTMLInputElement).value)})} className="mt-1 block w-full accent-rose-600" /></label><button onClick={() => void flagUpdate(flag,{rolloutPercent:num(flag,"rollout_percent")})} className="inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs"><Check size={13} />Save</button><span className="text-[10px] text-gray-400">Updated {str(flag,"updated_at")}</span></article>)}<p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-900">Rollout assignment is stable per user. Set rollout to 0 to stop exposure; provider-dependent translation/transcription stay unavailable until the server credential is configured.</p></section> : tab === "experiments" ? <section className="mt-5 space-y-4"><form onSubmit={(e) => void createExperiment(e)} className="grid gap-3 rounded-3xl border bg-white p-4 sm:grid-cols-2"><h2 className="sm:col-span-2 font-bold">Create a draft experiment</h2><label className="text-xs font-semibold">Name<input required minLength={3} value={newExperiment.name} onChange={(e) => setNewExperiment((p) => ({...p,name:e.target.value}))} className="mt-1 min-h-10 w-full rounded-xl border px-3 text-sm" /></label><label className="text-xs font-semibold">Feature key<input required pattern="[a-z0-9][a-z0-9._-]{1,79}" value={newExperiment.featureKey} onChange={(e) => setNewExperiment((p) => ({...p,featureKey:e.target.value}))} className="mt-1 min-h-10 w-full rounded-xl border px-3 text-sm" /></label><label className="text-xs font-semibold">Primary event metric<input required value={newExperiment.primaryMetric} onChange={(e) => setNewExperiment((p) => ({...p,primaryMetric:e.target.value}))} className="mt-1 min-h-10 w-full rounded-xl border px-3 text-sm" /></label><label className="text-xs font-semibold">Variants name:weight<input required value={newExperiment.variants} onChange={(e) => setNewExperiment((p) => ({...p,variants:e.target.value}))} className="mt-1 min-h-10 w-full rounded-xl border px-3 text-sm" /><span className="mt-1 block text-[10px] text-gray-500">Example: control:50,treatment:50</span></label><button disabled={busy} className="min-h-11 rounded-full bg-gray-900 text-sm font-bold text-white disabled:opacity-50">Save draft</button></form><div className="grid gap-3 sm:grid-cols-2">{experiments.map((item) => <article key={str(item,"id")} className="rounded-2xl border bg-white p-4"><h2 className="font-bold">{str(item,"name")}</h2><p className="mt-1 text-xs text-gray-500">{str(item,"feature_key")} · {str(item,"assigned")} assigned · {str(item,"primary_events")} primary events</p><div className="mt-3 flex gap-2"><span className="rounded-full bg-gray-100 px-3 py-1 text-xs">{pretty(str(item,"status"))}</span>{str(item,"status") === "draft" && <button onClick={() => void post("/api/admin/ecosystem/experiments",{id:str(item,"id"),name:str(item,"name"),featureKey:str(item,"feature_key"),primaryMetric:str(item,"primary_metric"),variants:JSON.parse(str(item,"variants_json") || "[]"),status:"running"})} className="rounded-full bg-emerald-700 px-3 py-1 text-xs font-semibold text-white">Start</button>}</div></article>)}</div></section> : <section className="mt-5 space-y-4"><div className="grid gap-3 sm:grid-cols-3">{(Array.isArray(reliability.queue) ? reliability.queue as Row[] : []).map((row) => <article key={str(row,"status")} className="rounded-2xl border bg-white p-4"><p className="text-xs text-gray-500">{pretty(str(row,"status"))} jobs</p><strong className="mt-1 block text-2xl">{str(row,"count")}</strong></article>)}</div><article className="rounded-3xl border bg-white p-4"><h2 className="font-bold">Dead letters and failed jobs</h2><div className="mt-3 space-y-2">{(Array.isArray(reliability.failed) ? reliability.failed as Row[] : []).map((job) => <div key={str(job,"id")} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gray-50 p-3"><div><p className="text-sm font-semibold">{str(job,"kind")} · {str(job,"last_error")}</p><p className="mt-1 text-xs text-gray-500">{str(job,"attempts")}/{str(job,"max_attempts")} attempts · {str(job,"updated_at")}</p></div><button onClick={() => void post("/api/admin/ecosystem/reliability",{id:str(job,"id"),action:"retry"})} disabled={busy} className="rounded-full border bg-white px-3 py-2 text-xs font-semibold">Retry job</button></div>)}</div></article><article className="rounded-3xl border bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">Worker health and migrations</h2><div className="flex flex-wrap items-center gap-2"><select aria-label="Worker to run" value={selectedWorker} onChange={(event) => setSelectedWorker(event.target.value)} className="rounded-xl border bg-white px-2 py-2 text-xs">{workerOptions.map((worker) => <option key={worker} value={worker}>{pretty(worker)}</option>)}</select><button type="button" disabled={busy} onClick={() => void post("/api/admin/ecosystem/workers/run", { worker: selectedWorker })} className="rounded-full border px-3 py-2 text-xs font-semibold disabled:opacity-50">Run worker</button></div></div><div className="mt-3 space-y-2">{(Array.isArray(reliability.migrations) ? reliability.migrations as Row[] : []).map((row) => <p key={str(row,"name")} className="rounded-xl bg-emerald-50 p-3 text-xs">Migration {str(row,"name")} · {str(row,"applied_at")}</p>)}</div><div className="mt-3 flex flex-wrap gap-2">{Object.entries((reliability.providerConfiguration || {}) as Row).map(([key,value]) => <span key={key} className={`rounded-full px-3 py-1 text-xs ${value ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600"}`}>{pretty(key)}: {value ? "ready" : "not configured"}</span>)}</div></article></section>}
  </div></main>;
}

function TicketActions({ busy, onSubmit }: { busy: boolean; onSubmit: (message: string, status: string) => void }) {
  const t = useTranslations("ecosystemAdmin");
  const [message, setMessage] = useState(""); const [status, setStatus] = useState("waiting_user");
  return <div className="mt-2 flex flex-wrap gap-2"><input value={message} onChange={(e) => setMessage(e.target.value)} maxLength={8000} placeholder={t("replyPlaceholder")} className="min-h-9 min-w-36 flex-1 rounded-lg border bg-white px-3 text-xs" /><select value={status} onChange={(e) => setStatus(e.target.value)} className="rounded-lg border bg-white px-2 text-xs"><option value="waiting_user">{t("waitingOnUser")}</option><option value="waiting_support">Open</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select><button disabled={busy} onClick={() => onSubmit(message,status)} className="rounded-full bg-gray-900 px-3 py-2 text-xs font-semibold text-white">Update ticket</button></div>;
}
