"use client";

import {
  ArrowRight,
  CheckCircle2,
  LockKeyhole,
  MessageSquare,
  ShieldCheck,
  Video,
  Sparkles,
  Zap,
  Globe,
  Users
} from "lucide-react";
import Link from "next/link";
import { motion, useScroll, useTransform } from "framer-motion";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";
import { useState, useRef } from "react";

const stats = [
  { value: "Account", label: "required before chat" },
  { value: "Two modes", label: "text and video" },
  { value: "Separate lanes", label: "verified and pending" },
  { value: "Step-based", label: "identity workflow" },
] as const;

const sections = [
  {
    title: "Account-backed Access",
    description: "Text chat, video chat, moderation, and identity tools stay flawlessly connected to one account from the first session.",
    icon: ShieldCheck,
    color: "text-brand-pink",
    bg: "bg-brand-pink/10",
  },
  {
    title: "Separate Workflows",
    description: "Verification doesn't crowd the landing page. Start chat first, then open identity tools seamlessly from your workspace.",
    icon: Zap,
    color: "text-brand-violet",
    bg: "bg-brand-violet/10",
  },
  {
    title: "Cleaner Matching",
    description: "Verified users stay with verified users. Pending users remain in separate text and video lanes for a precise experience.",
    icon: Users,
    color: "text-brand-cyan",
    bg: "bg-brand-cyan/10",
  },
] as const;

const steps = [
  "Create your account with zero hassle",
  "Choose your preferred mode: text or video",
  "Unlock verified lanes only when you need them",
] as const;

const faqItems = [
  {
    question: "Do I need an account before I can chat?",
    answer: "Yes. Meetzo now requires an account before entering text chat or video chat so reports, moderation, and access rules stay securely connected to one profile.",
  },
  {
    question: "Can I chat without completing identity verification?",
    answer: "Absolutely. Signed-in users can use the pending text and video lanes. Verification is purely optional unless you specifically want the verified lane.",
  },
  {
    question: "What happens after identity verification succeeds?",
    answer: "Your account is immediately upgraded to enter verified matching lanes, and your profile photo is locked to the verified result ensuring trust.",
  },
  {
    question: "Does Meetzo infer gender from face analysis?",
    answer: "No. Match filters completely rely on self-selected profile information. Meetzo never uses face analysis to infer or validate gender identity.",
  },
] as const;

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.15,
      delayChildren: 0.1,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6 } },
};

export default function Home() {
  const targetRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ["start end", "end start"],
  });

  const opacity = useTransform(scrollYProgress, [0, 0.2, 0.8, 1], [0, 1, 1, 0]);
  const y = useTransform(scrollYProgress, [0, 1], [100, -100]);

  const [activeFaq, setActiveFaq] = useState<number | null>(null);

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
    <div className="min-h-screen bg-background text-foreground" suppressHydrationWarning>
      <SiteHeader />

      <main className="pb-24 pt-28 sm:pt-36 overflow-hidden">
        {structuredData.map((item, index) => (
          <script
            key={index}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
          />
        ))}

        {/* HERO SECTION */}
        <section className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Abstract Glow Elements */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full max-w-3xl h-[400px] bg-brand-pink/20 blur-[120px] rounded-full pointer-events-none -z-10" />
          
          <motion.div 
            variants={containerVariants}
            initial="hidden"
            animate="visible"
            className="flex flex-col items-center text-center gap-8"
          >
            <motion.div variants={itemVariants} className="inline-flex items-center gap-2 rounded-full border border-glass-border bg-glass px-4 py-1.5 text-xs font-semibold tracking-wide text-brand-pink backdrop-blur-md">
              <Sparkles className="h-4 w-4" />
              <span>THE NEXT EVOLUTION OF RANDOM CHAT</span>
            </motion.div>

            <motion.div variants={itemVariants} className="max-w-4xl space-y-6">
              <h1 className="font-heading text-5xl font-bold tracking-tight text-white sm:text-6xl lg:text-7xl">
                Cleaner Connections.<br className="hidden sm:block" />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-pink via-brand-violet to-brand-cyan">
                  Smarter Verification.
                </span>
              </h1>
              <p className="mx-auto max-w-2xl text-lg text-muted sm:text-xl">
                Experience a simplified, secure chat flow. Sign in once, jump into text or video, and verify your identity effortlessly only when you are ready.
              </p>
            </motion.div>

            <motion.div variants={itemVariants} className="flex flex-col gap-4 sm:flex-row sm:items-center mt-4">
              <Link
                href="/account"
                className="group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full bg-white px-8 py-4 text-sm font-bold text-black transition-transform hover:scale-105 active:scale-95"
              >
                <span>Open Workspace</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                <div className="absolute inset-0 z-[-1] bg-gradient-to-r from-brand-pink/20 to-brand-violet/20 opacity-0 transition-opacity group-hover:opacity-100" />
              </Link>
              <Link
                href="/chat/text"
                className="group inline-flex items-center justify-center gap-2 rounded-full border border-glass-border bg-glass px-8 py-4 text-sm font-semibold text-white backdrop-blur-md transition-all hover:bg-glass-strong hover:border-white/20"
              >
                <MessageSquare className="h-4 w-4 text-brand-pink group-hover:text-white transition-colors" />
                <span>Start Texting</span>
              </Link>
            </motion.div>
          </motion.div>
        </section>

        {/* STATS STRIP SECTION */}
        <section className="mx-auto mt-24 max-w-7xl px-4 sm:px-6 relative z-10">
          <motion.div 
            initial={{ opacity: 0, y: 30 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-100px" }}
            transition={{ duration: 0.7 }}
            className="grid gap-px overflow-hidden rounded-3xl border border-glass-border bg-glass-border md:grid-cols-4 shadow-2xl backdrop-blur-lg"
          >
            {stats.map((stat, i) => (
              <div key={stat.label} className="bg-background/80 p-8 hover:bg-glass-strong transition-colors duration-500 backdrop-blur-sm">
                <p className="font-heading text-3xl font-bold text-white">{stat.value}</p>
                <p className="mt-2 text-sm font-medium uppercase tracking-wider text-muted">{stat.label}</p>
              </div>
            ))}
          </motion.div>
        </section>

        {/* FEATURES GRID */}
        <section id="features" className="mx-auto mt-32 max-w-7xl px-4 sm:px-6 relative">
          <div className="mb-16 text-center">
            <motion.p 
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              className="text-sm font-bold uppercase tracking-[0.2em] text-brand-violet"
            >
              Enterprise-Grade Capabilities
            </motion.p>
            <motion.h2 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mt-4 font-heading text-4xl font-bold tracking-tight text-white"
            >
              Built for <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-violet to-brand-cyan">Frictionless Interaction</span>
            </motion.h2>
          </div>

          <div className="grid gap-6 md:grid-cols-3">
            {sections.map((section, idx) => (
              <motion.div 
                key={section.title}
                initial={{ opacity: 0, y: 30 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.5, delay: idx * 0.15 }}
                className="group relative overflow-hidden rounded-3xl border border-glass-border bg-glass p-8 backdrop-blur-md transition-all hover:-translate-y-2 hover:border-white/20 hover:shadow-[0_20px_40px_-20px_rgba(139,92,246,0.3)]"
              >
                <div className="absolute inset-0 bg-gradient-to-br from-white/[0.02] to-transparent opacity-0 transition-opacity group-hover:opacity-100" />
                <div className={`flex h-14 w-14 items-center justify-center rounded-2xl ${section.bg} ${section.color} border border-current shadow-inner shadow-current`}>
                  <section.icon className="h-7 w-7" />
                </div>
                <h3 className="mt-6 font-heading text-xl font-bold text-white">{section.title}</h3>
                <p className="mt-4 leading-relaxed text-muted group-hover:text-white/80 transition-colors">
                  {section.description}
                </p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* PARALLAX WORKFLOW SECTION */}
        <section id="flow" className="mx-auto mt-32 max-w-7xl px-4 sm:px-6">
          <div ref={targetRef} className="grid items-center gap-12 lg:grid-cols-2">
            <motion.div style={{ opacity }} className="relative">
              <div className="absolute -inset-4 bg-gradient-to-r from-brand-pink/20 to-brand-cyan/20 blur-2xl opacity-50 rounded-full" />
              <div className="relative z-10 rounded-3xl border border-glass-border bg-glass p-8 sm:p-12 backdrop-blur-xl shadow-2xl">
                <Globe className="h-10 w-10 text-brand-pink mb-6" />
                <h2 className="font-heading text-4xl font-bold tracking-tight text-white mb-6">
                  Streamlined inside out.
                </h2>
                <p className="text-lg leading-8 text-muted">
                  We stripped away the clutter. The public entry point strictly focuses on instant access and mode selection. 
                  Your identity verification tools dynamically activate from your secure account portal—only when absolutely necessary.
                </p>
              </div>
            </motion.div>

            <div className="space-y-6">
              {steps.map((step, index) => (
                <motion.div 
                  key={step} 
                  initial={{ opacity: 0, x: 50 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, margin: "-50px" }}
                  transition={{ duration: 0.6, delay: index * 0.2 }}
                  className="group flex items-center gap-6 rounded-2xl border border-glass-border bg-glass p-6 backdrop-blur-md hover:bg-glass-strong transition-colors"
                >
                  <div className="flex shrink-0 h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-brand-pink to-brand-violet shadow-[0_0_20px_rgba(244,63,94,0.3)]">
                    <span className="font-heading text-lg font-bold text-white">0{index + 1}</span>
                  </div>
                  <p className="font-heading text-xl font-medium text-white/90 group-hover:text-white transition-colors">{step}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ ACCORDION SECTION */}
        <section id="faq" className="mx-auto mt-32 max-w-3xl px-4 sm:px-6">
          <div className="text-center mb-16">
            <h2 className="font-heading text-3xl font-bold text-white">Frequently Asked Questions</h2>
            <p className="mt-4 text-muted">Everything you need to know about the upgraded Meetzo architecture.</p>
          </div>

          <div className="space-y-4">
            {faqItems.map((item, index) => {
              const isOpen = activeFaq === index;
              return (
                <motion.div 
                  key={item.question}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: index * 0.1 }}
                  className="rounded-2xl border border-glass-border bg-glass overflow-hidden backdrop-blur-md"
                >
                  <button 
                    onClick={() => setActiveFaq(isOpen ? null : index)}
                    className="flex w-full items-center justify-between p-6 text-left focus:outline-none"
                  >
                    <span className="font-semibold text-white text-lg">{item.question}</span>
                    <div className={`shrink-0 ml-4 h-8 w-8 rounded-full flex items-center justify-center bg-white/5 border border-white/10 transition-transform duration-300 ${isOpen ? 'rotate-180 bg-brand-pink text-white' : 'text-muted'}`}>
                      <Zap className="h-4 w-4" />
                    </div>
                  </button>
                  <motion.div 
                    initial={false}
                    animate={{ height: isOpen ? 'auto' : 0, opacity: isOpen ? 1 : 0 }}
                    transition={{ duration: 0.3 }}
                    className="overflow-hidden px-6"
                  >
                    <p className="pb-6 text-muted leading-relaxed">{item.answer}</p>
                  </motion.div>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* CTA FINAL SECTION */}
        <section className="mx-auto mt-32 max-w-5xl px-4 sm:px-6 relative z-10">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
            className="relative overflow-hidden rounded-3xl border border-glass-border bg-glass p-10 sm:p-16 text-center backdrop-blur-2xl shadow-2xl"
          >
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] bg-brand-cyan/20 blur-[100px] rounded-full pointer-events-none -z-10" />
            
            <p className="inline-block rounded-full bg-white/10 px-4 py-1.5 text-sm font-semibold tracking-wider text-white mb-6 uppercase">
              Ready to Upgrade?
            </p>
            <h2 className="font-heading text-4xl sm:text-5xl font-bold tracking-tight text-white mb-6">
              Experience the Full Ecosystem.
            </h2>
            <p className="mx-auto max-w-2xl text-lg text-muted mb-10">
              {siteConfig.ageRequirement} only. Enjoy instant text chat, fluid video calls, highly-secure verification, and transparent controls behind one unified platform.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
              <Link
                href="/account"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-white px-8 py-4 text-sm font-bold text-black transition-all hover:scale-105 hover:shadow-[0_0_30px_rgba(255,255,255,0.3)] hover:bg-slate-100"
              >
                Create Account Free
              </Link>
              <Link
                href="/chat/video"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-glass-border bg-white/5 px-8 py-4 text-sm font-semibold text-white backdrop-blur-md transition-all hover:bg-white/10"
              >
                <Video className="h-4 w-4 text-brand-cyan" />
                Launch Video Chat
              </Link>
            </div>
          </motion.div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
