"use client";

import type { UserProfile } from "@/types/profile";

const KEY_PREFIX = "meetzo_pending_profile_";

// Local backup of the completed onboarding details. Used so the onboarding
// popup never comes back on refresh even if the database save failed
// (e.g. schema migration not applied yet, temporary network issue).

export function savePendingProfile(uid: string, updates: Partial<UserProfile>): void {
  try {
    localStorage.setItem(KEY_PREFIX + uid, JSON.stringify(updates));
  } catch {
    // storage unavailable; ignore
  }
}

export function loadPendingProfile(uid: string): Partial<UserProfile> | null {
  try {
    const raw = localStorage.getItem(KEY_PREFIX + uid);
    if (!raw) return null;
    return JSON.parse(raw) as Partial<UserProfile>;
  } catch {
    return null;
  }
}

export function clearPendingProfile(uid: string): void {
  try {
    localStorage.removeItem(KEY_PREFIX + uid);
  } catch {
    // ignore
  }
}
