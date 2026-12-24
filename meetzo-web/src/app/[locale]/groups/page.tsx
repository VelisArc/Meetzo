import type { Metadata } from "next";
import GroupsHub from "@/components/GroupsHub";

export const metadata: Metadata = {
  title: "Groups",
  description:
    "Group chats, communities and circles in one place — live conversations, polls, events, group calls and your spaces, with jump-back-in and discovery.",
  robots: { index: false, follow: false },
};

export default function GroupsPage() {
  return <GroupsHub />;
}
