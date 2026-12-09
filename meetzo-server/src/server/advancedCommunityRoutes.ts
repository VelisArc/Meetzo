import { Hono } from "hono";
import { requireUser } from "./auth.js";
import { createNotification } from "./notifications.js";
import { checkRateLimit, getDB, type AppVariables } from "./env.js";
import {
  createGroup,
  getGroup,
  getGroups,
  updateGroup,
  deleteGroup,
  addGroupMember,
  getGroupMember,
  getGroupMembers,
  getGroupJoinRequests,
  updateMemberRole,
  removeGroupMember,
  approveGroupJoinRequest,
  declineGroupJoinRequest,
  createGroupPost,
  getGroupPosts,
  getGroupPost,
  likeGroupPost,
  addGroupComment,
  getGroupComments,
  getCommentReplies,
  inviteToGroup,
  respondToGroupInvitation,
  getUserInvitations,
  createCircle,
  getUserCircles,
  addCircleMember,
  removeCircleMember,
  createCirclePost,
  getCirclePosts,
  markCirclePostViewed,
  type CommunityGroup,
  type GroupPost,
  type GroupComment,
  type CommunityCircle,
  type CirclePost,
} from "./advancedCommunity.js";

const advancedCommunity = new Hono<{ Variables: AppVariables }>();
const COMMUNITY_GROUP_CATEGORIES = ["dating", "friendship", "hobby", "professional", "support", "local", "interest", "wellness", "gaming", "travel", "fitness", "food", "music", "art", "tech", "other"];

async function getPostAccess(postId: string, uid: string): Promise<"allowed" | "denied" | "missing"> {
  const post = await getGroupPost(postId);
  if (!post) return "missing";
  const group = await getGroup(post.groupId);
  if (!group) return "missing";
  if (group.privacy === "public") return "allowed";
  const member = await getGroupMember(post.groupId, uid);
  return member?.status === "active" ? "allowed" : "denied";
}

// ============ GROUPS ============

// Create group
advancedCommunity.post("/api/community/groups", requireUser, async (c) => {
  const user = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  
  const { name, description, category, tags, privacy, membershipType, rules, location, latitude, longitude, radiusKm, maxMembers, coverImageUrl, iconUrl } = body;
  
  if (typeof name !== "string" || !name.trim() || typeof description !== "string" || !description.trim() || typeof category !== "string") {
    return c.json({ error: "Name, description, and category are required" }, 400);
  }
  
  if (!COMMUNITY_GROUP_CATEGORIES.includes(category)) {
    return c.json({ error: "Invalid category" }, 400);
  }
  
  const validPrivacy = ["public", "private", "secret"];
  if (privacy && !validPrivacy.includes(privacy)) {
    return c.json({ error: "Invalid privacy setting" }, 400);
  }
  
  const validMembership = ["open", "approval", "invite_only"];
  if (membershipType && !validMembership.includes(membershipType)) {
    return c.json({ error: "Invalid membership type" }, 400);
  }

  const normalizedMaxMembers = maxMembers === undefined || maxMembers === null || maxMembers === ""
    ? 5000
    : Number(maxMembers);
  if (!Number.isInteger(normalizedMaxMembers) || normalizedMaxMembers < 2 || normalizedMaxMembers > 5000) {
    return c.json({ error: "Maximum group size must be between 2 and 5000" }, 400);
  }

  const parsedLatitude = latitude === undefined || latitude === null ? undefined : Number(latitude);
  const parsedLongitude = longitude === undefined || longitude === null ? undefined : Number(longitude);
  const parsedRadiusKm = radiusKm === undefined || radiusKm === null ? undefined : Number(radiusKm);
  if ((parsedLatitude !== undefined && (!Number.isFinite(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90))
    || (parsedLongitude !== undefined && (!Number.isFinite(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180))
    || ((parsedLatitude === undefined) !== (parsedLongitude === undefined))
    || (parsedRadiusKm !== undefined && (!Number.isInteger(parsedRadiusKm) || parsedRadiusKm < 1 || parsedRadiusKm > 20_000))
    || (parsedRadiusKm !== undefined && parsedLatitude === undefined)) {
    return c.json({ error: "Invalid group location" }, 400);
  }
  if ((coverImageUrl !== undefined && coverImageUrl !== null && (typeof coverImageUrl !== "string" || coverImageUrl.length > 2048))
    || (iconUrl !== undefined && iconUrl !== null && (typeof iconUrl !== "string" || iconUrl.length > 2048))) {
    return c.json({ error: "Group image URLs must be text under 2048 characters" }, 400);
  }

  const normalizedTags = Array.isArray(tags)
    ? [...new Set(tags.filter((tag): tag is string => typeof tag === "string").map((tag) => tag.trim().toLowerCase()).filter(Boolean))].slice(0, 10)
    : [];
  
  try {
    const group = await createGroup({
      name: name.trim().slice(0, 100),
      description: description.trim().slice(0, 2000),
      category,
      tags: normalizedTags,
      privacy: privacy || "public",
      membershipType: membershipType || "open",
      ownerUid: user.uid,
      isVerified: false,
      rules: typeof rules === "string" ? rules.trim().slice(0, 5000) : "",
      location: typeof location === "string" ? location.trim().slice(0, 200) || null : null,
      latitude: parsedLatitude,
      longitude: parsedLongitude,
      radiusKm: parsedRadiusKm,
      maxMembers: normalizedMaxMembers,
      coverImageUrl,
      iconUrl,
    });
    
    return c.json({ group }, 201);
  } catch (err) {
    console.error("Create group error:", err);
    return c.json({ error: "Failed to create group" }, 500);
  }
});

// Get group
advancedCommunity.get("/api/community/groups/:groupId", requireUser, async (c) => {
  const groupId = c.req.param("groupId");
  const group = await getGroup(groupId);
  
  if (!group) {
    return c.json({ error: "Group not found" }, 404);
  }
  
  // Check access for private/secret groups
  if (group.privacy !== "public") {
    const member = await getGroupMember(groupId, c.get("user").uid);
    if (!member || member.status !== "active") {
      return c.json({ error: "Access denied" }, 403);
    }
  }
  
  const userMember = await getGroupMember(groupId, c.get("user").uid);
  return c.json({ group, userMember });
});

// List groups
advancedCommunity.get("/api/community/groups", requireUser, async (c) => {
  const user = c.get("user");
  const { category, privacy, search, tags, latitude, longitude, radiusKm, limit, offset, myGroups } = c.req.query();

  if (category && !COMMUNITY_GROUP_CATEGORIES.includes(category)) {
    return c.json({ error: "Invalid category" }, 400);
  }
  if (privacy && !["public", "private", "secret"].includes(privacy)) {
    return c.json({ error: "Invalid privacy setting" }, 400);
  }
  const parsedLimit = limit === undefined ? 20 : Number(limit);
  const parsedOffset = offset === undefined ? 0 : Number(offset);
  const parsedLatitude = latitude === undefined ? undefined : Number(latitude);
  const parsedLongitude = longitude === undefined ? undefined : Number(longitude);
  const parsedRadius = radiusKm === undefined ? undefined : Number(radiusKm);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100
    || !Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 100_000
    || (parsedLatitude !== undefined && (!Number.isFinite(parsedLatitude) || parsedLatitude < -90 || parsedLatitude > 90))
    || (parsedLongitude !== undefined && (!Number.isFinite(parsedLongitude) || parsedLongitude < -180 || parsedLongitude > 180))
    || (parsedRadius !== undefined && (!Number.isFinite(parsedRadius) || parsedRadius <= 0 || parsedRadius > 20_000))
    || ([parsedLatitude, parsedLongitude, parsedRadius].some((value) => value !== undefined)
      && [parsedLatitude, parsedLongitude, parsedRadius].some((value) => value === undefined))) {
    return c.json({ error: "Invalid group filters or pagination" }, 400);
  }
  
  const groups = await getGroups({
    category,
    privacy,
    search,
    tags: tags ? tags.split(",").slice(0, 10) : undefined,
    latitude: parsedLatitude,
    longitude: parsedLongitude,
    radiusKm: parsedRadius,
    limit: parsedLimit,
    offset: parsedOffset,
    uid: myGroups === "true" ? user.uid : undefined,
    viewerUid: user.uid,
  });
  
  return c.json({ groups });
});

// Update group
advancedCommunity.patch("/api/community/groups/:groupId", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const body = await c.req.json().catch(() => ({}));
  
  try {
    const group = await updateGroup(groupId, body, user.uid);
    if (!group) return c.json({ error: "Group not found" }, 404);
    return c.json({ group });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Failed to update group" }, 403);
  }
});

// Delete group
advancedCommunity.delete("/api/community/groups/:groupId", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  
  try {
    const success = await deleteGroup(groupId, user.uid);
    if (!success) return c.json({ error: "Group not found" }, 404);
    return c.json({ success: true });
  } catch (err) {
    return c.json({ error: err instanceof Error ? err.message : "Failed to delete group" }, 403);
  }
});

// ============ GROUP MEMBERS ============

// Join group
advancedCommunity.post("/api/community/groups/:groupId/join", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  
  const existing = await getGroupMember(groupId, user.uid);
  if (existing) {
    if (existing.status === "active") return c.json({ error: "Already a member" }, 400);
    if (existing.status === "pending") return c.json({ error: "Request pending" }, 400);
    if (existing.status === "banned") return c.json({ error: "Banned from group" }, 403);
  }

  if (group.privacy !== "public") {
    return c.json({ error: "Private groups require an invitation from a current member" }, 403);
  }

  if (group.membershipType === "invite_only") {
    return c.json({ error: "This group is invite-only. Ask an administrator for an invitation." }, 403);
  }
  
  // Check group capacity
  if (group.maxMembers && group.memberCount >= group.maxMembers) {
    return c.json({ error: "Group is full" }, 400);
  }
  
  let role: "member" = "member";
  let status: "active" | "pending" = "active";
  
  if (group.membershipType === "approval") status = "pending";
  
  let member: Awaited<ReturnType<typeof addGroupMember>>;
  try {
    member = await addGroupMember(groupId, user.uid, role, undefined, status);
  } catch (error) {
    if (error instanceof Error && error.message.includes("community_group_full")) {
      return c.json({ error: "Group is full" }, 409);
    }
    throw error;
  }
  
  // Notify admins if approval needed
  if (status === "pending") {
    const activeAdmins = await getGroupMembers(groupId, { role: "admin", status: "active", limit: 5000 });
    const reviewers = new Set([
      group.ownerUid,
      ...activeAdmins.map((item) => item.uid),
    ]);
    const notifications = await Promise.allSettled(Array.from(reviewers).map((uid) => createNotification({
      uid,
      category: "social",
      kind: "community_join_request",
      title: "New group membership request",
      body: `Someone requested to join ${group.name}.`,
      url: `/communities/groups?groupId=${encodeURIComponent(groupId)}`,
      actorUid: user.uid,
      entityType: "community_group",
      entityId: groupId,
      dedupeKey: `community_join_request:${groupId}:${user.uid}:${member.joinedAt}`,
      metadata: { groupId, requesterUid: user.uid },
    })));
    if (notifications.some((result) => result.status === "rejected")) {
      console.warn("[community_join_request_notification_failed]", { groupId });
    }
  }
  
  return c.json({ member, requiresApproval: member.status === "pending" });
});

// List and decide on pending requests. Only an active group owner or admin may
// see or act on pending membership records.
advancedCommunity.get("/api/community/groups/:groupId/join-requests", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);

  const reviewer = await getGroupMember(groupId, user.uid);
  if (!reviewer || reviewer.status !== "active" || !["owner", "admin"].includes(reviewer.role)) {
    return c.json({ error: "Only active group owners and admins can view requests" }, 403);
  }

  const rawLimit = c.req.query("limit");
  const rawOffset = c.req.query("offset");
  const limit = rawLimit === undefined ? 50 : Number(rawLimit);
  const offset = rawOffset === undefined ? 0 : Number(rawOffset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 100_000) {
    return c.json({ error: "Invalid pagination" }, 400);
  }
  const rows = await getGroupJoinRequests(groupId, { limit: limit + 1, offset });
  return c.json({
    requests: rows.slice(0, limit),
    limit,
    offset,
    hasMore: rows.length > limit,
  });
});

advancedCommunity.post("/api/community/groups/:groupId/join-requests/:targetUid/:action", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const targetUid = c.req.param("targetUid");
  const action = c.req.param("action");
  if (action !== "approve" && action !== "decline") return c.json({ error: "Invalid action" }, 400);
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  const reviewer = await getGroupMember(groupId, user.uid);
  if (!reviewer || reviewer.status !== "active" || !["owner", "admin"].includes(reviewer.role)) {
    return c.json({ error: "Only active group owners and admins can review requests" }, 403);
  }
  const pending = await getGroupMember(groupId, targetUid);
  if (!pending || pending.status !== "pending") return c.json({ error: "Pending request not found" }, 404);

  if (action === "approve") {
    const outcome = await approveGroupJoinRequest(groupId, targetUid);
    if (outcome === "full") return c.json({ error: "The group has reached its member limit" }, 409);
    if (outcome !== "approved") return c.json({ error: "This request is no longer pending" }, 409);
  } else if (!(await declineGroupJoinRequest(groupId, targetUid))) {
    return c.json({ error: "This request is no longer pending" }, 409);
  }

  const approved = action === "approve";
  await createNotification({
    uid: targetUid,
    category: "social",
    kind: approved ? "community_join_approved" : "community_join_declined",
    title: approved ? "Group membership approved" : "Group membership request declined",
    body: approved
      ? `Your request to join ${group.name} was approved.`
      : `The moderators did not approve your request to join ${group.name}.`,
    url: `/communities/groups?groupId=${encodeURIComponent(groupId)}`,
    actorUid: user.uid,
    entityType: "community_group",
    entityId: groupId,
    dedupeKey: `community_join_${action}:${groupId}:${targetUid}:${pending.joinedAt}`,
  }).catch(() => console.warn("[community_join_decision_notification_failed]", { groupId }));
  return c.json({ success: true, ...(approved ? { status: "active" } : {}) });
});

// Leave group
advancedCommunity.post("/api/community/groups/:groupId/leave", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  
  const success = await removeGroupMember(groupId, user.uid, user.uid);
  if (!success) return c.json({ error: "Not a member or cannot leave" }, 400);
  
  return c.json({ success: true });
});

// Get members
advancedCommunity.get("/api/community/groups/:groupId/members", requireUser, async (c) => {
  const groupId = c.req.param("groupId");
  const { role, status, limit: rawLimit, offset: rawOffset } = c.req.query();
  const requesterUid = c.get("user").uid;
  const validRoles = ["owner", "admin", "moderator", "member"];
  const validStatuses = ["active", "pending", "banned", "left"];
  if (role && !validRoles.includes(role)) return c.json({ error: "Invalid member role" }, 400);
  if (status && !validStatuses.includes(status)) return c.json({ error: "Invalid membership status" }, 400);
  const parsedLimit = rawLimit === undefined ? 50 : Number(rawLimit);
  const parsedOffset = rawOffset === undefined ? 0 : Number(rawOffset);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100
    || !Number.isInteger(parsedOffset) || parsedOffset < 0 || parsedOffset > 100_000) {
    return c.json({ error: "Invalid pagination parameters" }, 400);
  }
  
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  
  // Check access
  if (group.privacy !== "public") {
    const member = await getGroupMember(groupId, requesterUid);
    if (!member || member.status !== "active") {
      return c.json({ error: "Access denied" }, 403);
    }
  }

  const requesterMember = await getGroupMember(groupId, requesterUid);
  const canReviewRequests = requesterMember?.status === "active"
    && ["owner", "admin"].includes(requesterMember.role);
  if (status && status !== "active" && !canReviewRequests) {
    return c.json({ error: "Only active group owners and admins can view non-active members" }, 403);
  }
  
  const members = await getGroupMembers(groupId, {
    role,
    status: status || "active",
    limit: parsedLimit,
    offset: parsedOffset,
  });
  
  return c.json({ members });
});

// Update member role
advancedCommunity.patch("/api/community/groups/:groupId/members/:targetUid/role", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const targetUid = c.req.param("targetUid");
  const { role } = await c.req.json().catch(() => ({}));
  
  const validRoles = ["admin", "moderator", "member"];
  if (!validRoles.includes(role)) {
    return c.json({ error: "Invalid role" }, 400);
  }
  
  const success = await updateMemberRole(groupId, targetUid, role, user.uid);
  if (!success) return c.json({ error: "Failed to update role" }, 403);
  
  return c.json({ success: true });
});

// Remove member
advancedCommunity.delete("/api/community/groups/:groupId/members/:targetUid", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const targetUid = c.req.param("targetUid");
  
  const success = await removeGroupMember(groupId, targetUid, user.uid);
  if (!success) return c.json({ error: "Failed to remove member" }, 403);
  
  return c.json({ success: true });
});

// ============ GROUP POSTS ============

// Create post
advancedCommunity.post("/api/community/groups/:groupId/posts", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const body = await c.req.json().catch(() => ({}));
  
  const { content, mediaUrls, mediaTypes, pollData, eventData } = body;
  
  if (!content && (!mediaUrls || mediaUrls.length === 0)) {
    return c.json({ error: "Content or media required" }, 400);
  }
  
  // Check membership
  const member = await getGroupMember(groupId, user.uid);
  if (!member || member.status !== "active") {
    return c.json({ error: "Must be a member to post" }, 403);
  }
  
  const post = await createGroupPost({
    groupId,
    authorUid: user.uid,
    content: content?.slice(0, 10000) || "",
    mediaUrls: mediaUrls || [],
    mediaTypes: mediaTypes || [],
    pollData,
    eventData,
    isPinned: false,
    isAnnouncement: false,
  });
  
  return c.json({ post }, 201);
});

// Get posts
advancedCommunity.get("/api/community/groups/:groupId/posts", requireUser, async (c) => {
  const groupId = c.req.param("groupId");
  const { limit, offset, before, pinnedOnly } = c.req.query();
  
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  
  const requester = await getGroupMember(groupId, c.get("user").uid);

  // Check access
  if (group.privacy !== "public") {
    if (!requester || requester.status !== "active") {
      return c.json({ error: "Access denied" }, 403);
    }
  }

  const posts = await getGroupPosts(groupId, {
    limit: limit ? parseInt(limit) : 20,
    offset: offset ? parseInt(offset) : 0,
    before,
    pinnedOnly: pinnedOnly === "true",
  });
  
  return c.json({ posts });
});

// Like post
advancedCommunity.post("/api/community/posts/:postId/like", requireUser, async (c) => {
  const user = c.get("user");
  const postId = c.req.param("postId");

  const access = await getPostAccess(postId, user.uid);
  if (access === "missing") return c.json({ error: "Post not found" }, 404);
  if (access === "denied") return c.json({ error: "Access denied" }, 403);
  
  const result = await likeGroupPost(postId, user.uid);
  return c.json(result);
});

// ============ COMMENTS ============

// Add comment
advancedCommunity.post("/api/community/posts/:postId/comments", requireUser, async (c) => {
  const user = c.get("user");
  const postId = c.req.param("postId");
  const { content, parentCommentId } = await c.req.json().catch(() => ({}));

  const access = await getPostAccess(postId, user.uid);
  if (access === "missing") return c.json({ error: "Post not found" }, 404);
  if (access === "denied") return c.json({ error: "Access denied" }, 403);
  
  if (typeof content !== "string" || !content.trim() || content.length > 5000) {
    return c.json({ error: "Comment must contain 1 to 5000 characters" }, 400);
  }
  
  const comment = await addGroupComment({
    postId,
    authorUid: user.uid,
    content: content.trim(),
    parentCommentId,
  });
  
  return c.json({ comment }, 201);
});

// Get comments
advancedCommunity.get("/api/community/posts/:postId/comments", requireUser, async (c) => {
  const postId = c.req.param("postId");
  const { limit, offset } = c.req.query();

  const access = await getPostAccess(postId, c.get("user").uid);
  if (access === "missing") return c.json({ error: "Post not found" }, 404);
  if (access === "denied") return c.json({ error: "Access denied" }, 403);
  
  const comments = await getGroupComments(postId, {
    limit: limit ? parseInt(limit) : 50,
    offset: offset ? parseInt(offset) : 0,
  });
  
  // Get replies for each comment
  const commentsWithReplies = await Promise.all(
    comments.map(async (comment) => {
      const replies = await getCommentReplies(comment.id);
      return { ...comment, replies };
    })
  );
  
  return c.json({ comments: commentsWithReplies });
});

// ============ INVITATIONS ============

// Invite user
advancedCommunity.post("/api/community/groups/:groupId/invite", requireUser, async (c) => {
  const user = c.get("user");
  const groupId = c.req.param("groupId");
  const { inviteeUid, message } = await c.req.json().catch(() => ({}));
  
  if (typeof inviteeUid !== "string" || !inviteeUid.trim() || inviteeUid.length > 128) {
    return c.json({ error: "A valid inviteeUid is required" }, 400);
  }
  if (inviteeUid === user.uid) return c.json({ error: "You cannot invite yourself" }, 400);
  if (!(await checkRateLimit(getDB(), `community:invite:${user.uid}`, 20, 60_000, true)).allowed) {
    return c.json({ error: "Too many invitations. Try again shortly." }, 429);
  }

  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);

  // Authorize the inviter before checking whether the target account exists.
  const member = await getGroupMember(groupId, user.uid);
  if (!member || member.status !== "active") {
    return c.json({ error: "Must be a member to invite" }, 403);
  }

  if (group.membershipType === "open" && group.privacy === "public") {
    return c.json({ error: "Group is open, no invitation needed" }, 400);
  }

  const invitee = await getDB().prepare("SELECT uid FROM profiles WHERE uid = ?").bind(inviteeUid).first<{ uid: string }>();
  if (!invitee) return c.json({ error: "Invitee not found" }, 404);

  const existingInvitee = await getGroupMember(groupId, inviteeUid);
  if (existingInvitee?.status === "active") return c.json({ error: "This user is already a member" }, 409);
  if (existingInvitee?.status === "pending") return c.json({ error: "This user already has a pending membership request or invitation" }, 409);
  if (existingInvitee?.status === "banned") return c.json({ error: "This user is banned from the group" }, 403);
  
  const invitationMessage = typeof message === "string" ? message.normalize("NFC").trim().slice(0, 500) : undefined;
  let invitation: Awaited<ReturnType<typeof inviteToGroup>>;
  try {
    invitation = await inviteToGroup(groupId, inviteeUid, user.uid, invitationMessage);
  } catch (error) {
    if (error instanceof Error && error.message === "group_invitation_pending") {
      return c.json({ error: "This user already has a pending membership request or invitation" }, 409);
    }
    throw error;
  }
  await createNotification({
    uid: inviteeUid,
    category: "social",
    kind: "community_group_invitation",
    title: "You have a group invitation",
    body: invitationMessage
      ? `You were invited to join ${group.name}. Message: ${invitationMessage}`
      : `You were invited to join ${group.name}.`,
    url: `/communities/groups?groupId=${encodeURIComponent(groupId)}`,
    actorUid: user.uid,
    entityType: "community_group",
    entityId: groupId,
    dedupeKey: `community_group_invitation:${invitation.id}`,
    metadata: { invitationId: invitation.id, groupId },
  }).catch(() => console.warn("[community_invitation_notification_failed]", { groupId }));
  return c.json({ invitation }, 201);
});

// Respond to invitation
advancedCommunity.post("/api/community/invitations/:invitationId/respond", requireUser, async (c) => {
  const user = c.get("user");
  const invitationId = c.req.param("invitationId");
  const { accept } = await c.req.json().catch(() => ({}));
  
  if (typeof accept !== "boolean") return c.json({ error: "accept must be a boolean" }, 400);
  
  const outcome = await respondToGroupInvitation(invitationId, user.uid, accept);
  if (outcome === "invalid") return c.json({ error: "Invalid invitation" }, 404);
  if (outcome === "full") return c.json({ error: "The group has reached its member limit" }, 409);
  
  return c.json({ success: true, status: outcome });
});

// Get user invitations
advancedCommunity.get("/api/community/invitations", requireUser, async (c) => {
  const user = c.get("user");
  const invitations = await getUserInvitations(user.uid);
  return c.json({ invitations });
});

// ============ CIRCLES ============

// Create circle
advancedCommunity.post("/api/community/circles", requireUser, async (c) => {
  const user = c.get("user");
  const { name, description, memberUids, isPrivate, color, emoji } = await c.req.json().catch(() => ({}));
  
  if (!name) return c.json({ error: "Name required" }, 400);
  
  const circle = await createCircle({
    name: name.slice(0, 50),
    description: description?.slice(0, 500) || "",
    ownerUid: user.uid,
    memberUids: Array.isArray(memberUids) ? memberUids.slice(0, 50) : [],
    isPrivate: isPrivate !== false,
    color: color || "#8b5cf6",
    emoji: emoji || "✨",
  });
  
  return c.json({ circle }, 201);
});

// Get user circles
advancedCommunity.get("/api/community/circles", requireUser, async (c) => {
  const user = c.get("user");
  const circles = await getUserCircles(user.uid);
  return c.json({ circles });
});

// Add circle member
advancedCommunity.post("/api/community/circles/:circleId/members", requireUser, async (c) => {
  const user = c.get("user");
  const circleId = c.req.param("circleId");
  const { memberUid } = await c.req.json().catch(() => ({}));
  
  if (!memberUid) return c.json({ error: "memberUid required" }, 400);
  
  // Check ownership
  const circles = await getUserCircles(user.uid);
  const circle = circles.find(c => c.id === circleId);
  if (!circle || circle.ownerUid !== user.uid) {
    return c.json({ error: "Not circle owner" }, 403);
  }
  
  await addCircleMember(circleId, memberUid);
  return c.json({ success: true });
});

// Remove circle member
advancedCommunity.delete("/api/community/circles/:circleId/members/:memberUid", requireUser, async (c) => {
  const user = c.get("user");
  const circleId = c.req.param("circleId");
  const memberUid = c.req.param("memberUid");
  
  const circles = await getUserCircles(user.uid);
  const circle = circles.find(c => c.id === circleId);
  if (!circle || circle.ownerUid !== user.uid) {
    return c.json({ error: "Not circle owner" }, 403);
  }
  
  await removeCircleMember(circleId, memberUid);
  return c.json({ success: true });
});

// ============ CIRCLE POSTS ============

// Create circle post
advancedCommunity.post("/api/community/circles/:circleId/posts", requireUser, async (c) => {
  const user = c.get("user");
  const circleId = c.req.param("circleId");
  const { content, mediaUrls, isEphemeral } = await c.req.json().catch(() => ({}));
  
  if (!content && (!mediaUrls || mediaUrls.length === 0)) {
    return c.json({ error: "Content or media required" }, 400);
  }
  
  // Check membership
  const circles = await getUserCircles(user.uid);
  const circle = circles.find(c => c.id === circleId);
  if (!circle) return c.json({ error: "Not a circle member" }, 403);
  
  const post = await createCirclePost({
    circleId,
    authorUid: user.uid,
    content: content?.slice(0, 5000) || "",
    mediaUrls: mediaUrls || [],
    isEphemeral: isEphemeral !== false,
  });
  
  return c.json({ post }, 201);
});

// Get circle posts
advancedCommunity.get("/api/community/circles/:circleId/posts", requireUser, async (c) => {
  const user = c.get("user");
  const circleId = c.req.param("circleId");
  const { limit, before } = c.req.query();
  
  const circles = await getUserCircles(user.uid);
  const circle = circles.find(c => c.id === circleId);
  if (!circle) return c.json({ error: "Not a circle member" }, 403);
  
  const posts = await getCirclePosts(circleId, user.uid, {
    limit: limit ? parseInt(limit) : 20,
    before,
  });
  
  return c.json({ posts });
});

// Mark post viewed
advancedCommunity.post("/api/community/circle-posts/:postId/view", requireUser, async (c) => {
  const user = c.get("user");
  const postId = c.req.param("postId");
  
  await markCirclePostViewed(postId, user.uid);
  return c.json({ success: true });
});

export { advancedCommunity };

/** Mount the advanced community surface (groups, members, posts, circles). */
export function registerAdvancedCommunityRoutes(app: any): void {
  app.route("/", advancedCommunity);
}
