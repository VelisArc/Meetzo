"use client";

import { useState } from "react";
import Image from "next/image";
import NextLink from "next/link";
import { Link } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { saveLocale } from "@/lib/localePref";
import { SUBSCRIPTION_PLANS, CONSUMABLE_PACKS } from "@/lib/plans";
import {
  ArrowRight, BadgeCheck, CalendarDays, Check, ChevronDown, Globe, Heart,
  Lock, MessageCircle, ShieldCheck, SlidersHorizontal, Sparkles, Star, Zap,
} from "lucide-react";

// The locale list is the app's real routing config, not a marketing wish: every
// entry is a locale the app actually renders, and every link below goes to a
// route that exists for it.
const LANGUAGES = [
  { code: "en", name: "English", native: "English" },
  { code: "hi", name: "Hindi", native: "हिन्दी" },
  { code: "es", name: "Spanish", native: "Español" },
  { code: "fr", name: "French", native: "Français" },
  { code: "de", name: "German", native: "Deutsch" },
  { code: "pt", name: "Portuguese", native: "Português" },
  { code: "it", name: "Italian", native: "Italiano" },
  { code: "ru", name: "Russian", native: "Русский" },
  { code: "ar", name: "Arabic", native: "العربية" },
  { code: "zh", name: "Chinese", native: "中文" },
  { code: "ja", name: "Japanese", native: "日本語" },
  { code: "ko", name: "Korean", native: "한국어" },
  { code: "tr", name: "Turkish", native: "Türkçe" },
  { code: "id", name: "Indonesian", native: "Bahasa Indonesia" },
  { code: "vi", name: "Vietnamese", native: "Tiếng Việt" },
  { code: "th", name: "Thai", native: "ไทย" },
  { code: "bn", name: "Bengali", native: "বাংলা" },
  { code: "ta", name: "Tamil", native: "தமிழ்" },
  { code: "te", name: "Telugu", native: "తెలుగు" },
  { code: "ur", name: "Urdu", native: "اردو" },
];

// Labels come from the `legal` namespace the policy pages themselves use, so the
// footer cannot invent a name for a document that calls itself something else.
// Child Safety is the one policy page whose title is not in `legal` yet.
const POLICIES = [
  { href: "/terms", namespace: "legal", labelKey: "terms" },
  { href: "/privacy", namespace: "legal", labelKey: "privacy" },
  { href: "/safety", namespace: "legal", labelKey: "safety" },
  { href: "/cookies", namespace: "legal", labelKey: "cookies" },
  { href: "/refund", namespace: "legal", labelKey: "refund" },
  { href: "/child-safety", namespace: "welcome", labelKey: "policyChildSafety" },
] as const;

// Same tokens as the signed-in app: hairlines instead of shadows, square
// corners, one gold accent. This page used to be a generic template — rounded
// pills, amber/rose gradients and invented user counts — which made the app
// look like a different product than the one you sign into.
const CARD = "border border-black/[0.08] bg-surface shadow-sm";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary-muted">{children}</p>
      <div className="mt-2 h-px w-8 bg-accent" />
    </div>
  );
}

export default function WelcomePage() {
  const t = useTranslations("welcome");
  const legal = useTranslations("legal");
  const premium = useTranslations("premium");
  const [langOpen, setLangOpen] = useState(false);
  const locale = useLocale();
  const { user, loading } = useAuth();
  const loggedIn = !loading && !!user;
  const currentLang = LANGUAGES.find((l) => l.code === locale)?.name || "English";

  const policyLabel = (p: { namespace: string; labelKey: string }) =>
    p.namespace === "legal" ? legal(p.labelKey) : t(p.labelKey);

  const facts = [t("heroFactOne"), t("heroFactTwo"), t("heroFactThree")];

  const stages = [
    { n: "01", title: t("deckStageOne"), body: t("deckStageOneBody") },
    { n: "02", title: t("deckStageTwo"), body: t("deckStageTwoBody") },
    { n: "03", title: t("deckStageThree"), body: t("deckStageThreeBody") },
  ];

  const features = [
    { icon: CalendarDays, title: t("featureDailyTitle"), body: t("featureDailyBody") },
    { icon: Heart, title: t("featureActivityTitle"), body: t("featureActivityBody") },
    { icon: MessageCircle, title: t("featureChatTitle"), body: t("featureChatBody") },
    { icon: SlidersHorizontal, title: t("featureFiltersTitle"), body: t("featureFiltersBody") },
    { icon: BadgeCheck, title: t("featureVerifyTitle"), body: t("featureVerifyBody") },
    { icon: Zap, title: t("featureBoostTitle"), body: t("featureBoostBody") },
  ];

  const privacyPoints = [t("privacyOne"), t("privacyTwo"), t("privacyThree"), t("privacyFour")];

  const faqs = [
    { q: t("faqOneQ"), a: t("faqOneA") },
    { q: t("faqTwoQ"), a: t("faqTwoA") },
    { q: t("faqThreeQ"), a: t("faqThreeA") },
    { q: t("faqFourQ"), a: t("faqFourA") },
    { q: t("faqFiveQ"), a: t("faqFiveA") },
    { q: t("faqSixQ"), a: t("faqSixA") },
  ];

  const freeItems = [
    t("plansFreeItemOne"), t("plansFreeItemTwo"), t("plansFreeItemThree"),
    t("plansFreeItemFour"), t("plansFreeItemFive"),
  ];

  return (
    <div className="absolute inset-0 overflow-y-auto bg-surface text-primary">
      {/* Nav — hidden when logged in, because the app bar is already there. */}
      {!loggedIn && (
        <nav className="fixed top-0 left-0 right-0 z-50 border-b border-black/[0.07] bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex h-14 max-w-3xl items-center justify-between gap-2 px-4">
            <Link href="/welcome" className="flex min-w-0 items-center gap-2">
              <Image src="/logo.png?v=2" alt="Meetzo" width={28} height={28} className="h-7 w-7 shrink-0 object-contain" />
              <span className="font-serif text-[17px] font-semibold tracking-tight">Meetzo</span>
            </Link>
            <div className="flex shrink-0 items-center gap-2">
              <div className="relative">
                <button
                  onClick={() => setLangOpen(!langOpen)}
                  aria-label={t("languageMenu")}
                  className="flex items-center gap-1 border border-black/[0.12] px-2 py-1.5 text-[11px] font-medium text-primary-muted transition-colors hover:border-black/40 hover:text-primary"
                >
                  <Globe size={12} />
                  <span>{currentLang}</span>
                  <ChevronDown size={11} />
                </button>
                {langOpen && (
                  <div className="absolute end-0 top-8 z-50 max-h-72 w-52 overflow-y-auto border border-black/[0.12] bg-surface shadow-lg">
                    {LANGUAGES.map((l) => (
                      <NextLink
                        key={l.code}
                        href={`/${l.code}/welcome`}
                        prefetch={false}
                        onClick={() => saveLocale(l.code)}
                        className="flex w-full items-center justify-between px-3.5 py-2.5 text-[11px] text-primary-muted transition-colors hover:bg-surface-muted hover:text-primary"
                      >
                        <span>{l.name}</span>
                        <span className="text-primary/35">{l.native}</span>
                      </NextLink>
                    ))}
                  </div>
                )}
              </div>
              <Link
                href="/auth?mode=signup"
                className="whitespace-nowrap bg-primary px-3.5 py-2 text-[11.5px] font-semibold text-white"
              >
                {t("navStart")}
              </Link>
            </div>
          </div>
        </nav>
      )}

      {/* Hero */}
      <section className="px-5 pb-14 pt-24 sm:pt-28">
        <div className="mx-auto max-w-3xl">
          <div className="mb-5 flex items-center gap-2">
            <Sparkles size={13} className="text-accent" />
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-primary-muted">
              {t("heroEyebrow")}
            </p>
          </div>

          <h1 className="font-serif text-[38px] font-semibold leading-[1.08] tracking-[-0.01em] sm:text-5xl">
            {t("heroTitleOne")}
            <br />
            {/* The brand gold at full lightness is ~2.1:1 on white and fails even
                the large-text bar, so the headline word uses the darker stop the
                app already paints its gold gradients with. */}
            <span className="text-[#B8960C]">{t("heroTitleTwo")}</span>
          </h1>

          <p className="mt-5 text-[15px] leading-relaxed text-primary-muted">
            {t("heroLead")}
          </p>

          <div className="mt-7 flex flex-col gap-2.5">
            <Link
              href={loggedIn ? "/" : "/auth?mode=signup"}
              className="group inline-flex items-center justify-center gap-2 bg-primary px-6 py-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-primary/90"
            >
              {loggedIn ? t("navOpen") : t("heroPrimary")}
              <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href={loggedIn ? "/matches" : "/auth"}
              className="inline-flex items-center justify-center border border-black/[0.14] px-6 py-3.5 text-[14px] font-medium text-primary transition-colors hover:border-black/40 hover:bg-surface-muted"
            >
              {loggedIn ? t("navMatches") : t("heroSecondary")}
            </Link>
          </div>

          <ul className="mt-8 space-y-2.5 border-t border-black/[0.07] pt-6">
            {facts.map((fact) => (
              <li key={fact} className="flex items-center gap-2 text-[12.5px] text-primary-muted">
                <Check size={13} className="text-accent" />
                {fact}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How the deck is built */}
      <section className="border-y border-black/[0.07] bg-surface-muted px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("deckTitle")}</SectionLabel>
          <p className="mb-6 text-[13.5px] leading-relaxed text-primary-muted">{t("deckLead")}</p>
          <div className={CARD + " divide-y divide-black/[0.06]"}>
            {stages.map((stage) => (
              <div key={stage.n} className="flex gap-3.5 p-4">
                <span className="font-serif text-[14px] font-semibold text-[#B8960C]">{stage.n}</span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold">{stage.title}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-primary-muted">{stage.body}</p>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11.5px] leading-relaxed text-primary/55">{t("deckNote")}</p>
        </div>
      </section>

      {/* Features */}
      <section className="px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("featuresTitle")}</SectionLabel>
          <p className="mb-6 text-[13.5px] leading-relaxed text-primary-muted">{t("featuresLead")}</p>
          <div className="grid gap-px border border-black/[0.07] bg-black/[0.07] sm:grid-cols-2">
            {features.map((f) => (
              <div key={f.title} className="bg-surface p-4">
                <f.icon size={18} className="text-accent" />
                <h3 className="mt-3 text-[13.5px] font-semibold">{f.title}</h3>
                <p className="mt-1.5 text-[12px] leading-relaxed text-primary-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy */}
      <section className="border-y border-black/[0.07] bg-surface-muted px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("privacyTitle")}</SectionLabel>
          <div className="flex items-start gap-3">
            <Lock size={18} className="mt-0.5 shrink-0 text-accent" />
            <p className="text-[13.5px] leading-relaxed text-primary-muted">{t("privacyLead")}</p>
          </div>
          <ul className="mt-6 space-y-4">
            {privacyPoints.map((point) => (
              <li key={point} className="flex gap-3 border-t border-black/[0.07] pt-4 first:border-t-0 first:pt-0">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-primary/45" />
                <p className="text-[12.5px] leading-relaxed text-primary-muted">{point}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Plans — rendered from lib/plans so this page can never drift away from
          what checkout actually charges. */}
      <section className="px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("plansTitle")}</SectionLabel>
          <p className="mb-6 text-[13.5px] leading-relaxed text-primary-muted">{t("plansLead")}</p>

          <div className="space-y-4">
            <div className={CARD + " p-4"}>
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-primary-muted">{t("plansFreeName")}</p>
                <p className="font-serif text-2xl font-semibold">{t("plansFreePrice")}</p>
              </div>
              <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                {freeItems.map((item) => (
                  <li key={item} className="flex gap-1.5 text-[11.5px] leading-snug text-primary-muted">
                    <Check size={12} className="mt-0.5 shrink-0 text-accent" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {SUBSCRIPTION_PLANS.map((plan) => (
              <div key={plan.id} className={CARD + " p-4" + (plan.popular ? " ring-1 ring-accent" : "")}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-baseline gap-2">
                    <p className="font-serif text-2xl font-semibold">{plan.price}</p>
                    <span className="text-[11.5px] font-medium text-primary-muted">{premium(plan.periodKey)}</span>
                  </div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-primary-muted">
                    {premium(plan.nameKey)}
                  </p>
                </div>
                {plan.popular && (
                  <p className="mt-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                    <Star size={10} />
                    {premium("plans.bestValue")}
                  </p>
                )}
                <ul className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {plan.featureKeys.map((key) => (
                    <li key={key} className="flex gap-1.5 text-[11.5px] leading-snug text-primary-muted">
                      <Check size={12} className="mt-0.5 shrink-0 text-accent" />
                      {premium(key)}
                    </li>
                  ))}
                </ul>
                <Link
                  href={loggedIn ? "/premium" : "/auth?mode=signup"}
                  className="mt-4 inline-flex w-full items-center justify-center gap-1.5 border border-black/[0.14] py-2.5 text-[12px] font-semibold transition-colors hover:border-black/40"
                >
                  {t("ctaButton")}
                  <ArrowRight size={13} />
                </Link>
              </div>
            ))}
          </div>

          <div className="mt-6 border-t border-black/[0.07] pt-5">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-primary-muted">{t("plansPacksTitle")}</p>
            <p className="mt-1.5 text-[11.5px] text-primary/50">{t("plansPacksLead")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {CONSUMABLE_PACKS.map((pack) => (
                <span key={pack.id} className="border border-black/[0.1] bg-surface px-2.5 py-1 text-[11px] text-primary-muted">
                  {premium(pack.nameKey)} · {pack.price}
                </span>
              ))}
            </div>
          </div>
          <p className="mt-4 text-[11px] leading-relaxed text-primary/50">{t("plansCancel")}</p>
        </div>
      </section>

      {/* Platforms */}
      <section className="border-y border-black/[0.07] bg-surface-muted px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("platformTitle")}</SectionLabel>
          <p className="mb-6 text-[13.5px] leading-relaxed text-primary-muted">{t("platformLead")}</p>
          <div className="space-y-4">
            {[
              { icon: Globe, name: t("platformWebName"), body: t("platformWebBody") },
              { icon: BadgeCheck, name: t("platformAndroidName"), body: t("platformAndroidBody") },
            ].map((p) => (
              <div key={p.name} className={CARD + " flex gap-3.5 p-4"}>
                <p.icon size={18} className="mt-0.5 shrink-0 text-accent" />
                <div>
                  <p className="text-[13px] font-semibold">{p.name}</p>
                  <p className="mt-1 text-[12px] leading-relaxed text-primary-muted">{p.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Languages */}
      <section className="px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("languagesTitle")}</SectionLabel>
          <p className="mb-5 text-[13.5px] leading-relaxed text-primary-muted">{t("languagesLead")}</p>
          <div className="grid grid-cols-2 gap-px border border-black/[0.07] bg-black/[0.07]">
            {LANGUAGES.map((l) => (
              <NextLink
                key={l.code}
                href={loggedIn ? `/${l.code}` : `/${l.code}/welcome`}
                prefetch={false}
                onClick={() => saveLocale(l.code)}
                className="flex items-center justify-between bg-surface px-3 py-2.5 transition-colors hover:bg-surface-muted"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12px] font-medium">{l.name}</span>
                  <span className="block truncate text-[10.5px] text-primary/45">{l.native}</span>
                </span>
                <ArrowRight size={12} className="shrink-0 text-primary/25" />
              </NextLink>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-black/[0.07] bg-surface-muted px-5 py-14">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("faqTitle")}</SectionLabel>
          <div className="border-t border-black/[0.07]">
            {faqs.map((faq) => (
              <details key={faq.q} className="group border-b border-black/[0.07]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3.5 text-[13px] font-medium">
                  {faq.q}
                  <ChevronDown size={14} className="shrink-0 text-primary/40 transition-transform group-open:rotate-180" />
                </summary>
                <p className="pb-4 text-[12.5px] leading-relaxed text-primary-muted">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="bg-primary px-5 py-14 text-white">
        <div className="mx-auto max-w-3xl">
          <h2 className="font-serif text-[26px] font-semibold leading-tight sm:text-3xl">{t("ctaTitle")}</h2>
          <p className="mt-2.5 text-[13px] leading-relaxed text-white/65">{t("ctaBody")}</p>
          <div className="mt-6 flex flex-col gap-2.5">
            <Link
              href={loggedIn ? "/" : "/auth?mode=signup"}
              className="inline-flex items-center justify-center gap-2 bg-white px-6 py-3.5 text-[14px] font-semibold text-primary"
            >
              {loggedIn ? t("navOpen") : t("ctaButton")}
              <ArrowRight size={15} />
            </Link>
            <Link
              href="/auth"
              className="inline-flex items-center justify-center border border-white/25 px-6 py-3.5 text-[14px] font-medium text-white/85"
            >
              {loggedIn ? t("navMatches") : t("ctaSecondary")}
            </Link>
          </div>
        </div>
      </section>

      {/* Policies */}
      <section className="px-5 py-12">
        <div className="mx-auto max-w-3xl">
          <SectionLabel>{t("legalTitle")}</SectionLabel>
          <div className="grid gap-px border border-black/[0.07] bg-black/[0.07] sm:grid-cols-2">
            {POLICIES.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="flex items-center justify-between bg-surface px-4 py-3 text-[12.5px] text-primary-muted transition-colors hover:text-primary"
              >
                {policyLabel(p)}
                <ArrowRight size={12} className="text-primary/25" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-black/[0.07] px-5 py-10">
        <div className="mx-auto max-w-3xl">
          <div className="flex items-center gap-2.5">
            <Image src="/logo.png?v=2" alt="Meetzo" width={24} height={24} className="object-contain" />
            <span className="font-serif text-[16px] font-semibold">Meetzo</span>
          </div>
          <p className="mt-3 max-w-xs text-[12px] leading-relaxed text-primary-muted">{t("footerTagline")}</p>

          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5">
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/45">{t("footerProduct")}</p>
              <ul className="space-y-2 text-[12px] text-primary-muted">
                <li><Link href="/premium" className="hover:text-primary">{premium("title")}</Link></li>
                <li><a href="#faq" className="hover:text-primary">{t("faqTitle")}</a></li>
              </ul>
            </div>
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-primary/45">{t("footerAccount")}</p>
              <ul className="space-y-2 text-[12px] text-primary-muted">
                <li><Link href="/auth" className="hover:text-primary">{t("navSignIn")}</Link></li>
                <li><Link href="/support" className="hover:text-primary">{t("footerSupport")}</Link></li>
              </ul>
            </div>
          </div>

          <p className="mt-8 border-t border-black/[0.07] pt-5 text-[11px] text-primary/45">
            © {new Date().getFullYear()} {t("footerRights")}
          </p>
        </div>
      </footer>
    </div>
  );
}
