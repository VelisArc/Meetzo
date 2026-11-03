import type { Metadata } from "next";

export const metadata: Metadata = { title: "Meetzo Support", description: "Contact Meetzo support for help." };

const topics = [
  ["Account help", "Sign-in, profile, account access, and account deletion requests."],
  ["Safety and reports", "Use the in-app Report or Block tools for urgent user safety issues."],
  ["Privacy requests", "Ask about your personal data, export, correction, or deletion request."],
  ["Billing and subscriptions", "Include your receipt ID. Never send card numbers or passwords."],
];

export default function SupportPage() {
  return <main className="min-h-screen bg-white px-5 py-12 text-gray-800 sm:px-8"><article className="mx-auto max-w-3xl"><p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Meetzo Support</p><h1 className="mt-3 text-3xl font-bold text-gray-900">How can we help?</h1><p className="mt-4 text-base leading-7 text-gray-600">Email <a className="font-semibold text-primary underline" href="mailto:support@meetzo.online">support@meetzo.online</a>. We aim to respond within 3 business days.</p><div className="mt-8 grid gap-4 sm:grid-cols-2">{topics.map(([title, description]) => <section key={title} className="rounded-2xl border border-gray-200 bg-gray-50 p-5"><h2 className="font-semibold text-gray-900">{title}</h2><p className="mt-2 text-sm leading-6 text-gray-600">{description}</p></section>)}</div><section className="mt-8 rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-semibold text-gray-900">Emergency situations</h2><p className="mt-2 text-sm leading-6 text-gray-700">Meetzo is not an emergency service. If you are in immediate danger, contact local emergency services first.</p></section></article></main>;
}
