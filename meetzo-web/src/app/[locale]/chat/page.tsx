"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { MessageCircle, Sparkles } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import ChatWindow from "@/components/ChatWindow";
import { Loading } from "@/components/Loading";
import MatchInbox from "@/components/MatchInbox";
import { getProfile, markMessagesRead } from "@/lib/database";
import { getChatSocket } from "@/lib/socket";
import { useAppStore } from "@/lib/store";
import type { UserProfile } from "@/types";

function ChatContent() {
  const t = useTranslations("chat");
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const { matches, setActiveMatch, addMessage } = useAppStore();
  const currentUid = user?.uid;
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(searchParams.get("match"));
  const [loading, setLoading] = useState(true);
  const [typingMatchIds, setTypingMatchIds] = useState<Record<string, boolean>>({});
  const typingTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const profileRequestRef = useRef(0);

  // Message activity updates match rows frequently. Fetch profiles only when
  // the actual participant set changes, and share the result with inbox + chat.
  const partnerUidsKey = useMemo(() => {
    if (!currentUid) return "";
    return Array.from(new Set(
      matches
        .filter((match) => !match.hiddenBy?.includes(currentUid))
        .map((match) => match.users.find((uid) => uid !== currentUid))
        .filter((uid): uid is string => Boolean(uid)),
    )).sort().join(",");
  }, [matches, currentUid]);

  const loadPartnerProfiles = useCallback(async (showLoading = false) => {
    const requestId = ++profileRequestRef.current;
    if (!currentUid || !partnerUidsKey) {
      setPartnerProfiles(new Map());
      setLoading(false);
      return;
    }
    if (showLoading) setLoading(true);
    const partnerUids = partnerUidsKey.split(",");
    const profiles = await Promise.all(
      partnerUids.map((uid) => getProfile(uid, true).catch(() => null)),
    );
    if (requestId !== profileRequestRef.current) return;
    const map = new Map<string, UserProfile>();
    partnerUids.forEach((uid, index) => {
      const profile = profiles[index];
      if (profile) map.set(uid, profile);
    });
    setPartnerProfiles(map);
    setLoading(false);
  }, [currentUid, partnerUidsKey]);

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    void loadPartnerProfiles(true);
    return () => { profileRequestRef.current += 1; };
  }, [loadPartnerProfiles]);

  // Keep heartbeat-based presence fresh without refetching on every message.
  useEffect(() => {
    if (!currentUid || !partnerUidsKey) return;
    const interval = setInterval(() => { void loadPartnerProfiles(); }, 60_000);
    return () => clearInterval(interval);
  }, [currentUid, partnerUidsKey, loadPartnerProfiles]);

  // Live online/offline and typing state for every row in the merged inbox.
  useEffect(() => {
    if (!currentUid || !partnerUidsKey) return;
    const socket = getChatSocket();
    const partnerUids = partnerUidsKey.split(",");

    const refresh = () => {
      socket.checkPresence(partnerUids)
        .then((online: Record<string, boolean>) => setOnlineMap((previous) => ({ ...previous, ...online })))
        .catch(() => {});
    };
    const handleUpdate = (payload: unknown) => {
      const data = payload as { uid?: string; online?: boolean };
      if (typeof data?.uid !== "string" || typeof data.online !== "boolean") return;
      setOnlineMap((previous) => ({ ...previous, [data.uid as string]: data.online as boolean }));
    };
    const stopTyping = (matchId: string) => {
      if (typingTimersRef.current[matchId]) {
        clearTimeout(typingTimersRef.current[matchId]);
        delete typingTimersRef.current[matchId];
      }
      setTypingMatchIds((previous) => {
        const next = { ...previous };
        delete next[matchId];
        return next;
      });
    };
    const handleTyping = (payload: unknown) => {
      const data = payload as { matchId?: string; fromUid?: string };
      if (typeof data?.matchId !== "string" || !data.matchId || data.fromUid === currentUid) return;
      if (data.fromUid) {
        const match = useAppStore.getState().matches.find((item) => item.id === data.matchId);
        const partnerUid = match?.users.find((uid) => uid !== currentUid);
        if (partnerUid !== data.fromUid) return;
      }
      const matchId = data.matchId;
      setTypingMatchIds((previous) => ({ ...previous, [matchId]: true }));
      if (typingTimersRef.current[matchId]) clearTimeout(typingTimersRef.current[matchId]);
      typingTimersRef.current[matchId] = setTimeout(() => stopTyping(matchId), 5_000);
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
      setTypingMatchIds({});
    };
  }, [currentUid, partnerUidsKey]);

  useEffect(() => {
    if (selectedMatchId && currentUid) {
      const match = useAppStore.getState().matches.find((item) => item.id === selectedMatchId) || null;
      const isVisible = Boolean(match && !match.hiddenBy?.includes(currentUid));
      setActiveMatch(isVisible ? match : null);

      // Selecting an already-read row must not rewrite its state or issue a
      // redundant mark-read request. Fresh matches without messages are not unread.
      const hasUnread = Boolean(isVisible && match?.lastMessageAt && (
        (match.unreadBy || []).includes(currentUid) || (match.unreadCount?.[currentUid] || 0) > 0
      ));
      if (match && hasUnread) {
        useAppStore.setState((state) => ({
          matches: state.matches.map((item) => {
            if (item.id !== selectedMatchId) return item;
            const itemUnread = Boolean(item.lastMessageAt) && (
              (item.unreadBy || []).includes(currentUid) || (item.unreadCount?.[currentUid] || 0) > 0
            );
            if (!itemUnread) return item;
            return {
              ...item,
              unreadBy: (item.unreadBy || []).filter((uid) => uid !== currentUid),
              unreadCount: item.unreadCount ? { ...item.unreadCount, [currentUid]: 0 } : item.unreadCount,
            };
          }),
        }));
        void markMessagesRead(selectedMatchId, currentUid);
      }
    } else {
      setActiveMatch(null);
    }
  }, [selectedMatchId, currentUid, setActiveMatch]);

  // Leaving /chat must close the currently-read thread for global unread handling.
  useEffect(() => () => setActiveMatch(null), [setActiveMatch]);

  const deepLinkMatch = searchParams.get("match");
  useEffect(() => {
    if (deepLinkMatch) setSelectedMatchId(deepLinkMatch);
  }, [deepLinkMatch]);

  // A deleted, hidden, or invalid deep-linked thread always returns to the inbox.
  useEffect(() => {
    if (authLoading || loading || !selectedMatchId || !currentUid) return;
    const match = matches.find((item) => item.id === selectedMatchId);
    if (!match || match.hiddenBy?.includes(currentUid)) setSelectedMatchId(null);
  }, [authLoading, loading, selectedMatchId, currentUid, matches]);

  const handleUnmatch = useCallback((matchId: string) => {
    const state = useAppStore.getState();
    state.setMatches(state.matches.filter((match) => match.id !== matchId));
    setSelectedMatchId((selected) => selected === matchId ? null : selected);
  }, []);

  if (authLoading || loading) {
    return <div className="flex flex-1 items-center justify-center"><Loading label={t("loadingConversations")} size="lg" /></div>;
  }
  if (!user) return null;

  const currentMatch = selectedMatchId
    ? matches.find((match) => match.id === selectedMatchId && !match.hiddenBy?.includes(user.uid)) || null
    : null;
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
        <aside className={`h-full min-h-0 w-full min-w-0 shrink-0 overflow-hidden border-r border-gray-100 bg-surface md:flex md:w-80 lg:w-96 ${selectedMatchId ? "hidden" : "flex"}`}>
          <MatchInbox
            matches={matches}
            partnerProfiles={partnerProfiles}
            currentUid={user.uid}
            selectedMatchId={selectedMatchId}
            onlineMap={onlineMap}
            typingMatchIds={typingMatchIds}
            onSelectMatch={setSelectedMatchId}
            onUnmatch={handleUnmatch}
          />
        </aside>

        <div className={`h-full min-h-0 min-w-0 flex-1 flex-col ${selectedMatchId ? "flex" : "hidden md:flex"}`}>
          {currentMatch && currentPartner ? (
            <ChatWindow
              key={currentMatch.id}
              match={currentMatch}
              currentUid={user.uid}
              partner={currentPartner}
              isUnavailable={isCurrentPartnerUnavailable}
              onBack={() => setSelectedMatchId(null)}
              onNewMessage={(message) => addMessage(currentMatch.id, message)}
            />
          ) : (
            <div className="hidden flex-1 select-none flex-col items-center justify-center bg-gradient-to-b from-gray-50/60 to-gray-100/40 p-8 text-center md:flex">
              <div className="relative mb-6">
                <div className="flex h-24 w-24 items-center justify-center rounded-3xl border border-primary/15 bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 shadow-inner">
                  <MessageCircle size={38} className="text-primary" />
                </div>
                <div className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-white text-primary shadow-md">
                  <Sparkles size={14} />
                </div>
              </div>
              <h3 className="text-xl font-bold tracking-tight text-gray-900">{t("selectConversation")}</h3>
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
