"use client";

import { useEffect } from "react";

/** On the web, let the same dismissible profile sheet close from Escape. */
export function useHardwareBack(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onBack();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active, onBack]);
}
