import { Search } from "lucide-react";
import { Link } from "@/i18n/navigation";

/**
 * Custom 404 page — branded "not found" page matching the luxury design system.
 */
export default function NotFound() {
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center space-y-8">
        {/* 404 Display */}
        <div className="space-y-2">
          <p className="font-serif text-8xl tracking-tighter text-primary/10">404</p>
          <div className="w-12 h-px bg-accent mx-auto" />
        </div>

        {/* Message */}
        <div className="space-y-3">
          <h1 className="font-serif text-2xl tracking-tight text-primary">
            Page Not Found
          </h1>
          <p className="text-sm text-primary-muted leading-relaxed max-w-sm mx-auto">
            The page you&apos;re looking for doesn&apos;t exist or has been moved.
            Let&apos;s get you back on track.
          </p>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-primary text-accent-foreground text-sm font-medium tracking-wide uppercase hover:bg-primary/90 transition-colors btn-gold-overlay"
          >
            <Search className="w-4 h-4" />
            Discover People
          </Link>
        </div>

        {/* Suggestions */}
        <div className="pt-4 border-t border-primary/5">
          <p className="text-[10px] uppercase tracking-[0.2em] text-primary-muted/60 mb-4">
            Popular Pages
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            {[
              { label: "Discover", href: "/" },
              { label: "Matches", href: "/matches" },
              { label: "Premium", href: "/premium" },
              { label: "Profile", href: "/profile" },
            ].map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="text-xs text-primary-muted hover:text-primary border border-primary/10 px-3 py-1.5 hover:border-primary/20 transition-colors"
              >
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
