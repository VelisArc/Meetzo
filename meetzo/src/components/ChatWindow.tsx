"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Send, Lock, ArrowLeft, CheckCircle } from "lucide-react";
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

    const handleConnected = async () => {
      const key = await socket.requestPublicKey(partner.uid);
      if (key) setPartnerPublicKey(key);
    };

    const handleNewMessage = async (payload: any) => {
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
    };

    const handleTyping = (payload: any) => {
      if (payload.fromUid === partner.uid) {
        setIsPartnerTyping(true);
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        typingTimeoutRef.current = setTimeout(() => setIsPartnerTyping(false), 3000);
      }
    };

    const handleStopTyping = (payload: any) => {
      if (payload.fromUid === partner.uid) {
        setIsPartnerTyping(false);
      }
    };

    socket.on("connected", handleConnected);
    socket.on("new_encrypted_message", handleNewMessage);
    socket.on("partner_typing", handleTyping);
    socket.on("partner_stop_typing", handleStopTyping);

    return () => {
      socket.off("connected", handleConnected);
      socket.off("new_encrypted_message", handleNewMessage);
      socket.off("partner_typing", handleTyping);
      socket.off("partner_stop_typing", handleStopTyping);
    };
  }, [match.id, partner.uid, profile?.publicKey, currentUid, onNewMessage]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const privateKey = getStoredPrivateKey();
    if (!privateKey || messages.length === 0) return;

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
    <div className="flex h-full flex-col bg-white">
      {/* Header */}
      <div className="flex items-center gap-3 glass-strong px-4 py-3 border-b border-gray-100">
        <button onClick={onBack} className="text-gray-400 hover:text-gray-600 transition-colors md:hidden">
          <ArrowLeft size={22} />
        </button>
        <div className="relative">
          <div className="flex h-10 w-10 items-center justify-center rounded-full overflow-hidden bg-gray-200">
            {partner.photos[0] ? (
              <img src={partner.photos[0]} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="font-bold text-primary-500">{partner.fullName[0]}</span>
            )}
          </div>
          <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white bg-emerald-400" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-1.5">
            <h3 className="font-semibold text-gray-900">{partner.fullName}</h3>
            {partner.verified === "verified" && (
              <div className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-500">
                <CheckCircle size={10} className="text-white" strokeWidth={3} />
              </div>
            )}
          </div>
          <p className="text-xs text-gray-500">
            {isPartnerTyping ? (
              <span className="text-primary-500">typing...</span>
            ) : (
              <span className="flex items-center gap-1">
                <Lock size={10} className="text-emerald-500" /> End-to-end encrypted
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 bg-gray-50/50">
        <div className="mb-4 flex items-center justify-center gap-2 rounded-full bg-emerald-50 px-4 py-2 text-center text-xs text-emerald-600 border border-emerald-100">
          <Lock size={12} />
          Messages are end-to-end encrypted
        </div>

        <div className="flex flex-col gap-2">
          {messages.map((msg) => {
            const isMine = msg.senderUid === currentUid;
            const text = decryptedMessages.get(msg.id) || "Decrypting...";
            const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            return (
              <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[78%] rounded-2xl px-4 py-2.5 ${
                    isMine
                      ? "rounded-br-md gradient-bg text-white shadow-md shadow-primary-500/10"
                      : "rounded-bl-md bg-white text-gray-800 border border-gray-100 shadow-sm"
                  }`}
                >
                  <p className="text-sm leading-relaxed">{text}</p>
                  <p className={`mt-1 text-[10px] ${isMine ? "text-white/60" : "text-gray-400"}`}>
                    {time}
                  </p>
                </div>
              </div>
            );
          })}

          {isPartnerTyping && (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-md bg-white border border-gray-100 shadow-sm px-4 py-3">
                <div className="flex gap-1.5">
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: "0ms" }} />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: "150ms" }} />
                  <span className="h-2 w-2 animate-bounce rounded-full bg-gray-400" style={{ animationDelay: "300ms" }} />
                </div>
              </div>
            </div>
          )}
        </div>
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="glass-strong border-t border-gray-100 px-4 py-3">
        <div className="flex items-center gap-2 rounded-2xl bg-gray-50 px-4 py-2 ring-1 ring-gray-200 focus-within:ring-2 focus-within:ring-primary-500/30 transition-all">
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
            className="flex-1 bg-transparent text-sm text-gray-900 placeholder-gray-400 outline-none"
            disabled={!partnerPublicKey}
          />
          <button
            onClick={handleSend}
            disabled={!input.trim() || !partnerPublicKey}
            className="flex h-9 w-9 items-center justify-center rounded-xl gradient-bg text-white transition-all duration-200 disabled:opacity-30 disabled:cursor-not-allowed hover:brightness-110 active:scale-90 shadow-md shadow-primary-500/20"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
