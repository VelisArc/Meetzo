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
import { getApiUrl } from "@/lib/api";
import {
  genderLabels, lookingForLabels, smokingLabels, drinkingLabels,
  exerciseLabels, dietLabels, kidsLabels, politicsLabels, religionLabels,
  ethnicityLabels, chronotypeLabels, zodiacLabels, languageLabels,
} from "@/types/profile";
import { Loading } from "@/components/Loading";
import {
  Shield, ShieldCheck, Flag, Users, Check, X, Ban, LayoutDashboard,
  MessageSquare, Mail, Copy, CheckCircle2, Search, IndianRupee, FileDown,
  Filter, Send, AlertCircle, CheckCircle,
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
  const [userFilter, setUserFilter] = useState<"all" | "dead" | "banned" | "suspended" | "verified" | "unverified" | "premium">("all");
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
    return <div className="min-h-full flex items-center justify-center"><Loading /></div>;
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
      <div className="min-h-full flex flex-col items-center justify-center gap-3 text-center px-4">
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
    if (userFilter === "banned") return p.moderationStatus === "banned";
    if (userFilter === "suspended") return p.moderationStatus === "suspended";
    if (userFilter === "verified") return p.verified === "verified";
    if (userFilter === "unverified") return p.verified !== "verified";
    if (userFilter === "premium") return p.planTier !== "free";
    return true;
  });

  const userFilters: { id: typeof userFilter; label: string; count: number }[] = [
    { id: "all", label: t("filterAll"), count: profiles.length },
    { id: "dead", label: t("filterDead"), count: profiles.filter((p) => (p.lastSeenAt ? new Date(p.lastSeenAt).getTime() : 0) < DEAD_PROFILE_CUTOFF_MS).length },
    { id: "banned", label: t("filterBanned"), count: profiles.filter((p) => p.moderationStatus === "banned").length },
    { id: "suspended", label: t("filterSuspended"), count: profiles.filter((p) => p.moderationStatus === "suspended").length },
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

  return (
    <div className="min-h-full max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center gap-3 mb-8">
        <Shield size={28} className="text-primary" />
        <div>
          <h1 className="text-2xl font-bold text-primary">{t("title")}</h1>
          <p className="text-xs text-primary-muted">{t("subtitle")}</p>
        </div>
      </div>

      <div className="flex gap-2 mb-6 flex-wrap">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            onClick={() => setTab(tb.id)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-xl transition-all ${
              tab === tb.id ? "bg-primary text-white" : "bg-white border border-primary/10 text-primary hover:border-primary/30"
            }`}
          >
            <tb.icon size={15} />
            {tb.label}
            {typeof tb.count === "number" && (
              <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${tab === tb.id ? "bg-white/20" : "bg-primary/10"}`}>{tb.count}</span>
            )}
          </button>
        ))}
      </div>

      {loadError && (
        <div className="mb-5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
          {t("loadError", { message: loadError })}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-16"><Loading /></div>
      ) : tab === "dashboard" ? (
        <DashboardTab stats={stats} t={t} />
      ) : tab === "verifications" ? (
        <div className="space-y-3">
          {pendingVerifications.length === 0 && (
            <p className="text-sm text-primary-muted text-center py-12">{t("noVerifications")}</p>
          )}
          {pendingVerifications.map((p) => (
            <div key={p.uid} className="bg-white border border-primary/10 rounded-2xl p-4 flex items-center gap-4">
              {p.verifiedPhotoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.verifiedPhotoUrl} alt="Verification selfie" className="w-14 h-14 rounded-xl object-cover bg-primary/5" />
              ) : (
                <div className="w-14 h-14 rounded-xl bg-primary/5 flex items-center justify-center text-primary/30 text-xl">{p.fullName?.[0]}</div>
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-primary truncate">{p.fullName}</p>
                <p className="text-xs text-primary-muted truncate">{p.email}</p>
                <p className="text-xs text-primary-muted">{t("requested", { date: new Date(p.updatedAt).toLocaleDateString() })}</p>
              </div>
              <div className="flex gap-2 shrink-0">
                <button
                  onClick={() => { if (tapConfirm(`verify-${p.uid}`)) void handleVerify(p.uid, "verified"); }}
                  disabled={busyId === p.uid}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-xl transition-all disabled:opacity-50 ${confirm === `verify-${p.uid}` ? "bg-amber-500 hover:bg-amber-600" : "bg-emerald-500 hover:bg-emerald-600"}`}
                >
                  <Check size={13} /> {confirm === `verify-${p.uid}` ? t("confirmTap") : t("approve")}
                </button>
                <button
                  onClick={() => { if (tapConfirm(`verifyrej-${p.uid}`)) void handleVerify(p.uid, "rejected"); }}
                  disabled={busyId === p.uid}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white rounded-xl transition-all disabled:opacity-50 ${confirm === `verifyrej-${p.uid}` ? "bg-amber-500 hover:bg-amber-600" : "bg-rose-500 hover:bg-rose-600"}`}
                >
                  <X size={13} /> {confirm === `verifyrej-${p.uid}` ? t("confirmTap") : t("reject")}
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "reports" ? (
        <div className="space-y-3">
          {reports.length === 0 && (
            <p className="text-sm text-primary-muted text-center py-12">{t("noReports")}</p>
          )}
          {reports.map((r) => (
            <div key={r.id} className="bg-white border border-primary/10 rounded-2xl p-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-primary">{t("reportedUser", { uid: (r.reported_uid || "").slice(0, 8) })}…</span>
                    <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${r.status === "open" ? "bg-rose-50 text-rose-600" : r.status === "resolved" ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-500"}`}>
                      {r.status.toUpperCase()}
                    </span>
                  </div>
                  <p className="text-xs text-primary-muted mt-1"><span className="font-medium">{t("reason")}</span> {r.reason}</p>
                  {r.details && <p className="text-xs text-primary-muted mt-0.5"><span className="font-medium">{t("details")}</span> {r.details}</p>}
                  <p className="text-[11px] text-primary/40 mt-1">{new Date(r.created_at).toLocaleString()} · {t("reportedBy", { uid: (r.reporter_uid || "").slice(0, 8) })}…</p>
                </div>
                <div className="flex gap-2 shrink-0 flex-wrap">
                  {r.status === "open" && (
                    <>
                      <button onClick={() => handleReportStatus(r.id, "reviewing")} disabled={busyId === r.id} className="px-3 py-1.5 text-xs font-medium bg-primary/5 text-primary rounded-lg hover:bg-primary/10 transition-all">{t("reviewing")}</button>
                      <button
                        onClick={() => { if (tapConfirm(`repdismiss-${r.id}`)) void handleReportStatus(r.id, "dismissed"); }}
                        disabled={busyId === r.id}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `repdismiss-${r.id}` ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                      >
                        {confirm === `repdismiss-${r.id}` ? t("confirmTap") : t("dismiss")}
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => { if (tapConfirm(`represolve-${r.id}`)) void handleReportStatus(r.id, "resolved"); }}
                    disabled={busyId === r.id}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `represolve-${r.id}` ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"}`}
                  >
                    {confirm === `represolve-${r.id}` ? t("confirmTap") : t("resolve")}
                  </button>
                  <button
                    onClick={() => { if (tapConfirm(`repban-${r.reported_uid}`)) void handleBan(r.reported_uid, true); }}
                    disabled={busyId === r.id}
                    className={`flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `repban-${r.reported_uid}` ? "bg-amber-100 text-amber-700" : "bg-rose-50 text-rose-600 hover:bg-rose-100"}`}
                  >
                    <Ban size={12} /> {confirm === `repban-${r.reported_uid}` ? t("confirmTap") : t("banUser")}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : tab === "users" ? (
        <div className="space-y-4">
          <div className="flex gap-2 items-center">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={t("searchUsers")}
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-primary/10 rounded-xl text-xs text-primary focus:outline-none focus:border-primary/30"
              />
            </div>
            <button
              onClick={exportCsv}
              className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-primary rounded-xl hover:opacity-90 transition-all shrink-0"
            >
              <FileDown size={14} /> {t("exportCsv")}
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-1">
            {userFilters.map((f) => (
              <button
                key={f.id}
                onClick={() => setUserFilter(f.id)}
                className={`shrink-0 flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border transition-all ${
                  userFilter === f.id
                    ? "bg-primary text-white border-primary"
                    : "bg-white text-primary border-primary/10 hover:border-primary/30"
                }`}
              >
                {f.label}
                <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${userFilter === f.id ? "bg-white/20" : "bg-primary/10"}`}>{f.count}</span>
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {filteredAdminProfiles.length === 0 && (
              <p className="text-sm text-primary-muted text-center py-12">{t("noUsers")}</p>
            )}
            {filteredAdminProfiles.map((p) => (
              <div
                key={p.uid}
                onClick={() => void openDetail(p.uid)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); void openDetail(p.uid); } }}
                className="bg-white border border-primary/10 rounded-2xl p-4 flex items-center gap-4 cursor-pointer hover:border-primary/30 hover:shadow-sm transition-all"
              >
                <div className="w-11 h-11 rounded-full bg-primary/5 flex items-center justify-center text-primary/40 font-semibold shrink-0">{p.fullName?.[0] || "?"}</div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-primary truncate">{p.fullName}</p>
                  <p className="text-xs text-primary-muted truncate">{p.email || p.uid}</p>
                  <div className="flex gap-1.5 mt-1 flex-wrap">
                    <span className={`px-1.5 py-0.5 text-[9px] font-bold rounded-full ${p.verified === "verified" ? "bg-blue-50 text-blue-600" : "bg-gray-100 text-gray-500"}`}>{p.verified.toUpperCase()}</span>
                    <span className={`px-1.5 py-0.5 text-[9px] font-bold rounded-full ${p.planTier !== "free" ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>{p.planTier.toUpperCase()}</span>
                    <span className={`px-1.5 py-0.5 text-[9px] font-bold rounded-full ${p.moderationStatus !== "clear" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}`}>{p.moderationStatus.toUpperCase()}</span>
                  </div>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); if (tapConfirm(`userban-${p.uid}`)) void handleBan(p.uid, p.moderationStatus !== "banned"); }}
                  disabled={busyId === p.uid}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all shrink-0 disabled:opacity-50 ${
                    confirm === `userban-${p.uid}`
                      ? "bg-amber-100 text-amber-700"
                      : p.moderationStatus === "banned"
                        ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                        : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                  }`}
                >
                  <Ban size={13} />
                  {confirm === `userban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
                </button>
              </div>
            ))}
          </div>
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
    </div>
  );
}

function DashboardTab({ stats, t }: { stats: AdminStats | null; t: (k: string) => string }) {
  const cards = [
    { label: t("statUsers"), value: stats?.users ?? 0, icon: Users },
    { label: t("statNewToday"), value: stats?.newToday ?? 0, icon: Users },
    { label: t("statMatches"), value: stats?.matches ?? 0, icon: ShieldCheck },
    { label: t("statMessages"), value: stats?.messages ?? 0, icon: MessageSquare },
    { label: t("statOpenReports"), value: stats?.openReports ?? 0, icon: Flag },
    { label: t("statOpenFeedback"), value: stats?.openFeedback ?? 0, icon: MessageSquare },
  ];
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
      {cards.map((c) => (
        <div key={c.label} className="bg-white border border-primary/10 rounded-2xl p-5">
          <c.icon size={18} className="text-primary/50 mb-2" />
          <p className="text-3xl font-bold text-primary">{c.value}</p>
          <p className="text-xs text-primary-muted mt-1">{c.label}</p>
        </div>
      ))}
    </div>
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
    <div className="space-y-3">
      {feedback.length === 0 && (
        <p className="text-sm text-primary-muted text-center py-12">{t("noFeedback")}</p>
      )}
      {feedback.map((f) => (
        <div key={f.id} className="bg-white border border-primary/10 rounded-2xl p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-primary">{f.subject || t("feedback")}</span>
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${f.status === "open" ? "bg-amber-50 text-amber-600" : f.status === "replied" ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-500"}`}>
                  {f.status.toUpperCase()}
                </span>
              </div>
              <p className="text-sm text-primary mt-1.5 whitespace-pre-wrap">{f.message}</p>
              {f.image_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={f.image_url} alt="Feedback" className="mt-2 w-40 h-40 object-cover rounded-xl border border-primary/10" />
              )}
              {f.admin_reply && (
                <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 mt-2"><span className="font-semibold">{t("yourReply")}:</span> {f.admin_reply}</p>
              )}
              <p className="text-[11px] text-primary/40 mt-1.5">{new Date(f.created_at).toLocaleString()} · {f.email || (f.uid || "").slice(0, 8)}</p>
            </div>
          </div>
          <div className="flex gap-2 mt-3 flex-wrap">
            {f.status === "open" && (
              <>
                <button
                  onClick={() => { setReplyFor(f.id); setReplyText(f.admin_reply || ""); }}
                  className="px-3 py-1.5 text-xs font-medium bg-primary/5 text-primary rounded-lg hover:bg-primary/10 transition-all"
                >
                  {t("reply")}
                </button>
                <button
                  onClick={() => { if (tapConfirm(`fbdismiss-${f.id}`)) onStatus(f.id, "dismissed"); }}
                  disabled={busyId === f.id}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `fbdismiss-${f.id}` ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                >
                  {confirm === `fbdismiss-${f.id}` ? t("confirmTap") : t("dismiss")}
                </button>
              </>
            )}
          </div>
          {replyFor === f.id && (
            <div className="mt-3 space-y-2">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t("replyPlaceholder")}
                className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2 text-sm text-primary focus:outline-none focus:border-primary"
                rows={3}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => onStatus(f.id, "replied", replyText)}
                  disabled={busyId === f.id || !replyText.trim()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-500 hover:bg-emerald-600 rounded-xl transition-all disabled:opacity-50"
                >
                  {t("saveReply")}
                </button>
                <button onClick={() => setReplyFor(null)} className="px-4 py-2 text-xs font-medium text-primary-muted hover:text-primary transition-all">
                  {t("cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function PaymentsTab({ payments, t }: {
  payments: { totalRevenue: number; totalPayments: number; monthRevenue: number; monthPayments: number; recent: PaymentRow[] } | null;
  t: (key: string, values?: Record<string, string | number | Date>) => string;
}) {
  const cards = [
    { label: t("revenueTotal"), value: payments ? `₹${(payments.totalRevenue / 100).toLocaleString("en-IN")}` : "—" },
    { label: t("revenueMonth"), value: payments ? `₹${(payments.monthRevenue / 100).toLocaleString("en-IN")}` : "—" },
    { label: t("paymentsTotal"), value: payments?.totalPayments ?? 0 },
    { label: t("paymentsMonth"), value: payments?.monthPayments ?? 0 },
  ];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className="bg-white border border-primary/10 rounded-2xl p-5">
            <IndianRupee size={18} className="text-primary/50 mb-2" />
            <p className="text-2xl font-bold text-primary">{c.value}</p>
            <p className="text-xs text-primary-muted mt-1">{c.label}</p>
          </div>
        ))}
      </div>
      <div className="bg-white border border-primary/10 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-primary/10 flex items-center gap-2">
          <IndianRupee size={14} className="text-primary/50" />
          <p className="text-sm font-semibold text-primary">{t("recentPayments")}</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-primary-muted border-b border-primary/5">
                <th className="px-4 py-2.5 font-medium">{t("thUser")}</th>
                <th className="px-4 py-2.5 font-medium">{t("thPlan")}</th>
                <th className="px-4 py-2.5 font-medium">{t("thAmount")}</th>
                <th className="px-4 py-2.5 font-medium">{t("thStatus")}</th>
                <th className="px-4 py-2.5 font-medium">{t("thDate")}</th>
              </tr>
            </thead>
            <tbody>
              {(payments?.recent ?? []).map((p) => (
                <tr key={p.id} className="border-b border-primary/5 last:border-0">
                  <td className="px-4 py-2.5 text-primary font-medium">{(p.uid || "").slice(0, 8)}…</td>
                  <td className="px-4 py-2.5 text-primary">{p.plan_id}</td>
                  <td className="px-4 py-2.5 text-primary font-semibold">₹{(p.amount / 100).toLocaleString("en-IN")}</td>
                  <td className="px-4 py-2.5">
                    <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded-full ${p.status === "captured" ? "bg-emerald-50 text-emerald-600" : p.status === "authorized" ? "bg-amber-50 text-amber-600" : "bg-rose-50 text-rose-600"}`}>
                      {p.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-primary-muted">{new Date(p.paid_at || p.created_at).toLocaleString()}</td>
                </tr>
              ))}
              {(payments?.recent ?? []).length === 0 && (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-primary-muted">{t("noPayments")}</td></tr>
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
    <div className="space-y-3">
      {appeals.length === 0 && (
        <p className="text-sm text-primary-muted text-center py-12">{t("noAppeals")}</p>
      )}
      {appeals.map((a) => (
        <div key={a.id} className="bg-white border border-primary/10 rounded-2xl p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-primary">{t("appealUser", { uid: (a.uid || "").slice(0, 8) })}…</span>
                <span className={`px-2 py-0.5 text-[10px] font-bold rounded-full ${a.status === "open" ? "bg-rose-50 text-rose-600" : a.status === "resolved" ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-500"}`}>
                  {a.status.toUpperCase()}
                </span>
              </div>
              <p className="text-xs text-primary-muted mt-1"><span className="font-medium">{t("reason")}</span> {a.reason}</p>
              {a.details && <p className="text-xs text-primary-muted mt-0.5 whitespace-pre-wrap"><span className="font-medium">{t("details")}</span> {a.details}</p>}
              {a.admin_reply && <p className="text-xs text-emerald-700 bg-emerald-50 rounded-lg px-3 py-2 mt-2"><span className="font-semibold">{t("yourReply")}:</span> {a.admin_reply}</p>}
              {a.action && <p className="text-xs text-primary mt-1"><span className="font-medium">{t("action")}:</span> {a.action}</p>}
              <p className="text-[11px] text-primary/40 mt-1">{new Date(a.created_at).toLocaleString()}</p>
            </div>
          </div>
          <div className="flex gap-2 mt-3 flex-wrap">
            {a.status === "open" && (
              <>
                <button
                  onClick={() => { setReplyFor(a.id); setReplyText(a.admin_reply || ""); }}
                  className="px-3 py-1.5 text-xs font-medium bg-primary/5 text-primary rounded-lg hover:bg-primary/10 transition-all"
                >
                  {t("reply")}
                </button>
                <button
                  onClick={() => { if (tapConfirm(`appealres-${a.id}`)) onStatus(a.id, "resolved", { action: "unban" }); }}
                  disabled={busyId === a.id}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `appealres-${a.id}` ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"}`}
                >
                  {confirm === `appealres-${a.id}` ? t("confirmTap") : t("resolveUnban")}
                </button>
                <button
                  onClick={() => { if (tapConfirm(`appealdismiss-${a.id}`)) onStatus(a.id, "dismissed"); }}
                  disabled={busyId === a.id}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-all ${confirm === `appealdismiss-${a.id}` ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}
                >
                  {confirm === `appealdismiss-${a.id}` ? t("confirmTap") : t("dismiss")}
                </button>
              </>
            )}
          </div>
          {replyFor === a.id && (
            <div className="mt-3 space-y-2">
              <textarea
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder={t("replyPlaceholder")}
                className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2 text-sm text-primary focus:outline-none focus:border-primary"
                rows={3}
              />
              <div className="flex gap-2">
                <button
                  onClick={() => onStatus(a.id, "resolved", { adminReply: replyText, action: "unban" })}
                  disabled={busyId === a.id || !replyText.trim()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-500 hover:bg-emerald-600 rounded-xl transition-all disabled:opacity-50"
                >
                  {t("saveReply")}
                </button>
                <button onClick={() => setReplyFor(null)} className="px-4 py-2 text-xs font-medium text-primary-muted hover:text-primary transition-all">
                  {t("cancel")}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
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

  // Extract unique countries
  const countries = Array.from(
    new Set(
      profiles
        .map((p) => (p.location ? p.location.split(",").pop()?.trim() : null))
        .filter(Boolean) as string[]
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left Column: Filterable Recipient Selector (7 cols) */}
      <div className="lg:col-span-7 space-y-3">
        <div className="bg-white border border-primary/10 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-primary flex items-center gap-2">
                <Users size={16} />
                <span>{t("selectRecipients")}</span>
              </h3>
              <p className="text-[11px] text-primary-muted mt-0.5">
                {t("emailHint", { withEmail: withEmailCount, withoutEmail: profiles.length - withEmailCount })}
              </p>
            </div>
            <div className="text-xs font-semibold text-primary/80 bg-primary/5 px-2.5 py-1 rounded-lg">
              Selected: <strong className="text-primary">{selected.size}</strong> ({selectedWithEmail} valid emails)
            </div>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, city, country, or UID..."
              className="w-full pl-9 pr-8 py-2 text-xs rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:border-primary outline-none transition-all"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer">
                <X size={13} />
              </button>
            )}
          </div>

          {/* Filter Pills & Dropdowns */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
              <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider shrink-0 flex items-center gap-1">
                <Filter size={11} /> Filter:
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
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-all cursor-pointer ${
                    statusFilter === f.id
                      ? "bg-primary text-white shadow-sm"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {f.label} ({f.count})
                </button>
              ))}
            </div>

            {/* Sub-filters: Gender & Country */}
            <div className="flex items-center gap-2 pt-1">
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value as typeof genderFilter)}
                className="text-xs py-1.5 px-2.5 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 outline-none cursor-pointer"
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
                  className="text-xs py-1.5 px-2.5 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 outline-none cursor-pointer max-w-[160px] truncate"
                >
                  <option value="all">All Countries</option>
                  {countries.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              )}

              <div className="ml-auto text-[11px] text-gray-400">
                Showing {filteredProfiles.length} of {profiles.length}
              </div>
            </div>
          </div>

          {/* Quick Selection Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-gray-100">
            <button
              onClick={allFilteredSelected ? deselectFiltered : selectFiltered}
              className="text-xs px-3 py-1.5 rounded-lg border border-primary/20 text-primary font-medium hover:bg-primary/5 transition-all cursor-pointer flex items-center gap-1.5"
            >
              <CheckCircle2 size={13} />
              {allFilteredSelected ? `Deselect Filtered (${filteredProfiles.length})` : `Select Filtered (${filteredProfiles.length})`}
            </button>

            <button
              onClick={selectAllWithEmail}
              className="text-xs px-3 py-1.5 rounded-lg border border-emerald-200 text-emerald-700 font-medium hover:bg-emerald-50 transition-all cursor-pointer"
            >
              Select All With Email ({withEmailCount})
            </button>

            {selected.size > 0 && (
              <button
                onClick={clearAll}
                className="text-xs px-2.5 py-1.5 rounded-lg text-rose-600 hover:bg-rose-50 transition-all cursor-pointer ml-auto"
              >
                Clear Selection
              </button>
            )}
          </div>

          {/* User List */}
          <div className="max-h-80 overflow-y-auto space-y-1.5 pr-1 divide-y divide-gray-50">
            {filteredProfiles.length === 0 && (
              <div className="text-center py-10 text-gray-400 text-xs">
                No users found matching your filters.
              </div>
            )}
            {filteredProfiles.map((p) => {
              const isChecked = selected.has(p.uid);
              const hasEmail = Boolean(p.email);
              const avatar = (p.photos && p.photos.length > 0) ? p.photos[0] : null;

              return (
                <label
                  key={p.uid}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border cursor-pointer transition-all ${
                    isChecked
                      ? "border-primary/40 bg-primary/5 shadow-xs"
                      : "border-gray-100 hover:border-gray-300 bg-white"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => toggle(p.uid)}
                    className="accent-primary w-4 h-4 rounded cursor-pointer shrink-0"
                  />

                  {/* Avatar */}
                  {avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatar} alt="" className="w-9 h-9 rounded-full object-cover shrink-0 border border-gray-200" />
                  ) : (
                    <span className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 text-xs font-bold shrink-0">
                      {p.fullName?.[0]?.toUpperCase() || "?"}
                    </span>
                  )}

                  {/* Details */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-gray-900 truncate">
                        {p.fullName || p.uid}
                      </span>
                      {p.age && <span className="text-[10px] text-gray-400">({p.age})</span>}
                      {p.verified === "verified" && (
                        <span className="text-[9px] bg-blue-50 text-blue-600 px-1.5 py-0.2 rounded font-bold">✓</span>
                      )}
                      {p.planTier !== "free" && (
                        <span className="text-[9px] bg-amber-50 text-amber-600 px-1.5 py-0.2 rounded font-bold">★ {p.planTier}</span>
                      )}
                      {p.moderationStatus === "banned" && (
                        <span className="text-[9px] bg-rose-50 text-rose-600 px-1 py-0.2 rounded font-bold">Banned</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 mt-0.5">
                      <span className={`text-[11px] truncate ${hasEmail ? "text-gray-600 font-medium" : "text-gray-400 italic"}`}>
                        {p.email || "No email on record"}
                      </span>
                      {p.location && (
                        <span className="text-[10px] text-gray-400 truncate shrink-0">
                          • {p.location}
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          {selectedWithoutEmail > 0 && (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0 text-amber-600" />
              <span>{selectedWithoutEmail} selected users do not have an email and will be automatically skipped.</span>
            </p>
          )}
        </div>
      </div>

      {/* Right Column: Compose Message (5 cols) */}
      <div className="lg:col-span-5 space-y-3">
        <div className="bg-white border border-primary/10 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="border-b border-gray-100 pb-3">
            <h3 className="text-sm font-bold text-primary flex items-center gap-2">
              <Mail size={16} />
              <span>Compose Broadcast Email</span>
            </h3>
            <p className="text-[11px] text-primary-muted mt-0.5">
              Emails are delivered individually in private batches (Resend API).
            </p>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Subject <span className="text-rose-500">*</span>
            </label>
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="e.g. Important update regarding your Meetzo profile"
              className="w-full rounded-xl border border-gray-200 bg-gray-50 focus:bg-white px-3.5 py-2.5 text-xs text-primary focus:outline-none focus:border-primary transition-all"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Message <span className="text-rose-500">*</span>
            </label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your email body message here..."
              className="w-full rounded-xl border border-gray-200 bg-gray-50 focus:bg-white px-3.5 py-2.5 text-xs text-primary focus:outline-none focus:border-primary transition-all"
              rows={8}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-gray-600 uppercase tracking-wider mb-1">
              Custom Additional Emails <span className="text-gray-400 font-normal">(optional)</span>
            </label>
            <input
              value={customEmails}
              onChange={(e) => setCustomEmails(e.target.value)}
              placeholder="comma or space separated emails (e.g. user@gmail.com)"
              className="w-full rounded-xl border border-gray-200 bg-gray-50 focus:bg-white px-3.5 py-2 text-xs text-primary focus:outline-none focus:border-primary transition-all"
            />
          </div>

          {/* Delivery Summary */}
          <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-1">
            <div className="flex justify-between text-gray-600">
              <span>Recipients from user selection:</span>
              <strong className="text-gray-900">{selectedWithEmail}</strong>
            </div>
            {parsedCustom.length > 0 && (
              <div className="flex justify-between text-gray-600">
                <span>Custom emails:</span>
                <strong className="text-gray-900">{parsedCustom.length}</strong>
              </div>
            )}
            <div className="flex justify-between text-primary font-bold pt-1 border-t border-gray-200">
              <span>Total Private Deliveries:</span>
              <span>{selectedWithEmail + parsedCustom.length}</span>
            </div>
          </div>

          <button
            onClick={send}
            disabled={sending || (selectedWithEmail === 0 && parsedCustom.length === 0) || !subject.trim() || !message.trim()}
            className="w-full flex items-center justify-center gap-2 px-5 py-3 text-xs font-semibold text-white bg-primary rounded-xl hover:opacity-90 transition-all disabled:opacity-50 cursor-pointer shadow-md"
          >
            {sending ? <Loading /> : <Send size={14} />}
            <span>{sending ? "Sending Private Batches..." : `Send Email to ${selectedWithEmail + parsedCustom.length} Recipients`}</span>
          </button>

          {result && (
            <div className={`p-3 rounded-xl border text-xs font-medium flex items-start gap-2 ${
              result.ok ? "bg-emerald-50 border-emerald-200 text-emerald-700" : "bg-rose-50 border-rose-200 text-rose-700"
            }`}>
              {result.ok ? <CheckCircle size={15} className="mt-0.5 shrink-0" /> : <AlertCircle size={15} className="mt-0.5 shrink-0" />}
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
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-primary/10">
        <div className="sticky top-0 bg-white border-b border-primary/10 px-5 py-4 flex items-center justify-between z-10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-primary/5 flex items-center justify-center text-primary/40 font-semibold shrink-0">{p?.fullName?.[0] || "?"}</div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-primary truncate">{p?.fullName || detailUid}</p>
              <p className="text-[11px] text-primary-muted truncate">{p?.email || (detailUid || "").slice(0, 8)}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5 shrink-0" aria-label={t("cancel")}>
            <X size={18} />
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-16"><Loading /></div>
        ) : !p ? (
          <p className="text-sm text-rose-600 text-center py-10 px-4">{t("loadError", { message: "profile not found" })}</p>
        ) : (
          <div className="p-5 space-y-6">
            {/* Quick actions */}
            <div className="flex gap-2 flex-wrap">
              <button
                onClick={() => { if (tapConfirm(`detailban-${p.uid}`)) onBan(p.uid, p.moderationStatus !== "banned"); }}
                disabled={busyId === p.uid}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all disabled:opacity-50 ${confirm === `detailban-${p.uid}` ? "bg-amber-100 text-amber-700" : p.moderationStatus === "banned" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}
              >
                <Ban size={12} />
                {confirm === `detailban-${p.uid}` ? t("confirmTap") : p.moderationStatus === "banned" ? t("unban") : t("ban")}
              </button>
              <button
                onClick={() => { if (tapConfirm(`detailv-${p.uid}`)) onVerify(p.uid, "verified"); }}
                disabled={busyId === p.uid}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all disabled:opacity-50 ${confirm === `detailv-${p.uid}` ? "bg-amber-100 text-amber-700" : "bg-emerald-50 text-emerald-600"}`}
              >
                <Check size={12} />
                {confirm === `detailv-${p.uid}` ? t("confirmTap") : t("approve")}
              </button>
              <button
                onClick={() => { if (tapConfirm(`detailvr-${p.uid}`)) onVerify(p.uid, "rejected"); }}
                disabled={busyId === p.uid}
                className={`flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl transition-all disabled:opacity-50 ${confirm === `detailvr-${p.uid}` ? "bg-amber-100 text-amber-700" : "bg-rose-50 text-rose-600"}`}
              >
                <X size={12} />
                {confirm === `detailvr-${p.uid}` ? t("confirmTap") : t("reject")}
              </button>
              <button
                onClick={() => void copyUid(p.uid)}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-primary bg-primary/5 hover:bg-primary/10 rounded-xl transition-all"
              >
                {copiedUid ? <Check size={12} /> : <Copy size={12} />}
                {copiedUid ? t("uidCopied") : t("copyUid")}
              </button>
            </div>

            {/* Photos */}
            {(p.photos || []).length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {(p.photos || []).map((src, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={i} src={src} alt={`Photo ${i + 1}`} className="w-16 h-16 rounded-xl object-cover border border-primary/10 shrink-0 bg-primary/5" />
                ))}
                {p.verifiedPhotoUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.verifiedPhotoUrl} alt="Verification selfie" className="w-16 h-16 rounded-xl object-cover border-2 border-blue-200 shrink-0 bg-primary/5" />
                )}
              </div>
            )}

            {/* Profile details */}
            <div>
              <p className="text-[10px] uppercase tracking-[0.2em] text-primary-muted font-semibold mb-2">{t("profileDetails")}</p>
              <div className="bg-white border border-primary/10 rounded-xl px-3 py-1">
                <Field label={t("fieldUid")} value={p.uid} />
                <Field label={t("fieldEmail")} value={p.email} />
                <Field label={t("fieldAge")} value={p.age != null ? String(p.age) : null} />
                <Field label={t("fieldGender")} value={p.gender ? (genderLabels as Record<string, string>)[p.gender] : null} />
                <Field label={t("fieldLookingFor")} value={(lookingForLabels as Record<string, string>)[p.lookingFor]} />
                <Field label={t("fieldAgeRange")} value={p.ageMin != null || p.ageMax != null ? `${p.ageMin ?? 18} — ${p.ageMax ?? 60}` : null} />
                <Field label={t("fieldLocation")} value={p.city || p.location} />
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
                <p className="text-[10px] uppercase tracking-[0.2em] text-primary-muted font-semibold mb-2">{t("activityHistory")}</p>
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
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
                    <div key={s.label} className="bg-primary/[0.03] border border-primary/10 rounded-xl p-2.5 text-center">
                      <p className="text-lg font-bold text-primary leading-none">{s.value}</p>
                      <p className="text-[9px] text-primary-muted uppercase tracking-wider mt-1">{s.label}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent history */}
            {detail && (
              <div className="space-y-4">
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
    <div className="flex items-start justify-between gap-3 py-1.5 border-b border-primary/5 last:border-0">
      <span className="text-[11px] text-primary-muted uppercase tracking-wider shrink-0">{label}</span>
      <span className="text-xs text-primary text-right font-medium break-all">{value || "—"}</span>
    </div>
  );
}

function Hist({ title, empty, children }: { title: string; empty: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-[0.2em] text-primary-muted font-semibold mb-2">{title}</p>
      {children ? (
        <div className="space-y-1.5">{children}</div>
      ) : (
        <p className="text-xs text-primary/40 py-1">{empty}</p>
      )}
    </div>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <div className="text-xs text-primary bg-primary/[0.03] border border-primary/10 rounded-lg px-3 py-2">{children}</div>;
}
