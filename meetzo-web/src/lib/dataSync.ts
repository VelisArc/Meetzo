// Meetzo Web - Advanced Data Synchronization & Offline Ecosystem
// Offline-first data management, sync queues, conflict resolution, and background sync


export type SyncStatus = "idle" | "syncing" | "conflict" | "error" | "completed";
export type ConflictResolution = "client_newer" | "server_newer" | "merge" | "manual";

export interface SyncQueueItem<T = unknown> {
  id: string;
  type: string;
  entity: string;
  operation: "create" | "update" | "delete" | "upsert";
  payload: T;
  status: "pending" | "in_progress" | "completed" | "failed";
  syncStrategy: "optimistic" | "pessimistic" | "background";
  priority: number;
  retryCount: number;
  lastAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
  error?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface ConflictItem {
  id: string;
  entity: string;
  clientVersion: unknown;
  serverVersion: unknown;
  clientTimestamp: string;
  serverTimestamp: string;
  resolution: ConflictResolution | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface SyncConflict {
  entity: string;
  entityId: string;
  field: string;
  clientValue: unknown;
  serverValue: unknown;
  reason: "timestamp" | "version" | "checksum" | "manual";
  detectedAt: string;
}

export interface OfflineDataCache {
  key: string;
  data: unknown;
  lastSynced: string;
  etag?: string;
  ttl: number; // seconds
  version: number;
  maxSize: number; // bytes
  size: number; // bytes
}

export interface SyncProgress {
  totalItems: number;
  completedItems: number;
  failedItems: number;
  pendingItems: number;
  percentComplete: number;
  currentOperation: string | null;
  estimatedTimeRemaining: number | null;
}

export interface DataVersion {
  entity: string;
  entityId: string;
  version: number;
  updatedAt: string;
  checksum: string;
}

export interface SyncBatch {
  id: string;
  entities: Array<{
    entity: string;
    entityId: string;
    operation: "create" | "update" | "delete";
    clientVersion?: number;
    serverVersion?: number;
  }>;
  status: "pending" | "applied" | "failed" | "rollback";
  processedAt: string | null;
  appliedAt: string | null;
  error?: string;
}

export interface BackgroundSyncConfig {
  enabled: boolean;
  wifiOnly: boolean;
  syncInterval: number; // minutes
  maxRetries: number;
  retryBackoff: number; // exponential base
  conflictStrategy: "client_wins" | "server_wins" | "prompt";
  batchSize: number;
}

export interface DataCompactionRule {
  entity: string;
  maxAgeDays: number;
  keepCount: number;
  archive: boolean;
}
