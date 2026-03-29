"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";

type ChatAccessGateProps = {
  title: string;
  description: string;
};

export function ChatAccessGate({ title, description }: ChatAccessGateProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-[#f7f3ee] px-4 py-12 text-slate-900">
      <div className="w-full max-w-2xl rounded-[2rem] border border-black/10 bg-white p-8 shadow-[0_30px_80px_rgba(15,23,42,0.08)] md:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#f1d9cf] bg-[#fff4ef] px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#ad4f37]">
          <ShieldCheck className="h-4 w-4" />
          Verified access required
        </div>
        <h1 className="mt-6 font-heading text-3xl font-semibold tracking-tight text-slate-950 md:text-4xl">{title}</h1>
        <p className="mt-4 text-base leading-7 text-slate-600">{description}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/account"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
          >
            Open account
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-black/10 bg-white px-6 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
