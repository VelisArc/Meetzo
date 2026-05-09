import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Community Guidelines",
  description:
    "Meetzo community rules covering respectful behavior, prohibited content, and moderation expectations.",
};

const sections: LegalSection[] = [
  {
    title: "Our standard",
    body: [
      "Meetzo exists for spontaneous, respectful conversation. The platform works only when users understand that anonymity is not permission to harass, exploit, or degrade other people.",
    ],
  },
  {
    title: "Be respectful",
    items: [
      "Treat every stranger like a real person, not a target or a dare.",
      "Respect boundaries the first time they are expressed.",
      "Leave the chat instead of escalating when the vibe is not a fit.",
    ],
  },
  {
    title: "No harassment or hateful behavior",
    items: [
      "Do not threaten, bully, shame, intimidate, or repeatedly target other users.",
      "Do not use hate speech, dehumanizing slurs, or attacks based on race, ethnicity, nationality, caste, religion, disability, age, sex, gender identity, or sexual orientation.",
      "Do not encourage self-harm, violence, or public humiliation.",
    ],
  },
  {
    title: "No sexual exploitation or minors",
    items: [
      "No nudity, sexual coercion, extortion, or exploitative sexual behavior.",
      "No content involving minors, youth roleplay, age-play, or attempts to contact minors.",
      "If you appear to be under 18, you may be removed for safety reasons.",
    ],
  },
  {
    title: "No scams, spam, or manipulation",
    items: [
      "Do not advertise, mass-message, run lead generation, or promote external services without consent.",
      "Do not request money, gift cards, crypto, verification codes, or login credentials.",
      "Do not impersonate another person, brand, moderator, or public figure.",
    ],
  },
  {
    title: "Protect privacy",
    items: [
      "Do not ask for or reveal personal information such as home addresses, school names, bank data, government IDs, or private contact lists.",
      "Do not record, screenshot, or redistribute another person's chat or image without permission.",
      "Do not dox, stalk, or try to identify someone outside the platform.",
    ],
  },
  {
    title: "No platform abuse",
    items: [
      "Do not use bots, scripts, scrapers, or automation to access Meetzo.",
      "Do not attempt to bypass bans, rate limits, or safety controls.",
      "Do not probe the service for vulnerabilities, abuse signaling flows, or disrupt the experience for others.",
    ],
  },
  {
    title: "How enforcement works",
    body: [
      "Violations may result in warnings, disconnections, temporary restrictions, or permanent bans. Severe violations can trigger immediate removal without notice.",
      "Repeated low-level abuse, evasion, or false reporting can also lead to enforcement action. Moderation decisions are made to protect the broader community, not only the individual chat session.",
    ],
  },
  {
    title: "How to help",
    body: [
      "Use the report tools when you encounter harmful behavior. Fast reports improve moderation quality and help us identify patterns that are not visible from a single session alone.",
    ],
  },
];

export default function CommunityGuidelinesPage() {
  return (
    <>
      <LegalPage
      eyebrow="Community Guidelines"
      title="Short version: be decent, respect boundaries, and do not weaponize anonymity."
      description="These guidelines describe the behavior Meetzo expects from users and the categories of content or conduct that can lead to moderation action."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Community Guidelines Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Fostering a Respectful Environment: We have zero tolerance for harassment, hate speech, or explicit content in public areas. All users are expected to treat one another with dignity and respect at all times.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
