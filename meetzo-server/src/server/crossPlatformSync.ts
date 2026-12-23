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

// In-memory sync state per client (in production, use Redis/distributed cache)
const clientSyncStates = new Map<string, SyncState>();
let lastCleanupAtMs = 0;
const entityVersions = new Map<string, EntityVersion>();

const MAX_PENDING_OPERATIONS = 1000;
const SYNC_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const VECTOR_CLOCK_MAX_ENTRIES = 100;
const MAX_SYNC_STATES = 5000;
const MAX_ENTITY_VERSIONS = 20_000;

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
  const merged = { ...clockA };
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

  const normalized: Record<string, number> = {};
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

function isConcurrent(clockA: Record<string, number>, clockB: Record<string, number>): boolean {
  let aDominates = true;
  let bDominates = true;
  const allKeys = new Set([...Object.keys(clockA), ...Object.keys(clockB)]);
  for (const key of allKeys) {
    const a = clockA[key] || 0;
    const b = clockB[key] || 0;
    if (a < b) aDominates = false;
    if (b < a) bDominates = false;
  }
  return !aDominates && !bDominates;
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

async function getOrCreateSyncState(clientId: string): Promise<SyncState> {
  let state = clientSyncStates.get(clientId);
  if (!state) {
    if (clientSyncStates.size >= MAX_SYNC_STATES) {
      const oldestKey = clientSyncStates.keys().next().value;
      if (oldestKey !== undefined) clientSyncStates.delete(oldestKey);
    }
    state = {
      clientId,
      lastSyncTimestamp: nowIso(),
      vectorClock: { [clientId]: 0 },
      pendingOperations: [],
      acknowledgedOperations: new Set(),
    };
  } else {
    // Keep active clients warm and let inactive states age out.
    clientSyncStates.delete(clientId);
  }
  clientSyncStates.set(clientId, state);
  return state;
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

async function persistOperation(op: SyncOperation, ownerUid: string): Promise<void> {
  const db = getDB();
  const scopedClientId = `${ownerUid}:${op.clientId}`;
  await db.prepare(`
    INSERT INTO sync_operations (id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      entity_type=excluded.entity_type,
      entity_id=excluded.entity_id,
      operation=excluded.operation,
      payload=excluded.payload,
      vector_clock=excluded.vector_clock,
      client_id=excluded.client_id,
      timestamp=excluded.timestamp,
      checksum=excluded.checksum
  `).bind(
    op.id,
    op.entityType,
    op.entityId,
    op.operation,
    JSON.stringify(op.payload),
    JSON.stringify(op.vectorClock),
    scopedClientId,
    op.timestamp,
    op.checksum
  ).run();

  // Update entity version
  const versionKey = `${ownerUid}:${op.entityType}:${op.entityId}`;
  const existing = entityVersions.get(versionKey);
  const newVersion = (existing?.version || 0) + 1;
  const newClock = mergeVectorClocks(existing?.vectorClock || {}, op.vectorClock);
  newClock[op.clientId] = (newClock[op.clientId] || 0) + 1;

  if (!existing && entityVersions.size >= MAX_ENTITY_VERSIONS) {
    const oldestKey = entityVersions.keys().next().value;
    if (oldestKey !== undefined) entityVersions.delete(oldestKey);
  }
  entityVersions.set(versionKey, {
    entityType: op.entityType,
    entityId: op.entityId,
    version: newVersion,
    vectorClock: newClock,
    lastModified: op.timestamp,
    checksum: op.checksum,
  });
}

async function applyOperationToDatabase(op: SyncOperation, actorUid: string): Promise<boolean> {
  const db = getDB();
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
          const res = await db.prepare(
            `INSERT INTO ${cfg.table} (${insertColumns.join(", ")}) VALUES (${insertColumns.map(() => "?").join(", ")}) ON CONFLICT(${cfg.primaryKey}) ${conflictAction}`
          ).bind(...insertValues).run();
          return Number(res.meta?.changes ?? 0) > 0;
        }
      case "update":
      case "patch": {
        if (columns.length === 0 && !cfg.writableColumns.has("updated_at")) return false;
        // Verify ownership before mutating non-PK-owned entities (e.g. notifications).
        if (cfg.ownerColumn !== cfg.primaryKey) {
          const owned = await db.prepare(`SELECT 1 FROM ${cfg.table} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`)
            .bind(op.entityId, actorUid).first();
          if (!owned) return false;
        }
        const sets = columns.map((c) => `${c} = ?`);
        if (cfg.writableColumns.has("updated_at")) {
          sets.push("updated_at = ?");
          values.push(nowIso());
        }
        const res = await db.prepare(
          `UPDATE ${cfg.table} SET ${sets.join(", ")} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`
        ).bind(...values, op.entityId, actorUid).run();
        return Number(res.meta?.changes ?? 0) > 0;
      }
      case "delete": {
        // Prevent account/profile deletion through generic sync; use /api/account/delete.
        if (op.entityType === "profile") return false;
        const res = await db.prepare(
          `DELETE FROM ${cfg.table} WHERE ${cfg.primaryKey} = ? AND ${cfg.ownerColumn} = ?`
        ).bind(op.entityId, actorUid).run();
        return Number(res.meta?.changes ?? 0) > 0;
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
  const ownerPrefix = `${ownerUid}:`;
  const scopedClientId = `${ownerUid}:${clientId}`;
  let sql = `
    SELECT id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum
    FROM sync_operations
    WHERE timestamp > ? AND substr(client_id, 1, length(?)) = ? AND client_id != ?
  `;
  const params: unknown[] = [sinceTimestamp, ownerPrefix, ownerPrefix, scopedClientId];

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
      id: String(row.id),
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

async function cleanupOldOperations(): Promise<void> {
  const db = getDB();
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare("DELETE FROM sync_operations WHERE timestamp < ?").bind(cutoff).run();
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
    } | null;

    if (!body || typeof body.clientId !== "string" || !Array.isArray(body.operations)) {
      return err("Invalid sync request", 400, origin);
    }

    const clientId = body.clientId.trim();
    if (!clientId || clientId.length > 128) return err("Invalid clientId", 400, origin);
    const clientVectorClock = normalizeVectorClock(body.vectorClock);
    if (!clientVectorClock) return err("Invalid vector clock", 400, origin);
    if (body.entityTypes !== undefined && (!Array.isArray(body.entityTypes) || body.entityTypes.some((value) => typeof value !== "string"))) {
      return err("Invalid entity types", 400, origin);
    }
    const entityTypes = Array.isArray(body.entityTypes)
      ? [...new Set(body.entityTypes as string[])].slice(0, Object.keys(SYNC_ENTITY_CONFIG).length)
      : undefined;
    const clientOps = body.operations.slice(0, MAX_PENDING_OPERATIONS);

    // Rate limiting
    const rl = await checkRateLimit(getDB(), `sync:${auth.uid}`, 100, 60_000);
    if (!rl.allowed) return err("Sync rate limit exceeded", 429, origin);

    const state = await getOrCreateSyncState(`${auth.uid}:${clientId}`);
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
      const validTimestamp = typeof clientOp.timestamp === "string" && Number.isFinite(Date.parse(clientOp.timestamp));
      const validPayload = clientOp.operation === "delete" || isRecord(clientOp.payload);
      if (!validId || !validEntityType || !validEntityId || !validOperation || !vectorClock || !validTimestamp || !validPayload || typeof clientOp.checksum !== "string") {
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

      // Check for conflicts (scoped per authenticated owner)
      const versionKey = `${auth.uid}:${scopedOp.entityType}:${scopedOp.entityId}`;
      const serverVersion = entityVersions.get(versionKey);

      if (serverVersion && isConcurrent(serverVersion.vectorClock, scopedOp.vectorClock || {})) {
        // Fetch latest server payload for conflict resolution
        const ownerPrefix = `${auth.uid}:`;
        const latestRow = await getDB().prepare(
          `SELECT payload FROM sync_operations WHERE entity_type = ? AND entity_id = ? AND substr(client_id, 1, length(?)) = ? ORDER BY timestamp DESC LIMIT 1`
        ).bind(scopedOp.entityType, scopedOp.entityId, ownerPrefix, ownerPrefix).first<{ payload: string }>().catch(() => null);
        let serverPayload: Record<string, unknown> = {};
        try { serverPayload = latestRow?.payload ? JSON.parse(latestRow.payload) : {}; } catch { /* ignore */ }

        const serverOp: SyncOperation = {
          id: generateOperationId(),
          entityType: scopedOp.entityType,
          entityId: scopedOp.entityId,
          operation: "update",
          payload: serverPayload,
          vectorClock: serverVersion.vectorClock,
          clientId: "server",
          timestamp: serverVersion.lastModified,
          checksum: serverVersion.checksum,
        };

        const resolved = resolveConflict(serverOp, scopedOp);
        if (resolved.id === serverOp.id) {
          results.push({ id: scopedOp.id, status: "conflict", serverOp: resolved });
          serverOpsToSend.push(resolved);
        } else {
          const applied = await applyOperationToDatabase(scopedOp, auth.uid);
          if (applied) {
            await persistOperation(scopedOp, auth.uid);
            state.vectorClock = mergeVectorClock(state.vectorClock, scopedOp.vectorClock || {});
            results.push({ id: scopedOp.id, status: "applied" });
          } else {
            results.push({ id: scopedOp.id, status: "error" });
          }
        }
      } else {
        const applied = await applyOperationToDatabase(scopedOp, auth.uid);
        if (applied) {
          await persistOperation(scopedOp, auth.uid);
          state.vectorClock = mergeVectorClock(state.vectorClock, scopedOp.vectorClock || {});
          results.push({ id: scopedOp.id, status: "applied" });
        } else {
          results.push({ id: scopedOp.id, status: "error" });
        }
      }
    }

    // Fetch new operations from this member's other devices only
    const sinceTimestamp = state.lastSyncTimestamp;
    const newOps = await fetchOperationsSince(auth.uid, clientId, sinceTimestamp, entityTypes);
    state.lastSyncTimestamp = nowIso();

    // Cleanup old operations at most once per hour
    if (Date.now() - lastCleanupAtMs >= 3_600_000) {
      lastCleanupAtMs = Date.now();
      void cleanupOldOperations();
    }

    return json(c, {
      results,
      serverOperations: serverOpsToSend,
      newOperations: newOps,
      vectorClock: state.vectorClock,
      serverTimestamp: nowIso(),
    }, 200);
  }

  if (method === "GET") {
    // Client pulls operations for this authenticated member only
    const clientId = (url.searchParams.get("clientId") || generateClientId()).trim();
    if (!clientId || clientId.length > 128) return err("Invalid clientId", 400, origin);
    const since = url.searchParams.get("since") || new Date(Date.now() - SYNC_WINDOW_MS).toISOString();
    if (since.length > 64 || !Number.isFinite(Date.parse(since))) return err("Invalid sync cursor", 400, origin);
    const entityTypes = url.searchParams.get("entityTypes")?.split(",").map((s) => s.trim()).filter(Boolean);
    if (entityTypes && entityTypes.length > Object.keys(SYNC_ENTITY_CONFIG).length) {
      return err("Too many entity types", 400, origin);
    }

    const state = await getOrCreateSyncState(`${auth.uid}:${clientId}`);
    const newOps = await fetchOperationsSince(auth.uid, clientId, since, entityTypes);
    state.lastSyncTimestamp = nowIso();

    return json(c, {
      operations: newOps,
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

  const state = clientSyncStates.get(`${auth.uid}:${clientId}`);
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
    resolution: "client" | "server" | "merge";
    mergedPayload?: unknown;
  } | null;

  if (!body || typeof body.conflictId !== "string" || !body.conflictId || body.conflictId.length > 128 || !["client", "server", "merge"].includes(body.resolution)) {
    return err("Invalid conflict resolution request", 400);
  }

  const db = getDB();
  const ownerPrefix = `${auth.uid}:`;
  const row = await db.prepare(
    "SELECT id, entity_type, entity_id, payload, vector_clock, client_id, timestamp FROM sync_operations WHERE id = ? AND substr(client_id, 1, length(?)) = ?"
  ).bind(body.conflictId, ownerPrefix, ownerPrefix).first<Record<string, unknown>>();
  if (!row && !(await isAdminUser(auth.uid))) {
    return err("Conflict operation not found", 404);
  }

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
    const applied = await applyOperationToDatabase(op, auth.uid);
    if (!applied) return err("Conflict resolution could not be applied", 400);
    await persistOperation(op, auth.uid);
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
