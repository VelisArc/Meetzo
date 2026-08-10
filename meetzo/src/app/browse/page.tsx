"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import BrowseGrid from "@/components/BrowseGrid";
import { SlidersHorizontal, Loader2 } from "lucide-react";
import type { UserProfile } from "@/types/profile";

export default function BrowsePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { profile } = useAppStore();
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [filters, setFilters] = useState({
    gender: profile?.lookingFor || "everyone",
    minAge: 18,
    maxAge: 65,
  });

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (!user) return;
    loadProfiles();
  }, [user, filters]);

  const loadProfiles = async () => {
    setLoading(true);
    try {
      const results = await discoverProfiles(user!.uid, filters);
      setProfiles(results);
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const handleAction = async (targetUid: string, action: "like" | "pass" | "super_like") => {
    if (!user) return;
    try {
      await recordSwipe({
        swiperUid: user.uid,
        targetUid,
        action,
        createdAt: new Date().toISOString(),
      });
      setProfiles((prev) => prev.filter((p) => p.uid !== targetUid));
    } catch (err) {
      console.error(err);
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-[calc(100vh-64px)] md:min-h-screen items-center justify-center md:pl-64 hero-gradient">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-[calc(100vh-64px)] md:min-h-screen px-4 pb-24 pt-2 md:pl-64 md:pb-12 md:pt-12 hero-gradient">
      <div className="mx-auto max-w-5xl">
        {/* Header */}
        <div className="mb-4 flex items-center justify-between md:mb-5">
          <div>
            <h1 className="text-xl font-bold text-gray-900 md:text-2xl">Browse</h1>
            <p className="text-xs text-gray-500 md:text-sm">Find people near you</p>
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all ${
              showFilters
                ? "gradient-bg text-white shadow-lg shadow-primary-500/20"
                : "glass-card text-gray-600 hover:text-gray-900"
            }`}
          >
            <SlidersHorizontal size={16} /> Filters
          </button>
        </div>

        {/* Filters Panel */}
        {showFilters && (
          <div className="mb-4 glass-card rounded-2xl p-4 md:mb-5 md:p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Show me</label>
                <select
                  value={filters.gender}
                  onChange={(e) => setFilters({ ...filters, gender: e.target.value as "woman" | "man" | "everyone" })}
                  className="w-full rounded-xl bg-gray-50 px-4 py-2.5 text-sm text-gray-900 outline-none ring-1 ring-gray-200 focus:ring-2 focus:ring-primary-500/30 transition-all"
                >
                  <option value="everyone">Everyone</option>
                  <option value="woman">Women</option>
                  <option value="man">Men</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Min Age</label>
                <input
                  type="number"
                  value={filters.minAge}
                  onChange={(e) => setFilters({ ...filters, minAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full rounded-xl bg-gray-50 px-4 py-2.5 text-sm text-gray-900 outline-none ring-1 ring-gray-200 focus:ring-2 focus:ring-primary-500/30 transition-all"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-gray-500">Max Age</label>
                <input
                  type="number"
                  value={filters.maxAge}
                  onChange={(e) => setFilters({ ...filters, maxAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full rounded-xl bg-gray-50 px-4 py-2.5 text-sm text-gray-900 outline-none ring-1 ring-gray-200 focus:ring-2 focus:ring-primary-500/30 transition-all"
                />
              </div>
            </div>
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-400" />
          </div>
        ) : (
          <BrowseGrid profiles={profiles} onAction={handleAction} />
        )}
      </div>
    </div>
  );
}
