"use client";

import { useAppStore } from "@/lib/store";
import { Link, useRouter, usePathname } from "@/i18n/navigation";
import { Flame, Settings, SlidersHorizontal, Crown } from "lucide-react";
import Image from "next/image";
import { useEffect, useState } from "react";
import { useFiltersStore, FILTER_AGE_MAX, FILTER_AGE_MIN, FILTER_DISTANCE_MAX } from "@/lib/filters";
import { useTranslations } from "next-intl";

import { useAuth } from "@/components/AuthProvider";

export default function TopBar() {
  const { profile } = useAppStore();
  const filters = useFiltersStore((s) => s.filters);
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations("nav");
  const { user, loading: authLoading, needsOnboarding } = useAuth();
  const [mounted, setMounted] = useState(false);
  const activeMatch = useAppStore((s) => s.activeMatch);
  const activeMatchId = useAppStore((s) => s.activeMatchId);

  useEffect(() => {
    setMounted(true);
  }, []);

  const isChatRoute = pathname === "/chat" || pathname.startsWith("/chat/") || pathname.endsWith("/chat");
  const isChatWindow = isChatRoute && (Boolean(activeMatch) || Boolean(activeMatchId));

  if (pathname === "/auth" || (!authLoading && (!user || needsOnboarding)) || isChatWindow) return null;

  const activeFilterCount = mounted ? [
    filters.gender !== "everyone" ? 1 : 0,
    Number.isFinite(filters.ageMin) && filters.ageMin > FILTER_AGE_MIN ? 1 : 0,
    Number.isFinite(filters.ageMax) && filters.ageMax < FILTER_AGE_MAX ? 1 : 0,
    Number.isFinite(filters.distance) && !filters.anywhere && filters.distance < FILTER_DISTANCE_MAX ? 1 : 0,
    filters.country ? 1 : 0,
    filters.verifiedOnly ? 1 : 0,
    (filters.preferences || []).length > 0 ? 1 : 0,
  ].reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="lg:hidden flex items-center justify-between px-3 pt-2 pb-2 shrink-0 bg-surface border-b border-black/5 relative z-50">
      {/* Brand */}
      <Link href="/" className="flex items-center gap-1.5">
        <div className="w-8 h-8 flex items-center justify-center">
          <Image src="/icon.png?v=2" alt="Meetzo" width={32} height={32} className="object-contain" priority />
        </div>
        <span className="font-serif text-[22px] font-medium tracking-tight text-primary">Meetzo</span>
      </Link>
      
      <div className="flex items-center gap-1 sm:gap-2">
        {/* Likes Remaining Counter */}
        {mounted && profile && typeof profile.likesRemaining === "number" && (
          <button 
            className="flex items-center gap-1.5 h-9 px-3 bg-amber-500/10 hover:bg-amber-500/20 text-amber-500 rounded-full shadow-sm transition-colors" 
            onClick={() => router.push("/premium")}
          >
            <Flame size={16} strokeWidth={2.5} fill="currentColor" />
            <span className="text-sm font-extrabold text-primary">
              {profile?.planTier !== "free" && profile?.premiumStatus === "active" ? "∞" : profile.likesRemaining}
            </span>
          </button>
        )}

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
        
        {/* Settings */}
        <button
          onClick={() => window.dispatchEvent(new Event("open-settings"))}
          className="w-10 h-10 flex items-center justify-center text-primary/70 hover:text-primary hover:bg-primary/5 rounded-full transition-colors"
          aria-label={t("settings")}
        >
          <Settings size={20} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
