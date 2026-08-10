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
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user || matches.length === 0) {
      setLoading(false);
      return;
    }
    const loadProfiles = async () => {
      setLoading(true);
      const map = new Map<string, UserProfile>();
      for (const match of matches) {
        const partnerUid = match.users.find((uid) => uid !== user!.uid);
        if (partnerUid && !map.has(partnerUid)) {
          const profile = await getProfile(partnerUid);
          if (profile) map.set(partnerUid, profile);
        }
      }
      setMatchProfiles(map);
      setLoading(false);
    };
    loadProfiles();
  }, [user, matches]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center md:pl-20 lg:pl-64 bg-gray-50">
        <Loader2 size={40} className="animate-spin text-primary-500" />
      </div>
    );
  }

  if (!user) return null;

  const recentMatches = matches.filter(m => !m.lastMessageAt).slice(0, 10);
  const conversations = matches.filter(m => m.lastMessageAt);

  return (
    <div className="min-h-screen bg-gray-50 pb-20 md:pb-0 md:pl-20 lg:pl-64">
      <div className="max-w-2xl mx-auto px-4 py-6">
        <div className="mb-5">
          <h1 className="text-xl font-black text-gray-900">Matches</h1>
          <p className="text-xs text-gray-500">People who liked you back</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-500" />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex flex-col items-center bg-white border border-gray-200 py-16 text-center">
            <div className="mb-4 bg-gray-100 p-6">
              <Sparkles size={36} className="text-gray-400" />
            </div>
            <h3 className="text-lg font-bold text-gray-700">No matches yet</h3>
            <p className="mt-2 text-sm text-gray-400 max-w-xs">Keep swiping to find your match!</p>
            <button
              onClick={() => router.push("/")}
              className="mt-5 px-6 py-2.5 text-sm font-semibold text-white"
              style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}
            >
              Start Swiping
            </button>
          </div>
        ) : (
          <>
            {recentMatches.length > 0 && (
              <div className="mb-8">
                <h2 className="mb-3 text-xs font-bold text-gray-400 uppercase tracking-wider">New Matches</h2>
                <div className="flex gap-3 overflow-x-auto pb-2">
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
                          <div className="h-[68px] w-[68px] p-[2px]" style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}>
                            <div className="h-full w-full overflow-hidden bg-white">
                              {partner?.photos[0] ? (
                                <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-base font-bold text-white" style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}>
                                  {partner?.fullName?.[0] || "?"}
                                </div>
                              )}
                            </div>
                          </div>
                          {match.unreadBy.includes(user!.uid) && (
                            <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center bg-primary-500 text-[9px] font-bold text-white">!</span>
                          )}
                        </div>
                        <span className="text-[11px] text-gray-600 font-medium max-w-[68px] truncate">
                          {partner?.fullName?.split(" ")[0] || "Unknown"}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {conversations.length > 0 && (
              <div>
                <h2 className="mb-3 text-xs font-bold text-gray-400 uppercase tracking-wider">Conversations</h2>
                <div className="space-y-2">
                  {conversations.map((match) => {
                    const partnerUid = match.users.find((uid) => uid !== user!.uid);
                    const partner = partnerUid ? matchProfiles.get(partnerUid) : null;
                    const hasUnread = match.unreadBy.includes(user!.uid);

                    return (
                      <div
                        key={match.id}
                        onClick={() => router.push(`/chat?match=${match.id}`)}
                        className={`flex items-center gap-4 p-4 bg-white border cursor-pointer transition-all group ${
                          hasUnread ? "border-primary-300" : "border-gray-200 hover:border-gray-300"
                        }`}
                      >
                        <div className="relative shrink-0">
                          <div className="flex h-12 w-12 items-center justify-center overflow-hidden bg-gray-200">
                            {partner?.photos[0] ? (
                              <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <span className="text-sm font-bold text-primary-500">{partner?.fullName?.[0] || "?"}</span>
                            )}
                          </div>
                          {hasUnread && (
                            <span className="absolute -right-0.5 -top-0.5 h-3 w-3 border-2 border-white bg-primary-500" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className={`text-sm font-semibold ${hasUnread ? "text-gray-900" : "text-gray-700"}`}>
                            {partner?.fullName || "Unknown"}
                            {partner?.age && <span className="text-gray-400 font-normal">, {partner.age}</span>}
                          </h3>
                          <p className={`truncate text-xs ${hasUnread ? "text-gray-600 font-medium" : "text-gray-400"}`}>
                            {match.lastMessage || "New match! Say hello"}
                          </p>
                        </div>
                        <ArrowRight size={16} className="shrink-0 text-gray-300 group-hover:text-primary-500 transition-colors" />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
