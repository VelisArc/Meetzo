import TrustedContactAccept from "@/components/TrustedContactAccept";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Trusted Contact Invitation | Meetzo", robots: { index: false, follow: false } };
export default function TrustedContactPage() { return <TrustedContactAccept />; }
