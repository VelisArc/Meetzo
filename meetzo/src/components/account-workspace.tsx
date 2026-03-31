"use client";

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
  ShieldCheck,
  Sparkles,
  Video,
  WalletCards,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";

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

const workspaceTabs = [
  { href: "/account", label: "Overview", id: "overview", icon: Sparkles },
  { href: "/account/identity", label: "Identity", id: "identity", icon: ScanFace },
  { href: "/account/membership", label: "Membership", id: "membership", icon: WalletCards },
  { href: "/account/settings", label: "Settings", id: "settings", icon: Settings2 },
] as const;

const identityModes = [
  { value: "instant", title: "Instant verify", detail: "Photo page, clip page, then result page on this device." },
  { value: "qr", title: "QR verify", detail: "Generate a QR and continue the same flow on another device." },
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

  if (window.Razorpay) {
    return window.Razorpay;
  }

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

  if (!window.Razorpay) {
    throw new Error("Razorpay checkout is unavailable.");
  }

  return window.Razorpay;
}

function Surface({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("border border-black/10 bg-white shadow-[0_20px_60px_rgba(15,23,42,0.05)]", className)}>{children}</section>;
}

function StatusChip({ verified }: { verified: boolean }) {
  return verified ? (
    <div className="inline-flex items-center gap-1.5 border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">
      <BadgeCheck className="h-3.5 w-3.5" />
      Verified
    </div>
  ) : (
    <div className="inline-flex items-center gap-1.5 border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-700">
      <ShieldCheck className="h-3.5 w-3.5" />
      Pending
    </div>
  );
}

function makeRunnerUrl(sessionId: string, token: string) {
  return `/verify/${sessionId}/photo?token=${encodeURIComponent(token)}`;
}

export function AccountWorkspace({ section }: { section: WorkspaceSection }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, profile, loading, isConfigured, register, signIn, signOutUser, refreshProfile, updateUserProfile } =
    useAppAuth();

  const [authMode, setAuthMode] = useState<"signin" | "register">("register");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submittingAuth, setSubmittingAuth] = useState(false);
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
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingPlanId, setBillingPlanId] = useState<"premium_monthly" | "premium_yearly" | null>(null);
  const [qrSession, setQrSession] = useState<StoredQrSession | null>(null);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");

  const profileStorageKey = user ? `meetzo:identity-qr:${user.uid}` : null;

  useEffect(() => {
    if (!profile) {
      return;
    }

    setSelectedGender(profile.gender ?? "");
    setEditableName(profile.fullName);
    setEditableMatchPreference(profile.canUseGenderFilter ? profile.matchPreference : "everyone");
  }, [profile]);

  useEffect(() => {
    if (typeof window === "undefined" || !profileStorageKey) {
      return;
    }

    const raw = window.localStorage.getItem(profileStorageKey);

    if (!raw) {
      return;
    }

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
    if (typeof window === "undefined" || !profileStorageKey) {
      return;
    }

    if (!qrSession) {
      window.localStorage.removeItem(profileStorageKey);
      return;
    }

    window.localStorage.setItem(profileStorageKey, JSON.stringify(qrSession));
  }, [profileStorageKey, qrSession]);

  useEffect(() => {
    if (!user || section !== "identity-qr") {
      return;
    }

    const sessionId = searchParams.get("sessionId");
    const token = searchParams.get("token");

    if (!sessionId || !token) {
      return;
    }

    const interval = window.setInterval(async () => {
      try {
        const response = await fetch(
          `/api/verification/session?sessionId=${encodeURIComponent(sessionId)}&uid=${encodeURIComponent(user.uid)}`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => null)) as
          | {
              session?: { status?: string; resultMessage?: string | null; failureReason?: string | null };
            }
          | null;

        if (!response.ok || !data?.session) {
          return;
        }

        if (data.session.status === "verified") {
          setQrStatus(data.session.resultMessage || "Verification completed on the other device.");
          setQrError(null);
          void refreshProfile();
        } else if (data.session.status === "failed" || data.session.status === "expired") {
          setQrError(data.session.failureReason || "Verification did not complete.");
          setQrStatus(null);
          void refreshProfile();
        }
      } catch {
        // ignore polling failures
      }
    }, 3500);

    return () => window.clearInterval(interval);
  }, [refreshProfile, searchParams, section, user]);

  const moderationMessage = useMemo(() => {
    if (!profile) {
      return null;
    }

    return getModerationBlockMessage({
      moderationStatus: profile.moderationStatus,
      moderationSummary: profile.moderationSummary,
    });
  }, [profile]);

  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmittingAuth(true);
    setAuthError(null);

    try {
      if (authMode === "register") {
        await register({
          fullName: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
        });
      } else {
        await signIn({
          email: email.trim().toLowerCase(),
          password,
        });
      }

      setPassword("");
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSubmittingAuth(false);
    }
  }

  async function handleSaveSettings() {
    if (!profile) {
      return;
    }

    setSavingSettings(true);
    setSettingsMessage(null);

    try {
      await updateUserProfile({
        fullName: editableName.trim(),
        matchPreference: profile.canUseGenderFilter ? editableMatchPreference : "everyone",
      });
      setSettingsMessage("Settings saved.");
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : "Settings could not be saved.");
    } finally {
      setSavingSettings(false);
    }
  }

  async function startIdentityFlow() {
    if (!user || !profile) {
      return;
    }

    if (!selectedGender) {
      setIdentityError("Select a profile gender before continuing.");
      setIdentityMessage(null);
      return;
    }

    setStartingVerification(true);
    setIdentityError(null);
    setIdentityMessage("Verification workspace preparing...");

    try {
      await updateUserProfile({ gender: selectedGender });

      const response = await fetch("/api/verification/session", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        cache: "no-store",
        body: JSON.stringify({
          uid: user.uid,
          requestedGender: selectedGender,
          startedFrom: verificationMode === "qr" ? "account_qr" : "account_instant",
        }),
      });

      const data = (await response.json().catch(() => null)) as
        | {
            error?: string;
            qrCodeDataUrl?: string | null;
            session?: { id?: string; token?: string };
          }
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
    if (!user || !profile) {
      return;
    }

    setBillingPlanId(planId);
    setBillingError(null);
    setBillingMessage(null);

    try {
      const RazorpayCheckout = await loadRazorpayCheckout();
      const orderResponse = await fetch("/api/billing/create-order", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          uid: user.uid,
          planId,
        }),
      });

      const orderData = (await orderResponse.json().catch(() => null)) as
        | {
            error?: string;
            keyId?: string;
            order?: { id: string; amount: number; currency: string };
            plan?: { description?: string };
          }
        | null;

      if (!orderResponse.ok || !orderData?.order || !orderData.keyId) {
        throw new Error(orderData?.error || "Unable to start Razorpay checkout.");
      }

      const razorpay = new RazorpayCheckout({
        key: orderData.keyId,
        amount: orderData.order.amount,
        currency: orderData.order.currency,
        order_id: orderData.order.id,
        name: "Meetzo",
        description: orderData.plan?.description ?? "Premium membership",
        prefill: {
          name: profile.fullName || user.displayName || "",
          email: user.email ?? profile.email ?? "",
        },
        theme: {
          color: "#0f172a",
        },
        modal: {
          ondismiss: () => setBillingPlanId(null),
        },
        handler: async (paymentResponse: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyResponse = await fetch("/api/billing/verify-payment", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                uid: user.uid,
                ...paymentResponse,
              }),
            });
            const verifyData = (await verifyResponse.json().catch(() => null)) as { error?: string; message?: string } | null;

            if (!verifyResponse.ok) {
              throw new Error(verifyData?.error || "Payment verification failed.");
            }

            await refreshProfile();
            setBillingMessage(verifyData?.message || "Premium activated.");
          } catch (error) {
            setBillingError(error instanceof Error ? error.message : "Payment verification failed.");
          } finally {
            setBillingPlanId(null);
          }
        },
      });

      razorpay.open();
    } catch (error) {
      setBillingError(error instanceof Error ? error.message : "Unable to open payment.");
      setBillingPlanId(null);
    }
  }

  async function copyRunnerLink() {
    if (!qrSession?.runnerUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(new URL(qrSession.runnerUrl, window.location.origin).toString());
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }

    window.setTimeout(() => setCopyState("idle"), 1600);
  }

  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Surface className="p-8">
          <h1 className="font-heading text-3xl font-semibold text-slate-950">Firebase setup missing</h1>
          <p className="mt-3 text-sm leading-7 text-slate-600">Add valid Firebase credentials to `.env.local`, then restart the app.</p>
        </Surface>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <Surface className="p-8">
          <p className="text-sm text-slate-500">Loading your workspace...</p>
        </Surface>
      </div>
    );
  }

  if (!user || !profile) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-6 text-[94%] sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
          <Surface className="overflow-hidden">
            <div className="border-b border-black/10 bg-[#faf8f4] px-6 py-6">
              <div className="inline-flex items-center gap-2 border border-[#efd7cb] bg-white px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
                <Sparkles className="h-4 w-4" />
                Account workspace
              </div>
              <h1 className="mt-4 font-heading text-4xl font-semibold text-slate-950">One account for every workflow.</h1>
              <p className="mt-3 max-w-xl text-sm leading-7 text-slate-600">
                Sign in once, then use the top tabs for identity, membership, and settings. Text chat and video chat stay lower in the flow.
              </p>
            </div>
            <div className="grid gap-4 p-6 md:grid-cols-3">
              <div className="border border-black/10 bg-[#faf8f4] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Step 1</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">Sign in</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Create one account for all tools.</p>
              </div>
              <div className="border border-black/10 bg-[#faf8f4] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Step 2</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">Choose identity route</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Instant verify or QR verify.</p>
              </div>
              <div className="border border-black/10 bg-[#faf8f4] p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Step 3</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">Open chat</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Text and video stay separate and simple.</p>
              </div>
            </div>
          </Surface>

          <Surface className="p-6 sm:p-8">
            <div className="flex items-center gap-2 border border-black/10 bg-[#f5f5f2] p-1">
              <button
                type="button"
                onClick={() => setAuthMode("register")}
                className={cn("flex-1 px-4 py-3 text-sm font-semibold", authMode === "register" ? "bg-white text-slate-950" : "text-slate-500")}
              >
                Create account
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("signin")}
                className={cn("flex-1 px-4 py-3 text-sm font-semibold", authMode === "signin" ? "bg-white text-slate-950" : "text-slate-500")}
              >
                Sign in
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-6 space-y-4">
              {authMode === "register" ? (
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Full name</span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    className="w-full border border-black/10 bg-[#faf8f4] px-4 py-3 text-sm text-slate-950 outline-none"
                  />
                </label>
              ) : null}
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full border border-black/10 bg-[#faf8f4] px-4 py-3 text-sm text-slate-950 outline-none"
                />
              </label>
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full border border-black/10 bg-[#faf8f4] px-4 py-3 text-sm text-slate-950 outline-none"
                />
              </label>
              {authError ? <p className="border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{authError}</p> : null}
              <button
                type="submit"
                disabled={submittingAuth}
                className="inline-flex w-full items-center justify-center gap-2 bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
              >
                {submittingAuth ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                {authMode === "register" ? "Create workspace" : "Sign in"}
              </button>
            </form>
          </Surface>
        </div>
      </div>
    );
  }

  const readinessScore = [profile.fullName.trim(), profile.gender, profile.isVerified, profile.premiumStatus === "active"].filter(Boolean).length * 25;
  const profileBadge = <ProfileAvatar src={profile.avatarUrl} alt="Your profile" className="h-12 w-12 sm:h-14 sm:w-14" />;
  const activeTabId = section === "identity-qr" ? "identity" : section;

  const sessionId = searchParams.get("sessionId") || qrSession?.sessionId || "";
  const token = searchParams.get("token") || qrSession?.token || "";
  const runnerUrl = sessionId && token ? makeRunnerUrl(sessionId, token) : qrSession?.runnerUrl || "";

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-3.75rem)] max-w-6xl flex-col px-2 py-2 text-[92%] sm:min-h-[calc(100dvh-4rem)] sm:px-4 sm:py-4 lg:px-6 lg:py-6">
      <Surface className="shrink-0 overflow-hidden">
        <div className="border-b border-black/10 bg-[#faf8f4] px-3 py-3 sm:px-5 sm:py-4">
          <div className="flex items-start justify-between gap-3 sm:items-center">
            <div className="flex min-w-0 items-center gap-3 sm:gap-4">
              <div className="shrink-0">{profileBadge}</div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate font-heading text-lg font-semibold text-slate-950 sm:text-2xl">{profile.fullName || "Your workspace"}</h1>
                  <StatusChip verified={profile.isVerified} />
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-600 sm:text-sm sm:leading-6">
                  Identity first, then chat below.
                </p>
              </div>
            </div>

            {confirmSignOut ? (
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmSignOut(false);
                    void signOutUser();
                  }}
                  className="inline-flex items-center gap-2 border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 sm:px-4 sm:py-3 sm:text-sm"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">Confirm sign out</span>
                  <span className="sm:hidden">Confirm</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSignOut(false)}
                  className="border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-slate-900 sm:px-4 sm:py-3 sm:text-sm"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmSignOut(true)}
                className="inline-flex h-10 shrink-0 items-center gap-2 border border-black/10 bg-white px-3 py-2 text-xs font-semibold text-slate-900 sm:h-auto sm:px-4 sm:py-3 sm:text-sm"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            )}
          </div>
        </div>

        <div className="border-b border-black/10 bg-white px-2 py-2 sm:px-3">
          <div className="flex gap-2 overflow-x-auto">
            {workspaceTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTabId === tab.id;
              return (
                <Link
                  key={tab.href}
                  href={tab.href}
                  className={cn(
                    "inline-flex min-w-fit items-center gap-2 border px-3 py-2 text-xs font-semibold transition sm:px-4 sm:py-2.5 sm:text-sm",
                    active ? "border-slate-950 bg-slate-950 text-white" : "border-black/10 bg-[#faf8f4] text-slate-900 hover:bg-white",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  {tab.label}
                </Link>
              );
            })}
          </div>
        </div>
      </Surface>

      <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pb-1 sm:mt-4 sm:space-y-4">
        {section === "overview" ? (
          <>
            <div className="grid gap-3 md:grid-cols-3 sm:gap-4">
              <Surface className="p-4 sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Identity</p>
                <p className="mt-2 text-xl font-semibold text-slate-950 sm:mt-3 sm:text-2xl">{profile.isVerified ? "Verified" : "Pending"}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{profile.isVerified ? "Verified lane active." : "Open Identity tab to finish verification."}</p>
              </Surface>
              <Surface className="p-4 sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Plan</p>
                <p className="mt-2 text-xl font-semibold text-slate-950 sm:mt-3 sm:text-2xl">{profile.planTier === "free" ? "Free" : "Premium"}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{profile.canUseGenderFilter ? "Gender filter unlocked." : "Everyone filter only."}</p>
              </Surface>
              <Surface className="p-4 sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Readiness</p>
                <p className="mt-2 text-xl font-semibold text-slate-950 sm:mt-3 sm:text-2xl">{readinessScore}%</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Name, gender, verification, and plan status.</p>
              </Surface>
            </div>

            <Surface className="p-4 sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Chat access</p>
              <div className="mt-4 grid gap-3 md:grid-cols-2 sm:gap-4">
                <Link href="/chat/text" className="border border-black/10 bg-[#faf8f4] p-4 transition hover:bg-white sm:p-5">
                  <div className="flex items-center gap-3">
                    <MessageSquare className="h-5 w-5 text-[#ab5a3c]" />
                    <p className="text-lg font-semibold text-slate-950">Open text chat</p>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-600">Simple text-only lane with separate verified and pending matching.</p>
                </Link>
                <Link href="/chat/video" className="border border-black/10 bg-[#faf8f4] p-4 transition hover:bg-white sm:p-5">
                  <div className="flex items-center gap-3">
                    <Video className="h-5 w-5 text-[#ab5a3c]" />
                    <p className="text-lg font-semibold text-slate-950">Open video chat</p>
                  </div>
                  <p className="mt-3 text-sm leading-6 text-slate-600">Fullscreen video lane with compact controls and separate matching.</p>
                </Link>
              </div>
            </Surface>
            {moderationMessage ? <Surface className="border-red-200 bg-red-50 p-5 text-sm text-red-700">{moderationMessage}</Surface> : null}
          </>
        ) : null}

        {section === "identity" ? (
          <>
            <Surface className="p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Identity setup</p>
                  <h2 className="mt-2 font-heading text-xl font-semibold text-slate-950 sm:text-3xl">Pick gender and start verification.</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-600 sm:mt-3 sm:leading-7">Save your gender first, then choose the fastest route for this device.</p>
                </div>
                <div className="border border-black/10 bg-[#faf8f4] px-3 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  2 steps live
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:mt-5 lg:grid-cols-[0.9fr_1.1fr]">
                <div className="grid gap-3">
                  <div className="border border-black/10 bg-[#faf8f4] p-4 sm:p-5">
                    <label className="text-sm font-semibold text-slate-900">What is your gender?</label>
                    <select
                      value={selectedGender}
                      onChange={(event) => setSelectedGender((event.target.value || "") as ProfileGender | "")}
                      className="mt-3 w-full border border-black/10 bg-white px-4 py-3 text-sm text-slate-900 outline-none"
                    >
                      <option value="">Select gender</option>
                      <option value="woman">Woman</option>
                      <option value="man">Man</option>
                      <option value="non_binary">Non-binary</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                    <p className="mt-2 text-sm leading-6 text-slate-600">This is saved to your account before verification starts.</p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="border border-black/10 bg-white px-3 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Photo</p>
                      <p className="mt-1 text-sm font-semibold text-slate-950">Page 1</p>
                    </div>
                    <div className="border border-black/10 bg-white px-3 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Clip</p>
                      <p className="mt-1 text-sm font-semibold text-slate-950">Page 2</p>
                    </div>
                    <div className="border border-black/10 bg-white px-3 py-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Result</p>
                      <p className="mt-1 text-sm font-semibold text-slate-950">Page 3</p>
                    </div>
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  {identityModes.map((mode) => (
                    <button
                      key={mode.value}
                      type="button"
                      onClick={() => setVerificationMode(mode.value)}
                      className={cn(
                        "border p-4 text-left transition sm:p-5",
                        verificationMode === mode.value ? "border-slate-950 bg-slate-950 text-white" : "border-black/10 bg-[#faf8f4] text-slate-900 hover:bg-white",
                      )}
                    >
                      <p className="text-base font-semibold sm:text-lg">{mode.title}</p>
                      <p className={cn("mt-2 text-sm leading-6 sm:mt-3", verificationMode === mode.value ? "text-white/75" : "text-slate-600")}>{mode.detail}</p>
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 grid gap-2.5 sm:mt-5 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-3">
                <button
                  type="button"
                  onClick={startIdentityFlow}
                  disabled={startingVerification || !selectedGender || profile.moderationStatus !== "clear"}
                  className="inline-flex items-center justify-center gap-2 bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {startingVerification ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ScanFace className="h-4 w-4" />}
                  {verificationMode === "instant" ? "Continue now" : "Generate QR"}
                </button>
                <Link href="/account/settings" className="inline-flex items-center justify-center border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50">
                  Account settings
                </Link>
              </div>
              {identityMessage ? <p className="mt-3 text-sm text-slate-600">{identityMessage}</p> : null}
              {identityError ? <p className="mt-3 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{identityError}</p> : null}
            </Surface>

            <Surface className="hidden p-5 sm:block sm:p-6">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Verification notes</p>
              <div className="mt-4 grid gap-4 md:grid-cols-3">
                <div className="border border-black/10 bg-[#faf8f4] p-4">
                  <p className="text-sm font-semibold text-slate-950">Use photo or live camera</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">The photo step opens first and stays separate from the clip step.</p>
                </div>
                <div className="border border-black/10 bg-[#faf8f4] p-4">
                  <p className="text-sm font-semibold text-slate-950">Switch devices with QR</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Generate a QR if your phone camera is better than your current device.</p>
                </div>
                <div className="border border-black/10 bg-[#faf8f4] p-4">
                  <p className="text-sm font-semibold text-slate-950">Backend result</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">The result page shows the final backend verification status.</p>
                </div>
              </div>
            </Surface>
          </>
        ) : null}

        {section === "identity-qr" ? (
          <Surface className="p-4 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">QR verification</p>
            <h2 className="mt-2 font-heading text-xl font-semibold text-slate-950 sm:mt-3 sm:text-3xl">Scan and continue on another device.</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600 sm:mt-3 sm:leading-7">Open the photo page, then the clip page, then the result page on the second device.</p>
            <div className="mt-4 grid gap-4 sm:mt-5 lg:grid-cols-[0.82fr_1.18fr]">
              <div className="flex min-h-[220px] items-center justify-center border border-dashed border-black/10 bg-[#faf8f4] p-4 sm:min-h-[300px] sm:p-5">
                {qrSession?.qrCodeDataUrl ? (
                  <Image src={qrSession.qrCodeDataUrl} alt="Verification QR" width={280} height={280} unoptimized className="h-48 w-48 sm:h-64 sm:w-64" />
                ) : (
                  <div className="text-center text-sm leading-6 text-slate-500">QR session missing. Go back and generate a fresh QR flow.</div>
                )}
              </div>
              <div className="space-y-3 sm:space-y-4">
                <div className="border border-black/10 bg-[#faf8f4] p-4 sm:p-5">
                  <p className="text-sm font-semibold text-slate-950">Session id</p>
                  <p className="mt-2 break-all text-sm leading-6 text-slate-600">{sessionId || "Not ready"}</p>
                </div>
                <div className="border border-black/10 bg-[#faf8f4] p-4 sm:p-5">
                  <p className="text-sm font-semibold text-slate-950">Live status</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{qrStatus || "Waiting for verification on the other device."}</p>
                  {qrError ? <p className="mt-3 text-sm text-red-700">{qrError}</p> : null}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => runnerUrl && window.open(runnerUrl, "_blank", "noopener,noreferrer")}
                    disabled={!runnerUrl}
                    className="inline-flex items-center justify-center gap-2 bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <ExternalLink className="h-4 w-4" />
                    Open here
                  </button>
                  <button
                    type="button"
                    onClick={copyRunnerLink}
                    disabled={!runnerUrl}
                    className="inline-flex items-center justify-center gap-2 border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 disabled:opacity-50"
                  >
                    <Copy className="h-4 w-4" />
                    {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy link"}
                  </button>
                </div>
              </div>
            </div>
          </Surface>
        ) : null}

        {section === "membership" ? (
          <>
            <div className="grid gap-3 md:grid-cols-3 sm:gap-4">
              <Surface className="p-4 sm:p-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Current plan</p>
                <p className="mt-2 text-xl font-semibold text-slate-950 sm:mt-3 sm:text-2xl">{profile.planTier === "free" ? "Free" : "Premium"}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{profile.canUseGenderFilter ? "Gender filters active." : "Verification works, premium tools locked."}</p>
              </Surface>
              {[planCatalog.premium_monthly, planCatalog.premium_yearly].map((plan) => {
                const planId = plan.id as "premium_monthly" | "premium_yearly";
                const isBusy = billingPlanId === planId;
                return (
                  <Surface key={plan.id} className="p-4 sm:p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                      <Crown className="h-4 w-4 text-[#ab5a3c]" />
                      {plan.label}
                    </div>
                    <p className="mt-3 text-2xl font-semibold text-slate-950 sm:mt-4 sm:text-3xl">{plan.priceLabel}</p>
                    <p className="mt-3 text-sm leading-6 text-slate-600">{plan.description}</p>
                    <button
                      type="button"
                      onClick={() => startPremiumCheckout(planId)}
                      disabled={isBusy}
                      className="mt-6 inline-flex w-full items-center justify-center bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                    >
                      {isBusy ? "Opening..." : `Choose ${plan.shortLabel}`}
                    </button>
                  </Surface>
                );
              })}
            </div>
            {billingMessage ? <Surface className="border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-700">{billingMessage}</Surface> : null}
            {billingError ? <Surface className="border-red-200 bg-red-50 p-5 text-sm text-red-700">{billingError}</Surface> : null}
          </>
        ) : null}

        {section === "settings" ? (
          <Surface className="p-4 sm:p-6">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Profile settings</p>
            <div className="mt-4 grid gap-4 sm:mt-5 sm:gap-5 lg:grid-cols-[0.92fr_1.08fr]">
              <div className="space-y-3 sm:space-y-4">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Display name</span>
                  <input
                    type="text"
                    value={editableName}
                    onChange={(event) => setEditableName(event.target.value)}
                    className="w-full border border-black/10 bg-[#faf8f4] px-4 py-3 text-sm text-slate-950 outline-none"
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Match preference</span>
                  <select
                    value={profile.canUseGenderFilter ? editableMatchPreference : "everyone"}
                    onChange={(event) => setEditableMatchPreference(event.target.value as MatchPreference)}
                    disabled={!profile.canUseGenderFilter}
                    className="w-full border border-black/10 bg-[#faf8f4] px-4 py-3 text-sm text-slate-950 outline-none disabled:bg-slate-100 disabled:text-slate-400"
                  >
                    {matchPreferenceOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={savingSettings}
                  className="inline-flex items-center justify-center gap-2 bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50"
                >
                  {savingSettings ? <LoaderCircle className="h-4 w-4 animate-spin" /> : null}
                  Save settings
                </button>
                {settingsMessage ? <p className="text-sm text-slate-600">{settingsMessage}</p> : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                <div className="border border-black/10 bg-[#faf8f4] p-4 sm:p-5">
                  <p className="text-sm font-semibold text-slate-950">Locked avatar</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{profile.avatarLocked ? "Avatar locked to verified profile." : "Next successful verification locks the avatar."}</p>
                </div>
                <div className="border border-black/10 bg-[#faf8f4] p-4 sm:p-5">
                  <p className="text-sm font-semibold text-slate-950">Moderation</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{profile.moderationStatus === "clear" ? "Account clear." : moderationMessage || "There is an active review on this account."}</p>
                </div>
              </div>
            </div>
          </Surface>
        ) : null}
      </div>
    </div>
  );
}
