"use client";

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
  private messageFlights = new Map<string, Promise<string | null>>();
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

  // The Meetzo access token is fetched fresh on every (re)connect. uid is also
  // sent for a smooth rollout against workers that still accept it.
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
    // instead of tearing it down and opening a second socket.
    if (sameUser && this.shouldReconnect && this.ws?.readyState === WebSocket.CONNECTING) {
      return this;
    }

    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.openSocket();
    return this;
  }

  private emitLocal(event: string, payload?: unknown) {
    const handlers = this.listeners.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      try { handler(payload); } catch { /* ignore handler errors */ }
    }
  }

  private opening: Promise<void> | null = null;

  private openSocket(): Promise<void> {
    // Single-flight: two quick sends during a reconnect must share one
    // handshake instead of closing each other's socket.
    if (this.opening) return this.opening;
    this.opening = this.openSocketInner().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async openSocketInner() {
    if (!this.url || typeof window === "undefined") return;
    this.closeSocket(false);
    // Keep credentials out of the URL: reverse proxies and access logs often
    // record request targets. The server authenticates the connection from the
    // first message, with an early-message buffer while verification runs.
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws.onopen = () => {
      this.emitLocal("connecting");
      this.getIdToken?.()
        .then((idToken) => {
          this.sendRaw("authenticate", { 
            idToken, 
            uid: this.uid,
            origin: typeof window !== "undefined" ? window.location.origin : undefined
          });
        })
        .catch(() => this.scheduleReconnect());
    };
    this.ws.onmessage = (evt) => this.handleMessage(evt);
    this.ws.onclose = (event) => {
      if (event.code === 4003 && event.reason === "account_suspended") {
        this.onAccountSuspended();
        return;
      }
      this.authenticated = false;
      this.emitLocal("disconnect");
      if (this.shouldReconnect) this.scheduleReconnect();
    };
    this.ws.onerror = () => {
      this.emitLocal("disconnect");
    };
  }

  private closeSocket(clearReconnect: boolean) {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    if (clearReconnect) this.shouldReconnect = false;
    if (this.ws) {
      const ws = this.ws;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      if (ws.readyState === WebSocket.CONNECTING) {
        // Closing a socket mid-handshake makes the browser log
        // "WebSocket is closed before the connection is established".
        // Let the handshake finish, then close it quietly on open.
        ws.onopen = () => { try { ws.close(); } catch { /* ignore */ } };
      } else {
        try { ws.close(); } catch { /* ignore */ }
      }
      this.ws = null;
    }
    this.authenticated = false;
  }

  private onAccountSuspended() {
    this.closeSocket(true);
    this.emitLocal("disconnect");
    window.dispatchEvent(new CustomEvent("meetzo:auth-expired"));
  }

  private scheduleReconnect() {
    if (!this.shouldReconnect || this.reconnectTimer) return;
    this.reconnectAttempt += 1;
    const delay = Math.min(MAX_RECONNECT_DELAY_MS, BASE_RECONNECT_DELAY_MS * 2 ** (this.reconnectAttempt - 1));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  private handleMessage(evt: MessageEvent) {
    let parsed: { event?: string; payload?: unknown };
    try {
      parsed = JSON.parse(typeof evt.data === "string" ? evt.data : "");
    } catch { return; }
    const event = parsed?.event;
    if (!event) return;
    const payload = parsed.payload;

    if (event === "authenticated") {
      this.authenticated = true;
      this.reconnectAttempt = 0;
      this.flushPendingActions();
      this.emitLocal("connected", payload);
      return;
    }

    if (event === "auth_error") {
      if ((payload as { message?: string } | null)?.message === "account_suspended") {
        this.onAccountSuspended();
        return;
      }
      this.authenticated = false;
      this.emitLocal("disconnect", payload);
      // Usually an expired token — the reconnect cycle fetches a fresh one.
      if (this.shouldReconnect) this.scheduleReconnect();
      return;
    }

    if (event === "ping") {
      // Heartbeat probe — reply so the server knows the socket is alive.
      this.sendRaw("pong", { t: (payload as { t?: number } | null)?.t ?? null });
      return;
    }



    if (event === "message_sent") {
      this.emitLocal(event, payload);
      const data = (payload || {}) as MessageSentPayload;
      const id = typeof data.messageId === "string" ? data.messageId : "";
      const resolver = id ? this.messageResolvers.get(id) : undefined;
      if (id && resolver) {
        this.clearMessageTimeout(id);
        this.messageResolvers.delete(id);
        resolver(id);
      }
      return;
    }

    if (event === "message_error") {
      this.emitLocal(event, payload);
      const data = (payload || {}) as MessageErrorPayload & { error?: unknown };
      if (data.error === "profile_incomplete" && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("meetzo:profile-setup-required"));
      }
      const id = typeof data.messageId === "string" ? data.messageId : "";
      const resolver = id ? this.messageResolvers.get(id) : undefined;
      if (id && resolver) {
        this.clearMessageTimeout(id);
        this.messageResolvers.delete(id);
        resolver(null);
      }
      return;
    }

    if (event === "presence_status") {
      const data = (payload || {}) as PresenceStatusPayload;
      const id = typeof data.request_id === "string" ? data.request_id : "";
      const resolver = id ? this.presenceResolvers.get(id) : undefined;
      if (id && resolver) {
        this.clearPresenceTimeout(id);
        this.presenceResolvers.delete(id);
        resolver(data.online || {});
      }
      return;
    }

    if (event === "history") {
      const data = (payload || {}) as HistoryPayload;
      const id = typeof data.request_id === "string" ? data.request_id : "";
      const resolver = id ? this.historyResolvers.get(id) : undefined;
      if (id && resolver) {
        this.clearHistoryTimeout(id);
        this.historyResolvers.delete(id);
        resolver(Array.isArray(data.messages) ? data.messages : []);
      }
      return;
    }

    if (event === "subscribed" || event === "unsubscribed" || event === "room_joined" || event === "room_history") {
      this.emitLocal(event, payload);
      return;
    }

    this.emitLocal(event, payload);
  }

  private sendRaw(event: string, payload?: unknown) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ event, payload }));
    } catch { /* ignore */ }
  }

  private sendAction(event: string, payload: unknown) {
    if (!this.isConnected()) {
      this.pendingActions.push({ event, payload });
      if (this.pendingActions.length > 100) this.pendingActions.shift();
      return;
    }
    this.sendRaw(event, payload);
  }

  private flushPendingActions() {
    if (this.pendingActions.length === 0) return;
    const actions = this.pendingActions;
    this.pendingActions = [];
    for (const action of actions) this.sendRaw(action.event, action.payload);
  }



  private clearMessageTimeout(id: string) {
    const t = this.messageTimeouts.get(id);
    if (t) { clearTimeout(t); this.messageTimeouts.delete(id); }
  }

  private clearPresenceTimeout(id: string) {
    const t = this.presenceTimeouts.get(id);
    if (t) { clearTimeout(t); this.presenceTimeouts.delete(id); }
  }

  private clearHistoryTimeout(id: string) {
    const t = this.historyTimeouts.get(id);
    if (t) { clearTimeout(t); this.historyTimeouts.delete(id); }
  }

  on(event: string, handler: MessageHandler) {
    let set = this.listeners.get(event);
    if (!set) { set = new Set(); this.listeners.set(event, set); }
    set.add(handler);
  }

  off(event: string, handler?: MessageHandler) {
    const set = this.listeners.get(event);
    if (!set) return;
    if (handler) set.delete(handler); else set.clear();
    if (set.size === 0) this.listeners.delete(event);
  }



  async sendMessage(matchId: string, targetUid: string, content: string, messageId: string, replyTo?: string | null): Promise<string | null> {
    const key = `${this.uid}\u0000${messageId}`;
    const existing = this.messageFlights.get(key);
    if (existing) return existing;
    const flight = this.sendMessageInner(matchId, targetUid, content, messageId, replyTo).finally(() => {
      if (this.messageFlights.get(key) === flight) this.messageFlights.delete(key);
    });
    this.messageFlights.set(key, flight);
    return flight;
  }

  isConnectedFor(uid: string): boolean {
    return this.uid === uid && this.isConnected();
  }

  private async sendMessageInner(matchId: string, targetUid: string, content: string, messageId: string, replyTo?: string | null): Promise<string | null> {
    const sender = this.uid;
    if (!messageId) return null;
    if (!this.isConnected() && this.uid && this.getIdToken) {
      this.openSocket();
      for (let i = 0; i < 5; i++) {
        await new Promise((r) => setTimeout(r, 400));
        if (this.isConnected()) break;
      }
      if (!this.isConnected()) {
        // Fail fast so the bubble flips to "failed" with a retry action
        // instead of showing a 30 s spinner and silently dropping the text.
        throw new Error("Connection failed");
      }
    }
    if (this.uid !== sender || !this.isConnected()) return null;
    return new Promise((resolve) => {
      this.clearMessageTimeout(messageId);
      this.messageResolvers.set(messageId, resolve);
      this.messageTimeouts.set(messageId, setTimeout(() => {
        this.clearMessageTimeout(messageId);
        this.messageResolvers.delete(messageId);
        resolve(null);
      }, MESSAGE_SEND_TIMEOUT_MS));
      this.sendRaw("send_message", {
        matchId, targetUid, content, messageId,
        ...(replyTo ? { replyTo } : {}),
      });
    });
  }

  sendTyping(matchId: string, targetUid: string) {
    this.sendRaw("typing", { matchId, targetUid });
  }

  sendStopTyping(matchId: string, targetUid: string) {
    this.sendRaw("stop_typing", { matchId, targetUid });
  }

  sendReadReceipt(matchId: string, targetUid: string, messageIds: string[]) {
    this.sendAction("message_read", { matchId, targetUid, messageIds });
  }

  // Notifies the partner that a message was edited
  sendEditMessage(matchId: string, targetUid: string, messageId: string, content: string) {
    this.sendAction("edit_message", { matchId, targetUid, messageId, content });
  }

  /** Converts readable messages from the retired encrypted format to plaintext. */
  migrateLegacyMessages(matchId: string, messages: Array<{ id: string; content: string }>) {
    const batch = messages
      .filter((message) => message && typeof message.id === "string" && typeof message.content === "string")
      .slice(0, 100);
    if (matchId && batch.length) this.sendAction("migrate_legacy_messages", { matchId, messages: batch });
  }

  // Notifies the partner that a message was unsent (they remove it).
  sendDeleteMessage(matchId: string, targetUid: string, messageId: string) {
    this.sendAction("delete_message", { matchId, targetUid, messageId });
  }

  // Hides a message only for the current user (backend tracks deleted_by).
  sendDeleteForMe(matchId: string, messageId: string) {
    this.sendAction("delete_for_me", { matchId, messageId });
  }

  // Clears the entire chat history for the current user.
  sendClearChat(matchId: string) {
    this.sendAction("clear_chat", { matchId });
  }

  // Sets (emoji) or removes ("none") the current user's reaction on a message.
  sendMessageReaction(matchId: string, targetUid: string, messageId: string, emoji: string) {
    this.sendAction("react_message", { matchId, targetUid, messageId, emoji });
  }

  // Sends WebRTC signaling data (offer, answer, ice-candidate) to the partner.
  sendWebRTCSignal(matchId: string, targetUid: string, type: string, data: unknown) {
    this.sendRaw("webrtc_signal", { matchId, targetUid, type, data });
  }

  // Loads conversation history straight from the backend MessageHub.
  // Resolves to null when unreachable so callers can distinguish "no
  // messages" from "backend unreachable".
  requestHistory(matchId: string, limit = 100): Promise<HistoryRow[] | null> {
    return new Promise((resolve) => {
      if (!matchId) return resolve(null);
      const id = Math.random().toString(36).slice(2, 12);
      this.clearHistoryTimeout(id);
      this.historyResolvers.set(id, resolve);
      this.historyTimeouts.set(id, setTimeout(() => {
        this.clearHistoryTimeout(id);
        this.historyResolvers.delete(id);
        resolve(null);
      }, HISTORY_TIMEOUT_MS));
      this.sendRaw("request_history", { request_id: id, matchId, limit });
    });
  }

  // Asks the server which of the given uids currently have a live socket.
  // Resolves to {} when unreachable — callers treat that as "unknown".
  checkPresence(uids: string[]): Promise<Record<string, boolean>> {
    return new Promise((resolve) => {
      const list = uids.filter((u) => typeof u === "string" && u).slice(0, 200);
      if (list.length === 0) return resolve({});
      const id = Math.random().toString(36).slice(2, 12);
      this.clearPresenceTimeout(id);
      this.presenceResolvers.set(id, resolve);
      this.presenceTimeouts.set(id, setTimeout(() => {
        this.clearPresenceTimeout(id);
        this.presenceResolvers.delete(id);
        resolve({});
      }, PRESENCE_TIMEOUT_MS));
      this.sendRaw("presence_ping", { request_id: id, uids: list });
    });
  }

  isConnected() {
    return this.ws?.readyState === WebSocket.OPEN && this.authenticated;
  }

  disconnect() {
    this.shouldReconnect = false;
    this.closeSocket(true);
    // Settle every in-flight promise: otherwise a caller awaiting a send or
    // history request hangs forever after sign-out.
    this.messageResolvers.forEach((resolve) => resolve(null));
    this.messageResolvers.clear();
    this.messageTimeouts.forEach((t) => clearTimeout(t));
    this.messageTimeouts.clear();
    this.presenceResolvers.forEach((resolve) => resolve({}));
    this.presenceResolvers.clear();
    this.presenceTimeouts.forEach((t) => clearTimeout(t));
    this.presenceTimeouts.clear();
    this.historyResolvers.forEach((resolve) => resolve(null));
    this.historyResolvers.clear();
    this.historyTimeouts.forEach((t) => clearTimeout(t));
    this.historyTimeouts.clear();
    this.pendingActions = [];
    this.listeners.clear();
  }

  /**
   * Backgrounding: close the socket so the edge marks us offline and native
   * push takes over, but KEEP the listener registry. A later resume() then
   * reconnects the same instance, so ChatWindow/AuthProvider handlers keep
   * working instead of being silently orphaned on a discarded socket.
   */
  suspend() {
    this.shouldReconnect = false;
    this.closeSocket(true);
    this.messageResolvers.forEach((resolve) => resolve(null));
    this.messageResolvers.clear();
    this.messageTimeouts.forEach((t) => clearTimeout(t));
    this.messageTimeouts.clear();
    this.presenceResolvers.forEach((resolve) => resolve({}));
    this.presenceResolvers.clear();
    this.presenceTimeouts.forEach((t) => clearTimeout(t));
    this.presenceTimeouts.clear();
    this.historyResolvers.forEach((resolve) => resolve(null));
    this.historyResolvers.clear();
    this.historyTimeouts.forEach((t) => clearTimeout(t));
    this.historyTimeouts.clear();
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
