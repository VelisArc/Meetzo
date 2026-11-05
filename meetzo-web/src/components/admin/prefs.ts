"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_PREFS, type AdminPrefs, type SavedView } from "./types";

const STORAGE_KEY = "meetzo.admin.prefs.v1";

export function loadAdminPrefs(): AdminPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AdminPrefs>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      columns: { ...DEFAULT_PREFS.columns, ...(parsed.columns || {}) },
      savedViews: Array.isArray(parsed.savedViews) ? parsed.savedViews : [],
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function persistAdminPrefs(prefs: AdminPrefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage disabled/full: preferences still apply for this session.
  }
}

/**
 * Console preferences live in the browser, not the database: density, column
 * choices and saved views are personal, not organisational. Server-side
 * console defaults only seed the first visit.
 */
export function useAdminPrefs(seed?: Partial<AdminPrefs>) {
  const [prefs, setPrefs] = useState<AdminPrefs>(DEFAULT_PREFS);
  const [ready, setReady] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    setPrefs(loadAdminPrefs());
    setReady(true);
  }, []);

  // Server console defaults only seed a browser that has never saved its own
  // preferences. They are applied when the settings payload arrives, which is
  // after the first render.
  useEffect(() => {
    if (!ready || seeded.current || !seed) return;
    let stored = false;
    try {
      stored = Boolean(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      stored = false;
    }
    seeded.current = true;
    if (stored) return;
    setPrefs((current) => {
      const next = { ...current, ...seed };
      persistAdminPrefs(next);
      return next;
    });
  }, [seed, ready]);

  const updatePrefs = useCallback((patch: Partial<AdminPrefs> | ((current: AdminPrefs) => AdminPrefs)) => {
    setPrefs((current) => {
      const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
      persistAdminPrefs(next);
      return next;
    });
  }, []);

  const saveView = useCallback((page: string, name: string, query: Record<string, string>) => {
    setPrefs((current) => {
      const view: SavedView = {
        id: `${page}-${Date.now().toString(36)}`,
        name: name.trim() || "Untitled view",
        page,
        query,
        createdAt: new Date().toISOString(),
      };
      const next = { ...current, savedViews: [view, ...current.savedViews].slice(0, 40) };
      persistAdminPrefs(next);
      return next;
    });
  }, []);

  const deleteView = useCallback((id: string) => {
    setPrefs((current) => {
      const next = { ...current, savedViews: current.savedViews.filter((v) => v.id !== id) };
      persistAdminPrefs(next);
      return next;
    });
  }, []);

  return { prefs, ready, updatePrefs, saveView, deleteView };
}
