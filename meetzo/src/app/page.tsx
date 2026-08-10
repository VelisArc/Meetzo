"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import SwipeCard from "@/components/SwipeCard";
import { Heart, Loader2, RefreshCw } from "lucide-react";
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
      const isMatch = await recordSwipe({
        swiperUid: user.uid,
        targetUid: target.uid,
        action,
        createdAt: new Date().toISOString(),
      });

      if (isMatch) {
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
      <div className="flex h-full w-full items-center justify-center hero-gradient-bg">
        <div className="text-center">
          <Loader2 size={48} className="mx-auto animate-spin text-primary-400" />
          <p className="mt-3 text-sm text-gray-500 font-medium">Finding people near you...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex min-h-full w-full flex-col items-center justify-center px-4 py-8 hero-gradient-bg">
      {/* Header */}
      <div className="mb-6 text-center">
        <h1 className="flex items-center justify-center gap-2 text-2xl font-black md:text-3xl">
          <img src="/icon.png" alt="" className="h-8 w-8 rounded-xl shadow-lg shadow-primary-500/30 md:h-10 md:w-10" />
          <span className="text-gradient-primary">Meetzo</span>
        </h1>
        <p className="mt-2 text-sm text-gray-500 font-medium">Swipe to find your match</p>
      </div>

      {/* Card Stack */}
      <div className="relative w-full max-w-[360px] h-[60vh] md:h-[65vh] md:max-w-[400px]" style={{ perspective: "1000px" }}>
        {profiles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center premium-glass rounded-3xl p-8 shadow-xl shadow-black/5">
            <div className="mb-5 rounded-full bg-primary-50 p-6 shadow-inner">
              <Heart size={44} className="text-primary-300" />
            </div>
            <h3 className="text-xl font-black text-gray-800">No more profiles</h3>
            <p className="mt-2 text-sm text-gray-500 max-w-xs leading-relaxed">Check back later for new people in your area</p>
            <button
              onClick={loadProfiles}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-gradient-primary px-8 py-3.5 text-sm font-bold text-white shadow-lg shadow-primary-500/25 transition-all hover:brightness-110 active:scale-95"
            >
              <RefreshCw size={18} /> Refresh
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="text-center bg-white rounded-3xl p-10 shadow-2xl max-w-sm mx-4 transform animate-float">
            <div className="relative mx-auto mb-8">
              <div className="absolute inset-0 animate-ping rounded-full bg-primary-500/30 blur-md" />
              <div className="relative mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-gradient-primary shadow-2xl shadow-primary-500/50">
                <Heart size={48} className="text-white" fill="currentColor" />
              </div>
            </div>
            <h2 className="text-4xl font-black text-gradient-primary mb-3">It&apos;s a Match!</h2>
            <p className="text-gray-600 font-medium text-lg">You liked each other</p>
            {matchedProfile && (
              <p className="mt-2 text-gray-500">You and {matchedProfile.fullName} matched</p>
            )}
            <button
              onClick={() => setMatchAnimation(false)}
              className="mt-8 rounded-xl bg-gradient-primary px-8 py-3.5 font-bold text-white shadow-lg shadow-primary-500/25 transition-all hover:brightness-110 active:scale-95 w-full"
            >
              Keep Swiping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
