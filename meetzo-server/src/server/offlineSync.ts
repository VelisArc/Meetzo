/**
 * Offline-First Sync API Endpoints
 *
 * Provides server-side endpoints for the Android offline-first architecture:
 * - Delta sync with cursors
 * - Conflict resolution
 * - Batch operations
 * - Search index updates
 * - Analytics flush
 * - Device registration
 *
 * Ownership: every row this engine reads or writes belongs to exactly one
 * Meetzo account. A client supplies a device id, but the device id is only a
 * namespace *inside* the authenticated account (see
 * `0136_offline_sync_ownership.sql`): a device id alone never grants access to
 * another account's entities, versions or index rows.
 */
import { Context } from "hono";
import { createHash } from "node:crypto";
import { getDB } from "./env.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types
// ============================================================================

export interface SyncCursor {
  entityType: string;
  cursor: string; // Base64 encoded cursor
  lastSyncAt: number;
}

export interface DeltaSyncRequest {
  deviceId: string;
  entityTypes: string[];
  cursors: SyncCursor[];
  maxEntities?: number;
}

export interface DeltaSyncResponse {
  entities: SyncEntity[];
  cursors: SyncCursor[];
  conflicts: SyncConflict[];
  hasMore: boolean;
}

export interface SyncEntity {
  id: string;
  entityType: string;
  data: any;
  version: number;
  checksum: string;
  updatedAt: number;
  isDeleted: boolean;
  deviceId: string;
}

export interface SyncConflict {
  entityType: string;
  entityId: string;
  localVersion: EntityVersion;
  remoteVersion: EntityVersion;
  conflictType: "concurrent_update" | "delete_vs_update" | "version_mismatch" | "checksum_mismatch";
}

export interface EntityVersion {
  version: number;
  timestamp: number;
  deviceId: string;
  checksum: string;
  data: any;
}

export interface BatchSyncRequest {
  deviceId: string;
  operations: BatchOperation[];
}

export interface BatchOperation {
  id: string;
  entityType: string;
  entityId: string;
  operation: "create" | "update" | "delete" | "patch";
  data?: any;
  version: number;
  timestamp: number;
  checksum?: string;
}

export interface BatchSyncResponse {
  results: BatchResult[];
  conflicts: SyncConflict[];
}

export interface BatchResult {
  operationId: string;
  success: boolean;
  entity?: SyncEntity;
  error?: string;
  conflict?: SyncConflict;
}

export interface SearchIndexUpdateRequest {
  deviceId: string;
  updates: SearchIndexUpdate[];
}

export interface SearchIndexUpdate {
  entityType: string;
  entityId: string;
  searchableText: string;
  tags: string[];
  metadata: Record<string, any>;
  operation: "index" | "remove";
}

export interface AnalyticsFlushRequest {
  deviceId: string;
  sessionId: string;
  events: AnalyticsEvent[];
}

export interface AnalyticsEvent {
  eventName: string;
  eventData: Record<string, any>;
  timestamp: number;
  userId?: string;
}

export interface DeviceRegistrationRequest {
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  osVersion: string;
  capabilities: string[];
  pushToken?: string;
}

export interface DeviceRegistrationResponse {
  deviceId: string;
  isPrimary: boolean;
  syncIntervalMs: number;
  serverTime: number;
}

type Row = Record<string, any>;

/** Upper bound per request: a client must not be able to enqueue unbounded work. */
const MAX_BATCH_OPERATIONS = 500;
const MAX_SEARCH_UPDATES = 500;
const MAX_ANALYTICS_EVENTS = 500;
const MAX_DELTA_ENTITIES = 2000;

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** A device claimed by another account is a conflict, not a server error. */
export class DeviceOwnershipError extends Error {
  constructor() {
    super("This device is registered to another account");
    this.name = "DeviceOwnershipError";
  }
}

class ResolutionVersionError extends Error {}
class MissingSyncEntityError extends Error {}

// ============================================================================
// Sync Engine (Server-side)
// ============================================================================

class OfflineSyncEngine {
  private db = getDB().raw;

  /** Primary key for an entity row: account + type + client id. */
  private rowId(uid: string, entityType: string, entityId: string): string {
    return `${uid}:${entityType}:${entityId}`;
  }

  private localRowId(uid: string, deviceId: string, entityType: string, entityId: string): string {
    return `${uid}:${deviceId}:${entityType}:${entityId}`;
  }

  /** The client-facing entity id embedded in a namespaced row id. */
  private entityIdFromRow(row: Row): string {
    const id = String(row.id ?? "");
    const prefix = `${row.uid}:${row.entity_type}:`;
    return id.startsWith(prefix) ? id.slice(prefix.length) : id;
  }

  private toEntity(row: Row): SyncEntity {
    return {
      id: this.entityIdFromRow(row),
      entityType: String(row.entity_type ?? ""),
      data: parseJson(row.entity_data, null),
      version: toNumber(row.version),
      checksum: String(row.checksum ?? ""),
      updatedAt: toNumber(row.updated_at),
      isDeleted: Boolean(toNumber(row.is_deleted)),
      deviceId: String(row.device_id ?? ""),
    };
  }

  private toVersion(row: Row): EntityVersion {
    return {
      version: toNumber(row.version),
      timestamp: toNumber(row.timestamp),
      deviceId: String(row.device_id ?? ""),
      checksum: String(row.checksum ?? ""),
      data: parseJson(row.data, null),
    };
  }

  /**
   * Get delta sync for entity types since last cursor.
   */
  async getDeltaSync(uid: string, request: DeltaSyncRequest): Promise<DeltaSyncResponse> {
    const { deviceId, entityTypes: requestedTypes, cursors = [], maxEntities = 1000 } = request;
    // Bound the fan-out: one request must not trigger thousands of queries.
    const entityTypes = requestedTypes.slice(0, 50);
    const limit = Math.min(Math.max(1, toNumber(maxEntities, 1000)), MAX_DELTA_ENTITIES);
    const cursorMap = new Map(cursors.map((cursor) => [cursor.entityType, cursor]));

    const allEntities: SyncEntity[] = [];
    const newCursors: SyncCursor[] = [];
    const conflicts: SyncConflict[] = [];

    let hasMore = false;
    // Prioritize the least advanced type so a busy stream cannot starve the
    // remaining types when the shared page limit is reached repeatedly.
    const orderedTypes = [...new Set(entityTypes)].sort((a, b) =>
      this.decodeCursor(cursorMap.get(a)?.cursor ?? "") - this.decodeCursor(cursorMap.get(b)?.cursor ?? ""));
    for (const entityType of orderedTypes) {
      const cursor = cursorMap.get(entityType);
      // Replay timestamp-only cursors once to recover previously missed changes.
      const since = this.decodeCursor(cursor?.cursor ?? "");
      const remaining = limit - allEntities.length;
      const rows = await this.getChangedEntities(uid, deviceId, entityType, since, remaining + 1);
      if (rows.length > remaining) hasMore = true;
      const page = rows.slice(0, remaining);
      const entities = page.map((row) => row.entity);

      for (const { entity, localVersion } of page) {
        if (localVersion && localVersion.version > entity.version) {
          conflicts.push({
            entityType,
            entityId: entity.id,
            localVersion,
            remoteVersion: {
              version: entity.version,
              timestamp: entity.updatedAt,
              deviceId: entity.deviceId,
              checksum: entity.checksum,
              data: entity.data,
            },
            conflictType: "concurrent_update",
          });
        }
      }

      allEntities.push(...entities);

      const sequence = page[page.length - 1]?.sequence ?? since;
      newCursors.push({
        entityType,
        cursor: this.encodeCursor(sequence),
        lastSyncAt: Date.now(),
      });
    }

    return {
      entities: allEntities,
      cursors: newCursors,
      conflicts,
      hasMore,
    };
  }

  /**
   * Process batch sync operations.
   */
  async processBatchSync(uid: string, request: BatchSyncRequest): Promise<BatchSyncResponse> {
    const { deviceId, operations } = request;
    const results: BatchResult[] = [];
    const conflicts: SyncConflict[] = [];

    if (!Array.isArray(operations) || operations.length > MAX_BATCH_OPERATIONS) {
      throw new Error(`operations must be an array of at most ${MAX_BATCH_OPERATIONS} entries`);
    }

    for (const op of operations) {
      try {
        const result = await this.applyOperation(uid, deviceId, op);
        results.push(result);
        if (result.conflict) conflicts.push(result.conflict);
      } catch (error) {
        results.push({
          operationId: op?.id || "unknown",
          success: false,
          error: error instanceof Error ? error.message : "Unknown error",
        });
      }
    }

    return { results, conflicts };
  }

  /**
   * Update search index.
   */
  async updateSearchIndex(uid: string, request: SearchIndexUpdateRequest): Promise<{ updated: number }> {
    const updates = Array.isArray(request.updates) ? request.updates : [];
    if (updates.length > MAX_SEARCH_UPDATES) {
      throw new Error(`updates must hold at most ${MAX_SEARCH_UPDATES} entries`);
    }
    let updated = 0;

    for (const update of updates) {
      if (!update.entityType || !update.entityId) continue;
      if (update.operation === "index") {
        await this.indexEntity(uid, update);
      } else {
        await this.removeFromIndex(uid, update.entityType, update.entityId);
      }
      updated++;
    }

    return { updated };
  }

  /**
   * Flush analytics events. The account id is taken from the authenticated
   * session, never from the payload, so a client cannot file events as someone
   * else.
   */
  async flushAnalytics(uid: string, request: AnalyticsFlushRequest): Promise<{ accepted: number }> {
    const incoming = Array.isArray(request.events) ? request.events : [];
    if (incoming.length > MAX_ANALYTICS_EVENTS) {
      throw new Error(`events must hold at most ${MAX_ANALYTICS_EVENTS} entries`);
    }
    const events = incoming.map((event) => ({
      id: uuidv4(),
      eventName: String(event.eventName || "").slice(0, 200),
      eventData: JSON.stringify(event.eventData ?? {}),
      timestamp: new Date(toNumber(event.timestamp, Date.now())).toISOString(),
      sessionId: String(request.sessionId || "").slice(0, 200),
      userId: uid,
    })).filter((event) => event.eventName);

    if (events.length > 0) {
      const stmt = this.db.prepare(`
        INSERT INTO analytics_buffer (id, event_name, event_data, timestamp, session_id, user_id, synced)
        VALUES (?, ?, ?, ?, ?, ?, 1)
      `);
      for (const event of events) {
        stmt.run(event.id, event.eventName, event.eventData, event.timestamp, event.sessionId, event.userId);
      }
    }

    return { accepted: events.length };
  }

  /**
   * Register (or refresh) a device for this account.
   */
  async registerDevice(uid: string, request: DeviceRegistrationRequest): Promise<DeviceRegistrationResponse> {
    const existing = this.db
      .prepare("SELECT * FROM device_registry WHERE device_id = ? LIMIT 1")
      .get(request.deviceId) as Row | undefined;

    if (existing?.uid && String(existing.uid) !== uid) throw new DeviceOwnershipError();

    if (!existing) {
      const claimed = this.db
        .prepare("SELECT uid FROM profile_devices WHERE device_id = ? LIMIT 1")
        .get(request.deviceId) as { uid?: string } | undefined;
      if (claimed?.uid && String(claimed.uid) !== uid) throw new DeviceOwnershipError();
    }

    const isPrimary = existing ? toNumber(existing.is_primary) === 1 : true;
    const now = Date.now();
    const capabilities = JSON.stringify(Array.isArray(request.capabilities) ? request.capabilities : []);

    if (existing) {
      this.db.prepare(`
        UPDATE device_registry
        SET uid = ?, device_name = ?, platform = ?, app_version = ?, os_version = ?,
            last_seen_at = ?, capabilities = ?, sync_enabled = 1
        WHERE device_id = ?
      `).run(
        uid,
        String(request.deviceName || ""),
        String(request.platform || ""),
        String(request.appVersion || ""),
        String(request.osVersion || ""),
        now,
        capabilities,
        request.deviceId,
      );
    } else {
      this.db.prepare(`
        INSERT INTO device_registry
          (id, uid, device_id, device_name, platform, app_version, os_version,
           registered_at, last_seen_at, is_primary, capabilities, sync_enabled)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `).run(
        request.deviceId,
        uid,
        request.deviceId,
        String(request.deviceName || ""),
        String(request.platform || ""),
        String(request.appVersion || ""),
        String(request.osVersion || ""),
        now,
        now,
        isPrimary ? 1 : 0,
        capabilities,
      );
    }

    return {
      deviceId: request.deviceId,
      isPrimary,
      syncIntervalMs: 15 * 60 * 1000, // 15 minutes
      serverTime: now,
    };
  }

  /**
   * Resolve a conflict explicitly chosen by the user.
   */
  async resolveConflict(
    uid: string,
    deviceId: string,
    entityType: string,
    entityId: string,
    resolution: "local_wins" | "remote_wins" | "merge",
    mergedData?: any,
    expectedVersion?: number,
  ): Promise<SyncEntity> {
    return this.db.transaction((): SyncEntity => {
    const localVersion = this.getLocalVersion(uid, deviceId, entityType, entityId);
    const remoteVersion = this.getRemoteVersion(uid, entityType, entityId);
    if (!remoteVersion) throw new MissingSyncEntityError("Entity not found");
    const entityKey = this.rowId(uid, entityType, entityId);
    const proposal = this.db.prepare(`
      SELECT server_version, operation, data FROM offline_conflict_proposals
      WHERE uid = ? AND device_id = ? AND entity_key = ?
    `).get(uid, deviceId, entityKey) as { server_version: number; operation: string; data: string } | undefined;
    if (expectedVersion !== undefined && expectedVersion !== remoteVersion.version) {
      throw new ResolutionVersionError("Entity changed while resolving the conflict");
    }
    if (expectedVersion === undefined && proposal && proposal.server_version !== remoteVersion.version) {
      throw new ResolutionVersionError("Entity changed while resolving the conflict");
    }
    const row = this.db.prepare("SELECT is_deleted FROM offline_entities WHERE uid = ? AND id = ?")
      .get(uid, this.rowId(uid, entityType, entityId)) as { is_deleted: number };
    const isDeleted = resolution === "remote_wins" ? Boolean(Number(row.is_deleted)) :
      resolution === "local_wins" && proposal?.operation === "delete";
    const proposedData = proposal ? parseJson<any>(proposal.data, null) : localVersion?.data;

    let resolvedData: any;
    let newVersion: number;

    switch (resolution) {
      case "local_wins":
        resolvedData = proposal?.operation === "patch" ? this.mergeData(proposedData, remoteVersion.data) :
          proposal ? proposedData : proposedData ?? remoteVersion.data ?? null;
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      case "remote_wins":
        resolvedData = remoteVersion?.data ?? localVersion?.data ?? null;
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      case "merge":
        resolvedData = mergedData ?? this.mergeData(proposedData, remoteVersion.data);
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      default:
        throw new Error("resolution must be local_wins, remote_wins or merge");
    }
    if (isDeleted) resolvedData = null;

    const newChecksum = this.computeChecksum(JSON.stringify(resolvedData));
    const now = Date.now();
    const id = this.rowId(uid, entityType, entityId);

    this.db.prepare(`
      INSERT INTO offline_entities
        (id, uid, entity_type, entity_data, version, checksum, created_at, updated_at,
         synced_at, is_dirty, is_deleted, sync_priority, device_id, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, '{}')
      ON CONFLICT(id) DO UPDATE SET entity_data = excluded.entity_data,
        version = excluded.version, checksum = excluded.checksum,
        updated_at = excluded.updated_at, synced_at = excluded.synced_at,
        is_dirty = 0, is_deleted = excluded.is_deleted, device_id = excluded.device_id
    `).run(
      id,
      uid,
      entityType,
      JSON.stringify(resolvedData),
      newVersion,
      newChecksum,
      remoteVersion.timestamp || now,
      now,
      now,
      isDeleted ? 1 : 0,
      deviceId,
    );

    this.updateLocalVersion(uid, deviceId, entityType, entityId, {
      version: newVersion,
      timestamp: now,
      deviceId,
      checksum: newChecksum,
      data: resolvedData,
    });
    this.db.prepare(`DELETE FROM offline_conflict_proposals
      WHERE uid = ? AND device_id = ? AND entity_key = ?`).run(uid, deviceId, entityKey);

    return {
      id: entityId,
      entityType,
      data: resolvedData,
      version: newVersion,
      checksum: newChecksum,
      updatedAt: now,
      isDeleted,
      deviceId,
    };
    }).immediate();
  }

  // ==========================================================================
  // Private Methods
  // ==========================================================================

  private async getChangedEntities(uid: string, deviceId: string, entityType: string, since: number, limit: number): Promise<Array<{ sequence: number; entity: SyncEntity; localVersion: EntityVersion | null }>> {
    const rows = this.db.prepare(`
      SELECT e.*, c.sequence, lv.id AS local_id, lv.version AS local_version,
        lv.timestamp AS local_timestamp, lv.checksum AS local_checksum, lv.data AS local_data
      FROM offline_entity_changes c
      JOIN offline_entities e ON e.id = c.entity_key AND e.uid = c.uid
      LEFT JOIN local_versions lv ON lv.uid = c.uid AND lv.device_id = ? AND lv.entity_type = c.entity_type
        AND lv.entity_id = substr(e.id, length(c.uid) + length(c.entity_type) + 3)
      WHERE c.uid = ? AND c.entity_type = ? AND c.sequence > ?
      ORDER BY c.sequence ASC
      LIMIT ?
    `).all(deviceId, uid, entityType, since, limit) as Row[];

    return rows.map((row) => ({
      sequence: toNumber(row.sequence), entity: this.toEntity(row),
      localVersion: row.local_id ? {
        version: toNumber(row.local_version), timestamp: toNumber(row.local_timestamp), deviceId,
        checksum: String(row.local_checksum ?? ""), data: parseJson(row.local_data, null),
      } : null,
    }));
  }

  private getLocalVersion(uid: string, deviceId: string, entityType: string, entityId: string): EntityVersion | null {
    const row = this.db.prepare(`
      SELECT * FROM local_versions
      WHERE uid = ? AND device_id = ? AND entity_type = ? AND entity_id = ?
      LIMIT 1
    `).get(uid, deviceId, entityType, entityId) as Row | undefined;

    return row ? this.toVersion(row) : null;
  }

  private getRemoteVersion(uid: string, entityType: string, entityId: string): EntityVersion | null {
    const row = this.db.prepare(`
      SELECT * FROM offline_entities WHERE uid = ? AND entity_type = ? AND id = ?
    `).get(uid, entityType, this.rowId(uid, entityType, entityId)) as Row | undefined;

    if (!row) return null;

    return {
      version: toNumber(row.version),
      timestamp: toNumber(row.updated_at),
      deviceId: String(row.device_id ?? ""),
      checksum: String(row.checksum ?? ""),
      data: parseJson(row.entity_data, null),
    };
  }

  private updateLocalVersion(
    uid: string,
    deviceId: string,
    entityType: string,
    entityId: string,
    version: EntityVersion,
  ): void {
    this.db.prepare(`
      INSERT OR REPLACE INTO local_versions
        (id, uid, device_id, entity_type, entity_id, version, timestamp, checksum, data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      this.localRowId(uid, deviceId, entityType, entityId),
      uid,
      deviceId,
      entityType,
      entityId,
      version.version,
      version.timestamp,
      version.checksum,
      JSON.stringify(version.data),
    );
  }

  private async applyOperation(uid: string, deviceId: string, op: BatchOperation): Promise<BatchResult> {
    if (!op || typeof op.id !== "string" || !op.id || op.id.length > 200 || typeof op.entityType !== "string" ||
        !/^[A-Za-z0-9_-]{1,80}$/.test(op.entityType) || typeof op.entityId !== "string" ||
        !op.entityId || op.entityId.length > 256 || !op.operation ||
        !Number.isSafeInteger(op.version) || op.version < 0 || op.version >= Number.MAX_SAFE_INTEGER || !Number.isFinite(op.timestamp)) {
      return { operationId: op?.id || "unknown", success: false, error: "Invalid operation" };
    }

    if (!["create", "update", "delete", "patch"].includes(op.operation)) {
      return { operationId: op.id, success: false, error: `Unsupported operation: ${String(op.operation)}` };
    }
    if (op.operation === "patch" && (op.data === null || typeof op.data !== "object" || Array.isArray(op.data))) {
      return { operationId: op.id, success: false, error: "Patch data must be an object" };
    }
    return this.db.transaction((): BatchResult => {
      const now = Date.now();
      const id = this.rowId(uid, op.entityType, op.entityId);
      const requestHash = this.computeChecksum(JSON.stringify([
        op.entityType, op.entityId, op.operation, op.data ?? null, op.version, op.timestamp,
      ]));
      const receipt = this.db.prepare(`
        SELECT request_hash, result_json FROM offline_operation_receipts
        WHERE uid = ? AND device_id = ? AND operation_id = ?
      `).get(uid, deviceId, op.id) as Row | undefined;
      if (receipt) {
        if (receipt.request_hash !== requestHash) {
          return { operationId: op.id, success: false, error: "Operation id already used for a different request" };
        }
        return JSON.parse(String(receipt.result_json)) as BatchResult;
      }
      const row = this.db.prepare("SELECT * FROM offline_entities WHERE uid = ? AND id = ?").get(uid, id) as Row | undefined;
      const incomingChecksum = this.computeChecksum(JSON.stringify(op.data ?? null));

      const serverVersion: EntityVersion | null = row ? {
        version: toNumber(row.version), timestamp: toNumber(row.updated_at),
        deviceId: String(row.device_id ?? ""), checksum: String(row.checksum ?? ""),
        data: parseJson(row.entity_data, null),
      } : null;
      // The submitted version is the last server version the client observed.
      // Device clocks can differ, and queued writes may be days old.
      if (!serverVersion && op.version > 1) {
        return { operationId: op.id, success: false, error: "Unknown entity version" };
      }
      const conflictingVersion = serverVersion && op.version !== serverVersion.version ? serverVersion : null;
      if (conflictingVersion) {
        this.db.prepare(`
          INSERT INTO offline_conflict_proposals (uid, device_id, entity_key, server_version, operation, data, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(uid, device_id, entity_key) DO UPDATE SET
            server_version = excluded.server_version, operation = excluded.operation,
            data = excluded.data, updated_at = excluded.updated_at
        `).run(uid, deviceId, id, conflictingVersion.version, op.operation, JSON.stringify(op.data ?? null), now);
        return {
          operationId: op.id,
          success: false,
          conflict: {
            entityType: op.entityType,
            entityId: op.entityId,
            localVersion: conflictingVersion,
            remoteVersion: {
              version: op.version,
              timestamp: op.timestamp,
              deviceId,
              checksum: incomingChecksum,
              data: op.data,
            },
            conflictType: op.version > conflictingVersion.version ? "version_mismatch" :
              op.operation === "delete" ? "delete_vs_update" : "concurrent_update",
          },
        };
      }

      const previousData = row ? parseJson<unknown>(row.entity_data, null) : null;
      const base = previousData && typeof previousData === "object" && !Array.isArray(previousData) ? previousData : {};
      const data = op.operation === "delete" ? null : op.operation === "patch" ? { ...base, ...op.data } : op.data ?? null;
      const checksum = this.computeChecksum(JSON.stringify(data));
      const version = Math.max(toNumber(row?.version), toNumber(op.version)) + 1;
      const isDeleted = op.operation === "delete";
      this.db.prepare(`
        INSERT INTO offline_entities
          (id, uid, entity_type, entity_data, version, checksum, created_at, updated_at,
           synced_at, is_dirty, is_deleted, sync_priority, device_id, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, '{}')
        ON CONFLICT(id) DO UPDATE SET
          entity_data = excluded.entity_data, version = excluded.version,
          checksum = excluded.checksum, updated_at = excluded.updated_at,
          synced_at = excluded.synced_at, is_dirty = 0, is_deleted = excluded.is_deleted,
          device_id = excluded.device_id
      `).run(id, uid, op.entityType, JSON.stringify(data), version, checksum,
        row?.created_at ?? now, now, now, isDeleted ? 1 : 0, deviceId);
      this.db.prepare(`
        INSERT OR REPLACE INTO local_versions
          (id, uid, device_id, entity_type, entity_id, version, timestamp, checksum, data)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(this.localRowId(uid, deviceId, op.entityType, op.entityId), uid, deviceId,
        op.entityType, op.entityId, version, now, checksum, JSON.stringify(data));
      const result: BatchResult = {
        operationId: op.id,
        success: true,
        entity: { id: op.entityId, entityType: op.entityType, data, version, checksum, updatedAt: now, isDeleted, deviceId },
      };
      this.db.prepare(`
        INSERT INTO offline_operation_receipts
          (uid, device_id, operation_id, entity_key, request_hash, result_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(uid, deviceId, op.id, id, requestHash, JSON.stringify(result), now);
      this.db.prepare(`DELETE FROM offline_conflict_proposals
        WHERE uid = ? AND device_id = ? AND entity_key = ?`).run(uid, deviceId, id);
      return result;
    })();
  }

  private async indexEntity(uid: string, update: SearchIndexUpdate): Promise<void> {
    this.db.prepare(`
      INSERT OR REPLACE INTO search_index
        (id, uid, entity_type, entity_id, searchable_text, tags, metadata, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      this.rowId(uid, update.entityType, update.entityId),
      uid,
      update.entityType,
      update.entityId,
      String(update.searchableText || ""),
      JSON.stringify(update.tags || []),
      JSON.stringify(update.metadata || {}),
      Date.now(),
    );
  }

  private async removeFromIndex(uid: string, entityType: string, entityId: string): Promise<void> {
    this.db.prepare(`
      DELETE FROM search_index WHERE uid = ? AND entity_type = ? AND entity_id = ?
    `).run(uid, entityType, entityId);
  }

  private mergeData(local: any, remote: any): any {
    if (local && remote && typeof local === "object" && typeof remote === "object") {
      return { ...remote, ...local };
    }
    return local ?? remote ?? null;
  }

  private computeChecksum(data: string): string {
    return createHash("sha256").update(data).digest("hex");
  }

  private encodeCursor(sequence: number): string {
    return Buffer.from(JSON.stringify({ v: 2, s: sequence })).toString("base64");
  }

  private decodeCursor(cursor: string): number {
    try {
      const value = JSON.parse(Buffer.from(cursor, "base64").toString()) as { v?: unknown; s?: unknown };
      return value.v === 2 && Number.isSafeInteger(value.s) && Number(value.s) >= 0 ? Number(value.s) : 0;
    } catch {
      return 0;
    }
  }
}

// ============================================================================
// API Route Handlers
// ============================================================================

const syncEngine = new OfflineSyncEngine();

function currentUid(c: Context): string | null {
  const user = c.get("user") as { uid?: string } | undefined;
  return user?.uid ? String(user.uid) : null;
}

/**
 * A device belongs to an account when either this sync engine registered it or
 * the push/device registry did. An unknown device is *not* owned: the old
 * `!row?.uid` check treated any unregistered id as belonging to the caller,
 * which let one account read another account's device namespace.
 */
async function verifyDeviceOwnership(uid: string, deviceId: string): Promise<boolean> {
  if (!deviceId) return false;
  const db = getDB();
  const registry = await db
    .prepare("SELECT uid FROM device_registry WHERE device_id = ? LIMIT 1")
    .bind(deviceId)
    .first<{ uid?: string }>()
    .catch(() => null);
  if (registry?.uid) return String(registry.uid) === uid;

  const profileDevice = await db
    .prepare("SELECT uid FROM profile_devices WHERE device_id = ? LIMIT 1")
    .bind(deviceId)
    .first<{ uid?: string }>()
    .catch(() => null);
  return Boolean(profileDevice?.uid) && String(profileDevice!.uid) === uid;
}

/**
 * True when the device id is already registered to a different account in
 * either this sync engine's registry or the push/device registry.
 */
async function deviceClaimedByAnotherAccount(uid: string, deviceId: string): Promise<boolean> {
  const db = getDB();
  const registry = await db
    .prepare("SELECT uid FROM device_registry WHERE device_id = ? LIMIT 1")
    .bind(deviceId)
    .first<{ uid?: string }>()
    .catch(() => null);
  if (registry?.uid && String(registry.uid) !== uid) return true;

  const profileDevice = await db
    .prepare("SELECT uid FROM profile_devices WHERE device_id = ? LIMIT 1")
    .bind(deviceId)
    .first<{ uid?: string }>()
    .catch(() => null);
  return Boolean(profileDevice?.uid) && String(profileDevice!.uid) !== uid;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

export async function handleDeltaSync(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<DeltaSyncRequest>().catch(() => null);
    if (!body || typeof body.deviceId !== "string" || !body.deviceId || !Array.isArray(body.entityTypes) ||
        body.entityTypes.length > 50 || body.entityTypes.some((type) => typeof type !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(type)) ||
        (body.cursors !== undefined && (!Array.isArray(body.cursors) || body.cursors.length > 50 ||
          body.cursors.some((cursor) => !cursor || typeof cursor.entityType !== "string" || typeof cursor.cursor !== "string" || cursor.cursor.length > 2048))) ||
        (body.maxEntities !== undefined && (!Number.isSafeInteger(body.maxEntities) || body.maxEntities < 1))) {
      return c.json({ error: "deviceId and entityTypes are required" }, 400);
    }
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) return c.json({ error: "Forbidden" }, 403);
    const result = await syncEngine.getDeltaSync(uid, body);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error, "Sync failed") }, 500);
  }
}

export async function handleBatchSync(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<BatchSyncRequest>().catch(() => null);
    if (!body || typeof body.deviceId !== "string" || !body.deviceId || !Array.isArray(body.operations) || body.operations.length > MAX_BATCH_OPERATIONS) {
      return c.json({ error: "deviceId and operations are required" }, 400);
    }
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) return c.json({ error: "Forbidden" }, 403);
    const result = await syncEngine.processBatchSync(uid, body);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error, "Batch sync failed") }, 500);
  }
}

export async function handleSearchIndexUpdate(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<SearchIndexUpdateRequest>().catch(() => null);
    if (!body || typeof body.deviceId !== "string" || !body.deviceId || !Array.isArray(body.updates) || body.updates.length > MAX_SEARCH_UPDATES) {
      return c.json({ error: "deviceId and updates are required" }, 400);
    }
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) return c.json({ error: "Forbidden" }, 403);
    const result = await syncEngine.updateSearchIndex(uid, body);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error, "Search index update failed") }, 500);
  }
}

export async function handleAnalyticsFlush(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<AnalyticsFlushRequest>().catch(() => null);
    if (!body || typeof body.deviceId !== "string" || !body.deviceId || !Array.isArray(body.events) || body.events.length > MAX_ANALYTICS_EVENTS) {
      return c.json({ error: "deviceId and events are required" }, 400);
    }
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) return c.json({ error: "Forbidden" }, 403);
    const result = await syncEngine.flushAnalytics(uid, body);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error, "Analytics flush failed") }, 500);
  }
}

export async function handleDeviceRegistration(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<DeviceRegistrationRequest>().catch(() => null);
    if (!body || !body.deviceId) return c.json({ error: "deviceId is required" }, 400);
    // Registration is the one endpoint that may claim a previously unknown
    // device. A device that already belongs to another account is refused
    // here (and again inside the engine as defense in depth).
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) {
      const claimedByAnother = await deviceClaimedByAnotherAccount(uid, body.deviceId);
      if (claimedByAnother) return c.json({ error: "This device is registered to another account" }, 409);
    }
    const result = await syncEngine.registerDevice(uid, body);
    return c.json(result);
  } catch (error) {
    if (error instanceof DeviceOwnershipError) return c.json({ error: error.message }, 409);
    return c.json({ error: errorMessage(error, "Device registration failed") }, 500);
  }
}

export async function handleConflictResolution(c: Context): Promise<Response> {
  try {
    const uid = currentUid(c);
    if (!uid) return c.json({ error: "Unauthorized" }, 401);
    const body = await c.req.json<{
      deviceId: string;
      entityType: string;
      entityId: string;
      resolution: "local_wins" | "remote_wins" | "merge";
      mergedData?: any;
      expectedVersion?: number;
    }>().catch(() => null);
    if (!body || typeof body.deviceId !== "string" || !body.deviceId ||
        typeof body.entityType !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(body.entityType) ||
        typeof body.entityId !== "string" || !body.entityId || body.entityId.length > 256 ||
        !["local_wins", "remote_wins", "merge"].includes(body.resolution) ||
        (body.expectedVersion !== undefined && (!Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0))) {
      return c.json({ error: "deviceId, entityType and entityId are required" }, 400);
    }
    if (!(await verifyDeviceOwnership(uid, body.deviceId))) return c.json({ error: "Forbidden" }, 403);
    const result = await syncEngine.resolveConflict(
      uid,
      body.deviceId,
      body.entityType,
      body.entityId,
      body.resolution,
      body.mergedData,
      body.expectedVersion,
    );
    return c.json(result);
  } catch (error) {
    if (error instanceof ResolutionVersionError) return c.json({ error: error.message }, 409);
    if (error instanceof MissingSyncEntityError) return c.json({ error: error.message }, 404);
    return c.json({ error: errorMessage(error, "Conflict resolution failed") }, 500);
  }
}

/** Recover unresolved edits after a device restarts. Cursors are scoped to the
 * authenticated account and registered device by every query. */
export async function handleListConflicts(c: Context): Promise<Response> {
  const uid = currentUid(c);
  if (!uid) return c.json({ error: "Unauthorized" }, 401);
  const deviceId = c.req.query("deviceId") || "";
  const limitRaw = c.req.query("limit") || "25";
  const cursor = c.req.query("cursor") || "";
  if (!deviceId || deviceId.length > 256 || !/^\d{1,3}$/.test(limitRaw) || Number(limitRaw) < 1 || Number(limitRaw) > 100 ||
      (cursor && !/^[A-Za-z0-9_-]{1,2048}$/.test(cursor))) {
    return c.json({ error: "Invalid conflict page parameters" }, 400);
  }
  if (!(await verifyDeviceOwnership(uid, deviceId))) return c.json({ error: "Forbidden" }, 403);
  const after = cursor ? Buffer.from(cursor, "base64url").toString("utf8") : "";
  if (cursor && (!after.startsWith(`${uid}:`) || Buffer.from(after).toString("base64url") !== cursor)) {
    return c.json({ error: "Invalid conflict cursor" }, 400);
  }
  const limit = Number(limitRaw);
  const rows = await getDB().prepare(`SELECT p.entity_key,p.server_version,p.operation,p.data,p.updated_at,
      e.entity_type,e.entity_data,e.version,e.is_deleted
    FROM offline_conflict_proposals p JOIN offline_entities e ON e.id=p.entity_key AND e.uid=p.uid
    WHERE p.uid=? AND p.device_id=? AND p.entity_key>? ORDER BY p.entity_key LIMIT ?`)
    .bind(uid, deviceId, after, limit + 1).all<{
      entity_key: string; server_version: number; operation: string; data: string; updated_at: number;
      entity_type: string; entity_data: string; version: number; is_deleted: number;
    }>();
  const page = (rows.results || []).slice(0, limit);
  const hasMore = (rows.results?.length || 0) > limit;
  const conflicts = page.map((row) => ({
    entityType: row.entity_type,
    entityId: row.entity_key.slice(`${uid}:${row.entity_type}:`.length),
    operation: row.operation,
    proposedData: parseJson<unknown>(row.data, null),
    proposedAgainstVersion: row.server_version,
    currentVersion: row.version,
    currentData: row.is_deleted ? null : parseJson<unknown>(row.entity_data, null),
    currentDeleted: Boolean(row.is_deleted),
    updatedAt: row.updated_at,
  }));
  return c.json({ conflicts, hasMore, nextCursor: hasMore ? Buffer.from(page[page.length - 1].entity_key).toString("base64url") : null }, 200, { "Cache-Control": "no-store" });
}

/**
 * Mounts the offline-sync API. Paths live under `/api/sync/offline/*` so they
 * cannot shadow the cross-platform sync engine's `/api/sync` routes.
 */
export function registerOfflineSyncRoutes(app: any): void {
  app.post("/api/sync/offline/delta", handleDeltaSync);
  app.post("/api/sync/offline/batch", handleBatchSync);
  app.post("/api/sync/offline/search-index", handleSearchIndexUpdate);
  app.post("/api/sync/offline/analytics", handleAnalyticsFlush);
  app.post("/api/sync/offline/device", handleDeviceRegistration);
  app.post("/api/sync/offline/conflict", handleConflictResolution);
  app.get("/api/sync/offline/conflicts", handleListConflicts);
}
