import type { Metadata } from "next";
import GroupChatsHub from "@/components/GroupChatsHub";

export const metadata: Metadata = {
  title: "Group Chats | Meetzo",
  description:
    "Create private circles, interest groups and community rooms with roles, invites, polls, shared media and group calls.",
  robots: { index: false, follow: false },
};

export default function GroupChatsPage() {
  return <GroupChatsHub />;
}
