"use client";

import Link from "next/link";
import { ShieldCheck, Sparkles, Zap } from "lucide-react";

import { useAppAuth } from "@/components/auth-provider";
import { primaryNav } from "@/lib/site";

export function SiteHeader() {
  const { user, profile } = useAppAuth();

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-black/10 bg-white/88 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-3 transition-opacity hover:opacity-90">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white shadow-[0_14px_32px_rgba(15,23,42,0.12)]">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <span className="block font-heading text-lg font-semibold tracking-tight text-slate-950 sm:text-xl">
              Meetzo
            </span>
            <span className="hidden text-xs font-medium uppercase tracking-[0.2em] text-slate-400 sm:block">
              Verified random chat
            </span>
          </div>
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
            className="hidden rounded-full border border-black/10 bg-white px-4 py-1.5 text-sm font-medium text-slate-900 transition hover:bg-slate-50 sm:inline-flex"
          >
            <ShieldCheck className="mr-2 h-4 w-4 text-[#d06242]" />
            Safety
          </Link>
          <Link
            href="/account"
            className="hidden rounded-full border border-[#efd7cb] bg-[#fff4ed] px-4 py-1.5 text-sm font-semibold text-[#ab5a3c] transition hover:bg-[#ffece2] md:inline-flex"
          >
            <Sparkles className="mr-2 h-4 w-4" />
            {user ? (profile?.isVerified ? "My account" : "Finish setup") : "Sign in"}
          </Link>
          {user ? (
            <>
              <Link
                href="/chat/video"
                className="hidden rounded-full border border-black/10 bg-white px-4 py-1.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50 sm:inline-flex"
              >
                Video chat
              </Link>
              <Link
                href="/chat/text"
                className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Text chat
              </Link>
            </>
          ) : (
            <Link
              href="/account"
              className="rounded-full bg-slate-950 px-4 py-1.5 text-sm font-semibold text-white transition hover:bg-slate-800"
            >
              Get started
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
