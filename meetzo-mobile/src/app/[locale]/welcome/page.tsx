"use client";

import { useState } from "react";
import Image from "next/image";
import NextLink from "next/link";
import { Link } from "@/i18n/navigation";
import { useLocale } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { Heart, MessageCircle, Shield, Sparkles, Users, Globe, Star, ArrowRight, Check, ChevronDown } from "lucide-react";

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

const POLICIES = [
  { href: "/terms" as const, label: "Terms of Service" },
  { href: "/privacy" as const, label: "Privacy Policy" },
  { href: "/safety" as const, label: "Safety Guidelines" },
  { href: "/cookies" as const, label: "Cookie Policy" },
  { href: "/refund" as const, label: "Refund Policy" },
  { href: "/child-safety" as const, label: "Child Safety" },
];

export default function WelcomePage() {
  const [langOpen, setLangOpen] = useState(false);
  const locale = useLocale();
  const { user, loading } = useAuth();
  const loggedIn = !loading && !!user;
  const currentLang = LANGUAGES.find((l) => l.code === locale)?.name || "English";

  return (
    <div className="absolute inset-0 overflow-y-auto bg-white text-gray-900">
      {/* Nav — hidden when logged in (app navbar already shows) */}
      {!loggedIn && (
        <nav className="fixed top-0 left-0 right-0 z-50 bg-white/80 backdrop-blur-xl border-b border-gray-100">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
            <Link href="/welcome" className="flex items-center gap-2 sm:gap-3 min-w-0">
              <Image src="/logo.png?v=2" alt="Meetzo" width={36} height={36} className="object-contain w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
              <span className="text-base sm:text-xl font-bold text-gray-900 truncate">Meetzo</span>
            </Link>
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <div className="relative shrink-0">
                <button
                  onClick={() => setLangOpen(!langOpen)}
                  aria-label="Change language"
                  className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-1.5 text-xs font-medium border border-gray-200 rounded-lg text-gray-600 hover:border-gray-400 transition-all"
                >
                  <Globe size={13} />
                  <span className="hidden sm:inline">{currentLang}</span>
                  <ChevronDown size={12} className="hidden sm:block" />
                </button>
                {langOpen && (
                  <div className="absolute right-0 top-10 w-56 bg-white border border-gray-200 shadow-2xl rounded-xl overflow-hidden z-50 max-h-80 overflow-y-auto">
                    {LANGUAGES.map((l) => (
                      <NextLink
                        key={l.code}
                        href={`/${l.code}/auth`}
                        className="w-full flex items-center justify-between px-4 py-2.5 text-left text-xs text-gray-600 hover:bg-gray-50 transition-colors"
                      >
                        <span>{l.name}</span>
                        <span className="text-gray-400">{l.native}</span>
                      </NextLink>
                    ))}
                  </div>
                )}
              </div>
              <Link
                href="/auth"
                className="text-xs sm:text-sm text-gray-500 hover:text-gray-900 transition-colors whitespace-nowrap"
              >
                Sign In
              </Link>
              <Link
                href="/auth?mode=signup"
                className="px-3 py-2 sm:px-5 bg-gray-900 text-white text-xs sm:text-sm font-semibold rounded-full hover:bg-gray-800 transition-all whitespace-nowrap"
              >
                Get Started
              </Link>
            </div>
          </div>
        </nav>
      )}

      {/* Hero */}
      <section className="relative pt-32 pb-20 px-6">
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-20 left-1/4 w-[500px] h-[500px] bg-amber-100/50 rounded-full blur-[120px]" />
          <div className="absolute bottom-0 right-1/4 w-[400px] h-[400px] bg-rose-100/50 rounded-full blur-[120px]" />
        </div>

        <div className="relative z-10 max-w-4xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 bg-amber-50 border border-amber-200 rounded-full text-amber-700 text-xs font-medium mb-8">
            <Sparkles size={14} />
            {loggedIn ? "Welcome back" : "100% Free to Start"}
          </div>

          <h1 className="text-5xl md:text-7xl font-bold leading-tight mb-6 text-gray-900">
            Find Your
            <br />
            <span className="bg-gradient-to-r from-amber-500 to-rose-500 bg-clip-text text-transparent">
              Perfect Match
            </span>
          </h1>

          <p className="text-lg md:text-xl text-gray-500 max-w-2xl mx-auto mb-10 leading-relaxed">
            Meetzo is the modern dating platform where genuine connections happen.
            Swipe, match, and chat with people who share your interests — all in one place.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            {loggedIn ? (
              <>
                <Link
                  href="/"
                  className="group px-8 py-4 bg-gray-900 text-white font-semibold rounded-full hover:bg-gray-800 transition-all flex items-center gap-2 text-lg"
                >
                  Open Dashboard
                  <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </Link>
                <Link
                  href="/matches"
                  className="px-8 py-4 border border-gray-200 text-gray-600 font-medium rounded-full hover:bg-gray-50 hover:text-gray-900 transition-all text-lg"
                >
                  View Matches
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/auth"
                  className="group px-8 py-4 bg-gray-900 text-white font-semibold rounded-full hover:bg-gray-800 transition-all flex items-center gap-2 text-lg"
                >
                  Start Matching
                  <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />
                </Link>
                <Link
                  href="/auth"
                  className="px-8 py-4 border border-gray-200 text-gray-600 font-medium rounded-full hover:bg-gray-50 hover:text-gray-900 transition-all text-lg"
                >
                  I have an account
                </Link>
              </>
            )}
          </div>

          {!loggedIn && (
            <div className="flex items-center justify-center gap-6 mt-10 text-gray-400 text-sm">
              <span className="flex items-center gap-1.5">
                <Check size={14} className="text-emerald-500" /> Free to join
              </span>
              <span className="flex items-center gap-1.5">
                <Check size={14} className="text-emerald-500" /> No credit card
              </span>
              <span className="flex items-center gap-1.5">
                <Check size={14} className="text-emerald-500" /> 2 min setup
              </span>
            </div>
          )}
        </div>
      </section>

      {/* Stats */}
      <section className="py-16 px-6 border-y border-gray-100">
        <div className="max-w-4xl mx-auto grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
          {[
            { value: "2M+", label: "Active Users" },
            { value: "190+", label: "Countries" },
            { value: "20", label: "Languages" },
            { value: "85%", label: "Match Rate" },
          ].map((s, i) => (
            <div key={i}>
              <div className="text-3xl md:text-4xl font-bold text-gray-900 mb-1">{s.value}</div>
              <div className="text-sm text-gray-500">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold mb-4 text-gray-900">
              Why <span className="bg-gradient-to-r from-amber-500 to-rose-500 bg-clip-text text-transparent">Meetzo</span>?
            </h2>
            <p className="text-gray-500 text-lg max-w-xl mx-auto">
              Everything you need to find meaningful connections
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              { icon: Heart, title: "Smart Matching", desc: "Our algorithm learns your preferences to suggest compatible matches near you.", color: "bg-rose-50 text-rose-600" },
              { icon: MessageCircle, title: "Real-time Chat", desc: "Instant messaging with your matches. Share photos, voice notes, and more.", color: "bg-amber-50 text-amber-600" },
              { icon: Shield, title: "Safe & Private", desc: "Your identity stays hidden until you both match. Block and report anytime.", color: "bg-emerald-50 text-emerald-600" },
              { icon: Users, title: "Verified Profiles", desc: "Real people, verified accounts. No bots, no fake profiles, no spam.", color: "bg-blue-50 text-blue-600" },
              { icon: Globe, title: "Global Reach", desc: "Connect with people from 190+ countries. Available in 20 languages.", color: "bg-violet-50 text-violet-600" },
              { icon: Star, title: "Premium Features", desc: "Super likes, unlimited swipes, incognito mode, and advanced filters.", color: "bg-amber-50 text-amber-600" },
            ].map((f, i) => (
              <div key={i} className="group p-6 bg-gray-50 border border-gray-100 rounded-2xl hover:bg-white hover:shadow-lg hover:border-gray-200 transition-all">
                <div className={`w-12 h-12 rounded-xl ${f.color} flex items-center justify-center mb-4`}>
                  <f.icon size={22} />
                </div>
                <h3 className="text-lg font-semibold mb-2 text-gray-900">{f.title}</h3>
                <p className="text-gray-500 text-sm leading-relaxed">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-20 px-6 bg-gray-50">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold mb-4 text-gray-900">
              How it <span className="bg-gradient-to-r from-amber-500 to-rose-500 bg-clip-text text-transparent">works</span>
            </h2>
          </div>

          <div className="space-y-8">
            {[
              { step: "01", title: "Create your profile", desc: "Sign up with email or Google. Add photos, bio, and preferences — takes 2 minutes." },
              { step: "02", title: "Discover matches", desc: "Browse profiles near you. Swipe right to like, left to pass. It's that simple." },
              { step: "03", title: "Match & chat", desc: "When you both like each other, it's a match! Start chatting instantly." },
            ].map((s, i) => (
              <div key={i} className="flex gap-6 items-start">
                <div className="shrink-0 w-14 h-14 rounded-2xl bg-gray-900 text-white flex items-center justify-center">
                  <span className="font-bold text-lg">{s.step}</span>
                </div>
                <div>
                  <h3 className="text-xl font-semibold mb-1 text-gray-900">{s.title}</h3>
                  <p className="text-gray-500">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Languages */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold mb-4 text-gray-900">
              Available in <span className="bg-gradient-to-r from-amber-500 to-rose-500 bg-clip-text text-transparent">20 languages</span>
            </h2>
            <p className="text-gray-500 text-lg">{loggedIn ? "Switch language" : "Choose your preferred language to get started"}</p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {LANGUAGES.map((l) => (
              <NextLink
                key={l.code}
                href={loggedIn ? `/${l.code}` : `/${l.code}/auth`}
                className="flex items-center justify-between px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl hover:bg-white hover:shadow-md hover:border-gray-200 transition-all group"
              >
                <div>
                  <div className="text-sm font-medium text-gray-900 group-hover:text-gray-700">{l.name}</div>
                  <div className="text-xs text-gray-400">{l.native}</div>
                </div>
                <ArrowRight size={14} className="text-gray-300 group-hover:text-gray-500 transition-colors" />
              </NextLink>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-24 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <div className="p-10 md:p-16 bg-gradient-to-br from-amber-50 via-white to-rose-50 border border-amber-100 rounded-3xl">
            <h2 className="text-3xl md:text-4xl font-bold mb-4 text-gray-900">
              {loggedIn ? "Welcome back!" : "Ready to find your match?"}
            </h2>
            <p className="text-gray-500 text-lg mb-8">
              {loggedIn ? "Your matches are waiting for you." : "Join thousands of people already connecting on Meetzo."}
            </p>
            <Link
              href={loggedIn ? "/" : "/auth?mode=signup"}
              className="inline-flex items-center gap-2 px-10 py-4 bg-gray-900 text-white font-semibold rounded-full hover:bg-gray-800 transition-all text-lg"
            >
              {loggedIn ? "Open Dashboard" : "Get Started Free"}
              <ArrowRight size={20} />
            </Link>
          </div>
        </div>
      </section>

      {/* Policies */}
      <section className="py-16 px-6 bg-gray-50 border-t border-gray-100">
        <div className="max-w-4xl mx-auto">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-6 text-center">Legal & Policies</h3>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {POLICIES.map((p) => (
              <Link
                key={p.href}
                href={p.href}
                className="flex items-center justify-between px-4 py-3 bg-white border border-gray-100 rounded-xl hover:bg-gray-50 hover:border-gray-200 transition-all text-sm text-gray-600 hover:text-gray-900"
              >
                {p.label}
                <ArrowRight size={12} className="text-gray-300" />
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-gray-100 py-10 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Image src="/logo.png?v=2" alt="Meetzo" width={28} height={28} className="object-contain" />
            <span className="text-sm text-gray-400">© 2026 Meetzo. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-6 text-sm text-gray-400">
            <Link href="/terms" className="hover:text-gray-600 transition-colors">Terms</Link>
            <Link href="/privacy" className="hover:text-gray-600 transition-colors">Privacy</Link>
            <Link href="/safety" className="hover:text-gray-600 transition-colors">Safety</Link>
            <Link href="/cookies" className="hover:text-gray-600 transition-colors">Cookies</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
