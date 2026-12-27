"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/database";

export function VerificationPhoto({ src, className }: { src: string; className?: string }) {
  const privatePhoto = src.startsWith("/api/profile/verification-photo?");
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!privatePhoto) return;
    const controller = new AbortController();
    let localUrl: string | undefined;
    setObjectUrl(null);
    void apiFetch(src, { signal: controller.signal }).then(async (response) => {
      if (!response.ok) return;
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      localUrl = URL.createObjectURL(blob);
      setObjectUrl(localUrl);
    }).catch(() => {});
    return () => { controller.abort(); if (localUrl) URL.revokeObjectURL(localUrl); };
  }, [src, privatePhoto]);
  const image = privatePhoto ? objectUrl : src;
  return image ? <img src={image} alt="Verification selfie" className={className} /> : <span className={className} aria-label="Verification photo unavailable" />;
}
