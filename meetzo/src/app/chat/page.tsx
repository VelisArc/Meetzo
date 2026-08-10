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
      <div className="flex h-[100dvh] items-center justify-center pt-2 pb-24 md:pl-64 md:pt-0 md:pb-0 hero-gradient">
        <div className="text-center">
          <Loader2 size={40} className="mx-auto animate-spin text-primary-400" />
          <p className="mt-3 text-sm text-gray-500">Loading conversations...</p>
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
    <div className="flex h-[100dvh] pt-2 pb-24 md:pl-64 md:pt-0 md:pb-0 hero-gradient overflow-hidden">
      {/* Sidebar */}
      <div className={`flex flex-col w-full shrink-0 bg-white/90 backdrop-blur-xl md:w-80 md:border-r md:border-gray-100 ${selectedMatchId ? "hidden md:block" : ""}`}>
        <div className="border-b border-gray-100 px-4 py-3 md:px-5 md:py-4 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-gray-900 md:text-lg">Messages</h2>
            <span className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-semibold text-primary-600">
              {matches.length}
            </span>
          </div>
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl bg-gray-50 py-2 pl-9 pr-3 text-sm text-gray-900 placeholder-gray-400 outline-none ring-1 ring-gray-200 focus:ring-2 focus:ring-primary-500/30 transition-all"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {filteredMatches.length === 0 ? (
            <div className="flex flex-col items-center py-16 px-4 text-center">
              <div className="mb-4 rounded-full bg-gray-100 p-5">
                <MessageCircle size={28} className="text-gray-400" />
              </div>
              <p className="text-sm font-medium text-gray-500">
                {matches.length === 0 ? "No conversations yet" : "No results"}
              </p>
              <p className="mt-1 text-xs text-gray-400">
                {matches.length === 0 ? "Match with people to start chatting" : "Try different search"}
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
                  className={`flex cursor-pointer items-center gap-3 px-4 py-3 transition-all duration-200 ${
                    isActive
                      ? "bg-primary-50 border-l-2 border-primary-500"
                      : "hover:bg-gray-50 border-l-2 border-transparent"
                  }`}
                >
                  <div className="relative shrink-0">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full overflow-hidden bg-gray-200 md:h-11 md:w-11">
                      {partner?.photos[0] ? (
                        <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                      ) : (
                        <span className="font-bold text-primary-500 text-sm">{partner?.fullName?.[0] || "?"}</span>
                      )}
                    </div>
                    {hasUnread && (
                      <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-primary-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <h4 className={`text-sm font-semibold truncate ${hasUnread ? "text-gray-900" : "text-gray-700"}`}>
                        {partner?.fullName || "Unknown"}
                      </h4>
                    </div>
                    <p className={`truncate text-xs ${hasUnread ? "text-gray-700 font-medium" : "text-gray-400"}`}>
                      {match.lastMessage || "New match!"}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className={`flex-1 ${!selectedMatchId ? "hidden md:flex" : "flex"}`}>
        {currentMatch && currentPartner ? (
          <ChatWindow
            match={currentMatch}
            currentUid={user.uid}
            partner={currentPartner}
            onBack={() => setSelectedMatchId(null)}
            onNewMessage={(msg) => addMessage(currentMatch.id, msg)}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center text-center px-4 bg-gray-50/50">
            <div className="mb-5 rounded-full bg-gray-100 p-6 animate-float">
              <MessageCircle size={40} className="text-gray-300" />
            </div>
            <h3 className="text-lg font-bold text-gray-600">Select a conversation</h3>
            <p className="mt-2 text-sm text-gray-400">Choose a match to start chatting</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={
      <div className="flex h-[100dvh] items-center justify-center pt-2 pb-24 md:pl-64 md:pt-0 md:pb-0 hero-gradient">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    }>
      <ChatContent />
    </Suspense>
  );
}
