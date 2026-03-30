import {
  ArrowRight,
  CheckCircle2,
  LockKeyhole,
  MessageSquare,
  ShieldCheck,
  Video,
} from "lucide-react";
import Link from "next/link";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";

const stats = [
  { value: "Account", label: "required before chat" },
  { value: "Two modes", label: "text and video" },
  { value: "Separate lanes", label: "verified and pending" },
  { value: "Step-based", label: "identity workflow" },
] as const;

const sections = [
  {
    title: "Account-backed access",
    description: "Text chat, video chat, moderation, and identity tools stay connected to one account from the first session.",
    icon: ShieldCheck,
  },
  {
    title: "Separate workflows",
    description: "Verification no longer crowds the landing page. Start chat first, then open identity tools from your account workspace.",
    icon: MessageSquare,
  },
  {
    title: "Cleaner matching",
    description: "Verified users stay with verified users, while pending users remain in their own text and video lanes.",
    icon: LockKeyhole,
  },
] as const;

const steps = [
  "Create your account",
  "Choose text chat or video chat",
  "Open identity verification from your account only when you need it",
] as const;

const faqItems = [
  {
    question: "Do I need an account before I can chat?",
    answer: "Yes. Meetzo now requires an account before entering text chat or video chat so reports, moderation, and access rules stay connected to one profile.",
  },
  {
    question: "Can I chat without completing identity verification?",
    answer: "Yes. Signed-in users can use the pending text and video lanes. Identity verification is optional unless you want the verified lane and locked profile photo.",
  },
  {
    question: "What happens after identity verification succeeds?",
    answer: "Your account can enter verified matching lanes and your profile photo is locked to the verified result until you complete a new identity review.",
  },
  {
    question: "Does Meetzo infer gender from face analysis?",
    answer: "No. Match filters rely on self-selected profile information. Meetzo does not use face analysis to infer or validate gender identity.",
  },
] as const;

export default function Home() {
  const structuredData = [
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: siteConfig.name,
      url: siteConfig.url,
      email: siteConfig.supportEmail,
    },
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: siteConfig.name,
      url: siteConfig.url,
      description: siteConfig.description,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqItems.map((item) => ({
        "@type": "Question",
        name: item.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: item.answer,
        },
      })),
    },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main className="pb-20 pt-20 sm:pt-24">
        {structuredData.map((item, index) => (
          <script
            key={index}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
          />
        ))}

        <section className="mx-auto grid max-w-7xl gap-6 px-4 sm:px-6 lg:grid-cols-[1.02fr_0.98fr]">
          <div className="flex flex-col justify-center gap-6">
            <div className="inline-flex w-fit items-center gap-2 border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
              <ShieldCheck className="h-4 w-4" />
              Account-based random chat
            </div>

            <div className="space-y-4">
              <h1 className="max-w-4xl font-heading text-4xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                A cleaner random chat flow for text, video, and identity verification.
              </h1>
              <p className="max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">
                Meetzo keeps the homepage simple. Sign in once, enter text or video chat, and manage identity verification later from your account workspace.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/account"
                className="inline-flex items-center justify-center gap-2 bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Open account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/chat/text"
                className="inline-flex items-center justify-center gap-2 border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-50"
              >
                <MessageSquare className="h-4 w-4 text-[#d06242]" />
                Open text chat
              </Link>
            </div>
          </div>

          <div className="border border-black/10 bg-white p-5 shadow-[0_32px_90px_rgba(15,23,42,0.07)] sm:p-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Chat access</p>
                <p className="mt-3 text-xl font-semibold text-slate-950">Chat opens after sign-in.</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  No anonymous entry. Every session stays connected to one account.
                </p>
              </div>
              <div className="border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Identity tools</p>
                <p className="mt-3 text-xl font-semibold text-slate-950">Verification opens from account.</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Choose instant verification or a QR handoff only when you want verified access.
                </p>
              </div>
            </div>

            <div className="mt-4 border border-black/10 bg-slate-950 p-5 text-white">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/55">What stays simple</p>
              <div className="mt-4 space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">Verified and pending users stay in separate matching lanes.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">Identity verification runs in separate photo, clip, and result pages.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">One account controls text chat, video chat, verification, and membership.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 border border-black/10 bg-white p-4 shadow-[0_18px_60px_rgba(15,23,42,0.05)] md:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="border border-black/10 bg-[#fcfaf7] p-5">
                <p className="font-heading text-2xl font-semibold text-slate-950">{stat.value}</p>
                <p className="mt-2 text-sm text-slate-500">{stat.label}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            {sections.map((section) => (
              <div key={section.title} className="border border-black/10 bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.05)]">
                <div className="flex h-12 w-12 items-center justify-center bg-[#fff4ed] text-[#d06242]">
                  <section.icon className="h-6 w-6" />
                </div>
                <h2 className="mt-5 font-heading text-2xl font-semibold text-slate-950">{section.title}</h2>
                <p className="mt-3 text-sm leading-7 text-slate-600">{section.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="flow" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.05)] sm:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">How it works</p>
              <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950">
                Three steps, with less clutter.
              </h2>
              <p className="mt-4 text-sm leading-7 text-slate-600">
                The public entry point stays focused on access and mode selection. Identity verification lives inside the account flow instead of crowding the homepage.
              </p>
            </div>

            <div className="grid gap-4">
              {steps.map((step, index) => (
                <div key={step} className="border border-black/10 bg-white p-6 shadow-[0_18px_50px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center gap-4">
                    <div className="flex h-11 w-11 items-center justify-center bg-slate-950 font-heading text-base font-semibold text-white">
                      0{index + 1}
                    </div>
                    <p className="font-heading text-xl font-semibold text-slate-950">{step}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.05)] sm:p-8">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">FAQ</p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {faqItems.map((item) => (
                <div key={item.question} className="border border-black/10 bg-[#fcfaf7] p-5">
                  <h2 className="text-lg font-semibold text-slate-950">{item.question}</h2>
                  <p className="mt-3 text-sm leading-7 text-slate-600">{item.answer}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="border border-black/10 bg-white p-8 shadow-[0_28px_80px_rgba(15,23,42,0.06)] md:p-10">
            <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">Ready</p>
                <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.4rem]">
                  Open your account when you want the full workflow.
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">
                  {siteConfig.ageRequirement} only. Text chat, video chat, identity verification, and policy controls all live behind the same account system.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/account"
                  className="inline-flex items-center justify-center gap-2 bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Open account
                </Link>
                <Link
                  href="/chat/video"
                  className="inline-flex items-center justify-center gap-2 border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-50"
                >
                  <Video className="h-4 w-4 text-[#d06242]" />
                  Open video chat
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
