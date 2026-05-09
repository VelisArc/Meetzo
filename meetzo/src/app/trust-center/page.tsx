import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Trust Center",
  description:
    "Meetzo trust and transparency overview covering privacy, safety, moderation, accessibility, data requests, and operational standards.",
};

const sections: LegalSection[] = [
  {
    title: "What this center covers",
    body: [
      "The Trust Center is a higher-level guide to how Meetzo thinks about safety, privacy, moderation, accessibility, and accountability. It is not a replacement for our legal policies; it is the connective tissue between them.",
    ],
  },
  {
    title: "Product principles",
    items: [
      "Keep the core experience lightweight so users are not forced into unnecessary profile creation.",
      "Make exits, reports, and boundaries easy to act on during live conversations.",
      "Minimize persistent data where the service can function safely without keeping it.",
      "Explain policies in user language instead of hiding key rules in dense legal text alone.",
    ],
  },
  {
    title: "Privacy and data minimization",
    body: [
      "Meetzo is designed around the idea that random chat should not require a large personal-data footprint. We try to avoid unnecessary public identity layers and do not intentionally record ordinary live video or audio sessions.",
      "At the same time, we keep enough operational and moderation information to protect users, investigate harm, and satisfy legal responsibilities.",
    ],
  },
  {
    title: "Moderation and enforcement",
    body: [
      "Our moderation model combines user reports, lightweight automation, session metadata, rate-limiting signals, and human review where needed. The goal is not broad surveillance of all users; it is targeted intervention when safety, fraud prevention, or legal compliance requires it.",
      "Enforcement may include warnings, disconnections, restrictions, temporary blocks, or permanent bans depending on severity, repeat behavior, and risk to others.",
    ],
  },
  {
    title: "Child safety and age policy",
    body: [
      "Meetzo is for adults only. We treat suspected underage participation as a serious safety issue because anonymous social products can present heightened risk where minors are involved.",
      "Reports related to suspected minors, child exploitation, or coercive sexual conduct are prioritized for urgent review and may be escalated externally where required.",
    ],
  },
  {
    title: "Accessibility and usability",
    body: [
      "Trust is not only about legal policy. It is also about whether people can actually understand and use the service. That is why Meetzo maintains a separate Accessibility Statement, aims for WCAG-aligned improvements, and encourages direct feedback when barriers appear.",
    ],
  },
  {
    title: "Regional privacy rights and requests",
    body: [
      "Meetzo publishes both a Privacy Policy and a Data Requests page so users can understand not just what rights may exist, but also how to exercise them in practice. We aim to respond within the timelines required by applicable law and to keep verification proportionate to the request.",
    ],
  },
  {
    title: "Security, Trust, and Operational Controls",
    body: [
      "Meetzo is backed by a dedicated Trust & Safety team. We use strict safeguards and infrastructure controls designed to reduce misuse, protect the product, and support incident response.",
      "All payments are securely processed by Stripe, an industry standard, and we stand by a strict 7-day money-back guarantee for all premium services.",
    ],
  },
  {
    title: "Policy review and governance",
    body: [
      "Meetzo's policy pages are intended to stay aligned with how the product actually works. When the service changes materially, we expect the related disclosures to change too instead of letting product behavior drift away from the published rules.",
    ],
  },
];

export default function TrustCenterPage() {
  return (
    <>
      <LegalPage
      eyebrow="Trust Center"
      title="A clearer view of how Meetzo approaches privacy, safety, moderation, and accountability."
      description="Use this page as the top-level map for Meetzo's trust posture. It connects the product experience with the detailed policies that govern privacy, moderation, accessibility, and data requests."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Trust Center Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our Commitment to Security and Transparency: The Trust Center is your hub for understanding our security protocols, independent audits, compliance certifications, and ongoing efforts to protect the ecosystem.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
