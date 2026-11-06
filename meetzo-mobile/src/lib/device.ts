"use client";

import { Capacitor } from "@capacitor/core";

/**
 * A stable, app-scoped install id.
 *
 * The referral trial has to tell one phone from another, including the case
 * where the same person signs in with several Gmail accounts. Android's
 * WebView keeps localStorage for the life of the installation, so a random id
 * generated once is enough for that; clearing app data or reinstalling makes a
 * new id, which is also when the account has to sign in again. The value is
 * sent as `x-meetzo-device-id` and the server only ever stores it alongside
 * fraud flags, never as a public profile field.
 */
const DEVICE_KEY = "meetzo.device.id";
let cached: string | null = null;

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // Older WebView: fall through to the manual form.
  }
  const bytes = new Uint8Array(16);
  try {
    crypto.getRandomValues(bytes);
  } catch {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function getDeviceId(): string {
  if (cached) return cached;
  if (typeof window === "undefined") return "";
  try {
    const stored = window.localStorage.getItem(DEVICE_KEY);
    if (stored && stored.length >= 8 && stored.length <= 128) {
      cached = stored;
      return cached;
    }
    const id = randomId();
    window.localStorage.setItem(DEVICE_KEY, id);
    cached = id;
    return id;
  } catch {
    // Storage blocked: still return a per-session id so the request is not
    // anonymous, without pretending it is stable across restarts.
    cached = randomId();
    return cached;
  }
}

/** "android" | "ios" inside the shells, "web" everywhere else. The referral
 *  endpoints answer 404 for "web" on purpose. */
export function getClientPlatform(): "android" | "ios" | "web" {
  try {
    if (!Capacitor.isNativePlatform()) return "web";
    return Capacitor.getPlatform() === "ios" ? "ios" : "android";
  } catch {
    return "web";
  }
}
