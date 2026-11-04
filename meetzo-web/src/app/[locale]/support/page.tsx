import type { Metadata } from "next";
// next-intl Link, not next/link: with localePrefix "always" a bare /privacy
// resolves to the default locale, so a user reading support in Spanish who
// clicked "Privacy Policy" was bounced to the English page.
import { Link } from "@/i18n/navigation";

export const metadata: Metadata = {
  title: "Meetzo Support",
  description: "Contact Meetzo support for account, safety, privacy, and billing help.",
};

const topics = [
  ["Account help", "Sign-in, profile, account access, and account deletion requests."],
  ["Safety and reports", "Use the in-app Report or Block tools for urgent user safety issues. For follow-up, include the relevant profile and approximate time."],
  ["Privacy requests", "Ask about your personal data, export, correction, or deletion request."],
  ["Billing and subscriptions", "Include your Google Play, RevenueCat, or web payment receipt ID. Never send card numbers or passwords."],
];

export default function SupportPage() {
  return (
    <main className="min-h-screen bg-white px-5 py-12 text-gray-800 sm:px-8">
      <article className="mx-auto max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Meetzo Support</p>
        <h1 className="mt-3 text-3xl font-bold text-gray-900">How can we help?</h1>
        <p className="mt-4 text-base leading-7 text-gray-600">For support, privacy, billing, or safety assistance, email <a className="font-semibold text-primary underline" href="mailto:support@meetzo.online">support@meetzo.online</a>. We aim to respond within 3 business days.</p>
        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          {topics.map(([title, description]) => (
            <section key={title} className="rounded-2xl border border-gray-200 bg-gray-50 p-5">
              <h2 className="font-semibold text-gray-900">{title}</h2>
              <p className="mt-2 text-sm leading-6 text-gray-600">{description}</p>
            </section>
          ))}
        </div>
        <section className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="font-semibold text-gray-900">Emergency situations</h2>
          <p className="mt-2 text-sm leading-6 text-gray-700">Meetzo is not an emergency service. If you are in immediate danger, contact local emergency services first. Then report the account in the app and contact support.</p>
        </section>
        <nav className="mt-8 flex flex-wrap gap-x-4 gap-y-2 text-sm text-primary underline">
          <Link href="/privacy">Privacy Policy</Link><Link href="/terms">Terms</Link><Link href="/safety">Safety</Link><Link href="/child-safety">Child Safety</Link><Link href="/data-deletion">Data Deletion</Link>
        </nav>
      </article>
    </main>
  );
}
