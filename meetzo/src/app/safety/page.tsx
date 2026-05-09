import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Safety Center",
  description:
    "Meetzo safety guidance for anonymous text and video chat, including reporting, age limits, and personal security tips.",
};

const sections: LegalSection[] = [
  {
    title: "Safety basics",
    items: [
      "Meetzo is for adults only. If someone appears underage, report them immediately and leave the chat.",
      "You are never required to stay in a conversation. Use Next, close the tab, or report when something feels off.",
      "Anonymous platforms work best when users protect their own boundaries and avoid sharing personal details too early.",
    ],
  },
  {
    title: "Before you start chatting",
    items: [
      "Use a neutral username or no identifying name at all.",
      "Avoid backgrounds, screen content, and profile details that reveal your location, school, workplace, or daily routines.",
      "Use updated browsers and trusted networks, especially for video chat.",
      "Decide in advance what you will not share, including social handles, phone numbers, address details, or payment information.",
    ],
  },
  {
    title: "During text chat",
    items: [
      "Do not click suspicious links, download files, or scan QR codes from strangers.",
      "Treat requests for money, crypto, gift cards, verification codes, or account credentials as red flags.",
      "If a conversation becomes abusive, sexual, manipulative, or invasive, skip and report instead of arguing.",
      "Be cautious with emotionally intense stories that quickly turn into requests for contact details or financial help.",
    ],
  },
  {
    title: "During video chat",
    items: [
      "Make sure your camera frame does not reveal documents, street signs, school logos, or home addresses.",
      "Never feel pressured to show your face, body, room, or personal belongings.",
      "Do not record or screen capture other users without their consent, and assume the same rule applies to you.",
      "If someone exposes nudity, threats, coercion, or exploitative behavior, leave immediately and submit a report.",
    ],
  },
  {
    title: "How reporting works",
    body: [
      "You can use the report button inside chat to flag harassment, hate speech, sexual content, spam, scams, suspected underage use, or other rule violations. Reports help us review repeat abuse patterns and improve moderation.",
      `When you submit a report, the current chat ends and you are moved away from the reported session. For urgent platform safety concerns, you can also email ${siteConfig.abuseEmail}.`,
    ],
  },
  {
    title: "What Meetzo may do",
    items: [
      "Disconnect active sessions that appear to violate platform rules.",
      "Review report details and related session metadata.",
      "Restrict, suspend, or permanently ban users who violate our rules or try to evade moderation.",
      "Escalate severe situations where law, child safety, or imminent harm requires additional action.",
    ],
  },
  {
    title: "Emergency and law enforcement situations",
    body: [
      "Meetzo is not an emergency service and should not be used to request urgent medical, mental-health, legal, or safety assistance. If you or someone else is in immediate danger, contact local emergency services right away.",
      "If you receive a threat of self-harm, violence, blackmail, or child exploitation, stop engaging, preserve what information you safely can, and contact appropriate local authorities.",
    ],
  },
  {
    title: "Parents and guardians",
    body: [
      `Meetzo is not intended for minors. If you believe a child is using the service, report the session and email ${siteConfig.abuseEmail} with any helpful details so we can review and restrict access.`,
    ],
  },
  {
    title: "Continuous improvement",
    body: [
      "Safety systems are never finished. We review reports, product friction points, and abuse trends over time so we can improve detection, reduce repeat harm, and make safety choices easier inside the product.",
    ],
  },
];

export default function SafetyPage() {
  return (
    <>
      <LegalPage
      eyebrow="Safety Center"
      title="Anonymous chat should still feel accountable, respectful, and easy to leave."
      description="This page explains how to stay safer on Meetzo, when to use reporting tools, and what practical habits reduce harm in random text and video conversations."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Safety Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Proactive Moderation and Reporting Tools: Our platform employs a mix of automated systems and human review to detect and remove harmful content. If you encounter unsafe behavior, please use the report function immediately.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
