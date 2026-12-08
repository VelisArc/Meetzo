"use client";

import { useTranslations } from "next-intl";
import { SessionManager } from "@/components/SessionManager";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function SessionsPage() {
  const t = useTranslations("settingsHub.sessions");
  return (
    <SettingsShell sectionKey="sessions" title={t("title")} description={t("subtitle")}>
      <SessionManager />
    </SettingsShell>
  );
}