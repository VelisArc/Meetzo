import EventCheckin from "@/components/EventCheckin";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Event Check-in | Meetzo", robots: { index: false, follow: false } };
export default function EventCheckinPage() { return <EventCheckin />; }
