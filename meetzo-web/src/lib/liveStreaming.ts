/**
 * Meetzo Web - Live Streaming Client
 * 
 * TypeScript client for live streaming platform including
 * stream management, viewer tracking, chat, donations, and analytics
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type StreamStatus = "scheduled" | "live" | "ended" | "archived" | "cancelled";
export type StreamType = "public" | "private" | "followers" | "subscribers" | "ticketed";
export type StreamQuality = "1080p" | "720p" | "480p" | "360p" | "auto";

export interface Stream {
  id: string;
  streamKey: string;
  title: string;
  description: string;
  category: string;
  tags: string[];
  type: StreamType;
  status: StreamStatus;
  ownerId: string;
  coHosts: string[];
  scheduledAt?: string;
  startedAt?: string;
  endedAt?: string;
  duration: number;
  viewerCount: number;
  peakViewers: number;
  totalViews: number;
  thumbnailUrl?: string;
  recordingUrl?: string;
  hlsUrl?: string;
  dashUrl?: string;
  ingestUrl: string;
  chatEnabled: boolean;
  donationsEnabled: boolean;
  moderationSettings: ModerationSettings;
  settings: StreamSettings;
  createdAt: string;
  updatedAt: string;
}

export interface StreamSettings {
  maxBitrate: number;
  maxResolution: StreamQuality;
  allowRecording: boolean;
  allowClips: boolean;
  allowEmbedding: boolean;
  dvrEnabled: boolean;
  lowLatencyMode: boolean;
  adaptiveBitrate: boolean;
  allowedProtocols: string[];
  geoBlocking: string[];
  ageGate: boolean;
  categoryId?: string;
}

export interface ModerationSettings {
  autoModLevel: "none" | "low" | "medium" | "high";
  blockedTerms: string[];
  blockedUsers: string[];
  slowModeSeconds: number;
  followersOnlyMode: boolean;
  subscribersOnlyMode: boolean;
  requireVerified: boolean;
  maxMessageLength: number;
  allowLinks: boolean;
  allowEmotes: boolean;
}

export interface StreamViewer {
  uid: string;
  streamId: string;
  joinedAt: string;
  leftAt?: string;
  watchTime: number;
  quality: StreamQuality;
  platform: "web" | "android" | "ios" | "tv";
  isSubscriber: boolean;
  isModerator: boolean;
  isVip: boolean;
}

export interface StreamChatMessage {
  id: string;
  streamId: string;
  uid: string;
  username: string;
  avatarUrl?: string;
  content: string;
  type: "text" | "emote" | "system" | "donation" | "subscription" | "raid";
  metadata?: Record<string, unknown>;
  isDeleted: boolean;
  deletedBy?: string;
  deletedAt?: string;
  createdAt: string;
}

export interface Donation {
  id: string;
  streamId: string;
  donorId: string;
  amount: number;
  currency: string;
  message?: string;
  isAnonymous: boolean;
  paymentId: string;
  status: "pending" | "completed" | "failed" | "refunded";
  createdAt: string;
}

export interface StreamClip {
  id: string;
  streamId: string;
  creatorId: string;
  title: string;
  description: string;
  startTime: number;
  endTime: number;
  duration: number;
  thumbnailUrl?: string;
  videoUrl: string;
  viewCount: number;
  isPublished: boolean;
  createdAt: string;
}

export interface StreamAnalytics {
  streamId: string;
  totalViewers: number;
  peakConcurrent: number;
  averageConcurrent: number;
  totalWatchTime: number;
  averageWatchTime: number;
  uniqueViewers: number;
  newFollowers: number;
  newSubscribers: number;
  totalDonations: number;
  donationCount: number;
  chatMessages: number;
  uniqueChatters: number;
  topCountries: { country: string; viewers: number }[];
  viewerRetention: { timestamp: number; viewers: number }[];
  qualityDistribution: { quality: StreamQuality; percentage: number }[];
  platformDistribution: { platform: string; percentage: number }[];
}

export interface StreamSchedule {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  category: string;
  scheduledAt: string;
  durationMinutes: number;
  isRecurring: boolean;
  recurrenceRule?: string;
  reminderEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Raid {
  id: string;
  fromStreamId: string;
  toStreamId: string;
  raiderCount: number;
  initiatedAt: string;
  completedAt?: string;
  status: "pending" | "active" | "completed" | "cancelled";
}

// ============================================================================
// STREAM MANAGEMENT
// ============================================================================

/**
 * Create a new stream
 */
export async function createStream(data: {
  title: string;
  description: string;
  category: string;
  tags?: string[];
  type?: StreamType;
  scheduledAt?: string;
  settings?: Partial<StreamSettings>;
  moderationSettings?: Partial<ModerationSettings>;
}): Promise<Stream> {
  const url = getApiUrl("/api/streams");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create stream: ${response.status}`);
  const data_ = await response.json();
  return data_.stream;
}

/**
 * Get stream by ID
 */
export async function getStream(streamId: string): Promise<Stream | null> {
  const url = getApiUrl(`/api/streams/${streamId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.stream;
}

/**
 * Update stream
 */
export async function updateStream(streamId: string, updates: Partial<Stream>): Promise<Stream | null> {
  const url = getApiUrl(`/api/streams/${streamId}`);
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.stream;
}

/**
 * Start stream (go live)
 */
export async function startStream(streamId: string): Promise<Stream> {
  const url = getApiUrl(`/api/streams/${streamId}/start`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to start stream: ${response.status}`);
  const data = await response.json();
  return data.stream;
}

/**
 * End stream
 */
export async function endStream(streamId: string): Promise<Stream> {
  const url = getApiUrl(`/api/streams/${streamId}/end`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to end stream: ${response.status}`);
  const data = await response.json();
  return data.stream;
}

/**
 * Cancel scheduled stream
 */
export async function cancelStream(streamId: string): Promise<boolean> {
  const url = getApiUrl(`/api/streams/${streamId}/cancel`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  return response.ok;
}

/**
 * Delete stream
 */
export async function deleteStream(streamId: string): Promise<boolean> {
  const url = getApiUrl(`/api/streams/${streamId}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  
  return response.ok;
}

/**
 * List streams
 */
export async function listStreams(filters: {
  status?: StreamStatus;
  type?: StreamType;
  category?: string;
  ownerId?: string;
  search?: string;
  isLive?: boolean;
  limit?: number;
  offset?: number;
  sortBy?: "viewers" | "recent" | "scheduled" | "popular";
} = {}): Promise<{ streams: Stream[]; total: number }> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.type) params.set("type", filters.type);
  if (filters.category) params.set("category", filters.category);
  if (filters.ownerId) params.set("ownerId", filters.ownerId);
  if (filters.search) params.set("search", filters.search);
  if (filters.isLive) params.set("isLive", "true");
  if (filters.limit) params.set("limit", filters.limit.toString());
  if (filters.offset) params.set("offset", filters.offset.toString());
  if (filters.sortBy) params.set("sortBy", filters.sortBy);
  
  const url = getApiUrl(`/api/streams?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to list streams: ${response.status}`);
  return response.json();
}

/**
 * Get user's streams
 */
export async function getMyStreams(): Promise<Stream[]> {
  const url = getApiUrl("/api/streams/me");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.streams || [];
}

/**
 * Get live streams
 */
export async function getLiveStreams(limit: number = 20): Promise<Stream[]> {
  const result = await listStreams({ isLive: true, limit, sortBy: "viewers" });
  return result.streams;
}

/**
 * Get scheduled streams
 */
export async function getScheduledStreams(limit: number = 20): Promise<Stream[]> {
  const result = await listStreams({ status: "scheduled", limit, sortBy: "scheduled" });
  return result.streams;
}

// ============================================================================
// CO-HOSTING
// ============================================================================

/**
 * Add co-host to stream
 */
export async function addCoHost(streamId: string, coHostId: string): Promise<Stream | null> {
  const url = getApiUrl(`/api/streams/${streamId}/cohosts`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ coHostId })
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.stream;
}

/**
 * Remove co-host
 */
export async function removeCoHost(streamId: string, coHostId: string): Promise<Stream | null> {
  const url = getApiUrl(`/api/streams/${streamId}/cohosts/${coHostId}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.stream;
}

// ============================================================================
// VIEWER TRACKING
// ============================================================================

/**
 * Join stream as viewer
 */
export async function joinStreamViewer(streamId: string, viewerData: {
  quality: StreamQuality;
  platform: "web" | "android" | "ios" | "tv";
  isSubscriber: boolean;
  isModerator: boolean;
  isVip: boolean;
}): Promise<void> {
  const url = getApiUrl(`/api/streams/${streamId}/viewers/join`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(viewerData)
  });
  
  if (!response.ok) throw new Error(`Failed to join stream: ${response.status}`);
}

/**
 * Leave stream as viewer
 */
export async function leaveStreamViewer(streamId: string, watchTime: number): Promise<void> {
  const url = getApiUrl(`/api/streams/${streamId}/viewers/leave`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ watchTime })
  });
  
  if (!response.ok) throw new Error(`Failed to leave stream: ${response.status}`);
}

/**
 * Get current viewers
 */
export async function getCurrentViewers(streamId: string): Promise<StreamViewer[]> {
  const url = getApiUrl(`/api/streams/${streamId}/viewers`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.viewers || [];
}

/**
 * Get viewer stats
 */
export async function getViewerStats(streamId: string): Promise<{
  current: number;
  peak: number;
  total: number;
  averageWatchTime: number;
  uniqueViewers: number;
}> {
  const url = getApiUrl(`/api/streams/${streamId}/viewers/stats`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) {
    return { current: 0, peak: 0, total: 0, averageWatchTime: 0, uniqueViewers: 0 };
  }
  
  const data = await response.json();
  return data.stats;
}

/**
 * Update viewer quality
 */
export async function updateViewerQuality(_streamId: string, _quality: StreamQuality): Promise<void> {
  // This would be called periodically during streaming
  // Implementation depends on streaming SDK
}

// ============================================================================
// CHAT
// ============================================================================

/**
 * Send chat message
 */
export async function sendChatMessage(streamId: string, data: {
  content: string;
  type?: "text" | "emote" | "system" | "donation" | "subscription" | "raid";
  metadata?: Record<string, unknown>;
}): Promise<StreamChatMessage> {
  const url = getApiUrl(`/api/streams/${streamId}/chat`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to send chat: ${response.status}`);
  const data_ = await response.json();
  return data_.message;
}

/**
 * Get chat messages
 */
export async function getChatMessages(streamId: string, limit: number = 100, before?: string): Promise<StreamChatMessage[]> {
  const params = new URLSearchParams({ limit: limit.toString() });
  if (before) params.set("before", before);
  
  const url = getApiUrl(`/api/streams/${streamId}/chat?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.messages || [];
}

/**
 * Delete chat message (moderator)
 */
export async function deleteChatMessage(streamId: string, messageId: string): Promise<boolean> {
  const url = getApiUrl(`/api/streams/${streamId}/chat/${messageId}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  
  return response.ok;
}

/**
 * Moderate chat
 */
export async function moderateChat(streamId: string, action: "timeout" | "ban" | "slow_mode" | "followers_only" | "subscribers_only", targetUid: string, durationSeconds?: number, reason?: string): Promise<boolean> {
  const url = getApiUrl(`/api/streams/${streamId}/moderate`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, targetUid, durationSeconds, reason })
  });
  
  return response.ok;
}

// ============================================================================
// DONATIONS
// ============================================================================

/**
 * Create donation
 */
export async function createDonation(streamId: string, data: {
  amount: number;
  currency: string;
  message?: string;
  isAnonymous: boolean;
  paymentId: string;
}): Promise<Donation> {
  const url = getApiUrl(`/api/streams/${streamId}/donations`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create donation: ${response.status}`);
  const data_ = await response.json();
  return data_.donation;
}

/**
 * Get stream donations
 */
export async function getDonations(streamId: string, limit: number = 50): Promise<Donation[]> {
  const url = getApiUrl(`/api/streams/${streamId}/donations?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.donations || [];
}

// ============================================================================
// SUBSCRIPTIONS
// ============================================================================

/**
 * Subscribe to streamer
 */
export async function subscribeToStreamer(streamId: string, tier: "tier1" | "tier2" | "tier3", paymentMethodId: string): Promise<void> {
  const url = getApiUrl(`/api/streams/${streamId}/subscribe`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ tier, paymentMethodId })
  });
  
  if (!response.ok) throw new Error(`Failed to subscribe: ${response.status}`);
}

// ============================================================================
// CLIPS
// ============================================================================

/**
 * Create clip
 */
export async function createClip(streamId: string, data: {
  title: string;
  description: string;
  startTime: number;
  endTime: number;
}): Promise<StreamClip> {
  const url = getApiUrl(`/api/streams/${streamId}/clips`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create clip: ${response.status}`);
  const data_ = await response.json();
  return data_.clip;
}

/**
 * Get stream clips
 */
export async function getClips(streamId: string, limit: number = 20): Promise<StreamClip[]> {
  const url = getApiUrl(`/api/streams/${streamId}/clips?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.clips || [];
}

// ============================================================================
// RECORDING
// ============================================================================

/**
 * Get recording URL
 */
export async function getRecording(streamId: string): Promise<string | null> {
  const url = getApiUrl(`/api/streams/${streamId}/recording`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.recordingUrl;
}

// ============================================================================
// ANALYTICS
// ============================================================================

/**
 * Get stream analytics (owner only)
 */
export async function getStreamAnalytics(streamId: string): Promise<StreamAnalytics | null> {
  const url = getApiUrl(`/api/streams/${streamId}/analytics`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.analytics;
}

// ============================================================================
// SCHEDULES
// ============================================================================

/**
 * Create stream schedule
 */
export async function createSchedule(data: {
  title: string;
  description: string;
  category: string;
  scheduledAt: string;
  durationMinutes: number;
  isRecurring?: boolean;
  recurrenceRule?: string;
  reminderEnabled?: boolean;
}): Promise<StreamSchedule> {
  const url = getApiUrl("/api/streams/schedules");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to create schedule: ${response.status}`);
  const data_ = await response.json();
  return data_.schedule;
}

/**
 * Get upcoming schedules
 */
export async function getUpcomingSchedules(limit: number = 10): Promise<StreamSchedule[]> {
  const url = getApiUrl(`/api/streams/schedules?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.schedules || [];
}

// ============================================================================
// RAIDS
// ============================================================================

/**
 * Start raid
 */
export async function startRaid(fromStreamId: string, toStreamId: string): Promise<Raid> {
  const url = getApiUrl(`/api/streams/${fromStreamId}/raid`);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ targetStreamId: toStreamId })
  });
  
  if (!response.ok) throw new Error(`Failed to start raid: ${response.status}`);
  const data = await response.json();
  return data.raid;
}

/**
 * Complete raid
 */
export async function completeRaid(raidId: string): Promise<Raid | null> {
  const url = getApiUrl(`/api/raids/${raidId}/complete`);
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  return data.raid;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Format stream status for display
 */
export function formatStreamStatus(status: StreamStatus): { label: string; color: string; icon: string; pulse: boolean } {
  switch (status) {
    case "live":
      return { label: "LIVE", color: "text-red-600 bg-red-50", icon: "🔴", pulse: true };
    case "scheduled":
      return { label: "Scheduled", color: "text-blue-600 bg-blue-50", icon: "📅", pulse: false };
    case "ended":
      return { label: "Ended", color: "text-gray-600 bg-gray-50", icon: "⏹️", pulse: false };
    case "archived":
      return { label: "Archived", color: "text-purple-600 bg-purple-50", icon: "📦", pulse: false };
    case "cancelled":
      return { label: "Cancelled", color: "text-orange-600 bg-orange-50", icon: "❌", pulse: false };
  }
}

/**
 * Format stream type for display
 */
export function formatStreamType(type: StreamType): string {
  const labels: Record<StreamType, string> = {
    public: "Public",
    private: "Private",
    followers: "Followers Only",
    subscribers: "Subscribers Only",
    ticketed: "Ticketed"
  };
  return labels[type] || type;
}

/**
 * Format duration
 */
export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  }
  return `${secs}s`;
}

/**
 * Format viewer count
 */
export function formatViewerCount(count: number): string {
  if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
  if (count >= 1000) return `${(count / 1000).toFixed(1)}K`;
  return count.toString();
}

/**
 * Format donation amount
 */
export function formatDonationAmount(amount: number, currency: string = "USD"): string {
  const formatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });
  return formatter.format(amount / 100);
}

/**
 * Get stream quality options
 */
export function getStreamQualityOptions(): { value: StreamQuality; label: string; bitrate: number }[] {
  return [
    { value: "1080p", label: "1080p (Full HD)", bitrate: 6000 },
    { value: "720p", label: "720p (HD)", bitrate: 3000 },
    { value: "480p", label: "480p (SD)", bitrate: 1500 },
    { value: "360p", label: "360p (Low)", bitrate: 800 },
    { value: "auto", label: "Auto", bitrate: 0 }
  ];
}

/**
 * Check if stream is live
 */
export function isStreamLive(stream: Stream): boolean {
  return stream.status === "live";
}

/**
 * Check if stream is scheduled
 */
export function isStreamScheduled(stream: Stream): boolean {
  return stream.status === "scheduled";
}

/**
 * Get time until stream starts
 */
export function getTimeUntilStream(stream: Stream): string | null {
  if (!stream.scheduledAt) return null;
  
  const now = Date.now();
  const scheduled = new Date(stream.scheduledAt).getTime();
  const diff = scheduled - now;
  
  if (diff <= 0) return "Starting now";
  
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * Get ingest URL for streaming software
 */
export function getIngestUrl(stream: Stream): string {
  return stream.ingestUrl;
}

/**
 * Generate stream key for OBS/Streamlabs
 */
export function getStreamKey(stream: Stream): string {
  return stream.streamKey;
}

/**
 * Format schedule for display
 */
export function formatSchedule(schedule: StreamSchedule): string {
  const date = new Date(schedule.scheduledAt);
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  
  let result = `${dateStr} at ${timeStr}`;
  if (schedule.isRecurring) result += " (Recurring)";
  return result;
}

export type {
};