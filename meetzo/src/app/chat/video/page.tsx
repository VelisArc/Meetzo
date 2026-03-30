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
import Link from "next/link";
import Peer from "simple-peer";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { ProfileAvatar } from "@/components/profile-avatar";
import { ReportDialog } from "@/components/report-dialog";
import { socket } from "@/lib/socket";
import { matchPreferenceOptions, type MatchPreference } from "@/types/profile";

type VideoStatus = "idle" | "requesting" | "searching" | "connected";

type ActiveMatch = {
  uid: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
  planTier?: string | null;
  verified?: boolean;
};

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
  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);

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
      stranger?: {
        uid?: string | null;
        fullName?: string | null;
        avatarUrl?: string | null;
        planTier?: string | null;
        verified?: boolean;
      };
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
        fullName: data.stranger?.fullName ?? null,
        avatarUrl: data.stranger?.avatarUrl ?? null,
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

  const profileBadge = <ProfileAvatar src={profile.avatarUrl} alt="Your profile" className="h-11 w-11 border-white/10 bg-white/10 text-white/70" />;
  const matchBadge = <ProfileAvatar src={activeMatch?.avatarUrl} alt="Matched profile" className="h-11 w-11 border-white/10 bg-white/10 text-white/70" />;
  const matchName =
    activeMatch?.fullName?.trim() || (status === "connected" ? (activeMatch?.verified ? "Verified match" : "Pending match") : "No live match");
  const matchMeta =
    status === "connected"
      ? activeMatch?.verified
        ? "Identity checked profile"
        : "Signed-in pending profile"
      : status === "searching" || status === "requesting"
        ? "Searching for the next person"
        : "Ready when you are";

  return (
    <>
      <div className="flex h-dvh flex-col bg-[#08101f] text-white">
        <div className="relative flex-1 overflow-hidden">
          <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 h-full w-full object-cover" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(148,163,184,0.14),transparent_42%),linear-gradient(180deg,rgba(8,16,31,0.2),rgba(8,16,31,0.72))]" />

          <header className="absolute inset-x-0 top-0 z-20 px-3 py-3 sm:px-5">
            <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 rounded-full border border-white/10 bg-black/45 px-3 py-2.5 backdrop-blur-md">
              <div className="flex min-w-0 items-center gap-3">
                <Link
                  href="/account"
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white transition hover:bg-white/20"
                >
                  <ArrowLeft className="h-5 w-5" />
                </Link>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">Video chat</p>
                  <p className="truncate text-xs text-white/65">{verificationLane === "verified" ? "Verified lane" : "Pending lane"}</p>
                </div>
              </div>

              <div className="hidden min-w-[260px] items-center gap-3 rounded-full border border-white/10 bg-white/5 px-3 py-2 md:flex">
                {matchBadge}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{matchName}</p>
                  <p className="truncate text-xs text-white/65">{matchMeta}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={effectiveMatchPreference}
                  onChange={handlePreferenceChange}
                  disabled={!canUseGenderFilter}
                  className="h-11 w-[122px] rounded-full border border-white/10 bg-white/10 px-4 text-sm font-medium text-white outline-none disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {matchPreferenceOptions.map((option) => (
                    <option key={option.value} value={option.value} className="text-slate-950">
                      {option.label}
                    </option>
                  ))}
                </select>
                {canSubmitReports && status === "connected" && activeMatch?.uid ? (
                  <button
                    onClick={() => setReportOpen(true)}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-white/10 text-white/75 transition hover:border-red-200/80 hover:bg-red-500/15 hover:text-red-100"
                    title="Report user"
                  >
                    <AlertTriangle className="h-5 w-5" />
                  </button>
                ) : null}
                {profileBadge}
              </div>
            </div>
          </header>

          <div className="absolute left-3 top-20 z-20 flex flex-wrap items-center gap-2 sm:left-5">
            <div className="rounded-full border border-white/10 bg-black/45 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80 backdrop-blur-md">
              {status === "connected" ? "Live" : status === "searching" || status === "requesting" ? "Searching" : "Ready"}
            </div>
            <div className="rounded-full border border-white/10 bg-black/45 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/80 backdrop-blur-md">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5" />
                {verificationLane === "verified" ? "Verified only" : "Pending only"}
              </div>
            </div>
          </div>

          <div className="absolute right-3 top-20 z-20 max-w-[270px] rounded-[28px] border border-white/10 bg-black/45 p-4 text-white/80 backdrop-blur-md sm:right-5 md:hidden">
            <div className="flex items-center gap-3">
              {matchBadge}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">{matchName}</p>
                <p className="truncate text-xs text-white/65">{matchMeta}</p>
              </div>
            </div>
          </div>

          <div className="absolute right-3 top-[8.8rem] z-20 hidden max-w-[280px] rounded-[28px] border border-white/10 bg-black/45 p-4 text-white/80 backdrop-blur-md md:block">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/60">Lane status</p>
            <p className="mt-2 text-sm leading-6 text-white">{statusText}</p>
          </div>

          {localStream ? (
            <div className="absolute bottom-28 right-3 z-20 w-28 overflow-hidden rounded-[30px] border border-white/15 bg-slate-950 shadow-[0_18px_50px_rgba(15,23,42,0.42)] sm:bottom-6 sm:right-6 sm:w-40">
              <div className="relative">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`aspect-[3/4] w-full object-cover transition-opacity duration-300 ${isVideoOff ? "opacity-0" : "opacity-100"}`}
                  style={{ transform: "scaleX(-1)" }}
                />
                {isVideoOff ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950">
                    <VideoOff className="h-5 w-5 text-white/50" />
                    <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/50">Off</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {status !== "connected" ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center text-white">
              {status === "idle" && !localStream ? (
                <button
                  onClick={() => startMediaAndMatch()}
                  className="flex max-w-md flex-col items-center gap-4 rounded-[34px] border border-white/10 bg-white/[0.07] px-8 py-8 transition hover:border-white/20 hover:bg-white/10"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-white">
                    <Camera className="h-8 w-8" />
                  </div>
                  <div className="space-y-2">
                    <span className="block text-2xl font-semibold">Allow camera and start</span>
                    <p className="text-sm leading-6 text-white/70">
                      Your match status and profile stay in the top bar while the rest of the screen stays focused on the live video stage.
                    </p>
                  </div>
                </button>
              ) : status === "searching" || status === "requesting" ? (
                <div className="flex flex-col items-center">
                  <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.08]">
                    <Activity className="h-7 w-7 animate-spin text-white" />
                  </div>
                  <p className="font-heading text-2xl font-semibold tracking-wide text-white">{statusText}</p>
                  <p className="mt-3 max-w-md text-sm leading-6 text-white/70">
                    {verificationLane === "verified"
                      ? "Only verified video users are searched here."
                      : "Only pending signed-in video users are searched here."}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-5">
                  <p className="font-heading text-2xl font-semibold text-white">{statusText}</p>
                  <button
                    onClick={() => moveToNextMatch()}
                    disabled={!localStream}
                    className="rounded-full border border-white bg-white px-6 py-3 text-sm font-semibold text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Match new person
                  </button>
                </div>
              )}
            </div>
          ) : null}

          <div className="absolute inset-x-0 bottom-0 z-20 px-3 py-3 sm:px-5 sm:py-5">
            <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 rounded-full border border-white/10 bg-black/50 px-3 py-3 backdrop-blur-md sm:px-4">
              <Link href="/community-guidelines" className="text-xs font-medium text-white/70 transition hover:text-white">
                Rules
              </Link>
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleMute}
                  disabled={!localStream}
                  className={`inline-flex h-12 w-12 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isMuted
                      ? "border-red-200 bg-red-50 text-red-600"
                      : "border-white/10 bg-white/10 text-white hover:bg-white/20"
                  }`}
                  title={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
                </button>

                <button
                  onClick={toggleVideo}
                  disabled={!localStream}
                  className={`inline-flex h-12 w-12 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
                    isVideoOff
                      ? "border-red-200 bg-red-50 text-red-600"
                      : "border-white/10 bg-white/10 text-white hover:bg-white/20"
                  }`}
                  title={isVideoOff ? "Turn camera on" : "Turn camera off"}
                >
                  {isVideoOff ? <VideoOff className="h-5 w-5" /> : <VideoIcon className="h-5 w-5" />}
                </button>

                <button
                  onClick={() => moveToNextMatch()}
                  disabled={status === "requesting" || !localStream}
                  className="inline-flex h-12 items-center gap-2 rounded-full border border-white bg-white px-5 text-sm font-semibold text-slate-950 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <FastForward className="h-5 w-5" />
                  Next
                </button>
              </div>
            </div>
          </div>
        </div>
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
