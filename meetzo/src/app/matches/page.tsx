"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { getProfile } from "@/lib/database";
import { Heart, Loader2, Sparkles, MessageCircle } from "lucide-react";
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
      <div className="flex min-h-screen items-center justify-center pb-20 md:pt-16">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen px-4 pb-28 pt-6 md:pb-8 md:pt-24">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6">
          <h1 className="flex items-center gap-2 text-2xl font-bold text-white">
            <Heart className="text-primary-400" size={24} /> Matches
          </h1>
          <p className="text-sm text-slate-400">People who liked you back</p>
        </div>

        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-400" />
          </div>
        ) : matches.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl border border-surface-border bg-surface-card py-16 text-center">
            <div className="mb-4 rounded-full bg-surface-elevated p-5">
              <Sparkles size={36} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-semibold text-slate-400">No matches yet</h3>
            <p className="mt-2 text-sm text-slate-500">Keep swiping to find your match!</p>
            <button onClick={() => router.push("/")} className="mt-5 rounded-full gradient-bg px-6 py-2.5 text-sm font-semibold text-white">
              Start Swiping
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {matches.map((match) => {
              const partnerUid = match.users.find((uid) => uid !== user!.uid);
              const partner = partnerUid ? matchProfiles.get(partnerUid) : null;

              return (
                <div
                  key={match.id}
                  onClick={() => router.push(`/chat?match=${match.id}`)}
                  className="flex cursor-pointer items-center gap-4 rounded-2xl border border-surface-border bg-surface-card p-4 transition-all hover:border-primary-500/40 hover:shadow-lg"
                >
                  <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary-500/20 to-accent-500/20">
                    {partner?.photos[0] ? (
                      <img src={partner.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
                    ) : (
                      <span className="text-xl font-bold text-primary-400">
                        {partner?.fullName?.[0] || "?"}
                      </span>
                    )}
                    {match.unreadBy.includes(user!.uid) && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-primary-500 text-[9px] font-bold text-white">
                        !
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold text-white">
                      {partner?.fullName || "Unknown"}
                      {partner?.age && `, ${partner.age}`}
                    </h3>
                    {match.lastMessage ? (
                      <p className="truncate text-sm text-slate-400">{match.lastMessage}</p>
                    ) : (
                      <p className="flex items-center gap-1 text-sm text-primary-400">
                        <MessageCircle size={12} /> New match! Say hello
                      </p>
                    )}
                  </div>
                  <Heart size={18} className="shrink-0 text-primary-500" fill="currentColor" />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
