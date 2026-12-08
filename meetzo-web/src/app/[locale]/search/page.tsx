import type { Metadata } from "next";
import AdvancedSearchPage from "@/components/AdvancedSearchPage";

export const metadata: Metadata = {
  title: "Profile search | Meetzo",
  description: "Search profiles with detailed preferences and keep your favorite searches close.",
  robots: { index: false, follow: false },
};

export default function SearchPage() {
  return <AdvancedSearchPage />;
}
