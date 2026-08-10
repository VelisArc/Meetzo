"use client";

import { io, type Socket } from "socket.io-client";

type MessageHandler = (payload: any) => void;

class ChatSocket {
  private socket: Socket | null = null;
  private url: string;
  private uid: string | null = null;
  private publicKey: string | null = null;

  constructor(url: string) {
    this.url = url;
  }

  connect(uid: string, publicKey: string): Socket {
    if (this.socket?.connected) {
      this.socket.disconnect();
    }

    this.uid = uid;
    this.publicKey = publicKey;

    this.socket = io(this.url, {
      auth: { uid, publicKey },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 3000,
      reconnectionAttempts: 10,
    });

    return this.socket;
  }

  on(event: string, handler: MessageHandler) {
    this.socket?.on(event, handler);
  }

  off(event: string, handler?: MessageHandler) {
    if (handler) {
      this.socket?.off(event, handler);
    } else {
      this.socket?.off(event);
    }
  }

  requestPublicKey(targetUid: string): Promise<string | null> {
    return new Promise((resolve) => {
      if (!this.socket) return resolve(null);
      const timeout = setTimeout(() => resolve(null), 5000);
      this.socket.emit("request_public_key", { targetUid }, (response: any) => {
        clearTimeout(timeout);
        resolve(response?.publicKey || null);
      });
    });
  }

  sendEncryptedMessage(
    matchId: string,
    targetUid: string,
    encryptedContent: string,
    encryptedKey: string,
    iv: string,
    messageId: string
  ): Promise<string | null> {
    return new Promise((resolve) => {
      if (!this.socket) return resolve(null);
      const timeout = setTimeout(() => resolve(null), 5000);
      this.socket.emit(
        "send_encrypted_message",
        { matchId, targetUid, encryptedContent, encryptedKey, iv, messageId },
        (response: any) => {
          clearTimeout(timeout);
          resolve(response?.messageId || null);
        }
      );
    });
  }

  sendTyping(matchId: string, targetUid: string) {
    this.socket?.emit("typing", { matchId, targetUid });
  }

  sendStopTyping(matchId: string, targetUid: string) {
    this.socket?.emit("stop_typing", { matchId, targetUid });
  }

  sendReadReceipt(matchId: string, targetUid: string, messageIds: string[]) {
    this.socket?.emit("message_read", { matchId, targetUid, messageIds });
  }

  disconnect() {
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }
}

let chatSocket: ChatSocket | null = null;

export function getChatSocket(): ChatSocket {
  if (!chatSocket) {
    const url = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";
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
