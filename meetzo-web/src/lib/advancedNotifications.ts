// Meetzo Web - Advanced Notifications Ecosystem
// Multi-channel notifications, scheduling, templates, and analytics


export type NotificationChannel = "push" | "email" | "in_app" | "sms";
export type NotificationType = 
  | "match" 
  | "message" 
  | "like" 
  | "super_like" 
  | "compliment" 
  | "daily_reminder"
  | "profile_view" 
  | "new_feature" 
  | "promotional"
  | "system"
  | "security"
  | "friend_request"
  | "anniversary"
  | "achievement"
  | "birthday"
  | "week_in_review";

export type NotificationPriority = "low" | "normal" | "high" | "urgent";

export interface NotificationTemplate {
  id: string;
  type: NotificationType;
  channel: NotificationChannel;
  subject: string;
  title: string;
  body: string;
  variables: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationQueueItem {
  id: string;
  uid: string;
  type: NotificationType;
  channel: NotificationChannel;
  priority: NotificationPriority;
  title: string;
  body: string;
  scheduledAt: string;
  sentAt: string | null;
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
  error?: string;
  retries: number;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface NotificationPreference {
  uid?: string;
  type: NotificationType;
  channel: NotificationChannel;
  enabled: boolean;
  quietHours: {
    enabled: boolean;
    start: string;
    end: string;
  } | null;
  frequency: "immediate" | "digest" | "daily_digest" | "never";
  digestTime?: string; // "09:00" format
  lastSentAt?: string;
}

export interface NotificationDigest {
  date: string;
  items: Array<{
    type: NotificationType;
    channel: NotificationChannel;
    title: string;
    body: string;
    url?: string;
    read: boolean;
  }>;
  hasMore: boolean;
}

export interface PushNotificationConfig {
  enabled: boolean;
  badges: boolean;
  sounds: boolean;
  categories: string[];
  presentationOptions: ("badge" | "sound" | "list" | "banner" | "detail")[];
  customData: Record<string, string>;
}

export interface WebhookNotification {
  id: string;
  event: string;
  url: string;
  secret: string;
  active: boolean;
  lastTriggeredAt: string | null;
  lastStatus: number | null;
  createdAt: string;
}

export interface NotificationAnalytics {
  totalSent: number;
  delivered: number;
  openRate: number;
  clickRate: number;
  conversionRate: number;
  bounceRate: number;
  unsubscribeRate: number;
  topPerformers: Array<{
    type: NotificationType;
    openRate: number;
    clickRate: number;
  }>;
}

export interface ScheduledCampaign {
  id: string;
  name: string;
  audience: string[]; // uid list or segment
  channels: NotificationChannel[];
  templateId?: string;
  content: {
    title: string;
    body: string;
    schedule: string;
  };
  status: "draft" | "scheduled" | "sending" | "sent" | "failed" | "cancelled";
  sentCount: number;
  deliveredCount: number;
  openedCount: number;
  createdAt: string;
  scheduledFor?: string;
  sentAt?: string;
}
