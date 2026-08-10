"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import { Heart, Loader2, SlidersHorizontal, X, Star, CheckCircle, MapPin } from "lucide-react";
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
    if (!authLoading && !user) router.push("/auth");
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
      await recordSwipe({ swiperUid: user.uid, targetUid, action, createdAt: new Date().toISOString() });
      setProfiles((prev) => prev.filter((p) => p.uid !== targetUid));
    } catch (err) {
      console.error(err);
    }
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center md:pl-20 lg:pl-64 bg-gray-50">
        <Loader2 size={40} className="animate-spin text-primary-500" />
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="min-h-screen bg-gray-50 pb-20 md:pb-0 md:pl-20 lg:pl-64">
      <div className="max-w-5xl mx-auto px-4 py-6">
        {/* Header */}
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-black text-gray-900">Browse</h1>
            <p className="text-xs text-gray-500">Find people near you</p>
          </div>
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium transition-all ${
              showFilters ? "bg-primary-500 text-white" : "bg-white border border-gray-200 text-gray-700 hover:border-gray-300"
            }`}
          >
            <SlidersHorizontal size={16} /> Filters
          </button>
        </div>

        {/* Filters */}
        {showFilters && (
          <div className="mb-5 bg-white border border-gray-200 p-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-500 uppercase">Show me</label>
                <select
                  value={filters.gender}
                  onChange={(e) => setFilters({ ...filters, gender: e.target.value as any })}
                  className="w-full bg-gray-50 border border-gray-200 px-4 py-2.5 text-sm text-gray-900"
                >
                  <option value="everyone">Everyone</option>
                  <option value="woman">Women</option>
                  <option value="man">Men</option>
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-500 uppercase">Min Age</label>
                <input
                  type="number"
                  value={filters.minAge}
                  onChange={(e) => setFilters({ ...filters, minAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full bg-gray-50 border border-gray-200 px-4 py-2.5 text-sm text-gray-900"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-gray-500 uppercase">Max Age</label>
                <input
                  type="number"
                  value={filters.maxAge}
                  onChange={(e) => setFilters({ ...filters, maxAge: Number(e.target.value) })}
                  min={18}
                  max={99}
                  className="w-full bg-gray-50 border border-gray-200 px-4 py-2.5 text-sm text-gray-900"
                />
              </div>
            </div>
          </div>
        )}

        {/* Grid */}
        {loading ? (
          <div className="flex justify-center py-20">
            <Loader2 size={32} className="animate-spin text-primary-500" />
          </div>
        ) : profiles.length === 0 ? (
          <div className="flex flex-col items-center py-20 text-center">
            <div className="mb-5 bg-gray-100 p-8">
              <Heart size={44} className="text-gray-300" />
            </div>
            <h3 className="text-lg font-bold text-gray-700">No more profiles</h3>
            <p className="mt-2 text-sm text-gray-400">Check back later or adjust your filters</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {profiles.map((p) => (
              <div key={p.uid} className="group relative overflow-hidden bg-white border border-gray-200 hover:border-primary-300 transition-all">
                <div className="relative aspect-[3/4] overflow-hidden">
                  <div
                    className="h-full w-full bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                    style={{ backgroundImage: p.photos[0] ? `url(${p.photos[0]})` : "linear-gradient(135deg, #ec4899, #8b5cf6)" }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                  {p.verified === "verified" && (
                    <div className="absolute top-2 right-2">
                      <div className="flex h-5 w-5 items-center justify-center bg-blue-500">
                        <CheckCircle size={12} className="text-white" strokeWidth={3} />
                      </div>
                    </div>
                  )}
                  <div className="absolute bottom-0 left-0 right-0 p-3">
                    <h3 className="text-sm font-bold text-white">{p.fullName}{p.age ? `, ${p.age}` : ""}</h3>
                    {p.location && (
                      <p className="mt-0.5 flex items-center gap-1 text-xs text-white/70">
                        <MapPin size={10} /> {p.location}
                      </p>
                    )}
                  </div>
                </div>
                <div className="absolute inset-0 flex items-center justify-center gap-3 bg-black/50 opacity-0 group-hover:opacity-100 transition-all">
                  <button onClick={() => handleAction(p.uid, "pass")} className="flex h-10 w-10 items-center justify-center bg-red-500 text-white">
                    <X size={18} strokeWidth={2.5} />
                  </button>
                  <button onClick={() => handleAction(p.uid, "super_like")} className="flex h-9 w-9 items-center justify-center bg-blue-500 text-white">
                    <Star size={16} strokeWidth={2.5} />
                  </button>
                  <button onClick={() => handleAction(p.uid, "like")} className="flex h-10 w-10 items-center justify-center bg-emerald-500 text-white">
                    <Heart size={18} strokeWidth={2.5} fill="currentColor" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
