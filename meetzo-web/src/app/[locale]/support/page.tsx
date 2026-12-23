import SupportCenter from "@/components/SupportCenter";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Support Center", robots: { index: false, follow: false } };
export default function SupportPage() { return <SupportCenter />; }
