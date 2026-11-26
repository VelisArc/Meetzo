"use client";

import { useState, useEffect, useCallback } from "react";
import { Capacitor } from "@capacitor/core";
import { motion, AnimatePresence } from "framer-motion";
import ConfirmDialog from "@/components/ConfirmDialog";
import { useTranslations, useLocale } from "next-intl";
import { useRouter, usePathname } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { routing } from "@/i18n/routing";
import {
  apiFetch, updateProfile, getBlockedUsers, unblockUser,
  type BlockedUser,
} from "@/lib/database";

import { clearPendingProfile } from "@/lib/profileBackup";
import { clearPendingChatDeliveries } from "@/lib/chatOutbox";
import { disconnectSocket } from "@/lib/socket";
import { FeedbackModal } from "@/components/FeedbackModal";
import { Loading } from "@/components/Loading";
import { getApiUrl } from "@/lib/api";
import { isPremiumActive } from "@/lib/plans";
import { useHardwareBack } from "@/lib/hardwareBack";
import { APP_VERSION } from "@/lib/version";
import { openExternal } from "@/lib/external";
import { saveLocale } from "@/lib/localePref";
import { setDistanceUnit as persistDistanceUnit, useDistanceUnit, type DistanceUnit } from "@/lib/distance";
import type { NotificationPreferences, NotificationQuietHours } from "@/types/profile";
import {
  X, User, ShieldCheck, KeyRound, FileDown, Trash2, LogOut, EyeOff, Accessibility,
  MessageCircle, Crown, Ban, Bell, ChevronRight, Loader2, Mail, Languages, Check, Sparkles,
  Heart, Star, HelpCircle, Scale, FileText, Cookie,
  RotateCcw, Flag, UserX, Eye, Send, Globe, Compass, SlidersHorizontal, Database, Receipt, CalendarCheck, Trophy,
} from "lucide-react";

// Only the kinds the server actually sends. Boosts and promotions had switches
// here but no producer, so flipping them changed nothing.
const DEFAULT_NOTIFICATION_PREFS: Record<string, boolean> = {
  likes: true,
  matches: true,
  messages: true,
  superLikes: true,
};
const DEFAULT_QUIET_HOURS: NotificationQuietHours = { enabled: false, start: "22:00", end: "08:00", timeZone: "UTC" };

function Toggle({ on, onChange, accent = "primary", label }: { on: boolean; onChange: () => void; accent?: "primary" | "emerald"; label: string }) {
  return (
    <button
      onClick={onChange}
      aria-pressed={on}
      aria-label={label}
      className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors shrink-0 ${
        on ? (accent === "emerald" ? "bg-emerald-500" : "bg-primary") : "bg-gray-200"
      }`}
    >
      <div className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${on ? "translate-x-5" : "translate-x-0"}`} />
    </button>
  );
}

function SectionTitle({ icon: Icon, children }: { icon: typeof User; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-1 pt-1 pb-2">
      <Icon size={14} className="text-primary/50" />
      <h3 className="text-[11px] font-bold uppercase tracking-[0.15em] text-primary-muted">{children}</h3>
    </div>
  );
}

function RowLink({ icon: Icon, label, desc, onClick, right }: {
  icon: typeof User; label: string; desc?: string;
  onClick?: () => void; right?: React.ReactNode;
}) {
  const body = (
    <>
      <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-primary/5 text-primary rounded-lg">
        <Icon size={15} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-semibold text-primary truncate">{label}</span>
        {desc && <span className="block text-[10px] text-primary-muted truncate">{desc}</span>}
      </span>
      {right ?? <ChevronRight size={14} className="text-primary/30 shrink-0" />}
    </>
  );
  if (!onClick) {
    return <div className="w-full flex items-center gap-3 py-3 px-1 border-b border-primary/5 last:border-0 text-left">{body}</div>;
  }
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 py-3 px-1 border-b border-primary/5 last:border-0 text-left transition-colors hover:bg-primary/5 rounded-lg"
    >
      {body}
    </button>
  );
}

export default function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("settings");
  const ta = useTranslations("accessibilityCenter");
  const tnc = useTranslations("notificationsCenter");
  const tm = useTranslations("meetupConcierge");
  const tn = useTranslations("nav");
  const tc = useTranslations("common");
  const tf = useTranslations("filters");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { user, changePassword, signOut } = useAuth();
  // Google and OTP-only accounts have no password yet, but the API explicitly
  // lets them set one. Hiding the row locked those users out of password login.
  // The API's explicit flag beats guessing from the sign-in provider: a Google
  // account that later set a password still needs the current-password field.
  const hasPasswordProvider = user?.hasPassword ?? Boolean(user?.providerData?.some((p) => p.providerId === "password"));
  const profile = useAppStore((s) => s.profile);
  const updateStore = useAppStore((s) => s.updateProfile);
  const [langOpen, setLangOpen] = useState(false);
  useHardwareBack(open, onClose);

  const switchLang = (next: string) => {
    setLangOpen(false);
    if (next === locale) return;
    saveLocale(next);
    // Persist the choice on the profile: push notifications are rendered
    // server-side and deep-link into the localized route.
    if (user) void updateProfile(user.uid, { locale: next }).catch(() => {});
    router.replace(pathname, { locale: next });
  };

  // Privacy (localStorage — same keys as the profile page so both stay in sync)
  const [readReceipts, setReadReceipts] = useState(true);
  const [onlineStatus, setOnlineStatus] = useState(true);
  const distanceUnit = useDistanceUnit();

  // Notifications (server-synced via profile.notificationPrefs)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>({ ...DEFAULT_NOTIFICATION_PREFS });
  const [quietHoursDraft, setQuietHoursDraft] = useState<NotificationQuietHours>(DEFAULT_QUIET_HOURS);
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifError, setNotifError] = useState<string | null>(null);

  // Blocked users
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  // Account actions
  const [pwOpen, setPwOpen] = useState(false);
  const [pwCurrent, setPwCurrent] = useState("");
  const [pwNew, setPwNew] = useState("");
  const [pwConfirm, setPwConfirm] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  // Delete account (email + OTP verification flow)
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState(1);
  const [deleting, setDeleting] = useState(false);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deleteCode, setDeleteCode] = useState("");
  const [deleteProof, setDeleteProof] = useState("");
  const [deleteSendingCode, setDeleteSendingCode] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);


  useEffect(() => {
    if (!open) return;
    try {
      if (localStorage.getItem("meetzo_read_receipts") === "false") setReadReceipts(false);
      if (localStorage.getItem("meetzo_online_status") === "false") setOnlineStatus(false);
    } catch { /* ignore */ }
    setNotifPrefs(profile?.notificationPrefs ?? { ...DEFAULT_NOTIFICATION_PREFS });
    const savedQuietHours = profile?.notificationPrefs?.quietHours;
    const localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    setQuietHoursDraft(savedQuietHours && typeof savedQuietHours === "object"
      ? { ...DEFAULT_QUIET_HOURS, ...savedQuietHours, timeZone: savedQuietHours.timeZone || localTimeZone }
      : { ...DEFAULT_QUIET_HOURS, timeZone: localTimeZone });
    setNotifError(null);
    setConfirmSignOut(false);
    setBlockedOpen(false);
  }, [open, profile?.notificationPrefs]);

  const setLocal = (key: string, value: string) => {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  };

  const toggleReadReceipts = () => {
    // Read receipts are a premium (Yearly) feature — free users go to plans.
    if (!isPremium && !readReceipts) {
      router.push("/premium");
      return;
    }
    setReadReceipts((prev) => { const next = !prev; setLocal("meetzo_read_receipts", String(next)); return next; });
  };
  const toggleOnlineStatus = () => {
    setOnlineStatus((prev) => { const next = !prev; setLocal("meetzo_online_status", String(next)); return next; });
  };
  const changeDistanceUnit = (unit: DistanceUnit) => {
    // Writes storage and notifies every mounted card, so the deck behind this
    // sheet switches from km to mi immediately instead of after a reload.
    persistDistanceUnit(unit);
  };

  const loadBlocked = useCallback(async () => {
    if (!user) return;
    setBlockedLoading(true);
    const list = await getBlockedUsers(user.uid);
    setBlocked(list);
    setBlockedLoading(false);
  }, [user]);

  useEffect(() => {
    if (open && user) void loadBlocked();
  }, [open, user, loadBlocked]);

  const handleUnblock = async (uid: string) => {
    setUnblockingId(uid);
    const ok = await unblockUser(uid);
    if (ok) setBlocked((prev) => prev.filter((b) => b.uid !== uid));
    setUnblockingId(null);
  };

  const toggleNotif = async (key: string) => {
    if (!user) return;
    const previous = notifPrefs;
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    setNotifSaving(true);
    setNotifError(null);
    try {
      await updateProfile(user.uid, { notificationPrefs: next });
      updateStore({ notificationPrefs: next });
    } catch {
      // A switch that stays on while the server still has the old value is a
      // lie; put it back and say why.
      setNotifPrefs(previous);
      setNotifError(t("notifSaveFailed"));
    } finally {
      setNotifSaving(false);
    }
  };

  const allNotificationsOn = Object.keys(DEFAULT_NOTIFICATION_PREFS).every((key) => notifPrefs[key] !== false);
  const savedQuietHours = notifPrefs.quietHours && typeof notifPrefs.quietHours === "object"
    ? notifPrefs.quietHours
    : DEFAULT_QUIET_HOURS;
  const quietHoursDirty = quietHoursDraft.start !== savedQuietHours.start ||
    quietHoursDraft.end !== savedQuietHours.end || quietHoursDraft.timeZone !== savedQuietHours.timeZone;

  const toggleAllNotifications = async () => {
    if (!user) return;
    const next: NotificationPreferences = { ...notifPrefs };
    for (const key of Object.keys(DEFAULT_NOTIFICATION_PREFS)) next[key] = !allNotificationsOn;
    const previous = notifPrefs;
    setNotifPrefs(next);
    setNotifSaving(true);
    setNotifError(null);
    try {
      await updateProfile(user.uid, { notificationPrefs: next });
      updateStore({ notificationPrefs: next });
    } catch {
      setNotifPrefs(previous);
      setNotifError(t("notifSaveFailed"));
    } finally {
      setNotifSaving(false);
    }
  };

  const saveQuietHours = async (nextQuietHours: NotificationQuietHours) => {
    if (!user) return;
    if (nextQuietHours.enabled && nextQuietHours.start === nextQuietHours.end) {
      setNotifError(t("quietHoursInvalid"));
      return;
    }
    const previous = notifPrefs;
    const previousQuietHours = previous.quietHours && typeof previous.quietHours === "object"
      ? previous.quietHours
      : { ...DEFAULT_QUIET_HOURS, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" };
    const next: NotificationPreferences = { ...notifPrefs, quietHours: nextQuietHours };
    setNotifPrefs(next);
    setQuietHoursDraft(nextQuietHours);
    setNotifSaving(true);
    setNotifError(null);
    try {
      await updateProfile(user.uid, { notificationPrefs: next });
      updateStore({ notificationPrefs: next });
    } catch {
      setNotifPrefs(previous);
      setQuietHoursDraft(previousQuietHours);
      setNotifError(t("notifSaveFailed"));
    } finally {
      setNotifSaving(false);
    }
  };

  const isPremium = isPremiumActive(profile);
  const isIncognito = !!profile?.incognito;

  const handleIncognito = () => {
    if (!user) return;
    if (!isPremium) {
      router.push("/premium");
      return;
    }
    const next = !isIncognito;
    // Optimistic, but not a lie: if the server refuses (a lapsed Premium
    // session, a network drop), put the switch back where it was instead of
    // claiming the member is hidden while decks still show them.
    updateStore({ incognito: next });
    updateProfile(user.uid, { incognito: next }).catch(() => {
      updateStore({ incognito: isIncognito });
    });
  };

  const handleExportData = async () => {
    if (!user) return;
    setExporting(true);
    setExportMsg(null);
    try {
      const res = await fetch(getApiUrl("/api/export"), {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const filename = `meetzo-data-${new Date().toISOString().slice(0, 10)}.json`;
      // A WebView has no download manager: an <a download> click silently does
      // nothing, yet the old code still reported success. Hand the file to the
      // Android share sheet when the platform supports it, and only fall back
      // to the browser download elsewhere.
      const file = new File([blob], filename, { type: "application/json" });
      if (
        Capacitor.isNativePlatform() &&
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file], title: filename });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
      }
      setExportMsg({ ok: true, text: t("exportDone") });
    } catch {
      setExportMsg({ ok: false, text: t("exportFailed") });
    }
    setExporting(false);
  };

  const handleChangePassword = async () => {
    // Accounts without a password (Google / OTP-only) are proving possession
    // with the signed-in session; the API accepts an empty current password
    // for them and sets the first one.
    if ((hasPasswordProvider && !pwCurrent) || !pwNew) return;
    if (pwNew.length < 8 || !/[A-Za-z]/.test(pwNew) || !/[0-9]/.test(pwNew)) {
      setPwMsg({ ok: false, text: t("passwordTooShort") });
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwMsg({ ok: false, text: t("passwordMismatch") });
      return;
    }
    setPwBusy(true);
    setPwMsg(null);
    try {
      await changePassword(pwCurrent, pwNew);
      setPwMsg({ ok: true, text: t("passwordChanged") });
      setPwCurrent(""); setPwNew(""); setPwConfirm("");
    } catch (err) {
      const code = (err as { code?: string })?.code;
      setPwMsg({ ok: false, text: code === "auth/wrong-password" || code === "auth/invalid-credential" ? t("passwordWrong") : t("passwordFailed") });
    }
    setPwBusy(false);
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      disconnectSocket();
      await signOut();
      router.push("/auth");
    } catch {
      setSigningOut(false);
    }
  };

  const openDeleteFlow = () => {
    setDeleteStep(1);
    setDeleteError(null);
    setDeleteEmail("");
    setDeleteCode("");
    setDeleteOpen(true);
  };

  const handleSendDeleteCode = async () => {
    if (!user) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(deleteEmail)) {
      setDeleteError(t("deleteInvalidEmail"));
      return;
    }
    if (deleteEmail.trim().toLowerCase() !== user.email?.trim().toLowerCase()) {
      setDeleteError(t("deleteEmailMismatch"));
      return;
    }
    setDeleteSendingCode(true);
    setDeleteError(null);
    try {
      // Through apiFetch: this route is behind requireUser and the WebView has
      // no session cookie, so a plain fetch went out anonymous and answered 401.
      // apiFetch also refreshes an expired bearer token and replays once.
      const res = await apiFetch("/api/otp/send", {
        method: "POST",
        body: JSON.stringify({ email: deleteEmail }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || t("deleteCodeFailed"));
      setDeleteStep(3);
      setDeleteCode("");
    } catch {
      console.error("Send delete code failed:");
      setDeleteError(t("deleteCodeFailed"));
    } finally {
      setDeleteSendingCode(false);
    }
  };

  const handleVerifyDeleteCode = async () => {
    if (!/^\d{6}$/.test(deleteCode)) {
      setDeleteError(t("deleteEnterCode"));
      return;
    }
    setDeleteSendingCode(true);
    setDeleteError(null);
    try {
      const res = await apiFetch("/api/otp/verify", {
        method: "POST",
        body: JSON.stringify({ email: deleteEmail, code: deleteCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || typeof data.proof !== "string") throw new Error(data.error || t("deleteIncorrectCode"));
      setDeleteProof(data.proof);
      setDeleteStep(4);
    } catch {
      console.error("Verify delete code failed:");
      setDeleteError(t("deleteIncorrectCode"));
    } finally {
      setDeleteSendingCode(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      // One server-side call: token verification, D1/R2 purge and the
      // Firebase auth record are handled atomically-ish by the web route.
      const res = await apiFetch("/api/account/delete", {
        method: "POST",
        body: JSON.stringify({ email: deleteEmail, proof: deleteProof }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Delete failed");
      }

      // Clean local state and redirect to auth
      clearPendingProfile(user.uid);
      await clearPendingChatDeliveries(user.uid).catch(() => {});
      disconnectSocket();
      await signOut();
      router.push("/auth");
    } catch (err) {
      console.error("Delete account failed:", err);
      // Surface the server's reason (expired proof, mismatch) instead of a
      // single generic line that leaves the user guessing.
      setDeleteError(err instanceof Error && err.message ? err.message : t("deleteError"));
      setDeleting(false);
    }
  };

  const verificationLabel = profile?.verified === "verified"
    ? t("verifiedYes")
    : profile?.verified === "pending"
      ? t("verifiedPending")
      : profile?.verified === "rejected"
        ? t("verifiedRejected")
        : t("verifiedNo");

  // Every row here maps to a push the server actually sends and checks against
  // the recipient's stored preference: like, super-like, match and chat.
  const notificationRows: Array<{ key: string; icon: typeof Heart; label: string }> = [
    { key: "likes", icon: Heart, label: t("notifLikes") },
    { key: "matches", icon: MessageCircle, label: t("notifMatches") },
    { key: "messages", icon: MessageCircle, label: t("notifMessages") },
    { key: "superLikes", icon: Star, label: t("notifSuperLikes") },
  ];

  const sheet = (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex justify-center items-end sm:items-center" onClick={onClose}>
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="relative w-full max-w-md max-h-[90vh] sm:max-h-[85vh] bg-surface flex flex-col shadow-2xl rounded-t-3xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
        {/* Bottom Sheet Drag Handle (Mobile) */}
        <div className="w-full flex justify-center pt-3 pb-1 sm:hidden">
          <div className="w-12 h-1.5 bg-black/10 rounded-full" />
        </div>

        <div className="flex items-center justify-between px-5 pb-4 pt-2 sm:pt-5 border-b border-primary/10 shrink-0">
          <h2 className="text-lg font-bold text-primary">{t("title")}</h2>
          <button onClick={onClose} aria-label={tc("close")} className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5 bg-primary/5 sm:bg-transparent">
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-6">
          {/* Who these settings belong to */}
          <div className="flex items-center gap-3 p-4 rounded-2xl bg-white shadow-xs">
            <span className="w-11 h-11 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center text-base font-bold">
              {profile?.fullName?.[0]?.toUpperCase() || <User size={18} />}
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-primary truncate">{profile?.fullName || t("editProfile")}</p>
              <p className="text-[10px] text-primary-muted truncate">{user?.email || ""}</p>
            </div>
            <span className={`shrink-0 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider rounded-full ${isPremium ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>
              {isPremium ? t("premiumActive") : t("freePlan")}
            </span>
          </div>

          {/* Plan — one row instead of two banners repeating the same pitch */}
          <section>
            <SectionTitle icon={Crown}>{t("planBilling")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink
                icon={Crown}
                label={isPremium ? t("premiumActive") : t("freePlan")}
                desc={
                  isPremium
                    ? profile?.premiumExpiresAt
                      ? t("planExpires", { date: new Date(profile.premiumExpiresAt).toLocaleDateString(locale) })
                      : t("premiumActiveDesc")
                    : t("premiumUpgradeDesc")
                }
                onClick={() => { onClose(); router.push("/premium"); }}
                right={
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-600 shrink-0">
                    {isPremium ? t("manage") : t("upgrade")}
                  </span>
                }
              />
              <RowLink
                icon={Receipt}
                label={t("myPurchases")}
                desc={t("myPurchasesDesc")}
                onClick={() => { onClose(); router.push("/purchases"); }}
                right={<ChevronRight size={14} className="text-primary/30 shrink-0" />}
              />
            </div>
          </section>

          {/* Account */}
          <section>
            <SectionTitle icon={User}>{t("account")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={User} label={t("editProfile")} desc={profile?.fullName || ""} onClick={() => { onClose(); router.push("/profile"); }} />
              <RowLink icon={Trophy} label={t("rewardsHub")} onClick={() => { onClose(); router.push("/gamification"); }} />
              <RowLink icon={Heart} label={t("coupleSpace")} desc={t("coupleSpaceDesc")} onClick={() => { onClose(); router.push("/couple"); }} />
              <RowLink icon={CalendarCheck} label={tm("title")} desc={tm("intro")} onClick={() => { onClose(); router.push("/dates"); }} />
              <RowLink icon={Sparkles} label={t("profileCoach")} desc={t("profileCoachDesc")} onClick={() => { onClose(); router.push("/profile/coach"); }} />
              <RowLink icon={Accessibility} label={ta("title")} desc={ta("intro")} onClick={() => { onClose(); router.push("/accessibility"); }} />
              <RowLink icon={Bell} label={tnc("title")} desc={tnc("intro")} onClick={() => { onClose(); router.push("/notifications"); }} />
              <RowLink
                icon={ShieldCheck}
                label={t("verification")}
                desc={verificationLabel}
                right={
                  <span className={`px-2 py-0.5 text-[9px] font-bold rounded-full shrink-0 ${profile?.verified === "verified" ? "bg-blue-50 text-blue-600" : profile?.verified === "pending" ? "bg-amber-50 text-amber-600" : "bg-gray-100 text-gray-500"}`}>
                    {profile?.verified === "verified" ? t("verified") : profile?.verified === "pending" ? t("pending") : profile?.verified === "rejected" ? t("rejected") : t("unverified")}
                  </span>
                }
                onClick={() => { onClose(); router.push("/profile"); }}
              />
              <RowLink
                icon={Mail}
                label={t("emailAddress")}
                desc={user?.email || undefined}
                right={<span className="max-w-[55%] truncate text-[10px] font-medium text-primary-muted shrink-0">{user?.email || "—"}</span>}
              />
              <RowLink
                icon={KeyRound}
                label={hasPasswordProvider ? t("changePassword") : t("setPassword")}
                desc={hasPasswordProvider ? undefined : t("setPasswordDesc")}
                onClick={() => {
                  setPwOpen((o) => !o);
                  setPwMsg(null);
                  setPwCurrent("");
                }}
                right={pwOpen ? <ChevronRight size={14} className="text-primary/30 shrink-0 rotate-90" /> : <ChevronRight size={14} className="text-primary/30 shrink-0" />}
              />
              {pwOpen && (
                <div className="px-1 pb-3 space-y-2">
                  {hasPasswordProvider && (
                    <input type="password" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} placeholder={t("currentPassword")} autoComplete="current-password" className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
                  )}
                  <input type="password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} placeholder={t("newPassword")} autoComplete="new-password" className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
                  <input type="password" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} placeholder={t("confirmPassword")} autoComplete="new-password" className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
                  {pwMsg && <p className={`text-xs font-medium ${pwMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{pwMsg.text}</p>}
                  <button
                    onClick={() => void handleChangePassword()}
                    disabled={pwBusy}
                    className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-primary rounded-xl hover:opacity-90 transition-all disabled:opacity-50"
                  >
                    {pwBusy && <Loader2 size={14} className="animate-spin" />}
                    {t("savePassword")}
                  </button>
                </div>
              )}
              <RowLink
                icon={LogOut}
                label={t("signOut")}
                onClick={() => setConfirmSignOut(true)}
                right={signingOut
                  ? <Loader2 size={14} className="animate-spin text-primary/50 shrink-0" />
                  : confirmSignOut
                    ? <span className="text-[10px] font-bold text-rose-600 shrink-0">{t("confirm")}</span>
                    : <ChevronRight size={14} className="text-primary/30 shrink-0" />}
              />
            </div>
          </section>

          {/* Discovery */}
          <section>
            <SectionTitle icon={Compass}>{t("discovery")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink
                icon={SlidersHorizontal}
                label={tn("filters")}
                desc={t("filtersDesc")}
                onClick={() => {
                  onClose();
                  requestAnimationFrame(() => window.dispatchEvent(new Event("open-filters")));
                }}
              />
              <RowLink
                icon={Heart}
                label={t("whoYouSee")}
                desc={`${profile?.lookingFor === "woman" ? tf("women") : profile?.lookingFor === "man" ? tf("men") : tf("everyone")} · ${profile?.ageMin ?? 18}–${profile?.ageMax ?? 60}`}
                onClick={() => { onClose(); router.push("/profile"); }}
              />
              <RowLink icon={CalendarCheck} label={t("circlesEvents")} desc={t("circlesEventsDesc")} onClick={() => { onClose(); router.push("/events"); }} />
              <div className="flex items-center justify-between py-3">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("ghostMode")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("ghostModeDesc")}</p>
                </div>
                <Toggle on={isIncognito} onChange={handleIncognito} label={t("ghostMode")} />
              </div>
            </div>
          </section>

          {/* Preferences */}
          <section>
            <SectionTitle icon={SlidersHorizontal}>{t("preferences")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={Languages} label={tn(`languages.${locale}`)} desc={t("language")} onClick={() => setLangOpen((o) => !o)} right={<ChevronRight size={14} className={`text-primary/30 shrink-0 transition-transform ${langOpen ? "rotate-90" : ""}`} />} />
              {langOpen && (
                <div className="px-1 pb-3 space-y-0.5">
                  {routing.locales.map((code) => (
                    <button
                      key={code}
                      onClick={() => switchLang(code)}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-left text-xs transition-colors ${
                        code === locale ? "bg-primary/5 text-primary font-semibold" : "text-primary hover:bg-primary/5"
                      }`}
                    >
                      <span>{tn(`languages.${code}`)}</span>
                      {code === locale && <Check size={13} className="text-accent" strokeWidth={3} />}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex items-center justify-between py-3">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("distanceUnits")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("distanceUnitsDesc")}</p>
                </div>
                <div className="flex items-center p-1 bg-gray-100 rounded-xl shrink-0">
                  <button onClick={() => changeDistanceUnit("km")} className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${distanceUnit === "km" ? "bg-white text-primary shadow-xs" : "text-gray-500"}`}>km</button>
                  <button onClick={() => changeDistanceUnit("mi")} className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${distanceUnit === "mi" ? "bg-white text-primary shadow-xs" : "text-gray-500"}`}>mi</button>
                </div>
              </div>
            </div>
          </section>

          {/* Privacy */}
          <section>
            <SectionTitle icon={EyeOff}>{t("privacy")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={EyeOff} label={t("privacyControls")} desc={t("privacyControlsDesc")} onClick={() => { onClose(); router.push("/privacy/controls"); }} />
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("onlineStatus")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("onlineStatusDesc")}</p>
                </div>
                <Toggle on={onlineStatus} onChange={toggleOnlineStatus} accent="emerald" label={t("onlineStatus")} />
              </div>
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("readReceipts")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("readReceiptsDesc")}</p>
                </div>
                <Toggle on={readReceipts} onChange={toggleReadReceipts} label={t("readReceipts")} />
              </div>
            </div>

            {/* Blocked users */}
            <div className="mt-2 bg-white rounded-2xl px-3 py-1 shadow-xs">
              <button
                onClick={() => {
                  const next = !blockedOpen;
                  setBlockedOpen(next);
                  if (next && blocked.length === 0) void loadBlocked();
                }}
                className="w-full flex items-center gap-3 py-3 text-left transition-colors hover:bg-primary/5 rounded-lg"
              >
                <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-rose-50 text-rose-500 rounded-lg">
                  <Ban size={15} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-semibold text-primary">{t("blockedUsers")}</span>
                  <span className="block text-[10px] text-primary-muted">{blockedLoading ? t("loading") : t("blockedUsersDesc", { count: blocked.length })}</span>
                </span>
                <ChevronRight size={14} className={`text-primary/30 shrink-0 transition-transform ${blockedOpen ? "rotate-90" : ""}`} />
              </button>
              {blockedOpen && blocked.length === 0 && !blockedLoading && (
                <p className="pb-3 px-2 text-[10px] text-primary-muted">{t("blockedEmpty")}</p>
              )}
              {blockedOpen && blocked.length > 0 && (
                <div className="pb-2 space-y-1.5">
                  {blocked.map((b) => (
                    <div key={b.uid} className="flex items-center gap-3 px-2 py-2 bg-gray-50 rounded-xl">
                      <div className="w-8 h-8 rounded-full bg-primary/5 flex items-center justify-center text-primary/40 text-xs font-semibold shrink-0">{b.fullName?.[0] || "?"}</div>
                      <span className="flex-1 min-w-0 text-xs font-medium text-primary truncate">{b.fullName}</span>
                      <button
                        onClick={() => void handleUnblock(b.uid)}
                        disabled={unblockingId === b.uid}
                        className="flex items-center gap-1 px-3 py-1.5 text-[10px] font-semibold bg-emerald-50 text-emerald-600 rounded-lg hover:bg-emerald-100 transition-all disabled:opacity-50 shrink-0"
                      >
                        {unblockingId === b.uid && <Loader2 size={10} className="animate-spin" />}
                        <UserX size={11} /> {t("unblock")}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Notifications */}
          <section>
            <SectionTitle icon={Bell}>{t("notifications")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-primary/5 text-primary rounded-lg">
                    <Bell size={14} />
                  </span>
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-primary">{t("pushNotifications")}</h4>
                    <p className="text-[10px] text-primary-muted">{t("pushNotificationsDesc")}</p>
                  </div>
                </div>
                <Toggle on={allNotificationsOn} onChange={() => void toggleAllNotifications()} label={t("pushNotifications")} />
              </div>
              {notificationRows.map((row, i) => (
                <div key={row.key} className={`flex items-center justify-between py-3 ${i < notificationRows.length - 1 ? "border-b border-primary/5" : ""}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-primary/5 text-primary rounded-lg">
                      <row.icon size={14} />
                    </span>
                    <span className="text-xs font-semibold text-primary">{row.label}</span>
                  </div>
                  <Toggle on={notifPrefs[row.key] !== false} onChange={() => toggleNotif(row.key)} label={row.label} />
                </div>
              ))}
              <div className="border-t border-primary/5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-primary">{t("quietHours")}</h4>
                    <p className="text-[10px] text-primary-muted">{t("quietHoursDesc")}</p>
                  </div>
                  <Toggle on={quietHoursDraft.enabled} onChange={() => void saveQuietHours({ ...quietHoursDraft, enabled: !quietHoursDraft.enabled })} label={t("quietHours")} />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <label className="text-[10px] font-medium text-primary-muted">
                    {t("quietHoursStart")}
                    <input type="time" value={quietHoursDraft.start} onChange={(event) => setQuietHoursDraft((value) => ({ ...value, start: event.target.value }))} className="mt-1 w-full rounded-lg border border-primary/10 bg-white px-2 py-2 text-xs text-primary" />
                  </label>
                  <label className="text-[10px] font-medium text-primary-muted">
                    {t("quietHoursEnd")}
                    <input type="time" value={quietHoursDraft.end} onChange={(event) => setQuietHoursDraft((value) => ({ ...value, end: event.target.value }))} className="mt-1 w-full rounded-lg border border-primary/10 bg-white px-2 py-2 text-xs text-primary" />
                  </label>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="truncate text-[10px] text-primary-muted">{quietHoursDraft.timeZone}</span>
                  <button type="button" disabled={notifSaving || !quietHoursDirty} onClick={() => void saveQuietHours(quietHoursDraft)} className="rounded-lg bg-primary/5 px-3 py-1.5 text-[10px] font-semibold text-primary disabled:opacity-40">{t("quietHoursSave")}</button>
                </div>
              </div>
              {notifSaving && (
                <p className="flex items-center gap-1.5 pb-2 text-[10px] text-primary/40">
                  <Loader2 size={10} className="animate-spin" /> {t("saving")}
                </p>
              )}
              {notifError && <p className="pb-2 text-[10px] font-medium text-rose-600">{notifError}</p>}
            </div>
          </section>


          {/* Data */}
          <section>
            <SectionTitle icon={Database}>{t("data")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={FileDown} label={t("exportData")} onClick={() => void handleExportData()} right={
                exporting
                  ? <Loader2 size={14} className="animate-spin text-primary/50 shrink-0" />
                  : exportMsg
                    ? <span className={`text-[10px] font-medium shrink-0 ${exportMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{exportMsg.text}</span>
                    : <ChevronRight size={14} className="text-primary/30 shrink-0" />
              } />
              <RowLink icon={Trash2} label={t("deleteAccount")} onClick={openDeleteFlow} />
            </div>
          </section>

          {/* Help & Legal */}
          <section>
            <SectionTitle icon={HelpCircle}>{t("helpLegal")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={HelpCircle} label={t("supportCenter")} desc={t("supportCenterDesc")} onClick={() => { onClose(); router.push("/support"); }} />
              <RowLink icon={MessageCircle} label={t("feedback")} onClick={() => setFeedbackOpen(true)} />
              <RowLink icon={Scale} label={t("appeal")} onClick={() => { onClose(); router.push("/appeal"); }} />
              <RowLink icon={Send} label={t("telegramBot")} desc="@MeetzoExclusiveBot" onClick={() => { onClose(); void openExternal("https://t.me/MeetzoExclusiveBot"); }} />
              <RowLink icon={Globe} label={t("website")} desc="meetzo.online" onClick={() => { onClose(); void openExternal("https://www.meetzo.online"); }} />
              <RowLink icon={ShieldCheck} label={t("safety")} onClick={() => { onClose(); router.push("/safety"); }} />
              <RowLink icon={FileText} label={t("guidelines")} onClick={() => { onClose(); router.push("/guidelines"); }} />
              <RowLink icon={ShieldCheck} label={t("childSafety")} onClick={() => { onClose(); router.push("/child-safety"); }} />
              <RowLink icon={FileText} label={t("terms")} onClick={() => { onClose(); router.push("/terms"); }} />
              <RowLink icon={Eye} label={t("privacyPolicy")} onClick={() => { onClose(); router.push("/privacy"); }} />
              <RowLink icon={Cookie} label={t("cookies")} onClick={() => { onClose(); router.push("/cookies"); }} />
              <RowLink icon={RotateCcw} label={t("refund")} onClick={() => { onClose(); router.push("/refund"); }} />
              <RowLink icon={Flag} label={t("dataDeletion")} onClick={() => { onClose(); router.push("/data-deletion"); }} />
            </div>
          </section>

          <p className="text-center text-[10px] text-primary/30 pb-4">Meetzo · v{APP_VERSION}</p>
        </div>

        <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {sheet}
      
      {/* Delete Account Overlay */}
      {deleteOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4" onClick={() => !deleting && setDeleteOpen(false)}>
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8 text-center" onClick={(e) => e.stopPropagation()}>
            {deleting ? (
              <div className="flex flex-col items-center gap-4">
                <Loading size="lg" />
                <p className="text-sm text-gray-500">{t("deletingAccount")}</p>
              </div>
            ) : (
              <>
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center bg-rose-100 rounded-full">
                  <Trash2 size={24} className="text-rose-500" />
                </div>
                <h3 className="text-xl font-bold text-gray-900 mb-2">{t("deleteTitle")}</h3>

                {deleteStep === 1 && (
                  <>
                    <p className="text-sm text-gray-500 mb-6">{t("deleteWarning")}</p>
                    {deleteError && <p className="text-xs text-rose-500 mb-4">{deleteError}</p>}
                    <div className="flex gap-3">
                      <button
                        onClick={() => setDeleteOpen(false)}
                        className="flex-1 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all"
                      >
                        {t("deleteCancel")}
                      </button>
                      <button
                        onClick={() => { setDeleteStep(2); setDeleteError(null); }}
                        className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 rounded-xl transition-all"
                      >
                        {t("deleteContinue")}
                      </button>
                    </div>
                  </>
                )}

                {deleteStep === 2 && (
                  <>
                    <p className="text-sm text-gray-500 mb-5">{t("deleteEmailStep")}</p>
                    {deleteError && <p className="text-xs text-rose-500 mb-4">{deleteError}</p>}
                    <div className="relative mb-5">
                      <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                      <input
                        type="email"
                        value={deleteEmail}
                        onChange={(e) => setDeleteEmail(e.target.value)}
                        placeholder={user?.email ?? t("deleteEmailPlaceholder")}
                        className="w-full border border-gray-200 rounded-xl py-3 pl-10 pr-4 text-sm text-gray-800 placeholder-gray-400 focus:border-rose-400 focus:ring-2 focus:ring-rose-100 outline-none transition-all"
                      />
                    </div>
                    <div className="flex gap-3">
                      <button
                        onClick={() => { setDeleteStep(1); setDeleteError(null); }}
                        disabled={deleteSendingCode}
                        className="flex-1 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all disabled:opacity-50"
                      >
                        {t("deleteBack")}
                      </button>
                      <button
                        onClick={() => void handleSendDeleteCode()}
                        disabled={deleteSendingCode}
                        className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {deleteSendingCode ? <Loader2 size={16} className="animate-spin" /> : null}
                        {t("deleteSendCode")}
                      </button>
                    </div>
                  </>
                )}

                {deleteStep === 3 && (
                  <>
                    <p className="text-sm text-gray-500 mb-5">{t("deleteCodeStep")}</p>
                    {deleteError && <p className="text-xs text-rose-500 mb-4">{deleteError}</p>}
                    <input
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      value={deleteCode}
                      onChange={(e) => setDeleteCode(e.target.value.replace(/\D/g, ""))}
                      placeholder={t("deleteCodePlaceholder")}
                      className="w-full border border-gray-200 rounded-xl py-3 px-4 text-sm text-gray-800 placeholder-gray-400 text-center tracking-[0.3em] focus:border-rose-400 focus:ring-2 focus:ring-rose-100 outline-none transition-all mb-5"
                    />
                    <div className="flex gap-3">
                      <button
                        onClick={() => { setDeleteStep(2); setDeleteError(null); }}
                        disabled={deleteSendingCode}
                        className="flex-1 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all disabled:opacity-50"
                      >
                        {t("deleteBack")}
                      </button>
                      <button
                        onClick={() => void handleVerifyDeleteCode()}
                        disabled={deleteSendingCode}
                        className="flex-1 py-3 text-sm font-semibold text-white bg-gray-900 hover:bg-gray-800 rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {deleteSendingCode ? <Loader2 size={16} className="animate-spin" /> : null}
                        {t("deleteVerifyCode")}
                      </button>
                    </div>
                  </>
                )}

                {deleteStep === 4 && (
                  <>
                    <p className="text-sm text-gray-500 mb-6">{t("deleteFinal")}</p>
                    {deleteError && <p className="text-xs text-rose-500 mb-4">{deleteError}</p>}
                    <div className="flex gap-3">
                      <button
                        onClick={() => setDeleteOpen(false)}
                        className="flex-1 py-3 text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition-all"
                      >
                        {t("deleteCancel")}
                      </button>
                      <button
                        onClick={() => void handleDeleteAccount()}
                        className="flex-1 py-3 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition-all"
                      >
                        {t("deleteConfirm")}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {confirmSignOut && <ConfirmDialog title={t("signOut")} confirmLabel={t("signOut")} cancelLabel={tc("cancel")} onClose={() => setConfirmSignOut(false)} onConfirm={handleSignOut} />}
    </>
  );
}
