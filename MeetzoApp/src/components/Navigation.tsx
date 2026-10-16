"use client";

import { useState, useEffect, Suspense } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { useFiltersStore, FILTER_AGE_MAX, FILTER_AGE_MIN, FILTER_DISTANCE_MAX } from "@/lib/filters";
import { useAppStore } from "@/lib/store";
import { Flame, Activity, Heart, MessageCircle, User, Crown, SlidersHorizontal, Settings } from "lucide-react";
import SettingsSheet from "@/components/SettingsSheet";

const navItems = [
  { href: "/" as const, icon: Flame, labelKey: "discover" },
  { href: "/activity" as const, icon: Activity, labelKey: "activity" },
  { href: "/matches" as const, icon: Heart, labelKey: "matches" },
  { href: "/chat" as const, icon: MessageCircle, labelKey: "chat" },
  { href: "/profile" as const, icon: User, labelKey: "profile" },
];

import { useAuth } from "@/components/AuthProvider";

function NavigationInner() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const filters = useFiltersStore((s) => s.filters);
  const { profile, matches, activeMatch, activeMatchId } = useAppStore();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isChatWindow = isChatRoute && (Boolean(activeMatch) || Boolean(activeMatchId));

  useEffect(() => {
    setMounted(true);
    const handleOpenSettings = () => setSettingsOpen(true);
    window.addEventListener("open-settings", handleOpenSettings);

    // Listen for keyboard to hide bottom nav on Android
    let showListener: { remove: () => Promise<void> } | null = null;
    let hideListener: { remove: () => Promise<void> } | null = null;
    if (typeof window !== 'undefined') {
      import('@capacitor/keyboard').then(({ Keyboard }) => {
        Keyboard.addListener('keyboardWillShow', () => setKeyboardOpen(true)).then(l => showListener = l);
        Keyboard.addListener('keyboardWillHide', () => setKeyboardOpen(false)).then(l => hideListener = l);
      }).catch(() => {});
    }

    return () => {
      window.removeEventListener("open-settings", handleOpenSettings);
      if (showListener) showListener.remove();
      if (hideListener) hideListener.remove();
    };
  }, []);

  if (pathname === "/auth" || (!authLoading && (!user || needsOnboarding))) return null;

  const activeFilterCount = mounted ? [
    filters.gender !== "everyone" ? 1 : 0,
    Number.isFinite(filters.ageMin) && filters.ageMin > FILTER_AGE_MIN ? 1 : 0,
    Number.isFinite(filters.ageMax) && filters.ageMax < FILTER_AGE_MAX ? 1 : 0,
    Number.isFinite(filters.distance) && !filters.anywhere && filters.distance < FILTER_DISTANCE_MAX ? 1 : 0,
    filters.country ? 1 : 0,
    filters.verifiedOnly ? 1 : 0,
    (filters.preferences || []).length > 0 ? 1 : 0,
  ].reduce((a, b) => a + b, 0) : 0;

  const unreadMatchesCount = mounted ? matches.filter((m) => (m.unreadBy || []).includes(profile?.uid || "")).length : 0;

  return (
    <>
      {/* Top Navbar — Clean, Borderless */}
      <nav className="hidden lg:flex fixed top-0 left-0 right-0 h-16 bg-surface/95 backdrop-blur-xl z-50 transition-all max-lg:!hidden">
        <div className="max-w-7xl mx-auto h-full flex items-center justify-between px-4 sm:px-6">
          {/* Left: Classic Luxury Brand Mark */}
          <Link prefetch={false} href="/" className="flex items-center gap-2.5 group transition-all duration-300 shrink-0">
            <div className="relative w-8 h-8 flex items-center justify-center transition-transform group-hover:scale-105 duration-300">
              <Image src="/icon.png?v=2" alt="Meetzo" width={32} height={32} className="object-contain" priority />
            </div>
            <div className="flex flex-col">
              <span className="font-serif text-xl tracking-tight text-primary leading-none group-hover:text-black transition-colors font-medium">
                Meetzo
              </span>
              <span className="text-[7.5px] uppercase tracking-[0.25em] text-primary-muted font-semibold leading-tight mt-0.5">
                Exclusive
              </span>
            </div>
          </Link>

          {/* Center: Desktop Navigation Segment Pills */}
          <div className="hidden lg:flex items-center gap-1 p-1 bg-primary/[0.04] rounded-full">
            {navItems.map((item) => {
              const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
              const Icon = item.icon;
              const label = t(item.labelKey);
              const hasBadge = (item.href === "/chat" || item.href === "/matches") && unreadMatchesCount > 0;

              return (
                <Link prefetch={false}
                  key={item.href}
                  href={item.href}
                  className={`relative flex items-center gap-2 px-4 py-1.5 text-xs transition-all duration-200 rounded-full ${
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
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Likes Quota */}
            <Link prefetch={false}
              href="/premium"
              title={t("likesLeft", { count: String(mounted ? (profile?.likesRemaining ?? 10) : 10) })}
              className="flex items-center gap-1.5 h-8.5 px-2.5 sm:px-3 hover:bg-amber-500/10 rounded-full transition-all duration-200 group shrink-0"
            >
              <Flame size={13} className="text-amber-500 group-hover:scale-110 transition-transform" />
              <span className="text-xs font-bold text-primary leading-none">
                {mounted && profile?.planTier !== "free" && profile?.premiumStatus === "active" ? "∞" : (mounted ? (profile?.likesRemaining ?? 10) : 10)}
              </span>
              <span className="hidden xl:inline text-[9px] font-semibold text-primary-muted uppercase tracking-wider">
                {t("likesLeft", { count: "" }).trim()}
              </span>
              {mounted && profile?.planTier !== "free" && profile?.premiumStatus === "active" && (
                <span className="hidden sm:inline-flex items-center text-[8px] font-extrabold uppercase px-1.5 py-0.5 bg-amber-500/10 text-amber-600 rounded-full">
                  ∞
                </span>
              )}
            </Link>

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
            <Link prefetch={false}
              href="/premium"
              className="flex items-center gap-1.5 h-8.5 px-3 sm:px-3.5 text-amber-600 hover:text-amber-700 hover:bg-amber-500/10 text-[10px] font-bold uppercase tracking-[0.15em] rounded-full transition-all duration-200 shrink-0"
            >
              <Crown size={12} strokeWidth={2.5} />
              <span className="hidden xs:inline">{t("premium")}</span>
            </Link>

            {/* Settings */}
            <button
              onClick={() => setSettingsOpen(true)}
              aria-label={t("settings")}
              className="flex items-center justify-center w-8.5 h-8.5 text-primary/70 hover:text-primary hover:bg-primary/5 rounded-full transition-all duration-200 group shrink-0"
            >
              <Settings size={14} className="group-hover:rotate-45 transition-transform duration-300" />
            </button>
          </div>
        </div>
      </nav>

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Mobile Bottom Tab Bar — Material 3 Native Android Style */}
      <nav className={`fixed bottom-0 left-0 right-0 z-50 bg-surface border-t border-black/5 pb-[env(safe-area-inset-bottom)] pt-1.5 shadow-[0_-4px_24px_rgba(0,0,0,0.02)] ${(isChatWindow || keyboardOpen) ? "hidden" : "lg:hidden"}`}>
        <div className="flex items-center justify-around px-2 max-w-md mx-auto">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            const label = t(item.labelKey);
            const hasBadge = (item.href === "/chat" || item.href === "/matches") && unreadMatchesCount > 0;

            return (
              <Link prefetch={false}
                key={item.href}
                href={item.href}
                className="relative flex flex-col items-center justify-center w-16 h-14 group"
              >
                <div 
                  className={`relative flex items-center justify-center w-14 h-8 rounded-full transition-all duration-300 ${
                    isActive ? "bg-primary/10 text-primary" : "text-primary-muted group-hover:text-primary"
                  }`}
                >
                  <Icon size={22} strokeWidth={isActive ? 2.5 : 1.75} className={`transition-transform duration-300 ${isActive ? 'scale-105' : 'scale-100'}`} />
                  {hasBadge && (
                    <span className="absolute top-1 right-2 w-2.5 h-2.5 rounded-full border-2 border-surface bg-rose-500 animate-pulse" />
                  )}
                </div>
                <span 
                  className={`text-[10px] mt-1 tracking-tight transition-all duration-300 ${
                    isActive ? "text-primary font-bold opacity-100" : "text-primary-muted font-medium opacity-80"
                  }`}
                >
                  {label}
                </span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}

export default function Navigation() {
  return (
    <Suspense fallback={null}>
      <NavigationInner />
    </Suspense>
  );
}
