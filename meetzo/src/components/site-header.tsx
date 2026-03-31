"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles } from "lucide-react";

import { useAppAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { primaryNav } from "@/lib/site";

export function SiteHeader() {
  const { user } = useAppAuth();

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-black/10 bg-white/[0.88] backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:h-[3.75rem] sm:px-6">
        <Link href="/" className="transition-opacity hover:opacity-90">
          <BrandLogo markClassName="h-10 w-10" titleClassName="sm:text-xl" taglineClassName="tracking-[0.2em]" />
        </Link>

        <nav className="hidden items-center gap-5 text-sm font-medium text-slate-600 lg:flex">
          {primaryNav.map((item) => (
            <Link key={item.href} href={item.href} className="transition-colors hover:text-slate-950">
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          <Link
            href="/safety"
            className="hidden border border-black/10 bg-white px-4 py-2 text-sm font-medium text-slate-900 transition hover:bg-slate-50 sm:inline-flex"
          >
            <ShieldCheck className="mr-2 h-4 w-4 text-[#d06242]" />
            Safety
          </Link>
          <Link
            href="/account"
            className="hidden border border-[#efd7cb] bg-[#fff4ed] px-4 py-2 text-sm font-semibold text-[#ab5a3c] transition hover:bg-[#ffece2] md:inline-flex"
          >
            <Sparkles className="mr-2 h-4 w-4" />
            {user ? "Account" : "Sign in"}
          </Link>
          {user ? (
            <>
              <Link
                href="/chat/video"
                className="hidden border border-black/10 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 sm:inline-flex"
              >
                Video chat
              </Link>
              <Link
                href="/chat/text"
                className="bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Text chat
              </Link>
            </>
          ) : (
            <Link
              href="/account"
              className="bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              Create account
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
