"use client";

import ConfirmDialog from "@/components/ConfirmDialog";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { downloadDsarExport } from "@/lib/dsarExport";
import { Bell, Check, Clock3, Download, Eye, FileText, Globe2, Loader2, LogOut, MapPin, Shield, Smartphone, Trash2 } from "lucide-react";
import { apiFetch, updateProfile } from "@/lib/database";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";

type Prefs = { discoverable: boolean; location_visibility: "hidden" | "city" | "approximate"; chat_retention_days: number };
type Session = { id: string; deviceInfo: string; platform: string; appVersion: string; startedAt: string | null; lastActiveAt: string | null; isCurrent: boolean };
type PushDevice = { id: string; kind: "web" | "fcm"; platform: string; created_at: string; last_seen_at: string };
type DsarRow = { id: string; request_type: string; status: string; sla_deadline: string; created_at: string; download_ready?: number; response_format?: string };
type ConsentHistoryRow = { id: string; consent_type: string; previous_status: string | null; new_status: string; change_reason: string; created_at: string };
type SecurityEvent = { id: string; type: string; at: string | null; ip?: string | null; device?: string | null; country?: string | null };
const defaults: Prefs = { discoverable: true, location_visibility: "city", chat_retention_days: 365 };
const defaultNotifs = { likes: true, matches: true, messages: true, superLikes: true, events: true };

function formatSessionDate(value: string | null): string {
  if (!value) return "Unknown";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString();
}

export default function PrivacyControlCenter() {
  const { user } = useAuth();
  const locale = useLocale();
  const t = useTranslations("privacyCenter");
  const tc = useTranslations("common");
  const td = useTranslations("settingsHub.data");
  const [confirmation, setConfirmation] = useState<{
    title: string;
    label: string;
    run: () => Promise<void>;
  } | null>(null);
  const profile = useAppStore((s) => s.profile);
  const updateStore = useAppStore((s) => s.updateProfile);
  const [prefs, setPrefs] = useState(defaults);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [canManageSessions, setCanManageSessions] = useState(false);
  const [sessionLoadError, setSessionLoadError] = useState("");
  const [notifs, setNotifs] = useState<Record<string, boolean>>({ ...defaultNotifs });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [pushDevices, setPushDevices] = useState<PushDevice[] | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [sessionBusyId, setSessionBusyId] = useState<string | null>(null);
  const [dsarRequests, setDsarRequests] = useState<DsarRow[]>([]);
  const [dsarType, setDsarType] = useState<"access" | "portability" | "rectification" | "erasure" | "restriction">("access");
  const [dsarBusy, setDsarBusy] = useState(false);
  const [consentHistory, setConsentHistory] = useState<ConsentHistoryRow[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [securityLoadError, setSecurityLoadError] = useState("");

  const load = useCallback(async () => {
    setLoadError("");
    setSecurityLoadError("");
    try {
      const [controlResult, deviceResult, sessionResult, dsarResult, consentHistoryResult, securityResult] = await Promise.allSettled([
        apiFetch("/api/privacy/control-center"),
        apiFetch("/api/push/devices"),
        apiFetch("/api/auth/sessions"),
        apiFetch("/api/privacy/dsar"),
        apiFetch("/api/privacy/consent/history"),
        apiFetch("/api/auth/security/events?limit=25&offset=0"),
      ]);
      if (controlResult.status !== "fulfilled" || !controlResult.value.ok) throw new Error(t("loadFailed"));
      const data = await controlResult.value.json() as { preferences?: Partial<Prefs> };
      setPrefs({ ...defaults, ...data.preferences, discoverable: Number(data.preferences?.discoverable ?? 1) === 1 });
      if (sessionResult.status === "fulfilled" && sessionResult.value.ok) {
        const sessionData = await sessionResult.value.json() as { sessions?: Session[]; canManageOtherSessions?: boolean };
        setSessions(Array.isArray(sessionData.sessions) ? sessionData.sessions : []);
        setCanManageSessions(sessionData.canManageOtherSessions === true);
        setSessionLoadError("");
      } else {
        setSessions([]);
        setCanManageSessions(false);
        setSessionLoadError(t("loadFailed"));
      }
      const saved = profile?.notificationPrefs;
      if (saved) setNotifs(Object.fromEntries(Object.keys(defaultNotifs).map((key) => [key, saved[key] !== false])));
      if (deviceResult.status === "fulfilled" && deviceResult.value.ok) {
        const body = await deviceResult.value.json().catch(() => ({})) as { devices?: PushDevice[] };
        setPushDevices(Array.isArray(body.devices) ? body.devices : []);
      } else {
        setPushDevices([]);
      }
      if (dsarResult.status === "fulfilled" && dsarResult.value.ok) {
        const body = await dsarResult.value.json().catch(() => ({})) as { requests?: DsarRow[] };
        setDsarRequests(Array.isArray(body.requests) ? body.requests : []);
      }
      if (consentHistoryResult.status === "fulfilled" && consentHistoryResult.value.ok) {
        const body = await consentHistoryResult.value.json().catch(() => ({})) as { history?: ConsentHistoryRow[] };
        setConsentHistory(Array.isArray(body.history) ? body.history : []);
      }
      if (securityResult.status === "fulfilled" && securityResult.value.ok) {
        const body = await securityResult.value.json().catch(() => ({})) as { events?: SecurityEvent[] };
        setSecurityEvents(Array.isArray(body.events) ? body.events.slice(0, 25) : []);
        setSecurityLoadError("");
      } else {
        setSecurityEvents([]);
        setSecurityLoadError(t("securityLoadFailed"));
      }
    } catch (e) { setLoadError(e instanceof Error ? e.message : t("loadFailed")); }
    finally { setLoading(false); }
  }, [profile, t]);

  useEffect(() => { void load(); }, [load]);

  async function removePushDevice(id: string) {
    if (pushBusy) return;
    setPushBusy(true); setError("");
    try {
      const response = await apiFetch(`/api/push/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(t("pushTestFailed"));
      setPushDevices((rows) => (rows || []).filter((row) => row.id !== id));
      setMessage(t("pushRemoved"));
    } catch (e) { setError(e instanceof Error ? e.message : t("pushTestFailed")); }
    finally { setPushBusy(false); }
  }

  async function sendPushTest() {
    if (pushBusy) return;
    setPushBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/push/test", { method: "POST", body: "{}" });
      const result = await response.json().catch(() => ({})) as { deliveredFcmCount?: number; deliveredWebCount?: number };
      if (!response.ok || (Number(result.deliveredFcmCount || 0) + Number(result.deliveredWebCount || 0)) < 1) throw new Error(t("pushTestFailed"));
      setMessage(t("pushTestSent"));
    } catch (e) { setError(e instanceof Error ? e.message : t("pushTestFailed")); }
    finally { setPushBusy(false); }
  }

  async function save() {
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/privacy/control-center", { method: "PUT", body: JSON.stringify({ discoverable: prefs.discoverable, locationVisibility: prefs.location_visibility, chatRetentionDays: prefs.chat_retention_days }) });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("saveFailed"));
      const notificationPrefs = { ...defaultNotifs, ...(profile?.notificationPrefs || {}), ...notifs };
      if (user) await updateProfile(user.uid, { notificationPrefs });
      updateStore({ notificationPrefs });
      setMessage(t("saved"));
    } catch (e) { setError(e instanceof Error ? e.message : t("saveFailed")); }
    finally { setSaving(false); }
  }

  async function revokeSessions(confirmed = false) {
    if (!confirmed) {
      setConfirmation({ title: t("confirmRevoke"), label: t("signOutEverywhere"), run: () => revokeSessions(true) });
      return;
    }
    setSaving(true); setError("");
    try {
      const response = await apiFetch("/api/privacy/sessions/revoke-all", { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("revokeFailed"));
      setMessage(t("revoked")); setSessions([]);
    } catch (e) { setError(e instanceof Error ? e.message : t("revokeFailed")); }
    finally { setSaving(false); }
  }

  async function revokeSession(id: string) {
    const selected = sessions.find((session) => session.id === id);
    if (sessionBusyId || !canManageSessions || !selected || selected.isCurrent) return;
    setSessionBusyId(id); setError(""); setMessage("");
    try {
      const response = await apiFetch(`/api/privacy/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("revokeFailed"));
      setSessions((rows) => rows.filter((session) => session.id !== id));
      setMessage(t("revoked"));
    } catch (e) { setError(e instanceof Error ? e.message : t("revokeFailed")); }
    finally { setSessionBusyId(null); }
  }

  async function revokeOtherSessions(confirmed = false) {
    if (!canManageSessions || sessionBusyId) return;
    if (!confirmed) {
      setConfirmation({ title: t("confirmSignOutOtherDevices"), label: t("signOutOtherDevices"), run: () => revokeOtherSessions(true) });
      return;
    }
    setSessionBusyId("others"); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/auth/sessions/revoke-others", { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("revokeFailed"));
      setSessions((rows) => rows.filter((session) => session.isCurrent));
      setMessage(t("revoked"));
    } catch (e) { setError(e instanceof Error ? e.message : t("revokeFailed")); }
    finally { setSessionBusyId(null); }
  }

  async function submitDsarRequest() {
    if (dsarBusy) return;
    setDsarBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/privacy/dsar", {
        method: "POST",
        body: JSON.stringify({ requestType: dsarType, format: "json" }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || t("dsarSubmitFailed"));
      setMessage(t("dsarSubmitted"));
      const listRes = await apiFetch("/api/privacy/dsar");
      if (listRes.ok) {
        const body = await listRes.json().catch(() => ({})) as { requests?: DsarRow[] };
        setDsarRequests(Array.isArray(body.requests) ? body.requests : []);
      }
    } catch (e) { setError(e instanceof Error ? e.message : t("dsarSubmitFailed")); }
    finally { setDsarBusy(false); }
  }

  async function withdrawDsarRequest(id: string) {
    if (dsarBusy) return;
    setDsarBusy(true); setError(""); setMessage("");
    try {
      const response = await apiFetch(`/api/privacy/dsar/${encodeURIComponent(id)}/withdraw`, { method: "POST", body: "{}" });
      if (!response.ok) throw new Error(t("dsarSubmitFailed"));
      setDsarRequests((rows) => rows.map((row) => (row.id === id ? { ...row, status: "withdrawn" } : row)));
      setMessage(t("dsarWithdrawn"));
    } catch (e) { setError(e instanceof Error ? e.message : t("dsarSubmitFailed")); }
    finally { setDsarBusy(false); }
  }

  async function exportData() {
    setSaving(true); setError(""); setMessage("");
    try {
      const response = await apiFetch("/api/export");
      if (!response.ok) throw new Error(t("exportFailed"));
      const blob = await response.blob();
      let data: { exportManifest?: { truncatedCollections?: string[] } };
      try { data = JSON.parse(await blob.text()) as typeof data; }
      catch { throw new Error(t("exportFailed")); }
      const truncated = Array.isArray(data.exportManifest?.truncatedCollections) ? data.exportManifest.truncatedCollections : [];
      const url = URL.createObjectURL(blob), anchor = document.createElement("a");
      anchor.href = url; anchor.download = `meetzo-data-${new Date().toISOString().slice(0, 10)}.json`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(truncated.length ? t("exportPartial", { sections: truncated.join(", ") }) : t("exported"));
    } catch (e) { setError(e instanceof Error ? e.message : t("exportFailed")); }
    finally { setSaving(false); }
  }

  const toggle = (value: boolean, label: string, onChange: (next: boolean) => void) => <button type="button" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} className={`relative h-7 w-12 rounded-full transition ${value ? "bg-primary" : "bg-gray-300"}`}><span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition ${value ? "left-6" : "left-1"}`} /></button>;
  if (!user) return <main className="mx-auto max-w-3xl px-5 py-16 text-center"><h1 className="text-2xl font-black">{t("title")}</h1><p className="mt-3 text-sm text-gray-600">{t("signedOutBody")}</p><Link href={`/auth?returnUrl=${encodeURIComponent(`/${locale}/privacy/controls`)}`} className="mt-5 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-bold text-white">{t("signIn")}</Link></main>;

  return <main className="min-h-full bg-surface-muted px-4 pt-6 pb-4 sm:px-6">
      {confirmation && (
        <ConfirmDialog
          title={confirmation.title}
          confirmLabel={confirmation.label}
          cancelLabel={tc("cancel")}
          onConfirm={confirmation.run}
          onClose={() => setConfirmation(null)}
        />
      )}<div className="mx-auto max-w-3xl">
    <div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/5 text-primary"><Shield /></span><div><p className="text-xs font-bold uppercase tracking-[.18em] text-primary">{t("eyebrow")}</p><h1 className="text-2xl font-black">{t("title")}</h1></div></div>
    <p className="mt-3 text-sm leading-relaxed text-gray-600">{t("intro")}</p>
    {(message || error) && <p role={error ? "alert" : "status"} className={`mt-4 rounded-2xl p-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || message}</p>}
    {loading ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" /></div> : loadError ? <div role="alert" className="mt-6 rounded-3xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"><p>{loadError}</p><button type="button" onClick={() => { setLoading(true); void load(); }} className="mt-3 inline-flex min-h-10 items-center rounded-full border border-rose-300 bg-white px-4 text-xs font-semibold">{tc("retry")}</button></div> : <>
      <section className="mt-6 rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-bold"><Eye size={18} />{t("discoveryHeading")}</h2>
        <div className="mt-4 flex items-center justify-between gap-4 border-b py-4"><div><p className="text-sm font-semibold">{t("discoveryLabel")}</p><p className="mt-1 text-xs text-gray-500">{t("discoveryDesc")}</p></div>{toggle(prefs.discoverable, t("discoveryLabel"), (discoverable) => setPrefs((p) => ({ ...p, discoverable })))}</div>
        <label className="mt-4 block text-sm font-semibold">{t("locationVisibility")}<select value={prefs.location_visibility} onChange={(e) => setPrefs((p) => ({ ...p, location_visibility: e.target.value as Prefs["location_visibility"] }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm"><option value="hidden">{t("locationHidden")}</option><option value="city">{t("locationCity")}</option><option value="approximate">{t("locationApproximate")}</option></select></label><p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-gray-500"><MapPin size={14} className="mt-0.5 shrink-0" />{t("exactLocation")}</p>
      </section>
      <section className="mt-4 rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-bold"><Bell size={18} />{t("notifications")}</h2><div className="mt-2 divide-y">{[["likes",t("likes")],["matches",t("newMatches")],["messages",t("messages")],["superLikes",t("superLikes")],["events",t("eventsNotifs")]].map(([key,label]) => <div key={key} className="flex items-center justify-between gap-4 py-3"><span className="text-sm">{label}</span>{toggle(notifs[key] !== false, label, (next) => setNotifs((p) => ({ ...p, [key]: next })))}</div>)}</div></section>
      <section className="mt-4 rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-bold"><Clock3 size={18} />{t("retentionHeading")}</h2><p className="mt-1 text-xs leading-relaxed text-gray-500">{t("retentionDesc")}</p><label className="mt-4 block text-sm font-semibold">{t("keepMessages")}<select value={prefs.chat_retention_days} onChange={(e) => setPrefs((p) => ({ ...p, chat_retention_days: Number(e.target.value) }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm"><option value={30}>{t("days30")}</option><option value={90}>{t("days90")}</option><option value={180}>{t("days180")}</option><option value={365}>{t("oneYear")}</option><option value={3650}>{t("noExpiry")}</option></select></label></section>
      <section className="mt-4 rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-bold"><Globe2 size={18} />{t("devicesHeading")}</h2>
        {sessionLoadError ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{sessionLoadError}</p> : <>
          <div className="mt-3 space-y-2">{sessions.length ? sessions.map((session) => (
            <div key={session.id} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{session.deviceInfo || session.platform || t("deviceFallback")} {session.isCurrent && <span className="ml-1 text-[10px] font-bold text-emerald-700">· {t("thisDevice")}</span>}</p>
                <p className="mt-1 text-xs text-gray-500">{session.platform}{session.appVersion !== "unknown" ? ` · v${session.appVersion}` : ""} · {t("lastActive", { date: formatSessionDate(session.lastActiveAt || session.startedAt) })}</p>
              </div>
              {!session.isCurrent && <button type="button" aria-label={`${t("pushRemove")} ${session.deviceInfo || session.platform}`} onClick={() => void revokeSession(session.id)} disabled={saving || sessionBusyId !== null || !canManageSessions} className="shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold text-rose-700 disabled:opacity-50">{sessionBusyId === session.id ? <Loader2 size={16} className="animate-spin" /> : t("pushRemove")}</button>}
            </div>
          )) : <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("noDevices")}</p>}</div>
          {!canManageSessions && sessions.length > 0 && <p className="mt-3 text-xs text-gray-500">{t("reauthenticateToManageSessions")}</p>}
          {canManageSessions && sessions.some((session) => !session.isCurrent) && <button type="button" onClick={() => void revokeOtherSessions()} disabled={saving || sessionBusyId !== null} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-amber-200 px-4 text-sm font-semibold text-amber-900 disabled:opacity-50">{sessionBusyId === "others" ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}{t("signOutOtherDevices")}</button>}
        </>}
        <button onClick={() => void revokeSessions()} disabled={saving || sessionBusyId !== null} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-rose-200 px-4 text-sm font-semibold text-rose-700 disabled:opacity-50"><LogOut size={16} />{t("signOutEverywhere")}</button></section>
      <section className="mt-4 rounded-3xl border bg-white p-5">
        <h2 className="flex items-center gap-2 font-bold"><Shield size={18} />{t("securityHeading")}</h2>
        {securityLoadError ? <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{securityLoadError}</p> : securityEvents.length === 0 ? <p className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("securityEmpty")}</p> : (
          <div className="mt-3 space-y-2">
            {securityEvents.map((event) => {
              const details = [event.device, event.country, event.ip].filter((value): value is string => Boolean(value?.trim()));
              return <div key={event.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 p-3 text-xs">
                <div className="min-w-0">
                  <p className="font-semibold capitalize">{event.type.replace(/[_-]/g, " ")}</p>
                  {details.length > 0 && <p className="mt-1 break-all text-gray-500">{details.join(" · ")}</p>}
                </div>
                <span className="shrink-0 text-gray-500">{formatSessionDate(event.at)}</span>
              </div>;
            })}
          </div>
        )}
      </section>
      <section className="mt-4 rounded-3xl border bg-white p-5"><h2 className="flex items-center gap-2 font-bold"><Smartphone size={18} />{t("pushHeading")}</h2><p className="mt-1 text-xs leading-relaxed text-gray-500">{t("pushDesc")}</p><div className="mt-3 space-y-2">{pushDevices === null ? <div className="flex justify-center py-3"><Loader2 size={18} className="animate-spin text-primary" /></div> : pushDevices.length === 0 ? <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("pushEmpty")}</p> : pushDevices.map((device) => <div key={device.id} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 p-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{device.kind === "web" ? t("pushWeb") : t("pushMobile")} · {device.platform}</p><p className="mt-1 text-xs text-gray-500">{t("pushLastSeen", { date: new Date(device.last_seen_at).toLocaleString() })}</p></div><button type="button" disabled={pushBusy} onClick={() => void removePushDevice(device.id)} className="shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold text-rose-700 disabled:opacity-50">{t("pushRemove")}</button></div>)}</div><button onClick={() => void sendPushTest()} disabled={pushBusy || !pushDevices?.length} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-primary/25 px-4 text-sm font-semibold text-primary disabled:opacity-50">{pushBusy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}{t("pushTest")}</button></section>
      <section className="mt-4 rounded-3xl border bg-white p-5"><h2 className="font-bold">{t("dataRights")}</h2><div className="mt-3 flex flex-wrap gap-3"><button onClick={() => void exportData()} disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-gray-900 px-4 text-sm font-bold text-white disabled:opacity-50"><Download size={16} />{t("export")}</button><Link href="/data-deletion" className="inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-semibold"><Trash2 size={16} />{t("deleteAccount")}</Link></div></section>
      <section className="mt-4 rounded-3xl border bg-white p-5">
        <h2 className="flex items-center gap-2 font-bold"><FileText size={18} />{t("dsarHeading")}</h2>
        <p className="mt-1 text-xs leading-relaxed text-gray-500">{t("dsarDesc")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <select aria-label={t("dsarTypeLabel")} value={dsarType} onChange={(e) => setDsarType(e.target.value as typeof dsarType)} className="min-h-11 flex-1 rounded-xl border px-3 text-sm">
            <option value="access">{t("dsarTypeAccess")}</option>
            <option value="portability">{t("dsarTypePortability")}</option>
            <option value="rectification">{t("dsarTypeRectification")}</option>
            <option value="erasure">{t("dsarTypeErasure")}</option>
            <option value="restriction">{t("dsarTypeRestriction")}</option>
          </select>
          <button type="button" onClick={() => void submitDsarRequest()} disabled={dsarBusy} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-primary px-5 text-sm font-bold text-white disabled:opacity-50">
            {dsarBusy ? <Loader2 size={16} className="animate-spin" /> : null}
            {t("dsarSubmit")}
          </button>
        </div>
        <div className="mt-3 space-y-2">
          {dsarRequests.length === 0 ? <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("dsarEmpty")}</p> : dsarRequests.map((req) => (
            <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 p-3 text-xs">
              <div>
                <p className="font-semibold capitalize">{req.request_type.replace(/_/g, " ")} · <span className="uppercase">{req.status.replace(/_/g, " ")}</span></p>
                <p className="text-gray-500">{t("dsarDeadline", { date: formatSessionDate(req.sla_deadline) })}</p>
              </div>
              {req.download_ready === 1 && (
                <button type="button" disabled={dsarBusy} className="rounded-full border px-3 py-1 font-semibold"
                  onClick={async () => {
                    setDsarBusy(true); setError("");
                    try { await downloadDsarExport(req.id, req.response_format || "json"); }
                    catch (cause) { setError(cause instanceof Error ? cause.message : td("downloadFailed")); }
                    finally { setDsarBusy(false); }
                  }}>{td("download")}</button>
              )}
              {!["completed", "rejected", "withdrawn"].includes(req.status) && (
                <button type="button" disabled={dsarBusy} onClick={() => void withdrawDsarRequest(req.id)} className="rounded-full border border-rose-200 px-3 py-1 font-semibold text-rose-700 disabled:opacity-50">{t("dsarWithdraw")}</button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section className="mt-4 rounded-3xl border bg-white p-5">
        <h2 className="flex items-center gap-2 font-bold"><Shield size={18} />{t("consentHeading")}</h2>
        <div className="mt-3 space-y-2">
          {consentHistory.length === 0 ? <p className="rounded-xl bg-gray-50 p-3 text-xs text-gray-500">{t("consentEmpty")}</p> : consentHistory.slice(0, 12).map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 p-3 text-xs">
              <div>
                <p className="font-semibold capitalize">{item.consent_type.replace(/_/g, " ")}</p>
                <p className="text-gray-500">{item.previous_status || "—"} → {item.new_status}</p>
              </div>
              <span className="text-gray-500">{formatSessionDate(item.created_at)}</span>
            </div>
          ))}
        </div>
      </section>
      <button onClick={() => void save()} disabled={saving} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-sm font-bold text-white disabled:opacity-50">{saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}{t("save")}</button>
    </>}
  </div></main>;
}
