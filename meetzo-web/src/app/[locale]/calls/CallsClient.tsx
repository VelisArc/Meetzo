"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter, Link as _Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import {
  Video,
  Phone,
  Users,
  Calendar,
  Clock,
  Plus,
  X,
  ChevronLeft as _ChevronLeft,
  ChevronRight as _ChevronRight,
  MoreVertical as _MoreVertical,
  Mic,
  MicOff,
  Video as VideoIcon,
  VideoOff,
  Monitor,
  Disc3,
  StopCircle,
  Settings as _Settings,
  Share2 as _Share2,
  Download,
  Trash2 as _Trash2,
  Edit as _Edit,
  Bell as _Bell,
  AlertTriangle as _AlertTriangle,
  CheckCircle as _CheckCircle,
  XCircle as _XCircle,
  Loader2,
  Search,
  Filter as _Filter,
  CalendarDays,
  History,
  ArrowRight as _ArrowRight,
  ExternalLink as _ExternalLink,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { getApiUrl as _getApiUrl } from "@/lib/api";
import { apiFetch as _apiFetch } from "@/lib/api";
import {
  startCall,
  getCallSession,
  sendCallSignal,
  getPendingSignals,
  acknowledgeCallSignals,
  joinCall,
  leaveCall,
  updateCallState,
  startRecording,
  stopRecording,
  giveRecordingConsent,
  scheduleCall,
  getScheduledCalls,
  cancelScheduledCall,
  getCallHistory,
  submitQualityMetrics as _submitQualityMetrics,
  getQualityReport as _getQualityReport,
} from "@/lib/videoCalling";
import type {
  CallSession,
  CallParticipant,
  ScheduledCall,
  CallType,
  CallSignal,
  CallRecording as _CallRecording,
} from "@/lib/videoCalling";

const CALL_TYPE_LABELS = {
  video: "Video Call",
  voice: "Voice Call",
  group_video: "Group Video",
  group_voice: "Group Voice",
};

const CALL_TYPE_ICONS = {
  video: Video,
  voice: Phone,
  group_video: Users,
  group_voice: Users,
};

const STATUS_COLORS = {
  scheduled: "bg-blue-100 text-blue-700",
  ringing: "bg-yellow-100 text-yellow-700 animate-pulse",
  active: "bg-green-100 text-green-700",
  ended: "bg-gray-100 text-gray-700",
  missed: "bg-red-100 text-red-700",
  declined: "bg-orange-100 text-orange-700",
  failed: "bg-red-100 text-red-700",
};

export default function CallsClient() {
  const t = useTranslations("calls");
  const tn = useTranslations("nav");
  const router = useRouter();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<"active" | "scheduled" | "history">("active");
  const [loading, setLoading] = useState(true);
  const [activeCalls, setActiveCalls] = useState<CallSession[]>([]);
  const [scheduledCalls, setScheduledCalls] = useState<ScheduledCall[]>([]);
  const [callHistory, setCallHistory] = useState<CallSession[]>([]);
  const [showNewCallModal, setShowNewCallModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [selectedCall, setSelectedCall] = useState<CallSession | null>(null);
  const [callParticipants, setCallParticipants] = useState<CallParticipant[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [callState, setCallState] = useState({ muted: false, videoEnabled: true, screenSharing: false, recording: false });
  const signalPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const signalPollInFlightRef = useRef(false);
  const handledSignalIdsRef = useRef(new Set<string>());
  // Real WebRTC mesh state (previously this page only logged signals and
  // never created a peer connection, so remote media could never flow).
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState<string>("all");
  

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const history = await getCallHistory(20);
      const [scheduled, allHistory] = await Promise.all([
        getScheduledCalls(true),
        history,
      ]);
      // There is no dedicated "active calls" endpoint yet, so ringing/active
      // sessions are derived from the recent history page.
      setActiveCalls(allHistory.filter(c => ["ringing", "active"].includes(c.status)));
      setScheduledCalls(scheduled);
      setCallHistory(allHistory);
    } catch (error) {
      console.error("Failed to load calls data:", error);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleStartCall = async (type: CallType, participants: string[]) => {
    if (participants.length === 0) return;
    try {
      const call = await startCall(type, participants);
      setShowNewCallModal(false);
      await joinCallSession(call.id);
    } catch (error) {
      console.error("Failed to start call:", error);
      alert("Failed to start call: " + (error as Error).message);
    }
  };

  const handleScheduleCall = async (data: { title: string; type: CallType; participantUids: string[]; scheduledAt: string; durationMinutes: number }) => {
    if (data.participantUids.length === 0 || !data.title || !data.scheduledAt) return;
    try {
      await scheduleCall({
        title: data.title,
        type: data.type,
        participantUids: data.participantUids,
        scheduledAt: data.scheduledAt,
        durationMinutes: data.durationMinutes,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        reminderMinutesBefore: [10],
      });
      setShowScheduleModal(false);
      loadData();
    } catch (error) {
      console.error("Failed to schedule call:", error);
      alert("Failed to schedule call: " + (error as Error).message);
    }
  };

  const joinCallSession = async (callId: string) => {
    try {
      // Get call session first so we know whether to request video
      const { call, participants } = await getCallSession(callId);
      const wantsVideo = call.type.includes("video");
      const stream = await navigator.mediaDevices.getUserMedia({
        video: wantsVideo,
        audio: true,
      });
      setLocalStream(stream);
      localStreamRef.current = stream;

      // Join call
      await joinCall(callId);

      setSelectedCall(call);
      setCallParticipants(participants);
      
      // Set up WebRTC (simplified - in production would use a proper WebRTC library)
      setupWebRTC(call, participants);
    } catch (error) {
      console.error("Failed to join call:", error);
      alert("Failed to join call: " + (error as Error).message);
    }
  };

  const createPeerConnection = useCallback((callId: string, remoteUid: string) => {
    const existing = peersRef.current.get(remoteUid);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    localStreamRef.current?.getTracks().forEach((track) => pc.addTrack(track, localStreamRef.current as MediaStream));
    pc.ontrack = (event) => {
      const stream = event.streams[0];
      if (stream) setRemoteStreams((prev) => new Map(prev).set(remoteUid, stream));
    };
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void sendCallSignal(callId, remoteUid, "ice-candidate", { candidate: event.candidate.toJSON() }).catch(() => undefined);
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        setRemoteStreams((prev) => { const next = new Map(prev); next.delete(remoteUid); return next; });
      }
    };
    peersRef.current.set(remoteUid, pc);
    return pc;
  }, []);

  const drainPendingCandidates = useCallback(async (remoteUid: string) => {
    const pc = peersRef.current.get(remoteUid);
    const queued = pendingCandidatesRef.current.get(remoteUid) || [];
    pendingCandidatesRef.current.delete(remoteUid);
    if (!pc || !pc.remoteDescription) {
      if (queued.length) pendingCandidatesRef.current.set(remoteUid, queued);
      return;
    }
    for (const candidate of queued) {
      await pc.addIceCandidate(candidate).catch(() => undefined);
    }
  }, []);

  const setupWebRTC = (call: CallSession, participants: CallParticipant[]) => {
    activeCallIdRef.current = call.id;
    const selfUid = user?.uid;
    // Joiner offers to every existing participant; earlier joiners answer.
    // Polling (below) delivers offers/answers/ICE from the signaling API.
    for (const participant of participants) {
      const remoteUid = participant.uid;
      if (!remoteUid || remoteUid === selfUid) continue;
      const pc = createPeerConnection(call.id, remoteUid);
      void (async () => {
        try {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await sendCallSignal(call.id, remoteUid, "offer", { sdp: pc.localDescription });
        } catch (error) {
          console.error("Failed to create offer:", error);
        }
      })();
    }
    startSignalPolling(call.id);
  };

  const handleSignal = useCallback(async (signal: CallSignal): Promise<boolean> => {
    const callId = activeCallIdRef.current;
    if (!callId || signal.fromUid === user?.uid) return true;
    let payload: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit } = {};
    try { payload = JSON.parse(signal.payloadJson || "{}"); } catch { return true; }

    try {
        if (signal.signalType === "offer") {
          if (!payload.sdp) return true;
          const pc = createPeerConnection(callId, signal.fromUid);
          if (pc.signalingState !== "stable") {
            await pc.setLocalDescription({ type: "rollback" }).catch(() => undefined);
          }
          await pc.setRemoteDescription(payload.sdp);
          await drainPendingCandidates(signal.fromUid);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendCallSignal(callId, signal.fromUid, "answer", { sdp: pc.localDescription });
        } else if (signal.signalType === "answer") {
          if (!payload.sdp) return true;
          const pc = peersRef.current.get(signal.fromUid);
          if (!pc) return false;
          await pc.setRemoteDescription(payload.sdp);
          await drainPendingCandidates(signal.fromUid);
        } else if (signal.signalType === "ice-candidate") {
          if (!payload.candidate) return true;
          const pc = peersRef.current.get(signal.fromUid);
          if (pc && pc.remoteDescription) {
            await pc.addIceCandidate(payload.candidate).catch(() => undefined);
          } else {
            const queued = pendingCandidatesRef.current.get(signal.fromUid) || [];
            queued.push(payload.candidate);
            pendingCandidatesRef.current.set(signal.fromUid, queued);
          }
        }
        return true;
    } catch (error) {
      console.error("Failed to handle WebRTC signal:", error);
      return false;
    }
  }, [createPeerConnection, drainPendingCandidates, user?.uid]);

  const stopSignalPolling = useCallback(() => {
    if (signalPollingRef.current) {
      clearInterval(signalPollingRef.current);
      signalPollingRef.current = null;
    }
  }, []);

  const startSignalPolling = useCallback((callId: string) => {
    stopSignalPolling();
    handledSignalIdsRef.current.clear();
    signalPollingRef.current = setInterval(async () => {
      if (signalPollInFlightRef.current) return;
      signalPollInFlightRef.current = true;
      try {
        const signals = await getPendingSignals(callId);
        const acknowledgedIds: string[] = [];
        for (const signal of signals) {
          if (handledSignalIdsRef.current.has(signal.id) || await handleSignal(signal)) {
            handledSignalIdsRef.current.add(signal.id);
            acknowledgedIds.push(signal.id);
          }
        }
        if (acknowledgedIds.length) {
          await acknowledgeCallSignals(callId, acknowledgedIds);
          for (const id of acknowledgedIds) handledSignalIdsRef.current.delete(id);
        }
      } catch (error) {
        console.error("Signal polling error:", error);
      } finally {
        signalPollInFlightRef.current = false;
      }
    }, 1000);
  }, [stopSignalPolling, handleSignal]);

  const closeAllPeers = useCallback(() => {
    peersRef.current.forEach((pc) => pc.close());
    peersRef.current.clear();
    pendingCandidatesRef.current.clear();
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setRemoteStreams(new Map());
    activeCallIdRef.current = null;
  }, []);

  const handleLeaveCall = async () => {
    if (!selectedCall) return;
    try {
      await leaveCall(selectedCall.id);
      stopSignalPolling();
      closeAllPeers();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
        localStreamRef.current = null;
      }
      if (localStream) {
        localStream.getTracks().forEach(track => track.stop());
        setLocalStream(null);
      }
      setSelectedCall(null);
      loadData();
    } catch (error) {
      console.error("Failed to leave call:", error);
    }
  };

  const handleToggleMute = async () => {
    if (!selectedCall) return;
    const newMuted = !callState.muted;
    setCallState(prev => ({ ...prev, muted: newMuted }));
    await updateCallState(selectedCall.id, { isMuted: newMuted });
  };

  const handleToggleVideo = async () => {
    if (!selectedCall) return;
    const newVideoEnabled = !callState.videoEnabled;
    setCallState(prev => ({ ...prev, videoEnabled: newVideoEnabled }));
    if (localStream) {
      localStream.getVideoTracks().forEach(track => track.enabled = newVideoEnabled);
    }
    await updateCallState(selectedCall.id, { isVideoEnabled: newVideoEnabled });
  };

  const stopScreenShare = useCallback(async () => {
    const cameraTrack = localStreamRef.current?.getVideoTracks()[0] ?? null;
    for (const pc of peersRef.current.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(cameraTrack).catch(() => undefined);
    }
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    setCallState(prev => ({ ...prev, screenSharing: false }));
  }, []);

  const handleToggleScreenShare = async () => {
    if (!selectedCall) return;
    try {
      if (callState.screenSharing) {
        await stopScreenShare();
        await updateCallState(selectedCall.id, { isScreenSharing: false });
        return;
      }
      // Actually capture the screen (previously this only flipped local
      // state and a server flag — no display media was ever captured).
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStreamRef.current = screenStream;
      const screenTrack = screenStream.getVideoTracks()[0];
      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === "video");
        await sender?.replaceTrack(screenTrack);
      }
      screenTrack.addEventListener("ended", () => { void stopScreenShare(); });
      setCallState(prev => ({ ...prev, screenSharing: true }));
      await updateCallState(selectedCall.id, { isScreenSharing: true });
    } catch (error) {
      console.error("Failed to toggle screen share:", error);
      alert("Could not start screen share: " + (error as Error).message);
    }
  };

  const handleToggleRecording = async () => {
    if (!selectedCall) return;
    if (callState.recording) {
      const recording = await stopRecording(selectedCall.id);
      setCallState(prev => ({ ...prev, recording: false }));
      // Give consent automatically
      await giveRecordingConsent(recording.id);
    } else {
      await startRecording(selectedCall.id);
      setCallState(prev => ({ ...prev, recording: true }));
    }
  };

  const handleCancelScheduled = async (callId: string) => {
    if (!confirm("Cancel this scheduled call?")) return;
    try {
      await cancelScheduledCall(callId);
      loadData();
    } catch (error) {
      console.error("Failed to cancel call:", error);
    }
  };

  const filteredHistory = callHistory.filter(call => {
    const matchesSearch = call.initiatorUid.toLowerCase().includes(searchQuery.toLowerCase()) ||
      call.participantUids.some(uid => uid.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesFilter = filterType === "all" || call.type === filterType;
    return matchesSearch && matchesFilter;
  });

  useEffect(() => {
    if (!user) {
      router.push(`/auth?returnUrl=/calls`);
      return;
    }
    loadData();
  }, [user, router, loadData]);

  useEffect(() => {
    if (selectedCall && selectedCall.status === "active") {
      startSignalPolling(selectedCall.id);
    }
    return () => stopSignalPolling();
  }, [selectedCall, startSignalPolling, stopSignalPolling]);

  // Close peer connections and local media when leaving the page mid-call.
  useEffect(() => () => {
    stopSignalPolling();
    closeAllPeers();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, [stopSignalPolling, closeAllPeers]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  // Call modal
  if (selectedCall && selectedCall.status !== "ended") {
    return <CallModal call={selectedCall} participants={callParticipants} callState={callState} onLeave={handleLeaveCall} onToggleMute={handleToggleMute} onToggleVideo={handleToggleVideo} onToggleScreenShare={handleToggleScreenShare} onToggleRecording={handleToggleRecording} localStream={localStream} remoteStreams={remoteStreams} />;
  }

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden">
      {/* Sidebar */}
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col hidden lg:flex">
        <div className="p-4 border-b border-gray-200">
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Video className="w-6 h-6 text-primary" />
            {tn("calls")}
          </h1>
        </div>
        
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {[
            { id: "active", label: t("tabs.active"), icon: Video, badge: activeCalls.length },
            { id: "scheduled", label: t("tabs.scheduled"), icon: Calendar, badge: scheduledCalls.length },
            { id: "history", label: t("tabs.history"), icon: History },
          ].map(tab => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as typeof activeTab)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  activeTab === tab.id
                    ? "bg-primary/5 text-primary shadow-sm"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0" />
                <span className="flex-1 text-left">{tab.label}</span>
                {typeof tab.badge === "number" && tab.badge > 0 && (
                  <span className="w-5 h-5 bg-red-500 text-white text-xs rounded-full flex items-center justify-center">
                    {tab.badge > 9 ? "9+" : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-gray-200">
          <button onClick={() => setShowNewCallModal(true)} className="w-full px-4 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors flex items-center justify-center gap-2">
            <Plus className="w-5 h-5" />
            {t("newCall")}
          </button>
          <button onClick={() => setShowScheduleModal(true)} className="w-full px-4 py-2.5 mt-2 bg-gray-100 text-gray-700 rounded-xl font-medium hover:bg-gray-200 transition-colors flex items-center justify-center gap-2">
            <Calendar className="w-5 h-5" />
            {t("scheduleCall")}
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 overflow-y-auto bg-gray-50">
        <div className="p-6 lg:p-8 max-w-6xl mx-auto">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">{tn("calls")}</h2>
              <p className="text-gray-500 mt-1">{t("description")}</p>
            </div>
          </div>

          {/* Search and Filter */}
          <div className="flex flex-col sm:flex-row gap-4 mb-6">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="w-full pl-10 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className="px-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
              <option value="all">{t("allTypes")}</option>
              <option value="video">{t("types.video")}</option>
              <option value="voice">{t("types.voice")}</option>
              <option value="group_video">{t("types.group_video")}</option>
              <option value="group_voice">{t("types.group_voice")}</option>
            </select>
          </div>

          {/* Content */}
          {activeTab === "active" && (
            <ActiveCallsList calls={activeCalls} onJoin={joinCallSession} />
          )}
          {activeTab === "scheduled" && (
            <ScheduledCallsList calls={scheduledCalls} onCancel={handleCancelScheduled} onJoin={joinCallSession} />
          )}
          {activeTab === "history" && (
            <CallHistoryList calls={filteredHistory} />
          )}
        </div>
      </main>

      <NewCallModal
        isOpen={showNewCallModal}
        onClose={() => setShowNewCallModal(false)}
        onStart={handleStartCall}
      />
      <ScheduleCallModal
        isOpen={showScheduleModal}
        onClose={() => setShowScheduleModal(false)}
        onSchedule={handleScheduleCall}
      />
    </div>
  );
}

// Active Calls List
function ActiveCallsList({ calls, onJoin }: { calls: CallSession[]; onJoin: (callId: string) => void }) {
  const t = useTranslations("calls");
  
  if (calls.length === 0) {
    return (
      <div className="text-center py-12">
        <Video className="w-16 h-16 text-gray-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-2">{t("noActiveCalls")}</h3>
        <p className="text-gray-500">{t("noActiveCallsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {calls.map(call => (
        <CallCard key={call.id} call={call} onJoin={onJoin} showActions={true} />
      ))}
    </div>
  );
}

// Scheduled Calls List
function ScheduledCallsList({ calls, onCancel, onJoin }: { calls: ScheduledCall[]; onCancel: (callId: string) => void; onJoin: (callId: string) => void }) {
  const t = useTranslations("calls");
  
  if (calls.length === 0) {
    return (
      <div className="text-center py-12">
        <Calendar className="w-16 h-16 text-gray-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-2">{t("noScheduledCalls")}</h3>
        <p className="text-gray-500">{t("noScheduledCallsDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {calls.map(call => (
        <ScheduledCallCard key={call.id} call={call} onCancel={onCancel} onJoin={onJoin} />
      ))}
    </div>
  );
}

// Call History List
function CallHistoryList({ calls }: { calls: CallSession[] }) {
  const t = useTranslations("calls");
  
  if (calls.length === 0) {
    return (
      <div className="text-center py-12">
        <History className="w-16 h-16 text-gray-300 mx-auto mb-4" />
        <h3 className="text-lg font-medium text-gray-900 mb-2">{t("noHistory")}</h3>
        <p className="text-gray-500">{t("noHistoryDesc")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {calls.map(call => (
        <HistoryCallCard key={call.id} call={call} />
      ))}
    </div>
  );
}

// Call Card
function CallCard({ call, onJoin, showActions }: { call: CallSession; onJoin: (callId: string) => void; showActions: boolean }) {
  const t = useTranslations("calls");
  const TypeIcon = CALL_TYPE_ICONS[call.type];
  const statusColor = STATUS_COLORS[call.status];
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-primary-100 text-primary flex items-center justify-center flex-shrink-0">
          <TypeIcon className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-gray-900">{CALL_TYPE_LABELS[call.type]}</span>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColor}`}>{call.status}</span>
            {call.matchId && <span className="px-2 py-0.5 text-xs text-gray-500 bg-gray-100 rounded-full">Match</span>}
            {call.circleId && <span className="px-2 py-0.5 text-xs text-gray-500 bg-gray-100 rounded-full">Circle</span>}
          </div>
          <p className="text-sm text-gray-500 mt-1">{call.participantUids.length} participant{call.participantUids.length !== 1 ? "s" : ""}</p>
          {call.startedAt && (
            <p className="text-xs text-gray-400 mt-1">Started {new Date(call.startedAt).toLocaleTimeString()}</p>
          )}
        </div>
        {showActions && call.status === "ringing" && (
          <button onClick={() => onJoin(call.id)} className="px-4 py-2 bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors flex items-center gap-2">
            <Video className="w-4 h-4" />
            {t("join")}
          </button>
        )}
      </div>
    </div>
  );
}

// Scheduled Call Card
function ScheduledCallCard({ call, onCancel, onJoin }: { call: ScheduledCall; onCancel: (callId: string) => void; onJoin: (callId: string) => void }) {
  const t = useTranslations("calls");
  const TypeIcon = CALL_TYPE_ICONS[call.type];
  const isUpcoming = new Date(call.scheduledAt) > new Date();
  const canJoin = isUpcoming && new Date(call.scheduledAt).getTime() - Date.now() < 15 * 60 * 1000; // Within 15 min
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center flex-shrink-0">
          <TypeIcon className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold text-gray-900">{call.title}</h3>
            <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-100 text-blue-700">{CALL_TYPE_LABELS[call.type]}</span>
          </div>
          <p className="text-sm text-gray-500 mt-1">{call.participantUids.length} participant{call.participantUids.length !== 1 ? "s" : ""}</p>
          <div className="flex items-center gap-4 mt-2 text-sm text-gray-500">
            <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" /> {new Date(call.scheduledAt).toLocaleDateString()}</span>
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {new Date(call.scheduledAt).toLocaleTimeString()}</span>
            <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" /> {call.durationMinutes} min</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canJoin && (
            <button onClick={() => onJoin(call.id)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
              {t("join")}
            </button>
          )}
          <button onClick={() => onCancel(call.id)} className="px-3 py-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg text-sm font-medium transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

// History Call Card
function HistoryCallCard({ call }: { call: CallSession }) {
  const t = useTranslations("calls");
  const TypeIcon = CALL_TYPE_ICONS[call.type];
  const statusColor = STATUS_COLORS[call.status];
  const duration = call.durationSeconds ? formatDuration(call.durationSeconds) : "—";
  
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-gray-100 text-gray-600 flex items-center justify-center flex-shrink-0">
          <TypeIcon className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-medium text-gray-900">{CALL_TYPE_LABELS[call.type]}</span>
            <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${statusColor}`}>{call.status}</span>
          </div>
          <p className="text-sm text-gray-500 mt-1">{call.participantUids.length} participant{call.participantUids.length !== 1 ? "s" : ""} • {duration}</p>
          <p className="text-xs text-gray-400 mt-1">{new Date(call.createdAt).toLocaleDateString()} at {new Date(call.createdAt).toLocaleTimeString()}</p>
        </div>
        {call.recordingUrl && (
          <a href={call.recordingUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 text-primary hover:text-primary text-sm font-medium flex items-center gap-1">
            <Download className="w-4 h-4" />
            {t("recording")}
          </a>
        )}
      </div>
    </div>
  );
}

// Call Modal
function CallModal({ 
  call, 
  participants, 
  callState, 
  onLeave, 
  onToggleMute, 
  onToggleVideo, 
  onToggleScreenShare, 
  onToggleRecording,
  localStream,
  remoteStreams
}: { 
  call: CallSession;
  participants: CallParticipant[];
  callState: { muted: boolean; videoEnabled: boolean; screenSharing: boolean; recording: boolean };
  onLeave: () => void;
  onToggleMute: () => void;
  onToggleVideo: () => void;
  onToggleScreenShare: () => void;
  onToggleRecording: () => void;
  localStream: MediaStream | null;
  remoteStreams: Map<string, MediaStream>;
}) {
  const t = useTranslations("calls");
  const videoRef = useRef<HTMLVideoElement>(null);
  const _remoteVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  
  useEffect(() => {
    if (videoRef.current && localStream) {
      videoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  return (
    <div className="fixed inset-0 bg-black z-50 flex flex-col">
      {/* Header */}
      <div className="bg-gray-900/80 backdrop-blur-sm px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onLeave} className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-white">
            <X className="w-5 h-5" />
          </button>
          <div>
            <h3 className="text-lg font-semibold text-white">{CALL_TYPE_LABELS[call.type]}</h3>
            <p className="text-sm text-gray-400">{participants.length} participant{participants.length !== 1 ? "s" : ""}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {call.recordingEnabled && (
            <span className="flex items-center gap-1 px-2 py-1 bg-red-600 text-white rounded-full text-xs font-medium">
              <Disc3 className="w-3 h-3 animate-pulse" />
              {t("recording")}
            </span>
          )}
          <span className="px-2 py-1 bg-white/10 text-white rounded-full text-xs font-medium">
            {call.status === "active" ? t("active") : call.status}
          </span>
        </div>
      </div>

      {/* Video Grid */}
      <div className="flex-1 relative overflow-hidden">
        {/* Local Video (Picture in Picture) */}
        {localStream && (
          <div className="absolute top-4 right-4 w-64 h-48 rounded-xl overflow-hidden border-2 border-white/20 z-10">
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
          </div>
        )}

        {/* Remote Videos */}
        <div className="w-full h-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
          {Array.from(remoteStreams.entries()).map(([uid, stream]) => (
            <div key={uid} className="relative rounded-xl overflow-hidden bg-gray-800">
              <video
                autoPlay
                playsInline
                className="w-full h-full object-cover"
                ref={(element) => {
                  // srcObject is a DOM property, not an HTML attribute React can
                  // render, so bind it through the ref instead of a JSX prop.
                  if (element && element.srcObject !== stream) element.srcObject = stream;
                }}
              />
              <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between px-2 py-1 bg-black/50">
                <span className="text-white text-sm font-medium">User {uid.slice(0, 8)}</span>
                <div className="flex items-center gap-1">
                  {participants.find(p => p.uid === uid)?.isMuted && (
                    <MicOff className="w-4 h-4 text-white/70" />
                  )}
                  {participants.find(p => p.uid === uid)?.isScreenSharing && (
                    <Monitor className="w-4 h-4 text-white/70" />
                  )}
                </div>
              </div>
            </div>
          ))}
          {remoteStreams.size === 0 && !localStream && (
            <div className="col-span-full flex items-center justify-center h-full text-gray-400">
              <div className="text-center">
                <Video className="w-16 h-16 mx-auto mb-4 opacity-50" />
                <p className="text-lg">{t("connecting")}</p>
                <p className="text-sm mt-1">{t("waitingForParticipants")}</p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Controls */}
      <div className="bg-gray-900/80 backdrop-blur-sm px-4 py-4 flex items-center justify-center gap-4 border-t border-white/10">
        <button onClick={onToggleMute} className={`p-3 rounded-full transition-colors ${callState.muted ? "bg-red-600 text-white" : "bg-white/10 text-white hover:bg-white/20"}`}>
          {callState.muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
        </button>
        <button onClick={onToggleVideo} className={`p-3 rounded-full transition-colors ${!callState.videoEnabled ? "bg-red-600 text-white" : "bg-white/10 text-white hover:bg-white/20"}`}>
          {callState.videoEnabled ? <VideoIcon className="w-6 h-6" /> : <VideoOff className="w-6 h-6" />}
        </button>
        <button onClick={onToggleScreenShare} className={`p-3 rounded-full transition-colors ${callState.screenSharing ? "bg-primary text-white" : "bg-white/10 text-white hover:bg-white/20"}`}>
          <Monitor className="w-6 h-6" />
        </button>
        <button onClick={onToggleRecording} className={`p-3 rounded-full transition-colors ${callState.recording ? "bg-red-600 text-white animate-pulse" : "bg-white/10 text-white hover:bg-white/20"}`}>
          {callState.recording ? <StopCircle className="w-6 h-6" /> : <Disc3 className="w-6 h-6" />}
        </button>
        <button onClick={onLeave} className="p-3 rounded-full bg-red-600 text-white hover:bg-red-700 transition-colors">
          <Phone className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
}

// New Call Modal
function NewCallModal({ isOpen, onClose, onStart }: { isOpen: boolean; onClose: () => void; onStart: (type: CallType, participants: string[]) => void }) {
  const t = useTranslations("calls");
  const [callType, setCallType] = useState<CallType>("video");
  const [participants, setParticipants] = useState<string[]>([]);
  const [participantInput, setParticipantInput] = useState("");

  useEffect(() => {
    if (isOpen) {
      setCallType("video");
      setParticipants([]);
      setParticipantInput("");
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddParticipant = () => {
    const value = participantInput.trim();
    if (value && !participants.includes(value)) {
      setParticipants([...participants, value]);
      setParticipantInput("");
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-gray-200 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900">{t("newCall")}</h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">{t("callType")}</label>
            <div className="grid grid-cols-2 gap-3">
              {[
                { id: "video", icon: Video },
                { id: "voice", icon: Phone },
                { id: "group_video", icon: Users },
                { id: "group_voice", icon: Users },
              ].map(type => (
                <button
                  key={type.id}
                  onClick={() => setCallType(type.id as CallType)}
                  className={`p-3 rounded-xl border-2 text-center transition-colors ${callType === type.id ? "border-primary-500 bg-primary/5" : "border-gray-200 hover:border-primary-300"}`}
                >
                  <type.icon className="w-6 h-6 mx-auto mb-2" />
                  <span className="text-sm font-medium">{t(`types.${type.id}`)}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">{t("participants")}</label>
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={participantInput}
                onChange={(e) => setParticipantInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddParticipant()}
                placeholder={t("participantPlaceholder")}
                className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              <button onClick={handleAddParticipant} className="px-4 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90">
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {participants.map((p, i) => (
                <span key={i} className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm flex items-center gap-1">
                  {p}
                  <button onClick={() => setParticipants(participants.filter((_, j) => j !== i))} className="text-gray-400 hover:text-gray-600">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
            {participants.length === 0 && <p className="text-sm text-gray-500 mt-2">{t("addAtLeastOneParticipant")}</p>}
          </div>

          <div className="flex gap-3 pt-4">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
              {t("cancel")}
            </button>
            <button onClick={() => onStart(callType, participants)} disabled={participants.length === 0} className="flex-1 px-4 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              {t("startCall")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Schedule Call Modal
function ScheduleCallModal({ isOpen, onClose, onSchedule }: { isOpen: boolean; onClose: () => void; onSchedule: (data: { title: string; type: CallType; participantUids: string[]; scheduledAt: string; durationMinutes: number }) => void }) {
  const t = useTranslations("calls");
  const today = new Date().toISOString().split("T")[0];
  const [title, setTitle] = useState("");
  const [callType, setCallType] = useState<CallType>("video");
  const [participantInput, setParticipantInput] = useState("");
  const [participants, setParticipants] = useState<string[]>([]);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(60);

  useEffect(() => {
    if (isOpen) {
      setTitle("");
      setCallType("video");
      setParticipantInput("");
      setParticipants([]);
      setDate("");
      setTime("");
      setDuration(60);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddParticipant = () => {
    const value = participantInput.trim();
    if (value && !participants.includes(value)) {
      setParticipants([...participants, value]);
      setParticipantInput("");
    }
  };

  const canSchedule = title.trim().length > 0 && participants.length > 0 && date !== "" && time !== "";
  const handleSchedule = () => {
    if (!canSchedule) return;
    onSchedule({
      title: title.trim(),
      type: callType,
      participantUids: participants,
      scheduledAt: new Date(`${date}T${time}`).toISOString(),
      durationMinutes: duration,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-gray-200 flex items-center justify-between">
          <h2 className="text-xl font-bold text-gray-900">{t("scheduleCall")}</h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">{t("title")}</label>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("titlePlaceholder")} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">{t("callType")}</label>
            <div className="grid grid-cols-2 gap-3">
              {["video", "voice", "group_video", "group_voice"].map(type => (
                <button
                  key={type}
                  onClick={() => setCallType(type as CallType)}
                  className={`p-3 rounded-xl border-2 text-center text-sm transition-colors ${callType === type ? "border-primary-500 bg-primary/5 text-primary" : "border-gray-200 hover:border-primary-300"}`}
                >
                  {t(`types.${type}`)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">{t("participants")}</label>
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={participantInput}
                onChange={(e) => setParticipantInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddParticipant()}
                placeholder={t("participantPlaceholder")}
                className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
              <button onClick={handleAddParticipant} className="px-4 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90">
                <Plus className="w-5 h-5" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {participants.map((p, i) => (
                <span key={i} className="px-3 py-1 bg-gray-100 text-gray-700 rounded-full text-sm flex items-center gap-1">
                  {p}
                  <button onClick={() => setParticipants(participants.filter((_, j) => j !== i))} className="text-gray-400 hover:text-gray-600">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
            {participants.length === 0 && <p className="text-sm text-gray-500 mt-2">{t("addAtLeastOneParticipant")}</p>}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{t("date")}</label>
              <input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">{t("time")}</label>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">{t("duration")}</label>
            <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary-500">
              <option value={30}>30 {t("minutes")}</option>
              <option value={60}>60 {t("minutes")}</option>
              <option value={90}>90 {t("minutes")}</option>
              <option value={120}>120 {t("minutes")}</option>
            </select>
          </div>

          <div className="flex gap-3 pt-4">
            <button onClick={onClose} className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl font-medium text-gray-700 hover:bg-gray-50 transition-colors">
              {t("cancel")}
            </button>
            <button onClick={handleSchedule} disabled={!canSchedule} className="flex-1 px-4 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">
              {t("schedule")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}
