"use client";

import { useTranslations } from "next-intl";
import { RateLimitOverview } from "@/components/RateLimitOverview";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function RateLimitsPage() {
  const t = useTranslations("settingsHub.limits");
  return (
    <SettingsShell sectionKey="limits" title={t("title")} description={t("subtitle")}>
      <RateLimitOverview />
    </SettingsShell>
  );
}