"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useTranslations, useLocale } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { Send, ArrowLeft, Loader2, ImagePlus, User, UserX, Check, CheckCheck, Clock, AlertCircle, X, Copy, Pencil, Trash2, EyeOff, MoreVertical, Images, Sparkles, Reply, Flag, Ban, Search, Mic, MicOff, Eraser, Maximize2, ExternalLink, Phone, Video, PhoneCall, ShieldCheck, CalendarCheck, Languages, CalendarDays, RefreshCw } from "lucide-react";
import { connectSocket, getChatSocket, type HistoryRow } from "@/lib/socket";

import ConfirmDialog from "@/components/ConfirmDialog";
import { apiFetch, uploadChatImage, subscribeToProfile, getProfile, blockUser, unmatchMatch, submitReport, decodeLegacyMessageContent } from "@/lib/database";
import { useAuth } from "@/components/AuthProvider";
import { usePresence } from "@/lib/usePresence";
import { formatLastSeenParts, isRecentlySeen } from "@/lib/lastSeen";
import { formatMessagePreview } from "@/lib/messagePreview";
import { recordProductMetric } from "@/lib/productMetrics";
import { playSound } from "@/lib/sound";
import { listPendingChatDeliveries, removePendingChatDelivery, savePendingChatDelivery } from "@/lib/chatOutbox";
import { requestChatOutboxFlush } from "@/lib/chatOutboxDelivery";
import ProfileDetailSheet from "@/components/ProfileDetailSheet";
import ProfileImage from "@/components/ProfileImage";
import CallWindow from "@/components/CallWindow";
import DateSafetyPlanner from "@/components/DateSafetyPlanner";
import IcebreakerSheet from "@/components/IcebreakerSheet";
import type { Match, ChatMessage, UserProfile, MessageDeliveryStatus } from "@/types";

const EMOJI_REACTIONS = ["❤️", "😂", "😮", "🔥", "👏"];
type SuggestedOpener = { id: string; text: string; library?: boolean };

interface ChatWindowProps {
  match: Match;
  currentUid: string;
  partner: UserProfile;
  isUnavailable?: boolean;
  onBack: () => void;
  onNewMessage: (message: ChatMessage) => void;
}

const MAX_IMAGE_BYTES = 25 * 1024 * 1024; // 25 MB (supports high-res phone camera photos)
const MAX_VOICE_SECONDS = 10 * 60;
const TYPING_STOP_DELAY_MS = 1800;
const PARTNER_TYPING_TIMEOUT_MS = 3500;

/**
 * Partner-controlled payloads end up in <img>, <audio> and <a href>, so the
 * scheme has to be vetted here: anything other than http(s)/blob/data
 * (`javascript:`, `vbscript:`, `file:`) is treated as plain text, never media.
 */
function isSafeMediaUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === "https:" || protocol === "http:" || protocol === "blob:" || protocol === "data:";
  } catch {
    return false;
  }
}

interface ChatImagePayload {
  type: "image";
  url: string;
  caption?: string;
}

function parseImagePayload(text: string): ChatImagePayload | null {
  try {
    const parsed = JSON.parse(text) as ChatImagePayload;
    if (parsed?.type === "image" && typeof parsed.url === "string") {
      const normalized = parsed.url.startsWith("/") ? `https://api.meetzo.online${parsed.url}` : parsed.url;
      if (isSafeMediaUrl(normalized)) return { ...parsed, url: normalized };
    }
  } catch { /* check legacy Android prefix below */ }
  if (text.startsWith("[PHOTO] ")) {
    const [rawUrl, caption] = text.slice(8).split("\n", 2);
    const trimmed = (rawUrl || "").trim();
    const normalized = trimmed.startsWith("/") ? `https://api.meetzo.online${trimmed}` : trimmed;
    if (normalized && isSafeMediaUrl(normalized)) {
      return { type: "image", url: normalized, ...(caption?.trim() ? { caption: caption.trim() } : {}) };
    }
  }
  return null;
}

interface ChatAudioPayload {
  type: "audio";
  url: string;
  duration: number;
}

function parseAudioPayload(text: string): ChatAudioPayload | null {
  try {
    const parsed = JSON.parse(text) as ChatAudioPayload;
    if (parsed?.type === "audio" && typeof parsed.url === "string") {
      const normalized = parsed.url.startsWith("/") ? `https://api.meetzo.online${parsed.url}` : parsed.url;
      if (isSafeMediaUrl(normalized)) return { ...parsed, url: normalized };
    }
  } catch { /* check legacy Android prefix below */ }
  if (text.startsWith("[VOICE] ")) {
    const trimmed = text.slice(8).trim();
    const normalized = trimmed.startsWith("/") ? `https://api.meetzo.online${trimmed}` : trimmed;
    if (normalized && isSafeMediaUrl(normalized)) {
      return { type: "audio", url: normalized, duration: 0 };
    }
  }
  return null;
}

export interface ChatCallRecordPayload {
  type: "call_record";
  callType: "video" | "audio";
  duration: number; // in seconds
  status: "completed" | "missed" | "declined";
}

export function parseCallRecordPayload(text: string): ChatCallRecordPayload | null {
  try {
    const parsed = JSON.parse(text) as ChatCallRecordPayload;
    if (parsed?.type === "call_record" && typeof parsed.duration === "number") return parsed;
  } catch { /* plain text message */ }
  return null;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}

function StatusTicks({ status, read, lightBg = false }: { status: MessageDeliveryStatus | undefined; read: boolean; lightBg?: boolean }) {
  if (status === "failed") return <AlertCircle size={12} className={lightBg ? "text-rose-600" : "text-rose-300"} />;
  if (status === "sending") return <Clock size={11} className="opacity-70" />;
  if (read) {
    return <CheckCheck size={13} className={lightBg ? "text-sky-600" : "text-sky-300"} />;
  }
  if (status === "delivered") {
    return <CheckCheck size={13} className="opacity-70" />;
  }
  return <Check size={12} className="opacity-70" />;
}

export default function ChatWindow({ match, currentUid, partner, isUnavailable = false, onBack, onNewMessage }: ChatWindowProps) {
  const t = useTranslations("chat");
  const tc = useTranslations("common");
  const tci = useTranslations("connectionIntelligence");
  const locale = useLocale();
  const [input, setInput] = useState("");
  const [chatTools, setChatTools] = useState({ scheduled: false, translation: false, transcription: false });
  const [openersOpen, setOpenersOpen] = useState(false);
  const [icebreakerLibraryOpen, setIcebreakerLibraryOpen] = useState(false);
  const [suggestedOpeners, setSuggestedOpeners] = useState<SuggestedOpener[]>([]);
  const [openersLoading, setOpenersLoading] = useState(false);
  const [openersError, setOpenersError] = useState(false);
  const openerRequestId = useRef(0);
  const lastOpenerMessageIdRef = useRef<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState(() => { const d = new Date(Date.now() + 30 * 60_000); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); });
  const [scheduledMessages, setScheduledMessages] = useState<Array<{ id: string; content: string; deliver_at: string; status: string }>>([]);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [translatedMessages, setTranslatedMessages] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [translationTarget, setTranslationTarget] = useState("en");
  const [transcripts, setTranscripts] = useState<Record<string, string>>({});
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [actionError, setActionError] = useState<string | null>(null);
  // Format the match date outside render: calling `new Date()` during render
  // violates React's purity rules (and shifts with the server timezone).
  const [matchDateLabel, setMatchDateLabel] = useState("");
  useEffect(() => {
    setMatchDateLabel(
      new Date(match.createdAt || Date.now()).toLocaleDateString([], {
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    );
  }, [match.createdAt]);
  const [reactions, setReactions] = useState<Record<string, Record<string, string>>>({});
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [mediaDrawerOpen, setMediaDrawerOpen] = useState(false);
  const [isPartnerTyping, setIsPartnerTyping] = useState(false);
  // A history request that could not reach the chat process is not an empty
  // conversation. Without this the window showed "Say hello" over an existing
  // thread whenever the socket was still reconnecting.
  const [historyError, setHistoryError] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string; caption: string } | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [partnerLastSeenAt, setPartnerLastSeenAt] = useState<string | null>(partner.lastSeenAt ?? null);
  const [, setTick] = useState(0);
  const [actionMessage, setActionMessage] = useState<ChatMessage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ message: ChatMessage; everyone: boolean } | null>(null);
  const [actionAnchor, setActionAnchor] = useState<{ x: number; y: number } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [dateSafetyOpen, setDateSafetyOpen] = useState(false);
  const [compatOpen, setCompatOpen] = useState(false);
  const [compatLoading, setCompatLoading] = useState(false);
  const [compatError, setCompatError] = useState("");
  const [compatData, setCompatData] = useState<{
    overall: number;
    valuesAlignment: number | null;
    interestsAlignment: number;
    personalityCompatibility?: { score: number; loveLanguageMatch: boolean } | null;
    sharedInterests: string[];
    actionableTips?: string[];
  } | null>(null);
  const [confirmAction, setConfirmAction] = useState<"unmatch" | "block" | "report" | "clear" | null>(null);
  const [reportTarget, setReportTarget] = useState<ChatMessage | null>(null);
  const reportSubmitting = useRef(false);
  const [reportReason, setReportReason] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeCallType, setActiveCallType] = useState<"video" | "audio" | null>(null);
  const [isIncomingCall, setIsIncomingCall] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const recordingTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const elapsedRef = useRef(0);
  const partnerMenuRef = useRef<HTMLDivElement>(null);
  const [fullScreenImage, setFullScreenImage] = useState<{
    url: string;
    caption?: string;
    senderName?: string;
    timestamp?: string;
  } | null>(null);
  // NOTE (Capacitor): Keyboard resizing is handled natively
  // (AndroidManifest adjustResize + Capacitor Keyboard.resize=Body +
  // viewport interactive-widget=resizes-content). No manual JS bottom
  // padding is applied to the composer on purpose — an old
  // `keyboardOffset` state sometimes got stuck after the keyboard closed
  // (Android doesn't always fire hide events) and left the permanent
  // blank strip visible below the input bar in the screenshot.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const scrollToEnd = () => {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
      }, 80);
    };
    window.visualViewport?.addEventListener("resize", scrollToEnd);
    return () => {
      window.visualViewport?.removeEventListener("resize", scrollToEnd);
    };
  }, []);

  useEffect(() => {
    if (!fullScreenImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFullScreenImage(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [fullScreenImage]);

  const sharedMedia = useMemo(() => {
    const list: { id: string; url: string; timestamp: string }[] = [];
    messages.forEach((m) => {
      if (!m.content) return;
      const img = parseImagePayload(m.content);
      if (img?.url) {
        list.push({ id: m.id, url: img.url, timestamp: m.timestamp });
      }
    });
    return list;
  }, [messages]);

  const toggleReaction = useCallback((messageId: string, emoji: string) => {
    playSound("pop");
    const myEmoji = reactions[messageId]?.[currentUid];
    const nextEmoji = myEmoji === emoji ? "none" : emoji;
    setReactions((prev) => {
      const next: Record<string, Record<string, string>> = { ...prev };
      const perMessage = { ...(next[messageId] || {}) };
      if (nextEmoji === "none") delete perMessage[currentUid];
      else perMessage[currentUid] = nextEmoji;
      if (Object.keys(perMessage).length === 0) delete next[messageId];
      else next[messageId] = perMessage;
      return next;
    });
    if (match && partner && !isUnavailable) {
      getChatSocket().sendMessageReaction(match.id, partner.uid, messageId, nextEmoji);
    }
    setActionMessage(null);
    setActionAnchor(null);
  }, [reactions, currentUid, match, partner, isUnavailable]);

  useEffect(() => {
    if (!actionMessage) return;
    const onDocDown = (e: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setActionMessage(null);
        setActionAnchor(null);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [actionMessage]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const partnerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const myTypingStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasTypingRef = useRef(false);
  const lastTypingSentRef = useRef<number>(0);
  const readNotifiedRef = useRef<Set<string>>(new Set());
  const imageInputRef = useRef<HTMLInputElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const outboxFlushRef = useRef<() => void>(() => {});
  const outboxFlushLockRef = useRef(false);
  const outboxGenerationRef = useRef(0);
  const sendingMessageIdsRef = useRef(new Set<string>());

  const { user } = useAuth();
  const presence = usePresence(isUnavailable ? null : partner.uid);

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/api/feature-flags").then(async (response) => {
      if (!response.ok) return;
      const data = await response.json() as { flags?: Record<string, boolean> };
      if (!cancelled) setChatTools({ scheduled: Boolean(data.flags?.chat_scheduled_messages), translation: Boolean(data.flags?.chat_translation), transcription: Boolean(data.flags?.voice_transcription) });
    }).catch(() => {});
    void apiFetch("/api/chat/scheduled").then(async (response) => {
      if (!response.ok) return;
      const rows = await response.json() as Array<{ id: string; content: string; deliver_at: string; status: string; match_id: string }>;
      if (!cancelled) setScheduledMessages(Array.isArray(rows) ? rows.filter((row) => row.match_id === match.id && row.status === "scheduled") : []);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [match.id]);

  const loadSuggestedOpeners = useCallback(async (excludeStarterIds: string[] = []) => {
    const requestId = ++openerRequestId.current;
    const latestMessageId = messagesRef.current[messagesRef.current.length - 1]?.id ?? "__empty__";
    setOpenersLoading(true);
    setOpenersError(false);
    try {
      const parsePrompts = (value: unknown, library = false): SuggestedOpener[] => {
        if (!Array.isArray(value)) return [];
        return value.map((starter: { id?: unknown; text?: unknown; needsContext?: boolean }) => ({
          id: typeof starter?.id === "string" ? starter.id : "",
          text: library && starter?.needsContext ? "" : typeof starter?.text === "string" ? starter.text.trim() : "",
          library,
        })).filter((starter) => starter.text.length > 0 && starter.text.length <= 500)
          .filter((starter, index, items) => items.findIndex((item) => item.text === starter.text) === index);
      };
      const response = await apiFetch("/api/ai/conversation-starters", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ matchId: match.id, locale, count: 4, types: ["shared_interest", "question", "playful", "situational"], excludeStarterIds }),
      }).catch(() => null);
      const data = await response?.json().catch(() => ({})) as { starters?: unknown } | undefined;
      let prompts = response?.ok ? parsePrompts(data?.starters) : [];
      if (!prompts.length && (!response || response.ok || response.status >= 500 || response.status === 429)) {
        const fallback = await apiFetch(`/api/icebreakers?targetUid=${encodeURIComponent(partner.uid)}&limit=12`, {}, 0, 7000);
        if (fallback.ok) {
          const payload = await fallback.json() as { icebreakers?: unknown };
          const library = parsePrompts(payload.icebreakers, true);
          prompts = [...library.filter((starter) => !excludeStarterIds.includes(starter.id)),
            ...library.filter((starter) => excludeStarterIds.includes(starter.id))];
        }
      }
      if (!prompts.length) throw new Error("openers_empty");
      if (requestId !== openerRequestId.current) return;
      lastOpenerMessageIdRef.current = latestMessageId;
      setSuggestedOpeners(prompts.slice(0, 4));
    } catch {
      if (requestId !== openerRequestId.current) return;
      setOpenersError(true);
    } finally {
      if (requestId === openerRequestId.current) setOpenersLoading(false);
    }
  }, [match.id, locale, partner.uid]);

  const chooseSuggestedOpener = useCallback((starter: SuggestedOpener) => {
    setInput(starter.text);
    setOpenersOpen(false);
    if (starter.id) {
      const route = starter.library ? "/api/icebreakers/use" : "/api/ai/conversation-starters/use";
      const body = starter.library ? { icebreakerId: starter.id, targetUid: partner.uid } : { matchId: match.id, starterId: starter.id };
      void apiFetch(route, { method: "POST", body: JSON.stringify(body) }).catch(() => {});
    }
  }, [match.id, partner.uid]);

  const toggleOpeners = useCallback(() => {
    const opening = !openersOpen;
    setOpenersOpen(opening);
    const latestMessageId = messagesRef.current[messagesRef.current.length - 1]?.id ?? "__empty__";
    if (opening && (suggestedOpeners.length === 0 || lastOpenerMessageIdRef.current !== latestMessageId) && !openersLoading) {
      void loadSuggestedOpeners();
    }
  }, [loadSuggestedOpeners, openersLoading, openersOpen, suggestedOpeners.length]);

  useEffect(() => {
    openerRequestId.current += 1;
    lastOpenerMessageIdRef.current = null;
    readNotifiedRef.current.clear();
    setSuggestedOpeners([]);
    setOpenersLoading(false);
    setOpenersError(false);
    setOpenersOpen(false);
  }, [match.id]);


  // Live last-seen for the partner
  useEffect(() => {
    if (!partner.uid) return;
    setPartnerLastSeenAt(partner.lastSeenAt ?? null);
    const unsubscribe = subscribeToProfile(partner.uid, (fresh) => {
      if (fresh?.lastSeenAt !== undefined) setPartnerLastSeenAt(fresh.lastSeenAt ?? null);
    });
    return () => { unsubscribe(); };
  }, [partner.uid, partner.lastSeenAt]);

  // Heartbeats refresh profiles.last_seen_at every 30 s; re-fetch the
  // partner profile on an interval so "Last seen …" stays accurate even
  // when the cached copy went stale during a long-open chat.
  useEffect(() => {
    if (!partner.uid) return;
    let cancelled = false;
    const refresh = () => {
      getProfile(partner.uid, true)
        .then((fresh) => {
          if (!cancelled && fresh && fresh.lastSeenAt !== undefined) {
            setPartnerLastSeenAt(fresh.lastSeenAt ?? null);
          }
        })
        .catch(() => {});
    };
    refresh();
    const interval = setInterval(refresh, 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [partner.uid]);

  // Re-evaluate "recently seen" as the grace window passes.
  useEffect(() => {
    const interval = setInterval(() => setTick((n) => n + 1), 30_000);
    return () => clearInterval(interval);
  }, []);



  // History loads straight from the chat backend (Durable Object storage)
  const refreshHistory = useCallback(() => {
    void getChatSocket().requestHistory(match.id, 200).then(async (rows) => {
      if (!rows) {
        setHistoryError(true);
        return;
      }
      setHistoryError(false);
      const pendingMigrations: Array<{ id: string; content: string }> = [];
      const decodedRows = await Promise.all(rows.map(async (row: HistoryRow) => {
        const decoded = await decodeLegacyMessageContent(row.content, currentUid);
        if (decoded.legacyEncrypted && decoded.recovered && row.senderUid === currentUid) {
          pendingMigrations.push({ id: row.id, content: decoded.content });
        }
        return { ...row, content: decoded.content };
      }));
      if (pendingMigrations.length) getChatSocket().migrateLegacyMessages(match.id, pendingMigrations);
      const incoming: ChatMessage[] = decodedRows.map((row: HistoryRow) => ({
        id: row.id,
        matchId: match.id,
        senderUid: row.senderUid,
        content: row.content,
        timestamp: row.timestamp,
        read: row.read,
        edited: row.edited,
        deletedBy: row.deletedBy,
        replyTo: row.replyTo ?? null,
      }));
      setMessages((prev) => {
        const map = new Map(incoming.map((m) => [m.id, m]));
        // Keep optimistic bubbles that the server has not acknowledged yet
        // (or that permanently failed); drop everything else so messages
        // deleted on another device / expired by TTL disappear here too.
        for (const m of prev) {
          if ((m.status === "sending" || m.status === "failed") && !map.has(m.id)) {
            map.set(m.id, m);
          }
        }
        return [...map.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      });
      setReactions((prev) => {
        const next = { ...prev };
        for (const row of rows) {
          if (row.reactions && Object.keys(row.reactions).length > 0) next[row.id] = row.reactions;
        }
        return next;
      });
    }).catch(() => setHistoryError(true));
  }, [match.id, currentUid]);

  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  const onNewMessageRef = useRef(onNewMessage);
  useEffect(() => {
    onNewMessageRef.current = onNewMessage;
  }, [onNewMessage]);

  useEffect(() => {
    if (!user) return;
    connectSocket(currentUid, () => user.getIdToken());
    const socket = getChatSocket();

    const handleConnected = async () => {
      refreshHistory();
      outboxFlushRef.current();
    };
    const handleMessageSent = (payload: unknown) => {
      const data = payload as { messageId?: string; matchId?: string };
      if (!data.messageId || (data.matchId && data.matchId !== match.id)) return;
      setMessages((previous) => previous.map((message) =>
        message.id === data.messageId && message.status !== "delivered"
          ? { ...message, status: "sent" } : message));
    };

    // If socket is already open, immediately run handshake logic
    if (socket.isConnected()) {
      void handleConnected();
    }

    const handleNewMessage = async (payload: unknown) => {
      const data = payload as { id: string; matchId: string; senderUid: string; content: string; timestamp: string; read: boolean; replyTo?: string | null };
      // The socket fans every conversation's messages to the user; only the
      // open thread may consume them (otherwise B's text lands in A's view).
      if (data.matchId !== match.id) return;
      const decoded = await decodeLegacyMessageContent(data.content, currentUid);
      if (decoded.legacyEncrypted && decoded.recovered && data.senderUid === currentUid) {
        getChatSocket().migrateLegacyMessages(data.matchId, [{ id: data.id, content: decoded.content }]);
      }
      const message: ChatMessage = { id: data.id, matchId: data.matchId, senderUid: data.senderUid, content: decoded.content, timestamp: data.timestamp, read: data.read, replyTo: data.replyTo ?? null };
      setMessages((prev) => prev.find((m) => m.id === message.id) ? prev : [...prev, message]);
      onNewMessageRef.current(message);
    };

    const handleTyping = (payload: unknown) => {
      const data = payload as { fromUid: string };
      if (data.fromUid !== partner.uid) return;
      setIsPartnerTyping(true);
      if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
      partnerTypingTimeoutRef.current = setTimeout(() => setIsPartnerTyping(false), PARTNER_TYPING_TIMEOUT_MS);
    };

    const handleStopTyping = (payload: unknown) => {
      const data = payload as { fromUid: string };
      if (data.fromUid === partner.uid) setIsPartnerTyping(false);
    };

    const handleMessagesRead = (payload: unknown) => {
      const data = payload as { matchId?: string; byUid: string; messageIds: string[] };
      if ((data.matchId && data.matchId !== match.id) || data.byUid !== partner.uid || !data.messageIds?.length) return;
      const readSet = new Set(data.messageIds);
      setMessages((prev) => prev.map((m) => (
        readSet.has(m.id)
          ? { ...m, read: true, status: m.status === "failed" ? m.status : "delivered" }
          : m
      )));
    };

    const handleMessageUpdated = async (payload: unknown) => {
      const data = payload as { matchId: string; messageId: string; content: string; byUid?: string };
      if (!data?.messageId) return;
      const decoded = await decodeLegacyMessageContent(data.content, currentUid);
      if (decoded.legacyEncrypted && decoded.recovered && data.byUid === currentUid) {
        getChatSocket().migrateLegacyMessages(match.id, [{ id: data.messageId, content: decoded.content }]);
      }
      setMessages((prev) => prev.map((m) => (
        m.id === data.messageId
          ? { ...m, content: decoded.content, edited: true }
          : m
      )));
    };

    const handleLegacyMessageMigrated = (payload: unknown) => {
      const data = payload as { matchId?: string; messages?: Array<{ id?: string; content?: string }>; hasMore?: boolean };
      if (data?.matchId !== match.id || !Array.isArray(data.messages)) return;
      const updates = new Map(data.messages.filter((message) => typeof message.id === "string" && typeof message.content === "string")
        .map((message) => [message.id!, message.content!]));
      setMessages((prev) => prev.map((message) => updates.has(message.id)
        ? { ...message, content: updates.get(message.id)! }
        : message));
      if (data.hasMore) window.setTimeout(() => refreshHistory(), 0);
    };

    const handleMessageDeleted = (payload: unknown) => {
      const data = payload as { messageId: string };
      if (!data?.messageId) return;
      setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
    };

    const handleMessageRetentionChanged = (payload: unknown) => {
      const data = payload as { matchId?: string };
      if (data.matchId === match.id) void refreshHistory();
    };

    const handleMessageReaction = (payload: unknown) => {
      const data = payload as { matchId: string; byUid: string; messageId: string; emoji: string | null };
      if (!data?.messageId || data.byUid !== partner.uid) return;
      setReactions((prev) => {
        const next: Record<string, Record<string, string>> = { ...prev };
        const perMessage = { ...(next[data.messageId] || {}) };
        if (!data.emoji) delete perMessage[data.byUid];
        else perMessage[data.byUid] = data.emoji;
        if (Object.keys(perMessage).length === 0) delete next[data.messageId];
        else next[data.messageId] = perMessage;
        return next;
      });
    };

    const handleMessageDelivered = (payload: unknown) => {
      const data = payload as { matchId?: string; messageId?: string };
      if (!data?.messageId) return;
      setMessages((prev) => prev.map((m) => (m.id === data.messageId && m.status !== "failed" ? { ...m, status: "delivered" } : m)));
    };

    const handleWebRTCSignal = (payload: unknown) => {
      const data = payload as { type: string; fromUid: string; data: { type?: "video" | "audio" } };
      if (data.fromUid !== partner.uid) return;
      if (data.type === "call_request") {
        setActiveCallType(data.data?.type || "video");
        setIsIncomingCall(true);
      }
    };

    socket.on("connected", handleConnected);
    socket.on("message_sent", handleMessageSent);
    socket.on("new_message", handleNewMessage);
    socket.on("partner_typing", handleTyping);
    socket.on("partner_stop_typing", handleStopTyping);
    socket.on("message_delivered", handleMessageDelivered);
    socket.on("messages_read", handleMessagesRead);
    socket.on("message_updated", handleMessageUpdated);
    socket.on("legacy_messages_migrated", handleLegacyMessageMigrated);
    socket.on("message_deleted", handleMessageDeleted);
    socket.on("message_retention_changed", handleMessageRetentionChanged);
    socket.on("message_reaction", handleMessageReaction);
    socket.on("webrtc_signal", handleWebRTCSignal);

    return () => {
      socket.off("connected", handleConnected);
      socket.off("message_sent", handleMessageSent);
      socket.off("new_message", handleNewMessage);
      socket.off("partner_typing", handleTyping);
      socket.off("partner_stop_typing", handleStopTyping);
      socket.off("message_delivered", handleMessageDelivered);
      socket.off("messages_read", handleMessagesRead);
      socket.off("message_updated", handleMessageUpdated);
      socket.off("legacy_messages_migrated", handleLegacyMessageMigrated);
      socket.off("message_deleted", handleMessageDeleted);
      socket.off("message_retention_changed", handleMessageRetentionChanged);
      socket.off("message_reaction", handleMessageReaction);
      socket.off("webrtc_signal", handleWebRTCSignal);
    };
  }, [match.id, partner.uid, currentUid, user, refreshHistory]);

  useEffect(() => {
    const end = messagesEndRef.current;
    if (end) end.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, isPartnerTyping]);



  const flushReadReceipts = useCallback(() => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    const partnerUnread = messagesRef.current.filter(
      (m) => m.senderUid === partner.uid && !m.read && !readNotifiedRef.current.has(m.id)
    );
    if (partnerUnread.length === 0) return;
    const ids = partnerUnread.map((m) => m.id);
    ids.forEach((id) => readNotifiedRef.current.add(id));
    let receiptsOn = true;
    try {
      if (localStorage.getItem("meetzo_read_receipts") === "false") receiptsOn = false;
    } catch { /* storage unavailable — keep default on */ }
    if (receiptsOn) {
      getChatSocket().sendReadReceipt(match.id, partner.uid, ids);
    }
    const idSet = new Set(ids);
    setMessages((prev) => prev.map((m) => (idSet.has(m.id) ? { ...m, read: true } : m)));
  }, [match.id, partner.uid]);

  useEffect(() => {
    flushReadReceipts();
  }, [messages, flushReadReceipts]);

  useEffect(() => {
    const onVisible = () => flushReadReceipts();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [flushReadReceipts]);

  // Core send path: plaintext → backend (persists in the conversation's
  // database + instantly relays to the recipient if online). The
  // display text for the sender is the raw payload itself (image JSON
  // included), so outgoing images render as images on the sender's side.
  const sendPayload = useCallback(async (payload: string, replyToId?: string | null, existingId?: string, originalCreatedAt?: number): Promise<boolean> => {
    playSound("message_send");
    const messageId = existingId || `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    if (sendingMessageIdsRef.current.has(messageId)) return false;
    sendingMessageIdsRef.current.add(messageId);
    try {
      const timestamp = new Date().toISOString();
      await savePendingChatDelivery({
        uid: currentUid,
        matchId: match.id,
        targetUid: partner.uid,
        messageId,
        content: payload,
        replyTo: replyToId || null,
        createdAt: originalCreatedAt ?? new Date(timestamp).getTime(),
      });
      if (existingId) {
        // Retry keeps the original id (server idempotency) and reply context.
        setMessages((prev) => prev.map((m) => (m.id === existingId ? { ...m, content: payload, status: "sending" } : m)));
      } else {
        const message: ChatMessage = { id: messageId, matchId: match.id, senderUid: currentUid, content: payload, timestamp, read: false, status: "sending", replyTo: replyToId || null };
        setMessages((prev) => prev.find((m) => m.id === messageId) ? prev : [...prev, message]);
      }

      // New chat content is plaintext at the application layer; HTTPS protects
      // it in transit and the database preserves it across versions.
      const ack = await getChatSocket().sendMessage(match.id, partner.uid, payload, messageId, replyToId);
      if (ack) await removePendingChatDelivery(currentUid, messageId).catch(() => {});
      if (ack && !existingId) {
        const plainMessages = messagesRef.current.filter((message) => message.content && !parseImagePayload(message.content) && !parseAudioPayload(message.content) && !parseCallRecordPayload(message.content));
        const hasIncomingReply = plainMessages.some((message) => message.senderUid !== currentUid);
        const hasSentPlainMessage = plainMessages.some((message) => message.senderUid === currentUid);
        if (hasIncomingReply && !hasSentPlainMessage) void recordProductMetric("first_reply", match.id, currentUid);
        if (plainMessages.length >= 3) void recordProductMetric("meaningful_conversation", match.id, currentUid);
      }
      setMessages((prev) => prev.map((m) => {
        if (m.id !== messageId) return m;
        // A delivery receipt may have arrived before the send ack; never
        // downgrade a delivered bubble back to a single tick.
        if (m.status === "delivered") return m;
        return { ...m, status: ack ? "sent" : "failed" };
      }));
      return Boolean(ack);
    } catch (err) {
      console.error("Send error:", err);
      setActionError(t("actionFailed"));
      // Mark only this bubble failed; concurrent sends must not be affected.
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, status: "failed" } : m)));
      return false;
    } finally {
      sendingMessageIdsRef.current.delete(messageId);
    }
  }, [match.id, partner.uid, currentUid, t]);

  const flushOutbox = useCallback(async () => {
    if (!currentUid || outboxFlushLockRef.current) return;
    outboxFlushLockRef.current = true;
    const generation = outboxGenerationRef.current;
    try {
      const pending = await listPendingChatDeliveries(currentUid, match.id);
      if (generation !== outboxGenerationRef.current) return;
      if (!pending.length) return;
      const retryable = pending.filter((row) => Date.now() - row.createdAt <= 7 * 24 * 60 * 60_000);
      setMessages((previous) => {
        const merged = new Map(previous.map((message) => [message.id, message]));
        // Older messages remain visible for an explicit retry.
        for (const row of pending) {
          if (!merged.has(row.messageId)) {
            merged.set(row.messageId, {
              id: row.messageId,
              matchId: row.matchId,
              senderUid: currentUid,
              content: row.content,
              timestamp: new Date(row.createdAt).toISOString(),
              read: false,
              status: "failed",
              replyTo: row.replyTo,
            });
          }
        }
        return [...merged.values()].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      });

      // Account-level delivery also recovers messages in closed threads.
      if (retryable.length) requestChatOutboxFlush();
    } catch (error) {
      console.warn("Could not restore pending chat messages:", error);
    } finally {
      outboxFlushLockRef.current = false;
      if (generation !== outboxGenerationRef.current) queueMicrotask(() => outboxFlushRef.current());
    }
  }, [currentUid, match.id]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("safetyPlan") !== "1") return;
    setDateSafetyOpen(true);
    params.delete("safetyPlan");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, [match.id]);

  useEffect(() => {
    let active = true;
    const run = () => { if (active) void flushOutbox(); };
    outboxFlushRef.current = run;
    void flushOutbox();
    return () => {
      active = false;
      outboxGenerationRef.current += 1;
      if (outboxFlushRef.current === run) outboxFlushRef.current = () => {};
    };
  }, [flushOutbox]);

  const stopTypingSignal = useCallback(() => {
    if (!wasTypingRef.current) return;
    wasTypingRef.current = false;
    lastTypingSentRef.current = 0;
    getChatSocket().sendStopTyping(match.id, partner.uid);
  }, [match.id, partner.uid]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInput(value);
    // Broadcast typing to the partner while the user is actively writing.
    const socket = getChatSocket();
    if (socket.isConnected()) {
      if (value.trim()) {
        const now = Date.now();
        // Send typing heartbeat periodically (every 1.5s) so partner's typing indicator stays active continuously
        if (!wasTypingRef.current || now - lastTypingSentRef.current > 1500) {
          wasTypingRef.current = true;
          lastTypingSentRef.current = now;
          socket.sendTyping(match.id, partner.uid);
        }
        if (myTypingStopRef.current) clearTimeout(myTypingStopRef.current);
        myTypingStopRef.current = setTimeout(stopTypingSignal, TYPING_STOP_DELAY_MS);
      } else if (wasTypingRef.current) {
        if (myTypingStopRef.current) clearTimeout(myTypingStopRef.current);
        stopTypingSignal();
      }
    }
  };

  const handleSend = useCallback(async () => {
    if (!input.trim()) return;
    const text = input.trim();
    const replyId = replyTo?.id ?? null;
    setInput("");
    setReplyTo(null);
    if (myTypingStopRef.current) clearTimeout(myTypingStopRef.current);
    stopTypingSignal();
    await sendPayload(text, replyId);
  }, [input, replyTo, sendPayload, stopTypingSignal]);

  async function scheduleCurrentMessage() {
    const content = input.trim();
    if (!content || !scheduleAt || scheduleBusy) return;
    setScheduleBusy(true); setActionError(null);
    try {
      const response = await apiFetch("/api/chat/scheduled", { method: "POST", body: JSON.stringify({ matchId: match.id, recipientUid: partner.uid, content, deliverAt: new Date(scheduleAt).toISOString() }) });
      const data = await response.json().catch(() => ({})) as { id?: string; deliverAt?: string; error?: string };
      if (!response.ok || !data.id) throw new Error(data.error || "Message could not be scheduled.");
      setScheduledMessages((rows) => [{ id: data.id!, content, deliver_at: data.deliverAt || new Date(scheduleAt).toISOString(), status: "scheduled" }, ...rows]);
      setInput(""); setScheduleOpen(false);
    } catch (error) { setActionError(error instanceof Error ? error.message : "Message could not be scheduled."); }
    finally { setScheduleBusy(false); }
  }

  async function cancelScheduledMessage(id: string) {
    setScheduleBusy(true); setActionError(null);
    try {
      const response = await apiFetch(`/api/chat/scheduled/${encodeURIComponent(id)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Scheduled message could not be cancelled.");
      setScheduledMessages((rows) => rows.filter((row) => row.id !== id));
    } catch (error) { setActionError(error instanceof Error ? error.message : "Scheduled message could not be cancelled."); }
    finally { setScheduleBusy(false); }
  }

  async function translateMessage(id: string, text: string) {
    if (!chatTools.translation || !text || translatingId) return;
    setTranslatingId(id); setActionError(null);
    try {
      const response = await apiFetch("/api/chat/translate", { method: "POST", body: JSON.stringify({ matchId: match.id, text, targetLanguage: translationTarget }) });
      const data = await response.json().catch(() => ({})) as { translatedText?: string; error?: string };
      if (!response.ok || !data.translatedText) throw new Error(data.error || "Translation is unavailable.");
      setTranslatedMessages((items) => ({ ...items, [id]: data.translatedText! }));
    } catch (error) { setActionError(error instanceof Error ? error.message : "Translation is unavailable."); }
    finally { setTranslatingId(null); }
  }

  async function transcribeVoiceNote(id: string, audio: ChatAudioPayload) {
    if (!chatTools.transcription || transcribingId) return;
    setTranscribingId(id); setActionError(null);
    try {
      const media = await fetch(audio.url);
      if (!media.ok) throw new Error("Voice note could not be loaded for transcription.");
      const blob = await media.blob();
      if (blob.size > 10_000_000) throw new Error("Transcription supports voice notes up to 10 MB.");
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
      const languageCode = locale.includes("-") ? locale : `${locale}-IN`;
      const response = await apiFetch("/api/chat/transcribe", { method: "POST", body: JSON.stringify({ matchId: match.id, audioBase64: btoa(binary), mimeType: blob.type || "audio/webm", languageCode }) });
      const data = await response.json().catch(() => ({})) as { transcript?: string; error?: string };
      if (!response.ok || !data.transcript) throw new Error(data.error || "No speech was detected.");
      setTranscripts((items) => ({ ...items, [id]: data.transcript! }));
    } catch (error) { setActionError(error instanceof Error ? error.message : "Voice note could not be transcribed."); }
    finally { setTranscribingId(null); }
  }

  const handleImageSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setImageError(null);
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setImageError(t("imageInvalid"));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError(t("imageTooLarge"));
      return;
    }
    // Show a preview first — nothing uploads until the user confirms.
    const previewUrl = URL.createObjectURL(file);
    setPendingImage({ file, previewUrl, caption: "" });
  }, [t]);

  const releasePendingImage = useCallback(() => {
    setPendingImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setImageError(null);
  }, []);

  const handleConfirmImage = useCallback(async () => {
    if (!pendingImage || uploadingImage) return;
    setUploadingImage(true);
    setImageError(null);
    try {
      const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const url = await uploadChatImage(match.id, messageId, pendingImage.file);
      if (!url) {
        setImageError(t("imageSendFailed"));
        return;
      }
      const payload: ChatImagePayload = { type: "image", url };
      const caption = pendingImage.caption.trim();
      if (caption) payload.caption = caption;
      const sent = await sendPayload(JSON.stringify(payload));
      if (!sent) {
        setImageError(t("imageSendFailed"));
        return;
      }
      releasePendingImage();
    } catch {
      // Upload failed — keep the preview so the user can retry.
      setImageError(t("imageSendFailed"));
    } finally {
      setUploadingImage(false);
    }
  }, [pendingImage, uploadingImage, match.id, sendPayload, releasePendingImage, t]);

  const retryMessage = useCallback(async (messageId: string) => {
    const msg = messages.find((m) => m.id === messageId);
    if (!msg || !msg.content) return;
    const createdAt = Date.parse(msg.timestamp);
    await sendPayload(msg.content, msg.replyTo, msg.id, Number.isFinite(createdAt) ? createdAt : undefined);
  }, [messages, sendPayload]);

  // ----- Message actions: copy / edit / unsend / delete-for-me -----

  const handleCopyMessage = useCallback(async (text: string | undefined) => {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard unavailable */ }
    setActionMessage(null);
  }, []);

  const startEdit = useCallback((message: ChatMessage) => {
    const text = message.content;
    if (!text || parseImagePayload(text) || parseAudioPayload(text)) return; // media cannot be edited
    setEditingMessageId(message.id);
    setEditText(text);
    setActionMessage(null);
  }, []);

  const saveEdit = useCallback(async () => {
    const messageId = editingMessageId;
    const newText = editText.trim();
    if (!messageId || !newText) return;
    setEditingMessageId(null);
    const existing = messages.find((m) => m.id === messageId);
    if (!existing) return;
    const current = existing.content;
    if (current === newText) { setEditText(""); return; }
    try {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, content: newText, edited: true } : m)));
      setEditText("");
      // Backend verifies ownership, stores plaintext and relays the edit.
      getChatSocket().sendEditMessage(match.id, partner.uid, messageId, newText);
    } catch { /* edit failed — keep the old message */ }
  }, [editingMessageId, editText, messages, match.id, partner.uid]);

  const doUnsend = useCallback(async (message: ChatMessage) => {
    setActionMessage(null);
    setMessages((prev) => prev.filter((m) => m.id !== message.id));
    // Backend verifies ownership, hard-deletes for everyone and notifies
    // the partner in real time.
    getChatSocket().sendDeleteMessage(match.id, partner.uid, message.id);
  }, [match.id, partner.uid]);

  const doDeleteForMe = useCallback(async (message: ChatMessage) => {
    setActionMessage(null);
    if (message.status === "failed" && message.senderUid === currentUid) {
      try {
        await removePendingChatDelivery(currentUid, message.id);
        setMessages((prev) => prev.filter((m) => m.id !== message.id));
      } catch {
        setActionError(t("actionFailed"));
      }
      return;
    }
    setMessages((prev) => prev.filter((m) => m.id !== message.id));
    getChatSocket().sendDeleteForMe(match.id, message.id);
  }, [match.id, currentUid, t]);

  const doUnmatch = useCallback(async () => {
    setConfirmAction(null);
    const ok = await unmatchMatch(match.id);
    if (!ok) {
      setActionError(t("actionFailed"));
      return;
    }
    onBack();
  }, [match.id, onBack, t]);

  const doBlock = useCallback(async () => {
    setConfirmAction(null);
    const ok = await blockUser(partner.uid);
    if (!ok) {
      setActionError(t("actionFailed"));
      return;
    }
    onBack();
  }, [partner.uid, onBack, t]);

  const doReportMessage = useCallback(async () => {
    if (!reportTarget || !reportReason || reportSubmitting.current) return;
    reportSubmitting.current = true;
    try {
      await submitReport({ reporterUid: currentUid, reportedUid: partner.uid, reason: reportReason,
        details: `Message ${reportTarget.id}: ${reportTarget.content?.slice(0, 200) || ""}` });
      setConfirmAction(null);
      setReportTarget(null);
      setReportReason("");
    } catch {
      setActionError(t("actionFailed"));
    } finally { reportSubmitting.current = false; }
  }, [reportTarget, reportReason, currentUid, partner.uid, t]);

  // Close the partner dropdown when clicking outside it.
  useEffect(() => {
    if (!partnerMenuOpen) return;
    const onDocDown = (e: MouseEvent) => {
      if (partnerMenuRef.current && !partnerMenuRef.current.contains(e.target as Node)) {
        setPartnerMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocDown);
    return () => document.removeEventListener("mousedown", onDocDown);
  }, [partnerMenuOpen]);

  useEffect(() => () => {
    if (partnerTypingTimeoutRef.current) clearTimeout(partnerTypingTimeoutRef.current);
    if (myTypingStopRef.current) clearTimeout(myTypingStopRef.current);
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
  }, []);

  // Presence resolution: the realtime worker's answer wins, but a fresh
  // heartbeat (app open within the last ~90 s) also counts as online, so
  // the indicator works even while the worker is being redeployed.
  const heartbeatOnline = isRecentlySeen(partnerLastSeenAt);
  const isOnline = !isUnavailable && (presence === "online" || heartbeatOnline);
  const lastSeenParts = isOnline ? null : formatLastSeenParts(partnerLastSeenAt, locale);
  const lastSeenText = lastSeenParts
    ? lastSeenParts.kind === "justNow"
      ? t("lastSeenJustNow")
      : lastSeenParts.kind === "minutes"
        ? t("lastSeenMinutesAgo", { count: lastSeenParts.count })
        : lastSeenParts.kind === "hours"
          ? t("lastSeenHoursAgo", { count: lastSeenParts.count })
          : lastSeenParts.kind === "yesterday"
            ? t("lastSeenYesterday", { time: lastSeenParts.time })
            : t("lastSeenDate", { date: lastSeenParts.date, time: lastSeenParts.time })
    : null;
  const confirmedOffline = presence === "offline" || (!!partnerLastSeenAt && !heartbeatOnline);
  const headerStatus = isPartnerTyping ? "typing" : isOnline ? "online" : lastSeenText ? "lastSeen" : confirmedOffline ? "offline" : "none";

  // Voice note recording with explicit permission check & prompt
  const [showMicPermissionModal, setShowMicPermissionModal] = useState(false);
  const [micPermissionBlocked, setMicPermissionBlocked] = useState(false);
  const [isRequestingMic, setIsRequestingMic] = useState(false);

  const startRecordingWithStream = (stream: MediaStream) => {
    try {
      const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"]
        .find((m) => MediaRecorder.isTypeSupported(m)) || "";
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunksRef.current.push(e.data); };
      recorderRef.current = recorder;
      recorder.start(250);
      elapsedRef.current = 0;
      setIsRecordingAudio(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = setInterval(() => {
        elapsedRef.current += 1;
        setRecordingSeconds(elapsedRef.current);
        if (elapsedRef.current >= MAX_VOICE_SECONDS) void stopRecording(true);
      }, 1000);
    } catch {
      stream.getTracks().forEach((tr) => tr.stop());
      setRecordingError("Could not start microphone recorder. Please try again.");
    }
  };

  const requestMicAndStartRecording = async () => {
    setIsRequestingMic(true);
    let stream: MediaStream | null = null;
    try {
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setRecordingError("Voice notes are not supported on this browser");
        setShowMicPermissionModal(false);
        setIsRequestingMic(false);
        return;
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      setShowMicPermissionModal(false);
      setMicPermissionBlocked(false);
      setIsRequestingMic(false);
      startRecordingWithStream(stream);
    } catch (err) {
      console.warn("Microphone permission denied:", err);
      setIsRequestingMic(false);
      setMicPermissionBlocked(true);
      if (stream) {
        (stream as MediaStream).getTracks().forEach((tr) => tr.stop());
      }
    }
  };

  const handleMicClick = async () => {
    if (recorderRef.current || uploadingAudio) return;
    setRecordingError(null);

    // Check permission status if browser supports querying
    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (status.state === "granted") {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          startRecordingWithStream(stream);
          return;
        } else if (status.state === "denied") {
          setMicPermissionBlocked(true);
          setShowMicPermissionModal(true);
          return;
        }
      } catch {
        // Query unsupported on some browsers, fall through to modal
      }
    }

    setMicPermissionBlocked(false);
    setShowMicPermissionModal(true);
  };

  const stopRecording = async (send: boolean) => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recordingTimerRef.current) { clearInterval(recordingTimerRef.current); recordingTimerRef.current = null; }
    setIsRecordingAudio(false);
    elapsedRef.current = 0;
    setRecordingSeconds(0);
    if (!recorder || recorder.state === "inactive") return;
    if (!send) {
      recorder.onstop = () => { try { recorder.stream.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ } };
      recorder.stop();
      return;
    }
    setUploadingAudio(true);
    recorder.onstop = async () => {
      try { recorder.stream.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
      const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || "audio/webm" });
      audioChunksRef.current = [];
      if (blob.size < 1024) { setUploadingAudio(false); return; }
      try {
        const ext = (blob.type.split(";")[0].split("/")[1] || "webm").replace(/[^a-z0-9]/gi, "").slice(0, 4) || "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: blob.type || "audio/webm" });
        const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const url = await uploadChatImage(match.id, messageId, file);
        if (!url) throw new Error("Audio upload failed");
        const payload: ChatAudioPayload = { type: "audio", url, duration: Math.max(1, elapsedRef.current) };
        await sendPayload(JSON.stringify(payload));
      } catch {
        setRecordingError("Failed to upload voice note. Please try again.");
      }
      setUploadingAudio(false);
    };
    recorder.stop();
  };

  useEffect(() => () => {
    if (recordingTimerRef.current) clearInterval(recordingTimerRef.current);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try { recorder.stop(); } catch { /* ignore */ }
      try { recorder.stream.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
    }
    recorderRef.current = null;
  }, []);
  const handleClearHistory = () => {
    getChatSocket().sendClearChat(match.id);
    setMessages([]);
    setConfirmAction(null);
  };

  const displayedMessages = useMemo(() => {
    if (!searchQuery.trim()) return messages;
    const q = searchQuery.toLowerCase();
    return messages.filter((m) => {
      const text = m.content;
      return text && text.toLowerCase().includes(q);
    });
  }, [messages, searchQuery]);

  // Stable call callbacks: inline lambdas here made CallWindow's cleanup →
  // initWebRTC → startOutgoingCall chain change every render, restarting the
  // ring and opening extra microphone/camera streams.
  const handleCallEnd = useCallback(() => setActiveCallType(null), []);
  const handleCallRecord = useCallback((payload: unknown) => {
    void sendPayload(JSON.stringify(payload));
  }, [sendPayload]);

  return (
    <div className="flex flex-col h-full bg-surface">
      <style>{`
        nav.fixed.bottom-0 { display: none !important; }
        main { padding-bottom: 0 !important; }
      `}</style>
      {actionError && (
        <button
          type="button"
          onClick={() => setActionError(null)}
          className="fixed left-1/2 top-16 z-[70] -translate-x-1/2 rounded-full bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-lg"
        >
          {actionError}
        </button>
      )}
      {activeCallType && (
        <CallWindow
          socket={getChatSocket()}
          matchId={match.id}
          partnerUid={partner.uid}
          currentUid={currentUid}
          partnerName={partner.fullName || "Partner"}
          partnerImage={partner.photos?.[0]}
          callType={activeCallType}
          isIncoming={isIncomingCall}
          onEndCall={handleCallEnd}
          onCallRecord={handleCallRecord}
        />
      )}
      {/* Native Top App Bar */}
      <div className="relative z-30 flex items-center justify-between gap-3 px-3 pt-[calc(0.5rem+env(safe-area-inset-top))] pb-2 shrink-0 bg-surface border-b border-black/5 shadow-xs">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button onClick={onBack} className="p-2 -ml-1 text-primary hover:bg-primary/5 rounded-full shrink-0" aria-label={tc("back")}>
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
          <button
            onClick={() => !isUnavailable && setShowProfile(true)}
            disabled={isUnavailable}
            className="flex items-center gap-3 min-w-0 flex-1 text-left"
          >
            <div className="relative shrink-0">
              <div className="w-10 h-10 rounded-full overflow-hidden bg-gray-100">
                {!isUnavailable && partner.photos[0] ? (
                  <ProfileImage src={partner.photos[0]} alt="" width={40} height={40} className="w-full h-full object-cover" fallbackText={partner.fullName} />
                ) : (
                  <span className="flex h-full w-full items-center justify-center font-bold text-gray-400">{isUnavailable ? <UserX size={16} /> : partner.fullName?.[0] || "?"}</span>
                )}
              </div>
              {isOnline && (
                <span className="absolute -bottom-0.5 -right-0.5 flex h-3.5 w-3.5">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-emerald-500 border-2 border-white" />
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-gray-900 truncate">{partner.fullName}</h3>
              <p className="text-[11px] leading-tight truncate">
                {headerStatus === "typing" && (
                  <span className="text-primary font-medium flex items-center gap-1">
                    {t("typing")}
                    <span className="inline-flex gap-0.5 ml-0.5">
                      <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "0ms" }} />
                      <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "150ms" }} />
                      <span className="w-1 h-1 rounded-full bg-primary animate-typing-dot" style={{ animationDelay: "300ms" }} />
                    </span>
                  </span>
                )}
                {headerStatus === "online" && <span className="text-emerald-600 font-medium">{t("online")}</span>}
                {headerStatus === "lastSeen" && <span className="text-gray-400">{lastSeenText}</span>}
                {headerStatus === "offline" && <span className="text-gray-400">{t("offline")}</span>}
              </p>
            </div>
          </button>
        </div>

        {/* Header Action Buttons */}
        <div className="flex items-center gap-1 shrink-0" ref={partnerMenuRef}>
          {!isUnavailable && (
            <>
              <button
                onClick={() => { setActiveCallType("audio"); setIsIncomingCall(false); }}
                className="p-2 text-gray-500 hover:text-primary rounded-full hover:bg-black/5 transition-colors"
                title={t("voiceCall")}
                aria-label={t("voiceCall")}
              >
                <Phone size={18} />
              </button>
              <button
                onClick={() => { setActiveCallType("video"); setIsIncomingCall(false); }}
                className="p-2 text-gray-500 hover:text-primary rounded-full hover:bg-black/5 transition-colors"
                title={t("videoCall")}
                aria-label={t("videoCall")}
              >
                <Video size={18} />
              </button>
            </>
          )}

          <button
            onClick={() => setSearchOpen((v) => !v)}
            className={`hidden md:flex p-2 rounded-full transition-colors ${
              searchOpen ? "bg-primary text-white" : "text-gray-500 hover:text-gray-700 hover:bg-black/5"
            }`}
            aria-label={t("searchMessages")}
            title={t("searchMessages")}
          >
            <Search size={18} />
          </button>

          <button
            onClick={() => setMediaDrawerOpen(true)}
            className="hidden md:flex p-2 text-gray-500 hover:text-primary rounded-full hover:bg-black/5 transition-colors"
            title={t("sharedMedia")}
            aria-label={t("sharedMedia")}
          >
            <Images size={18} />
          </button>

          {!isUnavailable && (
            <div className="relative z-40">
              <button
                onClick={() => setPartnerMenuOpen((v) => !v)}
                className="p-2 rounded-full text-gray-500 hover:text-gray-700 hover:bg-black/5 transition-colors"
                aria-label={t("options")}
              >
                <MoreVertical size={18} />
              </button>
              <AnimatePresence>
                {partnerMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ duration: 0.12 }}
                    className="absolute right-0 top-full mt-1.5 w-48 bg-white rounded-2xl shadow-2xl overflow-hidden py-1.5 z-50 border border-gray-100 text-left"
                  >
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setSearchOpen(true); }}
                      className="md:hidden w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      <Search size={15} className="shrink-0" /> Search
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setMediaDrawerOpen(true); }}
                      className="md:hidden w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      <Images size={15} className="shrink-0" /> Shared Media
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setShowProfile(true); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      <User size={15} className="shrink-0" /> {t("viewProfile")}
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setDateSafetyOpen(true); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-semibold text-emerald-800 hover:bg-emerald-50 transition-colors"
                    >
                      <CalendarCheck size={15} className="shrink-0" /> {t("planSafeDate")}
                    </button>
                    <button
                      onClick={() => {
                        setPartnerMenuOpen(false);
                        setCompatOpen(true);
                        setCompatLoading(true);
                        setCompatError("");
                        void apiFetch(`/api/connection/compatibility/${encodeURIComponent(match.id)}`)
                          .then(async (res) => {
                            const body = await res.json().catch(() => ({}));
                            if (!res.ok) throw new Error(body.error || tci("loadFailed"));
                            setCompatData(body);
                          })
                          .catch((err) => setCompatError(err instanceof Error ? err.message : tci("loadFailed")))
                          .finally(() => setCompatLoading(false));
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-semibold text-primary hover:bg-primary/5 transition-colors"
                    >
                      <Sparkles size={15} className="shrink-0" /> {tci("chatAction")}
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setConfirmAction("clear"); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-gray-700 hover:bg-gray-50 transition-colors"
                    >
                      <Eraser size={15} className="shrink-0" /> Clear Chat
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setConfirmAction("unmatch"); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-amber-600 hover:bg-amber-50 transition-colors"
                    >
                      <UserX size={15} className="shrink-0" /> {t("unmatch")}
                    </button>
                    <button
                      onClick={() => { setPartnerMenuOpen(false); setConfirmAction("block"); }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium text-rose-500 hover:bg-rose-50 transition-colors"
                    >
                      <Ban size={15} className="shrink-0" /> {t("block")}
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      </div>

      {/* In-Chat Search Bar */}
      {searchOpen && (
        <div className="px-4 py-2 bg-gray-50 flex items-center gap-2 animate-in slide-in-from-top-2 duration-150">
          <Search size={15} className="text-gray-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("searchConversation")}
            className="flex-1 bg-transparent text-xs text-primary focus:outline-none"
            autoFocus
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery("")} className="p-1 text-gray-400 hover:text-primary">
              <X size={13} />
            </button>
          )}
        </div>
      )}

      {/* Messages View */}
      <div className="flex-1 min-h-0 overflow-y-auto bg-surface app-scroll scrollbar-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="px-3.5 sm:px-6 py-4 max-w-3xl mx-auto w-full flex flex-col gap-2.5">
          {/* Match Profile Header at top of conversation */}
          <div className="flex flex-col items-center justify-center pt-4 pb-2 px-4 text-center select-none">
            <div className="relative w-20 h-20 rounded-full bg-primary/5 flex items-center justify-center mb-2.5 overflow-hidden shadow-sm ring-2 ring-primary/10">
              <ProfileImage
                src={partner.photos?.[0]}
                alt=""
                width={80}
                height={80}
                className="w-full h-full rounded-full object-cover"
                fallbackText={partner.fullName}
              />
            </div>
            <h3 className="text-base font-bold text-primary flex items-center gap-1.5">
              {partner.fullName}
              {partner.verified === "verified" && (
                <span className="inline-flex h-4 w-4 items-center justify-center bg-blue-500 rounded-full">
                  <ShieldCheck size={10} className="text-white" strokeWidth={3} />
                </span>
              )}
            </h3>
            <p className="text-xs text-primary-muted mt-0.5 mb-2.5">
              {partner.age ? `${partner.age} • ` : ""}{partner.city || partner.location || "Connected on Meetzo"}
            </p>
            {/* Date divider */}
            <div className="flex items-center gap-2 w-full max-w-md my-1">
              <div className="h-px flex-1 bg-black/5" />
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-primary-muted/70 bg-black/[0.04] px-2.5 py-0.5 rounded-full">
                {matchDateLabel}
              </span>
              <div className="h-px flex-1 bg-black/5" />
            </div>
          </div>

          {/* History unreachable: offer a retry, never an empty-conversation lie */}
          {displayedMessages.length === 0 && historyError && !isPartnerTyping && (
            <div className="flex flex-col items-center py-6 px-4 text-center" role="status">
              <p className="text-sm font-semibold text-gray-900 mb-1">{t("connectionLost")}</p>
              <button
                onClick={() => { setHistoryError(false); refreshHistory(); }}
                className="mt-3 rounded-full border border-primary/20 px-4 py-1.5 text-xs font-semibold text-primary hover:border-primary/40"
              >
                {t("retry")}
              </button>
            </div>
          )}

          {/* If no messages yet, show conversation starters */}
          {displayedMessages.length === 0 && !historyError && !isPartnerTyping && (
            <div className="flex flex-col items-center pt-1 pb-3 px-4 text-center">
              <p className="text-sm font-semibold text-gray-900 mb-1">{t("sayHello")}</p>
              {openersOpen && <div className="mt-3 w-full max-w-md rounded-2xl border border-amber-100 bg-amber-50/70 p-3">
                {openersLoading ? <p className="flex items-center justify-center gap-2 py-3 text-xs text-gray-600"><Loader2 size={14} className="animate-spin" />{tc("loading")}</p> : openersError ? <div className="py-2 text-center"><p role="alert" className="text-xs text-rose-700">{t("actionFailed")}</p><button type="button" onClick={() => void loadSuggestedOpeners()} className="mt-2 rounded-full border bg-white px-3 py-1.5 text-xs font-semibold text-primary">{tc("retry")}</button></div> : <div className="grid gap-2 sm:grid-cols-2">{suggestedOpeners.map((starter) => <button type="button" key={starter.id || starter.text} onClick={() => chooseSuggestedOpener(starter)} className="min-h-10 rounded-xl bg-white px-3 py-2 text-left text-xs font-medium text-gray-700">{starter.text}</button>)}</div>}
                {suggestedOpeners.length > 0 && !openersLoading && <button type="button" onClick={() => void loadSuggestedOpeners(suggestedOpeners.map((starter) => starter.id).filter(Boolean))} className="mt-3 inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-white px-3 text-[10px] font-semibold text-gray-700"><RefreshCw size={12} />{t("refreshOpeners")}</button>}
                <p className="mt-2 text-[10px] text-gray-500">{t("editBeforeSending")}</p>
                <button type="button" onClick={() => setIcebreakerLibraryOpen((value) => !value)} className="mt-2 rounded-full border bg-white px-3 py-1.5 text-[10px] font-semibold text-primary">{t("browseCuratedOpeners")}</button>
                {icebreakerLibraryOpen && <div className="mt-3 text-left"><IcebreakerSheet targetUid={partner.uid} onPick={(text) => { setInput(text); setIcebreakerLibraryOpen(false); setOpenersOpen(false); }} /></div>}
              </div>}
            </div>
          )}

          {displayedMessages.map((msg) => {
            const isMine = msg.senderUid === currentUid;
            if (msg.deletedBy?.includes(currentUid)) return null;
            const text = msg.content;
            const time = new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            const image = text ? parseImagePayload(text) : null;
            const audio = !image && text ? parseAudioPayload(text) : null;
            const callRecord = !image && !audio && text ? parseCallRecordPayload(text) : null;
            const failed = isMine && msg.status === "failed";
            const perMessageReactions = reactions[msg.id];

            return (
              <motion.div
                key={msg.id}
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 28 }}
                className={`flex items-center group ${isMine ? "justify-end" : "justify-start"}`}
              >
                {/* 3-dot menu on hover (PC) */}
                <button
                  type="button"
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    setActionAnchor({ x: isMine ? r.left : r.right, y: r.bottom });
                    setActionMessage(msg);
                  }}
                  className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-gray-400 hover:text-gray-700 hover:bg-gray-200/70 transition-all ${isMine ? "order-2 ml-1" : "order-1 mr-1"} opacity-0 group-hover:opacity-100 focus:opacity-100 max-md:hidden`}
                  aria-label={t("options")}
                >
                  <MoreVertical size={15} />
                </button>
                <div className={`relative max-w-[82%] sm:max-w-[70%] ${failed ? "mr-6" : ""} ${isMine ? "order-1" : "order-2"}`}>
                  {image ? (
                    <div
                      onPointerDown={(e) => {
                        longPressTimerRef.current = setTimeout(() => {
                          longPressTimerRef.current = null;
                          if (e.pointerType !== "mouse") {
                            navigator.vibrate?.(10);
                            setActionAnchor({ x: e.clientX, y: e.clientY });
                            setActionMessage(msg);
                          }
                        }, 450);
                      }}
                      onPointerUp={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                      onPointerCancel={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                      onContextMenu={(e) => e.preventDefault()}

                      className={`select-none overflow-hidden rounded-[20px] shadow-sm border ${
                        isMine
                          ? "border-primary/20 bg-primary/5 rounded-br-[4px]"
                          : "border-black/[0.06] bg-white rounded-bl-[4px]"
                      } max-w-[270px] xs:max-w-[300px]`}
                    >
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullScreenImage({
                            url: image.url,
                            caption: image.caption,
                            senderName: isMine ? t("you") : partner.fullName,
                            timestamp: msg.timestamp,
                          });
                        }}
                        className="relative cursor-pointer group/img block overflow-hidden bg-black/5"
                        title={t("clickToView")}
                      >
                        <ProfileImage
                          src={image.url}
                          alt=""
                          width={480}
                          height={360}
                          className="w-full max-h-[360px] object-cover block group-hover/img:scale-[1.02] transition-transform duration-200"
                          unoptimized
                        />

                        {/* Telegram/WhatsApp-style floating timestamp badge when no caption */}
                        {!image.caption && (
                          <div className="absolute bottom-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-xs text-white text-[10.5px] font-medium shadow-xs pointer-events-none">
                            {msg.edited && <span className="italic">{t("edited")}</span>}
                            <span>{time}</span>
                            {isMine && <StatusTicks status={msg.status} read={msg.read} />}
                          </div>
                        )}

                        <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-colors flex items-center justify-center pointer-events-none">
                          <div className="opacity-0 group-hover/img:opacity-100 transition-opacity bg-black/60 text-white rounded-full p-2 backdrop-blur-xs shadow-lg">
                            <Maximize2 size={16} />
                          </div>
                        </div>
                      </div>

                      {/* Caption section if present */}
                      {image.caption && (
                        <div className="px-3 py-2 flex items-end justify-between gap-2">
                          <p className="min-w-0 flex-1 text-[13.5px] leading-snug whitespace-pre-wrap break-words text-gray-900">
                            {image.caption}
                          </p>
                          <div className={`shrink-0 flex items-center gap-1 self-end text-[10px] select-none translate-y-0.5 ${isMine ? "text-primary/70" : "text-gray-400"}`}>
                            {msg.edited && <span className="italic">{t("edited")}</span>}
                            <span>{time}</span>
                            {isMine && <StatusTicks status={msg.status} read={msg.read} lightBg />}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Text, Audio, or Call Record Bubble */
                    <div
                      onPointerDown={(e) => {
                        longPressTimerRef.current = setTimeout(() => {
                          longPressTimerRef.current = null;
                          if (e.pointerType !== "mouse") {
                            navigator.vibrate?.(10);
                            setActionAnchor({ x: e.clientX, y: e.clientY });
                            setActionMessage(msg);
                          }
                        }, 450);
                      }}
                      onPointerUp={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                      onPointerCancel={() => { if (longPressTimerRef.current) { clearTimeout(longPressTimerRef.current); longPressTimerRef.current = null; } }}
                      onContextMenu={(e) => e.preventDefault()}

                      className={`select-none px-3.5 py-2 shadow-xs ${
                        isMine
                          ? "bg-[#18181B] text-white rounded-[18px] rounded-br-[4px]"
                          : "bg-[#F4F4F6] text-[#09090B] border border-black/[0.04] rounded-[18px] rounded-bl-[4px]"
                      }`}
                    >
                      {/* Reply quote banner */}
                      {msg.replyTo && (() => {
                        const target = messages.find((m) => m.id === msg.replyTo);
                        const targetText = target ? target.content : null;
                        const isTargetImage = targetText ? !!parseImagePayload(targetText) : false;
                        const isTargetAudio = targetText ? !!parseAudioPayload(targetText) : false;
                        if (!target) return null;
                        return (
                          <div className={`mb-1.5 -mx-1.5 -mt-1 px-2.5 py-1.5 rounded-t-[14px] text-[11.5px] leading-snug border-l-2 ${
                            isMine ? "bg-white/10 text-white/90 border-white/60" : "bg-black/[0.04] text-gray-600 border-primary"
                          }`}>
                            <span className="font-semibold block text-[10.5px] opacity-80">
                              {target.senderUid === currentUid ? t("you") : partner.fullName}
                            </span>
                            <span className="line-clamp-1">
                              {isTargetImage ? t("photo") : isTargetAudio ? t("audio") : (formatMessagePreview(targetText) || t("messageUnavailable"))}
                            </span>
                          </div>
                        );
                      })()}

                      {/* Content: Audio, CallRecord, or Text */}
                      {audio ? (
                        <div className="flex items-center gap-2 py-0.5 min-w-[200px] max-w-full">
                          <audio controls preload="metadata" src={audio.url} className="h-9 w-48 max-w-[50vw]" />
                          <span className={`text-[10px] font-semibold whitespace-nowrap ${isMine ? "text-white/70" : "text-gray-400"}`}>
                            {formatDuration(audio.duration)}
                          </span>
                          {chatTools.transcription && <button type="button" disabled={transcribingId === msg.id} onClick={() => void transcribeVoiceNote(msg.id, audio)} className={`rounded-full p-2 ${isMine ? "text-white/80" : "text-gray-500"}`} title={t("transcribeVoiceNote")} aria-label={t("transcribeVoiceNote")}>{transcribingId === msg.id ? <Loader2 size={14} className="animate-spin" /> : <Languages size={14} />}</button>}
                        </div>
                      ) : callRecord ? (
                        <div className={`flex items-center gap-3 py-1 min-w-[140px] ${isMine ? "text-white" : "text-gray-800"}`}>
                          <div className={`flex items-center justify-center w-9 h-9 rounded-full ${isMine ? "bg-white/20" : "bg-gray-200"}`}>
                            {callRecord.callType === "video" ? <Video size={16} /> : <PhoneCall size={16} />}
                          </div>
                          <div className="flex flex-col">
                            <span className="text-[13px] font-semibold">
                              {callRecord.callType === "video" ? t("videoCall") : t("voiceCall")}
                            </span>
                            <span className={`text-[10.5px] ${isMine ? "text-white/80" : "text-gray-500"}`}>
                              {callRecord.status === "completed"
                                ? formatDuration(callRecord.duration)
                                : callRecord.status === "missed" ? t("missed") : t("declined")}
                            </span>
                          </div>
                        </div>
                      ) : (
                        /* Plain Text with Inline / Bottom-Aligned Timestamp */
                        <div className="flex items-end justify-between gap-3 min-w-0">
                          <p className="min-w-0 flex-1 text-[14px] leading-[1.38] whitespace-pre-wrap break-words select-text">
                            {text}
                          </p>
                          <div className={`shrink-0 flex items-center gap-1 self-end text-[10px] select-none translate-y-0.5 ${
                            isMine ? "text-white/60" : "text-gray-400"
                          }`}>
                            {msg.edited && <span className="italic">{t("edited")}</span>}
                            <span>{time}</span>
                            {isMine && <StatusTicks status={msg.status} read={msg.read} />}
                          </div>
                        </div>
                      )}

                      {audio && transcripts[msg.id] && <p className={`mt-2 whitespace-pre-wrap border-t pt-2 text-xs ${isMine ? "border-white/15 text-white/80" : "border-black/10 text-gray-600"}`}>{transcripts[msg.id]}</p>}
                      {!image && !audio && !callRecord && chatTools.translation && <button type="button" disabled={translatingId === msg.id} onClick={() => void translateMessage(msg.id, text)} className={`mt-2 inline-flex items-center gap-1 text-[10px] font-semibold ${isMine ? "text-white/70" : "text-primary/70"}`}><Languages size={12} />{translatingId === msg.id ? "Translating…" : translatedMessages[msg.id] ? "Translate again" : "Translate"}</button>}
                      {!image && !audio && !callRecord && translatedMessages[msg.id] && <p className={`mt-2 whitespace-pre-wrap break-words border-t pt-2 text-xs ${isMine ? "border-white/15 text-white/80" : "border-black/10 text-gray-600"}`}>{translatedMessages[msg.id]}</p>}

                      {/* For audio and call records, show timestamp below if not plain text */}
                      {(audio || callRecord) && (
                        <div className={`flex items-center justify-end gap-1 mt-0.5 text-[10px] ${isMine ? "text-white/60" : "text-gray-400"}`}>
                          {msg.edited && <span className="italic">{t("edited")}</span>}
                          <span>{time}</span>
                          {isMine && <StatusTicks status={msg.status} read={msg.read} />}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Message Reactions Badge */}
                  {perMessageReactions && Object.keys(perMessageReactions).length > 0 && (() => {
                    const grouped = new Map<string, string[]>();
                    for (const [uid, emoji] of Object.entries(perMessageReactions)) {
                      const list = grouped.get(emoji) || [];
                      list.push(uid);
                      grouped.set(emoji, list);
                    }
                    return (
                      <div className={`flex flex-wrap gap-1 mt-1 ${isMine ? "justify-end" : "justify-start"}`}>
                        {[...grouped.entries()].map(([emoji, uids]) => (
                          <button
                            key={emoji}
                            onClick={() => toggleReaction(msg.id, emoji)}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs shadow-xs ${
                              uids.includes(currentUid) ? "bg-primary/10" : "bg-white"
                            }`}
                            title={uids.includes(currentUid) ? t("you") : partner.fullName}
                          >
                            <span>{emoji}</span>
                            {uids.length > 1 && <span className="text-gray-500 text-[10px]">{uids.length}</span>}
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                  {failed && (
                    <button
                      onClick={() => retryMessage(msg.id)}
                      title={t("retry")}
                      className="absolute -right-7 top-1/2 -translate-y-1/2 flex h-6 w-6 items-center justify-center rounded-full bg-rose-100 text-rose-500 hover:bg-rose-200 transition-colors"
                      aria-label={t("retry")}
                    >
                      <AlertCircle size={13} />
                    </button>
                  )}
                </div>
              </motion.div>
            );
          })}

          {isPartnerTyping && (
            <motion.div
              initial={{ opacity: 0, y: 6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.95 }}
              transition={{ duration: 0.15 }}
              className="flex items-center gap-2 justify-start py-1"
            >
              <div className="w-6 h-6 rounded-full overflow-hidden shrink-0 border border-primary/20 bg-gray-100">
                <ProfileImage src={partner.photos[0]} alt={partner.fullName} width={24} height={24} className="w-full h-full object-cover" fallbackText={partner.fullName} />
              </div>
              <div className="bg-[#F4F4F6] border border-black/[0.04] px-3 py-2 rounded-[18px] rounded-bl-[4px] flex items-center gap-2 shadow-xs">
                <span className="text-[11px] font-medium text-gray-500">{partner.fullName.split(" ")[0]} is typing</span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "0ms" }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "150ms" }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-primary animate-bounce" style={{ animationDelay: "300ms" }} />
                </span>
              </div>
            </motion.div>
          )}
          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Message Input Bar — sits flush on the Android gesture/nav area.
          Only ONE safe-area padding lives here (plus the native window
          inset), so no doubled gap appears below the input. */}
      <div
        className="shrink-0 overflow-x-clip bg-surface border-t border-black/5 px-2.5 sm:px-3 pt-2 pb-[calc(6px+env(safe-area-inset-bottom,0px))]"
      >
        {isUnavailable ? (
          <p className="text-center text-xs text-gray-400 py-2">{t("userUnavailableHint")}</p>
        ) : (
          <div className="max-w-3xl mx-auto w-full min-w-0">
            {/* Reply bar (Telegram-style) */}
            <AnimatePresence>
              {replyTo && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="mb-2 flex items-center gap-2 bg-primary/5 rounded-2xl px-3 py-2"
                >
                  <Reply size={14} className="text-primary shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className="text-[11px] text-primary font-semibold block truncate">
                      {t("replyingTo", { name: replyTo.senderUid === currentUid ? t("you") : partner.fullName })}
                    </span>
                    <span className="text-xs text-gray-500 block truncate">
                      {(() => {
                        const replyText = replyTo.content;
                        if (!replyText) return t("messageUnavailable");
                        return parseImagePayload(replyText) ? t("photo") : parseAudioPayload(replyText) ? t("audio") : formatMessagePreview(replyText) || replyText.slice(0, 80);
                      })()}
                    </span>
                  </div>
                  <button onClick={() => setReplyTo(null)} className="text-gray-400 hover:text-gray-600 shrink-0" aria-label={tc("cancel")}>
                    <X size={16} />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            {/* Edit bar */}
            <AnimatePresence>
              {editingMessageId && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="mb-2 flex items-center gap-2 bg-primary/5 rounded-2xl px-3 py-2"
                >
                  <Pencil size={14} className="text-primary shrink-0" />
                  <span className="text-xs text-primary font-medium shrink-0">{t("editingMessage")}</span>
                  <input
                    autoFocus
                    type="text"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveEdit(); } if (e.key === "Escape") { setEditingMessageId(null); setEditText(""); } }}
                    className="flex-1 min-w-0 bg-transparent text-sm text-gray-900 outline-none"
                  />
                  <button onClick={() => { setEditingMessageId(null); setEditText(""); }} className="text-gray-400 hover:text-gray-600 shrink-0" aria-label={tc("cancel")}>
                    <X size={16} />
                  </button>
                  <button onClick={saveEdit} disabled={!editText.trim()} className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full bg-primary text-white text-xs font-semibold disabled:opacity-40 hover:bg-primary/90 transition-colors">
                    <Check size={12} /> {tc("save")}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={toggleOpeners} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 text-[11px] font-semibold text-amber-900">{openersLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{t("suggestOpeners")}</button>
                {chatTools.scheduled && <button type="button" onClick={() => setScheduleOpen((value) => !value)} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold"><CalendarDays size={14} />{t("scheduleMessage")}</button>}
                {scheduledMessages.length > 0 && <span className="inline-flex items-center gap-1 text-[10px] text-gray-500"><Clock size={12} />{t("pendingCount", { count: scheduledMessages.length })}</span>}
              </div>
              {chatTools.translation && <label className="flex items-center gap-1 text-[10px] text-gray-500"><Languages size={13} /><select value={translationTarget} onChange={(e) => setTranslationTarget(e.target.value)} className="min-h-8 rounded-lg border bg-white px-2 text-[11px]"><option value="en">English</option><option value="hi">Hindi</option><option value="bn">Bengali</option><option value="es">Spanish</option><option value="fr">French</option><option value="ar">Arabic</option></select></label>}
            </div>
            {openersOpen && displayedMessages.length > 0 && <div className="mb-2 rounded-2xl border border-amber-100 bg-amber-50/70 p-3">{openersLoading ? <p className="flex items-center justify-center gap-2 py-3 text-xs text-gray-600"><Loader2 size={14} className="animate-spin" />{tc("loading")}</p> : openersError ? <div className="py-2 text-center"><p role="alert" className="text-xs text-rose-700">{t("actionFailed")}</p><button type="button" onClick={() => void loadSuggestedOpeners()} className="mt-2 rounded-full border bg-white px-3 py-1.5 text-xs font-semibold text-primary">{tc("retry")}</button></div> : <div className="grid gap-2 sm:grid-cols-2">{suggestedOpeners.map((starter) => <button type="button" key={starter.id || starter.text} onClick={() => chooseSuggestedOpener(starter)} className="min-h-10 rounded-xl bg-white px-3 py-2 text-left text-xs font-medium text-gray-700">{starter.text}</button>)}</div>}{suggestedOpeners.length > 0 && !openersLoading && <button type="button" onClick={() => void loadSuggestedOpeners(suggestedOpeners.map((starter) => starter.id).filter(Boolean))} className="mt-3 inline-flex min-h-8 items-center gap-1.5 rounded-full border bg-white px-3 text-[10px] font-semibold text-gray-700"><RefreshCw size={12} />{t("refreshOpeners")}</button>}<p className="mt-2 text-[10px] text-gray-500">{t("editBeforeSending")}</p><button type="button" onClick={() => setIcebreakerLibraryOpen((value) => !value)} className="mt-2 rounded-full border bg-white px-3 py-1.5 text-[10px] font-semibold text-primary">{t("browseCuratedOpeners")}</button>{icebreakerLibraryOpen && <div className="mt-3 text-left"><IcebreakerSheet targetUid={partner.uid} onPick={(text) => { setInput(text); setIcebreakerLibraryOpen(false); setOpenersOpen(false); }} /></div>}</div>}
            {scheduleOpen && chatTools.scheduled && <div className="mb-2 grid gap-2 rounded-2xl border bg-white p-3 sm:grid-cols-[1fr_auto]"><label className="text-[10px] font-semibold text-gray-500">{t("deliverAt")}<input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className="mt-1 min-h-10 w-full rounded-xl border px-3 text-xs text-gray-900" /></label><button type="button" disabled={scheduleBusy || !input.trim()} onClick={() => void scheduleCurrentMessage()} className="self-end rounded-full bg-gray-900 px-4 py-3 text-xs font-bold text-white disabled:opacity-40">{scheduleBusy ? <Loader2 size={14} className="animate-spin" /> : t("schedulePlaintext")}</button><p className="sm:col-span-2 text-[10px] leading-relaxed text-gray-500">{t("schedulePlaintextNote")}</p></div>}
            {scheduledMessages.length > 0 && <div className="mb-2 space-y-2">{scheduledMessages.slice(0, 5).map((item) => <div key={item.id} className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 py-2"><span className="min-w-0 truncate text-[10px] text-gray-600">{new Date(item.deliver_at).toLocaleString()} · {item.content}</span><button type="button" disabled={scheduleBusy} onClick={() => void cancelScheduledMessage(item.id)} className="shrink-0 rounded-full border bg-white px-2 py-1 text-[10px] font-semibold text-rose-700">{t("cancelScheduled")}</button></div>)}</div>}
            {actionError && <p role="alert" className="mb-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-800">{actionError}</p>}
            <div className="flex items-end gap-1.5 sm:gap-2 w-full min-w-0">
              <input
                id="chat-image-file-input"
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleImageSelect}
                className="sr-only"
                disabled={uploadingImage}
              />
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={uploadingImage}
                className="shrink-0 w-9 h-9 flex items-center justify-center text-gray-400 hover:text-primary rounded-full hover:bg-gray-100 transition-colors disabled:pointer-events-none disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={t("sendImage")}
                title={t("sendPhoto")}
              >
                {uploadingImage ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={18} aria-hidden="true" />}
              </button>

              <div className="flex-1 min-w-0 flex items-center bg-[#F4F4F6] focus-within:bg-white focus-within:ring-2 focus-within:ring-primary/20 rounded-full px-3 sm:px-4 py-2 border border-black/[0.04] transition-all">
                <input
                  type="text"
                  value={input}
                  onChange={handleInputChange}
                  onFocus={() => {
                    setTimeout(() => {
                      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
                    }, 120);
                  }}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                  placeholder={
                    isRecordingAudio
                      ? `${t("recordingVoiceNote")} (${formatDuration(recordingSeconds)} / ${formatDuration(MAX_VOICE_SECONDS)})`
                      : uploadingAudio
                        ? t("uploadingVoiceNote")
                        : recordingError
                          ? recordingError
                          : t("typeMessage")
                  }
                  className={`flex-1 min-w-0 w-full bg-transparent text-sm placeholder-gray-400 outline-none ${
                    isRecordingAudio ? "text-rose-500 font-semibold animate-pulse" : "text-gray-900"
                  }`}
                  disabled={isRecordingAudio || uploadingAudio}
                />
              </div>

              {isRecordingAudio ? (
                <>
                  <button
                    onClick={() => stopRecording(false)}
                    className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full bg-gray-200 text-gray-500 hover:bg-gray-300 transition-all"
                    title={t("cancelRecording")}
                    aria-label={t("cancelRecording")}
                  >
                    <X size={16} />
                  </button>
                  <button
                    onClick={() => stopRecording(true)}
                    disabled={uploadingAudio}
                    className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full bg-rose-500 text-white hover:bg-rose-600 transition-all animate-bounce shadow-md disabled:opacity-50 disabled:animate-none"
                    title={t("sendVoiceNote")}
                    aria-label={t("sendVoiceNote")}
                  >
                    {uploadingAudio ? <Loader2 size={16} className="animate-spin" /> : <MicOff size={16} />}
                  </button>
                </>
              ) : (
                <button
                  onClick={() => void handleMicClick()}
                  disabled={uploadingAudio}
                  className="shrink-0 w-9 h-9 flex items-center justify-center rounded-full text-gray-400 hover:text-primary hover:bg-gray-100 transition-all disabled:opacity-30 cursor-pointer"
                  title={t("recordVoiceNote")}
                  aria-label={t("recordVoiceNote")}
                >
                  {uploadingAudio ? <Loader2 size={18} className="animate-spin" /> : <Mic size={18} />}
                </button>
              )}

              <button
                onClick={editingMessageId ? saveEdit : handleSend}
                disabled={editingMessageId ? !editText.trim() : !input.trim()}
                className="shrink-0 w-9 h-9 flex items-center justify-center bg-primary text-white rounded-full transition-all disabled:opacity-30 hover:bg-primary/90 active:scale-95 shadow-md"
                aria-label={t("send")}
              >
                <Send size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Microphone Permission Modal */}
      <AnimatePresence>
        {showMicPermissionModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.92, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.92, y: 16, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-xs overflow-hidden text-center p-6"
            >
              <div className="relative w-16 h-16 rounded-full bg-rose-50 flex items-center justify-center mx-auto mb-4 text-rose-500">
                <span className="absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-25 animate-ping" />
                <Mic size={28} className="relative z-10" />
              </div>

              {!micPermissionBlocked ? (
                <>
                  <h3 className="text-base font-bold text-gray-900 mb-1.5">
                    {t("micPermissionTitle")}
                  </h3>
                  <p className="text-xs text-gray-500 mb-6 leading-relaxed">
                    {t("micPermissionBody", { name: partner.fullName })}
                  </p>
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => void requestMicAndStartRecording()}
                      disabled={isRequestingMic}
                      className="w-full py-3 text-xs font-bold text-white bg-rose-500 hover:bg-rose-600 rounded-xl transition-all shadow-md shadow-rose-500/20 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isRequestingMic ? <Loader2 size={15} className="animate-spin" /> : <Mic size={15} />}
                      <span>{t("allowMic")}</span>
                    </button>
                    <button
                      onClick={() => setShowMicPermissionModal(false)}
                      className="w-full py-2.5 text-xs font-semibold text-gray-500 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer"
                    >
                      {t("notNow")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-base font-bold text-gray-900 mb-1.5">
                    {t("micBlockedTitle")}
                  </h3>
                  <div className="text-left bg-gray-50 rounded-2xl p-3.5 mb-5 border border-gray-100 text-[11px] text-gray-600 space-y-1.5">
                    <p className="font-semibold text-gray-800">{t("micInstructions")}</p>
                    <p>1. {t("micStep1")}</p>
                    <p>2. {t("micStep2")}</p>
                    <p>3. {t("micStep3")}</p>
                  </div>
                  <div className="flex flex-col gap-2">
                    <button
                      onClick={() => void requestMicAndStartRecording()}
                      disabled={isRequestingMic}
                      className="w-full py-3 text-xs font-bold text-white bg-primary hover:bg-primary/90 rounded-xl transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      {isRequestingMic ? <Loader2 size={15} className="animate-spin" /> : <Mic size={15} />}
                      <span>{tc("retry")}</span>
                    </button>
                    <button
                      onClick={() => setShowMicPermissionModal(false)}
                      className="w-full py-2.5 text-xs font-semibold text-gray-500 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl transition-colors cursor-pointer"
                    >
                      {tc("close")}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Clear Chat Confirmation Modal */}
      {confirmAction === "clear" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl p-6 max-w-xs w-full shadow-2xl text-center">
            <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-500 flex items-center justify-center mx-auto mb-3">
              <Eraser size={24} />
            </div>
            <h3 className="text-sm font-bold text-primary mb-1">{t("clearChatHistory")}</h3>
            <p className="text-xs text-primary-muted mb-5 leading-relaxed">
              {t("clearChatBody", { name: partner.fullName })}
            </p>
            <div className="flex gap-2">
              <button onClick={() => setConfirmAction(null)} className="flex-1 py-2.5 text-xs font-semibold text-primary bg-gray-100 rounded-xl hover:bg-gray-200 transition-colors">
                {tc("cancel")}
              </button>
              <button onClick={handleClearHistory} className="flex-1 py-2.5 text-xs font-semibold text-white bg-rose-500 rounded-xl hover:bg-rose-600 transition-colors">
                {t("clear")}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Image preview */}
      <AnimatePresence>
        {pendingImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          >
            <motion.div
              initial={{ scale: 0.95, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 16, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                <h3 className="text-sm font-semibold text-gray-900">{t("sendImage")}</h3>
                <button onClick={releasePendingImage} className="text-gray-400 hover:text-gray-600" aria-label={tc("cancel")}>
                  <X size={18} />
                </button>
              </div>
              <div className="p-4">
                <div className="rounded-2xl overflow-hidden bg-gray-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pendingImage.previewUrl} alt="" className="w-full max-h-72 object-contain" />
                </div>
                <input
                  type="text"
                  value={pendingImage.caption}
                  onChange={(e) => setPendingImage((prev) => (prev ? { ...prev, caption: e.target.value } : prev))}
                  placeholder={t("captionPlaceholder")}
                  className="mt-3 w-full bg-gray-100 rounded-full px-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 outline-none focus:ring-2 focus:ring-primary/20"
                />
                {imageError && (
                  <p className="mt-2 px-2 text-xs font-medium text-rose-600 flex items-center gap-1.5">
                    <AlertCircle size={13} className="shrink-0" />
                    {imageError}
                  </p>
                )}
              </div>
              <div className="flex gap-2 px-4 pb-4">
                <button
                  onClick={releasePendingImage}
                  className="flex-1 py-2.5 rounded-full text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                >
                  {tc("cancel")}
                </button>
                <button
                  onClick={handleConfirmImage}
                  disabled={uploadingImage}
                  className="flex-1 py-2.5 rounded-full text-sm font-semibold text-white bg-primary hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {uploadingImage ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                  {t("send")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {deleteTarget && <ConfirmDialog title={deleteTarget.everyone ? t("unsend") : t("deleteForMe")} confirmLabel={deleteTarget.everyone ? t("unsend") : t("deleteForMe")} cancelLabel={tc("cancel")} onClose={() => setDeleteTarget(null)} onConfirm={() => deleteTarget.everyone ? doUnsend(deleteTarget.message) : doDeleteForMe(deleteTarget.message)} />}
      {/* Message actions popup with Reaction Strip */}
      <AnimatePresence>
        {actionMessage && actionAnchor && (() => {
          const text = actionMessage.content;
          const isMine = actionMessage.senderUid === currentUid;
          const isImage = text ? !!parseImagePayload(text) : false;
          const isAudio = text ? !!parseAudioPayload(text) : false;
          const isMedia = isImage || isAudio;
          const canEdit = isMine && !isMedia && actionMessage.status !== "failed";
          const canUnsend = isMine && actionMessage.status !== "failed";
          const actions: { key: string; icon: typeof Copy; label: string; danger?: boolean; run: () => void }[] = [];
          if (text && !isMedia) actions.push({ key: "copy", icon: Copy, label: t("copy"), run: () => void handleCopyMessage(text) });
          actions.push({ key: "reply", icon: Reply, label: t("reply"), run: () => { setReplyTo(actionMessage); close(); } });
          if (canEdit) actions.push({ key: "edit", icon: Pencil, label: t("edit"), run: () => startEdit(actionMessage) });
          if (canUnsend) actions.push({ key: "unsend", icon: Trash2, label: t("unsend"), danger: true, run: () => { setDeleteTarget({ message: actionMessage, everyone: true }); close(); } });
          actions.push({ key: "deleteForMe", icon: EyeOff, label: t("deleteForMe"), danger: true, run: () => { setDeleteTarget({ message: actionMessage, everyone: false }); close(); } });
          if (!isMine && actionMessage.status !== "failed") {
            actions.push({ key: "report", icon: Flag, label: t("reportMessage"), danger: true, run: () => { setReportTarget(actionMessage); close(); setReportReason(""); setConfirmAction("report"); } });
          }
          const close = () => { setActionMessage(null); setActionAnchor(null); };
          const MENU_W = 190;
          const MENU_H = 44 * actions.length + 54;
          const left = Math.max(8, Math.min(actionAnchor.x - (isMine ? MENU_W : 0), window.innerWidth - MENU_W - 8));
          const top = actionAnchor.y + 8 > window.innerHeight - MENU_H - 8
            ? Math.max(8, actionAnchor.y - MENU_H - 8)
            : actionAnchor.y + 8;
          return (
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.92, y: -4 }}
              transition={{ duration: 0.12 }}
              style={{ left, top }}
              ref={actionMenuRef}
              className="fixed z-[60] w-48 bg-white rounded-2xl shadow-2xl overflow-hidden py-1"
            >
              {/* Emoji Reactions Bar */}
              <div className="flex items-center justify-around px-2 py-1.5 border-b border-gray-100 bg-gray-50/70">
                {EMOJI_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => toggleReaction(actionMessage.id, emoji)}
                    className="text-base hover:scale-125 transition-transform p-1"
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              {actions.map((action) => (
                <button
                  key={action.key}
                  onClick={() => { close(); action.run(); }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-[13px] font-medium transition-colors ${
                    action.danger ? "text-rose-500 hover:bg-rose-50" : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <action.icon size={15} className="shrink-0" />
                  {action.label}
                </button>
              ))}
            </motion.div>
          );
        })()}
      </AnimatePresence>

      {/* Shared Media Gallery Modal */}
      <AnimatePresence>
        {mediaDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMediaDrawerOpen(false)}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 350, damping: 32 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full h-full sm:h-[88vh] sm:max-w-md bg-white flex flex-col pt-[calc(10px+env(safe-area-inset-top,0px))] pb-[calc(12px+env(safe-area-inset-bottom,0px))] sm:rounded-3xl overflow-hidden shadow-2xl"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-white shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setMediaDrawerOpen(false)}
                    className="p-1.5 -ml-1 text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
                    aria-label={tc("back")}
                  >
                    <ArrowLeft size={20} />
                  </button>
                  <div>
                    <h3 className="text-base font-bold text-gray-900 leading-tight">{t("sharedPhotos")}</h3>
                    <p className="text-[11px] text-gray-500 font-medium">
                      {t("photosCount", { count: sharedMedia.length })}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setMediaDrawerOpen(false)}
                  className="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-full transition-colors"
                  aria-label={tc("close")}
                >
                  <X size={18} />
                </button>
              </div>

              {/* Photos Content */}
              <div className="flex-1 overflow-y-auto p-2 sm:p-3 app-scroll">
                {sharedMedia.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-28 text-center text-gray-400">
                    <div className="w-14 h-14 rounded-full bg-gray-100 flex items-center justify-center mb-3">
                      <Images size={26} className="text-gray-400" />
                    </div>
                    <p className="text-sm font-semibold text-gray-700">{t("noPhotosShared")}</p>
                    <p className="text-xs text-gray-400 mt-1 max-w-xs">{t("noPhotosSharedDesc")}</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                    {sharedMedia.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          const text = messages.find((x) => x.id === m.id)?.content;
                          const img = text ? parseImagePayload(text) : null;
                          const msg = messages.find((x) => x.id === m.id);
                          const isMine = msg?.senderUid === currentUid;
                          setFullScreenImage({
                            url: m.url,
                            caption: img?.caption,
                            senderName: isMine ? t("you") : partner.fullName,
                            timestamp: m.timestamp,
                          });
                        }}
                        className="group relative aspect-square rounded-xl overflow-hidden bg-gray-100 cursor-pointer text-left focus:outline-none focus:ring-2 focus:ring-primary shadow-xs"
                        title={t("viewPhoto")}
                      >
                        <ProfileImage src={m.url} alt="" width={200} height={200} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200" />
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/25 transition-colors flex items-center justify-center pointer-events-none">
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-black/60 text-white rounded-full p-1.5 backdrop-blur-xs shadow-md">
                            <Maximize2 size={13} />
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Confirm dialogs: unmatch / block / report message (clear has its
          own modal above so it never triggers the unmatch/block popup) */}
      <AnimatePresence>
        {confirmAction && confirmAction !== "clear" && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
            onClick={() => setConfirmAction(null)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 16, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.95, y: 16, opacity: 0 }}
              transition={{ type: "spring", stiffness: 320, damping: 30 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden"
            >
              {confirmAction === "report" ? (
                <>
                  <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-900">{t("reportMessage")}</h3>
                    <button onClick={() => setConfirmAction(null)} className="text-gray-400 hover:text-gray-600" aria-label={tc("cancel")}>
                      <X size={18} />
                    </button>
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-gray-500 mb-3">{t("reportMessageHint")}</p>
                    <div className="flex flex-wrap gap-2">
                      {(["fakeProfile", "inappropriatePhotos", "harassment", "scam", "underage", "other"] as const).map((reason) => (
                        <button
                          key={reason}
                          onClick={() => setReportReason(reason)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-all ${reportReason === reason ? "border-rose-500 bg-rose-50 text-rose-600" : "border-primary/15 text-gray-500 hover:border-primary/40"}`}
                        >
                          {t(`reportReason.${reason}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2 px-4 pb-4">
                    <button
                      onClick={() => setConfirmAction(null)}
                      className="flex-1 py-2.5 rounded-full text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                    >
                      {tc("cancel")}
                    </button>
                    <button
                      onClick={() => void doReportMessage()}
                      disabled={!reportReason}
                      className="flex-1 py-2.5 rounded-full text-sm font-semibold text-white bg-rose-500 hover:bg-rose-600 transition-colors disabled:opacity-40"
                    >
                      {t("submitReport")}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="p-5 text-center">
                    <div className={`w-14 h-14 mx-auto rounded-full flex items-center justify-center mb-3 ${confirmAction === "block" ? "bg-rose-50 text-rose-500" : "bg-amber-50 text-amber-500"}`}>
                      {confirmAction === "block" ? <Ban size={24} /> : <UserX size={24} />}
                    </div>
                    <h3 className="text-base font-bold text-gray-900">
                      {confirmAction === "block" ? t("blockTitle") : t("unmatchTitle")}
                    </h3>
                    <p className="text-sm text-gray-500 mt-1.5">
                      {confirmAction === "block" ? t("blockHint") : t("unmatchHint")}
                    </p>
                  </div>
                  <div className="flex gap-2 px-4 pb-4">
                    <button
                      onClick={() => setConfirmAction(null)}
                      className="flex-1 py-2.5 rounded-full text-sm font-medium text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors"
                    >
                      {tc("cancel")}
                    </button>
                    <button
                      onClick={() => (confirmAction === "block" ? void doBlock() : void doUnmatch())}
                      className={`flex-1 py-2.5 rounded-full text-sm font-semibold text-white transition-colors ${confirmAction === "block" ? "bg-rose-500 hover:bg-rose-600" : "bg-amber-500 hover:bg-amber-600"}`}
                    >
                      {confirmAction === "block" ? t("block") : t("unmatch")}
                    </button>
                  </div>
                </>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Screen Image Lightbox Modal */}
      <AnimatePresence>
        {fullScreenImage && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
             className="fixed inset-0 z-[100] flex min-h-0 flex-col justify-between bg-black/95 backdrop-blur-md select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
            onClick={() => setFullScreenImage(null)}
          >
            {/* Top Controls Bar */}
            <div
              className="flex min-w-0 items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 via-black/40 to-transparent z-10 text-white"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => setFullScreenImage(null)}
                  className="p-2 rounded-full text-gray-300 hover:text-white hover:bg-white/10 transition-colors md:hidden shrink-0"
                  aria-label={tc("back")}
                >
                  <ArrowLeft size={20} />
                </button>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {fullScreenImage.senderName || t("photo")}
                  </p>
                  {fullScreenImage.timestamp && (
                    <p className="text-[11px] text-gray-400">
                      {new Date(fullScreenImage.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      {" • "}
                      {new Date(fullScreenImage.timestamp).toLocaleDateString([], { month: "short", day: "numeric" })}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/^https?:\/\//i.test(fullScreenImage.url) && (
                <a
                  href={fullScreenImage.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="p-2.5 rounded-full text-gray-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                  title={t("openInNewTab")}
                  aria-label={t("openInNewTab")}
                >
                  <ExternalLink size={19} />
                </a>
                )}
                <button
                  onClick={() => setFullScreenImage(null)}
                  className="p-2.5 rounded-full text-gray-300 hover:text-white hover:bg-white/10 transition-colors ml-1 cursor-pointer hidden md:flex"
                  title={t("closeEsc")}
                  aria-label={tc("close")}
                >
                  <X size={22} />
                </button>
              </div>
            </div>

            {/* Main Image Container */}
             <div className="min-h-0 flex-1 flex items-center justify-center p-2 sm:p-6 overflow-hidden relative">
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.92, opacity: 0 }}
                transition={{ type: "spring", damping: 26, stiffness: 320 }}
                className="relative max-w-full max-h-full flex items-center justify-center"
                onClick={(e) => e.stopPropagation()}
              >
                <ProfileImage
                  src={fullScreenImage.url}
                  alt={fullScreenImage.caption || "Full screen photo"}
                  width={1200}
                  height={900}
                  fallbackText={fullScreenImage.senderName || "Photo"}
                  className="block max-h-full max-w-full object-contain rounded-xl shadow-2xl"
                />
              </motion.div>
            </div>

            {/* Bottom Caption Overlay */}
            {fullScreenImage.caption ? (
              <div
                className="px-4 py-3 bg-gradient-to-t from-black/90 via-black/50 to-transparent z-10 text-center"
                onClick={(e) => e.stopPropagation()}
              >
                 <p className="block max-w-2xl max-h-24 overflow-y-auto break-words whitespace-pre-wrap mx-auto text-sm text-gray-200 bg-white/10 backdrop-blur-md px-4 py-2 rounded-2xl">
                  {fullScreenImage.caption}
                </p>
              </div>
            ) : (
              <div className="h-6" />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <ProfileDetailSheet
        profile={partner}
        isOpen={showProfile && !isUnavailable}
        onClose={() => setShowProfile(false)}
        onMessage={() => setShowProfile(false)}
        currentUid={currentUid}
        matched
      />
      <DateSafetyPlanner open={dateSafetyOpen} matchId={match.id} onClose={() => setDateSafetyOpen(false)} />
      {compatOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={tci("chatAction")}
          onClick={() => setCompatOpen(false)}
        >
          <div
            className="w-full max-w-md space-y-4 rounded-2xl bg-surface p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-primary">{tci("chatAction")}</h3>
              <button
                type="button"
                onClick={() => setCompatOpen(false)}
                aria-label={tc("close")}
                className="rounded-full p-1.5 text-primary-muted hover:bg-black/5"
              >
                <X size={18} />
              </button>
            </div>
            {compatLoading ? (
              <div className="flex justify-center py-6">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
              </div>
            ) : compatError ? (
              <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{compatError}</p>
            ) : compatData ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl bg-primary/5 p-3">
                  <span className="text-sm font-semibold text-primary">{tci("overallCompatibility")}</span>
                  <span className="rounded-full bg-primary px-3 py-0.5 text-sm font-bold text-white">
                    {compatData.overall}%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-black/[0.07] p-2.5">
                    <p className="text-[11px] text-primary-muted">{tci("interestsMatch")}</p>
                    <p className="mt-0.5 text-sm font-bold text-primary">{compatData.interestsAlignment}%</p>
                  </div>
                  <div className="rounded-xl border border-black/[0.07] p-2.5">
                    <p className="text-[11px] text-primary-muted">{tci("valuesMatch")}</p>
                    <p className="mt-0.5 text-sm font-bold text-primary">
                      {compatData.valuesAlignment !== null ? `${compatData.valuesAlignment}%` : tci("cards.notStarted")}
                    </p>
                  </div>
                  <div className="rounded-xl border border-black/[0.07] p-2.5">
                    <p className="text-[11px] text-primary-muted">{tci("personalityMatch")}</p>
                    <p className="mt-0.5 text-sm font-bold text-primary">
                      {compatData.personalityCompatibility ? `${compatData.personalityCompatibility.score}%` : tci("cards.notStarted")}
                    </p>
                  </div>
                </div>
                {compatData.sharedInterests.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {compatData.sharedInterests.map((interest) => (
                      <span key={interest} className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                        {interest}
                      </span>
                    ))}
                  </div>
                )}
                {compatData.actionableTips && compatData.actionableTips.length > 0 && (
                  <ul className="list-disc space-y-1 pl-4 text-xs text-primary-muted">
                    {compatData.actionableTips.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
