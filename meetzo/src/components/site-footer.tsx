import { ArrowUpRight, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { BrandLogo } from "@/components/brand-logo";
import { policyNav, siteConfig } from "@/lib/site";

const productLinks = [
  { href: "/chat", label: "Chat hub" },
  { href: "/chat/text", label: "Text chat" },
  { href: "/chat/video", label: "Video chat" },
  { href: "/account/identity", label: "Identity" },
  { href: "/account/membership", label: "Premium" },
] as const;

const trustLinks = [
  { href: "/safety", label: "Safety center" },
  { href: "/trust-center", label: "Trust center" },
  { href: "/community-guidelines", label: "Guidelines" },
  { href: "/data-requests", label: "Data requests" },
] as const;

function FooterLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="group inline-flex w-fit items-center gap-1 text-sm text-muted transition hover:text-foreground">
      {label}
      <ArrowUpRight className="h-3.5 w-3.5 opacity-0 transition group-hover:opacity-100" />
    </Link>
  );
}

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface-1">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-14">
        <div className="grid gap-10 lg:grid-cols-[1.25fr_0.7fr_0.7fr_0.9fr]">
          <div>
            <BrandLogo markClassName="h-10 w-10" titleClassName="text-xl" />
            <p className="mt-5 max-w-md text-sm leading-7 text-muted">
              Account-based text and video chat for adults, with optional identity verification, premium filters,
              reporting, and policy pages that match the product flow.
            </p>
            <div className="mt-6 grid gap-3 text-sm">
              <a href={`mailto:${siteConfig.supportEmail}`} className="group inline-flex items-center gap-3 text-muted transition hover:text-foreground">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface-2 text-primary">
                  <Mail className="h-4 w-4" />
                </span>
                {siteConfig.supportEmail}
              </a>
              <a href={`mailto:${siteConfig.abuseEmail}`} className="group inline-flex items-center gap-3 text-muted transition hover:text-foreground">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface-2 text-accent">
                  <ShieldCheck className="h-4 w-4" />
                </span>
                {siteConfig.abuseEmail}
              </a>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Product</h2>
            <div className="mt-4 flex flex-col gap-3">
              {productLinks.map((link) => (
                <FooterLink key={link.href} {...link} />
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Policies</h2>
            <div className="mt-4 flex flex-col gap-3">
              {policyNav.slice(0, 6).map((link) => (
                <FooterLink key={link.href} {...link} />
              ))}
            </div>
          </div>

          <div>
            <h2 className="text-sm font-semibold text-foreground">Trust</h2>
            <div className="mt-4 grid gap-2">
              {trustLinks.map((link) => (
                <Link
                  key={link.href}
                  href={link.href}
                  className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm font-medium text-muted transition hover:border-primary/30 hover:bg-surface-1 hover:text-foreground"
                >
                  {link.label}
                </Link>
              ))}
            </div>
            <p className="mt-5 rounded-md border border-border bg-background p-4 text-xs leading-6 text-muted">
              Adults only. Keep personal, financial, and sensitive contact details out of stranger conversations.
            </p>
          </div>
        </div>

        <div className="mt-10 flex flex-col gap-4 border-t border-border pt-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            &copy; {new Date().getFullYear()} Meetzo. Policy update: {siteConfig.legalLastUpdated}.
          </p>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Link href="/privacy" className="transition hover:text-foreground">
              Privacy
            </Link>
            <Link href="/terms" className="transition hover:text-foreground">
              Terms
            </Link>
            <Link href="/billing-policy" className="transition hover:text-foreground">
              Billing
            </Link>
            <Link href="/cookies" className="transition hover:text-foreground">
              Cookies
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
