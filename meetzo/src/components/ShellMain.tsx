"use client";

import { usePathname } from "@/i18n/navigation";

/**
 * Page shell <main> wrapper. Normal routes sit below the fixed site navbar
 * (pt-16) and above the mobile bottom nav (pb-16); console surfaces like
 * /admin own their full-screen layout, so both offsets are skipped there.
 */
export default function ShellMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <main className={`flex-1 flex flex-col min-h-0 relative ${isAdmin ? "" : "pt-16 pb-16 lg:pb-0"}`}>
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">{children}</div>
    </main>
  );
}
