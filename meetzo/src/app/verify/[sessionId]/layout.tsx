import Link from "next/link";
import { Zap } from "lucide-react";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function VerificationLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-black/10 bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:h-16 sm:px-5">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center bg-slate-950 text-white">
              <Zap className="h-4 w-4" />
            </div>
            <div>
              <span className="block font-heading text-lg font-semibold tracking-tight text-slate-950">Meetzo</span>
              <span className="block text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">Private verification</span>
            </div>
          </Link>

          <Link href="/account/identity" className="border border-black/10 bg-[#f6f4ef] px-4 py-2 text-sm font-semibold text-slate-900">
            Account
          </Link>
        </div>
      </header>

      <main>
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-3 py-5 sm:px-5 lg:px-6 lg:py-6">
              <div className="border border-black/10 bg-white px-5 py-6 text-sm text-slate-600 shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
                Loading verification...
              </div>
            </div>
          }
        >
          {children}
        </Suspense>
      </main>
    </div>
  );
}
