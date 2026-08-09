"use client";

import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, subscribeToMessages, markMessagesRead } from "@/lib/database";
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
      <div className="flex h-screen items-center justify-center pb-20 md:pt-16">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  const currentMatch = selectedMatchId ? matches.find((m) => m.id === selectedMatchId) : null;
  const currentPartnerUid = currentMatch?.users.find((uid) => uid !== user!.uid);
  const currentPartner = currentPartnerUid ? partnerProfiles.get(currentPartnerUid) : null;

  return (
    <div className="flex h-[100dvh] flex-col md:flex-row md:h-screen">
      <div className={`w-full shrink-0 border-surface-border bg-surface-elevated md:w-80 md:border-r ${selectedMatchId ? "hidden md:block" : ""}`}>
        <div className="border-b border-surface-border px-4 py-4">
          <h2 className="text-lg font-bold text-white">Messages</h2>
          <p className="text-xs text-slate-500">{matches.length} conversation{matches.length !== 1 ? "s" : ""}</p>
        </div>
        <div className="overflow-y-auto md:h-[calc(100vh-73px)]">
          {matches.length === 0 ? (
            <div className="flex flex-col items-center py-16 px-4 text-center">
              <div className="mb-3 rounded-full bg-surface-card p-4">
                <MessageCircle size={32} className="text-slate-600" />
              </div>
              <p className="text-sm font-medium text-slate-400">No conversations yet</p>
              <p className="mt-1 text-xs text-slate-500">Match with people to start chatting</p>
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
                  className={`flex cursor-pointer items-center gap-3 px-4 py-3.5 transition-colors ${
                    isActive ? "bg-primary-500/10 border-l-2 border-primary-500" : "hover:bg-surface-card border-l-2 border-transparent"
                  }`}
                >
                  <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500/20 to-accent-500/20">
                    {partner?.photos[0] ? (
                      <img src={partner.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
                    ) : (
                      <span className="font-bold text-primary-400">{partner?.fullName?.[0] || "?"}</span>
                    )}
                    {match.unreadBy.includes(user!.uid) && (
                      <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface-elevated bg-primary-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-semibold text-white">{partner?.fullName || "Unknown"}</h4>
                    <p className="truncate text-xs text-slate-400">
                      {match.lastMessage || "New match!"}
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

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
          <div className="flex flex-1 flex-col items-center justify-center text-center px-4">
            <div className="mb-4 rounded-full bg-surface-card p-5">
              <MessageCircle size={40} className="text-slate-600" />
            </div>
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
