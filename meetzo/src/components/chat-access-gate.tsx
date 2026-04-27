"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";

type ChatAccessGateProps = {
  title: string;
  description: string;
};

export function ChatAccessGate({ title, description }: ChatAccessGateProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-xl rounded-[2rem] border border-border bg-surface-1 backdrop-blur-xl p-5 shadow-[0_24px_70px_rgba(15,23,42,0.08)] md:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
          <ShieldCheck className="h-4 w-4" />
          Sign in first
        </div>
        <h1 className="mt-6 font-heading text-xl font-semibold tracking-tight text-foreground font-medium md:text-lg">{title}</h1>
        <p className="mt-4 text-sm leading-7 text-muted">{description}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/account"
            className="inline-flex items-center justify-center gap-2 rounded-full bg-primary hover:bg-primary/90 px-6 py-3 text-sm font-semibold text-white transition hover:shadow-lg hover:shadow-primary/25"
          >
            Open account
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-border bg-surface-2 px-6 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-3"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
