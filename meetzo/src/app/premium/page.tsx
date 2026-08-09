"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { Crown, Check, Zap, Heart, Eye, Shield, Sparkles } from "lucide-react";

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
    <div className="min-h-screen px-4 pb-24 pt-6 md:pb-8 md:pt-20">
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-8 text-center">
          <Crown size={40} className="mx-auto mb-3 text-accent-400" />
          <h1 className="text-3xl font-black text-white">Go Premium</h1>
          <p className="mt-2 text-slate-400">Unlock all features and find matches faster</p>
        </div>

        {/* Premium features */}
        <div className="mb-8 grid gap-3 sm:grid-cols-3">
          {[
            { icon: Heart, label: "Unlimited Likes", desc: "No daily limits" },
            { icon: Eye, label: "See Who Liked", desc: "Know your admirers" },
            { icon: Shield, label: "Verified Badge", desc: "Build trust" },
          ].map((item) => (
            <div key={item.label} className="rounded-2xl border border-surface-border bg-surface-card p-4 text-center">
              <item.icon size={24} className="mx-auto mb-2 text-primary-400" />
              <h3 className="text-sm font-semibold text-white">{item.label}</h3>
              <p className="text-xs text-slate-500">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Plans */}
        <div className="mb-6 space-y-3">
          {plans.map((plan) => (
            <button
              key={plan.id}
              onClick={() => setSelectedPlan(plan.id)}
              className={`relative w-full rounded-2xl border p-4 text-left transition-all ${
                selectedPlan === plan.id
                  ? "border-primary-500 bg-primary-500/10"
                  : "border-surface-border bg-surface-card hover:border-surface-border"
              }`}
            >
              {plan.popular && (
                <span className="absolute -top-2 right-4 rounded-full bg-accent-500 px-3 py-0.5 text-[10px] font-bold text-white">
                  BEST VALUE
                </span>
              )}
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-white">{plan.label}</h3>
                  <div className="mt-1">
                    <span className="text-2xl font-black text-white">{plan.price}</span>
                    <span className="text-sm text-slate-400">{plan.period}</span>
                  </div>
                </div>
                <div
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${
                    selectedPlan === plan.id
                      ? "border-primary-500 bg-primary-500"
                      : "border-slate-600"
                  }`}
                >
                  {selectedPlan === plan.id && <Check size={14} className="text-white" />}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {plan.features.map((f) => (
                  <span key={f} className="flex items-center gap-1 text-xs text-slate-400">
                    <Check size={10} className="text-green-400" /> {f}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>

        {/* Subscribe button */}
        <button
          onClick={handleSubscribe}
          disabled={processing}
          className="w-full rounded-xl gradient-bg py-4 text-lg font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {processing ? "Processing..." : `Subscribe Now - ${plans.find((p) => p.id === selectedPlan)?.price}`}
        </button>

        <p className="mt-3 text-center text-xs text-slate-500">
          Secure payment via Razorpay. Cancel anytime.
        </p>
      </div>
    </div>
  );
}
