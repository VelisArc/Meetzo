import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Child Safety Standards - Meetzo",
  description: "Meetzo child safety and abuse prevention standards.",
};

export default function ChildSafetyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
