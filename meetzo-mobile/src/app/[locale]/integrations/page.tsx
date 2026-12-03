import type { Metadata } from "next";
import WebhookConsole from "@/components/WebhookConsole";

export const metadata: Metadata = {
  title: "Webhooks | Meetzo",
  description: "Manage event subscriptions and webhook delivery history for your Meetzo account.",
};

export default function IntegrationsPage() {
  return <WebhookConsole />;
}
