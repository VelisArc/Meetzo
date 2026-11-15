"use client";

import { useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  getPendingVerifications, getProfilesForAdmin, getReports,
  updateReportStatus, setModerationStatus, setVerificationStatus,
  getAdminStats, getFeedback, updateFeedbackStatus,
  getAdminPayments, getAppeals, updateAppealStatus, getAdminRole,
  getAdminTeam, upsertAdminTeamMember, removeAdminTeamMember,
  getAdminUserDetail, getAdminAnalytics, getAdminIntegrations, getAdminReferrals, decideAdminReferral,
  type AdminReferralData,
  type AdminUserDetail, type AdminRole as AdminRoleType, type AdminTeamMember,
  type ReportRow, type FeedbackRow, type PaymentRow, type AppealRow,
  type AdminAnalytics, type AdminIntegrations,
} from "@/lib/database";
import type { UserProfile } from "@/types/profile";
import { countries as ALL_COUNTRIES } from "@/lib/countries";
import { getApiUrl } from "@/lib/api";

// countries is a literal tuple (as const); a Set gives O(1) membership with
// a plain-string signature.
const COUNTRY_SET: ReadonlySet<string> = new Set(ALL_COUNTRIES);
import {
  genderLabels, lookingForLabels, smokingLabels, drinkingLabels,
  exerciseLabels, dietLabels, kidsLabels, politicsLabels, religionLabels,
  ethnicityLabels, chronotypeLabels, zodiacLabels, languageLabels,
} from "@/types/profile";
import { Loading } from "@/components/Loading";
import {
  Shield, ShieldCheck, Flag, Users, Check, X, Ban, LayoutDashboard,
  MessageSquare, Mail, Copy, CheckCircle2, Search, IndianRupee, FileDown,
  Filter, Send, AlertCircle, CheckCircle, RefreshCw, Gavel,
  LogOut, ChevronRight, UserPlus, Heart, Inbox, UserCog, Eye,
  TrendingUp, CreditCard, CalendarDays, Activity, BarChart3,
  Database, HardDrive, Globe, Server, Gift, Crown,
  ArrowUpRight, Clock, ShieldAlert, UserCheck,
  type LucideIcon,
} from "lucide-react";

const ADMIN_UIDS = (process.env.NEXT_PUBLIC_ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean);

const DEAD_PROFILE_CUTOFF_MS = Date.now() - 30 * 24 * 60 * 60 * 1000;

type Tab = "dashboard" | "analytics" | "verifications" | "reports" | "users" | "payments" | "referrals" | "appeals" | "feedback" | "email" | "team";

type Tone = "neutral" | "info" | "ok" | "warn" | "danger" | "gold" | "violet";

const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-black/10 bg-black/[0.03] text-primary-muted",
  info: "border-sky-500/20 bg-sky-500/10 text-sky-700",
  ok: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  warn: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  danger: "border-rose-500/20 bg-rose-500/10 text-rose-600",
  gold: "border-accent/40 bg-accent/15 text-[#8a6a10]",
  violet: "border-violet-500/20 bg-violet-500/10 text-violet-700",
};

const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-primary/30",
  info: "bg-sky-500",
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
  gold: "bg-accent",
  violet: "bg-violet-500",
};

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  admin: "Administrator",
  manager: "Manager",
  viewer: "Viewer",
};

const ROLE_TONE: Record<string, Tone> = {
  owner: "gold",
  admin: "info",
  manager: "violet",
  viewer: "neutral",
};

const inputCls =
  "w-full border border-black/[0.08] bg-surface-muted/50 px-3 py-2 text-[11px] text-primary outline-none transition-colors placeholder:text-primary/30 focus:border-primary/40 focus:bg-surface";

const selectCls =
  "border border-black/[0.08] bg-surface-muted/50 px-2.5 py-1.5 text-[10.5px] font-medium text-primary outline-none transition-colors focus:border-primary/40";

interface AdminStats {
  users: number; newToday: number; matches: number; messages: number;
  openReports: number; openFeedback: number; totalFeedback: number;
}

const EMPTY_ADMIN_STATS = {
  swipesGiven: 0, likesReceived: 0, viewsReceived: 0, matches: 0,
  compliments: 0, reportsAgainst: 0, feedbackCount: 0, paymentsCount: 0,
  appealsCount: 0, messagesSent: 0, logins: 0,
};

const EMPTY_ADMIN_RECENT = {
  swipes: [], likes: [], views: [], matches: [],
  compliments: [], reports: [], feedback: [],
  payments: [], appeals: [], messages: [],
};

export default function AdminPage() {
  const t = useTranslations("admin");
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  // Redirect after commit, never as a render side effect.
  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [pendingVerifications, setPendingVerifications] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<{ totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[] } | null>(null);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [referrals, setReferrals] = useState<AdminReferralData>({ total: 0, counts: {}, rewards: { granted: 0, active: 0 }, items: [] });
  const [referralsLoading, setReferralsLoading] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<"all" | "dead" | "badloc" | "banned" | "suspended" | "verified" | "unverified" | "premium">("all");
  const [role, setRole] = useState<string | AdminRoleType | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [detailUid, setDetailUid] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [analytics, setAnalytics] = useState<AdminAnalytics | null>(null);
  const [integrations, setIntegrations] = useState<AdminIntegrations | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [integrationsError, setIntegrationsError] = useState<string | null>(null);
  const [analyticsUpdatedAt, setAnalyticsUpdatedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);

  const detailReqRef = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const tabStripRef = useRef<HTMLDivElement | null>(null);

  // Analytics + ecosystem snapshot: loaded lazily the first time the tab is
  // opened (and on manual refresh), so the console's initial paint stays fast.
  const loadAnalytics = useCallback(async () => {
    if (!user) return;
    setAnalyticsLoading(true);
    setAnalyticsError(null);
    setIntegrationsError(null);
    try {
      // The integrations probe depends on optional provider credentials. Its
      // failure must not hide the independent analytics snapshot.
      const [snapshotResult, integrationsResult] = await Promise.allSettled([
        getAdminAnalytics(),
        getAdminIntegrations(),
      ]);

      if (snapshotResult.status === "fulfilled" && snapshotResult.value) {
        setAnalytics(snapshotResult.value);
      } else if (snapshotResult.status === "rejected") {
        setAnalyticsError(snapshotResult.reason instanceof Error
          ? snapshotResult.reason.message
          : "Analytics snapshot unavailable. The API worker did not answer.");
      } else {
        setAnalyticsError("Analytics snapshot unavailable. The API worker did not answer.");
      }

      if (integrationsResult.status === "fulfilled" && integrationsResult.value) {
        setIntegrations(integrationsResult.value);
      } else if (integrationsResult.status === "fulfilled") {
        setIntegrations(null);
        setIntegrationsError("No integration status was returned by the API.");
      } else {
        setIntegrations(null);
        setIntegrationsError(integrationsResult.reason instanceof Error
          ? integrationsResult.reason.message
          : "Integration health is unavailable.");
      }
      setAnalyticsUpdatedAt(new Date().toISOString());
    } finally {
      setAnalyticsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (tab === "analytics" && user && !analytics && !analyticsLoading) {
      void loadAnalytics();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, user]);


  const openDetail = useCallback(async (uid: string) => {
    const seq = ++detailReqRef.current;
    setDetailUid(uid);
    const preloaded = profiles.find((p) => p.uid === uid);
    if (preloaded) {
      setDetailData({
        profile: preloaded,
        stats: EMPTY_ADMIN_STATS,
        recent: EMPTY_ADMIN_RECENT,
      });
    } else {
      setDetailData(null);
    }
    setDetailLoading(true);
    const d = await getAdminUserDetail(uid);
    if (seq !== detailReqRef.current) return;
    if (d) {
      setDetailData(d);
    }
    setDetailLoading(false);
  }, [profiles]);

  const tapConfirm = (key: string) => {
    if (confirm === key) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirm(null);
      return true;
    }
    setConfirm(key);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirm(null), 4000);
    return false;
  };

  // A row that silently disappears leaves the admin guessing. Every action
  // answers with one short line, then gets out of the way.
  const notify = useCallback((tone: "ok" | "danger", text: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ tone, text });
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const envAdmin = !!user && ADMIN_UIDS.includes(user.uid);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [verifications, reportRows, adminProfiles, feedbackRows, statsData, paymentData, appealRows, referralData] = await Promise.all([
        getPendingVerifications(), getReports("all", 500, 0), getProfilesForAdmin(500, ""),
        getFeedback("all", 500, 0), getAdminStats(), getAdminPayments(50, 0), getAppeals("all", 500, 0),
        getAdminReferrals(),
      ]);
      setPendingVerifications(verifications);
      setReports(reportRows);
      setProfiles(adminProfiles);
      setFeedback(feedbackRows);
      setStats(statsData);
      setPayments(paymentData);
      setAppeals(appealRows);
      setReferrals(referralData);
      setLastSyncAt(new Date().toISOString());
    } catch (err) {
      console.error("Admin load error:", err);
      setLoadError(String(err));
    }
    setLoading(false);
  }, []);

  // Every panel starts at its own top edge: switching sections after reading a
  // long queue should not drop you halfway down the next one. On narrow
  // screens the tab strip also glides the active tab into view.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0, behavior: "auto" });
    tabStripRef.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [tab]);

  useEffect(() => {
    if (authLoading || !user || role !== undefined) return;
    if (envAdmin) {
      setRole("owner");
      return;
    }
    void getAdminRole(user.uid).then((r: { role?: string } | string | null) => setRole(typeof r === "string" ? r : (r?.role ?? null)));
  }, [authLoading, user, role, envAdmin]);

  useEffect(() => {
    if (!authLoading && user && role !== undefined && role !== null) void loadAll();
  }, [authLoading, user, role, loadAll]);

  useEffect(() => {
    const q = userSearch.trim();
    if (!q) return;
    const timer = setTimeout(async () => {
      try {
        const found = await getProfilesForAdmin(100, q);
        if (userSearch.trim() === q) setProfiles(found);
      } catch (err) { console.error(err); }
    }, 350);
    return () => clearTimeout(timer);
  }, [userSearch]);

  if (authLoading || role === undefined) {
    return <div className="flex h-full items-center justify-center bg-surface-muted"><Loading /></div>;
  }
  if (!user) return null;
  if (role === null) {
    const copyUid = async () => {
      try {
        await navigator.clipboard.writeText(user.uid);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch { /* ignore */ }
    };
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-surface-muted px-6 text-center">
        <span className="flex h-16 w-16 items-center justify-center border border-black/[0.06] bg-surface text-primary/25">
          <Shield size={28} />
        </span>
        <div>
          <h1 className="font-serif text-xl font-bold tracking-tight text-primary">{t("accessDenied")}</h1>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-primary-muted">{t("accessDeniedDesc")}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Btn size="md" variant="primary" icon={copied ? <Check size={13} /> : <Copy size={13} />} onClick={() => void copyUid()}>
            {copied ? t("uidCopied") : t("copyUid")}
          </Btn>
          <Btn size="md" variant="ghost" onClick={() => router.push("/")}>Back to app</Btn>
        </div>
        <p className="max-w-xs text-[10px] leading-relaxed text-primary/40">{t("uidHint")}</p>
      </div>
    );
  }

  const canModerate = role === "owner" || role === "admin" || role === "manager";
  const canBroadcast = role === "owner" || role === "admin";
  const canManageTeam = role === "owner";

  const handleVerify = async (uid: string, status: "verified" | "rejected") => {
    setBusyId(uid);
    try {
      await setVerificationStatus(uid, status);
      await loadAll();
      notify("ok", status === "verified" ? "Verification approved." : "Verification rejected.");
    } catch (err) {
      console.error(err);
      notify("danger", "Verification could not be updated. Check the API connection and retry.");
    }
    setBusyId(null);
  };

  const handleBan = async (uid: string, banned: boolean) => {
    setBusyId(uid);
    try {
      await setModerationStatus(uid, banned ? "banned" : "clear");
      await loadAll();
      notify("ok", banned ? "Account banned." : "Account unbanned.");
    } catch (err) {
      console.error(err);
      notify("danger", "The ban could not be saved. Check the API connection and retry.");
    }
    setBusyId(null);
  };

  const handleReportStatus = async (id: string, status: ReportRow["status"]) => {
    setBusyId(id);
    try {
      await updateReportStatus(id, status, user.uid);
      await loadAll();
      notify("ok", `Report marked ${status}.`);
    } catch (err) {
      console.error(err);
      notify("danger", "The report could not be updated. Check the API connection and retry.");
    }
    setBusyId(null);
  };

  const handleFeedbackStatus = async (id: string, status: FeedbackRow["status"], reply?: string) => {
    setBusyId(id);
    try {
      await updateFeedbackStatus(id, status, reply);
      await loadAll();
      notify("ok", status === "replied" ? "Reply saved and sent." : `Feedback marked ${status}.`);
    } catch (err) {
      console.error(err);
      notify("danger", "The feedback could not be updated. Check the API connection and retry.");
    }
    setBusyId(null);
  };

  const handleAppealStatus = async (id: string, status: AppealRow["status"], input?: { adminReply?: string; action?: string }) => {
    setBusyId(id);
    try {
      await updateAppealStatus(id, status, input);
      await loadAll();
      notify("ok", status === "resolved" ? "Appeal resolved and access restored." : `Appeal marked ${status}.`);
    } catch (err) {
      console.error(err);
      notify("danger", "The appeal could not be updated. Check the API connection and retry.");
    }
    setBusyId(null);
  };

  const exportCsv = () => {
    const rows = [["uid", "name", "email", "verified", "plan", "moderation", "created"], ...filteredAdminProfiles.map((p) => [p.uid, p.fullName || "", p.email || "", p.verified, p.planTier, p.moderationStatus, new Date(p.createdAt).toISOString()])];
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meetzo-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredAdminProfiles = profiles.filter((p) => {
    const q = userSearch.trim().toLowerCase();
    if (q && !(p.fullName || "").toLowerCase().includes(q) && !(p.email || "").toLowerCase().includes(q) && !p.uid.toLowerCase().includes(q)) return false;
    if (userFilter === "dead") {
      const lastSeen = p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0;
      return lastSeen < DEAD_PROFILE_CUTOFF_MS;
    }
    if (userFilter === "badloc") return !COUNTRY_SET.has(p.location || "");
    if (userFilter === "banned") return p.moderationStatus === "banned";
    if (userFilter === "suspended") return p.moderationStatus === "warned";
    if (userFilter === "verified") return p.verified === "verified";
    if (userFilter === "unverified") return p.verified !== "verified";
    if (userFilter === "premium") return p.planTier !== "free";
    return true;
  });

  const userFilters: { id: typeof userFilter; label: string; count: number }[] = [
    { id: "all", label: t("filterAll"), count: profiles.length },
    { id: "badloc", label: "Bad Location", count: profiles.filter((p) => !COUNTRY_SET.has(p.location || "")).length },
    { id: "dead", label: t("filterDead"), count: profiles.filter((p) => (p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0) < DEAD_PROFILE_CUTOFF_MS).length },
    { id: "banned", label: t("filterBanned"), count: profiles.filter((p) => p.moderationStatus === "banned").length },
    { id: "suspended", label: t("filterSuspended"), count: profiles.filter((p) => p.moderationStatus === "warned").length },
    { id: "verified", label: t("filterVerified"), count: profiles.filter((p) => p.verified === "verified").length },
    { id: "unverified", label: t("filterUnverified"), count: profiles.filter((p) => p.verified !== "verified").length },
    { id: "premium", label: t("filterPremium"), count: profiles.filter((p) => p.planTier !== "free").length },
  ];

  const allTabs: { id: Tab; label: string; icon: LucideIcon; count?: number; tone?: Tone; blurb: string }[] = [
    { id: "dashboard", label: t("dashboard"), icon: LayoutDashboard, blurb: "Everything moving across the community right now." },
    { id: "analytics", label: "Analytics", icon: Activity, blurb: "Traffic, engagement, storage and live connection health." },
    { id: "verifications", label: t("verifications"), icon: ShieldCheck, count: pendingVerifications.length, tone: "warn", blurb: "Photo identity checks waiting for your call." },
    { id: "reports", label: t("reports"), icon: Flag, count: reports.filter((r) => r.status === "open").length, tone: "danger", blurb: "Behaviour reports filed by members." },
    { id: "appeals", label: t("appeals"), icon: Gavel, count: appeals.filter((a) => a.status === "open").length, tone: "info", blurb: "Members asking for a banned or warned account to be revisited." },
    { id: "users", label: t("users"), icon: Users, count: profiles.length, blurb: "Search, inspect, moderate and export member profiles." },
    { id: "feedback", label: t("feedback"), icon: MessageSquare, count: feedback.filter((f) => f.status === "open").length, tone: "ok", blurb: "Direct messages from members about the product." },
    { id: "payments", label: t("payments"), icon: IndianRupee, blurb: "Subscription revenue and payment attempts." },
    { id: "referrals", label: t("referrals"), icon: Gift, count: referrals.counts?.review ?? 0, tone: "violet", blurb: "Who invited whom, and which invites failed verification." },
    { id: "email", label: t("email"), icon: Mail, blurb: "Broadcast and transactional e-mail history." },
    { id: "team", label: "Team & access", icon: UserCog, blurb: "Who can open this console and what they are allowed to do." },
  ];

  const activeTab = allTabs.find((tb) => tb.id === tab) ?? allTabs[0];

  // Role-scoped navigation: broadcast and team management are surfaced only
  // to the roles that can actually use them (server enforces the same).
  const visibleTabs = allTabs.filter((tb) =>
    (tb.id !== "email" || canBroadcast) && (tb.id !== "team" || canManageTeam)
  );

  const navGroups: { label: string; items: typeof allTabs }[] = [
    { label: "Overview", items: visibleTabs.filter((tb) => tb.id === "dashboard" || tb.id === "analytics") },
    { label: "Moderation", items: visibleTabs.filter((tb) => tb.id === "verifications" || tb.id === "reports" || tb.id === "appeals") },
    { label: "Community", items: visibleTabs.filter((tb) => tb.id === "users" || tb.id === "feedback") },
    { label: "Operations", items: visibleTabs.filter((tb) => tb.id === "payments" || tb.id === "referrals" || tb.id === "email") },
    { label: "Access", items: visibleTabs.filter((tb) => tb.id === "team") },
  ].filter((g) => g.items.length > 0);

  const currentGroup = navGroups.find((g) => g.items.some((tb) => tb.id === tab))?.label ?? "Overview";
  const queueCounts = {
    verifications: pendingVerifications.length,
    reports: reports.filter((r) => r.status === "open").length,
    appeals: appeals.filter((a) => a.status === "open").length,
    feedback: feedback.filter((f) => f.status === "open").length,
    // A held invite is a member waiting on a decision, so it belongs in the
    // same attention count as the other queues.
    referrals: referrals.counts?.review ?? 0,
  };
  const refresh = () => void loadAll();
  const exit = () => router.push("/");

  return (
    <div className="flex h-full min-h-0 w-full overflow-hidden bg-surface-muted text-primary">
      {/* ── Sidebar (desktop) ── */}
      <aside className="hidden h-full w-64 shrink-0 flex-col border-r border-black/[0.07] bg-surface lg:flex">
        <div className="h-[3px] w-full shrink-0 bg-accent" />
        <div className="flex shrink-0 items-center gap-2.5 border-b border-black/[0.06] px-4 py-3.5">
          <div className="min-w-0">
            <p className="font-serif text-[15px] font-bold leading-none tracking-tight text-primary">Meetzo</p>
            <p className="mt-1 text-[8.5px] font-bold uppercase tracking-[0.24em] text-primary-muted">Admin console</p>
          </div>
        </div>

        <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {navGroups.map((g) => (
            <div key={g.label}>
              <p className="px-3 pb-1.5 text-[9px] font-bold uppercase tracking-[0.22em] text-primary/35">{g.label}</p>
              <div className="space-y-0.5">
                {g.items.map((tb) => {
                  const active = tab === tb.id;
                  return (
                    <button
                      key={tb.id}
                      onClick={() => setTab(tb.id)}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex w-full items-center gap-2.5 px-3 py-2 text-left text-[11.5px] font-semibold transition-[background-color,color,transform] duration-200 ${
                        active
                          ? "bg-primary text-white shadow-[0_6px_16px_-12px_rgba(26,26,26,0.7)]"
                          : "text-primary-muted hover:translate-x-[1px] hover:bg-black/[0.04] hover:text-primary"
                      }`}
                    >
                      <span
                        aria-hidden
                        className={`absolute inset-y-1.5 left-0 w-[2px] bg-accent transition-opacity duration-200 ${active ? "opacity-100" : "opacity-0"}`}
                      />
                      <tb.icon size={14} strokeWidth={active ? 2.3 : 1.8} className="shrink-0" />
                      <span className="flex-1 truncate">{tb.label}</span>
                      {typeof tb.count === "number" && tb.count > 0 && (
                        <span
                          className={`min-w-[20px] px-1 py-[1px] text-center text-[9px] font-bold tabular-nums transition-colors ${
                            active
                              ? "bg-white/20 text-white"
                              : "bg-black/[0.06] text-primary/60 group-hover:bg-black/[0.09]"
                          }`}
                        >
                          {tb.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-black/[0.06] px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="relative shrink-0">
              <Avatar size="sm" name={user.displayName || (role ? ROLE_LABEL[String(role)] : "Admin")} ring />
              <span className="absolute -bottom-[1px] -right-[1px] h-2 w-2 border-2 border-surface bg-emerald-500" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-primary">{role ? ROLE_LABEL[String(role)] : "Admin"}</p>
              <p className="truncate font-mono text-[9.5px] text-primary-muted">{user.uid.slice(0, 14)}…</p>
            </div>
            <span className="ml-auto shrink-0 text-[8px] font-bold uppercase tracking-[0.16em] text-emerald-600">Live</span>
          </div>
        </div>
      </aside>

      {/* ── Main column ── */}
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
        <header className="relative shrink-0 border-b border-black/[0.06] bg-surface">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-accent lg:hidden" />
          <div className="flex items-center gap-3 px-4 pt-[calc(0.9rem+env(safe-area-inset-top))] pb-3 lg:px-8 lg:py-3.5">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[8.5px] font-bold uppercase tracking-[0.24em] text-primary/40">
                <span aria-hidden className="block h-[2px] w-3 bg-accent" />
                {currentGroup}
              </p>
              <h1 className="mt-1 truncate font-serif text-[18px] font-bold leading-tight tracking-tight text-primary lg:text-[21px]">
                {activeTab?.label ?? t("title")}
              </h1>
              <p className="hidden max-w-lg truncate pt-0.5 text-[10.5px] text-primary-muted sm:block">
                {activeTab?.blurb ?? t("subtitle")}
              </p>
            </div>
            <span className="hidden shrink-0 sm:block">
              <Chip tone={role && String(role) in ROLE_TONE ? ROLE_TONE[String(role)] : "neutral"} dot>{role ? ROLE_LABEL[String(role)] : "Admin"}</Chip>
            </span>
            <span className="hidden shrink-0 items-center gap-1.5 text-[10px] font-medium text-primary-muted md:flex">
              {loading ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse bg-emerald-500" />
                  Syncing…
                </>
              ) : lastSyncAt ? (
                <>
                  <Clock size={11} className="text-primary/35" />
                  Synced {clockTime(lastSyncAt)}
                </>
              ) : null}
            </span>
            <Btn
              size="sm"
              variant="secondary"
              onClick={refresh}
              disabled={loading}
              icon={<RefreshCw size={13} className={loading ? "animate-spin" : ""} />}
              title="Refresh data"
            >
              <span className="hidden sm:inline">Refresh</span>
            </Btn>
            {role && <Btn size="sm" variant="secondary" onClick={() => router.push("/admin/ecosystem")}>Ops</Btn>}
            <Btn size="sm" variant="ghost" onClick={exit} icon={<LogOut size={13} />} title="Exit console">
              <span className="hidden md:inline">Exit</span>
            </Btn>
          </div>

          {/* A gold sheen while data refreshes — the console stays readable
              underneath instead of collapsing into skeletons. */}
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden transition-opacity duration-300 ${loading ? "opacity-100" : "opacity-0"}`}
          >
            <div className="h-full w-full animate-shimmer bg-[linear-gradient(90deg,transparent_0%,#D4AF37_55%,transparent_100%)] bg-[length:200%_100%]" />
          </div>

          {/* Mobile / tablet tab strip */}
          <nav
            ref={tabStripRef}
            className="flex snap-x gap-1.5 overflow-x-auto px-4 pb-2.5 [-ms-overflow-style:none] [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
          >
            {visibleTabs.map((tb) => {
              const active = tab === tb.id;
              return (
                <button
                  key={tb.id}
                  onClick={() => setTab(tb.id)}
                  data-active={active}
                  aria-current={active ? "page" : undefined}
                  className={`flex shrink-0 snap-start items-center gap-1.5 border px-2.5 py-1.5 text-[11px] font-semibold transition-[background-color,border-color,color,transform] duration-200 active:translate-y-[0.5px] ${
                    active
                      ? "border-primary bg-primary text-white shadow-[0_6px_16px_-12px_rgba(26,26,26,0.7)]"
                      : "border-black/[0.08] bg-surface text-primary-muted hover:border-black/20 hover:text-primary"
                  }`}
                >
                  <tb.icon size={13} />
                  {tb.label}
                  {typeof tb.count === "number" && tb.count > 0 && (
                    <span className={`px-1 text-[9px] font-bold tabular-nums ${active ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60"}`}>{tb.count}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        <main ref={mainRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {role === "viewer" && (
            <div className="flex items-center gap-2 border-b border-sky-500/15 bg-sky-500/[0.05] px-4 py-2.5 text-[10.5px] font-medium text-sky-700 lg:px-8">
              <Eye size={13} className="shrink-0" />
              View-only access — moderation and broadcast actions are disabled for your role.
            </div>
          )}
          <div className="mx-auto w-full max-w-7xl px-3.5 pt-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-5 lg:px-8 lg:pt-6 lg:pb-10">
          {loadError && (
            <div className="mb-4 flex items-center gap-3 border border-rose-500/20 bg-rose-500/[0.06] px-3.5 py-3 text-[11px] font-medium text-rose-700">
              <AlertCircle size={14} className="shrink-0" />
              <span className="min-w-0 flex-1">{t("loadError", { message: loadError })}</span>
              <Btn size="xs" variant="danger" onClick={() => void loadAll()}>Retry</Btn>
            </div>
          )}

          <div key={tab} className="admin-rise">
          {loading && !lastSyncAt ? (
            tab === "dashboard" ? <SkeletonPage /> : <SkeletonList />
          ) : tab === "dashboard" ? (
            <DashboardTab
              stats={stats}
              t={t}
              counts={queueCounts}
              profiles={profiles}
              reports={reports}
              feedback={feedback}
              appeals={appeals}
              payments={payments?.recent ?? []}
              verifications={pendingVerifications}
              onNavigate={setTab}
              onOpenDetail={openDetail}
            />
          ) : tab === "analytics" ? (
            <AnalyticsTab
              analytics={analytics}
              integrations={integrations}
              loading={analyticsLoading}
              error={analyticsError}
              integrationsError={integrationsError}
              updatedAt={analyticsUpdatedAt}
              onRefresh={() => void loadAnalytics()}
            />
          ) : tab === "verifications" ? (
            <div className="space-y-2">
              {pendingVerifications.length === 0 ? (
                <EmptyState icon={<ShieldCheck size={20} />} label={t("noVerifications")} hint="New identity checks will land here." />
              ) : (
                pendingVerifications.map((p) => (
                  <div key={p.uid} className={`${CARD} ${CARD_HOVER} flex flex-col gap-3 border-l-[3px] border-l-sky-400/70 p-3.5 sm:flex-row sm:items-center`}>
                    <Avatar size="lg" src={p.verifiedPhotoUrl} name={p.fullName} ring />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-xs font-bold text-primary">{p.fullName}</p>
                        <Chip tone="info" dot>pending</Chip>
                      </div>
                      <p className="truncate text-[10.5px] text-primary-muted">{p.email}</p>
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-primary-muted">
                        <Clock size={10} className="text-primary/30" />
                        {t("requested", { date: new Date(p.updatedAt).toLocaleDateString() })}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <Btn size="sm" variant="ghost" icon={<ChevronRight size={12} />} onClick={() => void openDetail(p.uid)}>
                        Profile
                      </Btn>
                      {canModerate && (
                        <>
                          <Btn
                            size="sm"
                            variant="successSoft"
                            confirm={confirm === `verify-${p.uid}`}
                            disabled={busyId === p.uid}
                            icon={<Check size={12} />}
                            onClick={() => { if (tapConfirm(`verify-${p.uid}`)) void handleVerify(p.uid, "verified"); }}
                          >
                            {confirm === `verify-${p.uid}` ? t("confirmTap") : t("approve")}
                          </Btn>
                          <Btn
                            size="sm"
                            variant="dangerSoft"
                            confirm={confirm === `verifyrej-${p.uid}`}
                            disabled={busyId === p.uid}
                            icon={<X size={12} />}
                            onClick={() => { if (tapConfirm(`verifyrej-${p.uid}`)) void handleVerify(p.uid, "rejected"); }}
                          >
                            {confirm === `verifyrej-${p.uid}` ? t("confirmTap") : t("reject")}
                          </Btn>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : tab === "reports" ? (
            <div className="space-y-2">
              {reports.length === 0 ? (
                <EmptyState icon={<Flag size={20} />} label={t("noReports")} hint="User reports will show up here for triage." />
              ) : (
                reports.map((r) => (
                  <div
                    key={r.id}
                    className={`${CARD} ${CARD_HOVER} border-l-[3px] ${statusAccent(r.status)} p-3.5`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-primary">{t("reportedUser", { uid: (r.reported_uid || "").slice(0, 8) })}</span>
                          <StatusChip status={r.status} />
                        </div>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-primary">
                          <span className="font-semibold text-primary/70">{t("reason")}</span> {r.reason}
                        </p>
                        {r.details && (
                          <p className="mt-0.5 text-[11px] leading-relaxed text-primary-muted">
                            <span className="font-semibold text-primary/70">{t("details")}</span> {r.details}
                          </p>
                        )}
                        <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] text-primary-muted">
                          <Clock size={10} className="text-primary/30" />
                          {new Date(r.created_at).toLocaleString()}
                          <span className="text-primary/20">·</span>
                          {t("reportedBy", { uid: (r.reporter_uid || "").slice(0, 8) })}
                        </p>
                      </div>
                      {canModerate && (
                        <div className="flex flex-wrap gap-1.5">
                          {r.status === "open" && (
                            <>
                              <Btn size="sm" variant="secondary" onClick={() => handleReportStatus(r.id, "reviewing")} disabled={busyId === r.id}>
                                {t("reviewing")}
                              </Btn>
                              <Btn
                                size="sm"
                                variant="ghost"
                                confirm={confirm === `repdismiss-${r.id}`}
                                onClick={() => { if (tapConfirm(`repdismiss-${r.id}`)) void handleReportStatus(r.id, "dismissed"); }}
                                disabled={busyId === r.id}
                              >
                                {confirm === `repdismiss-${r.id}` ? t("confirmTap") : t("dismiss")}
                              </Btn>
                            </>
                          )}
                          <Btn
                            size="sm"
                            variant="successSoft"
                            confirm={confirm === `represolve-${r.id}`}
                            onClick={() => { if (tapConfirm(`represolve-${r.id}`)) void handleReportStatus(r.id, "resolved"); }}
                            disabled={busyId === r.id}
                          >
                            {confirm === `represolve-${r.id}` ? t("confirmTap") : t("resolve")}
                          </Btn>
                          <Btn
                            size="sm"
                            variant="dangerSoft"
                            icon={<Ban size={12} />}
                            confirm={confirm === `repban-${r.reported_uid}`}
                            onClick={() => { if (tapConfirm(`repban-${r.reported_uid}`)) void handleBan(r.reported_uid, true); }}
                            disabled={busyId === r.id}
                          >
                            {confirm === `repban-${r.reported_uid}` ? t("confirmTap") : t("banUser")}
                          </Btn>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : tab === "users" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px] flex-1">
                  <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary/35" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder={t("searchUsers")}
                    className={`${inputCls} pl-9`}
                  />
                </div>
                <span className="hidden border border-black/[0.08] bg-surface px-2.5 py-2 text-[10.5px] font-semibold text-primary-muted sm:inline-block">
                  {filteredAdminProfiles.length} / {profiles.length}
                </span>
                <Btn size="md" variant="primary" icon={<FileDown size={13} />} onClick={exportCsv}>
                  {t("exportCsv")}
                </Btn>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {userFilters.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setUserFilter(f.id)}
                    className={`flex shrink-0 items-center gap-1.5 border px-2.5 py-1.5 text-[10.5px] font-semibold transition-colors ${
                      userFilter === f.id
                        ? "border-primary bg-primary text-white"
                        : "border-black/[0.08] bg-surface text-primary-muted hover:text-primary"
                    }`}
                  >
                    {f.label}
                    <span className={`px-1 text-[9px] font-bold tabular-nums ${userFilter === f.id ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60"}`}>{f.count}</span>
                  </button>
                ))}
              </div>

              {filteredAdminProfiles.length === 0 ? (
                <EmptyState icon={<Users size={20} />} label={t("noUsers")} hint="Try a different search term or filter." />
              ) : (
                <>
                  {/* Desktop — dense table */}
                  <div className="hidden border border-black/[0.06] bg-surface md:block">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="border-b border-black/[0.06] bg-surface-muted/70 text-[9.5px] font-bold uppercase tracking-[0.14em] text-primary-muted">
                            <th className="w-[34%] px-3.5 py-2.5 font-bold">{t("thUser")}</th>
                            <th className="w-[86px] px-3.5 py-2.5 font-bold">{t("thPlan")}</th>
                            <th className="w-[19%] px-3.5 py-2.5 font-bold">Location</th>
                            <th className="w-[190px] px-3.5 py-2.5 font-bold">{t("thStatus")}</th>
                            <th className="w-[104px] px-3.5 py-2.5 font-bold">{t("thDate")}</th>
                            {canModerate && <th className="px-3.5 py-2.5 text-right font-bold">Actions</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredAdminProfiles.map((p) => {
                            const badLoc = !COUNTRY_SET.has(p.location || "");
                            const loc = [p.city, badLoc ? null : p.location].filter(Boolean).join(", ");
                            return (
                              <tr
                                key={p.uid}
                                onClick={() => void openDetail(p.uid)}
                                className="group cursor-pointer border-b border-black/[0.04] transition-colors last:border-0 hover:bg-black/[0.025]"
                              >
                                <td className="px-3.5 py-2.5">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <Avatar size="sm" src={p.photos?.[0]} name={p.fullName} ring />
                                    <div className="min-w-0">
                                      <p className="max-w-[180px] truncate text-[11.5px] font-semibold text-primary">{p.fullName}</p>
                                      <p className="max-w-[180px] truncate text-[10px] text-primary-muted">{p.email || p.uid}</p>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <Chip tone={p.planTier !== "free" ? "gold" : "neutral"}>{p.planTier}</Chip>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <span className="max-w-[160px] truncate text-[10.5px] text-primary-muted">{loc || "—"}</span>
                                    {badLoc && <Chip tone="warn" title={`Location mismatch: "${p.location || "empty"}" is not a country`}>⚠ loc</Chip>}
                                  </div>
                                </td>
                                <td className="px-3.5 py-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    <Chip tone={p.verified === "verified" ? "info" : "neutral"} dot>{p.verified}</Chip>
                                    <Chip tone={p.moderationStatus === "banned" ? "danger" : p.moderationStatus === "warned" ? "warn" : "ok"} dot>{p.moderationStatus}</Chip>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3.5 py-2.5 text-[10.5px] text-primary-muted">{new Date(p.createdAt).toLocaleDateString()}</td>
                                {canModerate && (
                                  <td className="px-3.5 py-2.5 text-right">
                                    <Btn
                                      size="xs"
                                      variant={p.moderationStatus === "banned" ? "successSoft" : "dangerSoft"}
                                      icon={<Ban size={11} />}
                                      confirm={confirm === `userban-${p.uid}`}
                                      disabled={busyId === p.uid}
                                      onClick={(e) => { e.stopPropagation(); if (tapConfirm(`userban-${p.uid}`)) void handleBan(p.uid, p.moderationStatus !== "banned"); }}
                                    >
                                      {confirm === `userban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
                                    </Btn>
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Mobile — compact cards */}
                  <div className="space-y-2 md:hidden">
                    {filteredAdminProfiles.map((p) => (
                      <div
                        key={p.uid}
                        onClick={() => void openDetail(p.uid)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openDetail(p.uid); } }}
                        className={`${CARD} ${CARD_HOVER} cursor-pointer p-3.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
                      >
                        <div className="flex items-center gap-2.5">
                          <Avatar size="sm" src={p.photos?.[0]} name={p.fullName} ring />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[11.5px] font-semibold text-primary">{p.fullName}</p>
                            <p className="truncate text-[10px] text-primary-muted">{p.email || p.uid}</p>
                          </div>
                          {canModerate && (
                            <Btn
                              size="xs"
                              variant={p.moderationStatus === "banned" ? "successSoft" : "dangerSoft"}
                              confirm={confirm === `userban-${p.uid}`}
                              disabled={busyId === p.uid}
                              onClick={(e) => { e.stopPropagation(); if (tapConfirm(`userban-${p.uid}`)) void handleBan(p.uid, p.moderationStatus !== "banned"); }}
                            >
                              {confirm === `userban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
                            </Btn>
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          <Chip tone={p.planTier !== "free" ? "gold" : "neutral"}>{p.planTier}</Chip>
                          <Chip tone={p.verified === "verified" ? "info" : "neutral"} dot>{p.verified}</Chip>
                          <Chip tone={p.moderationStatus === "banned" ? "danger" : p.moderationStatus === "warned" ? "warn" : "ok"} dot>{p.moderationStatus}</Chip>
                          {!COUNTRY_SET.has(p.location || "") && <Chip tone="warn">⚠ loc</Chip>}
                          <span className="ml-auto text-[9.5px] text-primary-muted">{new Date(p.createdAt).toLocaleDateString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : tab === "payments" ? (
            <PaymentsTab payments={payments} t={t} />
          ) : tab === "referrals" ? (
            <ReferralsTab
              data={referrals}
              loading={referralsLoading}
              t={t}
              canModerate={canModerate}
              busyId={busyId}
              onDecide={async (id, decision) => {
                setBusyId(id);
                const result = await decideAdminReferral(id, decision);
                setBusyId(null);
                if (!result.ok) { notify("danger", t("referralActionFailed")); return; }
                notify("ok", decision === "qualified" ? t("referralApproved") : t("referralRejectedMsg"));
                setReferralsLoading(true);
                setReferrals(await getAdminReferrals());
                setReferralsLoading(false);
              }}
            />
          ) : tab === "appeals" ? (
            <AppealsTab appeals={appeals} busyId={busyId} onStatus={handleAppealStatus} t={t} canModerate={canModerate} />
          ) : tab === "feedback" ? (
            <FeedbackTab feedback={feedback} busyId={busyId} onStatus={handleFeedbackStatus} t={t} canModerate={canModerate} />
          ) : tab === "email" ? (
            <EmailTab profiles={profiles} user={user} t={t} />
          ) : (
            <TeamTab profiles={profiles} t={t} selfUid={user.uid} />
          )}
          </div>

          {/* User Report Card (details + history) */}
          <UserDetailModal
            detailUid={detailUid}
            detail={detailData}
            loading={detailLoading}
            t={t}
            onClose={() => setDetailUid(null)}
            onBan={(uid, banned) => void handleBan(uid, banned)}
            onVerify={(uid, status) => void handleVerify(uid, status)}
            busyId={busyId}
            confirm={confirm}
            tapConfirm={tapConfirm}
            canModerate={canModerate}
          />
          </div>
        </main>
      </div>

      {/* Action feedback — one line, auto-dismissing, never blocks the queue. */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`admin-pop fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-4 z-[90] flex w-[min(22rem,calc(100vw-2rem))] items-start gap-2.5 border border-l-[3px] border-black/[0.08] bg-surface px-3.5 py-3 shadow-[0_18px_40px_-20px_rgba(26,26,26,0.45)] ${
            toast.tone === "ok" ? "border-l-emerald-500" : "border-l-rose-500"
          }`}
        >
          {toast.tone === "ok" ? (
            <CheckCircle2 size={15} className="mt-[1px] shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle size={15} className="mt-[1px] shrink-0 text-rose-600" />
          )}
          <p className="min-w-0 flex-1 text-[11px] font-semibold leading-relaxed text-primary">{toast.text}</p>
          <button
            onClick={() => setToast(null)}
            className="-mr-1 -mt-1 flex h-6 w-6 shrink-0 items-center justify-center text-primary/35 transition-colors hover:bg-black/[0.04] hover:text-primary"
            aria-label="Dismiss notification"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Shared UI primitives — one visual language across every console surface.
   ──────────────────────────────────────────────────────────────────────────── */

// One card recipe everywhere: hairline border, white paper, and a shadow so
// faint it only reads as depth on hover. Keeps the console flat, not skeuomorphic.
const CARD = "border border-black/[0.07] bg-surface shadow-[0_1px_2px_rgba(26,26,26,0.03)]";
const CARD_HOVER =
  "transition-[border-color,background-color,box-shadow] hover:border-black/[0.16] hover:shadow-[0_8px_20px_-14px_rgba(26,26,26,0.45)]";

function Panel({ title, icon: Icon, hint, action, bodyClassName, tone = "neutral", children }: {
  title: string;
  icon?: LucideIcon;
  hint?: ReactNode;
  action?: ReactNode;
  bodyClassName?: string;
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <section className={CARD}>
      <header className="flex items-center gap-2.5 border-b border-black/[0.06] px-3.5 py-2.5 sm:px-4">
        {Icon && (
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center border ${TONE_CLASS[tone]}`}>
            <Icon size={13} strokeWidth={2.1} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[10px] font-bold uppercase tracking-[0.18em] text-primary">{title}</h3>
          {hint && <p className="mt-0.5 truncate text-[10px] leading-none text-primary-muted">{hint}</p>}
        </div>
        {action}
      </header>
      <div className={bodyClassName ?? "p-3.5 sm:p-4"}>{children}</div>
    </section>
  );
}

function StatTile({ label, value, icon: Icon, tone = "neutral", hint, onClick }: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="pt-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">{label}</p>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center border ${TONE_CLASS[tone]}`}>
          <Icon size={14} strokeWidth={2.1} />
        </span>
      </div>
      <p className="mt-1 text-[26px] font-bold leading-none tracking-[-0.02em] text-primary tabular-nums">{value}</p>
      <div className="mt-2 flex min-h-[13px] items-center gap-1.5">
        {hint && <p className="truncate text-[10px] text-primary-muted">{hint}</p>}
        {onClick && (
          <span className="ml-auto hidden shrink-0 items-center gap-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-primary/30 transition-colors group-hover:text-primary sm:flex">
            Open <ArrowUpRight size={11} strokeWidth={2.4} />
          </span>
        )}
      </div>
    </>
  );
  if (onClick) {
    return (
      <button
        onClick={onClick}
        className={`group ${CARD} ${CARD_HOVER} p-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4`}
      >
        {inner}
      </button>
    );
  }
  return <div className={`group ${CARD} p-3.5 sm:p-4`}>{inner}</div>;
}

function Chip({ tone = "neutral", children, dot = false, title }: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  title?: string;
}) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 border px-1.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.08em] ${TONE_CLASS[tone]}`}>
      {dot && <span className={`h-[5px] w-[5px] shrink-0 ${TONE_DOT[tone]}`} />}
      {children}
    </span>
  );
}

// A hairline of colour on the left edge lets a long queue be triaged by eye
// before reading a single word — open items read amber, settled ones green.
const STATUS_ACCENT: Record<string, string> = {
  open: "border-l-amber-400/80",
  pending: "border-l-amber-400/80",
  reviewing: "border-l-sky-400/80",
  resolved: "border-l-emerald-400/80",
  replied: "border-l-emerald-400/80",
  captured: "border-l-emerald-400/80",
  approved: "border-l-emerald-400/80",
  failed: "border-l-rose-400/80",
  rejected: "border-l-rose-400/80",
  dismissed: "border-l-black/[0.12]",
};

function statusAccent(status: string): string {
  return STATUS_ACCENT[(status || "").toLowerCase()] ?? "border-l-black/[0.12]";
}

function StatusChip({ status }: { status: string }) {
  const s = (status || "").toLowerCase();
  const tone: Tone =
    s === "open" || s === "pending" || s === "authorized" || s === "created" ? "warn"
    : s === "reviewing" ? "info"
    : s === "resolved" || s === "replied" || s === "captured" || s === "approved" ? "ok"
    : s === "failed" || s === "rejected" ? "danger"
    : "neutral";
  return <Chip tone={tone} dot>{status}</Chip>;
}

function Avatar({ name, src, size = "md", ring }: { name?: string | null; src?: string | null; size?: "sm" | "md" | "lg"; ring?: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cls = size === "sm" ? "h-8 w-8 text-[11px]" : size === "lg" ? "h-11 w-11 text-sm" : "h-9 w-9 text-xs";
  const edge = ring ? "ring-1 ring-black/[0.06] ring-offset-1 ring-offset-surface" : "border border-black/[0.08]";
  const fallbackTones = ["bg-[#eaf4d3] text-[#17362d]", "bg-sky-100 text-sky-800", "bg-amber-100 text-amber-900", "bg-rose-100 text-rose-800", "bg-violet-100 text-violet-800"];
  const fallbackTone = fallbackTones[(name?.charCodeAt(0) ?? 0) % fallbackTones.length];
  if (src && failedSrc !== src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" onError={() => setFailedSrc(src)} className={`shrink-0 rounded-full bg-surface-muted object-cover ${edge} ${cls}`} />;
  }
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-bold ${fallbackTone} ${edge} ${cls}`}>
      {name?.[0]?.toUpperCase() || "?"}
    </span>
  );
}

function Btn({ children, onClick, disabled, variant = "secondary", size = "sm", icon, confirm, title, className = "" }: {
  children?: ReactNode;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "ghost" | "success" | "successSoft" | "dangerSoft" | "danger";
  size?: "xs" | "sm" | "md";
  icon?: ReactNode;
  confirm?: boolean;
  title?: string;
  className?: string;
}) {
  const variants = {
    primary: "bg-primary text-white hover:bg-primary/85",
    secondary: "border border-black/10 bg-surface text-primary hover:border-black/25 hover:bg-black/[0.02]",
    ghost: "text-primary-muted hover:bg-black/[0.04] hover:text-primary",
    success: "bg-emerald-600 text-white hover:bg-emerald-700",
    successSoft: "border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15",
    dangerSoft: "border border-rose-500/20 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15",
    danger: "bg-rose-600 text-white hover:bg-rose-700",
  } as const;
  const sizes = {
    xs: "gap-1 px-2 py-1 text-[10px]",
    sm: "gap-1.5 px-2.5 py-1.5 text-[11px]",
    md: "gap-1.5 px-3.5 py-2 text-xs",
  } as const;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex shrink-0 items-center justify-center font-semibold transition-[background-color,border-color,color,transform,opacity] active:translate-y-[0.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:active:translate-y-0 ${
        confirm ? "border border-amber-500/40 bg-amber-500/15 text-amber-700" : variants[variant]
      } ${sizes[size]} ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

function EmptyState({ icon, label, hint, action }: { icon: ReactNode; label: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 border border-dashed border-black/[0.12] bg-surface px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center border border-black/[0.06] bg-surface-muted text-primary/30">{icon}</span>
      <div>
        <p className="text-xs font-semibold text-primary">{label}</p>
        {hint && <p className="mx-auto mt-1 max-w-xs text-[10.5px] leading-relaxed text-primary-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

function SkeletonPage() {
  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="admin-skeleton h-[46px] border border-black/[0.06]" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="admin-skeleton h-[112px] border border-black/[0.06]" style={{ animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-4 lg:gap-4">
        <div className="admin-skeleton h-[168px] border border-black/[0.06] lg:col-span-3" />
        <div className="admin-skeleton hidden h-[168px] border border-black/[0.06] lg:block" />
      </div>
      <div className="admin-skeleton h-[260px] border border-black/[0.06]" />
    </div>
  );
}

function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="admin-skeleton h-[72px] border border-black/[0.06]" style={{ animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

// Human "3m ago" timestamps — the dashboard reads faster when recency is
// obvious, and the exact date stays available in the title attribute.
function relTime(ms: number): string {
  const diff = Date.now() - ms;
  if (!Number.isFinite(diff)) return "—";
  if (diff < 45_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(ms).toLocaleDateString();
}

function clockTime(iso: string | null): string {
  if (!iso) return "never";
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/* ────────────────────────────────────────────────────────────────────────────
   Tabs
   ──────────────────────────────────────────────────────────────────────────── */

type FeedItem = {
  id: string;
  icon: LucideIcon;
  tone: Tone;
  title: string;
  detail?: string;
  at: number;
  uid?: string;
  to?: Tab;
};

// Take the n most recent rows of any list by a timestamp field. Every feed
// source below is already capped server-side, so sorting client-side is cheap.
function newestBy<T>(rows: T[], at: (r: T) => number, n: number): T[] {
  return [...rows].sort((a, b) => at(b) - at(a)).slice(0, n);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function DashboardTab({ stats, t, counts, profiles, reports, feedback, appeals, payments, verifications, onNavigate, onOpenDetail }: {
  stats: AdminStats | null;
  t: (k: string) => string;
  counts: { verifications: number; reports: number; appeals: number; feedback: number; referrals: number };
  profiles: UserProfile[];
  reports: ReportRow[];
  feedback: FeedbackRow[];
  appeals: AppealRow[];
  payments: PaymentRow[];
  verifications: UserProfile[];
  onNavigate?: (tab: Tab) => void;
  onOpenDetail?: (uid: string) => void;
}) {
  const nameOf = useCallback((uid: string) => {
    const p = profiles.find((x) => x.uid === uid);
    if (p?.fullName) return p.fullName;
    return uid ? `${uid.slice(0, 8)}…` : "Someone";
  }, [profiles]);

  const ts = (s: string | null | undefined): number => {
    if (!s) return NaN;
    const n = new Date(s).getTime();
    return Number.isFinite(n) ? n : NaN;
  };

  // Everything the console already fetched — signups, reports, feedback,
  // appeals, payments, verification requests — merged into one timeline so the
  // dashboard answers "what happened here?" without opening another tab.
  const feed = useMemo<FeedItem[]>(() => {
    const items: FeedItem[] = [];
    for (const p of newestBy(profiles, (r) => ts(r.createdAt), 10)) {
      items.push({ id: `u-${p.uid}`, icon: UserPlus, tone: "neutral", title: `${p.fullName || "New member"} joined`, detail: [p.city, p.location].filter(Boolean).join(", ") || "no location set", at: ts(p.createdAt), uid: p.uid, to: "users" });
    }
    for (const r of newestBy(reports, (x) => ts(x.created_at), 10)) {
      items.push({ id: `r-${r.id}`, icon: Flag, tone: r.status === "open" ? "danger" : "neutral", title: `Report on ${nameOf(r.reported_uid)}`, detail: r.reason, at: ts(r.created_at), uid: r.reported_uid, to: "reports" });
    }
    for (const f of newestBy(feedback, (x) => ts(x.created_at), 10)) {
      items.push({ id: `f-${f.id}`, icon: Inbox, tone: f.status === "open" ? "warn" : "neutral", title: f.subject || "Feedback sent", detail: (f.message || "").slice(0, 90), at: ts(f.created_at), uid: f.uid, to: "feedback" });
    }
    for (const a of newestBy(appeals, (x) => ts(x.created_at), 10)) {
      items.push({ id: `a-${a.id}`, icon: Gavel, tone: a.status === "open" ? "info" : "neutral", title: `Appeal from ${nameOf(a.uid)}`, detail: a.reason, at: ts(a.created_at), uid: a.uid, to: "appeals" });
    }
    for (const pay of newestBy(payments, (x) => ts(x.paid_at || x.created_at), 10)) {
      items.push({ id: `p-${pay.id}`, icon: IndianRupee, tone: "ok", title: `${nameOf(pay.uid)} paid ₹${pay.amount}`, detail: `${pay.plan_id} · ${pay.status}`, at: ts(pay.paid_at || pay.created_at), uid: pay.uid, to: "payments" });
    }
    for (const v of newestBy(verifications, (x) => ts(x.updatedAt), 10)) {
      items.push({ id: `v-${v.uid}`, icon: ShieldCheck, tone: "warn", title: `${v.fullName || "A member"} requested verification`, detail: v.email || undefined, at: ts(v.updatedAt), uid: v.uid, to: "verifications" });
    }
    return items.filter((i) => Number.isFinite(i.at)).sort((a, b) => b.at - a.at).slice(0, 12);
  }, [profiles, reports, feedback, appeals, payments, verifications, nameOf]);

  // Captured once per mount: the dashboard's "this week" counters do not need a
  // fresh clock on every render, and Date.now() during render is impure.
  const [now] = useState(() => Date.now());
  const premiumCount = profiles.filter((p) => p.planTier !== "free").length;
  const weekCount = profiles.filter((p) => now - ts(p.createdAt) < 7 * DAY_MS).length;
  const activeWeek = profiles.filter((p) => p.lastSeenAt && now - ts(p.lastSeenAt) < 7 * DAY_MS).length;
  const perMatch = stats && stats.matches > 0 ? Math.round((stats.messages / stats.matches) * 10) / 10 : null;

  const cards: { label: string; value: number; icon: LucideIcon; tone: Tone; hint?: string; to?: Tab }[] = [
    { label: t("statUsers"), value: stats?.users ?? 0, icon: Users, tone: "neutral", hint: `${premiumCount} premium`, to: "users" },
    { label: t("statNewToday"), value: stats?.newToday ?? 0, icon: UserPlus, tone: "info", hint: `${weekCount} this week` },
    { label: t("statMatches"), value: stats?.matches ?? 0, icon: Heart, tone: "gold", hint: `${activeWeek} active this week` },
    { label: t("statMessages"), value: stats?.messages ?? 0, icon: MessageSquare, tone: "violet", hint: perMatch !== null ? `${perMatch} per match` : "no matches yet" },
    { label: t("statOpenReports"), value: stats?.openReports ?? 0, icon: Flag, tone: "warn", hint: `${reports.length} filed all-time`, to: "reports" },
    { label: t("statOpenFeedback"), value: stats?.openFeedback ?? 0, icon: Inbox, tone: "ok", hint: `${stats?.totalFeedback ?? feedback.length} total`, to: "feedback" },
  ];

  const queues: { tab: Tab; label: string; icon: LucideIcon; count: number; tone: Tone }[] = [
    { tab: "verifications", label: t("verifications"), icon: ShieldCheck, count: counts.verifications, tone: "warn" },
    { tab: "reports", label: t("reports"), icon: Flag, count: counts.reports, tone: "danger" },
    { tab: "appeals", label: t("appeals"), icon: Gavel, count: counts.appeals, tone: "info" },
    { tab: "feedback", label: t("feedback"), icon: MessageSquare, count: counts.feedback, tone: "ok" },
    { tab: "referrals", label: t("referrals"), icon: Gift, count: counts.referrals, tone: "violet" },
  ];
  const openQueues = queues.filter((q) => q.count > 0);
  const openTotal = openQueues.reduce((s, q) => s + q.count, 0);

  const newestMembers = useMemo(
    () => newestBy(profiles, (p) => ts(p.createdAt), 6).filter((p) => Number.isFinite(ts(p.createdAt))),
    [profiles],
  );

  return (
    <div className="space-y-3 lg:space-y-4">
      {/* Attention — the one thing an admin needs before reading any number. */}
      {openTotal > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3 sm:px-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-amber-500/25 bg-amber-500/10 text-amber-700">
            <ShieldAlert size={15} strokeWidth={2.1} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-bold text-primary">
              {openTotal} {openTotal === 1 ? "item is" : "items are"} waiting for a decision
            </p>
            <p className="mt-0.5 truncate text-[10px] text-primary-muted">
              {openQueues.map((q) => `${q.count} ${q.label.toLowerCase()}`).join(" · ")}
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {openQueues.slice(0, 3).map((q) => (
              <Btn key={q.tab} size="xs" variant="secondary" icon={<q.icon size={11} />} onClick={() => onNavigate?.(q.tab)}>
                {q.label}
              </Btn>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 border border-emerald-500/20 bg-emerald-500/[0.06] px-3.5 py-3 sm:px-4">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center border border-emerald-500/20 bg-emerald-500/10 text-emerald-700">
            <CheckCircle2 size={15} strokeWidth={2.1} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-bold text-primary">Every queue is clear</p>
            <p className="mt-0.5 text-[10px] text-primary-muted">No verifications, reports, appeals or feedback need a decision.</p>
          </div>
          <span className="shrink-0 text-[10px] font-medium text-primary-muted">
            {stats?.newToday ?? 0} {stats?.newToday === 1 ? "signup" : "signups"} today
          </span>
        </div>
      )}

      <div className="admin-stagger grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {cards.map((c) => (
          <StatTile
            key={c.label}
            label={c.label}
            value={c.value}
            icon={c.icon}
            tone={c.tone}
            hint={c.hint}
            onClick={c.to && onNavigate ? () => onNavigate(c.to as Tab) : undefined}
          />
        ))}
      </div>

      <Panel
        title="Moderation queues"
        icon={ShieldCheck}
        hint={openTotal > 0 ? `${openTotal} awaiting review` : "nothing awaiting review"}
        tone={openTotal > 0 ? "warn" : "ok"}
        bodyClassName="p-3 sm:p-3.5"
      >
        <div className="admin-stagger grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {queues.map((q) => (
            <button
              key={q.tab}
              onClick={() => onNavigate?.(q.tab)}
              className={`group ${CARD} ${CARD_HOVER} relative flex items-center gap-3 overflow-hidden py-3 pl-4 pr-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary`}
            >
              <span className={`absolute inset-y-0 left-0 w-[3px] ${TONE_DOT[q.tone]} ${q.count > 0 ? "" : "opacity-20"}`} />
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center border ${TONE_CLASS[q.tone]}`}>
                <q.icon size={15} strokeWidth={2.1} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] font-bold text-primary">{q.label}</span>
                <span className="mt-0.5 block truncate text-[10px] text-primary-muted">
                  {q.count > 0 ? `${q.count} waiting` : "All clear"}
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className={`text-[20px] font-bold leading-none tabular-nums ${q.count > 0 ? "text-primary" : "text-primary/25"}`}>{q.count}</span>
                <ChevronRight size={13} className="text-primary/25 transition-transform group-hover:translate-x-0.5 group-hover:text-primary/60" />
              </span>
            </button>
          ))}
        </div>
      </Panel>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:gap-4">
        <div className="lg:col-span-2">
          <Panel
            title="Recent activity"
            icon={Activity}
            hint="Signups, reports, payments & feedback"
            action={
              <span className="shrink-0 border border-black/[0.06] bg-surface-muted px-1.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.1em] text-primary-muted tabular-nums">
                {feed.length}
              </span>
            }
            bodyClassName="p-0"
          >
            {feed.length === 0 ? (
              <p className="px-4 py-12 text-center text-[11px] text-primary-muted">
                Nothing has happened yet — the timeline fills up as soon as members start joining.
              </p>
            ) : (
              <ul className="divide-y divide-black/[0.05]">
                {feed.map((f) => (
                  <li key={f.id}>
                    <button
                      onClick={() => (f.uid && onOpenDetail ? onOpenDetail(f.uid) : f.to && onNavigate?.(f.to))}
                      className="flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-black/[0.02] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:px-4"
                    >
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center border ${TONE_CLASS[f.tone]}`}>
                        <f.icon size={12.5} strokeWidth={2.2} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[11.5px] font-semibold text-primary">{f.title}</span>
                        {f.detail && <span className="mt-0.5 block truncate text-[10.5px] text-primary-muted">{f.detail}</span>}
                      </span>
                      <span className="shrink-0 pt-0.5 text-right">
                        <span className="block text-[10px] font-medium tabular-nums text-primary-muted">{relTime(f.at)}</span>
                        <span className="mt-0.5 hidden text-[9px] uppercase tracking-[0.1em] text-primary/30 sm:block">
                          {new Date(f.at).toLocaleDateString()}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel
          title="Newest members"
          icon={UserCheck}
          hint="Latest signups"
          action={
            onNavigate && (
              <Btn size="xs" variant="ghost" icon={<ArrowUpRight size={11} />} onClick={() => onNavigate("users")}>
                All
              </Btn>
            )
          }
          bodyClassName="p-2"
        >
          {newestMembers.length === 0 ? (
            <p className="px-2 py-10 text-center text-[11px] text-primary-muted">No member rows loaded yet.</p>
          ) : (
            <div className="space-y-0.5">
              {newestMembers.map((p) => (
                <button
                  key={p.uid}
                  onClick={() => (onOpenDetail ? onOpenDetail(p.uid) : onNavigate?.("users"))}
                  className="flex w-full items-center gap-2.5 border border-transparent px-2 py-2 text-left transition-colors hover:border-black/[0.08] hover:bg-black/[0.02] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  <Avatar size="sm" src={p.photos?.[0]} name={p.fullName} ring />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-semibold text-primary">{p.fullName || "Unnamed"}</span>
                    <span className="block truncate text-[10px] text-primary-muted">{p.email || p.uid}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <Chip tone={p.planTier !== "free" ? "gold" : "neutral"}>{p.planTier}</Chip>
                    <span className="text-[9.5px] tabular-nums text-primary-muted">{relTime(ts(p.createdAt))}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function fmtNum(n: number): string {
  if (!n) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString("en-IN");
}

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function fmtDayShort(day: string): string {
  if (!day) return "";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

// Full ecosystem snapshot: traffic, community, engagement, storage and live
// connection health. Read-only — safe for every console role (viewer+).
// Capacity meter: used bytes against a ceiling, with "how much is left" in
// plain words so the admin console reads at a glance.
function StorageMeter({ icon: Icon, label, used, limit, detail, tracked }: {
  icon: LucideIcon; label: string; used: number | null; limit: number; detail: string; tracked: boolean;
}) {
  const pct = used !== null && limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  const freeBytes = used !== null ? Math.max(0, limit - used) : null;
  const barColor = pct >= 90 ? "bg-rose-500" : pct >= 60 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="border border-black/[0.06] bg-surface-muted/40 px-3.5 py-3">
      <div className="flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-violet-500/20 bg-violet-500/10 text-violet-700">
          <Icon size={13} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold text-primary">{label}</p>
          <p className="truncate text-[10px] text-primary-muted">{detail}</p>
        </div>
        <span className="shrink-0 text-right">
          <span className="block text-sm font-black tabular-nums text-primary">{used !== null ? fmtBytes(used) : "—"}</span>
          <span className="block text-[9.5px] text-primary-muted">of {fmtBytes(limit)} free</span>
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
        <div
          className={`h-full rounded-full transition-[width,background-color] duration-700 ease-out ${barColor}`}
          style={{ width: `${used !== null && used > 0 ? Math.max(2, Math.round(pct * 10) / 10) : 0}%` }}
        />
      </div>
      <p className="mt-1 text-[9.5px] text-primary-muted">
        {used === null && !tracked
          ? "not tracked — Cloudflare API token needed"
          : used === null
          ? "size probe unavailable right now"
          : `${Math.round(pct * 10) / 10}% used · ${fmtBytes(freeBytes ?? 0)} still available`}
      </p>
    </div>
  );
}

function AnalyticsTab({ analytics, integrations, loading, error, integrationsError, updatedAt, onRefresh }: {
  analytics: AdminAnalytics | null;
  integrations: AdminIntegrations | null;
  loading: boolean;
  error: string | null;
  integrationsError: string | null;
  updatedAt: string | null;
  onRefresh: () => void;
}) {
  if (!analytics) {
    return (
      <div className="space-y-4">
        {error ? (
          <div className="flex items-center gap-3 border border-rose-500/20 bg-rose-500/[0.06] px-3.5 py-3 text-[11px] font-medium text-rose-700">
            <AlertCircle size={14} className="shrink-0" />
            <span className="min-w-0 flex-1">{error}</span>
            <Btn size="xs" variant="danger" onClick={onRefresh}>Retry</Btn>
          </div>
        ) : (
          <SkeletonPage />
        )}
      </div>
    );
  }

  const { traffic, users, engagement, storage, telegram } = analytics;
  const maxDaily = Math.max(1, ...traffic.daily.map((d) => d.total));
  const maxHourly = Math.max(1, ...traffic.hourly.map((h) => h.total));
  const statusTotal = Object.values(traffic.statusClasses).reduce((sum, v) => sum + v, 0);
  const err7d = (traffic.statusClasses["4xx"] || 0) + (traffic.statusClasses["5xx"] || 0);
  const errPct = statusTotal > 0 ? Math.round((err7d / statusTotal) * 1000) / 10 : 0;
  const connections = [...analytics.connections, ...(integrations?.services ?? [])];
  const d1Size = storage.d1Bytes ?? integrations?.d1?.fileSize ?? null;
  const d1Tables = storage.d1Tables ?? integrations?.d1?.numTables ?? null;
  const fbUsers = integrations?.firebase?.users ?? null;
  const chat = integrations?.chat ?? null;

  return (
    <div className="space-y-4">
      {/* Live header */}
      <div className="flex flex-wrap items-center gap-2 border border-black/[0.06] bg-surface px-3.5 py-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center border border-sky-500/20 bg-sky-500/10 text-sky-700">
          <Activity size={13} />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Live ecosystem</p>
          <p className="text-[10px] text-primary-muted">
            {updatedAt ? `Updated ${new Date(updatedAt).toLocaleTimeString()}` : "Loading…"}
            {integrations?.version ? ` · web v${integrations.version}` : ""}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Chip tone={chat?.ok ? "ok" : "neutral"} dot>{chat?.ok ? `${chat.sockets ?? 0} chat sockets` : "chat idle"}</Chip>
          <Chip tone={(fbUsers ?? 0) > 0 ? "info" : "neutral"} dot>{fbUsers !== null ? `${fmtNum(fbUsers)} auth users` : "auth n/a"}</Chip>
          <Btn size="xs" variant="secondary" icon={<RefreshCw size={11} className={loading ? "animate-spin" : ""} />} onClick={onRefresh} disabled={loading}>
            Refresh
          </Btn>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-3 border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5 text-[11px] font-medium text-amber-700">
          <AlertCircle size={13} className="shrink-0" />
          <span className="min-w-0 flex-1">{error}{analytics ? " Showing the last snapshot." : ""}</span>
        </div>
      )}

      {integrationsError && (
        <div className="flex items-center gap-2 border border-slate-200 bg-surface px-3.5 py-2.5 text-[10.5px] text-primary-muted">
          <AlertCircle size={13} className="shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1">Integration health could not be refreshed: {integrationsError}</span>
        </div>
      )}

      {/* Traffic */}
      <Panel title="Traffic · API requests" icon={BarChart3} bodyClassName="space-y-4 p-3.5">
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile label="Requests 24h" value={fmtNum(traffic.last24h)} icon={Activity} tone="info" hint={`avg ${traffic.avgMs} ms · max ${traffic.maxMs} ms`} />
          <StatTile label="Requests 7d" value={fmtNum(traffic.last7d)} icon={BarChart3} tone="violet" />
          <StatTile label="Requests 30d" value={fmtNum(traffic.last30d)} icon={BarChart3} tone="neutral" />
          <StatTile
            label="Errors 7d"
            value={`${errPct}%`}
            icon={AlertCircle}
            tone={errPct > 5 ? "danger" : errPct > 0 ? "warn" : "ok"}
            hint={`${fmtNum(err7d)} of ${fmtNum(statusTotal)} responses`}
          />
        </div>

        <div>
          <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Last 14 days</p>
          <div className="flex h-24 items-end gap-[3px]">
            {traffic.daily.map((d) => (
              <div
                key={d.day}
                className="group relative flex h-full min-w-0 flex-1 items-end"
                title={`${fmtDayShort(d.day)} · ${d.total} requests${d.errors ? ` · ${d.errors} errors` : ""}`}
              >
                <div
                  className="w-full bg-sky-500/70 transition-[height,background-color] duration-500 ease-out group-hover:bg-sky-600"
                  style={{ height: `${Math.max(d.total > 0 ? 4 : 1, Math.round((d.total / maxDaily) * 100))}%` }}
                />
                {d.errors > 0 && (
                  <div className="absolute bottom-0 w-full bg-rose-500 transition-[height] duration-500 ease-out" style={{ height: `${Math.max(3, Math.round((d.errors / maxDaily) * 100))}%` }} />
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-[9px] text-primary-muted">
            <span>{fmtDayShort(traffic.daily[0]?.day || "")}</span>
            <span>{fmtDayShort(traffic.daily[Math.floor(traffic.daily.length / 2)]?.day || "")}</span>
            <span>today</span>
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Last 24 hours (UTC)</p>
          <div className="flex h-14 items-end gap-[2px]">
            {traffic.hourly.map((h, i) => (
              <div key={`${h.hour}-${i}`} className="flex h-full min-w-0 flex-1 items-end" title={`${h.hour}:00 · ${h.total} requests`}>
                <div className="w-full bg-violet-500/70 transition-[height] duration-500 ease-out" style={{ height: `${Math.max(h.total > 0 ? 5 : 1, Math.round((h.total / maxHourly) * 100))}%` }} />
              </div>
            ))}
          </div>
        </div>

        <p className="text-[9.5px] leading-relaxed text-primary-muted">
          Har request jo API worker tak aati hai (web, app, bots) yahan count hoti hai — browser/capacitor assets
          aur health pings exclude hain. Log 30 din tak rakha jaata hai, uske baad auto-delete.
        </p>

        <div className="grid gap-3 lg:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Top endpoints · 7d</p>
            <div className="space-y-1">
              {traffic.topPaths.length === 0 && <p className="text-[10.5px] text-primary-muted">No traffic recorded yet.</p>}
              {traffic.topPaths.map((p) => (
                <div key={p.path} className="flex items-center gap-2 text-[10.5px]">
                  <span className="min-w-0 flex-1 truncate font-mono text-primary/80">{p.path}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(p.count)}</span>
                </div>
              ))}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Responses · 7d</p>
            <div className="space-y-1.5">
              {(["2xx", "3xx", "4xx", "5xx"] as const).map((cls) => {
                const v = traffic.statusClasses[cls] || 0;
                const pct = statusTotal > 0 ? Math.round((v / statusTotal) * 100) : 0;
                const tone: Tone = cls === "2xx" ? "ok" : cls === "3xx" ? "info" : cls === "4xx" ? "warn" : "danger";
                const bar = cls === "2xx" ? "bg-emerald-500" : cls === "3xx" ? "bg-sky-500" : cls === "4xx" ? "bg-amber-500" : "bg-rose-500";
                return (
                  <div key={cls} className="flex items-center gap-2 text-[10.5px]">
                    <Chip tone={tone}>{cls}</Chip>
                    <div className="h-1.5 min-w-0 flex-1 bg-black/[0.05]">
                      <div className={`h-full transition-[width] duration-700 ease-out ${bar}`} style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-14 text-right font-semibold tabular-nums text-primary">{fmtNum(v)}</span>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Top countries · 7d</p>
            <div className="space-y-1">
              {traffic.countries.length === 0 && <p className="text-[10.5px] text-primary-muted">No geo data yet.</p>}
              {traffic.countries.map((c) => (
                <div key={c.name} className="flex items-center gap-2 text-[10.5px]">
                  <Globe size={11} className="shrink-0 text-primary/40" />
                  <span className="min-w-0 flex-1 truncate text-primary/80">{c.name}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(c.count)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      {/* Community */}
      <Panel title="Community" icon={Users} bodyClassName="space-y-3 p-3.5">
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile label="Total profiles" value={fmtNum(users.total)} icon={Users} tone="neutral" hint={`${users.newToday} new today`} />
          <StatTile label="New · 7d" value={fmtNum(users.new7d)} icon={UserPlus} tone="info" hint={`${fmtNum(users.new30d)} in 30 days`} />
          <StatTile label="Active · 24h" value={fmtNum(users.active24h)} icon={Activity} tone="violet" hint={`${fmtNum(users.active7d)} in 7 days`} />
          <StatTile label="Online now" value={fmtNum(users.onlineNow)} icon={Server} tone="ok" hint="seen in the last 5 minutes" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="gold">premium {fmtNum(users.premium)}</Chip>
          <Chip tone="info" dot>verified {fmtNum(users.verified)}</Chip>
          <Chip tone="danger" dot>banned {fmtNum(users.banned)}</Chip>
          {users.byGender.map((g) => (
            <Chip key={g.name} tone="neutral">{g.name} {fmtNum(g.count)}</Chip>
          ))}
        </div>
        {users.byCountry.length > 0 && (
          <div>
            <p className="mb-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">Top countries</p>
            <div className="grid gap-1 sm:grid-cols-2">
              {users.byCountry.map((c) => (
                <div key={c.name} className="flex items-center gap-2 text-[10.5px]">
                  <Globe size={11} className="shrink-0 text-primary/40" />
                  <span className="min-w-0 flex-1 truncate text-primary/80">{c.name}</span>
                  <span className="font-semibold tabular-nums text-primary">{fmtNum(c.count)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Panel>

      {/* Engagement */}
      <Panel title="Engagement" icon={Heart} bodyClassName="space-y-3 p-3.5">
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile label="Swipes · 7d" value={fmtNum(engagement.swipes7d)} icon={Heart} tone="violet" hint={`${fmtNum(engagement.swipesTotal)} all time`} />
          <StatTile label="Matches" value={fmtNum(engagement.matchesTotal)} icon={Heart} tone="gold" hint={`${fmtNum(engagement.matches7d)} new in 7 days`} />
          <StatTile label="Profile views · 7d" value={fmtNum(engagement.profileViews7d)} icon={Eye} tone="info" hint={`${fmtNum(engagement.profileViewsTotal)} all time`} />
          <StatTile label="Revenue" value={`₹${(engagement.revenue / 100).toLocaleString("en-IN")}`} icon={IndianRupee} tone="ok" hint="captured + authorized" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone="warn">super likes {fmtNum(engagement.superLikes)}</Chip>
          <Chip tone="violet">compliments {fmtNum(engagement.compliments)}</Chip>
          <Chip tone="danger">reports {fmtNum(engagement.reports)}</Chip>
          <Chip tone="neutral">messages {fmtNum(engagement.messages)}</Chip>
          <Chip tone="neutral">swipes 24h {fmtNum(engagement.swipes24h)}</Chip>
        </div>
      </Panel>

      {/* Storage & data */}
      <Panel title="Storage & data" icon={Database} bodyClassName="space-y-3 p-3.5">
        {/* Capacity meters — free-tier ceilings so "how much is left" is obvious. */}
        <div className="grid gap-2.5 lg:grid-cols-2">
          <StorageMeter
            icon={Database}
            label="D1 database"
            used={d1Size}
            limit={storage.limits?.d1FreeBytes ?? 5 * 1024 ** 3}
            detail={`${d1Tables !== null ? `${d1Tables} tables` : "tables n/a"} · accounts, matches, chat metadata`}
            tracked={d1Size !== null || storage.d1Tracked === true}
          />
          <StorageMeter
            icon={HardDrive}
            label="R2 photo storage"
            used={storage.r2Bytes}
            limit={storage.limits?.r2FreeBytes ?? 10 * 1024 ** 3}
            detail={`${fmtNum(storage.r2Objects)} photos · ${fmtBytes(storage.r2Objects > 0 ? Math.round(storage.r2Bytes / storage.r2Objects) : 0)} avg size`}
            tracked
          />
        </div>
        <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          <StatTile label="Firebase Auth" value={fbUsers !== null ? fmtNum(fbUsers) : "—"} icon={ShieldCheck} tone="ok" hint="login accounts" />
          <StatTile
            label="Chat edge"
            value={chat?.ok ? `${chat.sockets ?? 0}` : "0"}
            icon={MessageSquare}
            tone={chat?.ok ? "gold" : "neutral"}
            hint={chat?.ok ? `${chat.onlineUsers ?? 0} users online` : "no live sockets"}
          />
          <StatTile label="Profiles (D1)" value={fmtNum(users.total)} icon={Users} tone="info" hint="rows in profiles table" />
          <StatTile label="Messages (D1)" value={fmtNum(engagement.messages)} icon={MessageSquare} tone="violet" hint="chat messages stored" />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip tone={telegram.configured ? "ok" : "danger"} dot>
            telegram {telegram.botUsername ? `@${telegram.botUsername}` : telegram.configured ? "configured" : "off"}
          </Chip>
          <Chip tone="neutral">groups {fmtNum(telegram.groups)}</Chip>
          <Chip tone="neutral">linked {fmtNum(telegram.linkedUsers)}</Chip>
          <Chip tone="neutral">queued {fmtNum(telegram.queued)}</Chip>
          {telegram.undelivered > 0 && <Chip tone="warn">undelivered {fmtNum(telegram.undelivered)}</Chip>}
        </div>
      </Panel>

      {/* Connected services */}
      <Panel title="Connected services" icon={Server} bodyClassName="grid gap-2 p-3.5 sm:grid-cols-2 xl:grid-cols-3">
        {connections.map((c) => (
          <div key={c.id} className="flex items-center gap-2.5 border border-black/[0.06] bg-surface-muted/40 px-3 py-2.5">
            <span className={`h-2 w-2 shrink-0 rounded-full ${c.connected ? "bg-emerald-500" : "bg-rose-400"}`} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold text-primary">{c.name}</p>
              <p className="truncate text-[10px] text-primary-muted">{c.detail}</p>
            </div>
            <Chip tone={c.connected ? "ok" : "danger"}>{c.connected ? "live" : "off"}</Chip>
          </div>
        ))}
      </Panel>
    </div>
  );
}

function ReferralsTab({ data, loading, t, canModerate, busyId, onDecide }: {
  data: AdminReferralData;
  loading: boolean;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  canModerate: boolean;
  busyId: string | null;
  onDecide: (id: string, decision: "qualified" | "rejected") => void;
}) {
  const cards: { label: string; value: string | number; icon: LucideIcon; tone: Tone }[] = [
    { label: t("referralsTotal"), value: data.total, icon: Gift, tone: "info" },
    { label: t("referralsQualified"), value: data.counts?.qualified ?? 0, icon: CheckCircle2, tone: "ok" },
    { label: t("referralsReview"), value: data.counts?.review ?? 0, icon: AlertCircle, tone: "warn" },
    { label: t("referralsRejected"), value: data.counts?.rejected ?? 0, icon: Ban, tone: "danger" },
  ];
  const statusTone = (status: string): Tone =>
    status === "qualified" ? "ok"
    : status === "pending" ? "warn"
    : status === "review" ? "info"
    : status === "rejected" ? "danger"
    : "neutral";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {cards.map((c) => (
          <StatTile key={c.label} label={c.label} value={c.value} icon={c.icon} tone={c.tone} />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <StatTile label={t("rewardsGranted")} value={data.rewards?.granted ?? 0} icon={Crown} tone="gold" />
        <StatTile label={t("rewardsActive")} value={data.rewards?.active ?? 0} icon={Activity} tone="ok" />
        <StatTile label={t("referralsPending")} value={data.counts?.pending ?? 0} icon={Clock} tone="neutral" />
        <StatTile label={t("referralsLegacy")} value={data.counts?.legacy ?? 0} icon={Database} tone="neutral" />
      </div>

      <Panel
        title={t("referralLedger")}
        icon={Gift}
        hint={t("referralLedgerHint")}
        action={loading ? <RefreshCw size={14} className="animate-spin text-primary-muted" /> : undefined}
        bodyClassName=""
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black/[0.06] bg-surface-muted/70 text-[9.5px] font-bold uppercase tracking-[0.14em] text-primary-muted">
                <th className="px-3.5 py-2.5 font-bold">{t("thReferrer")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thInvitee")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thStatus")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thSignals")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thDate")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thAction")}</th>
              </tr>
            </thead>
            <tbody>
              {(data.items || []).map((r) => (
                <tr key={r.id} className="border-b border-black/[0.04] align-top transition-colors last:border-0 hover:bg-black/[0.015]">
                  <td className="px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold text-primary">{r.referrer_name || r.referrer_uid.slice(0, 8)}</p>
                    <p className="text-[9.5px] text-primary-muted">{r.referrer_email || r.referrer_uid.slice(0, 10)}</p>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <p className="text-[11px] font-semibold text-primary">{r.invitee_name || r.referred_uid.slice(0, 8)}</p>
                    <p className="text-[9.5px] text-primary-muted">{r.invitee_email || r.referred_uid.slice(0, 10)}</p>
                  </td>
                  <td className="px-3.5 py-2.5">
                    <Chip tone={statusTone(r.status)}>{r.status}</Chip>
                    {r.reason && <p className="mt-1 text-[9.5px] text-primary-muted">{r.reason}</p>}
                  </td>
                  <td className="max-w-[13rem] px-3.5 py-2.5">
                    <p className="text-[9.5px] text-primary-muted">
                      {(r.risk_flags || []).length ? r.risk_flags.join(", ") : "—"}
                    </p>
                    <p className="text-[9px] text-primary-muted/70">
                      {r.platform || "web"} · risk {r.risk_score}
                    </p>
                  </td>
                  <td className="px-3.5 py-2.5 text-[10.5px] text-primary-muted">
                    {new Date(r.created_at).toLocaleDateString()}
                  </td>
                  <td className="px-3.5 py-2.5">
                    {r.status === "review" && canModerate ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Btn size="xs" variant="successSoft" disabled={busyId === r.id} onClick={() => onDecide(r.id, "qualified")}>
                          {t("approve")}
                        </Btn>
                        <Btn size="xs" variant="dangerSoft" disabled={busyId === r.id} onClick={() => onDecide(r.id, "rejected")}>
                          {t("reject")}
                        </Btn>
                      </div>
                    ) : (
                      <span className="text-[9.5px] text-primary-muted/60">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {(data.items || []).length === 0 && (
                <tr>
                  <td colSpan={6} className="px-3.5 py-10 text-center text-[11px] text-primary-muted">{t("noReferrals")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function PaymentsTab({ payments, t }: {
  payments: { totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[] } | null;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const cards: { label: string; value: string | number; icon: LucideIcon; tone: Tone }[] = [
    { label: t("revenueTotal"), value: payments ? `₹${(payments.totalRevenue / 100).toLocaleString("en-IN")}` : "—", icon: IndianRupee, tone: "ok" },
    { label: t("revenueMonth"), value: payments ? `₹${(payments.monthRevenue / 100).toLocaleString("en-IN")}` : "—", icon: TrendingUp, tone: "gold" },
    { label: t("paymentsTotal"), value: payments?.totalPayments ?? 0, icon: CreditCard, tone: "info" },
    { label: t("paymentsMonth"), value: payments?.monthPayments ?? 0, icon: CalendarDays, tone: "violet" },
  ];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        {cards.map((c) => (
          <StatTile key={c.label} label={c.label} value={c.value} icon={c.icon} tone={c.tone} />
        ))}
      </div>
      <Panel title={t("recentPayments")} icon={IndianRupee} bodyClassName="">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-black/[0.06] bg-surface-muted/70 text-[9.5px] font-bold uppercase tracking-[0.14em] text-primary-muted">
                <th className="px-3.5 py-2.5 font-bold">{t("thUser")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thPlan")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thAmount")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thStatus")}</th>
                <th className="px-3.5 py-2.5 font-bold">{t("thDate")}</th>
              </tr>
            </thead>
            <tbody>
              {(payments?.recent ?? []).map((p) => (
                <tr key={p.id} className="border-b border-black/[0.04] transition-colors last:border-0 hover:bg-black/[0.015]">
                  <td className="px-3.5 py-2.5 font-mono text-[10.5px] font-medium text-primary">{(p.uid || "").slice(0, 8)}…</td>
                  <td className="px-3.5 py-2.5 text-[10.5px] text-primary">{p.plan_id}</td>
                  <td className="px-3.5 py-2.5 text-[11px] font-semibold tabular-nums text-primary">₹{(p.amount / 100).toLocaleString("en-IN")}</td>
                  <td className="px-3.5 py-2.5"><StatusChip status={p.status} /></td>
                  <td className="px-3.5 py-2.5 text-[10.5px] text-primary-muted">{new Date(p.paid_at || p.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
              {(payments?.recent ?? []).length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3.5 py-10 text-center text-[11px] text-primary-muted">{t("noPayments")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function FeedbackTab({ feedback, busyId, onStatus, t, canModerate }: {
  feedback: FeedbackRow[]; busyId: string | null;
  onStatus: (id: string, status: FeedbackRow["status"], reply?: string) => void;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  canModerate: boolean;
}) {
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tapConfirm = (key: string) => {
    if (confirm === key) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirm(null);
      return true;
    }
    setConfirm(key);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirm(null), 4000);
    return false;
  };

  return (
    <div className="space-y-2">
      {feedback.length === 0 ? (
        <EmptyState icon={<MessageSquare size={20} />} label={t("noFeedback")} hint="User feedback and suggestions arrive here." />
      ) : (
        feedback.map((f) => (
          <div key={f.id} className={`${CARD} ${CARD_HOVER} border-l-[3px] ${statusAccent(f.status)} p-3.5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-primary">{f.subject || t("feedback")}</span>
                  <StatusChip status={f.status} />
                </div>
                <p className="mt-1.5 whitespace-pre-wrap text-[11px] leading-relaxed text-primary">{f.message}</p>
                {f.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.image_url} alt="Feedback" className="mt-2 h-32 w-32 border border-black/[0.06] bg-surface-muted object-cover" />
                )}
                {f.admin_reply && (
                  <p className="mt-2 border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-1.5 text-[11px] text-emerald-700">
                    <span className="font-semibold">{t("yourReply")}:</span> {f.admin_reply}
                  </p>
                )}
                <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] text-primary-muted">
                  <Clock size={10} className="text-primary/30" />
                  {new Date(f.created_at).toLocaleString()}
                  <span className="text-primary/20">·</span>
                  {f.email || (f.uid || "").slice(0, 8)}
                </p>
              </div>
              {canModerate && f.status === "open" && (
                <div className="flex flex-wrap gap-1.5">
                  <Btn size="sm" variant="secondary" onClick={() => { setReplyFor(f.id); setReplyText(f.admin_reply || ""); }}>
                    {t("reply")}
                  </Btn>
                  <Btn
                    size="sm"
                    variant="ghost"
                    confirm={confirm === `fbdismiss-${f.id}`}
                    onClick={() => { if (tapConfirm(`fbdismiss-${f.id}`)) onStatus(f.id, "dismissed"); }}
                    disabled={busyId === f.id}
                  >
                    {confirm === `fbdismiss-${f.id}` ? t("confirmTap") : t("dismiss")}
                  </Btn>
                </div>
              )}
            </div>
            {canModerate && replyFor === f.id && (
              <div className="mt-2.5 space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={t("replyPlaceholder")}
                  className={inputCls}
                  rows={3}
                />
                <div className="flex gap-2">
                  <Btn size="sm" variant="success" disabled={busyId === f.id || !replyText.trim()} onClick={() => onStatus(f.id, "replied", replyText)}>
                    {t("saveReply")}
                  </Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setReplyFor(null)}>{t("cancel")}</Btn>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function AppealsTab({ appeals, busyId, onStatus, t, canModerate }: {
  appeals: AppealRow[]; busyId: string | null;
  onStatus: (id: string, status: AppealRow["status"], input?: { adminReply?: string; action?: string }) => void;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  canModerate: boolean;
}) {
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tapConfirm = (key: string) => {
    if (confirm === key) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirm(null);
      return true;
    }
    setConfirm(key);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirm(null), 4000);
    return false;
  };

  return (
    <div className="space-y-2">
      {appeals.length === 0 ? (
        <EmptyState icon={<Gavel size={20} />} label={t("noAppeals")} hint="Ban appeals from users will appear here." />
      ) : (
        appeals.map((a) => (
          <div key={a.id} className={`${CARD} ${CARD_HOVER} border-l-[3px] ${statusAccent(a.status)} p-3.5`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-primary">{t("appealUser", { uid: (a.uid || "").slice(0, 8) })}</span>
                  <StatusChip status={a.status} />
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-primary">
                  <span className="font-semibold text-primary/70">{t("reason")}</span> {a.reason}
                </p>
                {a.details && (
                  <p className="mt-0.5 whitespace-pre-wrap text-[11px] leading-relaxed text-primary-muted">
                    <span className="font-semibold text-primary/70">{t("details")}</span> {a.details}
                  </p>
                )}
                {a.admin_reply && (
                  <p className="mt-2 border border-emerald-500/20 bg-emerald-500/[0.07] px-2.5 py-1.5 text-[11px] text-emerald-700">
                    <span className="font-semibold">{t("yourReply")}:</span> {a.admin_reply}
                  </p>
                )}
                {a.action && (
                  <p className="mt-1 text-[11px] text-primary">
                    <span className="font-semibold text-primary/70">{t("action")}</span> {a.action}
                  </p>
                )}
                <p className="mt-2 flex items-center gap-1.5 text-[10px] text-primary-muted">
                  <Clock size={10} className="text-primary/30" />
                  {new Date(a.created_at).toLocaleString()}
                </p>
              </div>
              {canModerate && a.status === "open" && (
                <div className="flex flex-wrap gap-1.5">
                  <Btn size="sm" variant="secondary" onClick={() => { setReplyFor(a.id); setReplyText(a.admin_reply || ""); }}>
                    {t("reply")}
                  </Btn>
                  <Btn
                    size="sm"
                    variant="successSoft"
                    confirm={confirm === `appealres-${a.id}`}
                    onClick={() => { if (tapConfirm(`appealres-${a.id}`)) onStatus(a.id, "resolved", { action: "unban" }); }}
                    disabled={busyId === a.id}
                  >
                    {confirm === `appealres-${a.id}` ? t("confirmTap") : t("resolveUnban")}
                  </Btn>
                  <Btn
                    size="sm"
                    variant="ghost"
                    confirm={confirm === `appealdismiss-${a.id}`}
                    onClick={() => { if (tapConfirm(`appealdismiss-${a.id}`)) onStatus(a.id, "dismissed"); }}
                    disabled={busyId === a.id}
                  >
                    {confirm === `appealdismiss-${a.id}` ? t("confirmTap") : t("dismiss")}
                  </Btn>
                </div>
              )}
            </div>
            {canModerate && replyFor === a.id && (
              <div className="mt-2.5 space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={t("replyPlaceholder")}
                  className={inputCls}
                  rows={3}
                />
                <div className="flex gap-2">
                  <Btn size="sm" variant="success" disabled={busyId === a.id || !replyText.trim()} onClick={() => onStatus(a.id, "resolved", { adminReply: replyText, action: "unban" })}>
                    {t("saveReply")}
                  </Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setReplyFor(null)}>{t("cancel")}</Btn>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

// "Incomplete" = account exists (they signed in) but the profile never met the
// dashboard-access gate — mirrors AuthProvider: full name (not the "New User"
// placeholder), age, gender, location, ≥1 photo and ≥1 language. These are the
// users who left onboarding midway and never reached the dashboard, so a nudge
// email can bring them back.
function isProfileIncomplete(p: UserProfile): boolean {
  if (!p.fullName || p.fullName === "New User") return true;
  if (p.age == null) return true;
  if (!p.gender) return true;
  if (!p.location || !p.location.trim()) return true;
  if (!p.photos || p.photos.length === 0) return true;
  if (!p.languages || p.languages.length === 0) return true;
  return false;
}

interface AdminEmailLogEntry {
  id: string;
  senderUid: string | null;
  senderName: string;
  subject: string;
  recipients: number;
  sentAt: string;
}

function EmailTab({ profiles, user, t }: {
  profiles: UserProfile[]; user: { uid: string; getIdToken: () => Promise<string> };
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [customEmails, setCustomEmails] = useState("");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [broadcasts, setBroadcasts] = useState<AdminEmailLogEntry[]>([]);

  // Audit trail of what this console already sent. The server has always had an
  // `email_log` table; it never had a writer, so a broadcast disappeared the
  // moment the tab was closed and "did we already mail these people?" had no
  // answer.
  const loadBroadcasts = useCallback(async () => {
    try {
      const res = await fetch(getApiUrl("/api/admin/email-log"), {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { emails?: AdminEmailLogEntry[] };
        setBroadcasts(Array.isArray(data.emails) ? data.emails : []);
      }
    } catch {
      /* history is a convenience, never a blocker */
    }
  }, [user]);

  useEffect(() => {
    void loadBroadcasts();
  }, [loadBroadcasts]);

  // Filters & Search
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "has_email" | "verified" | "unverified" | "premium" | "free" | "banned" | "active" | "incomplete">("all");
  const [genderFilter, setGenderFilter] = useState<"all" | "woman" | "man" | "other">("all");
  const [countryFilter, setCountryFilter] = useState<string>("all");

  const parsedCustom = customEmails
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));

  // Extract unique countries — only values that are ACTUAL countries belong
  // in this list. Legacy rows sometimes carry a city/state in `location`
  // (saved before write-time validation existed); those are flagged per-row.
  const countries = Array.from(
    new Set(
      profiles
        .map((p) => (p.location || "").split(",").pop()?.trim() || "")
        .filter((c): c is string => COUNTRY_SET.has(c))
    )
  ).sort();

  // Filtered profiles
  const filteredProfiles = profiles.filter((p) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const matchName = (p.fullName || "").toLowerCase().includes(q);
      const matchEmail = (p.email || "").toLowerCase().includes(q);
      const matchLoc = (p.location || "").toLowerCase().includes(q);
      const matchCity = (p.city || "").toLowerCase().includes(q);
      const matchUid = p.uid.toLowerCase().includes(q);
      if (!matchName && !matchEmail && !matchLoc && !matchCity && !matchUid) return false;
    }

    if (statusFilter === "has_email" && !p.email) return false;
    if (statusFilter === "verified" && p.verified !== "verified") return false;
    if (statusFilter === "unverified" && p.verified === "verified") return false;
    if (statusFilter === "premium" && p.planTier === "free") return false;
    if (statusFilter === "free" && p.planTier !== "free") return false;
    if (statusFilter === "banned" && p.moderationStatus !== "banned") return false;
    if (statusFilter === "incomplete" && !isProfileIncomplete(p)) return false;
    if (statusFilter === "active") {
      const lastSeen = p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0;
      if (lastSeen < DEAD_PROFILE_CUTOFF_MS) return false;
    }

    if (genderFilter !== "all" && p.gender !== genderFilter) return false;

    if (countryFilter !== "all") {
      const userCountry = p.location ? p.location.split(",").pop()?.trim() : "";
      if (userCountry !== countryFilter) return false;
    }

    return true;
  });

  const toggle = (uid: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid); else next.add(uid);
      return next;
    });
  };

  const selectFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      filteredProfiles.forEach((p) => next.add(p.uid));
      return next;
    });
  };

  const deselectFiltered = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      filteredProfiles.forEach((p) => next.delete(p.uid));
      return next;
    });
  };

  const selectAllWithEmail = () => {
    setSelected(new Set(profiles.filter((p) => p.email).map((p) => p.uid)));
  };

  const clearAll = () => {
    setSelected(new Set());
  };

  const send = async () => {
    if ((selected.size === 0 && parsedCustom.length === 0) || !subject.trim() || !message.trim()) return;
    setSending(true);
    setResult(null);
    try {
      const res = await fetch(getApiUrl("/api/admin/email"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({
          uids: [...selected],
          emails: parsedCustom.length > 0 ? parsedCustom : undefined,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      setResult({ ok: res.ok, text: data.error || `${data.sent ?? 0} individual emails sent securely` });
      if (res.ok) void loadBroadcasts();
    } catch (err) {
      setResult({ ok: false, text: String(err) });
    }
    setSending(false);
  };

  const withEmailCount = profiles.filter((p) => p.email).length;
  const selectedWithEmail = profiles.filter((p) => selected.has(p.uid) && p.email).length;
  const selectedWithoutEmail = selected.size - selectedWithEmail;
  const allFilteredSelected = filteredProfiles.length > 0 && filteredProfiles.every((p) => selected.has(p.uid));

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      {/* Left: recipients */}
      <div className="xl:col-span-7">
        <Panel
          title={t("selectRecipients")}
          icon={Users}
          bodyClassName="space-y-3 p-3.5"
          action={
            <span className="border border-black/[0.08] bg-surface-muted px-2 py-1 text-[10px] font-semibold text-primary">
              Selected: <strong className="tabular-nums">{selected.size}</strong> · <span className="text-emerald-700">{selectedWithEmail} valid</span>
            </span>
          }
        >
          <p className="text-[10.5px] leading-relaxed text-primary-muted">
            {t("emailHint", { withEmail: withEmailCount, withoutEmail: profiles.length - withEmailCount })}
          </p>

          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary/35" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, city, country, UID…"
              className={`${inputCls} pr-8 pl-9`}
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-primary/35 transition-colors hover:text-primary">
                <X size={13} />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="flex shrink-0 items-center gap-1 text-[9px] font-bold uppercase tracking-[0.16em] text-primary/35">
              <Filter size={10} /> Filter
            </span>
            {[
              { id: "all", label: "All users", count: profiles.length },
              { id: "has_email", label: "Has email", count: withEmailCount },
              { id: "verified", label: "Verified", count: profiles.filter((p) => p.verified === "verified").length },
              { id: "unverified", label: "Unverified", count: profiles.filter((p) => p.verified !== "verified").length },
              { id: "premium", label: "Premium", count: profiles.filter((p) => p.planTier !== "free").length },
              { id: "free", label: "Free", count: profiles.filter((p) => p.planTier === "free").length },
              { id: "banned", label: "Banned", count: profiles.filter((p) => p.moderationStatus === "banned").length },
              { id: "incomplete", label: "Incomplete", count: profiles.filter(isProfileIncomplete).length },
              { id: "active", label: "Active", count: profiles.filter((p) => p.lastSeenAt && new Date(p.lastSeenAt).getTime() >= DEAD_PROFILE_CUTOFF_MS).length },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                className={`shrink-0 border px-2 py-1 text-[10px] font-semibold transition-colors ${
                  statusFilter === f.id
                    ? "border-primary bg-primary text-white"
                    : "border-black/[0.08] bg-surface text-primary-muted hover:text-primary"
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>

          {statusFilter === "incomplete" && (
            <p className="text-[10px] leading-relaxed text-primary-muted">
              Signed up but left onboarding midway — missing at least one dashboard requirement
              (name, age, gender, location, photo or language). These accounts never reached the dashboard.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <select value={genderFilter} onChange={(e) => setGenderFilter(e.target.value as typeof genderFilter)} className={selectCls}>
              <option value="all">All genders</option>
              <option value="woman">Women</option>
              <option value="man">Men</option>
              <option value="other">Other</option>
            </select>
            {countries.length > 0 && (
              <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className={`${selectCls} max-w-[160px] truncate`}>
                <option value="all">All countries</option>
                {countries.map((c) => (<option key={c} value={c}>{c}</option>))}
              </select>
            )}
            <span className="ml-auto text-[10px] text-primary-muted">Showing {filteredProfiles.length} of {profiles.length}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-black/[0.05] pt-3">
            <Btn
              size="xs"
              variant="secondary"
              icon={<CheckCircle2 size={11} />}
              onClick={allFilteredSelected ? deselectFiltered : selectFiltered}
            >
              {allFilteredSelected ? `Deselect filtered (${filteredProfiles.length})` : `Select filtered (${filteredProfiles.length})`}
            </Btn>
            <Btn size="xs" variant="successSoft" onClick={selectAllWithEmail}>
              Select all with email ({withEmailCount})
            </Btn>
            {selected.size > 0 && (
              <Btn size="xs" variant="ghost" className="ml-auto" onClick={clearAll}>
                Clear selection
              </Btn>
            )}
          </div>

          <div className="max-h-[24rem] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredProfiles.length === 0 && (
              <div className="border border-dashed border-black/10 bg-surface px-4 py-10 text-center text-[10.5px] text-primary-muted">
                No users match the current filters.
              </div>
            )}
            {filteredProfiles.map((p) => {
              const isChecked = selected.has(p.uid);
              const hasEmail = Boolean(p.email);
              const avatar = (p.photos && p.photos.length > 0) ? p.photos[0] : null;
              return (
                <label
                  key={p.uid}
                  className={`flex cursor-pointer items-center gap-2.5 border p-2 transition-colors ${
                    isChecked ? "border-primary/40 bg-primary/[0.03]" : "border-black/[0.06] bg-surface hover:border-black/20"
                  }`}
                >
                  <input type="checkbox" checked={isChecked} onChange={() => toggle(p.uid)} className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary" />
                  <Avatar size="sm" src={avatar} name={p.fullName} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-primary">{p.fullName || p.uid}</span>
                      {p.age && <span className="text-[9.5px] text-primary-muted">({p.age})</span>}
                      {p.verified === "verified" && <Chip tone="info">Verified</Chip>}
                      {p.planTier !== "free" && <Chip tone="gold">{p.planTier}</Chip>}
                      {p.moderationStatus === "banned" && <Chip tone="danger">Banned</Chip>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className={`truncate text-[10px] ${hasEmail ? "text-primary-muted" : "italic text-primary/40"}`}>
                        {p.email || "No email on record"}
                      </span>
                      {(p.city || p.location) && (
                        <span className="truncate text-[9.5px] text-primary/40">
                          · {[p.city, COUNTRY_SET.has(p.location || "") ? p.location : null].filter(Boolean).join(", ")}
                        </span>
                      )}
                      {!COUNTRY_SET.has(p.location || "") && (
                        <Chip tone="warn" title={`Location mismatch: "${p.location || "empty"}" is not a country — discovery filters skip this row`}>
                          ⚠ loc
                        </Chip>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          {selectedWithoutEmail > 0 && (
            <p className="flex items-center gap-1.5 border border-amber-500/25 bg-amber-500/[0.07] p-2 text-[10px] font-medium text-amber-700">
              <AlertCircle size={12} className="shrink-0" />
              {selectedWithoutEmail} selected users do not have an email and will be skipped.
            </p>
          )}
        </Panel>
      </div>

      {/* Right: compose — stays in view while the recipient list scrolls. */}
      <div className="xl:sticky xl:top-4 xl:col-span-5 xl:self-start">
        <Panel title="Compose broadcast" icon={Mail} bodyClassName="space-y-3 p-3.5">
          <p className="-mt-0.5 text-[10.5px] leading-relaxed text-primary-muted">
            Delivered individually in private batches (Resend API).
          </p>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-[0.16em] text-primary-muted">
              Subject <span className="text-rose-500">*</span>
            </label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Important update regarding your Meetzo profile"
              className={inputCls}
            />
          </div>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-[0.16em] text-primary-muted">
              Message <span className="text-rose-500">*</span>
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your email body message here…"
              rows={7}
              className={inputCls}
            />
          </div>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-[0.16em] text-primary-muted">
              Custom additional emails <span className="font-normal normal-case tracking-normal text-primary/40">(optional)</span>
            </label>
            <input
              value={customEmails}
              onChange={(e) => setCustomEmails(e.target.value)}
              placeholder="Comma or space separated emails"
              className={inputCls}
            />
          </div>

          <div className="space-y-1 border border-black/[0.08] bg-surface-muted/60 p-3 text-[10.5px]">
            <div className="flex justify-between text-primary-muted">
              <span>Recipients from selection:</span>
              <strong className="tabular-nums text-primary">{selectedWithEmail}</strong>
            </div>
            {parsedCustom.length > 0 && (
              <div className="flex justify-between text-primary-muted">
                <span>Custom emails:</span>
                <strong className="tabular-nums text-primary">{parsedCustom.length}</strong>
              </div>
            )}
            <div className="flex justify-between border-t border-black/[0.08] pt-1.5 font-bold text-primary">
              <span>Total private deliveries:</span>
              <span className="tabular-nums">{selectedWithEmail + parsedCustom.length}</span>
            </div>
          </div>

          <Btn
            size="md"
            variant="primary"
            className="w-full"
            disabled={sending || (selectedWithEmail === 0 && parsedCustom.length === 0) || !subject.trim() || !message.trim()}
            icon={sending ? undefined : <Send size={13} />}
            onClick={() => void send()}
          >
            {sending ? <Loading /> : `Send email to ${selectedWithEmail + parsedCustom.length} recipients`}
          </Btn>

          {result && (
            <div className={`flex items-start gap-2 border p-2.5 text-[10px] font-medium ${
              result.ok
                ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-700"
                : "border-rose-500/20 bg-rose-500/[0.06] text-rose-700"
            }`}>
              {result.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
              <span>{result.text}</span>
            </div>
          )}

          {/* What this console has already sent. */}
          <div className="space-y-1.5">
            <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-primary-muted">
              Recent broadcasts
              {broadcasts.length > 0 && (
                <span className="font-normal normal-case tracking-normal text-primary/40"> · last {broadcasts.length}</span>
              )}
            </p>
            {broadcasts.length === 0 ? (
              <p className="border border-dashed border-black/[0.12] p-2.5 text-[10px] text-primary-muted">
                Nothing has been sent from this console yet.
              </p>
            ) : (
              <ul className="divide-y divide-black/[0.06] border border-black/[0.08] bg-surface-muted/40">
                {broadcasts.map((b) => (
                  <li key={b.id} className="flex items-start justify-between gap-2 px-2.5 py-1.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[10px] font-semibold text-primary">{b.subject}</span>
                      <span className="block text-[9px] text-primary-muted">
                        {new Date(b.sentAt).toLocaleString()} · by {b.senderName}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] font-bold tabular-nums text-emerald-700">{b.recipients} sent</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Team & access — owner-only role management (admin / manager / viewer)
   ──────────────────────────────────────────────────────────────────────────── */

function TeamTab({ profiles, t, selfUid }: {
  profiles: UserProfile[];
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  selfUid: string;
}) {
  const [team, setTeam] = useState<{ owners: string[]; members: AdminTeamMember[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "manager" | "viewer">("manager");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const tapConfirm = (key: string) => {
    if (confirm === key) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      setConfirm(null);
      return true;
    }
    setConfirm(key);
    if (confirmTimer.current) clearTimeout(confirmTimer.current);
    confirmTimer.current = setTimeout(() => setConfirm(null), 4000);
    return false;
  };

  const load = useCallback(async () => {
    setLoading(true);
    const data = await getAdminTeam();
    setTeam(data);
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const profileFor = (uid: string) => profiles.find((p) => p.uid === uid);

  const add = async () => {
    const q = input.trim();
    if (!q || busy) return;
    setMsg(null);
    let uid = q;
    let email: string | undefined;
    if (q.includes("@")) {
      const match = profiles.find((p) => (p.email || "").toLowerCase() === q.toLowerCase());
      if (!match) {
        setMsg({ ok: false, text: "No Meetzo account found with this email. The person must sign up first — or paste their UID instead." });
        return;
      }
      uid = match.uid;
      email = match.email || undefined;
    }
    setBusy(true);
    const ok = await upsertAdminTeamMember(uid, newRole, email);
    if (ok) {
      setMsg({ ok: true, text: `Access granted — role: ${newRole}.` });
      setInput("");
      await load();
    } else {
      setMsg({ ok: false, text: "Could not save the role. Try again." });
    }
    setBusy(false);
  };

  const changeRole = async (uid: string, nextRole: "admin" | "manager" | "viewer") => {
    setBusy(true);
    const ok = await upsertAdminTeamMember(uid, nextRole);
    setMsg(ok ? { ok: true, text: "Role updated." } : { ok: false, text: "Could not update the role." });
    if (ok) await load();
    setBusy(false);
  };

  const remove = async (uid: string) => {
    setBusy(true);
    const ok = await removeAdminTeamMember(uid);
    setMsg(ok ? { ok: true, text: "Access removed." } : { ok: false, text: "Could not remove access." });
    if (ok) await load();
    setBusy(false);
  };

  const roleTone = (r: string): Tone =>
    r === "owner" ? "gold" : r === "admin" ? "info" : r === "manager" ? "violet" : "neutral";

  return (
    <div className="space-y-4">
      {msg && (
        <div className={`flex items-start gap-2 border p-2.5 text-[11px] font-medium ${
          msg.ok
            ? "border-emerald-500/20 bg-emerald-500/[0.07] text-emerald-700"
            : "border-rose-500/20 bg-rose-500/[0.06] text-rose-700"
        }`}>
          {msg.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      <Panel title="Access levels" icon={Shield}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { role: "owner", desc: "Full control incl. team management. Configured via environment." },
            { role: "admin", desc: "Full console: moderation, payments view and email broadcasts." },
            { role: "manager", desc: "Moderation only: verifications, reports, appeals, feedback and bans." },
            { role: "viewer", desc: "Read-only: can view every queue and profile but cannot act." },
          ].map((r) => (
            <div key={r.role} className="group border border-black/[0.06] bg-surface-muted/50 p-3 transition-[border-color,background-color] hover:border-black/[0.14] hover:bg-surface">
              <Chip tone={roleTone(r.role)}>{r.role}</Chip>
              <p className="mt-2 text-[10.5px] leading-relaxed text-primary-muted">{r.desc}</p>
            </div>
          ))}
        </div>
      </Panel>

      <Panel title={`Team members (${(team?.owners.length ?? 0) + (team?.members.length ?? 0)})`} icon={Users} bodyClassName="">
        {loading ? (
          <div className="space-y-2 p-3.5">
            <div className="admin-skeleton h-12 border border-black/[0.06]" />
            <div className="admin-skeleton h-12 border border-black/[0.06]" />
          </div>
        ) : (
          <div className="divide-y divide-black/[0.04]">
            {(team?.owners ?? []).map((uid) => {
              const p = profileFor(uid);
              return (
                <div key={uid} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                  <Avatar size="sm" src={p?.photos?.[0]} name={p?.fullName || uid} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-semibold text-primary">
                      {p?.fullName || "Owner"}{uid === selfUid ? " (you)" : ""}
                    </p>
                    <p className="truncate font-mono text-[10px] text-primary-muted">{uid}</p>
                  </div>
                  <Chip tone="gold" dot>owner</Chip>
                  <span className="text-[10px] text-primary/40">Env-configured — cannot be changed here</span>
                </div>
              );
            })}
            {(team?.members ?? []).map((m) => {
              const p = profileFor(m.uid);
              return (
                <div key={m.uid} className="flex flex-wrap items-center gap-3 px-3.5 py-3">
                  <Avatar size="sm" src={p?.photos?.[0]} name={p?.fullName || m.uid} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-semibold text-primary">
                      {p?.fullName || m.uid}{m.uid === selfUid ? " (you)" : ""}
                    </p>
                    <p className="truncate text-[10px] text-primary-muted">{m.email || p?.email || m.uid}</p>
                  </div>
                  <select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) => void changeRole(m.uid, e.target.value as "admin" | "manager" | "viewer")}
                    className={selectCls}
                  >
                    <option value="admin">Admin</option>
                    <option value="manager">Manager</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <Btn
                    size="xs"
                    variant="dangerSoft"
                    confirm={confirm === `team-${m.uid}`}
                    disabled={busy}
                    onClick={() => { if (tapConfirm(`team-${m.uid}`)) void remove(m.uid); }}
                  >
                    {confirm === `team-${m.uid}` ? t("confirmTap") : "Remove"}
                  </Btn>
                </div>
              );
            })}
            {(team?.members.length ?? 0) === 0 && (
              <p className="px-3.5 py-6 text-center text-[11px] text-primary-muted">
                No additional team members yet — grant manager or viewer access below.
              </p>
            )}
          </div>
        )}
      </Panel>

      <Panel title="Grant access" icon={UserPlus}>
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="User UID or account email"
            className={`${inputCls} min-w-[220px] flex-1`}
          />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value as typeof newRole)} className={selectCls}>
            <option value="manager">Manager — moderation</option>
            <option value="admin">Admin — full console</option>
            <option value="viewer">Viewer — read-only</option>
          </select>
          <Btn size="md" variant="primary" icon={<UserPlus size={13} />} disabled={busy || !input.trim()} onClick={() => void add()}>
            Grant access
          </Btn>
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-primary/45">
          The person signs in to Meetzo with this account and opens /admin — their role is enforced server-side on every action.
        </p>
      </Panel>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   User Report Card (details + history)
   ──────────────────────────────────────────────────────────────────────────── */

function UserDetailModal({
  detailUid, detail, loading, t, onClose, onBan, onVerify, busyId, confirm, tapConfirm, canModerate,
}: {
  detailUid: string | null;
  detail: AdminUserDetail | null;
  loading: boolean;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
  onClose: () => void;
  onBan: (uid: string, banned: boolean) => void;
  onVerify: (uid: string, status: "verified" | "rejected") => void;
  busyId: string | null;
  confirm: string | null;
  tapConfirm: (key: string) => boolean;
  canModerate: boolean;
}) {
  const [copiedUid, setCopiedUid] = useState(false);

  // The report card behaves like a real dialog: Escape closes it, the page
  // behind stays put, and a click on the dimmed area dismisses it.
  useEffect(() => {
    if (!detailUid) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [detailUid, onClose]);

  if (!detailUid) return null;
  const p = detail?.profile;
  const fmt = (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : "—");

  const copyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    } catch { /* ignore */ }
  };

  return (
    <div
      className="admin-fade fixed inset-0 z-[80] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-6"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("userDetail")}
        className="admin-pop max-h-[92vh] w-full max-w-4xl overflow-y-auto border border-black/[0.08] bg-surface shadow-[0_40px_90px_-40px_rgba(26,26,26,0.55)]"
      >
        <div className="sticky top-0 z-10 border-b border-black/[0.06] bg-surface/95 backdrop-blur-xl">
          <div className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
            <Avatar size="lg" src={p?.photos?.[0]} name={p?.fullName} ring />
            <div className="min-w-0 flex-1">
              <p className="truncate font-serif text-[15px] font-bold tracking-tight text-primary">{p?.fullName || detailUid}</p>
              <p className="truncate text-[10.5px] text-primary-muted">{p?.email || (detailUid || "").slice(0, 14)}</p>
              {p && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <Chip tone={p.planTier !== "free" ? "gold" : "neutral"}>{p.planTier}</Chip>
                  <Chip tone={p.verified === "verified" ? "info" : "neutral"} dot>{p.verified}</Chip>
                  <Chip tone={p.moderationStatus === "banned" ? "danger" : p.moderationStatus === "warned" ? "warn" : "ok"} dot>{p.moderationStatus}</Chip>
                </div>
              )}
            </div>
            <button
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center border border-transparent text-primary-muted transition-[background-color,border-color,color,transform] hover:border-black/[0.08] hover:bg-black/[0.04] hover:text-primary active:scale-[0.96]"
              aria-label={t("cancel")}
            >
              <X size={16} />
            </button>
          </div>

          {p && canModerate && (
            <div className="flex flex-wrap gap-1.5 border-t border-black/[0.04] px-4 py-2.5 sm:px-5">
              <Btn
                size="xs"
                variant={p.moderationStatus === "banned" ? "successSoft" : "dangerSoft"}
                icon={<Ban size={11} />}
                confirm={confirm === `detailban-${p.uid}`}
                disabled={busyId === p.uid}
                onClick={() => { if (tapConfirm(`detailban-${p.uid}`)) onBan(p.uid, p.moderationStatus !== "banned"); }}
              >
                {confirm === `detailban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
              </Btn>
              <Btn
                size="xs"
                variant="successSoft"
                icon={<Check size={11} />}
                confirm={confirm === `detailv-${p.uid}`}
                disabled={busyId === p.uid}
                onClick={() => { if (tapConfirm(`detailv-${p.uid}`)) onVerify(p.uid, "verified"); }}
              >
                {confirm === `detailv-${p.uid}` ? t("confirmTap") : t("approve")}
              </Btn>
              <Btn
                size="xs"
                variant="dangerSoft"
                icon={<X size={11} />}
                confirm={confirm === `detailvr-${p.uid}`}
                disabled={busyId === p.uid}
                onClick={() => { if (tapConfirm(`detailvr-${p.uid}`)) onVerify(p.uid, "rejected"); }}
              >
                {confirm === `detailvr-${p.uid}` ? t("confirmTap") : t("reject")}
              </Btn>
              <Btn
                size="xs"
                variant="secondary"
                icon={copiedUid ? <Check size={11} /> : <Copy size={11} />}
                onClick={() => void copyUid(p.uid)}
              >
                {copiedUid ? t("uidCopied") : t("copyUid")}
              </Btn>
            </div>
          )}
        </div>

        {loading ? (
          <div className="space-y-3 p-4 sm:p-5">
            <div className="admin-skeleton h-24 border border-black/[0.06]" />
            <div className="admin-skeleton h-48 border border-black/[0.06]" />
          </div>
        ) : !p ? (
          <p className="px-4 py-10 text-center text-[11px] text-rose-600">{t("loadError", { message: "profile not found" })}</p>
        ) : (
          <div className="space-y-4 p-4 sm:p-5">
            {/* Photos */}
            {(p.photos || []).length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-0.5">
                {(p.photos || []).map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt={`Photo ${i + 1}`} className="h-16 w-16 shrink-0 rounded-full border border-black/[0.08] bg-surface-muted object-cover" />
                ))}
                {p.verifiedPhotoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.verifiedPhotoUrl} alt="Verification selfie" className="h-16 w-16 shrink-0 rounded-full border-2 border-sky-500/40 bg-surface-muted object-cover" />
                )}
              </div>
            )}

            {/* Profile details */}
            <Panel title={t("profileDetails")} bodyClassName="px-3.5 py-1">
              <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
                <Field label={t("fieldUid")} value={<span className="font-mono text-[10.5px]">{p.uid}</span>} />
                <Field label={t("fieldEmail")} value={p.email} />
                <Field label={t("fieldAge")} value={p.age != null ? String(p.age) : null} />
                <Field label={t("fieldGender")} value={p.gender ? (genderLabels as Record<string, string>)[p.gender] : null} />
                <Field label={t("fieldLookingFor")} value={p.lookingFor ? (lookingForLabels as Record<string, string>)[p.lookingFor] : null} />
                <Field label={t("fieldAgeRange")} value={p.ageMin != null || p.ageMax != null ? `${p.ageMin ?? "—"} — ${p.ageMax ?? "—"}` : null} />
                <Field label={t("fieldLocation")} value={[p.city, p.location].filter(Boolean).join(", ")} />
                <Field label={t("fieldOccupation")} value={p.occupation} />
                <Field label={t("fieldEducation")} value={p.education} />
                <Field label={t("fieldHeight")} value={p.height != null ? `${p.height} cm` : null} />
                <Field label={t("fieldBio")} value={p.bio} />
                <Field label={t("fieldInterests")} value={(p.interests || []).slice(0, 8).join(", ")} />
                <Field label={t("fieldLanguages")} value={(p.languages || []).map((l) => (languageLabels as Record<string, string>)[l] || l).join(", ")} />
                <Field label={t("fieldZodiac")} value={p.zodiac ? (zodiacLabels as Record<string, string>)[p.zodiac] || p.zodiac : null} />
                <Field label={t("lifestyle")} value={[
                  lifestyleLine("Smoke", p.smoking, smokingLabels),
                  lifestyleLine("Drink", p.drinking, drinkingLabels),
                  lifestyleLine("Exercise", p.exercise, exerciseLabels),
                  lifestyleLine("Diet", p.diet, dietLabels),
                  lifestyleLine("Kids", p.kids, kidsLabels),
                  lifestyleLine("Politics", p.politics, politicsLabels),
                  lifestyleLine("Religion", p.religion, religionLabels),
                  lifestyleLine("Ethnicity", p.ethnicity, ethnicityLabels),
                  lifestyleLine("Chrono", p.chronotype, chronotypeLabels),
                ].filter(Boolean).join(" · ")} />
                <Field label={t("fieldReferral")} value={p.referralCode} />
                <Field label={t("fieldPlan")} value={p.planTier !== "free" ? `${p.planTier}${p.premiumStatus === "active" ? " (active)" : ""}` : "free"} />
                <Field label={t("fieldPremium")} value={p.premiumExpiresAt ? fmt(p.premiumExpiresAt) : (p.premiumStatus === "active" ? "active" : null)} />
                <Field label={t("fieldVerified")} value={p.verified} />
                <Field label={t("fieldModeration")} value={p.moderationStatus} />
                <Field label={t("fieldLikesLeft")} value={p.likesRemaining != null ? String(p.likesRemaining) : null} />
                <Field label={t("fieldBoost")} value={p.boostActive ? (p.boostExpiresAt ? fmt(p.boostExpiresAt) : "active") : "off"} />
                <Field label={t("fieldIncognito")} value={p.incognito ? "on" : "off"} />
                <Field label={t("fieldLastSeen")} value={fmt(p.lastSeenAt)} />
                <Field label={t("fieldCreated")} value={fmt(p.createdAt)} />
                <Field label={t("fieldUpdated")} value={fmt(p.updatedAt)} />
              </div>
            </Panel>

            {/* Stats */}
            {detail?.stats && (() => {
              const stats = detail.stats;
              return (
                <Panel title={t("activityHistory")} bodyClassName="p-3.5">
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {[
                      { label: t("statSwipes"), value: stats.swipesGiven },
                      { label: t("statLikesRecv"), value: stats.likesReceived },
                      { label: t("statViewsRecv"), value: stats.viewsReceived },
                      { label: t("statMatches"), value: stats.matches },
                      { label: t("statCompliments"), value: stats.compliments },
                      { label: t("statReportsAgainst"), value: stats.reportsAgainst },
                      { label: t("statFeedback"), value: stats.feedbackCount },
                      { label: t("statPayments"), value: stats.paymentsCount },
                      { label: t("statAppeals"), value: stats.appealsCount },
                      { label: t("statMessages"), value: stats.messagesSent },
                      { label: t("statLogins"), value: stats.logins },
                    ].map((s) => (
                      <div key={s.label} className="border border-black/[0.06] bg-surface-muted/60 px-2 py-2.5 text-center">
                        <p className="text-sm font-bold leading-none tabular-nums text-primary">{s.value}</p>
                        <p className="mt-1 text-[8.5px] font-semibold uppercase leading-tight tracking-wider text-primary-muted">{s.label}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
              );
            })()}

            {/* Recent history */}
            {detail?.recent && (() => {
              const recent = detail.recent;
              return (
                <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
                  <Hist title={t("histSwipes")} empty={t("noHistory")}>
                    {recent.swipes.map((s, i) => (
                      <Line key={i}>{s.action} → {(s.target_uid || "").slice(0, 8)} · {fmt(s.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histLikes")} empty={t("noHistory")}>
                    {recent.likes.map((l, i) => (
                      <Line key={i}>{l.is_super_like ? "Super like" : "Like"} from {(l.from_uid || "").slice(0, 8)} · {fmt(l.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histViews")} empty={t("noHistory")}>
                    {recent.views.map((v, i) => (
                      <Line key={i}>{(v.viewer_uid || "").slice(0, 8)} · {fmt(v.viewed_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histMatches")} empty={t("noHistory")}>
                    {recent.matches.map((m, i) => {
                      let users = "?";
                      try {
                        const arr = JSON.parse(m.users || "[]");
                        users = Array.isArray(arr) ? arr.map((u: string) => (u || "").slice(0, 8)).join(" ↔ ") : m.users;
                      } catch { users = m.users; }
                      return <Line key={i}>{users} · {fmt(m.created_at)}</Line>;
                    })}
                  </Hist>
                  <Hist title={t("histCompliments")} empty={t("noHistory")}>
                    {recent.compliments.map((c, i) => (
                      <Line key={i}>
                        <span className="font-semibold">{c.from_uid === p.uid ? t("sent") : t("received")}</span>{(c.from_uid === p.uid ? ` → ${(c.to_uid || "").slice(0, 8)}` : ` ← ${(c.from_uid || "").slice(0, 8)}`)} · “{c.text}” · {fmt(c.created_at)}
                      </Line>
                    ))}
                  </Hist>
                  <Hist title={t("histReports")} empty={t("noHistory")}>
                    {recent.reports.map((r, i) => (
                      <Line key={i}>{r.reason} ({r.status}) · {(r.reporter_uid || "").slice(0, 8)} · {fmt(r.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histFeedback")} empty={t("noHistory")}>
                    {recent.feedback.map((f, i) => (
                      <Line key={i}>{f.subject || "—"} ({f.status}) · {fmt(f.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histPayments")} empty={t("noHistory")}>
                    {recent.payments.map((pa, i) => (
                      <Line key={i}>{pa.plan_id || pa.plan_name || "—"} · ₹{(pa.amount / 100).toLocaleString("en-IN")} ({pa.status}) · {fmt(pa.paid_at || pa.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histAppeals")} empty={t("noHistory")}>
                    {recent.appeals.map((a, i) => (
                      <Line key={i}>{a.reason} ({a.status}) · {fmt(a.created_at)}</Line>
                    ))}
                  </Hist>
                  <Hist title={t("histMessages")} empty={t("noHistory")}>
                    {recent.messages.map((m, i) => (
                      <Line key={i}>{fmt(m.timestamp)}</Line>
                    ))}
                  </Hist>
                </div>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
}

// A lifestyle row in the report card. `null` now means the member never
// answered, so the console shows nothing instead of a label the API invented.
function lifestyleLine(word: string, value: string | null, labels: Record<string, string>): string {
  return value && labels[value] ? `${word}: ${labels[value]}` : "";
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-black/[0.04] py-2 last:border-0">
      <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.14em] text-primary-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-[11px] font-medium text-primary">{value || "—"}</span>
    </div>
  );
}

function Hist({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <div className="min-w-0">
      <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.2em] text-primary-muted">{title}</p>
      {hasChildren ? (
        <div className="space-y-1">{children}</div>
      ) : (
        <p className="text-[10.5px] text-primary/40">{empty}</p>
      )}
    </div>
  );
}

function Line({ children }: { children: ReactNode }) {
  return (
    <div className="border border-black/[0.05] bg-surface-muted/50 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-primary">
      {children}
    </div>
  );
}
