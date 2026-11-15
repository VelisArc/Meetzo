import EcosystemAdmin from "@/components/EcosystemAdmin";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Meetzo Operations | Meetzo", robots: { index: false, follow: false } };
export default function EcosystemAdminPage() { return <EcosystemAdmin />; }
