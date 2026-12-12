"use client";

import { useTranslations } from "next-intl";
import { Megaphone } from "lucide-react";

export default function WebsiteAdvertisingNotice() {
  const t = useTranslations("legal");
  return (
    <section id="website-advertising" className="flex items-start gap-4">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-primary/5">
        <Megaphone size={22} className="text-primary" aria-hidden="true" />
      </div>
      <div>
        <h2 className="mb-2 text-xl font-bold text-gray-900">{t("websiteAdvertisingTitle")}</h2>
        <p className="text-sm leading-relaxed text-gray-700">
          {t.rich("websiteAdvertisingNotice", {
            settings: (text) => <a className="text-primary underline" href="https://myadcenter.google.com/">{text}</a>,
            privacy: (text) => <a className="text-primary underline" href="https://policies.google.com/technologies/partner-sites">{text}</a>,
          })}
        </p>
      </div>
    </section>
  );
}
