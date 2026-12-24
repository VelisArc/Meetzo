"use client";

import { usePathname } from "@/i18n/navigation";
import AnnouncementBanner from "@/components/AnnouncementBanner";

/**
 * Page shell <main> wrapper. Normal routes sit below the fixed site navbar
 * (pt-16) and above the mobile bottom nav (pb-16); console surfaces like
 * /admin own their full-screen layout (fixed header + one independently
 * scrolling content area), so the shell offsets and the outer scroll
 * container are both skipped there — no nested scrollbars, no scroll-away
 * chrome.
 */
export default function ShellMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAuth = pathname === "/auth" || pathname.startsWith("/auth/");
  if (isAdmin) {
    return (
      <div key={pathname} className="admin-fade relative flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
    );
  }
  if (isAuth) {
    return (
      <main className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {children}
      </main>
    );
  }
  return (
    <main className="relative flex min-h-0 min-w-0 flex-1 flex-col pt-16 pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
      <div key={pathname} className="page-enter flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overflow-x-clip">
        <AnnouncementBanner />
        {children}
      </div>
    </main>
  );
}
