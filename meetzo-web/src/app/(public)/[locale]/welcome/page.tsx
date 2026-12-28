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
  ArrowRight, ArrowUpRight, BadgeCheck, CalendarDays, Check, ChevronDown, Globe, Heart,
  LifeBuoy, Lock, MessageCircle, ShieldCheck, SlidersHorizontal, Sparkles, Star, Zap,
} from "lucide-react";
import { PLAY_STORE_URL } from "@/lib/appLinks";

// The locale list is the app's real routing config, not a marketing wish: every
// entry is a locale the product actually renders, and every link below goes to a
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

// Hairline, square, quiet — the same tokens the signed-in product is built with.
// A landing page that looks like a different product than the app is exactly how
// a site reads as a template.
const CARD = "border border-black/[0.08] bg-surface shadow-sm";

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-5">
      <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-primary-muted">{children}</p>
      <div className="mt-2.5 h-px w-8 bg-accent" />
    </div>
  );
}

export default function WelcomePage() {
  const t = useTranslations("welcome");
  const tn = useTranslations("nav");
  const support = useTranslations("supportCenter");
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
    <div className="page-enter absolute inset-0 overflow-y-auto bg-surface text-primary">
      {/* Nav — hidden when logged in, because the app already has its own bar. */}
      {!loggedIn && (
        <nav className="fixed top-0 left-0 right-0 z-50 border-b border-black/[0.07] bg-surface/95 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link href="/welcome" className="flex min-w-0 items-center gap-2.5">
              <Image src="/logo.png?v=2" alt="Meetzo" width={32} height={32} className="h-8 w-8 shrink-0 object-contain" />
              <span className="font-serif text-lg font-semibold tracking-tight sm:text-xl">Meetzo</span>
            </Link>
            <div className="flex shrink-0 items-center gap-2 sm:gap-3">
              <div className="relative">
                <button
                  onClick={() => setLangOpen(!langOpen)}
                  aria-label={t("languageMenu")}
                  className="flex items-center gap-1.5 border border-black/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-primary-muted transition-colors hover:border-black/40 hover:text-primary"
                >
                  <Globe size={13} />
                  <span className="hidden sm:inline">{currentLang}</span>
                  <ChevronDown size={12} className="hidden sm:block" />
                </button>
                {langOpen && (
                  <div className="absolute end-0 top-9 z-50 max-h-80 w-56 overflow-y-auto border border-black/[0.12] bg-surface shadow-lg">
                    {LANGUAGES.map((l) => (
                      <NextLink
                        key={l.code}
                        href={`/${l.code}/welcome`}
                        onClick={() => saveLocale(l.code)}
                        className="flex w-full items-center justify-between px-4 py-2.5 text-[11px] text-primary-muted transition-colors hover:bg-surface-muted hover:text-primary"
                      >
                        <span>{l.name}</span>
                        <span className="text-primary/35">{l.native}</span>
                      </NextLink>
                    ))}
                  </div>
                )}
              </div>
              <Link href="/support" aria-label={support("title")} title={support("title")} className="grid h-9 w-9 place-items-center border border-black/[0.12] text-primary-muted transition-colors hover:border-black/40 hover:text-primary sm:flex sm:w-auto sm:gap-1.5 sm:px-3">
                <LifeBuoy size={15} /><span className="hidden text-[11px] font-medium sm:inline">{support("title")}</span>
              </Link>
              <Link href="/auth" className="whitespace-nowrap text-[13px] text-primary-muted transition-colors hover:text-primary">
                {t("navSignIn")}
              </Link>
              <Link
                href="/auth?mode=signup"
                className="whitespace-nowrap bg-primary px-4 py-2 text-[12px] font-semibold text-white transition-colors hover:bg-primary/90 sm:px-5"
              >
                {t("navStart")}
              </Link>
            </div>
          </div>
        </nav>
      )}

      {/* Hero */}
      <section className="px-6 pb-20 pt-28 sm:pt-36">
        <div className="mx-auto grid max-w-6xl gap-14 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <div className="mb-7 flex items-center gap-2.5">
              <Sparkles size={14} className="text-accent" />
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-primary-muted">
                {t("heroEyebrow")}
              </p>
            </div>

            <h1 className="font-serif text-[44px] font-semibold leading-[1.06] tracking-[-0.01em] sm:text-6xl lg:text-[68px]">
              {t("heroTitleOne")}
              <br />
              {/* The brand gold at full lightness is ~2.1:1 on white and fails
                  even the large-text bar, so the headline word uses the darker
                  stop the app already paints its gold gradients with. */}
              <span className="text-[#B8960C]">{t("heroTitleTwo")}</span>
            </h1>

            <p className="mt-7 max-w-xl text-[16px] leading-relaxed text-primary-muted sm:text-[17px]">
              {t("heroLead")}
            </p>

            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">{!loggedIn && (<a href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className="order-2 inline-flex items-center justify-center gap-2 border border-black/[0.14] px-7 py-3.5 text-[14px] font-medium text-primary transition-colors hover:border-black/40 hover:bg-surface-muted">Google Play <ArrowUpRight size={16} aria-hidden="true" /></a>)}
              <Link
                href={loggedIn ? "/" : "/auth?mode=signup"}
                className="group inline-flex items-center justify-center gap-2 bg-primary px-7 py-3.5 text-[14px] font-semibold text-white transition-colors hover:bg-primary/90"
              >
                {loggedIn ? t("navOpen") : t("heroPrimary")}
                <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
              <Link
                href={loggedIn ? "/chat" : "/auth"}
                className="inline-flex items-center justify-center border border-black/[0.14] px-7 py-3.5 text-[14px] font-medium text-primary transition-colors hover:border-black/40 hover:bg-surface-muted"
              >
                {loggedIn ? tn("chat") : t("heroSecondary")}
              </Link>
            </div>

            <ul className="mt-11 flex flex-wrap gap-x-7 gap-y-2.5 border-t border-black/[0.07] pt-6">
              {facts.map((fact) => (
                <li key={fact} className="flex items-center gap-2 text-[12.5px] text-primary-muted">
                  <Check size={14} className="text-accent" />
                  {fact}
                </li>
              ))}
            </ul>
          </div>

          {/* The deck described rather than faked: no stock photos and no
              invented profiles — this panel is the actual order of operations. */}
          <div className="lg:col-span-5">
            <div className={CARD + " p-6"}>
              <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-primary-muted">{t("deckTitle")}</p>
              <div className="mt-5 space-y-4">
                {stages.map((stage) => (
                  <div key={stage.n} className="flex gap-4 border-t border-black/[0.06] pt-4 first:border-t-0 first:pt-0">
                    <span className="font-serif text-[15px] font-semibold text-[#B8960C]">{stage.n}</span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold">{stage.title}</p>
                      <p className="mt-1 text-[12px] leading-relaxed text-primary-muted">{stage.body}</p>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-5 border-t border-black/[0.06] pt-4 text-[11.5px] leading-relaxed text-primary/60">
                {t("deckNote")}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="border-y border-black/[0.07] bg-surface-muted px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <SectionLabel>{t("featuresTitle")}</SectionLabel>
          <p className="mb-10 max-w-xl text-[15px] leading-relaxed text-primary-muted">{t("featuresLead")}</p>
          <div className="grid gap-px border border-black/[0.07] bg-black/[0.07] sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div key={f.title} className="welcome-feature bg-surface p-6 transition-colors hover:bg-white">
                <f.icon size={19} className="text-accent" />
                <h3 className="mt-4 text-[15px] font-semibold">{f.title}</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-primary-muted">{f.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy */}
      <section className="px-6 py-20">
        <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <SectionLabel>{t("privacyTitle")}</SectionLabel>
            <div className="flex items-start gap-3">
              <Lock size={20} className="mt-0.5 shrink-0 text-accent" />
              <p className="text-[15px] leading-relaxed text-primary-muted">{t("privacyLead")}</p>
            </div>
          </div>
          <ul className="space-y-5 lg:col-span-7">
            {privacyPoints.map((point) => (
              <li key={point} className="flex gap-3 border-t border-black/[0.07] pt-5 first:border-t-0 first:pt-0">
                <ShieldCheck size={16} className="mt-0.5 shrink-0 text-primary/45" />
                <p className="text-[13.5px] leading-relaxed text-primary-muted">{point}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Plans — rendered from lib/plans so this page can never drift away from
          what checkout actually charges. */}
      <section className="border-y border-black/[0.07] bg-surface-muted px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <SectionLabel>{t("plansTitle")}</SectionLabel>
          <p className="mb-10 max-w-2xl text-[15px] leading-relaxed text-primary-muted">{t("plansLead")}</p>

          <div className="grid gap-5 lg:grid-cols-4">
            <div className={CARD + " flex flex-col p-5"}>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary-muted">{t("plansFreeName")}</p>
              <p className="mt-3 font-serif text-3xl font-semibold">{t("plansFreePrice")}</p>
              <ul className="mt-5 flex-1 space-y-2.5">
                {freeItems.map((item) => (
                  <li key={item} className="flex gap-2 text-[12.5px] leading-snug text-primary-muted">
                    <Check size={13} className="mt-0.5 shrink-0 text-accent" />
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            {SUBSCRIPTION_PLANS.map((plan) => (
              <div key={plan.id} className={CARD + " flex flex-col p-5" + (plan.popular ? " ring-1 ring-accent" : "")}>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary-muted">
                    {premium(plan.nameKey)}
                  </p>
                  {plan.popular && (
                    <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.14em] text-accent">
                      <Star size={11} />
                      {premium("plans.bestValue")}
                    </span>
                  )}
                </div>
                <p className="mt-3 font-serif text-3xl font-semibold">
                  {plan.price}
                  <span className="ms-1 font-sans text-[12px] font-medium text-primary-muted">{premium(plan.periodKey)}</span>
                </p>
                <ul className="mt-5 flex-1 space-y-2.5">
                  {plan.featureKeys.map((key) => (
                    <li key={key} className="flex gap-2 text-[12.5px] leading-snug text-primary-muted">
                      <Check size={13} className="mt-0.5 shrink-0 text-accent" />
                      {premium(key)}
                    </li>
                  ))}
                </ul>
                <Link
                  href={loggedIn ? "/premium" : "/auth?mode=signup"}
                  className="mt-5 inline-flex items-center justify-center gap-1.5 border border-black/[0.14] py-2.5 text-[12px] font-semibold transition-colors hover:border-black/40 hover:bg-white"
                >
                  {t("ctaButton")}
                  <ArrowRight size={13} />
                </Link>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-black/[0.07] pt-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary-muted">{t("plansPacksTitle")}</p>
            {CONSUMABLE_PACKS.map((pack) => (
              <span key={pack.id} className="border border-black/[0.1] bg-surface px-2.5 py-1 text-[11.5px] text-primary-muted">
                {premium(pack.nameKey)} · {pack.price}
              </span>
            ))}
            <p className="text-[11.5px] text-primary/50">{t("plansPacksLead")}</p>
          </div>
          <p className="mt-4 text-[11.5px] text-primary/50">{t("plansCancel")}</p>
        </div>
      </section>

      {/* Platforms */}
      <section className="px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <SectionLabel>{t("platformTitle")}</SectionLabel>
          <p className="mb-9 max-w-xl text-[15px] leading-relaxed text-primary-muted">{t("platformLead")}</p>
          <div className="grid gap-5 sm:grid-cols-2">
            {[
              { icon: Globe, name: t("platformWebName"), body: t("platformWebBody"), href: null as string | null },
              { icon: BadgeCheck, name: t("platformAndroidName"), body: t("platformAndroidBody"), href: PLAY_STORE_URL },
            ].map((p) => (
              <div key={p.name} className={CARD + " flex gap-4 p-5"}>
                <p.icon size={20} className="mt-0.5 shrink-0 text-accent" />
                <div>
                  <p className="text-[14px] font-semibold">{p.name}</p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-primary-muted">{p.body}</p>
                  {p.href && (
                    <a
                      href={p.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-3 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-primary underline underline-offset-4 hover:text-accent"
                    >
                      Download on Google Play
                      <ArrowUpRight size={13} />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Languages */}
      <section id="languages" className="border-y border-black/[0.07] bg-surface-muted px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <SectionLabel>{t("languagesTitle")}</SectionLabel>
          <p className="mb-9 text-[15px] leading-relaxed text-primary-muted">{t("languagesLead")}</p>
          <div className="grid grid-cols-2 gap-px border border-black/[0.07] bg-black/[0.07] sm:grid-cols-3 lg:grid-cols-5">
            {LANGUAGES.map((l) => (
              <NextLink
                key={l.code}
                href={loggedIn ? `/${l.code}` : `/${l.code}/welcome`}
                onClick={() => saveLocale(l.code)}
                className="group flex items-center justify-between bg-surface px-3.5 py-3 transition-colors hover:bg-white"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-medium">{l.name}</span>
                  <span className="block truncate text-[11px] text-primary/45">{l.native}</span>
                </span>
                <ArrowRight size={13} className="shrink-0 text-primary/25 transition-colors group-hover:text-primary/60" />
              </NextLink>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-6 py-20">
        <div className="mx-auto max-w-4xl">
          <SectionLabel>{t("faqTitle")}</SectionLabel>
          <div className="border-t border-black/[0.07]">
            {faqs.map((faq) => (
              <details key={faq.q} className="group border-b border-black/[0.07]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[14.5px] font-medium">
                  {faq.q}
                  <ChevronDown size={15} className="shrink-0 text-primary/40 transition-transform group-open:rotate-180" />
                </summary>
                <p className="max-w-2xl pb-5 text-[13.5px] leading-relaxed text-primary-muted">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="border-t border-black/[0.07] bg-primary px-6 py-20 text-white">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-8 md:flex-row md:items-center">
          <div>
            <h2 className="font-serif text-3xl font-semibold leading-tight sm:text-4xl">{t("ctaTitle")}</h2>
            <p className="mt-3 max-w-md text-[14px] leading-relaxed text-white/65">{t("ctaBody")}</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Link
              href={loggedIn ? "/" : "/auth?mode=signup"}
              className="inline-flex items-center justify-center gap-2 bg-white px-7 py-3.5 text-[14px] font-semibold text-primary transition-colors hover:bg-white/90"
            >
              {loggedIn ? t("navOpen") : t("ctaButton")}
              <ArrowRight size={16} />
            </Link>
            <Link
              href={loggedIn ? "/chat" : "/auth"}
              className="inline-flex items-center justify-center border border-white/25 px-7 py-3.5 text-[14px] font-medium text-white/85 transition-colors hover:border-white/60 hover:text-white"
            >
              {loggedIn ? tn("chat") : t("ctaSecondary")}
            </Link>
          </div>
        </div>
      </section>

      {/* Policies */}
      <section className="px-6 py-16">
        <div className="mx-auto max-w-6xl">
          <SectionLabel>{t("legalTitle")}</SectionLabel>
          <div className="grid gap-px border border-black/[0.07] bg-black/[0.07] sm:grid-cols-2 lg:grid-cols-3">
            {POLICIES.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="flex items-center justify-between bg-surface px-4 py-3.5 text-[13px] text-primary-muted transition-colors hover:bg-surface-muted hover:text-primary"
              >
                {policyLabel(p)}
                <ArrowRight size={13} className="text-primary/25" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-black/[0.07] bg-surface-muted px-6 py-12">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 md:flex-row md:items-start md:justify-between">
          <div className="max-w-xs">
            <div className="flex items-center gap-2.5">
              <Image src="/logo.png?v=2" alt="Meetzo" width={26} height={26} className="object-contain" />
              <span className="font-serif text-[17px] font-semibold">Meetzo</span>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-primary-muted">{t("footerTagline")}</p>
          </div>

          <div className="grid grid-cols-2 gap-x-12 gap-y-6">
            <div>
              <p className="mb-2.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-primary/45">{t("footerProduct")}</p>
              <ul className="space-y-2 text-[12.5px] text-primary-muted">
                <li><Link href="/premium" className="hover:text-primary">{premium("title")}</Link></li>
                <li><a href="#faq" className="hover:text-primary">{t("faqTitle")}</a></li>
                <li><a href="#languages" className="hover:text-primary">{t("languagesTitle")}</a></li>
              </ul>
            </div>
            <div>
              <p className="mb-2.5 text-[10.5px] font-bold uppercase tracking-[0.18em] text-primary/45">{t("footerAccount")}</p>
              <ul className="space-y-2 text-[12.5px] text-primary-muted">
                <li><Link href="/auth" className="hover:text-primary">{t("navSignIn")}</Link></li>
                <li><Link href="/auth?mode=signup" className="hover:text-primary">{t("navStart")}</Link></li>
                <li><Link href="/support" className="hover:text-primary">{t("footerSupport")}</Link></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="mx-auto mt-10 max-w-6xl border-t border-black/[0.07] pt-6 text-[11.5px] text-primary/45">
          © {new Date().getFullYear()} {t("footerRights")}
        </div>
      </footer>
    </div>
  );
}
