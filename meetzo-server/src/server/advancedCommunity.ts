import { getDB } from "./env.js";

export interface CommunityGroup {
  id: string;
  name: string;
  description: string;
  category: string;
  tags: string[];
  coverImageUrl?: string;
  iconUrl?: string;
  privacy: "public" | "private" | "secret";
  membershipType: "open" | "approval" | "invite_only";
  ownerUid: string;
  memberCount: number;
  postCount: number;
  isVerified: boolean;
  rules?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  maxMembers?: number;
  createdAt: string;
  updatedAt: string;
}

type StoredMembershipType = "open" | "closed" | "request";

function membershipTypeToDb(value: CommunityGroup["membershipType"]): StoredMembershipType {
  if (value === "invite_only") return "closed";
  if (value === "approval") return "request";
  if (value === "open") return "open";
  throw new Error("Invalid membership type");
}

function membershipTypeFromDb(value: unknown): CommunityGroup["membershipType"] {
  if (value === "closed" || value === "invite_only") return "invite_only";
  if (value === "request" || value === "approval") return "approval";
  return "open";
}

export interface GroupMember {
  groupId: string;
  uid: string;
  role: "owner" | "admin" | "moderator" | "member";
  status: "active" | "pending" | "banned" | "left";
  joinedAt: string;
  invitedBy?: string;
  notificationsEnabled: boolean;
  lastReadAt?: string;
}

export interface GroupPost {
  id: string;
  groupId: string;
  authorUid: string;
  content: string;
  mediaUrls: string[];
  mediaTypes: string[]; // image, video, poll, event
  pollData?: PollData;
  eventData?: EventData;
  isPinned: boolean;
  isAnnouncement: boolean;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PollData {
  question: string;
  options: string[];
  allowMultiple: boolean;
  endsAt?: string;
  votes: Record<string, string[]>; // optionIndex -> [uids]
}

export interface EventData {
  title: string;
  description: string;
  startAt: string;
  endAt?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  isOnline: boolean;
  meetingUrl?: string;
  maxAttendees?: number;
  rsvps: Record<string, "going" | "interested" | "not_going">; // uid -> status
}

export interface GroupComment {
  id: string;
  postId: string;
  authorUid: string;
  content: string;
  parentCommentId?: string;
  likeCount: number;
  replyCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GroupInvitation {
  id: string;
  groupId: string;
  inviterUid: string;
  inviteeUid: string;
  status: "pending" | "accepted" | "declined" | "expired";
  message?: string;
  createdAt: string;
  respondedAt?: string;
  groupName?: string;
  groupIconUrl?: string;
  inviterName?: string;
}

export interface CommunityCircle {
  id: string;
  name: string;
  description: string;
  ownerUid: string;
  memberUids: string[];
  isPrivate: boolean;
  color: string;
  emoji: string;
  createdAt: string;
  updatedAt: string;
}

export interface CirclePost {
  id: string;
  circleId: string;
  authorUid: string;
  content: string;
  mediaUrls: string[];
  isEphemeral: boolean; // 24h expiry
  expiresAt?: string;
  viewerUids: string[]; // Who has viewed
  createdAt: string;
}

/** Row shape returned by the D1 adapter; every column is dynamic. */
type DbRow = Record<string, any>;

// Database operations
export async function createGroup(group: Omit<CommunityGroup, "id" | "memberCount" | "postCount" | "createdAt" | "updatedAt">): Promise<CommunityGroup> {
  const db = getDB();
  const id = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();

  await db.prepare(`
    INSERT INTO community_groups (
      id, name, description, category, tags_json, cover_image_url, icon_url,
      privacy, membership_type, owner_uid, member_count, post_count,
      is_verified, rules, location, latitude, longitude, radius_km, max_members,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    group.name,
    group.description,
    group.category,
    JSON.stringify(group.tags),
    group.coverImageUrl || null,
    group.iconUrl || null,
    group.privacy,
    membershipTypeToDb(group.membershipType),
    group.ownerUid,
    group.isVerified ? 1 : 0,
    group.rules ?? "",
    group.location || null,
    group.latitude ?? null,
    group.longitude ?? null,
    group.radiusKm ?? null,
    group.maxMembers ?? 5000,
    now,
    now
  ).run();

  // Add owner as member
  await addGroupMember(id, group.ownerUid, "owner");

  return { ...group, id, memberCount: 1, postCount: 0, createdAt: now, updatedAt: now };
}

export async function getGroup(groupId: string): Promise<CommunityGroup | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM community_groups WHERE id = ?").bind(groupId).first<DbRow>();
  if (!row) return null;
  return mapGroupRow(row);
}

export async function getGroups(filters: {
  category?: string;
  privacy?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  tags?: string[];
  search?: string;
  limit?: number;
  offset?: number;
  uid?: string; // For membership filtering
  viewerUid?: string; // Restricts private and secret groups to active members
}): Promise<CommunityGroup[]> {
  const db = getDB();
  let query = "SELECT * FROM community_groups WHERE 1=1";
  const params: unknown[] = [];

  if (filters.category) {
    query += " AND category = ?";
    params.push(filters.category);
  }
  if (filters.privacy) {
    query += " AND privacy = ?";
    params.push(filters.privacy);
  }
  if (filters.viewerUid) {
    query += ` AND (privacy = 'public' OR id IN (
      SELECT group_id FROM community_group_members WHERE uid = ? AND status = 'active'
    ))`;
    params.push(filters.viewerUid);
  }
  if (filters.search) {
    query += " AND (name LIKE ? OR description LIKE ?)";
    params.push(`%${filters.search}%`, `%${filters.search}%`);
  }
  if (filters.tags && filters.tags.length > 0) {
    // JSON search for tags
    const tagConditions = filters.tags.map(() => "tags_json LIKE ?").join(" OR ");
    query += ` AND (${tagConditions})`;
    filters.tags.forEach(tag => params.push(`%"${tag}"%`));
  }

  // Location-based filtering
  if (filters.latitude !== undefined && filters.longitude !== undefined && filters.radiusKm !== undefined) {
    query += ` AND latitude IS NOT NULL AND longitude IS NOT NULL AND
      (6371 * acos(cos(radians(?)) * cos(radians(latitude)) * cos(radians(longitude) - radians(?)) + sin(radians(?)) * sin(radians(latitude)))) <= ?`;
    params.push(filters.latitude, filters.longitude, filters.latitude, filters.radiusKm);
  }

  // Membership filtering
  if (filters.uid) {
    query += ` AND id IN (SELECT group_id FROM community_group_members WHERE uid = ? AND status = 'active')`;
    params.push(filters.uid);
  }

  query += " ORDER BY member_count DESC, created_at DESC";

  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }
  if (filters.offset) {
    query += " OFFSET ?";
    params.push(filters.offset);
  }

  const { results } = await db.prepare(query).bind(...params).all<DbRow>();
  return (results || []).map(mapGroupRow);
}

export async function updateGroup(groupId: string, updates: Partial<CommunityGroup>, requesterUid: string): Promise<CommunityGroup | null> {
  const db = getDB();
  const group = await getGroup(groupId);
  if (!group) return null;

  // Check permission
  const member = await getGroupMember(groupId, requesterUid);
  if (!member || member.status !== "active" || !["owner", "admin"].includes(member.role)) {
    throw new Error("Insufficient permissions");
  }

  const allowedFields = ["name", "description", "category", "tags", "coverImageUrl", "iconUrl", "privacy", "membershipType", "rules", "location", "latitude", "longitude", "radiusKm", "maxMembers"];
  const setClauses: string[] = [];
  const params: unknown[] = [];

  for (const field of allowedFields) {
    if (field in updates) {
      const dbField = field === "tags" ? "tags_json" : field.replace(/([A-Z])/g, "_$1").toLowerCase();
      setClauses.push(`${dbField} = ?`);
      const rawValue = (updates as any)[field];
      let value = rawValue;
      if (field === "membershipType") {
        value = membershipTypeToDb(rawValue as CommunityGroup["membershipType"]);
      } else if (field === "maxMembers") {
        const capacity = Number(rawValue);
        if (!Number.isInteger(capacity) || capacity < 2 || capacity > 5000 || capacity < group.memberCount) {
          throw new Error("Maximum group size must be between current membership and 5000");
        }
        value = capacity;
      }
      params.push(typeof value === "object" ? JSON.stringify(value) : value);
    }
  }

  if (setClauses.length === 0) return group;

  setClauses.push("updated_at = ?");
  params.push(new Date().toISOString());
  params.push(groupId);

  await db.prepare(`UPDATE community_groups SET ${setClauses.join(", ")} WHERE id = ?`).bind(...params).run();
  return getGroup(groupId);
}

export async function deleteGroup(groupId: string, requesterUid: string): Promise<boolean> {
  const db = getDB();
  const group = await getGroup(groupId);
  if (!group) return false;

  if (group.ownerUid !== requesterUid) {
    throw new Error("Only owner can delete group");
  }

  await db.prepare("DELETE FROM community_groups WHERE id = ?").bind(groupId).run();
  return true;
}

// Member management
export async function addGroupMember(
  groupId: string,
  uid: string,
  role: GroupMember["role"] = "member",
  invitedBy?: string,
  requestedStatus?: "active" | "pending",
): Promise<GroupMember> {
  const db = getDB();
  const now = new Date().toISOString();
  const status = requestedStatus ?? (role === "member" && invitedBy ? "pending" : "active");

  await db.prepare(`
    INSERT INTO community_group_members (
      group_id, uid, role, status, joined_at, invited_by, notifications_enabled, last_read_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, NULL, ?)
    ON CONFLICT (group_id, uid) DO UPDATE SET
      role = excluded.role, status = excluded.status, joined_at = excluded.joined_at,
      invited_by = excluded.invited_by, notifications_enabled = 1, updated_at = excluded.updated_at
    WHERE community_group_members.status = 'left'
  `).bind(groupId, uid, role, status, now, invitedBy || null, now).run();

  return (await getGroupMember(groupId, uid)) || {
    groupId, uid, role, status, joinedAt: now, invitedBy, notificationsEnabled: true,
  };
}

export async function getGroupMember(groupId: string, uid: string): Promise<GroupMember | null> {
  const db = getDB();
  const row = await db.prepare("SELECT * FROM community_group_members WHERE group_id = ? AND uid = ?").bind(groupId, uid).first<DbRow>();
  if (!row) return null;
  return mapMemberRow(row);
}

export async function getGroupMembers(groupId: string, filters: { role?: string; status?: string; limit?: number; offset?: number } = {}): Promise<GroupMember[]> {
  const db = getDB();
  let query = "SELECT * FROM community_group_members WHERE group_id = ?";
  const params: unknown[] = [groupId];

  if (filters.role) {
    query += " AND role = ?";
    params.push(filters.role);
  }
  if (filters.status) {
    query += " AND status = ?";
    params.push(filters.status);
  }

  query += " ORDER BY joined_at ASC";

  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
    if (filters.offset) {
      query += " OFFSET ?";
      params.push(filters.offset);
    }
  }

  const { results } = await db.prepare(query).bind(...params).all<DbRow>();
  return (results || []).map(mapMemberRow);
}

export async function getGroupJoinRequests(
  groupId: string,
  options: { limit?: number; offset?: number } = {},
): Promise<GroupMember[]> {
  const limit = Math.max(1, Math.min(101, Math.trunc(options.limit ?? 50)));
  const offset = Math.max(0, Math.trunc(options.offset ?? 0));
  const { results } = await getDB().prepare(`
    SELECT * FROM community_group_members
    WHERE group_id = ? AND status = 'pending' AND invited_by IS NULL
    ORDER BY joined_at ASC, uid ASC
    LIMIT ? OFFSET ?
  `).bind(groupId, limit, offset).all<DbRow>();
  return (results || []).map(mapMemberRow);
}

export async function approveGroupJoinRequest(
  groupId: string,
  targetUid: string,
): Promise<"approved" | "full" | "not_pending"> {
  const db = getDB();
  const now = new Date().toISOString();
  let result: { meta?: { changes?: number } };
  try {
    result = await db.prepare(`
    UPDATE community_group_members
    SET status = 'active', joined_at = ?, invited_by = NULL, updated_at = ?
    WHERE group_id = ? AND uid = ? AND status = 'pending' AND invited_by IS NULL
      AND EXISTS (
        SELECT 1 FROM community_groups g
        WHERE g.id = ? AND (g.max_members IS NULL OR g.member_count < g.max_members)
      )
    `).bind(now, now, groupId, targetUid, groupId).run();
  } catch (error) {
    if (error instanceof Error && error.message.includes("community_group_full")) return "full";
    throw error;
  }
  if (Number(result.meta?.changes ?? 0) === 1) return "approved";

  const [member, group] = await Promise.all([getGroupMember(groupId, targetUid), getGroup(groupId)]);
  if (member?.status !== "pending") return "not_pending";
  return group && group.memberCount >= group.maxMembers ? "full" : "not_pending";
}

export async function declineGroupJoinRequest(groupId: string, targetUid: string): Promise<boolean> {
  const result = await getDB().prepare(
    "DELETE FROM community_group_members WHERE group_id = ? AND uid = ? AND status = 'pending' AND invited_by IS NULL",
  ).bind(groupId, targetUid).run();
  return Number(result.meta?.changes ?? 0) === 1;
}

export async function updateMemberRole(groupId: string, targetUid: string, newRole: GroupMember["role"], requesterUid: string): Promise<boolean> {
  const db = getDB();
  const requester = await getGroupMember(groupId, requesterUid);
  const target = await getGroupMember(groupId, targetUid);

  if (!requester || requester.status !== "active" || !target || target.status !== "active") return false;

  // Permission hierarchy: owner > admin > moderator > member
  const roleHierarchy = { owner: 4, admin: 3, moderator: 2, member: 1 };
  if (roleHierarchy[requester.role] <= roleHierarchy[target.role]) return false;
  if (roleHierarchy[requester.role] <= roleHierarchy[newRole]) return false;

  await db.prepare("UPDATE community_group_members SET role = ?, updated_at = ? WHERE group_id = ? AND uid = ? AND status = 'active'")
    .bind(newRole, new Date().toISOString(), groupId, targetUid).run();
  return true;
}

export async function removeGroupMember(groupId: string, targetUid: string, requesterUid: string): Promise<boolean> {
  const db = getDB();
  const requester = await getGroupMember(groupId, requesterUid);
  const target = await getGroupMember(groupId, targetUid);

  if (!requester || !target || (requesterUid !== targetUid && requester.status !== "active")) return false;

  // Can't remove owner, owner can remove anyone, admin can remove moderator/member
  const roleHierarchy = { owner: 4, admin: 3, moderator: 2, member: 1 };
  if (target.role === "owner") return false;
  if (roleHierarchy[requester.role] <= roleHierarchy[target.role] && requesterUid !== targetUid) return false;

  await db.prepare("UPDATE community_group_members SET status = 'left', updated_at = ? WHERE group_id = ? AND uid = ? AND status != 'left'")
    .bind(new Date().toISOString(), groupId, targetUid).run();
  return true;
}

// Posts
export async function createGroupPost(post: Omit<GroupPost, "id" | "likeCount" | "commentCount" | "shareCount" | "createdAt" | "updatedAt">): Promise<GroupPost> {
  const db = getDB();
  const id = `gpost_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();

  await db.prepare(`
    INSERT INTO group_posts (
      id, group_id, author_uid, content, media_urls_json, media_types_json,
      poll_data_json, event_data_json, is_pinned, is_announcement,
      like_count, comment_count, share_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
  `).bind(
    id,
    post.groupId,
    post.authorUid,
    post.content,
    JSON.stringify(post.mediaUrls),
    JSON.stringify(post.mediaTypes),
    post.pollData ? JSON.stringify(post.pollData) : null,
    post.eventData ? JSON.stringify(post.eventData) : null,
    post.isPinned ? 1 : 0,
    post.isAnnouncement ? 1 : 0,
    now,
    now
  ).run();

  await db.prepare("UPDATE community_groups SET post_count = post_count + 1 WHERE id = ?").bind(post.groupId).run();

  return { ...post, id, likeCount: 0, commentCount: 0, shareCount: 0, createdAt: now, updatedAt: now };
}

export async function getGroupPosts(groupId: string, filters: {
  limit?: number;
  offset?: number;
  before?: string;
  pinnedOnly?: boolean;
}): Promise<GroupPost[]> {
  const db = getDB();
  let query = "SELECT * FROM group_posts WHERE group_id = ?";
  const params: unknown[] = [groupId];

  if (filters.pinnedOnly) {
    query += " AND is_pinned = 1";
  }
  if (filters.before) {
    query += " AND created_at < ?";
    params.push(filters.before);
  }

  query += " ORDER BY is_pinned DESC, created_at DESC";

  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }
  if (filters.offset) {
    query += " OFFSET ?";
    params.push(filters.offset);
  }

  const { results } = await db.prepare(query).bind(...params).all<DbRow>();
  return (results || []).map(mapPostRow);
}

export async function getGroupPost(postId: string): Promise<GroupPost | null> {
  const row = await getDB().prepare("SELECT * FROM group_posts WHERE id = ?").bind(postId).first<DbRow>();
  return row ? mapPostRow(row) : null;
}

export async function likeGroupPost(postId: string, uid: string): Promise<{ liked: boolean; count: number }> {
  const db = getDB();
  const existing = await db.prepare("SELECT 1 FROM group_post_likes WHERE post_id = ? AND uid = ?").bind(postId, uid).first<DbRow>();

  if (existing) {
    await db.prepare("DELETE FROM group_post_likes WHERE post_id = ? AND uid = ?").bind(postId, uid).run();
    await db.prepare("UPDATE group_posts SET like_count = like_count - 1 WHERE id = ?").bind(postId).run();
    const count = await db.prepare("SELECT like_count FROM group_posts WHERE id = ?").bind(postId).first<DbRow>();
    return { liked: false, count: count?.like_count || 0 };
  } else {
    await db.prepare("INSERT INTO group_post_likes (post_id, uid, created_at) VALUES (?, ?, ?)").bind(postId, uid, new Date().toISOString()).run();
    await db.prepare("UPDATE group_posts SET like_count = like_count + 1 WHERE id = ?").bind(postId).run();
    const count = await db.prepare("SELECT like_count FROM group_posts WHERE id = ?").bind(postId).first<DbRow>();
    return { liked: true, count: count?.like_count || 0 };
  }
}

// Comments
export async function addGroupComment(comment: Omit<GroupComment, "id" | "likeCount" | "replyCount" | "createdAt" | "updatedAt">): Promise<GroupComment> {
  const db = getDB();
  const id = `gcomment_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();

  await db.prepare(`
    INSERT INTO group_comments (
      id, post_id, author_uid, content, parent_comment_id,
      like_count, reply_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)
  `).bind(id, comment.postId, comment.authorUid, comment.content, comment.parentCommentId || null, now, now).run();

  await db.prepare("UPDATE group_posts SET comment_count = comment_count + 1 WHERE id = ?").bind(comment.postId).run();

  return { ...comment, id, likeCount: 0, replyCount: 0, createdAt: now, updatedAt: now };
}

export async function getGroupComments(postId: string, filters: { limit?: number; offset?: number } = {}): Promise<GroupComment[]> {
  const db = getDB();
  let query = "SELECT * FROM group_comments WHERE post_id = ? AND parent_comment_id IS NULL";
  const params: unknown[] = [postId];

  query += " ORDER BY created_at ASC";

  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }
  if (filters.offset) {
    query += " OFFSET ?";
    params.push(filters.offset);
  }

  const { results } = await db.prepare(query).bind(...params).all<DbRow>();
  return (results || []).map(mapCommentRow);
}

export async function getCommentReplies(parentCommentId: string): Promise<GroupComment[]> {
  const db = getDB();
  const { results } = await db.prepare("SELECT * FROM group_comments WHERE parent_comment_id = ? ORDER BY created_at ASC").bind(parentCommentId).all<DbRow>();
  return (results || []).map(mapCommentRow);
}

// Invitations
export async function inviteToGroup(groupId: string, inviteeUid: string, inviterUid: string, message?: string): Promise<GroupInvitation> {
  const db = getDB();
  const id = `ginvite_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();

  const results = await db.batch([
    db.prepare(`
      INSERT INTO community_group_members (
        group_id, uid, role, status, joined_at, invited_by, notifications_enabled, last_read_at, updated_at
      ) VALUES (?, ?, 'member', 'pending', ?, ?, 1, NULL, ?)
      ON CONFLICT (group_id, uid) DO UPDATE SET
        role = 'member', status = 'pending', joined_at = excluded.joined_at,
        invited_by = excluded.invited_by, notifications_enabled = 1, updated_at = excluded.updated_at
      WHERE community_group_members.status = 'left'
    `).bind(groupId, inviteeUid, now, inviterUid, now),
    db.prepare(`
      INSERT INTO group_invitations (
        id, group_id, inviter_uid, invitee_uid, status, message, created_at
      )
      SELECT ?, ?, ?, ?, 'pending', ?, ?
      WHERE EXISTS (
        SELECT 1 FROM community_group_members
        WHERE group_id = ? AND uid = ? AND status = 'pending' AND invited_by = ?
      )
      AND NOT EXISTS (
        SELECT 1 FROM group_invitations
        WHERE group_id = ? AND invitee_uid = ? AND status = 'pending'
      )
    `).bind(
      id, groupId, inviterUid, inviteeUid, message ?? "", now,
      groupId, inviteeUid, inviterUid, groupId, inviteeUid,
    ),
  ]);

  if (Number(results[1]?.meta?.changes ?? 0) !== 1) {
    throw new Error("group_invitation_pending");
  }

  return { id, groupId, inviterUid, inviteeUid, status: "pending", message, createdAt: now };
}

export async function respondToGroupInvitation(
  invitationId: string,
  uid: string,
  accept: boolean,
): Promise<"accepted" | "declined" | "full" | "invalid"> {
  const db = getDB();
  const invitation = await db.prepare("SELECT * FROM group_invitations WHERE id = ? AND invitee_uid = ?").bind(invitationId, uid).first<DbRow>();
  if (!invitation || invitation.status !== "pending") return "invalid";

  // The durable schema stores a declined invitation as "rejected"; keep the
  // API vocabulary user-facing while honoring the existing CHECK constraint.
  const newStatus = accept ? "accepted" : "rejected";
  const now = new Date().toISOString();

  if (accept) {
    let activated: { meta?: { changes?: number } };
    try {
      activated = await db.prepare(`
        UPDATE community_group_members SET status = 'active', updated_at = ?
        WHERE group_id = ? AND uid = ? AND status = 'pending' AND invited_by = ?
          AND EXISTS (
            SELECT 1 FROM community_groups g
            WHERE g.id = ? AND g.member_count < g.max_members
          )
      `).bind(now, invitation.group_id, uid, invitation.inviter_uid, invitation.group_id).run();
    } catch (error) {
      if (error instanceof Error && error.message.includes("community_group_full")) return "full";
      throw error;
    }
    if (Number(activated.meta?.changes ?? 0) !== 1) {
      const [member, group] = await Promise.all([
        getGroupMember(String(invitation.group_id), uid),
        getGroup(String(invitation.group_id)),
      ]);
      return member?.status === "pending" && group && group.memberCount >= (group.maxMembers || Number.POSITIVE_INFINITY)
        ? "full"
        : "invalid";
    }
  } else {
    const declined = await db.prepare(`
      UPDATE community_group_members SET status = 'left', updated_at = ?
      WHERE group_id = ? AND uid = ? AND status = 'pending' AND invited_by = ?
    `).bind(now, invitation.group_id, uid, invitation.inviter_uid).run();
    if (Number(declined.meta?.changes ?? 0) !== 1) return "invalid";
  }

  const invitationUpdate = await db.prepare("UPDATE group_invitations SET status = ?, responded_at = ? WHERE id = ? AND status = 'pending'")
    .bind(newStatus, now, invitationId).run();
  if (Number(invitationUpdate.meta?.changes ?? 0) !== 1) {
    if (accept) {
      await db.prepare(`UPDATE community_group_members SET status = 'pending', updated_at = ?
        WHERE group_id = ? AND uid = ? AND status = 'active' AND invited_by = ?`)
        .bind(now, invitation.group_id, uid, invitation.inviter_uid).run();
    }
    return "invalid";
  }

  return accept ? "accepted" : "declined";
}

export async function getUserInvitations(uid: string): Promise<GroupInvitation[]> {
  const db = getDB();
  const { results } = await db.prepare(`
    SELECT i.*, g.name AS group_name, g.icon_url AS group_icon_url,
           p.full_name AS inviter_name
    FROM group_invitations i
    LEFT JOIN community_groups g ON g.id = i.group_id
    LEFT JOIN profiles p ON p.uid = i.inviter_uid
    WHERE i.invitee_uid = ? AND i.status = 'pending'
    ORDER BY i.created_at DESC, i.id DESC
    LIMIT 100
  `).bind(uid).all<DbRow>();
  return (results || []).map(mapInvitationRow);
}

// Circles
export async function createCircle(circle: Omit<CommunityCircle, "id" | "createdAt" | "updatedAt">): Promise<CommunityCircle> {
  const db = getDB();
  const id = `circle_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();

  await db.prepare(`
    INSERT INTO community_circles (
      id, name, description, owner_uid, member_uids_json, is_private, color, emoji, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    id,
    circle.name,
    circle.description,
    circle.ownerUid,
    JSON.stringify(circle.memberUids),
    circle.isPrivate ? 1 : 0,
    circle.color,
    circle.emoji,
    now,
    now
  ).run();

  return { ...circle, id, createdAt: now, updatedAt: now };
}

export async function getUserCircles(uid: string): Promise<CommunityCircle[]> {
  const db = getDB();
  const { results } = await db.prepare(`
    SELECT * FROM community_circles
    WHERE owner_uid = ? OR member_uids_json LIKE ?
    ORDER BY updated_at DESC
  `).bind(uid, `%"${uid}"%`).all<DbRow>();
  return (results || []).map(mapCircleRow);
}

export async function addCircleMember(circleId: string, uid: string): Promise<boolean> {
  const db = getDB();
  const circle = await db.prepare("SELECT * FROM community_circles WHERE id = ?").bind(circleId).first<DbRow>();
  if (!circle) return false;

  const members = JSON.parse(circle.member_uids_json || "[]");
  if (!members.includes(uid)) {
    members.push(uid);
    await db.prepare("UPDATE community_circles SET member_uids_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(members), new Date().toISOString(), circleId).run();
  }
  return true;
}

export async function removeCircleMember(circleId: string, uid: string): Promise<boolean> {
  const db = getDB();
  const circle = await db.prepare("SELECT * FROM community_circles WHERE id = ?").bind(circleId).first<DbRow>();
  if (!circle) return false;

  const members = JSON.parse(circle.member_uids_json || "[]").filter((u: string) => u !== uid);
  await db.prepare("UPDATE community_circles SET member_uids_json = ?, updated_at = ? WHERE id = ?").bind(JSON.stringify(members), new Date().toISOString(), circleId).run();
  return true;
}

// Circle posts (ephemeral)
export async function createCirclePost(post: Omit<CirclePost, "id" | "viewerUids" | "createdAt">): Promise<CirclePost> {
  const db = getDB();
  const id = `cpost_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  const expiresAt = post.isEphemeral ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null;

  await db.prepare(`
    INSERT INTO circle_posts (
      id, circle_id, author_uid, content, media_urls_json, is_ephemeral, expires_at, viewer_uids_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?)
  `).bind(id, post.circleId, post.authorUid, post.content, JSON.stringify(post.mediaUrls), post.isEphemeral ? 1 : 0, expiresAt, now).run();

  return { ...post, id, viewerUids: [], createdAt: now, expiresAt };
}

export async function getCirclePosts(circleId: string, uid: string, filters: { limit?: number; before?: string } = {}): Promise<CirclePost[]> {
  const db = getDB();
  let query = "SELECT * FROM circle_posts WHERE circle_id = ? AND (expires_at IS NULL OR expires_at > ?)";
  const params: unknown[] = [circleId, new Date().toISOString()];

  if (filters.before) {
    query += " AND created_at < ?";
    params.push(filters.before);
  }

  query += " ORDER BY created_at DESC";

  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }

  const { results } = await db.prepare(query).bind(...params).all<DbRow>();
  return (results || []).map(mapCirclePostRow);
}

export async function markCirclePostViewed(postId: string, uid: string): Promise<void> {
  const db = getDB();
  const row = await db.prepare("SELECT viewer_uids_json FROM circle_posts WHERE id = ?").bind(postId).first<DbRow>();
  if (!row) return;

  const viewers = JSON.parse(row.viewer_uids_json || "[]");
  if (!viewers.includes(uid)) {
    viewers.push(uid);
    await db.prepare("UPDATE circle_posts SET viewer_uids_json = ? WHERE id = ?").bind(JSON.stringify(viewers), postId).run();
  }
}

// Helper mappers
function mapGroupRow(row: any): CommunityGroup {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    category: row.category,
    tags: JSON.parse(row.tags_json || "[]"),
    coverImageUrl: row.cover_image_url,
    iconUrl: row.icon_url,
    privacy: row.privacy,
    membershipType: membershipTypeFromDb(row.membership_type),
    ownerUid: row.owner_uid,
    memberCount: row.member_count,
    postCount: row.post_count,
    isVerified: Boolean(row.is_verified),
    rules: row.rules,
    location: row.location,
    latitude: row.latitude,
    longitude: row.longitude,
    radiusKm: row.radius_km,
    maxMembers: row.max_members,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMemberRow(row: any): GroupMember {
  return {
    groupId: row.group_id,
    uid: row.uid,
    role: row.role,
    status: row.status,
    joinedAt: row.joined_at,
    invitedBy: row.invited_by,
    notificationsEnabled: Boolean(row.notifications_enabled),
    lastReadAt: row.last_read_at,
  };
}

function mapPostRow(row: any): GroupPost {
  return {
    id: row.id,
    groupId: row.group_id,
    authorUid: row.author_uid,
    content: row.content,
    mediaUrls: JSON.parse(row.media_urls_json || "[]"),
    mediaTypes: JSON.parse(row.media_types_json || "[]"),
    pollData: row.poll_data_json ? JSON.parse(row.poll_data_json) : undefined,
    eventData: row.event_data_json ? JSON.parse(row.event_data_json) : undefined,
    isPinned: Boolean(row.is_pinned),
    isAnnouncement: Boolean(row.is_announcement),
    likeCount: row.like_count,
    commentCount: row.comment_count,
    shareCount: row.share_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCommentRow(row: any): GroupComment {
  return {
    id: row.id,
    postId: row.post_id,
    authorUid: row.author_uid,
    content: row.content,
    parentCommentId: row.parent_comment_id,
    likeCount: row.like_count,
    replyCount: row.reply_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvitationRow(row: any): GroupInvitation {
  return {
    id: row.id,
    groupId: row.group_id,
    inviterUid: row.inviter_uid,
    inviteeUid: row.invitee_uid,
    status: row.status === "rejected" ? "declined" : row.status,
    message: row.message,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
    groupName: row.group_name ? String(row.group_name) : undefined,
    groupIconUrl: row.group_icon_url ? String(row.group_icon_url) : undefined,
    inviterName: row.inviter_name ? String(row.inviter_name) : undefined,
  };
}

function mapCircleRow(row: any): CommunityCircle {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    ownerUid: row.owner_uid,
    memberUids: JSON.parse(row.member_uids_json || "[]"),
    isPrivate: Boolean(row.is_private),
    color: row.color,
    emoji: row.emoji,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCirclePostRow(row: any): CirclePost {
  return {
    id: row.id,
    circleId: row.circle_id,
    authorUid: row.author_uid,
    content: row.content,
    mediaUrls: JSON.parse(row.media_urls_json || "[]"),
    isEphemeral: Boolean(row.is_ephemeral),
    expiresAt: row.expires_at,
    viewerUids: JSON.parse(row.viewer_uids_json || "[]"),
    createdAt: row.created_at,
  };
}
