import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Child Safety Standards - Meetzo",
  description: "Meetzo child safety standards and reporting process.",
};

export default function ChildSafetyPage() {
  return (
    <main className="min-h-screen bg-white px-5 py-12 text-gray-800 sm:px-8">
      <article className="mx-auto max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Meetzo Child Safety</p>
        <h1 className="mt-3 text-3xl font-bold text-gray-900">Child Safety Standards</h1>
        <p className="mt-4 text-base leading-7 text-gray-600">Meetzo is an adults-only dating service. Users must be at least 18 years old. We do not knowingly allow children or minors to create accounts or use the service.</p>
        <div className="mt-8 space-y-6 text-sm leading-7 text-gray-700">
          <section><h2 className="text-lg font-semibold text-gray-900">Zero tolerance</h2><p>Meetzo has zero tolerance for child sexual abuse and exploitation, sexual content involving minors, grooming, or attempts to move such content through the service. This content is prohibited in profiles, messages, images, calls, and any other user-generated content.</p></section>
          <section><h2 className="text-lg font-semibold text-gray-900">Reporting and action</h2><p>Use the in-app Report and Block tools immediately. Include the profile or conversation context without downloading or redistributing illegal material. We review reports, remove violating content or accounts, preserve relevant information when legally required, and report apparent child sexual exploitation to the appropriate authorities or reporting channels.</p></section>
          <section><h2 className="text-lg font-semibold text-gray-900">Contact</h2><p>For child-safety concerns, contact <a className="font-semibold text-primary underline" href="mailto:safety@meetzo.online">safety@meetzo.online</a>. For immediate danger, contact local emergency services first. Do not send illegal content as an attachment.</p></section>
          <section><h2 className="text-lg font-semibold text-gray-900">Account removal</h2><p>Accounts found to be operated by minors or involved in prohibited conduct may be permanently removed and may not be eligible for restoration or refund, subject to applicable law.</p></section>
        </div>
        <p className="mt-8 text-xs text-gray-500">Last updated: September 10, 2026</p>
      </article>
    </main>
  );
}
