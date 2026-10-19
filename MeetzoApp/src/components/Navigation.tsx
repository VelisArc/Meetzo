"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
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
  const router = useRouter();
  const filters = useFiltersStore((s) => s.filters);
  const { profile, matches, activeMatch, activeMatchId } = useAppStore();
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isChatWindow = isChatRoute && (Boolean(activeMatch) || Boolean(activeMatchId));

  // The layout keeps Navigation mounted while signed out (it renders null),
  // so the sheet's open state survived a logout → login round-trip and the
  // Settings sheet re-opened by itself right after the next sign-in. Reset it
  // during render whenever the signed-in account changes — no stale flash.
  const authUid = user?.uid ?? null;
  const prevAuthUidRef = useRef<string | null>(null);
  if (prevAuthUidRef.current !== authUid) {
    prevAuthUidRef.current = authUid;
    if (settingsOpen) setSettingsOpen(false);
  }

  useEffect(() => {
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

  // Never render the dashboard nav (or its settings sheet) while auth is
  // still resolving or for signed-out / onboarding users — the shell must not
  // flash on app open before the account exists.
  if (pathname === "/auth" || pathname === "/admin" || authLoading || !user || needsOnboarding) return null;

  const activeFilterCount = [
    filters.gender !== "everyone" ? 1 : 0,
    Number.isFinite(filters.ageMin) && filters.ageMin > FILTER_AGE_MIN ? 1 : 0,
    Number.isFinite(filters.ageMax) && filters.ageMax < FILTER_AGE_MAX ? 1 : 0,
    Number.isFinite(filters.distance) && !filters.anywhere && filters.distance < FILTER_DISTANCE_MAX ? 1 : 0,
    filters.country ? 1 : 0,
    filters.verifiedOnly ? 1 : 0,
    (filters.preferences || []).length > 0 ? 1 : 0,
  ].reduce((a, b) => a + b, 0);

  const unreadMatchesCount = matches.filter((m) => (m.unreadBy || []).includes(profile?.uid || "")).length;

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

      {/* Likes popup removed — use TopBar popup instead (causes hydration mismatch in Navigation) */}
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
