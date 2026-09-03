"use client";

import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";

export type GpsErrorCode = "unsupported" | "permission" | "timeout" | "unavailable" | "low_accuracy" | "gps_off";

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
  if (Capacitor.isNativePlatform()) return true;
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
 * Supports both Native Android/iOS via Capacitor Geolocation and Web Geolocation API.
 * Accurately detects whether location permissions are granted and whether hardware GPS is turned ON.
 */
export async function getAccuratePosition(timeoutMs = 20000): Promise<GpsFix> {
  // 1. Native Capacitor (Android / iOS)
  if (Capacitor.isNativePlatform()) {
    try {
      // Step A: Check / Request Permissions
      let permStatus: { location: string; coarseLocation?: string };
      try {
        permStatus = await Geolocation.checkPermissions();
      } catch (checkErr: unknown) {
        const msg = String(checkErr instanceof Error ? checkErr.message : checkErr || "").toLowerCase();
        if (msg.includes("location services are not enabled") || msg.includes("disabled") || msg.includes("location service")) {
          throw new GpsError("gps_off", "Device GPS / Location is turned OFF. Please turn ON Location in your phone's notification bar or Settings.");
        }
        permStatus = { location: "prompt" };
      }

      if (permStatus.location !== "granted" && permStatus.coarseLocation !== "granted") {
        try {
          const req = await Geolocation.requestPermissions({ permissions: ["location", "coarseLocation"] });
          if (req.location === "denied" && req.coarseLocation === "denied") {
            throw new GpsError("permission", "Location permission denied. Please allow location permissions for Meetzo in your device settings.");
          }
        } catch (reqErr: unknown) {
          if (reqErr instanceof GpsError) throw reqErr;
          const msg = String(reqErr instanceof Error ? reqErr.message : reqErr || "").toLowerCase();
          if (msg.includes("location services are not enabled") || msg.includes("disabled") || msg.includes("location service")) {
            throw new GpsError("gps_off", "Device GPS / Location is turned OFF. Please turn ON Location in your phone's notification bar or Settings.");
          }
          if (msg.includes("denied")) {
            throw new GpsError("permission", "Location permission denied. Please allow location access in your device settings.");
          }
        }
      }

      // Step B: Fetch coordinates via native location provider
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      });

      const acc = Math.round(pos.coords.accuracy || 0);
      if (acc > MAX_ACCURACY_METERS) {
        throw new GpsError(
          "low_accuracy",
          `Location accuracy is too low (${formatAccuracy(acc)}). Please ensure device GPS is turned ON for high precision.`,
          acc
        );
      }

      return {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: acc,
        timestamp: pos.timestamp,
      };
    } catch (nativeErr: unknown) {
      if (nativeErr instanceof GpsError) throw nativeErr;
      const msg = String(nativeErr instanceof Error ? nativeErr.message : nativeErr || "").toLowerCase();
      if (msg.includes("location services are not enabled") || msg.includes("disabled") || msg.includes("location service")) {
        throw new GpsError("gps_off", "Device GPS / Location is turned OFF. Please turn ON Location in your phone's notification bar or Settings.");
      }
      if (msg.includes("denied") || msg.includes("permission")) {
        throw new GpsError("permission", "Location permission denied. Please allow location access in settings.");
      }
      if (msg.includes("timeout")) {
        throw new GpsError("timeout", "GPS signal timed out. Please check your GPS signal and try again.");
      }
      throw new GpsError("unavailable", nativeErr instanceof Error ? nativeErr.message : "Location unavailable on this device.");
    }
  }

  // 2. Web Browser Geolocation
  return new Promise((resolve, reject) => {
    if (!gpsSupported()) {
      reject(new GpsError("unsupported", "Geolocation API not available"));
      return;
    }

    let bestFix: GpsFix | null = null;
    let lastErrorCode: "permission" | "timeout" | "unavailable" | "gps_off" | null = null;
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

      // If pinpoint accuracy (<= 100m) is achieved, resolve immediately
      if (fix.accuracy <= PINPOINT_ACCURACY_METERS) {
        settle(() => resolve(fix));
      }
    };

    const finishWithBestFix = () => {
      settle(() => {
        if (bestFix && bestFix.accuracy <= MAX_ACCURACY_METERS) {
          resolve(bestFix);
        } else if (bestFix) {
          reject(new GpsError("low_accuracy", `Location accuracy too low (${formatAccuracy(bestFix.accuracy)}). Maximum 1km precision required. Please turn ON device GPS.`, bestFix.accuracy));
        } else if (lastErrorCode === "permission") {
          reject(new GpsError("permission", "Location permission denied. Please allow location access in your browser."));
        } else if (lastErrorCode === "gps_off" || lastErrorCode === "unavailable") {
          reject(new GpsError("gps_off", "Device GPS / Location is unavailable. Please turn ON Location in your device settings."));
        } else {
          reject(new GpsError("timeout", "GPS signal timed out. Please check your GPS signal and try again."));
        }
      });
    };

    const geoOptions: PositionOptions = {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: Math.max(8000, Math.min(timeoutMs, 15000)),
    };

    // Single-shot immediate request
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        recordFix(pos);
        if (pos.coords.accuracy <= MAX_ACCURACY_METERS && !watchId) {
          setTimeout(() => {
            if (!settled && bestFix && bestFix.accuracy <= MAX_ACCURACY_METERS) {
              settle(() => resolve(bestFix!));
            }
          }, 2500);
        }
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          lastErrorCode = "permission";
          settle(() => reject(new GpsError("permission", "Location permission denied. Please allow location access.")));
          return;
        }
        if (err.code === err.POSITION_UNAVAILABLE) {
          lastErrorCode = "gps_off";
        } else {
          lastErrorCode = "timeout";
        }
      },
      geoOptions
    );

    // Continuous watch to allow GPS hardware to refine fix
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => { recordFix(pos); },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            lastErrorCode = "permission";
            settle(() => reject(new GpsError("permission", "Location permission denied. Please allow location access.")));
          } else if (err.code === err.POSITION_UNAVAILABLE) {
            lastErrorCode = "gps_off";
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
 * Reverse geocodes latitude/longitude to city, locality, and country.
 * Uses BigDataCloud with OpenStreetMap Nominatim fallback.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<GeoAddress | null> {
  // Strategy 1: BigDataCloud Client API (fast, CORS-enabled, client-friendly)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        city?: string;
        locality?: string;
        countryName?: string;
        principalSubdivision?: string;
      };
      const city = data.city || data.locality || data.principalSubdivision || "";
      const country = data.countryName || "";
      const state = data.principalSubdivision || "";
      if (city || country) {
        return {
          city,
          country,
          state,
          displayName: [city, state, country].filter(Boolean).join(", "),
        };
      }
    }
  } catch {
    // Fallback to Nominatim
  }

  // Strategy 2: OpenStreetMap Nominatim
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&accept-language=en`,
      {
        headers: { Accept: "application/json" },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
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
