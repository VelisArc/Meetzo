/**
 * Video Calling Routes
 * WebRTC signaling, call rooms, TURN credentials, call history, quality metrics.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import crypto from "node:crypto";
import { nowIso } from "../shared/common.js";
import { buildIceServers } from "./calls.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerVideoCallingRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Helper: map DB row to CallSession shape expected by CallsClient
  const mapCallRow = (row: Record<string, unknown>) => {
    let meta: Record<string, unknown> = {};
    try { meta = JSON.parse(String(row.metadata || "{}")); } catch {}
    const statusMap: Record<string, string> = { initiated: "ringing", completed: "ended" };
    return {
      id: String(row.id),
      type: String(row.call_type === "group" ? "group_video" : (row.call_type || "video")),
      status: statusMap[String(row.status)] || String(row.status || "ringing"),
      initiatorUid: String(row.caller_uid),
      participantUids: Array.isArray(meta.participantUids)
        ? meta.participantUids.map(String)
        : [String(row.caller_uid), ...(row.callee_uid ? [String(row.callee_uid)] : [])],
      matchId: typeof meta.matchId === "string" ? meta.matchId : undefined,
      circleId: typeof meta.circleId === "string" ? meta.circleId : undefined,
      scheduledAt: typeof meta.scheduledAt === "string" ? meta.scheduledAt : undefined,
      startedAt: row.started_at ? String(row.started_at) : undefined,
      endedAt: row.ended_at ? String(row.ended_at) : undefined,
      durationSeconds: Number(row.duration_seconds ?? 0),
      recordingEnabled: Boolean(meta.recordingEnabled),
      recordingUrl: typeof meta.recordingUrl === "string" ? meta.recordingUrl : undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.ended_at || row.started_at || row.created_at),
    };
  };

  async function verifyCallAccess(callId: string, uid: string): Promise<Record<string, unknown> | null> {
    const db = getDB();
    const call = await db.prepare("SELECT * FROM video_calls WHERE id = ?").bind(callId).first<Record<string, unknown>>();
    if (!call) return null;
    if (String(call.caller_uid) === uid || String(call.callee_uid || "") === uid) return call;
    const part = await db
      .prepare("SELECT 1 AS hit FROM video_call_participants WHERE call_id = ? AND uid = ?")
      .bind(callId, uid)
      .first<{ hit: number }>();
    return part?.hit ? call : null;
  }

  async function verifySessionAccess(sessionId: string, uid: string): Promise<Record<string, unknown> | null> {
    const session = await getDB().prepare("SELECT * FROM call_sessions WHERE id = ?")
      .bind(sessionId)
      .first<Record<string, unknown>>();
    if (!session) return null;
    if (String(session.initiator_uid || "") === uid) return session;
    let participantIds: string[] = [];
    try {
      const parsed = JSON.parse(String(session.participants_json || "[]"));
      if (Array.isArray(parsed)) participantIds = parsed.map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") return String((item as { uid?: unknown }).uid || "");
        return "";
      }).filter(Boolean);
    } catch { /* malformed participant metadata fails closed */ }
    return participantIds.includes(uid) ? session : null;
  }

  // Fixed call routes first (must precede :callId param wildcard)
  app.post("/api/calls/start", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `call:start:${uid}`, 30, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({})) as {
      type?: string;
      participantUids?: string[];
      matchId?: string;
      circleId?: string;
      scheduledAt?: string;
    };
    const participants = Array.isArray(body.participantUids)
      ? [...new Set(body.participantUids.map((p) => String(p || "").trim()).filter((p) => p && p.length <= 128 && p !== uid))].slice(0, 20)
      : [];
    if (participants.length === 0) return err("At least one other participant is required", 400, c.req.header("origin"));

    const callTypeRaw = String(body.type || "video");
    const dbCallType = callTypeRaw.startsWith("group") ? "group" : callTypeRaw === "voice" ? "voice" : "video";
    const now = nowIso();
    const id = `call_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const roomId = `room_${id}`;
    const metadata = JSON.stringify({
      type: callTypeRaw,
      participantUids: [uid, ...participants],
      matchId: body.matchId || null,
      circleId: body.circleId || null,
      scheduledAt: body.scheduledAt || null,
      recordingEnabled: false,
    });

    const db = getDB();
    await db.prepare(
      `INSERT INTO video_calls (id, caller_uid, callee_uid, call_type, status, room_id, metadata, created_at)
       VALUES (?, ?, ?, ?, 'ringing', ?, ?, ?)`
    ).bind(id, uid, participants[0], dbCallType, roomId, metadata, now).run();

    for (const pUid of [uid, ...participants]) {
      await db.prepare(
        `INSERT OR IGNORE INTO video_call_participants (id, call_id, uid, joined_at, is_muted, is_video_off)
         VALUES (?, ?, ?, ?, 0, ?)`
      ).bind(`part_${id}_${pUid}`, id, pUid, pUid === uid ? now : null, dbCallType === "voice" ? 1 : 0).run();
    }

    const row = await db.prepare("SELECT * FROM video_calls WHERE id = ?").bind(id).first<Record<string, unknown>>();
    return json({ call: mapCallRow(row || { id, caller_uid: uid, callee_uid: participants[0], call_type: dbCallType, status: "ringing", metadata, created_at: now }) }, 201, c.req.header("origin"));
  });

  // Get TURN credentials (shares the opaque-nonce credential builder with /api/calls/ice-servers)
  app.get("/api/calls/turn-credentials", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = await checkRateLimit(getDB(), `call-turn:${uid}`, 120, 60 * 60_000);
    if (!limit.allowed) return err("Too many call setup requests. Try again later.", 429, c.req.header("origin"));
    const { turnCredential } = buildIceServers(600);
    if (!turnCredential) return err("TURN relay is not configured", 503, c.req.header("origin"));
    const id = `turn_${crypto.randomUUID()}`;
    await getDB().prepare(`INSERT INTO turn_credentials (id, uid, username, credential, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, uid, turnCredential.username, turnCredential.credential, turnCredential.expiresAtIso, nowIso()).run();
    return json({ username: turnCredential.username, credential: turnCredential.credential, ttl_seconds: turnCredential.ttlSeconds, expires_at: turnCredential.expiresAtIso }, 200, c.req.header("origin"));
  });

  // Call history
  app.get("/api/calls/history", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "50", 10) || 50), 100);
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0", 10) || 0);
    const rows = await getDB().prepare(`
      SELECT * FROM video_calls
      WHERE caller_uid = ? OR callee_uid = ?
         OR EXISTS (SELECT 1 FROM video_call_participants vcp WHERE vcp.call_id = video_calls.id AND vcp.uid = ?)
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).bind(uid, uid, uid, limit, offset).all<Record<string, unknown>>();
    return json((rows.results || []).map(mapCallRow), 200, c.req.header("origin"));
  });

  // Scheduled calls
  app.post("/api/calls/schedule", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as {
      title?: string;
      type?: string;
      participantUids?: string[];
      scheduledAt?: string;
    };
    const rawScheduledAt = typeof body.scheduledAt === "string" ? body.scheduledAt.trim() : "";
    const parsedScheduledMs = Date.parse(rawScheduledAt);
    if (!rawScheduledAt || !Number.isFinite(parsedScheduledMs)) {
      return err("Valid scheduledAt ISO timestamp required", 400, c.req.header("origin"));
    }
    const scheduledAt = new Date(parsedScheduledMs).toISOString();
    const id = `sched_${uid}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const rawInvitee = Array.isArray(body.participantUids) ? String(body.participantUids[0] || "").trim() : "";
    const invitee = rawInvitee && rawInvitee !== uid ? rawInvitee.slice(0, 128) : null;
    const callType = String(body.type || "video").includes("voice") ? "voice" : "video";
    const expiresAt = new Date(parsedScheduledMs + 2 * 60 * 60_000).toISOString();
    const now = nowIso();
    await getDB().prepare(
      `INSERT INTO call_invites (id, inviter_uid, invitee_uid, invite_code, call_type, title, scheduled_at, status, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`
    ).bind(id, uid, invitee, crypto.randomBytes(8).toString("hex"), callType, String(body.title || "Scheduled Call").slice(0, 120), scheduledAt, expiresAt, now).run();

    return json({
      id,
      title: body.title || "Scheduled Call",
      type: body.type || "video",
      hostUid: uid,
      participantUids: invitee ? [uid, invitee] : [uid],
      scheduledAt,
      durationMinutes: 30,
      timezone: "UTC",
      reminderMinutesBefore: [15],
      status: "scheduled",
      createdAt: now,
      updatedAt: now,
    }, 201, c.req.header("origin"));
  });

  app.get("/api/calls/scheduled", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const upcoming = c.req.query("upcoming") !== "false";
    const whereTime = upcoming ? "AND scheduled_at >= ?" : "";
    const params: unknown[] = upcoming ? [uid, uid, nowIso()] : [uid, uid];
    const rows = await getDB().prepare(
      `SELECT * FROM call_invites WHERE (inviter_uid = ? OR invitee_uid = ?) AND status != 'cancelled' ${whereTime} ORDER BY scheduled_at ASC LIMIT 50`
    ).bind(...params).all<Record<string, unknown>>();
    return json((rows.results || []).map((r) => ({
      id: String(r.id),
      title: String(r.title || "Scheduled Call"),
      type: r.call_type === "voice" ? "voice" : "video",
      hostUid: String(r.inviter_uid),
      participantUids: r.invitee_uid ? [String(r.inviter_uid), String(r.invitee_uid)] : [String(r.inviter_uid)],
      scheduledAt: String(r.scheduled_at),
      durationMinutes: 30,
      timezone: "UTC",
      reminderMinutesBefore: [15],
      status: r.status === "cancelled" ? "cancelled" : "scheduled",
      createdAt: String(r.created_at),
      updatedAt: String(r.responded_at || r.created_at),
    })), 200, c.req.header("origin"));
  });

  app.delete("/api/calls/scheduled/:callId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const res = await getDB()
      .prepare("UPDATE call_invites SET status = 'cancelled', responded_at = ? WHERE id = ? AND (inviter_uid = ? OR invitee_uid = ?)")
      .bind(nowIso(), callId, uid, uid)
      .run();
    if (Number(res.meta?.changes ?? 0) === 0) return err("Scheduled call not found", 404, c.req.header("origin"));
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // Recording consent
  app.post("/api/recordings/:recordingId/consent", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const recordingId = c.req.param("recordingId");
    const rec = await getDB()
      .prepare("SELECT id, initiator_uid, participant_uids_json, consent_given_json FROM video_call_recordings WHERE id = ?")
      .bind(recordingId)
      .first<{ id: string; initiator_uid: string; participant_uids_json: string; consent_given_json: string }>();
    if (!rec) return err("Recording not found", 404, c.req.header("origin"));
    let participantUids: string[] = [];
    try {
      const parsed = JSON.parse(rec.participant_uids_json || "[]");
      if (Array.isArray(parsed)) participantUids = parsed.map(String);
    } catch { /* fail closed */ }
    if (rec.initiator_uid !== uid && !participantUids.includes(uid)) {
      return err("Recording not found", 404, c.req.header("origin"));
    }
    let list: string[] = [];
    try {
      const parsed = JSON.parse(rec.consent_given_json || "[]");
      if (Array.isArray(parsed)) list = parsed.map(String);
    } catch { /* reset corrupted list */ }
    if (!list.includes(uid)) list.push(uid);
    await getDB().prepare("UPDATE video_call_recordings SET consent_given_json = ? WHERE id = ?").bind(JSON.stringify(list), recordingId).run();
    return json({ ok: true, consentGivenUids: list }, 200, c.req.header("origin"));
  });

  // Sub-routes on :callId
  app.patch("/api/calls/:callId/status", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const allowedStatuses = new Set(["initiated", "ringing", "active", "completed", "ended", "missed", "declined", "failed"]);
    const rawStatus = typeof body.status === "string" ? body.status.trim() : "";
    if (!allowedStatuses.has(rawStatus)) return err("Unsupported call status", 400, c.req.header("origin"));
    // video_calls CHECK constraint uses 'completed' rather than 'ended'.
    const status = rawStatus === "ended" ? "completed" : rawStatus;
    const durationRaw = body.duration_seconds;
    const durationSeconds = durationRaw === undefined || durationRaw === null ? null
      : (typeof durationRaw === "number" && Number.isFinite(durationRaw) && durationRaw >= 0 && durationRaw <= 86_400 ? Math.floor(durationRaw) : NaN);
    if (durationSeconds !== null && Number.isNaN(durationSeconds)) return err("Invalid duration_seconds", 400, c.req.header("origin"));
    const qualityRaw = body.quality_score;
    const qualityScore = qualityRaw === undefined || qualityRaw === null ? null
      : (typeof qualityRaw === "number" && Number.isFinite(qualityRaw) && qualityRaw >= 0 && qualityRaw <= 100 ? qualityRaw : NaN);
    if (qualityScore !== null && Number.isNaN(qualityScore)) return err("Invalid quality_score", 400, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));

    const now = nowIso();
    const isTerminal = new Set(["completed", "ended", "missed", "declined", "failed"]).has(status);
    if (isTerminal) {
      await getDB().prepare(`UPDATE video_calls SET status = ?, ended_at = COALESCE(ended_at, ?), duration_seconds = COALESCE(?, duration_seconds), quality_score = COALESCE(?, quality_score) WHERE id = ?`)
        .bind(status, now, durationSeconds, qualityScore, callId).run();
      return json({ id: callId, status, ended_at: call.ended_at || now }, 200, c.req.header("origin"));
    }
    await getDB().prepare(`UPDATE video_calls SET status = ?, started_at = CASE WHEN ? = 'active' THEN COALESCE(started_at, ?) ELSE started_at END, duration_seconds = COALESCE(?, duration_seconds), quality_score = COALESCE(?, quality_score) WHERE id = ?`)
      .bind(status, status, now, durationSeconds, qualityScore, callId).run();
    return json({ id: callId, status, ended_at: call.ended_at || null }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/join", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const now = nowIso();
    const db = getDB();
    await db.prepare(
      `INSERT INTO video_call_participants (id, call_id, uid, joined_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(call_id, uid) DO UPDATE SET joined_at = excluded.joined_at, left_at = NULL`
    ).bind(`part_${callId}_${uid}`, callId, uid, now).run();
    await db.prepare("UPDATE video_calls SET status = 'active', started_at = COALESCE(started_at, ?) WHERE id = ?").bind(now, callId).run();
    return json({ ok: true, callStatus: "active" }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/leave", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const now = nowIso();
    const db = getDB();
    await db.prepare("UPDATE video_call_participants SET left_at = ? WHERE call_id = ? AND uid = ?").bind(now, callId, uid).run();
    const remaining = await db
      .prepare("SELECT COUNT(*) AS count FROM video_call_participants WHERE call_id = ? AND joined_at IS NOT NULL AND left_at IS NULL")
      .bind(callId)
      .first<{ count: number }>();
    if (Number(remaining?.count || 0) === 0) {
      await db.prepare("UPDATE video_calls SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE id = ?").bind(now, callId).run();
    }
    return json({ ok: true, remainingParticipants: Number(remaining?.count || 0) }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/state", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as { isMuted?: boolean; isVideoEnabled?: boolean };
    await getDB()
      .prepare("UPDATE video_call_participants SET is_muted = COALESCE(?, is_muted), is_video_off = COALESCE(?, is_video_off) WHERE call_id = ? AND uid = ?")
      .bind(body.isMuted === undefined ? null : body.isMuted ? 1 : 0, body.isVideoEnabled === undefined ? null : body.isVideoEnabled ? 0 : 1, callId, uid)
      .run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  app.get("/api/calls/:callId/signals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    const session = call ? null : await verifySessionAccess(callId, uid);
    if (!call && !session) return err("Call not found", 404, c.req.header("origin"));
    const rows = await getDB()
      .prepare("SELECT * FROM call_signals WHERE call_id = ? AND to_uid = ? AND processed_at IS NULL ORDER BY created_at ASC, id ASC LIMIT 50")
      .bind(callId, uid)
      .all<Record<string, unknown>>();
    return json((rows.results || []).map((r) => ({
      id: String(r.id),
      callId: String(r.call_id),
      fromUid: String(r.from_uid),
      toUid: String(r.to_uid),
      signalType: String(r.type),
      payloadJson: String(r.data_json || "{}"),
      processed: Boolean(r.processed_at),
      createdAt: String(r.created_at),
    })), 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/signals/ack", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    const session = call ? null : await verifySessionAccess(callId, uid);
    if (!call && !session) return err("Call not found", 404, c.req.header("origin"));

    const body = await c.req.json().catch(() => ({})) as { signalIds?: unknown };
    if (!Array.isArray(body.signalIds) || body.signalIds.length > 50) {
      return err("signalIds must be an array with at most 50 ids", 400, c.req.header("origin"));
    }
    const signalIds = [...new Set(body.signalIds.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 128))];
    if (signalIds.length !== body.signalIds.length) return err("signalIds contains an invalid id", 400, c.req.header("origin"));
    if (signalIds.length === 0) return json({ ok: true, acknowledged: 0 }, 200, c.req.header("origin"));

    const placeholders = signalIds.map(() => "?").join(", ");
    const result = await getDB()
      .prepare(`UPDATE call_signals SET processed_at = ? WHERE call_id = ? AND to_uid = ? AND processed_at IS NULL AND id IN (${placeholders})`)
      .bind(nowIso(), callId, uid, ...signalIds)
      .run();
    return json({ ok: true, acknowledged: Number(result.meta?.changes || 0) }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/recording/start", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const now = nowIso();
    const id = `rec_${callId}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    let meta: Record<string, unknown> = {};
    try { meta = JSON.parse(String(call.metadata || "{}")); } catch { /* ignore */ }
    const matchId = typeof meta.matchId === "string" && meta.matchId.trim() ? meta.matchId.trim() : callId;
    const participants = [...new Set([String(call.caller_uid), ...(call.callee_uid ? [String(call.callee_uid)] : []), ...(Array.isArray(meta.participantUids) ? meta.participantUids.map(String) : [])])];
    const expiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await getDB().prepare(
      `INSERT INTO video_call_recordings (id, match_id, call_id, initiator_uid, participant_uids_json, recording_url, duration_seconds, file_size_bytes, status, consent_given_json, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, '', 0, 0, 'processing', ?, ?, ?)`
    ).bind(id, matchId, callId, uid, JSON.stringify(participants), JSON.stringify([uid]), expiresAt, now).run();
    return json({ id, callId, status: "processing", startedAt: now, participantsJson: JSON.stringify(participants), consentGivenUids: [uid], expiresAt, createdAt: now }, 201, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/recording/stop", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const rec = await getDB()
      .prepare("SELECT * FROM video_call_recordings WHERE call_id = ? AND status = 'processing' ORDER BY created_at DESC LIMIT 1")
      .bind(callId)
      .first<Record<string, unknown>>();
    if (!rec) return err("Active recording not found", 404, c.req.header("origin"));
    await getDB().prepare("UPDATE video_call_recordings SET status = 'ready' WHERE id = ?").bind(String(rec.id)).run();
    let consentGivenUids: string[] = [];
    try {
      const parsed = JSON.parse(String(rec.consent_given_json || "[]"));
      if (Array.isArray(parsed)) consentGivenUids = parsed.map(String);
    } catch { /* fallback empty */ }
    return json({ id: String(rec.id), callId, status: "ready", startedAt: String(rec.created_at), endedAt: nowIso(), participantsJson: String(rec.participant_uids_json || "[]"), consentGivenUids, expiresAt: String(rec.expires_at), createdAt: String(rec.created_at) }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/quality", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    const session = call ? null : await verifySessionAccess(callId, uid);
    if (!call && !session) return err("Call not found", 404, c.req.header("origin"));
    const metric = (...keys: string[]) => {
      for (const key of keys) {
        const value = Number(body[key]);
        if (Number.isFinite(value) && value >= 0) return value;
      }
      return 0;
    };
    const id = "quality_" + uid + "_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    const now = nowIso();
    if (session) {
      await getDB().prepare("INSERT INTO call_quality_metrics (id, session_id, participant_uid, timestamp, bitrate, latency, jitter, packet_loss, resolution_width, resolution_height, frame_rate, cpu_usage, memory_usage, network_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 'unknown')")
        .bind(id, callId, uid, now, metric("avgBitrate", "bitrate", "bitrate_kbps"), metric("avgLatency", "latency", "rtt_ms"), metric("avgJitter", "jitter", "jitter_ms"), metric("packetLoss", "packet_loss"))
        .run();
    } else {
      await getDB().prepare("INSERT INTO call_quality_metrics (id, call_id, uid, timestamp, bitrate_kbps, packet_loss, jitter_ms, rtt_ms, mos_score) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(id, callId, uid, now, metric("bitrate_kbps", "bandwidthKbps", "avgBitrate"), metric("packet_loss", "packetLossPercent", "packetLoss"), metric("jitter_ms", "jitterMs", "avgJitter"), metric("rtt_ms", "rttMs", "avgLatency"), metric("mos_score", "mosScore", "qualityScore"))
        .run();
    }
    return json({ ok: true, success: true, id }, 201, c.req.header("origin"));
  });

  app.get("/api/calls/:callId/quality-report", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    const session = call ? null : await verifySessionAccess(callId, uid);
    if (!call && !session) return err("Call not found", 404, c.req.header("origin"));
    const rows = session
      ? await getDB()
        .prepare("SELECT timestamp, bitrate AS bitrate_kbps, packet_loss, jitter AS jitter_ms, latency AS rtt_ms, NULL AS mos_score, participant_uid AS uid FROM call_quality_metrics WHERE session_id = ? ORDER BY timestamp DESC LIMIT 50")
        .bind(callId)
        .all<Record<string, unknown>>()
      : await getDB()
        .prepare("SELECT timestamp, bitrate_kbps, packet_loss, jitter_ms, rtt_ms, mos_score, uid FROM call_quality_metrics WHERE call_id = ? ORDER BY timestamp DESC LIMIT 50")
        .bind(callId)
        .all<Record<string, unknown>>();
    const samples = rows.results || [];
    const avg = (key: string) => {
      const vals = samples.map((s) => Number(s[key])).filter((n) => Number.isFinite(n));
      return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
    };
    const normalizedSamples = samples.map((sample) => ({
      callId,
      participantUid: String(sample.uid || sample.participant_uid || ""),
      timestamp: String(sample.timestamp || ""),
      rttMs: Number(sample.rtt_ms ?? 0),
      jitterMs: Number(sample.jitter_ms ?? 0),
      packetLossPercent: Number(sample.packet_loss ?? 0),
      bandwidthKbps: Number(sample.bitrate_kbps ?? 0),
      mosScore: sample.mos_score == null ? undefined : Number(sample.mos_score),
    }));
    return json({
      callId,
      sampleCount: samples.length,
      avgRttMs: avg("rtt_ms"),
      avgJitterMs: avg("jitter_ms"),
      avgPacketLossPercent: avg("packet_loss"),
      avgBandwidthKbps: avg("bitrate_kbps"),
      avgMosScore: avg("mos_score"),
      samples: normalizedSamples,
    }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/participants", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as { participant_uid?: unknown };
    const participantUid = typeof body.participant_uid === "string" ? body.participant_uid.trim() : "";
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    if (!participantUid || participantUid.length > 128) return err("participant_uid required", 400, c.req.header("origin"));
    const target = await getDB().prepare("SELECT uid FROM profiles WHERE uid = ?").bind(participantUid).first();
    if (!target) return err("Participant not found", 404, c.req.header("origin"));

    const now = nowIso();
    const id = `part_${callId}_${participantUid}`;
    await getDB().prepare(`
      INSERT INTO video_call_participants (id, call_id, uid, joined_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(call_id, uid) DO UPDATE SET joined_at = excluded.joined_at, left_at = NULL
    `).bind(id, callId, participantUid, now).run();
    return json({ id, call_id: callId, uid: participantUid, joined_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/calls/:callId/participants", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM video_call_participants WHERE call_id = ?`).bind(callId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/signal", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const body = await c.req.json().catch(() => ({})) as { toUid?: string; signalType?: string; payload?: Record<string, unknown> };
    const toUid = typeof body.toUid === "string" ? body.toUid.trim() : "";
    if (!toUid) return err("toUid is required", 400, c.req.header("origin"));
    const call = await verifyCallAccess(callId, uid);
    const session = call ? null : await verifySessionAccess(callId, uid);
    if (!call && !session) return err("Call not found", 404, c.req.header("origin"));
    const targetAllowed = call
      ? Boolean(await verifyCallAccess(callId, toUid))
      : Boolean(await verifySessionAccess(callId, toUid));
    if (!targetAllowed) return err("Signal recipient is not a call participant", 403, c.req.header("origin"));
    const allowedSignalTypes = new Set([
      "offer", "answer", "ice-candidate", "renegotiate", "mute", "video-toggle", "screen-share", "quality-change", "hangup",
    ]);
    const signalType = typeof body.signalType === "string" ? body.signalType : "";
    if (!allowedSignalTypes.has(signalType)) return err("Invalid signal type", 400, c.req.header("origin"));
    const serializedPayload = JSON.stringify(body.payload || {});
    if (Buffer.byteLength(serializedPayload, "utf8") > 64 * 1024) {
      return err("Signal payload exceeds 64 KB limit", 413, c.req.header("origin"));
    }
    const id = "sig_" + Date.now() + "_" + crypto.randomBytes(3).toString("hex");
    await getDB()
      .prepare("INSERT INTO call_signals (id, call_id, from_uid, to_uid, type, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, callId, uid, toUid, signalType, serializedPayload, nowIso())
      .run();
    return json({ ok: true, success: true, id }, 201, c.req.header("origin"));
  });

  // Registered last: fixed routes above must not be swallowed.
  app.get("/api/calls/:callId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (call) {
      const parts = await getDB().prepare("SELECT * FROM video_call_participants WHERE call_id = ?").bind(callId).all<Record<string, unknown>>();
      const participants = (parts.results || []).map((p) => ({
        id: String(p.id),
        callId: String(p.call_id),
        uid: String(p.uid),
        role: String(p.uid) === String(call.caller_uid) ? "host" : "participant",
        status: p.left_at ? "left" : p.joined_at ? "joined" : "ringing",
        joinedAt: p.joined_at ? String(p.joined_at) : undefined,
        leftAt: p.left_at ? String(p.left_at) : undefined,
        isMuted: Number(p.is_muted) === 1,
        isVideoEnabled: Number(p.is_video_off) !== 1,
        isScreenSharing: false,
        createdAt: String(p.joined_at || call.created_at),
        updatedAt: String(p.left_at || p.joined_at || call.created_at),
      }));
      return json({ success: true, call: mapCallRow(call), participants }, 200, c.req.header("origin"));
    }
    const session = await verifySessionAccess(callId, uid);
    if (!session) return err("Call not found", 404, c.req.header("origin"));
    const parseJson = (value: unknown, fallback: unknown) => {
      try { return JSON.parse(String(value ?? "")); } catch { return fallback; }
    };
    const mappedSession = {
      id: String(session.id),
      type: String(session.type || "voice"),
      initiatorUid: String(session.initiator_uid || ""),
      participants: parseJson(session.participants_json, []),
      matchId: session.match_id ? String(session.match_id) : undefined,
      groupId: session.group_id ? String(session.group_id) : undefined,
      status: String(session.status || "ringing"),
      signalingServer: String(session.signaling_server || ""),
      iceServers: parseJson(session.ice_servers_json, []),
      startedAt: session.started_at ? String(session.started_at) : undefined,
      connectedAt: session.connected_at ? String(session.connected_at) : undefined,
      endedAt: session.ended_at ? String(session.ended_at) : undefined,
      duration: Number(session.duration ?? 0),
      recordingUrl: session.recording_url ? String(session.recording_url) : undefined,
      recordingConsent: Number(session.recording_consent) === 1,
      quality: {
        avgBitrate: Number(session.avg_bitrate ?? 0),
        avgLatency: Number(session.avg_latency ?? 0),
        avgJitter: Number(session.avg_jitter ?? 0),
        packetLoss: Number(session.packet_loss ?? 0),
        resolutionChanges: Number(session.resolution_changes ?? 0),
        reconnections: Number(session.reconnections ?? 0),
        qualityScore: Number(session.quality_score ?? 0),
      },
      endedReason: session.ended_reason ? String(session.ended_reason) : undefined,
      metadata: parseJson(session.metadata_json, {}),
      createdAt: String(session.created_at || ""),
      updatedAt: String(session.updated_at || ""),
    };
    return json({ success: true, session: mappedSession }, 200, c.req.header("origin"));
  });
}
