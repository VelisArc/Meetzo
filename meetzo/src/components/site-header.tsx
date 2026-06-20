"use client";

import { AnimatePresence, motion } from "framer-motion";
import { LogIn, Menu, MessageSquare, ShieldCheck, Sparkles, Video, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { useAppAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { primaryNav } from "@/lib/site";

export function SiteHeader() {
  const { user } = useAppAuth();
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 12);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const primaryAction = user
    ? { href: "/chat/text", label: "Text chat", icon: MessageSquare }
    : { href: "/account", label: "Create account", icon: Sparkles };
  const PrimaryIcon = primaryAction.icon;

  return (
    <>
      <header
        className={`fixed inset-x-0 top-0 z-[60] border-b transition-all duration-300 ${
          scrolled
            ? "border-border bg-background/88 py-3 shadow-[0_10px_35px_rgba(20,32,38,0.08)] backdrop-blur-xl"
            : "border-transparent bg-background/55 py-4 backdrop-blur-md"
        }`}
      >
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="focus-ring rounded-md">
            <BrandLogo markClassName="h-9 w-9" titleClassName="text-lg" showTagline={false} />
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary navigation">
            {primaryNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="focus-ring rounded-md px-3 py-2 text-sm font-medium text-muted transition hover:bg-surface-2 hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/safety"
              className="focus-ring hidden items-center gap-2 rounded-md border border-border bg-surface-1 px-3 py-2 text-sm font-medium text-muted transition hover:border-[var(--border-strong)] hover:text-foreground sm:inline-flex"
            >
              <ShieldCheck className="h-4 w-4 text-secondary" />
              Safety
            </Link>

            {user ? (
              <Link
                href="/chat/video"
                className="focus-ring hidden items-center gap-2 rounded-md border border-border bg-surface-1 px-3 py-2 text-sm font-semibold text-foreground transition hover:border-accent/40 hover:text-accent sm:inline-flex"
              >
                <Video className="h-4 w-4" />
                Video
              </Link>
            ) : (
              <Link
                href="/account"
                className="focus-ring hidden items-center gap-2 rounded-md border border-border bg-surface-1 px-3 py-2 text-sm font-semibold text-foreground transition hover:border-primary/35 hover:text-primary md:inline-flex"
              >
                <LogIn className="h-4 w-4" />
                Sign in
              </Link>
            )}

            <Link
              href={primaryAction.href}
              className="focus-ring hidden items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_12px_26px_rgba(36,95,115,0.22)] transition hover:bg-[var(--primary-strong)] sm:inline-flex"
            >
              <PrimaryIcon className="h-4 w-4" />
              {primaryAction.label}
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface-1 text-foreground transition hover:bg-surface-2 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {mobileMenuOpen ? (
          <>
            <motion.button
              type="button"
              aria-label="Close menu overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[70] bg-slate-950/20 backdrop-blur-sm lg:hidden"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.28, ease: "easeOut" }}
              className="fixed inset-y-0 right-0 z-[80] flex w-full max-w-sm flex-col border-l border-border bg-surface-1 p-5 shadow-2xl lg:hidden"
            >
              <div className="flex items-center justify-between border-b border-border pb-4">
                <BrandLogo markClassName="h-9 w-9" titleClassName="text-lg" showTagline={false} />
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="focus-ring inline-flex h-10 w-10 items-center justify-center rounded-md border border-border bg-surface-2 text-foreground"
                  aria-label="Close menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <nav className="mt-6 flex flex-col gap-2" aria-label="Mobile navigation">
                {primaryNav.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="focus-ring rounded-md px-3 py-3 text-base font-semibold text-foreground transition hover:bg-surface-2"
                  >
                    {item.label}
                  </Link>
                ))}
                <Link
                  href="/safety"
                  onClick={() => setMobileMenuOpen(false)}
                  className="focus-ring mt-2 inline-flex items-center gap-2 rounded-md px-3 py-3 text-base font-semibold text-foreground transition hover:bg-surface-2"
                >
                  <ShieldCheck className="h-5 w-5 text-secondary" />
                  Safety center
                </Link>
              </nav>

              <div className="mt-auto grid gap-3 border-t border-border pt-5">
                {user ? (
                  <>
                    <Link
                      href="/chat/video"
                      onClick={() => setMobileMenuOpen(false)}
                      className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-foreground"
                    >
                      <Video className="h-4 w-4" />
                      Video chat
                    </Link>
                    <Link
                      href="/chat/text"
                      onClick={() => setMobileMenuOpen(false)}
                      className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-semibold text-white"
                    >
                      <MessageSquare className="h-4 w-4" />
                      Text chat
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      href="/account"
                      onClick={() => setMobileMenuOpen(false)}
                      className="focus-ring inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface-2 px-4 py-3 text-sm font-semibold text-foreground"
                    >
                      <LogIn className="h-4 w-4" />
                      Sign in
                    </Link>
                    <Link
                      href="/account"
                      onClick={() => setMobileMenuOpen(false)}
                      className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-semibold text-white"
                    >
                      <Sparkles className="h-4 w-4" />
                      Create account
                    </Link>
                  </>
                )}
              </div>
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
}
