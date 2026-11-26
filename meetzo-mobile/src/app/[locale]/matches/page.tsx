"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, unmatchUser, decodeLegacyMessageContent } from "@/lib/database";
import { formatMessagePreview } from "@/lib/messagePreview";
import { formatProfileLocation } from "@/lib/profileLocation";
import { isRecentlySeen } from "@/lib/lastSeen";
import { isPremiumActive } from "@/lib/plans";
import ProfileImage from "@/components/ProfileImage";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import { Loading } from "@/components/Loading";
import { Sparkles, MessageCircle, MapPin, CheckCircle, Crown, Search, X, MoreVertical, ShieldAlert, UserX, User, Pin, ArrowUpDown, Flame, Zap } from "lucide-react";
import type { UserProfile, Match } from "@/types";

export default function MatchesPage() {
  const router = useRouter();
  const t = useTranslations("matches");
  const tc = useTranslations("common");
  const { user, loading: authLoading } = useAuth();
  const { matches: storeMatches, setMatches } = useAppStore();
  const [matchProfiles, setMatchProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [category, setCategory] = useState<"all" | "unread" | "new" | "online">("all");
  const [sortBy, setSortBy] = useState<"recent" | "newest" | "alpha">("recent");
  const [activeDropdownMatchId, setActiveDropdownMatchId] = useState<string | null>(null);
  const [unmatchTarget, setUnmatchTarget] = useState<{ match: Match; profile: UserProfile } | null>(null);
  const [inspectProfile, setInspectProfile] = useState<UserProfile | null>(null);
  const [pinnedMatchIds, setPinnedMatchIds] = useState<string[]>([]);
  const [now, setNow] = useState(0);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!user) { setPreviews({}); return; }
    let cancelled = false;
    Promise.all(storeMatches.map(async (match) => [match.id, (await decodeLegacyMessageContent(match.lastMessage || "", user.uid)).content] as const))
      .then((rows) => { if (!cancelled) setPreviews(Object.fromEntries(rows)); })
      .catch(() => { if (!cancelled) setPreviews({}); });
    return () => { cancelled = true; };
  }, [user, storeMatches]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest(".match-menu-container")) {
        setActiveDropdownMatchId(null);
      }
    };
    document.addEventListener("click", handleOutsideClick);
    return () => document.removeEventListener("click", handleOutsideClick);
  }, []);

  useEffect(() => {
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    try {
      if (!user?.uid) { setPinnedMatchIds([]); return; }
      const stored = localStorage.getItem(`meetzo_pinned_matches_${user.uid}`);
      const parsed: unknown = stored ? JSON.parse(stored) : [];
      setPinnedMatchIds(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
    } catch {
      setPinnedMatchIds([]);
    }
  }, [user?.uid]);

  const togglePinMatch = (matchId: string) => {
    setPinnedMatchIds((prev) => {
      const exists = prev.includes(matchId);
      const next = exists ? prev.filter((id) => id !== matchId) : [...prev, matchId];
      try {
        if (user?.uid) localStorage.setItem(`meetzo_pinned_matches_${user.uid}`, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setActiveDropdownMatchId(null);
  };

  useEffect(() => {
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    if (storeMatches.length === 0) {
      setLoading(false);
      return;
    }
    const loadProfiles = async () => {
      setLoading(true);
      const partnerUids = Array.from(
        new Set(
          storeMatches
            .map((m) => m.users.find((uid) => uid !== user!.uid))
            .filter((uid): uid is string => Boolean(uid))
        )
      );
      const profiles = await Promise.all(partnerUids.map((uid) => getProfile(uid, true).catch(() => null)));
      const map = new Map<string, UserProfile>();
      partnerUids.forEach((uid, idx) => {
        const p = profiles[idx];
        if (p) map.set(uid, p);
      });
      setMatchProfiles(map);
      setLoading(false);
    };
    loadProfiles();
  }, [user, storeMatches]);

  const matches = storeMatches;

  // Online status uses the SAME heartbeat grace window as the chat header
  // (see lib/lastSeen.ts) — a separate, longer window here caused the green
  // "Online Now" dot to contradict the "Offline" label inside the chat.
  const isUserOnline = useCallback((p?: UserProfile | null) => {
    if (!p?.lastSeenAt || !now) return false;
    return isRecentlySeen(p.lastSeenAt, now);
  }, [now]);

  const formatMatchTime = (isoString?: string) => {
    if (!isoString) return "";
    const date = new Date(isoString);
    const diffMs = now - date.getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return tc("justNow");
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days === 1) return tc("yesterday");
    if (days < 7) return `${days}d`;
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  };

  const filteredMatches = useMemo(() => {
    const list = matches.filter((m) => {
      const partnerUid = m.users.find((uid) => uid !== user?.uid);
      const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
      
      // Category filter
      if (category === "unread" && !m.unreadBy?.includes(user?.uid || "")) return false;
      if (category === "new" && m.lastMessageAt) return false;
      if (category === "online" && !isUserOnline(partner)) return false;

      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const name = (partner?.fullName || "").toLowerCase();
        const bio = (partner?.bio || "").toLowerCase();
        const location = formatProfileLocation(partner).toLowerCase();
        return name.includes(q) || bio.includes(q) || location.includes(q);
      }
      return true;
    });

    // Sorting
    return list.sort((a, b) => {
      // Pinned conversations always first
      const isPinnedA = pinnedMatchIds.includes(a.id);
      const isPinnedB = pinnedMatchIds.includes(b.id);
      if (isPinnedA && !isPinnedB) return -1;
      if (!isPinnedA && isPinnedB) return 1;

      if (sortBy === "alpha") {
        const pA = matchProfiles.get(a.users.find((u) => u !== user?.uid) || "")?.fullName || "";
        const pB = matchProfiles.get(b.users.find((u) => u !== user?.uid) || "")?.fullName || "";
        return pA.localeCompare(pB);
      }
      if (sortBy === "newest") {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      }
      // "recent" (last message or creation)
      const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : new Date(a.createdAt).getTime();
      const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : new Date(b.createdAt).getTime();
      return tB - tA;
    });
  }, [matches, matchProfiles, user?.uid, category, searchQuery, sortBy, pinnedMatchIds, isUserOnline]);

  // A match belongs to "Conversations" once a message exists; until then it
  // is a fresh match — legacy rows with both users marked unread must not
  // masquerade as an empty conversation.
  const recentMatches = filteredMatches.filter((m) => !m.lastMessageAt);
  const conversations = filteredMatches.filter((m) => Boolean(m.lastMessageAt));

  const unreadMatchesTotal = matches.filter((m) => m.unreadBy?.includes(user?.uid || "")).length;
  const onlineMatchesTotal = matches.filter((m) => {
    const partnerUid = m.users.find((uid) => uid !== user?.uid);
    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
    return isUserOnline(partner);
  }).length;

  const { profile: myProfile } = useAppStore();
  const isFreePlan = !isPremiumActive(myProfile);
  const monthlyMatchesUsed = useMemo(() => {
    const nowDate = new Date();
    return storeMatches.filter((m) => {
      if (!m.createdAt) return false;
      const d = new Date(m.createdAt);
      return d.getFullYear() === nowDate.getFullYear() && d.getMonth() === nowDate.getMonth();
    }).length;
  }, [storeMatches]);

  if (authLoading) {
    return (
      <div className="flex-1 min-h-0 w-full flex items-center justify-center bg-surface">
        <Loading />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-0 min-w-0 w-full max-w-full overflow-x-hidden flex-1 overflow-y-auto bg-surface">
      <div className="w-full max-w-3xl mx-auto px-3.5 sm:px-6 py-4 min-w-0">
        {/* Header Bar */}
        <div className="flex items-center justify-between gap-3 mb-4 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-primary truncate">
                {t("title") || "Matches"}
              </h1>
              {matches.length > 0 && (
                <span className="px-2 py-0.5 text-xs font-bold bg-primary/10 text-primary rounded-full shrink-0">
                  {matches.length}
                </span>
              )}
            </div>
            <p className="text-xs text-primary-muted mt-0.5 truncate">{t("subtitle") || "Connect and message with your mutual matches."}</p>
          </div>

          {matches.length > 0 && (
            <div className="relative shrink-0">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "recent" | "newest" | "alpha")}
                className="text-xs font-semibold bg-white border border-primary/10 rounded-xl px-2.5 sm:px-3 py-2 text-primary focus:outline-none cursor-pointer appearance-none pr-7 sm:pr-8 shadow-xs hover:border-primary/20 transition-colors max-w-[125px] sm:max-w-none truncate"
              >
                <option value="recent">{t("sortRecent")}</option>
                <option value="newest">{t("sortNewest")}</option>
                <option value="alpha">{t("sortName")}</option>
              </select>
              <ArrowUpDown size={12} className="absolute right-2 sm:right-2.5 top-1/2 -translate-y-1/2 text-primary-muted pointer-events-none" />
            </div>
          )}
        </div>

        {/* Free Tier Monthly Matches Status Card */}
        {isFreePlan && (
          <div className="mb-4 p-3 sm:p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-primary/5 border border-amber-500/20 flex items-center justify-between gap-2.5 sm:gap-3 shadow-xs min-w-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-tr from-amber-400 to-amber-600 flex items-center justify-center text-white shadow-md shadow-amber-500/20 shrink-0">
                <Crown size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                  <h4 className="text-xs font-bold text-primary truncate">{t("monthlyFreeTitle") || "Free Monthly Matches"}</h4>
                  <span className="text-[10px] font-extrabold px-1.5 py-0.5 bg-amber-100 text-amber-900 rounded-full shrink-0">
                    {t("monthlyBadge", { used: String(3 - Math.min(3 - monthlyMatchesUsed, 3)) }) || `${3 - Math.min(3 - monthlyMatchesUsed, 3)}/3 Used`}
                  </span>
                </div>
                <p className="text-[11px] text-primary-muted mt-0.5 leading-relaxed">
                  {monthlyMatchesUsed >= 3
                    ? t("monthlyLimitReached") || "Monthly free limit reached. Upgrade for unlimited matches!"
                    : t("monthlyRemaining", { count: 3 - monthlyMatchesUsed }) || `${3 - monthlyMatchesUsed} free matches left this month.`}
                </p>
              </div>
            </div>
            <button
              onClick={() => router.push("/premium")}
              className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-xs transition-all shrink-0 active:scale-95"
            >
              {t("upgrade")}
            </button>
          </div>
        )}

        {/* Search & Filter Bar */}
        {matches.length > 0 && (
          <div className="space-y-3 mb-5">
            {/* Search Input */}
            <div className="relative">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchMatches")}
                className="w-full pl-9 pr-9 py-2.5 bg-white border border-primary/10 rounded-xl text-xs text-primary shadow-xs focus:outline-none focus:ring-2 focus:ring-primary/10 focus:border-primary transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-primary-muted hover:text-primary rounded-full"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Filter Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                onClick={() => setCategory("all")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 ${
                  category === "all"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-primary/5 text-primary-muted hover:bg-primary/10 hover:text-primary"
                }`}
              >
                {t("allMatches", { count: matches.length })}
              </button>
              <button
                onClick={() => setCategory("unread")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 flex items-center gap-1.5 ${
                  category === "unread"
                    ? "bg-rose-500 text-white shadow-xs"
                    : "bg-rose-50 text-rose-600 hover:bg-rose-100"
                }`}
              >
                <span>{t("unread")}</span>
                {unreadMatchesTotal > 0 && (
                  <span className={`px-1.5 py-0.2 text-[10px] font-extrabold rounded-full ${category === "unread" ? "bg-white text-rose-600" : "bg-rose-500 text-white"}`}>
                    {unreadMatchesTotal}
                  </span>
                )}
              </button>
              <button
                onClick={() => setCategory("online")}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 ${
                  category === "online"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>{t("onlineNow")}</span>
                {onlineMatchesTotal > 0 && (
                  <span className={`px-1.5 py-0.2 text-[10px] font-extrabold rounded-full ${category === "online" ? "bg-white text-emerald-700" : "bg-emerald-600 text-white"}`}>
                    {onlineMatchesTotal}
                  </span>
                )}
              </button>
              <button
                onClick={() => setCategory("new")}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all shrink-0 flex items-center gap-1 ${
                  category === "new"
                    ? "bg-primary text-white shadow-xs"
                    : "bg-primary/5 text-primary-muted hover:bg-primary/10 hover:text-primary"
                }`}
              >
                <Sparkles size={11} className={category === "new" ? "text-amber-300" : "text-amber-500"} />
                <span>{t("newMatchesCount", { count: recentMatches.length })}</span>
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex justify-center py-20">
            <Loading />
          </div>
        ) : matches.length === 0 ? (
          /* Empty State */
          <div className="flex flex-col items-center justify-center py-20 text-center px-4">
            <div className="mb-5 w-20 h-20 flex items-center justify-center bg-gradient-to-tr from-rose-500/10 via-primary/10 to-amber-500/10 rounded-full shadow-inner">
              <Flame size={36} className="text-primary" />
            </div>
            <h3 className="text-xl font-bold text-primary mb-1.5">{t("noMatchesYet") || "No Matches Yet"}</h3>
            <p className="text-xs text-primary-muted max-w-xs mb-6 leading-relaxed">
              {t("noMatchesDesc") || "Your next genuine connection is waiting. Start swiping to discover matches nearby!"}
            </p>
            <button
              onClick={() => router.push("/")}
              className="px-6 py-2.5 text-xs font-bold text-white uppercase tracking-wider bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 transition-all rounded-xl shadow-md active:scale-95 flex items-center gap-2"
            >
              <Flame size={14} />
              <span>{t("startSwiping") || "Start Swiping"}</span>
            </button>
          </div>
        ) : (
          <>
            {/* New Matches Carousel (Tinder Gold Style) */}
            {recentMatches.length > 0 && (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-2.5">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-xs font-bold text-primary uppercase tracking-wider">
                      {t("newMatches") || "New Matches"}
                    </h2>
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                  </div>
                  <span className="text-[11px] text-amber-600 font-bold flex items-center gap-1">
                    <Sparkles size={11} aria-hidden="true" /> {t("instantSparks")}
                  </span>
                </div>

                <div className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 pt-1 scrollbar-hide w-full min-w-0">
                  {recentMatches.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    const online = isUserOnline(partner);
                    return (
                      <div key={match.id} className="relative flex flex-col items-center gap-1.5 shrink-0 group">
                        <button
                          onClick={() => router.push(`/chat?match=${match.id}`)}
                          className="flex flex-col items-center gap-1.5 focus:outline-none"
                        >
                          <div className="relative">
                            {/* Radiant Gradient Border Ring */}
                            <div className={`w-18 h-18 sm:w-20 sm:h-20 p-[2.5px] rounded-full bg-gradient-to-tr group-hover:scale-105 transition-transform duration-200 shadow-md ${match.viaSuperLike ? "from-violet-500 via-purple-500 to-fuchsia-400 shadow-violet-500/20" : "from-rose-500 via-pink-500 to-amber-400 shadow-rose-500/20"}`}>
                              <div className="w-full h-full rounded-full overflow-hidden bg-white p-[2px]">
                                {partner?.photos[0] ? (
                                  <ProfileImage
                                    src={partner.photos[0]}
                                    alt=""
                                    width={72}
                                    height={72}
                                    className="w-full h-full object-cover rounded-full"
                                    fallbackText={partner?.fullName}
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center bg-primary/5 rounded-full text-xl font-bold text-primary">
                                    {partner?.fullName?.[0] || "?"}
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Active Online Pulse */}
                            {online && (
                              <span className="absolute bottom-0 right-0 w-4 h-4 bg-emerald-500 rounded-full border-2 border-white shadow-sm ring-1 ring-black/5" title={t("activeNow")} />
                            )}
                            {partner?.verified === "verified" && !online && (
                              <div className="absolute bottom-0 right-0 w-4.5 h-4.5 flex items-center justify-center bg-blue-500 rounded-full border-2 border-white shadow-sm">
                                <CheckCircle size={9} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>

                          <span className="text-xs text-primary font-bold max-w-[76px] truncate text-center leading-tight">
                            {partner?.fullName?.split(" ")[0] || t("userUnavailable")}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Conversations List */}
            {conversations.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-bold text-primary uppercase tracking-wider">
                    {t("messages") || "Conversations"}
                  </h2>
                  <span className="text-[11px] text-primary-muted font-medium">
                    {t("chatsCount", { count: conversations.length })}
                  </span>
                </div>

                <div className="space-y-2">
                  {conversations.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    const partnerLocation = partner ? formatProfileLocation(partner) : "";
                    const hasUnread = match.unreadBy?.includes(user!.uid);
                    const unreadCount = match.unreadCount?.[user!.uid] || (hasUnread ? 1 : 0);
                    const isPinned = pinnedMatchIds.includes(match.id);
                    const online = isUserOnline(partner);
                    const timeFormatted = formatMatchTime(match.lastMessageAt || match.createdAt);

                    return (
                      <div
                        key={match.id}
                        className={`relative w-full min-w-0 max-w-full flex items-center gap-2.5 sm:gap-3.5 p-3 sm:p-3.5 bg-white border border-black/5 transition-all duration-200 group rounded-2xl ${
                          hasUnread
                            ? "bg-rose-50/20 border-rose-200/60 shadow-xs"
                            : isPinned
                            ? "bg-amber-50/20 border-amber-200/60 shadow-xs"
                            : match.viaSuperLike
                            ? "bg-violet-50/30 border-violet-200/70 shadow-xs"
                            : "hover:bg-black/[0.01] hover:border-black/10 shadow-xs"
                        }`}
                      >
                        <button
                          onClick={() => router.push(`/chat?match=${match.id}`)}
                          className="flex items-center gap-2.5 sm:gap-3.5 min-w-0 flex-1 text-left focus:outline-none overflow-hidden"
                        >
                          {/* Avatar */}
                          <div className="relative shrink-0">
                            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full overflow-hidden bg-primary/5 border border-black/5">
                              {partner?.photos[0] ? (
                                <ProfileImage
                                  src={partner.photos[0]}
                                  alt=""
                                  width={56}
                                  height={56}
                                  className="w-full h-full object-cover"
                                  fallbackText={partner?.fullName}
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-lg font-bold text-primary/40">
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                            {online && (
                              <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white shadow-sm" title={t("activeNow")} />
                            )}
                            {partner?.verified === "verified" && !online && (
                              <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 flex items-center justify-center bg-blue-500 rounded-full border-2 border-white shadow-sm">
                                <CheckCircle size={9} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>

                          {/* Message Content */}
                          <div className="min-w-0 flex-1 overflow-hidden">
                            <div className="flex items-center justify-between gap-1.5 min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                                <h3 className={`text-sm truncate ${hasUnread ? "text-gray-900 font-extrabold" : "text-primary font-bold"}`}>
                                  {partner?.fullName || t("userUnavailable")}
                                </h3>
                                {partner?.age && <span className="text-xs text-primary-muted font-normal shrink-0">{partner.age}</span>}
                                {partner?.planTier && partner.planTier !== "free" && (
                                  <Crown size={12} className="text-amber-500 shrink-0" />
                                )}
                                {isPinned && (
                                  <Pin size={11} className="text-amber-500 fill-amber-500 shrink-0 rotate-45" />
                                )}
                                {match.viaSuperLike && (
                                  <span
                                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700 text-[9px] font-extrabold uppercase tracking-wide shrink-0"
                                    title={t("matchedViaSuperLike")}
                                  >
                                    <Zap size={8} className="fill-violet-700" /> Super
                                  </span>
                                )}
                              </div>
                              {timeFormatted && (
                                <span className={`text-[11px] shrink-0 ${hasUnread ? "text-rose-600 font-bold" : "text-primary-muted font-medium"}`}>
                                  {timeFormatted}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-1.5 mt-0.5 min-w-0">
                              {match.lastMessage ? (
                                <p className={`truncate text-xs min-w-0 flex-1 ${hasUnread ? "text-gray-900 font-semibold" : "text-primary-muted"}`}>
                                  {formatMessagePreview(previews[match.id] ?? match.lastMessage)}
                                </p>
                              ) : hasUnread ? (
                                <p className="truncate text-xs text-rose-600 font-semibold flex items-center gap-1 min-w-0 flex-1">
                                  {t("newMessageReceived")}
                                </p>
                              ) : (
                                <p className="truncate text-xs text-primary-muted/70 min-w-0 flex-1">
                                  {t("sayHello") || "Say hello!"}
                                </p>
                              )}

                              {hasUnread && unreadCount > 0 && (
                                <span className="shrink-0 min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[11px] font-bold text-white bg-gradient-to-r from-rose-500 to-pink-500 rounded-full shadow-xs">
                                  {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                              )}
                            </div>

                            {partnerLocation && (
                              <p className="flex items-center gap-1 text-[10px] text-primary-muted/80 mt-0.5 truncate">
                                <MapPin size={10} className="text-rose-400 shrink-0" /> <span className="truncate">{partnerLocation}</span>
                              </p>
                            )}
                          </div>
                        </button>

                        {/* Options Menu Button */}
                        <div className="flex items-center shrink-0">
                          {partner && (
                            <div className="match-menu-container relative">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveDropdownMatchId(activeDropdownMatchId === match.id ? null : match.id);
                                }}
                                className="min-h-11 min-w-11 flex items-center justify-center p-2 text-primary-muted hover:text-primary rounded-full hover:bg-black/5 transition-colors"
                                aria-label={t("options")}
                              >
                                <MoreVertical size={16} />
                              </button>

                              {activeDropdownMatchId === match.id && (
                                <div
                                  className="absolute right-0 top-9 sm:top-10 z-30 w-44 sm:w-48 bg-white/95 backdrop-blur-xl rounded-2xl shadow-xl border border-primary/10 py-1.5 animate-in fade-in zoom-in-95 duration-150 text-left"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    onClick={() => {
                                      togglePinMatch(match.id);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                  >
                                    <Pin size={14} className={isPinned ? "text-amber-500 fill-amber-500" : "text-gray-400"} />
                                    <span>{isPinned ? t("unpin") : t("pinToTop")}</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                  >
                                    <User size={14} className="text-gray-400" />
                                    <span>{t("viewProfile")}</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setUnmatchTarget({ match, profile: partner });
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-50 transition-colors"
                                  >
                                    <UserX size={14} />
                                    <span>{t("unmatch")}</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-50 transition-colors"
                                  >
                                    <ShieldAlert size={14} />
                                    <span>{t("reportBlock")}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                          <button
                            onClick={() => router.push(`/chat?match=${match.id}`)}
                            className="p-2 text-primary/30 group-hover:text-primary transition-colors hidden sm:inline-flex"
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

        {/* 2-Step Unmatch Confirmation Modal */}
        {unmatchTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={() => setUnmatchTarget(null)}>
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-3">
                <UserX size={24} />
              </div>
              <h3 className="text-base font-bold text-gray-900 mb-1.5">
                {t("unmatchTitle", { name: unmatchTarget.profile.fullName })}
              </h3>
              <p className="text-xs text-gray-500 mb-6 leading-relaxed">
                {t("unmatchBody")}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setUnmatchTarget(null)}
                  className="flex-1 py-2.5 rounded-full text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  {tc("cancel")}
                </button>
                <button
                  onClick={async () => {
                    const matchId = unmatchTarget.match.id;
                    setUnmatchTarget(null);
                    try {
                      await unmatchUser(matchId);
                      setMatches(storeMatches.filter((m) => m.id !== matchId));
                    } catch (unmatchErr) {
                      console.warn("Unmatch failed:", unmatchErr);
                    }
                  }}
                  className="flex-1 py-2.5 rounded-full text-xs font-semibold text-white bg-amber-500 hover:bg-amber-600 transition-colors"
                >
                  {t("confirmUnmatch")}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Profile Detail Sheet */}
        {inspectProfile && (
          <ProfileDetailSheet
            profile={inspectProfile}
            isOpen={!!inspectProfile}
            onClose={() => setInspectProfile(null)}
            currentUid={user.uid}
            matched
            onMessage={() => {
              const match = storeMatches.find((m) => m.users.includes(inspectProfile.uid));
              router.push(`/chat?match=${match ? match.id : ""}`);
              setInspectProfile(null);
            }}
          />
        )}
      </div>
    </div>
  );
}
