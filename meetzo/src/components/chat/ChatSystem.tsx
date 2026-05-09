'use client';

import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Shield, Lock, Send, Video, Phone, MoreVertical, UserCircle } from 'lucide-react';

export default function ChatSystem() {
  const [messages, setMessages] = useState([
    { id: 1, text: "Hey! How's it going?", sender: 'them', time: '10:00 AM' },
    { id: 2, text: "Good! Just checking out the new platform.", sender: 'me', time: '10:05 AM' },
    { id: 3, text: "It's super smooth now.", sender: 'them', time: '10:06 AM' }
  ]);
  const [input, setInput] = useState('');

  const handleSend = () => {
    if (!input.trim()) return;
    setMessages([...messages, { id: Date.now(), text: input, sender: 'me', time: new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) }]);
    setInput('');
  };

  return (
    <div className="flex flex-col h-[600px] w-full max-w-2xl bg-white dark:bg-gray-900 rounded-2xl shadow-xl overflow-hidden border border-gray-200 dark:border-gray-800">
      {/* Header */}
      <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-3">
          <div className="relative">
             <UserCircle className="w-10 h-10 text-gray-400" />
             <div className="absolute bottom-0 right-0 w-3 h-3 bg-green-500 rounded-full border-2 border-white dark:border-gray-800"></div>
          </div>
          <div>
            <h3 className="font-semibold text-gray-900 dark:text-white">Alex Doe</h3>
            <p className="text-xs text-green-500 font-medium">Online</p>
          </div>
        </div>
        <div className="flex items-center gap-4 text-gray-500 dark:text-gray-400">
          <Phone className="w-5 h-5 cursor-pointer hover:text-indigo-600 transition-colors" />
          <Video className="w-5 h-5 cursor-pointer hover:text-indigo-600 transition-colors" />
          <MoreVertical className="w-5 h-5 cursor-pointer hover:text-indigo-600 transition-colors" />
        </div>
      </div>

      {/* E2EE Banner */}
      <div className="flex items-center justify-center gap-2 p-2 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 text-xs font-medium border-b border-indigo-100 dark:border-indigo-800/50">
        <Shield className="w-3.5 h-3.5" />
        <span>Messages are End-to-End Encrypted. No one outside of this chat can read them.</span>
        <Lock className="w-3 h-3 ml-1" />
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-gray-50/50 dark:bg-gray-900/50">
        {messages.map((msg) => (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            key={msg.id}
            className={`flex flex-col ${msg.sender === 'me' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[75%] px-4 py-2 rounded-2xl ${
                msg.sender === 'me'
                  ? 'bg-indigo-600 text-white rounded-tr-sm'
                  : 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 rounded-tl-sm border border-gray-100 dark:border-gray-700 shadow-sm'
              }`}
            >
              {msg.text}
            </div>
            <span className="text-[10px] text-gray-400 mt-1">{msg.time}</span>
          </motion.div>
        ))}
      </div>

      {/* Input Area */}
      <div className="p-4 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyPress={(e) => e.key === 'Enter' && handleSend()}
            placeholder="Type an encrypted message..."
            className="flex-1 bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-white rounded-full px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-gray-500"
          />
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={handleSend}
            className="p-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-full transition-colors flex items-center justify-center shadow-md"
          >
            <Send className="w-5 h-5 ml-0.5" />
          </motion.button>
        </div>
      </div>
    </div>
  );
}
