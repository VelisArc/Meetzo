/**
 * Meetzo Real-time Collaboration Engine
 *
 * Shared activities, co-browsing, collaborative editing,
 * real-time presence, synchronization, and multi-user experiences.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { verifyAccessToken } from "./jwt.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;

// Collaboration Types
interface CollaborationSession {
  id: string;
  type: "co_browse" | "shared_activity" | "collaborative_edit" | "watch_party" | "game" | "planning" | "whiteboard";
  name: string;
  ownerUid: string;
  participants: CollaborationParticipant[];
  maxParticipants: number;
  isPublic: boolean;
  password?: string;
  state: CollaborationState;
  settings: CollaborationSettings;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
}

interface CollaborationParticipant {
  uid: string;
  role: "owner" | "moderator" | "participant" | "viewer";
  joinedAt: string;
  lastActiveAt: string;
  connectionId?: string;
  permissions: string[];
  cursor?: CursorPosition;
  selection?: SelectionRange;
}

interface CursorPosition {
  x: number;
  y: number;
  element?: string;
  timestamp: string;
}

interface SelectionRange {
  start: { container: string; offset: number };
  end: { container: string; offset: number };
  timestamp: string;
}

interface CollaborationState {
  // Generic state that varies by session type
  url?: string;                    // co-browse
  activityId?: string;             // shared_activity
  documentId?: string;             // collaborative_edit
  videoId?: string;                // watch_party
  gameState?: Record<string, unknown>; // game
  planId?: string;                 // planning
  canvasData?: string;             // whiteboard
  custom?: Record<string, unknown>;
}

interface CollaborationSettings {
  allowChat: boolean;
  allowVoice: boolean;
  allowVideo: boolean;
  allowScreenShare: boolean;
  recordSession: boolean;
  requireApproval: boolean;
  maxDurationMinutes?: number;
  idleTimeoutMinutes: number;
  persistState: boolean;
}

interface CollaborationMessage {
  id: string;
  sessionId: string;
  senderUid: string;
  type: "chat" | "system" | "cursor" | "selection" | "operation" | "presence" | "control";
  content: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

interface OperationalTransform {
  id: string;
  sessionId: string;
  authorUid: string;
  operation: "insert" | "delete" | "retain" | "format" | "move";
  path: string[]; // JSON path to target
  data: unknown;
  baseVersion: number;
  timestamp: string;
}

interface PresenceUpdate {
  uid: string;
  sessionId: string;
  status: "online" | "idle" | "away" | "offline";
  activity?: string;
  location?: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

// In-memory session storage (production: Redis)
const collaborationSessions = new Map<string, CollaborationSession>();
const sessionConnections = new Map<string, Map<string, WebSocket>>(); // sessionId -> uid -> WebSocket
const pendingOperations = new Map<string, OperationalTransform[]>(); // sessionId -> operations

const MAX_SESSION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 hours
const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
const OPERATION_HISTORY_LIMIT = 1000;

// Create collaboration session
export async function handleCreateCollaborationSession(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const rl = await checkRateLimit(getDB(), `collab:create:${auth.uid}`, 20, 60_000);
  if (!rl.allowed) return err("Rate limit exceeded", 429);

  const body = await c.req.json().catch(() => null) as {
    type: CollaborationSession["type"];
    name: string;
    maxParticipants?: number;
    isPublic?: boolean;
    password?: string;
    settings?: Partial<CollaborationSettings>;
    initialState?: CollaborationState;
  } | null;

  if (!body || !body.type || !body.name) {
    return err("type and name are required", 400);
  }

  const id = crypto.randomUUID();
  const now = nowIso();

  const session: CollaborationSession = {
    id,
    type: body.type,
    name: body.name.slice(0, 100),
    ownerUid: auth.uid,
    participants: [{
      uid: auth.uid,
      role: "owner",
      joinedAt: now,
      lastActiveAt: now,
      permissions: ["control", "chat", "invite", "moderate", "record"],
    }],
    maxParticipants: Math.min(body.maxParticipants || 10, 50),
    isPublic: body.isPublic ?? false,
    password: body.password,
    state: body.initialState || {},
    settings: {
      allowChat: true,
      allowVoice: true,
      allowVideo: false,
      allowScreenShare: false,
      recordSession: false,
      requireApproval: !body.isPublic,
      idleTimeoutMinutes: 30,
      persistState: true,
      ...body.settings,
    },
    createdAt: now,
    updatedAt: now,
  };

  if (body.password) {
    // Hash password
    session.password = crypto.createHash("sha256").update(body.password).digest("hex");
  }

  // Set expiration
  if (session.settings.maxDurationMinutes) {
    session.expiresAt = new Date(Date.now() + session.settings.maxDurationMinutes * 60 * 1000).toISOString();
  }

  collaborationSessions.set(id, session);
  sessionConnections.set(id, new Map());

  // Persist to database
  const db = getDB();
  await db.prepare(`
    INSERT INTO collaboration_rooms (id, type, name, owner_uid, participants, max_participants, is_public, password_hash, state, settings, created_at, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id, session.type, session.name, session.ownerUid,
    JSON.stringify(session.participants), session.maxParticipants,
    session.isPublic ? 1 : 0, session.password || null,
    JSON.stringify(session.state), JSON.stringify(session.settings),
    session.createdAt, session.updatedAt, session.expiresAt || null
  ).run();

  return json(c, session, 201);
}

// Join collaboration session
export async function handleJoinCollaborationSession(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const body = await c.req.json().catch(() => null) as { password?: string } | null;

  let session = collaborationSessions.get(sessionId);

  if (!session) {
    // Load from database
    const db = getDB();
    const row = await db.prepare("SELECT * FROM collaboration_rooms WHERE id = ?").bind(sessionId).first<Record<string, unknown>>();
    if (!row) return err("Session not found", 404);

    const sessionType = String(row.type) as CollaborationSession["type"];
    session = {
      id: String(row.id),
      type: sessionType,
      name: String(row.name),
      ownerUid: String(row.owner_uid),
      participants: JSON.parse(String(row.participants || "[]")),
      maxParticipants: Number(row.max_participants),
      isPublic: Boolean(row.is_public),
      password: row.password_hash ? String(row.password_hash) : undefined,
      state: JSON.parse(String(row.state || "{}")),
      settings: JSON.parse(String(row.settings || "{}")),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    };
    collaborationSessions.set(sessionId, session);
    sessionConnections.set(sessionId, new Map());
  }

  // Check expiration
  if (session.expiresAt && Date.now() > Date.parse(session.expiresAt)) {
    return err("Session has expired", 410);
  }

  // Check capacity
  if (session.participants.length >= session.maxParticipants) {
    return err("Session is full", 403);
  }

  // Check password
  if (session.password && body?.password) {
    const hashed = crypto.createHash("sha256").update(body.password).digest("hex");
    if (hashed !== session.password) return err("Invalid password", 403);
  } else if (session.password && !body?.password) {
    return err("Password required", 403);
  }

  // Check if already joined
  const existingIndex = session.participants.findIndex(p => p.uid === auth.uid);
  if (existingIndex >= 0) {
    // Update last active
    session.participants[existingIndex].lastActiveAt = nowIso();
    return json(c, { session, participant: session.participants[existingIndex] });
  }

  // Check approval requirement
  const requiresApproval = session.settings.requireApproval && !session.isPublic;
  const role = requiresApproval ? "viewer" : "participant";

  const now = nowIso();
  const participant: CollaborationParticipant = {
    uid: auth.uid,
    role: role as CollaborationParticipant["role"],
    joinedAt: now,
    lastActiveAt: now,
    permissions: getDefaultPermissions(role),
  };

  session.participants.push(participant);
  session.updatedAt = now;

  // Persist
  await persistSession(session);

  // Notify other participants
  await broadcastToSession(sessionId, {
    type: "presence",
    senderUid: auth.uid,
    content: JSON.stringify({ action: "join", participant }),
    timestamp: now,
  }, auth.uid);

  return json(c, { session, participant });
}

// Leave collaboration session
export async function handleLeaveCollaborationSession(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const session = collaborationSessions.get(sessionId);

  if (!session) return err("Session not found", 404);

  const participantIndex = session.participants.findIndex(p => p.uid === auth.uid);
  if (participantIndex === -1) return err("Not a participant", 403);

  // Remove participant
  const [removed] = session.participants.splice(participantIndex, 1);
  session.updatedAt = nowIso();

  // If owner leaves, transfer ownership or end session
  if (removed.role === "owner") {
    if (session.participants.length > 0) {
      // Transfer to longest-standing moderator or participant
      const newOwner = session.participants.reduce((prev, curr) =>
        curr.joinedAt < prev.joinedAt ? curr : prev
      );
      newOwner.role = "owner";
      newOwner.permissions = getDefaultPermissions("owner");
    } else {
      // No participants left - end session
      await endSession(sessionId);
      return json(c, { ok: true, ended: true });
    }
  }

  await persistSession(session);

  // Notify others
  await broadcastToSession(sessionId, {
    type: "presence",
    senderUid: auth.uid,
    content: JSON.stringify({ action: "leave", uid: auth.uid }),
    timestamp: nowIso(),
  }, auth.uid);

  return json(c, { ok: true });
}

// Get session info
export async function handleGetCollaborationSession(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  let session = collaborationSessions.get(sessionId);

  if (!session) {
    const db = getDB();
    const row = await db.prepare("SELECT * FROM collaboration_rooms WHERE id = ?").bind(sessionId).first<Record<string, unknown>>();
    if (!row) return err("Session not found", 404);

    const sessionType = String(row.type) as CollaborationSession["type"];
    session = {
      id: String(row.id),
      type: sessionType,
      name: String(row.name),
      ownerUid: String(row.owner_uid),
      participants: JSON.parse(String(row.participants || "[]")),
      maxParticipants: Number(row.max_participants),
      isPublic: Boolean(row.is_public),
      password: row.password_hash ? String(row.password_hash) : undefined,
      state: JSON.parse(String(row.state || "{}")),
      settings: JSON.parse(String(row.settings || "{}")),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    };
  }

  // Check access
  const isParticipant = session.participants.some(p => p.uid === auth.uid);
  const isAdmin = await isAdminUser(auth.uid);

  if (!isParticipant && !isAdmin && !session.isPublic) {
    return err("Access denied", 403);
  }

  // Sanitize for non-participants
  if (!isParticipant && !isAdmin) {
    return json(c, {
      id: session.id,
      type: session.type,
      name: session.name,
      ownerUid: session.ownerUid,
      participantCount: session.participants.length,
      maxParticipants: session.maxParticipants,
      isPublic: session.isPublic,
      settings: { allowChat: session.settings.allowChat },
      createdAt: session.createdAt,
    });
  }

  return json(c, session);
}

// List sessions
export async function handleListCollaborationSessions(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const type = c.req.query("type");
  const isPublic = c.req.query("public") === "true";
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 200);

  const db = getDB();
  let sql = "SELECT * FROM collaboration_rooms WHERE 1=1";
  const params: unknown[] = [];

  if (type) { sql += " AND type = ?"; params.push(type); }
  if (isPublic) { sql += " AND is_public = 1"; }
  else {
    sql += " AND (is_public = 1 OR owner_uid = ? OR EXISTS (SELECT 1 FROM json_each(participants) WHERE value->>'$.uid' = ?))";
    params.push(auth.uid, auth.uid);
  }

  sql += " AND (expires_at IS NULL OR expires_at > ?) ORDER BY created_at DESC LIMIT ?";
  params.push(nowIso(), limit);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json(c, {
    sessions: (rows.results || []).map(row => ({
      id: String(row.id),
      type: String(row.type),
      name: String(row.name),
      ownerUid: String(row.owner_uid),
      participantCount: JSON.parse(String(row.participants || "[]")).length,
      maxParticipants: Number(row.max_participants),
      isPublic: Boolean(row.is_public),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    })),
  });
}

// Update session state
export async function handleUpdateCollaborationState(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const session = collaborationSessions.get(sessionId);

  if (!session) return err("Session not found", 404);

  // Check permissions
  const participant = session.participants.find(p => p.uid === auth.uid);
  if (!participant) return err("Not a participant", 403);
  if (!participant.permissions.includes("control") && participant.role !== "owner" && participant.role !== "moderator") {
    return err("Insufficient permissions", 403);
  }

  const body = await c.req.json().catch(() => null) as { state: CollaborationState; version?: number } | null;
  if (!body || !body.state) return err("state is required", 400);

  // Apply operational transform if version provided
  if (body.version !== undefined) {
    const ops = pendingOperations.get(sessionId) || [];
    // In production, apply OT/CRDT logic here
    // For now, simple last-write-wins
  }

  session.state = { ...session.state, ...body.state };
  session.updatedAt = nowIso();

  await persistSession(session);

  // Broadcast state change
  await broadcastToSession(sessionId, {
    type: "operation",
    senderUid: auth.uid,
    content: JSON.stringify({ state: session.state }),
    timestamp: nowIso(),
  }, auth.uid);

  return json(c, { ok: true, state: session.state });
}

// Send collaboration message
export async function handleSendCollaborationMessage(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const session = collaborationSessions.get(sessionId);

  if (!session) return err("Session not found", 404);

  const participant = session.participants.find(p => p.uid === auth.uid);
  if (!participant) return err("Not a participant", 403);

  if (!session.settings.allowChat) return err("Chat not allowed in this session", 403);

  const body = await c.req.json().catch(() => null) as {
    type: CollaborationMessage["type"];
    content: string;
    metadata?: Record<string, unknown>;
  } | null;

  if (!body || !body.type || !body.content) return err("type and content required", 400);

  const message: CollaborationMessage = {
    id: crypto.randomUUID(),
    sessionId,
    senderUid: auth.uid,
    type: body.type,
    content: body.content.slice(0, 10000),
    metadata: body.metadata,
    timestamp: nowIso(),
  };

  // Store message
  const db = getDB();
  await db.prepare(`
    INSERT INTO collaboration_messages (id, session_id, sender_uid, type, content, metadata, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(message.id, message.sessionId, message.senderUid, message.type, message.content, JSON.stringify(message.metadata || {}), message.timestamp).run();

  // Broadcast to session
  await broadcastToSession(sessionId, message, auth.uid);

  return json(c, message, 201);
}

// Update cursor/selection
export async function handleUpdateCursor(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const session = collaborationSessions.get(sessionId);

  if (!session) return err("Session not found", 404);

  const participant = session.participants.find(p => p.uid === auth.uid);
  if (!participant) return err("Not a participant", 403);

  const body = await c.req.json().catch(() => null) as { cursor?: CursorPosition; selection?: SelectionRange } | null;
  if (!body) return err("Invalid request", 400);

  if (body.cursor) {
    participant.cursor = { ...body.cursor, timestamp: nowIso() };
  }
  if (body.selection) {
    participant.selection = { ...body.selection, timestamp: nowIso() };
  }
  participant.lastActiveAt = nowIso();

  // Broadcast to others (throttled in production)
  await broadcastToSession(sessionId, {
    type: "cursor",
    senderUid: auth.uid,
    content: JSON.stringify({ cursor: participant.cursor, selection: participant.selection }),
    timestamp: nowIso(),
  }, auth.uid);

  return json(c, { ok: true });
}

// Get session messages
export async function handleGetCollaborationMessages(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const sessionId = c.req.param("id");
  const session = collaborationSessions.get(sessionId);

  if (!session) return err("Session not found", 404);

  const isParticipant = session.participants.some(p => p.uid === auth.uid);
  const isAdmin = await isAdminUser(auth.uid);

  if (!isParticipant && !isAdmin) return err("Access denied", 403);

  const limit = Math.min(parseInt(c.req.query("limit") || "100"), 500);
  const before = c.req.query("before");

  const db = getDB();
  let sql = "SELECT * FROM collaboration_messages WHERE session_id = ?";
  const params: unknown[] = [sessionId];

  if (before) { sql += " AND timestamp < ?"; params.push(before); }

  sql += " ORDER BY timestamp DESC LIMIT ?";
  params.push(limit);

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();

  return json(c, {
    messages: (rows.results || []).map(row => ({
      id: String(row.id),
      sessionId: String(row.session_id),
      senderUid: String(row.sender_uid),
      type: String(row.type),
      content: String(row.content),
      metadata: JSON.parse(String(row.metadata || "{}")),
      timestamp: String(row.timestamp),
    })).reverse(),
  });
}

// WebSocket handler for real-time collaboration
export function createCollaborationWebSocketHandler(wss: WebSocketServer): void {
  wss.on("connection", async (ws: WebSocket, req) => {
    const url = new URL(req.url || "/", `http://${req.headers.host}`);
    const sessionId = url.searchParams.get("sessionId");
    const token = url.searchParams.get("token"); // JWT or session token

    if (!sessionId || !token) {
      ws.close(4001, "Missing sessionId or token");
      return;
    }

    // Validate the access token. The token is the only identity proof on this
    // socket: without signature verification any client could claim any uid
    // and join somebody else's session.
    const claims = await verifyAccessToken(token);
    if (!claims?.uid) {
      ws.close(4003, "Invalid or expired token");
      return;
    }
    const auth = { uid: claims.uid };

    const session = collaborationSessions.get(sessionId);
    if (!session) {
      ws.close(4004, "Session not found");
      return;
    }

    const participant = session.participants.find(p => p.uid === auth.uid);
    if (!participant) {
      ws.close(4003, "Not a participant");
      return;
    }

    // Register connection
    const connections = sessionConnections.get(sessionId) || new Map();
    connections.set(auth.uid, ws);
    sessionConnections.set(sessionId, connections);
    participant.connectionId = crypto.randomUUID();

    // Send current state
    ws.send(JSON.stringify({
      type: "sync",
      payload: {
        session: { id: session.id, type: session.type, state: session.state, settings: session.settings },
        participants: session.participants.map(p => ({ uid: p.uid, role: p.role, cursor: p.cursor, selection: p.selection })),
        self: { uid: auth.uid, role: participant.role, permissions: participant.permissions },
      },
    }));

    // Handle messages
    ws.on("message", async (data) => {
      try {
        const message = JSON.parse(data.toString());
        await handleWebSocketMessage(sessionId, auth.uid, message, ws);
      } catch (e) {
        console.error("WebSocket message error:", e);
      }
    });

    // Handle close
    ws.on("close", () => {
      connections.delete(auth.uid);
      participant.lastActiveAt = nowIso();
    });

    // Heartbeat
    const heartbeat = setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ping", timestamp: nowIso() }));
      } else {
        clearInterval(heartbeat);
      }
    }, 30000);

    ws.on("close", () => clearInterval(heartbeat));
  });
}

async function handleWebSocketMessage(sessionId: string, uid: string, message: any, ws: WebSocket): Promise<void> {
  const session = collaborationSessions.get(sessionId);
  if (!session) return;

  const participant = session.participants.find(p => p.uid === uid);
  if (!participant) return;

  switch (message.type) {
    case "cursor":
      if (message.cursor) {
        participant.cursor = { ...message.cursor, timestamp: nowIso() };
        participant.lastActiveAt = nowIso();
        await broadcastToSession(sessionId, { type: "cursor", senderUid: uid, content: JSON.stringify(message.cursor), timestamp: nowIso() }, uid);
      }
      break;

    case "selection":
      if (message.selection) {
        participant.selection = { ...message.selection, timestamp: nowIso() };
        await broadcastToSession(sessionId, { type: "selection", senderUid: uid, content: JSON.stringify(message.selection), timestamp: nowIso() }, uid);
      }
      break;

    case "operation":
      // Operational transform for collaborative editing
      if (message.operation) {
        const ops = pendingOperations.get(sessionId) || [];
        ops.push({ ...message.operation, id: crypto.randomUUID(), sessionId, authorUid: uid, timestamp: nowIso() });
        if (ops.length > OPERATION_HISTORY_LIMIT) ops.shift();
        pendingOperations.set(sessionId, ops);

        await broadcastToSession(sessionId, { type: "operation", senderUid: uid, content: JSON.stringify(message.operation), timestamp: nowIso() }, uid);
      }
      break;

    case "chat":
      if (session.settings.allowChat && message.content) {
        const msg: CollaborationMessage = {
          id: crypto.randomUUID(),
          sessionId,
          senderUid: uid,
          type: "chat",
          content: message.content.slice(0, 10000),
          timestamp: nowIso(),
        };

        const db = getDB();
        await db.prepare(`
          INSERT INTO collaboration_messages (id, session_id, sender_uid, type, content, timestamp)
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(msg.id, msg.sessionId, msg.senderUid, msg.type, msg.content, msg.timestamp).run();

        await broadcastToSession(sessionId, msg, uid);
      }
      break;

    case "control_request":
      // Request control (for co-browse, screen share)
      if (participant.role === "owner" || participant.role === "moderator") {
        await broadcastToSession(sessionId, { type: "control_request", senderUid: uid, content: JSON.stringify(message.payload), timestamp: nowIso() }, uid);
      }
      break;

    case "control_grant":
      if (message.targetUid) {
        const targetWs = sessionConnections.get(sessionId)?.get(message.targetUid);
        if (targetWs) {
          targetWs.send(JSON.stringify({ type: "control_grant", senderUid: uid, timestamp: nowIso() }));
        }
      }
      break;

    case "sync_request":
      // Request full state sync
      ws.send(JSON.stringify({
        type: "sync",
        payload: { session: { id: session.id, type: session.type, state: session.state, settings: session.settings }, participants: session.participants },
      }));
      break;
  }
}

async function broadcastToSession(sessionId: string, message: any, excludeUid?: string): Promise<void> {
  const connections = sessionConnections.get(sessionId);
  if (!connections) return;

  const data = JSON.stringify(message);
  for (const [uid, ws] of connections.entries()) {
    if (uid !== excludeUid && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(data);
      } catch (e) {
        console.error("Broadcast error:", e);
      }
    }
  }
}

async function persistSession(session: CollaborationSession): Promise<void> {
  const db = getDB();
  await db.prepare(`
    UPDATE collaboration_rooms SET
      participants = ?, state = ?, updated_at = ?
    WHERE id = ?
  `).bind(JSON.stringify(session.participants), JSON.stringify(session.state), session.updatedAt, session.id).run();
}

async function endSession(sessionId: string): Promise<void> {
  const session = collaborationSessions.get(sessionId);
  if (!session) return;

  // Notify all participants
  await broadcastToSession(sessionId, { type: "presence", senderUid: "system", content: JSON.stringify({ action: "ended" }), timestamp: nowIso() });

  // Close all connections
  const connections = sessionConnections.get(sessionId);
  if (connections) {
    for (const ws of connections.values()) {
      ws.close(1000, "Session ended");
    }
    connections.clear();
  }

  // Mark as ended in database: rooms have no status column, so an ended room is
  // one whose expiry has passed immediately (the list query filters on it).
  const db = getDB();
  await db.prepare("UPDATE collaboration_rooms SET expires_at = ?, updated_at = ? WHERE id = ?").bind(nowIso(), nowIso(), sessionId).run();

  collaborationSessions.delete(sessionId);
  sessionConnections.delete(sessionId);
  pendingOperations.delete(sessionId);
}

function getDefaultPermissions(role: string): string[] {
  const permissions: Record<string, string[]> = {
    owner: ["control", "chat", "invite", "moderate", "record", "manage_participants", "settings"],
    moderator: ["control", "chat", "invite", "moderate", "record"],
    participant: ["control", "chat"],
    viewer: ["chat"],
  };
  return permissions[role] || permissions.viewer;
}

// Register HTTP routes
export function registerRealtimeCollaborationRoutes(app: any): void {
  app.post("/api/collaboration/sessions", handleCreateCollaborationSession);
  app.post("/api/collaboration/sessions/:id/join", handleJoinCollaborationSession);
  app.post("/api/collaboration/sessions/:id/leave", handleLeaveCollaborationSession);
  app.get("/api/collaboration/sessions/:id", handleGetCollaborationSession);
  app.get("/api/collaboration/sessions", handleListCollaborationSessions);
  app.patch("/api/collaboration/sessions/:id/state", handleUpdateCollaborationState);
  app.post("/api/collaboration/sessions/:id/messages", handleSendCollaborationMessage);
  app.get("/api/collaboration/sessions/:id/messages", handleGetCollaborationMessages);
  app.patch("/api/collaboration/sessions/:id/cursor", handleUpdateCursor);

  // WebSocket endpoint (handled by main server)
  app.get("/api/collaboration/ws", (c: Ctx) => c.json({ message: "Use WebSocket connection" }));
}

export type { CollaborationSession, CollaborationParticipant, CollaborationState, CollaborationSettings, CollaborationMessage, OperationalTransform, PresenceUpdate, CursorPosition, SelectionRange };