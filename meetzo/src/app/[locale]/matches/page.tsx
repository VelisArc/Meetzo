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

  const recentMatches = filteredMatches.filter((m) => !m.lastMessageAt);
  const conversations = filteredMatches.filter((m) => m.lastMessageAt);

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
    <div className="pb-16 lg:pb-0">
      <div className="max-w-2xl mx-auto px-4 py-4">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-primary mb-1">{t("title")}</h1>
            <p className="text-sm text-primary-muted">{t("subtitle")}</p>
          </div>
          {matches.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="relative">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as "recent" | "newest" | "alpha")}
                  className="text-xs font-semibold bg-white rounded-xl px-3 py-1.5 text-primary focus:outline-none cursor-pointer appearance-none pr-7 shadow-xs"
                >
                  <option value="recent">Recent Active</option>
                  <option value="newest">Newest Match</option>
                  <option value="alpha">Name (A-Z)</option>
                </select>
                <ArrowUpDown size={12} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              </div>
            </div>
          )}
        </div>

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

        {/* Search & Filter Bar */}
        {matches.length > 0 && (
          <div className="space-y-3 mb-6">
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-primary-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search matches by name, bio, or city..."
                className="w-full pl-10 pr-10 py-2.5 bg-white rounded-xl text-xs text-primary shadow-xs focus:outline-none transition-all"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-primary-muted hover:text-primary"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Category Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                onClick={() => setCategory("all")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 ${
                  category === "all" ? "bg-primary text-white" : "bg-primary/5 text-primary-muted hover:bg-primary/10"
                }`}
              >
                All Matches ({matches.length})
              </button>
              <button
                onClick={() => setCategory("unread")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 ${
                  category === "unread" ? "bg-primary text-white" : "bg-primary/5 text-primary-muted hover:bg-primary/10"
                }`}
              >
                Unread
              </button>
              <button
                onClick={() => setCategory("new")}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 ${
                  category === "new" ? "bg-primary text-white" : "bg-primary/5 text-primary-muted hover:bg-primary/10"
                }`}
              >
                New Matches
              </button>
              <button
                onClick={() => setCategory("online")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all shrink-0 ${
                  category === "online" ? "bg-emerald-600 text-white" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Online Now</span>
              </button>
            </div>
          </div>
        )}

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
              <div className="mb-8">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="text-xs font-medium text-primary-muted uppercase tracking-wider">{t("newMatches")}</h2>
                  <span className="text-[10px] text-accent font-medium">⭐ Instant Spark</span>
                </div>
                <div className="flex gap-4 overflow-x-auto pb-3 scrollbar-hide">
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
                                setActiveDropdownMatchId(activeDropdownMatchId === match.id ? null : match.id);
                              }}
                              className="absolute top-0 right-0 p-1 text-gray-400 hover:text-primary rounded-full bg-white/80 backdrop-blur-sm shadow-sm"
                              aria-label="Options"
                            >
                              <MoreVertical size={12} />
                            </button>

                            {activeDropdownMatchId === match.id && (
                              <div
                                className="absolute left-1/2 -translate-x-1/2 top-8 z-30 w-44 bg-white/95 backdrop-blur-xl rounded-2xl shadow-xl border border-primary/10 py-1.5 animate-in fade-in zoom-in-95 duration-150 text-left"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  onClick={() => {
                                    togglePinMatch(match.id);
                                    setActiveDropdownMatchId(null);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                >
                                  <Pin size={14} className={pinnedMatchIds.includes(match.id) ? "text-amber-500 fill-amber-500" : "text-gray-400"} />
                                  <span>{pinnedMatchIds.includes(match.id) ? "Unpin" : "Pin to Top"}</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setInspectProfile(partner);
                                    setActiveDropdownMatchId(null);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                >
                                  <User size={14} className="text-gray-400" />
                                  <span>View Profile</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setUnmatchTarget({ match, profile: partner });
                                    setActiveDropdownMatchId(null);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-amber-600 hover:bg-amber-50 transition-colors"
                                >
                                  <UserX size={14} />
                                  <span>Unmatch</span>
                                </button>

                                <button
                                  onClick={() => {
                                    setInspectProfile(partner);
                                    setActiveDropdownMatchId(null);
                                  }}
                                  className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-500 hover:bg-rose-50 transition-colors"
                                >
                                  <ShieldAlert size={14} />
                                  <span>Report & Block</span>
                                </button>
                              </div>
                            )}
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
              <div>
                <h2 className="mb-4 text-xs font-medium text-primary-muted uppercase tracking-wider">
                  {t("messages")}
                </h2>
                <div className="space-y-2">
                  {conversations.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    const hasUnread = match.unreadBy.includes(user!.uid);
                    return (
                      <div
                        key={match.id}
                        className={`relative w-full flex items-center gap-4 p-4 bg-white transition-all duration-200 group rounded-2xl ${
                          hasUnread ? "shadow-md shadow-accent/10 bg-primary/[0.02]" : "shadow-xs hover:shadow-md"
                        }`}
                      >
                        <button
                          onClick={() => router.push(`/chat?match=${match.id}`)}
                          className="flex items-center gap-4 min-w-0 flex-1 text-left"
                        >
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
                              <span className="absolute -right-0.5 -top-0.5 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white shadow-sm" />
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
                              <h3 className={`text-sm font-semibold truncate ${hasUnread ? "text-primary" : "text-primary/80"}`}>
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
                            <p className={`truncate text-xs mt-0.5 ${hasUnread ? "text-primary font-medium" : "text-primary-muted"}`}>
                              {match.lastMessage || t("sayHello")}
                            </p>
                            {partner?.location && (
                              <p className="flex items-center gap-1 text-[10px] text-primary-muted mt-0.5">
                                <MapPin size={10} /> {partner.location}
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {partner && (
                            <div className="match-menu-container relative">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveDropdownMatchId(activeDropdownMatchId === match.id ? null : match.id);
                                }}
                                className="p-2 text-primary-muted hover:text-primary rounded-full hover:bg-primary/5"
                                aria-label="Options"
                              >
                                <MoreVertical size={16} />
                              </button>

                              {activeDropdownMatchId === match.id && (
                                <div
                                  className="absolute right-0 top-10 z-30 w-48 bg-white/95 backdrop-blur-xl rounded-2xl shadow-xl border border-primary/10 py-1.5 animate-in fade-in zoom-in-95 duration-150 text-left"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    onClick={() => {
                                      togglePinMatch(match.id);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                  >
                                    <Pin size={14} className={pinnedMatchIds.includes(match.id) ? "text-amber-500 fill-amber-500" : "text-gray-400"} />
                                    <span>{pinnedMatchIds.includes(match.id) ? "Unpin Match" : "Pin to Top"}</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-primary hover:bg-primary/5 transition-colors"
                                  >
                                    <User size={14} className="text-gray-400" />
                                    <span>View Full Profile</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setUnmatchTarget({ match, profile: partner });
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-amber-600 hover:bg-amber-50 transition-colors"
                                  >
                                    <UserX size={14} />
                                    <span>Unmatch Conversation</span>
                                  </button>

                                  <button
                                    onClick={() => {
                                      setInspectProfile(partner);
                                      setActiveDropdownMatchId(null);
                                    }}
                                    className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-50 transition-colors"
                                  >
                                    <ShieldAlert size={14} />
                                    <span>Report & Block</span>
                                  </button>
                                </div>
                              )}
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
      </div>
    </div>
  );
}