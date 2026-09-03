"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import { useTranslations, useLocale } from "next-intl";
import { useRouter, usePathname, Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { routing } from "@/i18n/routing";
import {
  updateProfile, getBlockedUsers, unblockUser, deleteAccountData,
  type BlockedUser,
} from "@/lib/database";

import { clearPendingProfile } from "@/lib/profileBackup";
import { disconnectSocket } from "@/lib/socket";
import { FeedbackModal } from "@/components/FeedbackModal";
import { Loading } from "@/components/Loading";
import { getApiUrl } from "@/lib/api";
import {
  X, User, ShieldCheck, KeyRound, FileDown, Trash2, LogOut, EyeOff,
  MessageCircle, Crown, Ban, Bell, ChevronRight, Loader2, Mail, Languages, Check,
  Heart, Star, Zap, Megaphone, HelpCircle, Scale, FileText, Cookie,
  RotateCcw, Flag, UserX, Eye, Smartphone, Download, Share2, PlusSquare, CheckCircle2,
} from "lucide-react";

const DEFAULT_NOTIFICATION_PREFS: Record<string, boolean> = {
  likes: true,
  matches: true,
  messages: true,
  superLikes: true,
  boosts: true,
  promotions: true,
};

function Toggle({ on, onChange, accent = "primary" }: { on: boolean; onChange: () => void; accent?: "primary" | "emerald" }) {
  return (
    <button
      onClick={onChange}
      aria-pressed={on}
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
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 py-3 px-1 border-b border-primary/5 last:border-0 text-left transition-colors hover:bg-primary/5 rounded-lg"
    >
      <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-primary/5 text-primary rounded-lg">
        <Icon size={15} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-xs font-semibold text-primary truncate">{label}</span>
        {desc && <span className="block text-[10px] text-primary-muted truncate">{desc}</span>}
      </span>
      {right ?? <ChevronRight size={14} className="text-primary/30 shrink-0" />}
    </button>
  );
}

export default function SettingsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("settings");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { user, changePassword, signOut } = useAuth();
  const profile = useAppStore((s) => s.profile);
  const updateStore = useAppStore((s) => s.updateProfile);
  const [langOpen, setLangOpen] = useState(false);

  const switchLang = (next: string) => {
    setLangOpen(false);
    if (next === locale) return;
    router.replace(pathname, { locale: next });
  };

  // Privacy (localStorage — same keys as the profile page so both stay in sync)
  const [ghostMode, setGhostMode] = useState(false);
  const [readReceipts, setReadReceipts] = useState(true);
  const [onlineStatus, setOnlineStatus] = useState(true);
  const [distanceUnit, setDistanceUnit] = useState<"km" | "mi">("km");

  // Notifications (server-synced via profile.notificationPrefs)
  const [notifPrefs, setNotifPrefs] = useState<Record<string, boolean>>({ ...DEFAULT_NOTIFICATION_PREFS });
  const [notifSaving, setNotifSaving] = useState(false);

  // Blocked users
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [blockedLoading, setBlockedLoading] = useState(false);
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
  const [deleteSendingCode, setDeleteSendingCode] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // PWA Installation State
  interface BeforeInstallPromptEvent extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
  }

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isAppInstalled, setIsAppInstalled] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsAppInstalled(isStandalone);

    const ua = window.navigator.userAgent.toLowerCase();
    const isIosDevice = /iphone|ipad|ipod/.test(ua);
    setIsIos(isIosDevice);

    const globalPrompt = (window as unknown as { __meetzo_pwa_prompt?: BeforeInstallPromptEvent }).__meetzo_pwa_prompt;
    if (globalPrompt) setDeferredPrompt(globalPrompt);

    const handleBeforeInstallPrompt = (e: Event) => {
      // NOTE: no preventDefault() here — calling it without prompt() makes
      // Chrome log "Banner not shown" to the console on every page load.
      // Chrome shows its own native install banner instead; the custom
      // Install button below still works via deferredPrompt.prompt().
      const promptEvent = e as BeforeInstallPromptEvent;
      setDeferredPrompt(promptEvent);
      (window as unknown as { __meetzo_pwa_prompt?: BeforeInstallPromptEvent }).__meetzo_pwa_prompt = promptEvent;
    };

    const handleAppInstalled = () => {
      setIsAppInstalled(true);
      setDeferredPrompt(null);
      (window as unknown as { __meetzo_pwa_prompt?: BeforeInstallPromptEvent }).__meetzo_pwa_prompt = undefined;
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallPwa = async () => {
    if (isAppInstalled) return;

    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === "accepted") {
          setIsAppInstalled(true);
        }
        setDeferredPrompt(null);
      } catch {
        setInstallModalOpen(true);
      }
    } else {
      setInstallModalOpen(true);
    }
  };

  useEffect(() => {
    if (!open) return;
    try {
      if (localStorage.getItem("meetzo_ghost_mode") === "true") setGhostMode(true);
      if (localStorage.getItem("meetzo_read_receipts") === "false") setReadReceipts(false);
      if (localStorage.getItem("meetzo_online_status") === "false") setOnlineStatus(false);
      const unit = localStorage.getItem("meetzo_distance_unit");
      if (unit === "mi" || unit === "km") setDistanceUnit(unit);
    } catch { /* ignore */ }
    setNotifPrefs(profile?.notificationPrefs ?? { ...DEFAULT_NOTIFICATION_PREFS });
  }, [open, profile?.notificationPrefs]);

  const setLocal = (key: string, value: string) => {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  };

  const toggleGhostMode = () => {
    setGhostMode((prev) => { const next = !prev; setLocal("meetzo_ghost_mode", String(next)); return next; });
  };
  const toggleReadReceipts = () => {
    setReadReceipts((prev) => { const next = !prev; setLocal("meetzo_read_receipts", String(next)); return next; });
  };
  const toggleOnlineStatus = () => {
    setOnlineStatus((prev) => { const next = !prev; setLocal("meetzo_online_status", String(next)); return next; });
  };
  const changeDistanceUnit = (unit: "km" | "mi") => {
    setDistanceUnit(unit);
    setLocal("meetzo_distance_unit", unit);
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

  const toggleNotif = (key: string) => {
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    setNotifSaving(true);
    void updateProfile(user!.uid, { notificationPrefs: next }).finally(() => setNotifSaving(false));
    updateStore({ notificationPrefs: next });
  };

  const isPremium = profile?.planTier !== "free" && profile?.premiumStatus === "active";
  const isIncognito = !!profile?.incognito;

  const handleIncognito = () => {
    if (!isPremium) {
      router.push("/premium");
      return;
    }
    const next = !isIncognito;
    void updateProfile(user!.uid, { incognito: next });
    updateStore({ incognito: next });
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
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `meetzo-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setExportMsg({ ok: true, text: t("exportDone") });
    } catch {
      setExportMsg({ ok: false, text: t("exportFailed") });
    }
    setExporting(false);
  };

  const handleChangePassword = async () => {
    if (!pwCurrent || !pwNew) return;
    if (pwNew.length < 6) {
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
      const res = await fetch(getApiUrl("/api/otp/send"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      const res = await fetch(getApiUrl("/api/otp/verify"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: deleteEmail, code: deleteCode }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || t("deleteIncorrectCode"));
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
      // 1. Wipe all profile, matches, messages, likes, and photos from Cloudflare D1 & R2
      await deleteAccountData(user.uid);

      // 2. Remove Firebase Auth user record (client SDK first, server fallback)
      try {
        if (typeof user.delete === "function") {
          await user.delete();
        }
      } catch {
        try {
          const idToken = await user.getIdToken(true);
          await fetch(getApiUrl("/api/account/delete"), {
            method: "POST",
            headers: { Authorization: `Bearer ${idToken}` },
          });
        } catch {
          // Best effort for auth record since database is already 100% purged
        }
      }

      // 3. Clean local state and redirect to auth
      clearPendingProfile(user.uid);
      disconnectSocket();
      await signOut();
      router.push("/auth");
    } catch (err) {
      console.error("Delete account failed:", err);
      setDeleteError(t("deleteError"));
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

  const notificationRows: Array<{ key: string; icon: typeof Heart; label: string }> = [
    { key: "likes", icon: Heart, label: t("notifLikes") },
    { key: "matches", icon: MessageCircle, label: t("notifMatches") },
    { key: "messages", icon: MessageCircle, label: t("notifMessages") },
    { key: "superLikes", icon: Star, label: t("notifSuperLikes") },
    { key: "boosts", icon: Zap, label: t("notifBoosts") },
    { key: "promotions", icon: Megaphone, label: t("notifPromotions") },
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
          <button onClick={onClose} className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5 bg-primary/5 sm:bg-transparent">
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-[calc(2rem+env(safe-area-inset-bottom))] space-y-6">
          {/* Premium banner */}
          {isPremium ? (
            <div className="flex items-center gap-3 p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 to-primary/5">
              <span className="w-10 h-10 flex items-center justify-center bg-gradient-to-br from-amber-400 to-amber-600 text-white rounded-xl shadow-md shadow-amber-500/20">
                <Crown size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold text-primary">{t("premiumActive")}</p>
                <p className="text-[10px] text-primary-muted truncate">{t("premiumActiveDesc")}</p>
              </div>
              <Link href="/premium" className="text-[10px] font-bold text-amber-600 uppercase tracking-wider shrink-0">{t("manage")}</Link>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-4 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md shadow-amber-500/25">
              <span className="w-10 h-10 flex items-center justify-center bg-white/20 rounded-xl">
                <Crown size={18} />
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold">{t("premiumUpgrade")}</p>
                <p className="text-[10px] text-white/80 truncate">{t("premiumUpgradeDesc")}</p>
              </div>
              <Link href="/premium" className="text-[10px] font-bold uppercase tracking-wider shrink-0">{t("upgrade")}</Link>
            </div>
          )}

          {/* Account */}
          <section>
            <SectionTitle icon={User}>{t("account")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={User} label={t("editProfile")} desc={profile?.fullName || ""} onClick={() => { onClose(); router.push("/profile"); }} />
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
              <RowLink icon={KeyRound} label={t("changePassword")} onClick={() => setPwOpen((o) => !o)} right={pwOpen ? <ChevronRight size={14} className="text-primary/30 shrink-0 rotate-90" /> : <ChevronRight size={14} className="text-primary/30 shrink-0" />} />
              {pwOpen && (
                <div className="px-1 pb-3 space-y-2">
                  <input type="password" value={pwCurrent} onChange={(e) => setPwCurrent(e.target.value)} placeholder={t("currentPassword")} className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
                  <input type="password" value={pwNew} onChange={(e) => setPwNew(e.target.value)} placeholder={t("newPassword")} className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
                  <input type="password" value={pwConfirm} onChange={(e) => setPwConfirm(e.target.value)} placeholder={t("confirmPassword")} className="w-full rounded-xl border border-primary/20 bg-white px-3 py-2.5 text-sm text-primary focus:outline-none focus:border-primary" />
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
              <RowLink icon={FileDown} label={t("exportData")} onClick={() => void handleExportData()} right={
                exporting
                  ? <Loader2 size={14} className="animate-spin text-primary/50 shrink-0" />
                  : exportMsg
                    ? <span className={`text-[10px] font-medium shrink-0 ${exportMsg.ok ? "text-emerald-600" : "text-rose-600"}`}>{exportMsg.text}</span>
                    : <ChevronRight size={14} className="text-primary/30 shrink-0" />
              } />
              <RowLink icon={Trash2} label={t("deleteAccount")} onClick={openDeleteFlow} />
              <RowLink
                icon={LogOut}
                label={t("signOut")}
                onClick={() => (confirmSignOut ? void handleSignOut() : setConfirmSignOut(true))}
                right={signingOut
                  ? <Loader2 size={14} className="animate-spin text-primary/50 shrink-0" />
                  : confirmSignOut
                    ? <span className="text-[10px] font-bold text-rose-600 shrink-0">{t("confirm")}</span>
                    : <ChevronRight size={14} className="text-primary/30 shrink-0" />}
              />
            </div>
          </section>

          {/* Privacy */}
          <section>
            <SectionTitle icon={EyeOff}>{t("privacy")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("ghostMode")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("ghostModeDesc")}</p>
                </div>
                <Toggle on={ghostMode} onChange={toggleGhostMode} />
              </div>
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("onlineStatus")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("onlineStatusDesc")}</p>
                </div>
                <Toggle on={onlineStatus} onChange={toggleOnlineStatus} accent="emerald" />
              </div>
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("readReceipts")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("readReceiptsDesc")}</p>
                </div>
                <Toggle on={readReceipts} onChange={toggleReadReceipts} />
              </div>
              <div className="flex items-center justify-between py-3 border-b border-primary/5">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("distanceUnits")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("distanceUnitsDesc")}</p>
                </div>
                <div className="flex items-center p-1 bg-gray-100 rounded-xl shrink-0">
                  <button onClick={() => changeDistanceUnit("km")} className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${distanceUnit === "km" ? "bg-white text-primary shadow-xs" : "text-gray-500"}`}>km</button>
                  <button onClick={() => changeDistanceUnit("mi")} className={`px-3 py-1 text-xs font-semibold rounded-lg transition-all ${distanceUnit === "mi" ? "bg-white text-primary shadow-xs" : "text-gray-500"}`}>mi</button>
                </div>
              </div>
              <div className="flex items-center justify-between py-3">
                <div className="min-w-0 pr-3">
                  <h4 className="text-xs font-semibold text-primary">{t("incognito")}</h4>
                  <p className="text-[10px] text-primary-muted">{t("incognitoDesc")}</p>
                  {!isPremium && (
                    <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 bg-amber-50 text-amber-600 text-[9px] font-bold rounded-full">
                      <Crown size={9} /> {t("premiumOnly")}
                    </span>
                  )}
                </div>
                <Toggle on={isIncognito} onChange={handleIncognito} />
              </div>
            </div>

            {/* Blocked users */}
            <div className="mt-2 bg-white rounded-2xl px-3 py-1 shadow-xs">
              <button onClick={() => void loadBlocked()} className="w-full flex items-center gap-3 py-3 text-left transition-colors hover:bg-primary/5 rounded-lg">
                <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-rose-50 text-rose-500 rounded-lg">
                  <Ban size={15} />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-semibold text-primary">{t("blockedUsers")}</span>
                  <span className="block text-[10px] text-primary-muted">{blockedLoading ? t("loading") : t("blockedUsersDesc", { count: blocked.length })}</span>
                </span>
                <ChevronRight size={14} className="text-primary/30 shrink-0" />
              </button>
              {blocked.length > 0 && (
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
              {notificationRows.map((row, i) => (
                <div key={row.key} className={`flex items-center justify-between py-3 ${i < notificationRows.length - 1 ? "border-b border-primary/5" : ""}`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-8 h-8 shrink-0 flex items-center justify-center bg-primary/5 text-primary rounded-lg">
                      <row.icon size={14} />
                    </span>
                    <span className="text-xs font-semibold text-primary">{row.label}</span>
                  </div>
                  <Toggle on={notifPrefs[row.key] !== false} onChange={() => toggleNotif(row.key)} />
                </div>
              ))}
              {notifSaving && (
                <p className="flex items-center gap-1.5 pb-2 text-[10px] text-primary/40">
                  <Loader2 size={10} className="animate-spin" /> {t("saving")}
                </p>
              )}
            </div>
          </section>

          {/* App Installation (PWA) */}
          <section>
            <SectionTitle icon={Smartphone}>App Installation</SectionTitle>
            <div className="bg-white rounded-2xl p-4 shadow-xs border border-primary/5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="relative w-11 h-11 rounded-2xl overflow-hidden shadow-xs border border-primary/10 flex items-center justify-center bg-primary/5 shrink-0">
                    <Image src="/icon.png" alt="Meetzo App" width={44} height={44} className="object-contain p-0.5" priority />
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <span>Meetzo App</span>
                      {isAppInstalled && (
                        <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
                          Installed
                        </span>
                      )}
                    </h4>
                    <p className="text-[10px] text-primary-muted truncate">
                      {isAppInstalled
                        ? "You are using the installed app"
                        : "Fast 1-tap launch, full screen & offline support"}
                    </p>
                  </div>
                </div>

                {!isAppInstalled ? (
                  <button
                    onClick={() => void handleInstallPwa()}
                    className="px-3.5 py-2 bg-primary hover:bg-primary/90 active:scale-95 text-white text-xs font-bold rounded-xl transition-all shadow-xs shrink-0 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>Install</span>
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-emerald-600 flex items-center gap-1 shrink-0">
                    <CheckCircle2 size={16} />
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* Help & Legal */}
          <section>
            <SectionTitle icon={HelpCircle}>{t("helpLegal")}</SectionTitle>
            <div className="bg-white rounded-2xl px-3 py-1 shadow-xs">
              <RowLink icon={MessageCircle} label={t("feedback")} onClick={() => setFeedbackOpen(true)} />
              <RowLink icon={Scale} label={t("appeal")} onClick={() => { onClose(); router.push("/appeal"); }} />
              <RowLink icon={ShieldCheck} label={t("safety")} onClick={() => { onClose(); router.push("/safety"); }} />
              <RowLink icon={FileText} label={t("guidelines")} onClick={() => { onClose(); router.push("/guidelines"); }} />
              <RowLink icon={FileText} label={t("terms")} onClick={() => { onClose(); router.push("/terms"); }} />
              <RowLink icon={Eye} label={t("privacyPolicy")} onClick={() => { onClose(); router.push("/privacy"); }} />
              <RowLink icon={Cookie} label={t("cookies")} onClick={() => { onClose(); router.push("/cookies"); }} />
              <RowLink icon={RotateCcw} label={t("refund")} onClick={() => { onClose(); router.push("/refund"); }} />
              <RowLink icon={Flag} label={t("dataDeletion")} onClick={() => { onClose(); router.push("/data-deletion"); }} />
            </div>
          </section>

          <p className="text-center text-[10px] text-primary/30 pb-4">Meetzo · v1.0.0 (Release)</p>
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

      {/* PWA Install Instructions Modal */}
      {installModalOpen && (
        <div
          className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150"
          onClick={() => setInstallModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl border border-primary/10 animate-in zoom-in-95 duration-150 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-gray-100">
              <div className="flex items-center gap-2.5">
                <div className="relative w-9 h-9 rounded-xl overflow-hidden shadow-2xs border border-primary/10 flex items-center justify-center bg-primary/5 shrink-0">
                  <Image src="/icon.png" alt="Meetzo" width={36} height={36} className="object-contain p-0.5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-primary">Install Meetzo App</h3>
                  <p className="text-[10px] text-primary-muted">{isIos ? "iOS (Safari)" : "Android & Desktop"}</p>
                </div>
              </div>
              <button
                onClick={() => setInstallModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-primary rounded-full hover:bg-gray-100 transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {isIos ? (
              <div className="space-y-3.5">
                <p className="text-xs text-primary-muted leading-relaxed">
                  Install Meetzo on your iPhone / iPad in 3 simple steps:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-2xl">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      1
                    </div>
                    <div className="text-xs text-primary">
                      Tap the <span className="font-bold">Share</span> icon (
                      <Share2 size={12} className="inline mx-1 text-blue-500" />
                      ) in the Safari bottom bar.
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-2xl">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      2
                    </div>
                    <div className="text-xs text-primary">
                      Scroll down and tap{" "}
                      <span className="font-bold">
                        &quot;Add to Home Screen&quot;{" "}
                        <PlusSquare size={12} className="inline mx-1 text-primary" />
                      </span>
                      .
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-2xl">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      3
                    </div>
                    <div className="text-xs text-primary">
                      Tap <span className="font-bold">&quot;Add&quot;</span> at the top right corner. Done!
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3.5">
                <p className="text-xs text-primary-muted leading-relaxed">
                  Install Meetzo on your Android or Chrome browser:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-2xl">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      1
                    </div>
                    <div className="text-xs text-primary">
                      Tap the browser menu button (<span className="font-bold">⋮</span> in top right corner).
                    </div>
                  </div>

                  <div className="flex items-start gap-3 p-3 bg-gray-50 rounded-2xl">
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      2
                    </div>
                    <div className="text-xs text-primary">
                      Tap <span className="font-bold">&quot;Install App&quot;</span> or{" "}
                      <span className="font-bold">&quot;Add to Home Screen&quot;</span>.
                    </div>
                  </div>
                </div>
              </div>
            )}

            <button
              onClick={() => setInstallModalOpen(false)}
              className="mt-5 w-full py-2.5 bg-primary text-white text-xs font-bold rounded-xl hover:bg-primary/90 transition-all shadow-sm"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}