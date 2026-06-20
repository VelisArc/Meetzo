import ChatSystem from "@/components/chat/ChatSystem";
import FriendsList from "@/components/friends/FriendsList";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

export default function ChatPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto grid max-w-7xl gap-6 px-4 pb-16 pt-28 sm:px-6 lg:grid-cols-[1fr_0.46fr] lg:pt-32">
        <ChatSystem />
        <FriendsList />
      </main>
      <SiteFooter />
    </div>
  );
}
