'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Search, UserPlus, MessageSquare, MoreHorizontal, UserCircle } from 'lucide-react';

const mockFriends = [
  { id: 1, name: 'Sarah Connor', status: 'online', lastActive: 'Now' },
  { id: 2, name: 'John Smith', status: 'offline', lastActive: '2h ago' },
  { id: 3, name: 'Elena Rodriguez', status: 'online', lastActive: 'Now' },
  { id: 4, name: 'Michael Chang', status: 'busy', lastActive: 'In a meeting' },
];

export default function FriendsList() {
  const [search, setSearch] = useState('');

  const filteredFriends = mockFriends.filter(f =>
    f.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex flex-col w-full max-w-sm bg-white dark:bg-gray-900 rounded-2xl shadow-xl overflow-hidden border border-gray-200 dark:border-gray-800 h-[600px]">
      <div className="p-4 border-b border-gray-200 dark:border-gray-800">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Friends</h2>
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            className="p-2 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 rounded-full hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
          >
            <UserPlus className="w-5 h-5" />
          </motion.button>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search friends..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-gray-100 dark:bg-gray-800 border-none rounded-xl text-sm focus:ring-2 focus:ring-indigo-500/50 outline-none text-gray-900 dark:text-gray-100 placeholder:text-gray-500 transition-all"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {filteredFriends.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500 space-y-2">
            <UserCircle className="w-12 h-12 opacity-20" />
            <p className="text-sm">No friends found.</p>
          </div>
        ) : (
          <div className="space-y-1">
            {filteredFriends.map((friend, i) => (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                key={friend.id}
                className="flex items-center justify-between p-3 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-800/50 cursor-pointer group transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <UserCircle className="w-10 h-10 text-gray-400" />
                    <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white dark:border-gray-900 ${
                      friend.status === 'online' ? 'bg-green-500' :
                      friend.status === 'busy' ? 'bg-red-500' : 'bg-gray-400'
                    }`}></div>
                  </div>
                  <div>
                    <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{friend.name}</h4>
                    <p className="text-xs text-gray-500">{friend.lastActive}</p>
                  </div>
                </div>

                <div className="flex items-center opacity-0 group-hover:opacity-100 transition-opacity gap-2">
                  <button className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 rounded-lg transition-colors">
                    <MessageSquare className="w-4 h-4" />
                  </button>
                  <button className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors">
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
