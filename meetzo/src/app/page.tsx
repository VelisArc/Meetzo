"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  BadgeCheck,
  Camera,
  CheckCircle2,
  ChevronDown,
  Crown,
  LockKeyhole,
  MessageSquare,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Video,
  WalletCards,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useState } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";
import { planCatalog } from "@/shared/meetzo-governance.mjs";

const proofPoints = [
  { label: "Adult access", value: siteConfig.ageRequirement, icon: ShieldCheck },
  { label: "Chat modes", value: "Text + video", icon: MessageSquare },
  { label: "Identity flow", value: "Optional", icon: BadgeCheck },
  { label: "Plan control", value: "Free or premium", icon: WalletCards },
] as const;

const experienceCards = [
  {
    title: "Text lane",
    body: "Fast account-backed conversations with report context, match status, and premium filters when available.",
    href: "/chat/text",
    icon: MessageSquare,
  },
  {
    title: "Video lane",
    body: "Focused camera-first matching with mic, video, quality, next-match, and reporting controls in one surface.",
    href: "/chat/video",
    icon: Video,
  },
  {
    title: "Identity studio",
    body: "A step-based verification route that keeps account state, profile photo, and lane access coordinated.",
    href: "/account/identity",
    icon: UserCheck,
  },
] as const;

const safetyModel = [
  {
    title: "Account continuity",
    body: "Every chat starts from a signed-in account, so moderation and premium state are not reset every session.",
    icon: LockKeyhole,
  },
  {
    title: "Separate lanes",
    body: "Verified and pending users are routed through clear lanes instead of mixing trust states silently.",
    icon: SlidersHorizontal,
  },
  {
    title: "Report handoff",
    body: "Reports can include mode, target account, recent context, and premium identity reasons where allowed.",
    icon: ShieldCheck,
  },
] as const;

const workflow = [
  "Create or sign into an account.",
  "Choose text chat, video chat, or identity verification.",
  "Use free access first, then upgrade when filters or stronger report controls matter.",
] as const;

const faqItems = [
  {
    question: "Do I need an account before chat?",
    answer:
      "Yes. Meetzo requires an account before text or video chat so reports, moderation, verification, and premium access stay attached to one profile.",
  },
  {
    question: "Is identity verification mandatory?",
    answer:
      "No. You can use the pending lane with a signed-in account. Verification is available when you want the verified lane and a locked verified profile image.",
  },
  {
    question: "What does premium unlock?",
    answer:
      "Premium plans currently unlock gender filters, premium reporting reasons, and stronger account controls for the active plan period.",
  },
  {
    question: "Does Meetzo infer gender from face analysis?",
    answer:
      "No. Match filters rely on self-selected profile information. Meetzo does not use face analysis to infer or validate gender identity.",
  },
  {
    question: "Can I use it on mobile and desktop?",
    answer:
      "Yes. The public site, account workspace, verification flow, text chat, and video chat are designed for modern mobile and desktop browsers.",
  },
] as const;

function HeroBackdrop() {
  return (
    <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
      <div className="absolute inset-x-0 top-0 h-full bg-[linear-gradient(180deg,rgba(255,255,255,0.62),rgba(247,249,251,0.96)_56%,rgba(247,249,251,1))]" />
      <div className="absolute inset-x-0 top-24 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-border to-transparent" />
    </div>
  );
}

function HeroShowcase() {
  const accountStates = [
    { label: "Identity", value: "Pending lane", tone: "bg-secondary/18 text-secondary" },
    { label: "Text chat", value: "Ready", tone: "bg-primary/14 text-primary" },
    { label: "Premium", value: "Inactive", tone: "bg-surface-2 text-muted" },
  ] as const;

  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay: 0.24 }}
      className="mt-12 w-full overflow-hidden rounded-lg border border-border bg-surface-1/95 text-left shadow-[0_22px_60px_rgba(20,32,38,0.09)] backdrop-blur"
    >
      <div className="flex flex-col gap-4 border-b border-border bg-surface-1 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex items-center gap-3">
          <Image src="/brand/meetzo-mark.png" alt="" width={40} height={40} className="h-10 w-10 object-contain" />
          <div>
            <p className="text-sm font-semibold text-foreground">Meetzo workspace</p>
            <p className="text-xs text-muted">Account, chat, safety, and plan state in one place</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <span className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-muted">
            18+ access
          </span>
          <span className="rounded-md border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">
            Live lanes
          </span>
        </div>
      </div>

      <div className="grid lg:grid-cols-[0.42fr_0.58fr]">
        <div className="border-b border-border bg-background p-4 sm:p-5 lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase text-muted">Account state</p>
              <p className="mt-1 text-lg font-semibold text-foreground">Clean access control</p>
            </div>
            <ShieldCheck className="h-5 w-5 text-primary" />
          </div>

          <div className="mt-5 grid gap-3">
            {accountStates.map((item) => (
              <div key={item.label} className="rounded-md border border-border bg-surface-1 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{item.label}</p>
                    <p className="text-xs text-muted">{item.value}</p>
                  </div>
                  <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${item.tone}`}>Active</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-[1.05fr_0.95fr]">
          <div className="min-h-[310px] border-b border-border bg-surface-1 p-4 sm:p-5 md:border-b-0 md:border-r">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase text-muted">Text lane</p>
                <p className="mt-1 text-lg font-semibold text-foreground">Conversation controls</p>
              </div>
              <MessageSquare className="h-5 w-5 text-primary" />
            </div>

            <div className="mt-6 space-y-3">
              <div className="ml-auto max-w-[78%] rounded-md bg-primary px-4 py-3 text-sm font-medium text-white">
                Match opened from signed-in account.
              </div>
              <div className="max-w-[82%] rounded-md border border-border bg-background px-4 py-3 text-sm font-medium text-muted">
                Report and plan controls stay attached.
              </div>
              <div className="ml-auto max-w-[72%] rounded-md bg-primary/12 px-4 py-3 text-sm font-semibold text-primary">
                Ready for next chat.
              </div>
            </div>
          </div>

          <div className="min-h-[310px] bg-[#111a22] p-4 text-white sm:p-5">
            <div className="flex h-full flex-col justify-between gap-6">
              <div className="flex items-center justify-between rounded-md border border-white/14 bg-white/10 px-3 py-2 backdrop-blur">
                <span className="text-xs font-semibold">Video lane</span>
                <Camera className="h-4 w-4" />
              </div>
              <div className="ml-auto h-28 w-20 rounded-md border border-white/20 bg-white/14" />
              <div className="grid grid-cols-4 gap-2">
                {["Mic", "Cam", "Next", "Report"].map((item) => (
                  <span key={item} className="rounded-md bg-white/10 px-2 py-2 text-center text-[11px] font-semibold text-white/78">
                    {item}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export default function Home() {
  const [activeFaq, setActiveFaq] = useState<number | null>(0);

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

      <main>
        {structuredData.map((item, index) => (
          <script key={index} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }} />
        ))}

        <section className="relative overflow-hidden px-4 pb-14 pt-28 sm:px-6 lg:pt-32">
          <HeroBackdrop />
          <div className="relative mx-auto flex max-w-7xl flex-col items-center text-center">
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45 }}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-1/82 px-3 py-2 text-sm font-semibold text-primary shadow-sm backdrop-blur"
            >
              <ShieldCheck className="h-4 w-4" />
              Adults-only real-time chat
            </motion.div>

            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.06 }}
              className="mt-7 max-w-4xl font-heading text-5xl font-semibold leading-[1.05] text-foreground sm:text-6xl"
            >
              Meetzo
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.12 }}
              className="mt-5 max-w-3xl text-lg leading-8 text-muted sm:text-xl"
            >
              A calmer, account-based chat platform with text, video, optional identity verification, premium filters,
              and reporting built into the same workspace.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.18 }}
              className="mt-9 flex w-full max-w-md flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center"
            >
              <Link
                href="/account"
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-3.5 text-sm font-semibold text-white shadow-[0_14px_32px_rgba(36,95,115,0.22)] transition hover:bg-[var(--primary-strong)]"
              >
                Create account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/chat"
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface-1/85 px-6 py-3.5 text-sm font-semibold text-foreground backdrop-blur transition hover:border-primary/30 hover:bg-surface-1"
              >
                Open chat hub
                <MessageSquare className="h-4 w-4" />
              </Link>
            </motion.div>

            <HeroShowcase />

            <div className="mt-5 grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {proofPoints.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="rounded-lg border border-border bg-surface-1/84 p-4 text-left shadow-sm backdrop-blur">
                    <Icon className="h-5 w-5 text-primary" />
                    <p className="mt-3 text-sm font-semibold text-foreground">{item.value}</p>
                    <p className="mt-1 text-sm text-muted">{item.label}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="experience" className="border-y border-border bg-surface-1 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold text-primary">Experience</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold leading-tight text-foreground sm:text-4xl">
                One account for the paths people actually use.
              </h2>
              <p className="mt-4 text-base leading-7 text-muted">
                The redesigned surface keeps the core product honest: text chat, video chat, identity, account settings,
                and premium are visible without padding the page with fake articles or inflated metrics.
              </p>
            </div>

            <div className="mt-10 grid gap-4 lg:grid-cols-3">
              {experienceCards.map((card) => {
                const Icon = card.icon;
                return (
                  <Link
                    key={card.title}
                    href={card.href}
                    className="group rounded-lg border border-border bg-background p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-[0_18px_42px_rgba(20,32,38,0.08)]"
                  >
                    <div className="flex h-11 w-11 items-center justify-center rounded-md bg-surface-2 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-5 text-xl font-semibold text-foreground">{card.title}</h3>
                    <p className="mt-3 text-sm leading-7 text-muted">{card.body}</p>
                    <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-primary">
                      Open
                      <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>

        <section id="safety-model" className="py-16 sm:py-20">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
            <div>
              <p className="text-sm font-semibold text-primary">Safety model</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold leading-tight text-foreground sm:text-4xl">
                Less noise, clearer trust state.
              </h2>
              <p className="mt-4 text-base leading-7 text-muted">
                Meetzo keeps the public promise simple: sign in first, choose a mode, then use verification or premium
                only where it adds control.
              </p>
              <div className="mt-7 rounded-lg border border-border bg-surface-1 p-5 shadow-sm">
                <p className="text-sm font-semibold text-foreground">Workflow</p>
                <div className="mt-4 grid gap-3">
                  {workflow.map((item, index) => (
                    <div key={item} className="flex gap-3 text-sm text-muted">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary">
                        {index + 1}
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4">
              {safetyModel.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.title} className="rounded-lg border border-border bg-surface-1 p-5 shadow-sm">
                    <div className="flex gap-4">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface-2 text-primary">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-foreground">{item.title}</h3>
                        <p className="mt-2 text-sm leading-7 text-muted">{item.body}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section id="plans" className="border-y border-border bg-surface-1 py-16 sm:py-20">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div className="max-w-3xl">
                <p className="text-sm font-semibold text-primary">Premium</p>
                <h2 className="mt-3 font-heading text-3xl font-semibold leading-tight text-foreground sm:text-4xl">
                  Clear paid controls, no inflated promises.
                </h2>
                <p className="mt-4 text-base leading-7 text-muted">
                  Premium pricing comes from the active plan catalog and uses Razorpay verification before activation.
                </p>
              </div>
              <Link
                href="/account/membership"
                className="focus-ring inline-flex w-fit items-center gap-2 rounded-md border border-border bg-background px-5 py-3 text-sm font-semibold text-foreground transition hover:border-primary/35"
              >
                Manage membership
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {[planCatalog.free, planCatalog.premium_monthly, planCatalog.premium_yearly].map((plan) => (
                <div key={plan.id} className="rounded-lg border border-border bg-background p-6 shadow-sm">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-lg font-semibold text-foreground">{plan.label}</h3>
                    {plan.id === "free" ? (
                      <CheckCircle2 className="h-5 w-5 text-primary" />
                    ) : (
                      <Crown className="h-5 w-5 text-secondary" />
                    )}
                  </div>
                  <p className="mt-5 text-3xl font-semibold text-foreground">{plan.priceLabel}</p>
                  <p className="mt-4 min-h-[4.5rem] text-sm leading-7 text-muted">{plan.description}</p>
                  <Link
                    href={plan.id === "free" ? "/account" : "/account/membership"}
                    className={`focus-ring mt-6 inline-flex w-full items-center justify-center rounded-md px-5 py-3 text-sm font-semibold transition ${
                      plan.id === "free"
                        ? "border border-border bg-surface-1 text-foreground hover:border-primary/35"
                        : "bg-primary text-white hover:bg-[var(--primary-strong)]"
                    }`}
                  >
                    {plan.id === "free" ? "Start free" : "View plan"}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" className="py-16 sm:py-20">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[0.75fr_1fr]">
            <div>
              <p className="text-sm font-semibold text-primary">FAQ</p>
              <h2 className="mt-3 font-heading text-3xl font-semibold leading-tight text-foreground sm:text-4xl">
                Clear answers before you sign in.
              </h2>
              <p className="mt-4 text-base leading-7 text-muted">
                Short, product-matched answers without filler articles or inflated content.
              </p>
            </div>

            <div className="space-y-3">
              {faqItems.map((item, index) => {
                const isOpen = activeFaq === index;
                return (
                  <div key={item.question} className="rounded-lg border border-border bg-surface-1 shadow-sm">
                    <button
                      type="button"
                      onClick={() => setActiveFaq(isOpen ? null : index)}
                      className="focus-ring flex w-full items-center justify-between gap-4 rounded-lg px-5 py-4 text-left"
                    >
                      <span className="font-semibold text-foreground">{item.question}</span>
                      <ChevronDown className={`h-5 w-5 shrink-0 text-muted transition ${isOpen ? "rotate-180" : ""}`} />
                    </button>
                    <AnimatePresence initial={false}>
                      {isOpen ? (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.18 }}
                          className="overflow-hidden"
                        >
                          <p className="border-t border-border px-5 py-4 text-sm leading-7 text-muted">{item.answer}</p>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-primary py-14 text-white">
          <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-2xl">
              <h2 className="font-heading text-3xl font-semibold leading-tight">Ready to enter Meetzo?</h2>
              <p className="mt-3 text-sm leading-7 text-white/82">
                Create an account, choose a chat mode, and keep your safety controls within reach.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/account"
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-white px-5 py-3 text-sm font-semibold text-primary transition hover:bg-surface-2"
              >
                Create account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/safety"
                className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-white/28 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                Safety center
                <ShieldCheck className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
