"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, subscribeToMessages, markMessagesRead } from "@/lib/firestore";
import ChatWindow from "@/components/ChatWindow";
import { MessageCircle, Loader2 } from "lucide-react";
import type { UserProfile, ChatMessage } from "@/types";

function ChatContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, activeMatch, setActiveMatch, messages, setMessages, addMessage } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(searchParams.get("match"));
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user || matches.length === 0) {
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
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  const currentMatch = selectedMatchId ? matches.find((m) => m.id === selectedMatchId) : null;
  const currentPartnerUid = currentMatch?.users.find((uid) => uid !== user!.uid);
  const currentPartner = currentPartnerUid ? partnerProfiles.get(currentPartnerUid) : null;

  return (
    <div className="flex h-screen flex-col md:flex-row">
      {/* Sidebar */}
      <div className={`w-full shrink-0 border-surface-border bg-surface-elevated md:w-80 md:border-r ${selectedMatchId ? "hidden md:block" : ""}`}>
        <div className="border-b border-surface-border px-4 py-4">
          <h2 className="text-lg font-bold text-white">Messages</h2>
        </div>
        <div className="overflow-y-auto">
          {matches.length === 0 ? (
            <div className="flex flex-col items-center py-12 text-center">
              <MessageCircle size={40} className="mb-3 text-slate-600" />
              <p className="text-sm text-slate-500">No conversations yet</p>
            </div>
          ) : (
            matches.map((match) => {
              const partnerUid = match.users.find((uid) => uid !== user!.uid);
              const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
              const isActive = match.id === selectedMatchId;

              return (
                <div
                  key={match.id}
                  onClick={() => setSelectedMatchId(match.id)}
                  className={`flex cursor-pointer items-center gap-3 border-b border-surface-border px-4 py-3 transition-colors ${
                    isActive ? "bg-primary-500/10" : "hover:bg-surface-card"
                  }`}
                >
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary-500/20">
                    {partner?.photos[0] ? (
                      <img src={partner.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
                    ) : (
                      <span className="font-bold text-primary-400">{partner?.fullName?.[0] || "?"}</span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold text-white">{partner?.fullName || "Unknown"}</h4>
                    <p className="truncate text-xs text-slate-400">
                      {match.lastMessage || "New match!"}
                    </p>
                  </div>
                  {match.unreadBy.includes(user!.uid) && (
                    <div className="h-2.5 w-2.5 rounded-full bg-primary-500" />
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Chat area */}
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
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <MessageCircle size={48} className="mb-4 text-slate-600" />
            <h3 className="text-lg font-semibold text-slate-400">Select a conversation</h3>
            <p className="mt-1 text-sm text-slate-500">Choose a match to start chatting</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={
      <div className="flex h-screen items-center justify-center">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    }>
      <ChatContent />
    </Suspense>
  );
}
