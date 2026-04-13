import Link from "next/link";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { BrandLogo } from "@/components/brand-logo";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function VerificationLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-glass-border bg-glass backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-3 sm:h-16 sm:px-5">
          <Link href="/">
            <BrandLogo
              markClassName="h-10 w-10"
              titleClassName="text-lg"
              taglineClassName="block tracking-[0.22em]"
              taglineText="Private verification"
            />
          </Link>

          <Link href="/account/identity" className="rounded-full border border-glass-border bg-surface-1 px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-2">
            Account
          </Link>
        </div>
      </header>

      <main>
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-3 py-5 sm:px-5 lg:px-6 lg:py-6">
              <div className="border border-glass-border bg-glass backdrop-blur-xl px-5 py-6 text-sm text-muted shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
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
