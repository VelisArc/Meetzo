"use client";

import Image from "next/image";
import Link from "next/link";
import { Heart, MessageCircle, Shield, Sparkles, Users, Globe, Star, ArrowRight, Check } from "lucide-react";

export default function WelcomePage() {

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white overflow-hidden">
      {/* Nav */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-[#0a0a0a]/80 backdrop-blur-xl border-b border-white/5">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Image src="/logo.png" alt="Meetzo" width={36} height={36} className="object-contain" />
            <span className="text-xl font-bold bg-gradient-to-r from-amber-200 to-amber-400 bg-clip-text text-transparent">
              Meetzo
            </span>
          </div>
          <div className="flex items-center gap-4">
            <Link
              href="/en/auth"
              className="text-sm text-white/60 hover:text-white transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/en/auth"
              className="px-5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 text-black text-sm font-semibold rounded-full hover:from-amber-400 hover:to-amber-500 transition-all"
            >
              Get Started
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero */}
      <section className="relative pt-32 pb-20 px-6">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-20 left-1/4 w-[500px] h-[500px] bg-amber-500/8 rounded-full blur-[120px]" />
          <div className="absolute bottom-0 right-1/4 w-[400px] h-[400px] bg-rose-500/8 rounded-full blur-[120px]" />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-amber-500/10 border border-amber-500/20 rounded-full text-amber-300 text-xs font-medium mb-8">
            <Sparkles size={14} />
            100% Free to Start
          </div>

          <h1 className="text-5xl md:text-7xl font-bold leading-tight mb-6">
            <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-amber-200 bg-clip-text text-transparent">
              Find Your
            </span>
            <br />
            <span className="text-white">Perfect Match</span>
          </h1>

          <p className="text-lg md:text-xl text-white/50 max-w-2xl mx-auto mb-10 leading-relaxed">
            Meetzo is the modern dating platform where genuine connections happen.
            Swipe, match, and chat with people who share your interests — all in one place.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              href="/en/auth"
              className="group px-8 py-4 bg-gradient-to-r from-amber-500 to-amber-600 text-black font-semibold rounded-full hover:from-amber-400 hover:to-amber-500 transition-all flex items-center gap-2 text-lg"
            >
              Start Matching
              <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link
              href="/en/auth"
              className="px-8 py-4 border border-white/10 text-white/70 font-medium rounded-full hover:bg-white/5 hover:text-white transition-all text-lg"
            >
              I have an account
            </Link>
          </div>

          <div className="flex items-center justify-center gap-6 mt-10 text-white/30 text-sm">
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-green-400" /> Free to join
            </span>
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-green-400" /> No credit card
            </span>
            <span className="flex items-center gap-1.5">
              <Check size={14} className="text-green-400" /> 2 min setup
            </span>
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Why <span className="bg-gradient-to-r from-amber-200 to-amber-400 bg-clip-text text-transparent">Meetzo</span>?
            </h2>
            <p className="text-white/40 text-lg max-w-xl mx-auto">
              Everything you need to find meaningful connections
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                icon: Heart,
                title: "Smart Matching",
                desc: "Our algorithm learns your preferences to suggest compatible matches near you.",
                color: "from-rose-500 to-pink-500",
              },
              {
                icon: MessageCircle,
                title: "Real-time Chat",
                desc: "Instant messaging with your matches. Share photos, voice notes, and more.",
                color: "from-amber-500 to-orange-500",
              },
              {
                icon: Shield,
                title: "Safe & Private",
                desc: "Your identity stays hidden until you both match. Block and report anytime.",
                color: "from-emerald-500 to-teal-500",
              },
              {
                icon: Users,
                title: "Verified Profiles",
                desc: "Real people, verified accounts. No bots, no fake profiles, no spam.",
                color: "from-blue-500 to-indigo-500",
              },
              {
                icon: Globe,
                title: "Global Reach",
                desc: "Connect with people from 190+ countries. Available in 20 languages.",
                color: "from-violet-500 to-purple-500",
              },
              {
                icon: Star,
                title: "Premium Features",
                desc: "Super likes, unlimited swipes, incognito mode, and advanced filters.",
                color: "from-amber-400 to-yellow-500",
              },
            ].map((f, i) => (
              <div
                key={i}
                className="group p-6 bg-white/[0.02] border border-white/5 rounded-2xl hover:bg-white/[0.04] hover:border-white/10 transition-all"
              >
                <div className={`w-12 h-12 rounded-xl bg-gradient-to-br ${f.color} flex items-center justify-center mb-4 group-hover:scale-110 transition-transform`}>
                  <f.icon size={22} className="text-white" />
                </div>
                <h3 className="text-lg font-semibold mb-2">{f.title}</h3>
                <p className="text-white/40 text-sm leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-20 px-6 bg-white/[0.01]">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              How it <span className="bg-gradient-to-r from-amber-200 to-amber-400 bg-clip-text text-transparent">works</span>
            </h2>
          </div>

          <div className="space-y-8">
            {[
              { step: "01", title: "Create your profile", desc: "Sign up with email or Google. Add photos, bio, and preferences — takes 2 minutes." },
              { step: "02", title: "Discover matches", desc: "Browse profiles near you. Swipe right to like, left to pass. It's that simple." },
              { step: "03", title: "Match & chat", desc: "When you both like each other, it's a match! Start chatting instantly." },
            ].map((s, i) => (
              <div key={i} className="flex gap-6 items-start">
                <div className="shrink-0 w-14 h-14 rounded-2xl bg-gradient-to-br from-amber-500/20 to-amber-500/5 border border-amber-500/20 flex items-center justify-center">
                  <span className="text-amber-400 font-bold text-lg">{s.step}</span>
                </div>
                <div>
                  <h3 className="text-xl font-semibold mb-1">{s.title}</h3>
                  <p className="text-white/40">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <div className="p-10 md:p-16 bg-gradient-to-br from-amber-500/10 via-transparent to-rose-500/10 border border-amber-500/10 rounded-3xl">
            <h2 className="text-3xl md:text-4xl font-bold mb-4">
              Ready to find your match?
            </h2>
            <p className="text-white/40 text-lg mb-8">
              Join thousands of people already connecting on Meetzo.
            </p>
            <Link
              href="/en/auth"
              className="inline-flex items-center gap-2 px-10 py-4 bg-gradient-to-r from-amber-500 to-amber-600 text-black font-semibold rounded-full hover:from-amber-400 hover:to-amber-500 transition-all text-lg"
            >
              Get Started Free
              <ArrowRight size={20} />
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/5 py-10 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Image src="/logo.png" alt="Meetzo" width={28} height={28} className="object-contain" />
            <span className="text-sm text-white/30">© 2026 Meetzo. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-6 text-sm text-white/30">
            <Link href="/en/terms" className="hover:text-white/60 transition-colors">Terms</Link>
            <Link href="/en/privacy" className="hover:text-white/60 transition-colors">Privacy</Link>
            <Link href="/en/safety" className="hover:text-white/60 transition-colors">Safety</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
