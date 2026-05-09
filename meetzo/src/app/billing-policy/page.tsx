import type { Metadata } from "next";

import { LegalPage, type LegalSection } from "@/components/legal-page";
import { siteConfig } from "@/lib/site";

export const metadata: Metadata = {
  title: "Billing, Payments, and Refund Policy",
  description:
    "Learn how Meetzo handles premium memberships, Stripe checkout, payment verification, renewals, cancellations, pricing transparency, and refund requests.",
};

const sections: LegalSection[] = [
  {
    title: "Purpose of this billing policy",
    body: [
      "This Billing, Payments, and Refund Policy explains how Meetzo presents premium plans, processes payments, verifies successful transactions, and handles cancellations or refund-related requests. It should be read together with our Terms of Use and Privacy Policy.",
      "This page is designed to answer practical questions before and after checkout so users understand what they are paying for, what provider may process the payment, and what happens if a transaction fails, is interrupted, or requires support review.",
    ],
  },
  {
    title: "Premium plans and what they unlock",
    items: [
      "Meetzo may offer monthly or yearly premium memberships.",
      "Premium access may unlock advanced matching filters, stronger reporting tools, priority-style queue handling, or related account controls described inside the product at the time of purchase.",
      "Features, limits, and included controls may evolve over time as the product changes, but the checkout flow should clearly show the plan currently being purchased.",
      "If a feature is experimental, region-limited, or browser-dependent, Meetzo may note that in the product or support materials.",
    ],
  },
  {
    title: "Payment processor and Stripe",
    body: [
      "Meetzo uses Stripe or a comparable payment service provider to create secure payment orders, display checkout interfaces, confirm transaction status, and return payment identifiers needed for membership activation.",
      "When Stripe is used, your card, UPI, wallet, banking, or other supported payment details are handled through the payment provider's secure flow rather than being stored directly by Meetzo. Meetzo may still receive transaction metadata such as order identifiers, payment identifiers, currency, amount, status, and timestamps for billing operations, support, fraud prevention, and compliance.",
    ],
    note: "Where Stripe or another provider applies its own customer-facing terms, privacy notice, dispute handling rules, or supported payment-method requirements, those provider terms may also apply to the transaction.",
  },
  {
    title: "How checkout works",
    items: [
      "When you select a premium plan, Meetzo generates a payment order associated with your account and the selected plan.",
      "The checkout window should display the plan amount, currency, and provider workflow before payment is finalized.",
      "After a successful payment attempt, Meetzo verifies the provider response before activating premium access.",
      "If payment is authorized but the account does not update immediately, Meetzo may need a short delay or support review to reconcile the order safely.",
    ],
  },
  {
    title: "Transaction verification and account activation",
    body: [
      "Meetzo uses payment verification logic to confirm that the order, payment identifier, and provider signature or equivalent confirmation are valid before activating premium status. This helps reduce fraud, duplicate activation, and accidental mismatches between accounts.",
      "In some cases, activation may temporarily remain pending if the network was interrupted, the provider callback was delayed, or the browser window was closed too early. If that happens, contact support and include the order id, payment id, account email, and plan selected so we can investigate.",
    ],
  },
  {
    title: "Currencies, taxes, and pricing display",
    body: [
      "Prices are displayed in the currency shown inside the Meetzo product at the time of checkout. Taxes, levies, platform fees, banking charges, conversion costs, or regional payment surcharges may depend on the payment method, issuing bank, jurisdiction, or provider requirements.",
      "Where tax or fee treatment varies by region, the amount shown in the checkout flow is the amount that should control unless applicable law requires otherwise. Currency conversion or foreign transaction fees charged by your bank or wallet provider are generally outside Meetzo's control.",
    ],
  },
  {
    title: "Renewals, duration, and cancellation expectations",
    body: [
      "If a premium plan is one-time or prepaid for a fixed duration, access should remain active for the stated plan period unless the account is suspended for policy violations or a payment is reversed.",
      "If recurring billing is introduced or enabled in the future, Meetzo aims to describe that clearly at checkout and provide a practical way to manage or cancel the subscription before the next charge where the provider supports it.",
      "If your plan does not renew automatically, buying premium again creates a new paid access period rather than extending a hidden subscription.",
    ],
  },
  {
    title: "Refunds and non-delivery situations",
    body: [
      "Meetzo offers a strict 7-day money-back guarantee. If you are not satisfied with your premium membership or have not used the premium features, you may request a full refund within 7 days of purchase. Otherwise, refund availability may depend on applicable law, payment-provider rules, the type of plan purchased, whether premium benefits were delivered, and whether a payment was reversed or disputed.",
      "Meetzo may consider refunds, credits, or corrective action where a technical issue caused a charge without successful activation, where duplicate charges occurred, or where law requires a refund right. We may decline refund requests where premium access was correctly delivered and materially used, subject to applicable consumer law.",
    ],
    items: [
      "If you believe you were charged twice, contact support with both order ids or payment ids.",
      "If checkout succeeded but premium did not activate, contact support before filing a chargeback if possible so we can attempt a faster correction.",
      "If a bank reversal, payment dispute, or chargeback occurs, premium status may be suspended while the issue is reviewed.",
    ],
  },
  {
    title: "Failed, blocked, or abandoned payments",
    body: [
      "A payment may fail or remain incomplete for many reasons, including insufficient funds, provider-side risk checks, invalid payment details, expired methods, bank declines, browser interruptions, security settings, or temporary network issues.",
      "Meetzo does not control every decline decision made by the payment provider, bank, or wallet. If a payment fails, you can usually retry with another supported method or contact the relevant provider for more detail.",
    ],
  },
  {
    title: "Fraud prevention and abuse controls",
    body: [
      "Meetzo may delay, decline, reverse, or review suspicious transactions where needed to protect users, prevent abuse, respond to chargeback risk, or comply with legal obligations. Signals may include inconsistent account behavior, repeated failed attempts, provider risk responses, or moderation concerns tied to the account.",
      "We may also limit premium activation on accounts that are suspended, under active enforcement review, or associated with verified fraud, payment abuse, or ban evasion.",
    ],
  },
  {
    title: "Data associated with billing",
    body: [
      "Meetzo may keep limited billing records such as plan id, order id, payment id, amount, currency, timestamps, premium status, and support correspondence related to the transaction. We use these records to verify payments, answer support requests, maintain financial controls, and investigate disputes or abuse.",
      "For more detail about how transaction-related data is handled, read our Privacy Policy.",
    ],
  },
  {
    title: "Support and escalation path",
    items: [
      `For billing help, email ${siteConfig.supportEmail}.`,
      `For privacy questions related to transaction data, email ${siteConfig.privacyEmail}.`,
      "Include the account email, plan selected, order id, payment id, date of payment, and a short explanation of the issue.",
      "Do not send full card numbers, CVV values, banking passwords, OTP codes, or other unnecessary financial secrets to support.",
    ],
  },
  {
    title: "Changes to this policy",
    body: [
      "Meetzo may update this policy when premium features, providers, regions, renewal structures, or legal requirements change. The updated date at the top of the policy reflects the latest published revision.",
      "Material changes should be reflected in the checkout flow, product settings, or this page before they are relied on for future purchases.",
    ],
  },
];

export default function BillingPolicyPage() {
  return (
    <>
      <LegalPage
      eyebrow="Billing Policy"
      title="A clearer billing and payments policy for Meetzo premium memberships."
      description="This policy explains how Meetzo premium plans, Stripe checkout, payment verification, refunds, cancellations, and support handling work."
      lastUpdated={siteConfig.legalLastUpdated}
      sections={sections}
    />

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-800">
        <h2 className="text-2xl font-bold mb-4 text-gray-900 dark:text-white">Expanded Billing Policy Details</h2>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Transparent Subscription and Payment Terms: All transactions are securely processed through our certified payment gateways. Subscriptions automatically renew unless canceled, and refund requests are handled on a case-by-case basis.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">In addition to the core principles outlined above, it is crucial to understand the nuanced ways in which these policies apply to your daily interaction with our platform. We continuously monitor industry best practices and regulatory updates to ensure that our approach remains at the forefront of digital safety and compliance. This ongoing commitment requires us to regularly update our internal protocols and public-facing guidelines.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Furthermore, we encourage all users to actively participate in maintaining the integrity of our community. By familiarizing yourself thoroughly with these comprehensive guidelines, you contribute to a more secure, respectful, and enjoyable environment for everyone. We believe that transparency is a two-way street, and we are dedicated to providing you with the clarity and detail necessary to make informed decisions about your digital footprint.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Our dedicated compliance team works tirelessly to interpret complex legal frameworks and translate them into actionable, easily understandable policies. This involves rigorous collaboration with external legal counsel, privacy advocates, and security experts. The result is a robust set of rules designed not to restrict your freedom, but to protect it by establishing clear boundaries and expectations.</p>
        <p className="mb-4 text-gray-600 dark:text-gray-300">Should you require further clarification on any specific point within this document, our support channels remain open and ready to assist. We prioritize clear communication and aim to resolve any ambiguities swiftly. Thank you for taking the time to review these vital operational details.</p>
      </div>

    </>
  );
}
