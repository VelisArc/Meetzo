"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ArrowRight, Heart } from "lucide-react";

const KNOWN_ROUTES = [
  "accessibility", "activity", "admin", "ai-coach", "api-gateway", "appeal", "auth",
  "calls", "capsules", "chat", "child-safety", "coach", "communities", "cookies",
  "couple", "data-deletion", "dates", "debrief", "download", "ecosystem", "ecosystem-demo",
  "events", "gamification", "group-chats", "guidelines", "integrations", "loyalty",
  "marketplace", "matches", "meetups", "moments", "notifications", "premium", "privacy",
  "profile", "profile-optimizer", "purchases", "questions", "referral", "refund",
  "relationship", "safety", "saved", "search", "settings", "social-proof", "support",
  "terms", "virtual-events", "wallet", "welcome", "wellness",
];

type NotFoundCopy = {
  title: string;
  description: string;
  discover: string;
};

export default function NotFound({ copy }: { copy: NotFoundCopy }) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const path = window.location.pathname.replace(/^\/+/, "");
    const firstSegment = path.split("/")[0];

    // If the path starts with a known route missing locale prefix, redirect to /en/<path>
    if (KNOWN_ROUTES.includes(firstSegment)) {
      window.location.replace(`/en/${path}${window.location.search}${window.location.hash}`);
    }
  }, []);

  return (
    <main className="page-enter relative isolate grid min-h-dvh place-items-center overflow-hidden bg-surface-muted px-5 py-16 text-primary">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-80 bg-[radial-gradient(ellipse_at_top,rgba(212,175,55,0.14),transparent_68%)]"
      />
      <section className="w-full max-w-xl rounded-[2rem] border border-primary/10 bg-white px-7 py-10 text-center shadow-xl shadow-black/[0.045] sm:px-12 sm:py-14">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-accent/10 text-accent">
          <Heart aria-hidden="true" size={24} strokeWidth={1.7} />
        </div>
        <p aria-hidden="true" className="mt-6 font-serif text-7xl tracking-[-0.08em] text-primary/[0.12] sm:text-8xl">
          404
        </p>
        <div aria-hidden="true" className="mx-auto mt-2 h-px w-12 bg-accent" />
        <h1 className="mt-7 font-serif text-2xl tracking-tight sm:text-3xl">{copy.title}</h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-7 text-primary-muted">
          {copy.description}
        </p>
        <Link
          href="/en/welcome"
          className="btn-gold-overlay group mt-8 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-white shadow-md shadow-black/10 transition-[background-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:bg-primary/90 hover:shadow-lg"
        >
          <span>{copy.discover}</span>
          <ArrowRight aria-hidden="true" size={16} className="transition-transform duration-200 group-hover:translate-x-1" />
        </Link>
      </section>
    </main>
  );
}

