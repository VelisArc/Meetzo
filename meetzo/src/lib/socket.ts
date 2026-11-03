"use client";

import { getApiUrl } from "./api";

type MessageHandler = (payload: unknown) => void;

interface MessageSentPayload {
  messageId?: string;
  matchId?: string;
}

interface MessageErrorPayload {
  messageId?: string;
  error?: string;
}

interface PresenceStatusPayload {
  request_id?: string;
  online?: Record<string, boolean>;
}

// History rows straight from the backend MessageHub (matchId is added by
// the caller — one request is always scoped to a single conversation).
export interface HistoryRow {
  id: string;
  senderUid: string;
  content: string;
  timestamp: string;
  read: boolean;
  edited: boolean;
  deletedBy: string[];
  replyTo?: string | null;
  reactions?: Record<string, string>;
}

interface HistoryPayload {
  request_id?: string;
  matchId?: string;
  messages?: HistoryRow[];
}

type KeyResolver = (key: string | null) => void;
type MessageResolver = (messageId: string | null) => void;
type PresenceResolver = (online: Record<string, boolean>) => void;
type HistoryResolver = (rows: HistoryRow[] | null) => void;
type TokenGetter = () => Promise<string>;

const MAX_RECONNECT_DELAY_MS = 30_000;
const BASE_RECONNECT_DELAY_MS = 1_000;
const MESSAGE_SEND_TIMEOUT_MS = 30_000;
const PRESENCE_TIMEOUT_MS = 5_000;
const HISTORY_TIMEOUT_MS = 10_000;

function normalizeSocketUrl(url: string): string {
  let u = (url || "").trim();
  if (!u) return "";
  if (u.startsWith("http://")) u = "ws://" + u.slice("http://".length);
  else if (u.startsWith("https://")) u = "wss://" + u.slice("https://".length);
  return u;
}

class ChatSocket {
  private ws: WebSocket | null = null;
  private url: string;
  private uid: string | null = null;

  private getIdToken: TokenGetter | null = null;
  private listeners = new Map<string, Set<MessageHandler>>();
  private keyResolvers = new Map<string, KeyResolver>();
  private keyTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private messageResolvers = new Map<string, MessageResolver>();
  private messageTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private presenceResolvers = new Map<string, PresenceResolver>();
  private presenceTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private historyResolvers = new Map<string, HistoryResolver>();
  private historyTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  // Edits/unsends/clears issued while the socket is down used to vanish.
  // Queue them and replay once authentication succeeds.
  private pendingActions: Array<{ event: string; payload: unknown }> = [];
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private shouldReconnect = false;
  private authenticated = false;

  constructor(url: string) {
    this.url = normalizeSocketUrl(url);
  }

  // uid + publicKey stay for identity continuity; the actual authentication
  // is the JWT token fetched fresh on every (re)connect.
  connect(uid: string, getIdToken: TokenGetter): ChatSocket {
    const sameUser = this.uid === uid;
    // Never replay account A's queued edits/unsends on account B's socket.
    if (!sameUser) this.pendingActions = [];
    this.uid = uid;
    this.getIdToken = getIdToken;

    if (sameUser && this.authenticated && this.ws?.readyState === WebSocket.OPEN) {
      return this;
    }
    // A handshake for the same user is already in flight — let it finish
    // to avoid duplicate authentications on the server.
    if (sameUser && this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return this;
    }

    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket();
    return this;
  }

  private async openSocket(): Promise<void> {
    if (!this.uid || !this.getIdToken) return;
    if (this.ws?.readyState === WebSocket.OPEN) return;

    const token = await this.getIdToken();
    if (!token) {
      console.warn("No auth token available for WebSocket connection");
      this.scheduleReconnect();
      return;
    }

    const wsUrl = `${this.url}?token=${encodeURIComponent(token)}`;
    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.authenticated = true;
      this.reconnectAttempt = 0;
      // Replay any actions queued while offline
      for (const action of this.pendingActions) {
        this.send(action.event, action.payload);
      }
      this.pendingActions = [];
    };

    this.ws.onmessage = (event) => {
      this.handleMessage(event.data);
    };

    this.ws.onclose = (event) => {
      this.authenticated = false;
      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    };

    this.ws.onerror = (error) => {
      console.error("WebSocket error:", error);
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer) return;
    const delay = Math.min(BASE_RECONNECT_DELAY_MS * Math.pow(2, this.reconnectAttempt), MAX_RECONNECT_DELAY_MS);
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldReconnect) this.openSocket();
    }, delay);
  }

  private handleMessage(data: string): void {
    let parsed: { event: string; payload?: unknown };
    try {
      parsed = JSON.parse(data);
    } catch {
      return;
    }

    const { event, payload } = parsed;
    if (!event) return;

    // Resolve pending promises
    if (event === "authenticated") {
      const p = payload as { uid?: string };
      if (p?.uid) {
        // Resolve any waiting key resolvers
        for (const [key, resolver] of this.keyResolvers) {
          resolver(key);
        }
        this.keyResolvers.clear();
        for (const [, timeout] of this.keyTimeouts) clearTimeout(timeout);
        this.keyTimeouts.clear();
      }
    }

    if (event === "auth_error") {
      this.authenticated = false;
      // Reject pending key resolvers
      for (const [, resolver] of this.keyResolvers) {
        resolver(null);
      }
      this.keyResolvers.clear();
      for (const [, timeout] of this.keyTimeouts) clearTimeout(timeout);
      this.keyTimeouts.clear();
    }

    // Notify listeners
    const handlers = this.listeners.get(event);
    if (handlers) {
      handlers.forEach((handler) => {
        try { handler(payload); } catch { /* ignore */ }
      }
    }

    // Resolve specific request types
    if (event === "message_sent" || event === "message_error") {
      const p = payload as { messageId?: string };
      if (p?.messageId) {
        const resolver = this.messageResolvers.get(p.messageId);
        if (resolver) {
          resolver(event === "message_sent" ? p.messageId : null);
          this.messageResolvers.delete(p.messageId);
          const timeout = this.messageTimeouts.get(p.messageId);
          if (timeout) clearTimeout(timeout);
          this.messageTimeouts.delete(p.messageId);
        }
      }
    }

    if (event === "presence_status") {
      const p = payload as { request_id?: string; online?: Record<string, boolean> };
      if (p?.request_id) {
        const resolver = this.presenceResolvers.get(p.request_id);
        if (resolver) {
          resolver(p.online || {});
          this.presenceResolvers.delete(p.request_id);
          const timeout = this.presenceTimeouts.get(p.request_id);
          if (timeout) clearTimeout(timeout);
          this.presenceTimeouts.delete(p.request_id);
        }
      }
    }

    if (event === "history") {
      const p = payload as { request_id?: string; messages?: HistoryRow[] };
      if (p?.request_id) {
        const resolver = this.historyResolvers.get(p.request_id);
        if (resolver) {
          resolver(p.messages || null);
          this.historyResolvers.delete(p.request_id);
          const timeout = this.historyTimeouts.get(p.request_id);
          if (timeout) clearTimeout(timeout);
          this.historyTimeouts.delete(p.request_id);
        }
      }
    }
  }

  private send(event: string, payload: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) {
      this.pendingActions.push({ event, payload });
      return false;
    }
    try {
      this.ws.send(JSON.stringify({ event, payload }));
      return true;
    } catch {
      this.pendingActions.push({ event, payload });
      return false;
    }
  }

  // Public API
  on(event: string, handler: MessageHandler): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => {
      set?.delete(handler);
      if (set?.size === 0) this.listeners.delete(event);
    };
  }

  off(event: string, handler: MessageHandler): void {
    this.listeners.get(event)?.delete(handler);
  }

  sendMessage(params: { matchId: string; targetUid: string; content: string; messageId?: string; replyTo?: string }): Promise<string> {
    return new Promise((resolve, reject) => {
      const messageId = params.messageId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      if (params.messageId) {
        this.messageResolvers.set(messageId, resolve);
        this.messageTimeouts.set(messageId, setTimeout(() => {
          this.messageResolvers.delete(messageId);
          this.messageTimeouts.delete(messageId);
          reject(new Error("Message send timeout"));
        }, MESSAGE_SEND_TIMEOUT_MS));
      }
      this.send("send_message", {
        matchId: params.matchId,
        targetUid: params.targetUid,
        content: params.content,
        messageId,
        replyTo: params.replyTo || null,
      });
      if (!params.messageId) resolve(messageId);
    });
  }

  requestHistory(matchId: string, limit = 100): Promise<HistoryRow[]> {
    return new Promise((resolve) => {
      const requestId = `hist_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      this.historyResolvers.set(requestId, resolve);
      this.historyTimeouts.set(requestId, setTimeout(() => {
        this.historyResolvers.delete(requestId);
        this.historyTimeouts.delete(requestId);
        resolve([]);
      }, HISTORY_TIMEOUT_MS));
      this.send("request_history", { request_id: requestId, matchId, limit });
    });
  }

  getPresence(uids: string[]): Promise<Record<string, boolean>> {
    return new Promise((resolve) => {
      const requestId = `pres_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      this.presenceResolvers.set(requestId, resolve);
      this.presenceTimeouts.set(requestId, setTimeout(() => {
        this.presenceResolvers.delete(requestId);
        this.presenceTimeouts.delete(requestId);
        resolve({});
      }, PRESENCE_TIMEOUT_MS));
      this.send("presence_ping", { request_id: requestId, uids });
    });
  }

  sendTyping(matchId: string, targetUid: string): void {
    this.send("typing", { matchId, targetUid });
  }

  sendStopTyping(matchId: string, targetUid: string): void {
    this.send("stop_typing", { matchId, targetUid });
  }

  markRead(matchId: string, targetUid: string, messageIds: string[]): void {
    this.send("message_read", { matchId, targetUid, messageIds });
  }

  reactMessage(matchId: string, targetUid: string, messageId: string, emoji: string): void {
    this.send("react_message", { matchId, targetUid, messageId, emoji });
  }

  editMessage(matchId: string, targetUid: string, messageId: string, content: string): void {
    this.send("edit_message", { matchId, targetUid, messageId, content });
  }

  deleteMessage(matchId: string, targetUid: string, messageId: string): void {
    this.send("delete_message", { matchId, targetUid, messageId });
  }

  deleteForMe(matchId: string, messageId: string): void {
    this.send("delete_for_me", { matchId, messageId });
  }

  clearChat(matchId: string): void {
    this.send("clear_chat", { matchId });
  }

  sendWebRTCSignal(matchId: string, targetUid: string, type: string, data: unknown): void {
    this.send("webrtc_signal", { matchId, targetUid, type, data });
  }

  disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close(1000, "Client disconnect");
      this.ws = null;
    }
    this.authenticated = false;
    this.uid = null;
  }

  suspend(): void {
    this.shouldReconnect = false;
    if (this.ws) {
      this.ws.close(1000, "Suspend");
      this.ws = null;
    }
    this.authenticated = false;
  }

  resume(uid: string, getIdToken: TokenGetter) {
    this.uid = uid;
    this.getIdToken = getIdToken;
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket();
  }
}

let chatSocket: ChatSocket | null = null;

export function getChatSocket(): ChatSocket {
  if (!chatSocket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || "wss://api.meetzo.online/chat";
    chatSocket = new ChatSocket(url);
  }
  return chatSocket;
}

export function connectSocket(uid: string, getIdToken: () => Promise<string>): void {
  const socket = getChatSocket();
  socket.connect(uid, getIdToken);
}

export function disconnectSocket(): void {
  if (chatSocket) {
    chatSocket.disconnect();
    chatSocket = null;
  }
}

/** Background: close the transport but keep handlers attached to the singleton. */
export function suspendSocket(): void {
  chatSocket?.suspend();
}

/** Foreground: reconnect the same instance so registered listeners survive. */
export function resumeSocket(uid: string, getIdToken: () => Promise<string>): void {
  getChatSocket().resume(uid, getIdToken);
}