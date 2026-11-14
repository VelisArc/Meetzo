"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Mic, MicOff, Video, VideoOff, PhoneOff, PhoneIncoming } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslations } from "next-intl";
import ProfileImage from "@/components/ProfileImage";
import { getCallIceServers } from "@/lib/database";

const MAX_ICE_RESTARTS = 2;
const ICE_DISCONNECT_GRACE_MS = 5_000;
const ICE_RESTART_TIMEOUT_MS = 20_000;

interface CallWindowProps {
  socket: ReturnType<typeof import("@/lib/socket").getChatSocket>;
  matchId: string;
  partnerUid: string;
  currentUid: string;
  partnerName: string;
  partnerImage?: string;
  callType: "video" | "audio" | null;
  isIncoming: boolean;
  onEndCall: () => void;
  onCallRecord: (payload: import("@/components/ChatWindow").ChatCallRecordPayload) => void;
}

export default function CallWindow({
  socket,
  matchId,
  partnerUid,
  // currentUid is available via props if needed later
  partnerName,
  partnerImage,
  callType,
  isIncoming,
  onEndCall,
  onCallRecord,
}: CallWindowProps) {
  const tc = useTranslations("call");
  const [callState, setCallState] = useState<"ringing" | "connecting" | "active">("ringing");
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(callType === "audio");
  useEffect(() => {
    setIsVideoOff(callType === "audio");
  }, [callType]);
  const [hasRemoteVideo, setHasRemoteVideo] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [callStartTime, setCallStartTime] = useState<number | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  const callStartTimeRef = useRef(callStartTime);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    callStartTimeRef.current = callStartTime;
  }, [callStartTime]);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const peerConnection = useRef<RTCPeerConnection | null>(null);
  const localStream = useRef<MediaStream | null>(null);
  const pendingCandidates = useRef<RTCIceCandidateInit[]>([]);

  const endedRef = useRef(false);
  const outgoingStartedRef = useRef(false);
  const hasConnectedRef = useRef(false);
  const recoveryInFlightRef = useRef(false);
  const recoverIceRef = useRef<() => Promise<void>>(async () => {});
  const restartAttemptsRef = useRef(0);
  const disconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const remoteDescriptionChangingRef = useRef(false);
  const remoteRestartDescriptionReadyRef = useRef(false);
  const cleanup = useCallback(() => {
    // Idempotent: a partner end_call and the local End button can race.
    if (endedRef.current) return;
    endedRef.current = true;
    if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
    if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
    disconnectTimerRef.current = null;
    recoveryTimerRef.current = null;
    recoveryInFlightRef.current = false;
    if (localStream.current) {
      localStream.current.getTracks().forEach((track) => track.stop());
      localStream.current = null;
    }
    if (peerConnection.current) {
      peerConnection.current.close();
      peerConnection.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    
    // Only the caller sends the call record to avoid duplicates
    if (!isIncoming && callType) {
      const duration = callStartTimeRef.current ? Math.floor((Date.now() - callStartTimeRef.current) / 1000) : 0;
      const status = callStartTimeRef.current ? "completed" : "missed"; // missed or declined
      onCallRecord({
        type: "call_record",
        callType,
        duration,
        status
      });
    }

    onEndCall();
  }, [onEndCall, isIncoming, callType, onCallRecord]);

  const recoverIce = useCallback(async () => {
    const pc = peerConnection.current;
    if (!pc || endedRef.current || recoveryInFlightRef.current) return;
    if (restartAttemptsRef.current >= MAX_ICE_RESTARTS) {
      try { socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {}); } catch { /* socket already gone */ }
      cleanup();
      return;
    }

    recoveryInFlightRef.current = true;
    restartAttemptsRef.current += 1;
    setIsReconnecting(true);
    if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
    recoveryTimerRef.current = setTimeout(() => {
      recoveryTimerRef.current = null;
      if (pc.iceConnectionState !== "connected" && pc.iceConnectionState !== "completed") {
        if (restartAttemptsRef.current < MAX_ICE_RESTARTS) {
          recoveryInFlightRef.current = false;
          void recoverIceRef.current();
          return;
        }
        try { socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {}); } catch { /* socket already gone */ }
        cleanup();
      }
    }, ICE_RESTART_TIMEOUT_MS);

    // The outgoing peer is the single restart-offer owner. This avoids glare
    // when both networks fail at once; the incoming peer asks it to renegotiate.
    if (isIncoming) {
      socket.sendWebRTCSignal(matchId, partnerUid, "ice_restart_request", {});
      return;
    }

    try {
      pc.restartIce();
      const offer = await pc.createOffer({ iceRestart: true });
      remoteRestartDescriptionReadyRef.current = false;
      await pc.setLocalDescription(offer);
      socket.sendWebRTCSignal(matchId, partnerUid, "ice_restart_offer", offer);
    } catch (error) {
      console.warn("ICE restart could not be started:", error);
      try { socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {}); } catch { /* socket already gone */ }
      cleanup();
    }
  }, [cleanup, isIncoming, matchId, partnerUid, socket]);
  recoverIceRef.current = recoverIce;

  const toggleMute = () => {
    if (localStream.current) {
      localStream.current.getAudioTracks().forEach((t) => (t.enabled = !t.enabled));
      setIsMuted((v) => !v);
    }
  };

  const toggleVideo = () => {
    if (localStream.current) {
      localStream.current.getVideoTracks().forEach((t) => (t.enabled = !t.enabled));
      setIsVideoOff((v) => !v);
    }
  };

  const endCall = () => {
    socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {});
    cleanup();
  };

  // Initialize WebRTC
  const initWebRTC = useCallback(async (withVideo: boolean) => {
    try {
      const iceServers = await getCallIceServers();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: withVideo,
        audio: true,
      });
      localStream.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;

      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 10 });
      } catch (pcError) {
        // Don't leak the mic/camera stream if the connection itself fails.
        stream.getTracks().forEach((track) => track.stop());
        localStream.current = null;
        if (localVideoRef.current) localVideoRef.current.srcObject = null;
        throw pcError;
      }
      peerConnection.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          const signalType = restartAttemptsRef.current > 0 ? "ice_restart_candidate" : "ice_candidate";
          socket.sendWebRTCSignal(matchId, partnerUid, signalType, event.candidate);
        }
      };

      pc.ontrack = (event) => {
        if (remoteVideoRef.current && event.streams[0]) {
          remoteVideoRef.current.srcObject = event.streams[0];
          setHasRemoteVideo(event.track.kind === "video");
        }
      };

      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        if (state === "connected" || state === "completed") {
          hasConnectedRef.current = true;
          recoveryInFlightRef.current = false;
          if (disconnectTimerRef.current) clearTimeout(disconnectTimerRef.current);
          if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current);
          disconnectTimerRef.current = null;
          recoveryTimerRef.current = null;
          setCallState("active");
          setIsReconnecting(false);
          return;
        }
        if (state === "failed") {
          void recoverIce();
          return;
        }
        if (state === "disconnected" && hasConnectedRef.current && !disconnectTimerRef.current) {
          // Mobile network handoffs often recover by themselves within a few
          // seconds; only restart ICE if the connection stays down.
          disconnectTimerRef.current = setTimeout(() => {
            disconnectTimerRef.current = null;
            if (pc.iceConnectionState === "disconnected") void recoverIce();
          }, ICE_DISCONNECT_GRACE_MS);
        }
      };

      return pc;
    } catch (error: unknown) {
      console.error("Error accessing media devices.", error);
      const err = error as Error;
      if (err?.name === "NotFoundError" || err?.message?.includes("NotFound")) {
        setMediaError("Camera or Microphone not found. Please connect a device to call.");
      } else {
        setMediaError("Could not access camera/microphone. Check permissions.");
      }
      return null;
    }
  }, [matchId, partnerUid, socket, recoverIce]);

  const acceptCall = async () => {
    setCallState("connecting");
    const pc = await initWebRTC(callType === "video");
    if (!pc) return; // initWebRTC will set mediaError on failure
    
    // We expect the offer to have been stored or we wait for it.
    // In our simplified flow, we send an "accept" signal so the caller can send the offer.
    socket.sendWebRTCSignal(matchId, partnerUid, "call_accepted", { type: callType });
  };

  const declineCall = () => {
    socket.sendWebRTCSignal(matchId, partnerUid, "call_declined", {});
    cleanup();
  };

  const startOutgoingCall = useCallback(async () => {
    const pc = await initWebRTC(callType === "video");
    if (!pc) return; // initWebRTC will set mediaError on failure
    socket.sendWebRTCSignal(matchId, partnerUid, "call_request", { type: callType });
  }, [initWebRTC, callType, matchId, partnerUid, socket]);

  useEffect(() => {
    if (!isIncoming && callState === "ringing" && !outgoingStartedRef.current) {
      outgoingStartedRef.current = true;
      startOutgoingCall();
    }
  }, [isIncoming, callState, startOutgoingCall]);

  // Unanswered calls must not ring forever with the mic/camera live. Cancel
  // after 45s and tell the other side, which clears its incoming overlay.
  useEffect(() => {
    if (callState !== "ringing") return;
    const timer = setTimeout(() => {
      socket.sendWebRTCSignal(matchId, partnerUid, "call_declined", {});
      cleanup();
    }, 45_000);
    return () => clearTimeout(timer);
  }, [callState, matchId, partnerUid, socket, cleanup]);

  useEffect(() => {
    const handleSignal = async (payload: unknown) => {
      const data = payload as { type: string; data: unknown; fromUid: string };
      if (data.fromUid !== partnerUid) return;

      const pc = peerConnection.current;

      if (data.type === "call_accepted") {
        setCallState("connecting");
        if (pc) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.sendWebRTCSignal(matchId, partnerUid, "offer", offer);
        }
      }

      if (data.type === "offer") {
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.data as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.sendWebRTCSignal(matchId, partnerUid, "answer", answer);
          setCallState("active");
          setCallStartTime(Date.now());
          
          // Process queued candidates
          while (pendingCandidates.current.length) {
            const candidate = pendingCandidates.current.shift();
            if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        }
      }

      if (data.type === "ice_restart_request" && !isIncoming) {
        await recoverIce();
      }

      if (data.type === "ice_restart_offer" && isIncoming && pc) {
        try {
          setCallState("connecting");
          remoteDescriptionChangingRef.current = true;
          remoteRestartDescriptionReadyRef.current = false;
          await pc.setRemoteDescription(new RTCSessionDescription(data.data as RTCSessionDescriptionInit));
          remoteRestartDescriptionReadyRef.current = true;
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.sendWebRTCSignal(matchId, partnerUid, "ice_restart_answer", answer);
          remoteDescriptionChangingRef.current = false;
          while (pendingCandidates.current.length) {
            const candidate = pendingCandidates.current.shift();
            if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        } catch (error) {
          remoteDescriptionChangingRef.current = false;
          console.warn("ICE restart offer could not be answered:", error);
          try { socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {}); } catch { /* socket already gone */ }
          cleanup();
        }
      }

      if (data.type === "ice_restart_answer" && !isIncoming && pc) {
        try {
          remoteDescriptionChangingRef.current = true;
          await pc.setRemoteDescription(new RTCSessionDescription(data.data as RTCSessionDescriptionInit));
          remoteRestartDescriptionReadyRef.current = true;
          remoteDescriptionChangingRef.current = false;
          while (pendingCandidates.current.length) {
            const candidate = pendingCandidates.current.shift();
            if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        } catch (error) {
          remoteDescriptionChangingRef.current = false;
          console.warn("ICE restart answer could not be applied:", error);
          try { socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {}); } catch { /* socket already gone */ }
          cleanup();
        }
      }

      if (data.type === "answer") {
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(data.data as RTCSessionDescriptionInit));
          setCallState("active");
          setCallStartTime(Date.now());

          // Caller-side candidates generated before the answer arrived were
          // queued while remoteDescription was null. Without draining them
          // here the media connection never completes on real NATs.
          while (pendingCandidates.current.length) {
            const candidate = pendingCandidates.current.shift();
            if (candidate) await pc.addIceCandidate(new RTCIceCandidate(candidate));
          }
        }
      }

      if (data.type === "ice_candidate" || data.type === "ice_restart_candidate") {
        const earlyRestartCandidate = data.type === "ice_restart_candidate" && !remoteRestartDescriptionReadyRef.current;
        if (pc && pc.remoteDescription && !remoteDescriptionChangingRef.current && !earlyRestartCandidate) {
          await pc.addIceCandidate(new RTCIceCandidate(data.data as RTCIceCandidateInit));
        } else if (pendingCandidates.current.length < 100) {
          pendingCandidates.current.push(data.data as RTCIceCandidateInit);
        }
      }

      if (data.type === "end_call" || data.type === "call_declined") {
        cleanup();
      }
    };

    socket.on("webrtc_signal", handleSignal);
    return () => {
      socket.off("webrtc_signal", handleSignal);
    };
  }, [socket, matchId, partnerUid, cleanup, isIncoming, recoverIce]);

  // Leaving the chat (or navigating away) must never keep the camera/mic
  // live or leave the partner staring at a frozen call screen.
  useEffect(() => {
    return () => {
      try {
        if (!endedRef.current) socket.sendWebRTCSignal(matchId, partnerUid, "end_call", {});
      } catch { /* socket already gone */ }
      localStream.current?.getTracks().forEach((track) => track.stop());
      localStream.current = null;
      peerConnection.current?.close();
      peerConnection.current = null;
    };
  }, [socket, matchId, partnerUid]);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md"
      >
        <div className="relative w-full h-full max-w-4xl max-h-[90vh] md:rounded-3xl overflow-hidden bg-zinc-900 shadow-2xl shadow-indigo-500/20 ring-1 ring-white/10 flex flex-col">
          
          {/* Main Video Area */}
          <div className="flex-1 relative bg-black flex items-center justify-center">
            {isReconnecting && (
              <div role="status" aria-live="polite" className="absolute top-5 left-1/2 -translate-x-1/2 z-20 rounded-full border border-white/15 bg-black/70 px-4 py-2 text-sm text-white shadow-lg backdrop-blur">
                {tc("reconnecting")}
              </div>
            )}
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className={`w-full h-full object-cover transition-opacity duration-500 ${hasRemoteVideo && callState === "active" ? "opacity-100" : "opacity-0"}`}
            />
            
            {(callState === "ringing" || callState === "connecting" || (!hasRemoteVideo && callType === "audio")) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br from-indigo-950 to-purple-950">
                <div className="w-32 h-32 rounded-full overflow-hidden ring-4 ring-indigo-500/50 mb-6 shadow-2xl relative">
                  {partnerImage ? (
                    <ProfileImage src={partnerImage} alt={partnerName} fill className="object-cover" fallbackText={partnerName} />
                  ) : (
                    <div className="w-full h-full bg-indigo-600 flex items-center justify-center text-4xl text-white font-bold">
                      {partnerName.charAt(0)}
                    </div>
                  )}
                  {callState === "ringing" && (
                    <div className="absolute inset-0 rounded-full animate-ping ring-4 ring-indigo-400 opacity-50" />
                  )}
                </div>
                <h2 className="text-3xl font-light text-white mb-2">{partnerName}</h2>
                <p className="text-indigo-200 text-lg animate-pulse">
                  {mediaError ? (
                    <span className="text-rose-400 font-medium bg-rose-950/50 px-4 py-2 rounded-lg block max-w-sm text-center">
                      {mediaError}
                    </span>
                  ) : callState === "ringing" && isIncoming ? "Incoming call..." :
                   callState === "ringing" && !isIncoming ? "Calling..." :
                   callState === "connecting" ? "Connecting..." :
                   callType === "audio" ? "Audio Call" : "Video Call"}
                </p>
              </div>
            )}

            {/* Local Video Picture-in-Picture */}
            {callState === "active" && !isVideoOff && (
              <motion.div
                initial={{ scale: 0.8, opacity: 0, y: 20 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                className="absolute bottom-28 right-6 w-32 h-48 md:w-48 md:h-72 bg-zinc-800 rounded-2xl overflow-hidden shadow-2xl ring-2 ring-white/20 z-10"
              >
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover transform -scale-x-100"
                />
              </motion.div>
            )}
          </div>

          {/* Controls Bar */}
          <div className="h-24 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-center gap-6 px-6 absolute bottom-0 w-full z-20 pb-4">
            {callState === "ringing" && isIncoming ? (
              <>
                <button
                  onClick={declineCall}
                  aria-label={tc("decline")}
                  className="w-14 h-14 bg-rose-500 rounded-full flex items-center justify-center text-white shadow-lg hover:bg-rose-600 transition-colors"
                >
                  <PhoneOff size={24} aria-hidden="true" />
                </button>
                <button
                  onClick={acceptCall}
                  aria-label={tc("accept")}
                  className="w-14 h-14 bg-emerald-500 rounded-full flex items-center justify-center text-white shadow-lg hover:bg-emerald-600 transition-colors animate-bounce"
                >
                  <PhoneIncoming size={24} aria-hidden="true" />
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={toggleMute}
                  aria-label={isMuted ? tc("unmute") : tc("mute")}
                  aria-pressed={isMuted}
                  className={`w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center text-white shadow-lg transition-colors ${
                    isMuted ? "bg-rose-500 hover:bg-rose-600" : "bg-white/20 hover:bg-white/30 backdrop-blur-md"
                  }`}
                >
                  {isMuted ? <MicOff size={24} aria-hidden="true" /> : <Mic size={24} aria-hidden="true" />}
                </button>

                {callType === "video" && (
                  <button
                    onClick={toggleVideo}
                    aria-label={isVideoOff ? tc("videoOn") : tc("videoOff")}
                    aria-pressed={isVideoOff}
                    className={`w-12 h-12 md:w-14 md:h-14 rounded-full flex items-center justify-center text-white shadow-lg transition-colors ${
                      isVideoOff ? "bg-rose-500 hover:bg-rose-600" : "bg-white/20 hover:bg-white/30 backdrop-blur-md"
                    }`}
                  >
                    {isVideoOff ? <VideoOff size={24} aria-hidden="true" /> : <Video size={24} aria-hidden="true" />}
                  </button>
                )}

                <button
                  onClick={endCall}
                  aria-label={tc("end")}
                  className="w-14 h-14 md:w-16 md:h-16 bg-rose-500 rounded-full flex items-center justify-center text-white shadow-lg hover:bg-rose-600 transition-colors"
                >
                  <PhoneOff size={28} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
