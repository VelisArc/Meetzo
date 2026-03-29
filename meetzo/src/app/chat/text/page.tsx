"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Activity, AlertTriangle, ArrowLeft, FastForward, Send, ShieldCheck } from "lucide-react";
import Image from "next/image";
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

  const profileBadge = profile.avatarUrl ? (
    <Image
      src={profile.avatarUrl}
      alt="Profile"
      width={40}
      height={40}
      unoptimized
      className="h-10 w-10 rounded-full object-cover"
    />
  ) : (
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-950 text-sm font-semibold text-white">
      {(profile.fullName || user.email || "M").trim().charAt(0).toUpperCase()}
    </div>
  );

  return (
    <>
      <div className="min-h-dvh bg-[#f7f3ee] text-slate-900">
        <main className="mx-auto max-w-6xl px-0 sm:px-6 sm:py-6">
          <div className="flex min-h-dvh flex-col overflow-hidden bg-white sm:min-h-[calc(100dvh-48px)] sm:rounded-[2rem] sm:border sm:border-black/10 sm:shadow-[0_28px_80px_rgba(15,23,42,0.06)]">
            <header className="border-b border-black/10 px-4 py-3 sm:px-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Link
                    href="/account"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-black/10 bg-[#faf8f5] text-slate-900 transition hover:bg-slate-100"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </Link>
                  <div>
                    <p className="text-sm font-semibold text-slate-950">Text chat</p>
                    <p className="text-xs text-slate-500">
                      {verificationLane === "verified" ? "Verified lane" : "Pending lane"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={effectiveMatchPreference}
                    onChange={handlePreferenceChange}
                    disabled={!canUseGenderFilter}
                    className="max-w-[132px] rounded-full border border-black/10 bg-[#faf8f5] px-3 py-2 text-sm font-medium text-slate-900 outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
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
                      className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/10 bg-white text-slate-500 transition hover:text-red-500"
                      title="Report user"
                    >
                      <AlertTriangle className="h-5 w-5" />
                    </button>
                  ) : null}
                  {profileBadge}
                </div>
              </div>
            </header>

            <div className="border-b border-black/10 bg-[#fcfaf7] px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c]">
                  <ShieldCheck className="h-4 w-4" />
                  {verificationLane === "verified" ? "Verified only" : "Pending only"}
                </div>
                <p className="text-sm text-slate-500">
                  {status === "connected" ? "Chat stays on a separate page with quick next access." : statusText}
                </p>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto bg-[#fcfaf7] px-4 py-4 sm:px-6">
              {status === "searching" && messages.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#fff4ed] text-[#ab5a3c]">
                    <Activity className="h-7 w-7 animate-spin" />
                  </div>
                  <p className="mt-5 font-heading text-3xl font-semibold text-slate-950">{statusText}</p>
                  <p className="mt-3 max-w-md text-sm leading-7 text-slate-500">
                    {verificationLane === "verified"
                      ? "Only verified profiles are searched here."
                      : "Only pending signed-in profiles are searched here."}
                  </p>
                </div>
              ) : (
                <>
                  {messages.map((message, index) => {
                    const isSystem = message.sender === "system";

                    return (
                      <div
                        key={`${message.sender}-${index}-${message.text}`}
                        className={`mb-4 flex max-w-[92%] gap-3 md:max-w-[68%] ${
                          isSystem ? "mx-auto block text-center" : message.sender === "me" ? "ml-auto" : "mr-auto"
                        }`}
                      >
                        {isSystem ? (
                          <div className="rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-medium text-slate-500">
                            {message.text}
                          </div>
                        ) : (
                          <div
                            className={`rounded-3xl px-4 py-3 shadow-sm ${
                              message.sender === "me"
                                ? "rounded-tr-md bg-slate-950 text-white"
                                : "rounded-tl-md border border-black/10 bg-white text-slate-900"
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
                <div className="mb-2 mr-auto flex w-fit gap-2 rounded-3xl rounded-tl-md border border-black/10 bg-white px-5 py-4">
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:300ms]" />
                </div>
              ) : null}

              <div ref={messagesEndRef} className="h-4" />
            </div>

            <footer className="border-t border-black/10 bg-white px-4 py-4 sm:px-5">
              <div className="mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
                <span>
                  {canSubmitReports
                    ? "18+ only. Premium reports are available during active matches."
                    : "18+ only. Free accounts can verify identity but reports stay locked."}
                </span>
                <Link href="/community-guidelines" className="font-medium text-slate-900 transition hover:text-[#ab5a3c]">
                  Rules
                </Link>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => startNewSearch()}
                  className="inline-flex h-14 min-w-[82px] items-center justify-center gap-2 rounded-2xl border border-black/10 bg-[#faf8f5] px-4 text-[#ab5a3c] transition-colors hover:bg-[#fff1e8]"
                >
                  <FastForward className="h-5 w-5" />
                  <span className="text-xs font-bold uppercase tracking-wider">Next</span>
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
