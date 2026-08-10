"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { updateProfile, uploadPhoto, removePhoto } from "@/lib/database";
import { auth } from "@/lib/firebase";
import { LogOut, Camera, X, Loader2, Sparkles, Check, ChevronRight } from "lucide-react";

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { profile, setProfile } = useAppStore();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    fullName: "",
    bio: "",
    gender: "prefer_not_to_say",
    lookingFor: "everyone",
  });

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (profile) {
      setFormData({
        fullName: profile.fullName || "",
        bio: profile.bio || "",
        gender: profile.gender || "prefer_not_to_say",
        lookingFor: profile.lookingFor || "everyone",
      });
    }
  }, [profile]);

  const handleSave = async () => {
    if (!user || !profile) return;
    setSaving(true);
    try {
      await updateProfile(user.uid, formData as any);
      setProfile({ ...profile, ...formData } as any);
    } catch (err) {
      console.error(err);
    }
    setSaving(false);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0] || !user || !profile) return;
    setLoading(true);
    try {
      const url = await uploadPhoto(user.uid, e.target.files[0]);
      if (url) {
        const newPhotos = [...profile.photos, url];
        await updateProfile(user.uid, { photos: newPhotos });
        setProfile({ ...profile, photos: newPhotos });
      }
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };

  const handlePhotoRemove = async (photoUrl: string) => {
    if (!user || !profile) return;
    try {
      await removePhoto(photoUrl);
      const newPhotos = profile.photos.filter((p) => p !== photoUrl);
      await updateProfile(user.uid, { photos: newPhotos });
      setProfile({ ...profile, photos: newPhotos });
    } catch (err) {
      console.error(err);
    }
  };

  const handleSignOut = () => {
    auth?.signOut();
    router.push("/auth");
  };

  if (authLoading || !profile) {
    return (
      <div className="flex h-full w-full items-center justify-center hero-gradient-bg">
        <Loader2 size={40} className="animate-spin text-primary-400" />
      </div>
    );
  }

  return (
    <div className="min-h-full px-4 py-8 md:p-10 hero-gradient-bg">
      <div className="mx-auto max-w-5xl">
        <h1 className="text-3xl font-black text-gray-900 mb-8 tracking-tight">Your Profile</h1>

        <div className="grid gap-8 lg:grid-cols-[320px_1fr]">
          {/* Left Column: Quick Actions & Avatar */}
          <div className="space-y-6">
            <div className="premium-card rounded-3xl p-6 text-center">
              <div className="relative mx-auto mb-4 h-32 w-32 overflow-hidden rounded-full border-4 border-white shadow-lg bg-gray-100">
                {profile.photos[0] ? (
                  <img src={profile.photos[0]} alt="Avatar" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center bg-primary-50 text-3xl font-bold text-primary-500">
                    {profile.fullName?.[0] || "?"}
                  </div>
                )}
              </div>
              <h2 className="text-xl font-bold text-gray-900">{profile.fullName}</h2>
              <p className="text-sm font-medium text-gray-500 mb-6">Member since {new Date(profile.createdAt).getFullYear()}</p>

              <button
                onClick={() => router.push("/premium")}
                className="group relative flex w-full items-center justify-between overflow-hidden rounded-2xl bg-gradient-primary px-5 py-4 text-left shadow-lg shadow-primary-500/25 transition-all hover:brightness-110 active:scale-95"
              >
                <div className="relative z-10 flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 backdrop-blur-md">
                    <Sparkles size={20} className="text-white" />
                  </div>
                  <div>
                    <h3 className="font-bold text-white text-sm">Get Premium</h3>
                    <p className="text-xs text-white/80 font-medium">Unlock all features</p>
                  </div>
                </div>
                <ChevronRight size={20} className="text-white/70 relative z-10 group-hover:translate-x-1 transition-transform" />
              </button>

              <button
                onClick={handleSignOut}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl bg-gray-100 px-5 py-4 text-sm font-bold text-gray-700 transition-all hover:bg-gray-200 active:scale-95"
              >
                <LogOut size={18} /> Sign Out
              </button>
            </div>
          </div>

          {/* Right Column: Settings */}
          <div className="space-y-6">
            {/* Photos Section */}
            <div className="premium-card rounded-3xl p-6 md:p-8">
              <h3 className="mb-5 text-lg font-bold text-gray-900 flex items-center gap-2">
                <Camera size={20} className="text-primary-500" />
                Gallery
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {profile.photos.map((url, index) => (
                  <div key={index} className="group relative aspect-[3/4] overflow-hidden rounded-2xl bg-gray-100 shadow-sm">
                    <img src={url} alt={`Photo ${index + 1}`} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    <button
                      onClick={() => handlePhotoRemove(url)}
                      className="absolute right-2 top-2 rounded-full bg-black/50 p-1.5 text-white backdrop-blur-md transition-all hover:bg-red-500 opacity-0 group-hover:opacity-100"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {profile.photos.length < 6 && (
                  <label className="relative flex aspect-[3/4] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-gray-200 bg-gray-50 transition-all hover:border-primary-300 hover:bg-primary-50/50">
                    {loading ? (
                      <Loader2 size={24} className="animate-spin text-primary-400" />
                    ) : (
                      <>
                        <div className="rounded-full bg-white p-3 shadow-sm mb-2 text-gray-400">
                          <Camera size={20} />
                        </div>
                        <span className="text-xs font-bold text-gray-500">Add Photo</span>
                      </>
                    )}
                    <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} disabled={loading} />
                  </label>
                )}
              </div>
            </div>

            {/* Profile Info Section */}
            <div className="premium-card rounded-3xl p-6 md:p-8">
              <div className="mb-6 flex items-center justify-between">
                <h3 className="text-lg font-bold text-gray-900">Basic Info</h3>
                <button
                  onClick={handleSave}
                  disabled={saving}
                  className="flex items-center gap-1.5 rounded-xl bg-gray-900 px-4 py-2 text-sm font-bold text-white transition-all hover:bg-gray-800 disabled:opacity-50 active:scale-95"
                >
                  {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                  Save
                </button>
              </div>

              <div className="space-y-5">
                <div>
                  <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Full Name</label>
                  <input
                    type="text"
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all focus:bg-white focus:ring-2 focus:ring-primary-500/20 border border-transparent focus:border-primary-300"
                  />
                </div>
                
                <div>
                  <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Bio</label>
                  <textarea
                    value={formData.bio}
                    onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                    rows={4}
                    className="w-full resize-none rounded-xl bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all focus:bg-white focus:ring-2 focus:ring-primary-500/20 border border-transparent focus:border-primary-300"
                    placeholder="Tell people about yourself..."
                  />
                </div>

                <div className="grid gap-5 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">I am a</label>
                    <select
                      value={formData.gender}
                      onChange={(e) => setFormData({ ...formData, gender: e.target.value })}
                      className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all cursor-pointer border border-transparent focus:border-primary-300"
                    >
                      <option value="man">Man</option>
                      <option value="woman">Woman</option>
                      <option value="non_binary">Non Binary</option>
                      <option value="prefer_not_to_say">Prefer not to say</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-2 block text-xs font-bold text-gray-700 uppercase tracking-wider">Looking for</label>
                    <select
                      value={formData.lookingFor}
                      onChange={(e) => setFormData({ ...formData, lookingFor: e.target.value })}
                      className="w-full rounded-xl bg-gray-50 px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all cursor-pointer border border-transparent focus:border-primary-300"
                    >
                      <option value="woman">Women</option>
                      <option value="man">Men</option>
                      <option value="everyone">Everyone</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
