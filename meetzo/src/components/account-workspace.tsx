"use client";

import { motion, AnimatePresence } from "framer-motion";
import {
  BadgeCheck,
  Copy,
  Crown,
  ExternalLink,
  LoaderCircle,
  LogOut,
  MessageSquare,
  ScanFace,
  Settings2,
  Sparkles,
  Video,
  WalletCards,
  User,
  QrCode
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useAppAuth } from "@/components/auth-provider";
import { ProfileAvatar } from "@/components/profile-avatar";
import { getModerationBlockMessage, planCatalog } from "@/shared/meetzo-governance.mjs";
import { matchPreferenceOptions, type MatchPreference, type ProfileGender } from "@/types/profile";

type WorkspaceSection = "overview" | "identity" | "identity-qr" | "membership" | "settings";

type StoredQrSession = {
  sessionId: string;
  token: string;
  qrCodeDataUrl: string | null;
  runnerUrl: string;
};

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

const SIDEBAR_NAV = [
  { href: "/account", label: "Overview", id: "overview", icon: Sparkles },
  { href: "/account/identity", label: "Identity", id: "identity", icon: ScanFace },
  { href: "/account/membership", label: "Membership", id: "membership", icon: WalletCards },
  { href: "/account/settings", label: "Settings", id: "settings", icon: Settings2 },
] as const;

const IDENTITY_MODES = [
  { value: "instant", title: "Instant Verify", detail: "Fast photo & clip on this device.", icon: ScanFace },
  { value: "qr", title: "QR Verify", detail: "Generate a QR to continue on phone.", icon: QrCode },
] as const;

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function formatAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : "Authentication failed.";
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";

  if (code === "auth/invalid-credential" || message.includes("auth/invalid-credential")) {
    return "The email or password is incorrect.";
  }
  if (code === "auth/email-already-in-use" || message.includes("auth/email-already-in-use")) {
    return "This email address is already in use.";
  }
  if (code === "auth/weak-password" || message.includes("auth/weak-password")) {
    return "Choose a stronger password with at least 6 characters.";
  }
  return message;
}

async function loadRazorpayCheckout() {
  if (typeof window === "undefined") {
    throw new Error("Razorpay checkout only runs in the browser.");
  }
  if (window.Razorpay) return window.Razorpay;

  await new Promise<void>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout="true"]');
    if (existingScript) {
      existingScript.addEventListener("load", () => resolve(), { once: true });
      existingScript.addEventListener("error", () => reject(new Error("Unable to load Razorpay checkout.")), {
        once: true,
      });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.dataset.razorpayCheckout = "true";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Unable to load Razorpay checkout."));
    document.body.appendChild(script);
  });

  if (!window.Razorpay) throw new Error("Razorpay checkout is unavailable.");
  return window.Razorpay;
}

function makeRunnerUrl(sessionId: string, token: string) {
  return `/verify/${sessionId}/photo?token=${encodeURIComponent(token)}`;
}

// -------------------------------------------------------------
// MAIN WORKSPACE COMPONENT
// -------------------------------------------------------------
export function AccountWorkspace({ section }: { section: WorkspaceSection }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, loading, isConfigured, register, signIn, resetPassword, signOutUser, refreshProfile, updateUserProfile } = useAppAuth();

  // AUTH STATE
  const [authMode, setAuthMode] = useState<"signin" | "register">("register");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);
  
  // WORKSPACE STATE
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [selectedGender, setSelectedGender] = useState<ProfileGender | "">("");
  const [verificationMode, setVerificationMode] = useState<"instant" | "qr">("instant");
  const [identityMessage, setIdentityMessage] = useState<string | null>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [startingVerification, setStartingVerification] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState<string | null>(null);
  const [editableName, setEditableName] = useState("");
  const [editableMatchPreference, setEditableMatchPreference] = useState<MatchPreference>("everyone");
  
  // BILLING & QR STATE
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingPlanId, setBillingPlanId] = useState<"premium_monthly" | "premium_yearly" | null>(null);
  const [qrSession, setQrSession] = useState<StoredQrSession | null>(null);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const profileStorageKey = user ? `meetzo:identity-qr:${user.uid}` : null;

  useEffect(() => {
    if (!profile) return;
    setSelectedGender(profile.gender ?? "");
    setEditableName(profile.fullName);
    setEditableMatchPreference(profile.canUseGenderFilter ? profile.matchPreference : "everyone");
  }, [profile]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const syncKey = `meetzo:verification-sync:${user.uid}`;

    const refreshFromVerification = () => {
      if (typeof window === "undefined") {
        return;
      }

      const raw = window.localStorage.getItem(syncKey);

      if (!raw) {
        return;
      }

      void refreshProfile();
    };

    refreshFromVerification();
    window.addEventListener("focus", refreshFromVerification);
    window.addEventListener("storage", refreshFromVerification);

    return () => {
      window.removeEventListener("focus", refreshFromVerification);
      window.removeEventListener("storage", refreshFromVerification);
    };
  }, [refreshProfile, user]);

  useEffect(() => {
    if (typeof window === "undefined" || !profileStorageKey) return;
    const raw = window.localStorage.getItem(profileStorageKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as StoredQrSession;
      if (parsed?.sessionId && parsed?.token && parsed?.runnerUrl) {
        setQrSession(parsed);
      }
    } catch {
      // ignore
    }
  }, [profileStorageKey]);

  useEffect(() => {
    if (typeof window === "undefined" || !profileStorageKey) return;
    if (!qrSession) {
      window.localStorage.removeItem(profileStorageKey);
      return;
    }
    window.localStorage.setItem(profileStorageKey, JSON.stringify(qrSession));
  }, [profileStorageKey, qrSession]);

  useEffect(() => {
    if (!user || section !== "identity-qr") return;
    const sessionId = searchParams.get("sessionId");
    const token = searchParams.get("token");
    if (!sessionId || !token) return;

    const interval = window.setInterval(async () => {
      try {
        const response = await fetch(
          `/api/verification/session?sessionId=${encodeURIComponent(sessionId)}&token=${encodeURIComponent(token)}`,
          { cache: "no-store" }
        );
        const data = (await response.json().catch(() => null)) as { session?: { status?: string; resultMessage?: string; failureReason?: string } } | null;
        if (!response.ok || !data?.session) return;

        if (data.session.status === "verified") {
          setQrStatus(data.session.resultMessage || "Verification completed.");
          setQrError(null);
          setQrSession(null);
          void refreshProfile();
        } else if (data.session.status === "failed" || data.session.status === "expired") {
          setQrError(data.session.failureReason || "Verification did not complete.");
          setQrStatus(null);
          setQrSession(null);
          void refreshProfile();
        }
      } catch {}
    }, 3500);

    return () => window.clearInterval(interval);
  }, [refreshProfile, searchParams, section, user]);

  useEffect(() => {
    if (section !== "membership") {
      return;
    }

    void loadRazorpayCheckout().catch(() => undefined);
  }, [section]);

  const moderationMessage = useMemo(() => {
    if (!profile) return null;
    return getModerationBlockMessage({
      moderationStatus: profile.moderationStatus,
      moderationSummary: profile.moderationSummary,
    });
  }, [profile]);

  // ACTION HANDLERS
  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittingAuth(true);
    setAuthError(null);
    setAuthMessage(null);
    try {
      if (authMode === "register") {
        await register({ fullName: fullName.trim(), email: email.trim().toLowerCase(), password });
      } else {
        await signIn({ email: email.trim().toLowerCase(), password });
      }
      setPassword("");
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSubmittingAuth(false);
    }
  }

  async function handleForgotPassword() {
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedEmail) {
      setAuthError("Enter your email address first, then use forgot password.");
      setAuthMessage(null);
      return;
    }

    setSubmittingAuth(true);
    setAuthError(null);
    setAuthMessage(null);

    try {
      await resetPassword(trimmedEmail);
      setAuthMessage("Password reset email sent. Check your inbox and spam folder.");
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSubmittingAuth(false);
    }
  }

  async function handleSaveSettings() {
    if (!profile) return;
    setSavingSettings(true);
    setSettingsMessage(null);
    try {
      await updateUserProfile({
        fullName: editableName.trim(),
        matchPreference: profile.canUseGenderFilter ? editableMatchPreference : "everyone",
      });
      setSettingsMessage("Settings successfully saved.");
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : "Settings could not be saved.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function startIdentityFlow() {
    if (!user || !profile) return;
    if (!selectedGender) {
      setIdentityError("Please select a gender profile before continuing.");
      setIdentityMessage(null);
      return;
    }
    setStartingVerification(true);
    setIdentityError(null);
    setIdentityMessage("Preparing secure workspace...");

    try {
      await updateUserProfile({ gender: selectedGender });
      const response = await fetch("/api/verification/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          uid: user.uid,
          requestedGender: selectedGender,
          startedFrom: verificationMode === "qr" ? "account_qr" : "account_instant",
        }),
      });

      const data = (await response.json().catch(() => null)) as
        | { error?: string; session?: { id?: string; token?: string }; qrCodeDataUrl?: string | null }
        | null;
      if (!response.ok || !data?.session?.id || !data.session.token) {
        throw new Error(data?.error || "Verification session could not be created.");
      }

      const runnerUrl = makeRunnerUrl(data.session.id, data.session.token);
      if (verificationMode === "qr") {
        setQrSession({
          sessionId: data.session.id,
          token: data.session.token,
          qrCodeDataUrl: data.qrCodeDataUrl ?? null,
          runnerUrl,
        });
        router.push(`/account/identity/qr?sessionId=${encodeURIComponent(data.session.id)}&token=${encodeURIComponent(data.session.token)}`);
      } else {
        router.push(runnerUrl);
      }
    } catch (error) {
      setIdentityError(error instanceof Error ? error.message : "Verification could not be started.");
      setIdentityMessage(null);
    } finally {
      setStartingVerification(false);
    }
  }

  async function startPremiumCheckout(planId: "premium_monthly" | "premium_yearly") {
    if (!user || !profile) return;
    setBillingPlanId(planId);
    setBillingError(null);
    setBillingMessage(null);

    try {
      const RazorpayCheckout = await loadRazorpayCheckout();
      const orderResponse = await fetch("/api/billing/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: user.uid, planId }),
      });
      const orderData = (await orderResponse.json().catch(() => null)) as
        | { error?: string; order?: { id?: string; amount?: number; currency?: string }; keyId?: string; plan?: { description?: string } }
        | null;

      if (!orderResponse.ok || !orderData?.order || !orderData.keyId) {
        throw new Error(orderData?.error || "Unable to start secure checkout.");
      }

      const razorpay = new RazorpayCheckout({
        key: orderData.keyId,
        amount: orderData.order.amount,
        currency: orderData.order.currency,
        order_id: orderData.order.id,
        name: "Meetzo Premium",
        description: orderData.plan?.description ?? "Premium membership",
        prefill: {
          name: profile.fullName || user.displayName || "",
          email: user.email ?? profile.email ?? "",
        },
        theme: { color: "#E94560" },
        modal: { ondismiss: () => setBillingPlanId(null) },
        handler: async (paymentResponse: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const verifyResponse = await fetch("/api/billing/verify-payment", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ uid: user.uid, ...paymentResponse }),
            });
            const verifyData = (await verifyResponse.json().catch(() => null)) as { error?: string; message?: string } | null;
            if (!verifyResponse.ok) throw new Error(verifyData?.error || "Payment verification failed.");
            await refreshProfile();
            setBillingMessage(verifyData?.message || "Premium strictly activated. Enjoy!");
          } catch (error) {
            setBillingError(error instanceof Error ? error.message : "Payment verification failed.");
          } finally {
            setBillingPlanId(null);
          }
        },
      });
      razorpay.open();
    } catch (error) {
      setBillingError(
        error instanceof Error
          ? error.message
          : "Unable to initiate payment portal. Check the Razorpay key setup and site security rules.",
      );
      setBillingPlanId(null);
    }
  }

  async function copyRunnerLink() {
    if (!qrSession?.runnerUrl) return;
    try {
      await navigator.clipboard.writeText(new URL(qrSession.runnerUrl, window.location.origin).toString());
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    window.setTimeout(() => setCopyState("idle"), 1600);
  }

  // -----------------------------------------------------------
  // AUTH PORTAL (Unauthenticated State)
  // -----------------------------------------------------------
  if (!isConfigured) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center p-6">
        <div className="rounded-3xl border border-border bg-surface-1 p-8 text-center ">
           <h1 className="text-xl font-semibold text-foreground">Missing Configuration</h1>
           <p className="mt-2 text-muted">Add valid Firebase credentials to `.env.local` to continue.</p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[80vh] items-center justify-center p-6">
        <LoaderCircle className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user || !profile) {
    return (
      <div className="flex min-h-[80vh] flex-col items-center justify-center px-4 py-12">
        <motion.div 
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md overflow-hidden rounded-[2.5rem] border border-border bg-surface-1  shadow-2xl"
        >
          <div className="p-8 pb-6">
            <div className="mb-8 flex justify-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/20 text-primary shadow-[0_0_30px_rgba(233,69,96,0.2)]">
                <User className="h-8 w-8" />
              </div>
            </div>
            <h1 className="text-center font-heading text-2xl font-semibold text-foreground">
              {authMode === "register" ? "Create an Account" : "Welcome Back"}
            </h1>
            <p className="mt-2 text-center text-sm text-muted">
              {authMode === "register" ? "Join Meetzo to unlock global matched chat." : "Sign into your existing Meetzo hub."}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4 px-8 pb-8">
            {authMode === "register" && (
              <div>
                <input
                  type="text"
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-2xl border border-border bg-surface-2 px-5 py-4 text-sm text-foreground placeholder-muted outline-none transition focus:border-primary focus:bg-surface-1"
                />
              </div>
            )}
            <div>
              <input
                type="email"
                placeholder="Email Address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-2xl border border-border bg-surface-2 px-5 py-4 text-sm text-foreground placeholder-muted outline-none transition focus:border-primary focus:bg-surface-1"
              />
            </div>
            <div>
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-2xl border border-border bg-surface-2 px-5 py-4 text-sm text-foreground placeholder-muted outline-none transition focus:border-primary focus:bg-surface-1"
              />
            </div>

            {authError && <p className="rounded-xl bg-red-500/10 p-3 text-center text-sm font-medium text-red-400">{authError}</p>}
            {authMessage && <p className="rounded-xl bg-emerald-500/10 p-3 text-center text-sm font-medium text-emerald-500">{authMessage}</p>}
            
            <button
              type="submit"
              disabled={submittingAuth}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-5 py-4 text-sm font-semibold text-foreground transition hover:bg-primary/80 disabled:opacity-50"
            >
              {submittingAuth && <LoaderCircle className="h-4 w-4 animate-spin" />}
              {authMode === "register" ? "Create Account" : "Sign In securely"}
            </button>

            <button
              type="button"
              onClick={() => setAuthMode(authMode === "register" ? "signin" : "register")}
              className="mt-2 w-full text-center text-sm font-medium text-muted hover:text-foreground"
            >
              {authMode === "register" ? "Already have an account? Sign in" : "New to Meetzo? Create account"}
            </button>
            {authMode === "signin" ? (
              <button
                type="button"
                onClick={handleForgotPassword}
                disabled={submittingAuth}
                className="w-full text-center text-sm font-medium text-primary hover:text-primary/80 disabled:opacity-50"
              >
                Forgot password?
              </button>
            ) : null}
          </form>
        </motion.div>
      </div>
    );
  }

  // -----------------------------------------------------------
  // AUTHENTICATED DASHBOARD (New Architecture)
  // -----------------------------------------------------------
  const readinessScore = [profile.fullName.trim(), profile.gender, profile.isVerified, profile.premiumStatus === "active"].filter(Boolean).length * 25;
  const activeTabId = section === "identity-qr" ? "identity" : section;
  const sessionId = searchParams.get("sessionId") || qrSession?.sessionId || "";
  const token = searchParams.get("token") || qrSession?.token || "";
  const runnerUrl = sessionId && token ? makeRunnerUrl(sessionId, token) : qrSession?.runnerUrl || "";

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-6 lg:flex-row lg:p-8">
      
      {/* LEFT SIDEBAR NAVIGATION */}
      <aside className="shrink-0 lg:w-64">
        <div className="sticky top-24 flex flex-col gap-6">
           <div className="flex items-center gap-4 rounded-3xl border border-border bg-surface-1 p-5  shadow-xl">
             <ProfileAvatar src={profile.avatarUrl} alt="Avatar" className="h-12 w-12 border-2 border-primary/30 shadow-lg" />
             <div className="min-w-0 flex-1">
               <h2 className="truncate font-heading text-lg font-bold text-foreground">{profile.fullName || "User"}</h2>
               <div className={cn(
                 "mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                 profile.isVerified ? "bg-emerald-500/10 text-emerald-400" : "bg-amber-500/10 text-amber-500"
               )}>
                 {profile.isVerified ? "Verified" : profile.verificationStatus === "failed" ? "Not verified" : "Pending"}
               </div>
             </div>
           </div>

           <nav className="flex flex-row gap-2 overflow-x-auto rounded-3xl border border-border bg-surface-1 p-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:flex-col lg:overflow-visible">
              {SIDEBAR_NAV.map((tab) => {
                const Icon = tab.icon;
                const active = activeTabId === tab.id;
                return (
                  <Link
                    key={tab.id}
                    href={tab.href}
                    className="relative flex items-center gap-3 rounded-2xl px-4 py-3 text-sm font-medium transition-colors"
                  >
                    {active && (
                       <motion.div 
                         layoutId="active-sidebar-tab"
                         className="absolute inset-0 rounded-2xl bg-primary/15 shadow-[0_0_15px_rgba(233,69,96,0.15)]"
                         initial={false}
                         transition={{ type: "spring", stiffness: 300, damping: 30 }}
                       />
                    )}
                    <Icon className={cn("relative z-10 h-5 w-5", active ? "text-primary" : "text-muted")} />
                    <span className={cn("relative z-10 whitespace-nowrap", active ? "text-foreground font-bold" : "text-muted hover:text-foreground")}>
                      {tab.label}
                    </span>
                  </Link>
                );
              })}
           </nav>

           <div className="hidden lg:block">
             <button
                onClick={() => confirmSignOut ? signOutUser() : setConfirmSignOut(true)}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-border bg-surface-1 px-4 py-3 text-sm font-medium text-muted transition hover:bg-red-500/10 hover:text-red-400"
              >
                <LogOut className="h-4 w-4" />
                {confirmSignOut ? "Click again to confirm" : "Sign Out"}
              </button>
           </div>
        </div>
      </aside>

      {/* DYNAMIC CONTENT AREA */}
      <main className="min-w-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={section}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.2 }}
            className="flex flex-col gap-6"
          >
            {/* OVERVIEW SECTION */}
            {section === "overview" && (
              <>
                <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                   <div className="rounded-3xl border border-border bg-surface-1 p-5 ">
                     <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-cyan/20 text-secondary">
                       <ScanFace className="h-5 w-5" />
                     </div>
                     <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Identity</p>
                     <p className="mt-1 text-xl font-bold text-foreground">{profile.isVerified ? "Verified" : profile.verificationStatus === "failed" ? "Retry needed" : "Pending"}</p>
                   </div>
                   <div className="rounded-3xl border border-border bg-surface-1 p-5 ">
                     <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-500">
                       <Crown className="h-5 w-5" />
                     </div>
                     <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Plan Status</p>
                     <p className="mt-1 text-xl font-bold text-foreground">{profile.planTier === "free" ? "Free Tier" : "Premium"}</p>
                   </div>
                   <div className="col-span-2 rounded-3xl border border-border bg-surface-1 p-5  md:col-span-1">
                     <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400">
                       <BadgeCheck className="h-5 w-5" />
                     </div>
                     <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Profile Score</p>
                     <p className="mt-1 text-xl font-bold text-foreground">{readinessScore}% Complete</p>
                   </div>
                </div>

                {profile.moderationStatus !== "clear" && (
                  <div className="rounded-3xl border border-red-500/20 bg-red-500/10 p-6 sm:p-8">
                    <h3 className="font-heading text-xl font-bold text-red-400">Moderation Action Required</h3>
                    <p className="mt-2 text-sm text-red-300">
                      Your account has been flagged by our moderation team. You cannot join chats until this is resolved.
                    </p>
                  </div>
                )}

                <div className="rounded-3xl border border-border bg-surface-1 p-6  sm:p-8">
                  <h3 className="font-heading text-xl font-bold text-foreground">Enter Matchmaking</h3>
                  <p className="mt-2 text-sm text-muted">Interact with users globally through our secure real-time nodes.</p>
                  
                  <div className="mt-6 grid gap-4 md:grid-cols-2">
                    <Link href="/chat/text" className="group relative overflow-hidden rounded-2xl border border-border bg-surface-1 p-6 transition-all hover:border-primary/50 hover:shadow-[0_0_30px_rgba(233,69,96,0.1)]">
                      <div className="absolute right-0 top-0 -mr-4 -mt-4 h-24 w-24 rounded-full bg-brand-cyan/10 blur-2xl transition-all group-hover:bg-brand-cyan/20" />
                      <MessageSquare className="h-8 w-8 text-secondary" />
                      <p className="mt-4 text-lg font-bold text-foreground">Text Chat</p>
                      <p className="mt-2 text-sm text-muted">Private, instant messaging with verified & pending lanes.</p>
                    </Link>
                    <Link href="/chat/video" className="group relative overflow-hidden rounded-2xl border border-border bg-surface-1 p-6 transition-all hover:border-primary/50 hover:shadow-[0_0_30px_rgba(233,69,96,0.1)]">
                       <div className="absolute right-0 top-0 -mr-4 -mt-4 h-24 w-24 rounded-full bg-primary/10 blur-2xl transition-all group-hover:bg-primary/20" />
                       <Video className="h-8 w-8 text-primary" />
                       <p className="mt-4 text-lg font-bold text-foreground">Video Chat</p>
                       <p className="mt-2 text-sm text-muted">Face-to-face secure connections exclusively for members.</p>
                    </Link>
                  </div>
                </div>
                {moderationMessage && (
                  <div className="rounded-2xl bg-red-500/10 p-5 border border-red-500/20">
                     <p className="font-semibold text-red-500">Moderation Alert</p>
                     <p className="mt-1 text-sm text-red-400">{moderationMessage}</p>
                  </div>
                )}
              </>
            )}

            {/* IDENTITY SECTION */}
            {section === "identity" && (
              <div className="rounded-3xl border border-border bg-surface-1 p-6  sm:p-8">
                 <h2 className="font-heading text-2xl font-bold text-foreground">Secure Identity Setup</h2>
                 <p className="mt-2 text-sm text-muted">
                   {profile.isVerified
                     ? "Your identity is already approved. Verified lanes are now active on this account."
                     : "We require verification to keep the platform free of bots. Pick a flow below."}
                 </p>
                 
                 <div className="mt-8 space-y-6">
                    {profile.isVerified ? (
                      <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-5">
                        <div className="flex items-start gap-3">
                          <BadgeCheck className="mt-0.5 h-5 w-5 text-emerald-500" />
                          <div>
                            <p className="font-semibold text-foreground">Verified account active</p>
                            <p className="mt-1 text-sm text-muted">
                              Pending-only identity prompts are hidden now. You will stay inside the verified lane for matching.
                            </p>
                            <p className="mt-3 text-xs uppercase tracking-[0.18em] text-emerald-500">
                              {profile.verificationCompletedAt ? `Completed ${new Date(profile.verificationCompletedAt).toLocaleString()}` : "Verification synced"}
                            </p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="text-sm font-bold text-foreground uppercase tracking-wider">Target Identity</label>
                          <select
                            value={selectedGender}
                            onChange={(e) => setSelectedGender((e.target.value || "") as ProfileGender | "")}
                            className="mt-3 block w-full rounded-2xl border border-border bg-surface-1 px-5 py-4 text-sm text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-brand-pink"
                          >
                             <option className="bg-surface-1 text-foreground" value="">Select gender profile...</option>
                             <option className="bg-surface-1 text-foreground" value="man">Man</option>
                             <option className="bg-surface-1 text-foreground" value="woman">Woman</option>
                             <option className="bg-surface-1 text-foreground" value="non_binary">Non-binary</option>
                             <option className="bg-surface-1 text-foreground" value="prefer_not_to_say">Prefer not to say</option>
                          </select>
                        </div>

                        <div className="grid gap-4 md:grid-cols-2">
                           {IDENTITY_MODES.map((mode) => {
                             const active = verificationMode === mode.value;
                             const Icon = mode.icon;
                             return (
                               <button
                                 key={mode.value}
                                 onClick={() => setVerificationMode(mode.value)}
                                 className={cn(
                                   "relative overflow-hidden rounded-2xl border p-5 text-left transition-all",
                                   active ? "border-primary bg-primary/10 shadow-[0_0_20px_rgba(233,69,96,0.15)]" : "border-border bg-surface-1 hover:border-border/80"
                                 )}
                               >
                                 <Icon className={cn("h-6 w-6", active ? "text-primary" : "text-muted")} />
                                 <p className={cn("mt-4 font-bold", active ? "text-foreground" : "text-foreground/80")}>{mode.title}</p>
                                 <p className="mt-2 text-sm text-muted">{mode.detail}</p>
                               </button>
                             );
                           })}
                        </div>

                        {profile.verificationStatus === "failed" ? (
                          <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-4 text-sm text-amber-600">
                            Last review was not accepted. Start a fresh verification to unlock verified matching.
                          </div>
                        ) : null}

                        {identityError && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm font-medium text-red-500">{identityError}</p>}
                        {identityMessage && <p className="text-sm font-medium text-secondary">{identityMessage}</p>}

                        <button
                          onClick={startIdentityFlow}
                          disabled={startingVerification || !selectedGender || profile.moderationStatus !== "clear"}
                          className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-6 py-4 font-bold text-foreground transition hover:bg-primary/80 disabled:opacity-50"
                        >
                          {startingVerification ? <LoaderCircle className="h-5 w-5 animate-spin" /> : null}
                          Launch Verification Engine
                        </button>
                      </>
                    )}
                 </div>
              </div>
            )}

            {/* IDENTITY QR SECTION */}
            {section === "identity-qr" && (
              <div className="rounded-3xl border border-border bg-surface-1 p-6  sm:p-8">
                 <h2 className="font-heading text-2xl font-bold text-foreground">QR Sync Active</h2>
                 <p className="mt-2 text-sm text-muted">Scan the QR with your mobile device to complete verification.</p>

                 <div className="mt-8 grid gap-8 md:grid-cols-[auto_1fr]">
                    <div className="flex h-64 w-64 items-center justify-center rounded-3xl border border-border bg-white p-4 shadow-2xl">
                      {qrSession?.qrCodeDataUrl ? (
                         <Image src={qrSession.qrCodeDataUrl} alt="QR Code" width={240} height={240} className="rounded-xl" unoptimized />
                      ) : (
                         <LoaderCircle className="h-8 w-8 animate-spin text-slate-800" />
                      )}
                    </div>
                    
                    <div className="space-y-4">
                      <div className="rounded-2xl border border-border bg-surface-1 p-5">
                         <p className="text-xs font-bold uppercase tracking-wider text-muted">Live Sync Status</p>
                         <p className="mt-2 text-sm text-secondary">{qrStatus || "Awaiting connection from mobile..."}</p>
                         {qrError && <p className="mt-2 text-sm text-red-400">{qrError}</p>}
                      </div>

                      <div className="flex gap-3">
                         <button
                           onClick={() => runnerUrl && window.open(runnerUrl, "_blank")}
                           disabled={!runnerUrl}
                           className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-foreground transition hover:bg-primary/80 disabled:opacity-50"
                         >
                           <ExternalLink className="h-4 w-4" /> Open Link
                         </button>
                         <button
                           onClick={copyRunnerLink}
                           disabled={!runnerUrl}
                           className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-surface-1 px-5 py-3 text-sm font-bold text-foreground transition hover:bg-slate-800 disabled:opacity-50"
                         >
                           <Copy className="h-4 w-4" /> {copyState === "copied" ? "Copied!" : "Copy"}
                         </button>
                      </div>
                    </div>
                 </div>
              </div>
            )}

            {/* MEMBERSHIP SECTION */}
            {section === "membership" && (
              <div className="space-y-6">
                 <div className="rounded-3xl border border-border bg-surface-1 p-6  sm:p-8">
                   <div className="flex items-center gap-4">
                     <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-amber-500 to-yellow-300 shadow-lg shadow-amber-500/20">
                       <Crown className="h-6 w-6 text-amber-950" />
                     </div>
                     <div>
                       <h2 className="font-heading text-2xl font-bold text-foreground">Premium Access</h2>
                       <p className="text-sm text-muted">Unlock advanced gender filters and zero-wait queues.</p>
                     </div>
                   </div>
                 </div>

                 <div className="grid gap-6 md:grid-cols-2">
                    {[planCatalog.premium_monthly, planCatalog.premium_yearly].map((plan) => {
                      const planId = plan.id as "premium_monthly" | "premium_yearly";
                      const isBusy = billingPlanId === planId;
                      return (
                         <div key={plan.id} className="flex flex-col rounded-3xl border border-border bg-surface-1 p-6 shadow-xl transition hover:border-amber-500/50 hover:shadow-[0_0_30px_rgba(245,158,11,0.1)]">
                           <h3 className="text-lg font-bold text-foreground">{plan.label}</h3>
                           <p className="mt-4 text-3xl font-extrabold text-primary">{plan.priceLabel}</p>
                           <p className="mt-4 min-h-[48px] text-sm leading-relaxed text-muted">{plan.description}</p>
                           
                           <div className="mt-auto pt-8">
                             <button
                               onClick={() => startPremiumCheckout(planId)}
                               disabled={isBusy}
                               className="w-full rounded-2xl bg-white px-6 py-4 font-bold text-slate-900 transition hover:bg-white/90 disabled:opacity-50"
                             >
                               {isBusy ? "Processing Secure Checkout..." : `Subscribe ${plan.shortLabel}`}
                             </button>
                           </div>
                         </div>
                      );
                    })}
                 </div>

                 {billingMessage && <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-5 text-emerald-400">{billingMessage}</div>}
                 {billingError && <div className="rounded-2xl border border-red-500/20 bg-red-500/10 p-5 text-red-400">{billingError}</div>}
              </div>
            )}

            {/* SETTINGS SECTION */}
            {section === "settings" && (
              <div className="rounded-3xl border border-border bg-surface-1 p-6  sm:p-8">
                 <h2 className="font-heading text-2xl font-bold text-foreground">Account Settings</h2>
                 <p className="mt-2 text-sm text-muted">Manage your profile details and private matching filters.</p>
                 
                 <div className="mt-8 space-y-6">
                    <div>
                      <label className="text-xs font-bold text-muted uppercase tracking-wider">Display Name</label>
                      <input
                        type="text"
                        value={editableName}
                        onChange={(e) => setEditableName(e.target.value)}
                        className="mt-3 w-full rounded-2xl border border-border bg-surface-1 px-5 py-4 text-sm text-foreground outline-none focus:border-primary"
                      />
                    </div>
                    
                    <div>
                      <div className="flex items-center justify-between">
                         <label className="text-xs font-bold text-muted uppercase tracking-wider">Target Match Preference</label>
                         {!profile.canUseGenderFilter && <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-500">Premium Only</span>}
                      </div>
                      <select
                        value={profile.canUseGenderFilter ? editableMatchPreference : "everyone"}
                        onChange={(e) => setEditableMatchPreference(e.target.value as MatchPreference)}
                        disabled={!profile.canUseGenderFilter}
                        className="mt-3 w-full rounded-2xl border border-border bg-surface-1 px-5 py-4 text-sm text-foreground outline-none disabled:opacity-50"
                      >
                         {matchPreferenceOptions.map((opt) => (
                           <option className="bg-surface-1" key={opt.value} value={opt.value}>{opt.label}</option>
                         ))}
                      </select>
                    </div>

                    {settingsMessage && <p className="text-sm font-medium text-secondary">{settingsMessage}</p>}

                    <button
                      onClick={handleSaveSettings}
                      disabled={savingSettings}
                      className="mt-2 inline-flex items-center gap-2 rounded-2xl bg-primary px-6 py-4 text-sm font-bold text-foreground transition hover:bg-primary/80 disabled:opacity-50"
                    >
                      {savingSettings && <LoaderCircle className="h-4 w-4 animate-spin" />} Save Configuration
                    </button>
                 </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

    </div>
  );
}
