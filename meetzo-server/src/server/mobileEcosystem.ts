/**
 * Mobile Ecosystem Routes Module
 * 
 * Device management, account activity, profile export, and mobile-specific features
 * for the Meetzo ecosystem expansion.
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { handleAccountExport } from "./accountExport.js";
import { requireAdminAccess } from "./adminAccess.js";
import { loadNotificationPreferences } from "./notifications.js";
import { EXPORT_LIFETIME_MS, isExportExpired } from "./dataExportLifecycle.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface ProfileDevice {
  id: string;
  deviceId: string;
  platform: "ios" | "android" | "web";
  model: string | null;
  appVersion: string | null;
  installedAt: string;
  registeredAt: string;
  lastSeen: string;
  isActive: boolean;
}

interface AccountActivity {
  id: string;
  type: "login" | "logout" | "swipe" | "match" | "message" | "profile_update" | "purchase" | "account_deletion";
  event: string;
  uid: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  timestamp: string;
  data: Record<string, string>;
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
    SELECT device_id, platform, app_version, os_version, first_seen, last_seen, is_active
    FROM profile_devices 
    WHERE uid = ? 
    ORDER BY last_seen DESC
  `).bind(uid).all<Record<string, unknown>>();

  return (rows.results || []).map((row) => {
    const id = String(row.device_id || "");
    const platform = row.platform === "ios" || row.platform === "android" ? row.platform : "web";
    const installedAt = String(row.first_seen || "");
    return {
      id,
      deviceId: id,
      platform,
      model: row.os_version ? String(row.os_version) : platform,
      appVersion: row.app_version ? String(row.app_version) : null,
      installedAt,
      registeredAt: installedAt,
      lastSeen: String(row.last_seen || ""),
      isActive: row.is_active === null || row.is_active === undefined ? true : Boolean(row.is_active),
    };
  });
}

/**
 * Revoke a device session
 */
export async function revokeDevice(uid: string, deviceId: string): Promise<boolean> {
  const db = getDB();
  
  // Verify this device belongs to the user
  const device = await db.prepare("SELECT device_id FROM profile_devices WHERE device_id = ? AND uid = ?")
    .bind(deviceId, uid).first();
  
  if (!device) return false;
  
  await db.batch([
    db.prepare("DELETE FROM profile_devices WHERE device_id = ? AND uid = ?").bind(deviceId, uid),
    db.prepare(`
      INSERT INTO account_activity (id, uid, type, timestamp, details, user_agent, created_at)
      VALUES (?, ?, 'profile_update', ?, 'mobile_device_revoked', 'mobile-app', ?)
    `).bind(crypto.randomUUID(), uid, nowIso(), nowIso()),
  ]);
  
  return true;
}

/**
 * Get account activity log
 */
export async function getAccountActivity(uid: string, limit = 50, deviceId?: string): Promise<AccountActivity[]> {
  const db = getDB();
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.trunc(limit))) : 50;
  const cleanDevice = deviceId ? deviceId.trim().slice(0, 128) : "";
  
  const rows = await db.prepare(`
    SELECT id, type, uid, details, ip_address, user_agent, created_at
    FROM account_activity 
    WHERE uid = ? AND (? = '' OR COALESCE(details, '') LIKE ? OR COALESCE(user_agent, '') LIKE ?)
    ORDER BY created_at DESC 
    LIMIT ?
  `).bind(uid, cleanDevice, `%${cleanDevice}%`, `%${cleanDevice}%`, safeLimit).all<Record<string, unknown>>();

  return (rows.results || []).map((row) => {
    const type = String(row.type || "login") as AccountActivity["type"];
    const ipAddress = String(row.ip_address || "");
    const userAgent = String(row.user_agent || "");
    const createdAt = String(row.created_at || "");
    const data: Record<string, string> = {};
    if (ipAddress) data.ipAddress = ipAddress;
    if (userAgent) data.userAgent = userAgent;
    if (typeof row.details === "string" && row.details) data.details = row.details;
    return {
      id: String(row.id || ""),
      type,
      event: type,
      uid: String(row.uid || uid),
      ipAddress,
      userAgent,
      createdAt,
      timestamp: createdAt,
      data,
    };
  });
}

/**
 * Export profile data (GDPR-compliant JSON export)
 */
export async function exportProfileData(uid: string): Promise<ProfileExportFormat> {
  const db = getDB();
  
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const stats = await db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  
  const swipes = await db.prepare("SELECT COUNT(*) as count FROM swipes WHERE swiper_uid = ?").bind(uid).first<{ count: number }>();
  const receivedLikes = await db.prepare("SELECT COUNT(*) as count FROM likes WHERE to_uid = ?").bind(uid).first<{ count: number }>();
  const matches = await db.prepare("SELECT COUNT(*) AS count FROM match_participants WHERE uid = ?").bind(uid).first<{ count: number }>();
  const messages = await db.prepare("SELECT COUNT(*) AS count FROM messages WHERE sender_uid = ? OR match_id IN (SELECT match_id FROM match_participants WHERE uid = ?)")
    .bind(uid, uid).first<{ count: number }>();
  
  const parseStringArray = (value: unknown): string[] => {
    if (typeof value !== "string") return [];
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
    } catch {
      return [];
    }
  };
  const photos = parseStringArray(profile?.photos);
  const interests = parseStringArray(profile?.interests);
  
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
    matchesCount: Number(matches?.count || 0),
    messagesCount: Number(messages?.count || 0),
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
    const success = await revokeDevice(auth.uid, deviceId);
    
    if (!success) return err("Device not found or not owned by user", 404);
    return json({ ok: true });
  });
  
  // Account activity
  app.get("/api/mobile/activity", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const parsedLimit = Number(c.req.query("limit") || 50);
    const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(100, Math.trunc(parsedLimit))) : 50;
    const deviceId = c.req.query("deviceId") || undefined;
    const activity = await getAccountActivity(auth.uid, limit, deviceId);
    
    return json({ activity });
  });

  // Paginated activity history used by the privacy dashboard. Keep this
  // separate from the lightweight native activity endpoint, which is capped
  // to the most recent entries for small screens.
  app.get("/api/me/activity-log", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    if (!(await checkRateLimit(getDB(), `activity-log:${auth.uid}`, 60, 60_000, true)).allowed) return err("Too many requests", 429);

    const rawLimit = Number(c.req.query("limit") || 50);
    const rawOffset = Number(c.req.query("offset") || 0);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, Math.trunc(rawLimit))) : 50;
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.min(1_000_000, Math.trunc(rawOffset))) : 0;
    const action = (c.req.query("action") || "").trim().slice(0, 64);
    const cursor = c.req.query("cursor");
    let boundary: { createdAt: string; id: string } | null = null;
    if (cursor) {
      try {
        if (cursor.length > 512) throw new Error("Invalid cursor");
        const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { createdAt?: unknown; id?: unknown };
        if (typeof parsed.createdAt !== "string" || parsed.createdAt.length > 40 || !parsed.createdAt ||
          typeof parsed.id !== "string" || parsed.id.length > 128 || !parsed.id) throw new Error("Invalid cursor");
        boundary = { createdAt: parsed.createdAt, id: parsed.id };
      } catch {
        return err("Invalid activity cursor", 400, c.req.header("origin"));
      }
    }
    const db = getDB();
    const rows = await db.prepare(`SELECT id,type AS action,details AS detail,platform,NULL AS entity_type,NULL AS entity_id,
        ip_address,user_agent,created_at FROM account_activity
      WHERE uid=? AND (?='' OR type=?)
        AND (? IS NULL OR created_at < ? OR (created_at = ? AND id < ?))
      ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`)
      .bind(auth.uid, action, action, boundary?.createdAt ?? null, boundary?.createdAt ?? null,
        boundary?.createdAt ?? null, boundary?.id ?? null, limit + 1, boundary ? 0 : offset).all<Record<string, unknown>>();
    const found = rows.results || [];
    const activities = found.slice(0, limit).map((row) => ({ ...row, metadata: {} }));
    const last = found[Math.min(limit, found.length) - 1];
    const hasMore = found.length > limit;
    const nextCursor = hasMore && last
      ? Buffer.from(JSON.stringify({ createdAt: last.created_at, id: last.id })).toString("base64url") : null;
    const response = json({ activities, hasMore, nextCursor, limit, offset }, 200, c.req.header("origin"));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });

  app.get("/api/me/rate-limits", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const rows = await getDB().prepare(`SELECT uid,scope,identifier,window_start,requests,
        limit_value AS "limit",remaining,last_reset,created_at,updated_at
      FROM rate_limit_usage WHERE uid=? ORDER BY updated_at DESC LIMIT 100`)
      .bind(auth.uid).all<Record<string, unknown>>();
    return json({ uid: auth.uid, limits: rows.results || [] });
  });

  // Keep the detailed usage view private to the signed-in account and the
  // cross-account rollup restricted to staff with analytics access.
  app.get("/api/admin/rate-limits", async (c) => {
    const admin = await requireAdminAccess(c, "viewer");
    if (!admin) return err("Admin access required", 403);
    const scope = (c.req.query("scope") || "").trim().slice(0, 80);
    const rows = await getDB().prepare(`SELECT scope,COUNT(DISTINCT uid) AS unique_users,
        ROUND(AVG(requests),1) AS avg_requests,MAX(requests) AS max_requests,
        MIN(window_start) AS first_request,MAX(updated_at) AS latest_request
      FROM rate_limit_usage
      WHERE datetime(window_start)>=datetime('now','-30 days') AND (?='' OR scope=?)
      GROUP BY scope ORDER BY latest_request DESC LIMIT 100`)
      .bind(scope, scope).all<Record<string, unknown>>();
    return json({ scopes: rows.results || [], period: "30 days", generatedAt: nowIso() });
  });

  app.get("/api/me/swipe-rewind-stats", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const rawDays = Number(c.req.query("days") || 30);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.trunc(rawDays))) : 30;
    const since = `-${days} days`;
    const db = getDB();
    const [totals, daily, reasons] = await Promise.all([
      db.prepare(`SELECT COUNT(*) AS total_usage,
          COALESCE(SUM(CASE WHEN is_premium=1 THEN 1 ELSE 0 END),0) AS premium_usage,
          COALESCE(SUM(consumed),0) AS successfully_consumed,
          COUNT(DISTINCT match_id) AS unique_matches
        FROM swipe_rewind_usage_log WHERE uid=? AND datetime(created_at)>=datetime('now',?)`)
        .bind(auth.uid, since).first<Record<string, number>>(),
      db.prepare(`SELECT substr(created_at,1,10) AS day,COUNT(*) AS count
        FROM swipe_rewind_usage_log WHERE uid=? AND datetime(created_at)>=datetime('now',?)
        GROUP BY substr(created_at,1,10) ORDER BY day`)
        .bind(auth.uid, since).all<{ day: string; count: number }>(),
      db.prepare(`SELECT COALESCE(reason,'manual') AS reason,COUNT(*) AS count
        FROM swipe_rewind_usage_log WHERE uid=? AND datetime(created_at)>=datetime('now',?)
        GROUP BY reason ORDER BY count DESC,reason LIMIT 5`)
        .bind(auth.uid, since).all<{ reason: string; count: number }>(),
    ]);
    const totalUsage = Number(totals?.total_usage || 0);
    return json({
      stats: {
        totalUsage,
        premiumUsage: Number(totals?.premium_usage || 0),
        successfullyConsumed: Number(totals?.successfully_consumed || 0),
        uniqueUsers: totalUsage ? 1 : 0,
        uniqueMatches: Number(totals?.unique_matches || 0),
        commonReasons: (reasons.results || []).map((row) => String(row.reason || "manual")),
      },
      dailyUsage: (daily.results || []).map((row) => ({ day: row.day, count: Number(row.count || 0) })),
      periodDays: days,
    });
  });

  const getSpotlightAnalytics = async (c: AppContext, requestedId = c.req.query("spotlightId") || ""): Promise<Response> => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const rawDays = Number(c.req.query("days") || 30);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, Math.trunc(rawDays))) : 30;
    requestedId = requestedId || c.req.query("spotlightId")?.trim() || "";
    if (requestedId.length > 128) return err("Invalid spotlight id", 400);
    const db = getDB();
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
    const sessionFilter = requestedId ? " AND s.id=?" : "";
    const params: unknown[] = requestedId ? [auth.uid, cutoff, requestedId] : [auth.uid, cutoff];
    if (requestedId) {
      const owned = await db.prepare("SELECT 1 FROM spotlight_sessions WHERE id=? AND uid=?")
        .bind(requestedId, auth.uid).first();
      if (!owned) return err("Spotlight not found", 404);
    }
    const [sessions, impressions, taps, audience, matches] = await Promise.all([
      db.prepare(`SELECT id,status,duration_min,impressions,taps,started_at
        FROM spotlight_sessions WHERE uid=? ORDER BY created_at DESC LIMIT 30`)
        .bind(auth.uid).all<Record<string, unknown>>(),
      db.prepare(`SELECT COUNT(*) AS count
        FROM spotlight_exposures e JOIN spotlight_sessions s ON s.id=e.session_id
        WHERE s.uid=? AND e.created_at>=?${sessionFilter}`)
        .bind(...params).first<{ count: number }>(),
      db.prepare(`SELECT COUNT(*) AS count
        FROM spotlight_taps t JOIN spotlight_sessions s ON s.id=t.session_id
        WHERE s.uid=? AND t.created_at>=?${sessionFilter}`)
        .bind(...params).first<{ count: number }>(),
      db.prepare(`SELECT COUNT(DISTINCT e.viewer_uid) AS viewers
        FROM spotlight_exposures e JOIN spotlight_sessions s ON s.id=e.session_id
        WHERE s.uid=? AND e.created_at>=?${sessionFilter}`)
        .bind(...params).first<{ viewers: number }>(),
      db.prepare(`SELECT COUNT(DISTINCT m.id) AS count FROM matches m
        JOIN spotlight_sessions s ON s.uid=?
          AND datetime(m.created_at)>=datetime(s.started_at)
          AND datetime(m.created_at)<=datetime(s.ends_at)
        WHERE s.ends_at>=? AND EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) member
          WHERE member.value=?
        )${sessionFilter}`)
        .bind(auth.uid, cutoff, auth.uid, ...(requestedId ? [requestedId] : []))
        .first<{ count: number }>(),
    ]);
    return json({
      spotlights: sessions.results || [],
      stats: {
        totalImpressions: Number(impressions?.count || 0),
        uniqueProfiles: requestedId ? 1 : (sessions.results || []).length,
        uniqueViewers: Number(audience?.viewers || 0),
        profileViews: Number(taps?.count || 0),
        matchesGenerated: Number(matches?.count || 0),
      },
      topProfiles: [],
      periodDays: days,
    });
  };
  app.get("/api/me/spotlight-analytics", (c) => getSpotlightAnalytics(c));
  app.get("/api/me/spotlight-analytics/:spotlightId", (c) => getSpotlightAnalytics(c, c.req.param("spotlightId")));
  
  // Profile export (GDPR Article 20 - Right to data portability)
  app.get("/api/mobile/export/profile", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const data = await exportProfileData(auth.uid);
    return json(data);
  });

  app.get("/api/me/data-export", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const rows = await getDB().prepare(`SELECT id,status,format,size_bytes,file_key,completed_at,expires_at,created_at,updated_at
      FROM data_export_requests WHERE uid=? ORDER BY created_at DESC LIMIT 25`).bind(auth.uid).all<Record<string, unknown>>();
    const exports = (rows.results || []).map((item) => item.status === "completed" &&
      isExportExpired(item.expires_at, item.created_at)
      ? { ...item, status: "expired", file_key: null } : item);
    const activeCount = exports.filter((item) => item.status === "pending" || item.status === "processing").length;
    const response = json({ exports, activeCount, canRequest: activeCount === 0 });
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  });

  app.post("/api/me/data-export", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const body = await c.req.json().catch(() => ({})) as { format?: unknown };
    const format = body.format === "csv" ? "csv" : body.format === undefined || body.format === "json" ? "json" : "";
    if (!format) return err("Choose JSON or CSV format.", 400);
    if (!(await checkRateLimit(getDB(), `data-export:${auth.uid}`, 5, 24 * 60 * 60_000, true)).allowed) return err("Please wait before requesting another export.", 429);

    const id = crypto.randomUUID();
    const stamp = nowIso();
    const expiresAt = new Date(Date.now() + EXPORT_LIFETIME_MS).toISOString();
    const fileKey = `/api/me/data-export/${id}/download`;
    await getDB().prepare(`INSERT INTO data_export_requests(id,uid,status,format,size_bytes,file_key,completed_at,expires_at,created_at,updated_at)
      VALUES(?,?,'completed',?,NULL,?,?,?,?,?)`)
      .bind(id, auth.uid, format, fileKey, stamp, expiresAt, stamp, stamp).run();
    return json({ ok: true, exportId: id, status: "completed" }, 201);
  });

  app.get("/api/me/data-export/:exportId/download", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const exportId = c.req.param("exportId");
    const request = await getDB().prepare(`SELECT format,status,expires_at,created_at FROM data_export_requests
      WHERE id=? AND uid=?`).bind(exportId, auth.uid).first<{ format: string; status: string; expires_at: string | null; created_at: string }>();
    if (!request || request.status !== "completed" || isExportExpired(request.expires_at, request.created_at)) return err("Export not found or expired.", 404);

    const complete = c.req.query("complete") === "true";
    const exportResponse = await handleAccountExport(c, complete ? {
      complete: true,
      format: request.format === "csv" ? "csv" : "json",
    } : undefined);
    if (!exportResponse.ok) return exportResponse;
    if (complete) {
      const headers = new Headers(exportResponse.headers);
      headers.set("Content-Disposition", `attachment; filename="meetzo-data-${exportId}.${request.format === "csv" ? "csv" : "json"}"`);
      return new Response(exportResponse.body, { status: 200, headers });
    }
    const body = await exportResponse.text();
    let output = body;
    let contentType = "application/json; charset=utf-8";
    let fileName = `meetzo-data-${exportId}.json`;
    if (request.format === "csv") {
      let parsed: Record<string, unknown>;
      try { parsed = JSON.parse(body) as Record<string, unknown>; } catch { return err("Export data could not be prepared.", 500); }
      const rows: string[][] = [["collection", "record"]];
      for (const [collection, value] of Object.entries(parsed)) {
        const items = Array.isArray(value) ? value : [value];
        for (const item of items) rows.push([collection, JSON.stringify(item ?? null)]);
      }
      output = rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
      contentType = "text/csv; charset=utf-8";
      fileName = `meetzo-data-${exportId}.csv`;
    }
    await getDB().prepare("UPDATE data_export_requests SET size_bytes=?,updated_at=? WHERE id=? AND uid=?")
      .bind(Buffer.byteLength(output, "utf8"), nowIso(), exportId, auth.uid).run();
    const headers = new Headers(exportResponse.headers);
    headers.set("Content-Type", contentType);
    headers.set("Content-Disposition", `attachment; filename="${fileName}"`);
    headers.set("Cache-Control", "no-store, private");
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(output, { status: 200, headers });
  });

  // Lightweight, offline business-name suggestions are deterministic and
  // personalized from the member's interests; no third-party AI service or
  // profile details are sent elsewhere.
  app.get("/api/me/business-name-ideas", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const profile = await getDB().prepare("SELECT interests FROM profiles WHERE uid=?")
      .bind(auth.uid).first<{ interests: string | null }>();
    let seed = "Kindred";
    if (profile?.interests) {
      try {
        const parsed: unknown = JSON.parse(profile.interests);
        if (Array.isArray(parsed)) {
          const first = parsed.find((item) => typeof item === "string" && item.trim());
          if (typeof first === "string") seed = first.trim().replace(/[^\p{L}\p{N} -]/gu, "").slice(0, 32) || seed;
        }
      } catch { /* Fall back to a general seed for malformed legacy data. */ }
    }
    return json({
      tech: [`${seed} Labs`, `${seed} Connect`, `${seed} Systems`],
      lifestyle: [`${seed} Living`, `${seed} & Co.`, `${seed} Collective`],
      creative: [`${seed} Studio`, `${seed} Works`, `${seed} House`],
      professional: [`${seed} Partners`, `${seed} Consulting`, `${seed} Group`],
      generatedAt: nowIso(),
    });
  });
  

  // Push notification preferences
  app.get("/api/mobile/push-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const preferences = await loadNotificationPreferences(auth.uid);
    const pushEnabled = Object.entries(preferences.push).some(([category, enabled]) => enabled && category !== "safety" && category !== "billing");
    return json({
      pushEnabled,
      emailEnabled: Object.entries(preferences.email).some(([category, enabled]) => enabled && category !== "safety" && category !== "billing"),
      smsEnabled: false,
      enabled: pushEnabled,
      channels: {
        matches: Boolean(preferences.push.match),
        messages: Boolean(preferences.push.message),
        events: Boolean(preferences.push.event),
        gifts: Boolean(preferences.push.social),
        anniversary: Boolean(preferences.push.system),
      },
    });
  });
  
  app.patch("/api/mobile/push-prefs", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const prefs = await c.req.json().catch(() => ({})) as {
      pushEnabled?: unknown;
      emailEnabled?: unknown;
      smsEnabled?: unknown;
      enabled?: unknown;
      channels?: {
        matches?: unknown;
        messages?: unknown;
        events?: unknown;
        gifts?: unknown;
        anniversary?: unknown;
      };
    };
    if (prefs.smsEnabled === true) return err("SMS notifications are not available.", 422);
    const preferences = await loadNotificationPreferences(auth.uid);
    const effectivePushEnabled = typeof prefs.pushEnabled === "boolean"
      ? prefs.pushEnabled
      : (typeof prefs.enabled === "boolean" ? prefs.enabled : undefined);
    if (typeof effectivePushEnabled === "boolean") {
      for (const category of Object.keys(preferences.push)) {
        if (category !== "safety" && category !== "billing") preferences.push[category as keyof typeof preferences.push] = effectivePushEnabled;
      }
    }
    if (prefs.channels && typeof prefs.channels === "object") {
      if (typeof prefs.channels.matches === "boolean") preferences.push.match = prefs.channels.matches;
      if (typeof prefs.channels.messages === "boolean") preferences.push.message = prefs.channels.messages;
      if (typeof prefs.channels.events === "boolean") preferences.push.event = prefs.channels.events;
      if (typeof prefs.channels.gifts === "boolean") preferences.push.social = prefs.channels.gifts;
      if (typeof prefs.channels.anniversary === "boolean") preferences.push.system = prefs.channels.anniversary;
    }
    if (typeof prefs.emailEnabled === "boolean") {
      for (const category of Object.keys(preferences.email)) {
        if (category !== "safety" && category !== "billing") preferences.email[category as keyof typeof preferences.email] = prefs.emailEnabled;
      }
    }
    const stamp = nowIso();
    const db = getDB();
    await db.prepare(`INSERT INTO notification_preferences(uid,in_app_json,push_json,email_json,digest_frequency,digest_hour,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET push_json=excluded.push_json,email_json=excluded.email_json,updated_at=excluded.updated_at`)
      .bind(auth.uid, JSON.stringify(preferences.inApp), JSON.stringify(preferences.push), JSON.stringify(preferences.email),
        preferences.digestFrequency, preferences.digestHour, stamp, stamp).run();
    const profile = await db.prepare("SELECT notification_prefs FROM profiles WHERE uid=?")
      .bind(auth.uid).first<{ notification_prefs: string | null }>();
    let legacy: Record<string, unknown> = {};
    try { legacy = profile?.notification_prefs ? JSON.parse(profile.notification_prefs) as Record<string, unknown> : {}; } catch { /* Repair malformed legacy preference JSON on save. */ }
    legacy.likes = preferences.push.social;
    legacy.superLikes = preferences.push.social;
    legacy.matches = preferences.push.match;
    legacy.messages = preferences.push.message;
    legacy.events = preferences.push.event;
    legacy.promotions = preferences.push.billing && preferences.push.gamification && preferences.push.system;
    await db.prepare("UPDATE profiles SET notification_prefs=? WHERE uid=?").bind(JSON.stringify(legacy), auth.uid).run();
    const pushEnabled = Object.entries(preferences.push).some(([category, enabled]) => enabled && category !== "safety" && category !== "billing");
    return json({
      ok: true,
      enabled: pushEnabled,
      channels: {
        matches: Boolean(preferences.push.match),
        messages: Boolean(preferences.push.message),
        events: Boolean(preferences.push.event),
        gifts: Boolean(preferences.push.social),
        anniversary: Boolean(preferences.push.system),
      },
    });
  });
}

export interface MobileDevice {
  id: string;
  deviceId: string;
  platform: "ios" | "android" | "web";
  model: string | null;
  appVersion: string | null;
  installedAt: string;
  registeredAt: string;
  lastSeen: string;
  isActive: boolean;
}

export interface MobileActivity {
  id: string;
  type: AccountActivity["type"];
  event: string;
  uid: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  timestamp: string;
  data: Record<string, string>;
}

export { ProfileDevice, AccountActivity, ProfileExportFormat };
