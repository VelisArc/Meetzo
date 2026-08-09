export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/health") {
      return json({ ok: true, service: "meetzo-chat-edge" });
    }

    if (url.pathname !== "/chat" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({
        ok: true,
        service: "meetzo-encrypted-chat",
        websocketPath: "/chat",
        healthPath: "/health",
      });
    }

    const id = env.CHAT_HUB.idFromName("global");
    const stub = env.CHAT_HUB.get(id);
    return stub.fetch(request);
  },
};

export class ChatHub {
  constructor(state) {
    this.state = state;
    this.connections = new Map();
  }

  async fetch(request) {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "Expected websocket" }, { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const socketId = crypto.randomUUID();

    this.state.acceptWebSocket(server);
    server.serializeAttachment({ socketId, uid: null, publicKey: null });
    this.connections.set(socketId, server);

    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, rawMessage) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;
    if (!socketId) return;

    let parsed;
    try {
      parsed = JSON.parse(typeof rawMessage === "string" ? rawMessage : "");
    } catch {
      return;
    }

    const event = typeof parsed?.event === "string" ? parsed.event : "";
    const payload = parsed?.payload;

    if (event === "authenticate") {
      const uid = typeof payload?.uid === "string" ? payload.uid : null;
      const publicKey = typeof payload?.publicKey === "string" ? payload.publicKey : null;
      if (uid && publicKey) {
        ws.serializeAttachment({ socketId, uid, publicKey });
        this.send(socketId, "authenticated", { socketId, uid });
      } else {
        this.send(socketId, "auth_error", { message: "uid and publicKey required" });
      }
      return;
    }

    if (event === "request_public_key") {
      const targetUid = payload?.targetUid;
      if (!targetUid) return;
      const targetSocketId = this.getSocketIdForUid(targetUid);
      if (!targetSocketId) {
        this.send(socketId, "key_response", { error: "User offline", targetUid });
        return;
      }
      const targetConn = this.connections.get(targetSocketId);
      const targetAttach = targetConn?.deserializeAttachment();
      this.send(socketId, "key_response", { targetUid, publicKey: targetAttach?.publicKey || null });
      return;
    }

    if (event === "send_encrypted_message") {
      const { matchId, targetUid, encryptedContent, encryptedKey, iv, messageId } = payload || {};
      if (!matchId || !targetUid || !encryptedContent) return;

      const targetSocketId = this.getSocketIdForUid(targetUid);
      if (!targetSocketId) {
        this.send(socketId, "message_error", { error: "Recipient offline", messageId });
        return;
      }

      const message = {
        event: "new_encrypted_message",
        payload: {
          id: messageId || `msg_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`,
          matchId,
          senderUid: attachment?.uid,
          encryptedContent,
          encryptedKey,
          iv,
          timestamp: new Date().toISOString(),
          read: false,
        },
      };

      this.send(targetSocketId, message.event, message.payload);
      this.send(socketId, "message_sent", { messageId: message.payload.id, matchId });
      return;
    }

    if (event === "typing") {
      const { matchId, targetUid } = payload || {};
      if (!targetUid) return;
      const targetSocketId = this.getSocketIdForUid(targetUid);
      if (targetSocketId) {
        this.send(targetSocketId, "partner_typing", { matchId, fromUid: attachment?.uid });
      }
      return;
    }

    if (event === "stop_typing") {
      const { matchId, targetUid } = payload || {};
      if (!targetUid) return;
      const targetSocketId = this.getSocketIdForUid(targetUid);
      if (targetSocketId) {
        this.send(targetSocketId, "partner_stop_typing", { matchId, fromUid: attachment?.uid });
      }
      return;
    }

    if (event === "message_read") {
      const { matchId, targetUid, messageIds } = payload || {};
      if (!targetUid) return;
      const targetSocketId = this.getSocketIdForUid(targetUid);
      if (targetSocketId) {
        this.send(targetSocketId, "messages_read", { matchId, byUid: attachment?.uid, messageIds: messageIds || [] });
      }
      return;
    }
  }

  webSocketClose(ws) {
    const attachment = ws.deserializeAttachment();
    const socketId = attachment?.socketId;
    if (socketId) {
      this.connections.delete(socketId);
    }
  }

  webSocketError(ws) {
    this.webSocketClose(ws);
  }

  getSocketIdForUid(uid) {
    if (!uid) return null;
    for (const [socketId, conn] of this.connections) {
      const attach = conn.deserializeAttachment();
      if (attach?.uid === uid) return socketId;
    }
    return null;
  }

  send(socketId, event, payload) {
    const ws = this.connections.get(socketId);
    if (!ws) return;
    try {
      ws.send(JSON.stringify({ event, payload }));
    } catch {
      this.connections.delete(socketId);
    }
  }
}

function json(data, init) {
  return new Response(JSON.stringify(data, null, 2), {
    ...init,
    headers: { "content-type": "application/json; charset=utf-8", ...(init?.headers || {}) },
  });
}
