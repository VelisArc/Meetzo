/**
 * Meetzo Web — Group Chats client.
 *
 * Typed wrapper around the `meetzo-server` group-chat API: chats, members and
 * roles, invites, messages (with reactions/pins), polls, media, links, calls,
 * reports and per-member notification settings. Every function maps 1:1 to a
 * route registered by `meetzo-server/src/server/groupChats.ts`.
 */

import { apiFetch } from "./database";

export class GroupChatRequestError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "GroupChatRequestError";
    this.status = status;
  }
}

export type GroupChatType =
  | "general"
  | "circle"
  | "event"
  | "interest"
  | "support"
  | "private"
  | "announcement";

export type GroupChatVisibility = "public" | "private" | "hidden" | "invite_only";
export type GroupChatStatus = "active" | "archived" | "deleted" | "frozen";

export type GroupChatRole = "owner" | "admin" | "moderator" | "member" | "muted" | "banned";
export type GroupChatMemberStatus = "active" | "pending" | "invited" | "left" | "removed" | "banned";
export type GroupChatNotificationLevel = "all" | "mentions" | "none";

export type GroupChatSettings = {
  allowInvites?: boolean;
  allowMedia?: boolean;
  allowPolls?: boolean;
  allowVoice?: boolean;
  muteNotifications?: boolean;
  requireApproval?: boolean;
  ephemeralMessages?: boolean;
  ephemeralDuration?: number;
};

export type GroupChat = {
  id: string;
  name: string;
  description: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  type: GroupChatType;
  creatorUid: string;
  circleId: string | null;
  eventId: string | null;
  visibility: GroupChatVisibility;
  status: GroupChatStatus;
  maxMembers: number;
  memberCount: number;
  messageCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  unreadCount: number;
  settings: GroupChatSettings;
  createdAt: string;
  updatedAt: string;
  myRole?: GroupChatRole;
  myStatus?: GroupChatMemberStatus;
  myNotificationLevel?: GroupChatNotificationLevel;
  myMutedUntil?: string | null;
  myCustomNickname?: string | null;
  isPinned?: boolean;
};

export type GroupChatMember = {
  id: string;
  groupChatId: string;
  uid: string;
  role: GroupChatRole;
  status: GroupChatMemberStatus;
  joinedAt: string;
  leftAt: string | null;
  invitedByUid: string | null;
  lastReadAt: string | null;
  lastSeenAt: string | null;
  mutedUntil: string | null;
  notificationLevel: GroupChatNotificationLevel;
  customNickname: string | null;
  isPinned: boolean;
  profile: {
    uid: string;
    fullName: string | null;
    avatarUrl: string | null;
    verified: number | null;
  };
};

export type GroupChatMessage = {
  id: string;
  groupChatId: string;
  senderUid: string;
  content: string;
  contentType: string;
  mediaUrl: string | null;
  mediaThumbnailUrl: string | null;
  mediaMetadata: Record<string, unknown>;
  replyToMessageId: string | null;
  forwardFromMessageId: string | null;
  isEdited: boolean;
  isDeleted: boolean;
  deletedByUid: string | null;
  deletedAt: string | null;
  isPinned: boolean;
  pinnedByUid: string | null;
  pinnedAt: string | null;
  expiresAt: string | null;
  mentions: string[];
  reactions: Record<string, string[]>;
  readBy: string[];
  deliveredTo: string[];
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  senderName: string | null;
  senderAvatarUrl: string | null;
  snippet?: string | null;
};

export type GroupChatPollOption = {
  id: string;
  text: string;
  vote_count: number;
};

export type GroupChatPoll = {
  id: string;
  group_chat_id: string;
  message_id: string;
  creator_uid: string;
  creator_name: string | null;
  question: string;
  options_json: string;
  settings_json: string;
  total_votes: number;
  status: "active" | "closed" | "expired";
  expires_at: string | null;
  closed_at: string | null;
  created_at: string;
};

export type GroupChatMedia = {
  id: string;
  messageId: string;
  senderUid: string;
  senderName: string | null;
  mediaType: string;
  mediaUrl: string;
  mediaThumbnailUrl: string | null;
  mediaMetadata: Record<string, unknown>;
  createdAt: string;
};

export type GroupChatLink = {
  id: string;
  messageId: string;
  senderUid: string;
  senderName: string | null;
  url: string;
  title: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  domain: string | null;
  createdAt: string;
};

export type GroupChatCall = {
  id: string;
  group_chat_id: string;
  host_uid: string;
  host_name: string | null;
  call_type: "voice" | "video";
  title: string | null;
  status: "scheduled" | "live" | "ended" | "cancelled";
  max_participants: number;
  participant_count: number;
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  created_at: string;
};

export type GroupChatBan = {
  id: string;
  group_chat_id: string;
  uid: string;
  banned_by_uid: string;
  reason: string | null;
  expires_at: string | null;
  created_at: string;
  full_name: string | null;
  avatar_url: string | null;
};

export type GroupChatReport = {
  id: string;
  group_chat_id: string;
  reported_uid: string;
  reporter_uid: string;
  message_id: string | null;
  reason: string | null;
  details: string | null;
  status: string;
  action_taken: string | null;
  created_at: string;
  reporter_name: string | null;
  reported_name: string | null;
};

export type GroupChatIceConfig = {
  iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }>;
  relayAvailable: boolean;
  expiresAt: number | null;
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await apiFetch(path, init);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : "Something went wrong. Please try again.";
    throw new GroupChatRequestError(message, response.status);
  }
  return payload as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const query = (params: Record<string, string | number | boolean | undefined>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "" || value === false) continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};

const chatPath = (id: string) => `/api/group-chats/${encodeURIComponent(id)}`;

/* ------------------------------------------------------------------ */
/* Chats                                                              */
/* ------------------------------------------------------------------ */

export function listGroupChats(
  params: { type?: GroupChatType | ""; archived?: boolean; limit?: number; offset?: number } = {},
) {
  return request<{ groupChats: GroupChat[]; hasMore: boolean }>(
    `/api/group-chats${query({ type: params.type, archived: params.archived, limit: params.limit, offset: params.offset })}`,
  );
}

export function discoverGroupChats(
  params: { q?: string; type?: GroupChatType | ""; limit?: number; offset?: number } = {},
) {
  return request<{ groupChats: GroupChat[]; hasMore: boolean }>(
    `/api/group-chats/discover${query({ q: params.q, type: params.type, limit: params.limit, offset: params.offset })}`,
  );
}

export type CreateGroupChatBody = {
  name: string;
  description?: string;
  type?: GroupChatType;
  visibility?: GroupChatVisibility;
  maxMembers?: number;
  avatarUrl?: string;
  bannerUrl?: string;
} & GroupChatSettings;

export function createGroupChat(body: CreateGroupChatBody) {
  return request<GroupChat>("/api/group-chats", json("POST", body));
}

export function getGroupChat(id: string) {
  return request<GroupChat>(chatPath(id));
}

export type UpdateGroupChatBody = {
  name?: string;
  description?: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  visibility?: GroupChatVisibility;
  maxMembers?: number;
  settings?: GroupChatSettings;
};

export function updateGroupChat(id: string, body: UpdateGroupChatBody) {
  return request<GroupChat>(chatPath(id), json("PATCH", body));
}

export function deleteGroupChat(id: string) {
  return request<{ ok: boolean }>(chatPath(id), { method: "DELETE" });
}

export function joinGroupChat(id: string) {
  return request<GroupChat>(`${chatPath(id)}/join`, json("POST", {}));
}

export function leaveGroupChat(id: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/leave`, json("POST", {}));
}

/* ------------------------------------------------------------------ */
/* Members & moderation                                               */
/* ------------------------------------------------------------------ */

export function listGroupChatMembers(
  id: string,
  params: { role?: GroupChatRole | ""; status?: GroupChatMemberStatus | ""; search?: string; limit?: number; offset?: number } = {},
) {
  return request<{ members: GroupChatMember[]; hasMore: boolean }>(
    `${chatPath(id)}/members${query({ role: params.role, status: params.status, search: params.search, limit: params.limit, offset: params.offset })}`,
  );
}

export function inviteToGroupChat(
  id: string,
  body: { inviteeUid?: string; inviteeEmail?: string; inviteePhone?: string },
) {
  return request<{ id: string; inviteCode: string; expiresAt: string }>(
    `${chatPath(id)}/invite`,
    json("POST", body),
  );
}

export function acceptGroupChatInvite(code: string) {
  return request<{ ok: boolean; groupChatId: string }>(
    `/api/group-chats/invites/${encodeURIComponent(code)}/accept`,
    json("POST", {}),
  );
}

export function kickGroupChatMember(id: string, uid: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/members/${encodeURIComponent(uid)}`, {
    method: "DELETE",
  });
}

export function banGroupChatMember(
  id: string,
  uid: string,
  body: { reason?: string; expiresAt?: string } = {},
) {
  return request<{ ok: boolean; banId: string }>(
    `${chatPath(id)}/members/${encodeURIComponent(uid)}/ban`,
    json("POST", body),
  );
}

export function unbanGroupChatMember(id: string, uid: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/members/${encodeURIComponent(uid)}/ban`, {
    method: "DELETE",
  });
}

export function listGroupChatBans(id: string) {
  return request<{ bans: GroupChatBan[] }>(`${chatPath(id)}/bans`);
}

export function setGroupChatMemberRole(id: string, uid: string, role: "admin" | "moderator" | "member") {
  return request<{ ok: boolean }>(
    `${chatPath(id)}/members/${encodeURIComponent(uid)}/role`,
    json("PATCH", { role }),
  );
}

export function muteGroupChatMember(id: string, uid: string, durationSeconds = 3600) {
  return request<{ ok: boolean; mutedUntil: string }>(
    `${chatPath(id)}/members/${encodeURIComponent(uid)}/mute`,
    json("POST", { duration: durationSeconds }),
  );
}

export function unmuteGroupChatMember(id: string, uid: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/members/${encodeURIComponent(uid)}/mute`, {
    method: "DELETE",
  });
}

/* ------------------------------------------------------------------ */
/* Messages                                                           */
/* ------------------------------------------------------------------ */

export function listGroupChatMessages(
  id: string,
  params: { limit?: number; offset?: number; before?: string; type?: string; search?: string } = {},
) {
  return request<{ messages: GroupChatMessage[]; hasMore: boolean }>(
    `${chatPath(id)}/messages${query({ limit: params.limit, offset: params.offset, before: params.before, type: params.type, search: params.search })}`,
  );
}

export type SendGroupChatMessageBody = {
  content: string;
  contentType?: "text" | "image" | "video" | "audio" | "voice" | "file" | "sticker" | "gif" | "location" | "contact" | "poll";
  mediaUrl?: string;
  mediaThumbnailUrl?: string;
  mediaMetadata?: Record<string, unknown>;
  replyToMessageId?: string;
  forwardFromMessageId?: string;
  mentions?: string[];
  metadata?: Record<string, unknown>;
};

export function sendGroupChatMessage(id: string, body: SendGroupChatMessageBody) {
  return request<GroupChatMessage>(`${chatPath(id)}/messages`, json("POST", body));
}

export type GroupChatMessageAction = "edit" | "delete" | "pin" | "unpin" | "react" | "unreact" | "read";

export function groupChatMessageAction(
  id: string,
  messageId: string,
  action: GroupChatMessageAction,
  body: Record<string, unknown> = {},
) {
  return request<{ ok: boolean }>(
    `${chatPath(id)}/messages/${encodeURIComponent(messageId)}/${action}`,
    json("POST", body),
  );
}

export function searchGroupChatMessages(id: string, q: string, limit = 20) {
  return request<{ results: GroupChatMessage[] }>(
    `${chatPath(id)}/search${query({ q, limit })}`,
  );
}

export function listPinnedGroupChatMessages(id: string) {
  return request<{ messages: GroupChatMessage[] }>(`${chatPath(id)}/pinned`);
}

export function markGroupChatRead(id: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/read`, json("POST", {}));
}

/* ------------------------------------------------------------------ */
/* Polls                                                              */
/* ------------------------------------------------------------------ */

export function parsePollOptions(poll: GroupChatPoll): GroupChatPollOption[] {
  try {
    const parsed = JSON.parse(poll.options_json) as GroupChatPollOption[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function parsePollSettings(poll: GroupChatPoll): {
  allowMultiple?: boolean;
  allowAddOptions?: boolean;
  anonymous?: boolean;
  showResults?: string;
} {
  try {
    const parsed = JSON.parse(poll.settings_json) as Record<string, unknown>;
    return {
      allowMultiple: parsed.allowMultiple === true,
      allowAddOptions: parsed.allowAddOptions === true,
      anonymous: parsed.anonymous !== false,
      showResults: typeof parsed.showResults === "string" ? parsed.showResults : "always",
    };
  } catch {
    return {};
  }
}

export function listGroupChatPolls(id: string) {
  return request<{ polls: GroupChatPoll[] }>(`${chatPath(id)}/polls`);
}

export function createGroupChatPoll(
  id: string,
  body: {
    question: string;
    options: string[];
    allowMultiple?: boolean;
    allowAddOptions?: boolean;
    anonymous?: boolean;
    showResults?: string;
    expiresAt?: string;
  },
) {
  return request<{ pollId: string; messageId: string }>(`${chatPath(id)}/polls`, json("POST", body));
}

export function voteGroupChatPoll(id: string, pollId: string, optionIds: string[]) {
  return request<{ ok: boolean; options: GroupChatPollOption[] }>(
    `${chatPath(id)}/polls/${encodeURIComponent(pollId)}/vote`,
    json("POST", { optionIds }),
  );
}

export function closeGroupChatPoll(id: string, pollId: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/polls/${encodeURIComponent(pollId)}/close`, json("POST", {}));
}

/* ------------------------------------------------------------------ */
/* Media, links, calls, reports, notifications                        */
/* ------------------------------------------------------------------ */

export function listGroupChatMedia(id: string, params: { type?: string; limit?: number; offset?: number } = {}) {
  return request<{ media: GroupChatMedia[]; hasMore: boolean }>(
    `${chatPath(id)}/media${query({ type: params.type, limit: params.limit, offset: params.offset })}`,
  );
}

export function listGroupChatLinks(id: string, params: { limit?: number; offset?: number } = {}) {
  return request<{ links: GroupChatLink[]; hasMore: boolean }>(
    `${chatPath(id)}/links${query({ limit: params.limit, offset: params.offset })}`,
  );
}

export function listGroupChatCalls(id: string) {
  return request<{ calls: GroupChatCall[] }>(`${chatPath(id)}/calls`);
}

export function scheduleGroupChatCall(
  id: string,
  body: { callType: "voice" | "video"; title?: string; maxParticipants?: number; scheduledAt?: string; settings?: Record<string, unknown> },
) {
  return request<{ callId: string }>(`${chatPath(id)}/calls`, json("POST", body));
}

export function getGroupChatCall(id: string, callId: string) {
  return request<{ call: GroupChatCall; participants: Array<Record<string, unknown>> }>(
    `${chatPath(id)}/calls/${encodeURIComponent(callId)}`,
  );
}

export function joinGroupChatCall(id: string, callId: string) {
  return request<{ ok: boolean; iceServers: GroupChatIceConfig }>(
    `${chatPath(id)}/calls/${encodeURIComponent(callId)}/join`,
    json("POST", {}),
  );
}

export function leaveGroupChatCall(id: string, callId: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/calls/${encodeURIComponent(callId)}/leave`, json("POST", {}));
}

export function endGroupChatCall(id: string, callId: string) {
  return request<{ ok: boolean }>(`${chatPath(id)}/calls/${encodeURIComponent(callId)}/end`, json("POST", {}));
}

export function reportGroupChatContent(
  id: string,
  body: { reportedUid: string; messageId?: string; reason?: string; details?: string },
) {
  return request<{ reportId: string }>(`${chatPath(id)}/report`, json("POST", body));
}

export function listGroupChatReports(id: string) {
  return request<{ reports: GroupChatReport[] }>(`${chatPath(id)}/reports`);
}

export function resolveGroupChatReport(
  id: string,
  reportId: string,
  action: "resolve" | "dismiss",
  actionTaken?: string,
) {
  return request<{ ok: boolean }>(
    `${chatPath(id)}/reports/${encodeURIComponent(reportId)}/action`,
    json("POST", { action, actionTaken }),
  );
}

export function getGroupChatNotificationLevel(id: string) {
  return request<{ notificationLevel: GroupChatNotificationLevel }>(`${chatPath(id)}/notifications`);
}

export function setGroupChatNotificationLevel(id: string, level: GroupChatNotificationLevel) {
  return request<{ ok: boolean; notificationLevel: GroupChatNotificationLevel }>(
    `${chatPath(id)}/notifications`,
    json("PATCH", { level }),
  );
}
