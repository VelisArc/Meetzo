import ChatSystem from '@/components/chat/ChatSystem';
import FriendsList from '@/components/friends/FriendsList';

export default function ChatPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#0a0a0a] pt-24 pb-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto flex flex-col md:flex-row gap-6 items-start justify-center">
        <div className="hidden md:block w-full max-w-[320px] flex-shrink-0">
          <FriendsList />
        </div>
        <div className="flex-1 w-full flex justify-center">
          <ChatSystem />
        </div>
      </div>
    </div>
  );
}
