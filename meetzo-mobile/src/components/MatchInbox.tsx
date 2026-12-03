"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowUpDown,
  CheckCircle,
  Crown,
  Flame,
  LifeBuoy,
  MapPin,
  MessageCircle,
  MoreVertical,
  Pin,
  Search,
  ShieldAlert,
  Sparkles,
  User,
  UserX,
  X,
  Zap,
} from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { useAppStore } from "@/lib/store";
import { decodeLegacyMessageContent, unmatchUser } from "@/lib/database";
import { formatMessagePreview } from "@/lib/messagePreview";
import { formatProfileLocation } from "@/lib/profileLocation";
import { isRecentlySeen } from "@/lib/lastSeen";
import { isPremiumActive } from "@/lib/plans";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import type { Match, UserProfile } from "@/types";

type InboxCategory = "all" | "unread" | "new" | "online";
type InboxSort = "recent" | "newest" | "alpha";

function hasMatchUnread(match: Match, currentUid: string): boolean {
  if (!match.lastMessageAt) return false;
  return (match.unreadBy || []).includes(currentUid) || (match.unreadCount?.[currentUid] || 0) > 0;
}

interface MatchInboxProps {
  currentUid: string;
  matches: Match[];
  partnerProfiles: Map<string, UserProfile>;
  selectedMatchId: string | null;
  onSelectMatch: (matchId: string | null) => void;
  onlineMap: Record<string, boolean>;
  typingMatchIds: Record<string, boolean>;
}

export default function MatchInbox({
  currentUid,
  matches,
  partnerProfiles,
  selectedMatchId,
  onSelectMatch,
  onlineMap,
  typingMatchIds,
}: MatchInboxProps) {
  const router = useRouter();
  const tm = useTranslations("matches");
  const t = useTranslations("chat");
  const tc = useTranslations("common");
  const ts = useTranslations("supportCenter");
  const { messages, profile, setMatches } = useAppStore();
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<InboxCategory>("all");
  const [sortBy, setSortBy] = useState<InboxSort>("recent");
  const [activeDropdownMatchId, setActiveDropdownMatchId] = useState<string | null>(null);
  const [unmatchTarget, setUnmatchTarget] = useState<{ match: Match; profile: UserProfile } | null>(null);
  const [inspectProfile, setInspectProfile] = useState<UserProfile | null>(null);
  const [pinnedMatchIds, setPinnedMatchIds] = useState<string[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  const visibleMatches = useMemo(
    () => matches.filter((match) => !match.hiddenBy?.includes(currentUid)),
    [matches, currentUid],
  );

  const partnerFor = useCallback(
    (match: Match) => {
      const partnerUid = match.users.find((uid) => uid !== currentUid);
      return partnerUid ? partnerProfiles.get(partnerUid) ?? null : null;
    },
    [currentUid, partnerProfiles],
  );

  const isOnline = useCallback(
    (match: Match) => {
      const partnerUid = match.users.find((uid) => uid !== currentUid);
      const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
      return Boolean(partnerUid && (onlineMap[partnerUid] || isRecentlySeen(partner?.lastSeenAt, now || undefined)));
    },
    [currentUid, partnerProfiles, onlineMap, now],
  );

  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      const accountKey = `meetzo_pinned_matches_${currentUid}`;
  const stored = localStorage.getItem(accountKey);
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      setPinnedMatchIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
    } catch {
      setPinnedMatchIds([]);
    }
  }, [currentUid]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!(event.target as HTMLElement)?.closest(".match-menu-container")) {
        setActiveDropdownMatchId(null);
      }
    };
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      visibleMatches.map(async (match) => [
        match.id,
        (await decodeLegacyMessageContent(match.lastMessage || "", currentUid)).content,
      ] as const),
    )
      .then((rows) => {
        if (!cancelled) setPreviews(Object.fromEntries(rows));
      })
      .catch(() => {
        if (!cancelled) setPreviews({});
      });
    return () => {
      cancelled = true;
    };
  }, [currentUid, visibleMatches]);

  const togglePinMatch = (matchId: string) => {
    setPinnedMatchIds((previous) => {
      const next = previous.includes(matchId)
        ? previous.filter((id) => id !== matchId)
        : [...previous, matchId];
      try {
        localStorage.setItem(`meetzo_pinned_matches_${currentUid}`, JSON.stringify(next));
      } catch {
        // Pinning still works for this session when storage is unavailable.
      }
      return next;
    });
    setActiveDropdownMatchId(null);
  };

  const filteredMatches = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return visibleMatches
      .filter((match) => {
        const partner = partnerFor(match);
        if (category === "unread" && !hasMatchUnread(match, currentUid)) return false;
        if (category === "new" && match.lastMessageAt) return false;
        if (category === "online" && !isOnline(match)) return false;
        if (!query) return true;
        return [partner?.fullName, partner?.bio, formatProfileLocation(partner)]
          .filter(Boolean)
          .some((value) => value!.toLowerCase().includes(query));
      })
      .sort((a, b) => {
        const pinnedA = pinnedMatchIds.includes(a.id);
        const pinnedB = pinnedMatchIds.includes(b.id);
        if (pinnedA !== pinnedB) return pinnedA ? -1 : 1;
        if (sortBy === "alpha") {
          return (partnerFor(a)?.fullName || "").localeCompare(partnerFor(b)?.fullName || "");
        }
        if (sortBy === "newest") {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        const timeA = new Date(a.lastMessageAt || a.createdAt).getTime();
        const timeB = new Date(b.lastMessageAt || b.createdAt).getTime();
        return timeB - timeA;
      });
  }, [visibleMatches, searchQuery, category, currentUid, isOnline, partnerFor, pinnedMatchIds, sortBy]);

  const newMatches = filteredMatches.filter((match) => !match.lastMessageAt);
  const conversations = filteredMatches.filter((match) => Boolean(match.lastMessageAt));
  const newMatchesTotal = visibleMatches.filter((match) => !match.lastMessageAt).length;
  const unreadTotal = visibleMatches.filter((match) => hasMatchUnread(match, currentUid)).length;
  const onlineTotal = visibleMatches.filter(isOnline).length;
  const isFreePlan = !isPremiumActive(profile);
  const monthlyMatchesUsed = useMemo(() => {
    const today = new Date();
    return matches.filter((match) => {
      if (!match.createdAt) return false;
      const createdAt = new Date(match.createdAt);
      return createdAt.getFullYear() === today.getFullYear() && createdAt.getMonth() === today.getMonth();
    }).length;
  }, [matches]);

  const formatMatchTime = (isoString?: string | null) => {
    if (!isoString || !now) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
    if (minutes < 1) return tc("justNow");
    if (minutes < 60) return `${minutes}m`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days === 1) return tc("yesterday");
    if (days < 7) return `${days}d`;
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const confirmUnmatch = async () => {
    if (!unmatchTarget) return;
    const matchId = unmatchTarget.match.id;
    setUnmatchTarget(null);
    setActionError(null);
    try {
      const removed = await unmatchUser(matchId);
      if (!removed) throw new Error("Unmatch request failed");
      setMatches(useAppStore.getState().matches.filter((match) => match.id !== matchId));
      if (selectedMatchId === matchId) onSelectMatch(null);
    } catch (error) {
      console.warn("Unmatch failed:", error);
      setActionError(t("actionFailed"));
    }
  };

  const renderAvatar = (partner: UserProfile | null, online: boolean, large = false) => (
    <div className="relative shrink-0">
      <div className={`${large ? "h-16 w-16" : "h-12 w-12 sm:h-14 sm:w-14"} overflow-hidden rounded-full bg-primary/5`}>
        {partner?.photos[0] ? (
          <ProfileImage
            src={partner.photos[0]}
            alt={partner.fullName || t("userUnavailable")}
            width={large ? 64 : 56}
            height={large ? 64 : 56}
            className="h-full w-full rounded-full object-cover"
            fallbackText={partner.fullName}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-lg font-bold text-primary/40">
            {partner?.fullName?.[0] || "?"}
          </div>
        )}
      </div>
      {online && (
        <span className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 shadow-sm" title={tm("activeNow")} />
      )}
      {!online && partner?.verified === "verified" && (
        <span className="absolute bottom-0 right-0 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-blue-500">
          <CheckCircle size={9} className="text-white" strokeWidth={3} />
        </span>
      )}
    </div>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface">
      <div className="mx-auto w-full min-w-0 max-w-full px-3.5 pb-24 pt-4 md:pb-4">
        <div className="mb-4 flex min-w-0 items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-2xl font-black tracking-tight text-primary">{t("title")}</h1>
              {visibleMatches.length > 0 && (
                <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">
                  {visibleMatches.length}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-xs text-primary-muted">{tm("subtitle")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {visibleMatches.length > 0 && <div className="relative">
              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as InboxSort)}
                aria-label={tm("sortRecent")}
                className="max-w-[122px] cursor-pointer appearance-none truncate rounded-xl border border-primary/10 bg-white px-2.5 py-2 pr-7 text-xs font-semibold text-primary shadow-xs focus:outline-none"
              >
                <option value="recent">{tm("sortRecent")}</option>
                <option value="newest">{tm("sortNewest")}</option>
                <option value="alpha">{tm("sortName")}</option>
              </select>
              <ArrowUpDown size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-primary-muted" />
            </div>}
            <button type="button" onClick={() => router.push("/support")} aria-label={ts("title")} title={ts("title")} className="grid h-10 w-10 place-items-center rounded-xl border border-primary/10 bg-white text-primary-muted transition hover:bg-primary/5 hover:text-primary"><LifeBuoy size={17} /></button>
          </div>
        </div>

        {isFreePlan && (
          <div className="mb-4 flex min-w-0 items-center justify-between gap-2.5 rounded-2xl border border-amber-500/20 bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-primary/5 p-3 shadow-xs">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 text-white shadow-md shadow-amber-500/20">
                <Crown size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <h2 className="truncate text-xs font-bold text-primary">{tm("monthlyFreeTitle")}</h2>
                  <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900">
                    {tm("monthlyBadge", { used: String(Math.min(monthlyMatchesUsed, 3)) })}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-relaxed text-primary-muted">
                  {monthlyMatchesUsed >= 3
                    ? tm("monthlyLimitReached")
                    : tm("monthlyRemaining", { count: Math.max(0, 3 - monthlyMatchesUsed) })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => router.push("/premium")}
              className="shrink-0 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow-xs transition-all active:scale-95"
            >
              {tm("upgrade")}
            </button>
          </div>
        )}

        {visibleMatches.length > 0 && (
          <div className="mb-5 space-y-3">
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={tm("searchMatches")}
                className="w-full rounded-xl border border-primary/10 bg-white py-2.5 pl-9 pr-9 text-xs text-primary shadow-xs transition-all focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/10"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={tc("reset")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-primary-muted hover:text-primary"
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4">
              <button
                type="button"
                onClick={() => setCategory("all")}
                aria-pressed={category === "all"}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "all" ? "bg-primary text-white shadow-xs" : "bg-primary/5 text-primary-muted hover:bg-primary/10"}`}
              >
                {tm("allMatches", { count: visibleMatches.length })}
              </button>
              <button
                type="button"
                onClick={() => setCategory("unread")}
                aria-pressed={category === "unread"}
                className={`flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "unread" ? "bg-rose-500 text-white" : "bg-rose-50 text-rose-600 hover:bg-rose-100"}`}
              >
                <span>{tm("unread")}</span>
                {unreadTotal > 0 && <span className={`rounded-full px-1.5 text-[10px] ${category === "unread" ? "bg-white text-rose-600" : "bg-rose-500 text-white"}`}>{unreadTotal}</span>}
              </button>
              <button
                type="button"
                onClick={() => setCategory("online")}
                aria-pressed={category === "online"}
                className={`flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "online" ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}
              >
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                <span>{tm("onlineNow")}</span>
                {onlineTotal > 0 && <span className={`rounded-full px-1.5 text-[10px] ${category === "online" ? "bg-white text-emerald-700" : "bg-emerald-600 text-white"}`}>{onlineTotal}</span>}
              </button>
              <button
                type="button"
                onClick={() => setCategory("new")}
                aria-pressed={category === "new"}
                className={`flex items-center justify-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "new" ? "bg-primary text-white" : "bg-primary/5 text-primary-muted hover:bg-primary/10"}`}
              >
                <Sparkles size={11} className="text-amber-500" />
                <span>{tm("newMatchesCount", { count: newMatchesTotal })}</span>
              </button>
            </div>
          </div>
        )}

        {actionError && <p role="alert" className="mb-3 text-xs font-medium text-rose-600">{actionError}</p>}

        {visibleMatches.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 shadow-inner">
              <Flame size={36} className="text-primary" />
            </div>
            <h2 className="mb-1.5 text-xl font-bold text-primary">{tm("noMatchesYet")}</h2>
            <p className="mb-6 max-w-xs text-xs leading-relaxed text-primary-muted">{tm("noMatchesDesc")}</p>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-md active:scale-95"
            >
              <Flame size={14} />
              <span>{tm("startSwiping")}</span>
            </button>
          </div>
        ) : filteredMatches.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-16 text-center">
            <MessageCircle size={30} className="mb-3 text-primary/25" />
            <p className="text-sm text-primary-muted">{t("noResults")}</p>
          </div>
        ) : (
          <>
            {newMatches.length > 0 && (
              <section className="mb-6" aria-label={tm("newMatches")}>
                <div className="mb-2.5 flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-primary">{tm("newMatches")}</h2>
                  <span className="flex items-center gap-1 text-[11px] font-bold text-amber-600">
                    <Sparkles size={11} aria-hidden="true" /> {tm("instantSparks")}
                  </span>
                </div>
                <div className="scrollbar-hide flex w-full min-w-0 gap-3 overflow-x-auto pb-2 pt-1">
                  {newMatches.map((match) => {
                    const partner = partnerFor(match);
                    const online = isOnline(match);
                    return (
                      <button
                        type="button"
                        key={match.id}
                        onClick={() => onSelectMatch(match.id)}
                        className="group flex shrink-0 flex-col items-center gap-1.5 focus:outline-none"
                      >
                        <div className={`rounded-full bg-gradient-to-tr p-[2.5px] shadow-md transition-transform group-hover:scale-105 ${match.viaSuperLike ? "from-violet-500 via-purple-500 to-fuchsia-400" : "from-rose-500 via-pink-500 to-amber-400"}`}>
                          <div className="rounded-full bg-white p-[2px]">{renderAvatar(partner, online, true)}</div>
                        </div>
                        <span className="max-w-[76px] truncate text-center text-xs font-bold text-primary">
                          {partner?.fullName?.split(" ")[0] || t("userUnavailable")}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {conversations.length > 0 && (
              <section aria-label={tm("messages")}>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-primary">{tm("messages")}</h2>
                  <span className="text-[11px] font-medium text-primary-muted">{tm("chatsCount", { count: conversations.length })}</span>
                </div>
                <div className="space-y-2">
                  {conversations.map((match) => {
                    const partner = partnerFor(match);
                    const partnerLocation = formatProfileLocation(partner);
                    const hasUnread = hasMatchUnread(match, currentUid);
                    const storedMessages = messages.get(match.id) || [];
                    const calculatedUnread = storedMessages.filter((message) => message.senderUid !== currentUid && !message.read).length;
                    const unreadCount = Math.max(match.unreadCount?.[currentUid] || 0, calculatedUnread, hasUnread ? 1 : 0);
                    const isPinned = pinnedMatchIds.includes(match.id);
                    const online = isOnline(match);
                    const isActive = selectedMatchId === match.id;

                    return (
                      <article
                        key={match.id}
                        className={`relative flex w-full min-w-0 items-center gap-2 rounded-2xl border p-3 shadow-xs transition-all ${isActive ? "border-primary/25 bg-primary/5" : hasUnread ? "border-rose-200/60 bg-rose-50/20" : isPinned ? "border-amber-200/60 bg-amber-50/20" : match.viaSuperLike ? "border-violet-200/70 bg-violet-50/30" : "border-black/5 bg-white hover:border-black/10"}`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectMatch(match.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden text-left focus:outline-none"
                        >
                          {renderAvatar(partner, online)}
                          <div className="min-w-0 flex-1 overflow-hidden">
                            <div className="flex min-w-0 items-center justify-between gap-1.5">
                              <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
                                <h3 className={`truncate text-sm ${hasUnread ? "font-extrabold text-gray-900" : "font-bold text-primary"}`}>
                                  {partner?.fullName || t("userUnavailable")}
                                </h3>
                                {partner?.age && <span className="shrink-0 text-xs font-normal text-primary-muted">{partner.age}</span>}
                                {partner?.planTier && partner.planTier !== "free" && <Crown size={12} className="shrink-0 text-amber-500" />}
                                {isPinned && <Pin size={11} className="shrink-0 rotate-45 fill-amber-500 text-amber-500" />}
                                {match.viaSuperLike && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-violet-700" title={tm("matchedViaSuperLike")}>
                                    <Zap size={8} className="fill-violet-700" /> Super
                                  </span>
                                )}
                              </div>
                              <span className={`shrink-0 text-[11px] ${hasUnread ? "font-bold text-rose-600" : "font-medium text-primary-muted"}`}>
                                {formatMatchTime(match.lastMessageAt || match.createdAt)}
                              </span>
                            </div>
                            <div className="mt-0.5 flex min-w-0 items-center justify-between gap-1.5">
                              {typingMatchIds[match.id] ? (
                                <p className="min-w-0 flex-1 truncate text-xs font-medium text-primary">{t("typing")}</p>
                              ) : (
                                <p className={`min-w-0 flex-1 truncate text-xs ${hasUnread ? "font-semibold text-gray-900" : "text-primary-muted"}`}>
                                  {match.lastMessage
                                    ? formatMessagePreview(previews[match.id] ?? match.lastMessage)
                                    : hasUnread ? tm("newMessageReceived") : tm("sayHello")}
                                </p>
                              )}
                              {hasUnread && unreadCount > 0 && (
                                <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-1.5 text-[11px] font-bold text-white">
                                  {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                              )}
                            </div>
                            {partnerLocation && (
                              <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-primary-muted/80">
                                <MapPin size={10} className="shrink-0 text-rose-400" />
                                <span className="truncate">{partnerLocation}</span>
                              </p>
                            )}
                          </div>
                        </button>
                        {partner && (
                          <div className="match-menu-container relative shrink-0">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                setActiveDropdownMatchId(activeDropdownMatchId === match.id ? null : match.id);
                              }}
                              className="flex min-h-11 min-w-11 items-center justify-center rounded-full p-2 text-primary-muted transition-colors hover:bg-black/5 hover:text-primary"
                              aria-label={tm("options")}
                              aria-expanded={activeDropdownMatchId === match.id}
                            >
                              <MoreVertical size={16} />
                            </button>
                            {activeDropdownMatchId === match.id && (
                              <div className="absolute right-0 top-10 z-30 w-44 rounded-2xl border border-primary/10 bg-white/95 py-1.5 text-left shadow-xl backdrop-blur-xl">
                                <button type="button" onClick={() => togglePinMatch(match.id)} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5">
                                  <Pin size={14} className={isPinned ? "fill-amber-500 text-amber-500" : "text-gray-400"} />
                                  <span>{isPinned ? tm("unpin") : tm("pinToTop")}</span>
                                </button>
                                <button type="button" onClick={() => { setInspectProfile(partner); setActiveDropdownMatchId(null); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5">
                                  <User size={14} className="text-gray-400" />
                                  <span>{tm("viewProfile")}</span>
                                </button>
                                <button type="button" onClick={() => { setUnmatchTarget({ match, profile: partner }); setActiveDropdownMatchId(null); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-50">
                                  <UserX size={14} />
                                  <span>{tm("unmatch")}</span>
                                </button>
                                <button type="button" onClick={() => { setInspectProfile(partner); setActiveDropdownMatchId(null); }} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-50">
                                  <ShieldAlert size={14} />
                                  <span>{tm("reportBlock")}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {unmatchTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setUnmatchTarget(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="unmatch-title" className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-500"><UserX size={24} /></div>
            <h2 id="unmatch-title" className="mb-1.5 text-base font-bold text-gray-900">{tm("unmatchTitle", { name: unmatchTarget.profile.fullName })}</h2>
            <p className="mb-6 text-xs leading-relaxed text-gray-500">{tm("unmatchBody")}</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setUnmatchTarget(null)} className="flex-1 rounded-full bg-gray-100 py-2.5 text-xs font-semibold text-gray-600 hover:bg-gray-200">{tc("cancel")}</button>
              <button type="button" onClick={() => void confirmUnmatch()} className="flex-1 rounded-full bg-amber-500 py-2.5 text-xs font-semibold text-white hover:bg-amber-600">{tm("confirmUnmatch")}</button>
            </div>
          </div>
        </div>
      )}

      {inspectProfile && (
        <ProfileDetailSheet
          profile={inspectProfile}
          isOpen
          onClose={() => setInspectProfile(null)}
          currentUid={currentUid}
          matched
          onMessage={() => {
            const match = matches.find((item) => item.users.includes(inspectProfile.uid));
            onSelectMatch(match?.id ?? null);
            setInspectProfile(null);
          }}
        />
      )}
    </div>
  );
}
