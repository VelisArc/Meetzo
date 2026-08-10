"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import SwipeCard from "@/components/SwipeCard";
import { Heart, Loader2, RefreshCw, MapPin, Briefcase } from "lucide-react";
import { motion } from "framer-motion";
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


  const loadProfiles = useCallback(async () => {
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
  }, [user, profile]);

  useEffect(() => {
    if (!user) return;
    loadProfiles();
  }, [user, loadProfiles]);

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

      </div>

      {/* Match Animation */}
      {matchAnimation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm">
          <motion.div
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", damping: 15 }}
            className="text-center bg-gradient-to-br from-pink-500 to-purple-600 rounded-3xl p-10 max-w-sm mx-4 shadow-2xl text-white"
          >
            <div className="mx-auto mb-6 flex h-24 w-24 items-center justify-center rounded-full bg-white/20 backdrop-blur-md shadow-inner border border-white/30">
              <Heart size={48} className="text-white drop-shadow-md" fill="currentColor" />
            </div>
            <h2 className="text-4xl font-black mb-2 tracking-tight drop-shadow-sm">
              It&apos;s a Match!
            </h2>
            <p className="text-white/90 text-lg font-medium mb-1">You liked each other</p>
            {matchedProfile && (
              <p className="text-sm text-white/70">You and {matchedProfile.fullName} matched</p>
            )}
            <button
              onClick={() => setMatchAnimation(false)}
              className="mt-8 px-10 py-4 font-bold text-pink-600 text-sm bg-white rounded-full shadow-lg hover:bg-slate-50 hover:scale-105 active:scale-95 transition-all w-full"
            >
              Keep Swiping
            </button>
          </motion.div>
        </div>
      )}
    </div>
  );
}
