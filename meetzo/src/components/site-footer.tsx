import Link from "next/link";
import { BrandLogo } from "@/components/brand-logo";
import { policyNav, siteConfig } from "@/lib/site";
import { ShieldCheck, Mail, ArrowUpRight } from "lucide-react";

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
  { href: "/billing-policy", label: "Billing policy" },
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-surface-1 pt-16 pb-8">
      <div className="mx-auto max-w-7xl px-6">
        <div className="grid gap-12 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1.2fr]">
          {/* Brand Column */}
          <div className="space-y-6">
            <BrandLogo markClassName="h-12 w-12" titleClassName="text-2xl" taglineClassName="tracking-[0.2em]" />
            <p className="max-w-md text-sm leading-7 text-muted">
              Account-based random chat re-engineered. Experience separate text and video lanes, 
              optional robust identity verification, and a completely transparent trust workflow 
              designed exclusively for adults.
            </p>
            <div className="space-y-3 pt-2">
              <a 
                href={`mailto:${siteConfig.supportEmail}`} 
                className="flex items-center gap-3 text-sm text-muted transition-colors hover:text-primary group"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 border border-border group-hover:border-primary/30 transition-colors">
                  <Mail className="h-4 w-4" />
                </div>
                <span>{siteConfig.supportEmail}</span>
              </a>
              <a 
                href={`mailto:${siteConfig.abuseEmail}`} 
                className="flex items-center gap-3 text-sm text-muted transition-colors hover:text-primary group"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-2 border border-border group-hover:border-primary/30 transition-colors">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span>{siteConfig.abuseEmail}</span>
              </a>
            </div>
          </div>

          {/* Product Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">Product</h2>
            <div className="flex flex-col gap-3 text-sm text-muted">
              {productLinks.map((link) => (
                <Link 
                  key={link.href} 
                  href={link.href} 
                  className="w-fit transition-colors hover:text-foreground flex items-center gap-1 group"
                >
                  {link.label}
                  <span className="opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0">
                    <ArrowUpRight className="h-3 w-3 text-primary" />
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Policy Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">Policies</h2>
            <div className="flex flex-col gap-3 text-sm text-muted">
              {policyNav.map((link) => (
                <Link 
                  key={link.href} 
                  href={link.href} 
                  className="w-fit transition-colors hover:text-foreground flex items-center gap-1 group"
                >
                  {link.label}
                  <span className="opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0">
                    <ArrowUpRight className="h-3 w-3 text-secondary" />
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Trust Banner Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-foreground">Trust Ecosystem</h2>
            <div className="flex flex-wrap gap-2 text-sm text-muted">
              {trustLinks.map((link) => (
                <Link 
                  key={link.href} 
                  href={link.href} 
                  className="rounded-full border border-border bg-surface-2 px-4 py-2 transition-all hover:bg-surface-1 hover:text-foreground hover:border-primary/30"
                >
                  {link.label}
                </Link>
              ))}
            </div>
            
            <div className="mt-6 flex flex-col gap-3">
              <div className="rounded-xl border border-border bg-surface-2 p-4 relative overflow-hidden group hover:border-primary/20 transition-colors">
                <div className="absolute top-0 left-0 w-1 h-full bg-primary transition-all group-hover:w-1.5" />
                <p className="text-xs leading-relaxed text-muted">
                  <strong className="text-foreground">Adults Only.</strong> Verified status significantly 
                  reduces risk, but prioritize personal boundaries. Never share private financial or 
                  sensitive contact data.
                </p>
              </div>
              <div className="rounded-xl border border-border bg-surface-2 p-4 relative overflow-hidden group hover:border-secondary/20 transition-colors">
                <div className="absolute top-0 left-0 w-1 h-full bg-secondary transition-all group-hover:w-1.5" />
                <p className="text-xs leading-relaxed text-muted">
                  <strong className="text-foreground">Self-Identified.</strong> Gender filters rely 
                  completely on your self-selected profile data. We never use arbitrary facial analysis 
                  to determine identity.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-16 flex flex-col gap-6 border-t border-border pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">
            &copy; {new Date().getFullYear()} Meetzo Network. 
            <span className="hidden sm:inline text-border mx-2">|</span> 
            <span className="block sm:inline mt-1 sm:mt-0">Policy update: {siteConfig.legalLastUpdated}</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-muted">
            <Link href="/privacy" className="transition-colors hover:text-foreground">Privacy</Link>
            <Link href="/terms" className="transition-colors hover:text-foreground">Terms</Link>
            <Link href="/billing-policy" className="transition-colors hover:text-foreground">Billing policy</Link>
            <Link href="/community-guidelines" className="transition-colors hover:text-foreground">Guidelines</Link>
            <Link href="/trust-center" className="transition-colors hover:text-foreground">Trust</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
