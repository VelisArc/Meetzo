"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/lib/notificationEvents";

type RewardDashboardSummary = {
  wallet?: { dailyBonusClaimed?: boolean };
  challenges?: Array<{
    criteria?: { count?: number };
    max_completions?: number;
    progress?: { progress?: number; completions?: number };
  }>;
};

function countClaimableRewards(data: RewardDashboardSummary | null | undefined): number {
  if (!data) return 0;
  let total = 0;
  if (data.wallet && data.wallet.dailyBonusClaimed === false) total += 1;
  if (Array.isArray(data.challenges)) {
    for (const challenge of data.challenges) {
      const target = Math.max(1, Number(challenge.criteria?.count || 1));
      const progress = Math.max(0, Number(challenge.progress?.progress || 0));
      const completions = Math.max(0, Number(challenge.progress?.completions || 0));
      const maxCompletions = Math.max(1, Number(challenge.max_completions || 1));
      if (progress >= target && completions < maxCompletions) total += 1;
    }
  }
  return total;
}

export default function NotificationBell({
  onCountChange,
  onClaimableRewardsChange,
}: {
  onCountChange?: (count: number) => void;
  onClaimableRewardsChange?: (count: number) => void;
}) {
  const t = useTranslations("notificationsCenter");
  const { user, loading } = useAuth();
  const [count, setCount] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch("/api/notifications/unread-count", {}, 0);
      if (!response.ok) return;
      const data = await response.json() as { total?: number; claimableRewards?: number };
      const nextCount = Math.max(0, Number(data.total || 0));
      setCount(nextCount);
      onCountChange?.(nextCount);

      if (onClaimableRewardsChange) {
        if (typeof data.claimableRewards === "number") {
          onClaimableRewardsChange(Math.max(0, data.claimableRewards));
        } else {
          // Fallback while older backend instance rolls out.
          const rewardRes = await apiFetch("/api/gamification/dashboard", {}, 0).catch(() => null);
          if (rewardRes?.ok) {
            const rewardData = await rewardRes.json() as RewardDashboardSummary;
            onClaimableRewardsChange(countClaimableRewards(rewardData));
          }
        }
      }
    } catch { /* the notification page can retry when opened */ }
  }, [onCountChange, onClaimableRewardsChange]);

  useEffect(() => {
    if (loading || !user) {
      setCount(0);
      onCountChange?.(0);
      onClaimableRewardsChange?.(0);
      return;
    }
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    const onFocus = () => { void refresh(); };
    const onVisibility = () => { if (document.visibilityState === "visible") void refresh(); };
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loading, user, user?.uid, refresh, onCountChange, onClaimableRewardsChange]);

  if (loading || !user) return null;
  const label = count > 0 ? `${t("title")} (${count > 99 ? "99+" : count})` : t("title");
  return <Link href="/notifications" aria-label={label} title={label} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-primary/70 transition-colors hover:bg-primary/5 hover:text-primary"><Bell size={17} />{count > 0 && <span aria-hidden="true" className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white">{count > 99 ? "99+" : count}</span>}</Link>;
}
