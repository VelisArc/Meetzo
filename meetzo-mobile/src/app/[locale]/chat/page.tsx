"use client";
import { useHardwareBack } from "@/lib/hardwareBack";

import { useState, useEffect, Suspense, useCallback, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, markMessagesRead } from "@/lib/database";
import { formatMessagePreview } from "@/lib/messagePreview";
import { getChatSocket } from "@/lib/socket";
import { isRecentlySeen } from "@/lib/lastSeen";
import ChatWindow from "@/components/ChatWindow";
import ProfileImage from "@/components/ProfileImage";
import { Loading } from "@/components/Loading";
import { MessageCircle, Search, Crown, Sparkles, ShieldCheck } from "lucide-react";
import type { UserProfile } from "@/types";

function formatMessageTime(isoString: string | null | undefined, labels: { justNow: string; yesterday: string }): string {
  if (!isoString) return "";
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffMs < 60 * 1000) {
      return labels.justNow;
    }
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return labels.yesterday;
    }
    if (diffDays < 7) {
      return d.toLocaleDateString([], { weekday: "short" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function ChatContent() {
  const t = useTranslations("chat");
  const tc = useTranslations("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, setActiveMatch, setActiveMatchId, addMessage, messages } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [selectedMatchId, setSelectedMatchIdState] = useState<string | null>(searchParams.get("match"));
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typingMatchIds, setTypingMatchIds] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Update React state and store so Navigation/MainLayoutWrapper
  // instantly and reactively hide the bottom bar and remove padding during conversation.
  const setSelectedMatchId = useCallback((matchId: string | null) => {
    setSelectedMatchIdState(matchId);
    setActiveMatchId(matchId);
    if (matchId) {
      const m = useAppStore.getState().matches.find((item) => item.id === matchId);
      if (m) setActiveMatch(m);
    } else {
      setActiveMatch(null);
    }
  }, [setActiveMatch, setActiveMatchId]);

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
    const profiles = await Promise.all(partnerUids.map((uid) => getProfile(uid, true)));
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
  useEffect(() => {
    const matchParam = searchParams.get("match");
    if (matchParam && matchParam !== selectedMatchId) {
      setSelectedMatchId(matchParam);
    } else if (matchParam) {
      setActiveMatchId(matchParam);
    }
  }, [searchParams, selectedMatchId, setSelectedMatchId, setActiveMatchId]);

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
    const uid = user?.uid;
    if (selectedMatchId && uid) {
      const currentMatches = useAppStore.getState().matches;
      const match = currentMatches.find((m) => m.id === selectedMatchId) || null;
      setActiveMatch(match || ({ id: selectedMatchId, users: [uid] } as unknown as import("@/types").Match));
      setActiveMatchId(selectedMatchId);

      // Only update store if this match actually has unread status for this user (avoids infinite re-renders)
      if (match?.unreadBy?.includes(uid)) {
        useAppStore.setState((state) => ({
          matches: state.matches.map((m) =>
            m.id === selectedMatchId
              ? { ...m, unreadBy: (m.unreadBy || []).filter((u) => u !== uid) }
              : m
          ),
        }));
      }
      void markMessagesRead(selectedMatchId, uid);
    } else {
      setActiveMatch(null);
      setActiveMatchId(null);
    }
  }, [selectedMatchId, user?.uid, setActiveMatch, setActiveMatchId]);

  useEffect(() => {
    return () => {
      setActiveMatch(null);
      setActiveMatchId(null);
    };
  }, [setActiveMatch, setActiveMatchId]);

  // Deep links via ?match= open directly.
  const deepLinkMatch = searchParams.get("match");
  useEffect(() => {
    if (deepLinkMatch) {
      setSelectedMatchId(deepLinkMatch);
    }
  }, [deepLinkMatch, setSelectedMatchId]);

  const handleBackToConversations = useCallback(() => {
    setSelectedMatchId(null);
    router.replace("/chat");
  }, [router, setSelectedMatchId]);

  // Android back returns from an open conversation to the list, matching the
  // visible back arrow; without it the press did nothing because the route
  // never changed.
  useHardwareBack(Boolean(selectedMatchId), handleBackToConversations);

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
    <div className="flex-1 min-h-0 relative">
    <div className="absolute inset-0 flex overflow-hidden">
      {/* Sidebar */}
      <div className={`w-full shrink-0 bg-surface border-r border-black/5 md:w-80 lg:w-96 flex flex-col min-h-0 ${selectedMatchId ? "hidden md:flex" : "flex"}`}>
        <div className="sticky top-0 z-10 px-4 py-3 border-b border-black/5 bg-surface">
          <h2 className="text-lg font-bold text-primary mb-2">{t("title")}</h2>
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-muted" />
            <input
              type="text"
              placeholder={t("searchPlaceholder")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-surface-muted rounded-xl py-2 pl-9 pr-3 text-sm text-primary placeholder-primary-muted outline-none focus:ring-2 focus:ring-primary/20 transition-all"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto min-h-0 pb-16 md:pb-0">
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
              const storedMsgs = messages.get(match.id) || [];
              const calculatedUnread = storedMsgs.filter((m) => m.senderUid !== user!.uid && !m.read).length;
              const unreadCount = calculatedUnread > 0 ? calculatedUnread : (hasUnread ? 1 : 0);

              return (
                <button
                  key={match.id}
                  onClick={() => setSelectedMatchId(match.id)}
                  className={`w-full flex items-center gap-3.5 px-4 py-3.5 text-left transition-all duration-150 border-b border-gray-100/80 hover:bg-gray-50/80 active:bg-gray-100/70 ${
                    isActive
                      ? "bg-rose-50/50 border-l-4 border-l-rose-500 pl-3"
                      : hasUnread
                        ? "bg-rose-50/30 border-l-4 border-l-rose-400 pl-3"
                        : ""
                  }`}
                >
                  {/* Avatar with Online/Offline Indicator */}
                  <div className="relative shrink-0">
                    <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-white shadow-xs bg-gray-100 flex items-center justify-center">
                      {partner?.photos[0] ? (
                        <ProfileImage
                          src={partner.photos[0]}
                          alt={partner?.fullName || "User"}
                          width={48}
                          height={48}
                          className="w-full h-full object-cover"
                          fallbackText={partner?.fullName}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-lg font-bold text-gray-400 bg-gradient-to-br from-gray-100 to-gray-200">
                          {partner?.fullName?.[0] || "?"}
                        </div>
                      )}
                    </div>
                    {isOnline && (
                      <span className="absolute bottom-0 right-0 flex h-3.5 w-3.5">
                        <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                        <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                      </span>
                    )}
                  </div>

                  {/* Details */}
                  <div className="min-w-0 flex-1">
                    {/* Row 1: Name + Age + Badges on Left, Message Timestamp on Right */}
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-[15px] leading-tight truncate ${hasUnread ? "font-bold text-gray-900" : "font-semibold text-gray-800"}`}>
                          {partner?.fullName || t("userUnavailable")}
                        </span>
                        {partner?.age && (
                          <span className="text-[13px] font-medium text-gray-400 shrink-0">
                            {partner.age}
                          </span>
                        )}
                        {partner?.planTier && partner.planTier !== "free" && (
                          <Crown size={12} className="text-amber-500 fill-amber-500 shrink-0" />
                        )}
                        {partner?.verified === "verified" && (
                          <ShieldCheck size={13} className="text-blue-500 fill-blue-100 shrink-0" />
                        )}
                      </div>
                      {match.lastMessageAt && (
                        <span className={`text-[11px] font-medium shrink-0 tracking-tight ${hasUnread ? "text-rose-500 font-semibold" : "text-gray-400"}`}>
                          {formatMessageTime(match.lastMessageAt, { justNow: tc("justNow"), yesterday: tc("yesterday") })}
                        </span>
                      )}
                    </div>

                    {/* Row 2: Message preview on Left, Unread badge on Right */}
                    <div className="flex items-center justify-between gap-2">
                      {typingMatchIds[match.id] ? (
                        <p className="text-xs truncate text-primary font-medium flex items-center gap-1.5">
                          <span className="flex gap-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
                            <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
                          </span>
                          {t("typing")}
                        </p>
                      ) : match.lastMessage ? (
                        <p className={`text-xs truncate ${hasUnread ? "text-gray-900 font-semibold" : "text-gray-500"}`}>
                          {formatMessagePreview(match.lastMessage)}
                        </p>
                      ) : hasUnread ? (
                        <p className="text-xs truncate text-rose-600 font-semibold flex items-center gap-1">
                          New message received
                        </p>
                      ) : (
                        <p className="text-xs truncate text-primary/80 font-medium flex items-center gap-1">
                          <Sparkles size={11} className="text-primary shrink-0" />
                          {t("newMatch")}
                        </p>
                      )}

                      {/* Unread count pill badge */}
                      {hasUnread && unreadCount > 0 && (
                        <span className="shrink-0 min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[11px] font-bold text-white bg-gradient-to-r from-rose-500 to-pink-500 rounded-full shadow-xs">
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* Chat Area */}
      <div className={`flex-1 min-w-0 min-h-0 flex flex-col ${!selectedMatchId ? "hidden md:flex" : "flex"}`}>
        {currentMatch && currentPartner ? (
          <ChatWindow
            key={currentMatch.id}
            match={currentMatch}
            currentUid={user.uid}
            partner={currentPartner}
            isUnavailable={isCurrentPartnerUnavailable}
            onBack={handleBackToConversations}
            onNewMessage={(msg) => addMessage(currentMatch.id, msg)}
          />
        ) : (
          <div className="hidden md:flex flex-1 flex-col items-center justify-center bg-gradient-to-b from-gray-50/60 to-gray-100/40 p-8 text-center select-none pb-8">
            <div className="relative mb-6">
              <div className="w-24 h-24 rounded-3xl bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 border border-primary/15 flex items-center justify-center shadow-inner">
                <MessageCircle size={38} className="text-primary" />
              </div>
              <div className="absolute -top-1 -right-1 w-7 h-7 rounded-full bg-white shadow-md flex items-center justify-center text-primary">
                <Sparkles size={14} />
              </div>
            </div>
            <h3 className="text-xl font-bold text-gray-900 tracking-tight">{t("selectConversation")}</h3>
            <p className="mt-2 text-sm text-gray-500 max-w-sm leading-relaxed">{t("selectHint")}</p>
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
