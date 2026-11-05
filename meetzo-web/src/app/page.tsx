"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSavedLocale } from "@/lib/localePref";

export default function RootPage() {
  const router = useRouter();
  useEffect(() => {
    // Respect the language the visitor chose last time (or their browser
    // language) instead of resetting every cold start to English.
    router.replace(`/${getSavedLocale()}/welcome`);
  }, [router]);
  return null;
}
