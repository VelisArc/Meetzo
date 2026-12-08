/**
 * Live Streaming Routes
 * Live streams, viewers, chat, gifts.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerLiveStreamingRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  app.get("/api/live/streams", async (c) => {
    const status = c.req.query("status") || 'live';
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const rows = await getDB().prepare(`SELECT * FROM live_streams WHERE status = ? ORDER BY viewer_count DESC LIMIT ?`).bind(status, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/live/streams/:id", async (c) => {
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM live_streams WHERE id = ?`).bind(id).first();
    if (!row) return err("Stream not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  app.post("/api/live/streams", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `live:start:${uid}`, 10, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { title, description, category, is_private } = body;
    if (!title) return err("title required", 400, c.req.header("origin"));
    const stream_key = `sk_${uid}_${Date.now()}`;
    const now = nowIso();
    const id = `stream_${Date.now()}`;
    await getDB().prepare(`INSERT INTO live_streams (id, host_uid, title, description, category, status, stream_key, is_private, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?)`).bind(id, uid, title, description || null, category || null, stream_key, is_private ? 1 : 0, now, now).run();
    return json({ id, host_uid: uid, title, stream_key, status: 'scheduled', created_at: now }, 201, c.req.header("origin"));
  });

  app.patch("/api/live/streams/:id/go-live", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const stream = await getDB().prepare(`SELECT * FROM live_streams WHERE id = ? AND host_uid = ?`).bind(id, uid).first();
    if (!stream) return err("Stream not found or not yours", 404, c.req.header("origin"));
    const now = nowIso();
    await getDB().prepare(`UPDATE live_streams SET status = 'live', started_at = ?, updated_at = ? WHERE id = ?`).bind(now, now, id).run();
    return json({ id, status: 'live', started_at: now }, 200, c.req.header("origin"));
  });

  app.patch("/api/live/streams/:id/end", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const stream = await getDB().prepare(`SELECT * FROM live_streams WHERE id = ? AND host_uid = ?`).bind(id, uid).first();
    if (!stream) return err("Stream not found or not yours", 404, c.req.header("origin"));
    const now = nowIso();
    await getDB().prepare(`UPDATE live_streams SET status = 'ended', ended_at = ?, updated_at = ? WHERE id = ?`).bind(now, now, id).run();
    return json({ id, status: 'ended', ended_at: now }, 200, c.req.header("origin"));
  });

  app.get("/api/live/streams/:id/chat", async (c) => {
    const id = c.req.param("id");
    const limit = Math.min(parseInt(c.req.query("limit") || "50"), 200);
    const rows = await getDB().prepare(`SELECT * FROM live_stream_chat WHERE stream_id = ? ORDER BY created_at DESC LIMIT ?`).bind(id, limit).all();
    return json((rows.results || []).reverse(), 200, c.req.header("origin"));
  });

  app.post("/api/live/streams/:id/chat", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { message } = body;
    const id = c.req.param("id");
    if (!message) return err("message required", 400, c.req.header("origin"));
    const now = nowIso();
    const msgId = `chat_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO live_stream_chat (id, stream_id, uid, message, is_moderated, created_at) VALUES (?, ?, ?, ?, 0, ?)`).bind(msgId, id, uid, message, now).run();
    return json({ id: msgId, stream_id: id, uid, message, created_at: now }, 201, c.req.header("origin"));
  });

  app.post("/api/live/streams/:id/gifts", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { gift_type, amount, message } = body;
    if (!gift_type || !amount) return err("gift_type and amount required", 400, c.req.header("origin"));
    const id = `gift_${uid}_${Date.now()}`;
    const now = nowIso();
    await getDB().prepare(`INSERT INTO live_stream_gifts (id, stream_id, sender_uid, gift_type, amount, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, c.req.param("id"), uid, gift_type, amount, message || null, now).run();
    return json({ id, stream_id: c.req.param("id"), amount, created_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/live/streams/:id/viewers", async (c) => {
    const id = c.req.param("id");
    const rows = await getDB().prepare(`SELECT * FROM live_stream_viewers WHERE stream_id = ? ORDER BY joined_at DESC LIMIT 100`).bind(id).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/live/streams/:id/viewers", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const now = nowIso();
    await getDB().prepare(`INSERT INTO live_stream_viewers (id, stream_id, viewer_uid, uid, joined_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(stream_id, viewer_uid) DO UPDATE SET joined_at = excluded.joined_at`).bind(`viewer_${uid}_${id}`, id, uid, uid, now).run();
    return json({ ok: true, stream_id: id, uid, joined_at: now }, 200, c.req.header("origin"));
  });
}
