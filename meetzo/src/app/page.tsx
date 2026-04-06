"use client";

import {
  ArrowRight,
  MessageSquare,
  ShieldCheck,
  Video,
  Sparkles,
  Zap,
  Globe,
  Users
} from "lucide-react";
import Link from "next/link";
import { motion, useScroll, useTransform, AnimatePresence } from "framer-motion";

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
    glow: "group-hover:shadow-[0_0_40px_rgba(247,37,133,0.15)]",
    border: "group-hover:border-brand-pink/40",
  },
  {
    title: "Separate Workflows",
    description: "Verification doesn't crowd the landing page. Start chat first, then open identity tools seamlessly from your workspace.",
    icon: Zap,
    color: "text-brand-violet",
    bg: "bg-brand-violet/10",
    glow: "group-hover:shadow-[0_0_40px_rgba(124,58,237,0.15)]",
    border: "group-hover:border-brand-violet/40",
  },
  {
    title: "Cleaner Matching",
    description: "Verified users stay with verified users. Pending users remain in separate text and video lanes for a precise experience.",
    icon: Users,
    color: "text-brand-cyan",
    bg: "bg-brand-cyan/10",
    glow: "group-hover:shadow-[0_0_40px_rgba(6,214,160,0.15)]",
    border: "group-hover:border-brand-cyan/40",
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
  hidden: { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.8, ease: [0.16, 1, 0.3, 1] as const } },
};

export default function Home() {
  const targetRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ["start end", "end start"],
  });

  const opacity = useTransform(scrollYProgress, [0, 0.2, 0.8, 1], [0, 1, 1, 0]);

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
    <div className="min-h-screen bg-transparent text-foreground" suppressHydrationWarning>
      <SiteHeader />

      <main className="pb-24 pt-32 sm:pt-40 overflow-hidden">
        {structuredData.map((item, index) => (
          <script
            key={index}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
          />
        ))}

        {/* HERO SECTION */}
        <section className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8">
          {/* Abstract Glow Elements */}
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-full max-w-4xl h-[500px] bg-brand-violet/20 blur-[150px] rounded-full pointer-events-none -z-10 mix-blend-screen" />
          <div className="absolute -top-10 left-1/4 w-[300px] h-[300px] bg-brand-pink/20 blur-[100px] rounded-full pointer-events-none -z-10 animate-float-slow" />
          <div className="absolute top-20 right-1/4 w-[300px] h-[300px] bg-brand-cyan/10 blur-[100px] rounded-full pointer-events-none -z-10 animate-float-slow" style={{ animationDelay: "2s" }} />
          
          <motion.div 
            variants={containerVariants}
            initial="hidden"
            animate="visible"
            className="flex flex-col items-center text-center gap-8 relative z-10"
          >
            <motion.div variants={itemVariants} className="inline-flex items-center gap-2 rounded-full border border-brand-violet/30 bg-brand-violet/10 px-5 py-2 text-xs font-bold tracking-[0.1em] uppercase text-white shadow-[0_0_20px_rgba(124,58,237,0.2)] backdrop-blur-md">
              <Sparkles className="h-4 w-4 text-brand-pink" />
              <span>THE NEXT EVOLUTION OF RANDOM CHAT</span>
            </motion.div>

            <motion.div variants={itemVariants} className="max-w-5xl space-y-8">
              <h1 className="font-heading text-6xl font-extrabold tracking-tight text-white sm:text-7xl lg:text-8xl drop-shadow-2xl">
                Cleaner Connections.<br className="hidden sm:block" />
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-pink via-brand-violet to-brand-cyan">
                  Smarter Verification.
                </span>
              </h1>
              <p className="mx-auto max-w-2xl text-lg text-muted sm:text-xl font-medium leading-relaxed">
                Experience a simplified, secure chat flow. Sign in once, jump into text or video, and verify your identity effortlessly only when you are ready.
              </p>
            </motion.div>

            <motion.div variants={itemVariants} className="flex flex-col gap-4 sm:flex-row sm:items-center mt-6">
              <Link
                href="/account"
                className="group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-full bg-white px-10 py-5 text-base font-bold text-black transition-all hover:scale-105 active:scale-95 shadow-[0_0_30px_rgba(255,255,255,0.2)]"
              >
                <span>Open Workspace</span>
                <ArrowRight className="h-5 w-5 transition-transform duration-300 group-hover:translate-x-1" />
                <div className="absolute inset-0 z-[-1] bg-gradient-to-r from-brand-pink/20 to-brand-violet/20 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
              </Link>
              <Link
                href="/chat/text"
                className="group inline-flex items-center justify-center gap-3 rounded-full border border-glass-border bg-glass px-10 py-5 text-base font-bold text-white backdrop-blur-md transition-all hover:bg-glass-strong hover:border-brand-violet/40 hover:shadow-[0_0_20px_rgba(124,58,237,0.2)]"
              >
                <MessageSquare className="h-5 w-5 text-brand-pink group-hover:text-white transition-colors" />
                <span>Start Texting</span>
              </Link>
            </motion.div>
          </motion.div>
        </section>

        {/* STATS STRIP SECTION */}
        <section className="mx-auto mt-32 max-w-7xl px-4 sm:px-6 relative z-10 block">
          <motion.div 
            initial={{ opacity: 0, y: 40 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-100px" }}
            transition={{ duration: 0.8, ease: "easeOut" }}
            className="grid gap-[1px] overflow-hidden rounded-[2rem] border border-glass-border bg-glass-border md:grid-cols-4 shadow-2xl backdrop-blur-xl relative"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-brand-violet/10 via-brand-pink/10 to-brand-cyan/10 opacity-30 mix-blend-overlay pointer-events-none" />
            
            {stats.map((stat) => (
              <div key={stat.label} className="bg-surface-1/90 p-10 hover:bg-surface-2 transition-colors duration-500 backdrop-blur-md relative group">
                <div className="absolute inset-0 bg-gradient-to-br from-white/[0.03] to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100 pointer-events-none" />
                <p className="font-heading text-4xl sm:text-5xl font-extrabold text-white tracking-tight">{stat.value}</p>
                <p className="mt-3 text-xs sm:text-sm font-bold uppercase tracking-[0.15em] text-muted group-hover:text-white transition-colors">{stat.label}</p>
              </div>
            ))}
          </motion.div>
        </section>

        {/* FEATURES GRID */}
        <section id="features" className="mx-auto mt-40 max-w-7xl px-4 sm:px-6 relative">
          <div className="mb-20 text-center">
            <motion.p 
              initial={{ opacity: 0 }}
              whileInView={{ opacity: 1 }}
              viewport={{ once: true }}
              className="text-sm font-bold uppercase tracking-[0.25em] text-brand-cyan"
            >
              Enterprise-Grade Capabilities
            </motion.p>
            <motion.h2 
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              className="mt-6 font-heading text-5xl font-extrabold tracking-tight text-white drop-shadow-md"
            >
              Built for <span className="text-transparent bg-clip-text bg-gradient-to-r from-brand-violet to-brand-cyan">Frictionless Interaction</span>
            </motion.h2>
          </div>

          <div className="grid gap-8 md:grid-cols-3">
            {sections.map((section, idx) => (
              <motion.div 
                key={section.title}
                initial={{ opacity: 0, y: 40 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6, delay: idx * 0.15, ease: "easeOut" }}
                className={`group relative overflow-hidden rounded-[2rem] border border-glass-border bg-glass p-10 backdrop-blur-xl transition-all duration-500 hover:-translate-y-3 z-10 ${section.glow} ${section.border}`}
                style={{ perspective: "1000px" }}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-white/[0.04] to-transparent opacity-0 transition-opacity duration-500 group-hover:opacity-100 pointer-events-none" />
                
                <div className={`flex h-16 w-16 items-center justify-center rounded-2xl ${section.bg} ${section.color} border border-current shadow-inner shadow-current transition-transform duration-500 group-hover:scale-110 group-hover:rotate-3`}>
                  <section.icon className="h-8 w-8" />
                </div>
                
                <h3 className="mt-8 font-heading text-2xl font-bold text-white drop-shadow-sm">{section.title}</h3>
                <p className="mt-5 text-base leading-relaxed text-muted group-hover:text-white/90 transition-colors duration-300 font-medium">
                  {section.description}
                </p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* PARALLAX WORKFLOW SECTION */}
        <section id="flow" className="mx-auto mt-40 max-w-7xl px-4 sm:px-6 relative">
          <div ref={targetRef} className="grid items-center gap-16 lg:grid-cols-2">
            <motion.div style={{ opacity }} className="relative">
              <div className="absolute -inset-8 bg-gradient-to-r from-brand-pink/20 via-brand-violet/20 to-brand-cyan/20 blur-[80px] opacity-60 rounded-full animate-float-slow -z-10" />
              <div className="relative z-10 rounded-[2.5rem] border border-glass-border bg-glass p-10 sm:p-14 backdrop-blur-2xl shadow-[0_20px_60px_rgba(0,0,0,0.5)] overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-brand-violet/10 rounded-full blur-[60px] pointer-events-none" />
                
                <Globe className="h-12 w-12 text-brand-pink mb-8 drop-shadow-[0_0_15px_rgba(247,37,133,0.5)]" />
                <h2 className="font-heading text-5xl font-extrabold tracking-tight text-white mb-8 leading-tight">
                  Streamlined inside <span className="text-brand-cyan">out.</span>
                </h2>
                <p className="text-lg leading-relaxed text-muted font-medium">
                  We stripped away the clutter. The public entry point strictly focuses on instant access and mode selection. 
                  Your identity verification tools dynamically activate from your secure account portal—only when absolutely necessary.
                </p>
              </div>
            </motion.div>

            <div className="space-y-6 relative">
               {/* Connecting vertical line */}
               <div className="absolute left-[35px] top-10 bottom-10 w-0.5 bg-gradient-to-b from-brand-pink via-brand-violet to-brand-cyan opacity-30 hidden sm:block" />

              {steps.map((step, index) => (
                <motion.div 
                  key={step} 
                  initial={{ opacity: 0, x: 50 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, margin: "-50px" }}
                  transition={{ duration: 0.6, delay: index * 0.2, ease: "easeOut" }}
                  className="group relative flex items-center gap-6 rounded-3xl border border-glass-border bg-glass p-6 sm:p-8 backdrop-blur-xl hover:bg-glass-strong hover:border-brand-violet/30 transition-all duration-300 z-10 hover:shadow-[0_10px_30px_rgba(0,0,0,0.3)] hover:-translate-x-2"
                >
                  <div className="flex shrink-0 h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-pink to-brand-violet shadow-[0_0_20px_rgba(247,37,133,0.3)] text-white group-hover:scale-110 group-hover:shadow-[0_0_30px_rgba(124,58,237,0.5)] transition-all duration-300 relative z-10">
                    <span className="font-heading text-xl font-bold">0{index + 1}</span>
                  </div>
                  <p className="font-heading text-xl sm:text-2xl font-bold text-white/80 group-hover:text-white transition-colors">{step}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ ACCORDION SECTION */}
        <section id="faq" className="mx-auto mt-40 max-w-4xl px-4 sm:px-6">
          <div className="text-center mb-20">
            <h2 className="font-heading text-4xl sm:text-5xl font-extrabold text-white drop-shadow-md">Frequently Asked Questions</h2>
            <p className="mt-6 text-lg text-muted font-medium">Everything you need to know about the upgraded Meetzo architecture.</p>
          </div>

          <div className="space-y-6">
            {faqItems.map((item, index) => {
              const isOpen = activeFaq === index;
              return (
                <motion.div 
                  key={item.question}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: index * 0.1 }}
                  className={`rounded-3xl border transition-all duration-300 bg-glass overflow-hidden backdrop-blur-xl ${isOpen ? 'border-brand-violet/50 shadow-[0_10px_30px_rgba(124,58,237,0.1)]' : 'border-glass-border'}`}
                >
                  <button 
                    onClick={() => setActiveFaq(isOpen ? null : index)}
                    className="flex w-full items-center justify-between p-6 sm:p-8 text-left focus:outline-none"
                  >
                    <span className={`font-bold text-lg sm:text-xl transition-colors ${isOpen ? 'text-white' : 'text-white/90'}`}>{item.question}</span>
                    <div className={`shrink-0 ml-6 h-10 w-10 rounded-2xl flex items-center justify-center border transition-all duration-300 ${isOpen ? 'rotate-180 bg-brand-pink text-white border-brand-pink shadow-[0_0_15px_rgba(247,37,133,0.4)]' : 'bg-white/5 border-white/10 text-muted hover:bg-white/10'}`}>
                      <Zap className="h-5 w-5" />
                    </div>
                  </button>
                  <AnimatePresence>
                    {isOpen && (
                      <motion.div 
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.3 }}
                        className="overflow-hidden"
                      >
                        <div className="px-6 pb-8 sm:px-8 pt-2">
                          <div className="w-full h-px bg-gradient-to-r from-brand-violet/0 via-brand-violet/30 to-brand-violet/0 mb-6" />
                          <p className="text-muted leading-relaxed font-medium text-base sm:text-lg">{item.answer}</p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* CTA FINAL SECTION */}
        <section className="mx-auto mt-40 max-w-5xl px-4 sm:px-6 relative z-10 mb-20">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8 }}
            className="relative overflow-hidden rounded-[3rem] border border-glass-border bg-glass p-12 sm:p-20 text-center backdrop-blur-2xl shadow-[0_30px_100px_rgba(0,0,0,0.6)]"
          >
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[500px] bg-gradient-to-b from-brand-cyan/20 to-brand-violet/5 blur-[120px] rounded-full pointer-events-none -z-10 mix-blend-screen" />
            
            <p className="inline-block rounded-full bg-brand-cyan/10 border border-brand-cyan/30 px-5 py-2 text-sm font-bold tracking-[0.2em] text-brand-cyan mb-8 uppercase drop-shadow">
              Ready to Upgrade?
            </p>
            <h2 className="font-heading text-5xl sm:text-6xl font-extrabold tracking-tight text-white mb-8 drop-shadow-lg">
              Experience the Full Ecosystem.
            </h2>
            <p className="mx-auto max-w-2xl text-lg sm:text-xl text-muted mb-12 font-medium leading-relaxed">
              {siteConfig.ageRequirement} only. Enjoy instant text chat, fluid video calls, highly-secure verification, and transparent controls behind one unified platform.
            </p>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-6">
              <Link
                href="/account"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-white px-10 py-5 text-base font-bold text-black transition-all hover:scale-105 hover:shadow-[0_0_30px_rgba(255,255,255,0.4)]"
              >
                Create Account Free
              </Link>
              <Link
                href="/chat/video"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-3 rounded-full border border-glass-border bg-glass px-10 py-5 text-base font-bold text-white backdrop-blur-xl transition-all hover:bg-glass-strong hover:shadow-[0_0_20px_rgba(255,255,255,0.1)] hover:border-brand-cyan/40"
              >
                <Video className="h-5 w-5 text-brand-cyan" />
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
