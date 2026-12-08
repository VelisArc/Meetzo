import type { Metadata } from "next";
import DebriefHub from "@/components/DebriefHub";

export const metadata: Metadata = {
  title: "Date Debriefs | Meetzo",
  description:
    "Reflect privately after every date, spot your own patterns, and — when you both choose — compare notes with your match. Your notes stay yours.",
  robots: { index: false, follow: false },
};

export default function DebriefPage() {
  return <DebriefHub />;
}
