import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-playfair",
  display: "swap",
});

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
  description: "Real accounts, honest ranking: your filters decide who is eligible, profiles are scored on mutual intent, and chat is end-to-end encrypted. Twenty languages.",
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
    <html lang="en" className={`${inter.variable} ${playfair.variable} h-full w-full overflow-hidden`}>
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
