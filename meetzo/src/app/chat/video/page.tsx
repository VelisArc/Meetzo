"use client";

import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Camera,
  FastForward,
  Mic,
  MicOff,
  ShieldCheck,
  Video as VideoIcon,
  VideoOff,
} from "lucide-react";
import Image from "next/image";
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
        <main className="mx-auto max-w-7xl px-0 sm:px-6 sm:py-6">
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
                    <p className="text-sm font-semibold text-slate-950">Video chat</p>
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
                  {canUseGenderFilter
                    ? "Filter changes instantly refresh this lane."
                    : "Free accounts stay on Everyone. Pending users still stay separate from verified users."}
                </p>
              </div>
            </div>

            <div className="flex-1 bg-[#0f172a] p-3 sm:p-4 md:p-5">
              <div className="relative mx-auto min-h-[58dvh] w-full overflow-hidden rounded-[2rem] border border-white/10 bg-slate-950 shadow-[0_30px_90px_rgba(2,6,23,0.45)] sm:min-h-[64dvh]">
                <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 h-full w-full object-cover" />

                <div className="absolute left-3 top-3 z-20 rounded-full border border-white/10 bg-black/45 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-white/80 backdrop-blur-sm">
                  {status === "connected" ? "Live match" : status === "searching" || status === "requesting" ? "Searching" : "Ready"}
                </div>

                <div className="absolute left-3 right-3 top-16 z-20 sm:left-auto sm:right-4 sm:top-4 sm:w-[320px]">
                  <div className="rounded-[1.4rem] border border-white/10 bg-black/35 p-3 text-white/80 backdrop-blur-sm">
                    <p className="text-sm font-semibold text-white">Lane status</p>
                    <p className="mt-1 text-sm leading-6">{statusText}</p>
                  </div>
                </div>

                {localStream ? (
                  <div className="absolute bottom-24 right-3 z-20 w-28 overflow-hidden rounded-[1.3rem] border border-white/15 bg-slate-950 shadow-[0_14px_40px_rgba(15,23,42,0.4)] sm:bottom-5 sm:right-5 sm:w-40">
                    <div className="relative">
                      <video
                        ref={localVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className={`aspect-[3/4] w-full object-cover transition-opacity duration-300 ${
                          isVideoOff ? "opacity-0" : "opacity-100"
                        }`}
                        style={{ transform: "scaleX(-1)" }}
                      />
                      {isVideoOff ? (
                        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950">
                          <VideoOff className="h-6 w-6 text-white/50" />
                          <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">Camera off</span>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {status !== "connected" ? (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[linear-gradient(180deg,rgba(15,23,42,0.78),rgba(15,23,42,0.88))] px-6 text-center text-white">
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
                            This page stays focused on video only. Once media access is granted, we place you in the matching lane for your account.
                          </p>
                        </div>
                      </button>
                    ) : status === "searching" || status === "requesting" ? (
                      <div className="flex flex-col items-center">
                        <Activity className="mb-6 h-12 w-12 animate-spin text-white" />
                        <p className="font-heading text-2xl font-semibold tracking-wide text-white">{statusText}</p>
                        <p className="mt-3 max-w-md text-sm leading-6 text-white/70">
                          {verificationLane === "verified"
                            ? "Only verified video users are searched here."
                            : "Only pending signed-in video users are searched here."}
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
              </div>
            </div>

            <footer className="border-t border-black/10 bg-white px-4 py-4 sm:px-5">
              <div className="mb-3 flex items-center justify-between gap-3 text-xs text-slate-500">
                <span>Keep face visible, do not share personal details, and leave immediately if anything feels unsafe.</span>
                <Link href="/community-guidelines" className="font-medium text-slate-900 transition hover:text-[#ab5a3c]">
                  Rules
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={toggleMute}
                  disabled={!localStream}
                  className={`inline-flex h-14 min-w-[64px] items-center justify-center rounded-2xl border px-4 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isMuted
                      ? "border-red-200 bg-red-50 text-red-600"
                      : "border-black/10 bg-[#faf8f5] text-slate-900 hover:bg-slate-100"
                  }`}
                  title={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                <button
                  onClick={toggleVideo}
                  disabled={!localStream}
                  className={`inline-flex h-14 min-w-[64px] items-center justify-center rounded-2xl border px-4 transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isVideoOff
                      ? "border-red-200 bg-red-50 text-red-600"
                      : "border-black/10 bg-[#faf8f5] text-slate-900 hover:bg-slate-100"
                  }`}
                  title={isVideoOff ? "Turn camera on" : "Turn camera off"}
                >
                  {isVideoOff ? <VideoOff className="h-5 w-5" /> : <VideoIcon className="h-5 w-5" />}
                </button>

                <button
                  onClick={() => moveToNextMatch()}
                  disabled={status === "requesting" || !localStream}
                  className="inline-flex h-14 items-center gap-2 rounded-2xl bg-slate-950 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FastForward className="h-5 w-5" />
                  {verificationLane === "verified" ? "Next verified" : "Next pending"}
                </button>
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
        mode="video"
        onClose={() => setReportOpen(false)}
        onSubmitted={() => moveToNextMatch("Report submitted. Finding someone new...")}
      />
    </>
  );
}
