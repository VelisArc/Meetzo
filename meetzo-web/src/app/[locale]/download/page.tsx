"use client";

import { useEffect } from "react";
import { ArrowRight, Download, Smartphone, Sparkles } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { PLAY_STORE_URL } from "@/lib/appLinks";

export default function DownloadAppPage() {
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.location.replace(PLAY_STORE_URL);
    }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <main className="mx-auto flex min-h-[75vh] max-w-lg flex-col items-center justify-center px-5 py-12 text-center">
      <div className="w-full rounded-3xl border border-black/[0.08] bg-white p-8 shadow-sm">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-primary text-white">
          <Smartphone size={28} />
        </div>
        <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-amber-800">
          <Sparkles size={12} /> Meetzo for Android
        </p>
        <h1 className="mt-3 font-serif text-3xl text-primary">Get Meetzo on Google Play</h1>
        <p className="mt-2 text-sm leading-relaxed text-primary-muted">
          Redirecting you to the official Meetzo Android app on Google Play Store.
        </p>
        <a
          href={PLAY_STORE_URL}
          rel="noopener noreferrer"
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-primary/90"
        >
          <Download size={17} />
          Download on Google Play
          <ArrowRight size={15} />
        </a>
        <div className="mt-4">
          <Link href="/" className="text-xs font-medium text-primary-muted hover:text-primary">
            Continue on Meetzo Web
          </Link>
        </div>
      </div>
    </main>
  );
}
