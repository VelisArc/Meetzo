"use client";

import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { MessageCircle, Sparkles } from "lucide-react";
import { useHardwareBack } from "@/lib/hardwareBack";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, markMessagesRead } from "@/lib/database";
import { getChatSocket } from "@/lib/socket";
import ChatWindow from "@/components/ChatWindow";
import MatchInbox from "@/components/MatchInbox";
import { Loading } from "@/components/Loading";
import type { Match, UserProfile } from "@/types";

function ChatContent() {
  const t = useTranslations("chat");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, setActiveMatch, setActiveMatchId, addMessage } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [selectedMatchId, setSelectedMatchIdState] = useState<string | null>(searchParams.get("match"));
  const routeMatchParamRef = useRef<string | null>(searchParams.get("match"));
  const backingToInboxRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [typingMatchIds, setTypingMatchIds] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const setSelectedMatchId = useCallback((matchId: string | null) => {
    setSelectedMatchIdState(matchId);
    setActiveMatchId(matchId);
    if (matchId) {
      const match = useAppStore.getState().matches.find((item) => item.id === matchId);
      if (match) setActiveMatch(match);
    } else {
      setActiveMatch(null);
    }
  }, [setActiveMatch, setActiveMatchId]);

  const loadPartnerProfiles = useCallback(async (showLoading = false) => {
    if (!user || matches.length === 0) {
      setPartnerProfiles(new Map());
      setLoading(false);
      return;
    }
    if (showLoading) setLoading(true);
    const partnerUids = Array.from(
      new Set(
        matches
          .map((match) => match.users.find((uid) => uid !== user.uid))
          .filter((uid): uid is string => Boolean(uid)),
      ),
    );
    try {
      const profiles = await Promise.all(partnerUids.map((uid) => getProfile(uid, true).catch(() => null)));
      const map = new Map<string, UserProfile>();
      partnerUids.forEach((uid, index) => {
        const profile = profiles[index];
        if (profile) map.set(uid, profile);
      });
      setPartnerProfiles(map);
    } finally {
      setLoading(false);
    }
  }, [user, matches]);

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    void loadPartnerProfiles();
  }, [loadPartnerProfiles]);

  useEffect(() => {
    const matchParam = searchParams.get("match");
    // Ignore the previous query value while replace() is in flight. Without
    // this guard, the stale URL can reselect the conversation after the first
    // back tap, making the user tap the arrow again.
    if (backingToInboxRef.current && matchParam) return;
    if (backingToInboxRef.current && !matchParam) backingToInboxRef.current = false;
    if (routeMatchParamRef.current === matchParam) return;
    routeMatchParamRef.current = matchParam;
    setSelectedMatchId(matchParam);
  }, [searchParams, setSelectedMatchId]);

  useEffect(() => {
    if (!user || matches.length === 0) return;
    const interval = setInterval(() => {
      void loadPartnerProfiles();
    }, 60_000);
    return () => clearInterval(interval);
  }, [user, matches.length, loadPartnerProfiles]);

  useEffect(() => {
    if (!user || matches.length === 0) return;
    const socket = getChatSocket();
    const partnerUids = matches
      .map((match) => match.users.find((uid) => uid !== user.uid))
      .filter((uid): uid is string => Boolean(uid));
    if (partnerUids.length === 0) return;

    const refresh = () => {
      socket.checkPresence(partnerUids)
        .then((online) => setOnlineMap((previous) => ({ ...previous, ...online })))
        .catch(() => {});
    };
    const handleUpdate = (payload: unknown) => {
      const data = payload as { uid?: string; online?: boolean };
      if (typeof data?.uid !== "string" || typeof data.online !== "boolean") return;
      setOnlineMap((previous) => ({ ...previous, [data.uid as string]: data.online as boolean }));
    };
    const stopTyping = (matchId: string) => {
      const timer = typingTimersRef.current[matchId];
      if (timer) {
        clearTimeout(timer);
        delete typingTimersRef.current[matchId];
      }
      setTypingMatchIds((previous) => {
        const next = { ...previous };
        delete next[matchId];
        return next;
      });
    };
    const handleTyping = (payload: unknown) => {
      const data = payload as { matchId?: string };
      if (typeof data?.matchId !== "string" || !data.matchId) return;
      setTypingMatchIds((previous) => ({ ...previous, [data.matchId as string]: true }));
      const existingTimer = typingTimersRef.current[data.matchId];
      if (existingTimer) clearTimeout(existingTimer);
      typingTimersRef.current[data.matchId] = setTimeout(() => stopTyping(data.matchId as string), 5_000);
    };
    const handleStopTyping = (payload: unknown) => {
      const data = payload as { matchId?: string };
      if (typeof data?.matchId === "string") stopTyping(data.matchId);
    };

    refresh();
    socket.on("presence_update", handleUpdate);
    socket.on("connected", refresh);
    socket.on("partner_typing", handleTyping);
    socket.on("partner_stop_typing", handleStopTyping);
    const interval = setInterval(refresh, 30_000);
    return () => {
      clearInterval(interval);
      socket.off("presence_update", handleUpdate);
      socket.off("connected", refresh);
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
      const match = currentMatches.find((item) => item.id === selectedMatchId) || null;
      setActiveMatch(match || ({ id: selectedMatchId, users: [uid] } as unknown as Match));
      setActiveMatchId(selectedMatchId);
      const hasUnread = Boolean(match?.lastMessageAt && (
        match.unreadBy?.includes(uid) || (match.unreadCount?.[uid] || 0) > 0
      ));
      if (match && hasUnread) {
        useAppStore.setState((state) => ({
          matches: state.matches.map((item) =>
            item.id === selectedMatchId
              ? {
                  ...item,
                  unreadBy: (item.unreadBy || []).filter((id) => id !== uid),
                  unreadCount: item.unreadCount ? { ...item.unreadCount, [uid]: 0 } : item.unreadCount,
                }
              : item,
          ),
        }));
        void markMessagesRead(selectedMatchId, uid);
      }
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

  const handleBackToConversations = useCallback(() => {
    backingToInboxRef.current = true;
    setSelectedMatchId(null);
    router.replace("/chat");
  }, [router, setSelectedMatchId]);

  const handleSelectMatch = useCallback((matchId: string | null) => {
    backingToInboxRef.current = false;
    setSelectedMatchId(matchId);
    router.replace(matchId ? `/chat?match=${encodeURIComponent(matchId)}` : "/chat");
  }, [router, setSelectedMatchId]);

  useHardwareBack(Boolean(selectedMatchId), handleBackToConversations);

  if (authLoading || loading) {
    return <div className="flex flex-1 items-center justify-center"><Loading label={t("loadingConversations")} size="lg" /></div>;
  }
  if (!user) return null;

  const currentMatch = selectedMatchId ? matches.find((match) => match.id === selectedMatchId) : null;
  const currentPartnerUid = currentMatch?.users.find((uid) => uid !== user.uid);
  const currentPartnerProfile = currentPartnerUid ? partnerProfiles.get(currentPartnerUid) : null;
  const currentPartner = currentPartnerProfile
    ? currentPartnerProfile
    : currentPartnerUid
      ? { uid: currentPartnerUid, fullName: t("userUnavailable"), photos: [] } as unknown as UserProfile
      : null;
  const isCurrentPartnerUnavailable = Boolean(currentMatch && currentPartnerUid && !currentPartnerProfile);

  return (
    <div className="relative min-h-0 flex-1">
      <div className="absolute inset-0 flex overflow-hidden">
        <aside className={`w-full shrink-0 border-r border-black/5 bg-surface md:flex md:w-80 lg:w-96 flex-col min-h-0 ${selectedMatchId ? "hidden" : "flex"}`}>
          <MatchInbox
            currentUid={user.uid}
            matches={matches}
            partnerProfiles={partnerProfiles}
            selectedMatchId={selectedMatchId}
            onSelectMatch={handleSelectMatch}
            onlineMap={onlineMap}
            typingMatchIds={typingMatchIds}
          />
        </aside>

        <div className={`min-w-0 min-h-0 flex-1 flex-col ${!selectedMatchId ? "hidden md:flex" : "flex"}`}>
          {currentMatch && currentPartner ? (
            <ChatWindow
              key={currentMatch.id}
              match={currentMatch}
              currentUid={user.uid}
              partner={currentPartner}
              isUnavailable={isCurrentPartnerUnavailable}
              onBack={handleBackToConversations}
              onNewMessage={(message) => addMessage(currentMatch.id, message)}
            />
          ) : (
            <div className="hidden flex-1 select-none flex-col items-center justify-center bg-gradient-to-b from-gray-50/60 to-gray-100/40 p-8 pb-8 text-center md:flex">
              <div className="relative mb-6">
                <div className="flex h-24 w-24 items-center justify-center rounded-3xl border border-primary/15 bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 shadow-inner">
                  <MessageCircle size={38} className="text-primary" />
                </div>
                <div className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-primary shadow-md">
                  <Sparkles size={14} />
                </div>
              </div>
              <h2 className="text-xl font-bold tracking-tight text-gray-900">{t("selectConversation")}</h2>
              <p className="mt-2 max-w-sm text-sm leading-relaxed text-gray-500">{t("selectHint")}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="flex flex-1 items-center justify-center"><Loading /></div>}>
      <ChatContent />
    </Suspense>
  );
}
