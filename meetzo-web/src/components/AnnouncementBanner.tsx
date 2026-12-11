"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Info, Megaphone, X } from "lucide-react";
import { getApiUrl } from "@/lib/api";

interface PublicConfig {
  announcement?: { text: string; level: "info" | "warn" | "critical"; link: string; expiresAt: string } | null;
  maintenanceMode?: boolean;
  productName?: string;
}

const CACHE_KEY = "meetzo.public.config.v1";
const DISMISS_KEY = "meetzo.announcement.dismissed";

/**
 * One-line announcement surface driven by the admin console. Config is public,
 * cached for ten minutes, and never blocks the app when the API is unreachable.
 */
export default function AnnouncementBanner() {
  const t = useTranslations("announcement");
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const readCache = (): PublicConfig | null => {
      try {
        const raw = window.sessionStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { at: number; config: PublicConfig };
        if (Date.now() - parsed.at < 10 * 60_000) return parsed.config;
      } catch { /* ignore */ }
      return null;
    };

    const cached = readCache();
    if (cached) {
      setConfig(cached);
      return;
    }

    (async () => {
      try {
        const res = await fetch(getApiUrl("/api/public/config"), { credentials: "omit" });
        if (!res.ok) return;
        const data = (await res.json()) as PublicConfig;
        if (cancelled) return;
        setConfig(data);
        try {
          window.sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), config: data }));
        } catch { /* storage blocked */ }
      } catch {
        // Offline: no banner is better than a blocking error.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!config) return;
    const text = config.announcement?.text || (config.maintenanceMode ? "maintenance" : "");
    try {
      setDismissed(Boolean(text) && window.sessionStorage.getItem(DISMISS_KEY) === text);
    } catch {
      setDismissed(false);
    }
  }, [config]);

  if (!config) return null;

  const announcement = config.announcement;
  const maintenance = config.maintenanceMode;
  if (!announcement && !maintenance) return null;
  if (dismissed) return null;

  const level = maintenance ? "warn" : announcement?.level || "info";
  const text = maintenance
    ? t("maintenance", { product: config.productName || "Meetzo" })
    : announcement?.text || "";
  if (!text) return null;

  const styles =
    level === "critical"
      ? "border-rose-500/25 bg-rose-500/[0.08] text-rose-800"
      : level === "warn"
        ? "border-amber-500/25 bg-amber-500/[0.09] text-amber-800"
        : "border-sky-500/20 bg-sky-500/[0.07] text-sky-800";
  const Icon = level === "info" ? Info : level === "warn" ? Megaphone : AlertTriangle;

  return (
    <div className={`relative z-30 flex items-start gap-2 border-b px-3 py-2 text-[11px] font-medium sm:items-center sm:px-5 ${styles}`}>
      <Icon size={13} className="mt-0.5 shrink-0 sm:mt-0" />
      <div className="min-w-0 flex-1">
        {announcement?.link && !maintenance && /^https:\/\//i.test(announcement.link) ? (
          <a href={announcement.link} className="underline decoration-current/40 underline-offset-2" target="_blank" rel="noopener noreferrer">
            {text}
          </a>
        ) : (
          text
        )}
      </div>
      <button
        type="button"
        onClick={() => {
          setDismissed(true);
          try { window.sessionStorage.setItem(DISMISS_KEY, text); } catch { /* ignore */ }
        }}
        className="shrink-0 rounded p-0.5 opacity-55 transition-opacity hover:opacity-100"
        aria-label={t("dismiss")}
      >
        <X size={13} />
      </button>
    </div>
  );
}
