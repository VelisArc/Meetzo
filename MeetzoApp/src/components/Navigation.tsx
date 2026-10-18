"use client";

import { useState, useEffect, Suspense } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useFiltersStore, FILTER_AGE_MAX, FILTER_AGE_MIN, FILTER_DISTANCE_MAX } from "@/lib/filters";
import { useAppStore } from "@/lib/store";
import { Flame, Activity, Heart, MessageCircle, User, Crown, SlidersHorizontal, Settings, Star, Eye, Zap } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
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
  const router = useRouter();
  const filters = useFiltersStore((s) => s.filters);
  const { profile, matches, activeMatch, activeMatchId } = useAppStore();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [likesMenuOpen, setLikesMenuOpen] = useState(false);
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
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                scroll={false}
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

      {/* Likes popup menu — same items as TopBar for consistency */}
      <AnimatePresence>
        {mounted && likesMenuOpen && (
          <>
            <div className="fixed inset-0 z-[55]" onClick={() => setLikesMenuOpen(false)} />
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ duration: 0.15, ease: "easeOut" }}
              className="absolute right-4 bottom-20 z-[56] w-60 origin-bottom-right rounded-2xl border border-black/5 bg-white p-1.5 shadow-2xl shadow-black/10 lg:hidden"
            >
              {/* Super Like */}
              <button
                onClick={() => {
                  setLikesMenuOpen(false);
                  try { sessionStorage.setItem("meetzo_pending_super_like", "1"); } catch { /* private mode */ }
                  if (pathname === "/") {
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
                  <span className="block text-[13px] font-bold text-primary">Super Like</span>
                  <span className="block truncate text-[10px] text-primary-muted">
                    {mounted && typeof profile?.superLikesRemaining === "number"
                      ? `${profile.superLikesRemaining} / 7 left · Resets weekly`
                      : "7 / 7 left · Resets weekly"}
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
                    {profile?.planTier !== "free" ? "Unlimited Daily Likes" : "Daily Likes"}
                  </span>
                  <span className="block text-[10px] text-primary-muted">
                    {profile?.planTier !== "free" ? "Meetzo Premium Active" : `${profile?.likesRemaining ?? 10} / 10 left · Resets daily`}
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
                  <span className="block text-[13px] font-bold text-primary">See Who Liked You</span>
                  <span className="block text-[10px] text-primary-muted">Likes & Super Likes received</span>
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
                  <span className="block text-[13px] font-bold text-primary">Meetzo VIP / Premium</span>
                  <span className="block text-[10px] text-primary-muted">Unlimited likes, rewinds & more</span>
                </span>
              </button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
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
