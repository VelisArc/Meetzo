"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { FormEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { ChevronDown, Clipboard, Loader2, Plus, RefreshCw, RotateCw, Shield, Trash2, Webhook, X } from "lucide-react";

type EventType = { key: string; name: string; description: string; category: string };
type RetryPolicy = { max_retries: number; backoff_multiplier: number; initial_delay_ms: number };
type Subscription = {
  id: string;
  url: string;
  events: string[];
  retryPolicy?: RetryPolicy;
  is_active: number | boolean;
  failure_count?: number;
  last_failure_at?: string | null;
  last_success_at?: string | null;
  created_at?: string;
};
type Delivery = {
  id: string;
  event_type: string;
  status: "pending" | "delivered" | "failed" | "retrying" | "abandoned";
  attempt: number;
  response_status?: number | null;
  response_body?: string | null;
  last_error?: string | null;
  next_retry_at?: string | null;
  delivered_at?: string | null;
  created_at: string;
};
type ApiResult = { error?: string; subscriptions?: Subscription[]; eventTypes?: EventType[]; deliveries?: Delivery[]; nextCursor?: string | null; webhook?: { id: string; secret: string } };

const STATUS_KEYS: Delivery["status"][] = ["pending", "delivered", "retrying", "failed", "abandoned"];
const DEFAULT_RETRY_POLICY: RetryPolicy = { max_retries: 5, backoff_multiplier: 2, initial_delay_ms: 1000 };
const isActive = (subscription: Subscription) => subscription.is_active === true || Number(subscription.is_active) === 1;

export default function WebhookConsole() {
  const t = useTranslations("webhookConsole");
  const tc = useTranslations("common");
  const tn = useTranslations("notificationsCenter");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [eventTypes, setEventTypes] = useState<EventType[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newEvents, setNewEvents] = useState<string[]>([]);
  const [newPolicy, setNewPolicy] = useState<RetryPolicy>(DEFAULT_RETRY_POLICY);
  const [editingId, setEditingId] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editEvents, setEditEvents] = useState<string[]>([]);
  const [editPolicy, setEditPolicy] = useState<RetryPolicy>(DEFAULT_RETRY_POLICY);
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [confirmRotateId, setConfirmRotateId] = useState("");
  const [rotationOverlap, setRotationOverlap] = useState(false);
  const [newSecret, setNewSecret] = useState("");
  const [copied, setCopied] = useState(false);
  const [deliveryFilter, setDeliveryFilter] = useState("");
  const [deliveryEventFilter, setDeliveryEventFilter] = useState("");
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [deliveryCursor, setDeliveryCursor] = useState<string | null>(null);
  const [deliveryLoading, setDeliveryLoading] = useState(false);
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const deliveryRequestId = useRef(0);
  const activeSubscription = subscriptions.find((item) => item.id === selectedId) || null;
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);
  const formatDate = (value?: string | null) => {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : dateFormatter.format(date);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [subscriptionsResponse, eventsResponse] = await Promise.all([
        apiFetch("/api/integrations/webhooks"),
        apiFetch("/api/integrations/events"),
      ]);
      const [subscriptionsData, eventsData] = await Promise.all([
        subscriptionsResponse.json().catch(() => ({})) as Promise<ApiResult>,
        eventsResponse.json().catch(() => ({})) as Promise<ApiResult>,
      ]);
      if (!subscriptionsResponse.ok || !eventsResponse.ok) throw new Error("load_failed");
      const nextSubscriptions = Array.isArray(subscriptionsData.subscriptions) ? subscriptionsData.subscriptions : [];
      setSubscriptions(nextSubscriptions);
      setEventTypes(Array.isArray(eventsData.eventTypes) ? eventsData.eventTypes : []);
      setSelectedId((current) => nextSubscriptions.some((item) => item.id === current) ? current : (nextSubscriptions[0]?.id || ""));
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    void load();
  }, [authLoading, user, router, load]);

  const loadDeliveries = useCallback(async (before?: string, append = false) => {
    if (!selectedId) {
      deliveryRequestId.current += 1;
      setDeliveries([]);
      setDeliveryCursor(null);
      setDeliveryLoading(false);
      setDeliveryFailed(false);
      return;
    }
    const requestId = append ? deliveryRequestId.current : ++deliveryRequestId.current;
    setDeliveryLoading(true);
    setDeliveryFailed(false);
    const params = new URLSearchParams({ subscription_id: selectedId, limit: "20" });
    if (deliveryFilter) params.set("status", deliveryFilter);
    if (deliveryEventFilter) params.set("event_type", deliveryEventFilter);
    if (before) params.set("before", before);
    try {
      const response = await apiFetch(`/api/integrations/webhooks/deliveries?${params.toString()}`);
      const data = await response.json().catch(() => ({})) as ApiResult;
      if (!response.ok) throw new Error("delivery_load_failed");
      if (requestId !== deliveryRequestId.current) return;
      const rows = Array.isArray(data.deliveries) ? data.deliveries : [];
      setDeliveries((current) => append ? current.concat(rows) : rows);
      setDeliveryCursor(typeof data.nextCursor === "string" ? data.nextCursor : null);
    } catch {
      if (requestId === deliveryRequestId.current) setDeliveryFailed(true);
    } finally {
      if (requestId === deliveryRequestId.current) setDeliveryLoading(false);
    }
  }, [selectedId, deliveryFilter, deliveryEventFilter]);

  useEffect(() => {
    setDeliveries([]);
    setDeliveryCursor(null);
    void loadDeliveries();
  }, [loadDeliveries]);

  const errorMessage = async (response: Response, fallback: string) => {
    const data = await response.json().catch(() => ({})) as ApiResult;
    return data.error || fallback;
  };

  const toggleEvent = (key: string, selected: string[], setSelected: (value: string[]) => void) => {
    setSelected(selected.includes(key) ? selected.filter((item) => item !== key) : selected.length < 50 ? [...selected, key] : selected);
  };

  const createSubscription = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || newEvents.length === 0) return;
    setBusy("create"); setActionError(""); setNotice(""); setNewSecret("");
    try {
      const response = await apiFetch("/api/integrations/webhooks", { method: "POST", body: JSON.stringify({ url: newUrl.trim(), events: newEvents, retryPolicy: newPolicy }) });
      const data = await response.json().catch(() => ({})) as ApiResult;
      if (!response.ok || !data.webhook) throw new Error(data.error || tn("actionFailed"));
      setNewSecret(data.webhook.secret);
      setNewUrl(""); setNewEvents([]); setNewPolicy(DEFAULT_RETRY_POLICY); setNotice(tc("done"));
      await load();
      setSelectedId(data.webhook.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const saveSubscription = async (subscription: Subscription) => {
    if (busy || editEvents.length === 0) return;
    setBusy(subscription.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/${encodeURIComponent(subscription.id)}`, { method: "PUT", body: JSON.stringify({ url: editUrl.trim(), events: editEvents, retryPolicy: editPolicy }) });
      if (!response.ok) throw new Error(await errorMessage(response, tn("actionFailed")));
      setEditingId(""); setNotice(tc("done")); await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const setSubscriptionActive = async (subscription: Subscription) => {
    if (busy) return;
    setBusy(subscription.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/${encodeURIComponent(subscription.id)}`, { method: "PUT", body: JSON.stringify({ isActive: !isActive(subscription) }) });
      if (!response.ok) throw new Error(await errorMessage(response, tn("actionFailed")));
      setNotice(tc("done")); await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const testSubscription = async (subscription: Subscription) => {
    if (busy) return;
    setBusy("test:" + subscription.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/${encodeURIComponent(subscription.id)}/test`, { method: "POST", body: "{}" });
      if (!response.ok) throw new Error(await errorMessage(response, tn("actionFailed")));
      setSelectedId(subscription.id); setDeliveryFilter(""); setNotice(t("testQueued"));
      await loadDeliveries();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const rotateSecret = async (subscription: Subscription) => {
    if (busy) return;
    setBusy("rotate:" + subscription.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/${encodeURIComponent(subscription.id)}/rotate-secret`, { method: "POST", body: JSON.stringify({ graceSeconds: rotationOverlap ? 3600 : 0 }) });
      const data = await response.json().catch(() => ({})) as { error?: string; secret?: string };
      if (!response.ok || !data.secret) throw new Error(data.error || tn("actionFailed"));
      setNewSecret(data.secret); setNotice(tc("done")); setConfirmRotateId("");
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const deleteSubscription = async (subscription: Subscription) => {
    if (busy) return;
    setBusy("delete:" + subscription.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/${encodeURIComponent(subscription.id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error(await errorMessage(response, tn("actionFailed")));
      setConfirmDeleteId(""); setNotice(tc("done"));
      if (selectedId === subscription.id) setDeliveryFilter("");
      await load();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const retryDelivery = async (delivery: Delivery) => {
    if (busy || !activeSubscription) return;
    setBusy("retry:" + delivery.id); setActionError(""); setNotice("");
    try {
      const response = await apiFetch(`/api/integrations/webhooks/deliveries/${encodeURIComponent(delivery.id)}/retry`, { method: "POST", body: "{}" });
      if (!response.ok) throw new Error(await errorMessage(response, tn("actionFailed")));
      setDeliveryFilter(""); setNotice(t("retryQueued"));
      await loadDeliveries();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : tn("actionFailed"));
    } finally { setBusy(""); }
  };

  const copySecret = async () => {
    if (!newSecret) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(newSecret);
      else {
        const input = document.createElement("textarea");
        input.value = newSecret; input.setAttribute("readonly", ""); input.style.position = "fixed"; input.style.opacity = "0";
        document.body.appendChild(input); input.select();
        const success = document.execCommand("copy"); input.remove();
        if (!success) throw new Error("copy_failed");
      }
      setCopied(true); window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError(t("copyFailed"));
    }
  };

  const eventChoices = (selected: string[], setSelected: (value: string[]) => void, idPrefix: string) => (
    <div className="mt-3 grid gap-2 sm:grid-cols-2">
      {eventTypes.map((event) => {
        const inputId = idPrefix + "-" + event.key;
        return <label key={event.key} htmlFor={inputId} className="flex cursor-pointer items-start gap-2 rounded-xl border border-gray-100 p-3 text-left hover:border-primary/30">
          <input id={inputId} type="checkbox" checked={selected.includes(event.key)} onChange={() => toggleEvent(event.key, selected, setSelected)} className="mt-0.5 h-4 w-4 accent-primary" />
          <span className="min-w-0"><span className="block text-xs font-bold text-gray-900">{event.name}</span><span className="mt-0.5 block break-all text-[10px] text-primary/65">{event.key}</span><span className="mt-1 block text-[11px] leading-relaxed text-gray-500">{event.description}</span></span>
        </label>;
      })}
    </div>
  );

  const retryControls = (policy: RetryPolicy, setPolicy: (value: RetryPolicy) => void, idPrefix: string) => (
    <div className="space-y-2"><h3 className="text-sm font-bold text-gray-800">{t("retryPolicy")}</h3><p className="text-xs text-gray-500">{t("retryPolicyHint")}</p><div className="grid gap-2 sm:grid-cols-3">
      <label htmlFor={idPrefix + "-retries"} className="text-[11px] font-semibold text-gray-600">{t("maxRetries")}<select id={idPrefix + "-retries"} value={String(policy.max_retries)} onChange={(event) => setPolicy({ ...policy, max_retries: Number(event.target.value) })} className="mt-1 min-h-10 w-full rounded-xl border border-gray-200 bg-white px-2 text-xs">{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
      <label htmlFor={idPrefix + "-backoff"} className="text-[11px] font-semibold text-gray-600">{t("backoffMultiplier")}<select id={idPrefix + "-backoff"} value={String(policy.backoff_multiplier)} onChange={(event) => setPolicy({ ...policy, backoff_multiplier: Number(event.target.value) })} className="mt-1 min-h-10 w-full rounded-xl border border-gray-200 bg-white px-2 text-xs">{[1, 1.5, 2].map((value) => <option key={value} value={value}>×{value}</option>)}</select></label>
      <label htmlFor={idPrefix + "-delay"} className="text-[11px] font-semibold text-gray-600">{t("initialDelay")}<select id={idPrefix + "-delay"} value={String(policy.initial_delay_ms)} onChange={(event) => setPolicy({ ...policy, initial_delay_ms: Number(event.target.value) })} className="mt-1 min-h-10 w-full rounded-xl border border-gray-200 bg-white px-2 text-xs">{[100, 250, 500, 1000, 2000, 5000, 10000].map((value) => <option key={value} value={value}>{value >= 1000 ? (value / 1000) + " s" : value + " ms"}</option>)}</select></label>
    </div></div>
  );

  if (authLoading || loading) return <section role="status" className="mx-auto flex min-h-[55vh] max-w-4xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={26} /><span className="sr-only">{tc("loading")}</span></section>;

  return <section className="mx-auto max-w-4xl space-y-5 px-4 py-6 pb-28 sm:py-10">
    <header className="flex items-start gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><Webhook size={24} /></div><div className="min-w-0"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary/60">{t("eyebrow")}</p><h2 className="mt-1 text-3xl font-bold text-primary">{t("title")}</h2><p className="mt-2 text-sm leading-relaxed text-gray-600">{t("intro")}</p></div><button type="button" aria-label={tc("refresh")} onClick={() => void load()} disabled={loading} className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-white text-primary disabled:opacity-50"><RefreshCw size={16} className={loading ? "animate-spin" : ""} /></button></header>

    {loadFailed && <div role="alert" className="flex items-center justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800"><span>{tn("loadFailed")}</span><button type="button" onClick={() => void load()} className="rounded-lg p-2"><RefreshCw size={16} /></button></div>}
    {actionError && <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800">{actionError}</p>}
    {notice && <p role="status" className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

    {newSecret && <section role="status" className="rounded-2xl border border-amber-300 bg-amber-50 p-4"><div className="flex items-start gap-3"><Shield size={19} className="mt-0.5 shrink-0 text-amber-800" /><div className="min-w-0 flex-1"><h2 className="text-sm font-bold text-amber-950">{t("secretTitle")}</h2><p className="mt-1 text-xs leading-relaxed text-amber-900">{t("secretHint")}</p><code className="mt-3 block overflow-x-auto rounded-xl bg-white px-3 py-3 text-xs text-gray-900">{newSecret}</code><button type="button" onClick={() => void copySecret()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-amber-900 px-3 text-xs font-bold text-white"><Clipboard size={14} />{copied ? tc("copied") : tc("copy")}</button></div><button type="button" aria-label={tc("close")} onClick={() => { setNewSecret(""); setCopied(false); }} className="rounded-lg p-2 text-amber-900"><X size={16} /></button></div></section>}

    <form onSubmit={(event) => void createSubscription(event)} className="space-y-4 rounded-3xl border border-primary/10 bg-white p-5 shadow-sm">
      <div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-primary/5 text-primary"><Plus size={18} /></span><div><h2 className="text-lg font-bold text-gray-900">{t("createTitle")}</h2><p className="text-xs text-gray-500">{t("createIntro")}</p></div></div>
      <label className="block text-sm font-semibold text-gray-800">{t("endpointUrl")}<input type="url" required value={newUrl} onChange={(event) => setNewUrl(event.target.value)} placeholder="https://example.com/meetzo/events" className="mt-2 min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm outline-none focus:border-primary" /></label>
      {retryControls(newPolicy, setNewPolicy, "create")}
      <div><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-bold text-gray-800">{t("eventTypes")}</h3><span className="text-xs text-gray-500">{newEvents.length}/50</span></div><p className="mt-1 text-xs text-gray-500">{t("eventHint")}</p>{eventChoices(newEvents, setNewEvents, "create")}</div>
      <button type="submit" disabled={Boolean(busy) || newEvents.length === 0 || eventTypes.length === 0 || subscriptions.length >= 20} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-white disabled:opacity-50">{busy === "create" ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}{tc("add")}</button>
    </form>

    <section className="space-y-3"><div className="flex items-center justify-between"><h2 className="text-xl font-bold text-primary">{t("subscriptions")}</h2><span className="rounded-full bg-primary/5 px-3 py-1 text-xs font-semibold text-primary">{subscriptions.length}/20</span></div>
      {subscriptions.length === 0 ? <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-center text-sm text-gray-500">{t("emptySubscriptions")}</div> : subscriptions.map((subscription) => <article key={subscription.id} className={`space-y-4 rounded-3xl border bg-white p-4 shadow-sm sm:p-5 ${selectedId === subscription.id ? "border-primary/30" : "border-primary/10"}`}>
        <div className="flex flex-wrap items-start gap-3"><button type="button" onClick={() => { setSelectedId(subscription.id); setEditingId(""); setConfirmDeleteId(""); }} className="min-w-0 flex-1 text-left"><span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${isActive(subscription) ? "bg-emerald-500" : "bg-gray-400"}`} /><strong className="text-sm text-gray-900">{isActive(subscription) ? t("active") : t("disabled")}</strong><ChevronDown size={14} className="text-gray-400" /></span><span className="mt-1 block break-all text-xs text-gray-600">{subscription.url}</span></button><span className="rounded-full bg-gray-100 px-2.5 py-1 text-[10px] font-semibold text-gray-600">{subscription.events.length}/50</span></div>
        {editingId === subscription.id ? <div className="space-y-3 rounded-2xl bg-gray-50 p-3"><label className="block text-xs font-semibold text-gray-700">{t("endpointUrl")}<input type="url" required value={editUrl} onChange={(event) => setEditUrl(event.target.value)} className="mt-1 min-h-10 w-full rounded-xl border border-gray-200 bg-white px-3 text-sm" /></label>{retryControls(editPolicy, setEditPolicy, "edit-" + subscription.id)}<div><h3 className="text-xs font-bold text-gray-700">{t("eventTypes")}</h3>{eventChoices(editEvents, setEditEvents, "edit-" + subscription.id)}</div><div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(busy) || editEvents.length === 0} onClick={() => void saveSubscription(subscription)} className="min-h-10 rounded-xl bg-primary px-3 text-xs font-bold text-white disabled:opacity-50">{busy === subscription.id ? tc("saving") : tc("save")}</button><button type="button" onClick={() => setEditingId("")} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700">{tc("cancel")}</button></div></div> : <>
          <div className="flex flex-wrap gap-1.5">{subscription.events.map((key) => <span key={key} className="rounded-lg bg-primary/5 px-2 py-1 text-[10px] font-medium text-primary">{key}</span>)}</div>
          <div className="grid gap-2 rounded-2xl bg-gray-50 p-3 text-[11px] text-gray-600 sm:grid-cols-2"><p><strong>{t("lastSuccess")}:</strong> {formatDate(subscription.last_success_at)}</p><p><strong>{t("lastFailure")}:</strong> {formatDate(subscription.last_failure_at)}</p><p><strong>{t("failures")}:</strong> {Number(subscription.failure_count || 0)}</p><p><strong>{t("maxAttempts")}:</strong> {subscription.retryPolicy?.max_retries ?? 5}</p><p><strong>{t("initialDelay")}:</strong> {subscription.retryPolicy?.initial_delay_ms ?? 1000} ms</p><p><strong>{t("backoffMultiplier")}:</strong> ×{subscription.retryPolicy?.backoff_multiplier ?? 2}</p></div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={Boolean(busy) || !isActive(subscription)} onClick={() => void testSubscription(subscription)} className="min-h-10 rounded-xl bg-primary px-3 text-xs font-bold text-white disabled:opacity-50">{busy === "test:" + subscription.id ? <Loader2 size={15} className="inline animate-spin" /> : null}{t("testDelivery")}</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => void setSubscriptionActive(subscription)} className="min-h-10 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700 disabled:opacity-50">{isActive(subscription) ? t("disable") : t("enable")}</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setEditingId(subscription.id); setEditUrl(subscription.url); setEditEvents(subscription.events); setEditPolicy(subscription.retryPolicy || DEFAULT_RETRY_POLICY); }} className="min-h-10 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700 disabled:opacity-50">{tc("edit")}</button>
            <button type="button" disabled={Boolean(busy)} onClick={() => { setNewSecret(""); setRotationOverlap(false); setConfirmRotateId(confirmRotateId === subscription.id ? "" : subscription.id); }} className="min-h-10 rounded-xl border border-gray-200 px-3 text-xs font-semibold text-gray-700 disabled:opacity-50">{t("rotateSecret")}</button>
            {confirmRotateId === subscription.id && <div className="space-y-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{!rotationOverlap && <p>{t("confirmRotate")}</p>}<label className="flex items-start gap-2"><input type="checkbox" checked={rotationOverlap} onChange={(event) => setRotationOverlap(event.target.checked)} /><span>{t("rotationOverlap")}</span></label><div className="flex gap-3"><button type="button" disabled={Boolean(busy)} onClick={() => void rotateSecret(subscription)} className="font-bold underline">{tc("confirm")}</button><button type="button" onClick={() => setConfirmRotateId("")}>{tc("cancel")}</button></div></div>}
            {confirmDeleteId === subscription.id ? <span className="flex flex-wrap items-center gap-2 rounded-xl bg-rose-50 px-3 py-1.5 text-xs text-rose-900"><span>{t("confirmDelete")}</span><button type="button" disabled={Boolean(busy)} onClick={() => void deleteSubscription(subscription)} className="font-bold underline">{busy === "delete:" + subscription.id ? tc("processing") : tc("confirm")}</button><button type="button" onClick={() => setConfirmDeleteId("")}>{tc("cancel")}</button></span> : <button type="button" disabled={Boolean(busy)} onClick={() => setConfirmDeleteId(subscription.id)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-200 px-3 text-xs font-semibold text-rose-700 disabled:opacity-50"><Trash2 size={14} />{tc("delete")}</button>}
          </div>
        </>}
      </article>)}
    </section>

    <section className="space-y-3 rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-primary">{t("deliveryHistory")}</h2><p className="mt-1 text-xs text-gray-500">{activeSubscription?.url || t("selectSubscription")}</p></div><div className="flex flex-wrap items-center gap-2"><button type="button" aria-label={tc("refresh")} disabled={!selectedId || deliveryLoading} onClick={() => void loadDeliveries()} className="grid h-10 w-10 place-items-center rounded-xl border border-gray-200 text-primary disabled:opacity-40"><RefreshCw size={15} className={deliveryLoading ? "animate-spin" : ""} /></button><label className="text-xs font-semibold text-gray-600">{t("status")}<select value={deliveryFilter} onChange={(event) => setDeliveryFilter(event.target.value)} className="ml-2 min-h-10 rounded-xl border border-gray-200 bg-white px-2 text-xs"><option value="">{t("allStatuses")}</option>{STATUS_KEYS.map((status) => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}</select></label><label className="text-xs font-semibold text-gray-600">{t("eventTypes")}<select value={deliveryEventFilter} onChange={(event) => setDeliveryEventFilter(event.target.value)} className="ml-2 min-h-10 max-w-44 rounded-xl border border-gray-200 bg-white px-2 text-xs"><option value="">{t("allEvents")}</option>{eventTypes.map((event) => <option key={event.key} value={event.key}>{event.key}</option>)}</select></label></div></div>
      {deliveryFailed && <div role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">{tn("loadFailed")}</div>}
      {!selectedId ? <p className="rounded-2xl bg-gray-50 px-4 py-5 text-center text-sm text-gray-500">{t("selectSubscription")}</p> : deliveries.length === 0 && !deliveryLoading ? <p className="rounded-2xl bg-gray-50 px-4 py-5 text-center text-sm text-gray-500">{t("emptyDeliveries")}</p> : <div className="space-y-2">{deliveries.map((delivery) => <article key={delivery.id} className="rounded-2xl border border-gray-100 p-3"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${delivery.status === "delivered" ? "bg-emerald-50 text-emerald-700" : delivery.status === "failed" || delivery.status === "abandoned" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>{delivery.status.replace(/_/g, " ")}</span><strong className="break-all text-xs text-gray-900">{delivery.event_type}</strong><span className="ml-auto text-[10px] text-gray-500">{formatDate(delivery.created_at)}</span></div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-gray-500"><span>{t("attempts")}: {delivery.attempt}</span>{delivery.response_status ? <span>HTTP {delivery.response_status}</span> : null}{delivery.next_retry_at ? <span>{t("nextRetry")}: {formatDate(delivery.next_retry_at)}</span> : null}</div>{(delivery.response_body || delivery.last_error) && <details className="mt-2 rounded-lg bg-gray-50 px-2.5 py-2 text-[10px] leading-relaxed text-gray-600"><summary className="cursor-pointer font-semibold">{t("responsePreview")}</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words">{(delivery.response_body || delivery.last_error || "").slice(0, 1000)}</pre></details>}{(delivery.status === "failed" || delivery.status === "abandoned") && activeSubscription && <button type="button" disabled={Boolean(busy) || !isActive(activeSubscription)} onClick={() => void retryDelivery(delivery)} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-primary/20 px-2.5 text-[11px] font-bold text-primary disabled:opacity-50"><RotateCw size={13} />{busy === "retry:" + delivery.id ? tc("processing") : t("retryDelivery")}</button>}</article>)}</div>}
      {deliveryLoading && <p role="status" className="flex items-center justify-center gap-2 py-2 text-xs text-gray-500"><Loader2 size={14} className="animate-spin" />{tc("loading")}</p>}
      {deliveryCursor && <button type="button" disabled={deliveryLoading} onClick={() => void loadDeliveries(deliveryCursor, true)} className="min-h-10 w-full rounded-xl border border-gray-200 text-xs font-semibold text-gray-700 disabled:opacity-50">{tn("loadMore")}</button>}
    </section>
  </section>;
}
