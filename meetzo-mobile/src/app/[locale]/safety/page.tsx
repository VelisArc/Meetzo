"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Shield, HeartHandshake, CheckCircle2 } from "lucide-react";
import LegalFooter from "@/components/LegalFooter";

interface LegalSection {
  id: string;
  title: string;
  content: string;
}

export default function SafetyPage() {
  const t = useTranslations("legal");
  const sections = t.raw("safetySections") as LegalSection[];

  return (
    <div className="min-h-full">
      <div className="max-w-3xl mx-auto px-4 py-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shadow-sm">
            <Shield size={22} />
          </div>
          <div>
            <h1 className="text-3xl font-serif text-primary">{t("safetyTitle")}</h1>
            <p className="text-xs text-primary-muted">{t("safetySub")}</p>
          </div>
        </div>

        {/* Date Safety Checklist */}
        <div className="mb-8 p-6 bg-white border border-primary/10 rounded-3xl shadow-sm space-y-4">
          <h2 className="text-base font-bold text-primary flex items-center gap-2">
            <HeartHandshake size={18} className="text-primary" />
            <span>Golden Rules for In-Person Dates</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-primary">
            <div className="p-3.5 bg-primary/5 rounded-2xl flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-primary">Always meet in public</strong>
                <span className="text-primary-muted text-[11px]">Choose busy cafes, restaurants, or parks for the first few meetups.</span>
              </div>
            </div>

            <div className="p-3.5 bg-primary/5 rounded-2xl flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-primary">Share your live location</strong>
                <span className="text-primary-muted text-[11px]">Tell a close friend or family member who you are with and where you are going.</span>
              </div>
            </div>

            <div className="p-3.5 bg-primary/5 rounded-2xl flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-primary">Arrange own transport</strong>
                <span className="text-primary-muted text-[11px]">Drive yourself or use ride-hailing apps so you can leave whenever you want.</span>
              </div>
            </div>

            <div className="p-3.5 bg-primary/5 rounded-2xl flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <div>
                <strong className="block text-primary">Guard financial details</strong>
                <span className="text-primary-muted text-[11px]">Never send money or crypto to anyone you meet online, no matter the reason.</span>
              </div>
            </div>
          </div>
        </div>

        {/* Legal / Policy Sections */}
        <div className="prose prose-sm text-primary space-y-6">
          {sections.map((section) => (
            <section key={section.id} className="p-5 bg-white border border-primary/5 rounded-2xl shadow-xs">
              <h2 className="text-sm font-bold text-primary mb-2">{section.title}</h2>
              <div className="space-y-1 text-xs text-primary-muted leading-relaxed">
                {section.content.split('\n').map((line, i) => (
                  <p key={i}>{line}</p>
                ))}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-8 pt-6 border-t border-primary/10 flex items-center justify-between">
          <Link href="/auth" className="text-xs text-primary font-semibold hover:underline">{t("backToLogin")}</Link>
          <Link href="/" className="text-xs text-primary font-semibold hover:underline">Back to Discover</Link>
        </div>
      </div>
      <LegalFooter />
    </div>
  );
}
