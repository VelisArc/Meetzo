import type { Metadata } from "next";
import MeetupConcierge from "@/components/MeetupConcierge";

export const metadata: Metadata = { title: "Meetups | Meetzo", description: "Plan a meetup with your matches." };

export default function MeetupsPage() { return <MeetupConcierge />; }
