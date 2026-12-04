import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { getApiUrl } from "@/lib/api";

interface Activity {
  id: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  metadata: Record<string, unknown>;
  ip_address: string;
  user_agent: string | null;
  created_at: string;
}

interface ActivityLogResponse {
  activities: Activity[];
  hasMore: boolean;
  limit: number;
  offset: number;
}

const fetchActivityLog = async (action?: string, limit = 50, offset = 0): Promise<ActivityLogResponse> => {
  const url = new URL(getApiUrl("/api/me/activity-log"));
  if (action) url.searchParams.set("action", action);
  url.searchParams.set("limit", limit.toString());
  url.searchParams.set("offset", offset.toString());

  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) throw new Error("Failed to fetch activity log");
  return response.json();
};

export function useActivityLog(action?: string, enabled = true, limit = 50) {
  const pageSize = Math.max(1, Math.min(100, Math.floor(limit)));
  return useInfiniteQuery({
    queryKey: ["activity-log", action, pageSize],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => fetchActivityLog(action, pageSize, pageParam),
    getNextPageParam: (lastPage, pages) => {
      if (!lastPage.hasMore) return undefined;
      return pages.length * pageSize;
    },
    enabled,
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useActivityLogSnapshot(action?: string) {
  return useQuery({
    queryKey: ["activity-log", "snapshot", action],
    queryFn: () => fetchActivityLog(action, 100, 0),
    staleTime: 60 * 1000, // 1 minute
  });
}

export function getActivityActionLabel(action: string): string {
  const labels: Record<string, string> = {
    "login": "Login",
    "logout": "Logout",
    "profile_updated": "Profile Updated",
    "password_changed": "Password Changed",
    "email_verified": "Email Verified",
    "photo_added": "Photo Added",
    "photo_removed": "Photo Removed",
    "match_created": "Match Created",
    "match_unmatched": "Unmatched",
    "message_sent": "Message Sent",
    "message_deleted": "Message Deleted",
    "block_added": "Blocked User",
    "block_removed": "Unblocked User",
    "swipe_rewind": "Swipe Rewind",
    "premium_upgraded": "Premium Upgrade",
    "referral_applied": "Referral Applied",
    "data_export_requested": "Data Export Requested",
  };
  return labels[action] || action.replace(/_/g, " ").replace(/\b\w/g, l => l.toUpperCase());
}

export function getActivityActionIcon(action: string): string {
  const icons: Record<string, string> = {
    login: "🔑",
    logout: "🚪",
    profile_updated: "✏️",
    password_changed: "🔒",
    email_verified: "📧",
    photo_added: "📸",
    photo_removed: "🗑️",
    match_created: "💘",
    match_unmatched: "💔",
    message_sent: "💬",
    message_deleted: "🗑️",
    block_added: "🚫",
    block_removed: "✅",
    swipe_rewind: "↩️",
    premium_upgraded: "💎",
    referral_applied: "🎁",
    data_export_requested: "📥",
  };
  return icons[action] || "📋";
}
