"use client";

import { useState, useEffect, Suspense, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, markMessagesRead } from "@/lib/database";
import { getChatSocket } from "@/lib/socket";
import { isRecentlySeen } from "@/lib/lastSeen";
import ChatWindow from "@/components/ChatWindow";
import ProfileImage from "@/components/ProfileImage";
import { Loading } from "@/components/Loading";
import { MessageCircle, Search, Crown } from "lucide-react";
import type { UserProfile } from "@/types";

function ChatContent() {
  const t = useTranslations("chat");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, setActiveMatch, addMessage } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [selectedMatchId, setSelectedMatchIdState] = useState<string | null>(searchParams.get("match"));
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typingMatchIds, setTypingMatchIds] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Update both React state AND URL search params so Navigation/MainLayoutWrapper
  // can reactively detect whether we're inside a chat conversation.
  const setSelectedMatchId = useCallback((matchId: string | null) => {
    setSelectedMatchIdState(matchId);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (matchId) {
        url.searchParams.set("match", matchId);
      } else {
        url.searchParams.delete("match");
      }
      window.history.replaceState({}, "", url.toString());
    }
  }, []);

  const loadPartnerProfiles = useCallback(async (showLoading = false) => {
    if (!user || matches.length === 0) { setLoading(false); return; }
    if (showLoading) setLoading(true);
    const partnerUids = Array.from(
      new Set(
        matches
          .map((m) => m.users.find((uid) => uid !== user.uid))
          .filter((uid): uid is string => Boolean(uid))
      )
    );
    const profiles = await Promise.all(partnerUids.map((uid) => getProfile(uid)));
    const map = new Map<string, UserProfile>();
    partnerUids.forEach((uid, index) => {
      const p = profiles[index];
      if (p) map.set(uid, p);
    });
    setPartnerProfiles(map);
    setLoading(false);
  }, [user, matches]);

  useEffect(() => { if (!authLoading && !user) router.push("/auth"); }, [authLoading, user, router]);
  useEffect(() => { loadPartnerProfiles(); }, [loadPartnerProfiles]);

  // Keep last-seen times fresh in the conversation list (heartbeats land in
  // profiles.last_seen_at; refresh is cheap and re-renders the online dots).
  useEffect(() => {
    if (!user || matches.length === 0) return;
    const interval = setInterval(() => { loadPartnerProfiles(); }, 60_000);
    return () => clearInterval(interval);
  }, [user, matches.length, loadPartnerProfiles]);

  // Live online/offline for the conversation list, backed by the chat
  // worker's socket connections (globally connected from AuthProvider).
  useEffect(() => {
    if (!user || matches.length === 0) return;
    const socket = getChatSocket();
    const partnerUids = matches
      .map((m) => m.users.find((uid) => uid !== user.uid))
      .filter((uid): uid is string => Boolean(uid));
    if (partnerUids.length === 0) return;

    const refresh = () => {
      socket.checkPresence(partnerUids).then((online) => setOnlineMap((prev) => ({ ...prev, ...online }))).catch(() => {});
    };
    const handleUpdate = (payload: unknown) => {
      const data = payload as { uid?: string; online?: boolean };
      if (typeof data?.uid !== "string" || typeof data.online !== "boolean") return;
      setOnlineMap((prev) => ({ ...prev, [data.uid as string]: data.online as boolean }));
    };
    const stopTyping = (matchId: string) => {
      if (typingTimersRef.current[matchId]) {
        clearTimeout(typingTimersRef.current[matchId]);
        delete typingTimersRef.current[matchId];
      }
      setTypingMatchIds((prev) => { const next = { ...prev }; delete next[matchId]; return next; });
    };
    const handleTyping = (payload: unknown) => {
      const data = payload as { matchId?: string };
      if (typeof data?.matchId !== "string" || !data.matchId) return;
      setTypingMatchIds((prev) => ({ ...prev, [data.matchId as string]: true }));
      if (typingTimersRef.current[data.matchId]) clearTimeout(typingTimersRef.current[data.matchId]);
      typingTimersRef.current[data.matchId] = setTimeout(() => stopTyping(data.matchId as string), 5_000);
    };
    const handleStopTyping = (payload: unknown) => {
      const data = payload as { matchId?: string };
      if (typeof data?.matchId === "string") stopTyping(data.matchId);
    };
    const handleConnected = () => refresh();

    refresh();
    socket.on("presence_update", handleUpdate);
    socket.on("connected", handleConnected);
    socket.on("partner_typing", handleTyping);
    socket.on("partner_stop_typing", handleStopTyping);
    const interval = setInterval(refresh, 30_000);
    return () => {
      clearInterval(interval);
      socket.off("presence_update", handleUpdate);
      socket.off("connected", handleConnected);
      socket.off("partner_typing", handleTyping);
      socket.off("partner_stop_typing", handleStopTyping);
      Object.values(typingTimersRef.current).forEach((timer) => clearTimeout(timer));
      typingTimersRef.current = {};
    };
  }, [user, matches]);

  useEffect(() => {
    if (selectedMatchId && user) {
      const match = matches.find((m) => m.id === selectedMatchId) || null;
      setActiveMatch(match);
      if (match && (match.unreadBy || []).includes(user.uid)) {
        // Immediately clear unread status for this match in store
        useAppStore.setState((state) => ({
          matches: state.matches.map((m) =>
            m.id === selectedMatchId
              ? { ...m, unreadBy: (m.unreadBy || []).filter((u) => u !== user.uid) }
              : m
          ),
        }));
        void markMessagesRead(selectedMatchId, user.uid);
      }
    } else {
      setActiveMatch(null);
    }
  }, [selectedMatchId, user, setActiveMatch, matches]);

  // Deep links via ?match= open directly.
  const deepLinkMatch = searchParams.get("match");
  useEffect(() => {
    if (deepLinkMatch) {
      setSelectedMatchId(deepLinkMatch);
    }
  }, [deepLinkMatch, setSelectedMatchId]);

  if (authLoading || loading) {
    return <div className="flex-1 flex items-center justify-center"><Loading label={t("loadingConversations")} size="lg" /></div>;
  }
  if (!user) return null;

  const currentMatch = selectedMatchId ? matches.find((m) => m.id === selectedMatchId) : null;
  const currentPartnerUid = currentMatch?.users.find((uid) => uid !== user!.uid);
  const currentPartnerProfile = currentPartnerUid ? partnerProfiles.get(currentPartnerUid) : null;
  const currentPartner = currentPartnerProfile
    ? currentPartnerProfile
    : currentPartnerUid
      ? { uid: currentPartnerUid, fullName: t("userUnavailable"), photos: [] } as unknown as UserProfile
      : null;
  const isCurrentPartnerUnavailable = !!currentMatch && !!currentPartnerUid && !currentPartnerProfile;

  // Conversations hidden by this user (delete-for-me) never show again.
  const filteredMatches = matches.filter((match) => {
    if (match.hiddenBy?.includes(user!.uid)) return false;
    if (!searchQuery) return true;
    const partnerUid = match.users.find((uid) => uid !== user!.uid);
    const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
    return partner?.fullName?.toLowerCase().includes(searchQuery.toLowerCase());
  });

  return (
    <div className="relative flex h-full min-h-0 flex-1 overflow-hidden bg-surface-muted">
    <div className="absolute inset-0 flex h-full min-h-0 overflow-hidden">
      {/* Sidebar */}
      <div className={`flex w-full min-h-0 shrink-0 flex-col border-r border-primary/[0.06] bg-surface md:w-80 lg:w-96 ${selectedMatchId ? "hidden md:flex" : "flex"}`}>
        <div className="sticky top-0 z-10 border-b border-primary/[0.06] bg-surface/95 px-4 py-3 backdrop-blur-xl">
          <h2 className="mb-2 font-serif text-xl font-medium tracking-tight text-primary">{t("title")}</h2>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
            <input
              type="text"
              placeholder={t("searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-primary/[0.06] bg-surface-muted py-2.5 pl-9 pr-3 text-sm text-primary outline-none transition-all placeholder:text-primary-muted focus:border-primary/20 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="app-scroll min-h-0 flex-1 overflow-y-auto pb-16 overscroll-contain md:pb-0">
          {filteredMatches.length === 0 ? (
            <div className="flex flex-col items-center py-16 px-4 text-center">
              <MessageCircle size={28} className="text-gray-300 mb-3" />
              <p className="text-sm text-gray-400">{matches.length === 0 ? t("noConversations") : t("noResults")}</p>
            </div>
          ) : (
            filteredMatches.map((match) => {
              const partnerUid = match.users.find((uid) => uid !== user!.uid);
              const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
              const isActive = match.id === selectedMatchId;
              const hasUnread = (match.unreadBy || []).includes(user!.uid);
              const isOnline = partnerUid
                ? onlineMap[partnerUid] === true || isRecentlySeen(partner?.lastSeenAt)
                : false;
              return (
                <button
                  key={match.id}
                  onClick={() => setSelectedMatchId(match.id)}
                  className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                    isActive
                      ? "border-l-2 border-primary bg-primary/[0.06]"
                      : hasUnread
                        ? "border-l-2 border-rose-400 bg-rose-50/50 hover:bg-rose-50"
                        : "hover:bg-primary/[0.03]"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="relative shrink-0">
                      <div className="h-12 w-12 overflow-hidden rounded-full bg-surface-muted ring-1 ring-primary/[0.06]">
                        {partner?.photos[0] ? (
                          <ProfileImage src={partner.photos[0]} alt="" width={48} height={48} className="w-full h-full object-cover" fallbackText={partner?.fullName} />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-lg font-bold text-gray-400">{partner?.fullName?.[0] || "?"}</div>
                        )}
                      </div>
                      {isOnline && (
                        <span className="absolute bottom-0 right-0 flex h-3.5 w-3.5">
                          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                          <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className={`text-sm truncate ${hasUnread ? "font-bold text-gray-900" : "font-medium text-gray-700"}`}>
                            {partner?.fullName || t("userUnavailable")}
                          </span>
                          {partner?.planTier !== "free" && <Crown size={10} className="text-amber-500 shrink-0" />}
                        </div>
                        {partner?.age && <span className="text-xs text-gray-400 shrink-0">{partner.age}</span>}
                      </div>
                      {typingMatchIds[match.id] ? (
                        <p className="text-xs truncate mt-0.5 text-primary font-medium flex items-center gap-1.5">
                          <span className="flex gap-0.5">
                            <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "0ms" }} />
                            <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "150ms" }} />
                            <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "300ms" }} />
                          </span>
                          {t("typing")}
                        </p>
                      ) : (
                        <p className={`text-xs truncate mt-0.5 ${hasUnread ? "text-gray-900 font-semibold" : "text-gray-400"}`}>
                          {match.lastMessage || t("newMatch")}
                        </p>
                      )}
                    </div>
                  </div>

                  {hasUnread && (
                    <div className="shrink-0 flex items-center justify-center">
                      <span className="flex h-2.5 w-2.5 rounded-full bg-rose-500 ring-4 ring-rose-100" />
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className={`flex-1 min-w-0 min-h-0 flex flex-col h-full ${!selectedMatchId ? "hidden md:flex" : "flex"}`}>
        {currentMatch && currentPartner ? (
          <ChatWindow
            match={currentMatch}
            currentUid={user.uid}
            partner={currentPartner}
            isUnavailable={isCurrentPartnerUnavailable}
            onBack={() => setSelectedMatchId(null)}
            onNewMessage={(msg) => addMessage(currentMatch.id, msg)}
          />
        ) : (
          <div className="hidden md:flex flex-1 flex-col items-center justify-center bg-gray-50/50">
            <div className="w-20 h-20 rounded-full bg-primary/5 flex items-center justify-center mb-4">
              <MessageCircle size={32} className="text-primary/20" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900">{t("selectConversation")}</h3>
            <p className="mt-1 text-sm text-gray-400">{t("selectHint")}</p>
          </div>
        )}
      </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="flex-1 flex items-center justify-center"><Loading /></div>}>
      <ChatContent />
    </Suspense>
  );
}
