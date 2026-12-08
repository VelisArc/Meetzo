import type { Metadata } from "next";
import DeveloperApiKeyManager from "@/components/DeveloperApiKeyManager";
import WebhookConsole from "@/components/WebhookConsole";

export const metadata: Metadata = {
  title: "Integrations | Meetzo",
  description: "Manage developer API keys, event subscriptions, and webhook delivery history for your Meetzo account.",
};

export default function IntegrationsPage() {
  return <main className="pb-10"><DeveloperApiKeyManager /><WebhookConsole /></main>;
}
