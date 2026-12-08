"use client";

import { useTranslations } from "next-intl";
import { DataExportDashboard } from "@/components/DataExportDashboard";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function DataExportPage() {
  const t = useTranslations("settingsHub.data");
  return (
    <SettingsShell sectionKey="data" title={t("title")} description={t("subtitle")}>
      <DataExportDashboard />
    </SettingsShell>
  );
}