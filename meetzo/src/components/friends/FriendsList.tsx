"use client";

import { MessageSquare, ShieldCheck, UserPlus } from "lucide-react";
import Link from "next/link";

export default function FriendsList() {
  return (
    <section className="w-full rounded-lg border border-border bg-surface-1 p-5 shadow-[0_18px_50px_rgba(20,32,38,0.08)] sm:p-6">
      <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-sm font-semibold text-primary">Saved connections</p>
          <h2 className="mt-2 font-heading text-xl font-semibold text-foreground">No saved contacts yet.</h2>
          <p className="mt-3 text-sm leading-7 text-muted">
            Meetzo currently focuses on live text and video matching. This panel stays empty until saved connections are enabled.
          </p>
        </div>
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-surface-2 text-primary">
          <UserPlus className="h-5 w-5" />
        </div>
      </div>

      <div className="mt-5 grid gap-3">
        <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-3 text-sm text-muted">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Accounts, reports, and premium state are handled from the account workspace.
        </div>
        <Link
          href="/chat/text"
          className="focus-ring inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--primary-strong)]"
        >
          Start text chat
          <MessageSquare className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
