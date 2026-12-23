import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Child Safety Standards",
  description: "Meetzo child safety and abuse prevention standards.",
};

export default function ChildSafetyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
