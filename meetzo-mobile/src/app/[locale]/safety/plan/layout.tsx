import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Shared date safety plan | Meetzo",
  robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};

export default function SharedDatePlanLayout({ children }: { children: React.ReactNode }) {
  return children;
}
