/**
 * Meetzo Cross-Platform Sync Engine
 *
 * Unified data synchronization protocol across Web, Android, and Server.
 * Implements conflict-free replicated data types (CRDTs) for offline-first sync.
 * Provides real-time presence, optimistic updates, and eventual consistency.
 */

import { Context } from "hono";
import crypto from "node:crypto";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { isAdminUser } from "./adminAccess.js";

type Ctx = Context<{ Variables: AppVariables }>;
type SyncOperationType = "create" | "update" | "delete" | "patch";

interface SyncOperation {
  id: string;
  entityType: string;
  entityId: string;
  operation: SyncOperationType;
  payload: Record<string, unknown>;
  vectorClock: Record<string, number>;
  clientId: string;
  timestamp: string;
  checksum: string;
}

interface SyncState {
  clientId: string;
  lastSyncTimestamp: string;
  vectorClock: Record<string, number>;
  pendingOperations: SyncOperation[];
  acknowledgedOperations: Set<string>;
}

interface EntityVersion {
  entityType: string;
  entityId: string;
  version: number;
  vectorClock: Record<string, number>;
  lastModified: string;
  checksum: string;
}

const MAX_PENDING_OPERATIONS = 1000;
// The extra slot is reserved for canonical server changes on legacy clocks.
const VECTOR_CLOCK_MAX_ENTRIES = 101;

function generateOperationId(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(8).toString("hex")}`;
}

function generateClientId(): string {
  return `client_${crypto.randomBytes(12).toString("hex")}`;
}

function computeChecksum(payload: Record<string, unknown>): string {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 16);
}

function mergeVectorClocks(clockA: Record<string, number>, clockB: Record<string, number>): Record<string, number> {
  const merged: Record<string, number> = Object.assign(Object.create(null), clockA);
  for (const [key, value] of Object.entries(clockB)) {
    merged[key] = Math.max(merged[key] || 0, value);
  }
  // Prune old entries
  if (Object.keys(merged).length > VECTOR_CLOCK_MAX_ENTRIES) {
    const sorted = Object.entries(merged).sort((a, b) => a[1] - b[1]);
    const toKeep = sorted.slice(-VECTOR_CLOCK_MAX_ENTRIES);
    return Object.fromEntries(toKeep);
  }
  return merged;
}

function normalizeVectorClock(value: unknown): Record<string, number> | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > VECTOR_CLOCK_MAX_ENTRIES) return null;

  const normalized: Record<string, number> = Object.create(null);
  for (const [key, rawCount] of entries) {
    if (!key || key.length > 128 || typeof rawCount !== "number" || !Number.isSafeInteger(rawCount) || rawCount < 0) {
      return null;
    }
    normalized[key] = rawCount;
  }
  return normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function compareVectorClocks(clockA: Record<string, number>, clockB: Record<string, number>): "before" | "after" | "equal" | "concurrent" {
  let aDominates = true;
  let bDominates = true;
  const allKeys = new Set([...Object.keys(clockA), ...Object.keys(clockB)]);
  for (const key of allKeys) {
    const a = Object.prototype.hasOwnProperty.call(clockA, key) ? clockA[key] : 0;
    const b = Object.prototype.hasOwnProperty.call(clockB, key) ? clockB[key] : 0;
    if (a < b) aDominates = false;
    if (b < a) bDominates = false;
  }
  if (aDominates && bDominates) return "equal";
  if (aDominates) return "after";
  if (bDominates) return "before";
  return "concurrent";
}

function shouldKeepServer(server: SyncOperation, client: SyncOperation): boolean {
  const relation = compareVectorClocks(server.vectorClock, client.vectorClock);
  return relation === "after" || relation === "equal" ||
    (relation === "concurrent" && resolveConflict(server, client) === server);
}

function resolveConflict(
  serverOp: SyncOperation,
  clientOp: SyncOperation
): SyncOperation {
  // Last-write-wins with vector clock tiebreaker
  const serverTime = Date.parse(serverOp.timestamp);
  const clientTime = Date.parse(clientOp.timestamp);

  if (serverTime > clientTime) return serverOp;
  if (clientTime > serverTime) return clientOp;

  // Tiebreaker: compare vector clocks
  const serverClockSum = Object.values(serverOp.vectorClock).reduce((a, b) => a + b, 0);
  const clientClockSum = Object.values(clientOp.vectorClock).reduce((a, b) => a + b, 0);

  return serverClockSum >= clientClockSum ? serverOp : clientOp;
}

function getSyncState(uid: string, clientId: string): SyncState | null {
  const row = getDB().raw.prepare(
    "SELECT last_sync_timestamp, vector_clock FROM sync_client_state WHERE owner_uid = ? AND client_id = ?"
  ).get(uid, clientId) as { last_sync_timestamp: string; vector_clock: string } | undefined;
  if (!row) return null;
  let vectorClock: Record<string, number> = {};
  try { vectorClock = normalizeVectorClock(JSON.parse(row.vector_clock)) ?? {}; } catch { /* legacy data */ }
  return { clientId, lastSyncTimestamp: row.last_sync_timestamp, vectorClock,
    pendingOperations: [], acknowledgedOperations: new Set() };
}

function saveSyncState(uid: string, state: SyncState): void {
  const db = getDB().raw;
  db.transaction(() => {
    const current = getSyncState(uid, state.clientId);
    if (current) {
      state.vectorClock = mergeVectorClocks(current.vectorClock, state.vectorClock);
      if (current.lastSyncTimestamp > state.lastSyncTimestamp) state.lastSyncTimestamp = current.lastSyncTimestamp;
    }
    db.prepare(`
      INSERT INTO sync_client_state(owner_uid, client_id, last_sync_timestamp, vector_clock)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_uid, client_id) DO UPDATE SET
        last_sync_timestamp = excluded.last_sync_timestamp, vector_clock = excluded.vector_clock
    `).run(uid, state.clientId, state.lastSyncTimestamp, JSON.stringify(state.vectorClock));
  }).immediate();
}

function getOrCreateSyncState(uid: string, clientId: string): SyncState {
  return getSyncState(uid, clientId) ?? {
    clientId, lastSyncTimestamp: nowIso(), vectorClock: { [clientId]: 0 },
    pendingOperations: [], acknowledgedOperations: new Set(),
  };
}

// Strict per-entity schema allow-list. Never allow arbitrary SQL columns or
// privilege-bearing fields (plan_tier, premium_status, moderation_status, etc.).
const SYNC_ENTITY_CONFIG: Record<string, {
  table: string;
  primaryKey: string;
  ownerColumn: string;
  writableColumns: ReadonlySet<string>;
  allowCreate: boolean;
}> = {
  profile: {
    table: "profiles",
    primaryKey: "uid",
    ownerColumn: "uid",
    writableColumns: new Set(["full_name", "bio", "city", "location", "occupation", "education", "interests", "languages", "favorites", "incognito", "updated_at"]),
    allowCreate: true,
  },
  settings: {
    table: "user_settings",
    primaryKey: "uid",
    ownerColumn: "uid",
    writableColumns: new Set(["theme", "locale", "timezone", "notifications_enabled", "email_notifications", "push_notifications", "updated_at"]),
    allowCreate: true,
  },
  notification: {
    table: "notifications",
    primaryKey: "id",
    ownerColumn: "uid",
    writableColumns: new Set(["read_at", "seen_at", "archived_at"]),
    allowCreate: false,
  },
};

function isSafeColumn(tableConfig: { writableColumns: ReadonlySet<string> }, col: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(col) && tableConfig.writableColumns.has(col);
}

function validPayload(op: SyncOperation): boolean {
  const cfg = SYNC_ENTITY_CONFIG[op.entityType];
  if (!cfg || Buffer.byteLength(JSON.stringify(op.payload), "utf8") > 65_536) return false;
  const entries = Object.entries(op.payload);
  if (op.operation !== "delete" && entries.length === 0) return false;
  for (const [key, value] of entries) {
    if (!isSafeColumn(cfg, key) || key === "updated_at") return false;
    if (value === null) continue;
    if (["interests", "languages", "favorites"].includes(key)) {
      if (!Array.isArray(value) || value.length > 200 ||
          !value.every((item) => typeof item === "string" && item.length <= 256)) return false;
    } else if (["incognito", "notifications_enabled", "email_notifications", "push_notifications"].includes(key)) {
      if (value !== true && value !== false && value !== 0 && value !== 1) return false;
    } else if (typeof value !== "string" || value.length > 8192) {
      return false;
    }
  }
  return true;
}

function operationKey(ownerUid: string, clientId: string, operationId: string): string {
  return `sync:${crypto.createHash("sha256").update(JSON.stringify([ownerUid, clientId, operationId])).digest("hex")}`;
}

function persistOperation(op: SyncOperation, ownerUid: string): void {
  const db = getDB().raw;
  const scopedClientId = `${ownerUid}:${op.clientId}`;
  db.prepare(`
    INSERT INTO sync_operations
      (id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum, owner_uid, client_operation_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    operationKey(ownerUid, op.clientId, op.id),
    op.entityType,
    op.entityId,
    op.operation,
    JSON.stringify(op.payload),
    JSON.stringify(op.vectorClock),
    scopedClientId,
    op.timestamp,
    op.checksum,
    ownerUid,
    op.id
  );
  const version = db.prepare(`
    SELECT vector_clock FROM sync_entity_versions
    WHERE owner_uid = ? AND entity_type = ? AND entity_id = ?
  `).get(ownerUid, op.entityType, op.entityId) as { vector_clock: string } | undefined;
  let previous: Record<string, number> = {};
  try { previous = normalizeVectorClock(JSON.parse(version?.vector_clock ?? "{}")) ?? {}; } catch { /* legacy data */ }
  const clock = mergeVectorClocks(previous, op.vectorClock);
  db.prepare(`
    INSERT INTO sync_entity_versions(owner_uid, entity_type, entity_id, vector_clock)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(owner_uid, entity_type, entity_id) DO UPDATE SET vector_clock = excluded.vector_clock
  `).run(ownerUid, op.entityType, op.entityId, JSON.stringify(clock));
}

type StoredOperation = {
  id: string; client_operation_id: string | null; entity_type: string; entity_id: string;
  operation: SyncOperationType; payload: string; vector_clock: string;
  client_id: string; timestamp: string; checksum: string;
};

function storedToOperation(row: StoredOperation, uid: string): SyncOperation {
  let payload: Record<string, unknown> = {};
  let vectorClock: Record<string, number> = {};
  try { payload = JSON.parse(row.payload || "{}"); } catch { /* legacy data */ }
  try { vectorClock = normalizeVectorClock(JSON.parse(row.vector_clock || "{}")) ?? {}; } catch { /* legacy data */ }
  const prefix = `${uid}:`;
  return {
    id: row.client_operation_id ?? row.id, entityType: row.entity_type,
    entityId: row.entity_id, operation: row.operation, payload, vectorClock,
    clientId: row.client_id.startsWith(prefix) ? row.client_id.slice(prefix.length) : row.client_id,
    timestamp: row.timestamp, checksum: row.checksum || computeChecksum(payload),
  };
}

function existingOperation(uid: string, op: SyncOperation): StoredOperation | undefined {
  return getDB().raw.prepare("SELECT * FROM sync_operations WHERE id = ? AND owner_uid = ?")
    .get(operationKey(uid, op.clientId, op.id), uid) as StoredOperation | undefined;
}

function sameOperation(row: StoredOperation, op: SyncOperation): boolean {
  return row.entity_type === op.entityType && row.entity_id === op.entityId &&
    row.operation === op.operation && row.checksum === op.checksum &&
    row.payload === JSON.stringify(op.payload) && row.vector_clock === JSON.stringify(op.vectorClock) &&
    row.timestamp === op.timestamp;
}

/** Commit the domain mutation and its feed entry together. Retries are safe. */
function commitOperation(op: SyncOperation, uid: string, force = false): boolean {
  const commit = getDB().raw.transaction(() => {
    if (!validPayload(op)) return false;
    const existing = existingOperation(uid, op);
    if (existing) return sameOperation(existing, op);
    const server = latestOperation(uid, op.entityType, op.entityId);
    if (!force && server && shouldKeepServer(server, op)) return false;
    // Reserve one entry for canonical server changes. Dropping clock entries
    // would make an old operation appear current.
    const clockKeys = new Set([...Object.keys(server?.vectorClock ?? {}), ...Object.keys(op.vectorClock), "server"]);
    if (clockKeys.size > VECTOR_CLOCK_MAX_ENTRIES) return false;
    const db = getDB().raw;
    db.prepare("INSERT INTO sync_write_context(owner_uid, entity_type, entity_id) VALUES (?, ?, ?)")
      .run(uid, op.entityType, op.entityId);
    let applied: boolean;
    try {
      applied = applyOperationToDatabase(op, uid);
    } finally {
      db.prepare("DELETE FROM sync_write_context WHERE owner_uid = ? AND entity_type = ? AND entity_id = ?")
        .run(uid, op.entityType, op.entityId);
    }
    if (!applied) return false;
    persistOperation(op, uid);
    return true;
  });
  try { return commit.immediate(); }
  catch (error) {
    console.error("Could not commit sync operation:", error instanceof Error ? error.name : "unknown");
    return false;
  }
}

function latestOperation(uid: string, entityType: string, entityId: string): SyncOperation | null {
  const row = getDB().raw.prepare(`
    SELECT o.* FROM sync_operation_feed f JOIN sync_operations o ON o.id = f.operation_key
    WHERE f.owner_uid = ? AND o.entity_type = ? AND o.entity_id = ?
    ORDER BY f.sequence DESC LIMIT 1
  `).get(uid, entityType, entityId) as StoredOperation | undefined;
  if (!row) return null;
  const operation = storedToOperation(row, uid);
  const version = getDB().raw.prepare(`
    SELECT vector_clock FROM sync_entity_versions
    WHERE owner_uid = ? AND entity_type = ? AND entity_id = ?
  `).get(uid, entityType, entityId) as { vector_clock: string } | undefined;
  if (version) {
    try { operation.vectorClock = normalizeVectorClock(JSON.parse(version.vector_clock)) ?? operation.vectorClock; } catch { /* legacy data */ }
  }
  return operation;
}

function applyOperationToDatabase(op: SyncOperation, actorUid: string): boolean {
  const db = getDB().raw;
  const cfg = SYNC_ENTITY_CONFIG[op.entityType];
  if (!cfg) {
    console.warn(`Unsupported or read-only entity type for sync: ${op.entityType}`);
    return false;
  }

  // Enforce strict owner scoping: callers may only mutate their own records.
  if (cfg.ownerColumn === cfg.primaryKey && op.entityId !== actorUid) {
    return false;
  }

  const rawPayload = op.payload && typeof op.payload === "object" && !Array.isArray(op.payload) ? op.payload : {};
  // updated_at is always server-owned, even though it is part of the entity
  // schema, and JSON booleans are converted to SQLite's integer representation.
  const columns = Object.keys(rawPayload).filter((c) => isSafeColumn(cfg, c) && c !== "updated_at");
  const values = columns.map((c) => {
    const v = rawPayload[c];
    if (v === null || v === undefined) return null;
    if (typeof v === "boolean") return v ? 1 : 0;
    return typeof v === "object" ? JSON.stringify(v) : v;
  });

  try {
    switch (op.operation) {
      case "create":
        if (!cfg.allowCreate || cfg.ownerColumn !== cfg.primaryKey || op.entityId !== actorUid) return false;
        {
          const insertColumns = [cfg.primaryKey, ...columns];
          const insertValues = [op.entityId, ...values];
          if (cfg.writableColumns.has("updated_at")) {
            insertColumns.push("updated_at");
            insertValues.push(nowIso());
          }
          const updateColumns = insertColumns.filter((column) => column !== cfg.primaryKey);
          const conflictAction = updateColumns.length > 0
            ? `DO UPDATE SET ${updateColumns.map((column) => `${column} = excluded.${column}`).join(", ")}`
            : "DO NOTHING";
          const res = db.prepare(
            `INSERT INTO ${cfg.table} (${insertColumns.join(", ")}) VALUES (${insertColumns.map(() => "?").join(", ")}) ON CONFLICT(${cfg.primaryKey}) ${conflictAction}`
          ).run(...insertValues);
          return res.changes > 0;
        }
      case "update":
      case "patch": {
        if (columns.length === 0 && !cfg.writableColumns.has("updated_at")) return false;
        // Verify ownership before mutating non-PK-owned entities (e.g. notifications).
        if (cfg.ownerColumn !== cfg.primaryKey) {
          const owned = db.prepare(`SELECT 1 FROM ${cfg.table} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`)
            .get(op.entityId, actorUid);
          if (!owned) return false;
        }
        const sets = columns.map((c) => `${c} = ?`);
        if (cfg.writableColumns.has("updated_at")) {
          sets.push("updated_at = ?");
          values.push(nowIso());
        }
        const res = db.prepare(
          `UPDATE ${cfg.table} SET ${sets.join(", ")} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`
        ).run(...values, op.entityId, actorUid);
        return res.changes > 0;
      }
      case "delete": {
        // Prevent account/profile deletion through generic sync; use /api/account/delete.
        if (op.entityType === "profile") return false;
        const res = db.prepare(
          `DELETE FROM ${cfg.table} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`
        ).run(op.entityId, actorUid);
        return res.changes > 0;
      }
      default:
        return false;
    }
  } catch (error) {
    console.error(`Failed to apply sync operation ${op.id}:`, error);
    return false;
  }
}

async function fetchOperationsSince(
  ownerUid: string,
  clientId: string,
  sinceTimestamp: string,
  entityTypes?: string[]
): Promise<SyncOperation[]> {
  const db = getDB();
  const scopedClientId = `${ownerUid}:${clientId}`;
  let sql = `
    SELECT id, client_operation_id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum
    FROM sync_operations
    WHERE timestamp > ? AND owner_uid = ? AND client_id != ?
  `;
  const params: unknown[] = [sinceTimestamp, ownerUid, scopedClientId];

  if (entityTypes && entityTypes.length > 0) {
    const safeTypes = entityTypes.filter((t) => Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, t));
    if (safeTypes.length === 0) return [];
    sql += ` AND entity_type IN (${safeTypes.map(() => "?").join(", ")})`;
    params.push(...safeTypes);
  }

  sql += ` ORDER BY timestamp ASC LIMIT 500`;

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => {
    const storedClient = String(row.client_id || "");
    const strippedClient = storedClient.startsWith(`${ownerUid}:`) ? storedClient.slice(ownerUid.length + 1) : storedClient;
    let payload: Record<string, unknown> = {};
    let vectorClock: Record<string, number> = {};
    try { payload = JSON.parse(String(row.payload || "{}")); } catch { /* ignore */ }
    try { vectorClock = JSON.parse(String(row.vector_clock || "{}")); } catch { /* ignore */ }
    return {
      id: String(row.client_operation_id ?? row.id),
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      operation: row.operation as SyncOperationType,
      payload,
      vectorClock,
      clientId: strippedClient,
      timestamp: String(row.timestamp),
      checksum: String(row.checksum),
    };
  });
}

function parseFeedCursor(value: unknown): number | null {
  if (value === undefined || value === null) return 0;
  if (typeof value !== "string" || !/^\d{1,16}$/.test(value)) return null;
  const sequence = Number(value);
  return Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : null;
}

function fetchOperationPage(uid: string, clientId: string, sequence: number, types?: string[]) {
  let sql = `
    SELECT o.*, f.sequence FROM sync_operation_feed f
    JOIN sync_operations o ON o.id = f.operation_key
    WHERE f.owner_uid = ? AND f.sequence > ? AND o.client_id != ?
  `;
  const params: unknown[] = [uid, sequence, `${uid}:${clientId}`];
  if (types?.length) {
    const safe = [...new Set(types)].filter((t) => Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, t));
    if (!safe.length) return { operations: [], cursor: String(sequence), hasMore: false };
    sql += ` AND o.entity_type IN (${safe.map(() => "?").join(", ")})`;
    params.push(...safe);
  }
  sql += " ORDER BY f.sequence ASC LIMIT 501";
  const rows = getDB().raw.prepare(sql).all(...params) as Array<StoredOperation & { sequence: number }>;
  const page = rows.slice(0, 500);
  return { operations: page.map((row) => storedToOperation(row, uid)),
    cursor: String(page[page.length - 1]?.sequence ?? sequence), hasMore: rows.length > 500 };
}

function latestFeedCursor(uid: string, types?: string[]): string {
  let sql = `SELECT COALESCE(MAX(f.sequence), 0) AS sequence FROM sync_operation_feed f
    JOIN sync_operations o ON o.id = f.operation_key WHERE f.owner_uid = ?`;
  const params: unknown[] = [uid];
  if (types?.length) {
    const safe = [...new Set(types)].filter((t) => Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, t));
    if (!safe.length) return "0";
    sql += ` AND o.entity_type IN (${safe.map(() => "?").join(", ")})`;
    params.push(...safe);
  }
  const row = getDB().raw.prepare(sql).get(...params) as { sequence: number };
  return String(row.sequence);
}

// Main sync handler
export async function handleCrossPlatformSync(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const method = c.req.method;
  const url = new URL(c.req.url);
  const origin = c.req.header("origin");

  if (method === "POST") {
    // Client pushes operations to server
    const body = await c.req.json().catch(() => null) as {
      clientId?: string;
      operations?: unknown[];
      vectorClock?: unknown;
      entityTypes?: unknown;
      cursor?: unknown;
    } | null;

    if (!body || typeof body.clientId !== "string" || !Array.isArray(body.operations)) {
      return err("Invalid sync request", 400, origin);
    }
    if (body.operations.length > MAX_PENDING_OPERATIONS) {
      return err(`At most ${MAX_PENDING_OPERATIONS} operations are allowed per request`, 400, origin);
    }

    const clientId = body.clientId.trim();
    if (!clientId || clientId === "server" || clientId.length > 128) return err("Invalid clientId", 400, origin);
    const cursor = parseFeedCursor(body.cursor);
    if (cursor === null) return err("Invalid sync cursor", 400, origin);
    const clientVectorClock = normalizeVectorClock(body.vectorClock);
    if (!clientVectorClock) return err("Invalid vector clock", 400, origin);
    if (body.entityTypes !== undefined && (!Array.isArray(body.entityTypes) ||
        body.entityTypes.length > Object.keys(SYNC_ENTITY_CONFIG).length ||
        body.entityTypes.some((value) => typeof value !== "string" ||
          !Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, value)))) {
      return err("Invalid entity types", 400, origin);
    }
    const entityTypes = Array.isArray(body.entityTypes)
      ? [...new Set(body.entityTypes as string[])].slice(0, Object.keys(SYNC_ENTITY_CONFIG).length)
      : undefined;
    const clientOps = body.operations;

    // Rate limiting
    const rl = await checkRateLimit(getDB(), `sync:${auth.uid}`, 100, 60_000);
    if (!rl.allowed) return err("Sync rate limit exceeded", 429, origin);

    const state = getOrCreateSyncState(auth.uid, clientId);
    state.vectorClock = mergeVectorClocks(state.vectorClock, clientVectorClock);

    const results: Array<{ id: string; status: "applied" | "conflict" | "error"; serverOp?: SyncOperation }> = [];
    const serverOpsToSend: SyncOperation[] = [];

    for (const rawClientOp of clientOps) {
      if (!isRecord(rawClientOp)) {
        results.push({ id: "unknown", status: "error" });
        continue;
      }
      const clientOp = rawClientOp as Partial<SyncOperation>;
      const validId = typeof clientOp.id === "string" && clientOp.id.length > 0 && clientOp.id.length <= 128;
      const resultId = validId ? clientOp.id : "unknown";
      const vectorClock = normalizeVectorClock(clientOp.vectorClock);
      const validEntityType = typeof clientOp.entityType === "string" && Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, clientOp.entityType);
      const validEntityId = typeof clientOp.entityId === "string" && clientOp.entityId.length > 0 && clientOp.entityId.length <= 256;
      const validOperation = clientOp.operation === "create" || clientOp.operation === "update" || clientOp.operation === "delete" || clientOp.operation === "patch";
      const validTimestamp = typeof clientOp.timestamp === "string" && Number.isFinite(Date.parse(clientOp.timestamp)) &&
        Date.parse(clientOp.timestamp) <= Date.now() + 5 * 60_000;
      const validPayload = clientOp.operation === "delete" || isRecord(clientOp.payload);
      if (!validId || !validEntityType || !validEntityId || !validOperation || !vectorClock ||
          !(vectorClock[clientId] > 0) || !validTimestamp || !validPayload || typeof clientOp.checksum !== "string") {
        results.push({ id: resultId, status: "error" });
        continue;
      }

      // Bind operation clientId to caller's validated clientId
      const scopedOp: SyncOperation = {
        id: clientOp.id,
        entityType: clientOp.entityType,
        entityId: clientOp.entityId,
        operation: clientOp.operation,
        payload: isRecord(clientOp.payload) ? clientOp.payload : {},
        vectorClock,
        clientId,
        timestamp: clientOp.timestamp,
        checksum: clientOp.checksum,
      };

      // Verify checksum
      const expectedChecksum = computeChecksum(scopedOp.payload || {});
      if (scopedOp.checksum !== expectedChecksum) {
        results.push({ id: scopedOp.id, status: "error" });
        continue;
      }

      const existing = existingOperation(auth.uid, scopedOp);
      if (existing) {
        results.push({ id: scopedOp.id, status: sameOperation(existing, scopedOp) ? "applied" : "error" });
        continue;
      }
      const serverOp = latestOperation(auth.uid, scopedOp.entityType, scopedOp.entityId);
      if ((scopedOp.vectorClock.server ?? 0) > (serverOp?.vectorClock.server ?? 0)) {
        results.push({ id: scopedOp.id, status: "error" });
        continue;
      }
      if (serverOp && shouldKeepServer(serverOp, scopedOp)) {
        results.push({ id: scopedOp.id, status: "conflict", serverOp });
        serverOpsToSend.push(serverOp);
        continue;
      }
      const applied = commitOperation(scopedOp, auth.uid);
      if (applied) state.vectorClock = mergeVectorClocks(state.vectorClock, scopedOp.vectorClock);
      results.push({ id: scopedOp.id, status: applied ? "applied" : "error" });
    }

    const page = fetchOperationPage(auth.uid, clientId, cursor, entityTypes);
    state.lastSyncTimestamp = nowIso();
    saveSyncState(auth.uid, state);

    return json(c, {
      results,
      serverOperations: serverOpsToSend,
      newOperations: page.operations,
      nextCursor: page.cursor,
      hasMore: page.hasMore,
      vectorClock: state.vectorClock,
      serverTimestamp: nowIso(),
    }, 200);
  }

  if (method === "GET") {
    // Client pulls operations for this authenticated member only
    const clientId = (url.searchParams.get("clientId") || generateClientId()).trim();
    if (!clientId || clientId === "server" || clientId.length > 128) return err("Invalid clientId", 400, origin);
    const since = url.searchParams.get("since");
    const rawCursor = url.searchParams.get("cursor");
    const cursor = rawCursor === "latest" ? 0 : parseFeedCursor(rawCursor);
    if (cursor === null || (since !== null && (url.searchParams.has("cursor") ||
        since.length > 64 || !Number.isFinite(Date.parse(since))))) return err("Invalid sync cursor", 400, origin);
    const entityTypes = url.searchParams.get("entityTypes")?.split(",").map((s) => s.trim()).filter(Boolean);
    if (entityTypes && (entityTypes.length > Object.keys(SYNC_ENTITY_CONFIG).length ||
        entityTypes.some((type) => !Object.prototype.hasOwnProperty.call(SYNC_ENTITY_CONFIG, type)))) {
      return err("Invalid entity types", 400, origin);
    }
    if (rawCursor === "latest") {
      return json(c, { operations: [], nextCursor: latestFeedCursor(auth.uid, entityTypes),
        hasMore: false, vectorClock: {}, serverTimestamp: nowIso() }, 200);
    }

    const state = getOrCreateSyncState(auth.uid, clientId);
    const page = since !== null ? null : fetchOperationPage(auth.uid, clientId, cursor, entityTypes);
    const newOps = page?.operations ?? await fetchOperationsSince(auth.uid, clientId, since!, entityTypes);
    state.lastSyncTimestamp = nowIso();
    saveSyncState(auth.uid, state);

    return json(c, {
      operations: newOps,
      ...(page ? { nextCursor: page.cursor, hasMore: page.hasMore } : {}),
      vectorClock: state.vectorClock,
      serverTimestamp: nowIso(),
    }, 200);
  }

  return err("Method not allowed", 405, origin);
}

// Register sync routes
export function registerCrossPlatformSyncRoutes(app: any): void {
  app.post("/api/sync", handleCrossPlatformSync);
  app.get("/api/sync", handleCrossPlatformSync);
  app.get("/api/sync/status", handleSyncStatus);
  app.post("/api/sync/conflict", handleSyncConflict);

  // Sync status & polling stream guidance
  app.get("/api/sync/stream", async (c: Ctx) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);

    return c.json({
      mode: "polling",
      endpoint: "/api/sync",
      offlineEndpoint: "/api/sync/offline/delta",
      recommendedIntervalMs: 15_000,
    });
  });
}

// Helper to merge vector clocks (fixed function name)
function mergeVectorClock(
  clockA: Record<string, number>,
  clockB: Record<string, number>
): Record<string, number> {
  return mergeVectorClocks(clockA, clockB);
}

// Sync status endpoint
export async function handleSyncStatus(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const clientId = c.req.query("clientId");
  if (!clientId || clientId.length > 128) return err("Valid clientId required", 400);

  const state = getSyncState(auth.uid, clientId);
  if (!state) return err("Sync state not found", 404);

  return json(c, {
    clientId,
    lastSync: state.lastSyncTimestamp,
    pendingCount: state.pendingOperations.length,
    acknowledgedCount: state.acknowledgedOperations.size,
    vectorClock: state.vectorClock,
  });
}

// Conflict resolution endpoint
export async function handleSyncConflict(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const body = await c.req.json().catch(() => null) as {
    conflictId?: unknown;
    clientId?: unknown;
    resolution: "client" | "server" | "merge";
    mergedPayload?: unknown;
  } | null;

  if (!body || typeof body.conflictId !== "string" || !body.conflictId || body.conflictId.length > 128 ||
      (body.clientId !== undefined && (typeof body.clientId !== "string" || !body.clientId || body.clientId.length > 128)) ||
      !["client", "server", "merge"].includes(body.resolution)) {
    return err("Invalid conflict resolution request", 400);
  }

  const db = getDB();
  const matches = await db.prepare(`
    SELECT * FROM sync_operations
    WHERE (client_operation_id = ? OR id = ?)
      AND owner_uid = ?
      AND (? IS NULL OR client_id = ?)
    LIMIT 2
  `).bind(body.conflictId, body.conflictId, auth.uid,
    body.clientId ?? null, body.clientId ? `${auth.uid}:${body.clientId}` : null)
    .all<StoredOperation>();
  if (!matches.results.length) return err("Conflict operation not found", 404);
  if (matches.results.length > 1) return err("Specify the originating clientId", 409);
  const row = matches.results[0];

  if (row && (body.resolution === "client" || body.resolution === "merge")) {
    let storedPayload: Record<string, unknown> = {};
    try { storedPayload = JSON.parse(String(row.payload || "{}")); } catch { /* ignore */ }
    const nextPayload = body.resolution === "merge" && isRecord(body.mergedPayload)
      ? { ...storedPayload, ...body.mergedPayload }
      : storedPayload;
    const op: SyncOperation = {
      id: generateOperationId(),
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      operation: "update",
      payload: nextPayload,
      vectorClock: (() => { try { return JSON.parse(String(row.vector_clock || "{}")); } catch { return {}; } })(),
      clientId: String(row.client_id).replace(`${auth.uid}:`, ""),
      timestamp: nowIso(),
      checksum: computeChecksum(nextPayload),
    };
    const applied = commitOperation(op, auth.uid, true);
    if (!applied) return err("Conflict resolution could not be applied", 400);
  }

  return json(c, { ok: true, conflictId: body.conflictId, resolution: body.resolution });
}

// Export types for client SDKs
export type {
  SyncOperation,
  SyncState,
  EntityVersion,
  SyncOperationType,
};
