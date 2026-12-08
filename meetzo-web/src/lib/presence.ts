/**
 * Meetzo Web - Real-time Presence Client
 * 
 * TypeScript client for real-time presence system including
 * online status, typing indicators, activity tracking, and subscriptions
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type PresenceStatus = "online" | "away" | "busy" | "offline" | "invisible";

export interface UserPresence {
  uid: string;
  status: PresenceStatus;
  lastActive: string;
  platform: "web" | "android" | "ios";
  deviceId: string;
  appVersion: string;
  isTyping: boolean;
  typingInMatch?: string;
  customStatus?: string;
  showOnline: boolean;
  updatedAt: string;
}

export interface TypingIndicator {
  matchId: string;
  userId: string;
  userName: string;
  startedAt: string;
  expiresAt: string;
}

export interface ActivityEvent {
  uid: string;
  eventType: "app_open" | "app_close" | "screen_view" | "swipe" | "match" | "message" | "call_start" | "call_end";
  timestamp: string;
  metadata?: Record<string, unknown>;
  platform: "web" | "android" | "ios";
  deviceId: string;
  sessionId: string;
}

export interface PresenceConfig {
  uid: string;
  showOnlineStatus: boolean;
  showLastSeen: boolean;
  showTypingIndicator: boolean;
  autoAwayMinutes: number;
  busyModeEnabled: boolean;
  invisibleMode: boolean;
  updatedAt: string;
}

export interface Subscription {
  targetUid: string;
  notifyOnOnline: boolean;
  notifyOnOffline: boolean;
  notifyOnTyping: boolean;
  subscribedAt: string;
}

export interface ActivityAnalytics {
  dailyActive: number[];
  eventsByType: Record<string, number>;
  sessionCount: number;
  avgSessionDuration: number;
  peakHours: number[];
}

export interface SessionInfo {
  sessionId: string;
  platform: string;
  deviceId: string;
  connectedAt: string;
}

// ============================================================================
// PRESENCE STATE MANAGEMENT
// ============================================================================

// In-memory cache for presence data
const presenceCache = new Map<string, UserPresence>();
const typingCache = new Map<string, TypingIndicator[]>();
const subscriptionCache = new Set<string>();

let presenceUpdateCallbacks: ((presence: UserPresence) => void)[] = [];
let typingUpdateCallbacks: ((matchId: string, indicators: TypingIndicator[]) => void)[] = [];

/**
 * Subscribe to presence updates
 */
export function onPresenceUpdate(callback: (presence: UserPresence) => void): () => void {
  presenceUpdateCallbacks.push(callback);
  return () => {
    presenceUpdateCallbacks = presenceUpdateCallbacks.filter(cb => cb !== callback);
  };
}

/**
 * Subscribe to typing indicator updates
 */
export function onTypingUpdate(callback: (matchId: string, indicators: TypingIndicator[]) => void): () => void {
  typingUpdateCallbacks.push(callback);
  return () => {
    typingUpdateCallbacks = typingUpdateCallbacks.filter(cb => cb !== callback);
  };
}

// ============================================================================
// OWN PRESENCE MANAGEMENT
// ============================================================================

/**
 * Get own presence
 */
export async function getMyPresence(): Promise<UserPresence | null> {
  const url = getApiUrl("/api/presence/me");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  const presence = data.presence;
  presenceCache.set(presence.uid, presence);
  return presence;
}

/**
 * Update own presence
 */
export async function updateMyPresence(updates: Partial<Pick<UserPresence, "status" | "platform" | "deviceId" | "appVersion" | "customStatus" | "showOnline">>): Promise<UserPresence> {
  const url = getApiUrl("/api/presence/me");
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) throw new Error(`Failed to update presence: ${response.status}`);
  const data = await response.json();
  const presence = data.presence;
  presenceCache.set(presence.uid, presence);
  presenceUpdateCallbacks.forEach(cb => cb(presence));
  return presence;
}

/**
 * Set online status
 */
export async function setOnline(): Promise<UserPresence> {
  return updateMyPresence({ status: "online", showOnline: true });
}

/**
 * Set away status
 */
export async function setAway(): Promise<UserPresence> {
  return updateMyPresence({ status: "away" });
}

/**
 * Set busy status
 */
export async function setBusy(): Promise<UserPresence> {
  return updateMyPresence({ status: "busy" });
}

/**
 * Set invisible status
 */
export async function setInvisible(): Promise<UserPresence> {
  return updateMyPresence({ status: "invisible", showOnline: false });
}

/**
 * Set custom status
 */
export async function setCustomStatus(status: string): Promise<UserPresence> {
  return updateMyPresence({ customStatus: status });
}

/**
 * Handle app foreground
 */
export async function handleAppForeground(deviceId: string): Promise<void> {
  await updateMyPresence({ status: "online", deviceId });
}

/**
 * Handle app background
 */
export async function handleAppBackground(deviceId: string): Promise<void> {
  await updateMyPresence({ status: "away", deviceId });
}

// ============================================================================
// OTHER USERS' PRESENCE
// ============================================================================

/**
 * Get presence for multiple users
 */
export async function getBulkPresence(uids: string[]): Promise<Record<string, UserPresence>> {
  if (uids.length === 0) return {};
  if (uids.length > 100) throw new Error("Maximum 100 users per request");
  
  // Check cache first
  const result: Record<string, UserPresence> = {};
  const missing: string[] = [];
  
  for (const uid of uids) {
    const cached = presenceCache.get(uid);
    if (cached) {
      result[uid] = cached;
    } else {
      missing.push(uid);
    }
  }
  
  if (missing.length > 0) {
    const url = getApiUrl("/api/presence/bulk");
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ uids: missing })
    });
    
    if (response.ok) {
      const data = await response.json();
      for (const [uid, presence] of Object.entries(data.presences)) {
        result[uid] = presence as UserPresence;
        presenceCache.set(uid, presence as UserPresence);
      }
    }
  }
  
  return result;
}

/**
 * Get specific user's presence
 */
export async function getUserPresence(uid: string): Promise<UserPresence | null> {
  // Check cache
  const cached = presenceCache.get(uid);
  if (cached) return cached;
  
  const url = getApiUrl(`/api/presence/${uid}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return null;
  const data = await response.json();
  const presence = data.presence;
  presenceCache.set(uid, presence);
  return presence;
}

/**
 * Subscribe to user's presence updates
 */
export async function subscribeToPresence(targetUid: string, options: {
  notifyOnOnline?: boolean;
  notifyOnOffline?: boolean;
  notifyOnTyping?: boolean;
} = {}): Promise<{ ok: boolean }> {
  if (targetUid === (await getMyUid())) throw new Error("Cannot subscribe to yourself");
  
  const url = getApiUrl("/api/presence/subscribe");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ targetUid, ...options })
  });
  
  if (!response.ok) throw new Error(`Failed to subscribe: ${response.status}`);
  subscriptionCache.add(targetUid);
  return response.json();
}

/**
 * Unsubscribe from presence updates
 */
export async function unsubscribeFromPresence(targetUid: string): Promise<{ ok: boolean }> {
  const url = getApiUrl(`/api/presence/subscribe/${targetUid}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to unsubscribe: ${response.status}`);
  subscriptionCache.delete(targetUid);
  return response.json();
}

/**
 * Get all subscriptions
 */
export async function getSubscriptions(): Promise<Subscription[]> {
  const url = getApiUrl("/api/presence/subscriptions");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.subscriptions || [];
}

// ============================================================================
// TYPING INDICATORS
// ============================================================================

/**
 * Start typing indicator
 */
export async function startTyping(matchId: string): Promise<{ ok: boolean }> {
  const url = getApiUrl("/api/presence/typing/start");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ matchId })
  });
  
  if (!response.ok) throw new Error(`Failed to start typing: ${response.status}`);
  return response.json();
}

/**
 * Stop typing indicator
 */
export async function stopTyping(matchId: string): Promise<{ ok: boolean }> {
  const url = getApiUrl("/api/presence/typing/stop");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ matchId })
  });
  
  if (!response.ok) throw new Error(`Failed to stop typing: ${response.status}`);
  
  // Clear local cache
  typingCache.delete(matchId);
  return response.json();
}

/**
 * Get typing indicators for a match
 */
export async function getTypingIndicators(matchId: string): Promise<TypingIndicator[]> {
  // Check cache
  const cached = typingCache.get(matchId);
  if (cached) return cached;
  
  const url = getApiUrl(`/api/presence/typing/${matchId}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  const indicators = data.typing || [];
  typingCache.set(matchId, indicators);
  return indicators;
}

/**
 * Subscribe to typing indicators via WebSocket
 */
export function subscribeToTyping(matchId: string, callback: (indicators: TypingIndicator[]) => void): () => void {
  // This would connect to WebSocket in production
  // For now, poll the API
  const interval = setInterval(async () => {
    const indicators = await getTypingIndicators(matchId);
    callback(indicators);
  }, 2000);
  
  return () => clearInterval(interval);
}

// ============================================================================
// PRESENCE CONFIGURATION
// ============================================================================

/**
 * Get presence configuration
 */
export async function getPresenceConfig(): Promise<PresenceConfig> {
  const url = getApiUrl("/api/presence/config");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get config: ${response.status}`);
  const data = await response.json();
  return data.config;
}

/**
 * Update presence configuration
 */
export async function updatePresenceConfig(updates: Partial<PresenceConfig>): Promise<PresenceConfig> {
  const url = getApiUrl("/api/presence/config");
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(updates)
  });
  
  if (!response.ok) throw new Error(`Failed to update config: ${response.status}`);
  const data = await response.json();
  return data.config;
}

/**
 * Enable/disable invisible mode
 */
export async function setInvisibleMode(enabled: boolean): Promise<PresenceConfig> {
  return updatePresenceConfig({ invisibleMode: enabled });
}

/**
 * Set auto-away timeout
 */
export async function setAutoAwayMinutes(minutes: number): Promise<PresenceConfig> {
  return updatePresenceConfig({ autoAwayMinutes: Math.max(1, Math.min(60, minutes)) });
}

/**
 * Enable/disable busy mode
 */
export async function setBusyMode(enabled: boolean): Promise<PresenceConfig> {
  return updatePresenceConfig({ busyModeEnabled: enabled });
}

// ============================================================================
// ACTIVITY TRACKING
// ============================================================================

/**
 * Record activity event
 */
export async function recordActivity(event: Omit<ActivityEvent, "uid">): Promise<{ ok: boolean }> {
  const url = getApiUrl("/api/presence/activity");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(event)
  });
  
  if (!response.ok) throw new Error(`Failed to record activity: ${response.status}`);
  return response.json();
}

/**
 * Get recent activity
 */
export async function getActivity(limit: number = 100): Promise<ActivityEvent[]> {
  const url = getApiUrl(`/api/presence/activity?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.activity || [];
}

/**
 * Get activity analytics
 */
export async function getActivityAnalytics(days: number = 7): Promise<ActivityAnalytics> {
  const url = getApiUrl(`/api/presence/analytics?days=${days}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) {
    return {
      dailyActive: [],
      eventsByType: {},
      sessionCount: 0,
      avgSessionDuration: 0,
      peakHours: []
    };
  }
  
  const data = await response.json();
  return data.analytics;
}

// ============================================================================
// SESSION MANAGEMENT
// ============================================================================

/**
 * Get active sessions
 */
export async function getSessions(): Promise<SessionInfo[]> {
  const url = getApiUrl("/api/presence/sessions");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.sessions || [];
}

/**
 * Revoke session
 */
export async function revokeSession(sessionId: string): Promise<{ ok: boolean }> {
  const url = getApiUrl(`/api/presence/sessions/${sessionId}`);
  const response = await fetch(url, {
    method: "DELETE",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to revoke session: ${response.status}`);
  return response.json();
}

/**
 * Revoke all other sessions
 */
export async function revokeAllOtherSessions(currentSessionId: string): Promise<number> {
  const sessions = await getSessions();
  let revoked = 0;
  
  for (const session of sessions) {
    if (session.sessionId !== currentSessionId) {
      try {
        await revokeSession(session.sessionId);
        revoked++;
      } catch (e) {
        console.warn(`Failed to revoke session ${session.sessionId}:`, e);
      }
    }
  }
  
  return revoked;
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

let myUidCache: string | null = null;

async function getMyUid(): Promise<string> {
  if (myUidCache) return myUidCache;
  
  const presence = await getMyPresence();
  if (presence) {
    myUidCache = presence.uid;
    return presence.uid;
  }
  
  throw new Error("Not authenticated");
}

/**
 * Format presence status for display
 */
export function formatPresenceStatus(status: PresenceStatus): { label: string; color: string; icon: string } {
  switch (status) {
    case "online":
      return { label: "Online", color: "text-green-600", icon: "🟢" };
    case "away":
      return { label: "Away", color: "text-yellow-600", icon: "🟡" };
    case "busy":
      return { label: "Busy", color: "text-red-600", icon: "🔴" };
    case "offline":
      return { label: "Offline", color: "text-gray-500", icon: "⚪" };
    case "invisible":
      return { label: "Invisible", color: "text-purple-600", icon: "🟣" };
  }
}

/**
 * Format last active time
 */
export function formatLastActive(lastActive: string): string {
  const now = Date.now();
  const last = new Date(lastActive).getTime();
  const diff = now - last;
  
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 604800000) return `${Math.floor(diff / 86400000)}d ago`;
  return new Date(lastActive).toLocaleDateString();
}

/**
 * Check if user is recently active
 */
export function isRecentlyActive(lastActive: string, thresholdMinutes: number = 5): boolean {
  const diff = Date.now() - new Date(lastActive).getTime();
  return diff < thresholdMinutes * 60 * 1000;
}

/**
 * Get presence status priority for sorting
 */
export function getPresencePriority(status: PresenceStatus): number {
  switch (status) {
    case "online": return 0;
    case "away": return 1;
    case "busy": return 2;
    case "invisible": return 3;
    case "offline": return 4;
  }
}

/**
 * Sort users by presence status
 */
export function sortByPresence<T extends { presence?: UserPresence }>(users: T[]): T[] {
  return [...users].sort((a, b) => {
    const aStatus = a.presence?.status || "offline";
    const bStatus = b.presence?.status || "offline";
    return getPresencePriority(aStatus) - getPresencePriority(bStatus);
  });
}

/**
 * Create presence indicator component props
 */
export function createPresenceIndicatorProps(presence: UserPresence | null, options: { showLabel?: boolean; size?: "sm" | "md" | "lg" } = {}): {
  status: PresenceStatus;
  label: string;
  color: string;
  icon: string;
  lastActive: string;
  showLabel: boolean;
  size: "sm" | "md" | "lg";
} {
  if (!presence) {
    return {
      status: "offline",
      label: "Offline",
      color: "text-gray-500",
      icon: "⚪",
      lastActive: "Never",
      showLabel: options.showLabel ?? true,
      size: options.size ?? "md"
    };
  }
  
  const formatted = formatPresenceStatus(presence.status);
  return {
    status: presence.status,
    label: formatted.label,
    color: formatted.color,
    icon: formatted.icon,
    lastActive: formatLastActive(presence.lastActive),
    showLabel: options.showLabel ?? true,
    size: options.size ?? "md"
  };
}

export type {
};