"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

const LEGAL_LINKS = [
  { href: "/terms", key: "terms" },
  { href: "/privacy", key: "privacy" },
  { href: "/safety", key: "safety" },
  { href: "/cookies", key: "cookies" },
  { href: "/guidelines", key: "guidelines" },
  { href: "/data-deletion", key: "dataDeletion" },
  { href: "/refund", key: "refund" },
  { href: "/support", key: "support" },
  { href: "/child-safety", key: "childSafety" },
] as const;

export default function LegalFooter() {
  const t = useTranslations("legal");

  return (
    <footer className="bg-gray-50 border-t border-gray-100 py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center text-sm text-gray-500 break-words">
        <p>{t("allRightsReserved", { year: String(new Date().getFullYear()) })}</p>
        <nav
          className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1"
          aria-label={t("legalLinks")}
        >
          {LEGAL_LINKS.map((link, index) => (
            <span key={link.href} className="inline-flex items-center gap-3">
              {index > 0 && <span aria-hidden="true">•</span>}
              <Link href={link.href} className="text-primary hover:underline">
                {t(link.key)}
              </Link>
            </span>
          ))}
        </nav>
      </div>
    </footer>
  );
}
