"use client";

import { create } from "zustand";
import type { UserProfile } from "@/types/profile";

export type GenderFilter = "woman" | "man" | "everyone";

export interface FilterState {
  gender: GenderFilter;
  ageMin: number;
  ageMax: number;
  distance: number;
  anywhere: boolean;
  country: string;
  countries: string[];
  verifiedOnly: boolean;
  hasPhotos: boolean;
  preferences: string[];
}

export const defaultFilters: FilterState = {
  gender: "everyone",
  ageMin: 18,
  ageMax: 60,
  distance: 50,
  anywhere: false,
  country: "",
  countries: [],
  verifiedOnly: false,
  hasPhotos: false,
  preferences: [],
};

export const FILTER_AGE_MIN = 18;
export const FILTER_AGE_MAX = 60;
export const FILTER_DISTANCE_MAX = 200;

function sanitizeFilters(raw: Partial<FilterState> | null | undefined): FilterState {
  const base: FilterState = { ...defaultFilters, ...(raw || {}) };
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const gender = base.gender === "woman" || base.gender === "man" ? base.gender : "everyone";
  const ageMin = num(base.ageMin, defaultFilters.ageMin, FILTER_AGE_MIN, FILTER_AGE_MAX);
  const ageMax = num(base.ageMax, defaultFilters.ageMax, FILTER_AGE_MIN, FILTER_AGE_MAX);
  const distance = num(base.distance, defaultFilters.distance, 1, FILTER_DISTANCE_MAX);
  return {
    gender,
    ageMin: Math.min(ageMin, ageMax),
    ageMax: Math.max(ageMax, ageMin),
    distance,
    anywhere: Boolean(base.anywhere),
    country: typeof base.country === "string" ? base.country : "",
    verifiedOnly: Boolean(base.verifiedOnly),
    hasPhotos: Boolean(base.hasPhotos),
    preferences: Array.isArray(base.preferences) ? base.preferences : [],
    countries: Array.isArray(base.countries)
      ? Array.from(new Set(base.countries.filter((c): c is string => typeof c === "string" && c.trim().length > 0))).slice(0, 20)
      : [],
  };
}

interface FiltersStoreState {
  filters: FilterState;
  isOpen: boolean;
  uid: string | null;
  openFilters: () => void;
  closeFilters: () => void;
  applyFilters: (filters: FilterState) => void;
  setFilter: <K extends keyof FilterState>(key: K, value: FilterState[K]) => void;
  seedFromProfile: (profile: Pick<UserProfile, "uid" | "lookingFor" | "ageMin" | "ageMax"> | null) => void;
  setOnboardingFilters: (uid: string, lookingFor: string | null, ageMin: number | null, ageMax: number | null) => void;
  hydrate: () => void;
  resetUser: () => void;
}

const FILTERS_STORAGE_KEY = "meetzo-filters";

function readStoredFilters(): { filters: FilterState; uid: string | null } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(FILTERS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { filters?: unknown; uid?: unknown };
    const source = parsed && typeof parsed === "object" && "filters" in parsed ? parsed.filters : parsed;
    return {
      filters: sanitizeFilters(source as Partial<FilterState> | null),
      uid: typeof (parsed as { uid?: unknown })?.uid === "string" ? (parsed as { uid: string }).uid : null,
    };
  } catch {
    return null;
  }
}

function persistFilters(filters: FilterState, uid: string | null) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ filters, uid }));
  } catch {
    // Private mode / quota — filters stay in memory.
  }
}

export const useFiltersStore = create<FiltersStoreState>((set, get) => ({
  filters: defaultFilters,
  isOpen: false,
  uid: null,

  openFilters: () => set({ isOpen: true }),

  closeFilters: () => set({ isOpen: false }),

  hydrate: () => {
    const stored = readStoredFilters();
    if (stored) set({ filters: stored.filters, uid: stored.uid });
  },

  applyFilters: (filters) => {
    const clean = sanitizeFilters(filters);
    set({ filters: clean, isOpen: false });
    persistFilters(clean, get().uid);
  },

  setFilter: (key, value) => {
    const newFilters = sanitizeFilters({ ...get().filters, [key]: value });
    set({ filters: newFilters });
    persistFilters(newFilters, get().uid);
  },

  seedFromProfile: (profile) => {
    if (!profile || !profile.uid) return;
    const current = get();
    if (current.uid === profile.uid) return;
    // Restore this user's own last-used filters instead of resetting to the
    // profile defaults on every reload.
    const stored = readStoredFilters();
    if (stored && stored.uid === profile.uid) {
      set({ filters: stored.filters, uid: profile.uid });
      return;
    }
    const filters = {
      ...defaultFilters,
      gender: (profile.lookingFor as GenderFilter) || "everyone",
      ageMin: profile.ageMin ?? FILTER_AGE_MIN,
      ageMax: profile.ageMax ?? FILTER_AGE_MAX,
    };
    set({ filters, uid: profile.uid });
    persistFilters(filters, profile.uid);
  },

  setOnboardingFilters: (uid, lookingFor, ageMin, ageMax) => {
    const filters = {
      ...defaultFilters,
      gender: (lookingFor as GenderFilter) || "everyone",
      ageMin: ageMin ?? FILTER_AGE_MIN,
      ageMax: ageMax ?? FILTER_AGE_MAX,
    };
    set({ filters, uid });
    persistFilters(filters, uid);
  },

  resetUser: () => {
    set({ uid: null, filters: defaultFilters, isOpen: false });
    persistFilters(defaultFilters, null);
  },
}));
