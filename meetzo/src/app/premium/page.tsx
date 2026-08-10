"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { Crown, Check, Shield, Eye, Heart, ArrowRight } from "lucide-react";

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

  if (authLoading || !user) return null;

  return (
    <div className="min-h-full px-4 py-10 md:py-16 hero-gradient-bg">
      <div className="mx-auto max-w-4xl">
        <div className="mb-12 text-center">
          <div className="relative mx-auto mb-6 inline-block">
            <div className="absolute inset-0 animate-pulse rounded-full bg-accent-500/20 blur-2xl" />
            <div className="relative flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-primary shadow-2xl shadow-primary-500/30">
              <Crown size={40} className="text-white" />
            </div>
          </div>
          <h1 className="text-4xl font-black text-gray-900 tracking-tight md:text-5xl mb-3">Get Meetzo <span className="text-gradient-primary">Premium</span></h1>
          <p className="text-lg text-gray-500 font-medium max-w-lg mx-auto">Unlock all features, see who likes you, and find your perfect match faster.</p>
        </div>

        {/* Feature Highlights */}
        <div className="mb-12 grid gap-4 sm:grid-cols-3">
          {[
            { icon: Heart, label: "Unlimited Likes", desc: "No daily limits" },
            { icon: Eye, label: "See Who Liked", desc: "Know your admirers" },
            { icon: Shield, label: "Verified Badge", desc: "Build trust instantly" },
          ].map((item) => (
            <div key={item.label} className="premium-card rounded-3xl p-6 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-50 text-primary-500">
                <item.icon size={24} />
              </div>
              <h3 className="text-base font-bold text-gray-900">{item.label}</h3>
              <p className="mt-1 text-sm font-medium text-gray-500">{item.desc}</p>
            </div>
          ))}
        </div>

        {/* Pricing Grid */}
        <div className="mb-10 grid gap-6 md:grid-cols-2">
          {plans.map((plan) => (
            <button
              key={plan.id}
              onClick={() => setSelectedPlan(plan.id)}
              className={`relative flex flex-col w-full min-w-0 rounded-3xl p-8 text-left transition-all duration-300 ${
                selectedPlan === plan.id
                  ? "bg-white border-2 border-primary-500 shadow-xl shadow-primary-500/10 scale-[1.02]"
                  : "premium-card hover:border-primary-200"
              }`}
            >
              {plan.popular && (
                <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-primary px-4 py-1.5 text-xs font-bold text-white shadow-lg shadow-primary-500/30">
                  BEST VALUE
                </span>
              )}
              <div className="flex items-center justify-between w-full mb-6">
                <div>
                  <h3 className="text-lg font-bold text-gray-500 uppercase tracking-wider">{plan.label}</h3>
                  <div className="mt-2 flex items-baseline gap-1">
                    <span className="text-4xl font-black text-gray-900">{plan.price}</span>
                    <span className="text-base font-medium text-gray-500">{plan.period}</span>
                  </div>
                </div>
                <div
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition-all duration-300 ${
                    selectedPlan === plan.id
                      ? "bg-primary-500 shadow-md shadow-primary-500/30"
                      : "bg-gray-100"
                  }`}
                >
                  {selectedPlan === plan.id && <Check size={18} className="text-white" strokeWidth={3} />}
                </div>
              </div>
              <div className="mt-2 flex flex-col gap-3 w-full border-t border-gray-100 pt-6">
                {plan.features.map((f) => (
                  <span key={f} className="flex items-center gap-3 text-sm font-medium text-gray-700">
                    <Check size={16} className="text-primary-500 shrink-0" strokeWidth={3} /> {f}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>

        <div className="max-w-md mx-auto">
          <button
            onClick={handleSubscribe}
            disabled={processing}
            className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-primary py-5 text-lg font-bold text-white shadow-xl shadow-primary-500/30 transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
          >
            {processing ? (
              "Processing..."
            ) : (
              <>
                Subscribe for {plans.find((p) => p.id === selectedPlan)?.price}
                <ArrowRight size={20} />
              </>
            )}
          </button>
          <p className="mt-4 text-center text-xs font-medium text-gray-400">
            Secure payment via Razorpay. Cancel anytime in your account settings.
          </p>
        </div>
      </div>
    </div>
  );
}
