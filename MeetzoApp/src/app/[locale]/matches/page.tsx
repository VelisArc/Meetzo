"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, unmatchUser } from "@/lib/database";
import ProfileImage from "@/components/ProfileImage";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import { Loading } from "@/components/Loading";
import { Sparkles, MessageCircle, MapPin, CheckCircle, Crown, Search, X, MoreVertical, ShieldAlert, UserX, User, Pin, ArrowUpDown } from "lucide-react";
import type { UserProfile, Match } from "@/types";

export default function MatchesPage() {
  const router = useRouter();
  const t = useTranslations("matches");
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
      const stored = localStorage.getItem("meetzo_pinned_matches");
      if (stored) setPinnedMatchIds(JSON.parse(stored));
    } catch {
      // ignore
    }
  }, []);

  const togglePinMatch = (matchId: string) => {
    setPinnedMatchIds((prev) => {
      const exists = prev.includes(matchId);
      const next = exists ? prev.filter((id) => id !== matchId) : [...prev, matchId];
      try {
        localStorage.setItem("meetzo_pinned_matches", JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setActiveDropdownMatchId(null);
  };

  const getMatchForOptions = () => {
    if (!activeDropdownMatchId) return null;
    const match = storeMatches.find(m => m.id === activeDropdownMatchId);
    if (!match) return null;
    const partnerUid = match.users.find((uid) => uid !== user?.uid);
    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
    return { match, partner };
  };

  const optionsContext = getMatchForOptions();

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
      const profiles = await Promise.all(partnerUids.map((uid) => getProfile(uid)));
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

  const isUserOnline = useCallback((p?: UserProfile | null) => {
    if (!p?.lastSeenAt || !now) return false;
    const diff = now - new Date(p.lastSeenAt).getTime();
    return diff < 15 * 60 * 1000; // 15 mins
  }, [now]);

  const filteredMatches = useMemo(() => {
    const list = matches.filter((m) => {
      const partnerUid = m.users.find((uid) => uid !== user?.uid);
      const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
      
      // Category filter
      if (category === "unread" && !m.unreadBy.includes(user?.uid || "")) return false;
      if (category === "new" && m.lastMessageAt) return false;
      if (category === "online" && !isUserOnline(partner)) return false;

      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const name = (partner?.fullName || "").toLowerCase();
        const bio = (partner?.bio || "").toLowerCase();
        const location = (partner?.location || "").toLowerCase();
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

  const recentMatches = filteredMatches.filter((m) => !m.lastMessageAt && !m.unreadBy?.includes(user?.uid || ""));
  const conversations = filteredMatches.filter((m) => Boolean(m.lastMessageAt) || Boolean(m.unreadBy?.includes(user?.uid || "")));

  const { profile: myProfile } = useAppStore();
  const isFreePlan = !myProfile || myProfile.planTier === "free";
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
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <Loading />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(4.75rem+env(safe-area-inset-bottom))] lg:pb-0 bg-surface">
      {/* Title & Filters */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-black/5">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-primary">{t("title") || "Matches"}</h1>
          </div>
          {matches.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="relative">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as typeof category)}
                  className="text-[11px] font-bold uppercase tracking-wider bg-black/[0.03] rounded-full px-3 py-1.5 text-primary focus:outline-none cursor-pointer appearance-none pr-7 shadow-xs"
                >
                  <option value="all">{t("all") || "All"}</option>
                  <option value="online">{t("online") || "Online"}</option>
                  <option value="unread">{t("unread") || "Unread"}</option>
                  <option value="new">{t("new") || "New"}</option>
                </select>
                <ArrowUpDown size={10} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none" />
              </div>
              <div className="relative hidden sm:block">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "recent" | "newest" | "alpha")}
                  className="text-[11px] font-bold uppercase tracking-wider bg-black/[0.03] rounded-full px-3 py-1.5 text-primary focus:outline-none cursor-pointer appearance-none pr-7 shadow-xs"
                >
                  <option value="recent">Recent Active</option>
                  <option value="newest">Newest Match</option>
                  <option value="alpha">Name (A-Z)</option>
                </select>
                <ArrowUpDown size={10} className="absolute right-3 top-1/2 -translate-y-1/2 text-primary pointer-events-none" />
              </div>
            </div>
          )}
      </div>

      <div className="max-w-2xl mx-auto pb-4 pt-1">
        {/* Free Tier Monthly Matches Status Card */}
        {isFreePlan && (
          <div className="mb-4 p-4 rounded-2xl bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-primary/5 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-400 to-amber-600 flex items-center justify-center text-white shadow-md shadow-amber-500/20 shrink-0">
                <Crown size={18} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-bold text-primary">{t("monthlyFreeTitle")}</h4>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 bg-amber-100 text-amber-800 rounded-full">
                    {t("monthlyBadge", { used: String(Math.min(monthlyMatchesUsed, 3)) })}
                  </span>
                </div>
                <p className="text-[11px] text-primary-muted mt-0.5">
                  {monthlyMatchesUsed >= 3
                    ? t("monthlyLimitReached")
                    : t("monthlyRemaining", { count: 3 - monthlyMatchesUsed })}
                </p>
              </div>
            </div>
            <button
              onClick={() => router.push("/premium")}
              className="px-3.5 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-xs transition-all shrink-0"
            >
              Upgrade
            </button>
          </div>
        )}

        {/* Search Bar */}
        {matches.length > 0 && (
          <div className="px-4 mb-5">
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary/40" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder") || "Search matches..."}
                className="w-full pl-10 pr-10 py-2.5 bg-black/[0.03] rounded-full text-[13px] font-medium text-primary placeholder:text-primary/40 focus:outline-none focus:bg-black/[0.05] transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-primary/40 hover:text-primary"
                >
                  <X size={14} strokeWidth={3} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Filters and Loading State */}
        {loading ? (
          <div className="flex justify-center py-20">
            <Loading />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex flex-col items-center py-20 text-center">
            <div className="mb-5 w-20 h-20 flex items-center justify-center bg-primary/5 rounded-full">
              <Sparkles size={36} className="text-primary/30" />
            </div>
            <h3 className="text-xl font-semibold text-primary mb-2">{t("noMatchesYet")}</h3>
            <p className="text-sm text-primary-muted max-w-xs">{t("noMatchesDesc")}</p>
            <button onClick={() => router.push("/")} className="mt-6 px-6 py-2.5 text-xs font-medium text-white uppercase tracking-wider bg-primary hover:bg-primary/90 transition-all rounded-xl">
              {t("startSwiping")}
            </button>
          </div>
        ) : (
          <>
            {/* New Matches - Horizontal Scroll */}
            {recentMatches.length > 0 && (
              <div className="mb-6">
                <div className="flex items-center justify-between mb-3 px-5">
                  <h2 className="text-[13px] font-bold text-primary">{t("newMatches")}</h2>
                  <span className="text-[10px] text-accent font-bold uppercase tracking-wider">Instant Spark</span>
                </div>
                <div className="flex gap-4 overflow-x-auto pb-3 px-5 scrollbar-hide">
                  {recentMatches.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    return (
                      <div key={match.id} className="relative flex flex-col items-center gap-2 shrink-0 group">
                        <button
                          onClick={() => router.push(`/chat?match=${match.id}`)}
                          className="flex flex-col items-center gap-2"
                        >
                          <div className="relative">
                            <div className="w-20 h-20 p-[3px] rounded-full bg-gradient-to-br from-rose-400 via-pink-500 to-accent group-hover:from-rose-500 group-hover:to-pink-600 transition-all duration-300 shadow-lg shadow-rose-500/20">
                              <div className="w-full h-full rounded-full overflow-hidden bg-white p-[2px]">
                                {partner?.photos[0] ? (
                                  <ProfileImage src={partner.photos[0]} alt="" width={72} height={72} className="w-full h-full object-cover rounded-full" fallbackText={partner?.fullName} />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center bg-primary/5 rounded-full text-xl font-bold text-primary">
                                    {partner?.fullName?.[0] || "?"}
                                  </div>
                                )}
                              </div>
                            </div>
                            {match.unreadBy.includes(user!.uid) && (
                              <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-emerald-500 rounded-full border-2 border-white shadow-sm" />
                            )}
                            {partner?.verified === "verified" && (
                              <div className="absolute -bottom-0.5 -right-0.5 w-5 h-5 flex items-center justify-center bg-blue-500 rounded-full border-2 border-white shadow-sm">
                                <CheckCircle size={10} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>
                          <span className="text-xs text-primary font-medium max-w-[80px] truncate text-center">
                            {partner?.fullName?.split(" ")[0] || t("userUnavailable")}
                          </span>
                        </button>

                        {partner && (
                          <div className="match-menu-container relative">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveDropdownMatchId(match.id);
                              }}
                              className="absolute top-0 right-0 p-1 text-gray-400 hover:text-primary rounded-full bg-white/80 backdrop-blur-sm shadow-sm"
                              aria-label="Options"
                            >
                              <MoreVertical size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Conversations List */}
            {conversations.length > 0 && (
              <div className="pt-2">
                <h2 className="px-5 mb-2 text-[13px] font-bold text-primary">{t("messages")}</h2>
                <div className="flex flex-col">
                  {conversations.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    const hasUnread = match.unreadBy.includes(user!.uid);
                    const unreadCount = match.unreadCount?.[user!.uid] || (hasUnread ? 1 : 0);
                    return (
                      <div
                        key={match.id}
                        className="relative w-full flex items-center gap-3 px-5 py-3 bg-white hover:bg-black/[0.02] active:bg-black/[0.05] transition-colors cursor-pointer"
                        onClick={() => router.push(`/chat?match=${match.id}`)}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1 text-left">
                          <div className="relative shrink-0">
                            <div className="w-14 h-14 rounded-full overflow-hidden bg-primary/5">
                              {partner?.photos[0] ? (
                                <ProfileImage src={partner.photos[0]} alt="" width={56} height={56} className="w-full h-full object-cover" fallbackText={partner?.fullName} />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center text-lg font-bold text-primary/40">
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                            {hasUnread && (
                              <span className="absolute -right-0.5 -top-0.5 w-3.5 h-3.5 bg-rose-500 rounded-full border-2 border-white shadow-sm" />
                            )}
                            {isUserOnline(partner) && !hasUnread && (
                              <span className="absolute -right-0.5 -top-0.5 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white shadow-sm" title="Active now" />
                            )}
                            {partner?.verified === "verified" && (
                              <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 flex items-center justify-center bg-blue-500 rounded-full border-2 border-white shadow-sm">
                                <CheckCircle size={8} className="text-white" strokeWidth={3} />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <h3 className={`text-sm font-semibold truncate ${hasUnread ? "text-gray-900 font-bold" : "text-primary/80"}`}>
                                {partner?.fullName || t("userUnavailable")}
                              </h3>
                              {pinnedMatchIds.includes(match.id) && (
                                <span className="text-[10px] text-amber-500 bg-amber-50 px-1.5 py-0.2 rounded-full font-bold">📌 Pinned</span>
                              )}
                              {partner?.age && <span className="text-xs text-primary-muted">{partner.age}</span>}
                              {partner?.planTier !== "free" && (
                                <Crown size={12} className="text-amber-500 shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              {match.lastMessage ? (
                                <p className={`truncate text-xs ${hasUnread ? "text-gray-900 font-semibold" : "text-primary-muted"}`}>
                                  {match.lastMessage}
                                </p>
                              ) : hasUnread ? (
                                <p className="truncate text-xs text-rose-600 font-semibold flex items-center gap-1">
                                  New message received
                                </p>
                              ) : (
                                <p className="truncate text-xs text-primary-muted">
                                  {t("sayHello")}
                                </p>
                              )}
                              {hasUnread && unreadCount > 0 && (
                                <span className="shrink-0 min-w-[20px] h-5 px-1.5 flex items-center justify-center text-[11px] font-bold text-white bg-gradient-to-r from-rose-500 to-pink-500 rounded-full shadow-xs">
                                  {unreadCount > 99 ? "99+" : unreadCount}
                                </span>
                              )}
                            </div>
                            {partner?.location && (
                              <p className="flex items-center gap-1 text-[10px] text-primary-muted mt-0.5">
                                <MapPin size={10} /> {partner.location}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {partner && (
                            <div className="match-menu-container relative">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveDropdownMatchId(match.id);
                                }}
                                className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5"
                                aria-label="Options"
                              >
                                <MoreVertical size={16} />
                              </button>
                            </div>
                          )}
                          <button
                            onClick={() => router.push(`/chat?match=${match.id}`)}
                            className="p-2 text-primary/30 group-hover:text-primary transition-colors"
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
            <div className="bg-white rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center" onClick={(e) => e.stopPropagation()}>
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-500 flex items-center justify-center mb-3">
                <UserX size={24} />
              </div>
              <h3 className="text-base font-bold text-gray-900 mb-1.5">
                Unmatch with {unmatchTarget.profile.fullName}?
              </h3>
              <p className="text-xs text-gray-500 mb-6 leading-relaxed">
                This will permanently remove this match and chat history from your conversations.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setUnmatchTarget(null)}
                  className="flex-1 py-2.5 rounded-full text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={async () => {
                    const matchId = unmatchTarget.match.id;
                    setUnmatchTarget(null);
                    try {
                      await unmatchUser(matchId);
                      setMatches(storeMatches.filter((m) => m.id !== matchId));
                    } catch {}
                  }}
                  className="flex-1 py-2.5 rounded-full text-xs font-semibold text-white bg-amber-500 hover:bg-amber-600 transition-colors"
                >
                  Yes, Unmatch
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

        {/* Native Action Sheet for Match Options */}
        {optionsContext && optionsContext.partner && (
          <div className="fixed inset-0 z-50 flex flex-col justify-end">
            <div 
              className="absolute inset-0 bg-black/40 backdrop-blur-sm animate-in fade-in duration-200" 
              onClick={() => setActiveDropdownMatchId(null)}
            />
            <div className="bg-white w-full rounded-t-3xl pb-[env(safe-area-inset-bottom)] animate-in slide-in-from-bottom-full duration-300 shadow-2xl relative z-10 border-t border-black/5">
              <div className="w-12 h-1 bg-gray-200 rounded-full mx-auto mt-3 mb-4" />
              
              <div className="px-6 pb-2 text-center">
                <div className="w-16 h-16 rounded-full bg-primary/5 mx-auto mb-2 overflow-hidden">
                  {optionsContext.partner.photos?.[0] ? (
                    <ProfileImage src={optionsContext.partner.photos[0]} alt="" width={64} height={64} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xl font-bold text-primary/40">
                      {optionsContext.partner.fullName?.[0]}
                    </div>
                  )}
                </div>
                <h3 className="text-lg font-bold text-primary">{optionsContext.partner.fullName}</h3>
                <p className="text-xs text-primary-muted">Match Options</p>
              </div>

              <div className="px-4 pb-6 mt-4 flex flex-col gap-1">
                <button
                  onClick={() => togglePinMatch(optionsContext.match.id)}
                  className="w-full flex items-center gap-3 px-4 py-4 rounded-xl text-sm font-semibold text-primary hover:bg-black/5 transition-colors active:bg-black/10"
                >
                  <Pin size={18} className={pinnedMatchIds.includes(optionsContext.match.id) ? "text-amber-500 fill-amber-500" : "text-gray-400"} />
                  <span>{pinnedMatchIds.includes(optionsContext.match.id) ? "Unpin Match" : "Pin to Top"}</span>
                </button>

                <button
                  onClick={() => {
                    setInspectProfile(optionsContext.partner || null);
                    setActiveDropdownMatchId(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-4 rounded-xl text-sm font-semibold text-primary hover:bg-black/5 transition-colors active:bg-black/10"
                >
                  <User size={18} className="text-gray-400" />
                  <span>View Full Profile</span>
                </button>

                <div className="h-px w-full bg-gray-100 my-1" />

                <button
                  onClick={() => {
                    if (optionsContext.partner) {
                      setUnmatchTarget({ match: optionsContext.match, profile: optionsContext.partner });
                    }
                    setActiveDropdownMatchId(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-4 rounded-xl text-sm font-semibold text-amber-600 hover:bg-amber-50 transition-colors active:bg-amber-100"
                >
                  <UserX size={18} />
                  <span>Unmatch Conversation</span>
                </button>

                <button
                  onClick={() => {
                    setInspectProfile(optionsContext.partner || null);
                    setActiveDropdownMatchId(null);
                  }}
                  className="w-full flex items-center gap-3 px-4 py-4 rounded-xl text-sm font-semibold text-rose-500 hover:bg-rose-50 transition-colors active:bg-rose-100"
                >
                  <ShieldAlert size={18} />
                  <span>Report & Block</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
