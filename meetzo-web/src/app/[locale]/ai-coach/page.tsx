"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { useRouter } from "@/i18n/navigation";
import { getApiUrl } from "@/lib/api";
import { apiFetch } from "@/lib/database";
import { Send, Bot, User, Sparkles, MessageSquare, Heart, Shield, ArrowLeft, X, Copy, ThumbsUp, ThumbsDown, Flag, Archive } from "lucide-react";

interface CoachMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  timestamp: string;
  metadata?: {
    suggestions?: string[];
    actionItems?: string[];
    confidence?: number;
    followUpQuestions?: string[];
  };
}

interface CoachSession {
  id: string;
  title: string;
  messages: CoachMessage[];
  context: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  status: "active" | "archived";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringList(value: unknown): string[] | undefined {
  return Array.isArray(value) && value.every((item): item is string => typeof item === "string")
    ? value
    : undefined;
}

function normalizeSession(value: unknown): CoachSession {
  const session = asRecord(value);
  const context = asRecord(session.context);
  const messages: CoachMessage[] = Array.isArray(session.messages)
    ? session.messages.map((rawMessage) => {
        const message = asRecord(rawMessage);
        const rawMetadata = asRecord(message.metadata);
        const metadata = {
          suggestions: stringList(rawMetadata.suggestions),
          actionItems: stringList(rawMetadata.actionItems),
          confidence: typeof rawMetadata.confidence === "number" ? rawMetadata.confidence : undefined,
          followUpQuestions: stringList(rawMetadata.followUpQuestions),
        };
        return {
          id: String(message.id || crypto.randomUUID()),
          role: message.role === "coach" ? "assistant" : message.role === "system" ? "system" : "user",
          content: String(message.content || ""),
          timestamp: String(message.timestamp || session.updatedAt || session.createdAt || new Date().toISOString()),
          ...(Object.values(metadata).some((item) => item !== undefined) ? { metadata } : {}),
        };
      })
    : [];

  return {
    id: String(session.id || ""),
    title: String(context.title || session.title || session.type || "Coaching Session"),
    messages,
    context,
    createdAt: String(session.createdAt || ""),
    updatedAt: String(session.updatedAt || session.createdAt || ""),
    status: session.status === "archived" ? "archived" : "active",
  };
}

export default function AICoachPage() {
  const t = useTranslations("aiCoach");
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [activeSession, setActiveSession] = useState<CoachSession | null>(null);
  const [sessions, setSessions] = useState<CoachSession[]>([]);
  const [messages, setMessages] = useState<CoachMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [showSessions, setShowSessions] = useState(false);
  const [newSessionTitle, setNewSessionTitle] = useState("");
  const [quickAdviceCategory, setQuickAdviceCategory] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await apiFetch(getApiUrl("/api/ai/coach/sessions"));
      if (res.ok) {
        const data = await res.json();
        const sessionList = Array.isArray(data) ? data : asRecord(data).sessions;
        setSessions(Array.isArray(sessionList) ? sessionList.map(normalizeSession) : []);
      }
    } catch (err) {
      console.error("Failed to fetch sessions:", err);
    }
  }, []);

  useEffect(() => {
    if (!authLoading && user) void fetchSessions();
  }, [authLoading, fetchSessions, user]);

  const fetchSession = async (sessionId: string) => {
    try {
      const res = await apiFetch(getApiUrl(`/api/ai/coach/session/${encodeURIComponent(sessionId)}`));
      if (res.ok) {
        const data = await res.json();
        const session = normalizeSession(data);
        setActiveSession(session);
        setMessages(session.messages);
        setShowSessions(false);
      }
    } catch (err) {
      console.error("Failed to fetch session:", err);
    }
  };

  const toggleSessionArchive = async (session: CoachSession, event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    const status = session.status === "archived" ? "active" : "archived";
    try {
      const res = await apiFetch(getApiUrl(`/api/ai/coach/session/${encodeURIComponent(session.id)}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Failed to update session status");
      setSessions((previous) => previous.map((item) => item.id === session.id ? { ...item, status } : item));
      setActiveSession((previous) => previous?.id === session.id ? { ...previous, status } : previous);
    } catch (err) {
      console.error("Failed to update coaching session:", err);
    }
  };

  const createSession = async (matchId?: string, focusAreas?: string[]) => {
    try {
      const res = await apiFetch(getApiUrl("/api/ai/coach/session"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: focusAreas?.includes("profile") ? "growth" : "conversation",
          context: {
            title: newSessionTitle.trim() || "New Coaching Session",
            ...(matchId ? { matchId } : {}),
            ...(focusAreas ? { focusAreas } : {}),
          },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const session = normalizeSession(data);
        setNewSessionTitle("");
        setActiveSession(session);
        setMessages(session.messages);
        setSessions((previous) => [session, ...previous.filter((item) => item.id !== session.id)]);
        setShowSessions(false);
      }
    } catch (err) {
      console.error("Failed to create session:", err);
    }
  };

  const sendMessage = async () => {
    if (!input.trim() || !activeSession || activeSession.status !== "active" || isLoading) return;

    const userMessage = input.trim();
    setInput("");
    setIsLoading(true);

    const tempUserMsg: CoachMessage = {
      id: crypto.randomUUID(),
      role: "user",
      content: userMessage,
      timestamp: new Date().toISOString(),
    };
    setMessages(prev => [...prev, tempUserMsg]);

    try {
      const res = await apiFetch(getApiUrl(`/api/ai/coach/session/${encodeURIComponent(activeSession.id)}/message`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: userMessage,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const updatedSession = normalizeSession(data.session);
        setMessages(updatedSession.messages);
        setActiveSession(updatedSession);
        setSessions((previous) => [updatedSession, ...previous.filter((item) => item.id !== updatedSession.id)]);
      } else {
        // Remove temp message on error
        setMessages(prev => prev.slice(0, -1));
        alert("Failed to send message");
      }
    } catch (err) {
      setMessages(prev => prev.slice(0, -1));
      console.error("Failed to send message:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const getQuickAdvice = async (category: string) => {
    setQuickAdviceCategory(category);
    setIsLoading(true);
    try {
      const sessionType = category === "safety" ? "wellness" : category === "profile" ? "growth" : category === "dating" ? "planning" : "conversation";
      let session = activeSession;
      if (!session) {
        const createResponse = await apiFetch(getApiUrl("/api/ai/coach/session"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: sessionType, context: { title: `${category} advice`, category } }),
        });
        if (!createResponse.ok) throw new Error("Failed to create advice session");
        session = normalizeSession(await createResponse.json());
        setActiveSession(session);
        setMessages(session.messages);
        setSessions((previous) => [session!, ...previous.filter((item) => item.id !== session!.id)]);
      }
      const res = await apiFetch(getApiUrl(`/api/ai/coach/session/${encodeURIComponent(session.id)}/message`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: `Please give me practical, concise advice about ${category}.` }),
      });
      if (res.ok) {
        const data = await res.json();
        const updatedSession = normalizeSession(data.session);
        setMessages(updatedSession.messages);
        setActiveSession(updatedSession);
        setSessions((previous) => [updatedSession, ...previous.filter((item) => item.id !== updatedSession.id)]);
      }
    } catch (err) {
      console.error("Failed to get quick advice:", err);
    } finally {
      setIsLoading(false);
      setQuickAdviceCategory(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-primary mb-2">{t("signInRequired")}</h2>
          <p className="text-primary/60 mb-4">{t("signInRequiredDesc")}</p>
          <button
            onClick={() => router.push("/auth?returnUrl=/ai-coach")}
            className="px-6 py-3 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
          >
            {t("signIn")}
          </button>
        </div>
      </div>
    );
  }

  const quickCategories = [
    { id: "profile", label: t("quickAdvice.profile"), icon: User, desc: t("quickAdvice.profileDesc") },
    { id: "messaging", label: t("quickAdvice.messaging"), icon: MessageSquare, desc: t("quickAdvice.messagingDesc") },
    { id: "dates", label: t("quickAdvice.dates"), icon: Heart, desc: t("quickAdvice.datesDesc") },
    { id: "relationships", label: t("quickAdvice.relationships"), icon: Shield, desc: t("quickAdvice.relationshipsDesc") },
    { id: "confidence", label: t("quickAdvice.confidence"), icon: Sparkles, desc: t("quickAdvice.confidenceDesc") },
  ];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 h-[calc(100vh-8rem)] flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-primary flex items-center gap-2">
            <Bot className="w-8 h-8 text-primary" />
            {t("title")}
          </h1>
          <p className="text-primary/60 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSessions(!showSessions)}
            className="px-4 py-2 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors flex items-center gap-2"
          >
            <MessageSquare size={18} />
            {t("mySessions")} ({sessions.length})
          </button>
          <button
            onClick={() => createSession()}
            className="px-4 py-2 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors flex items-center gap-2"
          >
            <Sparkles size={18} />
            {t("newSession")}
          </button>
        </div>
      </div>

      {/* Sessions Sidebar */}
      {showSessions && (
        <div className="fixed inset-0 z-50 flex" onClick={() => setShowSessions(false)}>
          <div className="absolute inset-0 bg-black/50" />
          <div className="w-96 max-w-full h-full bg-white rounded-2xl shadow-xl flex flex-col ml-auto mr-0">
            <div className="p-4 border-b border-primary/10 flex items-center justify-between">
              <h2 className="font-semibold text-primary">{t("mySessions")}</h2>
              <button onClick={() => setShowSessions(false)} className="p-2 rounded-xl hover:bg-primary/10 transition-colors">
                <X size={20} />
              </button>
            </div>
            <div className="p-4 border-b border-primary/10">
              <input
                type="text"
                value={newSessionTitle}
                onChange={(e) => setNewSessionTitle(e.target.value)}
                placeholder={t("sessionTitlePlaceholder")}
                className="w-full px-4 py-2 rounded-xl border border-primary/20 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm"
              />
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => createSession()}
                  className="flex-1 px-4 py-2 text-sm font-semibold text-white bg-primary rounded-xl hover:bg-primary/90 transition-colors"
                >
                  {t("createSession")}
                </button>
                <button
                  onClick={() => createSession(undefined, ["profile"])}
                  className="px-4 py-2 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors"
                >
                  {t("profileFocus")}
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {sessions.length === 0 ? (
                <div className="text-center text-primary/60 py-12">
                  <p>{t("noSessions")}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {sessions.map(session => (
                    <div key={session.id} className="flex items-center gap-2">
                      <button
                        onClick={() => fetchSession(session.id)}
                        className="flex-1 min-w-0 p-3 rounded-xl bg-white border border-primary/10 hover:border-primary/30 transition-colors text-left"
                      >
                        <div className="font-medium text-primary truncate">{session.title}</div>
                        <div className="text-sm text-primary/60 mt-1">
                          {new Date(session.updatedAt).toLocaleDateString()} · {session.messages.length} {t("messages")}
                          {session.status === "archived" ? " · Archived" : ""}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(event) => toggleSessionArchive(session, event)}
                        title={session.status === "archived" ? "Restore session" : "Archive session"}
                        aria-label={session.status === "archived" ? "Restore session" : "Archive session"}
                        className="p-3 rounded-xl text-primary/60 hover:text-primary hover:bg-primary/5"
                      >
                        <Archive size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Advice Categories */}
      {!activeSession && (
        <div className="mb-6">
          <h3 className="font-semibold text-primary mb-4">{t("quickAdvice.title")}</h3>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            {quickCategories.map(cat => (
              <button
                key={cat.id}
                onClick={() => getQuickAdvice(cat.id)}
                disabled={isLoading || quickAdviceCategory === cat.id}
                className="p-4 rounded-xl bg-white border border-primary/10 hover:border-primary/30 hover:shadow-lg transition-all text-left disabled:opacity-50"
              >
                <cat.icon className="w-8 h-8 text-primary mb-2" />
                <div className="font-medium text-primary">{cat.label}</div>
                <div className="text-sm text-primary/60 mt-1">{cat.desc}</div>
                {quickAdviceCategory === cat.id && (
                  <div className="mt-2 flex items-center gap-1 text-primary">
                    <div className="animate-spin rounded-full h-4 w-4 border-2 border-primary border-t-transparent" />
                    <span className="text-xs">{t("loading")}</span>
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Chat Area */}
      <div className="flex-1 flex flex-col bg-white border border-primary/10 rounded-2xl overflow-hidden">
        {/* Session Header */}
        {activeSession && (
          <div className="p-4 border-b border-primary/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => setActiveSession(null)} className="p-2 rounded-xl hover:bg-primary/10 transition-colors">
                <ArrowLeft size={20} />
              </button>
              <div>
                <h3 className="font-semibold text-primary">{activeSession.title}</h3>
                <p className="text-sm text-primary/60">{activeSession.messages.length} {t("messages")}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1 text-xs font-medium bg-primary/10 text-primary/70 rounded-full">
                {t("aiPowered")}
              </span>
            </div>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4" ref={messagesEndRef}>
          {messages.length === 0 && !activeSession && (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <Bot className="w-16 h-16 text-primary/30 mb-4" />
              <h3 className="text-lg font-semibold text-primary mb-2">{t("welcomeTitle")}</h3>
              <p className="text-primary/60 max-w-md">{t("welcomeDesc")}</p>
              <div className="mt-6 flex flex-wrap gap-2 justify-center">
                {quickCategories.slice(0, 3).map(cat => (
                  <button
                    key={cat.id}
                    onClick={() => getQuickAdvice(cat.id)}
                    disabled={isLoading}
                    className="px-4 py-2 text-sm font-medium text-primary/70 hover:text-primary hover:bg-primary/5 rounded-xl transition-colors"
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, _index) => (
            <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[80%] ${msg.role === "user" ? "bg-primary text-white" : "bg-primary/5 text-primary"} rounded-2xl px-4 py-3`}>
                <div className="prose prose-sm max-w-none">{msg.content}</div>
                
                {msg.metadata && msg.role === "assistant" && (
                  <div className="mt-3 space-y-2">
                    {msg.metadata.actionItems && msg.metadata.actionItems.length > 0 && (
                      <div className="p-3 rounded-xl bg-white/20">
                        <h4 className="font-semibold text-sm mb-2 flex items-center gap-1">
                          <Shield className="w-4 h-4" />
                          {t("actionItems")}
                        </h4>
                        <ul className="space-y-1">
                          {msg.metadata.actionItems.map((item, i) => (
                            <li key={i} className="text-sm flex items-center gap-2">
                              <span className="w-1.5 h-1.5 rounded-full bg-primary/50" />
                              {item}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    
                    {msg.metadata.suggestions && msg.metadata.suggestions.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.metadata.suggestions.map((suggestion, i) => (
                          <button
                            key={i}
                            onClick={() => {
                              setInput(suggestion);
                              textareaRef.current?.focus();
                            }}
                            className="px-3 py-1.5 text-xs font-medium bg-white/20 hover:bg-white/30 rounded-full transition-colors"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    )}

                    {msg.metadata.followUpQuestions && msg.metadata.followUpQuestions.length > 0 && (
                      <div className="pt-2 border-t border-white/10">
                        <p className="text-xs font-medium mb-2 opacity-70">{t("followUpQuestions")}</p>
                        <div className="flex flex-wrap gap-2">
                          {msg.metadata.followUpQuestions.map((q, i) => (
                            <button
                              key={i}
                              onClick={() => {
                                setInput(q);
                                textareaRef.current?.focus();
                              }}
                              className="px-3 py-1.5 text-xs text-primary/70 hover:text-primary hover:bg-primary/5 rounded-full transition-colors"
                            >
                              {q}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {msg.metadata.confidence !== undefined && (
                      <div className="flex items-center gap-2 text-xs opacity-60">
                        <span>{t("confidence")}: {Math.round(msg.metadata.confidence * 100)}%</span>
                        <div className="w-20 h-1.5 bg-white/20 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-primary rounded-full transition-all"
                            style={{ width: `${msg.metadata.confidence * 100}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-between mt-2">
                  <span className="text-xs opacity-50">
                    {new Date(msg.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <div className="flex items-center gap-1">
                    {msg.role === "assistant" && (
                      <>
                        <button className="p-1 rounded hover:bg-white/20 transition-colors" title={t("thumbsUp")}>
                          <ThumbsUp size={14} />
                        </button>
                        <button className="p-1 rounded hover:bg-white/20 transition-colors" title={t("thumbsDown")}>
                          <ThumbsDown size={14} />
                        </button>
                        <button className="p-1 rounded hover:bg-white/20 transition-colors" title={t("copy")}>
                          <Copy size={14} />
                        </button>
                        <button className="p-1 rounded hover:bg-white/20 transition-colors" title={t("flag")}>
                          <Flag size={14} />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex justify-start">
              <div className="bg-primary/5 text-primary rounded-2xl px-4 py-3 max-w-[80%] animate-pulse">
                <div className="flex items-center gap-2">
                  <Bot className="w-5 h-5" />
                  <span className="text-sm">{t("thinking")}</span>
                  <div className="flex gap-1 ml-2">
                    <div className="w-2 h-2 bg-primary/50 rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
                    <div className="w-2 h-2 bg-primary/50 rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
                    <div className="w-2 h-2 bg-primary/50 rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Input Area */}
        {activeSession?.status === "archived" && (
          <div className="p-4 border-t border-primary/10 text-center text-sm text-primary/60">
            This session is archived. Restore it from My Sessions to continue.
          </div>
        )}
        {activeSession?.status === "active" && (
          <div className="p-4 border-t border-primary/10">
            <div className="flex items-end gap-3">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={t("placeholder")}
                rows={1}
                className="flex-1 px-4 py-3 rounded-2xl bg-primary/5 border border-primary/10 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary text-sm resize-none"
                disabled={isLoading}
              />
              <button
                onClick={sendMessage}
                disabled={!input.trim() || isLoading}
                className="p-3 rounded-xl bg-primary text-white hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Send size={20} />
              </button>
            </div>
            <p className="text-xs text-primary/50 text-center mt-2">{t("enterToSend")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
