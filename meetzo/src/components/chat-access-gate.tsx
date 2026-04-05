"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";

type ChatAccessGateProps = {
  title: string;
  description: string;
};

export function ChatAccessGate({ title, description }: ChatAccessGateProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f7f3ee] px-4 py-12 text-white">
      <div className="w-full max-w-xl rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-5 shadow-[0_24px_70px_rgba(15,23,42,0.08)] md:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#f1d9cf] bg-[#fff4ef] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ad4f37]">
          <ShieldCheck className="h-4 w-4" />
          Sign in first
        </div>
        <h1 className="mt-6 font-heading text-xl font-semibold tracking-tight text-white font-medium md:text-lg">{title}</h1>
        <p className="mt-4 text-sm leading-7 text-muted">{description}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/account"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-pink hover:bg-brand-pink/80 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-pink/80"
          >
            Open account
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-glass-border bg-glass backdrop-blur-xl px-6 py-3 text-sm font-semibold text-white transition hover:bg-white/10/5"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
