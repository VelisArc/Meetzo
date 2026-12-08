// Meetzo Web - Advanced Relationship System API Client
// Relationship depth, couple space, mentorship, and connection enhancement features


export type RelationshipStatus = "none" | "pending" | "accepted" | "blocked";
export type ConnectionDepth = "acquaintance" | "friend" | "close_friend" | "best_friend";

export interface ConnectionDepthRecord {
  uid: string;
  partnerUid: string;
  depth: ConnectionDepth;
  interactionScore: number;
  lastInteractionAt: string;
  mutualCount: number;
  sharedInterests: string[];
  conversationDays: number;
  messagesCount: number;
  createdAt: string;
}

export interface RelationshipInsight {
  connectionDepth: ConnectionDepth;
  sharedInterests: string[];
  mutualMatches: number;
  conversationDays: number;
  messagesCount: number;
  lastInteractionAt: string;
  compatibilityScore: number;
  suggestions: string[];
}

export interface MutualConnection {
  uid: string;
  fullName: string;
  photos: string[];
  verified: boolean;
  commonInterests: string[];
}

export interface RelationshipStrength {
  totalScore: number;
  depth: ConnectionDepth;
  factors: {
    conversations: number;
    sharedInterests: number;
    mutualMatches: number;
    responseRate: number;
    reciprocity: number;
  };
  level: "building" | "growing" | "strong" | "deep";
}

export interface CoupleSpace {
  matchId: string;
  partnerUids: [string, string];
  sharedBucket: string;
  createdAt: string;
  activityAt: string;
  settings: {
    visibility: "private" | "matches" | "public";
    allowComments: boolean;
    allowReactions: boolean;
  };
}

export interface CoupleSpaceEntry {
  id: string;
  coupleSpaceId: string;
  authorUid: string;
  content: string;
  mediaUrl?: string;
  mediaType?: "image" | "video";
  likes: number;
  comments: number;
  createdAt: string;
}
