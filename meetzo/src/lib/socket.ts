"use client";

type MessageHandler = (payload: any) => void;

class ChatSocket {
  private ws: WebSocket | null = null;
  private handlers: Map<string, MessageHandler[]> = new Map();
  private pendingCallbacks: Map<string, (response: any) => void> = new Map();
  private url: string;
  private uid: string | null = null;
  private publicKey: string | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(url: string) {
    this.url = url;
  }

  connect(uid: string, publicKey: string): WebSocket {
    this.uid = uid;
    this.publicKey = publicKey;

    this.ws = new WebSocket(this.url);

    this.ws.onopen = () => {
      this.sendRaw("authenticate", { uid, publicKey });
    };

    this.ws.onmessage = (evt) => {
      try {
        const { event: evtName, payload } = JSON.parse(evt.data);
        if (evtName === "authenticated") {
          this.emit("connected", payload);
        }
        this.emit(evtName, payload);
      } catch {
        // skip invalid messages
      }
    };

    this.ws.onclose = () => {
      this.emit("disconnected", {});
      this.reconnectTimer = setTimeout(() => {
        if (this.uid && this.publicKey) {
          this.connect(this.uid, this.publicKey);
        }
      }, 3000);
    };

    this.ws.onerror = () => {
      this.emit("error", {});
    };

    return this.ws;
  }

  private sendRaw(event: string, payload: any) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ event, payload }));
    }
  }

  on(event: string, handler: MessageHandler) {
    if (!this.handlers.has(event)) {
      this.handlers.set(event, []);
    }
    this.handlers.get(event)!.push(handler);
  }

  off(event: string) {
    this.handlers.delete(event);
  }

  private emit(event: string, payload: any) {
    const handlers = this.handlers.get(event) || [];
    handlers.forEach((h) => h(payload));
  }

  requestPublicKey(targetUid: string): Promise<string | null> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(null), 5000);
      const handler = (payload: any) => {
        if (payload.targetUid === targetUid) {
          clearTimeout(timeout);
          this.handlers.delete("key_response");
          resolve(payload.publicKey || null);
        }
      };
      this.on("key_response", handler);
      this.sendRaw("request_public_key", { targetUid });
    });
  }

  sendEncryptedMessage(matchId: string, targetUid: string, encryptedContent: string, encryptedKey: string, iv: string, messageId: string): Promise<string | null> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(null), 5000);
      const handler = (payload: any) => {
        if (payload.matchId === matchId && payload.messageId === messageId) {
          clearTimeout(timeout);
          this.handlers.delete("message_sent");
          resolve(payload.messageId);
        }
      };
      this.on("message_sent", handler);
      this.sendRaw("send_encrypted_message", { matchId, targetUid, encryptedContent, encryptedKey, iv, messageId });
    });
  }

  sendTyping(matchId: string, targetUid: string) {
    this.sendRaw("typing", { matchId, targetUid });
  }

  sendStopTyping(matchId: string, targetUid: string) {
    this.sendRaw("stop_typing", { matchId, targetUid });
  }

  sendReadReceipt(matchId: string, targetUid: string, messageIds: string[]) {
    this.sendRaw("message_read", { matchId, targetUid, messageIds });
  }

  disconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.handlers.clear();
  }
}

let chatSocket: ChatSocket | null = null;

export function getChatSocket(): ChatSocket {
  if (!chatSocket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || "ws://localhost:3001/chat";
    chatSocket = new ChatSocket(url);
  }
  return chatSocket;
}

export function connectSocket(uid: string, publicKey: string): ChatSocket {
  const socket = getChatSocket();
  socket.connect(uid, publicKey);
  return socket;
}

export function disconnectSocket(): void {
  if (chatSocket) {
    chatSocket.disconnect();
    chatSocket = null;
  }
}
