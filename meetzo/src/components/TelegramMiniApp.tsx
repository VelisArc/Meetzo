"use client";

import { useEffect, useState } from "react";
import { signInWithCustomToken } from "@/lib/firebase";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { discoverProfiles, recordSwipe } from "@/lib/database";
import SwipeCard from "@/components/SwipeCard";
import { Loading } from "@/components/Loading";
import { Heart, ShieldCheck, Sparkles } from "lucide-react";
import type { UserProfile } from "@/types/profile";

interface TelegramWebApp {
  initData: string;
  ready: () => void;
  expand: () => void;
  close: () => void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export default function TelegramMiniApp() {
  const { user, loading } = useAuth();
  const profile = useAppStore((state) => state.profile);
  const [authError, setAuthError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [telegramReady, setTelegramReady] = useState(false);

  useEffect(() => {
    if (window.Telegram?.WebApp) {
      setTelegramReady(true);
      return;
    }
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.onload = () => setTelegramReady(true);
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    if (!telegramReady) return;
    const webApp = window.Telegram?.WebApp;
    if (!webApp) return;
    webApp.ready();
    webApp.expand();
  }, [telegramReady]);

  useEffect(() => {
    if (user || loading || !telegramReady) return;
    let cancelled = false;
    const authenticate = async () => {
      const initData = window.Telegram?.WebApp?.initData;
      if (!initData) {
        setAuthError("Open Meetzo from the Telegram bot to continue.");
        return;
      }
      try {
        const response = await fetch("/api/telegram/auth", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ initData }),
        });
        const data = (await response.json()) as { token?: string; error?: string };
        if (!response.ok || !data.token || !auth) throw new Error(data.error || "Telegram sign-in failed");
        await signInWithCustomToken(auth, data.token);
      } catch (error) {
        if (!cancelled) setAuthError(error instanceof Error ? error.message : "Telegram sign-in failed");
      }
    };
    void authenticate();
    return () => { cancelled = true; };
  }, [loading, telegramReady, user]);

  useEffect(() => {
    if (!user || !profile || !profile.fullName || !profile.photos.length) return;
    let cancelled = false;
    setLoadingProfiles(true);
    void discoverProfiles(user.uid, {
      gender: profile.lookingFor,
      minAge: profile.ageMin || 18,
      maxAge: profile.ageMax || 60,
    }, 20).then((nextProfiles) => {
      if (!cancelled) setProfiles(nextProfiles);
    }).finally(() => {
      if (!cancelled) setLoadingProfiles(false);
    });
    return () => { cancelled = true; };
  }, [profile, user]);

  const handleSwipe = async (target: UserProfile, action: "like" | "pass" | "super_like") => {
    setProfiles((current) => current.filter((item) => item.uid !== target.uid));
    await recordSwipe({
      swiperUid: user?.uid || "",
      targetUid: target.uid,
      action,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <main className="min-h-screen bg-surface px-4 pb-8 pt-6 sm:px-6">
        <div className="mx-auto max-w-md">
          <header className="mb-6 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.24em] text-accent">Telegram Mini App</p>
              <h1 className="mt-1 font-serif text-3xl text-primary">Meetzo</h1>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary text-white shadow-lg">
              <Heart size={19} fill="currentColor" />
            </div>
          </header>

          {authError ? (
            <section className="rounded-3xl border border-rose-200 bg-white p-6 text-center shadow-sm">
              <ShieldCheck className="mx-auto mb-3 text-rose-500" size={30} />
              <h2 className="text-lg font-semibold text-primary">Telegram sign-in required</h2>
              <p className="mt-2 text-sm text-primary-muted">{authError}</p>
            </section>
          ) : loading || !user ? (
            <Loading fullScreen label="Connecting securely..." />
          ) : !profile || !profile.fullName || !profile.photos.length ? (
            <section className="rounded-3xl bg-white p-6 text-center shadow-sm">
              <Sparkles className="mx-auto mb-3 text-accent" size={30} />
              <h2 className="text-lg font-semibold text-primary">Complete your profile</h2>
              <p className="mt-2 text-sm text-primary-muted">Add a photo and a few details to start meeting people.</p>
            </section>
          ) : loadingProfiles ? (
            <Loading fullScreen label="Finding people near you..." />
          ) : profiles.length === 0 ? (
            <section className="rounded-3xl bg-white p-6 text-center shadow-sm">
              <h2 className="text-lg font-semibold text-primary">No more profiles</h2>
              <p className="mt-2 text-sm text-primary-muted">Check back later for new people.</p>
            </section>
          ) : (
            <section className="relative h-[min(70vh,620px)] min-h-[480px]">
              {profiles.slice(0, 3).reverse().map((candidate, index, visible) => (
                <SwipeCard
                  key={candidate.uid}
                  profile={candidate}
                  isTop={index === visible.length - 1}
                  onSwipe={(action) => void handleSwipe(candidate, action)}
                />
              ))}
            </section>
          )}
        </div>
    </main>
  );
}
