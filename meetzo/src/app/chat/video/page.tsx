"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Clock3,
  FastForward,
  LogOut,
  Mic,
  MicOff,
  ShieldCheck,
  TimerReset,
  Video as VideoIcon,
  VideoOff,
} from "lucide-react";
import Link from "next/link";
import Peer from "simple-peer";

import { useAppAuth } from "@/components/auth-provider";
import { ChatAccessGate } from "@/components/chat-access-gate";
import { SafetyAgreementModal } from "@/components/safety-agreement-modal";

import { ProfileAvatar } from "@/components/profile-avatar";
import { ReportDialog } from "@/components/report-dialog";
import { showToast } from "@/components/toast";
import { formatElapsedTime, formatWaitTime, getElapsedSeconds, normalizeTimestamp } from "@/lib/chat-session";
import { socket } from "@/lib/socket";
import { matchPreferenceOptions, type MatchPreference } from "@/types/profile";

type VideoStatus = "idle" | "requesting" | "searching" | "connected";

type ActiveMatch = {
  uid: string | null;
  roomId?: string;
  fullName?: string | null;
  avatarUrl?: string | null;
  planTier?: string | null;
  verified?: boolean;
  matchedAt?: number;
  waitMs?: number;
  lane?: "verified" | "pending";
  preference?: MatchPreference;
};

type LastVideoSession = {
  matchName: string;
  endedReason: string;
  endedAt: number;
  durationSeconds: number;
  waitMs?: number;
};

function syncVideoElementStream(video: HTMLVideoElement | null, stream: MediaStream | null) {
  if (!video) {
    return;
  }

  if (video.srcObject !== stream) {
    video.srcObject = stream;
  }

  if (!stream) {
    return;
  }

  const playPromise = video.play();

  if (playPromise && typeof playPromise.catch === "function") {
    playPromise.catch(() => undefined);
  }
}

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
  const [agreedToSafety, setAgreedToSafety] = useState(false);
  const [videoQuality, setVideoQuality] = useState<"hd" | "sd">("hd");
  const [reportOpen, setReportOpen] = useState(false);
  const [draftMatchPreference, setDraftMatchPreference] = useState<MatchPreference | null>(null);
  const [activeMatch, setActiveMatch] = useState<ActiveMatch | null>(null);
  const [queuedAt, setQueuedAt] = useState<number | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [lastSession, setLastSession] = useState<LastVideoSession | null>(null);

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerRef = useRef<Peer.Instance | null>(null);
  const resumeOnReconnectRef = useRef(false);
  const activeMatchRef = useRef<ActiveMatch | null>(activeMatch);
  const sessionStartedAtRef = useRef<number | null>(sessionStartedAt);
  const matchPreference = draftMatchPreference ?? profile?.matchPreference ?? "everyone";
  const canUseGenderFilter = Boolean(profile?.canUseGenderFilter);
  const canSubmitReports = Boolean(profile?.canUseSpecialReports);
  const effectiveMatchPreference = canUseGenderFilter ? matchPreference : "everyone";
  const userRef = useRef(user);
  const profileRef = useRef(profile);
  const verificationLaneRef = useRef(verificationLane);
  const reconnectPreferenceRef = useRef<MatchPreference>(effectiveMatchPreference);

  userRef.current = user;
  profileRef.current = profile;
  verificationLaneRef.current = verificationLane;
  reconnectPreferenceRef.current = effectiveMatchPreference;
  activeMatchRef.current = activeMatch;
  sessionStartedAtRef.current = sessionStartedAt;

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

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const finalizeActiveSession = useCallback((endedReason: string, endedAt = Date.now(), durationMs?: number) => {
    const startedAt = sessionStartedAtRef.current;
    const currentMatch = activeMatchRef.current;

    if (startedAt && currentMatch) {
      setLastSession({
        matchName:
          currentMatch.fullName?.trim() ||
          (currentMatch.verified ? "Verified match" : "Pending match"),
        endedReason,
        endedAt,
        durationSeconds:
          typeof durationMs === "number" && Number.isFinite(durationMs)
            ? Math.max(0, Math.floor(durationMs / 1000))
            : getElapsedSeconds(startedAt, endedAt),
        waitMs: currentMatch.waitMs,
      });
    }

    sessionStartedAtRef.current = null;
    setSessionStartedAt(null);
  }, []);

  const buildQueuePayload = useCallback((nextPreference = reconnectPreferenceRef.current) => {
    const currentUser = userRef.current;
    const currentProfile = profileRef.current;

    if (!currentUser || !currentProfile) {
      return null;
    }

    return {
      mode: "video" as const,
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

  function attachLocalStream(stream: MediaStream) {
    syncVideoElementStream(localVideoRef.current, stream);
  }

  function destroyPeer() {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }

    if (remoteVideoRef.current) {
      syncVideoElementStream(remoteVideoRef.current, null);
    }
  }

  const setupPeer = useEffectEvent((initiator: boolean, stream: MediaStream) => {
    destroyPeer();

    const peer = new Peer({
      initiator,
      trickle: true,
      stream,
      config: {
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:global.stun.twilio.com:3478" },
        ],
      },
    });

    peer.on("signal", (data) => {
      socket.emit("webrtc_signal", data);
    });

    peer.on("stream", (remoteStream) => {
      syncVideoElementStream(remoteVideoRef.current, remoteStream);
    });

    peer.on("close", () => {
      syncVideoElementStream(remoteVideoRef.current, null);
    });

    peer.on("error", () => {
      destroyPeer();
      setStatus("idle");
      setStatusText("The video connection dropped. Tap Next to try again.");
    });

    peerRef.current = peer;
  });

  const currentQualityRef = useRef<"hd" | "sd">(videoQuality);

  async function ensureLocalStream(quality: "hd" | "sd" = videoQuality) {
    if (localStreamRef.current && currentQualityRef.current === quality) {
      attachLocalStream(localStreamRef.current);
      return localStreamRef.current;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
    }

    const videoConstraints = quality === "hd"
      ? { width: { ideal: 1280 }, height: { ideal: 720 } }
      : { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } };

    const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: true });

    if (isMuted) stream.getAudioTracks().forEach(track => track.enabled = false);
    if (isVideoOff) stream.getVideoTracks().forEach(track => track.enabled = false);

    localStreamRef.current = stream;
    currentQualityRef.current = quality;
    setLocalStream(stream);
    attachLocalStream(stream);

    return stream;
  }

  useEffect(() => {
    syncVideoElementStream(localVideoRef.current, localStream);
  }, [localStream]);

  async function startMediaAndMatch(nextPreference = effectiveMatchPreference) {
    try {
      finalizeActiveSession("You started a new video search.");
      resumeOnReconnectRef.current = true;
      reconnectPreferenceRef.current = nextPreference;
      const nextQueuedAt = Date.now();
      setStatus("requesting");
      setStatusText("Requesting camera and microphone access...");
      setActiveMatch(null);
      activeMatchRef.current = null;
      setQueuedAt(nextQueuedAt);

      await ensureLocalStream();

      if (!socket.connected) {
        socket.connect();
      } else {
        emitJoinQueue(nextPreference);
      }

      setStatus("searching");
      setStatusText(
        verificationLane === "verified"
          ? "Searching for a verified video match..."
          : "Searching for another pending video match...",
      );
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
    finalizeActiveSession("You moved to the next match.");

    if (!localStreamRef.current) {
      resumeOnReconnectRef.current = false;
      setStatus("idle");
      setStatusText("Allow camera and microphone access to start.");
      return;
    }

    destroyPeer();
    setActiveMatch(null);
    activeMatchRef.current = null;
    resumeOnReconnectRef.current = true;
    reconnectPreferenceRef.current = nextPreference;
    setQueuedAt(Date.now());

    if (!socket.connected) {
      socket.connect();
    } else {
      socket.emit("next");
      emitJoinQueue(nextPreference);
    }

    setStatus("searching");
    setStatusText(message);
  }

  function endVideoSession() {
    finalizeActiveSession("You ended the video chat.");
    destroyPeer();
    resumeOnReconnectRef.current = false;
    socket.emit("next");
    socket.disconnect();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setActiveMatch(null);
    activeMatchRef.current = null;
    setQueuedAt(null);
    setStatus("idle");
    setStatusText(
      verificationLane === "verified"
        ? "Video chat ended. Allow camera access to start another verified lane session."
        : "Video chat ended. Allow camera access to start another pending lane session.",
    );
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

  async function toggleVideoQuality() {
    const nextQuality = videoQuality === "hd" ? "sd" : "hd";
    setVideoQuality(nextQuality);

    if (localStreamRef.current) {
      const oldStream = localStreamRef.current;
      const newStream = await ensureLocalStream(nextQuality);

      if (peerRef.current) {
        const peer = peerRef.current;
        const oldVideoTrack = oldStream.getVideoTracks()[0];
        const newVideoTrack = newStream.getVideoTracks()[0];

        if (oldVideoTrack && newVideoTrack) {
          peer.replaceTrack(oldVideoTrack, newVideoTrack, oldStream);
        }

        const oldAudioTrack = oldStream.getAudioTracks()[0];
        const newAudioTrack = newStream.getAudioTracks()[0];

        if (oldAudioTrack && newAudioTrack) {
          peer.replaceTrack(oldAudioTrack, newAudioTrack, oldStream);
        }
      }
    }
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
    const currentUser = userRef.current;
    const currentProfile = profileRef.current;

    if (!currentUser || !currentProfile || currentProfile.moderationStatus !== "clear") {
      return;
    }

    function handleWaiting(data: { message?: string; queuedAt?: number }) {
      resumeOnReconnectRef.current = true;
      setStatus("searching");
      setQueuedAt(normalizeTimestamp(data.queuedAt));
      setStatusText(
        data.message ||
          (verificationLaneRef.current === "verified"
            ? "Searching for a verified video match..."
            : "Searching for another pending video match..."),
      );
    }

    function handleMatchFound(data: {
      roomId?: string;
      initiator?: boolean;
      matchedAt?: number;
      waitMs?: number;
      lane?: "verified" | "pending";
      preference?: MatchPreference;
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

      const matchedAt = normalizeTimestamp(data.matchedAt);
      const nextMatch = {
        uid: data.stranger?.uid ?? null,
        roomId: data.roomId,
        fullName: data.stranger?.fullName ?? null,
        avatarUrl: data.stranger?.avatarUrl ?? null,
        planTier: data.stranger?.planTier ?? null,
        verified: Boolean(data.stranger?.verified),
        matchedAt,
        waitMs: typeof data.waitMs === "number" ? data.waitMs : undefined,
        lane: data.lane,
        preference: data.preference,
      } satisfies ActiveMatch;

      setStatus("connected");
      setStatusText(data.stranger?.verified ? "Verified live match connected" : "Pending live match connected");
      setQueuedAt(null);
      setSessionStartedAt(matchedAt);
      setLastSession(null);
      setActiveMatch(nextMatch);
      sessionStartedAtRef.current = matchedAt;
      activeMatchRef.current = nextMatch;
      setupPeer(Boolean(data.initiator), stream);
    }

    function handleConnect() {
      if (!resumeOnReconnectRef.current || !localStreamRef.current) {
        return;
      }

      setStatus("searching");
      setStatusText("Realtime connection restored. Finding a video match...");
      setQueuedAt(Date.now());
      emitJoinQueue(reconnectPreferenceRef.current);
    }

    function handleSignal(data: unknown) {
      if (peerRef.current && !peerRef.current.destroyed) {
        peerRef.current.signal(data as Peer.SignalData);
      }
    }

    function handleStrangerDisconnected(data?: { endedAt?: number; durationMs?: number }) {
      destroyPeer();
      finalizeActiveSession("The other person left.", normalizeTimestamp(data?.endedAt), data?.durationMs);
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      activeMatchRef.current = null;
      setStatus("idle");
      setStatusText("The other person left. Tap Next to meet someone new.");
      showToast("Match left the chat", "info");
    }

    function handleConnectError() {
      destroyPeer();
      setActiveMatch(null);
      setStatus("searching");
      setStatusText("Realtime server is reconnecting. Hold on...");
      showToast("Connection error. Reconnecting...", "error");
    }

    function handleQueueError(data: { message?: string }) {
      destroyPeer();
      finalizeActiveSession("Queue closed the session.");
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      activeMatchRef.current = null;
      setQueuedAt(null);
      setStatus("idle");
      setStatusText(data.message || "We could not place you into the video queue.");
      showToast(data.message || "Queue error", "error");
    }

    function handleSessionReplaced(data: { message?: string }) {
      destroyPeer();
      finalizeActiveSession("Session replaced on another device.");
      resumeOnReconnectRef.current = false;
      setActiveMatch(null);
      activeMatchRef.current = null;
      setQueuedAt(null);
      setStatus("idle");
      setStatusText(data.message || "This account joined from another device. You were removed from video chat.");
      socket.disconnect();
    }

    function handleDisconnect(reason: string) {
      if (reason === "io client disconnect") {
        return;
      }

      destroyPeer();
      finalizeActiveSession("Realtime connection dropped.");
      setActiveMatch(null);
      activeMatchRef.current = null;
      setQueuedAt(Date.now());
      setStatus("searching");
      setStatusText("Connection lost. Reconnecting you to the video queue...");
    }

    socket.on("connect", handleConnect);
    socket.on("waiting", handleWaiting);
    socket.on("match_found", handleMatchFound);
    socket.on("webrtc_signal", handleSignal);
    socket.on("stranger_disconnected", handleStrangerDisconnected);
    socket.on("connect_error", handleConnectError);
    socket.on("disconnect", handleDisconnect);
    socket.on("queue_error", handleQueueError);
    socket.on("session_replaced", handleSessionReplaced);

    return () => {
      socket.off("waiting", handleWaiting);
      socket.off("connect", handleConnect);
      socket.off("match_found", handleMatchFound);
      socket.off("webrtc_signal", handleSignal);
      socket.off("stranger_disconnected", handleStrangerDisconnected);
      socket.off("connect_error", handleConnectError);
      socket.off("disconnect", handleDisconnect);
      socket.off("queue_error", handleQueueError);
      socket.off("session_replaced", handleSessionReplaced);
      finalizeActiveSession("Video page closed.");
      destroyPeer();
      localStreamRef.current?.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
      setLocalStream(null);
      resumeOnReconnectRef.current = false;
      socket.disconnect();
    };
  }, [emitJoinQueue, finalizeActiveSession, profile?.moderationStatus, user?.uid]);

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
  const liveDuration = getElapsedSeconds(sessionStartedAt, now);
  const waitingDuration = status === "searching" || status === "requesting" ? getElapsedSeconds(queuedAt, now) : 0;
  const reportContext = [
    "mode: video",
    `room: ${activeMatch?.roomId ?? "unknown"}`,
    `lane: ${activeMatch?.lane ?? verificationLane}`,
    `call_time: ${formatElapsedTime(liveDuration)}`,
    `queue_wait: ${formatWaitTime(activeMatch?.waitMs)}`,
    `quality: ${videoQuality}`,
    `mic: ${isMuted ? "muted" : "on"}`,
    `camera: ${isVideoOff ? "off" : "on"}`,
  ].join("\n");

  if (!agreedToSafety) {
    return <SafetyAgreementModal onAgree={() => setAgreedToSafety(true)} />;
  }
  const compactStatusLabel = status === "connected" ? "Live match active" : status === "searching" || status === "requesting" ? "Searching" : "Ready";

  return (
    <>
      <div className="flex h-dvh overflow-hidden overscroll-none flex-col bg-background text-foreground">
        <div className="relative flex-1 overflow-hidden">
          <video ref={remoteVideoRef} autoPlay playsInline className="absolute inset-0 h-full w-full bg-black object-cover" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-slate-950/72 via-slate-950/22 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-slate-950/70 via-slate-950/18 to-transparent" />

          <header className="absolute inset-x-0 top-0 z-20 border-b border-border bg-surface-1/80 ">
            <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5">
              <div className="flex min-w-0 items-center gap-3">
                <Link
                  href="/account"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border bg-surface-1  text-foreground transition hover:bg-surface-1  sm:h-10 sm:w-10"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">Video chat</p>
                  <p className="hidden truncate text-xs text-foreground/65 sm:block">
                    {verificationLane === "verified" ? "Verified lane" : "Pending lane"}
                  </p>
                </div>
              </div>

              <div className="order-3 flex basis-full items-center gap-2 overflow-x-auto pt-0.5 sm:order-2 sm:min-w-0 sm:flex-1 sm:basis-auto sm:flex-wrap sm:overflow-visible sm:pt-0">
                <div className="rounded-full border border-border bg-surface-1  px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] whitespace-nowrap text-foreground/75 sm:px-3 sm:py-2 sm:text-[10px]">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {verificationLane === "verified" ? "Verified only" : "Pending only"}
                  </div>
                </div>
                <div className="rounded-full border border-border bg-surface-1  px-3 py-1.5 text-[11px] font-medium whitespace-nowrap text-foreground/70 sm:min-w-[180px] sm:flex-1 sm:px-4 sm:py-2 sm:text-xs">
                  <span className="sm:hidden">{compactStatusLabel}</span>
                  <span className="hidden sm:inline">{status === "connected" ? "Live match active" : statusText}</span>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-1 px-3 py-1.5 text-[11px] font-semibold whitespace-nowrap text-foreground sm:py-2 sm:text-xs">
                  <Clock3 className="h-3.5 w-3.5 text-primary" />
                  {status === "connected" ? formatElapsedTime(liveDuration) : `Wait ${formatElapsedTime(waitingDuration)}`}
                </div>
                <div className="hidden items-center gap-1.5 rounded-full border border-border bg-surface-1 px-3 py-2 text-xs font-semibold whitespace-nowrap text-foreground md:inline-flex">
                  <TimerReset className="h-3.5 w-3.5 text-secondary" />
                  {formatWaitTime(activeMatch?.waitMs ?? lastSession?.waitMs)}
                </div>
                <div className="flex min-w-[148px] items-center gap-2 rounded-full border border-border bg-surface-1  px-2 py-1.5 sm:min-w-[190px] sm:max-w-full sm:gap-3">
                  <ProfileAvatar src={activeMatch?.avatarUrl} alt={matchName} seed={activeMatch?.uid} className="h-8 w-8 border-border bg-surface-1  text-foreground/70 sm:h-9 sm:w-9" />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold text-foreground sm:text-sm">{matchName}</p>
                    <p className="hidden truncate text-xs text-foreground/65 sm:block">{matchMeta}</p>
                  </div>
                </div>
              </div>

              <div className="order-2 ml-auto flex items-center gap-2 sm:order-3">
                <select
                  value={effectiveMatchPreference}
                  onChange={handlePreferenceChange}
                  disabled={!canUseGenderFilter}
                  className="h-9 w-[112px] rounded-full border border-border bg-surface-1 px-3 text-sm font-medium text-foreground shadow-xl outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:h-10 sm:w-[124px] sm:px-4"
                >
                  {matchPreferenceOptions.map((option) => (
                    <option key={option.value} value={option.value} className="text-foreground font-medium">
                      {option.label}
                    </option>
                  ))}
                </select>
                {canSubmitReports && status === "connected" && activeMatch?.uid ? (
                  <button
                    onClick={() => setReportOpen(true)}
                    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface-1  text-foreground/75 transition hover:border-accent hover:bg-accent/10 hover:text-accent sm:h-10 sm:w-10"
                    title="Report user"
                  >
                    <AlertTriangle className="h-4 w-4" />
                  </button>
                ) : null}
                <ProfileAvatar src={profile.avatarUrl} alt={profile.fullName} seed={profile.uid} className="h-9 w-9 border-border bg-surface-1  text-foreground/70 sm:h-10 sm:w-10" />
              </div>
            </div>
          </header>

              {localStream ? (
            <div className="absolute bottom-[4.4rem] right-2.5 z-20 w-20 overflow-hidden rounded-lg border border-white/15 bg-slate-950 shadow-[0_18px_50px_rgba(15,23,42,0.42)] sm:bottom-24 sm:right-4 sm:w-36">
              <div className="relative">
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`aspect-[3/4] w-full bg-black object-cover transition-opacity duration-300 ${isVideoOff ? "opacity-0" : "opacity-100"}`}
                  style={{ transform: "scaleX(-1)" }}
                />
                {isVideoOff ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/95">
                    <VideoOff className="h-5 w-5 text-white/60" />
                    <span className="text-[10px] font-semibold uppercase text-white/60">Off</span>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {lastSession && status !== "connected" ? (
            <div className="absolute inset-x-2.5 top-28 z-20 mx-auto max-w-2xl rounded-md border border-white/20 bg-surface-1/92 px-4 py-3 text-sm text-muted shadow-[0_18px_50px_rgba(15,23,42,0.24)] backdrop-blur sm:inset-x-4 sm:top-24">
              Last call with <span className="font-semibold text-foreground">{lastSession.matchName}</span> lasted{" "}
              <span className="font-semibold text-foreground">{formatElapsedTime(lastSession.durationSeconds)}</span>, waited{" "}
              <span className="font-semibold text-foreground">{formatWaitTime(lastSession.waitMs)}</span>, and ended because{" "}
              {lastSession.endedReason.toLowerCase()}
            </div>
          ) : null}

          {status !== "connected" ? (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-5 text-center text-foreground sm:px-6">
              {status === "idle" && !localStream ? (
                <button
                  onClick={() => startMediaAndMatch()}
                className="flex max-w-[19rem] flex-col items-center gap-4 rounded-lg border border-white/18 bg-white/90 px-6 py-7 text-foreground shadow-[0_22px_70px_rgba(15,23,42,0.22)] backdrop-blur-xl transition hover:border-white/30 hover:bg-white sm:max-w-md sm:px-8 sm:py-8"
                >
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-surface-1  text-foreground sm:h-16 sm:w-16">
                    <Camera className="h-8 w-8" />
                  </div>
                  <div className="space-y-2">
                    <span className="block text-xl font-semibold sm:text-lg">Allow camera and start</span>
                    <p className="text-sm leading-6 text-muted">
                      Grant access once and the rest of the screen stays focused on the live stage.
                    </p>
                  </div>
                </button>
              ) : status === "searching" || status === "requesting" ? (
                <div className="flex flex-col items-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full border border-border bg-surface-1 backdrop-blur-xl sm:mb-5 sm:h-16 sm:w-16">
                    <Activity className="h-7 w-7 animate-spin text-foreground" />
                  </div>
                  <p className="font-heading text-xl font-semibold text-white sm:text-lg">{statusText}</p>
                  <p className="mt-2 max-w-md text-sm leading-6 text-white/75 sm:mt-3">
                    {verificationLane === "verified"
                      ? "Only verified video users are searched here."
                      : "Only pending signed-in video users are searched here."}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-5">
                  <p className="font-heading text-lg font-semibold text-white">{statusText}</p>
                  <button
                    onClick={() => moveToNextMatch()}
                    disabled={!localStream}
                    className="rounded-full border border-white/20 bg-surface-1 px-6 py-3 text-sm font-semibold text-foreground backdrop-blur-xl transition hover:bg-surface-1 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Match new person
                  </button>
                </div>
              )}
            </div>
          ) : null}

          <footer className="absolute inset-x-0 bottom-0 z-20 border-t border-border bg-surface-1/80 ">
            <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-2.5 py-2 sm:px-4 sm:py-3">
              <div className="min-w-0">
                <Link href="/community-guidelines" className="text-xs font-medium text-foreground/70 transition hover:text-foreground">
                  Rules
                </Link>
                <p className="hidden text-xs font-semibold text-foreground sm:block">
                  {status === "connected" ? `Call ${formatElapsedTime(liveDuration)}` : `Wait ${formatElapsedTime(waitingDuration)}`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={toggleMute}
                  disabled={!localStream}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:w-11 ${
                    isMuted
                      ? "border-red-200 bg-red-500/10 text-red-600"
                      : "border-border bg-surface-1  text-foreground hover:bg-surface-1 "
                  }`}
                  title={isMuted ? "Unmute" : "Mute"}
                >
                  {isMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>

                <button
                  onClick={toggleVideoQuality}
                  disabled={!localStream}
                  className="inline-flex h-10 w-12 items-center justify-center rounded-full border border-border bg-surface-1 text-[10px] font-bold uppercase tracking-wider text-foreground transition hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:w-14"
                  title={`Switch to ${videoQuality === "hd" ? "SD" : "HD"} quality`}
                >
                  {videoQuality}
                </button>

                <button
                  onClick={toggleVideo}
                  disabled={!localStream}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:w-11 ${
                    isVideoOff
                      ? "border-red-200 bg-red-500/10 text-red-600"
                      : "border-border bg-surface-1  text-foreground hover:bg-surface-1 "
                  }`}
                  title={isVideoOff ? "Turn camera on" : "Turn camera off"}
                >
                  {isVideoOff ? <VideoOff className="h-4 w-4" /> : <VideoIcon className="h-4 w-4" />}
                </button>

                <button
                  onClick={() => moveToNextMatch()}
                  disabled={status === "requesting" || !localStream}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/20 bg-surface-1 px-4 text-sm font-semibold text-foreground backdrop-blur-xl transition hover:bg-surface-1 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:gap-2 sm:px-5"
                >
                  <FastForward className="h-4 w-4" />
                  Next
                </button>

                <button
                  onClick={endVideoSession}
                  disabled={status === "idle" && !localStream}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-surface-1 px-4 text-sm font-semibold text-muted transition hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:gap-2 sm:px-5"
                >
                  <LogOut className="h-4 w-4" />
                  <span className="hidden sm:inline">End</span>
                </button>
              </div>
            </div>
          </footer>
        </div>
      </div>

      <ReportDialog
        open={reportOpen && canSubmitReports && Boolean(activeMatch?.uid)}
        reporterUid={user.uid}
        targetUid={activeMatch?.uid ?? null}
        isPremium={canSubmitReports}
        mode="video"
        context={reportContext}
        onClose={() => setReportOpen(false)}
        onSubmitted={() => moveToNextMatch("Report submitted. Finding someone new...")}
      />
    </>
  );
}
