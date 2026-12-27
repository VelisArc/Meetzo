import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/database";
import { useAuth } from "@/components/AuthProvider";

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
  nextCursor?: string | null;
}

const fetchActivityLog = async (action?: string, limit = 50, offset = 0, cursor?: string): Promise<ActivityLogResponse> => {
  const params = new URLSearchParams();
  if (action) params.set("action", action);
  params.set("limit", limit.toString());
  params.set("offset", offset.toString());
  if (cursor) params.set("cursor", cursor);

  const response = await apiFetch(`/api/me/activity-log?${params.toString()}`);
  if (!response.ok) throw new Error("Failed to fetch activity log");
  return response.json();
};

export function useActivityLog(action?: string, enabled = true, limit = 50) {
  const { user } = useAuth();
  const pageSize = Math.max(1, Math.min(100, Math.floor(limit)));
  return useInfiniteQuery({
    queryKey: ["activity-log", user?.uid, action, pageSize],
    initialPageParam: { offset: 0 } as { offset: number; cursor?: string },
    queryFn: async ({ pageParam }) => fetchActivityLog(action, pageSize, pageParam.offset, pageParam.cursor),
    getNextPageParam: (lastPage, pages) => {
      if (!lastPage.hasMore) return undefined;
      return lastPage.nextCursor
        ? { offset: 0, cursor: lastPage.nextCursor }
        : { offset: pages.length * pageSize };
    },
    enabled: enabled && Boolean(user?.uid),
    staleTime: 5 * 60 * 1000, // 5 minutes
  });
}

export function useActivityLogSnapshot(action?: string) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["activity-log", user?.uid, "snapshot", action],
    queryFn: () => fetchActivityLog(action, 100, 0),
    enabled: Boolean(user?.uid),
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
