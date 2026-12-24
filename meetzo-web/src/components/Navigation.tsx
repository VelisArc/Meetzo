"use client";

import { useState, useEffect, useCallback } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useFiltersStore, countActiveFilters } from "@/lib/filters";
import { useAppStore } from "@/lib/store";
import { Flame, Activity, Camera, MessageCircle, User, Crown, SlidersHorizontal, Star, Eye, Zap, Menu, Brain, CalendarDays, Sparkles as _Sparkles, ShoppingCart as _ShoppingCart, Shield as _Shield, Users as _Users } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import SettingsSheet from "@/components/SettingsSheet";
import AppFeaturesDrawer from "@/components/AppFeaturesDrawer";
import { useAuth } from "@/components/AuthProvider";
import { isPremiumActive } from "@/lib/plans";
import NotificationBell from "@/components/NotificationBell";

const primaryNavItems = [
  { href: "/" as const, icon: Flame, labelKey: "discover" },
  { href: "/activity" as const, icon: Activity, labelKey: "activity" },
  { href: "/moments" as const, icon: Camera, labelKey: "moments" },
  { href: "/chat" as const, icon: MessageCircle, labelKey: "chat" },
  { href: "/profile" as const, icon: User, labelKey: "profile" },
];

const desktopNavItems = [
  { href: "/" as const, icon: Flame, labelKey: "discover", xlOnly: false },
  { href: "/activity" as const, icon: Activity, labelKey: "activity", xlOnly: false },
  { href: "/moments" as const, icon: Camera, labelKey: "moments", xlOnly: false },
  { href: "/chat" as const, icon: MessageCircle, labelKey: "chat", xlOnly: false },
  { href: "/coach" as const, icon: Brain, labelKey: "coach", xlOnly: true },
  { href: "/capsules" as const, icon: CalendarDays, labelKey: "capsules", xlOnly: true },
  { href: "/profile" as const, icon: User, labelKey: "profile", xlOnly: false },
];

export default function Navigation() {
  const t = useTranslations("nav");
  const tnc = useTranslations("notificationsCenter");
  const pathname = usePathname();
  const filters = useFiltersStore((s) => s.filters);
  const { profile, matches } = useAppStore();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [notificationCount, setNotificationCount] = useState(0);
  const [claimableRewardsCount, setClaimableRewardsCount] = useState(0);
  const [likesMenuOpen, setLikesMenuOpen] = useState(false);
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const router = useRouter();
  const closeMoreMenu = useCallback(() => setMoreOpen(false), []);

  // Close transient navigation surfaces whenever the route changes.
  useEffect(() => {
    setLikesMenuOpen(false);
    setMoreOpen(false);
  }, [pathname]);

  if (pathname === "/auth" || pathname === "/admin" || pathname.startsWith("/admin/") || (!authLoading && !user)) return null;

  // Counts the same things the sheet counts, from one shared function, so the
  // badge and the sheet cannot drift apart as controls are added.
  const activeFilterCount = countActiveFilters(filters);

  const unreadMatchesCount = matches.filter((m) => (m.unreadBy || []).includes(profile?.uid || "")).length;
  const menuBadgeCount = notificationCount + claimableRewardsCount;
  const unreadBadgeLabel = menuBadgeCount > 99 ? "99+" : String(menuBadgeCount);
  const moreButtonLabel = menuBadgeCount > 0
    ? `${t("more")} · ${tnc("title")} (${unreadBadgeLabel})`
    : t("more");

  return (
    <>
      {/* Top Navbar — Clean, Borderless */}
      <nav className="fixed top-0 left-0 right-0 h-16 max-w-full overflow-x-clip bg-surface/95 backdrop-blur-xl z-50 transition-all">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left: Classic Luxury Brand Mark */}
          <Link href="/welcome" className="flex items-center gap-2 sm:gap-2.5 group transition-all duration-300 shrink-0">
            <div className="relative w-7 h-7 sm:w-8 sm:h-8 flex items-center justify-center transition-transform group-hover:scale-105 duration-300">
              <Image src="/icon.png?v=2" alt="Meetzo" width={32} height={32} className="object-contain" priority />
            </div>
            <div className="flex flex-col">
              <span className="font-serif text-lg sm:text-xl tracking-tight text-primary leading-none group-hover:text-black transition-colors font-medium">
                Meetzo
              </span>
              <span className="text-[7px] sm:text-[7.5px] uppercase tracking-[0.22em] sm:tracking-[0.25em] text-primary-muted font-semibold leading-tight mt-0.5">
                Exclusive
              </span>
            </div>
          </Link>

          {/* Center: Desktop Navigation Segment Pills */}
          <div className="hidden lg:flex items-center gap-0.5 xl:gap-1 p-1 bg-primary/[0.04] rounded-full min-w-0">
            {desktopNavItems.map((item) => {
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
              const Icon = item.icon;
              const label = t(item.labelKey);
              const hasBadge =
                (item.href === "/chat" && unreadMatchesCount > 0) ||
                (item.href === "/profile" && needsOnboarding);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative items-center gap-1.5 xl:gap-2 px-3 xl:px-3.5 py-1.5 text-xs whitespace-nowrap transition-all duration-200 rounded-full shrink-0 ${
                    item.xlOnly ? "hidden xl:flex" : "flex"
                  } ${
                    isActive
                      ? "text-primary bg-white shadow-xs font-semibold"
                      : "text-primary-muted hover:text-primary hover:bg-white/60 font-medium"
                  }`}
                >
                  <Icon size={14} strokeWidth={isActive ? 2.2 : 1.6} />
                  <span>{label}</span>
                  {hasBadge && (
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                  )}
                </Link>
              );
            })}
          </div>

          {/* Right: Actions — Classic, Clean, Premium */}
          <div className="flex items-center gap-0.5 sm:gap-1.5 shrink-0">
            <NotificationBell
              onCountChange={setNotificationCount}
              onClaimableRewardsChange={setClaimableRewardsCount}
            />
            {/* Likes Quota — opens the like-actions popup (Super Like, likes, premium) */}
            <div className="relative">
              <button
                onClick={() => setLikesMenuOpen((v) => !v)}
                title={t("likesLeft", { count: String(profile?.likesRemaining ?? 10) })}
                className="flex items-center gap-1.5 h-8.5 px-2.5 sm:px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 rounded-full transition-all duration-200 group shrink-0"
              >
                <Flame size={13} strokeWidth={2.5} fill="currentColor" className="group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold text-primary leading-none">
                  {isPremiumActive(profile) ? "∞" : (profile?.likesRemaining ?? 10)}
                </span>
              </button>

              <AnimatePresence>
                {likesMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-[55]" onClick={() => setLikesMenuOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.15, ease: "easeOut" }}
                      className="absolute right-0 top-10 z-[56] w-60 origin-top-right rounded-2xl border border-black/5 bg-white p-1.5 shadow-2xl shadow-black/10"
                    >
                      {/* Super Like */}
                      <button
                        onClick={() => {
                          setLikesMenuOpen(false);
                          // Premium gets the weekly allowance; top-up packs
                          // let free accounts send Super Likes too.
                          if (!isPremiumActive(profile) && (profile?.superLikesRemaining ?? 0) <= 0) {
                            router.push("/premium");
                            return;
                          }
                          try { sessionStorage.setItem("meetzo_pending_super_like", "1"); } catch { /* private mode */ }
                          if (pathname === "/" || pathname === "") {
                            window.dispatchEvent(new Event("meetzo-super-like"));
                          } else {
                            router.push("/");
                          }
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-primary/5"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-500">
                          <Star size={15} fill="currentColor" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-bold text-primary">{t("likesMenu.superLike")}</span>
                          <span className="block truncate text-[10px] text-primary-muted">
                            {isPremiumActive(profile)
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
                            {isPremiumActive(profile) ? t("likesMenu.unlimitedDailyLikes") : t("likesMenu.dailyLikes")}
                          </span>
                          <span className="block text-[10px] text-primary-muted">
                            {isPremiumActive(profile)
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
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>

            {/* Filter Button */}
            <button
              onClick={() => window.dispatchEvent(new Event("open-filters"))}
              className="relative flex items-center gap-1.5 h-8.5 px-2.5 sm:px-3 hover:bg-primary/5 rounded-full transition-all duration-200 text-primary group shrink-0"
              aria-label={t("filters")}
            >
              <SlidersHorizontal size={13} className="text-primary/70 group-hover:text-primary transition-colors" />
              <span className="text-xs font-medium hidden md:inline">{t("filters")}</span>
              {activeFilterCount > 0 && (
                <span className="flex items-center justify-center min-w-4 h-4 px-1 text-[9px] font-extrabold text-white bg-rose-500 rounded-full shadow-xs animate-in zoom-in-50">
                  {activeFilterCount}
                </span>
              )}
            </button>

            {/* Premium */}
            <Link
              href="/premium"
              className="flex items-center gap-1.5 h-8.5 px-2 sm:px-3 text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 text-[10px] font-bold uppercase tracking-[0.15em] rounded-full transition-all duration-200 shrink-0"
            >
              <Crown size={12} strokeWidth={2.5} />
              {/* `xs:` is not a default Tailwind breakpoint, so the label
                  never rendered at any width. */}
              <span className="hidden min-[440px]:inline">{t("premium")}</span>
            </Link>

            {/* App features and navigation */}
            <button
              onClick={() => setMoreOpen(true)}
              aria-label={moreButtonLabel}
              aria-expanded={moreOpen}
              aria-haspopup="dialog"
              title={moreButtonLabel}
              className={`relative flex items-center justify-center w-8.5 h-8.5 rounded-full transition-all duration-200 shrink-0 ${moreOpen ? "bg-primary/10 text-primary" : "text-primary/70 hover:text-primary hover:bg-primary/5"}`}
            >
              <Menu size={16} aria-hidden="true" />
              {menuBadgeCount > 0 && (
                <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white shadow-sm">
                  {unreadBadgeLabel}
                </span>
              )}
            </button>
          </div>
        </div>
      </nav>

      <AppFeaturesDrawer
        open={moreOpen}
        onClose={closeMoreMenu}
        onUnreadCountChange={setNotificationCount}
        claimableRewardsCount={claimableRewardsCount}
        onOpenSettings={() => {
          closeMoreMenu();
          setSettingsOpen(true);
        }}
      />
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Mobile Bottom Tab Bar — 5 core tabs; Coach & Time Capsules live in Menu */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 max-w-full overflow-x-clip bg-surface/95 backdrop-blur-2xl pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] lg:hidden shadow-lg">
        <div className="flex items-center px-2 max-w-md mx-auto">
          {primaryNavItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/"));
            const Icon = item.icon;
            const label = t(item.labelKey);
            const hasUnread = item.href === "/chat" && unreadMatchesCount > 0;
            const hasSetupDot = item.href === "/profile" && needsOnboarding;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative flex min-w-0 flex-1 flex-col items-center gap-0.5 px-1 py-1.5 transition-all duration-200 rounded-xl ${
                  isActive ? "text-primary font-bold" : "text-primary-muted hover:text-primary"
                }`}
              >
                <div className="relative">
                  <Icon size={18} strokeWidth={isActive ? 2.5 : 1.75} />
                  {(hasUnread || hasSetupDot) && (
                    <span className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ${hasSetupDot ? "bg-amber-500" : "bg-rose-500"} animate-pulse`} />
                  )}
                </div>
                <span className="max-w-full truncate text-[10px] tracking-tight">{label}</span>
                {isActive && (
                  <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-4 h-[3px] bg-accent rounded-full" />
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
