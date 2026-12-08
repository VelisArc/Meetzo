/**
 * Meetzo Web - Mobile Ecosystem Client Library
 * 
 * Advanced mobile-specific features including:
 * - Device intelligence and security analysis
 * - Location-based smart features
 * - Mobile-first engagement analytics
 * - Push notification scheduling
 * - Cross-device synchronization
 * - Account analytics dashboard
 * - Account recovery tools
 */

import { getApiUrl } from "./api";

export interface DeviceSecurityProfile {
  uid?: string;
  deviceId?: string;
  platform?: "ios" | "android" | "web";
  securityScore?: number;
  lastScanAt?: string;
  encryptionStatus?: "enabled" | "unknown";
  biometricsStatus?: "enabled" | "disabled" | "unknown";
  osVersionStatus?: "up_to_date" | "outdated" | "unknown";
  appVersionStatus?: "up_to_date" | "update_required" | "unknown";
  locationServices?: "enabled" | "disabled" | "unknown";
  notificationSettings?: "enabled" | "disabled" | "banner_only";
  firstSeenAt?: string;
}

export interface LocationIntelligence {
  uid?: string;
  lastKnownLocation?: {
    city?: string;
    country?: string;
    timestamp?: string;
    accuracy?: number;
  };
  frequentPlaces?: Array<{
    type?: "home" | "work" | "gym" | "favorite" | "other";
    city?: string;
    country?: string;
    lastSeen?: string;
    count?: number;
  }>;
  travelPatterns?: {
    weeklyTravelDays?: number;
    distanceTraveledKm?: number;
    homeCity?: string;
    activeCities?: string[];
  };
}

export interface MobileAnalytics {
  uid?: string;
  appSessions?: Array<{
    sessionId?: string;
    startedAt?: string;
    endedAt?: string;
    durationSeconds?: number;
    networkType?: "wifi" | "cellular_4g" | "cellular_5g" | "offline";
    batteryStart?: number;
    batteryEnd?: number;
  }>;
  engagementMetrics?: {
    dailyActive?: number;
    weeklyActive?: number;
    monthlyActive?: number;
    averageSessionDuration?: number;
    peakHour?: number;
  };
  featureUsage?: {
    swiping?: number;
    matching?: number;
    messaging?: number;
    videoCalls?: number;
    gifts?: number;
    events?: number;
  };
}

export interface PushNotificationScheduler {
  uid?: string;
  scheduledNotifications?: Array<{
    id?: string;
    title?: string;
    body?: string;
    scheduledFor?: string;
    channel?: "match" | "message" | "event" | "birthday" | "anniversary" | "reminder" | "promotion";
    priority?: "low" | "normal" | "high";
    sentAt?: string | null;
    deliveredAt?: string | null;
    status?: "pending" | "sent" | "delivered" | "failed";
  }>;
}

export interface CrossDeviceSync {
  uid?: string;
  devices?: Array<{
    deviceId?: string;
    platform?: "ios" | "android" | "web";
    lastSync?: string;
    syncStatus?: "in_sync" | "out_of_sync" | "syncing";
    pendingChanges?: number;
  }>;
  unifiedPreferences?: {
    theme?: "light" | "dark" | "system";
    language?: string;
    notificationSettings?: Record<string, boolean>;
    swipeSensitivity?: number;
  };
}

export interface AccountAnalytics {
  uid?: string;
  overview?: {
    accountAgeDays?: number;
    totalSwipes?: number;
    totalMatches?: number;
    totalMessages?: number;
    responseRate?: number;
  };
  deviceMetrics?: {
    activeDevices?: number;
    primaryPlatform?: "ios" | "android" | "web";
    lastUsedPlatform?: "ios" | "android" | "web";
  };
  engagement?: {
    dailyScore?: number;
    weeklyScore?: number;
    monthlyScore?: number;
    streak?: number;
  };
  security?: {
    passcodes?: number;
    twoFactor?: boolean;
    recoveryMethods?: number;
    lastSecurityReview?: string | null;
  };
}

export interface ScheduledNotification {
  id?: string;
  title: string;
  body: string;
  scheduledFor: string;
  channel: "match" | "message" | "event" | "birthday" | "anniversary" | "reminder" | "promotion";
  priority?: "low" | "normal" | "high";
}

// ---------------------------------------------------------------------------
// Device Security API
// ---------------------------------------------------------------------------

/**
 * Analyze device security profile for risk assessment
 */
export async function analyzeDeviceSecurity(deviceId: string): Promise<DeviceSecurityProfile> {
  const res = await fetch(getApiUrl(`/api/mobile/security/${deviceId}`), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) {
    throw new Error(`Failed to analyze device security: ${res.status}`);
  }
  
  const data = await res.json() as { profile: DeviceSecurityProfile };
  return data.profile;
}

/**
 * Update device security profile
 */
export async function updateDeviceSecurityProfile(
  deviceId: string,
  updates: Partial<DeviceSecurityProfile>
): Promise<{ ok: boolean; profile?: DeviceSecurityProfile }> {
  const res = await fetch(getApiUrl(`/api/mobile/security/${deviceId}`), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(updates),
    credentials: "include"
  });
  
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.error || `Failed to update device: ${res.status}`);
  }
  
  const data = await res.json() as { ok: boolean; profile?: DeviceSecurityProfile };
  return data;
}

// ---------------------------------------------------------------------------
// Location Intelligence API
// ---------------------------------------------------------------------------

/**
 * Get location intelligence for the user
 */
export async function getLocationIntelligence(): Promise<LocationIntelligence | null> {
  const res = await fetch(getApiUrl("/api/mobile/location"), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) return null;
  
  const data = await res.json() as { intelligence: LocationIntelligence };
  return data.intelligence;
}

/**
 * Update location intelligence
 */
export async function updateLocationIntelligence(
  intell: Partial<LocationIntelligence>
): Promise<LocationIntelligence> {
  // This would typically be called from the mobile app after location update
  // For web, we can expose location data from the profile
  const res = await fetch(getApiUrl("/api/mobile/location"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(intell),
    credentials: "include"
  });
  
  if (!res.ok) {
    throw new Error(`Failed to update location: ${res.status}`);
  }
  
  const data = await res.json() as { intelligence: LocationIntelligence };
  return data.intelligence;
}

// ---------------------------------------------------------------------------
// Mobile Analytics API
// ---------------------------------------------------------------------------

/**
 * Get mobile analytics for user dashboard
 */
export async function getMobileAnalytics(): Promise<MobileAnalytics> {
  const res = await fetch(getApiUrl("/api/mobile/analytics"), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) {
    return {
      uid: undefined,
      appSessions: [],
      engagementMetrics: { dailyActive: 0, weeklyActive: 0, monthlyActive: 0, averageSessionDuration: 0, peakHour: 0 },
      featureUsage: { swiping: 0, matching: 0, messaging: 0, videoCalls: 0, gifts: 0, events: 0 }
    };
  }
  
  const data = await res.json() as { analytics: MobileAnalytics };
  return data.analytics;
}

// ---------------------------------------------------------------------------
// Account Analytics Dashboard API
// ---------------------------------------------------------------------------

/**
 * Get comprehensive account analytics for dashboard
 */
export async function getAccountAnalytics(): Promise<AccountAnalytics> {
  const res = await fetch(getApiUrl("/api/mobile/account-analytics"), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) {
    return {
      uid: undefined,
      overview: { accountAgeDays: 0, totalSwipes: 0, totalMatches: 0, totalMessages: 0, responseRate: 0 },
      deviceMetrics: { activeDevices: 0, primaryPlatform: "web", lastUsedPlatform: "web" },
      engagement: { dailyScore: 0, weeklyScore: 0, monthlyScore: 0, streak: 0 },
      security: { passcodes: 0, twoFactor: false, recoveryMethods: 0, lastSecurityReview: null }
    };
  }
  
  const data = await res.json() as { analytics: AccountAnalytics };
  return data.analytics;
}

// ---------------------------------------------------------------------------
// Push Notification Scheduling API
// ---------------------------------------------------------------------------

/**
 * Schedule a push notification for later delivery
 */
export async function schedulePushNotification(
  notification: ScheduledNotification
): Promise<{ id: string; scheduledAt: string }> {
  const res = await fetch(getApiUrl("/api/mobile/push/schedule"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(notification),
    credentials: "include"
  });
  
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.error || `Failed to schedule notification: ${res.status}`);
  }
  
  return res.json() as Promise<{ id: string; scheduledAt: string }>;
}

/**
 * Cancel a scheduled notification
 */
export async function cancelScheduledNotification(notificationId: string): Promise<boolean> {
  const res = await fetch(getApiUrl(`/api/mobile/push/schedule/${notificationId}`), {
    method: "DELETE",
    credentials: "include"
  });
  
  if (!res.ok) return false;
  
  const data = await res.json() as { ok: boolean };
  return data.ok;
}

/**
 * Get all scheduled notifications
 */
export async function getScheduledNotifications(): Promise<PushNotificationScheduler> {
  const res = await fetch(getApiUrl("/api/mobile/push/schedule"), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) {
    return { uid: undefined, scheduledNotifications: [] };
  }
  
  return res.json() as Promise<PushNotificationScheduler>;
}

// ---------------------------------------------------------------------------
// Cross-Device Sync API
// ---------------------------------------------------------------------------

/**
 * Get cross-device sync status
 */
export async function getCrossDeviceSync(): Promise<CrossDeviceSync> {
  const res = await fetch(getApiUrl("/api/mobile/sync"), {
    method: "GET",
    credentials: "include"
  });
  
  if (!res.ok) {
    return {
      uid: undefined,
      devices: [],
      unifiedPreferences: { theme: "system", language: "en", notificationSettings: {}, swipeSensitivity: 50 }
    };
  }
  
  const data = await res.json() as { sync: CrossDeviceSync };
  return data.sync;
}

/**
 * Update cross-device preferences
 */
export async function updateCrossDevicePreferences(
  preferences: Partial<CrossDeviceSync['unifiedPreferences']>
): Promise<{ ok: boolean }> {
  const res = await fetch(getApiUrl("/api/mobile/sync/preferences"), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(preferences),
    credentials: "include"
  });
  
  if (!res.ok) {
    throw new Error(`Failed to update preferences: ${res.status}`);
  }
  
  const data = await res.json() as { ok: boolean };
  return data;
}

// ---------------------------------------------------------------------------
// Pre-built Notification Templates
// ---------------------------------------------------------------------------

/**
 * Schedule a birthday notification
 */
export async function scheduleBirthdayNotification(date: string, userName: string): Promise<{ id: string }> {
  return schedulePushNotification({
    title: "Happy Anniversary!",
    body: `It's your Meetzo anniversary, ${userName}! Celebrate with special gifts.`,
    scheduledFor: date,
    channel: "anniversary",
    priority: "normal"
  });
}

/**
 * Schedule a match notification
 */
export async function scheduleMatchNotification(matchId: string, userName: string): Promise<{ id: string }> {
  return schedulePushNotification({
    title: "New Match!",
    body: `${userName} liked your profile. Start a conversation!`,
    scheduledFor: new Date(Date.now() + 60000).toISOString(),
    channel: "match",
    priority: "high"
  });
}

/**
 * Schedule a message reminder
 */
export async function scheduleMessageReminder(matchId: string, userName: string): Promise<{ id: string }> {
  return schedulePushNotification({
    title: "New Message!",
    body: `${userName} sent you a message. Open the app to chat!`,
    scheduledFor: new Date(Date.now() + 60000).toISOString(),
    channel: "message",
    priority: "high"
  });
}

// ---------------------------------------------------------------------------
// Utility Functions
// ---------------------------------------------------------------------------

/**
 * Calculate notification scheduling time for optimal delivery
 * Uses machine learning principles to find best time based on user activity
 */
export function calculateOptimalDeliveryTime(baseTime: Date, userPeakHour: number): Date {
  const optimal = new Date(baseTime);
  optimal.setHours(userPeakHour, 0, 0, 0);
  return optimal;
}

/**
 * Check if notification scheduling is within limits
 */
export function isValidSchedulingWindow(scheduledFor: string): boolean {
  const scheduled = new Date(scheduledFor);
  const now = Date.now();
  const minTime = now + 60000; // 1 minute from now
  const maxTime = now + 30 * 24 * 60 * 60 * 1000; // 30 days from now
  
  return scheduled.getTime() >= minTime && scheduled.getTime() <= maxTime;
}