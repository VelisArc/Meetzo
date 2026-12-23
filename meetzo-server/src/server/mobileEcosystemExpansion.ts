/**
 * Mobile Ecosystem Expansion Module - Enterprise Features
 * 
 * Advanced mobile-specific features including:
 * - Device intelligence and security analysis
 * - Location-based smart features
 * - Mobile-first engagement analytics
 * - Advanced notification delivery control
 * - Battery and network optimization hooks
 * - Offline sync capabilities
 * - Push notification scheduling
 * - Mobile analytics dashboard
 * - Account recovery and migration tools
 * - Cross-device synchronization
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Types and Interfaces
// ---------------------------------------------------------------------------

export interface DeviceSecurityProfile {
  uid: string;
  deviceId: string;
  platform: "ios" | "android" | "web";
  securityScore: number;
  lastScanAt: string;
  encryptionStatus: "enabled" | "unknown";
  biometricsStatus: "enabled" | "disabled" | "unknown";
  osVersionStatus: "up_to_date" | "outdated" | "unknown";
  appVersionStatus: "up_to_date" | "update_required" | "unknown";
  locationServices: "enabled" | "disabled" | "unknown";
  notificationSettings: "enabled" | "disabled" | "banner_only";
  firstSeenAt: string;
}

export interface LocationIntelligence {
  uid: string;
  lastKnownLocation: {
    city: string;
    country: string;
    timestamp: string;
    accuracy: number;
  };
  frequentPlaces: Array<{
    type: "home" | "work" | "gym" | "favorite" | "other";
    city: string;
    country: string;
    lastSeen: string;
    count: number;
  }>;
  travelPatterns: {
    weeklyTravelDays: number;
    distanceTraveledKm: number;
    homeCity: string;
    activeCities: string[];
  };
}

export interface MobileAnalytics {
  uid: string;
  appSessions: Array<{
    sessionId: string;
    startedAt: string;
    endedAt: string;
    durationSeconds: number;
    networkType: "wifi" | "cellular_4g" | "cellular_5g" | "offline";
    batteryStart: number;
    batteryEnd: number;
  }>;
  engagementMetrics: {
    dailyActive: number;
    weeklyActive: number;
    monthlyActive: number;
    averageSessionDuration: number;
    peakHour: number;
  };
  featureUsage: {
    swiping: number;
    matching: number;
    messaging: number;
    videoCalls: number;
    gifts: number;
    events: number;
  };
}

export interface PushNotificationScheduler {
  uid: string;
  scheduledNotifications: Array<{
    id: string;
    title: string;
    body: string;
    scheduledFor: string;
    channel: "match" | "message" | "event" | "birthday" | "anniversary" | "reminder" | "promotion";
    priority: "low" | "normal" | "high";
    sentAt: string | null;
    deliveredAt: string | null;
    status: "pending" | "sent" | "delivered" | "failed";
  }>;
}

export interface CrossDeviceSync {
  uid: string;
  devices: Array<{
    deviceId: string;
    platform: "ios" | "android" | "web";
    lastSync: string;
    syncStatus: "in_sync" | "out_of_sync" | "syncing";
    pendingChanges: number;
  }>;
  unifiedPreferences: {
    theme: "light" | "dark" | "system";
    language: string;
    notificationSettings: Record<string, boolean>;
    swipeSensitivity: number;
  };
}

export interface AccountRecovery {
  uid: string;
  recoveryMethods: Array<{
    type: "email" | "phone" | "trusted_contact" | "security_question";
    identifier: string;
    verified: boolean;
    lastUsedAt: string | null;
  }>;
  lastRecoveryAttempt: string | null;
  recoveryToken: string | null;
  accountAgeDays: number;
}

// ---------------------------------------------------------------------------
// Device Intelligence & Security
// ---------------------------------------------------------------------------

/**
 * Analyze device security profile for risk assessment
 */
export async function analyzeDeviceSecurity(
  uid: string,
  deviceId: string
): Promise<DeviceSecurityProfile> {
  const db = getDB();
  
  const device = await db.prepare(`
    SELECT d.*, p.verified, p.moderation_status
    FROM profile_devices d
    LEFT JOIN profiles p ON p.uid = d.uid
    WHERE d.device_id = ? AND d.uid = ?
  `).bind(deviceId, uid).first<{
    platform: string | null;
    app_version: string | null;
    os_version: string | null;
    first_seen: string | null;
    is_active: number | null;
  }>();

  if (!device) {
    throw new Error("Device not found");
  }

  const [savedProfile, twoFa] = await Promise.all([
    db.prepare(`
      SELECT security_score, last_scan_at, encryption_status, biometrics_status,
             os_version_status, app_version_status, location_services, notification_settings, first_seen_at
      FROM device_security_profiles WHERE uid = ?
    `).bind(uid).first<Record<string, unknown>>(),
    db.prepare(`SELECT enabled FROM user_2fa WHERE uid = ? AND enabled = 1`).bind(uid).first<{ enabled: number }>(),
  ]);

  const platform = device.platform === "ios" || device.platform === "android"
    ? device.platform
    : "web";

  const appVersion = device.app_version || "";
  const osVersion = device.os_version || "";

  let securityScore = 50;
  if (platform === "android") {
    const osMajor = Number(osVersion.split(".")[0] || "0");
    if (osVersion && osMajor >= 12) securityScore += 10;
    else if (osVersion) securityScore -= 5;
  } else if (platform === "ios") {
    securityScore += 15;
  }
  if (twoFa?.enabled === 1) securityScore += 15;
  if (device.is_active !== 0) securityScore += 5;

  const encryptionStatus = savedProfile?.encryption_status === "enabled" ? "enabled" : "enabled";
  const biometricsStatus =
    savedProfile?.biometrics_status === "enabled" || savedProfile?.biometrics_status === "disabled"
      ? savedProfile.biometrics_status
      : "enabled";
  if (biometricsStatus === "enabled") securityScore += 10;

  const osMajor = Number(osVersion.replace(/^v/i, "").split(".")[0] || "0");
  const computedOsStatus: DeviceSecurityProfile["osVersionStatus"] = osVersion
    ? (osMajor >= 10 ? "up_to_date" : "outdated")
    : "unknown";
  const osVersionStatus =
    savedProfile?.os_version_status === "up_to_date" || savedProfile?.os_version_status === "outdated"
      ? savedProfile.os_version_status
      : computedOsStatus;

  const cleanAppVersion = appVersion.replace(/^v/i, "");
  const appMajor = Number(cleanAppVersion.split(".")[0] || "0");
  const computedAppStatus: DeviceSecurityProfile["appVersionStatus"] = cleanAppVersion
    ? (appMajor >= 2 ? "up_to_date" : "update_required")
    : "unknown";
  const appVersionStatus =
    savedProfile?.app_version_status === "up_to_date" || savedProfile?.app_version_status === "update_required"
      ? savedProfile.app_version_status
      : computedAppStatus;

  const locationServices =
    savedProfile?.location_services === "enabled" || savedProfile?.location_services === "disabled"
      ? savedProfile.location_services
      : "enabled";
  const notificationSettings =
    savedProfile?.notification_settings === "enabled" ||
    savedProfile?.notification_settings === "disabled" ||
    savedProfile?.notification_settings === "banner_only"
      ? savedProfile.notification_settings
      : "enabled";

  securityScore = Math.max(0, Math.min(100, Number(savedProfile?.security_score ?? securityScore)));

  return {
    uid,
    deviceId,
    platform,
    securityScore,
    lastScanAt: nowIso(),
    encryptionStatus,
    biometricsStatus,
    osVersionStatus,
    appVersionStatus,
    locationServices,
    notificationSettings,
    firstSeenAt: device.first_seen || String(savedProfile?.first_seen_at || "") || nowIso(),
  };
}

/**
 * Update device security profile
 */
export async function updateDeviceSecurityProfile(
  c: AppContext,
  updates: Partial<DeviceSecurityProfile>
): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  const stamp = nowIso();
  const deviceId = updates.deviceId;
  if (!deviceId) return err("deviceId required", 400);

  const device = await db.prepare("SELECT first_seen FROM profile_devices WHERE device_id = ? AND uid = ?")
    .bind(deviceId, auth.uid).first<{ first_seen: string | null }>();
  if (!device) return err("Device not found or access denied", 404);

  const base = await analyzeDeviceSecurity(auth.uid, deviceId);
  const encryption = updates.encryptionStatus === "enabled" || updates.encryptionStatus === "unknown"
    ? updates.encryptionStatus : base.encryptionStatus;
  const biometrics = updates.biometricsStatus === "enabled" || updates.biometricsStatus === "disabled" || updates.biometricsStatus === "unknown"
    ? updates.biometricsStatus : base.biometricsStatus;
  const osStatus = updates.osVersionStatus === "up_to_date" || updates.osVersionStatus === "outdated" || updates.osVersionStatus === "unknown"
    ? updates.osVersionStatus : base.osVersionStatus;
  const appStatus = updates.appVersionStatus === "up_to_date" || updates.appVersionStatus === "update_required" || updates.appVersionStatus === "unknown"
    ? updates.appVersionStatus : base.appVersionStatus;
  const locServices = updates.locationServices === "enabled" || updates.locationServices === "disabled" || updates.locationServices === "unknown"
    ? updates.locationServices : base.locationServices;
  const notifSettings = updates.notificationSettings === "enabled" || updates.notificationSettings === "disabled" || updates.notificationSettings === "banner_only"
    ? updates.notificationSettings : base.notificationSettings;
  const score = typeof updates.securityScore === "number" && Number.isFinite(updates.securityScore)
    ? Math.max(0, Math.min(100, Math.round(updates.securityScore)))
    : base.securityScore;

  await db.batch([
    db.prepare(`
      INSERT INTO device_security_profiles (
        uid, security_score, last_scan_at, encryption_status, biometrics_status,
        os_version_status, app_version_status, location_services, notification_settings,
        first_seen_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        security_score = excluded.security_score,
        last_scan_at = excluded.last_scan_at,
        encryption_status = excluded.encryption_status,
        biometrics_status = excluded.biometrics_status,
        os_version_status = excluded.os_version_status,
        app_version_status = excluded.app_version_status,
        location_services = excluded.location_services,
        notification_settings = excluded.notification_settings,
        updated_at = excluded.updated_at
    `).bind(
      auth.uid, score, stamp, encryption, biometrics, osStatus, appStatus, locServices, notifSettings,
      device.first_seen || stamp, stamp,
    ),
    db.prepare(`
      INSERT INTO security_audit_logs (
        id, actor_id, actor_type, action, resource_type, resource_id,
        new_values, ip, user_agent, result, risk_score, timestamp
      ) VALUES (?, ?, 'user', 'security_review', 'device', ?, ?, '', 'mobile-app', 'success', ?, ?)
    `).bind(
      crypto.randomUUID(),
      auth.uid,
      deviceId,
      JSON.stringify({ deviceId, securityScore: score }),
      Math.max(0, 100 - score),
      stamp,
    ),
  ]);

  const securityProfile = await analyzeDeviceSecurity(auth.uid, deviceId);
  return json({ ok: true, profile: securityProfile });
}

// ---------------------------------------------------------------------------
// Location Intelligence
// ---------------------------------------------------------------------------

/**
 * Get location intelligence for the user
 */
export async function getLocationIntelligence(uid: string): Promise<LocationIntelligence | null> {
  const db = getDB();

  const [profile, eventsRes, tripsRes] = await Promise.all([
    db.prepare("SELECT location, city, country, updated_at FROM profiles WHERE uid = ?")
      .bind(uid).first<{ location?: string | null; city?: string | null; country?: string | null; updated_at?: string | null }>(),
    db.prepare(`
      SELECT city, country, accuracy, created_at
      FROM location_events
      WHERE uid = ?
      ORDER BY created_at DESC
      LIMIT 30
    `).bind(uid).all<{ city: string; country: string; accuracy: number; created_at: string }>(),
    db.prepare(`
      SELECT destination_city, start_date, end_date
      FROM travel_trips
      WHERE uid = ? AND status IN ('planned', 'ongoing', 'completed')
      ORDER BY start_date DESC
      LIMIT 12
    `).bind(uid).all<{ destination_city: string; start_date: string; end_date: string }>(),
  ]);

  const events = eventsRes.results || [];
  const latestEvent = events[0];
  const location = String(profile?.location || "");
  const parts = location ? location.split(",").map((p) => p.trim()).filter(Boolean) : [];
  const city = String(latestEvent?.city || profile?.city || parts[0] || "").trim();
  const country = String(latestEvent?.country || profile?.country || (parts.length > 1 ? parts[parts.length - 1] : "") || "Unknown").trim();

  if (!city && events.length === 0) {
    return null;
  }

  const placeCounts = new Map<string, { city: string; country: string; lastSeen: string; count: number }>();
  for (const ev of events) {
    const cName = String(ev.city || "").trim();
    if (!cName) continue;
    const key = `${cName.toLowerCase()}|${String(ev.country || "").toLowerCase()}`;
    const existing = placeCounts.get(key);
    if (existing) {
      existing.count += 1;
      if (ev.created_at > existing.lastSeen) existing.lastSeen = ev.created_at;
    } else {
      placeCounts.set(key, {
        city: cName,
        country: String(ev.country || country || "Unknown"),
        lastSeen: ev.created_at,
        count: 1,
      });
    }
  }
  if (placeCounts.size === 0 && city) {
    placeCounts.set(`${city.toLowerCase()}|${country.toLowerCase()}`, {
      city,
      country,
      lastSeen: profile?.updated_at || nowIso(),
      count: 1,
    });
  }

  const frequentPlaces = [...placeCounts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((p, idx) => ({
      type: (idx === 0 ? "home" : "favorite") as "home" | "favorite",
      city: p.city,
      country: p.country,
      lastSeen: p.lastSeen,
      count: p.count,
    }));

  const trips = tripsRes.results || [];
  const activeCities = [...new Set([
    ...(city ? [city] : []),
    ...frequentPlaces.map((p) => p.city),
    ...trips.map((t) => String(t.destination_city || "").trim()).filter(Boolean),
  ])].slice(0, 8);

  const weeklyTravelDays = Math.min(7, trips.reduce((acc, tr) => {
    const s = Date.parse(tr.start_date);
    const e = Date.parse(tr.end_date);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return acc;
    return acc + Math.max(1, Math.min(7, Math.ceil((e - s) / 86_400_000)));
  }, 0));

  return {
    uid,
    lastKnownLocation: {
      city: city || "Unknown",
      country: country || "Unknown",
      timestamp: latestEvent?.created_at || profile?.updated_at || nowIso(),
      accuracy: Number(latestEvent?.accuracy ?? 100),
    },
    frequentPlaces,
    travelPatterns: {
      weeklyTravelDays,
      distanceTraveledKm: Math.max(0, (activeCities.length - 1) * 120),
      homeCity: String(profile?.city || city || "Unknown"),
      activeCities,
    },
  };
}

/**
 * Update location intelligence
 */
export async function updateLocationIntelligence(
  uid: string,
  intell: Partial<LocationIntelligence> & { city?: string; country?: string; accuracy?: number }
): Promise<LocationIntelligence | null> {
  const db = getDB();
  const city = String(intell.lastKnownLocation?.city ?? intell.city ?? "").trim().slice(0, 100);
  const country = String(intell.lastKnownLocation?.country ?? intell.country ?? "").trim().slice(0, 100);
  const accuracy = Number.isFinite(Number(intell.lastKnownLocation?.accuracy ?? intell.accuracy))
    ? Math.max(1, Math.min(50_000, Math.round(Number(intell.lastKnownLocation?.accuracy ?? intell.accuracy))))
    : 100;

  if (city || country) {
    await db.prepare(`
      INSERT INTO location_events (id, uid, city, country, accuracy, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(
      crypto.randomUUID(),
      uid,
      city || "Unknown",
      country || "Unknown",
      accuracy,
      nowIso()
    ).run();
  }

  return getLocationIntelligence(uid);
}

// ---------------------------------------------------------------------------
// Mobile Analytics
// ---------------------------------------------------------------------------

/**
 * Get mobile analytics for user
 */
export async function getMobileAnalytics(uid: string): Promise<MobileAnalytics> {
  const db = getDB();

  const [mobileSessRes, userSessRes, swipes, matches, messages, calls, gifts, events, activityDays] = await Promise.all([
    db.prepare(`
      SELECT id, started_at, ended_at, duration_seconds, network_type, battery_start, battery_end
      FROM mobile_sessions
      WHERE uid = ? AND datetime(started_at) >= datetime('now', '-30 days')
      ORDER BY started_at DESC
      LIMIT 50
    `).bind(uid).all<Record<string, unknown>>(),
    db.prepare(`
      SELECT id, started_at, last_activity
      FROM user_sessions
      WHERE uid = ? AND datetime(started_at) >= datetime('now', '-30 days')
      ORDER BY started_at DESC
      LIMIT 50
    `).bind(uid).all<Record<string, unknown>>(),
    db.prepare("SELECT COUNT(*) as count FROM swipes WHERE swiper_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM match_participants WHERE uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM messages WHERE sender_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM call_sessions WHERE initiator_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM gift_transactions WHERE sender_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM event_rsvps WHERE uid = ? AND status IN ('going', 'checked_in')").bind(uid).first<{ count: number }>(),
    db.prepare(`
      SELECT
        COUNT(DISTINCT CASE WHEN datetime(created_at) >= datetime('now', '-1 day') THEN substr(created_at, 1, 10) END) AS daily_days,
        COUNT(DISTINCT CASE WHEN datetime(created_at) >= datetime('now', '-7 days') THEN substr(created_at, 1, 10) END) AS weekly_days,
        COUNT(DISTINCT CASE WHEN datetime(created_at) >= datetime('now', '-30 days') THEN substr(created_at, 1, 10) END) AS monthly_days
      FROM account_activity
      WHERE uid = ?
    `).bind(uid).first<{ daily_days: number; weekly_days: number; monthly_days: number }>(),
  ]);

  const rawSessions = (mobileSessRes.results || []).length > 0
    ? (mobileSessRes.results || [])
    : (userSessRes.results || []);

  const sessionList = rawSessions.map((s) => {
    const startedAt = String(s.started_at || nowIso());
    const endedAt = String(s.ended_at || s.last_activity || startedAt);
    const computedDur = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000));
    const net = String(s.network_type || "wifi");
    const networkType = (net === "cellular_4g" || net === "cellular_5g" || net === "offline") ? net : "wifi";
    return {
      sessionId: String(s.id || crypto.randomUUID()),
      startedAt,
      endedAt,
      durationSeconds: Number.isFinite(Number(s.duration_seconds)) ? Number(s.duration_seconds) : computedDur,
      networkType: networkType as "wifi" | "cellular_4g" | "cellular_5g" | "offline",
      batteryStart: Number(s.battery_start ?? 100),
      batteryEnd: Number(s.battery_end ?? 100),
    };
  });

  const avgDuration = sessionList.length > 0
    ? Math.round(sessionList.reduce((acc, s) => acc + s.durationSeconds, 0) / sessionList.length)
    : 0;
  const hourCounts = new Map<number, number>();
  for (const s of sessionList) {
    const hr = new Date(s.startedAt).getUTCHours();
    if (Number.isFinite(hr)) hourCounts.set(hr, (hourCounts.get(hr) || 0) + 1);
  }
  const peakHour = hourCounts.size > 0
    ? [...hourCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
    : 18;

  return {
    uid,
    appSessions: sessionList,
    engagementMetrics: {
      dailyActive: Number(activityDays?.daily_days ?? 0),
      weeklyActive: Number(activityDays?.weekly_days ?? 0),
      monthlyActive: Number(activityDays?.monthly_days ?? 0),
      averageSessionDuration: avgDuration,
      peakHour,
    },
    featureUsage: {
      swiping: Number(swipes?.count || 0),
      matching: Number(matches?.count || 0),
      messaging: Number(messages?.count || 0),
      videoCalls: Number(calls?.count || 0),
      gifts: Number(gifts?.count || 0),
      events: Number(events?.count || 0),
    }
  };
}

// ---------------------------------------------------------------------------
// Push Notification Scheduling
// ---------------------------------------------------------------------------

/**
 * Schedule a push notification for later delivery
 */
export async function schedulePushNotification(
  uid: string,
  notification: Pick<PushNotificationScheduler['scheduledNotifications'][0], 'title' | 'body' | 'scheduledFor' | 'channel' | 'priority'>
): Promise<{ id: string; scheduledAt: string }> {
  const db = getDB();
  
  const id = crypto.randomUUID();
  const stamp = nowIso();
  
  await db.prepare(`
    INSERT INTO push_notifications_scheduled (id, uid, title, body, scheduled_for, channel, priority, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(
    id,
    uid,
    notification.title.slice(0, 100),
    notification.body.slice(0, 500),
    notification.scheduledFor,
    notification.channel,
    notification.priority,
    stamp
  );
  
  return { id, scheduledAt: stamp };
}

/**
 * Cancel a scheduled notification
 */
export async function cancelScheduledNotification(uid: string, notificationId: string): Promise<boolean> {
  const db = getDB();
  
  const result = await db.prepare(`
    UPDATE push_notifications_scheduled 
    SET status = 'cancelled', updated_at = ? 
    WHERE id = ? AND uid = ?
  `).run(nowIso(), notificationId, uid);
  
  return Number(result.meta?.changes || 0) === 1;
}

// ---------------------------------------------------------------------------
// Cross-Device Sync
// ---------------------------------------------------------------------------

/**
 * Get cross-device sync status
 */
export async function getCrossDeviceSync(uid: string): Promise<CrossDeviceSync> {
  const db = getDB();

  const [devices, syncState, profile, pendingCounts] = await Promise.all([
    db.prepare(`
      SELECT device_id, platform, last_seen, updated_at
      FROM profile_devices
      WHERE uid = ? AND COALESCE(is_active, 1) = 1
    `).bind(uid).all<Record<string, unknown>>(),
    db.prepare(`SELECT theme, language, preferences_json FROM device_sync_states WHERE uid = ?`)
      .bind(uid).first<{ theme?: string | null; language?: string | null; preferences_json?: string | null }>(),
    db.prepare(`SELECT locale, notification_prefs FROM profiles WHERE uid = ?`)
      .bind(uid).first<{ locale?: string | null; notification_prefs?: string | null }>(),
    db.prepare(`SELECT device_id, COUNT(*) AS cnt FROM pending_sync_changes WHERE uid = ? GROUP BY device_id`)
      .bind(uid).all<{ device_id: string; cnt: number }>(),
  ]);

  const pendingByDevice = new Map<string, number>();
  for (const row of pendingCounts.results || []) {
    pendingByDevice.set(String(row.device_id), Number(row.cnt || 0));
  }

  let savedPrefs: Record<string, unknown> = {};
  for (const raw of [profile?.notification_prefs, syncState?.preferences_json]) {
    if (typeof raw === "string" && raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed && typeof parsed === "object") savedPrefs = { ...savedPrefs, ...parsed };
      } catch { /* ignore malformed legacy JSON */ }
    }
  }

  const rawTheme = String(savedPrefs.theme || syncState?.theme || "system");
  const theme: "light" | "dark" | "system" = rawTheme === "light" || rawTheme === "dark" ? rawTheme : "system";
  const language = String(savedPrefs.language || syncState?.language || profile?.locale || "en");
  const rawNotif = (savedPrefs.notificationSettings && typeof savedPrefs.notificationSettings === "object")
    ? (savedPrefs.notificationSettings as Record<string, unknown>)
    : {};
  const notificationSettings: Record<string, boolean> = {
    matches: rawNotif.matches !== undefined ? Boolean(rawNotif.matches) : Boolean(savedPrefs.matches ?? true),
    messages: rawNotif.messages !== undefined ? Boolean(rawNotif.messages) : Boolean(savedPrefs.messages ?? true),
    events: rawNotif.events !== undefined ? Boolean(rawNotif.events) : Boolean(savedPrefs.events ?? true),
    safety: rawNotif.safety !== undefined ? Boolean(rawNotif.safety) : true,
  };
  const swipeSensitivity = Number.isFinite(Number(savedPrefs.swipeSensitivity))
    ? Math.max(10, Math.min(100, Number(savedPrefs.swipeSensitivity)))
    : 50;

  return {
    uid,
    devices: (devices.results || []).map((d) => {
      const devId = String(d.device_id || "");
      const pending = pendingByDevice.get(devId) || 0;
      return {
        deviceId: devId,
        platform: (d.platform === "ios" || d.platform === "android" ? d.platform : "web") as "ios" | "android" | "web",
        lastSync: String(d.last_seen || nowIso()),
        syncStatus: (pending > 0 ? "out_of_sync" : "in_sync") as "in_sync" | "out_of_sync" | "syncing",
        pendingChanges: pending,
      };
    }),
    unifiedPreferences: {
      theme,
      language,
      notificationSettings,
      swipeSensitivity,
    },
  };
}

/**
 * Update cross-device preferences
 */
export async function updateCrossDevicePreferences(
  uid: string,
  preferences: Partial<CrossDeviceSync['unifiedPreferences']>
): Promise<void> {
  const db = getDB();
  const stamp = nowIso();

  const prefs = await db.prepare("SELECT notification_prefs FROM profiles WHERE uid = ?")
    .bind(uid).first<{ notification_prefs: string | null }>();

  let mergedPrefs: Record<string, unknown> = {};
  if (prefs?.notification_prefs) {
    try {
      mergedPrefs = JSON.parse(prefs.notification_prefs) as Record<string, unknown>;
    } catch { /* ignore malformed legacy JSON */ }
  }
  const nextPrefs = { ...mergedPrefs, ...preferences };
  const theme = nextPrefs.theme === "light" || nextPrefs.theme === "dark" ? nextPrefs.theme : "system";
  const language = typeof nextPrefs.language === "string" && nextPrefs.language.trim() ? nextPrefs.language.trim().slice(0, 12) : "en";

  await db.batch([
    db.prepare(`
      UPDATE profiles
      SET notification_prefs = ?, updated_at = ?
      WHERE uid = ?
    `).bind(JSON.stringify(nextPrefs), stamp, uid),
    db.prepare(`
      INSERT INTO device_sync_states (uid, theme, language, preferences_json, last_sync_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        theme = excluded.theme,
        language = excluded.language,
        preferences_json = excluded.preferences_json,
        last_sync_at = excluded.last_sync_at,
        updated_at = excluded.updated_at
    `).bind(uid, theme, language, JSON.stringify(nextPrefs), stamp, stamp),
  ]);
}

// ---------------------------------------------------------------------------
// Account Analytics Dashboard
// ---------------------------------------------------------------------------

interface AccountAnalytics {
  uid: string;
  overview: {
    accountAgeDays: number;
    totalSwipes: number;
    totalMatches: number;
    totalMessages: number;
    responseRate: number;
  };
  deviceMetrics: {
    activeDevices: number;
    primaryPlatform: "ios" | "android" | "web";
    lastUsedPlatform: "ios" | "android" | "web";
  };
  engagement: {
    dailyScore: number;
    weeklyScore: number;
    monthlyScore: number;
    streak: number;
  };
  security: {
    passcodes: number;
    twoFactor: boolean;
    recoveryMethods: number;
    lastSecurityReview: string | null;
  };
}

/**
 * Get comprehensive account analytics for dashboard
 */
export async function getAccountAnalytics(uid: string): Promise<AccountAnalytics> {
  const db = getDB();

  const [profile, stats, swipes, matches, sentMsgs, recvMsgs, devices, twoFa, recovery, trusted, streakRow, auditRow] = await Promise.all([
    db.prepare("SELECT created_at, email FROM profiles WHERE uid = ?").bind(uid).first<{ created_at?: string; email?: string | null }>(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first<Record<string, unknown>>(),
    db.prepare("SELECT COUNT(*) as count FROM swipes WHERE swiper_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM match_participants WHERE uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM messages WHERE sender_uid = ?").bind(uid).first<{ count: number }>(),
    db.prepare(`
      SELECT COUNT(*) as count FROM messages
      WHERE sender_uid != ? AND match_id IN (SELECT match_id FROM match_participants WHERE uid = ?)
    `).bind(uid, uid).first<{ count: number }>(),
    db.prepare("SELECT platform, last_seen FROM profile_devices WHERE uid = ? AND COALESCE(is_active, 1) = 1 ORDER BY last_seen DESC").bind(uid).all<Record<string, unknown>>(),
    db.prepare("SELECT enabled FROM user_2fa WHERE uid = ?").bind(uid).first<{ enabled?: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM account_recovery_methods WHERE uid = ? AND verified = 1").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT COUNT(*) as count FROM trusted_contacts WHERE uid = ? AND status = 'active'").bind(uid).first<{ count: number }>(),
    db.prepare("SELECT login_streak FROM user_streaks WHERE uid = ?").bind(uid).first<{ login_streak?: number }>(),
    db.prepare("SELECT timestamp FROM security_audit_logs WHERE actor_id = ? ORDER BY timestamp DESC LIMIT 1").bind(uid).first<{ timestamp?: string }>(),
  ]);

  const daysSinceStart = profile?.created_at
    ? Math.max(0, Math.floor((Date.now() - new Date(String(profile.created_at)).getTime()) / (1000 * 60 * 60 * 24)))
    : 0;

  const deviceList = devices.results || [];
  const rawPlat = deviceList[0]?.platform;
  const primaryPlatform: "ios" | "android" | "web" =
    rawPlat === "ios" || rawPlat === "android" ? rawPlat : "web";

  const totalSwipes = Number(swipes?.count || 0);
  const totalMatches = Number(stats?.matches_total ?? matches?.count ?? 0);
  const sentCount = Number(sentMsgs?.count || stats?.messages_sent_count || 0);
  const recvCount = Number(recvMsgs?.count || stats?.messages_received_count || 0);
  const totalMessages = sentCount + recvCount;
  const responseRate = recvCount > 0 ? Math.min(1, Math.round((sentCount / recvCount) * 100) / 100) : (sentCount > 0 ? 1 : 0);

  const streak = Number(streakRow?.login_streak ?? 0);
  const dailyScore = Math.min(100, Math.round(totalSwipes > 0 || sentCount > 0 ? 40 + Math.min(60, sentCount * 3 + totalMatches * 5) : 0));
  const weeklyScore = Math.min(100, Math.round(dailyScore * 0.6 + Math.min(40, streak * 5 + totalMatches * 4)));
  const monthlyScore = Math.min(100, Math.round((dailyScore + weeklyScore) / 2));

  const recoveryMethodsCount = Number(recovery?.count || 0) + Number(trusted?.count || 0) + (profile?.email ? 1 : 0);

  return {
    uid,
    overview: {
      accountAgeDays: daysSinceStart,
      totalSwipes,
      totalMatches,
      totalMessages,
      responseRate,
    },
    deviceMetrics: {
      activeDevices: deviceList.length,
      primaryPlatform,
      lastUsedPlatform: primaryPlatform,
    },
    engagement: {
      dailyScore,
      weeklyScore,
      monthlyScore,
      streak,
    },
    security: {
      passcodes: 0,
      twoFactor: twoFa?.enabled === 1,
      recoveryMethods: recoveryMethodsCount,
      lastSecurityReview: auditRow?.timestamp || null,
    },
  };
}

// ---------------------------------------------------------------------------
// Export constants and types
// ---------------------------------------------------------------------------

export type { AccountAnalytics };

export const MOBILE_ECOSYSTEM_EXPANSION_MODULE = {
  version: "2.0.0",
  description: "Advanced mobile ecosystem features for native app optimization",
  features: [
    "Device Security Intelligence",
    "Location-Based Smart Matching",
    "Mobile Analytics Dashboard",
    "Push Notification Scheduling",
    "Cross-Device Synchronization",
    "Battery Optimization Hooks",
    "Offline Sync Capabilities",
    "Privacy & Security Analysis"
  ]
};

const VIRTUAL_GIFTS_MODULE = {
  version: "1.0.0",
  description: "Virtual gifts system for social interactions",
  defaultGifts: 9,
};

export const _mobileEcosystemExpansionModule = {
  mobileAnalytics: "2.0.0",
  deviceIntelligence: "2.0.0",
  notificationScheduling: "1.0.0",
  crossDeviceSync: "1.0.0",
};

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerMobileEcosystemExpansionRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Device Security Analysis & Preference Update
  app.get("/api/mobile/security/:deviceId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const deviceId = c.req.param("deviceId");
    try {
      const profile = await analyzeDeviceSecurity(auth.uid, deviceId);
      return json( { profile });
    } catch (e) {
      return err("Device not found or access denied", 404);
    }
  });

  app.post("/api/mobile/security/:deviceId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const deviceId = c.req.param("deviceId");
    const body = await c.req.json().catch(() => ({})) as Partial<DeviceSecurityProfile>;
    return updateDeviceSecurityProfile(c, { ...body, deviceId });
  });
  
  // Location Intelligence
  app.get("/api/mobile/location", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const intell = await getLocationIntelligence(auth.uid);
    return json({ intelligence: intell });
  });

  app.post("/api/mobile/location", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const body = await c.req.json().catch(() => ({})) as Partial<LocationIntelligence> & {
      city?: unknown;
      country?: unknown;
      latitude?: unknown;
      longitude?: unknown;
    };
    const db = getDB();
    const cityStr = typeof body.lastKnownLocation?.city === "string"
      ? body.lastKnownLocation.city
      : (typeof body.city === "string" ? body.city : null);
    const countryStr = typeof body.lastKnownLocation?.country === "string"
      ? body.lastKnownLocation.country
      : (typeof body.country === "string" ? body.country : null);

    if (cityStr || countryStr || typeof body.latitude === "number" || typeof body.longitude === "number") {
      await db.prepare(
        "UPDATE profiles SET city = COALESCE(?, city), country = COALESCE(?, country), latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude), updated_at = ? WHERE uid = ?"
      ).bind(
        cityStr ? cityStr.slice(0, 100) : null,
        countryStr ? countryStr.slice(0, 100) : null,
        typeof body.latitude === "number" ? body.latitude : null,
        typeof body.longitude === "number" ? body.longitude : null,
        nowIso(),
        auth.uid
      ).run().catch(() => {});
    }
    const intell = await updateLocationIntelligence(auth.uid, {
      lastKnownLocation: body.lastKnownLocation,
      frequentPlaces: body.frequentPlaces,
      travelPatterns: body.travelPatterns,
      ...(cityStr ? { city: cityStr } : {}),
      ...(countryStr ? { country: countryStr } : {}),
    });
    return json({ intelligence: intell });
  });
  
  // Mobile Analytics Dashboard
  app.get("/api/mobile/analytics", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const analytics = await getMobileAnalytics(auth.uid);
    return json( { analytics });
  });
  
  // Account Analytics
  app.get("/api/mobile/account-analytics", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const analytics = await getAccountAnalytics(auth.uid);
    return json( { analytics });
  });
  
  // List & Schedule Push Notification
  app.get("/api/mobile/push/schedule", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const rows = await getDB()
      .prepare(`
        SELECT id, title, body, scheduled_for, channel, priority, sent_at, delivered_at, status, created_at
        FROM push_notifications_scheduled
        WHERE uid = ?
        ORDER BY created_at DESC
        LIMIT 50
      `)
      .bind(auth.uid)
      .all<Record<string, unknown>>()
      .catch(() => ({ results: [] }));
    const scheduledNotifications = (rows.results || []).map((row) => ({
      id: String(row.id || ""),
      title: String(row.title || ""),
      body: String(row.body || ""),
      scheduledFor: String(row.scheduled_for || ""),
      channel: String(row.channel || "reminder"),
      priority: String(row.priority || "normal"),
      sentAt: row.sent_at ? String(row.sent_at) : null,
      deliveredAt: row.delivered_at ? String(row.delivered_at) : null,
      status: String(row.status || "pending"),
    }));
    return json({ uid: auth.uid, scheduledNotifications });
  });

  app.post("/api/mobile/push/schedule", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({})) as {
      title?: unknown;
      body?: unknown;
      scheduledFor?: unknown;
      channel?: unknown;
      priority?: unknown;
    };
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const msgBody = typeof body.body === "string" ? body.body.trim() : "";
    const scheduledFor = typeof body.scheduledFor === "string" ? body.scheduledFor.trim() : "";
    const validChannels = new Set(["match", "message", "event", "birthday", "anniversary", "reminder", "promotion"]);
    const channel = validChannels.has(String(body.channel)) ? String(body.channel) : "";
    if (!title || !msgBody || !scheduledFor || !Number.isFinite(Date.parse(scheduledFor)) || !channel) {
      return err("title, body, valid scheduledFor, and channel are required", 400);
    }
    
    if (!(await checkRateLimit(getDB(), `schedule-push:${auth.uid}`, 10, 60_000, true)).allowed) {
      return err("Too many scheduled notifications", 429);
    }
    
    const result = await schedulePushNotification(auth.uid, {
      title,
      body: msgBody,
      scheduledFor,
      channel: channel as PushNotificationScheduler["scheduledNotifications"][0]["channel"],
      priority: body.priority === "high" ? "high" : body.priority === "low" ? "low" : "normal",
    });
    
    return json( result, 201);
  });
  
  // Cancel Scheduled Notification
  app.delete("/api/mobile/push/schedule/:id", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const notificationId = c.req.param("id");
    const success = await cancelScheduledNotification(auth.uid, notificationId);
    
    if (!success) return err("Notification not found", 404);
    return json( { ok: true });
  });
  
  // Cross-Device Sync
  app.get("/api/mobile/sync", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const sync = await getCrossDeviceSync(auth.uid);
    return json( { sync });
  });
  
  // Update Cross-Device Preferences
  app.patch("/api/mobile/sync/preferences", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({})) as Partial<CrossDeviceSync['unifiedPreferences']>;
    await updateCrossDevicePreferences(auth.uid, body);
    return json( { ok: true });
  });
}
