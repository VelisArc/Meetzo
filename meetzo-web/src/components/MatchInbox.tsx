"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowUpDown,
  CheckCircle,
  Crown,
  Flame,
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
import { decodeLegacyMessageContent, unmatchUser } from "@/lib/database";
import { isRecentlySeen } from "@/lib/lastSeen";
import { formatMessagePreview } from "@/lib/messagePreview";
import { isPremiumActive } from "@/lib/plans";
import { formatProfileLocation } from "@/lib/profileLocation";
import { useAppStore } from "@/lib/store";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import type { Match, UserProfile } from "@/types";

const LEGACY_PIN_STORAGE_KEY = "meetzo_pinned_matches";
const PIN_STORAGE_PREFIX = "meetzo_pinned_matches:";

type InboxCategory = "all" | "unread" | "new" | "online" | "pinned";
type InboxSort = "recent" | "newest" | "alpha";

interface MatchInboxProps {
  matches: Match[];
  partnerProfiles: Map<string, UserProfile>;
  currentUid: string;
  selectedMatchId: string | null;
  onlineMap: Record<string, boolean>;
  typingMatchIds: Record<string, boolean>;
  onSelectMatch: (matchId: string) => void;
  onUnmatch: (matchId: string) => void;
}

function getPartnerUid(match: Match, currentUid: string): string | undefined {
  return match.users.find((uid) => uid !== currentUid);
}

function hasMatchUnread(match: Match, currentUid: string): boolean {
  if (!match.lastMessageAt) return false;
  return (match.unreadBy || []).includes(currentUid) || (match.unreadCount?.[currentUid] || 0) > 0;
}

function parsePinnedIds(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return Array.from(new Set(value.filter((id): id is string => typeof id === "string")));
  } catch {
    return [];
  }
}

function TypingDots() {
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: "0ms" }} />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: "150ms" }} />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary" style={{ animationDelay: "300ms" }} />
    </span>
  );
}

/** The complete match inbox shared by the responsive chat list and desktop sidebar. */
export default function MatchInbox({
  matches,
  partnerProfiles,
  currentUid,
  selectedMatchId,
  onlineMap,
  typingMatchIds,
  onSelectMatch,
  onUnmatch,
}: MatchInboxProps) {
  const router = useRouter();
  const t = useTranslations("matches");
  const tChat = useTranslations("chat");
  const tc = useTranslations("common");
  const myProfile = useAppStore((state) => state.profile);
  const storedMessages = useAppStore((state) => state.messages);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<InboxCategory>("all");
  const [sortBy, setSortBy] = useState<InboxSort>("recent");
  const [activeDropdownMatchId, setActiveDropdownMatchId] = useState<string | null>(null);
  const [unmatchTarget, setUnmatchTarget] = useState<{ match: Match; profile: UserProfile } | null>(null);
  const [inspectProfile, setInspectProfile] = useState<UserProfile | null>(null);
  const [pinnedMatchIds, setPinnedMatchIds] = useState<string[]>([]);
  const [decodedPreviews, setDecodedPreviews] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(0);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (!(event.target as HTMLElement | null)?.closest?.(".match-menu-container")) {
        setActiveDropdownMatchId(null);
      }
    };
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, []);

  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  // Pins are private to an account. Existing unscoped pins are copied forward
  // once so the merge does not discard a user's current conversation order.
  useEffect(() => {
    if (!currentUid) {
      setPinnedMatchIds([]);
      return;
    }
    const scopedKey = PIN_STORAGE_PREFIX + currentUid;
    try {
      const scoped = localStorage.getItem(scopedKey);
      const legacy = scoped === null ? localStorage.getItem(LEGACY_PIN_STORAGE_KEY) : null;
      const next = parsePinnedIds(scoped ?? legacy);
      setPinnedMatchIds(next);
      if (scoped === null && legacy !== null) {
        localStorage.setItem(scopedKey, JSON.stringify(next));
      }
    } catch {
      setPinnedMatchIds([]);
    }
  }, [currentUid]);

  const visibleMatches = useMemo(
    () => matches.filter((match) => !match.hiddenBy?.includes(currentUid)),
    [matches, currentUid],
  );

  // Initial match rows can still contain legacy ciphertext. Recover it locally
  // for display when this device has a key; realtime previews are already decoded.
  useEffect(() => {
    let cancelled = false;
    const rows = visibleMatches.filter((match) => Boolean(match.lastMessage));
    if (rows.length === 0) {
      setDecodedPreviews({});
      return;
    }

    void Promise.all(rows.map(async (match) => {
      const raw = match.lastMessage || "";
      try {
        const decoded = await decodeLegacyMessageContent(raw, currentUid);
        const preview = decoded.legacyEncrypted && !decoded.recovered
          ? tChat("messageUnavailable")
          : formatMessagePreview(decoded.content);
        return [match.id, preview] as const;
      } catch {
        return [match.id, formatMessagePreview(raw)] as const;
      }
    })).then((entries) => {
      if (!cancelled) setDecodedPreviews(Object.fromEntries(entries));
    });

    return () => { cancelled = true; };
  }, [visibleMatches, currentUid, tChat]);

  const isUserOnline = useCallback((partnerUid?: string, partner?: UserProfile | null) => {
    if (partnerUid && onlineMap[partnerUid] === true) return true;
    if (!partner?.lastSeenAt || !now) return false;
    return isRecentlySeen(partner.lastSeenAt, now);
  }, [now, onlineMap]);

  const filteredMatches = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = visibleMatches.filter((match) => {
      const partnerUid = getPartnerUid(match, currentUid);
      const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;

      if (category === "unread" && !hasMatchUnread(match, currentUid)) return false;
      if (category === "new" && match.lastMessageAt) return false;
      if (category === "online" && !isUserOnline(partnerUid, partner)) return false;
      if (category === "pinned" && !pinnedMatchIds.includes(match.id)) return false;

      if (query) {
        const name = (partner?.fullName || "").toLowerCase();
        const bio = (partner?.bio || "").toLowerCase();
        const location = formatProfileLocation(partner).toLowerCase();
        return name.includes(query) || bio.includes(query) || location.includes(query);
      }
      return true;
    });

    return list.sort((a, b) => {
      const isPinnedA = pinnedMatchIds.includes(a.id);
      const isPinnedB = pinnedMatchIds.includes(b.id);
      if (isPinnedA && !isPinnedB) return -1;
      if (!isPinnedA && isPinnedB) return 1;

      if (sortBy === "alpha") {
        const nameA = partnerProfiles.get(getPartnerUid(a, currentUid) || "")?.fullName || "";
        const nameB = partnerProfiles.get(getPartnerUid(b, currentUid) || "")?.fullName || "";
        return nameA.localeCompare(nameB);
      }
      if (sortBy === "newest") {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      const timeA = new Date(a.lastMessageAt || a.createdAt).getTime();
      const timeB = new Date(b.lastMessageAt || b.createdAt).getTime();
      return timeB - timeA;
    });
  }, [visibleMatches, partnerProfiles, currentUid, category, searchQuery, sortBy, pinnedMatchIds, isUserOnline]);

  const monthlyMatchesUsed = useMemo(() => {
    if (!now) return 0;
    const currentDate = new Date(now);
    return matches.filter((match) => {
      if (!match.createdAt) return false;
      const createdAt = new Date(match.createdAt);
      return createdAt.getFullYear() === currentDate.getFullYear() && createdAt.getMonth() === currentDate.getMonth();
    }).length;
  }, [matches, now]);

  const recentMatches = filteredMatches.filter((match) => !match.lastMessageAt);
  const conversations = filteredMatches.filter((match) => Boolean(match.lastMessageAt));
  const newMatchesTotal = visibleMatches.filter((match) => !match.lastMessageAt).length;
  const unreadMatchesTotal = visibleMatches.filter((match) => hasMatchUnread(match, currentUid)).length;
  const onlineMatchesTotal = visibleMatches.filter((match) => {
    const partnerUid = getPartnerUid(match, currentUid);
    return isUserOnline(partnerUid, partnerUid ? partnerProfiles.get(partnerUid) : null);
  }).length;
  const pinnedMatchesTotal = visibleMatches.filter((match) => pinnedMatchIds.includes(match.id)).length;
  const isFreePlan = !isPremiumActive(myProfile);

  const formatMatchTime = (isoString?: string | null) => {
    if (!isoString || !now) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    const mins = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
    if (mins < 1) return tc("justNow");
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days === 1) return tc("yesterday");
    if (days < 7) return `${days}d`;
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const togglePinMatch = (matchId: string) => {
    setPinnedMatchIds((previous) => {
      const exists = previous.includes(matchId);
      const next = exists ? previous.filter((id) => id !== matchId) : [...previous, matchId];
      try {
        localStorage.setItem(PIN_STORAGE_PREFIX + currentUid, JSON.stringify(next));
      } catch {
        // Storage can be unavailable; the in-memory order still works.
      }
      return next;
    });
    setActiveDropdownMatchId(null);
  };

  return (
    <div className="h-full min-h-0 w-full min-w-0 overflow-y-auto overflow-x-hidden bg-surface">
      <div className="mx-auto w-full min-w-0 max-w-3xl px-4 py-4 pb-6 sm:px-6 md:max-w-none md:px-3 md:py-3 lg:px-4">
        <div className="mb-4 flex items-center justify-between gap-2 md:mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-2xl font-black tracking-tight text-primary sm:text-3xl md:text-xl lg:text-2xl">
                {tChat("title")}
              </h1>
              {visibleMatches.length > 0 && (
                <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                  {visibleMatches.length}
                </span>
              )}
            </div>
          </div>

          {visibleMatches.length > 0 && (
            <div className="relative shrink-0">
              <select
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as InboxSort)}
                className="cursor-pointer appearance-none rounded-xl border border-primary/10 bg-white py-2 pl-3 pr-8 text-xs font-semibold text-primary shadow-xs transition-colors hover:border-primary/20 focus:outline-none md:pl-2 md:text-[11px]"
              >
                <option value="recent">{t("sortRecent")}</option>
                <option value="newest">{t("sortNewest")}</option>
                <option value="alpha">{t("sortName")}</option>
              </select>
              <ArrowUpDown size={12} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-primary-muted" />
            </div>
          )}
        </div>

        {isFreePlan && (
          <div className="mb-3 flex min-h-10 items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 text-xs text-amber-950">
            <span className="flex min-w-0 items-center gap-2">
              <Crown size={15} className="shrink-0 text-amber-700" />
              <span className="truncate" title={t("monthlyFreeTitle")}>{t("monthlyFreeTitle")}</span>
              <span className="shrink-0 font-bold">{t("monthlyBadge", { used: String(Math.min(monthlyMatchesUsed, 1)) })}</span>
            </span>
            <button type="button" onClick={() => router.push("/premium")} className="min-h-10 shrink-0 rounded-lg px-1 font-bold text-amber-900 hover:underline">
              {t("upgrade")}
            </button>
          </div>
        )}

        {visibleMatches.length > 0 && (
          <div className="mb-5 min-w-0 space-y-3 md:mb-4">
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t("searchMatches")}
                className="w-full rounded-xl border border-primary/10 bg-white py-2.5 pl-9 pr-9 text-xs text-primary shadow-xs transition-all focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/10"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-primary-muted hover:text-primary"
                  aria-label={tc("reset")}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="scrollbar-hide flex max-w-full items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategory("all")}
                className={`shrink-0 min-h-11 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "all" ? "bg-rose-700 text-white shadow-xs" : "bg-primary/5 text-primary-muted hover:bg-primary/10 hover:text-primary"}`}
              >
                {t("allMatches", { count: visibleMatches.length })}
              </button>
              <button
                type="button"
                onClick={() => setCategory("unread")}
                className={`flex shrink-0 items-center gap-1.5 min-h-11 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "unread" ? "bg-rose-500 text-white shadow-xs" : "bg-rose-50 text-rose-600 hover:bg-rose-100"}`}
              >
                <span>{t("unread")}</span>
                {unreadMatchesTotal > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${category === "unread" ? "bg-white text-rose-600" : "bg-rose-500 text-white"}`}>
                    {unreadMatchesTotal}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCategory("online")}
                className={`flex shrink-0 items-center gap-1.5 min-h-11 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "online" ? "bg-emerald-600 text-white shadow-xs" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span>{t("onlineNow")}</span>
                {onlineMatchesTotal > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${category === "online" ? "bg-white text-emerald-700" : "bg-emerald-600 text-white"}`}>
                    {onlineMatchesTotal}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-pressed={category === "pinned"}
                onClick={() => setCategory("pinned")}
                className={`flex shrink-0 items-center gap-1.5 min-h-11 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "pinned" ? "bg-amber-500 text-white shadow-xs" : "bg-amber-50 text-amber-800 hover:bg-amber-100"}`}
              >
                <Pin size={12} className={category === "pinned" ? "fill-white" : "fill-amber-500"} />
                <span>{tChat("pinnedMessages")}</span>
                {pinnedMatchesTotal > 0 && (
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${category === "pinned" ? "bg-white text-amber-700" : "bg-amber-500 text-white"}`}>
                    {pinnedMatchesTotal}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setCategory("new")}
                className={`flex shrink-0 items-center gap-1 min-h-11 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-bold transition-all ${category === "new" ? "bg-rose-700 text-white shadow-xs" : "bg-primary/5 text-primary-muted hover:bg-primary/10 hover:text-primary"}`}
              >
                <Sparkles size={11} className={category === "new" ? "text-amber-300" : "text-amber-500"} />
                <span>{t("newMatchesCount", { count: newMatchesTotal })}</span>
              </button>
            </div>
          </div>
        )}

        {actionError && <p role="alert" className="mb-3 text-xs font-medium text-rose-600">{actionError}</p>}

        {visibleMatches.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-20 text-center">
            <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 shadow-inner">
              <Flame size={36} className="text-primary" />
            </div>
            <h3 className="mb-1.5 text-xl font-bold text-primary">{t("noMatchesYet")}</h3>
            <p className="mb-6 max-w-xs text-xs leading-relaxed text-primary-muted">{t("noMatchesDesc")}</p>
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-2.5 text-xs font-bold uppercase tracking-wider text-white shadow-md transition-all hover:from-emerald-600 hover:to-teal-600 active:scale-95"
            >
              <Flame size={14} />
              <span>{t("startSwiping")}</span>
            </button>
          </div>
        ) : filteredMatches.length === 0 ? (
          <div className="flex flex-col items-center px-4 py-16 text-center">
            <MessageCircle size={28} className="mb-3 text-primary/25" />
            <p className="text-sm text-primary-muted">{tChat("noResults")}</p>
          </div>
        ) : (
          <>
            {recentMatches.length > 0 && (
              <div className="mb-6 min-w-0 md:mb-5">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <h2 className="truncate text-xs font-bold uppercase tracking-wider text-primary">{t("newMatches")}</h2>
                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold text-amber-600">
                    <Sparkles size={11} aria-hidden="true" /> {t("instantSparks")}
                  </span>
                </div>

                <div className="scrollbar-hide flex max-w-full gap-4 overflow-x-auto pb-2 pt-1 md:gap-3">
                  {recentMatches.map((match) => {
                    const partnerUid = getPartnerUid(match, currentUid);
                    const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
                    const online = isUserOnline(partnerUid, partner);
                    const isActive = selectedMatchId === match.id;
                    return (
                      <div key={match.id} className="group relative flex shrink-0 flex-col items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectMatch(match.id)}
                          aria-pressed={isActive}
                          className="flex flex-col items-center gap-1.5 focus:outline-none"
                        >
                          <div className="relative">
                            <div className={`h-18 w-18 rounded-full bg-gradient-to-tr p-[2.5px] shadow-md transition-transform duration-200 group-hover:scale-105 sm:h-20 sm:w-20 md:h-16 md:w-16 lg:h-18 lg:w-18 ${isActive ? "ring-2 ring-rose-400 ring-offset-2" : ""} ${match.viaSuperLike ? "from-violet-500 via-purple-500 to-fuchsia-400 shadow-violet-500/20" : "from-rose-500 via-pink-500 to-amber-400 shadow-rose-500/20"}`}>
                              <div className="h-full w-full overflow-hidden rounded-full bg-white p-[2px]">
                                {partner?.photos[0] ? (
                                  <ProfileImage
                                    src={partner.photos[0]}
                                    alt=""
                                    width={72}
                                    height={72}
                                    className="h-full w-full rounded-full object-cover"
                                    fallbackText={partner.fullName}
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center rounded-full bg-primary/5 text-xl font-bold text-primary">
                                    {partner?.fullName?.[0] || "?"}
                                  </div>
                                )}
                              </div>
                            </div>
                            {online && (
                              <span className="absolute bottom-0 right-0 h-4 w-4 rounded-full border-2 border-white bg-emerald-500 shadow-sm ring-1 ring-black/5" title={t("activeNow")} />
                            )}
                            {partner?.verified === "verified" && !online && (
                              <div className="absolute bottom-0 right-0 flex h-4.5 w-4.5 items-center justify-center rounded-full border-2 border-white bg-blue-500 shadow-sm">
                                <CheckCircle size={9} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>
                          <span className="max-w-[76px] truncate text-center text-xs font-bold leading-tight text-primary md:max-w-[64px]">
                            {partner?.fullName?.split(" ")[0] || t("userUnavailable")}
                          </span>
                          {typingMatchIds[match.id] && (
                            <span className="flex items-center gap-1 text-[10px] font-medium text-primary">
                              <TypingDots /> {tChat("typing")}
                            </span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {conversations.length > 0 && (
              <div className="min-w-0">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="truncate text-xs font-bold uppercase tracking-wider text-primary">{t("messages")}</h2>
                  <span className="shrink-0 text-[11px] font-medium text-primary-muted">
                    {t("chatsCount", { count: conversations.length })}
                  </span>
                </div>

                <div className="space-y-2">
                  {conversations.map((match) => {
                    const partnerUid = getPartnerUid(match, currentUid);
                    const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
                    const partnerLocation = formatProfileLocation(partner);
                    const hasUnread = hasMatchUnread(match, currentUid);
                    const calculatedUnread = (storedMessages.get(match.id) || [])
                      .filter((message) => message.senderUid !== currentUid && !message.read).length;
                    const unreadCount = Math.max(match.unreadCount?.[currentUid] || 0, calculatedUnread, hasUnread ? 1 : 0);
                    const isPinned = pinnedMatchIds.includes(match.id);
                    const isActive = selectedMatchId === match.id;
                    const online = isUserOnline(partnerUid, partner);
                    const timeFormatted = formatMatchTime(match.lastMessageAt || match.createdAt);

                    return (
                      <div
                        key={match.id}
                        className={`group relative flex w-full min-w-0 items-center gap-3.5 rounded-2xl border border-black/5 bg-white p-3.5 shadow-xs transition-all duration-200 md:gap-2.5 md:p-2.5 lg:p-3 ${
                          isActive
                            ? "border-rose-300 bg-rose-50/60 ring-1 ring-rose-200"
                            : hasUnread
                              ? "border-rose-200/60 bg-rose-50/20"
                              : isPinned
                                ? "border-amber-200/60 bg-amber-50/20"
                                : match.viaSuperLike
                                  ? "border-violet-200/70 bg-violet-50/30"
                                  : "hover:border-black/10 hover:bg-black/[0.01]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectMatch(match.id)}
                          aria-current={isActive ? "page" : undefined}
                          className="flex min-w-0 flex-1 items-center gap-3.5 text-left focus:outline-none md:gap-2.5"
                        >
                          <div className="relative shrink-0">
                            <div className="h-13 w-13 overflow-hidden rounded-full border border-black/5 bg-primary/5 sm:h-14 sm:w-14 md:h-11 md:w-11 lg:h-12 lg:w-12">
                              {partner?.photos[0] ? (
                                <ProfileImage
                                  src={partner.photos[0]}
                                  alt=""
                                  width={56}
                                  height={56}
                                  className="h-full w-full object-cover"
                                  fallbackText={partner.fullName}
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-lg font-bold text-primary/40">
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                            {online && (
                              <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500 shadow-sm" title={t("activeNow")} />
                            )}
                            {partner?.verified === "verified" && !online && (
                              <div className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white bg-blue-500 shadow-sm">
                                <CheckCircle size={9} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <h3 className={`truncate text-sm md:text-[13px] lg:text-sm ${hasUnread ? "font-extrabold text-gray-900" : "font-bold text-primary"}`}>
                                  {partner?.fullName || t("userUnavailable")}
                                </h3>
                                {partner?.age && <span className="shrink-0 text-xs font-normal text-primary-muted">{partner.age}</span>}
                                {partner?.planTier && partner.planTier !== "free" && <Crown size={12} className="shrink-0 text-amber-500" />}
                                {isPinned && <Pin size={11} className="shrink-0 rotate-45 fill-amber-500 text-amber-500" />}
                                {match.viaSuperLike && (
                                  <span
                                    className="inline-flex max-w-28 shrink-0 items-center gap-0.5 rounded-full bg-violet-100 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-violet-700 md:max-w-none"
                                    title={t("matchedViaSuperLike")}
                                  >
                                    <Zap size={8} className="shrink-0 fill-violet-700" />
                                    <span className="truncate md:hidden">{t("matchedViaSuperLike")}</span>
                                  </span>
                                )}
                              </div>
                              {timeFormatted && (
                                <span className={`shrink-0 text-[11px] ${hasUnread ? "font-bold text-rose-600" : "font-medium text-primary-muted"}`}>
                                  {timeFormatted}
                                </span>
                              )}
                            </div>

                            <div className="mt-0.5 flex items-center justify-between gap-2">
                              {typingMatchIds[match.id] ? (
                                <p className="flex min-w-0 items-center gap-1.5 truncate text-xs font-medium text-primary">
                                  <TypingDots /> <span className="truncate">{tChat("typing")}</span>
                                </p>
                              ) : match.lastMessage ? (
                                <p className={`truncate text-xs ${hasUnread ? "font-semibold text-gray-900" : "text-primary-muted"}`}>
                                  {decodedPreviews[match.id] ?? formatMessagePreview(match.lastMessage)}
                                </p>
                              ) : hasUnread ? (
                                <p className="truncate text-xs font-semibold text-rose-600">{t("newMessageReceived")}</p>
                              ) : (
                                <p className="truncate text-xs text-primary-muted/70">{t("sayHello")}</p>
                              )}

                              {hasUnread && unreadCount > 0 && (
                                <span className="flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-1.5 text-[11px] font-bold text-white shadow-xs">
                                  {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                              )}
                            </div>

                            {partnerLocation && (
                              <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[10px] text-primary-muted/80">
                                <MapPin size={10} className="shrink-0 text-rose-400" />
                                <span className="truncate">{partnerLocation}</span>
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-1">
                          {partner && (
                            <div className="match-menu-container relative">
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setActiveDropdownMatchId(activeDropdownMatchId === match.id ? null : match.id);
                                }}
                                className="min-h-11 min-w-11 rounded-full p-2 text-primary-muted transition-colors hover:bg-black/5 hover:text-primary md:min-h-8 md:min-w-8 md:p-1.5"
                                aria-label={t("options")}
                              >
                                <MoreVertical size={16} />
                              </button>

                              {activeDropdownMatchId === match.id && (
                                <div
                                  className="absolute right-0 top-10 z-30 w-48 animate-in rounded-2xl border border-primary/10 bg-white/95 py-1.5 text-left shadow-xl backdrop-blur-xl duration-150 fade-in zoom-in-95"
                                  onClick={(event) => event.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => togglePinMatch(match.id)}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/5"
                                  >
                                    <Pin size={14} className={isPinned ? "fill-amber-500 text-amber-500" : "text-gray-400"} />
                                    <span>{isPinned ? t("unpin") : t("pinToTop")}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/5"
                                  >
                                    <User size={14} className="text-gray-400" />
                                    <span>{t("viewProfile")}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUnmatchTarget({ match, profile: partner });
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-amber-600 transition-colors hover:bg-amber-50"
                                  >
                                    <UserX size={14} />
                                    <span>{t("unmatch")}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-500 transition-colors hover:bg-rose-50"
                                  >
                                    <ShieldAlert size={14} />
                                    <span>{t("reportBlock")}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectMatch(match.id)}
                            className="hidden p-2 text-primary/30 transition-colors hover:text-primary group-hover:text-primary sm:inline-flex md:hidden"
                            aria-label={tChat("sendMessage")}
                          >
                            <MessageCircle size={18} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {unmatchTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setUnmatchTarget(null)}>
            <div className="w-full max-w-sm animate-in rounded-3xl bg-white p-6 text-center shadow-2xl duration-200 fade-in zoom-in-95" onClick={(event) => event.stopPropagation()}>
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-500">
                <UserX size={24} />
              </div>
              <h3 className="mb-1.5 text-base font-bold text-gray-900">
                {t("unmatchTitle", { name: unmatchTarget.profile.fullName })}
              </h3>
              <p className="mb-6 text-xs leading-relaxed text-gray-500">{t("unmatchBody")}</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setUnmatchTarget(null)}
                  className="flex-1 rounded-full bg-gray-100 py-2.5 text-xs font-semibold text-gray-600 transition-colors hover:bg-gray-200"
                >
                  {tc("cancel")}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const matchId = unmatchTarget.match.id;
                    setUnmatchTarget(null);
                    setActionError(null);
                    const ok = await unmatchUser(matchId);
                    if (ok) onUnmatch(matchId);
                    else setActionError(tChat("actionFailed"));
                  }}
                  className="flex-1 rounded-full bg-amber-500 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-amber-600"
                >
                  {t("confirmUnmatch")}
                </button>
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
              const match = visibleMatches.find((item) => item.users.includes(inspectProfile.uid));
              if (match) onSelectMatch(match.id);
              setInspectProfile(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
