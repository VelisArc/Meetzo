export * from "./profile";

export interface Match {
  id: string;
  users: [string, string];
  createdAt: string;
  lastMessageAt: string | null;
  lastMessage: string | null;
  unreadBy: string[];
  unreadCount?: Record<string, number>;
  hiddenBy?: string[];
  // True when the two users matched through a super like (either direction).
  viaSuperLike?: boolean;
}

export interface Like {
  id: string;
  fromUid: string;
  toUid: string;
  createdAt: string;
  isSuperLike: boolean;
}

// Client-side delivery lifecycle of an outgoing message. Persisted messages
// loaded from the database carry no status and render as plain "sent".
export type MessageDeliveryStatus = "sending" | "sent" | "delivered" | "failed";

export interface ChatMessage {
  id: string;
  matchId: string;
  senderUid: string;
  content: string;
  timestamp: string;
  read: boolean;
  status?: MessageDeliveryStatus;
  edited?: boolean;
  deletedBy?: string[];
  replyTo?: string | null;
  reactions?: Record<string, string>;
}

export interface SwipeAction {
  swiperUid: string;
  targetUid: string;
  action: "like" | "pass" | "super_like";
  createdAt: string;
}

// Loyalty types
export interface LoyaltyBalance {
  uid: string;
  points: number;
  tier: "bronze" | "silver" | "gold" | "platinum" | "diamond";
  tierProgress: number;
  nextTierPoints: number;
  totalLifetimePoints: number;
  anniversaryStreak: number;
  monthlyEarnings: number;
  features: string[];
  nextTierName: string;
}

export interface PointTransaction {
  id: string;
  uid: string;
  amount: number;
  type: "daily_login" | "match" | "like_sent" | "like_received" | "super_like_sent" | "message_sent" | "referral" | "purchase" | "achievement" | "anniversary" | "bonus";
  description: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}
