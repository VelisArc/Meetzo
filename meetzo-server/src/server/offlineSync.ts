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

    for (const entityType of entityTypes) {
      const cursor = cursorMap.get(entityType);
      const since = toNumber(cursor?.lastSyncAt, 0);

      const entities = await this.getChangedEntities(uid, entityType, since, limit);

      for (const entity of entities) {
        const localVersion = await this.getLocalVersion(uid, deviceId, entityType, entity.id);
        if (localVersion && localVersion.timestamp > entity.updatedAt) {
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

      const lastEntity = entities[entities.length - 1];
      newCursors.push({
        entityType,
        cursor: this.encodeCursor(lastEntity?.updatedAt || since),
        lastSyncAt: Date.now(),
      });
    }

    return {
      entities: allEntities,
      cursors: newCursors,
      conflicts,
      hasMore: allEntities.length >= limit,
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
          operationId: op.id,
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
  ): Promise<SyncEntity> {
    const localVersion = await this.getLocalVersion(uid, deviceId, entityType, entityId);
    const remoteVersion = await this.getRemoteVersion(uid, entityType, entityId);

    let resolvedData: any;
    let newVersion: number;

    switch (resolution) {
      case "local_wins":
        resolvedData = localVersion?.data ?? remoteVersion?.data ?? null;
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      case "remote_wins":
        resolvedData = remoteVersion?.data ?? localVersion?.data ?? null;
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      case "merge":
        resolvedData = mergedData ?? this.mergeData(localVersion?.data, remoteVersion?.data);
        newVersion = Math.max(localVersion?.version || 0, remoteVersion?.version || 0) + 1;
        break;
      default:
        throw new Error("resolution must be local_wins, remote_wins or merge");
    }

    const newChecksum = this.computeChecksum(JSON.stringify(resolvedData));
    const now = Date.now();
    const id = this.rowId(uid, entityType, entityId);

    this.db.prepare(`
      INSERT OR REPLACE INTO offline_entities
        (id, uid, entity_type, entity_data, version, checksum, created_at, updated_at,
         synced_at, is_dirty, is_deleted, sync_priority, device_id, metadata)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, '{}')
    `).run(
      id,
      uid,
      entityType,
      JSON.stringify(resolvedData),
      newVersion,
      newChecksum,
      remoteVersion?.timestamp ? new Date(remoteVersion.timestamp).toISOString() : now,
      now,
      now,
      deviceId,
    );

    await this.updateLocalVersion(uid, deviceId, entityType, entityId, {
      version: newVersion,
      timestamp: now,
      deviceId,
      checksum: newChecksum,
      data: resolvedData,
    });

    return {
      id: entityId,
      entityType,
      data: resolvedData,
      version: newVersion,
      checksum: newChecksum,
      updatedAt: now,
      isDeleted: false,
      deviceId,
    };
  }

  // ==========================================================================
  // Private Methods
  // ==========================================================================

  private async getChangedEntities(uid: string, entityType: string, since: number, limit: number): Promise<SyncEntity[]> {
    // 0135 declared these columns as TEXT, so a lexicographic comparison would
    // treat "1000" < "999". Cast both sides to INTEGER for a numeric window.
    const rows = this.db.prepare(`
      SELECT * FROM offline_entities
      WHERE uid = ? AND entity_type = ? AND CAST(updated_at AS INTEGER) > ?
        AND COALESCE(is_deleted, 0) = 0
      ORDER BY CAST(updated_at AS INTEGER) ASC
      LIMIT ?
    `).all(uid, entityType, since, limit) as Row[];

    return rows.map((row) => this.toEntity(row));
  }

  private async getLocalVersion(uid: string, deviceId: string, entityType: string, entityId: string): Promise<EntityVersion | null> {
    const row = this.db.prepare(`
      SELECT * FROM local_versions
      WHERE uid = ? AND device_id = ? AND entity_type = ? AND entity_id = ?
      LIMIT 1
    `).get(uid, deviceId, entityType, entityId) as Row | undefined;

    return row ? this.toVersion(row) : null;
  }

  private async getRemoteVersion(uid: string, entityType: string, entityId: string): Promise<EntityVersion | null> {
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

  private async updateLocalVersion(
    uid: string,
    deviceId: string,
    entityType: string,
    entityId: string,
    version: EntityVersion,
  ): Promise<void> {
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
    if (!op?.id || !op.entityType || !op.entityId || !op.operation) {
      return { operationId: op?.id || "unknown", success: false, error: "Invalid operation" };
    }

    const now = Date.now();
    const checksum = op.checksum || this.computeChecksum(JSON.stringify(op.data ?? {}));
    const id = this.rowId(uid, op.entityType, op.entityId);

    const localVersion = await this.getLocalVersion(uid, deviceId, op.entityType, op.entityId);
    if (localVersion && localVersion.timestamp > toNumber(op.timestamp, now) && op.operation !== "delete") {
      return {
        operationId: op.id,
        success: false,
        conflict: {
          entityType: op.entityType,
          entityId: op.entityId,
          localVersion,
          remoteVersion: {
            version: toNumber(op.version),
            timestamp: toNumber(op.timestamp, now),
            deviceId,
            checksum,
            data: op.data,
          },
          conflictType: "concurrent_update",
        },
      };
    }

    switch (op.operation) {
      case "create":
      case "update":
        this.db.prepare(`
          INSERT OR REPLACE INTO offline_entities
            (id, uid, entity_type, entity_data, version, checksum, created_at, updated_at,
             synced_at, is_dirty, is_deleted, sync_priority, device_id, metadata)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, '{}')
        `).run(
          id,
          uid,
          op.entityType,
          JSON.stringify(op.data ?? null),
          toNumber(op.version),
          checksum,
          localVersion?.timestamp || now,
          now,
          now,
          deviceId,
        );
        break;

      case "delete":
        this.db.prepare(`
          UPDATE offline_entities
          SET is_deleted = 1, is_dirty = 0, updated_at = ?, synced_at = ?
          WHERE uid = ? AND entity_type = ? AND id = ?
        `).run(now, now, uid, op.entityType, id);
        break;

      case "patch": {
        const existing = await this.getRemoteVersion(uid, op.entityType, op.entityId);
        const base = existing?.data && typeof existing.data === "object" ? existing.data : {};
        const merged = { ...base, ...(op.data || {}) };
        const mergedChecksum = this.computeChecksum(JSON.stringify(merged));
        if (existing) {
          this.db.prepare(`
            UPDATE offline_entities
            SET entity_data = ?, version = CAST(version AS INTEGER) + 1, checksum = ?, updated_at = ?, synced_at = ?
            WHERE uid = ? AND entity_type = ? AND id = ?
          `).run(JSON.stringify(merged), mergedChecksum, now, now, uid, op.entityType, id);
        } else {
          // A patch for an entity this account does not have yet is an upsert:
          // reporting success while writing nothing lost the client's change.
          this.db.prepare(`
            INSERT OR REPLACE INTO offline_entities
              (id, uid, entity_type, entity_data, version, checksum, created_at, updated_at,
               synced_at, is_dirty, is_deleted, sync_priority, device_id, metadata)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, '{}')
          `).run(id, uid, op.entityType, JSON.stringify(merged), toNumber(op.version), mergedChecksum, now, now, now, deviceId);
        }
        break;
      }

      default:
        return { operationId: op.id, success: false, error: `Unsupported operation: ${String(op.operation)}` };
    }

    await this.updateLocalVersion(uid, deviceId, op.entityType, op.entityId, {
      version: toNumber(op.version) + 1,
      timestamp: now,
      deviceId,
      checksum,
      data: op.data,
    });

    return {
      operationId: op.id,
      success: true,
      entity: {
        id: op.entityId,
        entityType: op.entityType,
        data: op.data,
        version: toNumber(op.version) + 1,
        checksum,
        updatedAt: now,
        isDeleted: op.operation === "delete",
        deviceId,
      },
    };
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

  private encodeCursor(timestamp: number): string {
    return Buffer.from(JSON.stringify({ t: timestamp })).toString("base64");
  }

  private decodeCursor(cursor: string): number {
    try {
      return toNumber(JSON.parse(Buffer.from(cursor, "base64").toString()).t, 0);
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
    if (!body || !body.deviceId || !Array.isArray(body.entityTypes)) {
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
    if (!body || !body.deviceId || !Array.isArray(body.operations)) {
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
    if (!body || !body.deviceId || !Array.isArray(body.updates)) {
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
    if (!body || !body.deviceId || !Array.isArray(body.events)) {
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
    }>().catch(() => null);
    if (!body || !body.deviceId || !body.entityType || !body.entityId) {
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
    );
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessage(error, "Conflict resolution failed") }, 500);
  }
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
}
