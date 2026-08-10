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
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-black text-gray-900 md:text-3xl tracking-tight">Browse</h1>
            <p className="mt-1 text-sm font-medium text-gray-500">Find people near you</p>
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-all ${
              showFilters
                ? "bg-gradient-primary text-white shadow-lg shadow-primary-500/25"
                : "bg-white text-gray-700 shadow-sm border border-gray-200 hover:bg-gray-50 hover:text-gray-900"
            }`}
          >
            <SlidersHorizontal size={18} /> Filters
          </button>
        </div>

        {/* Filters Panel */}
        {showFilters && (
          <div className="mb-8 premium-glass rounded-2xl p-5 md:p-6 shadow-sm border border-gray-100/50">
            <div className="grid gap-5 sm:grid-cols-3">
              <div>
                <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Show me</label>
                <select
                  value={filters.gender}
                  onChange={(e) => setFilters({ ...filters, gender: e.target.value as "woman" | "man" | "everyone" })}
                  className="w-full rounded-xl bg-white border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all cursor-pointer hover:border-gray-300"
                >
                  <option value="everyone">Everyone</option>
                  <option value="woman">Women</option>
                  <option value="man">Men</option>
                </select>
              </div>
              <div>
                <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Min Age</label>
                <input
                  type="number"
                  value={filters.minAge}
                  onChange={(e) => setFilters({ ...filters, minAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full rounded-xl bg-white border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all hover:border-gray-300"
                />
              </div>
              <div>
                <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Max Age</label>
                <input
                  type="number"
                  value={filters.maxAge}
                  onChange={(e) => setFilters({ ...filters, maxAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full rounded-xl bg-white border border-gray-200 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all hover:border-gray-300"
                />
              </div>
            </div>
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="flex justify-center py-24">
            <Loader2 size={36} className="animate-spin text-primary-400" />
          </div>
        ) : (
          <BrowseGrid profiles={profiles} onAction={handleAction} />
        )}
      </div>
    </div>
  );
}
