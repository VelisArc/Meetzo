import { Suspense, type ReactNode } from "react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="pt-16">
        <Suspense
          fallback={
            <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
              <div className="border border-black/10 bg-white px-5 py-6 text-sm text-slate-600 shadow-[0_18px_50px_rgba(15,23,42,0.05)]">
                Loading workspace...
              </div>
            </div>
          }
        >
          {children}
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
