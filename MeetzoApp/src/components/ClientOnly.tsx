"use client";

import { useState, useEffect, type ReactNode } from "react";

/**
 * ClientOnly — prevents hydration mismatch in Capacitor static-export apps.
 *
 * Problem:  Next.js static export pre-renders the full component tree into
 * HTML.  When React 19 hydrates inside a Capacitor WebView, any client
 * component that produces output different from the SSR snapshot (due to
 * auth state, pathname, window APIs, etc.) causes a hydration mismatch.
 * React 19's recovery mode then **appends** a second copy of the entire
 * app tree to `<body>`, resulting in duplicate TopBars, duplicate
 * Navigation, and a broken layout.
 *
 * Solution:  This wrapper renders `null` on the server AND during the
 * first client render (before `useEffect` fires).  This guarantees the
 * SSR HTML and initial hydration output are byte-identical (both empty).
 * After hydration succeeds, `useEffect` sets `mounted = true` and the
 * real children render — entirely client-side, with zero mismatch risk.
 *
 * For a native Capacitor app this is ideal: the native splash screen
 * covers the brief blank frame, and SEO is irrelevant.
 */
export default function ClientOnly({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  return <>{children}</>;
}
