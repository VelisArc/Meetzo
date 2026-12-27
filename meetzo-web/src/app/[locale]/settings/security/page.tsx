"use client";

import { useTranslations } from "next-intl";
import { AccountSecurityPanel } from "@/components/AccountSecurityPanel";
import { SettingsShell } from "@/components/settings/SettingsShell";

export default function SecurityPage() {
  const t = useTranslations("accountSecurity");
  return (
    <SettingsShell sectionKey="security" title={t("title")} description={t("description")}>
      <AccountSecurityPanel />
    </SettingsShell>
  );
}
