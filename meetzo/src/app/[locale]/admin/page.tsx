"use client";

import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import {
  getPendingVerifications, getProfilesForAdmin, getReports,
  updateReportStatus, setModerationStatus, setVerificationStatus,
  getAdminStats, getFeedback, updateFeedbackStatus,
  getAdminPayments, getAppeals, updateAppealStatus, checkAdminAccess,
  getAdminUserDetail, type AdminUserDetail,
  type ReportRow, type FeedbackRow, type PaymentRow, type AppealRow,
} from "@/lib/database";
import type { UserProfile } from "@/types/profile";
import { countries as ALL_COUNTRIES } from "@/lib/countries";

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
  Filter, Send, AlertCircle, CheckCircle, RefreshCw, Inbox, Clock,
} from "lucide-react";

const ADMIN_UIDS = (process.env.NEXT_PUBLIC_ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean);

const DEAD_PROFILE_CUTOFF_MS = Date.now() - 30 * 24 * 60 * 60 * 1000;

type Tab = "dashboard" | "verifications" | "reports" | "users" | "payments" | "appeals" | "feedback" | "email";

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
  const [tab, setTab] = useState<Tab>("dashboard");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [pendingVerifications, setPendingVerifications] = useState<UserProfile[]>([]);
  const [reports, setReports] = useState<ReportRow[]>([]);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [payments, setPayments] = useState<{ totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[] } | null>(null);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [feedback, setFeedback] = useState<FeedbackRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [userFilter, setUserFilter] = useState<"all" | "dead" | "badloc" | "banned" | "suspended" | "verified" | "unverified" | "premium">("all");
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [detailUid, setDetailUid] = useState<string | null>(null);
  const [detailData, setDetailData] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const detailReqRef = useRef(0);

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

  const envAdmin = !!user && ADMIN_UIDS.includes(user.uid);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [verifications, reportRows, adminProfiles, feedbackRows, statsData, paymentData, appealRows] = await Promise.all([
        getPendingVerifications(), getReports("all"), getProfilesForAdmin(500),
        getFeedback("all"), getAdminStats(), getAdminPayments(50), getAppeals("all"),
      ]);
      setPendingVerifications(verifications);
      setReports(reportRows);
      setProfiles(adminProfiles);
      setFeedback(feedbackRows);
      setStats(statsData);
      setPayments(paymentData);
      setAppeals(appealRows);
    } catch (err) {
      console.error("Admin load error:", err);
      setLoadError(String(err));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (authLoading || !user || isAdmin !== null) return;
    if (envAdmin) {
      setIsAdmin(true);
      return;
    }
    void checkAdminAccess().then(setIsAdmin);
  }, [authLoading, user, isAdmin, envAdmin]);

  useEffect(() => {
    if (!authLoading && user && isAdmin === true) void loadAll();
  }, [authLoading, user, isAdmin, loadAll]);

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

  if (authLoading || isAdmin === null) {
    return <div className="min-h-screen flex items-center justify-center"><Loading /></div>;
  }
  if (!user) { router.push("/auth"); return null; }
  if (!isAdmin) {
    const copyUid = async () => {
      try {
        await navigator.clipboard.writeText(user.uid);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch { /* ignore */ }
    };
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-center px-4">
        <Shield size={40} className="text-primary/30" />
        <h1 className="text-lg font-semibold text-primary">{t("accessDenied")}</h1>
        <p className="text-sm text-primary-muted max-w-sm">{t("accessDeniedDesc")}</p>
        <button
          onClick={copyUid}
          className="mt-2 flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-primary rounded-xl hover:opacity-90 transition-all"
        >
          {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
          {copied ? t("uidCopied") : t("copyUid")}
        </button>
        <p className="text-[11px] text-primary/40 max-w-xs">{t("uidHint")}</p>
      </div>
    );
  }

  const handleVerify = async (uid: string, status: "verified" | "rejected") => {
    setBusyId(uid);
    try {
      await setVerificationStatus(uid, status);
      await loadAll();
    } catch (err) { console.error(err); }
    setBusyId(null);
  };

  const handleBan = async (uid: string, banned: boolean) => {
    setBusyId(uid);
    try {
      await setModerationStatus(uid, banned ? "banned" : "clear");
      await loadAll();
    } catch (err) { console.error(err); }
    setBusyId(null);
  };

  const handleReportStatus = async (id: string, status: ReportRow["status"]) => {
    setBusyId(id);
    try {
      await updateReportStatus(id, status, user.uid);
      await loadAll();
    } catch (err) { console.error(err); }
    setBusyId(null);
  };

  const handleFeedbackStatus = async (id: string, status: FeedbackRow["status"], reply?: string) => {
    setBusyId(id);
    try {
      await updateFeedbackStatus(id, status, reply);
      await loadAll();
    } catch (err) { console.error(err); }
    setBusyId(null);
  };

  const handleAppealStatus = async (id: string, status: AppealRow["status"], input?: { adminReply?: string; action?: string }) => {
    setBusyId(id);
    try {
      await updateAppealStatus(id, status, input);
      await loadAll();
    } catch (err) { console.error(err); }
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

  const tabs: { id: Tab; label: string; icon: typeof Shield; count?: number }[] = [
    { id: "dashboard", label: t("dashboard"), icon: LayoutDashboard },
    { id: "verifications", label: t("verifications"), icon: ShieldCheck, count: pendingVerifications.length },
    { id: "reports", label: t("reports"), icon: Flag, count: reports.filter((r) => r.status === "open").length },
    { id: "users", label: t("users"), icon: Users, count: profiles.length },
    { id: "payments", label: t("payments"), icon: IndianRupee },
    { id: "appeals", label: t("appeals"), icon: ShieldCheck, count: appeals.filter((a) => a.status === "open").length },
    { id: "feedback", label: t("feedback"), icon: MessageSquare, count: feedback.filter((f) => f.status === "open").length },
    { id: "email", label: t("email"), icon: Mail },
  ];

  const refresh = () => void loadAll();

  return (
    <div className="min-h-screen bg-gray-50/60 flex">
      {/* ── Sidebar (desktop) ── */}
      <aside className="hidden lg:flex w-56 shrink-0 flex-col border-r border-primary/10 bg-white sticky top-0 h-screen">
        <div className="flex items-center gap-2.5 px-5 h-14 border-b border-primary/10">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-white shrink-0">
            <Shield size={14} strokeWidth={2.5} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-bold text-primary leading-none">Meetzo</p>
            <p className="text-[9px] uppercase tracking-[0.18em] text-primary-muted mt-0.5">Admin</p>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto p-2.5 space-y-0.5">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              onClick={() => setTab(tb.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all ${
                tab === tb.id
                  ? "bg-primary text-white shadow-sm shadow-primary/20"
                  : "text-primary/70 hover:bg-primary/5 hover:text-primary"
              }`}
            >
              <tb.icon size={15} className="shrink-0" />
              <span className="flex-1 text-left truncate">{tb.label}</span>
              {typeof tb.count === "number" && (
                <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${tab === tb.id ? "bg-white/20" : "bg-primary/10 text-primary"}`}>{tb.count}</span>
              )}
            </button>
          ))}
        </nav>
        {user?.uid && (
          <div className="border-t border-primary/10 px-3 py-2.5">
            <p className="text-[9px] uppercase tracking-[0.18em] text-primary-muted">Signed in</p>
            <p className="text-[11px] font-semibold text-primary truncate">{user.uid.slice(0, 14)}…</p>
          </div>
        )}
      </aside>

      {/* ── Main column ── */}
      <div className="flex-1 min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-primary/10 bg-white/90 px-4 backdrop-blur-md lg:px-6">
          <span className="flex lg:hidden h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-white shrink-0">
            <Shield size={14} strokeWidth={2.5} />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[15px] font-bold text-primary leading-tight">{t("title")}</h1>
            <p className="hidden sm:block truncate text-[10px] text-primary-muted leading-tight">{t("subtitle")}</p>
          </div>
          <button
            onClick={refresh}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-primary/15 px-2.5 text-[11px] font-semibold text-primary transition-all hover:bg-primary/5"
          >
            <RefreshCw size={13} /> <span className="hidden sm:inline">Refresh</span>
          </button>
        </header>

        {/* Mobile nav */}
        <div className="lg:hidden flex gap-1.5 overflow-x-auto border-b border-primary/10 bg-white px-3 py-2">
          {tabs.map((tb) => (
            <button
              key={tb.id}
              onClick={() => setTab(tb.id)}
              className={`shrink-0 flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all ${
                tab === tb.id ? "bg-primary text-white" : "text-primary/70 hover:bg-primary/5"
              }`}
            >
              <tb.icon size={13} />
              {tb.label}
              {typeof tb.count === "number" && (
                <span className={`rounded-full px-1 text-[9px] font-bold ${tab === tb.id ? "bg-white/20" : "bg-primary/10"}`}>{tb.count}</span>
              )}
            </button>
          ))}
        </div>

        <main className="mx-auto w-full max-w-6xl px-3 py-4 lg:px-6 lg:py-6">
      {loadError && (
        <div className="mb-4 flex items-center gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-[11px] font-medium text-rose-700">
          <span className="flex-1">{t("loadError", { message: loadError })}</span>
          <button
            onClick={() => void loadAll()}
            className="shrink-0 rounded-lg bg-rose-600 px-2.5 py-1 text-[10px] font-bold text-white transition-all hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-14"><Loading /></div>
      ) : tab === "dashboard" ? (
        <DashboardTab stats={stats} t={t} onNavigate={setTab} />
      ) : tab === "verifications" ? (
        <div className="space-y-2">
          {pendingVerifications.length === 0 ? (
            <EmptyState icon={<ShieldCheck size={18} />} label={t("noVerifications")} />
          ) : (
            pendingVerifications.map((p) => (
              <div key={p.uid} className="flex items-center gap-3 rounded-xl border border-primary/10 bg-white p-3">
                {p.verifiedPhotoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.verifiedPhotoUrl} alt="Verification selfie" className="h-10 w-10 shrink-0 rounded-lg object-cover bg-primary/5" />
                ) : (
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/5 text-sm font-bold text-primary/40">{p.fullName?.[0]}</div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-primary">{p.fullName}</p>
                  <p className="truncate text-[11px] text-primary-muted">{p.email}</p>
                </div>
                <p className="hidden shrink-0 text-[10px] text-primary-muted sm:block">
                  {t("requested", { date: new Date(p.updatedAt).toLocaleDateString() })}
                </p>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    onClick={() => { if (tapConfirm(`verify-${p.uid}`)) void handleVerify(p.uid, "verified"); }}
                    disabled={busyId === p.uid}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white transition-all disabled:opacity-50 ${confirm === `verify-${p.uid}` ? "bg-amber-500" : "bg-emerald-500 hover:bg-emerald-600"}`}
                  >
                    <Check size={12} /> {confirm === `verify-${p.uid}` ? t("confirmTap") : t("approve")}
                  </button>
                  <button
                    onClick={() => { if (tapConfirm(`verifyrej-${p.uid}`)) void handleVerify(p.uid, "rejected"); }}
                    disabled={busyId === p.uid}
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-white transition-all disabled:opacity-50 ${confirm === `verifyrej-${p.uid}` ? "bg-amber-500" : "bg-rose-500 hover:bg-rose-600"}`}
                  >
                    <X size={12} /> {confirm === `verifyrej-${p.uid}` ? t("confirmTap") : t("reject")}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === "reports" ? (
        <div className="space-y-2">
          {reports.length === 0 ? (
            <EmptyState icon={<Flag size={18} />} label={t("noReports")} />
          ) : (
            reports.map((r) => (
              <div key={r.id} className="rounded-xl border border-primary/10 bg-white p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-primary">{t("reportedUser", { uid: (r.reported_uid || "").slice(0, 8) })}</span>
                      <StatusChip status={r.status} />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-primary-muted">
                      <span className="font-semibold text-primary/70">{t("reason")}:</span> {r.reason}
                    </p>
                    {r.details && (
                      <p className="text-[11px] leading-relaxed text-primary-muted">
                        <span className="font-semibold text-primary/70">{t("details")}:</span> {r.details}
                      </p>
                    )}
                    <p className="mt-1 text-[10px] text-primary/40">
                      {new Date(r.created_at).toLocaleString()} · {t("reportedBy", { uid: (r.reporter_uid || "").slice(0, 8) })}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {r.status === "open" && (
                      <>
                        <MiniBtn tone="primary" onClick={() => handleReportStatus(r.id, "reviewing")} disabled={busyId === r.id}>{t("reviewing")}</MiniBtn>
                        <MiniBtn confirm={confirm === `repdismiss-${r.id}`} onClick={() => { if (tapConfirm(`repdismiss-${r.id}`)) void handleReportStatus(r.id, "dismissed"); }} disabled={busyId === r.id}>
                          {confirm === `repdismiss-${r.id}` ? t("confirmTap") : t("dismiss")}
                        </MiniBtn>
                      </>
                    )}
                    <MiniBtn tone="emerald" confirm={confirm === `represolve-${r.id}`} onClick={() => { if (tapConfirm(`represolve-${r.id}`)) void handleReportStatus(r.id, "resolved"); }} disabled={busyId === r.id}>
                      {confirm === `represolve-${r.id}` ? t("confirmTap") : t("resolve")}
                    </MiniBtn>
                    <MiniBtn tone="rose" icon={<Ban size={11} />} confirm={confirm === `repban-${r.reported_uid}`} onClick={() => { if (tapConfirm(`repban-${r.reported_uid}`)) void handleBan(r.reported_uid, true); }} disabled={busyId === r.id}>
                      {confirm === `repban-${r.reported_uid}` ? t("confirmTap") : t("banUser")}
                    </MiniBtn>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : tab === "users" ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={t("searchUsers")}
                className="w-full rounded-lg border border-primary/10 bg-white py-2 pl-9 pr-3 text-[11px] text-primary outline-none transition-colors focus:border-primary/30"
              />
            </div>
            <button
              onClick={exportCsv}
              className="flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-[11px] font-semibold text-white transition-all hover:opacity-90"
            >
              <FileDown size={13} /> <span className="hidden sm:inline">{t("exportCsv")}</span>
            </button>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {userFilters.map((f) => (
              <button
                key={f.id}
                onClick={() => setUserFilter(f.id)}
                className={`flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-all ${
                  userFilter === f.id
                    ? "border-primary bg-primary text-white"
                    : "border-primary/10 bg-white text-primary hover:border-primary/30"
                }`}
              >
                {f.label}
                <span className={`rounded-full px-1 text-[9px] font-bold ${userFilter === f.id ? "bg-white/20" : "bg-primary/10"}`}>{f.count}</span>
              </button>
            ))}
          </div>

          {filteredAdminProfiles.length === 0 ? (
            <EmptyState icon={<Users size={18} />} label={t("noUsers")} />
          ) : (
            <>
              {/* Desktop — dense table */}
              <div className="hidden overflow-hidden rounded-xl border border-primary/10 bg-white md:block">
                <table className="w-full text-left">
                  <thead>
                    <tr className="border-b border-primary/10 text-[10px] uppercase tracking-wider text-primary-muted">
                      <th className="px-3 py-2 font-semibold">{t("thUser")}</th>
                      <th className="px-3 py-2 font-semibold">{t("thPlan")}</th>
                      <th className="px-3 py-2 font-semibold">Location</th>
                      <th className="px-3 py-2 font-semibold">{t("thStatus")}</th>
                      <th className="px-3 py-2 font-semibold">{t("thDate")}</th>
                      <th className="px-3 py-2 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAdminProfiles.map((p) => (
                      <tr key={p.uid} className="border-b border-primary/5 last:border-0 hover:bg-primary/[0.02]">
                        <td className="px-3 py-2">
                          <button onClick={() => void openDetail(p.uid)} className="flex min-w-0 items-center gap-2 text-left">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/5 text-[11px] font-bold text-primary/50">{p.fullName?.[0] || "?"}</span>
                            <span className="min-w-0">
                              <span className="block max-w-[180px] truncate text-[11px] font-semibold text-primary">{p.fullName}</span>
                              <span className="block max-w-[180px] truncate text-[10px] text-primary-muted">{p.email || p.uid}</span>
                            </span>
                          </button>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.planTier !== "free" ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>{p.planTier.toUpperCase()}</span>
                        </td>
                        <td className="px-3 py-2 text-[10px] text-primary-muted">
                          {[p.city, COUNTRY_SET.has(p.location || "") ? p.location : `⚠ ${p.location || "—"}`].filter(Boolean).join(", ")}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.verified === "verified" ? "bg-blue-50 text-blue-600" : "bg-gray-100 text-gray-500"}`}>{p.verified.toUpperCase()}</span>
                            <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.moderationStatus !== "clear" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>{p.moderationStatus.toUpperCase()}</span>
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[10px] text-primary-muted">{new Date(p.createdAt).toLocaleDateString()}</td>
                        <td className="px-3 py-2 text-right">
                          <button
                            onClick={() => { if (tapConfirm(`userban-${p.uid}`)) void handleBan(p.uid, p.moderationStatus !== "banned"); }}
                            disabled={busyId === p.uid}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${
                              confirm === `userban-${p.uid}`
                                ? "bg-amber-100 text-amber-700"
                                : p.moderationStatus === "banned"
                                  ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                                  : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                            }`}
                          >
                            <Ban size={11} />
                            {confirm === `userban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile — compact cards */}
              <div className="space-y-2 md:hidden">
                {filteredAdminProfiles.map((p) => (
                  <div key={p.uid} onClick={() => void openDetail(p.uid)} role="button" tabIndex={0}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openDetail(p.uid); } }}
                    className="rounded-xl border border-primary/10 bg-white p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/5 text-[11px] font-bold text-primary/50">{p.fullName?.[0] || "?"}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-semibold text-primary">{p.fullName}</p>
                        <p className="truncate text-[10px] text-primary-muted">{p.email || p.uid}</p>
                      </div>
                      <button
                        onClick={(e) => { e.stopPropagation(); if (tapConfirm(`userban-${p.uid}`)) void handleBan(p.uid, p.moderationStatus !== "banned"); }}
                        disabled={busyId === p.uid}
                        className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold transition-all disabled:opacity-50 ${
                          confirm === `userban-${p.uid}` ? "bg-amber-100 text-amber-700" : p.moderationStatus === "banned" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"
                        }`}
                      >
                        {confirm === `userban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
                      </button>
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.planTier !== "free" ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>{p.planTier.toUpperCase()}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.verified === "verified" ? "bg-blue-50 text-blue-600" : "bg-gray-100 text-gray-500"}`}>{p.verified.toUpperCase()}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.moderationStatus !== "clear" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>{p.moderationStatus.toUpperCase()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ) : tab === "payments" ? (
        <PaymentsTab payments={payments} t={t} />
      ) : tab === "appeals" ? (
        <AppealsTab appeals={appeals} busyId={busyId} onStatus={handleAppealStatus} t={t} />
      ) : tab === "feedback" ? (
        <FeedbackTab feedback={feedback} busyId={busyId} onStatus={handleFeedbackStatus} t={t} />
      ) : (
        <EmailTab profiles={profiles} user={user} t={t} />
      )}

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
      />
        </main>
      </div>
    </div>
  );
}

function DashboardTab({ stats, t, onNavigate }: { stats: AdminStats | null; t: (k: string) => string; onNavigate?: (tab: Tab) => void }) {
  const cards = [
    { label: t("statUsers"), value: stats?.users ?? 0, icon: Users, tone: "text-primary bg-primary/10" },
    { label: t("statNewToday"), value: stats?.newToday ?? 0, icon: Users, tone: "text-sky-600 bg-sky-50" },
    { label: t("statMatches"), value: stats?.matches ?? 0, icon: ShieldCheck, tone: "text-rose-500 bg-rose-50" },
    { label: t("statMessages"), value: stats?.messages ?? 0, icon: MessageSquare, tone: "text-violet-600 bg-violet-50" },
    { label: t("statOpenReports"), value: stats?.openReports ?? 0, icon: Flag, tone: "text-amber-600 bg-amber-50" },
    { label: t("statOpenFeedback"), value: stats?.openFeedback ?? 0, icon: MessageSquare, tone: "text-emerald-600 bg-emerald-50" },
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-primary/10 bg-white p-3">
            <span className={`mb-2 inline-flex h-7 w-7 items-center justify-center rounded-lg ${c.tone}`}>
              <c.icon size={14} />
            </span>
            <p className="text-xl font-bold leading-none text-primary">{c.value}</p>
            <p className="mt-1 text-[10px] font-medium leading-tight text-primary-muted">{c.label}</p>
          </div>
        ))}
      </div>

      {onNavigate && (
        <div className="rounded-xl border border-primary/10 bg-white p-3">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary-muted">Moderation queues</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([
              { tab: "verifications", label: t("verifications") },
              { tab: "reports", label: t("reports") },
              { tab: "appeals", label: t("appeals") },
              { tab: "feedback", label: t("feedback") },
            ] as { tab: Tab; label: string }[]).map((s) => (
              <button
                key={s.tab}
                onClick={() => onNavigate(s.tab)}
                className="flex items-center justify-between gap-2 rounded-lg border border-primary/10 px-3 py-2 text-[11px] font-semibold text-primary transition-all hover:border-primary/30 hover:bg-primary/5"
              >
                <span className="truncate">{s.label}</span>
                <span className="text-primary/30">›</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-primary/15 py-10 text-center">
      <span className="text-primary/25">{icon}</span>
      <p className="text-[11px] text-primary-muted">{label}</p>
    </div>
  );
}

function StatusChip({ status }: { status: string }) {
  const tone =
    status === "open" || status === "reviewing" ? "bg-amber-50 text-amber-600"
    : status === "resolved" || status === "replied" ? "bg-emerald-50 text-emerald-600"
    : "bg-gray-100 text-gray-500";
  return <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${tone}`}>{status}</span>;
}

function MiniBtn({ children, onClick, disabled, confirm, tone = "gray", icon }: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  confirm?: boolean;
  tone?: "gray" | "emerald" | "rose" | "primary";
  icon?: ReactNode;
}) {
  const tones = {
    gray: confirm ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200",
    emerald: confirm ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-600 hover:bg-emerald-100",
    rose: confirm ? "bg-amber-100 text-amber-700" : "bg-rose-50 text-rose-600 hover:bg-rose-100",
    primary: "bg-primary/5 text-primary hover:bg-primary/10",
  } as const;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-all disabled:opacity-50 ${tones[tone]}`}
    >
      {icon}
      {children}
    </button>
  );
}

function FeedbackTab({ feedback, busyId, onStatus, t }: {
  feedback: FeedbackRow[]; busyId: string | null;
  onStatus: (id: string, status: FeedbackRow["status"], reply?: string) => void;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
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
        <EmptyState icon={<MessageSquare size={18} />} label={t("noFeedback")} />
      ) : (
        feedback.map((f) => (
          <div key={f.id} className="rounded-xl border border-primary/10 bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-primary">{f.subject || t("feedback")}</span>
                  <StatusChip status={f.status} />
                </div>
                <p className="mt-1 whitespace-pre-wrap text-[11px] leading-relaxed text-primary">{f.message}</p>
                {f.image_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={f.image_url} alt="Feedback" className="mt-1.5 h-32 w-32 rounded-lg border border-primary/10 object-cover" />
                )}
                {f.admin_reply && (
                  <p className="mt-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-700"><span className="font-semibold">{t("yourReply")}:</span> {f.admin_reply}</p>
                )}
                <p className="mt-1 text-[10px] text-primary/40">{new Date(f.created_at).toLocaleString()} · {f.email || (f.uid || "").slice(0, 8)}</p>
              </div>
              {f.status === "open" && (
                <div className="flex flex-wrap gap-1.5">
                  <MiniBtn tone="primary" onClick={() => { setReplyFor(f.id); setReplyText(f.admin_reply || ""); }}>{t("reply")}</MiniBtn>
                  <MiniBtn confirm={confirm === `fbdismiss-${f.id}`} onClick={() => { if (tapConfirm(`fbdismiss-${f.id}`)) onStatus(f.id, "dismissed"); }} disabled={busyId === f.id}>
                    {confirm === `fbdismiss-${f.id}` ? t("confirmTap") : t("dismiss")}
                  </MiniBtn>
                </div>
              )}
            </div>
            {replyFor === f.id && (
              <div className="mt-2 space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={t("replyPlaceholder")}
                  className="w-full rounded-lg border border-primary/20 bg-white px-2.5 py-2 text-[11px] text-primary outline-none focus:border-primary"
                  rows={3}
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => onStatus(f.id, "replied", replyText)}
                    disabled={busyId === f.id || !replyText.trim()}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-white transition-all hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {t("saveReply")}
                  </button>
                  <button onClick={() => setReplyFor(null)} className="px-3 py-1.5 text-[11px] font-medium text-primary-muted transition-all hover:text-primary">
                    {t("cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function PaymentsTab({ payments, t }: {
  payments: { totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[] } | null;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const cards = [
    { label: t("revenueTotal"), value: payments ? `₹${(payments.totalRevenue / 100).toLocaleString("en-IN")}` : "—", tone: "text-emerald-600 bg-emerald-50" },
    { label: t("revenueMonth"), value: payments ? `₹${(payments.monthRevenue / 100).toLocaleString("en-IN")}` : "—", tone: "text-primary bg-primary/10" },
    { label: t("paymentsTotal"), value: payments?.totalPayments ?? 0, tone: "text-sky-600 bg-sky-50" },
    { label: t("paymentsMonth"), value: payments?.monthPayments ?? 0, tone: "text-violet-600 bg-violet-50" },
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-primary/10 bg-white p-3">
            <span className={`mb-2 inline-flex h-7 w-7 items-center justify-center rounded-lg ${c.tone}`}>
              <IndianRupee size={14} />
            </span>
            <p className="text-lg font-bold leading-none text-primary">{c.value}</p>
            <p className="mt-1 text-[10px] font-medium text-primary-muted">{c.label}</p>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-primary/10 bg-white">
        <div className="flex items-center gap-2 border-b border-primary/10 px-3 py-2">
          <IndianRupee size={13} className="text-primary/50" />
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">{t("recentPayments")}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-primary/5 text-[10px] uppercase tracking-wider text-primary-muted">
                <th className="px-3 py-2 font-semibold">{t("thUser")}</th>
                <th className="px-3 py-2 font-semibold">{t("thPlan")}</th>
                <th className="px-3 py-2 font-semibold">{t("thAmount")}</th>
                <th className="px-3 py-2 font-semibold">{t("thStatus")}</th>
                <th className="px-3 py-2 font-semibold">{t("thDate")}</th>
              </tr>
            </thead>
            <tbody>
              {(payments?.recent ?? []).map((p) => (
                <tr key={p.id} className="border-b border-primary/5 last:border-0">
                  <td className="px-3 py-2 font-medium text-primary">{(p.uid || "").slice(0, 8)}…</td>
                  <td className="px-3 py-2 text-primary">{p.plan_id}</td>
                  <td className="px-3 py-2 font-semibold text-primary">₹{(p.amount / 100).toLocaleString("en-IN")}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${p.status === "captured" ? "bg-emerald-50 text-emerald-600" : p.status === "authorized" ? "bg-amber-50 text-amber-600" : "bg-rose-50 text-rose-600"}`}>
                      {p.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-primary-muted">{new Date(p.paid_at || p.created_at).toLocaleDateString()}</td>
                </tr>
              ))}
              {(payments?.recent ?? []).length === 0 && (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-[11px] text-primary-muted">{t("noPayments")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AppealsTab({ appeals, busyId, onStatus, t }: {
  appeals: AppealRow[]; busyId: string | null;
  onStatus: (id: string, status: AppealRow["status"], input?: { adminReply?: string; action?: string }) => void;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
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
        <EmptyState icon={<ShieldCheck size={18} />} label={t("noAppeals")} />
      ) : (
        appeals.map((a) => (
          <div key={a.id} className="rounded-xl border border-primary/10 bg-white p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-bold text-primary">{t("appealUser", { uid: (a.uid || "").slice(0, 8) })}</span>
                  <StatusChip status={a.status} />
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-primary-muted"><span className="font-semibold text-primary/70">{t("reason")}:</span> {a.reason}</p>
                {a.details && <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-primary-muted"><span className="font-semibold text-primary/70">{t("details")}:</span> {a.details}</p>}
                {a.admin_reply && <p className="mt-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-700"><span className="font-semibold">{t("yourReply")}:</span> {a.admin_reply}</p>}
                {a.action && <p className="mt-1 text-[11px] text-primary"><span className="font-semibold text-primary/70">{t("action")}:</span> {a.action}</p>}
                <p className="mt-1 text-[10px] text-primary/40">{new Date(a.created_at).toLocaleString()}</p>
              </div>
              {a.status === "open" && (
                <div className="flex flex-wrap gap-1.5">
                  <MiniBtn tone="primary" onClick={() => { setReplyFor(a.id); setReplyText(a.admin_reply || ""); }}>{t("reply")}</MiniBtn>
                  <MiniBtn tone="emerald" confirm={confirm === `appealres-${a.id}`} onClick={() => { if (tapConfirm(`appealres-${a.id}`)) onStatus(a.id, "resolved", { action: "unban" }); }} disabled={busyId === a.id}>
                    {confirm === `appealres-${a.id}` ? t("confirmTap") : t("resolveUnban")}
                  </MiniBtn>
                  <MiniBtn confirm={confirm === `appealdismiss-${a.id}`} onClick={() => { if (tapConfirm(`appealdismiss-${a.id}`)) onStatus(a.id, "dismissed"); }} disabled={busyId === a.id}>
                    {confirm === `appealdismiss-${a.id}` ? t("confirmTap") : t("dismiss")}
                  </MiniBtn>
                </div>
              )}
            </div>
            {replyFor === a.id && (
              <div className="mt-2 space-y-2">
                <textarea
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={t("replyPlaceholder")}
                  className="w-full rounded-lg border border-primary/20 bg-white px-2.5 py-2 text-[11px] text-primary outline-none focus:border-primary"
                  rows={3}
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => onStatus(a.id, "resolved", { adminReply: replyText, action: "unban" })}
                    disabled={busyId === a.id || !replyText.trim()}
                    className="rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-semibold text-white transition-all hover:bg-emerald-600 disabled:opacity-50"
                  >
                    {t("saveReply")}
                  </button>
                  <button onClick={() => setReplyFor(null)} className="px-3 py-1.5 text-[11px] font-medium text-primary-muted transition-all hover:text-primary">
                    {t("cancel")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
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

  // Filters & Search
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "has_email" | "verified" | "unverified" | "premium" | "free" | "banned" | "active">("all");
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
      const res = await fetch("/api/admin/email", {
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
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-12">
      {/* Left: recipients */}
      <div className="space-y-3 xl:col-span-7">
        <div className="space-y-3 rounded-xl border border-primary/10 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/5 pb-2.5">
            <div className="min-w-0">
              <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                <Users size={13} /> {t("selectRecipients")}
              </h3>
              <p className="mt-0.5 text-[10px] text-primary-muted">
                {t("emailHint", { withEmail: withEmailCount, withoutEmail: profiles.length - withEmailCount })}
              </p>
            </div>
            <div className="rounded-lg bg-primary/5 px-2 py-1 text-[10px] font-semibold text-primary/80">
              Selected: <strong className="text-primary">{selected.size}</strong> ({selectedWithEmail} valid)
            </div>
          </div>

          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, city, country, UID..."
              className="w-full rounded-lg border border-gray-200 bg-gray-50 py-1.5 pl-8 pr-7 text-[11px] outline-none transition-all focus:border-primary focus:bg-white"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                <X size={12} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="flex shrink-0 items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-gray-400">
              <Filter size={10} /> Filter
            </span>
            {[
              { id: "all", label: "All Users", count: profiles.length },
              { id: "has_email", label: "Has Email", count: withEmailCount },
              { id: "verified", label: "Verified", count: profiles.filter((p) => p.verified === "verified").length },
              { id: "unverified", label: "Unverified", count: profiles.filter((p) => p.verified !== "verified").length },
              { id: "premium", label: "Premium", count: profiles.filter((p) => p.planTier !== "free").length },
              { id: "free", label: "Free", count: profiles.filter((p) => p.planTier === "free").length },
              { id: "banned", label: "Banned", count: profiles.filter((p) => p.moderationStatus === "banned").length },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setStatusFilter(f.id as typeof statusFilter)}
                className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold transition-all ${
                  statusFilter === f.id ? "bg-primary text-white shadow-sm" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {f.label} ({f.count})
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={genderFilter}
              onChange={(e) => setGenderFilter(e.target.value as typeof genderFilter)}
              className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[10px] text-gray-700 outline-none"
            >
              <option value="all">All Genders</option>
              <option value="woman">Women</option>
              <option value="man">Men</option>
              <option value="other">Other</option>
            </select>
            {countries.length > 0 && (
              <select
                value={countryFilter}
                onChange={(e) => setCountryFilter(e.target.value)}
                className="max-w-[150px] truncate rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-[10px] text-gray-700 outline-none"
              >
                <option value="all">All Countries</option>
                {countries.map((c) => (<option key={c} value={c}>{c}</option>))}
              </select>
            )}
            <span className="ml-auto text-[10px] text-gray-400">Showing {filteredProfiles.length} of {profiles.length}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 border-t border-primary/5 pt-2.5">
            <button
              onClick={allFilteredSelected ? deselectFiltered : selectFiltered}
              className="flex items-center gap-1 rounded-lg border border-primary/20 px-2.5 py-1 text-[10px] font-semibold text-primary transition-all hover:bg-primary/5"
            >
              <CheckCircle2 size={11} />
              {allFilteredSelected ? `Deselect Filtered (${filteredProfiles.length})` : `Select Filtered (${filteredProfiles.length})`}
            </button>
            <button
              onClick={selectAllWithEmail}
              className="rounded-lg border border-emerald-200 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 transition-all hover:bg-emerald-50"
            >
              Select All With Email ({withEmailCount})
            </button>
            {selected.size > 0 && (
              <button onClick={clearAll} className="ml-auto rounded-lg px-2 py-1 text-[10px] font-semibold text-rose-600 transition-all hover:bg-rose-50">
                Clear Selection
              </button>
            )}
          </div>

          <div className="max-h-[22rem] space-y-1.5 overflow-y-auto pr-0.5">
            {filteredProfiles.length === 0 && (
              <div className="py-8 text-center text-[11px] text-gray-400">No users found matching your filters.</div>
            )}
            {filteredProfiles.map((p) => {
              const isChecked = selected.has(p.uid);
              const hasEmail = Boolean(p.email);
              const avatar = (p.photos && p.photos.length > 0) ? p.photos[0] : null;
              return (
                <label
                  key={p.uid}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2 transition-all ${
                    isChecked ? "border-primary/40 bg-primary/5" : "border-gray-100 bg-white hover:border-gray-300"
                  }`}
                >
                  <input type="checkbox" checked={isChecked} onChange={() => toggle(p.uid)} className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary" />
                  {avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatar} alt="" className="h-7 w-7 shrink-0 rounded-full border border-gray-200 object-cover" />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[10px] font-bold text-gray-600">{p.fullName?.[0]?.toUpperCase() || "?"}</span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[11px] font-semibold text-gray-900">{p.fullName || p.uid}</span>
                      {p.age && <span className="text-[9px] text-gray-400">({p.age})</span>}
                      {p.verified === "verified" && <span className="rounded bg-blue-50 px-1 text-[8px] font-bold text-blue-600">✓</span>}
                      {p.planTier !== "free" && <span className="rounded bg-amber-50 px-1 text-[8px] font-bold text-amber-600">★ {p.planTier}</span>}
                      {p.moderationStatus === "banned" && <span className="rounded bg-rose-50 px-1 text-[8px] font-bold text-rose-600">Banned</span>}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2">
                      <span className={`truncate text-[10px] ${hasEmail ? "font-medium text-gray-600" : "italic text-gray-400"}`}>{p.email || "No email on record"}</span>
                      {(p.city || p.location) && (
                        <span className="shrink-0 truncate text-[9px] text-gray-400">
                          • {[p.city, COUNTRY_SET.has(p.location || "") ? p.location : null].filter(Boolean).join(", ")}
                        </span>
                      )}
                      {!COUNTRY_SET.has(p.location || "") && (
                        <span
                          title={`Location mismatch: "${p.location || "empty"}" is not a country — discovery filters skip this row`}
                          className="shrink-0 rounded bg-amber-50 px-1 text-[8px] font-bold text-amber-600"
                        >
                          ⚠ loc
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          {selectedWithoutEmail > 0 && (
            <p className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 p-2 text-[10px] font-medium text-amber-700">
              <AlertCircle size={12} className="shrink-0 text-amber-600" />
              {selectedWithoutEmail} selected users do not have an email and will be skipped.
            </p>
          )}
        </div>
      </div>

      {/* Right: compose */}
      <div className="space-y-3 xl:col-span-5">
        <div className="space-y-3 rounded-xl border border-primary/10 bg-white p-3">
          <div className="border-b border-primary/5 pb-2.5">
            <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
              <Mail size={13} /> Compose Broadcast
            </h3>
            <p className="mt-0.5 text-[10px] text-primary-muted">Delivered individually in private batches (Resend API).</p>
          </div>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-gray-500">Subject <span className="text-rose-500">*</span></label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Important update regarding your Meetzo profile"
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] text-primary outline-none transition-all focus:border-primary focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-gray-500">Message <span className="text-rose-500">*</span></label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your email body message here..."
              rows={7}
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] text-primary outline-none transition-all focus:border-primary focus:bg-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-[9px] font-bold uppercase tracking-wider text-gray-500">Custom Additional Emails <span className="font-normal text-gray-400">(optional)</span></label>
            <input
              value={customEmails}
              onChange={(e) => setCustomEmails(e.target.value)}
              placeholder="comma or space separated emails"
              className="w-full rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1.5 text-[11px] text-primary outline-none transition-all focus:border-primary focus:bg-white"
            />
          </div>

          <div className="space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-[10px]">
            <div className="flex justify-between text-gray-600">
              <span>Recipients from selection:</span>
              <strong className="text-gray-900">{selectedWithEmail}</strong>
            </div>
            {parsedCustom.length > 0 && (
              <div className="flex justify-between text-gray-600">
                <span>Custom emails:</span>
                <strong className="text-gray-900">{parsedCustom.length}</strong>
              </div>
            )}
            <div className="flex justify-between border-t border-gray-200 pt-1 font-bold text-primary">
              <span>Total Private Deliveries:</span>
              <span>{selectedWithEmail + parsedCustom.length}</span>
            </div>
          </div>

          <button
            onClick={send}
            disabled={sending || (selectedWithEmail === 0 && parsedCustom.length === 0) || !subject.trim() || !message.trim()}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-[11px] font-semibold text-white shadow-sm transition-all hover:opacity-90 disabled:opacity-50"
          >
            {sending ? <Loading /> : <Send size={13} />}
            <span>{sending ? "Sending Private Batches..." : `Send Email to ${selectedWithEmail + parsedCustom.length} Recipients`}</span>
          </button>

          {result && (
            <div className={`flex items-start gap-2 rounded-lg border p-2.5 text-[10px] font-medium ${
              result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-rose-200 bg-rose-50 text-rose-700"
            }`}>
              {result.ok ? <CheckCircle size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
              <span>{result.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UserDetailModal({
  detailUid, detail, loading, t, onClose, onBan, onVerify, busyId, confirm, tapConfirm,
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
}) {
  const [copiedUid, setCopiedUid] = useState(false);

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
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-2xl border border-primary/10 bg-white shadow-2xl sm:rounded-2xl">
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-primary/10 bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/5 text-[13px] font-bold text-primary/40">{p?.fullName?.[0] || "?"}</div>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-bold text-primary">{p?.fullName || detailUid}</p>
              <p className="truncate text-[10px] text-primary-muted">{p?.email || (detailUid || "").slice(0, 12)}</p>
            </div>
          </div>
          <button onClick={onClose} className="shrink-0 rounded-full p-1.5 text-primary-muted transition-all hover:bg-primary/5 hover:text-primary" aria-label={t("cancel")}>
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-14"><Loading /></div>
        ) : !p ? (
          <p className="px-4 py-10 text-center text-[11px] text-rose-600">{t("loadError", { message: "profile not found" })}</p>
        ) : (
          <div className="space-y-4 p-4">
            {/* Quick actions */}
            <div className="flex flex-wrap gap-1.5">
              <MiniBtn tone="rose" icon={<Ban size={11} />} confirm={confirm === `detailban-${p.uid}`} onClick={() => { if (tapConfirm(`detailban-${p.uid}`)) onBan(p.uid, p.moderationStatus !== "banned"); }} disabled={busyId === p.uid}>
                {confirm === `detailban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
              </MiniBtn>
              <MiniBtn tone="emerald" icon={<Check size={11} />} confirm={confirm === `detailv-${p.uid}`} onClick={() => { if (tapConfirm(`detailv-${p.uid}`)) onVerify(p.uid, "verified"); }} disabled={busyId === p.uid}>
                {confirm === `detailv-${p.uid}` ? t("confirmTap") : t("approve")}
              </MiniBtn>
              <MiniBtn tone="rose" icon={<X size={11} />} confirm={confirm === `detailvr-${p.uid}`} onClick={() => { if (tapConfirm(`detailvr-${p.uid}`)) onVerify(p.uid, "rejected"); }} disabled={busyId === p.uid}>
                {confirm === `detailvr-${p.uid}` ? t("confirmTap") : t("reject")}
              </MiniBtn>
              <MiniBtn tone="primary" icon={copiedUid ? <Check size={11} /> : <Copy size={11} />} onClick={() => void copyUid(p.uid)}>
                {copiedUid ? t("uidCopied") : t("copyUid")}
              </MiniBtn>
            </div>

            {/* Photos */}
            {(p.photos || []).length > 0 && (
              <div className="flex gap-1.5 overflow-x-auto pb-0.5">
                {(p.photos || []).map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt={`Photo ${i + 1}`} className="h-14 w-14 shrink-0 rounded-lg border border-primary/10 bg-primary/5 object-cover" />
                ))}
                {p.verifiedPhotoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.verifiedPhotoUrl} alt="Verification selfie" className="h-14 w-14 shrink-0 rounded-lg border-2 border-blue-200 bg-primary/5 object-cover" />
                )}
              </div>
            )}

            {/* Profile details */}
            <div>
              <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.2em] text-primary-muted">{t("profileDetails")}</p>
              <div className="grid grid-cols-1 gap-x-5 rounded-xl border border-primary/10 bg-white px-3 py-1 sm:grid-cols-2">
                <Field label={t("fieldUid")} value={p.uid} />
                <Field label={t("fieldEmail")} value={p.email} />
                <Field label={t("fieldAge")} value={p.age != null ? String(p.age) : null} />
                <Field label={t("fieldGender")} value={p.gender ? (genderLabels as Record<string, string>)[p.gender] : null} />
                <Field label={t("fieldLookingFor")} value={(lookingForLabels as Record<string, string>)[p.lookingFor]} />
                <Field label={t("fieldAgeRange")} value={p.ageMin != null || p.ageMax != null ? `${p.ageMin ?? 18} — ${p.ageMax ?? 60}` : null} />
                <Field label={t("fieldLocation")} value={[p.city, p.location].filter(Boolean).join(", ")} />
                <Field label={t("fieldOccupation")} value={p.occupation} />
                <Field label={t("fieldEducation")} value={p.education} />
                <Field label={t("fieldHeight")} value={p.height != null ? `${p.height} cm` : null} />
                <Field label={t("fieldBio")} value={p.bio} />
                <Field label={t("fieldInterests")} value={(p.interests || []).slice(0, 8).join(", ")} />
                <Field label={t("fieldLanguages")} value={(p.languages || []).map((l) => (languageLabels as Record<string, string>)[l] || l).join(", ")} />
                <Field label={t("fieldZodiac")} value={(zodiacLabels as Record<string, string>)[p.zodiac] || p.zodiac} />
                <Field label={t("lifestyle")} value={[
                  (smokingLabels as Record<string, string>)[p.smoking] ? `Smoke: ${(smokingLabels as Record<string, string>)[p.smoking]}` : "",
                  (drinkingLabels as Record<string, string>)[p.drinking] ? `Drink: ${(drinkingLabels as Record<string, string>)[p.drinking]}` : "",
                  (exerciseLabels as Record<string, string>)[p.exercise] ? `Exercise: ${(exerciseLabels as Record<string, string>)[p.exercise]}` : "",
                  (dietLabels as Record<string, string>)[p.diet] ? `Diet: ${(dietLabels as Record<string, string>)[p.diet]}` : "",
                  (kidsLabels as Record<string, string>)[p.kids] ? `Kids: ${(kidsLabels as Record<string, string>)[p.kids]}` : "",
                  (politicsLabels as Record<string, string>)[p.politics] ? `Politics: ${(politicsLabels as Record<string, string>)[p.politics]}` : "",
                  (religionLabels as Record<string, string>)[p.religion] ? `Religion: ${(religionLabels as Record<string, string>)[p.religion]}` : "",
                  (ethnicityLabels as Record<string, string>)[p.ethnicity] ? `Ethnicity: ${(ethnicityLabels as Record<string, string>)[p.ethnicity]}` : "",
                  (chronotypeLabels as Record<string, string>)[p.chronotype] ? `Chrono: ${(chronotypeLabels as Record<string, string>)[p.chronotype]}` : "",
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
            </div>

            {/* Stats */}
            {detail && (
              <div>
                <p className="mb-1.5 text-[9px] font-bold uppercase tracking-[0.2em] text-primary-muted">{t("activityHistory")}</p>
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                  {[
                    { label: t("statSwipes"), value: detail.stats.swipesGiven },
                    { label: t("statLikesRecv"), value: detail.stats.likesReceived },
                    { label: t("statViewsRecv"), value: detail.stats.viewsReceived },
                    { label: t("statMatches"), value: detail.stats.matches },
                    { label: t("statCompliments"), value: detail.stats.compliments },
                    { label: t("statReportsAgainst"), value: detail.stats.reportsAgainst },
                    { label: t("statFeedback"), value: detail.stats.feedbackCount },
                    { label: t("statPayments"), value: detail.stats.paymentsCount },
                    { label: t("statAppeals"), value: detail.stats.appealsCount },
                    { label: t("statMessages"), value: detail.stats.messagesSent },
                    { label: t("statLogins"), value: detail.stats.logins },
                  ].map((s) => (
                    <div key={s.label} className="rounded-lg border border-primary/10 bg-primary/[0.03] p-2 text-center">
                      <p className="text-sm font-bold leading-none text-primary">{s.value}</p>
                      <p className="mt-0.5 text-[8px] uppercase leading-tight tracking-wider text-primary-muted">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent history */}
            {detail && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Hist title={t("histSwipes")} empty={t("noHistory")}>
                  {detail.recent.swipes.map((s, i) => (
                    <Line key={i}>{s.action} → {(s.target_uid || "").slice(0, 8)} · {fmt(s.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histLikes")} empty={t("noHistory")}>
                  {detail.recent.likes.map((l, i) => (
                    <Line key={i}>{l.is_super_like ? "Super like" : "Like"} from {(l.from_uid || "").slice(0, 8)} · {fmt(l.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histViews")} empty={t("noHistory")}>
                  {detail.recent.views.map((v, i) => (
                    <Line key={i}>{(v.viewer_uid || "").slice(0, 8)} · {fmt(v.viewed_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histMatches")} empty={t("noHistory")}>
                  {detail.recent.matches.map((m, i) => {
                    let users = "?";
                    try {
                      const arr = JSON.parse(m.users || "[]");
                      users = Array.isArray(arr) ? arr.map((u: string) => (u || "").slice(0, 8)).join(" ↔ ") : m.users;
                    } catch { users = m.users; }
                    return <Line key={i}>{users} · {fmt(m.created_at)}</Line>;
                  })}
                </Hist>
                <Hist title={t("histCompliments")} empty={t("noHistory")}>
                  {detail.recent.compliments.map((c, i) => (
                    <Line key={i}>
                      <span className="font-semibold">{c.from_uid === p.uid ? t("sent") : t("received")}</span>{(c.from_uid === p.uid ? ` → ${(c.to_uid || "").slice(0, 8)}` : ` ← ${(c.from_uid || "").slice(0, 8)}`)} · “{c.text}” · {fmt(c.created_at)}
                    </Line>
                  ))}
                </Hist>
                <Hist title={t("histReports")} empty={t("noHistory")}>
                  {detail.recent.reports.map((r, i) => (
                    <Line key={i}>{r.reason} ({r.status}) · {(r.reporter_uid || "").slice(0, 8)} · {fmt(r.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histFeedback")} empty={t("noHistory")}>
                  {detail.recent.feedback.map((f, i) => (
                    <Line key={i}>{f.subject || "—"} ({f.status}) · {fmt(f.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histPayments")} empty={t("noHistory")}>
                  {detail.recent.payments.map((pa, i) => (
                    <Line key={i}>{pa.plan_id || pa.plan_name || "—"} · ₹{(pa.amount / 100).toLocaleString("en-IN")} ({pa.status}) · {fmt(pa.paid_at || pa.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histAppeals")} empty={t("noHistory")}>
                  {detail.recent.appeals.map((a, i) => (
                    <Line key={i}>{a.reason} ({a.status}) · {fmt(a.created_at)}</Line>
                  ))}
                </Hist>
                <Hist title={t("histMessages")} empty={t("noHistory")}>
                  {detail.recent.messages.map((m, i) => (
                    <Line key={i}>{fmt(m.timestamp)}</Line>
                  ))}
                </Hist>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-primary/5 py-1.5 last:border-0">
      <span className="shrink-0 text-[9px] uppercase tracking-wider text-primary-muted">{label}</span>
      <span className="break-all text-right text-[11px] font-medium text-primary">{value || "—"}</span>
    </div>
  );
}

function Hist({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-[9px] font-bold uppercase tracking-[0.18em] text-primary-muted">{title}</p>
      {children ? (
        <div className="space-y-1">{children}</div>
      ) : (
        <p className="py-0.5 text-[10px] text-primary/40">{empty}</p>
      )}
    </div>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-primary/10 bg-primary/[0.03] px-2.5 py-1.5 text-[10px] leading-relaxed text-primary">{children}</div>;
}
