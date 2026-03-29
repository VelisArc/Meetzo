import {
  ArrowRight,
  BadgeCheck,
  Camera,
  CheckCircle2,
  LockKeyhole,
  MessageSquare,
  ScanFace,
  ShieldCheck,
  Sparkles,
  UserRound,
  Video,
} from "lucide-react";
import Link from "next/link";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";

const premiumStats = [
  { value: "Verified", label: "identity-first access layer" },
  { value: "3-step", label: "photo, live clip, gender setup" },
  { value: "2 modes", label: "text and video with one profile" },
  { value: "Locked", label: "profile photo after verification" },
] as const;

const featureCards = [
  {
    title: "Firebase account system",
    description:
      "Meetzo now starts with a real account layer so profile, filters, reports, and verification all stay attached to one controlled identity.",
    icon: UserRound,
  },
  {
    title: "Identity-locked profile photo",
    description:
      "Your profile photo is set through verification and cannot be swapped casually later. Any change requires the verification flow again.",
    icon: LockKeyhole,
  },
  {
    title: "Identity-aware lanes",
    description:
      "Both text and video chat now use account lanes so verified users stay with verified users, while pending users stay with other pending users.",
    icon: BadgeCheck,
  },
  {
    title: "Self-selected girls or boys filter",
    description:
      "Choose who you want to match with using the profile filter controls. Meetzo stores declared gender without trying to infer it from your face.",
    icon: ShieldCheck,
  },
] as const;

const verificationSteps = [
  {
    title: "Create your Firebase account",
    description: "Sign up once with email and password, then manage your profile from a dedicated account space.",
  },
  {
    title: "Upload one photo",
    description: "Choose one clear front-facing image. That verified image becomes the photo tied to your profile.",
  },
  {
    title: "Record a live camera clip",
    description: "Use your live webcam or phone camera to record a short clip so the backend verification service can compare it against your uploaded photo.",
  },
] as const;

const faqs = [
  {
    question: "Does Meetzo use AI to determine a person's gender?",
    answer:
      "No. Gender is self-selected in the profile. Meetzo does not use facial analysis to infer or validate gender identity from photos or video.",
  },
  {
    question: "What actually gets checked during identity verification?",
    answer:
      "Meetzo sends the uploaded photo and live clip to a private verification session on the backend, compares them there, stores only the locked profile photo result, and removes temporary verification files after review.",
  },
  {
    question: "Can someone change their profile photo after verification?",
    answer:
      "Not directly. Replacing the profile photo requires running the verification flow again with a new photo and a new live camera clip.",
  },
  {
    question: "Do the girls or boys filters work in both chat modes?",
    answer:
      "Yes. Filter preferences are stored in the account profile and applied to both text and video queue requests.",
  },
] as const;

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main className="pb-20 pt-24 sm:pt-28">
        <section className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[1.02fr_0.98fr]">
          <div className="flex flex-col justify-center gap-6">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">
              <Sparkles className="h-4 w-4" />
              Premium identity-aware random chat
            </div>

            <div className="space-y-5">
              <h1 className="max-w-4xl font-heading text-4xl font-semibold leading-[1.02] tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                White-space clean,
                <span className="block text-[#ab5a3c]">identity-first random chat for text and video.</span>
              </h1>
              <p className="max-w-2xl text-base leading-8 text-slate-600 sm:text-lg">
                Meetzo now combines Firebase login, premium light design, identity verification, locked profile photos,
                and girls or boys filter controls so chat feels more trustworthy before the first hello.
              </p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/account"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Create verified account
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

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-[1.5rem] border border-black/10 bg-white p-4 shadow-[0_16px_50px_rgba(15,23,42,0.04)]">
                <p className="text-sm font-semibold text-slate-950">Premium light UI</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">White background, darker copy, calmer spacing, and cleaner surfaces across the site.</p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-white p-4 shadow-[0_16px_50px_rgba(15,23,42,0.04)]">
                <p className="text-sm font-semibold text-slate-950">Verified identity path</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Photo plus live video verification runs through a private backend session with temporary file cleanup.</p>
              </div>
              <div className="rounded-[1.5rem] border border-black/10 bg-white p-4 shadow-[0_16px_50px_rgba(15,23,42,0.04)]">
                <p className="text-sm font-semibold text-slate-950">Filter-aware matching</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">Girls or boys preferences are carried into the live text and video queue logic.</p>
              </div>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -right-6 top-8 h-32 w-32 rounded-full bg-[#f7d8ca] blur-3xl" />
            <div className="absolute -left-6 bottom-8 h-36 w-36 rounded-full bg-[#f1ddc0] blur-3xl" />

            <div className="relative overflow-hidden rounded-[2rem] border border-black/10 bg-white p-5 shadow-[0_40px_110px_rgba(15,23,42,0.08)]">
              <div className="flex items-center justify-between border-b border-black/10 pb-4">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-[#efb8a3]" />
                  <div className="h-3 w-3 rounded-full bg-[#f2d6af]" />
                  <div className="h-3 w-3 rounded-full bg-[#b9d6c0]" />
                </div>
                <div className="rounded-full border border-[#edd7cb] bg-[#fff4ed] px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#ab5a3c]">
                  Verified identity required
                </div>
              </div>

              <div className="mt-5 grid gap-4 md:grid-cols-[1.12fr_0.88fr]">
                <div className="space-y-4 rounded-[1.75rem] border border-black/10 bg-[#faf8f5] p-5">
                  <div className="rounded-[1.35rem] border border-black/10 bg-white p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 text-white">
                        <UserRound className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-950">Firebase sign-in</p>
                        <p className="text-xs text-slate-500">Persistent account identity</p>
                      </div>
                    </div>
                  </div>
                  <div className="rounded-[1.35rem] border border-[#ecd4ca] bg-[#fff6f1] p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#d06242] text-white">
                        <ScanFace className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-950">Local face match</p>
                        <p className="text-xs text-slate-500">Photo compared with live clip</p>
                      </div>
                    </div>
                  </div>
                  <div className="rounded-[1.35rem] border border-black/10 bg-white p-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-950 text-white">
                        <LockKeyhole className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-950">Photo locked</p>
                        <p className="text-xs text-slate-500">Re-verification required for updates</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-[1.75rem] border border-black/10 bg-slate-950 p-5 text-white">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/50">Queue setup</p>
                    <div className="mt-4 space-y-3">
                      <div className="flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3 text-sm">
                        <span>Match mode</span>
                        <span className="font-semibold">Text or video</span>
                      </div>
                      <div className="flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3 text-sm">
                        <span>Filter</span>
                        <span className="font-semibold">Girls / boys / everyone</span>
                      </div>
                      <div className="flex items-center justify-between rounded-2xl bg-white/10 px-4 py-3 text-sm">
                        <span>Entry rule</span>
                        <span className="font-semibold">Verified or pending lane</span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-[1.75rem] border border-black/10 bg-white p-5">
                    <p className="text-sm font-semibold text-slate-950">What changed</p>
                    <div className="mt-4 space-y-3">
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#d06242]" />
                        <p className="text-sm leading-6 text-slate-600">Login system moved into Firebase-backed accounts.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#d06242]" />
                        <p className="text-sm leading-6 text-slate-600">Identity verification now controls the profile photo source.</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 text-[#d06242]" />
                        <p className="text-sm leading-6 text-slate-600">Queue matching now understands gender preferences.</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto mt-12 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 rounded-[2rem] border border-black/10 bg-white p-4 shadow-[0_20px_70px_rgba(15,23,42,0.05)] md:grid-cols-4">
            {premiumStats.map((stat) => (
              <div key={stat.label} className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                <p className="font-heading text-3xl font-semibold text-slate-950">{stat.value}</p>
                <p className="mt-2 text-sm text-slate-500">{stat.label}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="features" className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">Features</p>
            <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.5rem]">
              Premium trust signals, not just a prettier landing page.
            </h2>
            <p className="mt-4 text-base leading-8 text-slate-600">
              The upgrade is not only visual. It changes how accounts, profile media, verification, and queue matching
              work underneath the UI.
            </p>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {featureCards.map((card) => (
              <div key={card.title} className="rounded-[1.75rem] border border-black/10 bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.05)]">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#fff4ed] text-[#d06242]">
                  <card.icon className="h-6 w-6" />
                </div>
                <h3 className="mt-5 font-heading text-xl font-semibold text-slate-950">{card.title}</h3>
                <p className="mt-3 text-sm leading-7 text-slate-600">{card.description}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="verification" className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
            <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.05)] md:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">Verification</p>
              <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.5rem]">
                One account, one photo, one live clip.
              </h2>
              <p className="mt-4 text-base leading-8 text-slate-600">
                Meetzo uses a private backend verification session to compare your uploaded photo and live camera clip
                before approving your verified profile state.
              </p>
              <div className="mt-6 rounded-[1.5rem] border border-[#ecd4ca] bg-[#fff6f1] p-5 text-sm leading-7 text-[#7b4a38]">
                Important: gender is self-selected and stored for profile/filter use. It is not inferred from facial
                analysis, and the AI check is limited to face match between your photo and your live video.
              </div>
            </div>

            <div className="grid gap-4">
              {verificationSteps.map((step, index) => (
                <div key={step.title} className="rounded-[1.75rem] border border-black/10 bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-950 font-heading text-lg font-semibold text-white">
                      0{index + 1}
                    </div>
                    <div>
                      <h3 className="font-heading text-xl font-semibold text-slate-950">{step.title}</h3>
                      <p className="mt-2 text-sm leading-7 text-slate-600">{step.description}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="filters" className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
          <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.05)] md:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">Filters</p>
              <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.5rem]">
                Girls or boys filters now feed the live matcher.
              </h2>
              <p className="mt-4 text-base leading-8 text-slate-600">
                Your account stores a declared gender and a match preference. When you join text or video chat, the
                queue now checks that both sides fit each other&apos;s selected preference before creating a room.
              </p>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                  <MessageSquare className="h-5 w-5 text-[#d06242]" />
                  <p className="mt-4 text-sm font-semibold text-slate-950">Text chat filters</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Update the preference and the next verified search uses it immediately.</p>
                </div>
                <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-5">
                  <Video className="h-5 w-5 text-[#d06242]" />
                  <p className="mt-4 text-sm font-semibold text-slate-950">Video chat filters</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">Same filter logic carries through to live video matchmaking and requeueing.</p>
                </div>
              </div>
            </div>

            <div className="rounded-[2rem] border border-black/10 bg-slate-950 p-6 text-white shadow-[0_30px_90px_rgba(15,23,42,0.12)] md:p-8">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-white/55">What users get</p>
              <div className="mt-6 space-y-5">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#f1c58e]" />
                  <p className="text-sm leading-7 text-white/75">Cleaner login flow with a dedicated account dashboard and verification studio.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#f1c58e]" />
                  <p className="text-sm leading-7 text-white/75">Profile photo protection so wrong or swapped images cannot be dropped in casually later.</p>
                </div>
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-[#f1c58e]" />
                  <p className="text-sm leading-7 text-white/75">Stronger trust cues before matching, without using AI to guess sensitive identity traits.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="faq" className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-[#ab5a3c]">FAQ</p>
            <h2 className="mt-3 font-heading text-[2rem] font-semibold tracking-tight text-slate-950 sm:text-[2.5rem]">
              Straight answers before you create your account.
            </h2>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-2">
            {faqs.map((item) => (
              <div key={item.question} className="rounded-[1.75rem] border border-black/10 bg-white p-6 shadow-[0_20px_60px_rgba(15,23,42,0.04)]">
                <h3 className="font-heading text-xl font-semibold text-slate-950">{item.question}</h3>
                <p className="mt-3 text-sm leading-7 text-slate-600">{item.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mx-auto mt-20 max-w-7xl px-4 sm:px-6">
          <div className="rounded-[2.25rem] border border-black/10 bg-white p-8 text-center shadow-[0_28px_90px_rgba(15,23,42,0.06)] md:p-12">
            <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-400">Ready when you are</p>
            <h2 className="mt-4 font-heading text-[2.1rem] font-semibold tracking-tight text-slate-950 sm:text-[2.7rem]">
              Build your account, verify once, then chat with stronger trust signals.
            </h2>
            <p className="mx-auto mt-4 max-w-3xl text-base leading-8 text-slate-600">
              {siteConfig.ageRequirement} only. Text and video access now sit behind the same verified identity system,
              with a lighter design language across the whole experience.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/account"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-6 py-3.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                <Camera className="h-4 w-4" />
                Open account setup
              </Link>
              <Link
                href="/trust-center"
                className="inline-flex items-center justify-center rounded-full border border-black/10 bg-white px-6 py-3.5 text-sm font-semibold text-slate-950 transition hover:bg-slate-50"
              >
                Review trust center
              </Link>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
