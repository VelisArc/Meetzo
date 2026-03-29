"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Crown,
  LogOut,
  ScanFace,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  UserRound,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useAppAuth } from "@/components/auth-provider";
import { IdentityVerificationStudio } from "@/components/identity-verification-studio";
import { getModerationBlockMessage, planCatalog } from "@/shared/meetzo-governance.mjs";
import { matchPreferenceOptions } from "@/types/profile";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

type AccountPanelId = "overview" | "verification" | "membership" | "settings";

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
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

function formatAuthError(error: unknown) {
  const message = error instanceof Error ? error.message : "Authentication failed.";
  const code =
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof (error as { code?: unknown }).code === "string"
      ? (error as { code: string }).code
      : "";

  if (
    code === "auth/invalid-api-key" ||
    code === "auth/api-key-not-valid" ||
    message.includes("auth/api-key-not-valid")
  ) {
    return "Firebase Web API key invalid hai. Firebase Console > Project settings > Your apps > Web app se current API key copy karke `.env.local` me NEXT_PUBLIC_FIREBASE_API_KEY update karo, phir app restart karo.";
  }

  if (code === "auth/operation-not-allowed") {
    return "Firebase Email/Password sign-in abhi enabled nahi hai. Firebase Console > Authentication > Sign-in method me Email/Password on karo.";
  }

  if (code === "auth/network-request-failed") {
    return "Network issue ki wajah se Firebase se connect nahi ho pa raha. Internet aur deployed domain settings check karo.";
  }

  if (code === "auth/too-many-requests") {
    return "Bahut zyada attempts ki wajah se auth temporarily slow ho gaya hai. Thodi der baad dubara try karo.";
  }

  if (code === "auth/invalid-credential" || message.includes("auth/invalid-credential")) {
    return "Email ya password sahi nahi hai. Details check karke dubara try karo.";
  }

  if (code === "auth/email-already-in-use" || message.includes("auth/email-already-in-use")) {
    return "Yeh email pehle se account me use ho rahi hai. Sign in try karo.";
  }

  if (code === "auth/weak-password" || message.includes("auth/weak-password")) {
    return "Password thoda strong rakho. Kam se kam 6 characters use karo.";
  }

  return message;
}

function AccountSurface({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[2rem] border border-black/10 bg-white shadow-[0_30px_90px_rgba(15,23,42,0.06)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

function StatusChip({ verified }: { verified: boolean }) {
  return verified ? (
    <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-700">
      <BadgeCheck className="h-4 w-4" />
      Identity verified
    </div>
  ) : (
    <div className="inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-amber-700">
      <ShieldCheck className="h-4 w-4" />
      Verification pending
    </div>
  );
}

function MetricTile({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">{label}</p>
      <p className="mt-3 font-heading text-3xl font-semibold tracking-tight text-slate-950">{value}</p>
      <p className="mt-2 text-sm leading-6 text-slate-600">{detail}</p>
    </div>
  );
}

const premiumPlanCards = [planCatalog.premium_monthly, planCatalog.premium_yearly];
const workspaceItems = [
  { id: "overview", label: "Overview", description: "Status, access, and next steps", icon: Sparkles },
  { id: "verification", label: "Verification", description: "Private runner, QR handoff, and status", icon: ScanFace },
  { id: "membership", label: "Membership", description: "Plans, billing, and upgrades", icon: WalletCards },
  { id: "settings", label: "Settings", description: "Profile and match controls", icon: SlidersHorizontal },
] as const satisfies Array<{
  id: AccountPanelId;
  label: string;
  description: string;
  icon: typeof Sparkles;
}>;

export function AccountDashboard() {
  const { user, profile, loading, isConfigured, register, signIn, signOutUser, refreshProfile, updateUserProfile } =
    useAppAuth();
  const [authMode, setAuthMode] = useState<"signin" | "register">("register");
  const [activePanel, setActivePanel] = useState<AccountPanelId>("overview");
  const [hasInitializedPanel, setHasInitializedPanel] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editableName, setEditableName] = useState("");
  const [editableMatchPreference, setEditableMatchPreference] = useState(matchPreferenceOptions[0].value);
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingPlanId, setBillingPlanId] = useState<"premium_monthly" | "premium_yearly" | null>(null);

  useEffect(() => {
    setAuthError(null);
  }, [authMode]);

  useEffect(() => {
    if (!profile) {
      setHasInitializedPanel(false);
      return;
    }

    setEditableName(profile.fullName);
    setEditableMatchPreference(profile.canUseGenderFilter ? profile.matchPreference : "everyone");

    if (!hasInitializedPanel) {
      setActivePanel(profile.isVerified ? "overview" : "verification");
      setHasInitializedPanel(true);
    }
  }, [hasInitializedPanel, profile]);

  const profileCompleteness = useMemo(() => {
    if (!profile) {
      return 0;
    }

    let score = 0;

    if (profile.fullName.trim()) {
      score += 25;
    }

    if (profile.gender) {
      score += 25;
    }

    if (profile.isVerified) {
      score += 25;
    }

    if (profile.planTier !== "free" && profile.premiumStatus === "active") {
      score += 25;
    }

    return score;
  }, [profile]);

  const moderationBlockMessage = useMemo(() => {
    if (!profile) {
      return null;
    }

    return getModerationBlockMessage({
      moderationStatus: profile.moderationStatus,
      moderationSummary: profile.moderationSummary,
    });
  }, [profile]);

  const chatReady = Boolean(profile?.moderationStatus === "clear");
  const premiumActive = Boolean(profile?.premiumStatus === "active" && profile?.planTier !== "free");
  const currentPlanLabel =
    profile && premiumActive ? planCatalog[profile.planTier].label : planCatalog.free.label;
  const readinessLabel =
    profileCompleteness >= 75
      ? "Almost ready"
      : profileCompleteness >= 50
        ? "Halfway there"
        : "Setup in progress";
  const expiryLabel =
    profile?.premiumExpiresAt && premiumActive
      ? new Date(profile.premiumExpiresAt).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;
  const activeWorkspaceMeta = workspaceItems.find((item) => item.id === activePanel);

  const setupChecklist = profile
    ? [
        {
          title: "Add your display name",
          done: Boolean(profile.fullName.trim()),
          panel: "settings" as AccountPanelId,
          detail: "Keep your account readable before you enter chats.",
        },
        {
          title: "Complete identity verification",
          done: profile.isVerified,
          panel: "verification" as AccountPanelId,
          detail: "Cloud verification upgrades you into the verified matching lane.",
        },
        {
          title: "Choose your plan",
          done: premiumActive,
          panel: "membership" as AccountPanelId,
          detail: "Premium unlocks girls or boys filters and special reports.",
        },
      ]
    : [];

  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setAuthError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedFullName = fullName.trim();

    try {
      if (authMode === "register") {
        await register({ fullName: normalizedFullName, email: normalizedEmail, password });
      } else {
        await signIn({ email: normalizedEmail, password });
      }

      setPassword("");
    } catch (error) {
      setAuthError(formatAuthError(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function saveProfileChanges(changes: Parameters<typeof updateUserProfile>[0]) {
    setProfileMessage(null);
    setSavingProfile(true);

    try {
      await updateUserProfile(changes);
      setProfileMessage("Profile settings saved.");
    } catch (error) {
      setProfileMessage(error instanceof Error ? error.message : "Profile settings save nahi ho paye.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function startPremiumCheckout(planId: "premium_monthly" | "premium_yearly") {
    if (!user || !profile) {
      setBillingError("Sign in first before starting a premium upgrade.");
      return;
    }

    setBillingMessage(null);
    setBillingError(null);
    setBillingPlanId(planId);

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
        throw new Error(orderData?.error || "Unable to start Razorpay checkout right now.");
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
          ondismiss: () => {
            setBillingPlanId(null);
          },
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
            setBillingMessage(verifyData?.message || "Premium access activated.");
          } catch (error) {
            setBillingError(error instanceof Error ? error.message : "Payment verification failed.");
          } finally {
            setBillingPlanId(null);
          }
        },
      });

      razorpay.open();
    } catch (error) {
      setBillingError(error instanceof Error ? error.message : "Unable to open the payment window.");
      setBillingPlanId(null);
    }
  }

  function renderUnauthenticatedState() {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        <div className="grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
          <AccountSurface className="overflow-hidden p-0">
            <div className="border-b border-black/10 bg-[radial-gradient(circle_at_top_left,_rgba(208,98,66,0.14),_transparent_34%),linear-gradient(135deg,#fffaf6_0%,#ffffff_54%,#fcf4ef_100%)] px-6 py-8 sm:px-8">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#f0ddd2] bg-white/80 px-4 py-2 text-xs font-semibold uppercase tracking-[0.22em] text-[#b46344]">
                <Sparkles className="h-4 w-4" />
                Clean account workspace
              </div>
              <h1 className="mt-5 max-w-2xl font-heading text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
                One focused account space for sign in, verification, and plan control.
              </h1>
              <p className="mt-4 max-w-2xl text-base leading-8 text-slate-600">
                Account setup ko simple blocks me split kiya gaya hai so the page feels lighter. Pehle sign in,
                phir verification, phir filters or chat controls.
              </p>

              <div className="mt-8 grid gap-4 md:grid-cols-3">
                <div className="rounded-[1.6rem] border border-black/10 bg-white/90 p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Step 01</p>
                  <p className="mt-3 text-lg font-semibold text-slate-950">Secure sign-in</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Email/password login with persistent account state.</p>
                </div>
                <div className="rounded-[1.6rem] border border-black/10 bg-white/90 p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Step 02</p>
                  <p className="mt-3 text-lg font-semibold text-slate-950">Verify once</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Create a private verification session, then finish it on desktop or by scanning a QR on your phone.</p>
                </div>
                <div className="rounded-[1.6rem] border border-black/10 bg-white/90 p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Step 03</p>
                  <p className="mt-3 text-lg font-semibold text-slate-950">Choose access</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Stay free or upgrade for premium filters and reports.</p>
                </div>
              </div>
            </div>

            <div className="grid gap-4 px-6 py-6 sm:px-8 md:grid-cols-[1.1fr_0.9fr]">
              <div className="rounded-[1.7rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Included on free</p>
                <div className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                  <p>Identity verification available from the start.</p>
                  <p>Locked profile photo after approval.</p>
                  <p>Signed-in text and video chat with identity-aware matching lanes.</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-1">
                {premiumPlanCards.map((plan) => (
                  <div key={plan.id} className="rounded-[1.7rem] border border-black/10 bg-white p-5">
                    <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">{plan.label}</p>
                    <p className="mt-3 font-heading text-3xl font-semibold text-slate-950">{plan.priceLabel}</p>
                    <p className="mt-2 text-sm leading-6 text-slate-600">{plan.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </AccountSurface>

          <AccountSurface className="p-6 sm:p-8">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Account access</p>
                <h2 className="mt-2 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                  {authMode === "register" ? "Create your workspace" : "Sign in to continue"}
                </h2>
              </div>
              <div className="inline-flex rounded-full border border-black/10 bg-[#f7f1eb] p-1">
                <button
                  type="button"
                  onClick={() => setAuthMode("register")}
                  className={cn(
                    "rounded-full px-4 py-2 text-sm font-semibold transition",
                    authMode === "register" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500",
                  )}
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode("signin")}
                  className={cn(
                    "rounded-full px-4 py-2 text-sm font-semibold transition",
                    authMode === "signin" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500",
                  )}
                >
                  Sign in
                </button>
              </div>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-8 space-y-4">
              {authMode === "register" ? (
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Full name</span>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(event) => setFullName(event.target.value)}
                    className="w-full rounded-2xl border border-black/10 bg-[#fcfaf7] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#d9a38e]"
                    placeholder="Your name"
                    required
                  />
                </label>
              ) : null}

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  className="w-full rounded-2xl border border-black/10 bg-[#fcfaf7] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#d9a38e]"
                  placeholder="you@example.com"
                  required
                />
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Password</span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="w-full rounded-2xl border border-black/10 bg-[#fcfaf7] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#d9a38e]"
                  placeholder="Minimum 6 characters"
                  required
                />
              </label>

              {authError ? (
                <div className="rounded-[1.5rem] border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700">{authError}</div>
              ) : null}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-full bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Please wait..." : authMode === "register" ? "Create secure account" : "Sign in"}
              </button>
            </form>

            <div className="mt-6 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
              <p className="text-sm font-semibold text-slate-950">What happens after sign-in?</p>
              <div className="mt-3 space-y-3 text-sm leading-6 text-slate-600">
                <p>The account workspace opens with separate sections for overview, verification, plans, and settings.</p>
                <p>Chat opens right after sign-in. Verified users stay in the verified lane, and pending users stay with other pending users.</p>
              </div>
            </div>
          </AccountSurface>
        </div>
      </div>
    );
  }

  function renderOverviewPanel() {
    if (!profile) {
      return null;
    }

    return (
      <div className="space-y-6">
        {moderationBlockMessage ? (
          <AccountSurface className="border-red-200 bg-red-50 p-5 text-red-700">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <p className="font-semibold">Account hold active</p>
                <p className="mt-1 text-sm leading-6">{moderationBlockMessage}</p>
              </div>
            </div>
          </AccountSurface>
        ) : null}

        <AccountSurface className="p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Account pulse</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                Setup is split into clear blocks now.
              </h2>
            </div>
            <div className="rounded-full border border-[#ecdbd1] bg-[#fff6f0] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#b46344]">
              {readinessLabel}
            </div>
          </div>

          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <MetricTile
              label="Completion"
              value={`${profileCompleteness}%`}
              detail="Readiness based on profile, verification, and plan status."
            />
            <MetricTile
              label="Plan"
              value={currentPlanLabel}
              detail={premiumActive && expiryLabel ? `Premium active until ${expiryLabel}.` : "Free access is active right now."}
            />
            <MetricTile
              label="Filter access"
              value={profile.canUseGenderFilter ? "Unlocked" : "Locked"}
              detail="Girls or boys filter becomes available on active premium accounts."
            />
            <MetricTile
              label="Chat"
              value={chatReady ? "Ready" : "Pending"}
              detail="Sign-in opens chat. Verification upgrades you into the verified lane while moderation stays clear."
            />
          </div>
        </AccountSurface>

        <div className="grid gap-6 xl:grid-cols-[1.1fr_0.9fr]">
          <AccountSurface className="p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Recommended next steps</p>
            <div className="mt-5 space-y-4">
              {setupChecklist.map((item, index) => (
                <button
                  key={item.title}
                  type="button"
                  onClick={() => setActivePanel(item.panel)}
                  className={cn(
                    "flex w-full items-start gap-4 rounded-[1.5rem] border px-4 py-4 text-left transition",
                    item.done
                      ? "border-emerald-200 bg-emerald-50/70"
                      : "border-black/10 bg-[#fcfaf7] hover:border-[#dfb4a1] hover:bg-[#fff8f4]",
                  )}
                >
                  <div
                    className={cn(
                      "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold",
                      item.done ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-700",
                    )}
                  >
                    {index + 1}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="text-sm font-semibold text-slate-950">{item.title}</p>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em]",
                          item.done ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500",
                        )}
                      >
                        {item.done ? "Done" : "Open"}
                      </span>
                    </div>
                    <p className="mt-1 text-sm leading-6 text-slate-600">{item.detail}</p>
                  </div>
                </button>
              ))}
            </div>
          </AccountSurface>

          <AccountSurface className="p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Quick launch</p>
            <div className="mt-5 space-y-4">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Open text chat</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Start chatting right after sign-in. Verification simply controls which lane you enter.
                </p>
                <Link
                  href={chatReady ? "/chat/text" : "/account"}
                  className={cn(
                    "mt-4 inline-flex rounded-full px-5 py-3 text-sm font-semibold transition",
                    chatReady
                      ? "bg-slate-950 text-white hover:bg-slate-800"
                      : "cursor-not-allowed border border-black/10 bg-slate-100 text-slate-400",
                  )}
                >
                  {chatReady ? "Go to text chat" : "Resolve account hold"}
                </Link>
              </div>

              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Open video chat</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Video chat also opens after sign-in, but pending identities only match with other pending users.
                </p>
                <Link
                  href={chatReady ? "/chat/video" : "/account"}
                  className={cn(
                    "mt-4 inline-flex rounded-full px-5 py-3 text-sm font-semibold transition",
                    chatReady
                      ? "border border-black/10 bg-white text-slate-900 hover:bg-slate-50"
                      : "cursor-not-allowed border border-black/10 bg-slate-100 text-slate-400",
                  )}
                >
                  {chatReady ? "Go to video chat" : "Resolve account hold"}
                </Link>
              </div>
            </div>
          </AccountSurface>
        </div>
      </div>
    );
  }

  function renderMembershipPanel() {
    if (!profile) {
      return null;
    }

    return (
      <div className="space-y-6">
        <AccountSurface className="p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Membership</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                Clear pricing and access rules.
              </h2>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">
                Free members can complete identity verification. Premium unlocks girls or boys filters and special
                reporting tools.
              </p>
            </div>
            <div className="rounded-full border border-[#ecd4ca] bg-[#fff6f1] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
              Razorpay billing
            </div>
          </div>

          <div className="mt-6 rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Current membership</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="font-heading text-3xl font-semibold text-slate-950">{currentPlanLabel}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {premiumActive && expiryLabel
                    ? `Premium benefits are active until ${expiryLabel}.`
                    : "You are currently on the free plan."}
                </p>
              </div>
              <div className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-700">
                {profile.canUseSpecialReports ? "Premium moderation active" : "Special reports locked"}
              </div>
            </div>
          </div>
        </AccountSurface>

        <div className="grid gap-6 xl:grid-cols-3">
          <AccountSurface className="p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
              <WalletCards className="h-4 w-4 text-[#d06242]" />
              Free
            </div>
            <p className="mt-4 font-heading text-4xl font-semibold text-slate-950">{planCatalog.free.priceLabel}</p>
            <p className="mt-3 text-sm leading-6 text-slate-600">{planCatalog.free.description}</p>
            <div className="mt-6 rounded-[1.4rem] border border-black/10 bg-[#fcfaf7] p-4 text-sm leading-6 text-slate-600">
              Identity verification and locked profile photo controls stay available.
            </div>
          </AccountSurface>

          {premiumPlanCards.map((plan) => {
            const planId = plan.id as "premium_monthly" | "premium_yearly";
            const isCurrentPlan = profile.planTier === planId && profile.premiumStatus === "active";
            const isBusy = billingPlanId === planId;

            return (
              <AccountSurface key={plan.id} className="p-6">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                  <Crown className="h-4 w-4 text-[#d06242]" />
                  {plan.label}
                </div>
                <p className="mt-4 font-heading text-4xl font-semibold text-slate-950">{plan.priceLabel}</p>
                <p className="mt-3 text-sm leading-6 text-slate-600">{plan.description}</p>
                <div className="mt-6 space-y-2 text-sm leading-6 text-slate-600">
                  <p>Girls or boys filters unlock on active premium.</p>
                  <p>Special report reasons stay limited to premium members.</p>
                  <p>Identity moderation actions still require multiple premium reports.</p>
                </div>
                <button
                  type="button"
                  onClick={() => startPremiumCheckout(planId)}
                  disabled={isBusy || profile.moderationStatus === "banned"}
                  className={cn(
                    "mt-6 inline-flex w-full items-center justify-center rounded-full px-5 py-3 text-sm font-semibold transition",
                    isCurrentPlan
                      ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "bg-slate-950 text-white hover:bg-slate-800",
                    "disabled:cursor-not-allowed disabled:opacity-60",
                  )}
                >
                  {isCurrentPlan ? "Current active plan" : isBusy ? "Opening checkout..." : `Upgrade to ${plan.shortLabel}`}
                </button>
              </AccountSurface>
            );
          })}
        </div>

        {billingMessage ? (
          <AccountSurface className="border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-700">
            {billingMessage}
          </AccountSurface>
        ) : null}

        {billingError ? (
          <AccountSurface className="border-red-200 bg-red-50 p-5 text-sm text-red-700">
            {billingError}
          </AccountSurface>
        ) : null}
      </div>
    );
  }

  function renderSettingsPanel() {
    if (!profile) {
      return null;
    }

    return (
      <div className="space-y-6">
        <AccountSurface className="p-6 sm:p-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">Profile settings</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                Edit only what should stay adjustable.
              </h2>
              <p className="mt-3 max-w-3xl text-sm leading-7 text-slate-600">
                Display name and match targeting can stay flexible. Verified avatar changes still require a full
                verification rerun.
              </p>
            </div>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.08fr_0.92fr]">
            <div className="space-y-5">
              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-800">
                  <UserRound className="h-4 w-4 text-[#d06242]" />
                  Display name
                </span>
                <input
                  type="text"
                  value={editableName}
                  onChange={(event) => setEditableName(event.target.value)}
                  className="w-full rounded-2xl border border-black/10 bg-[#fcfaf7] px-4 py-3 text-base text-slate-950 outline-none transition focus:border-[#e0b19f] sm:text-sm"
                />
              </label>

              <label className="block">
                <span className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-800">
                  <SlidersHorizontal className="h-4 w-4 text-[#d06242]" />
                  Who do you want to match with?
                </span>
                <select
                  value={profile.canUseGenderFilter ? editableMatchPreference : "everyone"}
                  onChange={(event) => setEditableMatchPreference(event.target.value as (typeof matchPreferenceOptions)[number]["value"])}
                  disabled={!profile.canUseGenderFilter}
                  className="w-full rounded-2xl border border-black/10 bg-[#fcfaf7] px-4 py-3 text-base text-slate-950 outline-none transition focus:border-[#e0b19f] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
                >
                  {matchPreferenceOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  {profile.canUseGenderFilter
                    ? "Premium filter access is active."
                    : "Upgrade to premium to unlock girls or boys filter targeting."}
                </p>
              </label>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                {profileMessage ? <p className="text-sm text-emerald-700">{profileMessage}</p> : <span />}
                <button
                  type="button"
                  disabled={savingProfile}
                  onClick={() =>
                    saveProfileChanges({
                      fullName: editableName.trim(),
                      matchPreference: profile.canUseGenderFilter ? editableMatchPreference : "everyone",
                    })
                  }
                  className="inline-flex items-center justify-center rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {savingProfile ? "Saving..." : "Save profile settings"}
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Identity moderation</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.identityReportCount > 0
                    ? `${profile.identityReportCount} distinct premium-member identity reports recorded so far.`
                    : "No identity-related premium moderation signals recorded yet."}
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Locked avatar</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.avatarLocked
                    ? "Your profile photo is locked to your verified identity."
                    : "Your next successful verification will lock the profile photo."}
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-sm font-semibold text-slate-950">Current moderation state</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.moderationStatus === "clear"
                    ? "Account is clear and can continue setup."
                    : moderationBlockMessage || "There is an active review on this account."}
                </p>
              </div>
            </div>
          </div>
        </AccountSurface>
      </div>
    );
  }

  function renderActivePanel() {
    if (!user || !profile) {
      return renderUnauthenticatedState();
    }

    switch (activePanel) {
      case "verification":
        return (
          <IdentityVerificationStudio
            uid={user.uid}
            profile={profile}
            onProfileUpdate={updateUserProfile}
            onRefreshProfile={refreshProfile}
          />
        );
      case "membership":
        return renderMembershipPanel();
      case "settings":
        return renderSettingsPanel();
      case "overview":
      default:
        return renderOverviewPanel();
    }
  }

  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <AccountSurface className="p-8 text-slate-900">
          <h1 className="font-heading text-3xl font-semibold">Firebase setup is still missing</h1>
          <p className="mt-4 text-base leading-7 text-slate-600">
            Add the Firebase web credentials in `.env.local`, enable Authentication in Firebase, and restart the app.
          </p>
        </AccountSurface>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <AccountSurface className="p-8">
          <p className="text-sm font-medium text-slate-500">Loading your account...</p>
        </AccountSurface>
      </div>
    );
  }

  if (!user || !profile) {
    return renderUnauthenticatedState();
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
      <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <AccountSurface className="overflow-hidden p-0">
            <div className="border-b border-black/10 bg-[radial-gradient(circle_at_top_left,_rgba(208,98,66,0.14),_transparent_35%),linear-gradient(180deg,#fffaf6_0%,#ffffff_100%)] px-5 py-6">
              <StatusChip verified={profile.isVerified} />
              <h1 className="mt-4 font-heading text-3xl font-semibold tracking-tight text-slate-950">
                {profile.fullName ? profile.fullName : "Your account"}
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                {profile.isVerified
                  ? "Verified workspace with chat, billing, and profile control."
                  : "Finish setup using the sections below."}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-px bg-black/10">
              <div className="bg-white px-5 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Readiness</p>
                <p className="mt-2 font-heading text-3xl font-semibold text-slate-950">{profileCompleteness}%</p>
              </div>
              <div className="bg-white px-5 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Plan</p>
                <p className="mt-2 text-lg font-semibold text-slate-950">{currentPlanLabel}</p>
              </div>
            </div>
          </AccountSurface>

          <AccountSurface className="p-3">
            <p className="px-2 pt-1 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Workspace sections</p>
            <div className="mt-3 grid gap-2">
              {workspaceItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePanel === item.id;
                const badge =
                  item.id === "verification"
                    ? profile.isVerified
                      ? "Done"
                      : "Open"
                    : item.id === "membership"
                      ? premiumActive
                        ? "Active"
                        : "Optional"
                      : undefined;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActivePanel(item.id)}
                    className={cn(
                      "flex items-start gap-3 rounded-[1.4rem] px-4 py-4 text-left transition",
                      isActive ? "bg-slate-950 text-white" : "bg-[#fcfaf7] text-slate-900 hover:bg-[#f4ece5]",
                    )}
                  >
                    <div className={cn("mt-0.5 rounded-full p-2", isActive ? "bg-white/12" : "bg-white")}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold">{item.label}</p>
                        {badge ? (
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.18em]",
                              isActive ? "bg-white/10 text-white/80" : "bg-white text-slate-500",
                            )}
                          >
                            {badge}
                          </span>
                        ) : null}
                      </div>
                      <p className={cn("mt-1 text-xs leading-5", isActive ? "text-white/70" : "text-slate-500")}>
                        {item.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </AccountSurface>

          <AccountSurface className="p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Quick actions</p>
            <div className="mt-4 flex flex-col gap-3">
              <Link
                href={chatReady ? "/chat/text" : "/account"}
                className={cn(
                  "inline-flex items-center justify-center rounded-full px-5 py-3 text-sm font-semibold transition",
                  chatReady
                    ? "bg-slate-950 text-white hover:bg-slate-800"
                    : "border border-black/10 bg-slate-100 text-slate-400",
                )}
              >
                {chatReady ? "Open text chat" : "Resolve account hold"}
              </Link>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </AccountSurface>
        </aside>

        <div className="space-y-6">
          <AccountSurface className="overflow-hidden p-0">
            <div className="grid gap-5 border-b border-black/10 bg-[radial-gradient(circle_at_top_right,_rgba(208,98,66,0.12),_transparent_30%),linear-gradient(180deg,#fffaf6_0%,#ffffff_100%)] px-6 py-7 sm:px-8 xl:grid-cols-[1.1fr_0.9fr]">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                  {activeWorkspaceMeta?.label ?? "Workspace"}
                </p>
                <h2 className="mt-3 font-heading text-4xl font-semibold tracking-tight text-slate-950">
                  Welcome back{profile.fullName ? `, ${profile.fullName}` : ""}.
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">
                  Account workspace ko focused sections me split kiya gaya hai, so overview, verification, membership,
                  aur settings sab alag-alag manage ho sakte hain.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-[1.6rem] border border-black/10 bg-white/90 p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Verification</p>
                  <p className="mt-3 text-lg font-semibold text-slate-950">
                    {profile.isVerified ? "Complete" : "Pending"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {profile.isVerified
                      ? "Your locked profile photo is active and you join the verified lane."
                      : "Chat already works after sign-in, but finishing identity verification moves you out of the pending lane."}
                  </p>
                </div>
                <div className="rounded-[1.6rem] border border-black/10 bg-white/90 p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Filters</p>
                  <p className="mt-3 text-lg font-semibold text-slate-950">
                    {profile.canUseGenderFilter ? "Unlocked" : "Everyone only"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {profile.canUseGenderFilter
                      ? "Girls or boys targeting is active."
                      : "Upgrade if you want premium matching controls."}
                  </p>
                </div>
              </div>
            </div>
          </AccountSurface>

          {renderActivePanel()}

          {!chatReady ? (
            <AccountSurface className="border-[#ecd4ca] bg-[#fff6f1] p-5 text-[#7b4a38]">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                <p className="text-sm leading-6">
                  This account is under a moderation hold right now. Once the hold clears, signed-in chat access returns automatically.
                </p>
              </div>
            </AccountSurface>
          ) : null}
        </div>
      </div>
    </div>
  );
}
