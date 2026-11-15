"use client";

import { useRouter } from "@/i18n/navigation";
import { ArrowLeft } from "lucide-react";
import LegalFooter from "@/components/LegalFooter";

export default function ChildSafetyPage() {
  const router = useRouter();
  const handleBack = () => router.back();

  return (
    <div className="min-h-full bg-white flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-xl border-b border-gray-100 transition-all duration-300">
        <div className="max-w-4xl mx-auto px-6 py-4 flex items-center justify-between">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-900 transition-colors">
            <ArrowLeft size={20} />
            <span className="font-medium text-sm">Back</span>
          </button>
          <h1 className="min-w-0 flex-1 text-center text-lg sm:text-xl font-bold text-gray-900 break-words">Child Safety Standards</h1>
          <div className="w-20 shrink-0" />
        </div>
      </header>

      {/* Content */}
      <main className="flex-1 max-w-4xl mx-auto w-full px-6 py-10">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">Meetzo Child Safety</p>
        <h2 className="mt-3 text-3xl font-bold text-gray-900">Child Safety Standards</h2>
        <p className="mt-4 text-base leading-7 text-gray-600">Meetzo is an adults-only dating service. Users must be at least 18 years old. We do not knowingly allow children or minors to create accounts or use the service.</p>
        <div className="mt-8 space-y-6 text-sm leading-7 text-gray-700">
          <section><h3 className="text-lg font-semibold text-gray-900">Zero tolerance</h3><p>Meetzo has zero tolerance for child sexual abuse and exploitation, sexual content involving minors, grooming, or attempts to move such content through the service. This content is prohibited in profiles, messages, images, calls, and any other user-generated content.</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">Reporting and action</h3><p>Use the in-app Report and Block tools immediately. Include the profile or conversation context without downloading or redistributing illegal material. We review reports, remove violating content or accounts, preserve relevant information when legally required, and report apparent child sexual exploitation to the appropriate authorities or reporting channels.</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">Contact</h3><p>For child-safety concerns, contact <a className="font-semibold text-primary underline" href="mailto:safety@meetzo.online">safety@meetzo.online</a>. For immediate danger, contact local emergency services first. Do not send illegal content as an attachment.</p></section>
          <section><h3 className="text-lg font-semibold text-gray-900">Account removal</h3><p>Accounts found to be operated by minors or involved in prohibited conduct may be permanently removed and may not be eligible for restoration or refund, subject to applicable law.</p></section>
        </div>
        <p className="mt-8 text-xs text-gray-500">Last updated: September 10, 2026</p>
      </main>

      <LegalFooter />
    </div>
  );
}
