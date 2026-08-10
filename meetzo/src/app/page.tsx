"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import SwipeCard from "@/components/SwipeCard";
import { Heart, Flame, Loader2, RefreshCw } from "lucide-react";
import type { UserProfile } from "@/types/profile";

export default function DiscoverPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { profile } = useAppStore();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [matchAnimation, setMatchAnimation] = useState(false);
  const [matchedProfile, setMatchedProfile] = useState<UserProfile | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
      return;
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    loadProfiles();
  }, [user, profile?.gender, profile?.lookingFor]);

  const loadProfiles = async () => {
    setLoading(true);
    try {
      const filters = {
        gender: profile?.lookingFor || "everyone",
        minAge: 18,
        maxAge: 65,
      };
      const results = await discoverProfiles(user!.uid, filters);
      setProfiles(results);
    } catch (err) {
      console.error("Failed to load profiles:", err);
    }
    setLoading(false);
  };

  const handleSwipe = useCallback(async (action: "like" | "pass" | "super_like") => {
    if (!user || profiles.length === 0) return;
    const target = profiles[profiles.length - 1];

    try {
      await recordSwipe({
        swiperUid: user.uid,
        targetUid: target.uid,
        action,
        createdAt: new Date().toISOString(),
      });

      if (action === "like" || action === "super_like") {
        setMatchedProfile(target);
        setMatchAnimation(true);
        setTimeout(() => setMatchAnimation(false), 3000);
      }
    } catch (err) {
      console.error("Swipe error:", err);
    }

    setProfiles((prev) => prev.slice(0, -1));
  }, [user, profiles]);

  if (authLoading || loading) {
    return (
      <div className="flex min-h-[calc(100vh-80px)] items-center justify-center md:pt-16 hero-gradient">
        <div className="text-center">
          <div className="relative mx-auto mb-4 w-12 h-12">
            <Loader2 size={48} className="animate-spin text-primary-400" />
          </div>
          <p className="text-sm text-slate-400">Finding people near you...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex min-h-[calc(100vh-80px)] flex-col items-center justify-center px-4 pb-24 pt-4 md:pb-8 md:pt-20 hero-gradient">
      {/* Header */}
      <div className="mb-4 text-center md:mb-6">
        <h1 className="flex items-center justify-center gap-2 text-2xl font-black md:text-3xl">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl gradient-bg shadow-lg shadow-primary-500/30">
            <Flame className="text-white" size={20} strokeWidth={2.5} />
          </div>
          <span className="gradient-text">Meetzo</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">Swipe to find your match</p>
      </div>

      {/* Card Stack */}
      <div className="relative h-[58vh] w-full max-w-sm md:h-[65vh]" style={{ perspective: "1000px" }}>
        {profiles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-4 rounded-full bg-surface-card/50 p-8 glass-card">
              <Heart size={44} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-bold text-slate-300">No more profiles</h3>
            <p className="mt-2 text-sm text-slate-500 max-w-xs">Check back later for new people in your area</p>
            <button
              onClick={loadProfiles}
              className="mt-5 inline-flex items-center gap-2 rounded-xl gradient-bg px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-primary-500/20 transition-all hover:brightness-110 active:scale-95"
            >
              <RefreshCw size={16} /> Refresh
            </button>
          </div>
        ) : (
          profiles
            .slice(-3)
            .reverse()
            .map((p, index) => (
              <SwipeCard
                key={p.uid}
                profile={p}
                onSwipe={handleSwipe}
                isTop={index === profiles.slice(-3).length - 1}
              />
            ))
        )}
      </div>

      {/* Match Animation */}
      {matchAnimation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md">
          <div className="text-center">
            <div className="relative mx-auto mb-6">
              <div className="absolute inset-0 animate-ping rounded-full bg-primary-500/30" />
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full gradient-bg shadow-2xl shadow-primary-500/40">
                <Heart size={48} className="text-white" fill="currentColor" />
              </div>
            </div>
            <h2 className="text-4xl font-black gradient-text mb-2">It&apos;s a Match!</h2>
            <p className="text-slate-300 text-lg">You liked each other</p>
            {matchedProfile && (
              <p className="mt-2 text-slate-400">You and {matchedProfile.fullName} matched</p>
            )}
            <button
              onClick={() => setMatchAnimation(false)}
              className="mt-6 rounded-xl gradient-bg px-8 py-3 font-semibold text-white shadow-lg transition-all hover:brightness-110"
            >
              Keep Swiping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
