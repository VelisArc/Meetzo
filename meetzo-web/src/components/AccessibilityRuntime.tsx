"use client";

import { useEffect } from "react";
import { useAuth } from "@/components/AuthProvider";
import { apiFetch } from "@/lib/database";

export type AccessibilityPreferences = {
  high_contrast_mode?: number | boolean;
  font_scale?: number | string;
  reduced_motion?: number | boolean;
  reduced_transparency?: number | boolean;
  focus_indicator_style?: string | null;
  reading_mode?: number | boolean;
};

export function applyAccessibilityPreferences(preferences: AccessibilityPreferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const enabled = (value: unknown) => value === true || value === 1 || value === "1";
  const fontScale = Math.min(2.5, Math.max(0.75, Number(preferences.font_scale ?? 1) || 1));
  root.dataset.accessibilityHighContrast = String(enabled(preferences.high_contrast_mode));
  root.dataset.accessibilityReducedMotion = String(enabled(preferences.reduced_motion));
  root.dataset.accessibilityReducedTransparency = String(enabled(preferences.reduced_transparency));
  root.dataset.accessibilityReadingMode = String(enabled(preferences.reading_mode));
  root.dataset.accessibilityFocus = preferences.focus_indicator_style === "thick" || preferences.focus_indicator_style === "high_contrast" ? "thick" : "default";
  root.style.fontSize = `${fontScale * 100}%`;
}

function clearAccessibilityPreferences() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  delete root.dataset.accessibilityHighContrast;
  delete root.dataset.accessibilityReducedMotion;
  delete root.dataset.accessibilityReducedTransparency;
  delete root.dataset.accessibilityReadingMode;
  delete root.dataset.accessibilityFocus;
  root.style.removeProperty("font-size");
}

export default function AccessibilityRuntime() {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      clearAccessibilityPreferences();
      return;
    }
    const controller = new AbortController();
    void apiFetch("/api/accessibility/preferences", { signal: controller.signal }, 0)
      .then(async (response) => {
        if (!response.ok) return;
        const data = await response.json() as { preferences?: AccessibilityPreferences };
        if (data.preferences) applyAccessibilityPreferences(data.preferences);
      })
      .catch(() => { /* Keep the browser's built-in accessibility settings if the API is unavailable. */ });
    return () => controller.abort();
  }, [loading, user, user?.uid]);

  return null;
}
