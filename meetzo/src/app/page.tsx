"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import SwipeCard from "@/components/SwipeCard";
import { Heart, Loader2, RefreshCw, MapPin, Briefcase } from "lucide-react";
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
    if (!authLoading && !user) router.push("/auth");
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    loadProfiles();
  }, [user, profile?.gender, profile?.lookingFor]);

  const loadProfiles = async () => {
    setLoading(true);
    try {
      const results = await discoverProfiles(user!.uid, {
        gender: profile?.lookingFor || "everyone",
        minAge: 18,
        maxAge: 65,
      });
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
      <div className="flex min-h-screen items-center justify-center md:pl-20 lg:pl-64 bg-gray-50">
        <div className="text-center">
          <Loader2 size={40} className="mx-auto animate-spin text-primary-500" />
          <p className="mt-3 text-sm text-gray-500">Finding people near you...</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen bg-gray-50 pb-20 md:pb-0 md:pl-20 lg:pl-64">
      <div className="max-w-2xl mx-auto px-4 py-6">
        {/* Header */}
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-black text-gray-900 mb-1">Discover</h1>
          <p className="text-sm text-gray-500">Swipe right to like, left to pass</p>
        </div>

        {/* Card Stack */}
        <div className="relative w-full max-w-[380px] h-[55vh] md:h-[65vh] mx-auto" style={{ perspective: "1000px" }}>
          {profiles.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <div className="mb-4 bg-gray-100 p-8">
                <Heart size={44} className="text-gray-300" />
              </div>
              <h3 className="text-lg font-bold text-gray-700">No more profiles</h3>
              <p className="mt-2 text-sm text-gray-400 max-w-xs">Check back later for new people</p>
              <button
                onClick={loadProfiles}
                className="mt-5 inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold text-white"
                style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}
              >
                <RefreshCw size={16} /> Refresh
              </button>
            </div>
          ) : (
            profiles.slice(-3).reverse().map((p, index) => (
              <SwipeCard
                key={p.uid}
                profile={p}
                onSwipe={handleSwipe}
                isTop={index === profiles.slice(-3).length - 1}
              />
            ))
          )}
        </div>

        {/* Action Buttons */}
        {profiles.length > 0 && (
          <div className="flex items-center justify-center gap-6 mt-6">
            <button
              onClick={() => handleSwipe("pass")}
              className="flex h-14 w-14 items-center justify-center border-2 border-gray-300 bg-white text-gray-500 hover:border-red-400 hover:text-red-500 transition-all"
            >
              <span className="text-2xl font-bold">✕</span>
            </button>
            <button
              onClick={() => handleSwipe("super_like")}
              className="flex h-12 w-12 items-center justify-center border-2 border-blue-300 bg-white text-blue-500 hover:bg-blue-50 transition-all"
            >
              <span className="text-lg">⭐</span>
            </button>
            <button
              onClick={() => handleSwipe("like")}
              className="flex h-14 w-14 items-center justify-center border-2 border-emerald-400 bg-white text-emerald-500 hover:bg-emerald-50 transition-all"
            >
              <Heart size={24} fill="currentColor" />
            </button>
          </div>
        )}
      </div>

      {/* Match Animation */}
      {matchAnimation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
          <div className="text-center bg-white p-10 max-w-sm mx-4">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center" style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}>
              <Heart size={40} className="text-white" fill="currentColor" />
            </div>
            <h2 className="text-3xl font-black mb-2" style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)", WebkitBackgroundClip: "text", WebkitTextFillColor: "transparent" }}>
              It&apos;s a Match!
            </h2>
            <p className="text-gray-600">You liked each other</p>
            {matchedProfile && (
              <p className="mt-1 text-sm text-gray-400">You and {matchedProfile.fullName} matched</p>
            )}
            <button
              onClick={() => setMatchAnimation(false)}
              className="mt-6 px-8 py-3 font-semibold text-white text-sm"
              style={{ background: "linear-gradient(135deg, #ec4899, #8b5cf6)" }}
            >
              Keep Swiping
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
