import Link from "next/link";

import { BrandLogo } from "@/components/brand-logo";
import { policyNav, siteConfig } from "@/lib/site";

const productLinks = [
  { href: "/account", label: "Account" },
  { href: "/chat/text", label: "Text chat" },
  { href: "/chat/video", label: "Video chat" },
  { href: "/account/identity", label: "Identity verification" },
] as const;

const trustLinks = [
  { href: "/safety", label: "Safety center" },
  { href: "/trust-center", label: "Trust center" },
  { href: "/data-requests", label: "Data requests" },
  { href: "/accessibility", label: "Accessibility" },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-black/10 bg-white">
      <div className="mx-auto max-w-7xl px-6 py-16">
        <div className="grid gap-10 lg:grid-cols-[1.35fr_0.8fr_0.95fr_1fr]">
          <div className="space-y-4">
            <BrandLogo markClassName="h-12 w-12" titleClassName="text-3xl" taglineClassName="tracking-[0.2em]" />
            <p className="max-w-md text-sm leading-7 text-slate-600">
              Account-based random chat with separate text and video lanes, optional identity verification, and a
              cleaner trust workflow for adults.
            </p>
            <div className="space-y-2 text-sm text-slate-600">
              <p>
                General support:{" "}
                <a className="text-slate-950 transition-colors hover:text-[#ab5a3c]" href={`mailto:${siteConfig.supportEmail}`}>
                  {siteConfig.supportEmail}
                </a>
              </p>
              <p>
                Privacy requests:{" "}
                <a className="text-slate-950 transition-colors hover:text-[#ab5a3c]" href={`mailto:${siteConfig.privacyEmail}`}>
                  {siteConfig.privacyEmail}
                </a>
              </p>
              <p>
                Safety and abuse reports:{" "}
                <a className="text-slate-950 transition-colors hover:text-[#ab5a3c]" href={`mailto:${siteConfig.abuseEmail}`}>
                  {siteConfig.abuseEmail}
                </a>
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">Product</h2>
            <div className="flex flex-col gap-3 text-sm text-slate-600">
              {productLinks.map((link) => (
                <Link key={link.href} href={link.href} className="transition-colors hover:text-slate-950">
                  {link.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">Policies</h2>
            <div className="flex flex-col gap-3 text-sm text-slate-600">
              {policyNav.map((link) => (
                <Link key={link.href} href={link.href} className="transition-colors hover:text-slate-950">
                  {link.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-[0.18em] text-slate-400">Trust</h2>
            <div className="flex flex-col gap-3 text-sm text-slate-600">
              {trustLinks.map((link) => (
                <Link key={link.href} href={link.href} className="transition-colors hover:text-slate-950">
                  {link.label}
                </Link>
              ))}
            </div>
            <p className="border border-black/10 bg-[#faf8f5] px-4 py-4 text-sm leading-6 text-slate-600">
              Meetzo is for adults only. Verified status reduces impersonation risk, but you should still protect your
              boundaries and never share private financial or contact information.
            </p>
            <p className="border border-[#ecd4ca] bg-[#fff6f1] px-4 py-4 text-sm leading-6 text-[#7b4a38]">
              Gender filters are based on self-selected profile data. Meetzo does not use facial analysis to determine
              or validate anyone&apos;s gender identity.
            </p>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-black/10 pt-6 text-sm text-slate-500 md:flex-row md:items-center md:justify-between">
          <p>
            Copyright {new Date().getFullYear()} Meetzo. All rights reserved. Last policy update:{" "}
            {siteConfig.legalLastUpdated}.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacy" className="transition-colors hover:text-slate-950">
              Privacy
            </Link>
            <Link href="/terms" className="transition-colors hover:text-slate-950">
              Terms
            </Link>
            <Link href="/community-guidelines" className="transition-colors hover:text-slate-950">
              Guidelines
            </Link>
            <Link href="/trust-center" className="transition-colors hover:text-slate-950">
              Trust
            </Link>
            <Link href="/accessibility" className="transition-colors hover:text-slate-950">
              Accessibility
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
