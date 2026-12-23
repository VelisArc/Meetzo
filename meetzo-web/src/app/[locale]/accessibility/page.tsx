import type { Metadata } from "next";
import AccessibilityCenter from "@/components/AccessibilityCenter";

export const metadata: Metadata = { title: "Accessibility settings", description: "Set display and motion preferences for Meetzo." };

export default function AccessibilityPage() { return <AccessibilityCenter />; }
