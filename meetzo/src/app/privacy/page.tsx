import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description:
    "Learn what Meetzo collects, what we do not store by default, how we handle regional privacy rights, and how to submit a request.",
};

const sections: LegalSection[] = [
  {
    title: "Scope and service operator",
    body: [
      "This Privacy Policy applies to the Meetzo website, product interfaces, support interactions, and moderation workflows that reference this notice. It is written to explain our current product practices in plain language and to support common transparency expectations that arise under modern privacy laws in multiple regions.",
      "For this version of the service, Meetzo is operated through the contact channels listed in this notice. If a specific legal entity, registered office, or regional representative is designated for public launch or future expansion, this page will be updated before that change takes effect.",
    ],
  },
  {
    title: "How Meetzo is designed",
    body: [
      "Meetzo is built around account-based real-time communication with separate text, video, and identity workflows. That design affects privacy: we use accounts for access control and moderation, but we still try to keep persistent data limited and avoid unnecessary public profile exposure.",
    ],
    items: [
      "We require an account before opening text chat or video chat.",
      "We do not require your legal name or a public social profile to use the service.",
      "We do not intentionally record or archive ordinary live video or audio sessions.",
      "We do not intentionally store full text chat transcripts by default during ordinary use.",
      "We may retain limited logs, report details, account data, connection metadata, and support correspondence where needed for operations, safety, fraud prevention, legal compliance, or troubleshooting.",
    ],
  },
  {
    title: "Categories of information we collect",
    items: [
      "Account data such as email address, display name, authentication identifiers, and profile settings associated with your Meetzo account.",
      "Connection and device data such as IP-derived region, browser type, device type, app version, timestamps, network quality, and diagnostic event logs.",
      "Session metadata such as whether you joined text or video chat, how long a session lasted, how often you skipped, and whether a report or enforcement action was triggered.",
      "Identity verification data such as the selected verification route, self-selected gender, verification status, verification confidence, and a locked profile photo created after successful verification.",
      "Temporary verification media such as an uploaded or captured photo and live clip used for backend review during an active verification session.",
      "Report and moderation information such as the reason selected, any note submitted, a short chat excerpt where available, internal review notes, repeat-abuse signals, and enforcement history tied to a session or identifier.",
      "Billing and membership information such as selected plan, order identifiers, payment confirmations, and premium status where paid features are offered.",
      "Support and rights-request information such as your email address, the request details, follow-up communications, and documents or facts needed to verify and respond to your request.",
      "Browser-side storage information such as limited cookies, local storage, or session storage that help operate the site, support security, or remember lightweight preferences.",
    ],
  },
  {
    title: "Identity verification media handling",
    body: [
      "Meetzo uses a step-based verification flow that may involve one photo and one live clip. These files are sent to the backend for verification review and are not intended to remain as long-term user media libraries.",
      "Verification drafts and temporary review files are designed to be cleared after the verification process completes, fails, or expires, subject to limited operational or legal exceptions. The long-term account record is intended to keep only the verification result, related metadata, and a locked profile image where verification succeeds.",
    ],
  },
  {
    title: "What we do not collect or use by default",
    items: [
      "We do not require your legal name or public social profile to use the core product flow.",
      "We do not currently sell personal information.",
      "We do not currently share personal information for cross-context behavioral advertising in the core Meetzo experience.",
      "We do not intentionally create a long-term reputation score or public-facing identity layer for ordinary users.",
    ],
    note: "If we introduce optional accounts, subscriptions, analytics expansion, or new advertising features in the future, we will update this notice before those changes go live and add any required controls or disclosures.",
  },
  {
    title: "Why we process information",
    items: [
      "To route real-time messages, signaling data, and matching events so the service can function.",
      "To keep the product reliable, debug errors, monitor uptime, and improve performance.",
      "To detect spam, fraud, ban evasion, automation, and abusive behavior.",
      "To review reports, enforce our Terms and Community Guidelines, and protect users, minors, and the platform.",
      "To answer support emails, respond to privacy requests, and comply with legal obligations.",
      "To maintain records that show how we handle security, moderation, and privacy responsibilities.",
    ],
  },
  {
    title: "Lawful bases and regional privacy expectations",
    body: [
      "Where laws such as the GDPR or UK GDPR apply, Meetzo expects to rely on a limited set of lawful bases depending on the context. These may include performance of a contract or requested service for core matching and communications features, compliance with legal obligations, legitimate interests for platform safety and fraud prevention, and consent where a specific activity requires it.",
      "Where California or similar US state privacy laws apply, this notice is also intended to support transparency around what categories of personal information we process, why we process them, and how eligible users can exercise rights such as access, deletion, correction, or opt-out where relevant.",
    ],
  },
  {
    title: "How matching and live communication work",
    body: [
      "Text chat messages are routed through our real-time service so they can be delivered to the other participant in the current session. Video chat uses signaling infrastructure to establish a direct peer connection between users wherever possible. Both modes require a signed-in account.",
      "Because these features operate in real time, some technical metadata and connection events are generated even when the content itself is not stored as a permanent transcript or recording.",
    ],
  },
  {
    title: "Cookies, local storage, and similar technologies",
    body: [
      "Meetzo uses limited browser-side technologies to operate the website, maintain lightweight session continuity, reduce abuse, remember basic preferences, and understand product health. Our Cookie Policy provides more detail.",
      "At present, Meetzo primarily relies on essential or limited diagnostic storage. If we later introduce non-essential analytics, personalization, or advertising technologies in regulated environments, we will add any consent controls required before enabling them.",
    ],
  },
  {
    title: "How we share information",
    items: [
      "With infrastructure, hosting, monitoring, communications, or support providers that help us operate Meetzo under appropriate contractual or technical restrictions.",
      "With payment providers and related financial service providers where needed to process memberships or confirm payment status, including providers used for checkout or transaction verification.",
      "With moderators, contractors, or trusted reviewers on a need-to-know basis when a safety report, abuse pattern, or legal issue requires investigation.",
      "With law enforcement, regulators, courts, emergency responders, or other parties when required by law or when reasonably necessary to prevent serious harm, fraud, child exploitation, or security incidents.",
      "In connection with a merger, financing, acquisition, restructuring, or asset transfer where personal information is relevant and permitted by law.",
      "With other users only to the limited extent necessary to deliver the real-time communication service you chose to use.",
    ],
  },
  {
    title: "International transfers",
    body: [
      "Meetzo may be accessed from multiple countries and may rely on providers located in more than one jurisdiction. Where information is transferred internationally, we aim to use reasonable safeguards that fit the sensitivity of the data and the legal regime involved.",
      "If regional law requires additional transfer protections or notices, we will provide them through this policy or related supplemental notices.",
    ],
  },
  {
    title: "Retention and deletion approach",
    body: [
      "We keep information only as long as reasonably necessary for the purposes described in this notice. That means retention varies based on whether the data relates to basic operations, abuse prevention, security, legal compliance, support, or an unresolved report.",
      "We aim to delete, aggregate, or de-identify information when it is no longer reasonably needed. We may retain a smaller set of records for longer where necessary to investigate repeat abuse, comply with law, defend legal claims, or document platform safety decisions.",
    ],
  },
  {
    title: "Your privacy rights",
    body: [
      "Depending on where you live, you may have rights to request access to personal information, correction of inaccurate data, deletion, restriction or objection to certain processing, data portability, or information about categories of data collected, used, sold, or shared.",
      "California residents may also have rights related to knowing, deleting, correcting, limiting certain sensitive personal information uses, opting out of sale or sharing where applicable, and non-discrimination for exercising privacy rights. Meetzo does not currently sell or share personal information for targeted advertising in the core product.",
      "Users in the EEA, UK, or similar jurisdictions may also have the right to complain to a supervisory authority if they believe their data has been handled unlawfully.",
    ],
  },
  {
    title: "How to submit a request",
    items: [
      `Email ${siteConfig.privacyEmail} with the subject line that best matches your request, such as access request, deletion request, correction request, or privacy question.`,
      "Describe the request clearly and include enough detail for us to identify the records or session involved.",
      "If you are submitting a request as an authorized agent, guardian, or representative, identify that status and include any information needed to verify your authority where applicable.",
      "Do not send more sensitive information than necessary. If we need more information to verify a request, we will ask only for what is reasonably required.",
    ],
  },
  {
    title: "Verification and response timing",
    body: [
      "We use a verification process that is proportionate to the sensitivity of the request and the information involved. If we cannot reasonably verify a request, we may ask follow-up questions or explain why we cannot complete it.",
      "We aim to respond without undue delay and within the period required by applicable law. Depending on the region and request type, this may be around one month for many EEA or UK rights requests or up to 45 days for certain California rights requests, subject to extensions where law allows and notice is given.",
    ],
  },
  {
    title: "Children and age restrictions",
    body: [
      "Meetzo is intended for adults and our platform rules require users to be at least 18 years old. We do not design the service for children.",
      "The service is also not intended for children under 13. If we learn that personal information has been collected from a child in a way that requires action under applicable law, we will take steps to delete the data where appropriate and restrict the related access or session.",
    ],
  },
  {
    title: "Automated decision-making and profiling",
    body: [
      "Meetzo may use simple automated signals for matching, queue management, abuse detection, rate limiting, spam prevention, and report triage. These signals are intended to help operate and protect the platform, not to create a public score or make broad eligibility decisions about your identity.",
      "Where manual review is needed for enforcement, safety, or support, we may supplement automated signals with human evaluation.",
    ],
  },
  {
    title: "Security and incident response",
    body: [
      "We use reasonable administrative, technical, and organizational safeguards designed to reduce the risk of unauthorized access, misuse, disclosure, or loss. No service can guarantee perfect security, but we work to keep controls proportional to the product and its risks.",
      "If we become aware of a security incident that requires notification under applicable law, we will handle that process in line with the relevant legal requirements and the facts of the incident.",
    ],
  },
  {
    title: "Changes and contact",
    body: [
      "We may update this Privacy Policy as the service evolves, our practices change, or law requires additional disclosures. When we make material changes, we will update the policy date and publish the revised version on this page.",
      "For privacy questions or requests, contact privacy@meetzo.online. For general support, contact support@meetzo.online. For urgent abuse or safety concerns, contact abuse@meetzo.online.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <>
      <LegalPage
      eyebrow="Privacy Policy"
      title="A stronger privacy notice built for an account-based, real-time communication product."
      description="This policy explains what Meetzo collects, how account access and identity verification work, what we avoid storing by default, how regional privacy rights may apply, and how to reach us with a request."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Privacy Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Data Collection, Storage, and Usage: We outline precisely how your personal information is gathered, encrypted at rest, and transmitted securely over our networks. Your privacy is paramount, and we employ strict data minimization principles.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
