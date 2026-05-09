import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Cookie Policy",
  description:
    "Learn how Meetzo uses cookies, local storage, and similar technologies for essential functionality, security, limited diagnostics, and future consent management.",
};

const sections: LegalSection[] = [
  {
    title: "What this policy covers",
    body: [
      "This Cookie Policy explains how Meetzo uses cookies, local storage, session storage, and similar browser-side technologies on the website and product interfaces. It should be read together with our Privacy Policy because these technologies can involve personal information depending on how they are used.",
    ],
  },
  {
    title: "What cookies and similar technologies are",
    body: [
      "Cookies are small pieces of data stored in your browser. Similar technologies can include local storage, session storage, browser identifiers, or other tools that remember state, support functionality, improve performance, or help protect a service from misuse.",
    ],
  },
  {
    title: "Categories Meetzo may use",
    items: [
      "Strictly necessary technologies that keep the site operational, remember lightweight session state, route requests correctly, or maintain basic product continuity.",
      "Security and fraud-prevention technologies that help detect abuse, bots, repeated harmful traffic patterns, or attempts to evade moderation controls.",
      "Preference technologies that remember limited user choices such as whether a notice has been dismissed or which mode was selected recently.",
      "Limited diagnostic or measurement technologies used to understand uptime, performance, browser compatibility, and aggregate service health.",
    ],
  },
  {
    title: "Current product position",
    body: [
      "At present, Meetzo is designed to rely primarily on essential storage and limited product-health diagnostics rather than heavy advertising or behavioral tracking. We do not currently use cookie-driven targeted advertising as part of the core product experience.",
      "If we later introduce non-essential analytics, personalization, advertising, or cross-site tracking technologies in regions where consent is required, we will add any required consent controls before enabling those tools.",
    ],
  },
  {
    title: "Session versus persistent storage",
    body: [
      "Some browser-side technologies may exist only for the length of a browser session, while others may persist for a limited period so the site can remember a lightweight preference, reduce fraud, or improve the experience on a return visit. We aim to keep durations proportionate to the purpose.",
    ],
  },
  {
    title: "Third-party technologies",
    body: [
      "If Meetzo uses third-party hosting, security, measurement, or infrastructure services, some browser-side technologies may be set or accessed through those providers to support the service. We expect those uses to stay aligned with the purposes described in this policy and our Privacy Policy.",
    ],
  },
  {
    title: "Consent and browser controls",
    body: [
      "Most browsers let you block, limit, or delete cookies and related storage. You can also clear site data from browser settings. If you disable essential storage, parts of Meetzo may stop functioning correctly or lose temporary session continuity.",
      "In regions where consent is legally required for non-essential technologies, Meetzo intends to respect that requirement through appropriate notice and control mechanisms before those technologies are enabled.",
    ],
  },
  {
    title: "Global Privacy Control and similar signals",
    body: [
      "Meetzo does not currently sell or share personal information for cross-context behavioral advertising. If that changes in a way that makes Global Privacy Control or similar signals relevant under applicable law, we will update our disclosures and practices accordingly.",
    ],
  },
  {
    title: "Updates and contact",
    body: [
      `We may update this Cookie Policy as our tools, vendors, or legal obligations change. Questions can be sent to ${siteConfig.privacyEmail}.`,
    ],
  },
];

export default function CookiesPage() {
  return (
    <>
      <LegalPage
      eyebrow="Cookie Policy"
      title="A fuller explanation of browser technologies, consent expectations, and minimal-storage design."
      description="This policy describes the limited browser-side technologies Meetzo uses for essential functionality, security, diagnostics, preferences, and any future consent-managed tools."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Cookies Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Tracking Technologies and Analytics: We use strictly necessary cookies to keep you logged in, as well as optional analytics cookies to help us understand how the platform is used and improve performance.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
