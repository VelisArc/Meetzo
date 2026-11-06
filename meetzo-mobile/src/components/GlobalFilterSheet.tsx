"use client";

import { useEffect, useRef } from "react";
import { useAuth } from "@/components/AuthProvider";
import { useFiltersStore } from "@/lib/filters";
import FilterSheet from "@/components/FilterSheet";
import type { FilterState } from "@/lib/filters";
import { useHardwareBack } from "@/lib/hardwareBack";

export default function GlobalFilterSheet() {
  const { user } = useAuth();
  const { isOpen, filters, openFilters, closeFilters, applyFilters, adoptSession, hydrate, resetUser } = useFiltersStore();
  const userRef = useRef(user?.uid ?? null);
  useHardwareBack(isOpen, closeFilters);

  // Apply the saved session narrowing after mount (client only — the store must
  // not touch storage during render, or the first paint mismatches).
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  // Open the filter sheet from anywhere in the app
  useEffect(() => {
    const handler = () => openFilters();
    window.addEventListener("open-filters", handler);
    return () => window.removeEventListener("open-filters", handler);
  }, [openFilters]);

  // The sheet no longer mirrors anything off the profile — "Looking for" and the
  // age range are profile fields that /api/discover reads off the account — so
  // the only account event it cares about is switching or clearing the session.
  useEffect(() => {
    if (user?.uid !== userRef.current) userRef.current = user?.uid ?? null;
    if (!user?.uid) {
      resetUser();
      return;
    }
    adoptSession(user.uid);
  }, [user, adoptSession, resetUser]);

  const handleApply = (f: FilterState) => {
    // Filters are a session preference for the current browsing run: distance,
    // countries, verified-only, activity, height, interests and preferences. Applying
    // them never touches the profile, and closing the app forgets them.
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
