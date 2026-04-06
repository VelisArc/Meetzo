import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import { AuthProvider } from "@/components/auth-provider";
import { siteConfig } from "@/lib/site";

import "./globals.css";

const inter = localFont({
  src: [
    {
      path: "./fonts/inter-latin.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/inter-latin-ext.woff2",
      weight: "100 900",
      style: "normal",
    },
  ],
  display: "swap",
  fallback: ["Segoe UI", "system-ui", "sans-serif"],
  variable: "--font-inter",
});

const outfit = localFont({
  src: [
    {
      path: "./fonts/outfit-latin.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "./fonts/outfit-latin-ext.woff2",
      weight: "100 900",
      style: "normal",
    },
  ],
  display: "swap",
  fallback: ["Trebuchet MS", "Segoe UI", "sans-serif"],
  variable: "--font-outfit",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: siteConfig.title,
    template: `%s | ${siteConfig.name}`,
  },
  description: siteConfig.description,
  applicationName: siteConfig.name,
  authors: [{ name: siteConfig.name }],
  creator: siteConfig.name,
  publisher: siteConfig.name,
  referrer: "origin-when-cross-origin",
  keywords: [
    "account based random chat",
    "text chat",
    "video chat",
    "identity verification",
    "verified chat",
    "online chat for adults",
    "safety-focused chat",
    "random text chat",
    "random video chat",
  ],
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: siteConfig.title,
    description: siteConfig.description,
    url: siteConfig.url,
    siteName: siteConfig.name,
    locale: "en_US",
    type: "website",
    images: [
      {
        url: `${siteConfig.url}/opengraph-image.png`,
        width: 1200,
        height: 630,
        alt: `${siteConfig.name} preview`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.title,
    description: siteConfig.description,
    images: [`${siteConfig.url}/twitter-image.png`],
  },
  icons: {
    icon: "/brand/meetzo-mark.png",
    shortcut: "/brand/meetzo-mark.png",
    apple: "/brand/meetzo-mark.png",
  },
  alternates: {
    canonical: siteConfig.url,
  },
  category: "social networking",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0f",
  colorScheme: "dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} antialiased`}>
      <body className="min-h-screen overflow-x-hidden font-sans selection:bg-brand-violet/40 selection:text-white bg-background text-foreground">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
