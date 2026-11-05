"use client";

import { useSyncExternalStore } from "react";

// Distance is displayed in the unit the user picked in Settings. Before this
// existed the toggle only wrote localStorage that nothing read, so miles were
// a switch that changed nothing on screen.
export type DistanceUnit = "km" | "mi";

export const DISTANCE_UNIT_KEY = "meetzo_distance_unit";
export const DISTANCE_UNIT_EVENT = "meetzo:distance-unit";

const KM_PER_MILE = 1.609344;

function isDistanceUnit(value: unknown): value is DistanceUnit {
  return value === "km" || value === "mi";
}

export function getDistanceUnit(): DistanceUnit {
  try {
    const stored = window.localStorage.getItem(DISTANCE_UNIT_KEY);
    if (isDistanceUnit(stored)) return stored;
  } catch {
    // Storage blocked — keep the default.
  }
  return "km";
}

export function setDistanceUnit(unit: DistanceUnit): void {
  try {
    window.localStorage.setItem(DISTANCE_UNIT_KEY, unit);
  } catch {
    // Best-effort preference; the live components still update below.
  }
  window.dispatchEvent(new CustomEvent(DISTANCE_UNIT_EVENT, { detail: unit }));
}

function subscribe(onChange: () => void): () => void {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === DISTANCE_UNIT_KEY) onChange();
  };
  window.addEventListener(DISTANCE_UNIT_EVENT, onChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(DISTANCE_UNIT_EVENT, onChange);
    window.removeEventListener("storage", handleStorage);
  };
}

/** Re-renders the caller when the unit changes in Settings, in another tab or on another screen. */
export function useDistanceUnit(): DistanceUnit {
  return useSyncExternalStore(subscribe, getDistanceUnit, () => "km");
}

export function distanceValue(km: number, unit: DistanceUnit): number {
  return unit === "mi" ? km / KM_PER_MILE : km;
}

/** "12 km" / "7.5 mi" — one decimal only when it adds information. */
export function formatDistance(km: number, unit: DistanceUnit): string {
  const value = distanceValue(km, unit);
  const rounded = value >= 10 ? Math.round(value) : Math.round(value * 10) / 10;
  return `${rounded} ${unit}`;
}
