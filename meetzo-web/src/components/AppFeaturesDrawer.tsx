"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { FeedbackModal } from "@/components/FeedbackModal";
import { PWA_OPEN_EVENT } from "@/components/PwaInstallPrompt";
import { PLAY_STORE_URL } from "@/lib/appLinks";
import { disconnectSocket } from "@/lib/socket";
import { apiFetch } from "@/lib/database";
import { notifyNotificationsChanged } from "@/lib/notificationEvents";
import { AnimatePresence, motion } from "framer-motion";
import {
  Accessibility, ArrowRight, Bell, Brain, CalendarDays, CheckCheck, CheckCircle2, ChevronRight, Cookie,
  CreditCard, Crown, Download, FileText, Flag, Gift, Globe, Heart, HeartHandshake, HelpCircle,
  Loader2, LogOut, Mail, MessageCircle, NotebookPen, Receipt, RefreshCw, RotateCcw, Settings, ShieldCheck,
  Search, Sparkles, Trophy, UserRound, X, Send, Webhook, Zap as _Zap, ShoppingBag as _ShoppingBag, Sparkle as _Sparkle, UserPlus as _UserPlus, Users,
  type LucideIcon,
} from "lucide-react";

type FeaturePath =
  | "/search"
  | "/premium"
  | "/purchases"
  | "/referral"
  | "/profile"
  | "/gamification"
  | "/gifts"
  | "/couple"
  | "/coach"
  | "/capsules"
  | "/connection-intelligence"
  | "/travel"
  | "/group-chats"
  | "/groups"
  | "/debrief"
  | "/dates"
  | "/profile/coach"
  | "/profile-optimizer"
  | "/questions"
  | "/accessibility"
  | "/notifications"
  | "/events"
  | "/integrations"
  | "/support"
  | "/appeal"
  | "/safety"
  | "/guidelines"
  | "/child-safety"
  | "/terms"
  | "/privacy"
  | "/cookies"
  | "/refund"
  | "/data-deletion"
  | "/settings"
  | "/social-proof"
  | "/wellness"
  | "/virtual-events"
  | "/communities"
  | "/communities/groups"
  | "/loyalty"
  | "/wallet"
  | "/calls"
  | "/api-gateway";

type MenuEntry = {
  label: string;
  icon: LucideIcon;
  description?: string;
  href?: FeaturePath;
  active?: boolean;
  badgeCount?: number;
  onSelect?: () => void;
};

type DrawerNotification = {
  id: string;
  category: string;
  title: string;
  body: string;
  url: string;
  readAt: string | null;
  createdAt: string;
};

type NotificationListResponse = {
  items?: DrawerNotification[];
  unreadCount?: number;
  error?: string;
};

function notificationIcon(category: string): LucideIcon {
  if (category === "social") return Heart;
  if (category === "match") return Sparkles;
  if (category === "message") return MessageCircle;
  if (category === "event" || category === "meetup") return CalendarDays;
  if (category === "billing") return CreditCard;
  if (category === "safety") return ShieldCheck;
  if (category === "gamification") return Trophy;
  return Bell;
}

function safeNotificationHref(value: string): string | null {
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? url.pathname + url.search + url.hash : null;
  } catch {
    return null;
  }
}

export default function AppFeaturesDrawer({
  open,
  onClose,
  onUnreadCountChange,
  claimableRewardsCount = 0,
  onOpenSettings,
}: {
  open: boolean;
  onClose: () => void;
  onUnreadCountChange: (count: number) => void;
  claimableRewardsCount?: number;
  onOpenSettings: () => void;
}) {
  const t = useTranslations("settings");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const tg = useTranslations("giftsHub");
  const ta = useTranslations("accessibilityCenter");
  const tnc = useTranslations("notificationsCenter");
  const tm = useTranslations("meetupConcierge");
  const tpc = useTranslations("profileCoach");
  const tq = useTranslations("questions");
  const tsh = useTranslations("settingsHub");
  const te = useTranslations("eventsHub");
  const tw = useTranslations("webhookConsole");
  const ts = useTranslations("supportCenter");
  const tf = useTranslations("feedback");
  const tci = useTranslations("connectionIntelligence");
  const ttm = useTranslations("travelMode");
  const tac = useTranslations("aiCoach");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const dialogRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notifications, setNotifications] = useState<DrawerNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsFailed, setNotificationsFailed] = useState(false);
  const [notificationActionError, setNotificationActionError] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState("");
  const notificationRequestId = useRef(0);
  const notificationDate = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }), [locale]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [open, onClose]);

  const isActive = (href: FeaturePath) => pathname === href || pathname.startsWith(`${href}/`);
  const navigate = (href: FeaturePath) => {
    onClose();
    router.push(href);
  };

  const loadNotificationPreview = useCallback(async () => {
    const requestId = ++notificationRequestId.current;
    setNotificationsLoading(true);
    setNotificationsFailed(false);
    try {
      const response = await apiFetch("/api/notifications?limit=5");
      const data = await response.json().catch(() => ({})) as NotificationListResponse;
      if (!response.ok) throw new Error(data.error || "notifications_failed");
      if (requestId !== notificationRequestId.current) return;
      setNotifications(Array.isArray(data.items) ? data.items.slice(0, 5) : []);
      const nextCount = Math.max(0, Number(data.unreadCount || 0));
      setUnreadCount(nextCount);
      onUnreadCountChange(nextCount);
      setNotificationActionError(false);
    } catch {
      if (requestId === notificationRequestId.current) setNotificationsFailed(true);
    } finally {
      if (requestId === notificationRequestId.current) setNotificationsLoading(false);
    }
  }, [onUnreadCountChange]);

  useEffect(() => {
    if (!open || authLoading) return;
    if (!user) {
      setNotifications([]);
      setUnreadCount(0);
      onUnreadCountChange(0);
      return;
    }
    void loadNotificationPreview();
    const interval = window.setInterval(() => void loadNotificationPreview(), 60_000);
    return () => {
      window.clearInterval(interval);
      notificationRequestId.current += 1;
    };
  }, [open, authLoading, user, loadNotificationPreview, onUnreadCountChange]);

  const markAllNotificationsRead = async () => {
    if (notificationBusy || unreadCount === 0) return;
    setNotificationBusy("all");
    setNotificationActionError(false);
    try {
      const response = await apiFetch("/api/notifications/read-all", { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "read_all_failed");
      const nextCount = Math.max(0, Number(data.unreadCount || 0));
      const readAt = new Date().toISOString();
      setUnreadCount(nextCount);
      onUnreadCountChange(nextCount);
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || readAt })));
      notifyNotificationsChanged();
    } catch {
      setNotificationActionError(true);
    } finally {
      setNotificationBusy("");
    }
  };

  const openNotification = async (item: DrawerNotification) => {
    if (notificationBusy) return;
    setNotificationBusy(item.id);
    setNotificationActionError(false);
    try {
      const action = item.readAt ? "seen" : "read";
      const response = await apiFetch(`/api/notifications/${encodeURIComponent(item.id)}/${action}`, { method: "POST", body: "{}" });
      const data = await response.json().catch(() => ({})) as { error?: string; unreadCount?: number };
      if (!response.ok) throw new Error(data.error || "open_failed");
      if (!item.readAt) {
        const nextCount = Math.max(0, Number(data.unreadCount ?? unreadCount - 1));
        setUnreadCount(nextCount);
        onUnreadCountChange(nextCount);
        setNotifications((current) => current.map((row) => row.id === item.id ? { ...row, readAt: new Date().toISOString() } : row));
        notifyNotificationsChanged();
      }
      onClose();
      const href = safeNotificationHref(item.url);
      router.push((href || "/notifications") as never);
    } catch {
      setNotificationActionError(true);
    } finally {
      setNotificationBusy("");
    }
  };

  const membershipItems: MenuEntry[] = [
    { href: "/premium", icon: Crown, label: tn("premium"), description: t("premiumUpgradeDesc") },
    { href: "/purchases", icon: Receipt, label: t("myPurchases"), description: t("myPurchasesDesc") },
    { href: "/settings", icon: Settings, label: tsh("title"), description: tsh("subtitle") },
  ];

  const featureItems: MenuEntry[] = [
    { href: "/coach", icon: Brain, label: tn("coach"), description: tac("subtitle") },
    { href: "/capsules", icon: Mail, label: tn("capsules"), description: "Seal a letter or photo for a match, or your future self, and let it open later." },
    { href: "/search", icon: Search, label: tc("search") },
    { href: "/profile", icon: UserRound, label: t("editProfile") },
    { href: "/profile", icon: CheckCircle2, label: t("verification"), active: false },
    { href: "/gamification", icon: Trophy, label: t("rewardsHub"), badgeCount: claimableRewardsCount },
    { href: "/gifts", icon: Gift, label: tg("title") },
    { href: "/referral", icon: _UserPlus, label: "Invite Friends & Earn", description: "Invite friends with your code and share the Meetzo Android app." },
    { href: "/couple", icon: Heart, label: t("coupleSpace"), description: t("coupleSpaceDesc") },
    { href: "/connection-intelligence", icon: Brain, label: tci("title"), description: tci("subtitle") },
    { href: "/travel", icon: Globe, label: ttm("title"), description: ttm("subtitle") },
    { href: "/groups", icon: Users, label: "Groups", description: "Group chats, communities and circles — live conversations, posts, polls, events and calls in one place." },
    { href: "/debrief", icon: NotebookPen, label: "Date Debriefs", description: "Reflect privately after every date, spot your patterns, and compare notes with a match when you both opt in." },
    { href: "/dates", icon: CalendarDays, label: tm("title"), description: tm("intro") },
    { href: "/profile/coach", icon: Sparkles, label: tpc("title"), description: tpc("intro") },
    { href: "/profile-optimizer", icon: Brain, label: tc("profileOptimizer"), description: tc("profileOptimizerDesc") },
  { href: "/questions", icon: HeartHandshake, label: tq("title"), description: tq("intro") },
    { href: "/accessibility", icon: Accessibility, label: ta("title"), description: ta("intro") },
    { href: "/events", icon: CalendarDays, label: te("title"), description: te("intro") },
    { href: "/integrations", icon: Webhook, label: tw("title"), description: tw("intro") },
  ];

  const helpItems: MenuEntry[] = [
    { href: "/support", icon: HelpCircle, label: ts("title"), description: ts("intro") },
    { icon: Download, label: "Download Android App", description: "Google Play Store", onSelect: () => window.open(PLAY_STORE_URL, "_blank", "noopener,noreferrer") },
    { icon: Download, label: `${tc("pwaInstall")} Meetzo`, onSelect: () => requestAnimationFrame(() => window.dispatchEvent(new Event(PWA_OPEN_EVENT))) },
    { icon: MessageCircle, label: tf("title"), onSelect: () => setFeedbackOpen(true) },
    { href: "/appeal", icon: Flag, label: t("appeal") },
    { icon: Send, label: t("telegramBot"), description: "@MeetzoExclusiveBot", onSelect: () => window.open("https://t.me/MeetzoExclusiveBot", "_blank", "noopener,noreferrer") },
    { icon: Globe, label: t("website"), description: "meetzo.online", onSelect: () => window.open("https://www.meetzo.online", "_blank", "noopener,noreferrer") },
    { href: "/safety", icon: ShieldCheck, label: t("safety") },
    { href: "/guidelines", icon: FileText, label: t("guidelines") },
    { href: "/child-safety", icon: ShieldCheck, label: t("childSafety") },
    { href: "/terms", icon: FileText, label: t("terms") },
    { href: "/privacy", icon: ShieldCheck, label: t("privacyPolicy") },
    { href: "/cookies", icon: Cookie, label: t("cookies") },
    { href: "/refund", icon: RotateCcw, label: t("refund") },
    { href: "/data-deletion", icon: Flag, label: t("dataDeletion") },
  ];

  const renderItems = (items: MenuEntry[]) => items.map((item, index) => {
    const Icon = item.icon;
    const active = item.active ?? (item.href ? isActive(item.href) : false);
    const classes = `group flex min-h-10 w-full items-center gap-2 rounded-xl border border-transparent px-2 py-1.5 text-left transition-colors ${active ? "border-primary/10 bg-primary/7 text-primary" : "text-primary hover:border-primary/5 hover:bg-primary/5"}`;
    const contents = (
      <>
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${active ? "bg-white text-primary shadow-xs" : "bg-primary/5 text-primary/70 group-hover:bg-white"}`}>
          <Icon size={14} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span title={item.description} className="block truncate text-[12px] font-semibold leading-tight">{item.label}</span>
        </span>
        {(item.badgeCount ?? 0) > 0 && (
          <span className="shrink-0 min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-center text-[10px] font-bold leading-none tabular-nums text-white">
            {(item.badgeCount ?? 0) > 99 ? "99+" : item.badgeCount}
          </span>
        )}
        <ChevronRight size={13} className="shrink-0 text-primary/25 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </>
    );

    if (item.href) {
      return (
        <button key={`${item.href}-${index}`} type="button" onClick={() => navigate(item.href!)} className={classes} aria-current={active ? "page" : undefined}>
          {contents}
        </button>
      );
    }
    return (
      <button key={`${item.label}-${index}`} type="button" onClick={() => { onClose(); item.onSelect?.(); }} className={classes}>
        {contents}
      </button>
    );
  });

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      disconnectSocket();
      await signOut();
      onClose();
      router.push("/auth");
    } catch {
      setSigningOut(false);
      setConfirmSignOut(false);
    }
  };

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            key="app-features-drawer"
            className="fixed inset-0 z-[90] flex justify-end bg-black/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
            role="presentation"
          >
            <motion.aside
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="app-features-title"
              className="flex h-full w-full max-w-md flex-col bg-surface shadow-2xl"
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
              onMouseDown={(event) => event.stopPropagation()}
            >
              <header className="flex shrink-0 items-center justify-between border-b border-primary/10 px-5 py-4">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary/45">Meetzo</p>
                  <h2 id="app-features-title" className="mt-0.5 text-lg font-bold text-primary">{tn("more")}</h2>
                </div>
                <button ref={closeButtonRef} type="button" onClick={onClose} aria-label={tc("close")} className="rounded-full p-2 text-primary-muted transition-colors hover:bg-primary/5 hover:text-primary">
                  <X size={20} aria-hidden="true" />
                </button>
              </header>

              <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
                <section aria-labelledby="drawer-notifications-title" className="rounded-2xl border border-amber-200/70 bg-gradient-to-br from-amber-50/90 to-white p-3 shadow-sm">
                  <div className="flex items-start gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-700 shadow-xs">
                      <Bell size={17} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 id="drawer-notifications-title" className="text-sm font-bold text-primary">{tnc("title")}</h3>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {unreadCount > 0 && (
                            <span aria-label={`${tnc("title")} ${unreadCount}`} className="min-w-6 rounded-full bg-rose-500 px-2 py-0.5 text-center text-[10px] font-bold tabular-nums text-white">
                              {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void markAllNotificationsRead()}
                            disabled={notificationBusy !== "" || unreadCount === 0}
                            aria-label={tnc("markAllRead")}
                            title={tnc("markAllRead")}
                            className="grid h-8 w-8 place-items-center rounded-lg text-primary/60 transition-colors hover:bg-white hover:text-primary disabled:opacity-40"
                          >
                            {notificationBusy === "all" ? <Loader2 size={15} className="animate-spin" /> : <CheckCheck size={15} />}
                          </button>
                        </div>
                      </div>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-primary-muted">{tnc("intro")}</p>
                    </div>
                  </div>

                  {notificationActionError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-2.5 py-2 text-[11px] font-medium text-rose-700">{tnc("actionFailed")}</p>}
                  {notificationsLoading && notifications.length === 0 ? (
                    <div className="mt-3 flex items-center gap-2 rounded-xl bg-white/80 px-3 py-3 text-xs text-primary-muted">
                      <Loader2 size={14} className="animate-spin" aria-hidden="true" /> {tc("loading")}
                    </div>
                  ) : notificationsFailed ? (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-white/80 px-3 py-2.5">
                      <p role="alert" className="text-[11px] text-rose-700">{tnc("loadFailed")}</p>
                      <button type="button" onClick={() => void loadNotificationPreview()} aria-label={tc("refresh")} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-primary/60 hover:bg-primary/5 hover:text-primary">
                        <RefreshCw size={14} aria-hidden="true" />
                      </button>
                    </div>
                  ) : notifications.length === 0 ? (
                    <p className="mt-3 rounded-xl bg-white/80 px-3 py-3 text-center text-[11px] text-primary-muted">{tnc("empty")}</p>
                  ) : (
                    <div className="mt-3 space-y-1.5">
                      {notifications.map((item) => {
                        const Icon = notificationIcon(item.category);
                        const date = Number.isFinite(Date.parse(item.createdAt)) ? notificationDate.format(new Date(item.createdAt)) : "";
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => void openNotification(item)}
                            disabled={notificationBusy !== ""}
                            aria-label={`${item.title}. ${item.body}`}
                            className={`group flex w-full items-start gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${item.readAt ? "border-primary/5 bg-white/75 hover:bg-white" : "border-amber-200/70 bg-white hover:border-amber-300"}`}
                          >
                            <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${item.readAt ? "bg-primary/5 text-primary/60" : "bg-amber-50 text-amber-700"}`}>
                              {notificationBusy === item.id ? <Loader2 size={14} className="animate-spin" /> : <Icon size={14} aria-hidden="true" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-start justify-between gap-2">
                                <span className="line-clamp-1 text-[11px] font-semibold text-primary">{item.title || tnc("title")}</span>
                                {date && <time className="shrink-0 text-[9px] text-primary/45">{date}</time>}
                              </span>
                              <span className="mt-0.5 line-clamp-2 block text-[10px] leading-relaxed text-primary-muted">{item.body}</span>
                            </span>
                            {!item.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => navigate("/notifications")}
                    className="mt-2 flex min-h-9 w-full items-center justify-between rounded-xl px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-white"
                  >
                    {tnc("inbox")}
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </section>

                <section aria-labelledby="drawer-membership-title" className="rounded-2xl border border-primary/10 bg-white p-2 shadow-xs">
                  <h3 id="drawer-membership-title" className="mb-1 flex items-center gap-2 border-b border-primary/5 px-2 pb-2 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary-muted">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-amber-50 text-amber-700"><Crown size={14} aria-hidden="true" /></span>
                    {t("planBilling")}
                  </h3>
                  <div className="grid grid-cols-1 gap-1 min-[420px]:grid-cols-2">{renderItems(membershipItems)}</div>
                </section>
                <section aria-labelledby="drawer-features-title" className="rounded-2xl border border-primary/10 bg-white p-2 shadow-xs">
                  <h3 id="drawer-features-title" className="mb-1 flex items-center gap-2 border-b border-primary/5 px-2 pb-2 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary-muted">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-sky-50 text-sky-700"><UserRound size={14} aria-hidden="true" /></span>
                    {t("account")}
                  </h3>
                  <div className="grid grid-cols-1 gap-1 min-[420px]:grid-cols-2">{renderItems(featureItems)}</div>
                </section>
                <section aria-labelledby="drawer-help-title" className="rounded-2xl border border-primary/10 bg-white p-2 shadow-xs">
                  <h3 id="drawer-help-title" className="mb-1 flex items-center gap-2 border-b border-primary/5 px-2 pb-2 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary-muted">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-emerald-50 text-emerald-700"><ShieldCheck size={14} aria-hidden="true" /></span>
                    {t("helpLegal")}
                  </h3>
                  <div className="grid grid-cols-1 gap-1 min-[420px]:grid-cols-2">{renderItems(helpItems)}</div>
                </section>
              </div>

              <footer className="shrink-0 space-y-2 border-t border-primary/10 bg-surface px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
                <button
                  type="button"
                  onClick={() => confirmSignOut ? void handleSignOut() : setConfirmSignOut(true)}
                  disabled={signingOut}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-primary-muted transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/5 text-primary/60">
                    {signingOut ? <Loader2 size={16} className="animate-spin" /> : <LogOut size={16} />}
                  </span>
                  <span className="flex-1">{confirmSignOut ? t("confirm") : t("signOut")}</span>
                  {!signingOut && <ChevronRight size={15} className="text-primary/25" />}
                </button>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  <Settings size={16} aria-hidden="true" />
                  {tn("settings")}
                </button>
              </footer>
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
