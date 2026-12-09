"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch, resolveApiRequestUrl } from "@/lib/database";
import { Check, Copy, ExternalLink, KeyRound, Loader2, Plus, RefreshCw, Shield, Trash2, X } from "lucide-react";
import DeveloperApiUsagePanel from "@/components/DeveloperApiUsagePanel";

type DeveloperKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
  isActive: boolean;
  lastUsedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
};

type KeyResponse = { error?: string; keys?: DeveloperKey[]; apiKeys?: DeveloperKey[]; rawKey?: string };
const EXPIRY_OPTIONS = [30, 90, 180, 365] as const;

export default function DeveloperApiKeyManager() {
  const t = useTranslations("developerApiKeys");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [keys, setKeys] = useState<DeveloperKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState("");
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["profile:read"]);
  const [expiresInDays, setExpiresInDays] = useState<(typeof EXPIRY_OPTIONS)[number]>(365);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [newKey, setNewKey] = useState("");
  const [copied, setCopied] = useState(false);

  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const formatDate = (value: string | null | undefined) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
  };
  const activeKeys = keys.filter((key) => key.isActive && (!key.expiresAt || Date.parse(key.expiresAt) > Date.now()));

  const load = useCallback(async () => {
    setLoadError("");
    setRefreshing(true);
    try {
      const response = await apiFetch("/api/integrations/api-keys");
      const body = await response.json().catch(() => ({})) as KeyResponse;
      if (!response.ok) throw new Error(body.error || t("loadFailed"));
      setKeys(Array.isArray(body.keys) ? body.keys : Array.isArray(body.apiKeys) ? body.apiKeys : []);
    } catch {
      setLoadError(t("loadFailed"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    void load();
  }, [authLoading, user, router, load]);

  const toggleScope = (scope: string) => {
    setScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);
  };

  const createKey = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || scopes.length === 0 || activeKeys.length >= 10) return;
    setBusy("create"); setActionError(""); setNotice(""); setNewKey("");
    try {
      const response = await apiFetch("/api/integrations/api-keys", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), scopes, expiresInDays }),
      });
      const body = await response.json().catch(() => ({})) as KeyResponse;
      if (!response.ok || !body.rawKey) throw new Error(body.error || t("createFailed"));
      setNewKey(body.rawKey);
      setName(""); setScopes(["profile:read"]); setExpiresInDays(365);
      setNotice(tc("done"));
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("createFailed"));
    } finally {
      setBusy("");
    }
  };

  const revokeKey = async (key: DeveloperKey) => {
    if (busy || !window.confirm(t("confirmRevoke"))) return;
    setBusy(key.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/api-keys/${encodeURIComponent(key.id)}`, { method: "DELETE" });
      const body = await response.json().catch(() => ({})) as KeyResponse;
      if (!response.ok) throw new Error(body.error || t("revokeFailed"));
      setNotice(tc("done")); await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("revokeFailed"));
    } finally {
      setBusy("");
    }
  };

  const revokeAll = async () => {
    if (busy || activeKeys.length === 0 || !window.confirm(t("confirmRevokeAll"))) return;
    setBusy("revoke-all"); setActionError(""); setNotice("");
    try {
      const response = await apiFetch("/api/integrations/api-keys/revoke-all", { method: "POST", body: "{}" });
      const body = await response.json().catch(() => ({})) as KeyResponse;
      if (!response.ok) throw new Error(body.error || t("revokeFailed"));
      setNotice(tc("done")); await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : t("revokeFailed"));
    } finally {
      setBusy("");
    }
  };

  const copyKey = async () => {
    if (!newKey) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(newKey);
      else {
        const input = document.createElement("textarea");
        input.value = newKey; input.setAttribute("readonly", ""); input.style.position = "fixed"; input.style.opacity = "0";
        document.body.appendChild(input); input.select();
        const success = document.execCommand("copy"); input.remove();
        if (!success) throw new Error("copy_failed");
      }
      setCopied(true); window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError(t("copyFailed"));
    }
  };

  if (authLoading || loading) return <section role="status" className="mx-auto flex min-h-[28vh] max-w-4xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={25} /><span className="sr-only">{tc("loading")}</span></section>;

  return <section aria-labelledby="developer-api-key-manager-title" className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:py-9">
    <header className="flex items-start gap-3">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><KeyRound size={23} /></div>
      <div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary/60">{t("eyebrow")}</p><h1 id="developer-api-key-manager-title" className="mt-1 text-2xl font-bold text-primary sm:text-3xl">{t("title")}</h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-gray-600">{t("intro")}</p></div>
      <button type="button" aria-label={tc("refresh")} onClick={() => void load()} disabled={refreshing} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-gray-200 text-primary hover:border-primary/30 disabled:opacity-50"><RefreshCw size={15} className={refreshing ? "animate-spin" : ""} /></button>
      <a href={resolveApiRequestUrl("/api/docs/openapi.json")} target="_blank" rel="noreferrer" className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700 hover:border-primary/30 hover:text-primary"><ExternalLink size={14} /><span className="hidden sm:inline">{t("docs")}</span></a>
    </header>

    {(loadError || actionError || notice) && <div role={actionError || loadError ? "alert" : "status"} aria-live="polite" className={`rounded-2xl px-4 py-3 text-sm ${actionError || loadError ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{loadError || actionError || notice}</div>}

    <section className="rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-primary">{t("createTitle")}</h2><p className="mt-1 text-xs leading-relaxed text-gray-500">{t("limit")}</p></div><span className="rounded-full bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary">{activeKeys.length}/10</span></div>
      <form onSubmit={(event) => void createKey(event)} className="space-y-4">
        <label htmlFor="developer-api-key-name" className="block text-xs font-semibold text-gray-700">{t("keyName")}<input id="developer-api-key-name" required minLength={3} maxLength={100} value={name} onChange={(event) => setName(event.target.value)} placeholder={t("namePlaceholder")} className="mt-1.5 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/10" /></label>
        <fieldset><legend className="text-xs font-semibold text-gray-700">{t("scopes")}</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">
          {[{ key: "profile:read", label: t("profileRead") }, { key: "activity:read", label: t("activityRead") }].map((scope) => <label key={scope.key} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-gray-100 px-3 text-sm text-gray-700 hover:border-primary/30"><input type="checkbox" checked={scopes.includes(scope.key)} onChange={() => toggleScope(scope.key)} className="h-4 w-4 accent-primary" />{scope.label}</label>)}
        </div></fieldset>
        <div className="flex flex-wrap items-end gap-3"><label htmlFor="developer-api-key-expiry" className="block min-w-44 text-xs font-semibold text-gray-700">{t("expires")}<select id="developer-api-key-expiry" value={expiresInDays} onChange={(event) => setExpiresInDays(Number(event.target.value) as (typeof EXPIRY_OPTIONS)[number])} className="mt-1.5 min-h-11 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm">{EXPIRY_OPTIONS.map((days) => <option key={days} value={days}>{days} {t("days")}</option>)}</select></label><button type="submit" disabled={Boolean(busy) || refreshing || scopes.length === 0 || activeKeys.length >= 10} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50">{busy === "create" ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{t("create")}</button></div>
      </form>
    </section>

    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-bold text-primary">{t("activeKeys")}</h2><p className="mt-1 text-xs text-gray-500">{activeKeys.length}/10</p></div><button type="button" disabled={Boolean(busy) || refreshing || activeKeys.length === 0} onClick={() => void revokeAll()} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-700 disabled:opacity-40"><Trash2 size={14} />{busy === "revoke-all" ? <Loader2 size={14} className="animate-spin" /> : null}{t("revokeAll")}</button></div>
      {keys.length === 0 ? <p className="rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-7 text-center text-sm text-gray-500">{t("empty")}</p> : <div className="space-y-3">{keys.map((key) => {
        const expired = Boolean(key.expiresAt && Date.parse(key.expiresAt) <= Date.now());
        const active = key.isActive && !expired;
        return <article key={key.id} className="rounded-2xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5"><div className="flex flex-wrap items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gray-50 text-primary"><Shield size={18} /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-sm font-bold text-gray-900">{key.name}</h3><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${active ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-500"}`}>{active ? t("active") : expired ? t("expired") : t("revoked")}</span></div><code className="mt-1 block break-all text-xs text-primary/80">{key.prefix}••••••••••••</code></div>{active && <button type="button" disabled={Boolean(busy) || refreshing} onClick={() => void revokeKey(key)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-200 px-2.5 text-xs font-semibold text-rose-700 disabled:opacity-50"><Trash2 size={13} />{busy === key.id ? <Loader2 size={13} className="animate-spin" /> : null}{t("revoke")}</button>}</div>
          <div className="mt-4 flex flex-wrap gap-1.5">{key.scopes.map((scope) => <span key={scope} className="rounded-lg bg-primary/5 px-2 py-1 text-[10px] font-medium text-primary">{scope}</span>)}</div>
          <div className="mt-3 grid gap-2 rounded-xl bg-gray-50 p-3 text-[11px] text-gray-600 sm:grid-cols-2"><p><strong>{t("created")}:</strong> {formatDate(key.createdAt)}</p><p><strong>{t("expires")}:</strong> {formatDate(key.expiresAt)}</p><p><strong>{t("lastUsed")}:</strong> {key.lastUsedAt ? formatDate(key.lastUsedAt) : t("neverUsed")}</p><p><strong>{t("rateLimits")}:</strong> {key.rateLimitPerMinute}/min · {key.rateLimitPerDay.toLocaleString(locale)}/day</p></div>
        </article>;
      })}</div>}
    </section>

    {keys.length > 0 && <DeveloperApiUsagePanel keys={keys} />}

    {newKey && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setNewKey(""); }}><section role="dialog" aria-modal="true" aria-labelledby="new-developer-api-key-title" className="w-full max-w-xl space-y-4 rounded-3xl bg-white p-5 shadow-2xl sm:p-7"><div className="flex items-start gap-3"><div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700"><KeyRound size={20} /></div><div className="min-w-0 flex-1"><h2 id="new-developer-api-key-title" className="text-lg font-bold text-gray-900">{t("secretTitle")}</h2><p className="mt-1 text-xs leading-relaxed text-amber-800">{t("secretWarning")}</p></div><button type="button" aria-label={t("close")} onClick={() => { setNewKey(""); setCopied(false); }} className="grid h-9 w-9 place-items-center rounded-lg text-gray-500 hover:bg-gray-100"><X size={18} /></button></div><code className="block max-h-28 overflow-auto break-all rounded-xl bg-gray-950 p-3 text-xs leading-relaxed text-emerald-300">{newKey}</code><div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => { setNewKey(""); setCopied(false); }} className="min-h-10 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700">{t("close")}</button><button type="button" onClick={() => void copyKey()} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-white">{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? t("copied") : t("copy")}</button></div></section></div>}
  </section>;
}
