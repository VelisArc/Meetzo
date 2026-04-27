import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import { AuthProvider } from "@/components/auth-provider";
import { siteConfig } from "@/lib/site";
import { ToastProvider } from "@/components/toast";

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
    "verified random chat",
    "adult random chat",
    "random video call",
    "verified stranger chat",
    "safe stranger chat",
    "text chat",
    "video chat",
    "identity verification",
    "verified chat",
    "online chat for adults",
    "safety-focused chat",
    "random text chat",
    "random video chat",
    "anonymous chat",
    "secure video chat",
    "face verification",
    "adult chat platform",
    "safe online dating",
    "verified profiles",
    "private video call",
    "random stranger chat",
    "omegle alternative",
    "chatroulette alternative",
    "meet new people online",
    "premium random chat",
    "real people chat app",
    "identity checked chat",
    "safe online conversation platform",
  ],
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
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
        alt: `${siteConfig.name} - Verified Random Chat Platform`,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.title,
    description: siteConfig.description,
    images: [`${siteConfig.url}/twitter-image.png`],
    creator: "@meetzo",
  },
  icons: {
    icon: "/brand/meetzo-mark.png",
    shortcut: "/brand/meetzo-mark.png",
    apple: "/brand/meetzo-mark.png",
  },
  alternates: {
    canonical: siteConfig.url,
    languages: {
      'en-US': siteConfig.url,
    },
  },
  category: "social networking",
  classification: "Online Chat Platform",
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  verification: {
    google: "your-google-verification-code",
  },
};

export const viewport: Viewport = {
  themeColor: "#fafafa",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: siteConfig.name,
  url: siteConfig.url,
  description: siteConfig.description,
};

const organizationData = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: siteConfig.name,
  url: siteConfig.url,
  logo: `${siteConfig.url}/brand/meetzo-mark.png`,
  sameAs: [
    "https://twitter.com/meetzo",
    "https://facebook.com/meetzo",
    "https://instagram.com/meetzo",
  ],
  contactPoint: {
    "@type": "ContactPoint",
    email: siteConfig.supportEmail,
    contactType: "customer support",
    availableLanguage: ["English"],
  },
  knowsAbout: [
    "random chat",
    "video chat",
    "text chat",
    "identity verification",
    "online safety",
    "privacy-focused chat",
  ],
};

const softwareAppData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: siteConfig.name,
  applicationCategory: "SocialNetworkingApplication",
  operatingSystem: "Web",
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
  },
  aggregateRating: {
    "@type": "AggregateRating",
    ratingValue: "4.5",
    ratingCount: "1000",
  },
  featureList: [
    "Account-based text chat",
    "Account-based video chat",
    "Optional identity verification",
    "Premium gender filters",
    "Verified and pending lanes",
    "Moderation and reporting controls",
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${outfit.variable} antialiased`}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationData).replace(/</g, '\\u003c') }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(softwareAppData).replace(/</g, '\\u003c') }}
        />
      </head>
      <body className="min-h-screen overflow-x-hidden font-sans selection:bg-primary/20 selection:text-primary bg-background text-foreground">
        <AuthProvider>
          {children}
          <ToastProvider />
        </AuthProvider>
      </body>
    </html>
  );
}
