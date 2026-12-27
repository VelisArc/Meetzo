"use client";

import { getChatSocket } from "./socket";
import { listAccountPendingChatDeliveries, listPendingChatDeliveries, removePendingChatDelivery, type PendingChatDelivery } from "./chatOutbox";

const REQUEST = "meetzo:flush-chat-outbox";
const MAX_AGE = 7 * 24 * 60 * 60_000;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function requestChatOutboxFlush(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(REQUEST));
}

/** Recover all conversations while this account's socket is authenticated. */
export function startChatOutboxDelivery(uid: string, onDelivered?: (row: PendingChatDelivery) => void): () => void {
  const socket = getChatSocket();
  let active = true;
  let running = false;
  const rejected = new Set<string>();
  const permanentErrors = new Set(["invalid_content", "legacy_encryption_retired", "invalid_message_id",
    "forbidden", "blocked", "unavailable", "id_conflict"]);
  const onError = (payload: unknown) => {
    const error = payload as { messageId?: string; error?: string };
    if (error.messageId && error.error && permanentErrors.has(error.error)) rejected.add(error.messageId);
  };
  const deliver = async () => {
    const rows = await listAccountPendingChatDeliveries(uid);
    let count = 0;
    for (const row of rows) {
      if (!active || !socket.isConnectedFor(uid) || count >= 20) return;
      if (Date.now() - row.createdAt > MAX_AGE || rejected.has(row.messageId)) continue;
      // A user may have removed the message while this batch was waiting.
      const current = await listPendingChatDeliveries(uid, row.matchId);
      if (!current.some((item) => item.messageId === row.messageId)) continue;
      if (!active || !socket.isConnectedFor(uid)) return;
      const ack = await socket.sendMessage(row.matchId, row.targetUid, row.content, row.messageId, row.replyTo);
      if (!ack) {
        if (rejected.has(row.messageId)) continue;
        return;
      }
      if (active && socket.isConnectedFor(uid)) onDelivered?.(row);
      await removePendingChatDelivery(uid, row.messageId);
      count++;
      if (count < 20) await delay(2_100);
    }
  };
  const run = () => {
    if (!active || running || !socket.isConnectedFor(uid)) return;
    running = true;
    // Coordinate tabs where Web Locks is available. Server message IDs also
    // provide idempotency on browsers without it.
    const work = navigator.locks
      ? navigator.locks.request(`meetzo-chat-outbox:${uid}`, { ifAvailable: true }, (lock) => lock ? deliver() : Promise.resolve())
      : deliver();
    void work.catch(() => { /* Retry on the next connection or interval. */ }).finally(() => { running = false; });
  };
  socket.on("connected", run);
  socket.on("message_error", onError);
  window.addEventListener(REQUEST, run);
  window.addEventListener("online", run);
  const timer = setInterval(run, 35_000);
  run();
  return () => {
    active = false;
    clearInterval(timer);
    socket.off("connected", run);
    socket.off("message_error", onError);
    window.removeEventListener(REQUEST, run);
    window.removeEventListener("online", run);
  };
}
