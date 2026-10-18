"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    // Client-side soft navigation to the default locale. This must NOT be a
    // full document navigation (window.location): Capacitor's HTML5-mode
    // asset server serves the root index.html for every dot-less path, so a
    // hard navigation to /en/ would load this very page again under /en/ and
    // reload forever.
    router.replace("/en");
  }, [router]);

  // Intentionally blank — no loading/dashboard animation may appear before
  // the account state has been resolved.
  return null;
}
