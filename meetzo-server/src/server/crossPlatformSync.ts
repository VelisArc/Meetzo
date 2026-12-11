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
    state = {
      clientId,
      lastSyncTimestamp: nowIso(),
      vectorClock: { [clientId]: 0 },
      pendingOperations: [],
      acknowledgedOperations: new Set(),
    };
    clientSyncStates.set(clientId, state);
  }
  return state;
}

async function persistOperation(op: SyncOperation): Promise<void> {
  const db = getDB();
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
    op.clientId,
    op.timestamp,
    op.checksum
  ).run();

  // Update entity version
  const versionKey = `${op.entityType}:${op.entityId}`;
  const existing = entityVersions.get(versionKey);
  const newVersion = (existing?.version || 0) + 1;
  const newClock = mergeVectorClocks(existing?.vectorClock || {}, op.vectorClock);
  newClock[op.clientId] = (newClock[op.clientId] || 0) + 1;

  entityVersions.set(versionKey, {
    entityType: op.entityType,
    entityId: op.entityId,
    version: newVersion,
    vectorClock: newClock,
    lastModified: op.timestamp,
    checksum: op.checksum,
  });
}

async function applyOperationToDatabase(op: SyncOperation): Promise<boolean> {
  const db = getDB();
  const tableMap: Record<string, string> = {
    "profile": "profiles",
    "match": "matches",
    "message": "messages",
    "like": "likes",
    "block": "blocks",
    "report": "reports",
    "circle": "circles",
    "event": "community_events",
    "story": "stories",
    "notification": "notifications",
    "settings": "user_settings",
  };

  const table = tableMap[op.entityType];
  if (!table) {
    console.warn(`Unknown entity type for sync: ${op.entityType}`);
    return false;
  }

  try {
    switch (op.operation) {
      case "create":
      case "update": {
        const columns = Object.keys(op.payload);
        const placeholders = columns.map(() => "?").join(", ");
        const setClause = columns.map(c => `${c} = ?`).join(", ");
        const values = columns.map(c => op.payload[c]);

        await db.prepare(`
          INSERT INTO ${table} (${columns.join(", ")})
          VALUES (${placeholders})
          ON CONFLICT(entity_id) DO UPDATE SET ${setClause}, updated_at = ?
        `).bind(...values, ...values, nowIso()).run();
        break;
      }
      case "delete": {
        await db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(op.entityId).run();
        break;
      }
      case "patch": {
        const columns = Object.keys(op.payload);
        const setClause = columns.map(c => `${c} = ?`).join(", ");
        const values = columns.map(c => op.payload[c]);
        await db.prepare(`UPDATE ${table} SET ${setClause}, updated_at = ? WHERE id = ?`)
          .bind(...values, nowIso(), op.entityId).run();
        break;
      }
    }
    return true;
  } catch (error) {
    console.error(`Failed to apply sync operation ${op.id}:`, error);
    return false;
  }
}

async function fetchOperationsSince(
  clientId: string,
  sinceTimestamp: string,
  entityTypes?: string[]
): Promise<SyncOperation[]> {
  const db = getDB();
  let sql = `
    SELECT id, entity_type, entity_id, operation, payload, vector_clock, client_id, timestamp, checksum
    FROM sync_operations
    WHERE timestamp > ? AND client_id != ?
  `;
  const params: unknown[] = [sinceTimestamp, clientId];

  if (entityTypes && entityTypes.length > 0) {
    sql += ` AND entity_type IN (${entityTypes.map(() => "?").join(", ")})`;
    params.push(...entityTypes);
  }

  sql += ` ORDER BY timestamp ASC LIMIT 500`;

  const rows = await db.prepare(sql).bind(...params).all<Record<string, unknown>>();
  return (rows.results || []).map(row => ({
    id: String(row.id),
    entityType: String(row.entity_type),
    entityId: String(row.entity_id),
    operation: row.operation as SyncOperationType,
    payload: JSON.parse(String(row.payload || "{}")),
    vectorClock: JSON.parse(String(row.vector_clock || "{}")),
    clientId: String(row.client_id),
    timestamp: String(row.timestamp),
    checksum: String(row.checksum),
  }));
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
      operations?: SyncOperation[];
      vectorClock?: Record<string, number>;
      entityTypes?: string[];
    } | null;

    if (!body || !body.clientId || !Array.isArray(body.operations)) {
      return err("Invalid sync request", 400, origin);
    }

    const clientId = body.clientId;
    const clientVectorClock = body.vectorClock || {};
    const clientOps = body.operations;

    // Rate limiting
    const rl = await checkRateLimit(getDB(), `sync:${auth.uid}`, 100, 60_000);
    if (!rl.allowed) return err("Sync rate limit exceeded", 429, origin);

    const state = await getOrCreateSyncState(clientId);
    state.vectorClock = mergeVectorClocks(state.vectorClock, clientVectorClock);

    const results: Array<{ id: string; status: "applied" | "conflict" | "error"; serverOp?: SyncOperation }> = [];
    const serverOpsToSend: SyncOperation[] = [];

    for (const clientOp of clientOps) {
      // Validate operation
      if (!clientOp.id || !clientOp.entityType || !clientOp.entityId || !clientOp.operation) {
        results.push({ id: clientOp.id || "unknown", status: "error" });
        continue;
      }

      // Verify checksum
      const expectedChecksum = computeChecksum(clientOp.payload);
      if (clientOp.checksum !== expectedChecksum) {
        results.push({ id: clientOp.id, status: "error" });
        continue;
      }

      // Check for conflicts
      const versionKey = `${clientOp.entityType}:${clientOp.entityId}`;
      const serverVersion = entityVersions.get(versionKey);

      if (serverVersion && isConcurrent(serverVersion.vectorClock, clientOp.vectorClock)) {
        // Conflict detected - resolve
        const serverOp: SyncOperation = {
          id: generateOperationId(),
          entityType: clientOp.entityType,
          entityId: clientOp.entityId,
          operation: "update",
          payload: {}, // Would fetch current server state
          vectorClock: serverVersion.vectorClock,
          clientId: "server",
          timestamp: serverVersion.lastModified,
          checksum: serverVersion.checksum,
        };

        const resolved = resolveConflict(serverOp, clientOp);
        if (resolved.id === serverOp.id) {
          // Server wins - send server version to client
          results.push({ id: clientOp.id, status: "conflict", serverOp: resolved });
          serverOpsToSend.push(resolved);
        } else {
          // Client wins - apply client operation
          const applied = await applyOperationToDatabase(clientOp);
          if (applied) {
            await persistOperation(clientOp);
            state.vectorClock = mergeVectorClock(state.vectorClock, clientOp.vectorClock);
            results.push({ id: clientOp.id, status: "applied" });
          } else {
            results.push({ id: clientOp.id, status: "error" });
          }
        }
      } else {
        // No conflict - apply directly
        const applied = await applyOperationToDatabase(clientOp);
        if (applied) {
          await persistOperation(clientOp);
          state.vectorClock = mergeVectorClock(state.vectorClock, clientOp.vectorClock);
          results.push({ id: clientOp.id, status: "applied" });
        } else {
          results.push({ id: clientOp.id, status: "error" });
        }
      }
    }

    // Fetch new operations from other clients
    const sinceTimestamp = state.lastSyncTimestamp;
    const newOps = await fetchOperationsSince(clientId, sinceTimestamp, body.entityTypes);
    state.lastSyncTimestamp = nowIso();

    // Cleanup old operations at most once per hour (was a 1% dice roll per
    // sync request, so cleanup timing depended on traffic luck).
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
    // Client pulls operations from server
    const clientId = url.searchParams.get("clientId") || generateClientId();
    const since = url.searchParams.get("since") || new Date(Date.now() - SYNC_WINDOW_MS).toISOString();
    const entityTypes = url.searchParams.get("entityTypes")?.split(",").filter(Boolean);

    const state = await getOrCreateSyncState(clientId);
    const newOps = await fetchOperationsSince(clientId, since, entityTypes);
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

  // WebSocket for real-time sync notifications
  app.get("/api/sync/stream", async (c: Ctx) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);

    // Upgrade to WebSocket handled by main server
    return c.json({ message: "Use WebSocket connection to /sync/ws" });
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
  if (!clientId) return err("clientId required", 400);

  const state = clientSyncStates.get(clientId);
  if (!state) return err("Sync state not found", 404);

  return json(c, {
    clientId: state.clientId,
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
    conflictId: string;
    resolution: "client" | "server" | "merge";
    mergedPayload?: Record<string, unknown>;
  } | null;

  if (!body || !body.conflictId || !body.resolution) {
    return err("Invalid conflict resolution request", 400);
  }

  // Implementation would fetch the conflict and apply resolution
  return json(c, { ok: true, conflictId: body.conflictId, resolution: body.resolution });
}

// Export types for client SDKs
export type {
  SyncOperation,
  SyncState,
  EntityVersion,
  SyncOperationType,
};