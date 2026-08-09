"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile } from "@/lib/database";
import { Heart, Loader2, Sparkles, MessageCircle, ArrowRight } from "lucide-react";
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
      <div className="flex min-h-screen items-center justify-center pb-24 md:pb-8 md:pt-16 hero-gradient">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  const recentMatches = matches.filter(m => !m.lastMessageAt).slice(0, 10);
  const conversations = matches.filter(m => m.lastMessageAt);

  return (
    <div className="min-h-screen px-4 pb-28 pt-6 md:pb-8 md:pt-20 hero-gradient">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">Matches</h1>
          <p className="text-sm text-slate-400">People who liked you back</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-400" />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex flex-col items-center glass-card rounded-3xl py-20 text-center">
            <div className="mb-5 rounded-full bg-surface/50 p-6 glass-card">
              <Sparkles size={36} className="text-slate-600" />
            </div>
            <h3 className="text-xl font-bold text-slate-300">No matches yet</h3>
            <p className="mt-2 text-sm text-slate-500 max-w-xs">Keep swiping to find your match!</p>
            <button
              onClick={() => router.push("/")}
              className="mt-6 rounded-xl gradient-bg px-8 py-3 text-sm font-semibold text-white shadow-lg shadow-primary-500/20 transition-all hover:brightness-110 active:scale-95"
            >
              Start Swiping
            </button>
          </div>
        ) : (
          <>
            {recentMatches.length > 0 && (
              <div className="mb-8">
                <h2 className="mb-3 text-sm font-semibold text-slate-400 uppercase tracking-wider">New Matches</h2>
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
                          <div className="h-18 w-18 rounded-full p-[2px] gradient-bg group-hover:shadow-lg group-hover:shadow-primary-500/30 transition-all duration-200">
                            <div className="h-full w-full rounded-full overflow-hidden bg-surface-card">
                              {partner?.photos[0] ? (
                                <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center gradient-bg text-xl font-bold text-white">
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                          </div>
                          {match.unreadBy.includes(user!.uid) && (
                            <span className="absolute -top-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-primary-500 text-[10px] font-bold text-white shadow-sm">
                              !
                            </span>
                          )}
                        </div>
                        <span className="text-xs text-slate-300 font-medium max-w-[72px] truncate">
                          {partner?.fullName?.split(" ")[0] || "Unknown"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <h2 className="mb-3 text-sm font-semibold text-slate-400 uppercase tracking-wider">Conversations</h2>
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
                        <div className="flex h-14 w-14 items-center justify-center rounded-full overflow-hidden bg-surface-card">
                          {partner?.photos[0] ? (
                            <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-lg font-bold text-primary-400">
                              {partner?.fullName?.[0] || "?"}
                            </span>
                          )}
                        </div>
                        {hasUnread && (
                          <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-primary-500" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className={`font-semibold text-white ${hasUnread ? "text-white" : "text-slate-200"}`}>
                            {partner?.fullName || "Unknown"}
                            {partner?.age && <span className="text-slate-400 font-normal">, {partner.age}</span>}
                          </h3>
                        </div>
                        <p className={`truncate text-sm ${hasUnread ? "text-slate-200 font-medium" : "text-slate-400"}`}>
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
