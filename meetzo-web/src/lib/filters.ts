"use client";

import { create } from "zustand";

// The filter sheet narrows the deck for the current session. It deliberately
// holds NOTHING that the profile already owns: "Looking for" (gender) and the
// age range are profile fields, required before an account goes live and edited
// on the profile page. The API reads them from the account on every discover
// request (see buildDiscoverFilters in meetzo-server), so the deck cannot drift
// away from the profile, a profile edit reaches the deck on the next fetch, and
// the sheet no longer presents two controls for one decision.

export interface FilterState {
  distance: number;
  anywhere: boolean;
  /** Country is the default local discovery target; GPS radius is opt-in. */
  locationTarget: "country" | "location";
  country: string;
  countries: string[];
  verifiedOnly: boolean;
  activeRecently: boolean;
  heightMin: number;
  heightMax: number;
  interests: string[];
  preferences: string[];
}

export const defaultFilters: FilterState = {
  distance: 50,
  anywhere: true,
  locationTarget: "country",
  country: "",
  countries: [],
  verifiedOnly: false,
  activeRecently: false,
  heightMin: 140,
  heightMax: 210,
  interests: [],
  preferences: [],
};

export const FILTER_DISTANCE_MAX = 200;
export const FILTER_HEIGHT_MIN = 140;
export const FILTER_HEIGHT_MAX = 210;

/** Every control the sheet offers, counted the same way everywhere. */
export function getSelectedCountries(filters: Pick<FilterState, "country" | "countries">): string[] {
  const list = [
    ...(Array.isArray(filters.countries) ? filters.countries : []),
    ...(typeof filters.country === "string" && filters.country.trim() ? [filters.country.trim()] : []),
  ];
  return Array.from(new Set(list.map((c) => c.trim()).filter(Boolean))).slice(0, 20);
}

export function countActiveFilters(filters: FilterState): number {
  const radiusActive = !filters.anywhere && filters.locationTarget === "location";
  const countryList = getSelectedCountries(filters);
  const countryActive = (!filters.anywhere && filters.locationTarget === "country" && countryList.length > 0)
    || (filters.anywhere && countryList.length > 0);
  return [
    radiusActive || countryActive,
    Boolean(filters.verifiedOnly),
    Boolean(filters.activeRecently),
    filters.heightMin > FILTER_HEIGHT_MIN || filters.heightMax < FILTER_HEIGHT_MAX,
    (filters.interests || []).length > 0,
    (filters.preferences || []).length > 0,
  ].filter(Boolean).length;
}

function sanitizeFilters(raw: Partial<FilterState> | null | undefined): FilterState {
  const base: FilterState = { ...defaultFilters, ...(raw || {}) };
  const num = (v: unknown, fallback: number, min: number, max: number): number => {
    const n = typeof v === "number" && Number.isFinite(v) ? v : Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  };
  const heightMin = num(base.heightMin, defaultFilters.heightMin, FILTER_HEIGHT_MIN, FILTER_HEIGHT_MAX);
  const heightMax = num(base.heightMax, defaultFilters.heightMax, FILTER_HEIGHT_MIN, FILTER_HEIGHT_MAX);
  const locationTarget = base.locationTarget === "location" ? "location" : "country";
  const rawCountries = Array.isArray(base.countries)
    ? Array.from(new Set(base.countries.filter((c): c is string => typeof c === "string" && c.trim().length > 0).map((c) => c.trim()))).slice(0, 20)
    : [];
  const rawSingleCountry = typeof base.country === "string" ? base.country.trim() : "";
  const normalizedCountries = rawCountries.length > 0
    ? rawCountries
    : (rawSingleCountry ? [rawSingleCountry] : []);

  let anywhere = Boolean(base.anywhere);
  // If old global mode had targeted countries, or country mode had no country, normalize cleanly:
  // Global = default worldwide (no countries); Specific Country = !anywhere with >= 1 country.
  if (anywhere && normalizedCountries.length > 0) {
    anywhere = false;
  }
  if (!anywhere && locationTarget === "country" && normalizedCountries.length === 0) {
    anywhere = true;
  }

  return {
    distance: num(base.distance, defaultFilters.distance, 1, FILTER_DISTANCE_MAX),
    anywhere,
    locationTarget: !anywhere && locationTarget === "location" ? "location" : "country",
    country: !anywhere && locationTarget !== "location" && normalizedCountries.length === 1 ? normalizedCountries[0] : "",
    verifiedOnly: Boolean(base.verifiedOnly),
    activeRecently: Boolean(base.activeRecently),
    heightMin: Math.min(heightMin, heightMax),
    heightMax: Math.max(heightMin, heightMax),
    interests: Array.isArray(base.interests)
      ? Array.from(new Set(base.interests.filter((v): v is string => typeof v === "string" && v.trim().length > 0))).slice(0, 20)
      : [],
    preferences: Array.isArray(base.preferences) ? base.preferences : [],
    countries: !anywhere && locationTarget !== "location" ? normalizedCountries : [],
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
  /** Adopt this account's saved session narrowing, or start a clean one. */
  adoptSession: (uid: string) => void;
  /** Called once onboarding has written the profile: start with no narrowing. */
  startSession: (uid: string) => void;
  hydrate: () => void;
  resetUser: () => void;
}

// These filters are a *session* preference: they narrow the deck until the app
// is closed, then nothing is remembered — the profile's own values are what the
// API uses anyway. They used to live in localStorage, so a temporary narrowing
// survived every restart and permanently hid profiles: the report users made as
// "the temp filter never goes away".
const FILTERS_SESSION_KEY = "meetzo-filters";
const FILTERS_VERSION = 2;
// The same name was used in localStorage before this change; clearing it on
// every read is what heals an install that still carries the old copy.

function readStoredFilters(): { filters: FilterState; uid: string | null } | null {
  if (typeof window === "undefined") return null;
  try {
    window.localStorage.removeItem(FILTERS_SESSION_KEY);
    const raw = window.sessionStorage.getItem(FILTERS_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { filters?: unknown; uid?: unknown; v?: unknown };
    if (parsed?.v !== FILTERS_VERSION) return null;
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
    window.sessionStorage.setItem(FILTERS_SESSION_KEY, JSON.stringify({ v: FILTERS_VERSION, filters, uid }));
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

  adoptSession: (uid) => {
    const current = get();
    if (current.uid === uid) return;
    const stored = readStoredFilters();
    // Same browser tab, same account: a narrowing chosen earlier in this
    // session survives a reload. A fresh launch has none and starts clean.
    const filters = stored && stored.uid === uid ? stored.filters : defaultFilters;
    set({ filters, uid });
    persistFilters(filters, uid);
  },

  startSession: (uid) => {
    const filters = defaultFilters;
    set({ filters, uid });
    persistFilters(filters, uid);
  },

  resetUser: () => {
    set({ uid: null, filters: defaultFilters, isOpen: false });
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.removeItem(FILTERS_SESSION_KEY);
      } catch {
        // Storage blocked — memory reset above is enough.
      }
    }
  },
}));
