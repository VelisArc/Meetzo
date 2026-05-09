import FriendsList from '@/components/friends/FriendsList';
import Link from 'next/link';

export default function FriendsPage() {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-[#0a0a0a] pt-24 pb-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto flex flex-col md:flex-row gap-8 items-start justify-center">
        <div className="w-full md:w-auto flex-shrink-0 flex justify-center">
          <FriendsList />
        </div>
        <div className="flex-1 w-full max-w-lg bg-white dark:bg-gray-900 rounded-2xl p-8 shadow-xl border border-gray-200 dark:border-gray-800 flex flex-col items-center justify-center text-center h-[600px]">
          <div className="w-20 h-20 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 rounded-full flex items-center justify-center mb-6">
             <svg className="w-10 h-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
             </svg>
          </div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Connect with People</h2>
          <p className="text-gray-500 dark:text-gray-400 mb-8 max-w-sm">
            Find your friends, make new connections, and start chatting securely with End-to-End Encryption.
          </p>
          <Link href="/chat" className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-xl transition-all shadow-md hover:shadow-lg">
            Go to Chat
          </Link>
        </div>
      </div>
    </div>
  );
}
