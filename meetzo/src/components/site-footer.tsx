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
] as const;

export function SiteFooter() {
  return (
    <footer className="border-t border-glass-border bg-background pt-24 pb-12 relative overflow-hidden">
      {/* Background aesthetic blobs */}
      <div className="absolute top-0 right-0 w-[600px] h-[600px] bg-brand-violet/10 blur-[120px] rounded-full pointer-events-none -z-10 translate-x-1/3 -translate-y-1/3 opacity-70" />
      <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-brand-pink/10 blur-[120px] rounded-full pointer-events-none -z-10 -translate-x-1/3 translate-y-1/3 opacity-70" />

      <div className="mx-auto max-w-7xl px-6 relative z-10">
        <div className="grid gap-12 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1.2fr]">
          {/* Brand Column */}
          <div className="space-y-6">
            <BrandLogo markClassName="h-12 w-12" titleClassName="text-3xl" taglineClassName="tracking-[0.2em]" />
            <p className="max-w-md text-sm leading-7 text-muted font-medium">
              Account-based random chat re-engineered. Experience separate text and video lanes, optional robust identity verification, and a completely transparent trust workflow designed exclusively for adults.
            </p>
            <div className="space-y-4 pt-4">
              <a href={`mailto:${siteConfig.supportEmail}`} className="flex items-center gap-3 text-sm text-muted transition-colors hover:text-brand-pink group font-semibold">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-glass border border-glass-border group-hover:border-brand-pink/50 group-hover:bg-brand-pink/10 group-hover:shadow-[0_0_15px_rgba(247,37,133,0.3)] transition-all">
                  <Mail className="h-4 w-4" />
                </div>
                <span>{siteConfig.supportEmail}</span>
              </a>
              <a href={`mailto:${siteConfig.abuseEmail}`} className="flex items-center gap-3 text-sm text-muted transition-colors hover:text-brand-violet group font-semibold">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-glass border border-glass-border group-hover:border-brand-violet/50 group-hover:bg-brand-violet/10 group-hover:shadow-[0_0_15px_rgba(124,58,237,0.3)] transition-all">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <span>{siteConfig.abuseEmail}</span>
              </a>
            </div>
          </div>

          {/* Product Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-white">Product</h2>
            <div className="flex flex-col gap-4 text-sm font-medium text-muted">
              {productLinks.map((link) => (
                <Link key={link.href} href={link.href} className="w-fit transition-colors hover:text-white flex items-center gap-1 group">
                  {link.label}
                  <span className="opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0">
                    <ArrowUpRight className="h-3 w-3 text-brand-pink" />
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Policy Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-white">Policies</h2>
            <div className="flex flex-col gap-4 text-sm font-medium text-muted">
              {policyNav.map((link) => (
                <Link key={link.href} href={link.href} className="w-fit transition-colors hover:text-white flex items-center gap-1 group">
                  {link.label}
                  <span className="opacity-0 -translate-x-2 transition-all group-hover:opacity-100 group-hover:translate-x-0">
                    <ArrowUpRight className="h-3 w-3 text-brand-cyan" />
                  </span>
                </Link>
              ))}
            </div>
          </div>

          {/* Trust Banner Links */}
          <div className="space-y-6">
            <h2 className="text-xs font-bold uppercase tracking-[0.2em] text-white">Trust Ecosystem</h2>
            <div className="flex flex-wrap gap-2 text-sm text-muted font-medium">
              {trustLinks.map((link) => (
                <Link key={link.href} href={link.href} className="rounded-full border border-glass-border bg-glass px-4 py-2 transition-all hover:bg-glass-strong hover:text-white hover:border-white/30 hover:shadow-[0_4px_20px_rgba(255,255,255,0.05)]">
                  {link.label}
                </Link>
              ))}
            </div>
            
            <div className="mt-8 flex flex-col gap-4">
              <div className="rounded-2xl border border-glass-border bg-glass p-5 backdrop-blur-md relative overflow-hidden group hover:border-brand-violet/30 transition-colors">
                <div className="absolute top-0 left-0 w-1 h-full bg-brand-violet transition-all group-hover:w-1.5" />
                <p className="text-xs leading-relaxed text-muted font-medium">
                  <strong className="text-white drop-shadow">Adults Only.</strong> Verified status significantly reduces risk, but prioritize personal boundaries. Never share private financial or sensitive contact data.
                </p>
              </div>
              <div className="rounded-2xl border border-glass-border bg-glass p-5 backdrop-blur-md relative overflow-hidden group hover:border-brand-cyan/30 transition-colors">
                <div className="absolute top-0 left-0 w-1 h-full bg-brand-cyan transition-all group-hover:w-1.5" />
                <p className="text-xs leading-relaxed text-muted font-medium">
                  <strong className="text-white drop-shadow">Self-Identified.</strong> Gender filters rely completely on your self-selected profile data. We never use arbitrary facial analysis to determine identity.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-20 flex flex-col gap-6 border-t border-glass-border pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-muted">
            &copy; {new Date().getFullYear()} Meetzo Network. <span className="hidden sm:inline text-glass-border mx-2">|</span> <span className="block sm:inline mt-1 sm:mt-0 font-medium text-white/50">Policy update: {siteConfig.legalLastUpdated}</span>
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm font-semibold text-muted">
            <Link href="/privacy" className="transition-colors hover:text-white">Privacy</Link>
            <Link href="/terms" className="transition-colors hover:text-white">Terms</Link>
            <Link href="/community-guidelines" className="transition-colors hover:text-white">Guidelines</Link>
            <Link href="/trust-center" className="transition-colors hover:text-white">Trust</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
