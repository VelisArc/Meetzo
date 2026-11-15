import PrivacyControlCenter from "@/components/PrivacyControlCenter";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Privacy Control Center | Meetzo", robots: { index: false, follow: false } };
export default function PrivacyControlsPage() { return <PrivacyControlCenter />; }
