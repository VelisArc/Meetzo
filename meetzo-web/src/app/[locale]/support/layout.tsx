import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Support - Meetzo",
  description: "Meetzo customer, privacy, safety, and billing support.",
};

export default function SupportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
