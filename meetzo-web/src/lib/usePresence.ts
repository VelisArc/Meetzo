"use client";

import { useEffect, useState } from "react";
import { getChatSocket } from "@/lib/socket";

export type PresenceStatus = "online" | "offline" | "unknown";

// Real-time online/offline for a single user, backed by the chat worker's
// live socket connections. Falls back to "unknown" while the worker is
// unreachable (presence_ping times out) — never guesses.
export function usePresence(uid: string | null | undefined): PresenceStatus {
  const [status, setStatus] = useState<PresenceStatus>("unknown");

  useEffect(() => {
    if (!uid) {
      setStatus("unknown");
      return;
    }
    const socket = getChatSocket();
    let cancelled = false;

    const refresh = () => {
      if (cancelled) return;
      socket.checkPresence([uid])
        .then((online: Record<string, boolean>) => {
          if (!cancelled && uid in online) setStatus(online[uid] ? "online" : "offline");
        })
        .catch(() => {});
    };

    const handleConnected = () => refresh();
    const handleUpdate = (payload: unknown) => {
      const data = payload as { uid?: string; online?: boolean };
      if (!cancelled && data?.uid === uid) setStatus(data.online ? "online" : "offline");
    };

    refresh();
    socket.on("connected", handleConnected);
    socket.on("presence_update", handleUpdate);
    // Periodic re-check in case a broadcast was missed.
    const interval = setInterval(refresh, 30_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
      socket.off("connected", handleConnected);
      socket.off("presence_update", handleUpdate);
    };
  }, [uid]);

  return status;
}
