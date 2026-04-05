import { Suspense, type ReactNode } from "react";

import { SiteHeader } from "@/components/site-header";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="min-h-[calc(100dvh-3.5rem)] pt-14 sm:min-h-[calc(100dvh-4rem)] sm:pt-16">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-3 py-4 sm:px-6 sm:py-8" style={{ zoom: 0.78 }}>
              <div className="border border-glass-border bg-glass backdrop-blur-xl px-5 py-6 text-sm text-muted shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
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
