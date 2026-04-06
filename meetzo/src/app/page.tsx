"use client";

import {
  ArrowRight,
  MessageSquare,
  ShieldCheck,
  Video,
  Sparkles,
  Zap,
  Globe,
  Users,
  ChevronDown,
  CheckCircle2,
  Lock,
  HeartHandshake,
  Star,
  Quote,
  BookOpen,
} from "lucide-react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";
import { useState } from "react";

const stats = [
  { value: "Account", label: "required before chat" },
  { value: "Two modes", label: "text and video" },
  { value: "Separate lanes", label: "verified and pending" },
  { value: "Step-based", label: "identity workflow" },
] as const;

const features = [
  {
    title: "Account-backed Access",
    description: "Text chat, video chat, moderation, and identity tools stay flawlessly connected to one account from the first session.",
    icon: ShieldCheck,
  },
  {
    title: "Separate Workflows",
    description: "Verification doesn't crowd the landing page. Start chat first, then open identity tools seamlessly from your workspace.",
    icon: Zap,
  },
  {
    title: "Cleaner Matching",
    description: "Verified users stay with verified users. Pending users remain in separate text and video lanes for a precise experience.",
    icon: Users,
  },
] as const;

const steps = [
  { number: "01", title: "Create Account", description: "Sign up with zero hassle and get started instantly." },
  { number: "02", title: "Choose Mode", description: "Select text chat or video chat based on your preference." },
  { number: "03", title: "Start Chatting", description: "Jump into conversations immediately, no waiting required." },
] as const;

const faqItems = [
  {
    question: "Do I need an account before I can chat?",
    answer: "Yes. Meetzo requires an account before entering text or video chat so reports, moderation, and access rules stay securely connected to one profile.",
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

const testimonials = [
  {
    name: "Sarah M.",
    role: "Verified User",
    content: "The verification process made me feel so much safer. Knowing I'm talking to real, verified people changes everything.",
    rating: 5,
  },
  {
    name: "James K.",
    role: "Premium Member",
    content: "Best random chat platform I've used. Clean interface, fast connections, and the safety features are top-notch.",
    rating: 5,
  },
  {
    name: "Emily R.",
    role: "Regular User",
    content: "I love that I can choose between text and video. The separate lanes for verified users is a brilliant idea!",
    rating: 5,
  },
] as const;

const trustIndicators = [
  { value: "50K+", label: "Active Users" },
  { value: "1M+", label: "Chats Completed" },
  { value: "99.9%", label: "Uptime" },
  { value: "24/7", label: "Support" },
] as const;

const blogPosts = [
  {
    title: "Why Identity Verification Matters in Online Chat",
    excerpt: "Discover how verified profiles create a safer, more trustworthy environment for meaningful conversations.",
    date: "April 2026",
    category: "Safety",
  },
  {
    title: "Text vs Video Chat: Which is Right for You?",
    excerpt: "Explore the benefits of both communication modes and find your perfect chat style on Meetzo.",
    date: "March 2026",
    category: "Guide",
  },
  {
    title: "5 Tips for Great Conversations with Strangers",
    excerpt: "Learn how to break the ice and have engaging, meaningful conversations with people from around the world.",
    date: "March 2026",
    category: "Tips",
  },
] as const;

export default function Home() {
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

      <main className="overflow-hidden">
        {structuredData.map((item, index) => (
          <script
            key={index}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(item) }}
          />
        ))}

        {/* Hero Section */}
        <section className="relative pt-32 pb-20 lg:pt-40 lg:pb-32">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
                className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-2 text-sm font-medium text-primary mb-8"
              >
                <Sparkles className="h-4 w-4" />
                <span>The next evolution of random chat</span>
              </motion.div>

              <motion.h1
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.1 }}
                className="text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl max-w-4xl mx-auto"
              >
                Cleaner Connections.
                <br />
                <span className="text-primary">Smarter Verification.</span>
              </motion.h1>

              <motion.p
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.2 }}
                className="mt-6 text-lg text-muted max-w-2xl mx-auto"
              >
                Experience a simplified, secure chat flow. Sign in once, jump into text or video, 
                and verify your identity effortlessly only when you are ready.
              </motion.p>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.3 }}
                className="mt-10 flex flex-col sm:flex-row items-center justify-center gap-4"
              >
                <Link
                  href="/account"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-8 py-4 text-base font-semibold text-white transition-all hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25"
                >
                  <span>Get Started</span>
                  <ArrowRight className="h-5 w-5" />
                </Link>
                <Link
                  href="/chat/text"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-1 border border-border px-8 py-4 text-base font-semibold text-foreground transition-all hover:bg-surface-2"
                >
                  <MessageSquare className="h-5 w-5" />
                  <span>Start Texting</span>
                </Link>
              </motion.div>

              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.5, delay: 0.5 }}
                className="mt-12 flex items-center justify-center gap-6 text-sm text-muted"
              >
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-secondary" />
                  <span>Free to use</span>
                </div>
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-secondary" />
                  <span>Secure & Private</span>
                </div>
                <div className="flex items-center gap-2">
                  <HeartHandshake className="h-4 w-4 text-secondary" />
                  <span>Adults Only</span>
                </div>
              </motion.div>
            </div>
          </div>

          {/* Decorative elements */}
          <div className="absolute top-20 left-10 w-72 h-72 bg-primary/5 rounded-full blur-3xl -z-10" />
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-accent/5 rounded-full blur-3xl -z-10" />
        </section>

        {/* Stats Section */}
        <section className="py-16 border-y border-border">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-8">
              {stats.map((stat, index) => (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="text-center"
                >
                  <p className="text-2xl font-bold text-foreground">{stat.value}</p>
                  <p className="mt-1 text-sm text-muted">{stat.label}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Features Section */}
        <section id="features" className="py-24 lg:py-32">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <motion.p
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                className="text-sm font-semibold text-primary uppercase tracking-wide"
              >
                Features
              </motion.p>
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
              >
                Built for frictionless interaction
              </motion.h2>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              {features.map((feature, index) => (
                <motion.div
                  key={feature.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="group rounded-2xl bg-surface-1 border border-border p-8 transition-all hover:shadow-lg hover:shadow-primary/5 hover:border-primary/20"
                >
                  <div className="h-12 w-12 rounded-xl bg-primary/10 flex items-center justify-center mb-6 group-hover:bg-primary/20 transition-colors">
                    <feature.icon className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="text-xl font-semibold text-foreground mb-3">
                    {feature.title}
                  </h3>
                  <p className="text-muted leading-relaxed">
                    {feature.description}
                  </p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works Section */}
        <section id="how-it-works" className="py-24 lg:py-32 bg-surface-1">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <motion.p
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                className="text-sm font-semibold text-primary uppercase tracking-wide"
              >
                How it works
              </motion.p>
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
              >
                Get started in three simple steps
              </motion.h2>
            </div>

            <div className="grid md:grid-cols-3 gap-8">
              {steps.map((step, index) => (
                <motion.div
                  key={step.number}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="relative"
                >
                  <div className="text-6xl font-bold text-primary/10 mb-4">{step.number}</div>
                  <h3 className="text-xl font-semibold text-foreground mb-2">{step.title}</h3>
                  <p className="text-muted">{step.description}</p>
                  {index < steps.length - 1 && (
                    <div className="hidden md:block absolute top-8 left-full w-full h-px bg-border -ml-4" />
                  )}
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="py-24 lg:py-32">
          <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <motion.p
                initial={{ opacity: 0 }}
                whileInView={{ opacity: 1 }}
                viewport={{ once: true }}
                className="text-sm font-semibold text-primary uppercase tracking-wide"
              >
                FAQ
              </motion.p>
              <motion.h2
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.1 }}
                className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl"
              >
                Frequently asked questions
              </motion.h2>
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
                    transition={{ delay: index * 0.05 }}
                    className="rounded-xl border border-border bg-surface-1 overflow-hidden"
                  >
                    <button
                      onClick={() => setActiveFaq(isOpen ? null : index)}
                      className="flex w-full items-center justify-between p-6 text-left"
                    >
                      <span className="font-semibold text-foreground pr-4">{item.question}</span>
                      <ChevronDown
                        className={`h-5 w-5 text-muted flex-shrink-0 transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    <AnimatePresence>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                        >
                          <div className="px-6 pb-6">
                            <div className="h-px bg-border mb-4" />
                            <p className="text-muted leading-relaxed">{item.answer}</p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Trust Indicators Section */}
        <section className="py-16 sm:py-20 bg-surface-2 border-y border-border">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
              {trustIndicators.map((stat, index) => (
                <motion.div
                  key={stat.label}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="text-center"
                >
                  <div className="text-3xl sm:text-4xl font-bold text-primary">{stat.value}</div>
                  <div className="mt-1 text-sm text-muted">{stat.label}</div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Testimonials Section */}
        <section className="py-24 sm:py-32 bg-background">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="text-center mb-16"
            >
              <span className="inline-flex items-center gap-2 rounded-full bg-secondary/10 px-4 py-1.5 text-sm font-medium text-secondary">
                <Star className="h-4 w-4" />
                User Reviews
              </span>
              <h2 className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                What our users say
              </h2>
              <p className="mt-4 text-lg text-muted max-w-2xl mx-auto">
                Join thousands of satisfied users who trust Meetzo for safe, meaningful conversations.
              </p>
            </motion.div>

            <div className="grid gap-8 md:grid-cols-3">
              {testimonials.map((testimonial, index) => (
                <motion.div
                  key={testimonial.name}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="relative rounded-2xl bg-surface-1 p-6 shadow-sm border border-border"
                >
                  <Quote className="absolute top-4 right-4 h-8 w-8 text-primary/20" />
                  <div className="flex gap-1 mb-4">
                    {[...Array(testimonial.rating)].map((_, i) => (
                      <Star key={i} className="h-4 w-4 fill-yellow-400 text-yellow-400" />
                    ))}
                  </div>
                  <p className="text-foreground mb-4">&ldquo;{testimonial.content}&rdquo;</p>
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                      <span className="text-sm font-semibold text-primary">
                        {testimonial.name.charAt(0)}
                      </span>
                    </div>
                    <div>
                      <div className="font-semibold text-foreground">{testimonial.name}</div>
                      <div className="text-sm text-muted">{testimonial.role}</div>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Blog/Articles Section */}
        <section className="py-24 sm:py-32 bg-surface-1">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="text-center mb-16"
            >
              <span className="inline-flex items-center gap-2 rounded-full bg-primary/10 px-4 py-1.5 text-sm font-medium text-primary">
                <BookOpen className="h-4 w-4" />
                Latest Articles
              </span>
              <h2 className="mt-4 text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                Tips & Insights
              </h2>
              <p className="mt-4 text-lg text-muted max-w-2xl mx-auto">
                Learn how to make the most of your Meetzo experience with our expert guides.
              </p>
            </motion.div>

            <div className="grid gap-8 md:grid-cols-3">
              {blogPosts.map((post, index) => (
                <motion.article
                  key={post.title}
                  initial={{ opacity: 0, y: 20 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.5, delay: index * 0.1 }}
                  className="group rounded-2xl bg-background p-6 shadow-sm border border-border hover:shadow-md transition-shadow"
                >
                  <div className="flex items-center gap-2 text-sm text-muted mb-3">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                      {post.category}
                    </span>
                    <span>{post.date}</span>
                  </div>
                  <h3 className="text-lg font-semibold text-foreground mb-2 group-hover:text-primary transition-colors">
                    {post.title}
                  </h3>
                  <p className="text-sm text-muted mb-4">{post.excerpt}</p>
                  <Link
                    href="#"
                    className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
                  >
                    Read more
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </motion.article>
              ))}
            </div>
          </div>
        </section>

        {/* CTA Section */}
        <section className="py-24 lg:py-32 bg-surface-2">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
            >
              <Globe className="h-12 w-12 text-primary mx-auto mb-6" />
              <h2 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl mb-4">
                Ready to experience the full ecosystem?
              </h2>
              <p className="text-lg text-muted mb-8 max-w-2xl mx-auto">
                {siteConfig.ageRequirement} only. Enjoy instant text chat, fluid video calls, 
                highly-secure verification, and transparent controls behind one unified platform.
              </p>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                <Link
                  href="/account"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-primary px-8 py-4 text-base font-semibold text-white transition-all hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25"
                >
                  <span>Create Free Account</span>
                  <ArrowRight className="h-5 w-5" />
                </Link>
                <Link
                  href="/chat/video"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-surface-1 border border-border px-8 py-4 text-base font-semibold text-foreground transition-all hover:bg-background"
                >
                  <Video className="h-5 w-5" />
                  <span>Launch Video Chat</span>
                </Link>
              </div>
            </motion.div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
