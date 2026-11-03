"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useAppStore } from "@/lib/store";
import { useFiltersStore } from "@/lib/filters";
import FilterSheet from "@/components/FilterSheet";
import type { FilterState } from "@/lib/filters";

export default function GlobalFilterSheet() {
  const { user } = useAuth();
  const { profile } = useAppStore();
  const { isOpen, filters, openFilters, closeFilters, applyFilters, seedFromProfile, hydrate, resetUser } = useFiltersStore();
  const userRef = useRef(user?.uid ?? null);

  // Apply persisted filter preferences after mount (client only, avoids
  // hydration mismatch — the store must not read localStorage during render).
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Open the filter sheet from anywhere in the app
  useEffect(() => {
    const handler = () => openFilters();
    window.addEventListener("open-filters", handler);
    return () => window.removeEventListener("open-filters", handler);
  }, [openFilters]);

  // Seed filters from the profile's primary "Looking for" preference —
  // the filter sheet only ever READS from the profile, never writes back.
  useEffect(() => {
    if (user?.uid !== userRef.current) {
      userRef.current = user?.uid ?? null;
      if (!user) {
        resetUser();
        return;
      }
    }
    if (user && profile) {
      seedFromProfile({
        uid: profile.uid,
        lookingFor: profile.lookingFor,
        ageMin: profile.ageMin,
        ageMax: profile.ageMax,
      });
    }
  }, [user, profile, seedFromProfile, resetUser]);

  const handleApply = (f: FilterState) => {
    // Filters are a SECONDARY, temporary search preference used while
    // browsing discovery. The profile's own "Looking for" (gender + age
    // range) is the PRIMARY setting, edited on the profile page — applying
    // filters never overwrites it.
    applyFilters(f);
  };

  return (
    <FilterSheet
      isOpen={isOpen}
      onClose={closeFilters}
      filters={filters}
      onApply={handleApply}
    />
  );
}
