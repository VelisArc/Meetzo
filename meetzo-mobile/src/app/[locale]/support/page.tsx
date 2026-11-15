import SupportCenter from "@/components/SupportCenter";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Support Center | Meetzo", robots: { index: false, follow: false } };
export default function SupportPage() { return <SupportCenter />; }
