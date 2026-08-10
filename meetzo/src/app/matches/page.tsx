"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile } from "@/lib/database";
import { Heart, Loader2, Sparkles, ArrowRight } from "lucide-react";
import type { UserProfile } from "@/types/profile";

export default function MatchesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { matches } = useAppStore();
  const [matchProfiles, setMatchProfiles] = useState<Map<string, UserProfile>>(new Map());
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

    const loadProfiles = async () => {
      setLoading(true);
      const profileMap = new Map<string, UserProfile>();
      for (const match of matches) {
        const partnerUid = match.users.find((uid) => uid !== user!.uid);
        if (partnerUid && !profileMap.has(partnerUid)) {
          const profile = await getProfile(partnerUid);
          if (profile) profileMap.set(partnerUid, profile);
        }
      }
      setMatchProfiles(profileMap);
      setLoading(false);
    };

    loadProfiles();
  }, [user, matches]);

  if (authLoading) {
    return (
      <div className="flex min-h-[calc(100vh-64px)] items-center justify-center hero-gradient">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  const recentMatches = matches.filter(m => !m.lastMessageAt).slice(0, 10);
  const conversations = matches.filter(m => m.lastMessageAt);

  return (
    <div className="min-h-[calc(100vh-64px)] px-4 pb-24 pt-2 md:pb-4 md:pt-20 hero-gradient">
      <div className="mx-auto max-w-2xl">
        {/* Header */}
        <div className="mb-4 md:mb-5">
          <h1 className="text-xl font-bold text-white md:text-2xl">Matches</h1>
          <p className="text-xs text-slate-400 md:text-sm">People who liked you back</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-400" />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex flex-col items-center glass-card rounded-2xl py-16 text-center md:py-20">
            <div className="mb-4 rounded-full bg-surface/50 p-6 glass-card">
              <Sparkles size={36} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-bold text-slate-300">No matches yet</h3>
            <p className="mt-2 text-sm text-slate-500 max-w-xs">Keep swiping to find your match!</p>
            <button
              onClick={() => router.push("/")}
              className="mt-5 rounded-xl gradient-bg px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-primary-500/20 transition-all hover:brightness-110 active:scale-95"
            >
              Start Swiping
            </button>
          </div>
        ) : (
          <>
            {/* New Matches */}
            {recentMatches.length > 0 && (
              <div className="mb-6 md:mb-8">
                <h2 className="mb-3 text-xs font-semibold text-slate-400 uppercase tracking-wider">New Matches</h2>
                <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 scrollbar-hide">
                  {recentMatches.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    return (
                      <div
                        key={match.id}
                        onClick={() => router.push(`/chat?match=${match.id}`)}
                        className="flex flex-col items-center gap-2 cursor-pointer group shrink-0"
                      >
                        <div className="relative">
                          <div className="h-[68px] w-[68px] rounded-full p-[2px] gradient-bg group-hover:shadow-lg group-hover:shadow-primary-500/30 transition-all duration-200">
                            <div className="h-full w-full rounded-full overflow-hidden bg-surface-card">
                              {partner?.photos[0] ? (
                                <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center gradient-bg text-base font-bold text-white">
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                          </div>
                          {match.unreadBy.includes(user!.uid) && (
                            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-500 text-[9px] font-bold text-white shadow-sm">
                              !
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-300 font-medium max-w-[68px] truncate">
                          {partner?.fullName?.split(" ")[0] || "Unknown"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Conversations */}
            <div>
              <h2 className="mb-3 text-xs font-semibold text-slate-400 uppercase tracking-wider">Conversations</h2>
              <div className="space-y-2">
                {conversations.map((match) => {
                  const partnerUid = match.users.find((uid) => uid !== user!.uid);
                  const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                  const hasUnread = match.unreadBy.includes(user!.uid);

                  return (
                    <div
                      key={match.id}
                      onClick={() => router.push(`/chat?match=${match.id}`)}
                      className={`flex cursor-pointer items-center gap-4 rounded-2xl p-4 transition-all duration-200 group ${
                        hasUnread
                          ? "glass-card border-primary-500/20 hover:border-primary-500/40"
                          : "glass-card hover:border-white/10"
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div className="flex h-12 w-12 items-center justify-center rounded-full overflow-hidden bg-surface-card">
                          {partner?.photos[0] ? (
                            <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-sm font-bold text-primary-400">
                              {partner?.fullName?.[0] || "?"}
                            </span>
                          )}
                        </div>
                        {hasUnread && (
                          <span className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border-2 border-surface bg-primary-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className={`text-sm font-semibold ${hasUnread ? "text-white" : "text-slate-200"}`}>
                            {partner?.fullName || "Unknown"}
                            {partner?.age && <span className="text-slate-400 font-normal">, {partner.age}</span>}
                          </h3>
                        </div>
                        <p className={`truncate text-xs ${hasUnread ? "text-slate-200 font-medium" : "text-slate-400"}`}>
                          {match.lastMessage || "New match! Say hello"}
                        </p>
                      </div>
                      <ArrowRight size={16} className="shrink-0 text-slate-500 group-hover:text-primary-400 transition-colors" />
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
