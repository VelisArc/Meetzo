"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";
import { isPremiumActive } from "@/lib/plans";
import { useAppStore } from "@/lib/store";

const SCRIPT_ID = "meetzo-adsense";
const PUBLISHER = "ca-pub-6370611592435649";

export default function WebsiteAds() {
  const { loading, needsOnboarding, user } = useAuth();
  const profile = useAppStore((state) => state.profile);
  const eligible = !user || (profile?.uid === user.uid && !needsOnboarding && !isPremiumActive(profile));

  useEffect(() => {
    if (loading || !["meetzo.online", "www.meetzo.online"].includes(window.location.hostname)) return;
    const existing = document.getElementById(SCRIPT_ID);
    if (!eligible) {
      // The ad runtime can outlive its script tag when an account changes.
      if (existing) window.location.reload();
      return;
    }
    function loadScript() {
      if (!navigator.onLine || document.getElementById(SCRIPT_ID)) return;
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + PUBLISHER;
      script.addEventListener("error", () => script.remove(), { once: true });
      document.head.append(script);
    }

    loadScript();
    window.addEventListener("online", loadScript);
    return () => window.removeEventListener("online", loadScript);
  }, [eligible, loading]);

  return null;
}
