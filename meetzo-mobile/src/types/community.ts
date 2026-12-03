// Community circles and interest groups types for mobile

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
  profile?: {
    fullName: string;
    age: number | null;
    bio: string;
    interests: string[];
    photos: string[];
    verified: string;
    planTier: string;
  };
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