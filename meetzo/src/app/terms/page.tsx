import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms of Use",
  description:
    "Read the rules that govern access to Meetzo, including age limits, acceptable use, moderation, recording restrictions, and service limitations.",
};

const sections: LegalSection[] = [
  {
    title: "Agreement to these terms",
    body: [
      "By accessing or using Meetzo, you agree to these Terms of Use and the related policies linked from the service, including our Privacy Policy, Safety Center, Community Guidelines, Cookie Policy, Trust Center, and Accessibility Statement. If you do not agree, do not use the service.",
      "If you use Meetzo for or on behalf of an organization, you represent that you have authority to bind that organization to these terms.",
    ],
  },
  {
    title: "Eligibility and account access",
    items: [
      "You must be at least 18 years old to use Meetzo.",
      "You may only use the service where doing so is legal in your jurisdiction.",
      "You may not use the service if you have previously been suspended, banned, or removed unless we expressly restore access.",
      "You must create or use a valid account before entering Meetzo text chat or video chat.",
    ],
  },
  {
    title: "What Meetzo provides",
    body: [
      "Meetzo offers account-based random text and video chat tools that connect users in real time. Identity verification is mandatory for all users, plus optional membership features. Features may be modified, limited, suspended, or discontinued at any time for maintenance, experimentation, legal compliance, abuse prevention, safety, or operational reasons.",
      "Some features may be unavailable in certain browsers, devices, regions, or network environments. We do not guarantee uninterrupted or identical service availability everywhere.",
    ],
  },
  {
    title: "Identity verification and profile locks",
    body: [
      "Meetzo requires mandatory identity verification through a step-based workflow that includes a photo, a live clip, and backend review. Successful verification may unlock verified matching lanes and may lock your account profile photo to the verification result.",
      "If you later request a new profile image or if Meetzo invalidates a verification result for safety or integrity reasons, a new identity review may be required before verified status is restored.",
    ],
  },
  {
    title: "Acceptable use",
    items: [
      "Use Meetzo respectfully and only for lawful purposes.",
      "Do not harass, threaten, exploit, extort, stalk, or intimidate other users.",
      "Do not post or stream nudity, sexual coercion, child sexual abuse material, exploitative content, or graphic violence.",
      "Do not use hate speech, dehumanizing slurs, or targeted abuse based on protected characteristics.",
      "Do not send malware, phishing links, scams, fake investment offers, or mass unsolicited promotions.",
      "Do not automate access through bots, scripts, scraping tools, or any attempt to bypass rate limits, bans, or moderation controls.",
    ],
  },
  {
    title: "Privacy, consent, and recording restrictions",
    items: [
      "Do not try to identify another user without consent.",
      "Do not record, screenshot, or redistribute a stranger's messages, image, or video without permission and a lawful basis to do so.",
      "Do not request or share passwords, verification codes, banking data, government identifiers, home addresses, or other sensitive personal information.",
      "You are responsible for the legal consequences of what you say, show, share, or store while using Meetzo.",
    ],
  },
  {
    title: "User content and limited service permission",
    body: [
      "You retain responsibility for content you create or transmit, but you give Meetzo a limited, non-exclusive, revocable right to process and transmit that content only as necessary to operate the service, investigate reports, enforce policies, comply with law, and protect users and the platform.",
      "This permission does not transfer ownership of your content to Meetzo and does not authorize unrelated commercial use outside those purposes.",
    ],
  },
  {
    title: "Safety, moderation, and reports",
    body: [
      "Meetzo may review reports, session metadata, fraud signals, and related information to investigate misuse and enforce these terms. We may warn, restrict, disconnect, suspend, permanently ban, or otherwise limit access when needed to protect the service or comply with law.",
      "For urgent safety issues, child safety concerns, self-harm threats, or credible violence risks, we may escalate to emergency responders, legal authorities, or other appropriate parties where allowed or required.",
    ],
  },
  {
    title: "Memberships, billing, and cancellations",
    body: [
      "If Meetzo offers paid memberships, you agree to the displayed pricing, billing terms, and renewal structure presented at checkout. Paid features may include filters, reporting tools, or other account controls described in the product.",
      "Where recurring billing applies, Meetzo aims to provide cancellation and account-management information in a clear manner. Refund availability, if any, may depend on applicable law, the payment provider, and the specific plan terms shown at purchase time.",
      "For additional details about payment processor handling, transaction verification, duplicate-charge support, and premium activation flow, review the Meetzo Billing Policy.",
    ],
  },
  {
    title: "Zero-tolerance policy on fake identity and behavior",
    body: [
      "Meetzo strictly requires identity verification for all users. We maintain a zero-tolerance policy against fake accounts, impersonation, scams, and catfishing. Any violation will result in an immediate, permanent ban.",
    ],
  },
  {
    title: "Third-party services and infrastructure",
    body: [
      "Meetzo may rely on hosting, networking, analytics, communications, moderation, or infrastructure providers. We are not responsible for failures caused by third-party networks or services outside our reasonable control, although we aim to choose vendors and controls responsibly.",
    ],
  },
  {
    title: "Intellectual property",
    items: [
      "Meetzo and its branding, software, design, documentation, and site content are owned by Meetzo or its licensors and are protected by applicable intellectual property laws.",
      "These terms give you a limited, revocable, non-exclusive, non-transferable right to use the service for its intended purpose.",
      "You may not copy, sell, sublicense, reverse engineer, distribute, or commercially exploit Meetzo except as permitted by law or with our written consent.",
    ],
  },
  {
    title: "Disclaimers",
    body: [
      "Meetzo is provided on an as-is and as-available basis. We do not guarantee uninterrupted availability, perfect moderation outcomes, universal device compatibility, or the honesty, legality, or safety of every user interaction.",
      "Anonymous real-time communication involves user-generated behavior that cannot be fully controlled. If something feels unsafe or unwanted, leave the chat and use the available reporting tools.",
    ],
  },
  {
    title: "Limitation of liability and indemnity",
    body: [
      "To the maximum extent permitted by applicable law, Meetzo and its operators, affiliates, licensors, service providers, and personnel are not liable for indirect, incidental, consequential, special, exemplary, or punitive damages, or for lost profits, revenues, goodwill, data, or business opportunities arising from or related to your use of the service.",
      "You agree, to the extent permitted by law, to indemnify and hold harmless Meetzo and its operators from claims, losses, or expenses arising out of your misuse of the service, your content, your violation of these terms, or your violation of another person's rights.",
    ],
  },
  {
    title: "Suspension, termination, and changes",
    body: [
      "You may stop using Meetzo at any time. We may suspend or terminate access immediately if we believe you violated these terms, created safety risk, attempted to evade moderation, or exposed Meetzo or others to legal or technical harm.",
      "We may revise these terms from time to time. Your continued use after revised terms become effective means you accept the updated version.",
    ],
  },
  {
    title: "Contact",
    body: [
      "Questions about these terms can be sent to support@meetzo.online. Privacy-related matters should be sent to privacy@meetzo.online and urgent abuse or safety concerns should be sent to abuse@meetzo.online.",
    ],
  },
];

export default function TermsPage() {
  return (
    <>
      <LegalPage
      eyebrow="Terms of Use"
      title="Stronger product rules for a safer and more globally usable random chat service."
      description="These terms explain who can use Meetzo, what behavior is prohibited, how moderation and safety escalation work, what responsibility users keep for their conduct, and the legal limits that apply when you use the service."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Terms Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">User Obligations and Platform Rights: By using this service, you agree to abide by all local, national, and international laws. We reserve the right to suspend accounts that violate these terms to maintain a secure environment for all.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
