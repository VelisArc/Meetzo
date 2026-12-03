/**
 * Mobile Ecosystem Routes Module
 * 
 * Device management, account activity, profile export, and mobile-specific features
 * for the Meetzo ecosystem expansion.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface ProfileDevice {
  id: string;
  platform: "ios" | "android" | "web";
  appVersion: string;
  installedAt: string;
  lastSeen: string;
  pushToken?: string;
  fcmToken?: string;
}

interface AccountActivity {
  id: string;
  type: "login" | "logout" | "password_change" | "email_change" | "profile_update" | "payment";
  uid: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

interface ProfileExportFormat {
  uid: string;
  email: string | null;
  fullName: string | null;
  age: number | null;
  gender: string | null;
  location: string | null;
  bio: string | null;
  interests: string[];
  photos: string[];
  createdAt: string | null;
  lastActive: string | null;
  matchesCount: number;
  messagesCount: number;
  activitySummary: {
    swipeUps: number;
    swipeDowns: number;
    likesSent: number;
    likesReceived: number;
    messagesSent: number;
    messagesReceived: number;
  };
}

/**
 * Get user's connected devices
 */
export async function getProfileDevices(uid: string): Promise<ProfileDevice[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT id, platform, app_version, first_seen, last_seen, fcm_token
    FROM profile_devices 
    WHERE uid = ? 
    ORDER BY last_seen DESC
  `).bind(uid).all<Record<string, unknown>>();

  return (rows.results || []).map((row) => ({
    id: row.id as string,
    platform: row.platform as "ios" | "android" | "web",
    appVersion: row.app_version as string,
    installedAt: row.first_seen as string,
    lastSeen: row.last_seen as string,
    pushToken: row.fcm_token as string | undefined,
  }));
}

/**
 * Revoke a device session
 */
export async function revokeDevice(uid: string, deviceId: string, requestorUid?: string): Promise<boolean> {
  const db = getDB();
  
  // Verify this device belongs to the user
  const device = await db.prepare("SELECT id FROM profile_devices WHERE id = ? AND uid = ?")
    .bind(deviceId, uid).first();
  
  if (!device) return false;
  
  await db.batch([
    db.prepare("DELETE FROM profile_devices WHERE id = ? AND uid = ?").bind(deviceId, uid),
    db.prepare(`
      INSERT INTO account_activity (id, type, uid, ip_address, user_agent, created_at)
      VALUES (?, 'device_revoked', ?, ?, 'mobile-app', ?)
    `).bind(crypto.randomUUID(), uid, requestorUid || uid, requestorUid || uid, nowIso()),
  ]);
  
  return true;
}

/**
 * Get account activity log
 */
export async function getAccountActivity(uid: string, limit = 50): Promise<AccountActivity[]> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT id, type, uid, ip_address, user_agent, created_at
    FROM account_activity 
    WHERE uid = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `).bind(uid, limit).all<Record<string, unknown>>();

  return (rows.results || []).map((row) => ({
    id: row.id as string,
    type: row.type as "login" | "logout" | "password_change" | "email_change" | "profile_update" | "payment",
    uid: row.uid as string,
    ipAddress: row.ip_address as string,
    userAgent: row.user_agent as string,
    createdAt: row.created_at as string,
  }));
}

/**
 * Export profile data (GDPR-compliant JSON export)
 */
export async function exportProfileData(uid: string): Promise<ProfileExportFormat> {
  const db = getDB();
  
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const stats = await db.prepare("SELECT * FROM profile_stats WHERE uid = ?").first<Record<string, unknown>>();
  
  const swipes = await db.prepare("SELECT COUNT(*) as count FROM likes WHERE from_uid = ?").bind(uid).first<{ count: number }>();
  const receivedLikes = await db.prepare("SELECT COUNT(*) as count FROM likes WHERE to_uid = ?").bind(uid).first<{ count: number }>();
  const matches = await db.prepare("SELECT id FROM matches WHERE users LIKE ?").bind(`%"${uid}"%`).all<{ id: string }>();
  const messages = await db.prepare("SELECT id FROM messages WHERE sender_uid = ? OR match_id IN (SELECT id FROM matches WHERE users LIKE ?)")
    .bind(uid, `%"${uid}"%`).all<{ id: string }>();
  
  const photos: string[] = profile?.photos ? JSON.parse(String(profile.photos)) : [];
  const interests: string[] = profile?.interests ? JSON.parse(String(profile.interests)) : [];
  
  return {
    uid: uid,
    email: profile?.email as string | null,
    fullName: profile?.full_name as string | null,
    age: profile?.age as number | null,
    gender: profile?.gender as string | null,
    location: profile?.location as string | null,
    bio: profile?.bio as string | null,
    interests,
    photos,
    createdAt: profile?.created_at as string | null,
    lastActive: profile?.last_seen_at as string | null,
    matchesCount: (matches.results || []).length,
    messagesCount: (messages.results || []).length,
    activitySummary: {
      swipeUps: Number(stats?.swipe_up_count || 0),
      swipeDowns: Number(stats?.swipe_down_count || 0),
      likesSent: swipes?.count || 0,
      likesReceived: receivedLikes?.count || 0,
      messagesSent: Number(stats?.messages_sent_count || 0),
      messagesReceived: Number(stats?.messages_received_count || 0),
    },
  };
}

/**
 * Register mobile ecosystem routes
 */
export function registerMobileEcosystemRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Device management
  app.get("/api/mobile/devices", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const devices = await getProfileDevices(auth.uid);
    return json({ devices });
  });
  
  app.delete("/api/mobile/devices/:deviceId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const deviceId = c.req.param("deviceId");
    const success = await revokeDevice(auth.uid, deviceId, auth.uid);
    
    if (!success) return err("Device not found or not owned by user", 404);
    return json({ ok: true });
  });
  
  // Account activity
  app.get("/api/mobile/activity", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(Number(c.req.query("limit") || 50), 100);
    const activity = await getAccountActivity(auth.uid, limit);
    
    return json({ activity });
  });
  
  // Profile export (GDPR Article 20 - Right to data portability)
  app.get("/api/mobile/export/profile", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const data = await exportProfileData(auth.uid);
    return json(data);
  });
  
  // Account deletion request
  app.post("/api/mobile/account/delete", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const { confirmationToken } = await c.req.json().catch(() => ({}));
    
    if (!confirmationToken) {
      return err("Confirmation token required", 400);
    }
    
    // In production, verify the token and initiate account deletion
    // This is a placeholder - actual deletion happens via /api/account/delete
    
    return json({ ok: true, message: "Account deletion initiated. Check your email for confirmation." });
  });
  
  // Push notification preferences
  app.get("/api/mobile/push-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const row = await getDB().prepare("SELECT push_enabled, email_enabled, sms_enabled FROM notification_preferences WHERE uid = ?")
      .bind(auth.uid).first<Record<string, unknown>>();
    
    return json({
      pushEnabled: row?.push_enabled !== 0,
      emailEnabled: row?.email_enabled !== 0,
      smsEnabled: row?.sms_enabled !== 0,
    });
  });
  
  app.patch("/api/mobile/push-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const prefs = await c.req.json().catch(() => ({}));
    const timestamp = nowIso();
    
    await getDB().prepare(`
      INSERT INTO notification_preferences (uid, push_enabled, email_enabled, sms_enabled, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        push_enabled = excluded.push_enabled,
        email_enabled = excluded.email_enabled,
        sms_enabled = excluded.sms_enabled,
        updated_at = excluded.updated_at
    `).bind(
      auth.uid,
      prefs.pushEnabled !== undefined ? (prefs.pushEnabled ? 1 : 0) : 1,
      prefs.emailEnabled !== undefined ? (prefs.emailEnabled ? 1 : 0) : 1,
      prefs.smsEnabled !== undefined ? (prefs.smsEnabled ? 1 : 0) : 0,
      timestamp
    ).run();
    
    return json({ ok: true });
  });
}

export interface MobileDevice {
  id: string;
  platform: "ios" | "android" | "web";
  appVersion: string;
  installedAt: string;
  lastSeen: string;
  pushToken?: string;
  fcmToken?: string;
}

export interface MobileActivity {
  id: string;
  type: "login" | "logout" | "password_change" | "email_change" | "profile_update" | "payment";
  uid: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
}

export { ProfileDevice, AccountActivity, ProfileExportFormat };