"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Activity, AlertTriangle, ArrowLeft, FastForward, Send, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { SafetyAgreementModal } from "@/components/safety-agreement-modal";

import { ProfileAvatar } from "@/components/profile-avatar";
import { ReportDialog } from "@/components/report-dialog";
import { showToast } from "@/components/toast";
import { socket } from "@/lib/socket";
import { matchPreferenceOptions, type MatchPreference } from "@/types/profile";

type ChatStatus = "idle" | "searching" | "connected";
type ChatMessage = {
  text: string;
  sender: "me" | "stranger" | "system";
};

type ActiveMatch = {
  uid: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
  planTier?: string | null;
  verified?: boolean;
};

export default function TextChat() {
  const { user, profile, loading, updateUserProfile } = useAppAuth();
  const verificationLane = profile?.isVerified ? "verified" : "pending";
  const searchingCopy =
    verificationLane === "verified"
      ? "Finding a verified match..."
      : "Finding another signed-in user in the pending lane...";
  const [status, setStatus] = useState<ChatStatus>("searching");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isTyping, setIsTyping] = useState(false);
  const [agreedToSafety, setAgreedToSafety] = useState(false);
  const [statusText, setStatusText] = useState(searchingCopy);
  const [reportOpen, setReportOpen] = useState(false);
  const [draftMatchPreference, setDraftMatchPreference] = useState<MatchPreference | null>(null);
  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const resumeOnReconnectRef = useRef(true);
  const matchPreference = draftMatchPreference ?? profile?.matchPreference ?? "everyone";
  const canUseGenderFilter = Boolean(profile?.canUseGenderFilter);
  const canSubmitReports = Boolean(profile?.canUseSpecialReports);
  const effectiveMatchPreference = canUseGenderFilter ? matchPreference : "everyone";
  const userRef = useRef(user);
  const profileRef = useRef(profile);
  const verificationLaneRef = useRef(verificationLane);
  const searchingCopyRef = useRef(searchingCopy);
  const reconnectPreferenceRef = useRef<MatchPreference>(effectiveMatchPreference);

  userRef.current = user;
  profileRef.current = profile;
  verificationLaneRef.current = verificationLane;
  searchingCopyRef.current = searchingCopy;
  reconnectPreferenceRef.current = effectiveMatchPreference;

  const reportContext = useMemo(
    () =>
      messages
        .filter((message) => message.sender !== "system")
        .slice(-8)
        .map((message) => `${message.sender}: ${message.text}`)
        .join("\n"),
    [messages],
  );

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const previousHtmlOverflow = document.documentElement.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    return () => {
      document.documentElement.style.overflow = previousHtmlOverflow;
      document.body.style.overflow = previousBodyOverflow;
    };
  }, []);

  function clearTypingIndicator() {
    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    setIsTyping(false);
  }

  const buildQueuePayload = useCallback((nextPreference = reconnectPreferenceRef.current) => {
    const currentUser = userRef.current;
    const currentProfile = profileRef.current;

    if (!currentUser || !currentProfile) {
      return null;
    }

    return {
      mode: "text" as const,
      filters: {
        preferredGender: currentProfile.canUseGenderFilter ? nextPreference : "everyone",
      },
      profile: {
        uid: currentUser.uid,
        fullName: currentProfile.fullName ?? null,
        avatarUrl: currentProfile.avatarUrl ?? null,
        planTier: currentProfile.planTier ?? "free",
        gender: currentProfile.gender ?? "prefer_not_to_say",
        verified: Boolean(currentProfile.isVerified),
      },
    };
  }, []);

  const emitJoinQueue = useCallback(
    (nextPreference = reconnectPreferenceRef.current) => {
      reconnectPreferenceRef.current = nextPreference;

      const payload = buildQueuePayload(nextPreference);

      if (!payload || !socket.connected) {
        return;
      }

      socket.emit("join_queue", payload);
    },
    [buildQueuePayload],
  );

  function startNewSearch(message = searchingCopy, nextPreference = effectiveMatchPreference) {
    clearTypingIndicator();
    resumeOnReconnectRef.current = true;
    reconnectPreferenceRef.current = nextPreference;
    setStatus("searching");
    setStatusText(message);
    setMessages([]);
    setInput("");
    setActiveMatch(null);

    if (!socket.connected) {
      socket.connect();
      return;
    }

    socket.emit("next");
    emitJoinQueue(nextPreference);
  }

  useEffect(() => {
    const currentUser = userRef.current;
    const currentProfile = profileRef.current;

    if (!currentUser || !currentProfile || currentProfile.moderationStatus !== "clear") {
      return;
    }

    const initialPreference = currentProfile.canUseGenderFilter ? currentProfile.matchPreference ?? "everyone" : "everyone";

    function handleConnect() {
      if (!resumeOnReconnectRef.current) {
        return;
      }

      setStatus("searching");
      setStatusText("Realtime connection restored. Finding a match...");
      emitJoinQueue(reconnectPreferenceRef.current);
    }

    function handleWaiting(data: { message?: string }) {
      setStatus("searching");
      setStatusText(data.message || searchingCopyRef.current);
    }

    function handleMatchFound(data: {
      stranger?: {
        uid?: string | null;
        fullName?: string | null;
        avatarUrl?: string | null;
        planTier?: string | null;
        verified?: boolean;
      };
    }) {
      clearTypingIndicator();
      setStatus("connected");
      setStatusText(data.stranger?.verified ? "Verified stranger connected" : "Pending profile connected");
      setActiveMatch({
        uid: data.stranger?.uid ?? null,
        fullName: data.stranger?.fullName ?? null,
        avatarUrl: data.stranger?.avatarUrl ?? null,
        planTier: data.stranger?.planTier ?? null,
        verified: Boolean(data.stranger?.verified),
      });
      setMessages([
        {
          text: data.stranger?.verified
            ? "You are now chatting with a verified stranger. Be respectful and keep personal details private."
            : "You are chatting in the pending lane. Finish identity verification if you want verified-only matching.",
          sender: "system",
        },
      ]);
    }

    function handleReceiveMessage(data: { text?: string }) {
      const strangerText = data.text;

      if (typeof strangerText !== "string" || strangerText.length === 0) {
        return;
      }

      setMessages((previous) => [...previous, { text: strangerText, sender: "stranger" }]);
    }

    function handleStrangerDisconnected() {
      clearTypingIndicator();
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("Match ended. Choose Next to continue.");
      setMessages((previous) => [
        ...previous,
        {
          text:
            verificationLaneRef.current === "verified"
              ? "The other person left. You can jump into the next verified match whenever you are ready."
              : "The other person left. Press Next to find another pending-lane match.",
          sender: "system",
        },
      ]);
      showToast("Match left the chat", "info");
    }

    function handleStrangerTyping() {
      clearTypingIndicator();
      setIsTyping(true);
      typingTimeoutRef.current = window.setTimeout(() => {
        setIsTyping(false);
        typingTimeoutRef.current = null;
      }, 1800);
    }

    function handleConnectError() {
      clearTypingIndicator();
      setActiveMatch(null);
      setStatus("searching");
      setStatusText("The realtime server is reconnecting. Hold on for a moment...");
      showToast("Connection error. Reconnecting...", "error");
    }

    function handleQueueError(data: { message?: string }) {
      clearTypingIndicator();
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      setStatus("idle");
      setStatusText(data.message || "We could not place you into the queue.");
      showToast(data.message || "Queue error", "error");
    }

    function handleSessionReplaced(data: { message?: string }) {
      clearTypingIndicator();
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      setStatus("idle");
      setStatusText(data.message || "This account joined from another device. You were removed from chat.");
      setMessages([
        {
          text: data.message || "This account joined from another device. You were removed from chat.",
          sender: "system",
        },
      ]);
      socket.disconnect();
    }

    function handleDisconnect(reason: string) {
      if (reason === "io client disconnect") {
        return;
      }

      clearTypingIndicator();
      setActiveMatch(null);
      setStatus("searching");
      setStatusText("Connection lost. Reconnecting you to the queue...");
    }

    socket.on("connect", handleConnect);
    socket.on("waiting", handleWaiting);
    socket.on("match_found", handleMatchFound);
    socket.on("receive_message", handleReceiveMessage);
    socket.on("stranger_disconnected", handleStrangerDisconnected);
    socket.on("stranger_typing", handleStrangerTyping);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.on("queue_error", handleQueueError);
    socket.on("session_replaced", handleSessionReplaced);

    reconnectPreferenceRef.current = initialPreference;

    if (!socket.connected) {
      socket.connect();
    } else {
      emitJoinQueue(initialPreference);
    }

    return () => {
      clearTypingIndicator();
      resumeOnReconnectRef.current = false;
      socket.off("connect", handleConnect);
      socket.off("waiting", handleWaiting);
      socket.off("match_found", handleMatchFound);
      socket.off("receive_message", handleReceiveMessage);
      socket.off("stranger_disconnected", handleStrangerDisconnected);
      socket.off("stranger_typing", handleStrangerTyping);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("queue_error", handleQueueError);
      socket.off("session_replaced", handleSessionReplaced);
      socket.disconnect();
    };
  }, [emitJoinQueue, profile?.moderationStatus, user?.uid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isTyping]);

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedMessage = input.trim();

    if (!trimmedMessage || status !== "connected") {
      return;
    }

    socket.emit("send_message", { text: trimmedMessage });
    setMessages((previous) => [...previous, { text: trimmedMessage, sender: "me" }]);
    setInput("");
  }

  function handleTyping(event: ChangeEvent<HTMLInputElement>) {
    setInput(event.target.value);

    if (status === "connected") {
      socket.emit("typing");
    }
  }

  async function handlePreferenceChange(event: ChangeEvent<HTMLSelectElement>) {
    if (!canUseGenderFilter) {
      return;
    }

    const nextPreference = event.target.value as MatchPreference;
    setDraftMatchPreference(nextPreference);
    await updateUserProfile({ matchPreference: nextPreference });
    startNewSearch(
      nextPreference === "everyone"
        ? "Finding the best next match..."
        : verificationLane === "verified"
          ? `Finding verified ${nextPreference} for you...`
          : `Finding pending-lane ${nextPreference} for you...`,
      nextPreference,
    );
  }

  if (loading) {
    return <ChatAccessGate title="Preparing text chat" description="Loading your account and profile settings." />;
  }

  if (!user || !profile) {
    return (
      <ChatAccessGate
        title="Sign in to enter text chat"
        description="Meetzo text chat now uses authenticated accounts so filters, moderation, and verification stay tied to a real profile."
      />
    );
  }

  if (profile.verificationStatus !== "verified") {
    return (
      <ChatAccessGate
        title="Mandatory Identity Verification Required"
        description="Meetzo has a strict zero-tolerance policy. You must complete identity verification before you can access the chat."
      />
    );
  }

  if (profile.moderationStatus !== "clear") {
    return (
      <ChatAccessGate
        title="Chat is temporarily unavailable on this account"
        description="This account is under a moderation hold right now. Clear the hold inside your account before entering text chat."
      />
    );
  }

  const matchName =
    activeMatch?.fullName?.trim() || (status === "connected" ? (activeMatch?.verified ? "Verified match" : "Pending match") : "No live match");
  const matchMeta =
    status === "connected"
      ? activeMatch?.verified
        ? "Identity checked profile"
        : "Signed-in pending profile"
      : status === "searching"
        ? "Searching for the next person"
        : "Waiting for a new connection";

  if (!agreedToSafety) {
    return <SafetyAgreementModal onAgree={() => setAgreedToSafety(true)} />;
  }
  const compactStatusLabel = status === "connected" ? "Live match active" : status === "searching" ? "Searching" : "Ready";

  return (
    <>
      <div className="flex h-dvh overflow-hidden overscroll-none flex-col bg-background text-foreground">
        <header className="border-b border-border bg-surface-1">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/account"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 text-foreground transition hover:bg-surface-1 sm:h-10 sm:w-10"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">Text chat</p>
                <p className="hidden truncate text-xs text-muted sm:block">
                  {verificationLane === "verified" ? "Verified lane" : "Pending lane"}
                </p>
              </div>
            </div>

            <div className="order-3 flex basis-full items-center gap-2 overflow-x-auto pt-0.5 sm:order-2 sm:min-w-0 sm:flex-1 sm:basis-auto sm:flex-wrap sm:overflow-visible sm:pt-0">
              <div className="rounded-full border border-primary/20 bg-primary/10 px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] whitespace-nowrap text-secondary sm:px-3 sm:py-2 sm:text-[10px]">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {verificationLane === "verified" ? "Verified only" : "Pending only"}
                </div>
              </div>
              <div className="rounded-full border border-border bg-surface-2 px-3 py-1.5 text-[11px] font-medium whitespace-nowrap text-muted sm:min-w-[180px] sm:flex-1 sm:px-4 sm:py-2 sm:text-xs">
                <span className="sm:hidden">{compactStatusLabel}</span>
                <span className="hidden sm:inline">{status === "connected" ? "Live match active" : statusText}</span>
              </div>
              <div className="flex min-w-[148px] items-center gap-2 rounded-full border border-border bg-surface-2 px-2 py-1.5 sm:min-w-[190px] sm:max-w-full sm:gap-3">
                <ProfileAvatar src={activeMatch?.avatarUrl} alt={matchName} seed={activeMatch?.uid} className="h-8 w-8 sm:h-9 sm:w-9" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-foreground sm:text-sm">{matchName}</p>
                  <p className="hidden truncate text-xs text-muted sm:block">{matchMeta}</p>
                </div>
              </div>
            </div>

            <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
              <select
                value={effectiveMatchPreference}
                onChange={handlePreferenceChange}
                disabled={!canUseGenderFilter}
                className="h-9 w-[112px] rounded-full border border-border bg-surface-2 px-3 text-sm font-medium text-foreground outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:h-10 sm:w-[124px] sm:px-4"
              >
                {matchPreferenceOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {canSubmitReports && status === "connected" && activeMatch?.uid ? (
                <button
                  onClick={() => setReportOpen(true)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-2 text-muted transition hover:border-accent hover:bg-accent/10 hover:text-accent sm:h-10 sm:w-10"
                  title="Report user"
                >
                  <AlertTriangle className="h-4 w-4" />
                </button>
              ) : null}
              <ProfileAvatar src={profile.avatarUrl} alt={profile.fullName} seed={profile.uid} className="h-9 w-9 border-border bg-surface-2 sm:h-10 sm:w-10" />
            </div>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-hidden px-2.5 py-2.5 sm:px-4 sm:py-3">
          <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col">
            {status === "searching" && messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface-1  text-secondary shadow-lg sm:h-14 sm:w-14">
                  <Activity className="h-5 w-5 animate-spin" />
                </div>
                <p className="mt-4 font-heading text-lg font-semibold text-foreground font-medium sm:mt-5 sm:text-xl">{statusText}</p>
                <p className="mt-2 max-w-md text-sm leading-6 text-muted sm:mt-3 sm:leading-7">
                  {verificationLane === "verified"
                    ? "Only verified profiles are searched here."
                    : "Only pending signed-in profiles are searched here."}
                </p>
              </div>
            ) : (
              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {messages.map((message, index) => {
                  const isSystem = message.sender === "system";
                  const mine = message.sender === "me";

                  return (
                    <div
                      key={`${message.sender}-${index}-${message.text}`}
                      className={`flex w-full ${isSystem ? "justify-center" : mine ? "justify-end" : "justify-start"}`}
                    >
                      {isSystem ? (
                          <div className="max-w-[90%] rounded-full border border-border bg-surface-1  px-4 py-2 text-center text-xs font-medium text-muted">
                            {message.text}
                          </div>
                        ) : (
                          <div className={`flex max-w-[92%] items-end gap-2 sm:max-w-[min(46rem,88%)] ${mine ? "flex-row-reverse" : "flex-row"}`}>
                            <ProfileAvatar
                              src={mine ? profile.avatarUrl : activeMatch?.avatarUrl}
                              alt={mine ? profile.fullName : matchName}
                              seed={mine ? profile.uid : activeMatch?.uid}
                              className="h-8 w-8 border border-border bg-surface-2 text-foreground/70"
                            />
                            <div
                              className={`rounded-[22px] px-3.5 py-2.5 shadow-sm sm:px-4 sm:py-3 ${
                                mine
                                  ? "rounded-br-md bg-primary text-foreground"
                                  : "rounded-bl-md border border-border bg-surface-1 text-foreground"
                              }`}
                            >
                              <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted/80">
                                {mine ? "You" : matchName}
                              </p>
                              <p className="break-words text-sm leading-6">{message.text}</p>
                            </div>
                          </div>
                        )}
                    </div>
                  );
                })}

                {isTyping ? (
                  <div className="flex w-full justify-start">
                    <div className="flex items-end gap-2">
                      <ProfileAvatar
                        src={activeMatch?.avatarUrl}
                        alt={matchName}
                        seed={activeMatch?.uid}
                        className="h-8 w-8 border border-border bg-surface-2 text-foreground/70"
                      />
                      <div className="flex w-fit gap-2 rounded-full border border-border bg-surface-1 px-4 py-3.5 sm:px-5 sm:py-4">
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce" />
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                        <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                      </div>
                    </div>
                  </div>
                ) : null}

                <div ref={messagesEndRef} className="h-1" />
              </div>
            )}
          </div>
        </main>

        <footer className="border-t border-border bg-surface-1 ">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
            <Link href="/community-guidelines" className="hidden text-xs font-medium text-muted transition hover:text-foreground sm:inline">
              Rules
            </Link>

            <button
              onClick={() => startNewSearch()}
              className="inline-flex h-10 min-w-[78px] items-center justify-center gap-1.5 rounded-full border border-border bg-surface-1  px-3 text-secondary transition-colors hover:bg-background sm:h-11 sm:min-w-[92px] sm:gap-2 sm:px-4"
            >
              <FastForward className="h-4 w-4" />
              <span className="text-xs font-bold uppercase tracking-wider">Next</span>
            </button>

            <form onSubmit={sendMessage} className="flex h-10 flex-1 items-center gap-2 sm:h-11">
              <input
                type="text"
                value={input}
                onChange={handleTyping}
                disabled={status !== "connected"}
                placeholder={
                  status === "connected"
                    ? "Type a message..."
                    : status === "searching"
                      ? verificationLane === "verified"
                        ? "Waiting for a verified stranger..."
                        : "Waiting for another pending user..."
                      : "Press Next to reconnect"
                }
                className="h-full flex-1 rounded-full border border-border bg-surface-1  px-4 text-sm text-foreground placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50 sm:px-5"
              />
              <button
                type="submit"
                disabled={!input.trim() || status !== "connected"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-primary hover:bg-primary/80 text-foreground transition hover:bg-primary/80 disabled:opacity-50 sm:h-11 sm:w-11"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </footer>
      </div>

      <ReportDialog
        open={reportOpen && canSubmitReports && Boolean(activeMatch?.uid)}
        reporterUid={user.uid}
        targetUid={activeMatch?.uid ?? null}
        isPremium={canSubmitReports}
        mode="text"
        context={reportContext}
        onClose={() => setReportOpen(false)}
        onSubmitted={() => startNewSearch("Report submitted. Finding someone new...")}
      />
    </>
  );
}
