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

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-28 sm:px-6 lg:pt-32">
        <div className="grid gap-8 lg:grid-cols-[1.72fr_0.72fr]">
          <div className="space-y-6">
            <Link
              href="/"
              className="focus-ring inline-flex items-center gap-2 rounded-md border border-border bg-surface-1 px-4 py-2 text-sm font-medium text-muted transition hover:border-primary/35 hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to home
            </Link>

            <div className="rounded-lg border border-border bg-surface-1 p-6 shadow-[0_18px_50px_rgba(20,32,38,0.08)] md:p-8">
              <p className="text-sm font-semibold text-primary">{eyebrow}</p>
              <h1 className="mt-4 max-w-3xl font-heading text-[2rem] font-semibold leading-tight text-foreground sm:text-[2.4rem] md:text-[2.8rem]">
                {title}
              </h1>
              <p className="mt-4 max-w-3xl text-sm leading-7 text-muted sm:text-base">{description}</p>
              <div className="mt-6 inline-flex items-center gap-2 rounded-md border border-border bg-surface-2 px-4 py-2 text-sm font-medium text-primary">
                <ShieldCheck className="h-4 w-4" />
                Last updated {lastUpdated}
              </div>
            </div>

            <div className="space-y-4">
              {sections.map((section) => {
                const id = slugify(section.title);

                return (
                  <section key={section.title} id={id} className="rounded-lg border border-border bg-surface-1 p-5 shadow-sm md:p-6">
                    <h2 className="font-heading text-xl font-semibold text-foreground sm:text-lg">{section.title}</h2>

                    {section.body?.map((paragraph) => (
                      <p key={paragraph} className="mt-4 text-sm leading-7 text-muted">
                        {paragraph}
                      </p>
                    ))}

                    {section.items ? (
                      <ul className="mt-5 space-y-3 text-sm leading-7 text-muted">
                        {section.items.map((item) => (
                          <li key={item} className="flex gap-3">
                            <span className="mt-2 h-2 w-2 rounded-sm bg-accent" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    {section.note ? (
                      <div className="mt-5 rounded-md border border-accent/30 bg-background px-4 py-4 text-sm leading-6 text-muted">
                        {section.note}
                      </div>
                    ) : null}
                  </section>
                );
              })}
            </div>
          </div>

          <aside className="h-fit space-y-6 rounded-lg border border-border bg-surface-1 p-5 shadow-sm lg:sticky lg:top-24">
            <div>
              <p className="text-sm font-semibold text-foreground">On this page</p>
              <div className="mt-4 flex flex-col gap-3 text-sm text-muted">
                {sections.map((section) => (
                  <a key={section.title} href={`#${slugify(section.title)}`} className="font-medium transition-colors hover:text-foreground">
                    {section.title}
                  </a>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-surface-2 p-5">
              <p className="text-sm font-semibold text-foreground">Questions or requests?</p>
              <p className="mt-3 text-sm leading-6 text-muted">
                Email our team if you need help with a privacy request, safety report, or policy question.
              </p>
              <div className="mt-4 space-y-2 text-sm">
                <a className="block text-foreground font-medium transition-colors hover:text-secondary" href={`mailto:${siteConfig.supportEmail}`}>
                  {siteConfig.supportEmail}
                </a>
                <a className="block text-foreground font-medium transition-colors hover:text-secondary" href={`mailto:${siteConfig.privacyEmail}`}>
                  {siteConfig.privacyEmail}
                </a>
                <a className="block text-foreground font-medium transition-colors hover:text-secondary" href={`mailto:${siteConfig.abuseEmail}`}>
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
