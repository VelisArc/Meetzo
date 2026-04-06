"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles, LogIn, MessageSquare, Video } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

import { useAppAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { primaryNav } from "@/lib/site";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";

export function SiteHeader() {
  const { user } = useAppAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <>
      <header 
        className={`fixed inset-x-0 top-0 z-[60] transition-all duration-300 ${
          scrolled 
            ? "border-b border-glass-border bg-glass backdrop-blur-xl py-3 shadow-[0_8px_32px_rgba(0,0,0,0.4)]" 
            : "border-b border-transparent bg-transparent py-5"
        }`}
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between px-4 sm:px-6">
          <motion.div 
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5 }}
          >
            <Link href="/" className="transition-opacity hover:opacity-80 block">
              <BrandLogo markClassName="h-10 w-10 sm:h-12 sm:w-12 transition-transform hover:scale-105" titleClassName="sm:text-xl" taglineClassName="tracking-[0.2em]" />
            </Link>
          </motion.div>

          {/* Desktop Nav */}
          <motion.nav 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="hidden items-center gap-8 text-sm font-semibold lg:flex"
          >
            {primaryNav.map((item) => (
              <Link 
                key={item.href} 
                href={item.href} 
                className="text-muted transition-all duration-300 hover:text-white hover:drop-shadow-[0_0_8px_rgba(255,255,255,0.4)] relative group"
              >
                {item.label}
                <span className="absolute -bottom-1 left-0 w-0 h-0.5 bg-gradient-to-r from-brand-violet to-brand-cyan transition-all duration-300 group-hover:w-full rounded-full"></span>
              </Link>
            ))}
          </motion.nav>

          {/* User Actions & Mobile Toggle */}
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, delay: 0.2 }}
            className="flex items-center gap-3 lg:gap-4"
          >
            <Link
              href="/safety"
              className="hidden items-center gap-2 rounded-full border border-glass-border bg-glass px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-all hover:bg-glass-strong hover:border-brand-cyan/40 sm:inline-flex"
            >
              <ShieldCheck className="h-4 w-4 text-brand-cyan" />
              <span>Safety</span>
            </Link>
            
            {user ? (
              <>
                <Link
                  href="/chat/video"
                  className="hidden items-center gap-2 rounded-full border border-brand-pink/30 bg-brand-pink/10 px-4 py-2 text-sm font-bold text-white transition-all hover:bg-brand-pink/20 hover:border-brand-pink/50 sm:inline-flex shadow-[0_0_15px_rgba(247,37,133,0.15)] glow-hover"
                >
                  <Video className="h-4 w-4 text-brand-pink" />
                  <span>Video Chat</span>
                </Link>
                <Link
                  href="/chat/text"
                  className="hidden sm:inline-flex items-center gap-2 rounded-full bg-brand-violet px-5 py-2 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(124,58,237,0.4)] hover:shadow-[0_0_30px_rgba(124,58,237,0.6)] hover:-translate-y-0.5"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Text Chat</span>
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/account"
                  className="hidden items-center gap-2 rounded-full border border-brand-violet/30 bg-brand-violet/10 px-4 py-2 text-sm font-bold text-white transition-all hover:bg-brand-violet/20 lg:inline-flex shadow-[0_0_15px_rgba(124,58,237,0.15)]"
                >
                  <LogIn className="h-4 w-4 text-brand-violet" />
                  <span>Sign in</span>
                </Link>
                <Link
                  href="/account"
                  className="hidden sm:inline-flex items-center gap-2 rounded-full bg-brand-violet px-5 py-2 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(124,58,237,0.4)] hover:shadow-[0_0_30px_rgba(124,58,237,0.6)] hover:-translate-y-0.5"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>Create Account</span>
                </Link>
              </>
            )}

            {/* Mobile menu button */}
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden rounded-full p-2 text-white bg-glass border border-glass-border hover:bg-glass-strong"
            >
              <Menu className="h-5 w-5" />
            </button>
          </motion.div>
        </div>
      </header>

      {/* Mobile Menu Panel */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", bounce: 0, duration: 0.4 }}
              className="fixed inset-y-0 right-0 z-[70] w-full max-w-sm border-l border-glass-border bg-[#0a0a0f] p-6 shadow-2xl lg:hidden flex flex-col"
            >
              <div className="flex items-center justify-between shadow-sm pb-4 border-b border-glass-border">
                <BrandLogo markClassName="h-8 w-8" titleClassName="text-lg" showTagline={false} />
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="rounded-full bg-glass p-2 text-muted hover:text-white border border-glass-border"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-8 flex flex-col gap-6 flex-1">
                <nav className="flex flex-col gap-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-muted">Navigation</p>
                  {primaryNav.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className="text-lg font-semibold text-white hover:text-brand-cyan transition-colors group flex items-center gap-2"
                    >
                      <span className="h-0 w-0 bg-brand-cyan rounded-full transition-all group-hover:w-1.5 group-hover:h-1.5" />
                      {item.label}
                    </Link>
                  ))}
                  <Link
                    href="/safety"
                    onClick={() => setMobileMenuOpen(false)}
                    className="text-lg font-semibold text-white hover:text-brand-cyan transition-colors group flex items-center gap-2 mt-4"
                  >
                    <ShieldCheck className="h-5 w-5 text-brand-cyan" />
                    Safety Center
                  </Link>
                </nav>

                <div className="mt-auto flex flex-col gap-4 pb-4">
                   {user ? (
                    <>
                      <Link
                        href="/chat/video"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center justify-center gap-2 rounded-xl border border-brand-pink/30 bg-brand-pink/10 px-4 py-4 text-sm font-bold text-white transition-all shadow-[0_0_15px_rgba(247,37,133,0.15)]"
                      >
                        <Video className="h-4 w-4 text-brand-pink" />
                        <span>Video Chat</span>
                      </Link>
                      <Link
                        href="/chat/text"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center justify-center gap-2 rounded-xl bg-brand-violet px-5 py-4 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(124,58,237,0.4)]"
                      >
                        <MessageSquare className="h-4 w-4" />
                        <span>Text Chat</span>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link
                        href="/account"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center justify-center gap-2 rounded-xl border border-brand-violet/30 bg-brand-violet/10 px-4 py-4 text-sm font-bold text-white transition-all"
                      >
                        <LogIn className="h-4 w-4 text-brand-violet" />
                        <span>Sign in existing account</span>
                      </Link>
                      <Link
                        href="/account"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex items-center justify-center gap-2 rounded-xl bg-brand-violet px-5 py-4 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(124,58,237,0.4)]"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>Create your Account</span>
                      </Link>
                    </>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
