// Community circles and interest groups types

export type CircleRole = "owner" | "moderator" | "member" | "pending";
export type CircleVisibility = "public" | "private" | "hidden";
export type CircleStatus = "active" | "pending" | "suspended" | "archived";
export type CircleMemberStatus = "active" | "pending" | "removed" | "banned";

export interface Circle {
  id: string;
  name: string;
  slug: string;
  description: string;
  topic: string;
  tags: string[];
  ownerUid: string;
  visibility: CircleVisibility;
  status: CircleStatus;
  memberCount: number;
  memberLimit: number;
  createdAt: string;
  updatedAt: string;
  type: "interest" | "professional" | "hobby" | "support" | "local";
  location?: string;
  rules?: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

export interface CircleMember {
  circleId: string;
  uid: string;
  role: CircleRole;
  status: CircleMemberStatus;
  joinedAt: string;
  updatedAt: string;
  notificationsEnabled: boolean;
  lastActivityAt?: string;
}

export interface CirclePost {
  id: string;
  circleId: string;
  authorUid: string;
  content: string;
  contentType: "text" | "poll" | "image";
  pollOptions?: string[];
  pollVotes?: Record<string, number>;
  mediaUrl?: string;
  mediaMimeType?: string;
  parentPostId?: string;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface CircleComment {
  id: string;
  postId: string;
  authorUid: string;
  content: string;
  likeCount: number;
  parentCommentId?: string;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export interface CircleEvent {
  id: string;
  circleId: string;
  hostUid: string;
  title: string;
  description: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  locationUrl?: string;
  capacity: number;
  status: "draft" | "published" | "cancelled" | "completed";
  rsvpStatus?: Record<string, "going" | "interested" | "not_going" | "waitlisted" | "checked_in">;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityStats {
  circlesCount: number;
  activeCircles: number;
  totalMembers: number;
  recentPosts: number;
  recentEvents: number;
  topCircles: Circle[];
}