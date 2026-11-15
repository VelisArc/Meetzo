import type { Metadata, Viewport } from "next";
import "./globals.css";
// Self-hosted copies of the same font files the web app ships. Importing
// next/font/google made every APK build depend on fonts.googleapis.com being
// reachable; a blocked or rate-limited response failed the whole build. The
// fonts themselves never change without a new content-hashed filename.
import "./fonts.css";

export const viewport: Viewport = {
  themeColor: "#171924",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Meetzo — Find Your Match & Meaningful Connections",
    template: "%s | Meetzo",
  },
  description: "Real accounts, honest ranking: your filters decide who is eligible, profiles are scored on mutual intent, and chat messages are stored on Meetzo servers and sent over HTTPS. Twenty languages.",
  applicationName: "Meetzo",
  icons: {
    icon: "/icon.png",
    apple: "/apple-icon.png",
  },
  manifest: "/manifest.webmanifest",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full w-full overflow-hidden">
      <body className="antialiased overscroll-none overflow-hidden h-[100dvh] h-full w-full flex flex-col bg-surface m-0 p-0">
        {/* Architectural 4-column visible grid lines */}
        <div className="fixed inset-0 pointer-events-none z-0 hidden lg:block" aria-hidden="true">
          <div className="max-w-[1600px] mx-auto h-full flex justify-between px-16">
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
            <div className="w-px h-full bg-[#1A1A1A]/5" />
          </div>
        </div>
        {children}
      </body>
    </html>
  );
}
