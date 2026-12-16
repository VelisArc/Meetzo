/**
 * Travel Mode Routes
 * Location-based match expansion, travel planning, trip safety check-ins, and destination discovery.
 */

import type { Context, Hono } from "hono";
import crypto from "node:crypto";
import { getDB, err, json, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso, parseJsonArray } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

function requireAuth(c: Ctx): string | null {
  const user = c.get("user");
  if (!user?.uid) return null;
  return user.uid;
}

const VALID_PURPOSES = new Set(["leisure", "business", "dating", "mixed"]);
const VALID_STATUSES = new Set(["planned", "ongoing", "completed", "cancelled"]);
const VALID_PRIVACY = new Set(["city", "country", "exact", "hidden"]);
const VALID_CHECKIN_STATUSES = new Set(["safe", "checking_in", "delayed", "need_help"]);

export function registerTravelModeRoutes(app: Hono<{ Variables: AppVariables }>) {
  // Travel summary dashboard
  app.get("/api/travel/summary", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const db = getDB();
    const [profile, trips, unreadAlerts] = await Promise.all([
      db.prepare(`SELECT * FROM travel_profiles WHERE uid = ?`).bind(uid).first<Record<string, unknown>>(),
      db.prepare(`SELECT id, title, destination_city, destination_country, start_date, end_date, purpose, status, is_public FROM travel_trips WHERE uid = ? ORDER BY start_date DESC LIMIT 25`).bind(uid).all<Record<string, unknown>>(),
      db.prepare(`SELECT COUNT(*) AS total FROM travel_safety_alerts WHERE uid = ? AND is_read = 0`).bind(uid).first<{ total: number }>(),
    ]);
    const tripRows = trips.results || [];
    const activeTrip = tripRows.find((t) => t.status === "ongoing") ?? tripRows.find((t) => t.status === "planned") ?? null;
    return json(
      {
        profile: profile ?? { uid, travel_mode: 0, privacy_level: "city", auto_expand_matches: 1, destination_cities: "[]" },
        counts: {
          total: tripRows.length,
          planned: tripRows.filter((t) => t.status === "planned").length,
          ongoing: tripRows.filter((t) => t.status === "ongoing").length,
          completed: tripRows.filter((t) => t.status === "completed").length,
          unreadAlerts: Number(unreadAlerts?.total ?? 0),
        },
        activeTrip,
      },
      200,
      c.req.header("origin"),
    );
  });

  // Get travel profile
  app.get("/api/travel/profile", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`SELECT * FROM travel_profiles WHERE uid = ?`).bind(uid).first();
    if (!row) return json({ uid, travel_mode: 0, privacy_level: "city", auto_expand_matches: 1, destination_cities: "[]" }, 200, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Set travel profile
  app.post("/api/travel/profile", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `travel:profile:${uid}`, 30, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const home_city = typeof body.home_city === "string" ? body.home_city.trim().slice(0, 80) : null;
    const home_country = typeof body.home_country === "string" ? body.home_country.trim().slice(0, 80) : null;
    const current_city = typeof body.current_city === "string" ? body.current_city.trim().slice(0, 80) : null;
    const current_country = typeof body.current_country === "string" ? body.current_country.trim().slice(0, 80) : null;
    const travel_mode = body.travel_mode === 1 || body.travel_mode === true ? 1 : 0;
    const travel_start_date = typeof body.travel_start_date === "string" ? body.travel_start_date.trim().slice(0, 40) : null;
    const travel_end_date = typeof body.travel_end_date === "string" ? body.travel_end_date.trim().slice(0, 40) : null;
    const destination_cities = Array.isArray(body.destination_cities)
      ? body.destination_cities.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 12)
      : [];
    const privacy_level = VALID_PRIVACY.has(String(body.privacy_level)) ? String(body.privacy_level) : "city";
    const auto_expand_matches = body.auto_expand_matches === 0 || body.auto_expand_matches === false ? 0 : 1;

    const now = nowIso();
    await getDB().prepare(`
      INSERT INTO travel_profiles (id, uid, home_city, home_country, current_city, current_country, travel_mode, travel_start_date, travel_end_date, destination_cities, privacy_level, auto_expand_matches, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(uid) DO UPDATE SET
        home_city=excluded.home_city, home_country=excluded.home_country,
        current_city=excluded.current_city, current_country=excluded.current_country,
        travel_mode=excluded.travel_mode, travel_start_date=excluded.travel_start_date,
        travel_end_date=excluded.travel_end_date, destination_cities=excluded.destination_cities,
        privacy_level=excluded.privacy_level, auto_expand_matches=excluded.auto_expand_matches,
        updated_at=excluded.updated_at
    `).bind(
      `travel_${uid}`, uid,
      home_city, home_country, current_city, current_country,
      travel_mode, travel_start_date, travel_end_date,
      JSON.stringify(destination_cities), privacy_level, auto_expand_matches, now, now,
    ).run();
    const row = await getDB().prepare(`SELECT * FROM travel_profiles WHERE uid = ?`).bind(uid).first();
    return json(row, 200, c.req.header("origin"));
  });

  // Destination-aware match, venue, and traveler discovery
  app.get("/api/travel/discover", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `travel:discover:${uid}`, 60, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const db = getDB();
    let targetCity = (c.req.query("city") || "").trim();
    if (!targetCity) {
      const profile = await db.prepare(`SELECT current_city, home_city, destination_cities FROM travel_profiles WHERE uid = ?`)
        .bind(uid).first<{ current_city?: string; home_city?: string; destination_cities?: string }>();
      const cities = parseJsonArray(profile?.destination_cities ?? null);
      targetCity = (profile?.current_city || cities[0] || profile?.home_city || "").trim();
    }
    if (!targetCity) {
      const myProfile = await db.prepare(`SELECT city FROM profiles WHERE uid = ?`).bind(uid).first<{ city?: string }>();
      targetCity = (myProfile?.city || "").trim();
    }

    if (!targetCity) {
      return json({ city: "", matches: [], venues: [], travelers: [] }, 200, c.req.header("origin"));
    }

    const likePattern = `%${targetCity.toLowerCase()}%`;
    const [matchesRes, venuesRes, travelersRes] = await Promise.all([
      db.prepare(`
        SELECT p.uid, p.full_name, p.age, p.city, p.country, p.bio, p.interests, p.photos, p.verified
        FROM profiles p
        LEFT JOIN user_privacy_preferences upp ON upp.uid = p.uid
        WHERE p.uid != ?
          AND COALESCE(p.moderation_status, 'clear') = 'clear'
          AND COALESCE(p.incognito, 0) = 0
          AND COALESCE(upp.location_visibility, 'city') != 'hidden'
          AND (LOWER(COALESCE(p.city, '')) LIKE ? OR LOWER(COALESCE(p.location, '')) LIKE ?)
          AND NOT EXISTS (
            SELECT 1 FROM blocks b WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid) OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)
          )
        ORDER BY p.verified DESC, p.last_seen_at DESC
        LIMIT 20
      `).bind(uid, likePattern, likePattern, uid, uid).all<Record<string, unknown>>(),
      db.prepare(`
        SELECT id, name, category, address, city, country, rating, price_level, verified
        FROM meetup_venues
        WHERE status = 'published' AND LOWER(COALESCE(city, '')) LIKE ?
        ORDER BY verified DESC, rating DESC
        LIMIT 12
      `).bind(likePattern).all<Record<string, unknown>>(),
      db.prepare(`
        SELECT t.id, t.uid, t.title, t.destination_city, t.destination_country, t.start_date, t.end_date, t.purpose,
               p.full_name, p.photos, p.verified
        FROM travel_trips t
        JOIN profiles p ON p.uid = t.uid
        WHERE t.is_public = 1
          AND t.uid != ?
          AND t.status IN ('planned', 'ongoing')
          AND LOWER(t.destination_city) LIKE ?
          AND NOT EXISTS (
            SELECT 1 FROM blocks b WHERE (b.blocker_uid = ? AND b.blocked_uid = t.uid) OR (b.blocker_uid = t.uid AND b.blocked_uid = ?)
          )
        ORDER BY t.start_date ASC
        LIMIT 12
      `).bind(uid, likePattern, uid, uid).all<Record<string, unknown>>(),
    ]);

    const matches = (matchesRes.results || []).map((row) => ({
      uid: String(row.uid || ""),
      fullName: String(row.full_name || "Member"),
      age: row.age ? Number(row.age) : null,
      city: String(row.city || targetCity),
      country: row.country ? String(row.country) : null,
      bio: row.bio ? String(row.bio).slice(0, 180) : "",
      interests: parseJsonArray(typeof row.interests === "string" ? row.interests : null).slice(0, 6),
      photo: parseJsonArray(typeof row.photos === "string" ? row.photos : null)[0] || null,
      verified: Boolean(row.verified),
    }));

    return json(
      {
        city: targetCity,
        matches,
        venues: venuesRes.results || [],
        travelers: (travelersRes.results || []).map((t) => ({
          id: String(t.id),
          uid: String(t.uid),
          title: String(t.title),
          destinationCity: String(t.destination_city),
          destinationCountry: String(t.destination_country),
          startDate: String(t.start_date),
          endDate: String(t.end_date),
          purpose: String(t.purpose),
          fullName: String(t.full_name || "Traveler"),
          photo: parseJsonArray(typeof t.photos === "string" ? t.photos : null)[0] || null,
          verified: Boolean(t.verified),
        })),
      },
      200,
      c.req.header("origin"),
    );
  });

  // List trips
  app.get("/api/travel/trips", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM travel_trips WHERE uid = ? ORDER BY start_date DESC`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Create trip (automatically seeds a destination safety checklist alert)
  app.post("/api/travel/trips", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `travel:trip:${uid}`, 25, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    const destination_city = typeof body.destination_city === "string" ? body.destination_city.trim().slice(0, 80) : "";
    const destination_country = typeof body.destination_country === "string" && body.destination_country.trim()
      ? body.destination_country.trim().slice(0, 80)
      : "Unknown";
    const start_date = typeof body.start_date === "string" ? body.start_date.trim().slice(0, 40) : "";
    const end_date = typeof body.end_date === "string" ? body.end_date.trim().slice(0, 40) : "";
    const purpose = VALID_PURPOSES.has(String(body.purpose)) ? String(body.purpose) : "leisure";
    const is_public = body.is_public ? 1 : 0;
    const companion_uids = Array.isArray(body.companion_uids) ? body.companion_uids.slice(0, 10) : [];
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 800) : null;

    if (!title || !destination_city || !start_date || !end_date) {
      return err("title, destination_city, start_date, end_date required", 400, c.req.header("origin"));
    }
    if (end_date < start_date) {
      return err("end_date must be on or after start_date", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `trip_${uid}_${Date.now()}`;
    const db = getDB();
    await db.prepare(`
      INSERT INTO travel_trips (id, uid, title, destination_city, destination_country, start_date, end_date, purpose, status, is_public, companion_uids, notes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, ?, ?, ?, ?)
    `).bind(
      id, uid, title, destination_city, destination_country,
      start_date, end_date, purpose, is_public,
      JSON.stringify(companion_uids), notes, now, now,
    ).run();

    // Seed an actionable travel safety advisory checklist for the destination
    await db.prepare(`
      INSERT INTO travel_safety_alerts (id, trip_id, uid, alert_type, severity, title, description, source, expires_at, is_read, created_at)
      VALUES (?, ?, ?, 'travel_advisory', 'low', ?, ?, 'meetzo_travel_safety', ?, 0, ?)
    `).bind(
      `alert_${crypto.randomUUID()}`,
      id,
      uid,
      `Travel Safety Checklist: ${destination_city}`,
      `Share your ${destination_city} trip itinerary with a trusted contact, pick public verified venues for first meetups, and check in upon arrival.`,
      end_date,
      now,
    ).run();

    return json(
      { id, uid, title, destination_city, destination_country, start_date, end_date, purpose, status: "planned", is_public, created_at: now },
      201,
      c.req.header("origin"),
    );
  });

  // Get trip
  app.get("/api/travel/trips/:id", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first();
    if (!row) return err("Trip not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Update trip (status lifecycle + auto-sync travel_profiles when set to 'ongoing')
  app.patch("/api/travel/trips/:id", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const db = getDB();
    const existing = await db.prepare(`SELECT * FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first<Record<string, unknown>>();
    if (!existing) return err("Trip not found", 404, c.req.header("origin"));

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 120) : String(existing.title);
    const status = body.status !== undefined
      ? (VALID_STATUSES.has(String(body.status)) ? String(body.status) : null)
      : String(existing.status);
    if (!status) return err("Invalid trip status", 400, c.req.header("origin"));

    const purpose = body.purpose !== undefined && VALID_PURPOSES.has(String(body.purpose)) ? String(body.purpose) : String(existing.purpose);
    const is_public = body.is_public !== undefined ? (body.is_public ? 1 : 0) : Number(existing.is_public || 0);
    const notes = body.notes !== undefined ? (typeof body.notes === "string" ? body.notes.trim().slice(0, 800) : null) : (existing.notes as string | null);
    const now = nowIso();

    await db.prepare(`
      UPDATE travel_trips
      SET title = ?, status = ?, purpose = ?, is_public = ?, notes = ?, updated_at = ?
      WHERE id = ? AND uid = ?
    `).bind(title, status, purpose, is_public, notes, now, id, uid).run();

    if (status === "ongoing") {
      await db.prepare(`
        INSERT INTO travel_profiles (id, uid, current_city, current_country, travel_mode, travel_start_date, travel_end_date, destination_cities, privacy_level, auto_expand_matches, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'city', 1, ?, ?)
        ON CONFLICT(uid) DO UPDATE SET
          current_city = excluded.current_city,
          current_country = excluded.current_country,
          travel_mode = 1,
          travel_start_date = excluded.travel_start_date,
          travel_end_date = excluded.travel_end_date,
          updated_at = excluded.updated_at
      `).bind(
        `travel_${uid}`, uid,
        String(existing.destination_city), String(existing.destination_country),
        String(existing.start_date), String(existing.end_date),
        JSON.stringify([String(existing.destination_city)]),
        now, now,
      ).run();
    }

    const updated = await db.prepare(`SELECT * FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first();
    return json(updated, 200, c.req.header("origin"));
  });

  // Delete trip
  app.delete("/api/travel/trips/:id", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const res = await getDB().prepare(`DELETE FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).run();
    if (!res.meta?.changes) return err("Trip not found", 404, c.req.header("origin"));
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  // Trip safety check-ins
  app.get("/api/travel/trips/:id/checkins", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const owned = await getDB().prepare(`SELECT id FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first();
    if (!owned) return err("Trip not found", 404, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM travel_trip_checkins WHERE trip_id = ? AND uid = ? ORDER BY created_at DESC LIMIT 30`).bind(id, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/travel/trips/:id/checkin", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const db = getDB();
    const trip = await db.prepare(`SELECT id, destination_city FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first<{ id: string; destination_city: string }>();
    if (!trip) return err("Trip not found", 404, c.req.header("origin"));

    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const status = VALID_CHECKIN_STATUSES.has(String(body.status)) ? String(body.status) : "safe";
    const location_label = typeof body.location_label === "string" ? body.location_label.trim().slice(0, 120) : trip.destination_city;
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 400) : null;
    const now = nowIso();
    const checkinId = `tchk_${crypto.randomUUID()}`;

    await db.prepare(`
      INSERT INTO travel_trip_checkins (id, trip_id, uid, status, location_label, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(checkinId, id, uid, status, location_label, note, now).run();

    if (status === "need_help" || status === "delayed") {
      await db.prepare(`
        INSERT INTO travel_safety_alerts (id, trip_id, uid, alert_type, severity, title, description, source, is_read, created_at)
        VALUES (?, ?, ?, 'security', ?, ?, ?, 'travel_checkin', 0, ?)
      `).bind(
        `alert_${crypto.randomUUID()}`,
        id,
        uid,
        status === "need_help" ? "high" : "medium",
        status === "need_help" ? `Urgent Travel Check-in (${location_label})` : `Delayed Check-in (${location_label})`,
        note || "Triggered from Travel Mode safety check-in. Reach out to your trusted contacts or local emergency services if needed.",
        now,
      ).run();
    }

    return json({ ok: true, id: checkinId, trip_id: id, status, location_label, note, created_at: now }, 201, c.req.header("origin"));
  });

  // Safety alerts for trip
  app.get("/api/travel/trips/:id/alerts", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const rows = await getDB().prepare(`SELECT * FROM travel_safety_alerts WHERE trip_id = ? AND uid = ? ORDER BY created_at DESC`).bind(id, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/travel/trips/:id/alerts", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const { alert_type, severity, title, description, source, expires_at } = body;
    const id = c.req.param("id");
    if (!alert_type || !title) return err("alert_type and title required", 400, c.req.header("origin"));
    const owned = await getDB().prepare(`SELECT id FROM travel_trips WHERE id = ? AND uid = ?`).bind(id, uid).first();
    if (!owned) return err("Trip not found", 404, c.req.header("origin"));

    const now = nowIso();
    const alertId = `alert_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO travel_safety_alerts (id, trip_id, uid, alert_type, severity, title, description, source, expires_at, is_read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).bind(alertId, id, uid, String(alert_type), String(severity || "medium"), String(title), description ? String(description) : null, String(source || "system"), expires_at ? String(expires_at) : null, now).run();
    return json({ id: alertId, trip_id: id, created_at: now }, 201, c.req.header("origin"));
  });

  // Mark alert read
  app.patch("/api/travel/alerts/:id/read", async (c) => {
    const uid = requireAuth(c as Ctx);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    await getDB().prepare(`UPDATE travel_safety_alerts SET is_read = 1 WHERE id = ? AND uid = ?`).bind(id, uid).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });
}
