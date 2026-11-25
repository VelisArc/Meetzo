"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, Bell, Check, CheckCheck, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";

const CATEGORIES = ["social", "match", "message", "event", "meetup", "safety", "billing", "gamification", "system"] as const;
type Category = (typeof CATEGORIES)[number];
type Notification = { id: string; category: Category; kind: string; title: string; body: string; url: string; readAt: string | null; createdAt: string; priority: number };
type Channel = "inApp" | "push" | "email";
type Preferences = { inApp: Record<Category, boolean>; push: Record<Category, boolean>; email: Record<Category, boolean>; digestFrequency: "off" | "daily" | "weekly"; digestHour: number };
type ListResponse = { items?: Notification[]; nextCursor?: string | null; unreadCount?: number };

const DEFAULT_CHANNELS = Object.fromEntries(CATEGORIES.map((category) => [category, false])) as Record<Category, boolean>;
const DEFAULT_PREFERENCES: Preferences = { inApp: { ...DEFAULT_CHANNELS }, push: { ...DEFAULT_CHANNELS }, email: { ...DEFAULT_CHANNELS }, digestFrequency: "off", digestHour: 9 };
const LOCKED_CATEGORIES = new Set<Category>(["safety", "billing"]);

export default function NotificationCenter() {
  const t = useTranslations("notificationsCenter");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"inbox" | "preferences">("inbox");
  const [category, setCategory] = useState<"all" | Category>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const categoryName = useCallback((value: Category) => value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()), []);
  const loadPage = useCallback(async (reset: boolean, requestedCursor: string | null = null) => {
    if (reset) setRefreshing(true);
    else setLoadingMore(true);
    setError("");
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (category !== "all") params.set("category", category);
      if (unreadOnly) params.set("unread", "1");
      if (includeArchived) params.set("archived", "1");
      if (!reset && requestedCursor) params.set("cursor", requestedCursor);
      const response = await apiFetch(`/api/notifications?${params.toString()}`);
      const data = await response.json().catch(() => ({})) as ListResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "load_failed");
      const nextItems = Array.isArray(data.items) ? data.items : [];
      setItems((current) => reset ? nextItems : [...current, ...nextItems.filter((item) => !current.some((existing) => existing.id === item.id))]);
      setCursor(data.nextCursor || null);
      setUnreadCount(Number(data.unreadCount || 0));
    } catch {
      setError(t("loadFailed"));
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [category, unreadOnly, includeArchived, t]);

  const loadPreferences = useCallback(async () => {
    try {
      const response = await apiFetch("/api/notifications/preferences");
      if (!response.ok) throw new Error("preferences_failed");
      const data = await response.json() as Preferences;
      setPreferences({ ...DEFAULT_PREFERENCES, ...data });
    } catch { setError(t("loadFailed")); }
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { router.replace("/auth"); return; }
    void loadPage(true);
    void loadPreferences();
  }, [authLoading, user, user?.uid, category, unreadOnly, router, loadPage, loadPreferences]);

  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);

  async function markRead(item: Notification) {
    if (item.readAt) return;
    setBusy(item.id); setError("");
    try {
      const response = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "read_failed");
      setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
      setItems((current) => unreadOnly ? current.filter((row) => row.id !== item.id) : current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
      setNotice(t("updated"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  async function openItem(item: Notification) {
    setBusy(item.id); setError("");
    try {
      const action = item.readAt ? "seen" : "read";
      const response = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/${action}`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "open_failed");
      if (!item.readAt) {
        setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
        setItems((current) => unreadOnly ? current.filter((row) => row.id !== item.id) : current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
      }
      const href = safeInternalHref(item.url);
      if (href) router.push(href as never);
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  async function updateItem(item: Notification, action: "archive" | "delete") {
    setBusy(`${action}:${item.id}`); setError(""); setNotice("");
    try {
      const method = action === "delete" ? "DELETE" : "POST";
      const endpoint = action === "archive" ? `/api/notifications/${encodeURIComponent(item.id)}/archive` : `/api/notifications/${encodeURIComponent(item.id)}`;
      const response = await apiFetch(endpoint, { method, body: action === "archive" ? "{}" : undefined });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "update_failed");
      setItems((current) => current.filter((row) => row.id !== item.id));
      if (!item.readAt) setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
      setNotice(t("updated"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  async function markAllRead() {
    if (busy) return;
    setBusy("all"); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/notifications/read-all", { method: "POST", body: JSON.stringify(category === "all" ? {} : { category }) });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "read_all_failed");
      setUnreadCount(Number(data.unreadCount || 0));
      setItems((current) => unreadOnly ? current.filter((item) => item.readAt) : current.map((item) => category === "all" || item.category === category ? { ...item, readAt: item.readAt || new Date().toISOString() } : item));
      setNotice(t("markedAll"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  async function updatePreference(channel: Channel, categoryKey: Category, value: boolean) {
    if (busy || LOCKED_CATEGORIES.has(categoryKey)) return;
    setBusy(`${channel}:${categoryKey}`); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/notifications/preferences", { method: "PUT", body: JSON.stringify({ [channel]: { [categoryKey]: value } }) });
      const data = await response.json().catch(() => ({})) as Preferences & { error?: string };
      if (!response.ok) throw new Error(data.error || "preferences_failed");
      setPreferences({ ...DEFAULT_PREFERENCES, ...data });
      setNotice(t("updated"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  async function updateDigest(value: Preferences["digestFrequency"]) {
    if (busy) return;
    setBusy("digest"); setError(""); setNotice("");
    try {
      const response = await apiFetch("/api/notifications/preferences", { method: "PUT", body: JSON.stringify({ digestFrequency: value }) });
      const data = await response.json().catch(() => ({})) as Preferences & { error?: string };
      if (!response.ok) throw new Error(data.error || "preferences_failed");
      setPreferences({ ...DEFAULT_PREFERENCES, ...data });
      setNotice(t("updated"));
    } catch { setError(t("actionFailed")); }
    finally { setBusy(""); }
  }

  if (authLoading || initialLoading) return <main className="mx-auto flex min-h-[55vh] max-w-4xl items-center justify-center px-4"><Loader2 className="animate-spin text-primary" size={26} /><span className="sr-only">{tc("loading")}</span></main>;

  return <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 pb-28 sm:py-10">
    <header className="flex items-start gap-3"><div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary/5 text-primary"><Bell size={23} /></div><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-[.16em] text-primary/60">{unreadCount}</p><h1 className="mt-1 text-3xl font-bold text-primary">{t("title")}</h1><p className="mt-2 text-sm leading-relaxed text-gray-600">{t("intro")}</p></div><button aria-label={tc("refresh")} onClick={() => void loadPage(true)} disabled={refreshing} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-white text-primary disabled:opacity-50"><RefreshCw className={refreshing ? "animate-spin" : ""} size={16} /></button></header>
    {(notice || error) && <p role={error ? "alert" : "status"} className={`rounded-2xl px-4 py-3 text-sm ${error ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"}`}>{error || notice}</p>}
    <div className="flex flex-wrap items-center gap-2"><button type="button" onClick={() => setTab("inbox")} aria-pressed={tab === "inbox"} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${tab === "inbox" ? "bg-primary text-white" : "border bg-white text-primary"}`}>{t("inbox")}</button><button type="button" onClick={() => setTab("preferences")} aria-pressed={tab === "preferences"} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${tab === "preferences" ? "bg-primary text-white" : "border bg-white text-primary"}`}>{t("preferences")}</button></div>

    {tab === "inbox" ? <section className="rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center gap-3"><label className="text-xs font-semibold text-gray-600"><span className="sr-only">{t("categoryFilter")}</span><select value={category} onChange={(event) => setCategory(event.target.value as "all" | Category)} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="all">{t("allCategories")}</option>{CATEGORIES.map((value) => <option key={value} value={value}>{categoryName(value)}</option>)}</select></label><label className="flex min-h-10 items-center gap-2 rounded-xl border border-gray-200 px-3 text-xs font-medium text-gray-700"><input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} className="h-4 w-4 accent-primary" />{t("unreadOnly")}</label><label className="flex min-h-10 items-center gap-2 rounded-xl border border-gray-200 px-3 text-xs font-medium text-gray-700"><input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} className="h-4 w-4 accent-primary" />{t("showArchived")}</label><button type="button" onClick={() => void markAllRead()} disabled={busy === "all" || unreadCount === 0} className="ml-auto inline-flex min-h-10 items-center gap-2 rounded-full border px-3 text-xs font-semibold text-primary disabled:opacity-40">{busy === "all" ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={15} />}{t("markAllRead")}</button></div>
      {items.length === 0 ? <div className="rounded-2xl bg-gray-50 px-4 py-10 text-center"><Bell size={24} className="mx-auto text-gray-400" /><p className="mt-3 text-sm text-gray-600">{t("empty")}</p></div> : <div className="divide-y divide-gray-100">{items.map((item) => <article key={item.id} className={`flex items-start gap-3 py-4 ${item.readAt ? "" : "bg-primary/[0.025]"}`}><span className={`mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full ${item.readAt ? "bg-gray-100 text-gray-500" : "bg-primary/10 text-primary"}`}><Bell size={16} /></span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold text-gray-600">{categoryName(item.category)}</span><time className="text-[11px] text-gray-500" dateTime={item.createdAt}>{dateFormatter.format(new Date(item.createdAt))}</time></div><button type="button" onClick={() => void openItem(item)} className="mt-2 text-left text-sm font-bold text-gray-900 hover:text-primary">{item.title}</button>{item.body && <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-gray-600">{item.body}</p>}<div className="mt-3 flex flex-wrap gap-2">{!item.readAt && <button type="button" onClick={() => void markRead(item)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 rounded-full border px-3 text-[11px] font-semibold text-gray-700 disabled:opacity-50">{busy === item.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{t("markRead")}</button>}<button type="button" onClick={() => void updateItem(item, "archive")} disabled={Boolean(busy)} aria-label={t("archive")} className="grid h-8 w-8 place-items-center rounded-full border text-gray-600 disabled:opacity-50"><Archive size={13} /></button><button type="button" onClick={() => void updateItem(item, "delete")} disabled={Boolean(busy)} aria-label={t("delete")} className="grid h-8 w-8 place-items-center rounded-full border text-gray-600 disabled:opacity-50"><Trash2 size={13} /></button></div></div></article>)}</div>}
      {cursor && <div className="mt-4 text-center"><button type="button" onClick={() => void loadPage(false, cursor)} disabled={loadingMore} className="inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold disabled:opacity-50">{loadingMore && <Loader2 size={14} className="animate-spin" />}{t("loadMore")}</button></div>}
    </section> : <section className="rounded-3xl border border-primary/10 bg-white p-4 shadow-sm sm:p-5"><h2 className="text-lg font-bold text-gray-900">{t("channelPreferences")}</h2><p className="mt-1 text-xs text-gray-500">{t("lockedCategories")}</p><div className="mt-4 overflow-x-auto"><table className="w-full min-w-[600px] border-collapse text-left text-xs"><thead><tr><th className="p-3 font-semibold text-gray-500">{t("categoryFilter")}</th><th className="p-3 text-center font-semibold text-gray-500">{t("channelInApp")}</th><th className="p-3 text-center font-semibold text-gray-500">{t("channelPush")}</th><th className="p-3 text-center font-semibold text-gray-500">{t("channelEmail")}</th></tr></thead><tbody>{CATEGORIES.map((value) => <tr key={value} className="border-t border-gray-100"><th scope="row" className="p-3 font-medium text-gray-800">{categoryName(value)}{LOCKED_CATEGORIES.has(value) && <span className="ml-2 text-[10px] text-gray-400">{t("required")}</span>}</th>{(["inApp", "push", "email"] as const).map((channel) => <td key={channel} className="p-3 text-center"><input type="checkbox" aria-label={`${categoryName(value)} ${t(`channel${channel[0].toUpperCase()}${channel.slice(1)}`)}`} checked={preferences[channel]?.[value] !== false} disabled={Boolean(busy) || LOCKED_CATEGORIES.has(value)} onChange={(event) => void updatePreference(channel, value, event.target.checked)} className="h-4 w-4 accent-primary disabled:opacity-40" /></td>)}</tr>)}</tbody></table></div><div className="mt-5 flex flex-wrap items-center gap-3 border-t border-gray-100 pt-4"><label className="text-xs font-semibold text-gray-600">{t("digest")}</label><select value={preferences.digestFrequency} disabled={Boolean(busy)} onChange={(event) => void updateDigest(event.target.value as Preferences["digestFrequency"])} className="min-h-10 rounded-xl border border-gray-200 bg-white px-3 text-sm"><option value="off">{t("digestOff")}</option><option value="daily">{t("digestDaily")}</option><option value="weekly">{t("digestWeekly")}</option></select><span className="text-xs text-gray-500">{busy && <Loader2 size={13} className="inline animate-spin" />}</span></div></section>}
  </main>;
}

function safeInternalHref(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
  } catch { return null; }
}
