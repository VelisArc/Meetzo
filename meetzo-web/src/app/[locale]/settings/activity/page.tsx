"use client";

import { useTranslations } from "next-intl";
import { ActivityLog } from "@/components/ActivityLog";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function ActivityLogPage() {
  const t = useTranslations("settingsHub.activity");
  return (
    <SettingsShell sectionKey="activity" title={t("title")} description={t("subtitle")}>
      <ActivityLog limit={50} />
    </SettingsShell>
  );
}