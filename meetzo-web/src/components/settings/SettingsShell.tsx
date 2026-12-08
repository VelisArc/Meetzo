"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { ChevronLeft } from "lucide-react";

/** Shared chrome for the /settings area: a quiet header, a back link to the
 *  hub, and the section description each page supplies. */
export function SettingsShell({
  sectionKey,
  title,
  description,
  children,
}: {
  sectionKey: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const t = useTranslations("settingsHub");

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-6">
      <div>
        <Link
          href="/settings"
          className="inline-flex items-center gap-1 text-sm text-slate-500 transition-colors hover:text-slate-900"
        >
          <ChevronLeft size={14} />
          {t("title")}
        </Link>
        <h1 className="mt-2 text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">{description}</p>
      </div>
      <div aria-label={sectionKey}>{children}</div>
    </div>
  );
}