// Meetzo Safety Enhancements Module
// Video verification, emergency SOS, location sharing, background checks, consent management

import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso, safeEqual } from "../shared/common.js";
import { requireAdminAccess } from "./adminAccess.js";
import { sendTransactionalEmail } from "./mailer.js";
import { appendConsentHistory } from "./dataGovernance.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

function hashEmergencyContactCode(code: string): string {
  const secret = process.env.OTP_SECRET || process.env.JWT_SECRET || "meetzo-development-emergency-code";
  return crypto.createHmac("sha256", secret).update(code).digest("hex");
}

// ---------------------------------------------------------------------------
// Video Verification
// ---------------------------------------------------------------------------

export async function handleRequestVideoVerification(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Video verification is unavailable until a verified video provider and review workflow are configured", 503);
}

export async function handleGetVideoVerificationStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const verification = await getDB().prepare("SELECT * FROM video_verifications WHERE uid = ? ORDER BY created_at DESC LIMIT 1").bind(auth.uid).first<Record<string, unknown>>();

  if (!verification) return json({ verification: null });

  return json({ verification });
}

export async function handleStartVideoVerification(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Video verification sessions are not configured", 503);
}

export async function handleCompleteVideoVerification(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  if (!await requireAdminAccess(c, "manager")) return err("Moderator access required", 403);
  return err("Verification results require a configured evidence and audit workflow", 503);
}

// ---------------------------------------------------------------------------
// Emergency Contacts
// ---------------------------------------------------------------------------

export async function handleAddEmergencyContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { name: string; phone: string; email?: string; relationship: 'family' | 'friend' | 'partner' | 'roommate' | 'colleague' | 'other'; priority?: number; canReceiveLocation?: boolean; canReceiveSosAlerts?: boolean };
  const { name, phone, email, relationship, priority = 1, canReceiveLocation = true, canReceiveSosAlerts = true } = body;

  const cleanName = typeof name === "string" ? name.trim().slice(0, 100) : "";
  const cleanPhone = typeof phone === "string" ? phone.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  const relationships = new Set(["family", "friend", "partner", "roommate", "colleague", "other"]);
  if (!cleanName || !/^\+?[0-9 ()-]{7,24}$/.test(cleanPhone) || !cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || !relationships.has(relationship)) {
    return err("A valid name, phone, email, and relationship are required", 400);
  }
  if (!Number.isInteger(priority) || priority < 1 || priority > 5) return err("Priority must be an integer from 1-5", 400);
  if (typeof canReceiveLocation !== "boolean" || typeof canReceiveSosAlerts !== "boolean") return err("Location and SOS preferences must be booleans", 400);

  const rl = await checkRateLimit(getDB(), `safety:emergency_contact:add:${auth.uid}`, 5, 3600_000, true);
  if (!rl.allowed) return err("Too many contact verification attempts. Try again later.", 429);

  // Check limit
  const count = await getDB().prepare("SELECT COUNT(*) as cnt FROM emergency_contacts WHERE uid = ?").bind(auth.uid).first<{ cnt: number }>();
  if ((count?.cnt || 0) >= 5) return err("Maximum 5 emergency contacts", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const verificationCode = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
  const verificationCodeHash = hashEmergencyContactCode(verificationCode);

  await getDB().prepare(`
    INSERT INTO emergency_contacts (id, uid, name, phone, email, relationship, priority, can_receive_location, can_receive_sos_alerts, is_verified, verification_code_hash, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).bind(id, auth.uid, cleanName, cleanPhone, cleanEmail, relationship, priority, canReceiveLocation ? 1 : 0, canReceiveSosAlerts ? 1 : 0, verificationCodeHash, createdAt, createdAt).run();

  const sent = await sendTransactionalEmail({
    to: cleanEmail,
    subject: "Verify your Meetzo emergency contact",
    heading: "Emergency contact verification",
    paragraphs: [`${cleanName}, a Meetzo member added this email as an emergency contact.`, `Your one-time verification code is ${verificationCode}. It expires in 15 minutes.`, "If you did not expect this message, you can ignore it."],
  });
  if (!sent) {
    await getDB().prepare("DELETE FROM emergency_contacts WHERE id = ? AND uid = ?").bind(id, auth.uid).run();
    return err("The verification email could not be sent. No contact was added.", 503);
  }

  return json({ contact: { id, name: cleanName, phone: cleanPhone, email: cleanEmail, relationship, priority, canReceiveLocation, canReceiveSosAlerts, isVerified: false, createdAt } }, 201);
}

export async function handleGetEmergencyContacts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const contacts = await getDB().prepare("SELECT id, name, phone, email, relationship, priority, can_receive_location, can_receive_sos_alerts, is_verified, verified_at, created_at, updated_at FROM emergency_contacts WHERE uid = ? ORDER BY priority, created_at").bind(auth.uid).all<Record<string, unknown>>();

  return json({ emergencyContacts: contacts.results || [] });
}

export async function handleVerifyEmergencyContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const contactId = c.req.param("contactId");
  const body = await c.req.json().catch(() => ({})) as { code: string };
  const { code } = body;

  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return err("A six-digit verification code is required", 400);
  const rl = await checkRateLimit(getDB(), `safety:emergency_contact:verify:${auth.uid}`, 10, 3600_000, true);
  if (!rl.allowed) return err("Too many verification attempts. Try again later.", 429);

  const contact = await getDB().prepare("SELECT * FROM emergency_contacts WHERE id = ? AND uid = ?").bind(contactId, auth.uid).first<Record<string, unknown>>();
  if (!contact) return err("Contact not found", 404);
  if (contact.is_verified) return err("Already verified", 400);
  const codeSentAt = Date.parse(String(contact.updated_at || contact.created_at || ""));
  if (!Number.isFinite(codeSentAt) || Date.now() - codeSentAt > 15 * 60_000) {
    return err("Verification code expired. Remove the contact and add it again.", 410);
  }

  const codeHash = hashEmergencyContactCode(code);
  if (typeof contact.verification_code_hash !== "string" || !safeEqual(codeHash, contact.verification_code_hash)) return err("Invalid code", 400);

  const verifiedAt = nowIso();
  const updated = await getDB().prepare("UPDATE emergency_contacts SET is_verified = 1, verification_code_hash = NULL, verified_at = ?, updated_at = ? WHERE id = ? AND uid = ? AND is_verified = 0").bind(verifiedAt, verifiedAt, contactId, auth.uid).run();
  if (Number(updated.meta?.changes ?? 0) === 0) return err("Emergency contact was already verified", 409);

  return json({ ok: true, verifiedAt });
}

export async function handleUpdateEmergencyContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const contactId = c.req.param("contactId");
  const body = await c.req.json().catch(() => ({})) as { name?: string; phone?: string; email?: string; relationship?: string; priority?: number; canReceiveLocation?: boolean; canReceiveSosAlerts?: boolean };
  const current = await getDB().prepare("SELECT email FROM emergency_contacts WHERE id = ? AND uid = ?").bind(contactId, auth.uid).first<{ email: string | null }>();
  if (!current) return err("Contact not found", 404);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) return err("Invalid name", 400);
    updates.push("name = ?"); params.push(body.name.trim().slice(0, 100));
  }
  if (body.phone !== undefined) {
    if (typeof body.phone !== "string" || !/^\+?[0-9 ()-]{7,24}$/.test(body.phone.trim())) return err("Invalid phone number", 400);
    updates.push("phone = ?"); params.push(body.phone.trim());
  }
  if (body.email !== undefined) {
    if (typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return err("A valid email is required", 400);
    const email = body.email.trim().toLowerCase();
    if (email !== String(current.email || "").toLowerCase()) {
      const rl = await checkRateLimit(getDB(), `safety:emergency_contact:email:${auth.uid}`, 5, 3600_000, true);
      if (!rl.allowed) return err("Too many verification email attempts. Try again later.", 429);
      const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");
      const sent = await sendTransactionalEmail({
        to: email,
        subject: "Verify your Meetzo emergency contact",
        heading: "Emergency contact verification",
        paragraphs: [`Your one-time verification code is ${code}. It expires in 15 minutes.`, "If you did not expect this message, you can ignore it."],
      });
      if (!sent) return err("The verification email could not be sent. The contact was not changed.", 503);
      updates.push("email = ?", "is_verified = 0", "verified_at = NULL", "verification_code_hash = ?");
      params.push(email, hashEmergencyContactCode(code));
    }
  }
  if (body.relationship !== undefined) {
    if (!["family", "friend", "partner", "roommate", "colleague", "other"].includes(body.relationship)) return err("Invalid relationship", 400);
    updates.push("relationship = ?"); params.push(body.relationship);
  }
  if (body.priority !== undefined) {
    if (!Number.isInteger(body.priority) || body.priority < 1 || body.priority > 5) return err("Priority must be an integer from 1-5", 400);
    updates.push("priority = ?"); params.push(body.priority);
  }
  if (body.canReceiveLocation !== undefined) {
    if (typeof body.canReceiveLocation !== "boolean") return err("canReceiveLocation must be a boolean", 400);
    updates.push("can_receive_location = ?"); params.push(body.canReceiveLocation ? 1 : 0);
  }
  if (body.canReceiveSosAlerts !== undefined) {
    if (typeof body.canReceiveSosAlerts !== "boolean") return err("canReceiveSosAlerts must be a boolean", 400);
    updates.push("can_receive_sos_alerts = ?"); params.push(body.canReceiveSosAlerts ? 1 : 0);
  }

  if (updates.length === 0) return err("No updates provided", 400);

  updates.push("updated_at = ?");
  params.push(nowIso());
  params.push(contactId);
  params.push(auth.uid);

  const result = await getDB().prepare(`UPDATE emergency_contacts SET ${updates.join(", ")} WHERE id = ? AND uid = ?`).bind(...params).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Contact not found", 404);

  return json({ ok: true });
}

export async function handleDeleteEmergencyContact(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const contactId = c.req.param("contactId");

  const result = await getDB().prepare("DELETE FROM emergency_contacts WHERE id = ? AND uid = ?").bind(contactId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Contact not found", 404);

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// SOS Alerts
// ---------------------------------------------------------------------------

export async function handleTriggerSOS(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const rate = await checkRateLimit(getDB(), `safety:sos:${auth.uid}`, 3, 30 * 60_000, true);
  if (!rate.allowed) return err("Too many SOS alerts. If you are in immediate danger, contact local emergency services.", 429);

  const body = await c.req.json().catch(() => ({})) as {
    triggerType: 'manual_button' | 'shake_gesture' | 'voice_command' | 'timer_expired' | 'check_in_missed' | 'automatic_detection';
    latitude?: number;
    longitude?: number;
    accuracyMeters?: number;
    locationAddress?: string;
    message?: string;
    alertLevel?: number;
  };

  const { triggerType, latitude, longitude, accuracyMeters, locationAddress, message, alertLevel = 3 } = body;

  if (!["manual_button", "shake_gesture", "voice_command", "timer_expired", "check_in_missed", "automatic_detection"].includes(triggerType)) return err("Invalid triggerType", 400);
  if (!Number.isInteger(alertLevel) || alertLevel < 1 || alertLevel > 5) return err("alertLevel must be 1-5", 400);
  if (latitude !== undefined && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) return err("Invalid latitude", 400);
  if (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) return err("Invalid longitude", 400);
  if (accuracyMeters !== undefined && (!Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 100_000)) return err("Invalid location accuracy", 400);

  // Get verified emergency contacts
  const contacts = await getDB().prepare("SELECT id, name, email, can_receive_location FROM emergency_contacts WHERE uid = ? AND is_verified = 1 AND can_receive_sos_alerts = 1 AND email IS NOT NULL AND email <> '' ORDER BY priority").bind(auth.uid).all<Record<string, unknown>>();

  if (contacts.results?.length === 0) {
    return err("No verified emergency contacts. Add and verify contacts first.", 400);
  }

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO sos_alerts (id, uid, trigger_type, latitude, longitude, accuracy_meters, location_address, status, alert_level, message, audio_recording_url, video_recording_url, responders_notified_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, '[]', ?, ?)
  `).bind(id, auth.uid, triggerType, latitude ?? null, longitude ?? null, accuracyMeters ?? null, typeof locationAddress === "string" ? locationAddress.slice(0, 300) : null, alertLevel, typeof message === "string" ? message.slice(0, 500) : null, null, null, createdAt, createdAt).run();

  const notified = await notifyEmergencyContacts(id, auth.uid, contacts.results || [], { latitude, longitude, locationAddress, message, alertLevel, triggerType });
  if (notified.length === 0) {
    const endedAt = nowIso();
    await getDB().prepare("UPDATE sos_alerts SET status = 'cancelled', resolved_at = ?, resolved_by = ?, resolution_notes = ?, updated_at = ? WHERE id = ?")
      .bind(endedAt, auth.uid, "No emergency contact notification could be delivered", endedAt, id).run();
    return err("The alert was not delivered. Contact local emergency services directly if you need urgent help.", 503);
  }

  return json({ sosAlert: { id, status: 'active', alertLevel, createdAt, contactsNotified: notified.length, notificationFailures: contacts.results!.length - notified.length } }, 202);
}

async function notifyEmergencyContacts(sosId: string, userUid: string, contacts: Record<string, unknown>[], details: Record<string, unknown>): Promise<Array<{ contact_id: string; notified_at: string }>> {
  const user = await getDB().prepare("SELECT full_name FROM profiles WHERE uid = ?").bind(userUid).first<{ full_name: string }>();
  const userName = (user?.full_name || "A Meetzo member").slice(0, 100);
  const delivered = await Promise.all(contacts.map(async (contact) => {
    if (typeof contact.email !== "string") return null;
    const canShareLocation = Boolean(contact.can_receive_location);
    const location = canShareLocation
      ? [details.locationAddress, details.latitude, details.longitude].filter((value) => value !== undefined && value !== null && value !== "").join(" · ")
      : "The member did not share location details.";
    const sent = await sendTransactionalEmail({
      to: contact.email,
      subject: "Meetzo safety alert",
      heading: "A Meetzo member needs help",
      paragraphs: [
        `${userName} triggered a safety alert.`,
        typeof details.message === "string" && details.message ? `Message: ${details.message.slice(0, 500)}` : "No message was included.",
        location ? `Shared location: ${location}` : "No location was shared.",
        "Please contact the member directly and contact local emergency services if there is immediate danger.",
        `Alert reference: ${sosId}`,
      ],
    });
    return sent ? { contact_id: String(contact.id), notified_at: nowIso() } : null;
  }));
  const notified = delivered.filter((entry): entry is { contact_id: string; notified_at: string } => entry !== null);
  if (notified.length > 0) {
    await getDB().prepare("UPDATE sos_alerts SET responders_notified_json = ? WHERE id = ?")
      .bind(JSON.stringify(notified.map((entry) => ({ ...entry, acknowledged_at: null }))), sosId).run();
  }
  return notified;
}

export async function handleGetSOSAlerts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const alerts = await getDB().prepare("SELECT * FROM sos_alerts WHERE uid = ? ORDER BY created_at DESC LIMIT 20").bind(auth.uid).all<Record<string, unknown>>();

  return json({ sosAlerts: alerts.results || [] });
}

export async function handleAcknowledgeSOS(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const sosId = c.req.param("sosId");

  const alert = await getDB().prepare("SELECT * FROM sos_alerts WHERE id = ? AND status = 'active'").bind(sosId).first<Record<string, unknown>>();
  if (!alert) return err("SOS alert not found or not active", 404);

  if (alert.uid !== auth.uid) return err("Not authorized", 403);

  const acknowledgedAt = nowIso();
  const updated = await getDB().prepare("UPDATE sos_alerts SET status = 'acknowledged', acknowledged_at = ?, updated_at = ? WHERE id = ? AND uid = ? AND status = 'active'").bind(acknowledgedAt, acknowledgedAt, sosId, auth.uid).run();
  if (Number(updated.meta?.changes ?? 0) === 0) return err("SOS alert is no longer active", 409);

  return json({ ok: true, acknowledgedAt });
}

export async function handleResolveSOS(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const sosId = c.req.param("sosId");
  const body = await c.req.json().catch(() => ({})) as { resolution: 'resolved' | 'false_alarm' | 'cancelled'; notes?: string };
  const { resolution, notes = '' } = body;

  const alert = await getDB().prepare("SELECT * FROM sos_alerts WHERE id = ?").bind(sosId).first<Record<string, unknown>>();
  if (!alert) return err("SOS alert not found", 404);

  if (alert.uid !== auth.uid) return err("Not authorized", 403);
  if (!["resolved", "false_alarm", "cancelled"].includes(resolution)) return err("Invalid resolution", 400);
  if (typeof notes !== "string" || notes.length > 500) return err("Resolution notes must be at most 500 characters", 400);
  if (!["active", "acknowledged"].includes(String(alert.status))) return err("SOS alert is already closed", 409);

  const resolvedAt = nowIso();
  const updated = await getDB().prepare("UPDATE sos_alerts SET status = ?, resolved_at = ?, resolved_by = ?, resolution_notes = ?, updated_at = ? WHERE id = ? AND uid = ? AND status IN ('active', 'acknowledged')").bind(resolution, resolvedAt, auth.uid, notes, resolvedAt, sosId, auth.uid).run();
  if (Number(updated.meta?.changes ?? 0) === 0) return err("SOS alert is already closed", 409);

  return json({ ok: true, resolution, resolvedAt });
}

// ---------------------------------------------------------------------------
// Date Location Sharing
// ---------------------------------------------------------------------------

export async function handleCreateDateLocationShare(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as {
    dateSafetyPlanId?: string;
    matchId: string;
    shareType: 'live_continuous' | 'periodic_checkins' | 'arrival_departure_only' | 'sos_only';
    trustedContactIds: string[];
    shareStartAt: string;
    shareEndAt: string;
    checkInSchedule?: Array<{ time: string; required: boolean }>;
    autoSosOnMissedCheckins?: number;
  };

  const { dateSafetyPlanId, matchId, shareType, trustedContactIds, shareStartAt, shareEndAt, checkInSchedule = [], autoSosOnMissedCheckins = 3 } = body;

  if (!matchId || !shareType || !trustedContactIds.length || !shareStartAt || !shareEndAt) return err("Required fields missing", 400);

  // Verify match
  const match = await getDB().prepare("SELECT users FROM matches WHERE id = ?").bind(matchId).first<{ users: string }>();
  if (!match) return err("Match not found", 404);
  const users = JSON.parse(match.users) as string[];
  if (!users.includes(auth.uid)) return err("Not your match", 403);

  // Verify trusted contacts belong to user
  const contacts = await getDB().prepare(`SELECT id FROM emergency_contacts WHERE uid = ? AND id IN (${trustedContactIds.map(() => '?').join(',')}) AND is_verified = 1`).bind(auth.uid, ...trustedContactIds).all<{ id: string }>();
  if (contacts.results?.length !== trustedContactIds.length) return err("Some trusted contacts not found or not verified", 400);

  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO date_location_shares (id, uid, date_safety_plan_id, match_id, share_type, trusted_contact_ids_json, share_start_at, share_end_at, status, check_in_schedule_json, auto_sos_on_missed_checkins, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)
  `).bind(id, auth.uid, dateSafetyPlanId || null, matchId, shareType, JSON.stringify(trustedContactIds), shareStartAt, shareEndAt, JSON.stringify(checkInSchedule), autoSosOnMissedCheckins, createdAt, createdAt).run();

  return json({ locationShare: { id, shareType, shareStartAt, shareEndAt, status: 'scheduled', createdAt } });
}

export async function handleUpdateLocationShare(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const shareId = c.req.param("shareId");
  const body = await c.req.json().catch(() => ({})) as { latitude: number; longitude: number; accuracyMeters?: number; batteryLevel?: number; networkType?: string };

  const { latitude, longitude, accuracyMeters, batteryLevel, networkType } = body;

  if (latitude === undefined || longitude === undefined) return err("latitude and longitude required", 400);

  const share = await getDB().prepare("SELECT * FROM date_location_shares WHERE id = ? AND uid = ? AND status = 'active'").bind(shareId, auth.uid).first<Record<string, unknown>>();
  if (!share) return err("Location share not found or not active", 404);

  const now = nowIso();
  const locationUpdate = { lat: latitude, lon: longitude, accuracy: accuracyMeters, timestamp: now, batteryLevel, networkType };

  await getDB().prepare(`
    UPDATE date_location_shares
    SET location_updates_json = json_insert(location_updates_json, '$[#]', ?), updated_at = ?
    WHERE id = ?
  `).bind(JSON.stringify(locationUpdate), now, shareId).run();

  // Check if check-in is due (for periodic check-ins)
  // In production, this would be handled by a background worker

  return json({ ok: true, timestamp: now });
}

export async function handleEndLocationShare(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const shareId = c.req.param("shareId");

  const result = await getDB().prepare("UPDATE date_location_shares SET status = 'ended', actual_end_at = ?, updated_at = ? WHERE id = ? AND uid = ?").bind(nowIso(), nowIso(), shareId, auth.uid).run();
  if (Number(result.meta?.changes ?? 0) === 0) return err("Location share not found", 404);

  return json({ ok: true });
}

export async function handleGetActiveLocationShares(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  // Get shares where user is the sharer
  const ownShares = await getDB().prepare("SELECT * FROM date_location_shares WHERE uid = ? AND status IN ('scheduled', 'active') ORDER BY share_start_at").bind(auth.uid).all<Record<string, unknown>>();

  // Get shares where user is a trusted contact
  const contactShares = await getDB().prepare(`
    SELECT dls.*, p.full_name as sharer_name
    FROM date_location_shares dls
    JOIN profiles p ON p.uid = dls.uid
    WHERE dls.status IN ('scheduled', 'active')
    AND dls.trusted_contact_ids_json LIKE ?
    ORDER BY dls.share_start_at
  `).bind(`%${auth.uid}%`).all<Record<string, unknown>>();

  return json({
    ownShares: ownShares.results || [],
    contactShares: contactShares.results || []
  });
}

// ---------------------------------------------------------------------------
// Background Checks
// ---------------------------------------------------------------------------

export async function handleRequestBackgroundCheck(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  return err("Background checks are unavailable until a compliant provider and consent workflow are configured", 503);
}

export async function handleGetBackgroundCheckStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const checkId = c.req.param("checkId");

  const check = await getDB().prepare("SELECT * FROM background_checks WHERE id = ? AND uid = ?").bind(checkId, auth.uid).first<Record<string, unknown>>();
  if (!check) return err("Background check not found", 404);

  return json({ backgroundCheck: check });
}

// ---------------------------------------------------------------------------
// Consent Management
// ---------------------------------------------------------------------------

export async function handleGetConsentRecords(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const consents = await getDB().prepare("SELECT * FROM consent_records WHERE uid = ? ORDER BY consent_type, updated_at DESC").bind(auth.uid).all<Record<string, unknown>>();

  return json({ consents: consents.results || [] });
}

export async function handleUpdateConsent(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { consentType?: string; status?: string; version?: string; expiresAt?: string | null; metadata?: Record<string, unknown> };
  const { consentType, status, expiresAt } = body;

  const validTypes = ['data_processing', 'marketing_emails', 'push_notifications', 'location_tracking', 'analytics', 'ai_profiling', 'chat_recording', 'video_call_recording', 'photo_analysis', 'third_party_sharing', 'research_participation', 'matchmaking', 'safety_features', 'emergency_contacts'];
  if (typeof consentType !== "string" || !validTypes.includes(consentType)) return err("Invalid consent type", 400);
  if (status !== "granted" && status !== "denied" && status !== "withdrawn") return err("Invalid consent status", 400);
  const version = typeof body.version === "string" && body.version.trim() ? body.version.trim().slice(0, 40) : "1.0";
  const metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {};
  const hasExpiry = Object.prototype.hasOwnProperty.call(body, "expiresAt");
  if (hasExpiry && expiresAt !== null && (typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt)))) {
    return err("expiresAt must be a valid date or null", 400);
  }

  const now = nowIso();
  const grantedAt = status === "granted" ? now : null;
  const deniedAt = status === "denied" ? now : null;
  const withdrawnAt = status === "withdrawn" ? now : null;

  // Capture the previous status before the upsert so the governance ledger can
  // record an accurate transition. A missing row means "no prior choice".
  const previous = await getDB().prepare(
    "SELECT status FROM consent_records WHERE uid = ? AND consent_type = ?"
  ).bind(auth.uid, consentType).first<{ status: string }>();

  await getDB().prepare(`
    INSERT INTO consent_records (id, uid, consent_type, status, version, granted_at, denied_at, withdrawn_at, expires_at, ip_address, user_agent, jurisdiction, metadata_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(uid, consent_type) DO UPDATE SET
      status = excluded.status,
      version = excluded.version,
      granted_at = CASE WHEN excluded.status = 'granted' THEN excluded.granted_at ELSE consent_records.granted_at END,
      denied_at = CASE WHEN excluded.status = 'denied' THEN excluded.denied_at ELSE consent_records.denied_at END,
      withdrawn_at = CASE WHEN excluded.status = 'withdrawn' THEN excluded.withdrawn_at ELSE consent_records.withdrawn_at END,
      expires_at = CASE WHEN ? = 1 THEN excluded.expires_at ELSE consent_records.expires_at END,
      metadata_json = excluded.metadata_json,
      updated_at = excluded.updated_at
  `).bind(crypto.randomUUID(), auth.uid, consentType, status, version,
    grantedAt, deniedAt, withdrawnAt,
    hasExpiry ? expiresAt ?? null : null, null, null, 'global', JSON.stringify(metadata), now, now,
    hasExpiry ? 1 : 0).run();

  // Append the transition to the append-only governance ledger and keep the
  // denormalized consent_preferences row in sync. Failure here must not break
  // the consent write itself, but it is logged so the gap is visible.
  try {
    await appendConsentHistory(
      auth.uid,
      consentType,
      previous?.status ?? null,
      status,
      version,
      "user_action",
      auth.uid,
      { expiresAt: hasExpiry ? expiresAt ?? null : undefined },
    );
  } catch (historyError) {
    console.error("consent history append failed:", historyError instanceof Error ? historyError.name : "unknown");
  }

  return json({ ok: true });
}

export async function handleGetConsentStatus(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const consentType = c.req.query("consent_type");

  let sql = "SELECT * FROM consent_records WHERE uid = ?";
  const params = [auth.uid];

  if (consentType) { sql += " AND consent_type = ?"; params.push(consentType); }

  const consents = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Return as map for easy lookup
  const consentMap: Record<string, { status: string; version: string; updatedAt: string }> = {};
  for (const c of consents.results || []) {
    consentMap[c.consent_type as string] = { status: c.status as string, version: c.version as string, updatedAt: c.updated_at as string };
  }

  return json({ consents: consentMap });
}

// ---------------------------------------------------------------------------
// Safety Resources
// ---------------------------------------------------------------------------

export async function handleGetSafetyResources(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const category = c.req.query("category");
  const language = c.req.query("language") || "en";
  const featured = c.req.query("featured") === "true";

  let sql = "SELECT * FROM safety_resources WHERE language = ?";
  const params = [language];

  if (category) { sql += " AND category = ?"; params.push(category); }
  if (featured) { sql += " AND is_featured = 1"; }

  sql += " ORDER BY is_featured DESC, display_order, created_at";

  const resources = await getDB().prepare(sql).bind(...params).all<Record<string, unknown>>();

  // Get user interactions
  const resourceIds = (resources.results || []).map(r => r.id);
  let interactions = new Map();
  if (resourceIds.length > 0) {
    const userInteractions = await getDB().prepare(`SELECT resource_id, interaction_type, completed_at FROM user_safety_interactions WHERE uid = ? AND resource_id IN (${resourceIds.map(() => '?').join(',')})`).bind(auth.uid, ...resourceIds).all<Record<string, unknown>>();
    interactions = new Map(userInteractions.results?.map(i => [`${i.resource_id}_${i.interaction_type}`, i]) || []);
  }

  return json({
    resources: (resources.results || []).map(r => ({
      ...r,
      content: JSON.parse(r.content_json as string),
      userInteraction: interactions.get(`${r.id}_viewed`) || interactions.get(`${r.id}_completed`) || interactions.get(`${r.id}_bookmarked`) || null
    }))
  });
}

export async function handleTrackSafetyInteraction(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { resourceId: string; interactionType: 'viewed' | 'completed' | 'bookmarked' | 'shared' | 'rated_helpful' | 'rated_not_helpful'; timeSpentSeconds?: number };
  const { resourceId, interactionType, timeSpentSeconds } = body;

  if (typeof resourceId !== "string" || !resourceId || !["viewed", "completed", "bookmarked", "shared", "rated_helpful", "rated_not_helpful"].includes(interactionType)) return err("A valid resourceId and interactionType are required", 400);
  if (timeSpentSeconds !== undefined && (!Number.isInteger(timeSpentSeconds) || timeSpentSeconds < 0 || timeSpentSeconds > 86_400)) return err("timeSpentSeconds must be an integer from 0 to 86400", 400);
  const resource = await getDB().prepare("SELECT id FROM safety_resources WHERE id = ?").bind(resourceId).first<{ id: string }>();
  if (!resource) return err("Safety resource not found", 404);

  const completedAt = interactionType === 'completed' ? nowIso() : null;

  await getDB().prepare(`
    INSERT INTO user_safety_interactions (uid, resource_id, interaction_type, time_spent_seconds, completed_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid, resource_id, interaction_type) DO UPDATE SET
      time_spent_seconds = excluded.time_spent_seconds,
      completed_at = excluded.completed_at
  `).bind(auth.uid, resourceId, interactionType, timeSpentSeconds ?? null, completedAt).run();

  // Update resource view count
  if (interactionType === 'viewed') {
    await getDB().prepare("UPDATE safety_resources SET view_count = view_count + 1 WHERE id = ?").bind(resourceId).run();
  } else if (interactionType === 'rated_helpful') {
    await getDB().prepare("UPDATE safety_resources SET helpful_votes = helpful_votes + 1 WHERE id = ?").bind(resourceId).run();
  }

  return json({ ok: true });
}

// ---------------------------------------------------------------------------
// Safety Score
// ---------------------------------------------------------------------------

export async function handleGetSafetyScore(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const targetUid = c.req.query("uid") || auth.uid;
  const isOwn = targetUid === auth.uid;

  let score = await getDB().prepare("SELECT * FROM user_safety_scores WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();

  if (!score) {
    if (!isOwn) return json({ safetyScore: { overallScore: 50 } });
    // Initialize
    const initializedAt = nowIso();
    await getDB().prepare("INSERT INTO user_safety_scores (uid, overall_score, verification_score, behavior_score, engagement_score, community_score, updated_at) VALUES (?, 50, 0, 50, 50, 50, ?) ON CONFLICT(uid) DO NOTHING").bind(targetUid, initializedAt).run();
    score = await getDB().prepare("SELECT * FROM user_safety_scores WHERE uid = ?").bind(targetUid).first<Record<string, unknown>>();
    if (!score) return err("Safety score is temporarily unavailable", 503);
  }

  // Don't show detailed breakdown to other users
  if (!isOwn) {
    return json({ safetyScore: { overallScore: score.overall_score } });
  }

  return json({ safetyScore: score });
}

// ---------------------------------------------------------------------------
// Date Check-ins
// ---------------------------------------------------------------------------

export async function handleCreateDateCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => ({})) as { dateSafetyPlanId?: string; checkinType?: string; scheduledAt?: string };
  const { dateSafetyPlanId, checkinType, scheduledAt } = body;

  const scheduledMs = typeof scheduledAt === "string" ? Date.parse(scheduledAt) : NaN;
  const now = Date.now();
  if (typeof dateSafetyPlanId !== "string" || !dateSafetyPlanId || !Number.isFinite(scheduledMs)
      || scheduledMs < now || scheduledMs > now + 90 * 24 * 60 * 60_000) {
    return err("A valid dateSafetyPlanId and a future scheduledAt within 90 days are required", 400);
  }
  if (!checkinType || !["arrival", "periodic", "departure", "custom"].includes(checkinType)) return err("Invalid check-in type", 400);
  const limit = await checkRateLimit(getDB(), `safety:date-checkin:${auth.uid}`, 50, 24 * 60 * 60_000, true);
  if (!limit.allowed) return err("Too many check-ins scheduled. Try again tomorrow.", 429);
  const plan = await getDB().prepare("SELECT id, scheduled_at, status FROM date_safety_plans WHERE id = ? AND owner_uid = ?")
    .bind(dateSafetyPlanId, auth.uid).first<{ id: string; scheduled_at: string; status: string }>();
  if (!plan) return err("Date safety plan not found", 404);
  if (plan.status !== "planned") return err("Check-ins can only be scheduled for an active date plan", 409);
  const planTime = Date.parse(plan.scheduled_at);
  if (!Number.isFinite(planTime) || scheduledMs < planTime - 24 * 60 * 60_000 || scheduledMs > planTime + 24 * 60 * 60_000) {
    return err("The check-in must be within 24 hours of the planned date", 400);
  }

  const id = crypto.randomUUID();
  const createdAt = nowIso();
  const normalizedScheduledAt = new Date(scheduledMs).toISOString();

  await getDB().prepare(`
    INSERT INTO date_checkins (id, date_safety_plan_id, uid, scheduled_at, checkin_type, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'pending', ?)
  `).bind(id, dateSafetyPlanId, auth.uid, normalizedScheduledAt, checkinType, createdAt).run();

  return json({ checkin: { id, dateSafetyPlanId, checkinType, scheduledAt: normalizedScheduledAt, status: 'pending', reminderAt: normalizedScheduledAt, missedAfter: new Date(scheduledMs + 15 * 60_000).toISOString(), createdAt } }, 201);
}

export async function handleGetDateCheckins(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const planId = c.req.query("planId");
  const matchId = c.req.query("matchId");
  const limitValue = Number(c.req.query("limit") || 50);
  const limit = Number.isFinite(limitValue) ? Math.min(100, Math.max(1, Math.floor(limitValue))) : 50;
  if (matchId && !/^[A-Za-z0-9_-]{1,128}$/.test(matchId)) return err("Invalid matchId", 400);
  const query = planId
    ? getDB().prepare(`SELECT c.id, c.date_safety_plan_id, c.scheduled_at, c.checkin_type, c.status, c.responded_at,
          c.reminder_sent_at, c.missed_at, c.location_lat, c.location_lon, c.location_accuracy,
          c.response_method, c.battery_level, c.network_type, c.notes, c.created_at, p.status AS plan_status
        FROM date_checkins c JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
        WHERE c.uid = ? AND p.owner_uid = ? AND c.date_safety_plan_id = ? ORDER BY c.scheduled_at DESC LIMIT ?`)
        .bind(auth.uid, auth.uid, planId, limit)
    : matchId
    ? getDB().prepare(`SELECT c.id, c.date_safety_plan_id, c.scheduled_at, c.checkin_type, c.status, c.responded_at,
          c.reminder_sent_at, c.missed_at, c.location_lat, c.location_lon, c.location_accuracy,
          c.response_method, c.battery_level, c.network_type, c.notes, c.created_at, p.status AS plan_status
        FROM date_checkins c JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
        WHERE c.uid = ? AND p.owner_uid = ? AND p.match_id = ? ORDER BY c.scheduled_at DESC LIMIT ?`)
        .bind(auth.uid, auth.uid, matchId, limit)
    : getDB().prepare(`SELECT c.id, c.date_safety_plan_id, c.scheduled_at, c.checkin_type, c.status, c.responded_at,
          c.reminder_sent_at, c.missed_at, c.location_lat, c.location_lon, c.location_accuracy,
          c.response_method, c.battery_level, c.network_type, c.notes, c.created_at, p.status AS plan_status
        FROM date_checkins c JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
        WHERE c.uid = ? AND p.owner_uid = ? ORDER BY c.scheduled_at DESC LIMIT ?`)
        .bind(auth.uid, auth.uid, limit);
  const rows = await query.all<Record<string, unknown>>();
  return json({ checkins: (rows.results || []).map((row) => ({
    id: row.id,
    dateSafetyPlanId: row.date_safety_plan_id,
    scheduledAt: row.scheduled_at,
    checkinType: row.checkin_type,
    status: row.status === "pending" && row.plan_status !== "planned" ? "cancelled" : row.status,
    respondedAt: row.responded_at,
    reminderSentAt: row.reminder_sent_at,
    missedAt: row.missed_at,
    location: row.location_lat == null && row.location_lon == null ? null : {
      latitude: row.location_lat,
      longitude: row.location_lon,
      accuracy: row.location_accuracy,
    },
    responseMethod: row.response_method,
    batteryLevel: row.battery_level,
    networkType: row.network_type,
    notes: row.notes,
    createdAt: row.created_at,
  })) });
}

export async function handleRespondToDateCheckin(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const checkinId = c.req.param("checkinId");
  const body = await c.req.json().catch(() => ({})) as { status?: string; latitude?: number; longitude?: number; accuracy?: number; responseMethod?: string; batteryLevel?: number; networkType?: string; notes?: string };
  const { status, latitude, longitude, accuracy, responseMethod = 'app_button', batteryLevel, networkType, notes } = body;

  if (status !== "safe" && status !== "unsafe") return err("status must be safe or unsafe", 400);
  if (latitude !== undefined && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) return err("Invalid latitude", 400);
  if (longitude !== undefined && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)) return err("Invalid longitude", 400);
  if (accuracy !== undefined && (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100_000)) return err("Invalid location accuracy", 400);
  if (!["app_button", "sms_reply", "voice_call", "auto_gps", "widget"].includes(responseMethod)) return err("Invalid response method", 400);
  if (batteryLevel !== undefined && (!Number.isInteger(batteryLevel) || batteryLevel < 0 || batteryLevel > 100)) return err("batteryLevel must be 0-100", 400);
  if (networkType !== undefined && !["wifi", "cellular", "offline"].includes(networkType)) return err("Invalid network type", 400);
  if (notes !== undefined && (typeof notes !== "string" || notes.length > 500)) return err("notes must be at most 500 characters", 400);

  const checkin = await getDB().prepare(`SELECT c.id FROM date_checkins c
    JOIN date_safety_plans p ON p.id=c.date_safety_plan_id
    WHERE c.id = ? AND c.uid = ? AND c.status IN ('pending', 'missed') AND p.status='planned'`)
    .bind(checkinId, auth.uid).first<Record<string, unknown>>();
  if (!checkin) return err("Check-in not found or already responded", 404);

  const newStatus = status === 'safe' ? 'responded_safe' : 'responded_unsafe';
  const respondedAt = nowIso();

  const updateResult = await getDB().prepare(`
    UPDATE date_checkins
    SET status = ?, responded_at = ?, location_lat = ?, location_lon = ?, location_accuracy = ?, response_method = ?, battery_level = ?, network_type = ?, notes = ?
    WHERE id = ? AND uid = ? AND status IN ('pending', 'missed')
      AND EXISTS (SELECT 1 FROM date_safety_plans p
        WHERE p.id=date_checkins.date_safety_plan_id AND p.status='planned')
  `).bind(newStatus, respondedAt, latitude ?? null, longitude ?? null, accuracy ?? null, responseMethod, batteryLevel ?? null, networkType ?? null, notes ?? null, checkinId, auth.uid).run();
  if (Number(updateResult.meta?.changes ?? 0) === 0) return err("Check-in was already responded to", 409);

  // If unsafe, trigger SOS
  const emergencyContactsNotified = status === "unsafe"
    ? await handleTriggerSOSInternal(auth.uid, "check_in_missed", { latitude, longitude, notes: notes || "Check-in responded unsafe" })
    : null;

  return json({ ok: true, status: newStatus, respondedAt, emergencyContactsNotified });
}

async function handleTriggerSOSInternal(uid: string, triggerType: string, details: Record<string, unknown>): Promise<number> {
  const id = crypto.randomUUID();
  const createdAt = nowIso();

  await getDB().prepare(`
    INSERT INTO sos_alerts (id, uid, trigger_type, latitude, longitude, location_address, status, alert_level, message, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', 4, ?, ?, ?)
  `).bind(id, uid, triggerType, details.latitude ?? null, details.longitude ?? null, details.locationAddress ?? null, details.notes ?? "", createdAt, createdAt).run();

  // Notify emergency contacts
  const contacts = await getDB().prepare("SELECT * FROM emergency_contacts WHERE uid = ? AND is_verified = 1 AND can_receive_sos_alerts = 1").bind(uid).all<Record<string, unknown>>();
  const notified = await notifyEmergencyContacts(id, uid, contacts.results || [], details);
  if (notified.length === 0) {
    const endedAt = nowIso();
    await getDB().prepare("UPDATE sos_alerts SET status = 'cancelled', resolved_at = ?, resolved_by = ?, resolution_notes = ?, updated_at = ? WHERE id = ? AND status = 'active'")
      .bind(endedAt, uid, "No emergency contact notification could be delivered", endedAt, id).run();
  }
  return notified.length;
}

// ---------------------------------------------------------------------------
// Register Routes
// ---------------------------------------------------------------------------

export function registerSafetyEnhancementsRoutes(app: any): void {
  // Video Verification
  app.post("/api/safety/video-verification", handleRequestVideoVerification);
  app.get("/api/safety/video-verification", handleGetVideoVerificationStatus);
  app.post("/api/safety/video-verification/:verificationId/start", handleStartVideoVerification);
  app.post("/api/safety/video-verification/:verificationId/complete", handleCompleteVideoVerification);

  // Emergency Contacts
  app.post("/api/safety/emergency-contacts", handleAddEmergencyContact);
  app.get("/api/safety/emergency-contacts", handleGetEmergencyContacts);
  app.post("/api/safety/emergency-contacts/:contactId/verify", handleVerifyEmergencyContact);
  app.put("/api/safety/emergency-contacts/:contactId", handleUpdateEmergencyContact);
  app.delete("/api/safety/emergency-contacts/:contactId", handleDeleteEmergencyContact);

  // SOS Alerts
  app.post("/api/safety/sos", handleTriggerSOS);
  app.get("/api/safety/sos", handleGetSOSAlerts);
  app.post("/api/safety/sos/:sosId/acknowledge", handleAcknowledgeSOS);
  app.post("/api/safety/sos/:sosId/resolve", handleResolveSOS);

  // Date Location Sharing
  app.post("/api/safety/location-share", handleCreateDateLocationShare);
  app.put("/api/safety/location-share/:shareId/location", handleUpdateLocationShare);
  app.post("/api/safety/location-share/:shareId/end", handleEndLocationShare);
  app.get("/api/safety/location-shares", handleGetActiveLocationShares);

  // Background Checks
  app.post("/api/safety/background-check", handleRequestBackgroundCheck);
  app.get("/api/safety/background-check/:checkId", handleGetBackgroundCheckStatus);

  // Consent Management
  app.get("/api/safety/consent", handleGetConsentRecords);
  app.post("/api/safety/consent", handleUpdateConsent);
  app.get("/api/safety/consent/status", handleGetConsentStatus);

  // Safety Resources
  app.get("/api/safety/resources", handleGetSafetyResources);
  app.post("/api/safety/resources/interaction", handleTrackSafetyInteraction);

  // Safety Score
  app.get("/api/safety/score", handleGetSafetyScore);

  // Date Check-ins
  app.get("/api/safety/date-checkins", handleGetDateCheckins);
  app.post("/api/safety/date-checkin", handleCreateDateCheckin);
  app.post("/api/safety/date-checkin/:checkinId/respond", handleRespondToDateCheckin);
}
