"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSavedLocale, localizePath } from "@/lib/localePref";

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    // Restore the last language instead of always landing in English. The
    // native shell restarts at "/" on every cold start, so without this the
    // user's language choice is silently forgotten.
    router.replace(localizePath("/", getSavedLocale()));
  }, [router]);

  // Intentionally blank — no loading/dashboard animation may appear before
  // the account state has been resolved.
  return null;
}
