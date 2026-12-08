"use client";

import { useEffect, useState } from "react";

/**
 * True only after the component has mounted on the client.
 *
 * The static export prerenders pages at build time, so anything that depends on
 * browser-only state (local storage, media queries, the authenticated session)
 * must not run during that first render or the markup differs from the client
 * tree and React reports a hydration mismatch. Consumers use this to render a
 * stable placeholder until effects are allowed to run.
 */
export function useIsMounted(): boolean {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return mounted;
}

export default useIsMounted;
