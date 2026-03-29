"use client";

import {
  AlertTriangle,
  BadgeCheck,
  Crown,
  LogOut,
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

const premiumPlanCards = [planCatalog.premium_monthly, planCatalog.premium_yearly];

export function AccountDashboard() {
  const { user, profile, loading, isConfigured, register, signIn, signOutUser, refreshProfile, updateUserProfile } =
    useAppAuth();
  const [authMode, setAuthMode] = useState<"signin" | "register">("register");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [editableName, setEditableName] = useState("");
  const [editableMatchPreference, setEditableMatchPreference] = useState(matchPreferenceOptions[0].value);
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingPlanId, setBillingPlanId] = useState<"premium_monthly" | "premium_yearly" | null>(null);

  useEffect(() => {
    if (!profile) {
      return;
    }

    setEditableName(profile.fullName);
    setEditableMatchPreference(profile.canUseGenderFilter ? profile.matchPreference : "everyone");
  }, [profile]);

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

  const chatReady = Boolean(profile?.isVerified && profile?.moderationStatus === "clear");
  const currentPlanLabel =
    profile && profile.premiumStatus === "active" && profile.planTier !== "free"
      ? planCatalog[profile.planTier].label
      : planCatalog.free.label;

  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setAuthError(null);

    try {
      if (authMode === "register") {
        await register({ fullName, email, password });
      } else {
        await signIn({ email, password });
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
    await updateUserProfile(changes);
    setProfileMessage("Profile settings saved.");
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

  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <div className="rounded-[2rem] border border-[#eedad1] bg-white p-8 text-slate-900 shadow-[0_30px_80px_rgba(15,23,42,0.06)]">
          <h1 className="font-heading text-3xl font-semibold">Firebase setup is still missing</h1>
          <p className="mt-4 text-base leading-7 text-slate-600">
            Add the Firebase web credentials in `.env.local`, enable Authentication, Firestore, and Storage in your
            Firebase project, then restart the app.
          </p>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <div className="rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_30px_80px_rgba(15,23,42,0.06)]">
          <p className="text-sm font-medium text-slate-500">Loading your account...</p>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return (
      <div className="mx-auto grid max-w-6xl gap-6 px-4 py-10 sm:px-6 sm:py-12 lg:grid-cols-[1.02fr_0.98fr]">
        <div className="space-y-5 rounded-[1.8rem] border border-[#edd8ce] bg-white p-6 shadow-[0_30px_80px_rgba(15,23,42,0.07)] md:p-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#f2ddd3] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
            <Sparkles className="h-4 w-4" />
            Premium access layer
          </div>
          <h1 className="font-heading text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
            Sign in, verify once, and keep your profile photo locked.
          </h1>
          <p className="max-w-2xl text-[15px] leading-7 text-slate-600 sm:text-base">
            Meetzo now runs on authenticated accounts with premium filters, premium-only reporting, and a
            browser-side face verification flow before chat access opens.
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-[1.35rem] border border-black/10 bg-[#faf8f5] p-4">
              <UserRound className="h-5 w-5 text-[#d06242]" />
              <p className="mt-4 text-sm font-semibold text-slate-950">Firebase login</p>
              <p className="mt-2 text-sm leading-6 text-slate-600">Email/password authentication with a persistent account state.</p>
            </div>
            <div className="rounded-[1.35rem] border border-black/10 bg-[#faf8f5] p-4">
              <ShieldCheck className="h-5 w-5 text-[#d06242]" />
              <p className="mt-4 text-sm font-semibold text-slate-950">Identity verification</p>
              <p className="mt-2 text-sm leading-6 text-slate-600">One photo plus one live clip, matched locally before approval.</p>
            </div>
            <div className="rounded-[1.35rem] border border-black/10 bg-[#faf8f5] p-4">
              <Crown className="h-5 w-5 text-[#d06242]" />
              <p className="mt-4 text-sm font-semibold text-slate-950">Premium unlocks</p>
              <p className="mt-2 text-sm leading-6 text-slate-600">Rs 99 monthly or Rs 999 yearly for filters and special reports.</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {premiumPlanCards.map((plan) => (
              <div key={plan.id} className="rounded-[1.35rem] border border-black/10 bg-white p-4">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">{plan.label}</p>
                <p className="mt-3 font-heading text-3xl font-semibold text-slate-950">{plan.priceLabel}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">{plan.description}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[1.8rem] border border-black/10 bg-white p-6 shadow-[0_30px_80px_rgba(15,23,42,0.07)] md:p-8">
          <div className="flex rounded-full bg-[#f5efe9] p-1">
            <button
              type="button"
              onClick={() => setAuthMode("register")}
              className={`flex-1 rounded-full px-4 py-2.5 text-sm font-semibold transition ${
                authMode === "register" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"
              }`}
            >
              Create account
            </button>
            <button
              type="button"
              onClick={() => setAuthMode("signin")}
              className={`flex-1 rounded-full px-4 py-2.5 text-sm font-semibold transition ${
                authMode === "signin" ? "bg-white text-slate-950 shadow-sm" : "text-slate-500"
              }`}
            >
              Sign in
            </button>
          </div>

          <form onSubmit={handleAuthSubmit} className="mt-8 space-y-4">
            {authMode === "register" ? (
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Full name</span>
                <input
                  type="text"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#e0b19f]"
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
                className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#e0b19f]"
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
                className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-[#e0b19f]"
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
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <div className="grid gap-8 xl:grid-cols-[0.92fr_1.08fr]">
        <div className="space-y-6">
          <div className="rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_36px_90px_rgba(15,23,42,0.07)]">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <StatusChip verified={profile.isVerified} />
                <h1 className="mt-5 font-heading text-4xl font-semibold tracking-tight text-slate-950">
                  Welcome back{profile.fullName ? `, ${profile.fullName}` : ""}.
                </h1>
                <p className="mt-3 text-base leading-7 text-slate-600">
                  Manage your membership, verification, and chat targeting from one place. Premium filters and reports
                  stay connected to your account status.
                </p>
              </div>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>

            {moderationBlockMessage ? (
              <div className="mt-6 rounded-[1.5rem] border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
                <div className="flex items-start gap-3">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
                  <div>
                    <p className="font-semibold">Account hold active</p>
                    <p className="mt-1 leading-6">{moderationBlockMessage}</p>
                  </div>
                </div>
              </div>
            ) : null}

            <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Completion</p>
                <p className="mt-3 font-heading text-4xl font-semibold text-slate-950">{profileCompleteness}%</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Readiness based on profile, verification, and plan access.</p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Plan</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">{currentPlanLabel}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.premiumStatus === "active" ? "Premium benefits are active right now." : "Upgrade to unlock filters and premium reports."}
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Filter access</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">{profile.canUseGenderFilter ? "Unlocked" : "Premium required"}</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Girls or boys filters only work on active premium accounts.</p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Report access</p>
                <p className="mt-3 text-lg font-semibold text-slate-950">
                  {profile.canUseSpecialReports ? "Premium moderation live" : "Locked on free"}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Multiple premium-member reports are required before identity enforcement changes.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_36px_90px_rgba(15,23,42,0.07)]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="font-heading text-2xl font-semibold text-slate-950">Plans and premium access</h2>
                <p className="mt-3 text-sm leading-7 text-slate-600">
                  Premium members get gender filters and special reporting. Free members can still complete identity
                  verification, but they stay on the everyone filter and do not get report controls.
                </p>
              </div>
              <div className="rounded-full border border-[#ecd4ca] bg-[#fff6f1] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
                Razorpay billing
              </div>
            </div>

            <div className="mt-6 grid gap-4 xl:grid-cols-3">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                  <WalletCards className="h-4 w-4 text-[#d06242]" />
                  Free
                </div>
                <p className="mt-4 font-heading text-4xl font-semibold text-slate-950">{planCatalog.free.priceLabel}</p>
                <p className="mt-3 text-sm leading-6 text-slate-600">{planCatalog.free.description}</p>
                <div className="mt-5 rounded-[1.25rem] border border-black/10 bg-white px-4 py-3 text-sm text-slate-600">
                  Active for everyone by default.
                </div>
              </div>

              {premiumPlanCards.map((plan) => {
                const planId = plan.id as "premium_monthly" | "premium_yearly";
                const isCurrentPlan = profile.planTier === planId && profile.premiumStatus === "active";
                const isBusy = billingPlanId === planId;

                return (
                  <div key={plan.id} className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-950">
                      <Crown className="h-4 w-4 text-[#d06242]" />
                      {plan.label}
                    </div>
                    <p className="mt-4 font-heading text-4xl font-semibold text-slate-950">{plan.priceLabel}</p>
                    <p className="mt-3 text-sm leading-6 text-slate-600">{plan.description}</p>
                    <div className="mt-5 space-y-2 text-sm text-slate-600">
                      <p>Gender filters unlock on active premium.</p>
                      <p>Special report reasons unlock for premium members.</p>
                      <p>Identity-related actions require multiple premium reports.</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => startPremiumCheckout(planId)}
                      disabled={isBusy || profile.moderationStatus === "banned"}
                      className={`mt-6 inline-flex w-full items-center justify-center rounded-full px-5 py-3 text-sm font-semibold transition ${
                        isCurrentPlan
                          ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "bg-slate-950 text-white hover:bg-slate-800"
                      } disabled:cursor-not-allowed disabled:opacity-60`}
                    >
                      {isCurrentPlan ? "Current active plan" : isBusy ? "Opening checkout..." : `Upgrade to ${plan.shortLabel}`}
                    </button>
                  </div>
                );
              })}
            </div>

            {billingMessage ? (
              <div className="mt-5 rounded-[1.5rem] border border-emerald-200 bg-emerald-50 px-4 py-4 text-sm text-emerald-700">
                {billingMessage}
              </div>
            ) : null}

            {billingError ? (
              <div className="mt-5 rounded-[1.5rem] border border-red-200 bg-red-50 px-4 py-4 text-sm text-red-700">
                {billingError}
              </div>
            ) : null}
          </div>

          <div className="rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_36px_90px_rgba(15,23,42,0.07)]">
            <h2 className="font-heading text-2xl font-semibold text-slate-950">Profile and matching controls</h2>
            <p className="mt-3 text-sm leading-7 text-slate-600">
              Your gender is self-selected, while your identity verification compares face photo and live video locally
              before approval. Free members stay on everyone mode, while premium unlocks girls or boys filters.
            </p>

            <div className="mt-6 grid gap-4">
              <label className="block">
                <span className="mb-2 block text-sm font-medium text-slate-800">Display name</span>
                <input
                  type="text"
                  value={editableName}
                  onChange={(event) => setEditableName(event.target.value)}
                  className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-base text-slate-950 outline-none transition focus:border-[#e0b19f] sm:text-sm"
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
                  className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-base text-slate-950 outline-none transition focus:border-[#e0b19f] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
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
                  onClick={() =>
                    saveProfileChanges({
                      fullName: editableName.trim(),
                      matchPreference: profile.canUseGenderFilter ? editableMatchPreference : "everyone",
                    })
                  }
                  className="inline-flex items-center justify-center rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Save profile settings
                </button>
              </div>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-sm font-semibold text-slate-950">Identity moderation</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.identityReportCount > 0
                    ? `${profile.identityReportCount} distinct premium-member identity reports recorded so far.`
                    : "No identity-related premium moderation signals recorded yet."}
                </p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="text-sm font-semibold text-slate-950">Locked avatar</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {profile.avatarLocked
                    ? "Your profile photo is locked to your verified identity."
                    : "Your next successful verification will lock the profile photo."}
                </p>
              </div>
            </div>

            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href={chatReady ? "/chat/text" : "/account"}
                className={`inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold transition ${
                  chatReady
                    ? "bg-slate-950 text-white hover:bg-slate-800"
                    : "cursor-not-allowed border border-black/10 bg-slate-100 text-slate-400"
                }`}
              >
                Open text chat
              </Link>
              <Link
                href={chatReady ? "/chat/video" : "/account"}
                className={`inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold transition ${
                  chatReady
                    ? "border border-black/10 bg-white text-slate-900 hover:bg-slate-50"
                    : "cursor-not-allowed border border-black/10 bg-slate-100 text-slate-400"
                }`}
              >
                Open video chat
              </Link>
            </div>

            {!chatReady ? (
              <div className="mt-5 rounded-[1.5rem] border border-[#ecd4ca] bg-[#fff6f1] px-4 py-4 text-sm text-[#7b4a38]">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                  <p>
                    Chat access opens only when identity verification is complete and the account is not under a
                    moderation hold.
                  </p>
                </div>
              </div>
            ) : null}
          </div>
        </div>

        <IdentityVerificationStudio uid={user.uid} profile={profile} onProfileUpdate={updateUserProfile} />
      </div>
    </div>
  );
}
