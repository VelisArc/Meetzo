// Meetzo Web - Advanced Messaging & Chat Ecosystem
// Message scheduling, translation, reactions, and enhanced chat features


export type MessageReaction = "like" | "love" | "haha" | "wow" | "sad" | "angry" | "fire" | "heart";
export type MessageType = "text" | "image" | "voice" | "video" | "poll" | "sticker" | "location";
export type ScheduledMessageStatus = "draft" | "scheduled" | "sending" | "sent" | "failed";

export interface ScheduledMessage {
  id: string;
  matchId: string;
  recipient: {
    uid: string;
    fullName: string;
    photos: string[];
  };
  content: string;
  deliverAt: string;
  status: ScheduledMessageStatus;
  createdAt: string;
  sentAt?: string;
  error?: string;
  mediaUrl?: string;
  mediaType?: MessageType;
}

export interface PollOption {
  id: string;
  text: string;
  mediaUrl?: string;
}

export interface PollMessage {
  id: string;
  matchId: string;
  question: string;
  options: PollOption[];
  votes: Record<string, string[]>; // optionId -> [voterUids]
  createdAt: string;
  expiresAt?: string;
  anonymous: boolean;
}

export interface MessageTranslation {
  messageId: string;
  originalText: string;
  translatedText: string;
  sourceLanguage: string;
  targetLanguage: string;
  translatedAt: string;
}

export interface MessageEdit {
  id: string;
  originalContent: string;
  editedContent: string;
  editedAt: string;
}

export interface MessageDeliveryStatus {
  messageId: string;
  readBy: string[];
  deliveredTo: string[];
  lastDeliveryAttempt: string;
  failed: boolean;
}

export interface MessageThread {
  rootMessageId: string;
  replies: string[];
  participantCount: number;
  lastActivityAt: string;
}

export interface MessageHighlight {
  messageId: string;
  highlightType: "important" | "follow_up" | "reference";
  createdAt: string;
}

export interface MessageSummary {
  matchId: string;
  period: string; // "today", "yesterday", "this_week", etc.
  messagesSent: number;
  messagesReceived: number;
  mentions: string[];
  reactionsReceived: number;
  reactionsSent: number;
}
