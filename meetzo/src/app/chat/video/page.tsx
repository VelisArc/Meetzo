"use client";

import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
  Camera,
  FastForward,
  Mic,
  MicOff,
  ShieldCheck,
  Video as VideoIcon,
  VideoOff,
} from "lucide-react";
import Link from "next/link";
import Peer from "simple-peer";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { ReportDialog } from "@/components/report-dialog";
import { socket } from "@/lib/socket";
import { matchPreferenceOptions, type MatchPreference } from "@/types/profile";

type VideoStatus = "idle" | "requesting" | "searching" | "connected";

export default function VideoChat() {
  const { user, profile, loading, updateUserProfile } = useAppAuth();
  const verificationLane = profile?.isVerified ? "verified" : "pending";
  const [status, setStatus] = useState<VideoStatus>("idle");
  const [statusText, setStatusText] = useState(
    verificationLane === "verified"
      ? "Allow camera access to enter the verified video lane."
      : "Allow camera access to enter the pending video lane.",
  );
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [draftMatchPreference, setDraftMatchPreference] = useState<MatchPreference | null>(null);
  const [activeMatch, setActiveMatch] = useState<{ uid: string | null; planTier?: string | null; verified?: boolean } | null>(
    null,
  );

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<Peer.Instance | null>(null);

  const matchPreference = draftMatchPreference ?? profile?.matchPreference ?? "everyone";
  const canUseGenderFilter = Boolean(profile?.canUseGenderFilter);
  const canSubmitReports = Boolean(profile?.canUseSpecialReports);
  const effectiveMatchPreference = canUseGenderFilter ? matchPreference : "everyone";

  function queuePayload(nextPreference = effectiveMatchPreference) {
    return {
      mode: "video" as const,
      filters: { preferredGender: canUseGenderFilter ? nextPreference : "everyone" },
      profile: {
        uid: user?.uid ?? null,
        gender: profile?.gender ?? "prefer_not_to_say",
        verified: Boolean(profile?.isVerified),
      },
    };
  }

  function attachLocalStream(stream: MediaStream) {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = stream;
    }
  }

  function destroyPeer() {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }

    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }

  const setupPeer = useEffectEvent((initiator: boolean, stream: MediaStream) => {
    destroyPeer();

    const peer = new Peer({
      initiator,
      trickle: true,
      stream,
    });

    peer.on("signal", (data) => {
      socket.emit("webrtc_signal", data);
    });

    peer.on("stream", (remoteStream) => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
    });

    peer.on("close", () => {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = null;
      }
    });

    peer.on("error", () => {
      destroyPeer();
      setStatus("idle");
      setStatusText("The video connection dropped. Tap Next to try again.");
    });

    peerRef.current = peer;
  });

  async function ensureLocalStream() {
    if (localStreamRef.current) {
      attachLocalStream(localStreamRef.current);
      return localStreamRef.current;
    }

    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });

    localStreamRef.current = stream;
    setLocalStream(stream);
    attachLocalStream(stream);

    return stream;
  }

  async function startMediaAndMatch(nextPreference = effectiveMatchPreference) {
    try {
      setStatus("requesting");
      setStatusText("Requesting camera and microphone access...");
      setActiveMatch(null);

      await ensureLocalStream();

      if (!socket.connected) {
        socket.connect();
      }

      setStatus("searching");
      setStatusText(
        verificationLane === "verified"
          ? "Searching for a verified video match..."
          : "Searching for another pending video match...",
      );
      socket.emit("join_queue", queuePayload(nextPreference));
    } catch {
      setStatus("idle");
      setStatusText("Camera or microphone permission was denied. Allow access and try again.");
    }
  }

  function moveToNextMatch(
    message =
      verificationLane === "verified"
        ? "Searching for a verified video match..."
        : "Searching for another pending video match...",
    nextPreference = effectiveMatchPreference,
  ) {
    if (!localStreamRef.current) {
      setStatus("idle");
      setStatusText("Allow camera and microphone access to start.");
      return;
    }

    destroyPeer();
    setActiveMatch(null);

    if (!socket.connected) {
      socket.connect();
    }

    setStatus("searching");
    setStatusText(message);
    socket.emit("next");
    socket.emit("join_queue", queuePayload(nextPreference));
  }

  function toggleMute() {
    const nextMuted = !isMuted;

    localStreamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });

    setIsMuted(nextMuted);
  }

  function toggleVideo() {
    const nextVideoOff = !isVideoOff;

    localStreamRef.current?.getVideoTracks().forEach((track) => {
      track.enabled = !nextVideoOff;
    });

    setIsVideoOff(nextVideoOff);
  }

  async function handlePreferenceChange(event: ChangeEvent<HTMLSelectElement>) {
    if (!canUseGenderFilter) {
      return;
    }

    const nextPreference = event.target.value as MatchPreference;
    setDraftMatchPreference(nextPreference);
    await updateUserProfile({ matchPreference: nextPreference });

    if (localStreamRef.current) {
      moveToNextMatch(
        nextPreference === "everyone"
          ? "Refreshing your video queue..."
          : verificationLane === "verified"
            ? `Searching for verified ${nextPreference}...`
            : `Searching for pending-lane ${nextPreference}...`,
        nextPreference,
      );
    }
  }

  useEffect(() => {
    if (!user || !profile || profile.moderationStatus !== "clear") {
      return;
    }

    function handleWaiting(data: { message?: string }) {
      setStatus("searching");
      setStatusText(
        data.message ||
          (verificationLane === "verified"
            ? "Searching for a verified video match..."
            : "Searching for another pending video match..."),
      );
    }

    function handleMatchFound(data: {
      initiator?: boolean;
      stranger?: { uid?: string | null; planTier?: string | null; verified?: boolean };
    }) {
      const stream = localStreamRef.current;

      if (!stream) {
        setStatus("idle");
        setStatusText("Camera and microphone access is required before video chat can start.");
        return;
      }

      setStatus("connected");
      setStatusText(data.stranger?.verified ? "Verified live match connected" : "Pending live match connected");
      setActiveMatch({
        uid: data.stranger?.uid ?? null,
        planTier: data.stranger?.planTier ?? null,
        verified: Boolean(data.stranger?.verified),
      });
      setupPeer(Boolean(data.initiator), stream);
    }

    function handleSignal(data: Peer.SignalData) {
      if (peerRef.current && !peerRef.current.destroyed) {
        peerRef.current.signal(data);
      }
    }

    function handleStrangerDisconnected() {
      destroyPeer();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("The other person left. Tap Next to meet someone new.");
    }

    function handleConnectError() {
      destroyPeer();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("We could not reach the realtime server. Try again in a moment.");
    }

    function handleQueueError(data: { message?: string }) {
      destroyPeer();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText(data.message || "We could not place you into the video queue.");
    }

    function handleDisconnect(reason: string) {
      if (reason === "io client disconnect") {
        return;
      }

      destroyPeer();
      setActiveMatch(null);
      setStatus("idle");
      setStatusText("Connection lost. Tap Next to reconnect.");
    }

    socket.on("waiting", handleWaiting);
    socket.on("match_found", handleMatchFound);
    socket.on("webrtc_signal", handleSignal);
    socket.on("stranger_disconnected", handleStrangerDisconnected);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.on("queue_error", handleQueueError);

    return () => {
      socket.off("waiting", handleWaiting);
      socket.off("match_found", handleMatchFound);
      socket.off("webrtc_signal", handleSignal);
      socket.off("stranger_disconnected", handleStrangerDisconnected);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("queue_error", handleQueueError);
      destroyPeer();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      socket.disconnect();
    };
  }, [profile, user, verificationLane]);

  useEffect(() => {
    if (status === "idle" && !localStreamRef.current) {
      setStatusText(
        verificationLane === "verified"
          ? "Allow camera access to enter the verified video lane."
          : "Allow camera access to enter the pending video lane.",
      );
    }
  }, [status, verificationLane]);

  if (loading) {
    return <ChatAccessGate title="Preparing video chat" description="Loading your account and verification state." />;
  }

  if (!user || !profile) {
    return (
      <ChatAccessGate
        title="Sign in to enter video chat"
        description="Video chat now uses authenticated accounts so moderation, verification, and filters stay connected to your profile."
      />
    );
  }

  if (profile.moderationStatus !== "clear") {
    return (
      <ChatAccessGate
        title="Video chat is temporarily unavailable on this account"
        description="This account is under a moderation hold right now. Clear the hold inside your account before opening video chat."
      />
    );
  }

  return (
    <>
      <div className="min-h-dvh bg-[#f7f3ee] text-slate-900">
        <header className="border-b border-black/10 bg-white/90 backdrop-blur-sm">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
            <div>
              <Link href="/" className="font-heading text-2xl font-semibold tracking-tight text-slate-950">
                Meetzo
              </Link>
              <p className="mt-1 text-sm text-slate-500">{statusText}</p>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-2 rounded-full border border-[#edd7cb] bg-[#fff4ed] px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#ab5a3c] md:flex">
                <ShieldCheck className="h-4 w-4" />
                {verificationLane === "verified" ? "Verified video lane" : "Pending video lane"}
              </div>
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

        <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 xl:grid-cols-[0.35fr_0.65fr]">
          <aside className="space-y-5">
            <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Queue controls</p>
              <div className="mt-5 space-y-4">
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-slate-800">Who do you want to match with?</span>
                  <select
                    value={effectiveMatchPreference}
                    onChange={handlePreferenceChange}
                    disabled={!canUseGenderFilter}
                    className="w-full rounded-2xl border border-black/10 bg-[#faf8f5] px-4 py-3 text-base text-slate-900 outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 sm:text-sm"
                  >
                    {matchPreferenceOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <p className="mt-2 text-sm leading-6 text-slate-500">
                    {canUseGenderFilter
                      ? "Premium filter access is active."
                      : "Free accounts stay on Everyone. Upgrade inside your account to unlock gender filters."}
                  </p>
                </label>

                <div className="rounded-[1.5rem] border border-black/10 bg-[#faf8f5] p-4">
                  <p className="text-sm font-semibold text-slate-950">
                    {verificationLane === "verified" ? "Verified account" : "Pending identity lane"}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {verificationLane === "verified"
                      ? "Your selected gender, locked photo, and verified status travel with this queue request."
                      : "You can chat after sign-in, but pending identities only match with other pending users."}
                  </p>
                </div>

                <div className="rounded-[1.5rem] border border-[#ecd4ca] bg-[#fff6f1] p-4 text-sm leading-6 text-[#7b4a38]">
                  Never share phone numbers, payment details, address, or private social handles in video chat.
                </div>
              </div>
            </div>

            <div className="rounded-[2rem] border border-black/10 bg-white p-6 shadow-[0_24px_70px_rgba(15,23,42,0.06)]">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Local preview</p>
              <div className="mt-4 overflow-hidden rounded-[1.5rem] border border-black/10 bg-slate-950">
                {localStream ? (
                  <div className="relative">
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`aspect-[4/3] w-full object-cover transition-opacity duration-300 ${
                        isVideoOff ? "opacity-0" : "opacity-100"
                      }`}
                      style={{ transform: "scaleX(-1)" }}
                    />
                    {isVideoOff ? (
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950">
                        <VideoOff className="h-8 w-8 text-white/50" />
                        <span className="text-xs font-semibold tracking-[0.2em] text-white/50">CAMERA OFF</span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center text-white/45">
                    Camera preview will appear here
                  </div>
                )}
              </div>
            </div>
          </aside>

          <section className="overflow-hidden rounded-[2rem] border border-black/10 bg-white shadow-[0_28px_80px_rgba(15,23,42,0.06)]">
            <div className="relative min-h-[70dvh] bg-slate-950">
              <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 h-full w-full object-cover" />

              {status !== "connected" ? (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[linear-gradient(180deg,rgba(15,23,42,0.85),rgba(15,23,42,0.92))] px-6 text-center text-white">
                  {status === "idle" && !localStream ? (
                    <button
                      onClick={() => startMediaAndMatch()}
                      className="group flex max-w-md flex-col items-center gap-5 rounded-[1.75rem] border border-white/10 bg-white/5 p-8 shadow-lg transition hover:border-white/20 hover:bg-white/10 md:p-10"
                    >
                      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-white/10 text-white transition-transform group-hover:scale-105">
                        <Camera className="h-10 w-10" />
                      </div>
                      <div className="space-y-2">
                        <span className="block text-2xl font-semibold">Allow camera and start</span>
                        <p className="text-sm leading-6 text-white/70">
                          We only need temporary camera and microphone access to place you into the correct live queue.
                        </p>
                      </div>
                    </button>
                  ) : status === "searching" || status === "requesting" ? (
                    <div className="flex flex-col items-center">
                      <Activity className="mb-6 h-12 w-12 animate-spin text-white" />
                      <p className="font-heading text-2xl font-semibold tracking-wide text-white">{statusText}</p>
                      <p className="mt-3 max-w-md text-sm leading-6 text-white/70">
                        Stay respectful, keep your face visible, and leave immediately if anything feels unsafe.
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-6">
                      <p className="font-heading text-2xl font-semibold text-white">{statusText}</p>
                      <button
                        onClick={() => moveToNextMatch()}
                        disabled={!localStream}
                        className="rounded-full bg-white px-8 py-4 text-sm font-semibold tracking-wide text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        Match new person
                      </button>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="absolute inset-x-0 bottom-0 z-20 p-4 sm:p-6">
                <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-3 rounded-[1.75rem] border border-white/10 bg-black/45 p-3 backdrop-blur-sm">
                  <button
                    onClick={toggleMute}
                    disabled={!localStream}
                    className={`rounded-2xl p-4 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isMuted ? "bg-red-500 text-white" : "bg-white/10 text-white hover:bg-white/20"
                    }`}
                    title={isMuted ? "Unmute" : "Mute"}
                  >
                    {isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
                  </button>

                  <button
                    onClick={toggleVideo}
                    disabled={!localStream}
                    className={`rounded-2xl p-4 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                      isVideoOff ? "bg-red-500 text-white" : "bg-white/10 text-white hover:bg-white/20"
                    }`}
                    title={isVideoOff ? "Turn camera on" : "Turn camera off"}
                  >
                    {isVideoOff ? <VideoOff className="h-6 w-6" /> : <VideoIcon className="h-6 w-6" />}
                  </button>

                  <button
                    onClick={() => moveToNextMatch()}
                    disabled={status === "requesting" || !localStream}
                    className="inline-flex items-center gap-3 rounded-2xl bg-white px-6 py-4 text-sm font-semibold text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FastForward className="h-5 w-5" />
                    {verificationLane === "verified" ? "Next verified match" : "Next pending match"}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </main>
      </div>

      <ReportDialog
        open={reportOpen && canSubmitReports && Boolean(activeMatch?.uid)}
        reporterUid={user.uid}
        targetUid={activeMatch?.uid ?? null}
        isPremium={canSubmitReports}
        mode="video"
        onClose={() => setReportOpen(false)}
        onSubmitted={() => moveToNextMatch("Report submitted. Finding someone new...")}
      />
    </>
  );
}
