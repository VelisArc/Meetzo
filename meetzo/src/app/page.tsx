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
  { value: "Sign in", label: "before chat" },
  { value: "Choose", label: "text or video" },
  { value: "Private", label: "verified lanes" },
  { value: "Text + video", label: "same account" },
] as const;

const sections = [
  {
    title: "Account first",
    description: "Chat opens after sign-in, so profile, reports, and access stay tied to one account.",
    icon: ShieldCheck,
  },
  {
    title: "Device friendly",
    description: "Start chatting fast on desktop or mobile, then open verification later from your account icon when needed.",
    icon: MessageSquare,
  },
  {
    title: "Clean matching",
    description: "Verified users stay with verified users. Pending users stay with pending users.",
    icon: LockKeyhole,
  },
] as const;

const steps = [
  "Create your account",
  "Choose text or video chat",
  "Open verification later from your account",
] as const;

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main className="pb-20 pt-24 sm:pt-28">
        <section className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="flex flex-col justify-center gap-6">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
              <ShieldCheck className="h-4 w-4" />
              Verified random chat
            </div>

            <div className="space-y-4">
              <h1 className="max-w-4xl font-heading text-4xl font-semibold leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                Clean random chat with real accounts.
              </h1>
              <p className="max-w-2xl text-base leading-7 text-slate-600 sm:text-lg">
                Meetzo keeps the first step simple: sign in, choose text or video, and keep verification inside your account instead of on the landing page.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/account"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Open account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/chat/text"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-50"
              >
                <MessageSquare className="h-4 w-4 text-[#d06242]" />
                Open text chat
              </Link>
            </div>
          </div>

          <div className="rounded-[2rem] border border-black/10 bg-white p-5 shadow-[0_32px_90px_rgba(15,23,42,0.07)] sm:p-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Chat access</p>
                <p className="mt-3 text-xl font-semibold text-slate-950">Sign in before text or video.</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  No anonymous entry. Every session stays connected to one account.
                </p>
              </div>
              <div className="rounded-[1.6rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">Account tools</p>
                <p className="mt-3 text-xl font-semibold text-slate-950">Verification stays inside account.</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  Open it later from the account icon when you want the verified lane.
                </p>
              </div>
            </div>

            <div className="mt-4 rounded-[1.6rem] border border-black/10 bg-slate-950 p-5 text-white">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/55">What stays simple</p>
              <div className="mt-4 space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">Verified and pending users stay in separate lanes.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">Profile photo locks after successful verification.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#f1c58e]" />
                  <p className="text-sm text-white/80">One account controls text chat, video chat, and membership.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 rounded-[2rem] border border-black/10 bg-white p-4 shadow-[0_18px_60px_rgba(15,23,42,0.05)] md:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-[1.4rem] border border-black/10 bg-[#fcfaf7] p-5">
                <p className="font-heading text-2xl font-semibold text-slate-950">{stat.value}</p>
                <p className="mt-2 text-sm text-slate-500">{stat.label}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            {sections.map((section) => (
              <div key={section.title} className="rounded-[1.8rem] border border-black/10 bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.05)]">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff4ed] text-[#d06242]">
                  <section.icon className="h-6 w-6" />
                </div>
                <h2 className="mt-5 font-heading text-2xl font-semibold text-slate-950">{section.title}</h2>
                <p className="mt-3 text-sm leading-7 text-slate-600">{section.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="modes" className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
            <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.05)] sm:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">How it works</p>
              <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950">
                Three steps. Less noise.
              </h2>
              <p className="mt-4 text-sm leading-7 text-slate-600">
                Verification is optional from the landing page view. You can jump into chat first and manage verification from account.
              </p>
            </div>

            <div className="grid gap-4">
              {steps.map((step, index) => (
                <div key={step} className="rounded-[1.7rem] border border-black/10 bg-white p-6 shadow-[0_18px_50px_rgba(15,23,42,0.04)]">
                  <div className="flex items-center gap-4">
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-950 font-heading text-base font-semibold text-white">
                      0{index + 1}
                    </div>
                    <p className="font-heading text-xl font-semibold text-slate-950">{step}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6">
          <div className="rounded-[2.2rem] border border-black/10 bg-white p-8 shadow-[0_28px_80px_rgba(15,23,42,0.06)] md:p-10">
            <div className="grid gap-5 lg:grid-cols-[1fr_auto] lg:items-center">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">Ready</p>
                <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.4rem]">
                  Open account when you want more control.
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-600">
                  {siteConfig.ageRequirement} only. Text and video access live behind the same account system.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <Link
                  href="/account"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Open account
                </Link>
                <Link
                  href="/chat/video"
                  className="inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-50"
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
