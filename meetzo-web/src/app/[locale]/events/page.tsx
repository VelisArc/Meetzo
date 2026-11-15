import EventsHub from "@/components/EventsHub";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Circles & Events | Meetzo", description: "Meet people through interest-based circles and safe local events." };

export default function EventsPage() {
  return <EventsHub />;
}
