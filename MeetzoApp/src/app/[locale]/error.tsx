"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { RotateCcw, Home, AlertTriangle } from "lucide-react";

/**
 * Global error boundary — catches unhandled errors in any page component.
 * Renders a branded error page with retry and navigation options.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("error");

  useEffect(() => {
    // Log error to console in development, and to any future error tracking
    // service (e.g., Sentry) in production.
    console.error("[Meetzo Error Boundary]", error);
  }, [error]);

  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center space-y-8">
        {/* Error Icon */}
        <div className="flex justify-center">
          <div className="w-20 h-20 border border-primary/10 flex items-center justify-center bg-surface-muted/50">
            <AlertTriangle className="w-10 h-10 text-primary-muted" strokeWidth={1} />
          </div>
        </div>

        {/* Error Message */}
        <div className="space-y-3">
          <h1 className="font-serif text-2xl tracking-tight text-primary">
            {t("title", { defaultMessage: "Something went wrong" })}
          </h1>
          <p className="text-sm text-primary-muted leading-relaxed max-w-sm mx-auto">
            {t("description", {
              defaultMessage:
                "An unexpected error occurred. Please try again or return to the home page.",
            })}
          </p>
          {process.env.NODE_ENV === "development" && error?.message && (
            <div className="mt-4 p-3 bg-red-50 border border-red-200 text-left">
              <p className="text-xs font-mono text-red-700 break-all">{error.message}</p>
              {error.digest && (
                <p className="text-xs font-mono text-red-500 mt-1">Digest: {error.digest}</p>
              )}
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={reset}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-primary text-accent-foreground text-sm font-medium tracking-wide uppercase hover:bg-primary/90 transition-colors btn-gold-overlay"
          >
            <RotateCcw className="w-4 h-4" />
            {t("retry", { defaultMessage: "Try Again" })}
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 border border-primary/15 text-primary text-sm font-medium tracking-wide uppercase hover:bg-surface-muted transition-colors"
          >
            <Home className="w-4 h-4" />
            {t("home", { defaultMessage: "Go Home" })}
          </Link>
        </div>

        {/* Footer text */}
        <p className="text-[10px] uppercase tracking-[0.2em] text-primary-muted/60">
          Meetzo
        </p>
      </div>
    </div>
  );
}
