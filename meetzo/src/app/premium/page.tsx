"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { Crown, Check, Zap, Heart, Eye, Shield, Sparkles, Star, ArrowRight } from "lucide-react";

const plans = [
  {
    id: "premium_monthly",
    label: "Monthly",
    price: "Rs 99",
    period: "/month",
    amount: 9900,
    features: ["Unlimited likes", "See who liked you", "Advanced filters", "Verified badge", "Priority matching"],
  },
  {
    id: "premium_yearly",
    label: "Yearly",
    price: "Rs 999",
    period: "/year",
    amount: 99900,
    popular: true,
    features: ["Everything in Monthly", "Profile boost weekly", "Read receipts", "Incognito mode", "Save 15%"],
  },
];

export default function PremiumPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { profile } = useAppStore();
  const [selectedPlan, setSelectedPlan] = useState("premium_yearly");
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && !(window as any).Razorpay) {
      const script = document.createElement("script");
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.body.appendChild(script);
    }
  }, []);

  const handleSubscribe = async () => {
    if (!user) return;
    setProcessing(true);

    try {
      const res = await fetch("/api/billing/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: selectedPlan, uid: user.uid }),
      });
      const data = await res.json();

      if (!data.orderId) throw new Error("Failed to create order");

      const options = {
        key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: data.amount,
        currency: data.currency,
        name: "Meetzo Premium",
        description: `${selectedPlan === "premium_monthly" ? "Monthly" : "Yearly"} Subscription`,
        order_id: data.orderId,
        handler: async (response: any) => {
          const verifyRes = await fetch("/api/billing/verify-payment", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              uid: user.uid,
              planId: selectedPlan,
            }),
          });
          const verifyData = await verifyRes.json();
          if (verifyData.success) {
            router.push("/profile");
          }
        },
        prefill: { email: user.email, name: profile?.fullName },
        theme: { color: "#ec4899" },
      };

      const rzp = new (window as any).Razorpay(options);
      rzp.open();
    } catch (err) {
      console.error(err);
    }

    setProcessing(false);
  };

  if (authLoading) return null;
  if (!user) {
    router.push("/auth");
    return null;
  }

  return (
    <div className="min-h-screen w-full flex flex-col items-center px-4 pb-24 pt-6 md:pl-64 md:pb-12 md:pt-12 hero-gradient overflow-x-hidden">
      <div className="w-full max-w-4xl">
        <div className="mb-10 text-center">
          <div className="relative mx-auto mb-4 inline-block">
            <div className="absolute inset-0 animate-pulse rounded-full bg-accent-500/10 blur-xl" />
            <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl gradient-bg shadow-lg shadow-accent-500/30">
              <Crown size={32} className="text-white" />
            </div>
          </div>
          <h1 className="text-3xl font-black gradient-text">Go Premium</h1>
          <p className="mt-2 text-gray-500">Unlock all features and find matches faster</p>
        </div>

        <div className="mb-8 grid gap-3 sm:grid-cols-3">
          {[
            { icon: Heart, label: "Unlimited Likes", desc: "No daily limits" },
            { icon: Eye, label: "See Who Liked", desc: "Know your admirers" },
            { icon: Shield, label: "Verified Badge", desc: "Build trust" },
          ].map((item) => (
            <div key={item.label} className="glass-card rounded-2xl p-5 text-center card-shine">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl gradient-bg shadow-md shadow-primary-500/20">
                <item.icon size={22} className="text-white" />
              </div>
              <h3 className="text-sm font-bold text-gray-900">{item.label}</h3>
              <p className="mt-1 text-xs text-gray-400">{item.desc}</p>
            </div>
          ))}
        </div>

        <div className="mb-8 grid gap-4 lg:grid-cols-2">
          {plans.map((plan) => (
            <button
              key={plan.id}
              onClick={() => setSelectedPlan(plan.id)}
              className={`relative flex flex-col w-full min-w-0 h-full rounded-2xl p-5 text-left transition-all duration-200 ${
                selectedPlan === plan.id
                  ? "glass-card border-primary-300 shadow-lg shadow-primary-500/10"
                  : "glass-card hover:border-gray-200"
              }`}
            >
              {plan.popular && (
                <span className="absolute -top-2.5 right-4 rounded-full gradient-bg px-3 py-1 text-[10px] font-bold text-white shadow-md shadow-primary-500/20">
                  BEST VALUE
                </span>
              )}
              <div className="flex items-center justify-between w-full">
                <div>
                  <h3 className="font-bold text-gray-900">{plan.label}</h3>
                  <div className="mt-1.5 flex items-baseline gap-1">
                    <span className="text-3xl font-black gradient-text">{plan.price}</span>
                    <span className="text-sm text-gray-400">{plan.period}</span>
                  </div>
                </div>
                <div
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-all duration-200 ${
                    selectedPlan === plan.id
                      ? "border-primary-500 bg-primary-500 shadow-md shadow-primary-500/30"
                      : "border-gray-300"
                  }`}
                >
                  {selectedPlan === plan.id && <Check size={14} className="text-white" strokeWidth={3} />}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2 w-full">
                {plan.features.map((f) => (
                  <span key={f} className="flex items-center gap-1 text-xs text-gray-500">
                    <Check size={10} className="text-emerald-500" /> {f}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>

        <button
          onClick={handleSubscribe}
          disabled={processing}
          className="w-full rounded-xl gradient-bg py-4 text-lg font-bold text-white shadow-lg shadow-primary-500/20 transition-all duration-200 hover:brightness-110 hover:shadow-xl hover:shadow-primary-500/30 disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          {processing ? (
            "Processing..."
          ) : (
            <>
              Subscribe Now — {plans.find((p) => p.id === selectedPlan)?.price}
              <ArrowRight size={20} />
            </>
          )}
        </button>

        <p className="mt-3 text-center text-xs text-gray-400">
          Secure payment via Razorpay. Cancel anytime.
        </p>
      </div>
    </div>
  );
}
