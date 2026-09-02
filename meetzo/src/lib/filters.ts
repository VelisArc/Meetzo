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
  preferences: [],
};

export const FILTER_AGE_MIN = 18;
export const FILTER_AGE_MAX = 60;
export const FILTER_DISTANCE_MAX = 200;

const STORAGE_KEY = "meetzo_filters";

interface PersistedFilters {
  uid: string | null;
  filters: FilterState;
}

function loadPersisted(): PersistedFilters | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedFilters;
    if (!parsed || !parsed.filters) return null;
    return parsed;
  } catch {
    return null;
  }
}

function savePersisted(persisted: PersistedFilters) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // ignore
  }
}

// Sanitize incoming filter values: persisted/legacy data may contain strings,
// nulls, NaN or out-of-range numbers — all of which can crash the age/distance
// range sliders (NaN styles, invalid range values) or silently break queries.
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

// NOTE: never read localStorage at module init — it would make the first
// client render differ from the server render (hydration mismatch).
// Persisted values are applied after mount via hydrate().

export const useFiltersStore = create<FiltersStoreState>((set, get) => ({
  filters: defaultFilters,
  isOpen: false,
  uid: null,

  openFilters: () => set({ isOpen: true }),

  closeFilters: () => set({ isOpen: false }),

  hydrate: () => {
    const persisted = loadPersisted();
    if (persisted && persisted.filters) {
      set({ filters: sanitizeFilters(persisted.filters), uid: persisted.uid });
    }
  },

  applyFilters: (filters) => {
    const clean = sanitizeFilters(filters);
    set({ filters: clean, isOpen: false });
    savePersisted({ uid: get().uid, filters: clean });
  },

  setFilter: (key, value) => {
    const newFilters = sanitizeFilters({ ...get().filters, [key]: value });
    set({ filters: newFilters });
    savePersisted({ uid: get().uid, filters: newFilters });
  },

  // Called when onboarding completes: the "looking for" + age range chosen
  // during signup becomes the saved default preference (until updated).
  seedFromProfile: (profile) => {
    if (!profile || !profile.uid) return;
    // Bail out when the profile carries no real target data — otherwise a
    // not-yet-loaded profile (all nulls) would wipe out saved preferences.
    if (!profile.lookingFor && !profile.ageMin && !profile.ageMax) return;
    const persisted = loadPersisted();
    const hasPersisted = persisted && persisted.uid === profile.uid && persisted.filters;
    if (hasPersisted) {
      // If the persisted values are still the untouched defaults but the
      // profile carries a real target age, the profile wins (removes any
      // stale fake default).
      const isPlainDefault =
        persisted.filters.gender === "everyone" &&
        persisted.filters.ageMin === defaultFilters.ageMin &&
        persisted.filters.ageMax === defaultFilters.ageMax;
      const profileHasRealTarget =
        (profile.ageMin && profile.ageMin > defaultFilters.ageMin) ||
        (profile.ageMax && profile.ageMax < defaultFilters.ageMax) ||
        (profile.lookingFor && profile.lookingFor !== "everyone");
      if (isPlainDefault && profileHasRealTarget) {
        const seeded: FilterState = sanitizeFilters({
          ...persisted.filters,
          gender: profile.lookingFor || persisted.filters.gender,
          ageMin: profile.ageMin ?? persisted.filters.ageMin,
          ageMax: profile.ageMax ?? persisted.filters.ageMax,
        });
        set({ uid: profile.uid, filters: seeded });
        savePersisted({ uid: profile.uid, filters: seeded });
      } else {
        set({ uid: profile.uid, filters: sanitizeFilters(persisted.filters) });
      }
      return;
    }
    const seeded: FilterState = sanitizeFilters({
      ...defaultFilters,
      gender: profile.lookingFor || "everyone",
      ageMin: profile.ageMin ?? defaultFilters.ageMin,
      ageMax: profile.ageMax ?? defaultFilters.ageMax,
    });
    set({ uid: profile.uid, filters: seeded });
    savePersisted({ uid: profile.uid, filters: seeded });
  },

  // Unconditional: always overwrites the saved filter with what was chosen at
  // onboarding, using the real uid. No heuristic, no race with persisted data.
  setOnboardingFilters: (uid, lookingFor, ageMin, ageMax) => {
    const seeded: FilterState = sanitizeFilters({
      ...defaultFilters,
      gender: (lookingFor || "everyone") as GenderFilter,
      ageMin: ageMin ?? defaultFilters.ageMin,
      ageMax: ageMax ?? defaultFilters.ageMax,
    });
    set({ uid, filters: seeded });
    savePersisted({ uid, filters: seeded });
  },

  resetUser: () => {
    set({ uid: null, filters: defaultFilters, isOpen: false });
  },
}));
