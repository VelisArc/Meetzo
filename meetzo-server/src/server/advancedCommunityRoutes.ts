import { Hono } from "hono";
import { requireUser } from "./auth.js";
import type { AppVariables } from "./env.js";
import {
  createGroup,
  getGroup,
  getGroups,
  updateGroup,
  deleteGroup,
  addGroupMember,
  getGroupMember,
  getGroupMembers,
  updateMemberRole,
  removeGroupMember,
  createGroupPost,
  getGroupPosts,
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

// ============ GROUPS ============

// Create group
advancedCommunity.post("/api/community/groups", requireUser, async (c) => {
  const user = c.get("user");
  const body = await c.req.json().catch(() => ({}));
  
  const { name, description, category, tags, privacy, membershipType, rules, location, latitude, longitude, radiusKm, maxMembers, coverImageUrl, iconUrl } = body;
  
  if (!name || !description || !category) {
    return c.json({ error: "Name, description, and category are required" }, 400);
  }
  
  const validCategories = ["dating", "friendship", "hobby", "professional", "support", "local", "interest", "wellness", "gaming", "travel", "fitness", "food", "music", "art", "tech", "other"];
  if (!validCategories.includes(category)) {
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
  
  try {
    const group = await createGroup({
      name: name.slice(0, 100),
      description: description.slice(0, 2000),
      category,
      tags: Array.isArray(tags) ? tags.slice(0, 10) : [],
      privacy: privacy || "public",
      membershipType: membershipType || "open",
      ownerUid: user.uid,
      isVerified: false,
      rules: rules?.slice(0, 5000) || null,
      location: location?.slice(0, 200) || null,
      latitude,
      longitude,
      radiusKm,
      maxMembers: maxMembers ? Math.min(maxMembers, 10000) : null,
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
  
  const groups = await getGroups({
    category,
    privacy,
    search,
    tags: tags ? tags.split(",") : undefined,
    latitude: latitude ? parseFloat(latitude) : undefined,
    longitude: longitude ? parseFloat(longitude) : undefined,
    radiusKm: radiusKm ? parseFloat(radiusKm) : undefined,
    limit: limit ? parseInt(limit) : 20,
    offset: offset ? parseInt(offset) : 0,
    uid: myGroups === "true" ? user.uid : undefined,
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
  
  // Check group capacity
  if (group.maxMembers && group.memberCount >= group.maxMembers) {
    return c.json({ error: "Group is full" }, 400);
  }
  
  let role: "member" = "member";
  let status: "active" | "pending" = "active";
  
  if (group.membershipType === "approval" || group.membershipType === "invite_only") {
    status = "pending";
  }
  
  const member = await addGroupMember(groupId, user.uid, role);
  
  // Notify admins if approval needed
  if (status === "pending") {
    const admins = await getGroupMembers(groupId, { role: "admin" });
    // TODO: Send notifications
  }
  
  return c.json({ member, requiresApproval: status === "pending" });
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
  const { role, status, limit } = c.req.query();
  
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  
  // Check access
  if (group.privacy !== "public") {
    const member = await getGroupMember(groupId, c.get("user").uid);
    if (!member || member.status !== "active") {
      return c.json({ error: "Access denied" }, 403);
    }
  }
  
  const members = await getGroupMembers(groupId, {
    role,
    status: status || "active",
    limit: limit ? parseInt(limit) : 50,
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
  
  // Check access
  if (group.privacy !== "public") {
    const member = await getGroupMember(groupId, c.get("user").uid);
    if (!member || member.status !== "active") {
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
  
  const result = await likeGroupPost(postId, user.uid);
  return c.json(result);
});

// ============ COMMENTS ============

// Add comment
advancedCommunity.post("/api/community/posts/:postId/comments", requireUser, async (c) => {
  const user = c.get("user");
  const postId = c.req.param("postId");
  const { content, parentCommentId } = await c.req.json().catch(() => ({}));
  
  if (!content) return c.json({ error: "Content required" }, 400);
  
  const comment = await addGroupComment({
    postId,
    authorUid: user.uid,
    content: content.slice(0, 5000),
    parentCommentId,
  });
  
  return c.json({ comment }, 201);
});

// Get comments
advancedCommunity.get("/api/community/posts/:postId/comments", requireUser, async (c) => {
  const postId = c.req.param("postId");
  const { limit, offset } = c.req.query();
  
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
  
  if (!inviteeUid) return c.json({ error: "inviteeUid required" }, 400);
  
  // Check inviter is member
  const member = await getGroupMember(groupId, user.uid);
  if (!member || member.status !== "active") {
    return c.json({ error: "Must be a member to invite" }, 403);
  }
  
  // Check group allows invites
  const group = await getGroup(groupId);
  if (!group) return c.json({ error: "Group not found" }, 404);
  if (group.membershipType === "open") {
    return c.json({ error: "Group is open, no invitation needed" }, 400);
  }
  
  const invitation = await inviteToGroup(groupId, inviteeUid, user.uid, message);
  return c.json({ invitation }, 201);
});

// Respond to invitation
advancedCommunity.post("/api/community/invitations/:invitationId/respond", requireUser, async (c) => {
  const user = c.get("user");
  const invitationId = c.req.param("invitationId");
  const { accept } = await c.req.json().catch(() => ({}));
  
  if (accept === undefined) return c.json({ error: "accept required" }, 400);
  
  const success = await respondToGroupInvitation(invitationId, user.uid, accept);
  if (!success) return c.json({ error: "Invalid invitation" }, 404);
  
  return c.json({ success: true });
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