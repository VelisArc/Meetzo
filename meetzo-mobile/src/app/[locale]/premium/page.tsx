"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import {
  Crown, Heart, Eye, Zap, Flame, Star, Globe, Clock, Gift, ArrowRight, Sparkles,
} from "lucide-react";
import { isPremiumActive } from "@/lib/plans";
import { getReferralProgram, type ReferralProgram } from "@/lib/database";
import { openStoreSubscriptionManagement } from "@/lib/iap";
import { Capacitor } from "@capacitor/core";

const features = [
  { icon: Heart, labelKey: "unlimitedLikes", descKey: "unlimitedLikesDesc", color: "text-rose-500" },
  { icon: Eye, labelKey: "seeWhoLiked", descKey: "seeWhoLikedDesc", color: "text-blue-500" },
  { icon: Globe, labelKey: "passport", descKey: "passportDesc", color: "text-emerald-500" },
  { icon: Zap, labelKey: "weeklySuperLikes", descKey: "weeklySuperLikesDesc", color: "text-amber-500" },
  { icon: Flame, labelKey: "profileBoost", descKey: "profileBoostDesc", color: "text-orange-500" },
  { icon: Star, labelKey: "premiumBadge", descKey: "premiumBadgeDesc", color: "text-violet-500" },
];

/**
 * The app's Premium surface.
 *
 * Store billing is paused by product decision, so this page never starts a
 * checkout and never shows a price: it says the paid plans are coming soon and
 * gives the app-only referral trial its home. Existing Play subscribers keep
 * the "manage subscription" hand-off — Google requires a paying user to be able
 * to reach the store's cancel page from inside the app.
 */
export default function PremiumPage() {
  const router = useRouter();
  const t = useTranslations("premium");
  const tt = useTranslations("trial");
  const { user, loading: authLoading } = useAuth();
  const { profile } = useAppStore();
  const [program, setProgram] = useState<ReferralProgram | null>(null);
  const [onNativeStore, setOnNativeStore] = useState(false);

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    setOnNativeStore(Capacitor.isNativePlatform());
  }, []);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    void getReferralProgram().then((data) => {
      if (alive) setProgram(data);
    });
    return () => {
      alive = false;
    };
  }, [user]);

  if (authLoading) return null;
  if (!user) return null;

  const premiumActive = isPremiumActive(profile);
  const trialActive = Boolean(program?.reward.active);
  const trialExpired = Boolean(program?.reward.granted && !program.reward.active);
  const qualified = program?.qualified ?? 0;
  const target = program?.threshold ?? 2;
  const reviewCount = program?.review ?? 0;
  const expiryLabel = profile?.premiumExpiresAt
    ? new Date(profile.premiumExpiresAt).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })
    : "";

  return (
    <div className="min-h-full bg-surface pb-16">
      <div className="flex items-center justify-between px-4 py-3 border-b border-black/5">
        <div>
          <h1 className="text-lg font-bold text-primary">{t("title")}</h1>
          <p className="text-[10px] text-primary-muted uppercase tracking-wider">{t("subtitle")}</p>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-5">
        {premiumActive ? (
          <div className="relative overflow-hidden rounded-3xl bg-primary px-5 py-6 text-white">
            <div
              className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full opacity-40"
              style={{ background: "radial-gradient(circle, rgba(212,175,55,0.55), transparent 68%)" }}
              aria-hidden
            />
            <div className="relative flex items-start gap-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20">
                <Crown size={24} className="text-accent" />
              </div>
              <div className="min-w-0">
                <span className="inline-flex items-center rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent ring-1 ring-white/15">
                  {trialActive ? tt("trialTag") : tt("memberTag")}
                </span>
                <h2 className="mt-2 text-xl font-semibold leading-snug">
                  {trialActive ? tt("activeTitle") : tt("memberActiveTitle")}
                </h2>
                <p className="mt-1 text-[12.5px] leading-relaxed text-white/70">
                  {tt("activeBody", { date: expiryLabel })}
                </p>
                <button
                  onClick={() => router.push("/referral")}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3.5 py-2 text-[12px] font-semibold text-white ring-1 ring-white/20 transition-colors hover:bg-white/15"
                >
                  {tt("openTrial")}
                  <ArrowRight size={14} />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border border-black/[0.07] bg-surface p-5 shadow-[0_1px_2px_rgba(26,26,26,0.03)]">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-amber-700 ring-1 ring-amber-500/20">
                <Clock size={12} />
                {tt("comingSoon")}
              </span>
            </div>
            <h2 className="mt-3 text-xl font-semibold text-primary">{tt("comingSoonTitle")}</h2>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-primary-muted">{tt("comingSoonBody")}</p>
            <p className="mt-3 text-[11.5px] leading-relaxed text-primary-muted/80">{tt("paidPausedNote")}</p>
          </div>
        )}

        {/* The free month is the only route to Premium while billing is paused. */}
        {!trialActive && (
          <div className="mt-4 overflow-hidden rounded-3xl border border-amber-200/70 bg-gradient-to-br from-amber-50 via-white to-white p-5">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 ring-1 ring-amber-500/20">
                <Gift size={20} className="text-amber-600" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[15px] font-semibold leading-snug text-primary">{tt("cardTitle")}</h3>
                <p className="mt-1 text-[12px] leading-relaxed text-primary-muted">{tt("cardBody")}</p>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-2">
              {Array.from({ length: target }).map((_, index) => (
                <span
                  key={index}
                  className={`h-2 flex-1 rounded-full ${index < qualified ? "bg-amber-500" : "bg-black/[0.07]"}`}
                />
              ))}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <p className="text-[11.5px] font-medium text-primary-muted">
                {tt("progress", { count: qualified, target })}
              </p>
              {reviewCount > 0 && (
                <p className="text-[11px] font-medium text-amber-700">{tt("reviewNote")}</p>
              )}
            </div>

            {trialExpired && (
              <p className="mt-2 text-[11.5px] leading-relaxed text-rose-600">{tt("expiredBody", { date: expiryLabel })}</p>
            )}

            <button
              onClick={() => router.push("/referral")}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-[12.5px] font-semibold text-white transition-colors hover:bg-primary/90"
            >
              {qualified > 0 ? tt("continueInviting") : tt("inviteCta")}
              <ArrowRight size={15} />
            </button>
          </div>
        )}

        <div className="mt-7 grid grid-cols-2 gap-2.5 md:grid-cols-3">
          {features.map((item) => (
            <div
              key={item.labelKey}
              className="rounded-2xl border border-primary/10 bg-white p-3 text-center transition-all duration-200 hover:border-primary/20 hover:shadow-md"
            >
              <div className="mb-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-primary/5">
                <item.icon size={16} className={item.color} />
              </div>
              <h3 className="text-xs font-semibold text-primary">{t(item.labelKey)}</h3>
              <p className="mt-0.5 text-[10px] text-primary-muted">{t(item.descKey)}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 rounded-2xl border border-black/[0.07] bg-surface p-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-primary-muted">
            <Sparkles size={14} className="text-amber-500" />
            {tt("fairTitle")}
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-primary-muted">{tt("fairBody")}</p>
        </div>

        <div className="mt-8 border-t border-gray-100 pt-6 text-center text-[11px] leading-relaxed text-primary-muted">
          {tt("pausedFooter")}
        </div>

        {onNativeStore && (
          <button
            onClick={() => { void openStoreSubscriptionManagement(); }}
            className="mx-auto mt-3 block text-xs font-semibold text-primary-muted underline underline-offset-2 hover:text-primary"
          >
            {t("manageSubscription")}
          </button>
        )}
      </div>
    </div>
  );
}
