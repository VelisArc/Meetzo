"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { Crown, Check, Heart, Eye, Shield, Zap, Flame, Star, ArrowRight, Loader2, Sparkles, MessageSquareHeart, Globe } from "lucide-react";
import { SUBSCRIPTION_PLANS, CONSUMABLE_PACKS, PLANS_BY_ID, isPremiumActive } from "@/lib/plans";
import { getProfile } from "@/lib/database";
import { getApiUrl } from "@/lib/api";
// Checkout funnel events → POST /api/events (the admin funnels group by `kind`).
import { track } from "@/lib/track";

interface RazorpayInstance {
  open: () => void;
}

interface RazorpayConstructor {
  new (options: RazorpayOptions): RazorpayInstance;
}

interface RazorpayOptions {
  key: string | undefined;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => void;
  prefill: { email: string | null | undefined; name: string | undefined };
  theme: { color: string };
  modal?: {
    ondismiss?: () => void;
  };
}

declare global {
  interface Window {
    Razorpay: RazorpayConstructor;
  }
}

const features = [
  { icon: Heart, labelKey: "unlimitedLikes", descKey: "unlimitedLikesDesc", color: "text-rose-500" },
  { icon: Eye, labelKey: "seeWhoLiked", descKey: "seeWhoLikedDesc", color: "text-blue-500" },
  { icon: Globe, labelKey: "verifiedBadge", descKey: "verifiedBadgeDesc", color: "text-emerald-500", customLabelKey: "passport", customDescKey: "passportDesc" },
  { icon: Zap, labelKey: "superLikes", descKey: "superLikesDesc", color: "text-amber-500", customLabelKey: "weeklySuperLikes", customDescKey: "weeklySuperLikesDesc" },
  { icon: Flame, labelKey: "profileBoost", descKey: "profileBoostDesc", color: "text-orange-500" },
  { icon: Star, labelKey: "premiumBadge", descKey: "premiumBadgeDesc", color: "text-purple-500" },
];

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(false);
      return;
    }
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.getElementById("razorpay-sdk") as HTMLScriptElement | null;
    if (existing) {
      if (window.Razorpay) {
        resolve(true);
        return;
      }
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.id = "razorpay-sdk";
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function PremiumPage() {
  const router = useRouter();
  const t = useTranslations("premium");
  const tc = useTranslations("common");
  const { user, loading: authLoading } = useAuth();
  // Redirect after commit, never as a render side effect.
  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);
  const { profile, setProfile } = useAppStore();
  const [selectedPlan, setSelectedPlan] = useState("premium_yearly");
  const [processing, setProcessing] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [isBoostActive, setIsBoostActive] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  const [discountPercent, setDiscountPercent] = useState<number | null>(null);
  const [couponMsg, setCouponMsg] = useState<string | null>(null);
  const [couponValidating, setCouponValidating] = useState(false);
  const [purchasingPackId, setPurchasingPackId] = useState<string | null>(null);
  const [purchaseSuccessMsg, setPurchaseSuccessMsg] = useState<string | null>(null);
  // null = still checking / unknown. Only a definite `false` blocks checkout;
  // a failed probe must never make the page look broken.
  const [gatewayAvailable, setGatewayAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(getApiUrl("/api/billing/providers"), { credentials: "include" });
        if (!res.ok) return;
        const data = (await res.json()) as { razorpay?: unknown };
        if (!cancelled && typeof data.razorpay === "boolean") {
          setGatewayAvailable(data.razorpay);
        }
      } catch {
        // Network failure: leave the buttons enabled and let create-order
        // report the real error instead of hiding checkout entirely.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Android handoff: the app opens /en/premium#plan=<id>&coupon=<code> so
  // the selected plan/promo carries over. Read from the fragment (not
  // useSearchParams) so the static export needs no Suspense boundary.
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const plan = params.get("plan");
    if (plan && PLANS_BY_ID[plan]) setSelectedPlan(plan);
    const coupon = params.get("coupon");
    if (coupon) setCouponCode(coupon.trim().toUpperCase());
  }, []);

  useEffect(() => {
    setIsBoostActive(!!(
      profile?.boostActive &&
      profile?.boostExpiresAt &&
      new Date(profile.boostExpiresAt).getTime() > Date.now()
    ));
  }, [profile?.boostActive, profile?.boostExpiresAt]);

  const handleSubscribe = async () => {
    if (!user) return;
    if (gatewayAvailable === false) {
      setCheckoutError(t("gatewayUnavailable"));
      return;
    }
    setProcessing(true);
    setCheckoutError(null);
    setPurchaseSuccessMsg(null);
    try {
      const isGatewayLoaded = await loadRazorpayScript();
      if (!isGatewayLoaded || !window.Razorpay) {
        setCheckoutError(t("gatewayLoading"));
        setProcessing(false);
        return;
      }

      const idToken = await user.getIdToken();
      const res = await fetch(getApiUrl("/api/billing/create-order"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        credentials: "include",
        body: JSON.stringify({
          planId: selectedPlan,
          uid: user.uid,
          couponCode: discountPercent ? couponCode.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.orderId) {
        throw new Error(data.error || "Failed to create order");
      }
      track("checkout_started", { kind: "plan", planId: selectedPlan });

      const plan = PLANS_BY_ID[selectedPlan];
      if (!plan) throw new Error("Unknown plan");
      const desc = `${t(plan.nameKey)} Premium Subscription`;
      const options: RazorpayOptions = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: data.amount,
        currency: data.currency || "INR",
        name: "Meetzo Premium",
        description: desc,
        order_id: data.orderId,
        handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const verifyToken = await user.getIdToken();
            const verifyRes = await fetch(getApiUrl("/api/billing/verify-payment"), {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${verifyToken}` },
              credentials: "include",
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                uid: user.uid,
                planId: selectedPlan,
              }),
            });
            const verifyData = await verifyRes.json();
            if (verifyRes.ok && verifyData.success) {
              track("purchase_completed", { kind: "plan", planId: selectedPlan });
              try {
                const fresh = await getProfile(user.uid, true);
                if (fresh) setProfile(fresh);
              } catch {
                // ignore
              }
              setPurchaseSuccessMsg(`🎉 ${t("premiumActivated")}`);
              setTimeout(() => {
                router.push("/profile");
              }, 1200);
            } else {
              setCheckoutError(verifyData.error || "Payment verification failed");
            }
          } catch (err: unknown) {
            setCheckoutError(err instanceof Error ? err.message : "Payment verification failed");
          } finally {
            setProcessing(false);
          }
        },
        prefill: { email: user.email, name: profile?.fullName },
        theme: { color: "#D4AF37" },
        modal: {
          ondismiss: () => {
            setProcessing(false);
          },
        },
      };
      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err: unknown) {
      console.error(err);
      setCheckoutError(err instanceof Error ? err.message : t("paymentFailed"));
      setProcessing(false);
    }
  };

  const handleApplyCoupon = async () => {
    if (!user) return;
    const code = couponCode.trim().toUpperCase();
    if (!code) {
      setDiscountPercent(null);
      setCouponMsg("Please enter a promo code.");
      return;
    }

    setCouponValidating(true);
    setCouponMsg(null);
    try {
      const res = await fetch(getApiUrl("/api/billing/validate-coupon"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        credentials: "include",
        body: JSON.stringify({ code, planId: selectedPlan }),
      });
      const data = await res.json();
      if (data.valid && data.discountPercent) {
        setDiscountPercent(data.discountPercent);
        setCouponMsg(`🎉 ${data.discountPercent}% discount applied! (${data.description || "Promo applied"})`);
      } else {
        setDiscountPercent(null);
        setCouponMsg(`❌ ${data.error || "Invalid coupon code"}`);
      }
    } catch {
      setDiscountPercent(null);
      setCouponMsg("❌ Could not validate coupon. Please try again.");
    }
    setCouponValidating(false);
  };

  const handleBuyPack = async (packId: string) => {
    if (!user) return;
    if (gatewayAvailable === false) {
      setCheckoutError(t("gatewayUnavailable"));
      return;
    }
    setPurchasingPackId(packId);
    setCheckoutError(null);
    setPurchaseSuccessMsg(null);
    try {
      const isGatewayLoaded = await loadRazorpayScript();
      if (!isGatewayLoaded || !window.Razorpay) {
        setCheckoutError(t("gatewayLoading"));
        setPurchasingPackId(null);
        return;
      }

      const idToken = await user.getIdToken();
      const res = await fetch(getApiUrl("/api/billing/create-order"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        credentials: "include",
        body: JSON.stringify({ planId: packId, uid: user.uid }),
      });
      const data = await res.json();
      if (!res.ok || !data.orderId) {
        throw new Error(data.error || "Failed to create order for pack");
      }
      track("checkout_started", { kind: "pack", planId: packId });

      const pack = PLANS_BY_ID[packId];
      const options: RazorpayOptions = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: data.amount,
        currency: data.currency || "INR",
        name: "Meetzo",
        description: pack ? t(pack.nameKey) : t("plans.topUpTitle"),
        order_id: data.orderId,
        handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
          try {
            const verifyToken = await user.getIdToken();
            const verifyRes = await fetch(getApiUrl("/api/billing/verify-payment"), {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${verifyToken}` },
              credentials: "include",
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                uid: user.uid,
                planId: packId,
              }),
            });
            const verifyData = await verifyRes.json();
            if (verifyRes.ok && verifyData.success) {
              track("purchase_completed", { kind: "pack", planId: packId });
              try {
                const fresh = await getProfile(user.uid, true);
                if (fresh) setProfile(fresh);
              } catch {
                // ignore
              }
              setPurchaseSuccessMsg(`🎉 ${t("packAdded", { plan: pack ? t(pack.nameKey) : packId })}`);
            } else {
              setCheckoutError(verifyData.error || "Payment verification failed");
            }
          } catch (err: unknown) {
            setCheckoutError(err instanceof Error ? err.message : "Payment verification failed");
          } finally {
            setPurchasingPackId(null);
          }
        },
        prefill: { email: user.email, name: profile?.fullName },
        theme: { color: "#D4AF37" },
        modal: {
          ondismiss: () => {
            setPurchasingPackId(null);
          },
        },
      };
      const rzp = new window.Razorpay(options);
      rzp.open();
    } catch (err: unknown) {
      console.error(err);
      setCheckoutError(err instanceof Error ? err.message : t("paymentFailed"));
      setPurchasingPackId(null);
    }
  };

  if (authLoading) return null;
  if (!user) return null;

  return (
    <div className="min-h-screen pb-14 lg:pb-0">
      <div className="max-w-4xl mx-auto px-4 py-6">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-amber-400 via-amber-500 to-amber-600 rounded-2xl shadow-lg shadow-amber-500/30 mb-4">
            <Crown size={32} className="text-white" />
          </div>
          <h1 className="text-3xl font-bold text-primary mb-2">{t("title")}</h1>
          <p className="text-primary-muted text-sm">{t("subtitle")}</p>
        </div>

        {/* Features Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5 mb-8">
          {features.map((item) => (
            <div key={item.labelKey} className="bg-white border border-primary/10 p-3 text-center rounded-2xl hover:shadow-md hover:border-primary/20 transition-all duration-200">
              <div className="inline-flex items-center justify-center w-8 h-8 bg-primary/5 rounded-full mb-1.5">
                <item.icon size={16} className={item.color} />
              </div>
              <h3 className="text-xs font-semibold text-primary">{item.customLabelKey ? t(item.customLabelKey) : t(item.labelKey)}</h3>
              <p className="text-[10px] text-primary-muted mt-0.5">{item.customDescKey ? t(item.customDescKey) : t(item.descKey)}</p>
            </div>
          ))}
        </div>

        {/* Plans */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          {/* Free plan */}
          <div className={`relative p-4 text-left rounded-2xl border-2 border-dashed transition-all duration-200 ${
            profile && !isPremiumActive(profile) ? "border-primary/40 bg-primary/[0.02]" : "border-primary/15 bg-white"
          }`}>
            {profile && !isPremiumActive(profile) && (
              <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 text-[9px] font-bold text-white bg-primary rounded-full shadow-sm">
                {t("current")}
              </span>
            )}
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-primary text-sm">{t("free")}</h3>
              <div className="flex h-4 w-4 items-center justify-center border-2 border-primary/20 rounded-full">
                <Check size={10} className="text-primary/40" strokeWidth={3} />
              </div>
            </div>
            <div className="mb-2">
              <span className="text-2xl font-bold text-primary">₹0</span>
              <span className="text-xs text-primary-muted">{t("forever")}</span>
            </div>
            <ul className="space-y-1.5">
              {t.raw("freeFeatures").map((f: string) => (
                <li key={f} className="flex items-center gap-1.5 text-[11px] text-primary-muted">
                  <Check size={12} className="text-primary/30 shrink-0" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>

          {SUBSCRIPTION_PLANS.map((plan) => (
            <button
              key={plan.id}
              onClick={() => setSelectedPlan(plan.id)}
              className={`relative p-4 text-left transition-all duration-200 border-2 rounded-2xl ${
                selectedPlan === plan.id
                  ? "border-primary bg-primary/[0.02] shadow-lg shadow-primary/5"
                  : "border-primary/10 bg-white hover:border-primary/30 hover:shadow-md"
              }`}
            >
              {plan.popular && (
                <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 text-[9px] font-bold text-white bg-gradient-to-r from-amber-500 to-amber-600 rounded-full shadow-sm whitespace-nowrap">
                  {t("mostPopular")}
                </span>
              )}
              <div className="flex items-start justify-between mb-2">
                <div>
                  <h3 className="font-semibold text-primary text-sm">{t(plan.nameKey)}</h3>
                  {isPremiumActive(profile) && profile?.planTier === plan.id ? (
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 bg-emerald-50 rounded-full">
                      {t("current")}
                    </span>
                  ) : plan.savingsKey ? (
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[9px] font-medium text-emerald-600 bg-emerald-50 rounded-full">
                      {t(plan.savingsKey)}
                    </span>
                  ) : null}
                </div>
                <div className={`flex h-4 w-4 items-center justify-center border-2 transition-all rounded-full ${
                  selectedPlan === plan.id || (isPremiumActive(profile) && profile?.planTier === plan.id)
                    ? "border-primary bg-primary"
                    : "border-primary/30"
                }`}>
                  {(selectedPlan === plan.id || (isPremiumActive(profile) && profile?.planTier === plan.id)) && (
                    <Check size={10} className="text-white" strokeWidth={3} />
                  )}
                </div>
              </div>
              <div className="mb-2">
                <span className="text-2xl font-bold text-primary">
                  {discountPercent ? `₹${Math.round(parseInt(plan.price.replace(/\D/g, "")) * (1 - discountPercent / 100))}` : plan.price}
                </span>
                <span className="text-xs text-primary-muted">{t(plan.periodKey)}</span>
              </div>
              <ul className="space-y-1.5">
                {plan.featureKeys.slice(0, 4).map((key) => (
                  <li key={key} className="flex items-center gap-1.5 text-[11px] text-primary-muted">
                    <Check size={12} className="text-emerald-500 shrink-0" />
                    <span>{t(key)}</span>
                  </li>
                ))}
              </ul>
            </button>
          ))}
        </div>

        {/* Promo Code Input Box */}
        <div className="mb-6 p-4 bg-white border border-primary/10 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xs">
          <div className="flex-1 w-full">
            <h4 className="text-xs font-bold text-primary mb-0.5">{t("promoTitle")}</h4>
            <p className="text-[10px] text-primary-muted">{t("promoHint")}</p>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              placeholder={t("promoPlaceholder")}
              className="px-3 py-2 text-xs font-bold uppercase border border-primary/20 rounded-xl focus:outline-none focus:border-amber-500 w-32"
            />
            <button
              onClick={() => void handleApplyCoupon()}
              disabled={couponValidating}
              className="px-4 py-2 text-xs font-semibold text-white bg-primary hover:bg-primary/90 rounded-xl transition-all disabled:opacity-50 flex items-center gap-1"
            >
              {couponValidating && <Loader2 size={12} className="animate-spin" />}
              <span>{t("apply")}</span>
            </button>
          </div>
        </div>
        {couponMsg && (
          <p className="text-xs text-center font-medium mb-6 text-amber-600">{couponMsg}</p>
        )}

        {/* Success / Error Notification */}
        {gatewayAvailable === false && (
          <div className="mb-6 p-4 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold text-center rounded-2xl shadow-xs">
            {t("gatewayUnavailable")}
          </div>
        )}
        {purchaseSuccessMsg && (
          <div className="mb-6 p-4 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold text-center rounded-2xl shadow-xs animate-in fade-in">
            {purchaseSuccessMsg}
          </div>
        )}
        {checkoutError && (
          <div className="mb-6 p-4 bg-rose-50 border border-rose-200 text-rose-600 text-xs font-bold text-center rounded-2xl shadow-xs">
            {checkoutError}
          </div>
        )}

        {/* A La Carte Booster Packs */}
        <div id="top-up-packs" className="mb-8 scroll-mt-24">
          <h3 className="text-sm font-bold text-primary mb-3 uppercase tracking-wider flex items-center gap-2">
            <Sparkles size={16} className="text-amber-500" />
            <span>{t("plans.topUpTitle")}</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {CONSUMABLE_PACKS.map((pack) => (
              <div key={pack.id} className="p-4 bg-white border border-primary/10 rounded-2xl flex items-center justify-between shadow-xs hover:border-primary/20 transition-all">
                <div className="min-w-0 pr-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-primary truncate">
                    {pack.consumableCredits?.superLikes ? (
                      <Star size={14} className="text-blue-500 shrink-0" />
                    ) : pack.consumableCredits?.boosts ? (
                      <Flame size={14} className="text-orange-500 shrink-0" />
                    ) : (
                      <MessageSquareHeart size={14} className="text-purple-500 shrink-0" />
                    )}
                    <span className="truncate">{t(pack.nameKey)}</span>
                  </div>
                  <p className="text-[10px] text-primary-muted mt-0.5">{pack.price} {t(pack.periodKey)}</p>
                </div>
                <button
                  onClick={() => void handleBuyPack(pack.id)}
                  disabled={purchasingPackId === pack.id || gatewayAvailable === false}
                  className="px-3.5 py-1.5 text-xs font-bold text-primary bg-primary/5 hover:bg-primary/10 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0 flex items-center gap-1 cursor-pointer"
                >
                  {purchasingPackId === pack.id && <Loader2 size={12} className="animate-spin" />}
                  <span>{t("plans.buy")}</span>
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Boost Section — status + purchase via top-up packs (no free boosts) */}
        {/* Boost status + purchase. Top-up boost packs are sold to free
            accounts too, so this section is visible to everyone. */}
        {profile && (
          <div className="bg-gradient-to-br from-orange-50 to-amber-50 border-2 border-amber-200 rounded-2xl p-5 mb-8 flex flex-col sm:flex-row items-start sm:items-center gap-4">
            <div className="inline-flex items-center justify-center w-11 h-11 bg-gradient-to-br from-orange-400 to-amber-500 rounded-xl shadow-md shadow-orange-500/20 shrink-0">
              <Flame size={22} className="text-white" />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-bold text-primary">{t("profileBoost")}</h3>
              <p className="text-xs text-primary-muted mt-0.5">
                {isBoostActive
                  ? t("boostActiveUntil", { date: new Date(profile.boostExpiresAt as string).toLocaleString() })
                  : t("boostDesc")}
              </p>
            </div>
            <a
              href="#top-up-packs"
              className="flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 rounded-xl transition-all disabled:opacity-50 shadow-md shadow-orange-500/20 shrink-0 cursor-pointer"
            >
              <Flame size={14} />
              {isBoostActive ? t("boostActive") : t("boostNow")}
            </a>
          </div>
        )}

        {/* CTA Button */}
        <button
          onClick={() => void handleSubscribe()}
          disabled={processing || gatewayAvailable === false}
          className="w-full py-4 text-sm font-semibold text-white uppercase tracking-wider bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 rounded-xl shadow-lg shadow-amber-500/25 cursor-pointer"
        >
          {processing ? (
            tc("processing")
          ) : (
            <>
              {t("subscribeTo", {
                plan: t(`plans.${selectedPlan}`),
                price: discountPercent
                  ? `₹${Math.round(parseInt((PLANS_BY_ID[selectedPlan]?.price || "0").replace(/\D/g, "")) * (1 - discountPercent / 100))}`
                  : (PLANS_BY_ID[selectedPlan]?.price || ""),
              })}
              <ArrowRight size={16} />
            </>
          )}
        </button>

        <p className="mt-3 text-center text-xs text-primary-muted">
          {t("securePayment")} Razorpay secure checkout.
        </p>

        {/* Feature Comparison Matrix */}
        <div className="mt-12 p-6 bg-white border border-primary/10 rounded-3xl shadow-xs">
          <div className="text-center mb-6">
            <h3 className="text-lg font-bold text-primary">{t("compareTiers")}</h3>
            <p className="text-xs text-primary-muted mt-1">{t("compareTiersSub")}</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="py-3 px-3 font-semibold text-primary">{t("colFeature")}</th>
                  <th className="py-3 px-2 text-center text-gray-500">{t("colFree")}</th>
                  <th className="py-3 px-2 text-center text-primary font-bold bg-amber-50/50 rounded-t-xl">Premium ⭐</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("dailyLikes")}</td>
                  <td className="py-3 px-2 text-center text-gray-500">10 / day</td>
                  <td className="py-3 px-2 text-center text-amber-600 font-bold bg-amber-50/50">{t("unlimited")}</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("seeWhoLikesRow")}</td>
                  <td className="py-3 px-2 text-center text-gray-400">{t("blurred")}</td>
                  <td className="py-3 px-2 text-center text-emerald-600 font-bold bg-amber-50/50">{t("fullAccess")}</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("superLikesPremium")}</td>
                  <td className="py-3 px-2 text-center text-gray-400">{t("notIncluded")}</td>
                  <td className="py-3 px-2 text-center text-amber-600 font-bold bg-amber-50/50">5 / Week ⭐</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("passport")}</td>
                  <td className="py-3 px-2 text-center text-emerald-600 font-bold">{t("anyCountry")}</td>
                  <td className="py-3 px-2 text-center text-emerald-600 font-bold bg-amber-50/50">{t("anyCountry")}</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("boostsRow")}</td>
                  <td className="py-3 px-2 text-center text-gray-400">✕</td>
                  <td className="py-3 px-2 text-center text-amber-600 font-bold bg-amber-50/50">{t("included")} 🚀</td>
                </tr>
                <tr>
                  <td className="py-3 px-3 font-medium text-primary">{t("incognitoRow")}</td>
                  <td className="py-3 px-2 text-center text-gray-400">✕</td>
                  <td className="py-3 px-2 text-center text-emerald-600 font-bold bg-amber-50/50 rounded-b-xl">{t("included")} 🕶️</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* FAQ Accordion */}
        <div className="mt-8 space-y-3">
          <h3 className="text-base font-bold text-primary mb-4 text-center">{t("faqTitle")}</h3>

          <details className="p-4 bg-white border border-primary/10 rounded-2xl group cursor-pointer">
            <summary className="text-xs font-bold text-primary list-none flex items-center justify-between">
              <span>{t("faqCancelQ")}</span>
              <span className="text-primary-muted group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <p className="text-xs text-primary-muted mt-2.5 leading-relaxed">
              {t("faqCancelA")}
            </p>
          </details>

          <details className="p-4 bg-white border border-primary/10 rounded-2xl group cursor-pointer">
            <summary className="text-xs font-bold text-primary list-none flex items-center justify-between">
              <span>{t("faqBillingQ")}</span>
              <span className="text-primary-muted group-open:rotate-180 transition-transform">▼</span>
            </summary>
            <p className="text-xs text-primary-muted mt-2.5 leading-relaxed">
              {t("faqBillingA")}
            </p>
          </details>
        </div>

        {/* Security & Trust Badges */}
        <div className="mt-10 py-6 border-t border-gray-100 flex items-center justify-center gap-6 text-center text-primary-muted flex-wrap">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Shield size={16} className="text-emerald-500" />
            <span>{t("ssl256")}</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Check size={16} className="text-blue-500" />
            <span>{t("securePaymentA")}</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <Star size={16} className="text-amber-500" />
            <span>{t("satisfaction")}</span>
          </div>
        </div>
      </div>

    </div>
  );
}
