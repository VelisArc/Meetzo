"use client";

import { useTranslations } from "next-intl";
import WebsiteAdvertisingNotice from "@/components/WebsiteAdvertisingNotice";
import { useRouter, Link } from "@/i18n/navigation";
import { ArrowLeft, Shield, FileText, Cookie, Users, Trash2, CreditCard, Globe, Clock, Mail, AlertTriangle, CheckCircle, Database, Ban } from "lucide-react";
import type { LucideIcon } from "lucide-react";

interface LegalSection {
  id: string;
  title: string;
  content: string;
}

interface LegalPageProps {
  titleKey: string;
  introKey: string;
  sectionsKey: string;
  defaultIcon?: LucideIcon;
  footerLinks?: boolean;
}

const SECTION_ICONS: Record<string, LucideIcon> = {
  introduction: Shield,
  collection: Database,
  usage: Globe,
  sharing: Users,
  cookies: Cookie,
  consent: CheckCircle,
  manage: Globe,
  security: Shield,
  retention: Clock,
  rights: Users,
  contact: Mail,
  acceptance: FileText,
  eligibility: Shield,
  conduct: AlertTriangle,
  content: FileText,
  termination: Clock,
  disclaimer: Shield,
  limitation: Shield,
  changes: Clock,
  whatAreCookies: Cookie,
  howWeUse: Database,
  types: Cookie,
  yourChoices: Globe,
  account: Users,
  whatWeStore: Database,
  howToDelete: Trash2,
  whatGetsDeleted: Ban,
  backups: Database,
  noExplicit: Ban,
  minors: Shield,
  reporting: AlertTriangle,
  enforcement: CheckCircle,
  authenticity: CheckCircle,
  respect: Users,
  noHarassment: Ban,
  eligibilityRefund: CheckCircle,
  howToRequest: FileText,
  processing: Clock,
  nonRefundable: CreditCard,
};

export default function LegalPage({
  titleKey,
  introKey,
  sectionsKey,
  defaultIcon = FileText,
  footerLinks = true,
}: LegalPageProps) {
  const t = useTranslations("legal");
  const router = useRouter();
  const handleBack = () => router.back();

  const sections = t.raw(sectionsKey) as LegalSection[];

  return (
    <div className="min-h-screen bg-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xl border-b border-gray-100 transition-all duration-300">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors">
            <ArrowLeft size={20} />
            <span className="font-medium text-sm">{t("back")}</span>
          </button>
           <h1 className="min-w-0 flex-1 text-center text-lg sm:text-xl font-bold text-gray-900 break-words">{t(titleKey)}</h1>
           <div className="w-20 shrink-0" />
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-6 py-10">
        <div className="space-y-10">
          {/* Intro */}
          <div className="bg-gray-50 rounded-2xl p-6 border border-gray-100">
            <p className="text-gray-600 text-sm leading-relaxed">
              <strong>{t("lastUpdated")}</strong> {t("lastUpdatedDate")}<br />
              {t(introKey)}
            </p>
          </div>

          {/* Sections */}
          <div className="space-y-8">
            {sections.map((section, index) => {
              const Icon = SECTION_ICONS[section.id] || defaultIcon;
              return (
                <section key={section.id} id={section.id} className="space-y-4">
                  <div className="flex items-start gap-4">
                    <div className="flex-shrink-0 w-12 h-12 bg-primary/5 rounded-xl flex items-center justify-center">
                      <Icon size={22} className="text-primary" />
                    </div>
                    <div className="flex-1">
                      <h2 className="text-xl font-bold text-gray-900 mb-2">{section.title}</h2>
                      <div className="prose prose-gray max-w-none text-gray-700 leading-relaxed text-sm">
                        {section.content.split('\n').map((line, i) => (
                          <p key={i} className="mb-2">{line}</p>
                        ))}
                      </div>
                    </div>
                  </div>
                  {index < sections.length - 1 && <hr className="border-gray-100" />}
                </section>
              );
            })}
            {sectionsKey === "cookiesSections" && <WebsiteAdvertisingNotice />}
          </div>
        </div>
      </main>

      {/* Footer */}
      {footerLinks && (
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
      )}
    </div>
  );
}
