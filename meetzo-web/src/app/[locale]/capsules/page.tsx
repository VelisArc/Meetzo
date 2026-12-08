import type { Metadata } from "next";
import TimeCapsulesHub from "@/components/TimeCapsulesHub";

export const metadata: Metadata = {
  title: "Time Capsules | Meetzo",
  description: "Seal a letter or a photo for a match, a partner, or your future self, and let it open at the right moment.",
  robots: { index: false, follow: false },
};

export default function CapsulesPage() {
  return <TimeCapsulesHub />;
}
