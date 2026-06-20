"use client";

import { ArrowRight, ShieldCheck } from "lucide-react";
import Link from "next/link";

type ChatAccessGateProps = {
  title: string;
  description: string;
};

export function ChatAccessGate({ title, description }: ChatAccessGateProps) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-12 text-foreground">
      <div className="w-full max-w-xl rounded-lg border border-border bg-surface-1 p-6 shadow-[0_18px_55px_rgba(20,32,38,0.09)] md:p-9">
        <div className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm font-semibold text-primary">
          <ShieldCheck className="h-4 w-4" />
          Access restricted
        </div>
        <h1 className="mt-6 font-heading text-2xl font-semibold text-foreground">{title}</h1>
        <p className="mt-4 text-sm leading-7 text-muted">{description}</p>
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/account"
            className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-3 text-sm font-semibold text-white transition hover:bg-[var(--primary-strong)]"
          >
            Open account
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/"
            className="focus-ring inline-flex items-center justify-center rounded-md border border-border bg-background px-6 py-3 text-sm font-semibold text-foreground transition hover:border-primary/35"
          >
            Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
