"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Activity, AlertTriangle, ArrowLeft, FastForward, Send, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ReportDialog } from "@/components/report-dialog";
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
  const [statusText, setStatusText] = useState(searchingCopy);
  const [reportOpen, setReportOpen] = useState(false);
  const [draftMatchPreference, setDraftMatchPreference] = useState<MatchPreference | null>(null);
  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const matchPreference = draftMatchPreference ?? profile?.matchPreference ?? "everyone";
  const canUseGenderFilter = Boolean(profile?.canUseGenderFilter);
  const canSubmitReports = Boolean(profile?.canUseSpecialReports);
  const effectiveMatchPreference = canUseGenderFilter ? matchPreference : "everyone";

  const reportContext = useMemo(
    () =>
      messages
        .filter((message) => message.sender !== "system")
        .slice(-8)
        .map((message) => `${message.sender}: ${message.text}`)
        .join("\n"),
    [messages],
  );

  function clearTypingIndicator() {
    if (typingTimeoutRef.current !== null) {
      window.clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }

    setIsTyping(false);
  }

  function queuePayload(nextPreference = effectiveMatchPreference) {
    return {
      mode: "text" as const,
      filters: { preferredGender: canUseGenderFilter ? nextPreference : "everyone" },
      profile: {
        uid: user?.uid ?? null,
        gender: profile?.gender ?? "prefer_not_to_say",
        verified: Boolean(profile?.isVerified),
      },
    };
  }

  function startNewSearch(message = searchingCopy, nextPreference = effectiveMatchPreference) {
    clearTypingIndicator();
    setStatus("searching");
    setStatusText(message);
    setMessages([]);
    setInput("");
    setActiveMatch(null);

    if (!socket.connected) {
      socket.connect();
    }

    socket.emit("next");
    socket.emit("join_queue", queuePayload(nextPreference));
  }

  useEffect(() => {
    if (!user || !profile || profile.moderationStatus !== "clear") {
      return;
    }

    const initialPreference = profile.canUseGenderFilter ? profile.matchPreference ?? "everyone" : "everyone";

    function handleWaiting(data: { message?: string }) {
      setStatus("searching");
      setStatusText(data.message || searchingCopy);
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
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("Match ended. Choose Next to continue.");
      setMessages((previous) => [
        ...previous,
        {
          text:
            verificationLane === "verified"
              ? "The other person left. You can jump into the next verified match whenever you are ready."
              : "The other person left. Press Next to find another pending-lane match.",
          sender: "system",
        },
      ]);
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
      setStatus("idle");
      setStatusText("The realtime server could not be reached. Tap Next to retry.");
    }

    function handleQueueError(data: { message?: string }) {
      clearTypingIndicator();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText(data.message || "We could not place you into the queue.");
    }

    function handleDisconnect(reason: string) {
      if (reason === "io client disconnect") {
        return;
      }

      clearTypingIndicator();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("Connection lost. Tap Next to reconnect.");
    }

    if (!socket.connected) {
      socket.connect();
    }

    socket.emit("join_queue", {
      mode: "text",
      filters: { preferredGender: initialPreference },
      profile: {
        uid: user.uid,
        gender: profile.gender ?? "prefer_not_to_say",
        verified: Boolean(profile.isVerified),
      },
    });

    socket.on("waiting", handleWaiting);
    socket.on("match_found", handleMatchFound);
    socket.on("receive_message", handleReceiveMessage);
    socket.on("stranger_disconnected", handleStrangerDisconnected);
    socket.on("stranger_typing", handleStrangerTyping);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.on("queue_error", handleQueueError);

    return () => {
      clearTypingIndicator();
      socket.off("waiting", handleWaiting);
      socket.off("match_found", handleMatchFound);
      socket.off("receive_message", handleReceiveMessage);
      socket.off("stranger_disconnected", handleStrangerDisconnected);
      socket.off("stranger_typing", handleStrangerTyping);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("queue_error", handleQueueError);
      socket.disconnect();
    };
  }, [profile, searchingCopy, user, verificationLane]);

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
  const compactStatusLabel = status === "connected" ? "Live match active" : status === "searching" ? "Searching" : "Ready";

  return (
    <>
      <div className="flex h-dvh flex-col bg-background  text-white" style={{ zoom: 0.75 }}>
        <header className="border-b border-glass-border bg-glass backdrop-blur-xl">
          <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <Link
                href="/account"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-glass-border bg-glass backdrop-blur-md text-white transition hover:bg-glass/10/10 sm:h-10 sm:w-10"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white font-medium">Text chat</p>
                <p className="hidden truncate text-xs text-muted sm:block">
                  {verificationLane === "verified" ? "Verified lane" : "Pending lane"}
                </p>
              </div>
            </div>

            <div className="order-3 flex basis-full items-center gap-2 overflow-x-auto pt-0.5 sm:order-2 sm:min-w-0 sm:flex-1 sm:basis-auto sm:flex-wrap sm:overflow-visible sm:pt-0">
              <div className="rounded-full border border-brand-pink/20 bg-glass px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] whitespace-nowrap text-brand-cyan sm:px-3 sm:py-2 sm:text-[10px]">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {verificationLane === "verified" ? "Verified only" : "Pending only"}
                </div>
              </div>
              <div className="rounded-full border border-glass-border bg-glass backdrop-blur-md px-3 py-1.5 text-[11px] font-medium whitespace-nowrap text-muted sm:min-w-[180px] sm:flex-1 sm:px-4 sm:py-2 sm:text-xs">
                <span className="sm:hidden">{compactStatusLabel}</span>
                <span className="hidden sm:inline">{status === "connected" ? "Live match active" : statusText}</span>
              </div>
              <div className="flex min-w-[148px] items-center gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-2 py-1.5 sm:min-w-[190px] sm:max-w-full sm:gap-3">
                <ProfileAvatar src={activeMatch?.avatarUrl} alt="Matched profile" className="h-8 w-8 sm:h-9 sm:w-9" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-white font-medium sm:text-sm">{matchName}</p>
                  <p className="hidden truncate text-xs text-muted sm:block">{matchMeta}</p>
                </div>
              </div>
            </div>

            <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
              <select
                value={effectiveMatchPreference}
                onChange={handlePreferenceChange}
                disabled={!canUseGenderFilter}
                className="h-9 w-[112px] rounded-full border border-glass-border bg-slate-900 shadow-xl border-glass-border backdrop-blur-md px-3 text-sm font-medium text-white outline-none disabled:cursor-not-allowed disabled:bg-glass/10 disabled:text-muted/70 sm:h-10 sm:w-[124px] sm:px-4"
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
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-glass-border bg-glass backdrop-blur-xl text-muted transition hover:border-red-200 hover:bg-red-500/10 hover:text-red-500 sm:h-10 sm:w-10"
                  title="Report user"
                >
                  <AlertTriangle className="h-4 w-4" />
                </button>
              ) : null}
              <ProfileAvatar src={profile.avatarUrl} alt="Your profile" className="h-9 w-9 border-white bg-glass sm:h-10 sm:w-10" />
            </div>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5 sm:px-4 sm:py-3">
          <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col">
            {status === "searching" && messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full border border-glass-border bg-glass backdrop-blur-xl text-brand-cyan shadow-[0_10px_24px_rgba(171,90,60,0.12)] sm:h-14 sm:w-14">
                  <Activity className="h-5 w-5 animate-spin" />
                </div>
                <p className="mt-4 font-heading text-lg font-semibold text-white font-medium sm:mt-5 sm:text-xl">{statusText}</p>
                <p className="mt-2 max-w-md text-sm leading-6 text-muted sm:mt-3 sm:leading-7">
                  {verificationLane === "verified"
                    ? "Only verified profiles are searched here."
                    : "Only pending signed-in profiles are searched here."}
                </p>
              </div>
            ) : (
              <div className="flex-1 space-y-3">
                {messages.map((message, index) => {
                  const isSystem = message.sender === "system";
                  const mine = message.sender === "me";

                  return (
                    <div
                      key={`${message.sender}-${index}-${message.text}`}
                      className={`flex w-full ${isSystem ? "justify-center" : mine ? "justify-end" : "justify-start"}`}
                    >
                      {isSystem ? (
                          <div className="max-w-[90%] rounded-full border border-glass-border bg-glass backdrop-blur-xl px-4 py-2 text-center text-xs font-medium text-muted">
                            {message.text}
                          </div>
                        ) : (
                          <div
                            className={`max-w-[88%] rounded-[22px] px-3.5 py-2.5 shadow-sm sm:max-w-[min(42rem,84%)] sm:px-4 sm:py-3 ${
                              mine
                                ? "rounded-br-md bg-brand-pink hover:bg-brand-pink/80 text-white"
                                : "rounded-bl-md border border-glass-border bg-glass backdrop-blur-xl text-white"
                            }`}
                          >
                            <p className="break-words text-sm leading-6">{message.text}</p>
                          </div>
                        )}
                    </div>
                  );
                })}

                {isTyping ? (
                  <div className="flex w-full justify-start">
                    <div className="flex w-fit gap-2 rounded-full border border-glass-border bg-glass backdrop-blur-xl px-4 py-3.5 sm:px-5 sm:py-4">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce" />
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                ) : null}

                <div ref={messagesEndRef} className="h-1" />
              </div>
            )}
          </div>
        </main>

        <footer className="border-t border-glass-border bg-glass backdrop-blur-xl">
          <div className="mx-auto flex w-full max-w-7xl items-center gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
            <Link href="/community-guidelines" className="hidden text-xs font-medium text-muted transition hover:text-white sm:inline">
              Rules
            </Link>

            <button
              onClick={() => startNewSearch()}
              className="inline-flex h-10 min-w-[78px] items-center justify-center gap-1.5 rounded-full border border-glass-border bg-glass backdrop-blur-md px-3 text-brand-cyan transition-colors hover:bg-background sm:h-11 sm:min-w-[92px] sm:gap-2 sm:px-4"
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
                className="h-full flex-1 rounded-full border border-glass-border bg-glass backdrop-blur-md px-4 text-sm text-white placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-brand-pink/50 disabled:opacity-50 sm:px-5"
              />
              <button
                type="submit"
                disabled={!input.trim() || status !== "connected"}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-pink hover:bg-brand-pink/80 text-white transition hover:bg-brand-pink/80 disabled:opacity-50 sm:h-11 sm:w-11"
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
