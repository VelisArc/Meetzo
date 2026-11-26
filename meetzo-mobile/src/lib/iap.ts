"use client";

/**
 * Native in-app purchases (Google Play / App Store) via RevenueCat.
 *
 * Digital goods sold inside the Android/iOS shell must use the store's own
 * billing, not Razorpay. The SDK is configured with the Firebase uid as the
 * RevenueCat app user id, so the existing `/api/billing/revenuecat/webhook`
 * can
 * grant premium server-side. Until the store keys and products are configured
 * the helpers report `unavailable`, and the premium page keeps its existing
 * web checkout.
 */

import { Capacitor } from "@capacitor/core";
import { Purchases } from "@revenuecat/purchases-capacitor";

export type NativeIapStatus = "purchased" | "cancelled" | "unavailable" | "error";

export interface NativeIapResult {
  status: NativeIapStatus;
  productId?: string;
  message?: string;
}

const ANDROID_KEY = process.env.NEXT_PUBLIC_REVENUECAT_ANDROID_KEY || "";
const IOS_KEY = process.env.NEXT_PUBLIC_REVENUECAT_IOS_KEY || "";

// The native SDK may only be `configure`d once per process. Account switches
// must go through `logIn`/`logOut`; calling configure again with a different
// uid leaves purchases attributed to the first account.
let sdkConfigured = false;
let activeUid: string | null = null;
// Serialize configure/logIn calls: AuthProvider and the premium page can both
// kick off configuration while auth is still resolving. Without a queue the
// second call would see `sdkConfigured === false` and configure twice, which
// throws or leaves purchases attributed to the wrong account.
let iapQueue: Promise<unknown> = Promise.resolve();

export function isNativeStore(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function storeKey(): string {
  if (!isNativeStore()) return "";
  return Capacitor.getPlatform() === "ios" ? IOS_KEY : ANDROID_KEY;
}

/** True when running inside the app shell with a store key compiled in. */
export function isNativeIapConfigured(): boolean {
  return Boolean(storeKey());
}

async function configureOnce(uid: string, apiKey: string): Promise<boolean> {
  if (sdkConfigured && activeUid === uid) return true;
  try {
    if (!sdkConfigured) {
      await Purchases.configure({ apiKey, appUserID: uid });
      sdkConfigured = true;
    } else {
      // Same process, different account: RevenueCat requires logIn instead of
      // a second configure. Anonymous → identified switches work the same way.
      await Purchases.logIn({ appUserID: uid });
    }
    activeUid = uid;
    // Flush any purchases completed while the app was offline.
    await Purchases.syncPurchases().catch(() => {});
    return true;
  } catch (err) {
    console.warn("[iap] configure failed:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Configures the SDK once per signed-in uid. Best-effort, never throws. */
export function configureNativeIap(uid: string): Promise<boolean> {
  const apiKey = storeKey();
  if (!apiKey || !uid) return Promise.resolve(false);
  // Queue behind any in-flight configuration so concurrent callers share the
  // same configure → logIn sequence instead of racing it.
  const run = iapQueue.then(() => configureOnce(uid, apiKey));
  iapQueue = run.catch(() => {});
  return run;
}

/**
 * Detaches the store identity on sign-out so the next account on a shared
 * device cannot inherit the previous user's purchases (or receive their
 * restored entitlements). Best-effort; the next login re-identifies.
 */
export function resetNativeIapUser(): Promise<void> {
  // Queue the logout so a configure that is still in flight cannot re-identify
  // the SDK as the signed-out user afterwards.
  const run = iapQueue.then(async () => {
    if (!sdkConfigured) return;
    try {
      await Purchases.logOut();
    } catch {
      // Not signed in to RevenueCat / already anonymous — nothing to clear.
    }
    activeUid = null;
  });
  iapQueue = run.catch(() => {});
  return run;
}

/** RevenueCat product identifiers are the same plan ids used everywhere else. */
export async function purchaseNativePlan(planId: string): Promise<NativeIapResult> {
  if (!isNativeIapConfigured()) return { status: "unavailable" };
  try {
    const offerings = await Purchases.getOfferings();
    // Packs may live in a different offering than the subscription page, so
    // search every offering instead of only the current one.
    const seen = new Set<string>();
    const packages = [
      ...Object.values(offerings.all ?? {}).flatMap((offering) => offering?.availablePackages ?? []),
      ...(offerings.current?.availablePackages ?? []),
    ].filter((pkg) => {
      if (seen.has(pkg.identifier)) return false;
      seen.add(pkg.identifier);
      return true;
    });
    const match = packages.find((pkg) => pkg.product.identifier === planId);
    if (!match) {
      // No English string here on purpose: "not in the store yet" is the
      // caller's message to localise, and an untranslated one would be shown
      // to 19 of the 20 locales.
      return { status: "unavailable" };
    }
    const result = await Purchases.purchasePackage({ aPackage: match });
    return { status: "purchased", productId: result.productIdentifier };
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code?: unknown }).code)
        : "";
    const cancelled =
      (err && typeof err === "object" && "userCancelled" in err && Boolean((err as { userCancelled?: unknown }).userCancelled)) ||
      code === "1"; // PURCHASE_CANCELLED_ERROR
    if (cancelled) return { status: "cancelled" };
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Store purchase failed.",
    };
  }
}

/** Restores purchases and lets the webhook re-assert the entitlement. */
export async function restoreNativePurchases(): Promise<NativeIapResult> {
  if (!isNativeIapConfigured()) return { status: "unavailable" };
  try {
    const result = await Purchases.restorePurchases();
    // restorePurchases() resolves even when the account owns nothing, so the
    // caller cannot treat settlement as success — inspect what actually came
    // back and report "nothing found" honestly.
    const info = result?.customerInfo;
    const activeCount = info?.entitlements?.active
      ? Object.keys(info.entitlements.active).length
      : 0;
    const purchasedCount = Array.isArray(info?.allPurchasedProductIdentifiers)
      ? info.allPurchasedProductIdentifiers.length
      : 0;
    if (activeCount > 0 || purchasedCount > 0) return { status: "purchased" };
    return { status: "unavailable", message: "No previous purchases were found on this account." };
  } catch (err) {
    return {
      status: "error",
      message: err instanceof Error ? err.message : "Restore failed.",
    };
  }
}

/** The package name Play's subscription page needs; read from the native app
 *  when possible so a renamed applicationId cannot strand this link. */
const PLAY_PACKAGE = "online.meetzo.app";

/**
 * Opens the store's own subscription page — where Play puts the real
 * "Cancel subscription" button.
 *
 * Google requires that a paying user can review and cancel a subscription from
 * inside the app, and the app is not allowed to build its own cancel flow for
 * Play-billed items: the billing relationship belongs to the store. So this
 * hands the user to Play (iOS: App Store subscriptions). Returns false when the
 * in-app browser could not open, and the caller shows nothing rather than a
 * dead button.
 */
export async function openStoreSubscriptionManagement(): Promise<boolean> {
  if (!isNativeStore()) return false;
  const ios = Capacitor.getPlatform() === "ios";
  let url = ios
    ? "https://apps.apple.com/account/subscriptions"
    : `https://play.google.com/store/account/subscriptions?package=${PLAY_PACKAGE}`;
  if (!ios) {
    try {
      const { App } = await import("@capacitor/app");
      const info = await App.getInfo();
      // Capacitor's AppInfo calls the package `id` (not applicationId, which is
      // the Gradle name for the same string).
      if (info?.id) {
        url = `https://play.google.com/store/account/subscriptions?package=${encodeURIComponent(info.id)}`;
      }
    } catch {
      /* keep the constant */
    }
  }
  try {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
    return true;
  } catch (err) {
    console.warn("[iap] could not open the store subscription page:", err instanceof Error ? err.message : err);
    return false;
  }
}
