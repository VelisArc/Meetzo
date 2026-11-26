"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";
import { NOTIFICATIONS_CHANGED_EVENT } from "@/lib/notificationEvents";

export default function NotificationBell({ onCountChange }: { onCountChange?: (count: number) => void }) {
  const t = useTranslations("notificationsCenter");
  const { user, loading } = useAuth();
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    try {
      const response = await apiFetch("/api/notifications/unread-count", {}, 0);
      if (!response.ok) return;
      const data = await response.json() as { total?: number };
      const nextCount = Math.max(0, Number(data.total || 0));
      setCount(nextCount);
      onCountChange?.(nextCount);
    } catch { /* the notification page can retry when opened */ }
  }, [onCountChange]);

  useEffect(() => {
    if (loading || !user) { setCount(0); onCountChange?.(0); return; }
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, refresh);
    };
  }, [loading, user, user?.uid, refresh, onCountChange]);

  if (loading || !user) return null;
  const label = count > 0 ? `${t("title")} (${count > 99 ? "99+" : count})` : t("title");
  return <Link href="/notifications" aria-label={label} title={label} className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full text-primary/70 transition-colors hover:bg-primary/5 hover:text-primary"><Bell size={17} />{count > 0 && <span aria-hidden="true" className="absolute right-0.5 top-0.5 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] font-bold leading-4 text-white">{count > 99 ? "99+" : count}</span>}</Link>;
}
