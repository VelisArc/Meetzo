import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Data Requests",
  description:
    "Operational guidance for submitting access, deletion, correction, and related privacy requests to Meetzo.",
};

const sections: LegalSection[] = [
  {
    title: "What this page is for",
    body: [
      "This page explains how to submit privacy and data-rights requests to Meetzo. It is meant to turn our Privacy Policy into a practical workflow so users know what to send, what we may ask for, and how long a response may take.",
    ],
  },
  {
    title: "Types of requests we may support",
    items: [
      "Access requests asking what personal information we hold about you.",
      "Deletion requests asking us to delete information where applicable law requires or permits that outcome.",
      "Correction requests asking us to fix inaccurate personal information.",
      "Restriction, objection, portability, or similar regional requests where those rights apply.",
      "Questions about whether Meetzo sells or shares personal information for targeted advertising. At present, the core product does not do so.",
      "General privacy questions, safety-related retention questions, or requests about browser-side storage and cookie use.",
    ],
  },
  {
    title: "How to submit a request",
    items: [
      `Email ${siteConfig.privacyEmail} from an address where we can safely reply.`,
      "Use a clear subject line such as access request, deletion request, correction request, or privacy question.",
      "Describe the session, date range, device, email thread, or other context that will help us identify the relevant records.",
      "If you are acting through an authorized agent or representative, tell us that up front and include the basis for that authority where applicable.",
    ],
  },
  {
    title: "What we may ask to verify",
    body: [
      "We use a verification process that is proportionate to the request. We aim to request only the minimum additional information reasonably necessary to confirm identity, authority, or record ownership.",
    ],
    items: [
      "We may ask follow-up questions about a recent session, support interaction, or identifier that helps us locate the right records.",
      "We may ask you to confirm an email address, timeframe, or device context tied to the request.",
      "If an authorized agent submits a request, we may ask for documentation or confirmation from the person on whose behalf the request is made, where law permits.",
    ],
  },
  {
    title: "Response timing",
    body: [
      "We aim to respond without undue delay and within the timeline required by applicable law. Depending on the region and request type, this may be around one month for many EEA or UK rights requests or up to 45 days for certain California rights requests, with extensions possible where law allows and notice is provided.",
      "If we need more time because the request is complex, repetitive, or requires additional verification, we will try to explain that rather than leaving the request unanswered.",
    ],
  },
  {
    title: "When we may limit or deny a request",
    items: [
      "If we cannot reasonably verify the identity or authority of the requester.",
      "If the request is manifestly unfounded, repetitive, or excessive under applicable law.",
      "If the information must be retained for legal obligations, platform security, abuse prevention, ongoing investigations, dispute resolution, or protection of other users.",
      "If disclosure would reveal sensitive data about another person or undermine a safety or fraud-prevention control.",
    ],
  },
  {
    title: "Authorized agents, guardians, and special cases",
    body: [
      "Where law allows, you may submit requests through an authorized agent. If Meetzo reasonably needs proof of authority to protect user privacy, we may ask for it before acting on the request.",
      `Meetzo is an adults-only product. If a parent, guardian, or regulator believes a minor has used the service, contact ${siteConfig.abuseEmail} and ${siteConfig.privacyEmail} with the details so we can review the matter promptly.`,
    ],
  },
  {
    title: "Complaints and escalation",
    body: [
      `If you believe we did not handle a request appropriately, reply to the response you received or email ${siteConfig.privacyEmail} and explain the concern. Depending on your region, you may also have the right to complain to a supervisory authority, consumer protection authority, or attorney general.`,
    ],
  },
  {
    title: "What helps us respond faster",
    items: [
      "A narrow time range instead of a broad request with no dates.",
      "The mode used, such as text chat, video chat, or support email.",
      "Any email thread, incident note, or report confirmation that already exists.",
      "A clear explanation of the result you want, such as access, deletion, correction, or clarification.",
    ],
  },
];

export default function DataRequestsPage() {
  return (
    <>
      <LegalPage
      eyebrow="Data Requests"
      title="A practical workflow for access, deletion, correction, and related privacy rights."
      description="Use this page if you need to submit a privacy request to Meetzo. It explains what kinds of requests we support, how we verify them, and what response timelines may apply."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Data Requests Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Handling Official Inquiries: We comply with valid legal processes regarding user data. However, we carefully scrutinize all requests to ensure they are legally binding and protect user privacy against overbroad inquiries.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
