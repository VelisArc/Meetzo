"use client";

export type GpsErrorCode = "unsupported" | "permission" | "timeout" | "unavailable" | "low_accuracy";

export class GpsError extends Error {
  code: GpsErrorCode;
  accuracy: number | null;
  constructor(code: GpsErrorCode, message: string, accuracy: number | null = null) {
    super(message);
    this.name = "GpsError";
    this.code = code;
    this.accuracy = accuracy;
  }
}

export interface GpsFix {
  latitude: number;
  longitude: number;
  accuracy: number;
  timestamp: number;
}

export interface GeoAddress {
  city?: string;
  country?: string;
  state?: string;
  displayName?: string;
}

// Strictly limit max location accuracy to 1000m (1 km).
// Any fix > 1000m (e.g. coarse 50-100km IP estimates) will be rejected
// or refined until high precision GPS lock is achieved.
const MAX_ACCURACY_METERS = 1000;
const PINPOINT_ACCURACY_METERS = 100; // <= 100m is high precision GPS lock

export function gpsSupported(): boolean {
  return typeof navigator !== "undefined" && "geolocation" in navigator;
}

export function formatAccuracy(meters: number): string {
  if (meters >= 1000) {
    const km = meters / 1000;
    return `${km >= 10 ? Math.round(km) : km.toFixed(1)} km`;
  }
  return `${Math.round(meters)} m`;
}

/**
 * Captures fresh, high-precision GPS position with maximum 1km accuracy limit.
 * Uses maximumAge: 0 to bypass stale/coarse IP caches and force real hardware GPS.
 */
export function getAccuratePosition(timeoutMs = 20000): Promise<GpsFix> {
  return new Promise((resolve, reject) => {
    if (!gpsSupported()) {
      reject(new GpsError("unsupported", "Geolocation API not available"));
      return;
    }

    let bestFix: GpsFix | null = null;
    let lastErrorCode: "permission" | "timeout" | "unavailable" | null = null;
    let settled = false;
    let watchId: number | null = null;
    let deadline: ReturnType<typeof setTimeout> | null = null;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (watchId != null) {
        try { navigator.geolocation.clearWatch(watchId); } catch { /* ignore */ }
      }
      if (deadline) clearTimeout(deadline);
      fn();
    };

    const recordFix = (pos: GeolocationPosition) => {
      lastErrorCode = null;
      const acc = Math.round(pos.coords.accuracy || 0);
      const fix: GpsFix = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: acc,
        timestamp: pos.timestamp,
      };

      if (!bestFix || fix.accuracy < bestFix.accuracy) {
        bestFix = fix;
      }

      // If we achieve pinpoint accuracy (<= 100m), resolve immediately
      if (fix.accuracy <= PINPOINT_ACCURACY_METERS) {
        settle(() => resolve(fix));
      }
    };

    const finishWithBestFix = () => {
      settle(() => {
        if (bestFix && bestFix.accuracy <= MAX_ACCURACY_METERS) {
          resolve(bestFix);
        } else if (bestFix) {
          // Accuracy is worse than 1km (e.g. 5km, 50km, 100km IP estimate)
          reject(new GpsError("low_accuracy", `Location accuracy too low (${formatAccuracy(bestFix.accuracy)}). Maximum 1km precision required. Please enable device GPS.`, bestFix.accuracy));
        } else if (lastErrorCode === "permission") {
          reject(new GpsError("permission", "Location permission denied"));
        } else if (lastErrorCode === "unavailable") {
          reject(new GpsError("unavailable", "Location unavailable on this device"));
        } else {
          reject(new GpsError("timeout", "No high-accuracy GPS fix received in time"));
        }
      });
    };

    const geoOptions: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: 0, // Force fresh real-time satellite/Wi-Fi fix; never use coarse cached IP
      timeout: Math.max(8000, Math.min(timeoutMs, 15000)),
    };

    // 1. Single-shot immediate request
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        recordFix(pos);
        if (pos.coords.accuracy <= MAX_ACCURACY_METERS && !watchId) {
          // If within 1km, wait up to 3s for watchPosition to refine to pinpoint
          setTimeout(() => {
            if (!settled && bestFix && bestFix.accuracy <= MAX_ACCURACY_METERS) {
              settle(() => resolve(bestFix!));
            }
          }, 3000);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          lastErrorCode = "permission";
          settle(() => reject(new GpsError("permission", "Location permission denied")));
          return;
        }
        if (err.code === err.POSITION_UNAVAILABLE) lastErrorCode = "unavailable";
        else lastErrorCode = "timeout";
      },
      geoOptions
    );

    // 2. Continuous watch to allow GPS chip to refine coordinates
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => { recordFix(pos); },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            lastErrorCode = "permission";
            settle(() => reject(new GpsError("permission", "Location permission denied")));
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            lastErrorCode = "unavailable";
          }
        },
        geoOptions
      );
    } catch {
      // watchPosition unsupported
    }

    deadline = setTimeout(finishWithBestFix, timeoutMs);
  });
}

/**
 * Reverse geocodes latitude/longitude to city, locality, and country
 */
export async function reverseGeocode(lat: number, lng: number): Promise<GeoAddress | null> {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=en`, {
      headers: { "Accept": "application/json" },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      address?: {
        city?: string;
        town?: string;
        village?: string;
        suburb?: string;
        county?: string;
        state?: string;
        country?: string;
      };
      display_name?: string;
    };
    const addr = data.address || {};
    const city = addr.city || addr.town || addr.village || addr.suburb || addr.county || "";
    const country = addr.country || "";
    const state = addr.state || "";
    return { city, country, state, displayName: data.display_name };
  } catch {
    return null;
  }
}
