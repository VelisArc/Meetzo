const queueLimitPerMode = 5000;
const allowedGenders = new Set(["woman", "man", "non_binary", "prefer_not_to_say"]);
const allowedMatchPreferences = new Set(["everyone", "women", "men"]);

function json(data, init) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...(init?.headers || {}),
    },
  });
}

function normalizeGender(gender) {
  return allowedGenders.has(gender) ? gender : "prefer_not_to_say";
}

function normalizePreference(preferredGender) {
  return allowedMatchPreferences.has(preferredGender) ? preferredGender : "everyone";
}

function canMatchPreference(preferredGender, candidateGender) {
  if (preferredGender === "women") {
    return candidateGender === "woman";
  }

  if (preferredGender === "men") {
    return candidateGender === "man";
  }

  return true;
}

function areUsersCompatible(requester, candidate) {
  return (
    requester.profile.verified === candidate.profile.verified &&
    canMatchPreference(requester.filters.preferredGender, candidate.profile.gender) &&
    canMatchPreference(candidate.filters.preferredGender, requester.profile.gender)
  );
}

function getLane(user) {
  return user?.profile?.verified ? "verified" : "pending";
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      const id = env.REALTIME_HUB.idFromName("global");
      const stub = env.REALTIME_HUB.get(id);
      return stub.fetch("https://hub.internal/health");
    }

    if (url.pathname !== "/realtime" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json(
        {
          ok: true,
          service: "meetzo-realtime-edge",
          websocketPath: "/realtime",
          healthPath: "/health",
        },
        { status: 200 },
      );
    }

    const id = env.REALTIME_HUB.idFromName("global");
    const stub = env.REALTIME_HUB.get(id);
    return stub.fetch(request);
  },
};

export class RealtimeHub {
  constructor(state) {
    this.state = state;
    this.connections = new Map();
    this.waitingQueueText = new Set();
    this.waitingQueueVideo = new Set();
    this.connectedUsers = new Map();
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({
        ok: true,
        ...this.buildStatsPayload(),
      });
    }

    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected websocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();

    this.state.acceptWebSocket(server);
    server.serializeAttachment({ socketId });

    this.connections.set(socketId, server);
    this.connectedUsers.set(socketId, {
      id: socketId,
      room: null,
      mode: null,
      queuedAt: null,
      sessionStartedAt: null,
      connectedAt: Date.now(),
      lastSeenAt: Date.now(),
      profile: {
        uid: null,
        fullName: null,
        avatarUrl: null,
        gender: "prefer_not_to_say",
        verified: false,
        planTier: "free",
      },
      filters: {
        preferredGender: "everyone",
      },
    });

    queueMicrotask(() => this.send(socketId, "connect"));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, rawMessage) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;

    if (!socketId) {
      return;
    }

    let parsed;

    try {
      parsed = JSON.parse(typeof rawMessage === "string" ? rawMessage : "");
    } catch {
      return;
    }

    const event = typeof parsed?.event === "string" ? parsed.event : "";
    const payload = parsed?.payload;

    this.touchUser(socketId);

    if (event === "heartbeat") {
      return;
    }

    if (event === "join_queue") {
      this.handleJoinQueue(socketId, payload);
      return;
    }

    if (event === "send_message") {
      this.handleRelayToRoom(socketId, "receive_message", payload, (data) =>
        typeof data === "object" && data
          ? {
              ...data,
              text: typeof data.text === "string" ? data.text.slice(0, 2000) : data.text,
              sentAt: Date.now(),
            }
          : data,
      );
      return;
    }

    if (event === "typing") {
      this.handleRelayToRoom(socketId, "stranger_typing");
      return;
    }

    if (event === "webrtc_signal") {
      this.handleRelayToRoom(socketId, "webrtc_signal", payload);
      return;
    }

    if (event === "next") {
      this.leaveChat(socketId);
    }
  }

  webSocketClose(ws) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;

    if (!socketId) {
      return;
    }

    this.leaveChat(socketId);
    this.connections.delete(socketId);
    this.connectedUsers.delete(socketId);
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }

  getQueue(mode) {
    return mode === "video" ? this.waitingQueueVideo : this.waitingQueueText;
  }

  getQueueSize(mode) {
    return this.getQueue(mode).size;
  }

  removeFromQueues(socketId) {
    this.waitingQueueText.delete(socketId);
    this.waitingQueueVideo.delete(socketId);
  }

  touchUser(socketId) {
    const user = this.connectedUsers.get(socketId);

    if (user) {
      user.lastSeenAt = Date.now();
    }
  }

  send(socketId, event, payload) {
    const ws = this.connections.get(socketId);

    if (!ws) {
      return;
    }

    try {
      ws.send(JSON.stringify({ event, payload }));
    } catch {
      this.leaveChat(socketId);
      this.connections.delete(socketId);
      this.connectedUsers.delete(socketId);
    }
  }

  sendToRoom(roomId, senderId, event, payload) {
    const members = [];

    for (const [socketId, user] of this.connectedUsers) {
      if (user.room === roomId && socketId !== senderId) {
        members.push(socketId);
      }
    }

    members.forEach((socketId) => this.send(socketId, event, payload));
  }

  pruneQueue(mode) {
    const queue = this.getQueue(mode);

    for (const socketId of [...queue]) {
      const candidate = this.connectedUsers.get(socketId);
      const candidateSocket = this.connections.get(socketId);

      if (!candidate || !candidateSocket || candidate.room || candidate.mode !== mode) {
        queue.delete(socketId);
      }
    }
  }

  getNextAvailableStranger(mode, currentSocketId) {
    const queue = this.getQueue(mode);
    const currentUser = this.connectedUsers.get(currentSocketId);

    if (!currentUser) {
      return null;
    }

    this.pruneQueue(mode);

    for (const candidateId of queue) {
      if (!candidateId || candidateId === currentSocketId) {
        queue.delete(candidateId);
        continue;
      }

      const candidate = this.connectedUsers.get(candidateId);
      const candidateSocket = this.connections.get(candidateId);

      if (!candidate || !candidateSocket || candidate.room || candidate.mode !== mode) {
        queue.delete(candidateId);
        continue;
      }

      if (!areUsersCompatible(currentUser, candidate)) {
        continue;
      }

      queue.delete(candidateId);
      return candidate;
    }

    return null;
  }

  leaveChat(socketId) {
    const user = this.connectedUsers.get(socketId);

    if (!user) {
      return;
    }

    this.removeFromQueues(socketId);

    if (!user.room) {
      user.mode = null;
      user.queuedAt = null;
      user.sessionStartedAt = null;
      return;
    }

    const roomId = user.room;
    const endedAt = Date.now();

    for (const [clientId, client] of this.connectedUsers) {
      if (client.room !== roomId) {
        continue;
      }

      const durationMs = client.sessionStartedAt ? Math.max(0, endedAt - client.sessionStartedAt) : 0;
      client.room = null;
      client.mode = null;
      client.queuedAt = null;
      client.sessionStartedAt = null;

      if (clientId !== socketId) {
        this.send(clientId, "stranger_disconnected", {
          endedAt,
          durationMs,
        });
      }
    }

    user.room = null;
    user.mode = null;
    user.queuedAt = null;
    user.sessionStartedAt = null;
  }

  handleRelayToRoom(socketId, event, payload, transform) {
    const user = this.connectedUsers.get(socketId);

    if (!user?.room) {
      return;
    }

    this.sendToRoom(user.room, socketId, event, transform ? transform(payload) : payload);
  }

  handleJoinQueue(socketId, payload = {}) {
    const mode = payload?.mode;

    if (mode !== "text" && mode !== "video") {
      this.send(socketId, "queue_error", { message: "Unsupported chat mode." });
      return;
    }

    const user = this.connectedUsers.get(socketId);

    if (!user) {
      return;
    }

    const uid = typeof payload?.profile?.uid === "string" ? payload.profile.uid.trim() : "";

    if (!uid) {
      this.send(socketId, "queue_error", { message: "Sign in again before joining the queue." });
      return;
    }

    for (const [existingSocketId, existingUser] of this.connectedUsers) {
      if (existingSocketId !== socketId && existingUser.profile?.uid === uid) {
        this.send(existingSocketId, "session_replaced", {
          message: "This account joined from another device, so the older session was removed.",
        });
        this.leaveChat(existingSocketId);
        this.connections.get(existingSocketId)?.close(4001, "session replaced");
        this.connections.delete(existingSocketId);
        this.connectedUsers.delete(existingSocketId);
      }
    }

    user.profile = {
      uid,
      fullName: typeof payload?.profile?.fullName === "string" ? payload.profile.fullName.trim() : null,
      avatarUrl: typeof payload?.profile?.avatarUrl === "string" ? payload.profile.avatarUrl : null,
      gender: normalizeGender(payload?.profile?.gender),
      verified: Boolean(payload?.profile?.verified),
      planTier: typeof payload?.profile?.planTier === "string" ? payload.profile.planTier : "free",
    };
    user.filters = {
      preferredGender: normalizePreference(payload?.filters?.preferredGender),
    };

    this.leaveChat(socketId);
    user.mode = mode;
    user.queuedAt = Date.now();

    const queue = this.getQueue(mode);

    if (!queue.has(socketId) && queue.size >= queueLimitPerMode) {
      this.send(socketId, "queue_error", {
        message: "The realtime queue is full right now. Please try again in a moment.",
      });
      return;
    }

    const stranger = this.getNextAvailableStranger(mode, socketId);

    if (!stranger) {
      queue.add(socketId);
      this.send(socketId, "waiting", {
        queuedAt: user.queuedAt,
        queueSize: queue.size,
        position: queue.size,
        lane: getLane(user),
        mode,
        preference: user.filters.preferredGender,
        message:
          mode === "video"
            ? user.profile.verified
              ? "Waiting for a verified video match..."
              : "Waiting for another pending user with camera access..."
            : user.profile.verified
              ? "Waiting for a verified stranger..."
              : "Waiting for another pending stranger...",
      });
      return;
    }

    const roomId = `room_${crypto.randomUUID().slice(0, 8)}`;
    const strangerSocket = this.connections.get(stranger.id);

    if (!strangerSocket) {
      this.send(socketId, "waiting", { message: "Finding someone else..." });
      return;
    }

    const matchedAt = Date.now();
    const userWaitMs = user.queuedAt ? Math.max(0, matchedAt - user.queuedAt) : 0;
    const strangerWaitMs = stranger.queuedAt ? Math.max(0, matchedAt - stranger.queuedAt) : 0;

    user.room = roomId;
    stranger.room = roomId;
    user.sessionStartedAt = matchedAt;
    stranger.sessionStartedAt = matchedAt;
    user.queuedAt = null;
    stranger.queuedAt = null;

    this.send(socketId, "match_found", {
      roomId,
      initiator: true,
      matchedAt,
      waitMs: userWaitMs,
      lane: getLane(user),
      mode,
      preference: user.filters.preferredGender,
      stranger: stranger.profile,
    });
    this.send(stranger.id, "match_found", {
      roomId,
      initiator: false,
      matchedAt,
      waitMs: strangerWaitMs,
      lane: getLane(stranger),
      mode,
      preference: stranger.filters.preferredGender,
      stranger: user.profile,
    });
  }

  buildStatsPayload() {
    return {
      textQueue: this.getQueueSize("text"),
      videoQueue: this.getQueueSize("video"),
      connectedUsers: this.connectedUsers.size,
      activeRooms: new Set(
        [...this.connectedUsers.values()].map((user) => user.room).filter(Boolean),
      ).size,
      queueLimitPerMode,
      uptime: Math.round(performance.now() / 1000),
    };
  }
}
