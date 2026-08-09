export * from "./profile";

export interface Match {
  id: string;
  users: [string, string];
  createdAt: string;
  lastMessageAt: string | null;
  lastMessage: string | null;
  unreadBy: string[];
}

export interface Like {
  id: string;
  fromUid: string;
  toUid: string;
  createdAt: string;
  isSuperLike: boolean;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  senderUid: string;
  encryptedContent: string;
  encryptedKey: string;
  iv: string;
  timestamp: string;
  read: boolean;
}

export interface SwipeAction {
  swiperUid: string;
  targetUid: string;
  action: "like" | "pass" | "super_like";
  createdAt: string;
}
