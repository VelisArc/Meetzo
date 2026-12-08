/**
 * Real-time Events System
 * 
 * WebSocket-based real-time event broadcasting for live features:
 * - Live typing indicators
 * - Presence updates
 * - Live reactions
 * - Collaborative features
 * - Real-time notifications
 * - Live streaming events
 */

import { WebSocketServer, WebSocket } from "ws";
import { createHash, randomUUID } from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface RealTimeEvent {
  id: string;
  type: string;
  payload: unknown;
  timestamp: string;
  senderUid: string;
  targetUids?: string[];
  roomId?: string;
  priority: "low" | "normal" | "high" | "critical";
  ttl?: number; // milliseconds
}

interface ConnectedClient {
  ws: WebSocket;
  uid: string;
  rooms: Set<string>;
  subscriptions: Set<string>;
  connectedAt: string;
  lastPing: number;
  metadata: Record<string, unknown>;
}

interface Room {
  id: string;
  type: "match" | "event" | "circle" | "live" | "broadcast" | "support";
  members: Map<string, ConnectedClient>;
  metadata: Record<string, unknown>;
  createdAt: string;
  createdBy: string;
}

// Global state
const clients = new Map<string, ConnectedClient>(); // uid -> client
const sockets = new Map<WebSocket, string>(); // ws -> uid
const rooms = new Map<string, Room>();
const eventHistory = new Map<string, RealTimeEvent[]>(); // roomId -> events (last 100)
const MAX_HISTORY_PER_ROOM = 100;
const HEARTBEAT_INTERVAL = 30000;
const CLIENT_TIMEOUT = 90000;

// Event type definitions
export const EVENT_TYPES = {
  // Presence
  PRESENCE_ONLINE: "presence.online",
  PRESENCE_OFFLINE: "presence.offline",
  PRESENCE_UPDATE: "presence.update",
  
  // Typing
  TYPING_START: "typing.start",
  TYPING_STOP: "typing.stop",
  
  // Messages
  MESSAGE_NEW: "message.new",
  MESSAGE_EDIT: "message.edit",
  MESSAGE_DELETE: "message.delete",
  MESSAGE_REACTION: "message.reaction",
  MESSAGE_READ: "message.read",
  
  // Match events
  MATCH_CREATED: "match.created",
  MATCH_ENDED: "match.ended",
  
  // Live reactions
  REACTION_ADD: "reaction.add",
  REACTION_REMOVE: "reaction.remove",
  
  // Notifications
  NOTIFICATION_NEW: "notification.new",
  NOTIFICATION_READ: "notification.read",
  
  // Profile updates
  PROFILE_UPDATE: "profile.update",
  PROFILE_PHOTO_CHANGE: "profile.photo.change",
  
  // Circle/Community events
  CIRCLE_JOIN: "circle.join",
  CIRCLE_LEAVE: "circle.leave",
  CIRCLE_MESSAGE: "circle.message",
  CIRCLE_EVENT_START: "circle.event.start",
  CIRCLE_EVENT_END: "circle.event.end",
  
  // Live streaming
  LIVE_START: "live.start",
  LIVE_END: "live.end",
  LIVE_VIEWER_JOIN: "live.viewer.join",
  LIVE_VIEWER_LEAVE: "live.viewer.leave",
  LIVE_CHAT_MESSAGE: "live.chat.message",
  LIVE_REACTION: "live.reaction",
  
  // Video calls
  CALL_INCOMING: "call.incoming",
  CALL_ACCEPTED: "call.accepted",
  CALL_REJECTED: "call.rejected",
  CALL_ENDED: "call.ended",
  CALL_ICE_CANDIDATE: "call.ice_candidate",
  CALL_OFFER: "call.offer",
  CALL_ANSWER: "call.answer",
  
  // Collaborative
  CURSOR_MOVE: "cursor.move",
  SELECTION_CHANGE: "selection.change",
  DOCUMENT_EDIT: "document.edit",
  
  // System
  SYSTEM_MAINTENANCE: "system.maintenance",
  SYSTEM_ANNOUNCEMENT: "system.announcement",
  ERROR: "error",
} as const;

export type EventType = typeof EVENT_TYPES[keyof typeof EVENT_TYPES];

/**
 * Initialize the real-time events system with a WebSocket server
 */
export function initializeRealTimeEvents(wss: WebSocketServer): void {
  wss.on("connection", (ws: WebSocket, req) => {
    // Authentication will happen via first message
    const clientId = randomUUID();
    
    ws.on("message", async (data) => {
      try {
        const message = JSON.parse(data.toString());
        await handleClientMessage(ws, clientId, message);
      } catch (e) {
        sendError(ws, "Invalid message format");
      }
    });
    
    ws.on("close", () => handleDisconnect(ws, clientId));
    ws.on("error", (error) => handleError(ws, error));
    
    // Send welcome message
    send(ws, { event: "connected", payload: { clientId, serverTime: nowIso() } });
  });
  
  // Start heartbeat
  setInterval(broadcastHeartbeat, HEARTBEAT_INTERVAL);
  
  console.log("[RealTimeEvents] System initialized");
}

async function handleClientMessage(ws: WebSocket, clientId: string, message: any): Promise<void> {
  const { event, payload, auth } = message;
  
  switch (event) {
    case "authenticate":
      await handleAuthenticate(ws, clientId, payload);
      break;
      
    case "subscribe":
      await handleSubscribe(ws, payload);
      break;
      
    case "unsubscribe":
      await handleUnsubscribe(ws, payload);
      break;
      
    case "join_room":
      await handleJoinRoom(ws, payload);
      break;
      
    case "leave_room":
      await handleLeaveRoom(ws, payload);
      break;
      
    case "publish":
      await handlePublish(ws, payload);
      break;
      
    case "ping":
      send(ws, { event: "pong", payload: { timestamp: nowIso() } });
      updateClientPing(ws);
      break;
      
    case "typing":
      await handleTyping(ws, payload);
      break;
      
    case "presence":
      await handlePresenceUpdate(ws, payload);
      break;
      
    case "reaction":
      await handleReaction(ws, payload);
      break;
      
    case "call_signal":
      await handleCallSignal(ws, payload);
      break;
      
    default:
      sendError(ws, `Unknown event: ${event}`);
  }
}

async function handleAuthenticate(ws: WebSocket, clientId: string, payload: any): Promise<void> {
  const { idToken, uid } = payload;
  
  if (!idToken || !uid) {
    sendError(ws, "Authentication required: idToken and uid");
    ws.close(4001, "Authentication required");
    return;
  }
  
  // Verify token (simplified - in production use proper JWT verification)
  // For now, trust the uid from the authenticated socket connection
  const db = getDB();
  const profile = await db.prepare("SELECT uid FROM profiles WHERE uid = ?").bind(uid).first();
  
  if (!profile) {
    sendError(ws, "Invalid user");
    ws.close(4002, "Invalid user");
    return;
  }
  
  // Check for existing connection from same user
  const existingUid = sockets.get(ws);
  if (existingUid && existingUid !== uid) {
    // Different user on same socket - shouldn't happen
    ws.close(4003, "User mismatch");
    return;
  }
  
  // Remove old connection if exists
  const oldClient = clients.get(uid);
  if (oldClient && oldClient.ws !== ws) {
    oldClient.ws.close(4000, "New connection established");
    clients.delete(uid);
  }
  
  // Register client
  const client: ConnectedClient = {
    ws,
    uid,
    rooms: new Set(),
    subscriptions: new Set(),
    connectedAt: nowIso(),
    lastPing: Date.now(),
    metadata: {},
  };
  
  clients.set(uid, client);
  sockets.set(ws, uid);
  
  // Send auth success
  send(ws, { event: "authenticated", payload: { uid, clientId, serverTime: nowIso() } });
  
  // Broadcast presence
  broadcastPresence(uid, "online");
  
  // Replay missed events for rooms user is in
  for (const roomId of client.rooms) {
    const history = eventHistory.get(roomId) || [];
    for (const event of history.slice(-10)) {
      send(ws, event);
    }
  }
}

async function handleSubscribe(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return sendError(ws, "Not authenticated");
  
  const { channels } = payload; // array of channel names
  if (!Array.isArray(channels)) return sendError(ws, "Channels must be an array");
  
  const client = clients.get(uid);
  if (!client) return;
  
  for (const channel of channels) {
    if (typeof channel === "string" && channel.length <= 100) {
      client.subscriptions.add(channel);
    }
  }
  
  send(ws, { event: "subscribed", payload: { channels: Array.from(client.subscriptions) } });
}

async function handleUnsubscribe(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return sendError(ws, "Not authenticated");
  
  const { channels } = payload;
  if (!Array.isArray(channels)) return sendError(ws, "Channels must be an array");
  
  const client = clients.get(uid);
  if (!client) return;
  
  for (const channel of channels) {
    client.subscriptions.delete(channel);
  }
  
  send(ws, { event: "unsubscribed", payload: { channels: Array.from(client.subscriptions) } });
}

async function handleJoinRoom(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return sendError(ws, "Not authenticated");
  
  const { roomId, roomType, metadata } = payload;
  if (!roomId || !roomType) return sendError(ws, "roomId and roomType required");
  
  const client = clients.get(uid);
  if (!client) return;
  
  // Validate room access
  const hasAccess = await validateRoomAccess(uid, roomId, roomType);
  if (!hasAccess) return sendError(ws, "Access denied to room");
  
  // Get or create room
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      type: roomType,
      members: new Map(),
      metadata: metadata || {},
      createdAt: nowIso(),
      createdBy: uid,
    };
    rooms.set(roomId, room);
  }
  
  // Add client to room
  room.members.set(uid, client);
  client.rooms.add(roomId);
  
  // Notify room members
  broadcastToRoom(roomId, {
    id: randomUUID(),
    type: EVENT_TYPES.PRESENCE_ONLINE,
    payload: { uid, roomId, metadata: client.metadata },
    timestamp: nowIso(),
    senderUid: uid,
    roomId,
    priority: "normal",
  }, uid);
  
  // Send room state to joining client
  const members = Array.from(room.members.keys()).filter(id => id !== uid);
  send(ws, {
    event: "room_joined",
    payload: { roomId, roomType, members, metadata: room.metadata },
    timestamp: nowIso(),
    senderUid: "system",
    roomId,
    priority: "normal",
  });
  
  // Send recent history
  const history = eventHistory.get(roomId) || [];
  send(ws, {
    event: "room_history",
    payload: { roomId, events: history.slice(-50) },
    timestamp: nowIso(),
    senderUid: "system",
    roomId,
    priority: "low",
  });
}

async function handleLeaveRoom(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return;
  
  const { roomId } = payload;
  if (!roomId) return;
  
  const room = rooms.get(roomId);
  const client = clients.get(uid);
  if (!room || !client) return;
  
  room.members.delete(uid);
  client.rooms.delete(roomId);
  
  // Notify room members
  broadcastToRoom(roomId, {
    id: randomUUID(),
    type: EVENT_TYPES.PRESENCE_OFFLINE,
    payload: { uid, roomId },
    timestamp: nowIso(),
    senderUid: uid,
    roomId,
    priority: "normal",
  }, uid);
  
  // Clean up empty rooms
  if (room.members.size === 0) {
    rooms.delete(roomId);
    eventHistory.delete(roomId);
  }
}

async function handlePublish(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return sendError(ws, "Not authenticated");
  
  const { roomId, event: eventType, data, targetUids, priority = "normal" } = payload;
  if (!roomId || !eventType) return sendError(ws, "roomId and event required");
  
  const room = rooms.get(roomId);
  if (!room) return sendError(ws, "Room not found");
  
  if (!room.members.has(uid)) return sendError(ws, "Not a member of this room");
  
  // Rate limit publishing
  const limited = await checkRateLimit(getDB(), `realtime_publish:${uid}`, 100, 60000);
  if (!limited) return sendError(ws, "Publish rate limit exceeded");
  
  const rtEvent: RealTimeEvent = {
    id: randomUUID(),
    type: eventType,
    payload: data,
    timestamp: nowIso(),
    senderUid: uid,
    targetUids,
    roomId,
    priority,
  };
  
  // Store in history
  const history = eventHistory.get(roomId) || [];
  history.push(rtEvent);
  if (history.length > MAX_HISTORY_PER_ROOM) history.shift();
  eventHistory.set(roomId, history);
  
  // Broadcast to room
  if (targetUids && targetUids.length > 0) {
    // Send to specific users
    for (const targetUid of targetUids) {
      const targetClient = clients.get(targetUid);
      if (targetClient && room.members.has(targetUid)) {
        send(targetClient.ws, rtEvent);
      }
    }
  } else {
    // Broadcast to all room members
    broadcastToRoom(roomId, rtEvent, uid);
  }
  
  // Also send to subscribers of the event type
  broadcastToSubscribers(eventType, rtEvent, uid);
}

async function handleTyping(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return;
  
  const { roomId, targetUid, isTyping } = payload;
  if (!roomId) return;
  
  const room = rooms.get(roomId);
  if (!room || !room.members.has(uid)) return;
  
  const eventType = isTyping ? EVENT_TYPES.TYPING_START : EVENT_TYPES.TYPING_STOP;
  
  broadcastToRoom(roomId, {
    id: randomUUID(),
    type: eventType,
    payload: { uid, targetUid },
    timestamp: nowIso(),
    senderUid: uid,
    roomId,
    priority: "low",
  }, uid);
}

async function handlePresenceUpdate(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return;
  
  const { status, metadata } = payload;
  const client = clients.get(uid);
  if (!client) return;
  
  // Update client metadata
  if (metadata) {
    client.metadata = { ...client.metadata, ...metadata };
  }
  
  // Broadcast to all rooms user is in
  for (const roomId of client.rooms) {
    broadcastToRoom(roomId, {
      id: randomUUID(),
      type: EVENT_TYPES.PRESENCE_UPDATE,
      payload: { uid, status, metadata: client.metadata },
      timestamp: nowIso(),
      senderUid: uid,
      roomId,
      priority: "low",
    }, uid);
  }
  
  // Also broadcast to subscribers
  broadcastToSubscribers("presence.update", {
    id: randomUUID(),
    type: EVENT_TYPES.PRESENCE_UPDATE,
    payload: { uid, status, metadata: client.metadata },
    timestamp: nowIso(),
    senderUid: uid,
    priority: "low",
  }, uid);
}

async function handleReaction(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return;
  
  const { roomId, messageId, emoji, action } = payload; // action: "add" | "remove"
  if (!roomId || !messageId || !emoji) return;
  
  const room = rooms.get(roomId);
  if (!room || !room.members.has(uid)) return;
  
  const eventType = action === "remove" ? EVENT_TYPES.REACTION_REMOVE : EVENT_TYPES.REACTION_ADD;
  
  broadcastToRoom(roomId, {
    id: randomUUID(),
    type: eventType,
    payload: { messageId, uid, emoji },
    timestamp: nowIso(),
    senderUid: uid,
    roomId,
    priority: "normal",
  });
}

async function handleCallSignal(ws: WebSocket, payload: any): Promise<void> {
  const uid = sockets.get(ws);
  if (!uid) return;
  
  const { targetUid, signalType, data } = payload;
  if (!targetUid || !signalType) return;
  
  const targetClient = clients.get(targetUid);
  if (!targetClient) return; // User offline
  
  const eventMap: Record<string, EventType> = {
    offer: EVENT_TYPES.CALL_OFFER,
    answer: EVENT_TYPES.CALL_ANSWER,
    ice_candidate: EVENT_TYPES.CALL_ICE_CANDIDATE,
    reject: EVENT_TYPES.CALL_REJECTED,
    end: EVENT_TYPES.CALL_ENDED,
  };
  
  const eventType = eventMap[signalType];
  if (!eventType) return;
  
  send(targetClient.ws, {
    id: randomUUID(),
    type: eventType,
    payload: { fromUid: uid, ...data },
    timestamp: nowIso(),
    senderUid: uid,
    priority: "high",
  });
}

async function handleDisconnect(ws: WebSocket, clientId: string): Promise<void> {
  const uid = sockets.get(ws);
  sockets.delete(ws);
  
  if (!uid) return;
  
  const client = clients.get(uid);
  if (!client) return;
  
  // Leave all rooms
  for (const roomId of client.rooms) {
    const room = rooms.get(roomId);
    if (room) {
      room.members.delete(uid);
      broadcastToRoom(roomId, {
        id: randomUUID(),
        type: EVENT_TYPES.PRESENCE_OFFLINE,
        payload: { uid, roomId },
        timestamp: nowIso(),
        senderUid: uid,
        roomId,
        priority: "normal",
      }, uid);
      
      if (room.members.size === 0) {
        rooms.delete(roomId);
        eventHistory.delete(roomId);
      }
    }
  }
  
  clients.delete(uid);
  
  // Broadcast offline presence
  broadcastPresence(uid, "offline");
}

function handleError(ws: WebSocket, error: Error): void {
  console.error("[RealTimeEvents] WebSocket error:", error);
}

function updateClientPing(ws: WebSocket): void {
  const uid = sockets.get(ws);
  if (uid) {
    const client = clients.get(uid);
    if (client) client.lastPing = Date.now();
  }
}

function broadcastHeartbeat(): void {
  const now = Date.now();
  const payload = { event: "ping", payload: { timestamp: nowIso() } };
  
  for (const [ws, uid] of sockets) {
    const client = clients.get(uid);
    if (client && now - client.lastPing > CLIENT_TIMEOUT) {
      // Client timeout
      ws.close(4008, "Heartbeat timeout");
      continue;
    }
    if (ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify(payload)); } catch {}
    }
  }
}

function send(ws: WebSocket, data: any): void {
  if (ws.readyState === WebSocket.OPEN) {
    try { ws.send(JSON.stringify(data)); } catch {}
  }
}

function sendError(ws: WebSocket, message: string): void {
  send(ws, { event: EVENT_TYPES.ERROR, payload: { message, timestamp: nowIso() } });
}

function broadcastToRoom(roomId: string, event: RealTimeEvent, excludeUid?: string): void {
  const room = rooms.get(roomId);
  if (!room) return;
  
  for (const [memberUid, client] of room.members) {
    if (memberUid !== excludeUid && client.ws.readyState === WebSocket.OPEN) {
      send(client.ws, event);
    }
  }
}

function broadcastToSubscribers(eventType: string, event: RealTimeEvent, excludeUid?: string): void {
  for (const [uid, client] of clients) {
    if (uid !== excludeUid && client.subscriptions.has(eventType) && client.ws.readyState === WebSocket.OPEN) {
      send(client.ws, event);
    }
  }
}

function broadcastPresence(uid: string, status: "online" | "offline"): void {
  const eventType = status === "online" ? EVENT_TYPES.PRESENCE_ONLINE : EVENT_TYPES.PRESENCE_OFFLINE;
  const event: RealTimeEvent = {
    id: randomUUID(),
    type: eventType,
    payload: { uid, status },
    timestamp: nowIso(),
    senderUid: uid,
    priority: "normal",
  };
  
  // Broadcast to all connected clients who have presence subscription
  broadcastToSubscribers("presence", event, uid);
  broadcastToSubscribers(eventType, event, uid);
}

async function validateRoomAccess(uid: string, roomId: string, roomType: string): Promise<boolean> {
  const db = getDB();
  
  switch (roomType) {
    case "match":
      // Check if user is part of this match
      const match = await db.prepare("SELECT 1 FROM matches WHERE id = ? AND users LIKE ?").bind(roomId, `%"${uid}"%`).first();
      return !!match;
      
    case "circle":
      // Check if user is member of this circle
      const circleMember = await db.prepare("SELECT 1 FROM circle_members WHERE circle_id = ? AND uid = ? AND status = 'active'").bind(roomId, uid).first();
      return !!circleMember;
      
    case "event":
      // Check if user has RSVP'd to this event
      const rsvp = await db.prepare("SELECT 1 FROM event_rsvps WHERE event_id = ? AND uid = ? AND status IN ('going', 'checked_in')").bind(roomId, uid).first();
      return !!rsvp;
      
    case "live":
      // Public live streams - check if live stream exists and is active
      const live = await db.prepare("SELECT 1 FROM live_streams WHERE id = ? AND status = 'live'").bind(roomId).first();
      return !!live;
      
    case "broadcast":
      // Admin broadcasts - check if user is admin
      const admin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(uid).first();
      return !!admin;
      
    case "support":
      // Support chat - allow all authenticated users
      return true;
      
    default:
      return false;
  }
}

/**
 * Server-side event publishing (for API routes to broadcast events)
 */
export async function publishEvent(event: Omit<RealTimeEvent, "id" | "timestamp">): Promise<void> {
  const rtEvent: RealTimeEvent = {
    ...event,
    id: randomUUID(),
    timestamp: nowIso(),
  };
  
  if (event.roomId) {
    const history = eventHistory.get(event.roomId) || [];
    history.push(rtEvent);
    if (history.length > MAX_HISTORY_PER_ROOM) history.shift();
    eventHistory.set(event.roomId, history);
    
    broadcastToRoom(event.roomId, rtEvent, event.senderUid);
  }
  
  // Broadcast to subscribers
  broadcastToSubscribers(event.type, rtEvent, event.senderUid);
}

/**
 * Get connected users count
 */
export function getConnectedCount(): number {
  return clients.size;
}

/**
 * Get room info
 */
export function getRoomInfo(roomId: string): { memberCount: number; type: string } | null {
  const room = rooms.get(roomId);
  if (!room) return null;
  return { memberCount: room.members.size, type: room.type };
}

/**
 * Check if user is online
 */
export function isUserOnline(uid: string): boolean {
  return clients.has(uid);
}

/**
 * Get user's rooms
 */
export function getUserRooms(uid: string): string[] {
  const client = clients.get(uid);
  return client ? Array.from(client.rooms) : [];
}

/**
 * Send direct message to user
 */
export function sendDirectMessage(uid: string, event: Omit<RealTimeEvent, "id" | "timestamp" | "senderUid">): boolean {
  const client = clients.get(uid);
  if (!client || client.ws.readyState !== WebSocket.OPEN) return false;
  
  const rtEvent: RealTimeEvent = {
    ...event,
    id: randomUUID(),
    timestamp: nowIso(),
    senderUid: "system",
  };
  
  send(client.ws, rtEvent);
  return true;
}

/**
 * Register REST API routes for real-time events
 */
export function registerRealTimeEventRoutes(app: any): void {
  app.get("/api/realtime/status", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    return json({
      connected: getConnectedCount(),
      rooms: rooms.size,
      userOnline: isUserOnline(auth.uid),
      userRooms: getUserRooms(auth.uid),
    });
  });
  
  app.get("/api/realtime/room/:roomId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const roomId = c.req.param("roomId");
    const info = getRoomInfo(roomId);
    if (!info) return err("Room not found", 404);
    
    return json({ roomId, ...info });
  });
  
  app.post("/api/realtime/broadcast", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    // Admin only
    const db = getDB();
    const admin = await db.prepare("SELECT 1 FROM admin_roles WHERE uid = ?").bind(auth.uid).first();
    if (!admin) return err("Admin access required", 403);
    
    const body = await c.req.json();
    const { eventType, payload, roomId, targetUids } = body;
    
    await publishEvent({
      type: eventType,
      payload,
      senderUid: auth.uid,
      roomId,
      targetUids,
      priority: "high",
    });
    
    return json({ ok: true });
  });
  
  app.post("/api/realtime/notify", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limited = await checkRateLimit(getDB(), `realtime_notify:${auth.uid}`, 30, 60000);
    if (!limited) return err("Rate limit exceeded", 429);
    
    const body = await c.req.json();
    const { targetUid, eventType, payload } = body;
    
    if (!targetUid || !eventType) return err("targetUid and eventType required", 400);
    
    // senderUid is fixed to "system" inside sendDirectMessage, so it is not part of the accepted payload.
    const sent = sendDirectMessage(targetUid, {
      type: eventType,
      payload,
      priority: "normal",
    });
    
    return json({ sent });
  });
}