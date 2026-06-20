"use client";

type RealtimePayloads = {
  connect: void;
  connect_error: Event | Error | unknown;
  disconnect: string;
  waiting: {
    message?: string;
    queuedAt?: number;
    queueSize?: number;
    position?: number;
    lane?: "verified" | "pending";
    mode?: "text" | "video";
    preference?: "everyone" | "women" | "men";
  };
  match_found: {
    roomId?: string;
    initiator?: boolean;
    matchedAt?: number;
    waitMs?: number;
    lane?: "verified" | "pending";
    mode?: "text" | "video";
    preference?: "everyone" | "women" | "men";
    stranger?: {
      uid?: string | null;
      fullName?: string | null;
      avatarUrl?: string | null;
      planTier?: string | null;
      verified?: boolean;
      gender?: string | null;
    };
  };
  receive_message: { text?: string; sentAt?: number };
  stranger_disconnected: { endedAt?: number; durationMs?: number } | undefined;
  stranger_typing: void;
  queue_error: { message?: string };
  session_replaced: { message?: string };
  webrtc_signal: unknown;
};

type SocketEventMap = Map<keyof RealtimePayloads | string, Set<(payload?: unknown) => void>>;

type SocketStatus = "idle" | "connecting" | "connected";

const cloudflareRealtimeUrl = "wss://ws.meetzo.online/realtime";
const localRealtimeUrl = "ws://127.0.0.1:8787/realtime";
const maxReconnectDelayMs = 5000;
const noReconnectCloseCode = 4001;

function resolveSocketUrl() {
  const configuredUrl = process.env.NEXT_PUBLIC_SOCKET_URL?.trim();

  if (typeof window !== "undefined") {
    const { hostname, protocol } = window.location;

    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return configuredUrl || localRealtimeUrl;
    }

    if (hostname === "meetzo.online" || hostname === "www.meetzo.online") {
      return configuredUrl || cloudflareRealtimeUrl;
    }

    const derivedProtocol = protocol === "https:" ? "wss" : "ws";
    return configuredUrl || `${derivedProtocol}://${hostname}/realtime`;
  }

  return configuredUrl || cloudflareRealtimeUrl;
}

class MeetzoRealtimeClient {
  private ws: WebSocket | null = null;
  private listeners: SocketEventMap = new Map();
  private heartbeatTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;
  private manualDisconnect = false;
  private status: SocketStatus = "idle";

  get connected() {
    return this.status === "connected" && this.ws?.readyState === WebSocket.OPEN;
  }

  connect() {
    if (typeof window === "undefined") {
      return;
    }

    if (this.connected || this.status === "connecting") {
      return;
    }

    this.manualDisconnect = false;
    this.clearReconnectTimer();
    this.status = "connecting";

    try {
      this.ws = new WebSocket(resolveSocketUrl());
    } catch (error) {
      this.status = "idle";
      this.emitLocal("connect_error", error);
      this.scheduleReconnect();
      return;
    }

    this.ws.addEventListener("open", () => {
      this.status = "connected";
      this.reconnectAttempts = 0;
      this.startHeartbeat();
      this.emitLocal("connect");
    });

    this.ws.addEventListener("message", (event) => {
      try {
        const message = JSON.parse(String(event.data ?? "{}")) as {
          event?: string;
          payload?: unknown;
        };

        if (typeof message.event === "string" && message.event.trim()) {
          this.emitLocal(message.event, message.payload);
        }
      } catch {
        // Ignore malformed payloads from the realtime edge.
      }
    });

    this.ws.addEventListener("error", (event) => {
      this.emitLocal("connect_error", event);
    });

    this.ws.addEventListener("close", (event) => {
      this.ws = null;
      this.stopHeartbeat();

      const shouldReconnect = !this.manualDisconnect && event.code !== noReconnectCloseCode;
      const reason = this.manualDisconnect
        ? "io client disconnect"
        : event.reason || (event.code === noReconnectCloseCode ? "session replaced" : "transport close");
      this.status = "idle";

      if (event.code === noReconnectCloseCode) {
        this.emitLocal("session_replaced", {
          message: event.reason || "This account joined from another tab or device. You were removed from chat.",
        });
      }

      this.emitLocal("disconnect", reason);

      if (shouldReconnect) {
        this.scheduleReconnect();
      }
    });
  }

  disconnect() {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.stopHeartbeat();

    if (this.ws && this.ws.readyState < WebSocket.CLOSING) {
      this.ws.close(1000, "client disconnect");
    }

    this.ws = null;
    this.status = "idle";
  }

  emit(event: string, payload?: unknown) {
    if (!this.connected || !this.ws) {
      return;
    }

    this.ws.send(JSON.stringify({ event, payload }));
  }

  on<K extends keyof RealtimePayloads>(event: K, handler: (payload: RealtimePayloads[K]) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }

    this.listeners.get(event)?.add(handler as (payload?: unknown) => void);
  }

  off<K extends keyof RealtimePayloads>(event: K, handler: (payload: RealtimePayloads[K]) => void) {
    this.listeners.get(event)?.delete(handler as (payload?: unknown) => void);
  }

  private emitLocal(event: string, payload?: unknown) {
    this.listeners.get(event)?.forEach((listener) => listener(payload));
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      this.emit("heartbeat", { at: Date.now() });
    }, 20_000);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearReconnectTimer() {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect() {
    this.clearReconnectTimer();

    const delay = Math.min(1000 * 2 ** this.reconnectAttempts, maxReconnectDelayMs);
    this.reconnectAttempts += 1;

    this.reconnectTimer = window.setTimeout(() => {
      if (!this.manualDisconnect) {
        this.connect();
      }
    }, delay);
  }
}

export const socket = new MeetzoRealtimeClient();
