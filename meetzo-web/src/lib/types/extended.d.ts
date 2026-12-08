// Extended types for advanced features

import type { 
  MoodEntry, WellnessPartner, CoupleSpaceEntry, RelationshipInsight
} from "../wellness";

import type {
  NotificationPreference, ScheduledCampaign
} from "../advancedNotifications";

import type {
  ScheduledMessage, SelfCareGoal
} from "../advancedMessaging";

import type {
  SystemHealth, DatabaseMetrics, CacheMetrics, PerformanceMetrics, DeploymentInfo, SystemAlert, FeatureUsage
} from "../adminDashboard";

import type {
  TestResult, TestSuite, ErrorRecord, AuditResult, CodeQualityMetric, UserExperienceMetric
} from "../qualityAssurance";

import type {
  OfflineDataCache
} from "../dataSync";

// Wellness types extension
export interface WellnessData {
  moodEntries: MoodEntry[];
  mindfulnessSessions: MindfulnessSession[];
  goals: SelfCareGoal[];
  wellnessPartners: WellnessPartner[];
  coupleSpaces: CoupleSpaceEntry[];
}

// Relationship types extension
export interface RelationshipData {
  insights: RelationshipInsight[];
  depthRecords: ConnectionDepthRecord[];
  mutualConnections: MutualConnection[];
}

// Notification types extension
export interface NotificationData {
  preferences: NotificationPreference[];
  queued: NotificationQueueItem[];
  templates: NotificationTemplate[];
  campaigns: ScheduledCampaign[];
}

// System monitoring types
export interface SystemMonitoringData {
  health: SystemHealth;
  metrics: DatabaseMetrics & CacheMetrics;
  performance: PerformanceMetrics;
  deployments: DeploymentInfo[];
  alerts: SystemAlert[];
  features: FeatureUsage[];
}

// Quality Assurance types
export interface QATypes {
  testResults: TestResult[];
  testSuites: TestSuite[];
  errors: ErrorRecord[];
  performanceMetrics: PerformanceMetrics;
  codeQuality: CodeQualityMetric[];
  audits: AuditResult[];
}

// Sync types
export interface SyncData {
  queue: OfflineDataCache;
  versions: SyncVersion[];
  conflicts: SyncConflict[];
  compaction: {
    freed: number;
    preserved: number;
  };
}

// Core extended type exports
export type { MoodEntry, WellnessPartner, CoupleSpaceEntry, RelationshipInsight } from "../wellness";
export type { NotificationPreference, ScheduledCampaign } from "../advancedNotifications";
export type { ScheduledMessage, SelfCareGoal } from "../advancedMessaging";
export type { SystemHealth, DatabaseMetrics, CacheMetrics, PerformanceMetrics, DeploymentInfo, SystemAlert, FeatureUsage } from "../adminDashboard";
export type { TestResult, TestSuite, ErrorRecord, AuditResult, CodeQualityMetric, UserExperienceMetric } from "../qualityAssurance";
export type { OfflineDataCache } from "../dataSync";
export type { ConnectionDepthRecord, MutualConnection } from "../relationships";
export type { NotificationQueueItem, NotificationTemplate } from "../advancedNotifications";

// Internal types
interface MindfulnessSession {
  id: string;
  uid: string;
  type: import("../wellness").MindfulnessType;
  durationMinutes: number;
  completed: boolean;
  notes: string;
  createdAt: string;
}

interface DepthRecord {
  uid: string;
  partnerUid: string;
  depth: import("../relationships").ConnectionDepth;
  interactionScore: number;
  lastInteractionAt: string;
  mutualCount: number;
  sharedInterests: string[];
  conversationDays: number;
  messagesCount: number;
  createdAt: string;
}

interface SyncVersion {
  entity: string;
  version: number;
  hash: string;
}

interface SyncConflict {
  entity: string;
  localVersion: number;
  remoteVersion: number;
  resolution: "local" | "remote" | "merge";
}

interface CodeQualityMetric {
  file: string;
  linesOfCode: number;
  complexity: number;
  maintainability: number;
  coverage: number;
}

interface QueuedNotification extends NotificationQueueItem {
  scheduledFor: string;
  attempts: number;
}