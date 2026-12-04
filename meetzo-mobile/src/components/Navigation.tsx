"use client";

import { useState, useEffect, useRef, Suspense } from "react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { useAppStore } from "@/lib/store";
import { Flame, Activity, Camera, MessageCircle, User } from "lucide-react";
import SettingsSheet from "@/components/SettingsSheet";

const navItems = [
  { href: "/" as const, icon: Flame, labelKey: "discover" },
  { href: "/activity" as const, icon: Activity, labelKey: "activity" },
  { href: "/moments" as const, icon: Camera, labelKey: "moments" },
  { href: "/chat" as const, icon: MessageCircle, labelKey: "chat" },
  { href: "/profile" as const, icon: User, labelKey: "profile" },
];

import { useAuth } from "@/components/AuthProvider";

function NavigationInner() {
  const t = useTranslations("nav");
  const pathname = usePathname();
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

    // Hide the bottom bar while typing. iOS emits keyboardWillShow/Hide,
    // Android only keyboardDidShow/Hide — listen to both or Android keeps
    // the tab bar over the composer.
    let cancelled = false;
    const keyboardListeners: Array<{ remove: () => Promise<void> }> = [];
    if (typeof window !== 'undefined') {
      import('@capacitor/keyboard').then(({ Keyboard }) => {
        if (cancelled) return;
        // Capacitor types overload addListener per event name; a shared
        // helper needs the widened signature.
        const addListener = Keyboard.addListener as unknown as (
          eventName: string,
          listener: () => void
        ) => Promise<{ remove: () => Promise<void> }>;
        const attach = (event: string, handler: () => void) => {
          addListener(event, handler)
            .then((listener) => {
              // The screen may unmount while the bridge is resolving.
              if (cancelled) void listener.remove();
              else keyboardListeners.push(listener);
            })
            .catch(() => {});
        };
        attach('keyboardWillShow', () => setKeyboardOpen(true));
        attach('keyboardDidShow', () => setKeyboardOpen(true));
        attach('keyboardWillHide', () => setKeyboardOpen(false));
        attach('keyboardDidHide', () => setKeyboardOpen(false));
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener("open-settings", handleOpenSettings);
      for (const listener of keyboardListeners) void listener.remove();
    };
  }, []);

  // Never render the dashboard nav (or its settings sheet) while auth is
  // still resolving or for signed-out / onboarding users — the shell must not
  // flash on app open before the account exists.
  if (pathname === "/auth" || pathname === "/admin" || authLoading || !user || needsOnboarding) return null;

  const unreadMatchesCount = matches.filter((m) => (m.unreadBy || []).includes(profile?.uid || "")).length;

  return (
    <>
      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      {/* Mobile Bottom Tab Bar — Material 3 Native Android Style */}
      <nav className={`fixed bottom-0 left-0 right-0 z-50 box-border bg-white/95 backdrop-blur-md border-t border-rose-100 pb-[max(env(safe-area-inset-bottom,0px),0.25rem)] pt-1.5 shadow-[0_-4px_24px_rgba(0,0,0,0.02)] ${(isChatWindow || keyboardOpen) ? "hidden" : "lg:hidden"}`}>
        <div className="mx-auto grid w-full max-w-md grid-cols-5 items-center px-1">
          {navItems.map((item) => {
            const isActive = pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href));
            const Icon = item.icon;
            const label = t(item.labelKey);
            const hasBadge = item.href === "/chat" && unreadMatchesCount > 0;

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-current={isActive ? "page" : undefined}
                scroll={false}
                className="group relative flex h-14 min-w-0 w-full flex-col items-center justify-center"
              >
                <div
                  className={`relative flex h-8 w-12 max-w-full items-center justify-center rounded-full transition-all duration-300 ${
                    isActive ? "bg-rose-100 text-rose-800" : "text-primary-muted group-hover:text-primary"
                  }`}
                >
                  <Icon size={22} strokeWidth={isActive ? 2.5 : 1.75} className={`transition-transform duration-300 ${isActive ? 'scale-105' : 'scale-100'}`} />
                  {hasBadge && (
                    <span className="absolute top-1 right-2 w-2.5 h-2.5 rounded-full border-2 border-surface bg-rose-500 animate-pulse" />
                  )}
                </div>
                <span
                  className={`mt-1 max-w-full truncate text-[10px] tracking-tight transition-all duration-300 ${
                    isActive ? "text-rose-900 font-bold opacity-100" : "text-primary-muted font-medium opacity-80"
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
