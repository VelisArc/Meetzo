import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";

import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { siteConfig } from "@/lib/site";

export type LegalSection = {
  title: string;
  body?: string[];
  items?: string[];
  note?: string;
};

type LegalPageProps = {
  eyebrow: string;
  title: string;
  description: string;
  lastUpdated: string;
  sections: LegalSection[];
};

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function LegalPage({ eyebrow, title, description, lastUpdated, sections }: LegalPageProps) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-24 sm:px-6">
        <div className="grid gap-8 lg:grid-cols-[1.8fr_0.9fr]">
          <div className="space-y-6">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-4 py-2 text-sm text-muted transition hover:text-white font-medium"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to home
            </Link>

            <div className="rounded-[2rem] border border-glass-border bg-glass backdrop-blur-xl p-4 shadow-[0_28px_80px_rgba(15,23,42,0.06)] md:p-5">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-brand-cyan">{eyebrow}</p>
              <h1 className="mt-4 max-w-3xl font-heading text-[2rem] font-semibold tracking-tight text-white font-medium sm:text-[2.5rem] md:text-[2.9rem]">
                {title}
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-muted sm:text-base">{description}</p>
              <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-sm text-brand-cyan">
                <ShieldCheck className="h-4 w-4" />
                Last updated {lastUpdated}
              </div>
            </div>

            <div className="space-y-4">
              {sections.map((section) => {
                const id = slugify(section.title);

                return (
                  <section key={section.title} id={id} className="rounded-[1.75rem] border border-glass-border bg-glass backdrop-blur-xl p-5 shadow-[0_20px_60px_rgba(15,23,42,0.04)] md:p-4">
                    <h2 className="font-heading text-xl font-semibold text-white font-medium sm:text-lg">{section.title}</h2>

                    {section.body?.map((paragraph) => (
                      <p key={paragraph} className="mt-4 text-sm leading-7 text-muted">
                        {paragraph}
                      </p>
                    ))}

                    {section.items ? (
                      <ul className="mt-5 space-y-3 text-sm leading-7 text-muted">
                        {section.items.map((item) => (
                          <li key={item} className="flex gap-3">
                            <span className="mt-2 h-2 w-2 rounded-full bg-[#d06242]" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {section.note ? (
                      <div className="mt-5 rounded-2xl border border-brand-pink/30 bg-background px-4 py-4 text-sm leading-6 text-[#7b4a38]">
                        {section.note}
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>
          </div>

          <aside className="h-fit space-y-6 rounded-[1.75rem] border border-glass-border bg-glass backdrop-blur-xl p-5 shadow-[0_20px_60px_rgba(15,23,42,0.04)] lg:sticky lg:top-24">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-muted/70">On this page</p>
              <div className="mt-4 flex flex-col gap-3 text-sm text-muted">
                {sections.map((section) => (
                  <a key={section.title} href={`#${slugify(section.title)}`} className="transition-colors hover:text-white font-medium">
                    {section.title}
                  </a>
                ))}
              </div>
            </div>

            <div className="rounded-3xl border border-glass-border bg-[#faf8f5] p-5">
              <p className="text-sm font-semibold text-white font-medium">Questions or requests?</p>
              <p className="mt-3 text-sm leading-6 text-muted">
                Email our team if you need help with a privacy request, safety report, or policy question.
              </p>
              <div className="mt-4 space-y-2 text-sm">
                <a className="block text-white font-medium transition-colors hover:text-brand-cyan" href={`mailto:${siteConfig.supportEmail}`}>
                  {siteConfig.supportEmail}
                </a>
                <a className="block text-white font-medium transition-colors hover:text-brand-cyan" href={`mailto:${siteConfig.privacyEmail}`}>
                  {siteConfig.privacyEmail}
                </a>
                <a className="block text-white font-medium transition-colors hover:text-brand-cyan" href={`mailto:${siteConfig.abuseEmail}`}>
                  {siteConfig.abuseEmail}
                </a>
              </div>
            </div>
          </aside>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
