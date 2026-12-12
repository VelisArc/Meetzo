"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import GamificationHub from "@/components/GamificationHub";
import { Link } from "@/i18n/navigation";

export default function GamificationPage() {
  const { user, loading } = useAuth();
  const t = useTranslations("gamification");
  const common = useTranslations("common");

  if (loading) {
    return (
      <div role="status" className="grid min-h-[60vh] place-items-center">
        <Loader2 className="animate-spin text-primary" size={28} aria-hidden="true" />
        <span className="sr-only">{common("loading")}</span>
      </div>
    );
  }

  if (user) return <GamificationHub />;

  return (
    <div className="grid min-h-[60vh] place-items-center px-4 text-center">
      <div>
        <h1 className="mb-2 text-xl font-semibold text-primary">{t("signInRequired")}</h1>
        <p className="mb-4 text-primary-muted">{t("signInRequiredDesc")}</p>
        <Link href="/auth?returnUrl=/gamification" className="inline-flex min-h-11 items-center rounded-xl bg-primary px-6 text-sm font-semibold text-white">
          {t("signIn")}
        </Link>
      </div>
    </div>
  );
}
