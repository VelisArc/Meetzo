"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile, subscribeToMatches } from "@/lib/database";
import { Heart, Loader2, MessageCircle, Sparkles } from "lucide-react";
import type { UserProfile, Match } from "@/types";

export default function MatchesPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { matches, setMatches } = useAppStore();
  const [partnerProfiles, setPartnerProfiles] = useState<Map<string, UserProfile>>(new Map());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    const unsubscribe = subscribeToMatches(user.uid, (newMatches) => {
      setMatches(newMatches);
    });
    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    loadPartnerProfiles();
  }, [user, matches]);

  const loadPartnerProfiles = async () => {
    if (matches.length === 0) {
      setLoading(false);
      return;
    }
    const map = new Map<string, UserProfile>();
    for (const match of matches) {
      const partnerUid = match.users.find((uid) => uid !== user!.uid);
      if (partnerUid && !map.has(partnerUid)) {
        const profile = await getProfile(partnerUid);
        if (profile) map.set(partnerUid, profile);
      }
    }
    setPartnerProfiles(map);
    setLoading(false);
  };

  if (authLoading || loading) {
    return (
      <div className="flex h-full w-full items-center justify-center hero-gradient-bg">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-full px-4 py-8 md:p-10 hero-gradient-bg">
      <div className="mx-auto max-w-5xl">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-2xl font-black text-gray-900 md:text-3xl tracking-tight">Your Matches</h1>
          <p className="mt-1 text-sm font-medium text-gray-500">People who liked you back</p>
        </div>

        {matches.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center premium-glass rounded-3xl">
            <div className="mb-6 rounded-full bg-primary-50 p-6 shadow-inner">
              <Sparkles size={40} className="text-primary-300" />
            </div>
            <h3 className="text-xl font-black text-gray-800">No matches yet</h3>
            <p className="mt-2 text-sm text-gray-500 font-medium">Keep swiping to find your match!</p>
            <button
              onClick={() => router.push("/")}
              className="mt-6 rounded-xl bg-gradient-primary px-8 py-3.5 font-bold text-white shadow-lg shadow-primary-500/25 transition-all hover:brightness-110 active:scale-95"
            >
              Start Swiping
            </button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {matches.map((match) => {
              const partnerUid = match.users.find((uid) => uid !== user!.uid);
              const partner = partnerUid ? partnerProfiles.get(partnerUid) : null;
              const hasUnread = match.unreadBy.includes(user!.uid);

              return (
                <div
                  key={match.id}
                  onClick={() => router.push(`/chat?match=${match.id}`)}
                  className="group cursor-pointer premium-card overflow-hidden rounded-3xl"
                >
                  <div className="relative aspect-square w-full overflow-hidden bg-gray-100">
                    {partner?.photos[0] ? (
                      <img
                        src={partner.photos[0]}
                        alt=""
                        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center bg-gray-100">
                        <Heart size={40} className="text-gray-300" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80" />
                    
                    <div className="absolute bottom-0 left-0 right-0 p-5">
                      <div className="flex items-end justify-between">
                        <div>
                          <h3 className="text-lg font-black text-white drop-shadow-sm flex items-center gap-2">
                            {partner?.fullName || "Unknown"}
                          </h3>
                        </div>
                        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full backdrop-blur-md transition-all ${
                          hasUnread ? "bg-primary-500 text-white shadow-lg shadow-primary-500/40 animate-pulse" : "bg-white/20 text-white"
                        }`}>
                          <MessageCircle size={18} fill={hasUnread ? "currentColor" : "none"} />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
