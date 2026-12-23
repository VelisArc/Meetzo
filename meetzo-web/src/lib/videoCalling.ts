/**
 * Video Calling API Client
 * 
 * Client for the Video Calling backend endpoints
 */

import { getApiUrl } from "./api";
import { apiFetch } from "./database";

export type CallType = "video" | "voice" | "group_video" | "group_voice";
export type CallStatus = "scheduled" | "ringing" | "active" | "ended" | "missed" | "declined" | "failed";

export interface CallSession {
  id: string;
  type: CallType;
  status: CallStatus;
  initiatorUid: string;
  participantUids: string[];
  matchId?: string;
  circleId?: string;
  scheduledAt?: string;
  startedAt?: string;
  endedAt?: string;
  durationSeconds?: number;
  recordingEnabled: boolean;
  recordingUrl?: string;
  qualityMetricsJson?: string;
  endedBy?: string;
  endReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallParticipant {
  id: string;
  callId: string;
  uid: string;
  role: "host" | "participant";
  status: "invited" | "ringing" | "joined" | "left" | "declined" | "missed";
  joinedAt?: string;
  leftAt?: string;
  deviceInfoJson?: string;
  connectionQuality?: "excellent" | "good" | "fair" | "poor";
  isMuted: boolean;
  isVideoEnabled: boolean;
  isScreenSharing: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ScheduledCall {
  id: string;
  title: string;
  description?: string;
  type: CallType;
  hostUid: string;
  participantUids: string[];
  matchId?: string;
  circleId?: string;
  scheduledAt: string;
  durationMinutes: number;
  timezone: string;
  reminderMinutesBefore: number[];
  recurringRule?: string;
  status: "scheduled" | "cancelled" | "completed";
  meetingUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CallSignal {
  id: string;
  callId: string;
  fromUid: string;
  toUid: string;
  signalType: "offer" | "answer" | "ice-candidate" | "renegotiate" | "mute" | "video-toggle" | "screen-share" | "quality-change" | "hangup";
  payloadJson: string;
  processed: boolean;
  createdAt: string;
}

export interface CallQualityMetrics {
  callId: string;
  participantUid: string;
  timestamp: string;
  rttMs: number;
  jitterMs: number;
  packetLossPercent: number;
  bandwidthKbps: number;
  resolution?: string;
  fps?: number;
  cpuUsagePercent?: number;
  memoryUsageMb?: number;
  mosScore?: number;
}

export interface CallQualityReport {
  callId: string;
  sampleCount: number;
  avgRttMs: number;
  avgJitterMs: number;
  avgPacketLossPercent: number;
  avgBandwidthKbps: number;
  avgMosScore: number;
  samples: CallQualityMetrics[];
}

export interface CallRecording {
  id: string;
  callId: string;
  status: "recording" | "processing" | "ready" | "failed" | "expired";
  startedAt: string;
  endedAt?: string;
  durationSeconds?: number;
  fileSizeBytes?: number;
  storageUrl?: string;
  thumbnailUrl?: string;
  participantsJson: string;
  consentGivenUids: string[];
  expiresAt: string;
  createdAt: string;
}

// Start a call
export async function startCall(
  type: CallType,
  participantUids: string[],
  matchId?: string,
  circleId?: string,
  scheduledAt?: string
): Promise<CallSession> {
  const response = await apiFetch(getApiUrl("/api/calls/start"), {
    method: "POST",
    body: JSON.stringify({ type, participantUids, matchId, circleId, scheduledAt }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to start call");
  }
  const data = await response.json();
  return data.call;
}

// Get call session
export async function getCallSession(callId: string): Promise<{ call: CallSession; participants: CallParticipant[] }> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}`));
  if (!response.ok) throw new Error("Failed to fetch call session");
  return response.json();
}

// Call signaling
export async function sendCallSignal(
  callId: string,
  toUid: string,
  signalType: CallSignal["signalType"],
  payload: Record<string, unknown>
): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/signal`), {
    method: "POST",
    body: JSON.stringify({ toUid, signalType, payload }),
  });
  if (!response.ok) throw new Error("Failed to send signal");
}

export async function getPendingSignals(callId: string): Promise<CallSignal[]> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/signals`));
  if (!response.ok) throw new Error("Failed to fetch signals");
  return response.json();
}

export async function acknowledgeCallSignals(callId: string, signalIds: string[]): Promise<void> {
  if (signalIds.length === 0) return;
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/signals/ack`), {
    method: "POST",
    body: JSON.stringify({ signalIds }),
  });
  if (!response.ok) throw new Error("Failed to acknowledge call signals");
}

// Join/Leave call
export async function joinCall(callId: string, deviceInfo?: Record<string, unknown>): Promise<{ ok: boolean; callStatus: string }> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/join`), {
    method: "POST",
    body: JSON.stringify({ deviceInfo }),
  });
  if (!response.ok) throw new Error("Failed to join call");
  return response.json();
}

export async function leaveCall(callId: string, reason: string = "user_left"): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/leave`), {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
  if (!response.ok) throw new Error("Failed to leave call");
}

// Call state (mute, video, screen share)
export async function updateCallState(
  callId: string,
  updates: { isMuted?: boolean; isVideoEnabled?: boolean; isScreenSharing?: boolean }
): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/state`), {
    method: "POST",
    body: JSON.stringify(updates),
  });
  if (!response.ok) throw new Error("Failed to update call state");
}

// Recording
export async function startRecording(callId: string): Promise<CallRecording> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/recording/start`), {
    method: "POST",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to start recording");
  }
  return response.json();
}

export async function stopRecording(callId: string): Promise<CallRecording> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/recording/stop`), {
    method: "POST",
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to stop recording");
  }
  return response.json();
}

export async function giveRecordingConsent(recordingId: string): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/recordings/${recordingId}/consent`), {
    method: "POST",
  });
  if (!response.ok) throw new Error("Failed to give consent");
}

// Scheduled calls
export async function scheduleCall(data: Omit<ScheduledCall, "id" | "hostUid" | "status" | "createdAt" | "updatedAt">): Promise<ScheduledCall> {
  const response = await apiFetch(getApiUrl("/api/calls/schedule"), {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || "Failed to schedule call");
  }
  return response.json();
}

export async function getScheduledCalls(upcoming: boolean = true): Promise<ScheduledCall[]> {
  const response = await apiFetch(getApiUrl(`/api/calls/scheduled?upcoming=${upcoming}`));
  if (!response.ok) throw new Error("Failed to fetch scheduled calls");
  return response.json();
}

export async function cancelScheduledCall(callId: string): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/calls/scheduled/${callId}`), {
    method: "DELETE",
  });
  if (!response.ok) throw new Error("Failed to cancel scheduled call");
}

// Call history
export async function getCallHistory(limit: number = 50, offset: number = 0): Promise<CallSession[]> {
  const response = await apiFetch(getApiUrl(`/api/calls/history?limit=${limit}&offset=${offset}`));
  if (!response.ok) throw new Error("Failed to fetch call history");
  return response.json();
}

// Quality metrics
export async function submitQualityMetrics(callId: string, metrics: Omit<CallQualityMetrics, "timestamp">): Promise<void> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/quality`), {
    method: "POST",
    body: JSON.stringify(metrics),
  });
  if (!response.ok) throw new Error("Failed to submit quality metrics");
}

export async function getQualityReport(callId: string): Promise<CallQualityReport> {
  const response = await apiFetch(getApiUrl(`/api/calls/${callId}/quality-report`));
  if (!response.ok) throw new Error("Failed to fetch quality report");
  return response.json();
}
