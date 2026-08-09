"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Send, Lock, ArrowLeft } from "lucide-react";
import { useAppStore } from "@/lib/store";
import { connectSocket, getChatSocket } from "@/lib/socket";
import { encryptMessage, decryptMessage, getStoredPrivateKey } from "@/lib/crypto";
import type { Match, ChatMessage, UserProfile } from "@/types";

interface ChatWindowProps {
  match: Match;
  currentUid: string;
  partner: UserProfile;
  onBack: () => void;
  onNewMessage: (message: ChatMessage) => void;
}

export default function ChatWindow({ match, currentUid, partner, onBack, onNewMessage }: ChatWindowProps) {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [decryptedMessages, setDecryptedMessages] = useState<Map<string, string>>(new Map());
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  const [partnerPublicKey, setPartnerPublicKey] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { profile } = useAppStore();

  useEffect(() => {
    if (!profile?.publicKey) return;

    const socket = connectSocket(currentUid, profile.publicKey);

    socket.on("connected", async () => {
      const key = await socket.requestPublicKey(partner.uid);
      if (key) setPartnerPublicKey(key);
    });

    socket.on("new_encrypted_message", async (payload: any) => {
      const message: ChatMessage = {
        id: payload.id,
        matchId: payload.matchId,
        senderUid: payload.senderUid,
        encryptedContent: payload.encryptedContent,
        encryptedKey: payload.encryptedKey,
        iv: payload.iv,
        timestamp: payload.timestamp,
        read: payload.read,
      };

      setMessages((prev) => {
        if (prev.find((m) => m.id === message.id)) return prev;
        return [...prev, message];
      });
      onNewMessage(message);

      const privateKey = getStoredPrivateKey();
      if (privateKey) {
        try {
          const decrypted = await decryptMessage(message.encryptedContent, message.encryptedKey, message.iv, privateKey);
          setDecryptedMessages((prev) => {
            const next = new Map(prev);
            next.set(message.id, decrypted);
            return next;
          });
        } catch {
          setDecryptedMessages((prev) => {
            const next = new Map(prev);
            next.set(message.id, "[Unable to decrypt]");
            return next;
          });
        }
      }
    });

    socket.on("partner_typing", (payload: any) => {
      if (payload.fromUid === partner.uid) {
        setIsPartnerTyping(true);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setIsPartnerTyping(false), 3000);
      }
    });

    socket.on("partner_stop_typing", (payload: any) => {
      if (payload.fromUid === partner.uid) {
        setIsPartnerTyping(false);
      }
    });

    return () => {
      socket.off("new_encrypted_message");
      socket.off("partner_typing");
      socket.off("partner_stop_typing");
      socket.off("connected");
    };
  }, [match.id, partner.uid, profile?.publicKey]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const privateKey = getStoredPrivateKey();
    if (!privateKey) return;

    messages.forEach(async (msg) => {
      if (decryptedMessages.has(msg.id)) return;
      try {
        const decrypted = await decryptMessage(msg.encryptedContent, msg.encryptedKey, msg.iv, privateKey);
        setDecryptedMessages((prev) => {
          const next = new Map(prev);
          next.set(msg.id, decrypted);
          return next;
        });
      } catch {
        // skip
      }
    });
  }, [messages]);

  const handleSend = useCallback(async () => {
    if (!input.trim() || !partnerPublicKey || !profile?.publicKey) return;

    const { encryptedContent, encryptedKey, iv } = await encryptMessage(input.trim(), partnerPublicKey);
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const socket = getChatSocket();

    socket.sendEncryptedMessage(match.id, partner.uid, encryptedContent, encryptedKey, iv, messageId);

    setMessages((prev) => [
      ...prev,
      {
        id: messageId,
        matchId: match.id,
        senderUid: currentUid,
        encryptedContent,
        encryptedKey,
        iv,
        timestamp: new Date().toISOString(),
        read: false,
      },
    ]);

    setDecryptedMessages((prev) => {
      const next = new Map(prev);
      next.set(messageId, input.trim());
      return next;
    });

    setInput("");
  }, [input, partnerPublicKey, profile, match.id, partner.uid, currentUid]);

  const handleTyping = () => {
    const socket = getChatSocket();
    socket.sendTyping(match.id, partner.uid);
  };

  const handleStopTyping = () => {
    const socket = getChatSocket();
    socket.sendStopTyping(match.id, partner.uid);
  };

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center gap-3 border-b border-surface-border px-4 py-3">
        <button onClick={onBack} className="text-slate-400 hover:text-white">
          <ArrowLeft size={22} />
        </button>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-500/20 text-primary-400">
          {partner.photos[0] ? (
            <img src={partner.photos[0]} alt="" className="h-full w-full rounded-full object-cover" />
          ) : (
            partner.fullName[0]
          )}
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-white">{partner.fullName}</h3>
          <p className="text-xs text-slate-400">
            {partner.verified === "verified" ? "Verified" : "Active"} | End-to-end encrypted
          </p>
        </div>
        <Lock size={16} className="text-green-400" />
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mb-4 rounded-lg bg-green-500/10 px-3 py-2 text-center text-xs text-green-400">
          <Lock size={12} className="mr-1 inline" />
          Messages are end-to-end encrypted. Only you and {partner.fullName} can read them.
        </div>

        <div className="flex flex-col gap-2">
          {messages.map((msg) => {
            const isMine = msg.senderUid === currentUid;
            const text = decryptedMessages.get(msg.id) || "Decrypting...";
            return (
              <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[75%] rounded-2xl px-4 py-2 ${
                    isMine
                      ? "rounded-br-sm bg-primary-600 text-white"
                      : "rounded-bl-sm bg-surface-card text-slate-200"
                  }`}
                >
                  <p className="text-sm">{text}</p>
                  <p className={`mt-1 text-[10px] ${isMine ? "text-primary-200" : "text-slate-500"}`}>
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              </div>
            );
          })}

          {isPartnerTyping && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-sm bg-surface-card px-4 py-3">
                <div className="flex gap-1">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: "0ms" }} />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: "150ms" }} />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-slate-400" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}
        </div>
        <div ref={messagesEndRef} />
      </div>

      <div className="border-t border-surface-border px-4 py-3">
        <div className="flex items-center gap-2 rounded-full bg-surface-card px-4 py-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleSend();
              else handleTyping();
            }}
            onBlur={handleStopTyping}
            placeholder="Type a message..."
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
            disabled={!partnerPublicKey}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || !partnerPublicKey}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-500 text-white transition-opacity disabled:opacity-40"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
