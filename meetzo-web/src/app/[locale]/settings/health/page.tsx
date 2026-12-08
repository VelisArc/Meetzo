"use client";

import { useTranslations } from "next-intl";
import { ApiHealthMonitor } from "@/components/ApiHealthMonitor";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function ServiceHealthPage() {
  const t = useTranslations("settingsHub.health");
  return (
    <SettingsShell sectionKey="health" title={t("title")} description={t("subtitle")}>
      <ApiHealthMonitor showEndpoints />
    </SettingsShell>
  );
}