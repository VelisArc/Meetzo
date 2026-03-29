import Link from "next/link";
import { Zap } from "lucide-react";
import type { Metadata } from "next";

import { VerificationRunner } from "@/components/verification-runner";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

type VerificationPageProps = {
  params: Promise<{
    sessionId: string;
  }>;
};

export default async function VerificationPage({ params }: VerificationPageProps) {
  const { sessionId } = await params;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-black/10 bg-white/90 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-950 text-white">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <span className="block font-heading text-lg font-semibold tracking-tight text-slate-950">Meetzo</span>
              <span className="block text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">
                Private verification
              </span>
            </div>
          </Link>

          <Link
            href="/account"
            className="rounded-full border border-black/10 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
          >
            Back to account
          </Link>
        </div>
      </header>

      <main className="py-2">
        <VerificationRunner sessionId={sessionId} />
      </main>
    </div>
  );
}
