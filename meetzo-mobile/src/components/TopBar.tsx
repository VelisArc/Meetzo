"use client";

import { useAppStore } from "@/lib/store";
import { Link, useRouter, usePathname } from "@/i18n/navigation";
import { Flame, Menu, SlidersHorizontal, Crown, Star, Eye, Zap } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useFiltersStore, countActiveFilters } from "@/lib/filters";
import { useTranslations } from "next-intl";

import { useAuth } from "@/components/AuthProvider";
import { isPremiumActive } from "@/lib/plans";
import NotificationBell from "@/components/NotificationBell";
import AppFeaturesDrawer from "@/components/AppFeaturesDrawer";

export default function TopBar() {
  const { profile } = useAppStore();
  const filters = useFiltersStore((s) => s.filters);
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("nav");
  const tnc = useTranslations("notificationsCenter");
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const [likesMenuOpen, setLikesMenuOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notificationCount, setNotificationCount] = useState(0);
  const activeMatch = useAppStore((s) => s.activeMatch);
  const activeMatchId = useAppStore((s) => s.activeMatchId);
  const closeMoreDrawer = useCallback(() => setMoreOpen(false), []);
  const openSettingsFromDrawer = useCallback(() => {
    closeMoreDrawer();
    window.setTimeout(() => window.dispatchEvent(new Event("open-settings")), 180);
  }, [closeMoreDrawer]);

  // Close the likes menu whenever the route changes.
  useEffect(() => {
    setLikesMenuOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isChatWindow = isChatRoute && (Boolean(activeMatch) || Boolean(activeMatchId));

  // Super Like from the top bar: when already on Discover the deck reacts to
  // the custom event; from any other route we stash a flag and land on
  // Discover, which fires it as soon as the top card is ready.
  // Super Likes come from the Premium weekly allowance or from top-up packs,
  // which free accounts can buy too. Only block when both are exhausted.
  const isPremiumNow = isPremiumActive(profile);
  const isSuperLikeUnlocked = profile != null && (isPremiumNow || (profile.superLikesRemaining ?? 0) > 0);

  const handleSuperLikeFromMenu = () => {
    setLikesMenuOpen(false);
    // Nothing to send: offer the pack/Premium page instead of dispatching an
    // intent the server rejects.
    if (!isSuperLikeUnlocked) {
      router.push("/premium");
      return;
    }
    try { sessionStorage.setItem("meetzo_pending_super_like", "1"); } catch { /* private mode */ }
    if (pathname === "/") {
      window.dispatchEvent(new Event("meetzo-super-like"));
    } else {
      router.push("/");
    }
  };

  // Never render the dashboard header while auth is still resolving or for
  // signed-out / onboarding users — otherwise the app shell flashes before
  // the account exists (visible on every cold start).
  if (pathname === "/auth" || pathname === "/admin" || authLoading || !user || needsOnboarding || isChatWindow) return null;

  // Counts the same things the sheet counts, from one shared function, so the
  // badge and the sheet cannot drift apart as controls are added.
  const activeFilterCount = countActiveFilters(filters);

  return (
    <div className="lg:hidden flex items-center justify-between px-3.5 pt-[calc(0.6rem+env(safe-area-inset-top))] pb-2.5 shrink-0 bg-surface border-b border-black/5 relative z-50">
      {/* Brand */}
      {/* Prefetch off: in Next 16's static export the locale root resolves to
          the dynamic-segment fallback payload (`__next.$d$locale.__PAGE__.txt`),
          which does not exist on disk — Capacitor logs a failed asset open on
          every revalidation. These pages are local; prefetch buys nothing. */}
      <Link href="/" prefetch={false} className="flex items-center gap-1.5">
        <div className="w-8 h-8 flex items-center justify-center">
          <Image src="/icon.png?v=2" alt="Meetzo" width={32} height={32} className="object-contain" priority />
        </div>
        <span className="font-serif text-[22px] font-medium tracking-tight text-primary">Meetzo</span>
      </Link>
      
      <div className="flex items-center gap-1 sm:gap-2">
        <NotificationBell onCountChange={setNotificationCount} />
        {/* Likes Remaining Counter — opens the like-actions popup (Super Like, likes, premium) */}
        <div className="relative">
          <button
            className="flex items-center gap-1.5 h-9 px-2.5 sm:px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 rounded-full shadow-sm transition-colors"
            onClick={() => setLikesMenuOpen((v) => !v)}
            aria-label={t("likesLeft")}
            title={t("likesLeft")}
          >
            <Flame size={16} strokeWidth={2.5} fill="currentColor" />
            <span className="text-sm font-extrabold text-primary">
              {profile
                ? (isPremiumNow ? "∞" : (profile.likesRemaining ?? 10))
                : "10"}
            </span>
          </button>

          {likesMenuOpen && (
            <>
              {/* Dismiss on outside tap. Close on click only — closing on
                  touchstart let the follow-up synthesized click fall through
                  to the likes button underneath and instantly re-open the
                  popup, which is why the menu felt impossible to close. */}
              <div
                className="fixed inset-0 z-[55] bg-transparent"
                onClick={() => setLikesMenuOpen(false)}
              />
              <div
                className="absolute right-0 top-11 z-[56] w-60 origin-top-right rounded-2xl border border-black/5 bg-white p-1.5 shadow-2xl shadow-black/10 animate-in fade-in-0 zoom-in-95 duration-150"
              >
                  {/* Super Like */}
                  <button
                    onClick={handleSuperLikeFromMenu}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-500">
                      <Star size={15} fill="currentColor" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold text-primary">{t("likesMenu.superLike")}</span>
                      <span className="block truncate text-[10px] text-primary-muted">
                        {isPremiumNow
                          ? t("likesMenu.superLikePremium", { count: profile?.superLikesRemaining ?? 0 })
                          : (profile?.superLikesRemaining ?? 0) > 0
                            ? t("likesMenu.superLikeCredits", { count: profile?.superLikesRemaining ?? 0 })
                            : t("likesMenu.superLikeNone")}
                      </span>
                    </span>
                  </button>

                  {/* Daily Likes */}
                  <button
                    onClick={() => { setLikesMenuOpen(false); router.push("/premium"); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                      <Flame size={15} fill="currentColor" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold text-primary">
                        {isPremiumNow ? t("likesMenu.unlimitedDailyLikes") : t("likesMenu.dailyLikes")}
                      </span>
                      <span className="block text-[10px] text-primary-muted">
                        {isPremiumNow
                          ? t("likesMenu.premiumActive")
                          : t("likesMenu.dailyLikesLeft", { count: profile?.likesRemaining ?? 10 })}
                      </span>
                    </span>
                  </button>

                  {/* See who liked you */}
                  <button
                    onClick={() => { setLikesMenuOpen(false); router.push("/activity"); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-500">
                      <Eye size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold text-primary">{t("likesMenu.seeWhoLiked")}</span>
                      <span className="block text-[10px] text-primary-muted">{t("likesMenu.seeWhoLikedDesc")}</span>
                    </span>
                  </button>

                  {/* Unlimited likes / premium */}
                  <button
                    onClick={() => { setLikesMenuOpen(false); router.push("/premium"); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary/5"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                      <Zap size={15} fill="currentColor" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold text-primary">{t("likesMenu.vip")}</span>
                      <span className="block text-[10px] text-primary-muted">{t("likesMenu.vipDesc")}</span>
                    </span>
                  </button>
              </div>
            </>
          )}
        </div>

        {/* Filter Button */}
        <button
          onClick={() => window.dispatchEvent(new Event("open-filters"))}
          className="relative flex items-center justify-center w-10 h-10 text-primary/70 hover:text-primary hover:bg-primary/5 rounded-full transition-colors"
          aria-label={t("filters")}
        >
          <SlidersHorizontal size={20} />
          {activeFilterCount > 0 && (
            <span className="absolute top-1.5 right-1.5 flex items-center justify-center min-w-[16px] h-[16px] px-1 text-[9px] font-extrabold text-white bg-rose-500 rounded-full shadow-xs animate-in zoom-in">
              {activeFilterCount}
            </span>
          )}
        </button>

        {/* Premium Upgrade */}
        <button
          onClick={() => router.push("/premium")}
          className="flex items-center justify-center w-10 h-10 text-amber-600 hover:bg-amber-500/10 rounded-full transition-colors"
          aria-label={t("premium")}
        >
          <Crown size={20} strokeWidth={2.5} />
        </button>
        
        {/* More features and notifications */}
        <button
          onClick={() => setMoreOpen(true)}
          className={`relative w-10 h-10 flex items-center justify-center rounded-full transition-colors ${moreOpen ? "bg-primary/10 text-primary" : "text-primary/70 hover:text-primary hover:bg-primary/5"}`}
          aria-label={notificationCount > 0 ? `${t("more")} · ${tnc("title")} (${notificationCount > 99 ? "99+" : notificationCount})` : t("more")}
          aria-expanded={moreOpen}
          aria-haspopup="dialog"
          title={t("more")}
        >
          <Menu size={20} strokeWidth={2.25} />
          {notificationCount > 0 && <span aria-hidden="true" className="absolute right-0 top-0 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white">{notificationCount > 99 ? "99+" : notificationCount}</span>}
        </button>
      </div>
      <AppFeaturesDrawer
        open={moreOpen}
        onClose={closeMoreDrawer}
        onUnreadCountChange={setNotificationCount}
        onOpenSettings={openSettingsFromDrawer}
      />
    </div>
  );
}
