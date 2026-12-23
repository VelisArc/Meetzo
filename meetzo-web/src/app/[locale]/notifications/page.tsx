import type { Metadata } from "next";
import NotificationCenter from "@/components/NotificationCenter";

export const metadata: Metadata = { title: "Notifications", description: "View updates and manage notification delivery preferences." };

export default function NotificationsPage() { return <NotificationCenter />; }
