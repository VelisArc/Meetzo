"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Activity, AlertTriangle, FastForward, Send, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { ReportDialog } from "@/components/report-dialog";
import { socket } from "@/lib/socket";
import { matchPreferenceOptions, type MatchPreference } from "@/types/profile";

type ChatStatus = "idle" | "searching" | "connected";
type ChatMessage = {
  text: string;
  sender: "me" | "stranger" | "system";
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
  const [activeMatch, setActiveMatch] = useState<{ uid: string | null; planTier?: string | null; verified?: boolean } | null>(
    null,
  );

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

    function handleMatchFound(data: { stranger?: { uid?: string | null; planTier?: string | null; verified?: boolean } }) {
      clearTypingIndicator();
      setStatus("connected");
      setStatusText(data.stranger?.verified ? "Verified stranger connected" : "Pending profile connected");
      setActiveMatch({
        uid: data.stranger?.uid ?? null,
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

  return (
    <>
      <div className="flex min-h-dvh flex-col bg-[#f7f3ee] pt-16 text-slate-900">
        <header className="fixed inset-x-0 top-0 z-50 border-b border-black/10 bg-white/90 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
            <Link href="/" className="font-heading text-xl font-semibold tracking-tight text-slate-950">
              Meetzo
            </Link>

            <div className="hidden items-center gap-3 md:flex">
              <label className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Filter</label>
              <select
                value={effectiveMatchPreference}
                onChange={handlePreferenceChange}
                disabled={!canUseGenderFilter}
                className="rounded-full border border-black/10 bg-[#faf8f5] px-4 py-2 text-sm font-medium text-slate-900 outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
              >
                {matchPreferenceOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              {!canUseGenderFilter ? (
                <div className="hidden rounded-full border border-black/10 bg-[#faf8f5] px-3 py-1.5 text-sm font-medium text-slate-500 sm:flex">
                  Premium filter locked
                </div>
              ) : status === "connected" ? (
                <div className="hidden items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700 sm:flex">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  {activeMatch?.verified ? "Verified match live" : "Pending-lane match live"}
                </div>
              ) : status === "searching" ? (
                <div className="hidden items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-3 py-1.5 text-sm font-medium text-[#ab5a3c] sm:flex">
                  <Activity className="h-4 w-4 animate-spin" />
                  {statusText}
                </div>
              ) : (
                <div className="hidden rounded-full border border-black/10 bg-[#faf8f5] px-3 py-1.5 text-sm font-medium text-slate-500 sm:flex">
                  Waiting
                </div>
              )}

              {canSubmitReports && status === "connected" && activeMatch?.uid ? (
                <button
                  onClick={() => setReportOpen(true)}
                  className="rounded-full border border-black/10 bg-white p-2 text-slate-500 transition hover:text-red-500"
                  title="Report user"
                >
                  <AlertTriangle className="h-5 w-5" />
                </button>
              ) : null}
            </div>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col px-4 py-5 sm:px-6">
          <div className="mb-4 flex flex-col gap-3 rounded-[1.5rem] border border-black/10 bg-white p-4 shadow-[0_20px_50px_rgba(15,23,42,0.04)] md:hidden">
            <label className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Filter</label>
            <select
              value={effectiveMatchPreference}
              onChange={handlePreferenceChange}
              disabled={!canUseGenderFilter}
              className="rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-base font-medium text-slate-900 outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
            >
              {matchPreferenceOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="text-sm leading-6 text-slate-500">
              {canUseGenderFilter
                ? "Premium filter access is active."
                : "Free accounts stay on Everyone. Upgrade inside your account to unlock gender filters."}
            </p>
          </div>

          <div className="flex flex-1 flex-col rounded-[2rem] border border-black/10 bg-white shadow-[0_28px_80px_rgba(15,23,42,0.06)]">
            <div className="border-b border-black/10 px-5 py-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
                  <ShieldCheck className="h-4 w-4" />
                  {verificationLane === "verified" ? "Verified lane" : "Pending lane"}
                </div>
                <p className="text-sm text-slate-500">
                  {status === "connected"
                    ? "Keep it respectful, skip fast, and never share contact or payment details."
                    : statusText}
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 md:p-6">
              {status === "searching" && messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#fff4ed] text-[#ab5a3c]">
                    <Activity className="h-7 w-7 animate-spin" />
                  </div>
                  <p className="mt-5 font-heading text-3xl font-semibold text-slate-950">{statusText}</p>
                  <p className="mt-3 max-w-md text-sm leading-7 text-slate-500">
                    {verificationLane === "verified"
                      ? "Your verified profile is applied before we place you into the next text conversation."
                      : "You are signed in and queued only with other pending accounts until verification is complete."}
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((message, index) => {
                    const isSystem = message.sender === "system";

                    return (
                      <div
                        key={`${message.sender}-${index}-${message.text}`}
                        className={`mb-4 flex max-w-[88%] gap-3 md:max-w-[68%] ${
                          isSystem ? "mx-auto block text-center" : message.sender === "me" ? "ml-auto" : "mr-auto"
                        }`}
                      >
                        {isSystem ? (
                          <div className="rounded-full border border-black/10 bg-[#faf8f5] px-4 py-2 text-xs font-medium text-slate-500">
                            {message.text}
                          </div>
                        ) : (
                          <div
                            className={`rounded-3xl px-4 py-3 shadow-sm ${
                              message.sender === "me"
                                ? "rounded-tr-md bg-slate-950 text-white"
                                : "rounded-tl-md border border-black/10 bg-[#faf8f5] text-slate-900"
                            }`}
                          >
                            <p className="break-words text-sm leading-6">{message.text}</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}

              {isTyping ? (
                <div className="mb-2 mr-auto flex w-fit gap-2 rounded-3xl rounded-tl-md border border-black/10 bg-[#faf8f5] px-5 py-4">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                </div>
              ) : null}

              <div ref={messagesEndRef} className="h-4" />
            </div>

            <footer className="border-t border-black/10 p-4">
              <div className="flex flex-col gap-3 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#ab5a3c]" />
                  {canSubmitReports
                    ? "18+ only. Premium reports are available during active matches."
                    : "18+ only. Free accounts can verify identity but do not get the report channel."}
                </div>
                <Link href="/community-guidelines" className="font-medium text-slate-900 transition hover:text-[#ab5a3c]">
                  Review rules
                </Link>
              </div>

              <div className="mt-4 flex items-center gap-2">
                <button
                  onClick={() => startNewSearch()}
                  className="group flex min-w-[72px] flex-col items-center justify-center rounded-2xl border border-black/10 bg-[#faf8f5] px-3 py-2 text-[#ab5a3c] transition-colors hover:bg-[#fff1e8]"
                >
                  <FastForward className="h-5 w-5 transition-transform group-hover:translate-x-0.5" />
                  <span className="mt-1 text-[10px] font-bold uppercase tracking-wider">Next</span>
                </button>

                <form onSubmit={sendMessage} className="flex h-14 flex-1 gap-2">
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
                    className="h-full flex-1 rounded-2xl border border-black/10 bg-[#faf8f5] px-4 text-base text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#e0b19f] disabled:opacity-50 sm:text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!input.trim() || status !== "connected"}
                    className="flex aspect-square h-full items-center justify-center rounded-2xl bg-slate-950 text-white transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Send className="h-5 w-5" />
                  </button>
                </form>
              </div>
            </footer>
          </div>
        </main>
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
