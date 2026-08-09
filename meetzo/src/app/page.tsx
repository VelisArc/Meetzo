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
        const matchEvent = new CustomEvent("meetzo-match", {
          detail: { profile: target },
        });
        window.dispatchEvent(matchEvent);
      }
    } catch (err) {
      console.error("Swipe error:", err);
    }

    setProfiles((prev) => prev.slice(0, -1));
  }, [user, profiles]);

  useEffect(() => {
    const handler = () => {
      setMatchAnimation(true);
      setTimeout(() => setMatchAnimation(false), 3000);
    };
    window.addEventListener("meetzo-match", handler);
    return () => window.removeEventListener("meetzo-match", handler);
  }, []);

  if (authLoading || loading) {
    return (
      <div className="flex min-h-screen items-center justify-center pb-20 md:pt-16">
        <div className="text-center">
          <Loader2 size={40} className="mx-auto animate-spin text-primary-400" />
          <p className="mt-3 text-sm text-slate-400">Finding people near you...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4 pb-24 pt-8 md:pb-8 md:pt-24">
      <div className="mb-5 text-center md:mb-8">
        <h1 className="flex items-center justify-center gap-2 text-3xl font-black md:text-4xl">
          <Flame className="text-primary-400" size={32} />
          <span className="gradient-text">Meetzo</span>
        </h1>
        <p className="mt-1 text-sm text-slate-400">Swipe to find your match</p>
      </div>

      <div className="relative h-[65vh] w-full max-w-sm md:h-[70vh]" style={{ perspective: "1000px" }}>
        {profiles.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-4 rounded-full bg-surface-card p-6">
              <Heart size={40} className="text-slate-600" />
            </div>
            <h3 className="text-lg font-semibold text-slate-400">No more profiles</h3>
            <p className="mt-2 text-sm text-slate-500">Check back later for new people</p>
            <button
              onClick={loadProfiles}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary-500/20 px-6 py-2.5 text-sm font-medium text-primary-400 transition-colors hover:bg-primary-500/30"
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

      {matchAnimation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <div className="animate-bounce text-center">
            <div className="mx-auto mb-4 rounded-full bg-primary-500/20 p-6">
              <Heart size={60} className="text-primary-400" fill="currentColor" />
            </div>
            <h2 className="text-4xl font-black gradient-text">It&apos;s a Match!</h2>
            <p className="mt-2 text-slate-300">You liked each other</p>
          </div>
        </div>
      )}
    </div>
  );
}
