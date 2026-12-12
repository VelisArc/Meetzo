import type { Metadata, Viewport } from "next";
import { AdminProvider } from "@/components/admin/AdminProvider";
import { AdminShell } from "@/components/admin/AdminShell";
import { ConfirmProvider } from "@/components/admin/confirm";
import "./admin.css";

export const metadata: Metadata = {
  title: "Admin Console",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f4f6fa",
  maximumScale: 5,
  userScalable: true,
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
