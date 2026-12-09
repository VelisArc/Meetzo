/**
 * Video Calling Routes
 * WebRTC signaling, call rooms, TURN credentials, call history, quality metrics.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import crypto from "node:crypto";
import { nowIso } from "../shared/common.js";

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
    const participants = Array.isArray(body.participantUids) ? body.participantUids.map(String).filter((p) => p && p !== uid) : [];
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

  // Get TURN credentials
  app.get("/api/calls/turn-credentials", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const now = Date.now();
    const expiresAt = new Date(now + 10 * 60 * 1000).toISOString();
    const username = `${uid}:${Math.floor(now / 1000)}`;
    const hmac = crypto.createHmac("sha1", process.env.TURN_SHARED_SECRET || "meetzo-turn-secret").update(username).digest("base64");
    const id = `turn_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO turn_credentials (id, uid, username, credential, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, uid, username, hmac, expiresAt, nowIso()).run();
    return json({ username, credential: hmac, ttl_seconds: 600, expires_at: expiresAt }, 200, c.req.header("origin"));
  });

  // Call history
  app.get("/api/calls/history", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(Math.max(1, parseInt(c.req.query("limit") || "50", 10) || 50), 100);
    const offset = Math.max(0, parseInt(c.req.query("offset") || "0", 10) || 0);
    const rows = await getDB().prepare(`
      SELECT * FROM video_calls WHERE caller_uid = ? OR callee_uid = ?
      ORDER BY created_at DESC LIMIT ? OFFSET ?
    `).bind(uid, uid, limit, offset).all<Record<string, unknown>>();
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
    const scheduledAt = typeof body.scheduledAt === "string" ? body.scheduledAt.trim() : "";
    if (!scheduledAt || Number.isNaN(Date.parse(scheduledAt))) {
      return err("Valid scheduledAt ISO timestamp required", 400, c.req.header("origin"));
    }
    const id = `sched_${uid}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const invitee = Array.isArray(body.participantUids) ? String(body.participantUids[0] || "") : null;
    const callType = String(body.type || "video").includes("voice") ? "voice" : "video";
    const expiresAt = new Date(Date.parse(scheduledAt) + 2 * 60 * 60_000).toISOString();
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
      .prepare("SELECT * FROM video_call_recordings WHERE id = ? AND (initiator_uid = ? OR participant_uids_json LIKE ?)")
      .bind(recordingId, uid, `%"${uid}"%`)
      .first<{ id: string; consent_given_json: string }>();
    if (!rec) return err("Recording not found", 404, c.req.header("origin"));
    let list: string[] = [];
    try { list = JSON.parse(rec.consent_given_json || "[]"); } catch {}
    if (!list.includes(uid)) list.push(uid);
    await getDB().prepare("UPDATE video_call_recordings SET consent_given_json = ? WHERE id = ?").bind(JSON.stringify(list), recordingId).run();
    return json({ ok: true, consentGivenUids: list }, 200, c.req.header("origin"));
  });

  // Sub-routes on :callId
  app.patch("/api/calls/:callId/status", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { status, duration_seconds, quality_score } = body;
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));

    const now = nowIso();
    await getDB().prepare(`UPDATE video_calls SET status = ?, ended_at = COALESCE(ended_at, ?), duration_seconds = COALESCE(?, duration_seconds), quality_score = COALESCE(?, quality_score) WHERE id = ?`)
      .bind(status, now, duration_seconds || null, quality_score || null, callId).run();
    return json({ id: callId, status, ended_at: now }, 200, c.req.header("origin"));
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
    await db.prepare("UPDATE video_calls SET status = 'completed', ended_at = COALESCE(ended_at, ?) WHERE id = ?").bind(now, callId).run();
    return json({ ok: true }, 200, c.req.header("origin"));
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
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const rows = await getDB()
      .prepare("SELECT * FROM call_signals WHERE call_id = ? AND to_uid = ? ORDER BY created_at DESC LIMIT 50")
      .bind(callId, uid)
      .all<Record<string, unknown>>();
    return json((rows.results || []).map((r) => ({
      id: String(r.id),
      callId: String(r.call_id),
      fromUid: String(r.from_uid),
      toUid: String(r.to_uid),
      signalType: String(r.type),
      payloadJson: String(r.data_json || "{}"),
      processed: false,
      createdAt: String(r.created_at),
    })), 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/recording/start", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const now = nowIso();
    const id = `rec_${callId}_${Date.now()}`;
    const participants = [String(call.caller_uid), ...(call.callee_uid ? [String(call.callee_uid)] : [])];
    const expiresAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
    await getDB().prepare(
      `INSERT INTO video_call_recordings (id, match_id, call_id, initiator_uid, participant_uids_json, recording_url, duration_seconds, file_size_bytes, status, consent_given_json, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, '', 0, 0, 'processing', ?, ?, ?)`
    ).bind(id, callId, callId, uid, JSON.stringify(participants), JSON.stringify([uid]), expiresAt, now).run();
    return json({ id, callId, status: "processing", startedAt: now, participantsJson: JSON.stringify(participants), consentGivenUids: [uid], expiresAt, createdAt: now }, 201, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/recording/stop", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const rec = await getDB()
      .prepare("SELECT * FROM video_call_recordings WHERE call_id = ? ORDER BY created_at DESC LIMIT 1")
      .bind(callId)
      .first<Record<string, unknown>>();
    if (!rec) return err("Recording not found", 404, c.req.header("origin"));
    await getDB().prepare("UPDATE video_call_recordings SET status = 'ready' WHERE id = ?").bind(String(rec.id)).run();
    return json({ id: String(rec.id), callId, status: "ready", startedAt: String(rec.created_at), endedAt: nowIso(), participantsJson: String(rec.participant_uids_json || "[]"), consentGivenUids: JSON.parse(String(rec.consent_given_json || "[]")), expiresAt: String(rec.expires_at), createdAt: String(rec.created_at) }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/quality", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const bitrate_kbps = body.bitrate_kbps ?? body.bandwidthKbps ?? null;
    const packet_loss = body.packet_loss ?? body.packetLossPercent ?? null;
    const jitter_ms = body.jitter_ms ?? body.jitterMs ?? null;
    const rtt_ms = body.rtt_ms ?? body.rttMs ?? null;
    const mos_score = body.mos_score ?? body.mosScore ?? null;
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const id = `quality_${uid}_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO call_quality_metrics (id, call_id, uid, timestamp, bitrate_kbps, packet_loss, jitter_ms, rtt_ms, mos_score)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, callId, uid, nowIso(), bitrate_kbps, packet_loss, jitter_ms, rtt_ms, mos_score).run();
    return json({ ok: true, id }, 201, c.req.header("origin"));
  });

  app.get("/api/calls/:callId/quality-report", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const rows = await getDB()
      .prepare("SELECT timestamp, bitrate_kbps, packet_loss, jitter_ms, rtt_ms, mos_score FROM call_quality_metrics WHERE call_id = ? ORDER BY timestamp DESC LIMIT 50")
      .bind(callId)
      .all<Record<string, unknown>>();
    const samples = rows.results || [];
    const avg = (key: string) => {
      const vals = samples.map((s) => Number(s[key])).filter((n) => Number.isFinite(n));
      return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : 0;
    };
    return json({
      callId,
      sampleCount: samples.length,
      avgRttMs: avg("rtt_ms"),
      avgJitterMs: avg("jitter_ms"),
      avgPacketLossPercent: avg("packet_loss"),
      avgBandwidthKbps: avg("bitrate_kbps"),
      avgMosScore: avg("mos_score"),
      samples,
    }, 200, c.req.header("origin"));
  });

  app.post("/api/calls/:callId/participants", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { participant_uid } = body;
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    if (!participant_uid) return err("participant_uid required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `participant_${Date.now()}`;
    await getDB().prepare(`
      INSERT INTO video_call_participants (id, call_id, uid, joined_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(call_id, uid) DO UPDATE SET joined_at = excluded.joined_at
    `).bind(id, callId, participant_uid, now).run();
    return json({ id, call_id: callId, uid: participant_uid, joined_at: now }, 201, c.req.header("origin"));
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
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({})) as { toUid?: string; signalType?: string; payload?: Record<string, unknown> };
    const toUid = typeof body.toUid === "string" ? body.toUid.trim() : "";
    if (!toUid) return err("toUid is required", 400, c.req.header("origin"));
    const sigTypeRaw = String(body.signalType || "ice-candidate");
    const allowedSigTypes = new Set([
      "offer", "answer", "ice-candidate", "renegotiate", "mute", "unmute",
      "video-toggle", "video-on", "video-off", "screen-share", "screen-share-start",
      "screen-share-stop", "quality-change", "join", "leave", "hangup",
    ]);
    const sigType = allowedSigTypes.has(sigTypeRaw) ? sigTypeRaw : "ice-candidate";
    const id = `sig_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    await getDB()
      .prepare("INSERT INTO call_signals (id, call_id, from_uid, to_uid, type, data_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, callId, uid, toUid, sigType, JSON.stringify(body.payload || {}), nowIso())
      .run();
    return json({ ok: true, id }, 201, c.req.header("origin"));
  });

  // Registered last: fixed routes above must not be swallowed.
  app.get("/api/calls/:callId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const callId = c.req.param("callId");
    const call = await verifyCallAccess(callId, uid);
    if (!call) return err("Call not found", 404, c.req.header("origin"));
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
    return json({ call: mapCallRow(call), participants }, 200, c.req.header("origin"));
  });
}
