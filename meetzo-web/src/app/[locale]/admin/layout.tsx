import type { Metadata } from "next";
import { AdminProvider } from "@/components/admin/AdminProvider";
import { AdminShell } from "@/components/admin/AdminShell";
import { ConfirmProvider } from "@/components/admin/confirm";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Admin pages are rendered client-side in static export.
// They load their data via API routes at runtime after auth.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AdminProvider>
      <ConfirmProvider>
        <AdminShell>{children}</AdminShell>
      </ConfirmProvider>
    </AdminProvider>
  );
}
