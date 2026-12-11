"use client";

import { useTranslations } from "next-intl";
import { useRouter, Link } from "@/i18n/navigation";
import { ArrowLeft } from "lucide-react";

export default function ChildSafetyPage() {
  const t = useTranslations("legal");
  const router = useRouter();
  const handleBack = () => router.back();

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xl border-b border-gray-100 transition-all duration-300">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors">
            <ArrowLeft size={20} />
            <span className="font-medium text-sm">{t("back")}</span>
          </button>
          <h1 className="min-w-0 flex-1 text-center text-lg sm:text-xl font-bold text-gray-900 break-words">{t("childSafetyTitle")}</h1>
          <div className="w-20 shrink-0" />
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-6 py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">{t("childSafetyEyebrow")}</p>
        <h2 className="mt-3 text-3xl font-bold text-gray-900">{t("childSafetyTitle")}</h2>
        <p className="mt-4 text-base leading-7 text-gray-600">{t("childSafetyIntro")}</p>
        <div className="mt-8 space-y-6 text-sm leading-7 text-gray-700">
          <section><h3 className="text-lg font-semibold text-gray-900">{t("childSafetyZeroToleranceTitle")}</h3><p>{t("childSafetyZeroToleranceBody")}</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">{t("childSafetyReportingTitle")}</h3><p>{t("childSafetyReportingBody")}</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">{t("childSafetyContactTitle")}</h3><p>{t.rich("childSafetyContactBody", {
            link: (chunks) => (
              <a className="font-semibold text-primary underline" href="mailto:safety@meetzo.online">{chunks}</a>
            ),
          })}</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">{t("childSafetyRemovalTitle")}</h3><p>{t("childSafetyRemovalBody")}</p></section>
        </div>
        <p className="mt-8 text-xs text-gray-500">{t("lastUpdated")} {t("lastUpdatedDate")}</p>
      </main>

      {/* Footer */}
      <footer className="bg-gray-50 border-t border-gray-100 py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center text-sm text-gray-500 break-words">
          <p>{t("allRightsReserved", { year: String(new Date().getFullYear()) })}</p>
          <nav className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1" aria-label={t("linksLabel")}>
            <Link href="/terms" className="text-primary hover:underline">{t("terms")}</Link>
            {" • "}
            <Link href="/privacy" className="text-primary hover:underline">{t("privacy")}</Link>
            {" • "}
            <Link href="/safety" className="text-primary hover:underline">{t("safety")}</Link>
            {" • "}
            <Link href="/cookies" className="text-primary hover:underline">{t("cookies")}</Link>
            {" • "}
            <Link href="/guidelines" className="text-primary hover:underline">{t("guidelines")}</Link>
            {" • "}
            <Link href="/data-deletion" className="text-primary hover:underline">{t("dataDeletion")}</Link>
            {" • "}
            <Link href="/refund" className="text-primary hover:underline">{t("refund")}</Link>
            <Link href="/support" className="text-primary hover:underline">{t("supportLink")}</Link>
            <Link href="/child-safety" className="text-primary hover:underline">{t("childSafetyLink")}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
