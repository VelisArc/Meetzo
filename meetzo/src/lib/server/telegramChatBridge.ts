// Server-only bridge between the Telegram bot and the Meetzo chat edge.
// The bot opens a short-lived WebSocket AS THE USER (their own Firebase ID
// token) and speaks the exact same protocol as the web client, so a message
// sent in Telegram lands in the SAME shared conversation: web/app see it
// instantly, history is one store, read/block/match rules apply identically.
// Never import from client components.

import { ensureIdToken, type BotState } from "@/lib/server/telegramAccount";

const SOCKET_URL = () =>
  process.env.NEXT_PUBLIC_SOCKET_URL || "wss://meetzo-chat-edge.gamermanoj1432.workers.dev/chat";

const AUTH_TIMEOUT_MS = 8000;
const OP_TIMEOUT_MS = 12000;

export interface BridgeChatMessage {
  id: string;
  senderUid: string;
  content: string;
  replyTo?: string | null;
  timestamp: string;
  read?: boolean;
  edited?: boolean;
}

interface WireEvent {
  event: string;
  payload?: Record<string, unknown>;
}

function makeMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

// Opens an authenticated chat-edge socket, runs `run`, then always closes.
// Serverless-safe: nothing is kept open between webhook calls.
async function withChatSocket<T>(
  state: BotState,
  run: (send: (event: string, payload: Record<string, unknown>) => void, next: () => Promise<WireEvent>) => Promise<T>,
): Promise<T> {
  const token = await ensureIdToken(state);
  const ws = new WebSocket(SOCKET_URL());
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Chat edge unreachable")), AUTH_TIMEOUT_MS);
      ws.addEventListener("open", () => {
        ws.send(JSON.stringify({ event: "authenticate", payload: { idToken: token } }));
      }, { once: true });
      const onMessage = (ev: MessageEvent) => {
        try {
          const data = JSON.parse(String(ev.data)) as WireEvent;
          if (data.event === "ping") {
            ws.send(JSON.stringify({ event: "pong", payload: {} }));
            return;
          }
          if (data.event === "authenticated") {
            clearTimeout(timer);
            ws.removeEventListener("message", onMessage);
            resolve();
          } else if (data.event === "auth_error") {
            clearTimeout(timer);
            ws.removeEventListener("message", onMessage);
            reject(new Error("Chat authentication failed"));
          }
        } catch {
          /* ignore malformed frames during handshake */
        }
      };
      ws.addEventListener("message", onMessage);
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("Chat edge unreachable"));
      }, { once: true });
    });

    const queue: WireEvent[] = [];
    let waiter: ((ev: WireEvent) => void) | null = null;
    const onMessage = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(String(ev.data)) as WireEvent;
        if (data.event === "ping") {
          try { ws.send(JSON.stringify({ event: "pong", payload: {} })); } catch { /* closing */ }
          return;
        }
        if (waiter) {
          const w = waiter;
          waiter = null;
          w(data);
        } else {
          queue.push(data);
        }
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.addEventListener("message", onMessage);
    const next = (): Promise<WireEvent> => {
      const queued = queue.shift();
      if (queued) return Promise.resolve(queued);
      return new Promise<WireEvent>((resolve, reject) => {
        const timer = setTimeout(() => {
          waiter = null;
          reject(new Error("Chat edge timed out"));
        }, OP_TIMEOUT_MS);
        waiter = (ev) => {
          clearTimeout(timer);
          resolve(ev);
        };
      });
    };
    const send = (event: string, payload: Record<string, unknown>) => {
      ws.send(JSON.stringify({ event, payload }));
    };
    return await run(send, next);
  } finally {
    try { ws.close(); } catch { /* already closed */ }
  }
}

// Send a text (or image-JSON) message into the shared conversation as the
// user. Returns the stored message id.
export async function bridgeSendMessage(
  state: BotState,
  matchId: string,
  targetUid: string,
  content: string,
): Promise<string> {
  const messageId = makeMessageId();
  return withChatSocket(state, async (send, next) => {
    send("send_message", { matchId, targetUid, content: content.slice(0, 20000), messageId });
    const deadline = Date.now() + OP_TIMEOUT_MS;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Chat edge timed out");
      const ev = await Promise.race([
        next(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Chat edge timed out")), remaining)),
      ]);
      if (ev.event === "message_sent" && (ev.payload?.messageId === messageId || ev.payload?.matchId === matchId)) {
        return String(ev.payload?.messageId || messageId);
      }
      if (ev.event === "message_error") {
        const errText = typeof ev.payload?.error === "string" ? ev.payload.error : "rejected";
        throw new Error(`Chat rejected the message (${errText})`);
      }
      // Other events (presence, typing) are ignored while waiting.
    }
  });
}

// Read the shared conversation history (newest last), same store the web
// client reads. Used for catch-up when a bot chat opens.
export async function bridgeFetchHistory(
  state: BotState,
  matchId: string,
  limit = 15,
): Promise<BridgeChatMessage[]> {
  return withChatSocket(state, async (send, next) => {
    const requestId = `tg_${Date.now().toString(36)}`;
    send("request_history", { request_id: requestId, matchId, limit: Math.min(Math.max(limit, 1), 50) });
    const deadline = Date.now() + OP_TIMEOUT_MS;
    for (;;) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Chat edge timed out");
      const ev = await Promise.race([
        next(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Chat edge timed out")), remaining)),
      ]);
      if (ev.event === "history" && ev.payload?.request_id === requestId) {
        const messages = Array.isArray(ev.payload?.messages) ? ev.payload.messages : [];
        return (messages as Record<string, unknown>[])
          .filter((m) => typeof m?.id === "string" && typeof m?.content === "string")
          .map((m) => ({
            id: String(m.id),
            senderUid: String(m.senderUid || ""),
            content: String(m.content),
            replyTo: typeof m.replyTo === "string" ? m.replyTo : null,
            timestamp: String(m.timestamp || new Date().toISOString()),
            read: Boolean(m.read),
            edited: Boolean(m.edited),
          }));
      }
    }
  });
}

// Mark partner messages as read (best-effort; mirrors the web auto-receipts).
export async function bridgeMarkRead(state: BotState, matchId: string, targetUid: string, ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    await withChatSocket(state, async (send) => {
      send("message_read", { matchId, targetUid, messageIds: ids.slice(0, 100) });
      await new Promise((r) => setTimeout(r, 800));
    });
  } catch {
    /* read receipts are best-effort */
  }
}
