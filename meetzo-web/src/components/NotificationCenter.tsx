"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, Bell, CalendarDays, Check, CheckCheck, CreditCard, Heart, Loader2,
  Mail, MapPin, MessageCircle, RefreshCw, Settings2, Shield, Sparkles, Trash2, Trophy,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import ProfileImage from "@/components/ProfileImage";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { notifyNotificationsChanged } from "@/lib/notificationEvents";

const CATEGORIES = ["social", "match", "message", "event", "meetup", "safety", "billing", "gamification", "system"] as const;
type Category = (typeof CATEGORIES)[number];
type Notification = {
  id: string;
  category: Category;
  kind: string;
  title: string;
  body: string;
  url: string;
  imageUrl?: string | null;
  actorUid?: string | null;
  actorName?: string | null;
  actorPhoto?: string | null;
  actorVerified?: boolean;
  entityType?: string | null;
  entityId?: string | null;
  readAt: string | null;
  createdAt: string;
  priority: number;
  metadata?: Record<string, unknown>;
  isOfficial?: boolean;
};

function isCompanyNotification(item: Notification): boolean {
  const meta = item.metadata || {};
  return Boolean(
    item.isOfficial
    || meta.official === true
    || meta.highlight === true
    || item.kind === "broadcast"
    || item.kind.startsWith("company_")
  );
}
type Channel = "inApp" | "push" | "email";
type Preferences = { inApp: Record<Category, boolean>; push: Record<Category, boolean>; email: Record<Category, boolean>; digestFrequency: "off" | "daily" | "weekly"; digestHour: number; digestTimezone: string; updatedAt: string | null };
type ListResponse = { items?: Notification[]; nextCursor?: string | null; unreadCount?: number };

async function notificationRevision(): Promise<string | null> {
  try {
    const response = await apiFetch("/api/sync?clientId=web-notification-view&entityTypes=notification&cursor=latest");
    if (!response.ok) return null;
    const data = await response.json() as { nextCursor?: string };
    return typeof data.nextCursor === "string" ? data.nextCursor : null;
  } catch {
    return null;
  }
}

const DEFAULT_ENABLED = Object.fromEntries(CATEGORIES.map((category) => [category, true])) as Record<Category, boolean>;
const DEFAULT_DISABLED = Object.fromEntries(CATEGORIES.map((category) => [category, false])) as Record<Category, boolean>;
const DEFAULT_PREFERENCES: Preferences = {
  inApp: { ...DEFAULT_ENABLED },
  push: { ...DEFAULT_ENABLED },
  email: { ...DEFAULT_DISABLED },
  digestFrequency: "off",
  digestHour: 9,
  digestTimezone: "UTC",
  updatedAt: null,
};
const FALLBACK_TIME_ZONES = [
  "UTC", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Asia/Shanghai",
  "Australia/Sydney", "Europe/London", "Europe/Paris", "Europe/Istanbul", "Africa/Johannesburg",
  "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Sao_Paulo",
];
const LOCKED_CATEGORIES = new Set<Category>(["safety", "billing"]);
const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  social: Heart, match: Sparkles, message: MessageCircle, event: CalendarDays, meetup: MapPin,
  safety: Shield, billing: CreditCard, gamification: Trophy, system: Bell,
};
const CATEGORY_TONES: Record<Category, string> = {
  social: "bg-rose-50 text-rose-700", match: "bg-amber-50 text-amber-800",
  message: "bg-sky-50 text-sky-700", event: "bg-violet-50 text-violet-700",
  meetup: "bg-emerald-50 text-emerald-700", safety: "bg-orange-50 text-orange-800",
  billing: "bg-stone-100 text-stone-700", gamification: "bg-yellow-50 text-yellow-800",
  system: "bg-slate-100 text-slate-700",
};

export default function NotificationCenter() {
  const t = useTranslations("notificationsCenter");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<"inbox" | "preferences">("inbox");
  const [category, setCategory] = useState<"all" | Category>("all");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [officialOnly, setOfficialOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preferences, setPreferences] = useState<Preferences>(DEFAULT_PREFERENCES);
  const [digestHourDraft, setDigestHourDraft] = useState(DEFAULT_PREFERENCES.digestHour);
  const [digestTimezoneDraft, setDigestTimezoneDraft] = useState(DEFAULT_PREFERENCES.digestTimezone);
  const [timeZoneOptions, setTimeZoneOptions] = useState<string[]>(FALLBACK_TIME_ZONES);
  const [initialLoading, setInitialLoading] = useState(true);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [preferencesError, setPreferencesError] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const listRequestId = useRef(0);

  useEffect(() => {
    try {
      const intl = Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] };
      const zones = intl.supportedValuesOf?.("timeZone");
      if (zones?.length) setTimeZoneOptions(zones);
    } catch {
      setTimeZoneOptions(FALLBACK_TIME_ZONES);
    }
  }, []);

  const categoryName = useCallback((value: Category) => value.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()), []);
  const channelName = useCallback((value: Channel) => value === "inApp" ? t("channelInApp") : value === "push" ? t("channelPush") : t("channelEmail"), [t]);

  const loadPage = useCallback(async (reset: boolean, requestedCursor: string | null = null) => {
    const requestId = ++listRequestId.current;
    if (reset) {
      setRefreshing(true);
      setLoadFailed(false);
    } else {
      setLoadingMore(true);
    }
    setError("");
    try {
      const params = new URLSearchParams({ limit: "30" });
      if (category !== "all") params.set("category", category);
      if (unreadOnly) params.set("unread", "1");
      if (includeArchived) params.set("archived", "1");
      if (!reset && requestedCursor) params.set("cursor", requestedCursor);
      const response = await apiFetch("/api/notifications?" + params.toString());
      const data = await response.json().catch(() => ({})) as ListResponse & { error?: string };
      if (!response.ok) throw new Error(data.error || "load_failed");
      if (requestId !== listRequestId.current) return false;
      const nextItems = Array.isArray(data.items) ? data.items : [];
      if (reset) setSelectedIds(new Set());
      setItems((current) => {
        if (reset) return nextItems;
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...nextItems.filter((item) => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        })];
      });
      setCursor(data.nextCursor || null);
      setUnreadCount(Number(data.unreadCount || 0));
      return true;
    } catch {
      if (requestId !== listRequestId.current) return false;
      setLoadFailed(true);
      setError(t("loadFailed"));
      return false;
    } finally {
      if (requestId === listRequestId.current) {
        setInitialLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [category, unreadOnly, includeArchived, t]);

  const loadPreferences = useCallback(async () => {
    setPreferencesLoading(true);
    setPreferencesError("");
    try {
      const response = await apiFetch("/api/notifications/preferences");
      if (!response.ok) throw new Error("preferences_failed");
      const data = await response.json() as Partial<Preferences>;
      const normalized = normalizePreferences(data);
      if (!data.updatedAt) normalized.digestTimezone = getLocalTimeZone();
      setPreferences(normalized);
      setDigestHourDraft(normalized.digestHour);
      setDigestTimezoneDraft(normalized.digestTimezone);
    } catch {
      setPreferencesError(t("loadFailed"));
    } finally {
      setPreferencesLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.replace("/auth");
      return;
    }
    let active = true;
    let checking = false;
    let revision: string | null = null;
    const refreshIfChanged = async (initial = false) => {
      if (checking || !active || (!initial && document.visibilityState !== "visible")) return;
      checking = true;
      try {
        // Read the revision before loading the list so changes during the
        // request remain visible on the next check.
        const next = await notificationRevision();
        if (!active) return;
        if (initial || next === null || next !== revision) {
          if (await loadPage(true) && active) revision = next;
        }
      } finally {
        checking = false;
      }
    };
    void refreshIfChanged(true);
    const onFocus = () => { void refreshIfChanged(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timer = window.setInterval(onFocus, 60_000);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(timer);
    };
  }, [authLoading, user, router, loadPage]);

  useEffect(() => {
    if (authLoading || !user) return;
    void loadPreferences();
  }, [authLoading, user, loadPreferences]);

  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }), [locale]);

  async function markRead(item: Notification) {
    if (item.readAt) return;
    setBusy(item.id);
    setError("");
    setNotice("");
    try {
      const response = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/read`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "read_failed");
      setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
      setItems((current) => unreadOnly ? current.filter((row) => row.id !== item.id) : current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
      notifyNotificationsChanged();
      setNotice(t("updated"));
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function openItem(item: Notification) {
    setBusy(item.id);
    setError("");
    setNotice("");
    try {
      const action = item.readAt ? "seen" : "read";
      const response = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/${action}`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "open_failed");
      if (!item.readAt) {
        setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
        setItems((current) => unreadOnly ? current.filter((row) => row.id !== item.id) : current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
        notifyNotificationsChanged();
      }
      const fallbackUrl = item.url === "/likes"
        ? "/activity"
        : item.url && item.url !== "/notifications"
          ? item.url
          : item.category === "match" && item.entityId
            ? `/chat?match=${encodeURIComponent(item.entityId)}`
            : item.kind === "like" || item.kind === "super_like"
              ? "/activity"
              : item.actorUid
                ? `/?profile=${encodeURIComponent(item.actorUid)}`
                : item.url;
      const href = safeInternalHref(fallbackUrl);
      if (href) router.push(href as never);
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function updateItem(item: Notification, action: "archive" | "delete") {
    setBusy(action + ":" + item.id);
    setError("");
    setNotice("");
    try {
      const response = action === "archive"
        ? await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/archive`, { method: "POST", body: "{}" })
        : await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "update_failed");
      setItems((current) => current.filter((row) => row.id !== item.id));
      setSelectedIds((prev) => {
        if (!prev.has(item.id)) return prev;
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
      if (!item.readAt) setUnreadCount(Number(data.unreadCount ?? Math.max(0, unreadCount - 1)));
      notifyNotificationsChanged();
      setNotice(t("updated"));
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function markAllRead() {
    if (busy) return;
    setBusy("all");
    setError("");
    setNotice("");
    try {
      const response = await apiFetch("/api/notifications/read-all", { method: "POST", body: JSON.stringify(category === "all" ? {} : { category }) });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "read_all_failed");
      setUnreadCount(Number(data.unreadCount || 0));
      setItems((current) => unreadOnly ? current.filter((item) => item.readAt) : current.map((item) => category === "all" || item.category === category ? { ...item, readAt: item.readAt || new Date().toISOString() } : item));
      notifyNotificationsChanged();
      setNotice(t("markedAll"));
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  const selectedVisibleCount = useMemo(
    () => items.reduce((count, item) => count + (selectedIds.has(item.id) ? 1 : 0), 0),
    [items, selectedIds],
  );
  const allSelected = items.length > 0 && selectedVisibleCount === items.length;

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(items.map((item) => item.id)));
  }

  function toggleSelectItem(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function deleteSelected() {
    const ids = items.filter((item) => selectedIds.has(item.id)).map((item) => item.id);
    if (busy || ids.length === 0) return;
    setBusy("delete_selected");
    setError("");
    setNotice("");
    try {
      let totalDeleted = 0;
      let latestUnread = unreadCount;
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const response = await apiFetch("/api/notifications/delete-selected", {
          method: "POST",
          body: JSON.stringify({ ids: chunk }),
        });
        const data = await response.json().catch(() => ({})) as { error?: string; deleted?: number; unreadCount?: number };
        if (!response.ok) throw new Error(data.error || "delete_selected_failed");
        totalDeleted += Number(data.deleted ?? chunk.length);
        if (typeof data.unreadCount === "number") latestUnread = data.unreadCount;
      }
      const deletedSet = new Set(ids);
      setItems((current) => current.filter((row) => !deletedSet.has(row.id)));
      setSelectedIds(new Set());
      setUnreadCount(latestUnread);
      notifyNotificationsChanged();
      setNotice(t("deletedSelected", { count: totalDeleted }));
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function deleteAllNotifications() {
    if (busy || items.length === 0) return;
    setBusy("delete_all");
    setError("");
    setNotice("");
    try {
      const payload: Record<string, unknown> = {};
      if (category !== "all") payload.category = category;
      if (unreadOnly) payload.unread = true;
      if (includeArchived) payload.archived = true;
      const response = await apiFetch("/api/notifications/delete-all", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "delete_all_failed");
      setItems([]);
      setCursor(null);
      setSelectedIds(new Set());
      setUnreadCount(Number(data.unreadCount ?? 0));
      notifyNotificationsChanged();
      setNotice(t("deletedAll"));
    } catch {
      setError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function updatePreference(channel: Channel, categoryKey: Category, value: boolean) {
    if (busy || LOCKED_CATEGORIES.has(categoryKey)) return;
    setBusy(channel + ":" + categoryKey);
    setError("");
    setNotice("");
    setPreferencesError("");
    try {
      const response = await apiFetch("/api/notifications/preferences", { method: "PUT", body: JSON.stringify({ [channel]: { [categoryKey]: value } }) });
      const data = await response.json().catch(() => ({})) as Partial<Preferences> & { error?: string };
      if (!response.ok) throw new Error(data.error || "preferences_failed");
      setPreferences(normalizePreferences(data));
      setNotice(t("updated"));
    } catch {
      setPreferencesError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function updateDigest(value: Preferences["digestFrequency"]) {
    if (busy) return;
    setBusy("digest");
    setError("");
    setNotice("");
    setPreferencesError("");
    try {
      const response = await apiFetch("/api/notifications/preferences", { method: "PUT", body: JSON.stringify({ digestFrequency: value, digestHour: digestHourDraft, digestTimezone: digestTimezoneDraft }) });
      const data = await response.json().catch(() => ({})) as Partial<Preferences> & { error?: string };
      if (!response.ok) throw new Error(data.error || "preferences_failed");
      const normalized = normalizePreferences(data);
      setPreferences(normalized);
      setDigestHourDraft(normalized.digestHour);
      setDigestTimezoneDraft(normalized.digestTimezone);
      setNotice(t("updated"));
    } catch {
      setPreferencesError(t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  async function saveDigestSchedule() {
    if (busy) return;
    setBusy("digest_schedule");
    setPreferencesError("");
    setNotice("");
    try {
      const response = await apiFetch("/api/notifications/preferences", {
        method: "PUT",
        body: JSON.stringify({ digestHour: digestHourDraft, digestTimezone: digestTimezoneDraft.trim() }),
      });
      const data = await response.json().catch(() => ({})) as Partial<Preferences> & { error?: string };
      if (!response.ok) throw new Error(data.error || "preferences_failed");
      const normalized = normalizePreferences(data);
      setPreferences(normalized);
      setDigestHourDraft(normalized.digestHour);
      setDigestTimezoneDraft(normalized.digestTimezone);
      setNotice(t("updated"));
    } catch (error) {
      setPreferencesError(error instanceof Error && error.message.includes("time zone") ? t("digestTimezoneInvalid") : t("actionFailed"));
    } finally {
      setBusy("");
    }
  }

  if (authLoading || initialLoading) {
    return (
      <main className="mx-auto min-h-[40vh] w-full max-w-6xl space-y-3 px-3 py-4 sm:px-6 lg:px-8" aria-busy="true">
        <header className="flex items-center justify-between gap-3 border-b border-[#e8e5df] pb-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="h-9 w-9 shrink-0 animate-pulse bg-[#eeece7]" />
            <div className="min-w-0 flex-1 animate-pulse space-y-1.5">
              <div className="h-5 w-36 bg-[#eeece7]" />
              <div className="hidden h-3 w-56 bg-[#eeece7] sm:block" />
            </div>
          </div>
          <Loader2 className="shrink-0 animate-spin text-[#9a7b2e]" size={18} aria-hidden="true" />
          <span className="sr-only">{tc("loading")}</span>
        </header>
        <div className="border border-[#e8e5df] bg-white">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex animate-pulse gap-3 border-b border-[#eeece7] px-4 py-4 last:border-b-0 sm:px-5">
              <div className="h-9 w-9 shrink-0 bg-[#f1efe9]" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-28 bg-[#eeece7]" />
                <div className="h-4 w-2/3 bg-[#eeece7]" />
                <div className="h-3 w-full max-w-lg bg-[#eeece7]" />
              </div>
            </div>
          ))}
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl space-y-3 px-3 py-3 pb-24 sm:space-y-4 sm:px-6 sm:py-4 lg:px-8">
      <header className="flex items-center justify-between gap-2 border-b border-[#e4e0d7] pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center bg-[#f5eedb] text-[#80631e]" aria-hidden="true"><Bell size={16} /></span>
          <div className="min-w-0">
            <h1 className="font-serif text-xl leading-6 text-[#1a1a1a] sm:text-2xl">{t("title")}</h1>
            <p className="mt-0.5 hidden max-w-xl text-xs leading-4 text-[#6c6863] sm:block">{t("intro")}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {tab === "inbox" && <button type="button" aria-label={t("markAllRead")} title={t("markAllRead")} onClick={() => void markAllRead()} disabled={Boolean(busy) || unreadCount === 0} className="grid h-9 w-9 place-items-center border border-[#dedad1] bg-white text-[#6f571b] transition-colors hover:bg-[#f5f0e2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40">
            {busy === "all" ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={15} aria-hidden="true" />}
          </button>}
          {tab === "inbox" && <button type="button" aria-label={tc("refresh")} title={tc("refresh")} onClick={() => void loadPage(true)} disabled={refreshing} className="grid h-9 w-9 shrink-0 place-items-center border border-[#dedad1] bg-white text-[#494641] transition-colors hover:bg-[#f7f6f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] focus-visible:ring-offset-2 disabled:opacity-50">
            <RefreshCw className={refreshing ? "animate-spin" : ""} size={14} aria-hidden="true" />
          </button>}
        </div>
      </header>

      {(error && !(loadFailed && items.length === 0) || notice) && (
        <p role={error ? "alert" : "status"} className={error ? "border-l-2 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-800" : "border-l-2 border-emerald-700 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"}>
          {error || notice}
        </p>
      )}

      <div className="flex gap-4 border-b border-[#e5e1d8]">
        <button type="button" aria-pressed={tab === "inbox"} onClick={() => setTab("inbox")} className={tab === "inbox" ? "flex min-h-9 items-center gap-1.5 border-b-2 border-[#a27c25] px-1 text-[13px] font-semibold text-[#1a1a1a]" : "flex min-h-9 items-center gap-1.5 border-b-2 border-transparent px-1 text-[13px] font-medium text-[#77716a] transition-colors hover:text-[#1a1a1a]"}>
          <Bell size={13} aria-hidden="true" />{t("inbox")}<span className="grid h-4 min-w-4 place-items-center bg-[#f5eedb] px-1 text-[10px] font-semibold tabular-nums text-[#80631e]">{unreadCount > 99 ? "99+" : unreadCount}</span>
        </button>
        <button type="button" aria-pressed={tab === "preferences"} onClick={() => setTab("preferences")} className={tab === "preferences" ? "flex min-h-9 items-center gap-1.5 border-b-2 border-[#a27c25] px-1 text-[13px] font-semibold text-[#1a1a1a]" : "flex min-h-9 items-center gap-1.5 border-b-2 border-transparent px-1 text-[13px] font-medium text-[#77716a] transition-colors hover:text-[#1a1a1a]"}>
          <Settings2 size={13} aria-hidden="true" />{t("preferences")}
        </button>
      </div>

      {tab === "inbox" ? (
        <section className="border border-[#e4e0d7] bg-white">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[#e8e5df] bg-[#fbfaf8] p-2 sm:px-3">
            <label className="flex min-h-8 items-center border border-[#dedad1] bg-white px-2 text-[11px] font-semibold text-[#494641]">
              <span className="sr-only">{t("categoryFilter")}</span>
              <select value={category} onChange={(event) => setCategory(event.target.value as "all" | Category)} className="min-h-8 max-w-full bg-transparent pr-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25]">
                <option value="all">{t("allCategories")}</option>
                {CATEGORIES.map((value) => <option key={value} value={value}>{categoryName(value)}</option>)}
              </select>
            </label>
            <label className="flex min-h-8 cursor-pointer items-center gap-1.5 border border-[#dedad1] bg-white px-2 text-[11px] font-medium text-[#494641] transition-colors hover:bg-[#f7f6f2]">
              <input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} className="h-3 w-3 accent-[#9a7824] focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
              {t("unreadOnly")}
            </label>
            <label className="flex min-h-8 cursor-pointer items-center gap-1.5 border border-[#d4af37]/50 bg-[#fffaf0] px-2 text-[11px] font-semibold text-[#80631e] transition-colors hover:bg-[#f9efd2]">
              <input type="checkbox" checked={officialOnly} onChange={(event) => setOfficialOnly(event.target.checked)} className="h-3 w-3 accent-[#9a7824] focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
              <Shield size={11} aria-hidden="true" />{t("officialFilter")}
            </label>
            <label className="flex min-h-8 cursor-pointer items-center gap-1.5 border border-[#dedad1] bg-white px-2 text-[11px] font-medium text-[#494641] transition-colors hover:bg-[#f7f6f2]">
              <input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} className="h-3 w-3 accent-[#9a7824] focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
              <Archive size={12} aria-hidden="true" />{t("showArchived")}
            </label>
          </div>
          {items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8e5df] bg-[#f7f5ef] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-8 cursor-pointer items-center gap-1.5 border border-[#dedad1] bg-white px-2.5 text-[11px] font-semibold text-[#1a1a1a] transition-colors hover:bg-[#fbfaf8]">
                  <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} disabled={Boolean(busy)} className="h-3.5 w-3.5 accent-[#9a7824] focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
                  <span>{allSelected ? t("clearSelection") : t("selectAll")}</span>
                </label>
                {selectedVisibleCount > 0 && (
                  <>
                    <span className="text-[11px] font-semibold text-[#80631e]">{t("selectedCount", { count: selectedVisibleCount })}</span>
                    <button type="button" onClick={() => void deleteSelected()} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1.5 bg-rose-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:cursor-not-allowed disabled:opacity-50">
                      {busy === "delete_selected" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                      {t("deleteSelected")}
                    </button>
                  </>
                )}
              </div>
              <button type="button" onClick={() => void deleteAllNotifications()} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1.5 border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-50">
                {busy === "delete_all" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                {t("deleteAll")}
              </button>
            </div>
          )}

          {items.length === 0 ? (
            <div className="px-5 py-12 text-center sm:py-14">
              <div className="mx-auto grid h-12 w-12 place-items-center border border-[#e4e0d7] bg-[#f7f6f2] text-[#9a7b2e]">
                {loadFailed ? <RefreshCw size={21} aria-hidden="true" /> : <Bell size={21} aria-hidden="true" />}
              </div>
              <p className="mt-4 text-base font-semibold text-[#1a1a1a]">{loadFailed ? t("loadFailed") : t("empty")}</p>
              {loadFailed && <button type="button" onClick={() => void loadPage(true)} className="mt-4 inline-flex min-h-10 items-center gap-2 border border-[#1a1a1a] px-4 text-sm font-semibold text-[#1a1a1a] transition-colors hover:bg-[#1a1a1a] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] focus-visible:ring-offset-2">
                <RefreshCw size={14} aria-hidden="true" />{tc("refresh")}
              </button>}
            </div>
          ) : (
            <div>
              {items.filter((item) => !officialOnly || isCompanyNotification(item)).map((item) => {
                const CategoryIcon = CATEGORY_ICONS[item.category] || Bell;
                const categoryTone = CATEGORY_TONES[item.category] || CATEGORY_TONES.system;
                const official = isCompanyNotification(item);
                const createdAt = new Date(item.createdAt);
                const formattedDate = Number.isNaN(createdAt.getTime()) ? item.createdAt : dateFormatter.format(createdAt);
                const rowBusy = busy === item.id || busy === "archive:" + item.id || busy === "delete:" + item.id || busy === "delete_selected" || busy === "delete_all";
                const isSelected = selectedIds.has(item.id);
                const cardClass = official
                  ? "group grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2.5 border-b border-l-4 border-b-[#e9dec0] border-l-[#c49621] bg-gradient-to-r from-[#fffaf0] via-[#fffdf8] to-white px-3 py-4 last:border-b-0 sm:gap-x-3.5 sm:px-5 "
                  : item.readAt
                    ? "group grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2.5 border-b border-[#eeece7] px-3 py-4 last:border-b-0 sm:gap-x-3.5 sm:px-5 "
                    : "group grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-2.5 border-b border-l-2 border-b-[#eeece7] border-l-[#d4af37] bg-[#fcfbf8] px-3 py-4 last:border-b-0 sm:gap-x-3.5 sm:px-5 ";
                return (
                  <article key={item.id} className={cardClass + (isSelected ? "bg-[#f8f3e3]" : "")}>
                    <label className="mt-2.5 flex h-5 w-5 cursor-pointer items-center justify-center">
                      <input type="checkbox" checked={isSelected} onChange={() => toggleSelectItem(item.id)} disabled={Boolean(busy)} aria-label={item.title} className="h-3.5 w-3.5 accent-[#9a7824] focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
                    </label>
                    {!official && (item.actorPhoto || item.actorUid) ? (
                      <Link
                        href={item.actorUid ? { pathname: "/", query: { profile: item.actorUid } } : "/activity"}
                        aria-label={item.actorName || item.title}
                        className="mt-0.5 block size-10 shrink-0 overflow-hidden rounded-full bg-[#f0eee9] ring-1 ring-black/10"
                      >
                        <ProfileImage
                          src={item.actorPhoto || item.imageUrl || undefined}
                          alt={item.actorName || item.title}
                          className="size-10 rounded-full object-cover"
                        />
                      </Link>
                    ) : (
                      <span className={"mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full " + (official ? "bg-gradient-to-br from-[#d4af37] to-[#9a7824] text-white shadow-xs" : item.readAt ? "bg-[#f0eee9] text-[#77716a]" : "bg-[#f5eedb] text-[#80631e]")} aria-hidden="true">
                        {official ? <Sparkles size={16} strokeWidth={2} /> : <CategoryIcon size={16} strokeWidth={1.8} />}
                      </span>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
                        {official && (
                          <span className="inline-flex items-center gap-1 rounded-sm bg-[#9a7824] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-white">
                            <Shield size={10} aria-hidden="true" />
                            {t("officialBadge")}
                          </span>
                        )}
                        <span className={"inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] " + categoryTone}><CategoryIcon size={10} aria-hidden="true" />{categoryName(item.category)}</span>
                        <time className="text-[11px] text-[#77716a]" dateTime={item.createdAt}>{formattedDate}</time>
                        {!item.readAt && <span className="h-1.5 w-1.5 bg-[#b18b32]" aria-label={t("unreadOnly")} title={t("unreadOnly")} />}
                      </div>
                      <button type="button" onClick={() => void openItem(item)} disabled={Boolean(busy)} className="mt-1.5 block max-w-full text-left text-sm font-semibold leading-5 text-[#1a1a1a] transition-colors hover:text-[#8e7025] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] focus-visible:ring-offset-2 disabled:opacity-60">{item.title}</button>
                      {item.body && <p className="mt-1 whitespace-pre-wrap text-[13px] leading-5 text-[#6c6863]">{item.body}</p>}
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {!item.readAt && <button type="button" onClick={() => void markRead(item)} disabled={Boolean(busy)} className="inline-flex min-h-8 items-center gap-1 border border-[#dedad1] px-2.5 text-[11px] font-semibold text-[#494641] transition-colors hover:bg-[#f7f6f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] disabled:cursor-not-allowed disabled:opacity-50">
                          {busy === item.id ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{t("markRead")}
                        </button>}
                        <button type="button" onClick={() => void updateItem(item, "archive")} disabled={Boolean(busy)} aria-label={t("archive")} title={t("archive")} className="grid h-8 w-8 place-items-center border border-[#dedad1] text-[#6c6863] transition-colors hover:bg-[#f7f6f2] hover:text-[#1a1a1a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] disabled:cursor-not-allowed disabled:opacity-50">
                          {busy === "archive:" + item.id ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
                        </button>
                        <button type="button" onClick={() => void updateItem(item, "delete")} disabled={Boolean(busy)} aria-label={t("delete")} title={t("delete")} className="grid h-8 w-8 place-items-center border border-[#dedad1] text-[#6c6863] transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400 disabled:cursor-not-allowed disabled:opacity-50">
                          {busy === "delete:" + item.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      </div>
                    </div>
                    {rowBusy && <span className="sr-only" role="status">{tc("loading")}</span>}
                  </article>
                );
              })}
            </div>
          )}
          {cursor && items.length > 0 && <div className="border-t border-[#eeece7] px-4 py-4 text-center">
            <button type="button" onClick={() => void loadPage(false, cursor)} disabled={loadingMore} className="inline-flex min-h-9 items-center gap-2 border border-[#dedad1] px-4 text-sm font-semibold text-[#494641] transition-colors hover:bg-[#f7f6f2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] disabled:cursor-not-allowed disabled:opacity-50">
              {loadingMore && <Loader2 size={14} className="animate-spin" />}{t("loadMore")}
            </button>
          </div>}
        </section>
      ) : (
        <section className="border border-[#e4e0d7] bg-white">
          <div className="flex items-start gap-2.5 border-b border-[#e8e5df] px-4 py-3.5 sm:px-5">
            <span className="grid h-8 w-8 shrink-0 place-items-center bg-[#f5eedb] text-[#80631e]"><Settings2 size={16} aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold leading-5 text-[#1a1a1a]">{t("channelPreferences")}</h2>
              <p className="mt-0.5 text-xs leading-4 text-[#77716a]">{t("lockedCategories")}</p>
            </div>
          </div>

          {preferencesError && <p role="alert" className="mt-4 border-l-2 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-800">{preferencesError}</p>}
          {preferencesLoading ? (
            <div className="flex min-h-44 items-center justify-center gap-2 text-sm text-[#77716a]" aria-live="polite">
              <Loader2 size={17} className="animate-spin text-[#9a7b2e]" aria-hidden="true" /><span>{tc("loading")}</span>
            </div>
          ) : (
            <>
            <div className="px-3 sm:px-5">
              <div className="grid grid-cols-[minmax(0,1fr)_repeat(3,3.25rem)] items-end gap-1 border-b border-[#e8e5df] py-2 text-center sm:grid-cols-[minmax(0,1fr)_repeat(3,4rem)] sm:gap-2">
                <span className="text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-[#77716a]">{t("categoryFilter")}</span>
                {(["inApp", "push", "email"] as const).map((channel) => <span key={channel} className="break-words text-[9px] font-semibold uppercase leading-3 tracking-[0.04em] text-[#77716a]">{channelName(channel)}</span>)}
              </div>
                {CATEGORIES.map((value) => {
                  const CategoryIcon = CATEGORY_ICONS[value];
                  const locked = LOCKED_CATEGORIES.has(value);
                  return (
                    <div key={value} className="grid grid-cols-[minmax(0,1fr)_repeat(3,3.25rem)] items-center gap-1 border-b border-[#eeece7] py-2.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_repeat(3,4rem)] sm:gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className={"grid h-7 w-7 shrink-0 place-items-center " + CATEGORY_TONES[value]}><CategoryIcon size={14} aria-hidden="true" /></span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold leading-4 text-[#262421]">{categoryName(value)}</p>
                          {locked && <p className="mt-0.5 text-[9px] font-medium uppercase leading-3 tracking-[0.08em] text-[#8e7025]">{t("required")}</p>}
                        </div>
                      </div>
                      {(["inApp", "push", "email"] as const).map((channel) => {
                        const enabled = preferences[channel]?.[value] !== false;
                        return <div key={channel} className="flex justify-center">
                          <button type="button" role="switch" aria-checked={enabled} aria-label={categoryName(value) + " " + channelName(channel)} title={locked ? t("required") : undefined} disabled={Boolean(busy) || locked} onClick={() => void updatePreference(channel, value, !enabled)} className={"relative inline-flex h-[18px] w-8 shrink-0 items-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 " + (enabled ? "bg-[#9a7824]" : "bg-[#d8d4cc]")}>
                            <span aria-hidden="true" className={"absolute left-[2px] h-3 w-3 bg-white shadow-sm transition-transform " + (enabled ? "translate-x-4" : "")} />
                          </button>
                        </div>;
                      })}
                    </div>
                  );
                })}
              </div>

              <div className="mt-1 flex flex-col gap-2 border-t border-[#e8e5df] px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#494641]">
                  <span aria-hidden="true" className="grid h-7 w-7 place-items-center border border-[#e4e0d7] text-[#8e7025]"><Mail size={13} /></span>
                  <label htmlFor="notification-digest">{t("digest")}</label>
                </div>
                <select id="notification-digest" value={preferences.digestFrequency} disabled={Boolean(busy)} onChange={(event) => void updateDigest(event.target.value as Preferences["digestFrequency"])} className="min-h-9 w-full border border-[#dedad1] bg-white px-2.5 text-sm text-[#262421] outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] sm:ml-auto sm:w-56">
                  <option value="off">{t("digestOff")}</option>
                  <option value="daily">{t("digestDaily")}</option>
                  <option value="weekly">{t("digestWeekly")}</option>
                </select>
                {busy === "digest" && <Loader2 size={15} className="animate-spin text-[#9a7b2e]" aria-label={tc("loading")} />}
              </div>
              <div className="grid gap-3 border-t border-[#eeece7] px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end sm:px-5">
                <label htmlFor="notification-digest-hour" className="text-xs font-medium text-[#494641]">
                  {t("digestHour")}
                  <input id="notification-digest-hour" type="time" step={3600} value={`${String(digestHourDraft).padStart(2, "0")}:00`} disabled={Boolean(busy)} onChange={(event) => setDigestHourDraft(Number(event.target.value.slice(0, 2)))} className="mt-1 min-h-9 w-full border border-[#dedad1] bg-white px-2.5 text-sm text-[#262421] outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
                </label>
                <label htmlFor="notification-digest-timezone" className="text-xs font-medium text-[#494641]">
                  {t("digestTimeZone")}
                  <input id="notification-digest-timezone" aria-describedby="notification-digest-timezone-hint" type="text" list="notification-time-zones" value={digestTimezoneDraft} disabled={Boolean(busy)} onChange={(event) => setDigestTimezoneDraft(event.target.value)} className="mt-1 min-h-9 w-full border border-[#dedad1] bg-white px-2.5 text-sm text-[#262421] outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25]" />
                  <datalist id="notification-time-zones">{Array.from(new Set([...FALLBACK_TIME_ZONES, ...timeZoneOptions, digestTimezoneDraft].filter(Boolean))).map((zone) => <option key={zone} value={zone} />)}</datalist>
                </label>
                <button type="button" disabled={Boolean(busy) || (digestHourDraft === preferences.digestHour && digestTimezoneDraft.trim() === preferences.digestTimezone)} onClick={() => void saveDigestSchedule()} className="inline-flex min-h-9 items-center justify-center gap-2 border border-[#dedad1] px-3 text-sm font-semibold text-[#6f571b] transition-colors hover:bg-[#f5f0e2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#a27c25] disabled:cursor-not-allowed disabled:opacity-40">
                  {busy === "digest_schedule" && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}{t("saveDigestSchedule")}
                </button>
                <p id="notification-digest-timezone-hint" className="text-[11px] leading-4 text-[#77716a] sm:col-span-3">{t("digestTimezoneHint")}</p>
              </div>
            </>
          )}
        </section>
      )}
    </main>
  );
}

function normalizePreferences(value: Partial<Preferences>): Preferences {
  const digestHour = typeof value.digestHour === "number" && Number.isFinite(value.digestHour)
    ? Math.max(0, Math.min(23, Math.trunc(value.digestHour)))
    : DEFAULT_PREFERENCES.digestHour;
  return {
    inApp: { ...DEFAULT_PREFERENCES.inApp, ...(value.inApp || {}) },
    push: { ...DEFAULT_PREFERENCES.push, ...(value.push || {}) },
    email: { ...DEFAULT_PREFERENCES.email, ...(value.email || {}) },
    digestFrequency: value.digestFrequency === "daily" || value.digestFrequency === "weekly" ? value.digestFrequency : "off",
    digestHour,
    digestTimezone: typeof value.digestTimezone === "string" && value.digestTimezone.trim() ? value.digestTimezone.trim() : "UTC",
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : null,
  };
}

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function safeInternalHref(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}
