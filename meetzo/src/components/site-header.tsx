"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles, LogIn, MessageSquare, Video } from "lucide-react";
import { motion } from "framer-motion";

import { useAppAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { primaryNav } from "@/lib/site";
import { useEffect, useState } from "react";

export function SiteHeader() {
  const { user } = useAppAuth();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header 
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled 
          ? "border-b border-glass-border bg-background/80 backdrop-blur-xl py-3 shadow-[0_4px_30px_rgba(0,0,0,0.5)]" 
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
              className="text-muted transition-all duration-300 hover:text-white hover:text-shadow-[0_0_10px_rgba(255,255,255,0.5)] relative group"
            >
              {item.label}
              <span className="absolute -bottom-1 left-0 w-0 h-0.5 bg-brand-cyan transition-all duration-300 group-hover:w-full"></span>
            </Link>
          ))}
        </motion.nav>

        <motion.div 
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
          className="flex items-center gap-3"
        >
          <Link
            href="/safety"
            className="hidden items-center gap-2 rounded-full border border-glass-border bg-glass px-4 py-2 text-sm font-medium text-white backdrop-blur-sm transition-all hover:bg-glass-strong hover:border-white/20 sm:inline-flex"
          >
            <ShieldCheck className="h-4 w-4 text-brand-cyan" />
            <span>Safety</span>
          </Link>
          
          {user ? (
            <>
              <Link
                href="/chat/video"
                className="hidden items-center gap-2 rounded-full border border-brand-violet/30 bg-brand-violet/10 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-brand-violet/20 hover:border-brand-violet/50 sm:inline-flex shadow-[0_0_15px_rgba(139,92,246,0.15)]"
              >
                <Video className="h-4 w-4 text-brand-violet" />
                <span>Video Chat</span>
              </Link>
              <Link
                href="/chat/text"
                className="inline-flex items-center gap-2 rounded-full bg-brand-pink px-5 py-2 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(244,63,94,0.4)] hover:shadow-[0_0_30px_rgba(244,63,94,0.6)] hover:-translate-y-0.5"
              >
                <MessageSquare className="h-4 w-4" />
                <span>Text Chat</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/account"
                className="hidden items-center gap-2 rounded-full border border-brand-pink/30 bg-brand-pink/10 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-brand-pink/20 md:inline-flex"
              >
                <LogIn className="h-4 w-4 text-brand-pink" />
                <span>Sign in</span>
              </Link>
              <Link
                href="/account"
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-brand-pink to-brand-violet px-5 py-2 text-sm font-bold text-white transition-all shadow-[0_0_20px_rgba(244,63,94,0.4)] hover:shadow-[0_0_30px_rgba(244,63,94,0.6)] hover:-translate-y-0.5"
              >
                <Sparkles className="h-4 w-4" />
                <span>Create Account</span>
              </Link>
            </>
          )}
        </motion.div>
      </div>
    </header>
  );
}
