"use client";

import { useEffect } from "react";

/**
 * Android's hardware/gesture back is delivered to the WebView as a browser
 * navigation. Capacitor's default handler only calls `webView.goBack()` when
 * there is history, so in a single-page app it does nothing on Discover and
 * the app cannot be left with Back at all. The root listener in AuthProvider
 * dispatches this cancellable event; the top-most overlay claims it and closes
 * itself. If nothing claims it, navigation/exit happens instead.
 */
export const HARDWARE_BACK_EVENT = "meetzo:hardware-back";

export function useHardwareBack(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    const handler = (event: Event) => {
      event.preventDefault();
      // Only the top-most overlay should react. Registered later = rendered
      // later (a detail sheet over the deck, a dialog over a sheet).
      event.stopImmediatePropagation();
      onBack();
    };
    window.addEventListener(HARDWARE_BACK_EVENT, handler);
    return () => window.removeEventListener(HARDWARE_BACK_EVENT, handler);
  }, [active, onBack]);
}
