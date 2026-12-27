"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Activity,
  ArrowRight,
  DatabaseBackup,
  Gauge,
  Laptop,
  Megaphone,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

const SECTIONS: Array<{
  key: string;
  href: string;
  icon: LucideIcon;
}> = [
  { key: "sessions", href: "/settings/sessions", icon: Laptop },
  { key: "security", href: "/settings/security", icon: ShieldCheck },
  { key: "activity", href: "/settings/activity", icon: Activity },
  { key: "data", href: "/settings/data", icon: DatabaseBackup },
  { key: "limits", href: "/settings/limits", icon: Gauge },
  { key: "health", href: "/settings/health", icon: ShieldAlert },
  { key: "notifications", href: "/settings/notifications", icon: Megaphone },
  { key: "spotlight", href: "/settings/spotlight-analytics", icon: Wallet },
];

export default function SettingsHubPage() {
  const t = useTranslations("settingsHub");
  const security = useTranslations("accountSecurity");

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{t("title")}</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">{t("subtitle")}</p>
      </div>

      <nav aria-label={t("title")} className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {SECTIONS.map((section) => {
          const Icon = section.icon;
          return (
            <Link
              key={section.key}
              href={section.href}
              className="flex items-center gap-4 p-4 transition-colors hover:bg-slate-50"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-50">
                <Icon className="h-5 w-5 text-slate-600" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-slate-900">{section.key === "security" ? security("title") : t(`sections.${section.key}.title`)}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{section.key === "security" ? security("description") : t(`sections.${section.key}.description`)}</span>
              </span>
              <ArrowRight size={15} className="shrink-0 text-slate-400" />
            </Link>
          );
        })}
      </nav>

      <p className="text-xs leading-relaxed text-slate-400">{t("hubHint")}</p>
    </div>
  );
}
