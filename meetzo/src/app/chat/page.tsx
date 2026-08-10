"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, subscribeToMessages, markMessagesRead } from "@/lib/database";
import ChatWindow from "@/components/ChatWindow";
import { MessageCircle, Loader2, Search } from "lucide-react";
import type { UserProfile, ChatMessage } from "@/types";

function ChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, setActiveMatch, messages, setMessages, addMessage } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(searchParams.get("match"));
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    if (matches.length === 0) {
      setLoading(false);
      return;
    }
    loadPartnerProfiles();
  }, [user, matches]);

  useEffect(() => {
    if (selectedMatchId && user) {
      const match = matches.find((m) => m.id === selectedMatchId);
      if (match) {
        setActiveMatch(match);
        subscribeToMessages(selectedMatchId, (msgs: ChatMessage[]) => {
          setMessages(selectedMatchId, msgs);
        });
        markMessagesRead(selectedMatchId, user.uid);
      }
    }
  }, [selectedMatchId, user, matches]);

  const loadPartnerProfiles = async () => {
    setLoading(true);
    const map = new Map<string, UserProfile>();
    for (const match of matches) {
      const partnerUid = match.users.find((uid) => uid !== user!.uid);
      if (partnerUid && !map.has(partnerUid)) {
        const profile = await getProfile(partnerUid);
        if (profile) map.set(partnerUid, profile);
      }
    }
    setPartnerProfiles(map);
    setLoading(false);
  };

  if (authLoading || loading) {
    return (
      <div className="flex h-full w-full items-center justify-center hero-gradient-bg">
        <div className="text-center">
          <Loader2 size={40} className="mx-auto animate-spin text-primary-400" />
          <p className="mt-3 text-sm font-medium text-gray-500">Loading conversations...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  const currentMatch = selectedMatchId ? matches.find((m) => m.id === selectedMatchId) : null;
  const currentPartnerUid = currentMatch?.users.find((uid) => uid !== user!.uid);
  const currentPartner = currentPartnerUid ? partnerProfiles.get(currentPartnerUid) : null;

  const filteredMatches = matches.filter((match) => {
    if (!searchQuery) return true;
    const partnerUid = match.users.find((uid) => uid !== user!.uid);
    const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
    return partner?.fullName?.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="flex h-full w-full bg-white md:bg-transparent overflow-hidden">
      {/* Sidebar List */}
      <div className={`flex flex-col w-full shrink-0 bg-white md:w-80 lg:w-96 md:border-r border-gray-200 z-10 ${selectedMatchId ? "hidden md:flex" : "flex"}`}>
        <div className="border-b border-gray-100 px-4 py-4 md:px-5 shrink-0 bg-white">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-black text-gray-900 tracking-tight">Messages</h2>
            <span className="rounded-full bg-primary-50 px-3 py-1 text-xs font-bold text-primary-600">
              {matches.length}
            </span>
          </div>
          <div className="relative">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search conversations..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl bg-gray-50 py-2.5 pl-10 pr-4 text-sm font-medium text-gray-900 placeholder-gray-400 outline-none transition-all focus:bg-white focus:ring-2 focus:ring-primary-500/20 focus:border-primary-300 border border-transparent"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto bg-white">
          {filteredMatches.length === 0 ? (
            <div className="flex flex-col items-center py-16 px-6 text-center">
              <div className="mb-4 rounded-full bg-gray-50 p-6">
                <MessageCircle size={32} className="text-gray-300" />
              </div>
              <p className="text-base font-bold text-gray-900">
                {matches.length === 0 ? "No conversations yet" : "No results"}
              </p>
              <p className="mt-1 text-sm font-medium text-gray-500">
                {matches.length === 0 ? "Match with people to start chatting" : "Try a different search"}
              </p>
            </div>
          ) : (
            filteredMatches.map((match) => {
              const partnerUid = match.users.find((uid) => uid !== user!.uid);
              const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
              const isActive = match.id === selectedMatchId;
              const hasUnread = match.unreadBy.includes(user!.uid);

              return (
                <div
                  key={match.id}
                  onClick={() => setSelectedMatchId(match.id)}
                  className={`flex cursor-pointer items-center gap-3 px-5 py-4 transition-all duration-200 border-b border-gray-50 last:border-none ${
                    isActive
                      ? "bg-primary-50/50"
                      : "hover:bg-gray-50"
                  }`}
                >
                  <div className="relative shrink-0">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full overflow-hidden bg-gray-100 shadow-sm border border-gray-200/50">
                      {partner?.photos[0] ? (
                        <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="font-bold text-gray-400">{partner?.fullName?.[0] || "?"}</span>
                      )}
                    </div>
                    {hasUnread && (
                      <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-[3px] border-white bg-primary-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between mb-0.5">
                      <h4 className={`text-[15px] truncate ${hasUnread ? "font-bold text-gray-900" : "font-semibold text-gray-700"}`}>
                        {partner?.fullName || "Unknown"}
                      </h4>
                    </div>
                    <p className={`truncate text-[13px] ${hasUnread ? "font-semibold text-gray-900" : "font-medium text-gray-500"}`}>
                      {match.lastMessage || "New match! Say hi 👋"}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className={`flex-1 bg-white relative ${!selectedMatchId ? "hidden md:flex" : "flex"}`}>
        {currentMatch && currentPartner ? (
          <ChatWindow
            match={currentMatch}
            currentUid={user.uid}
            partner={currentPartner}
            onBack={() => setSelectedMatchId(null)}
            onNewMessage={(msg) => addMessage(currentMatch.id, msg)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center px-6 bg-gray-50/50">
            <div className="mb-6 rounded-full bg-white p-8 shadow-sm border border-gray-100 animate-float">
              <MessageCircle size={48} className="text-gray-300" />
            </div>
            <h3 className="text-xl font-black text-gray-800 tracking-tight">Your Messages</h3>
            <p className="mt-2 text-sm font-medium text-gray-500">Choose a conversation from the sidebar to start chatting</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={
      <div className="flex h-full w-full items-center justify-center hero-gradient-bg">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    }>
      <ChatContent />
    </Suspense>
  );
}
