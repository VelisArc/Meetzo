import { Suspense, type ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="min-h-[calc(100dvh-3.5rem)] pt-14 sm:min-h-[calc(100dvh-4rem)] sm:pt-16">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-8">
              <div className="rounded-lg border border-border bg-surface-1 px-5 py-6 text-sm text-muted shadow-[0_18px_50px_rgba(20,32,38,0.08)]">
                Loading workspace...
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
