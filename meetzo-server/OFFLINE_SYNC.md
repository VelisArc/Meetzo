# Offline sync API

Server half of the offline-first mobile architecture. The Android client keeps
a local queue (Room + CRDTs) and reconciles it with these endpoints; the server
is the durable, authoritative store for entities, per-device versions, the
search index and buffered analytics.

Implementation: `src/server/offlineSync.ts`. Routes are mounted by
`registerOfflineSyncRoutes(app)` in `src/index.ts`.

## Ownership model

Every row belongs to exactly one Meetzo account (`uid`):

| Table | Ownership column | Namespacing |
| --- | --- | --- |
| `offline_entities` | `uid` | row id is `uid:entityType:entityId` |
| `local_versions` | `uid` | row id is `uid:deviceId:entityType:entityId` |
| `device_registry` | `uid` | one row per device id |
| `search_index` | `uid` | row id is `uid:entityType:entityId` |
| `analytics_buffer` | `user_id` | stamped from the session, never the payload |

A device id is only a namespace *inside* an account. It never grants access to
another account's data:

- `POST /api/sync/offline/device` claims an unknown device for the caller. If
  the device already belongs to another account (in `device_registry` or the
  push registry `profile_devices`), it answers **409**.
- Every other endpoint answers **403** unless the device is registered to the
  caller. An unknown device is *not* treated as owned.

Columns are added by `migrations/0136_offline_sync_ownership.sql`; rows written
before ownership existed keep `uid = NULL` and are never returned to a client.

## Endpoints

All routes require a signed-in session (`requireUser` is applied to `/api/*`)
and a JSON body.

| Method & path | Body | Response |
| --- | --- | --- |
| `POST /api/sync/offline/device` | `{ deviceId, deviceName, platform, appVersion, osVersion, capabilities[] }` | `{ deviceId, isPrimary, syncIntervalMs, serverTime }` |
| `POST /api/sync/offline/delta` | `{ deviceId, entityTypes[], cursors[], maxEntities? }` | `{ entities[], cursors[], conflicts[], hasMore }` |
| `POST /api/sync/offline/batch` | `{ deviceId, operations[] }` | `{ results[], conflicts[] }` |
| `POST /api/sync/offline/conflict` | `{ deviceId, entityType, entityId, resolution, mergedData?, expectedVersion? }` | resolved `SyncEntity` |
| `GET /api/sync/offline/conflicts?deviceId=…&limit=25&cursor=…` | Registered device ID and optional page cursor | `{ conflicts, hasMore, nextCursor }` |
| `POST /api/sync/offline/search-index` | `{ deviceId, updates[] }` | `{ updated }` |
| `POST /api/sync/offline/analytics` | `{ deviceId, sessionId, events[] }` | `{ accepted }` |

A batch operation is
`{ id, entityType, entityId, operation: "create"|"update"|"delete"|"patch", data?, version, timestamp, checksum? }`.
Requests are bounded (500 batch operations, 500 index updates, 500 analytics
events, 2000 delta entities) so one client cannot enqueue unbounded work.

The delta limit applies across all requested types. Persist each returned
cursor only after applying its entities, including records with `isDeleted:
true`. Repeat the request with the returned cursors while `hasMore` is true.
The opaque cursor contains a monotonic change sequence maintained by database
triggers. A changed entity receives a new sequence even when timestamps tie or
the clock moves backward. Timestamp-only cursors are replayed from the start
once on upgrade. `lastSyncAt` is informational and must not replace the cursor.
Physical deletion removes the change entry. Use the sync delete operation for
deletions that must propagate to other devices.

Each successful batch operation is recorded under the account, device and
operation ID in the same transaction as the entity and local version. Retry a
lost response with the identical operation ID and payload to obtain the original
result. Reusing an ID for a different payload is rejected. Receipts are removed
when the underlying entity is physically deleted. Patch responses contain the
merged entity, and deletes produce a versioned tombstone with no content.

## Conflict rules

- Delta sync reports a `concurrent_update` conflict when the device's local
  version is newer than the stored entity.
- A batch write reports a conflict when its submitted version differs from
  the current server version. A stale delete reports `delete_vs_update`
  and preserves the newer record until the client resolves the conflict.
  Clients should submit the last server version they observed. Client
  timestamps do not decide conflicts.
- `POST /api/sync/offline/conflict` resolves explicitly with `local_wins`,
  `remote_wins` or `merge` (optionally with client-supplied `mergedData`).
  Supply `expectedVersion` to reject a resolution with HTTP 409 if the
  server changed since the conflict was displayed. Remote wins preserves
  deletion tombstones. The latest rejected operation for each device and
  entity is retained until resolution or a successful write. Local wins applies
  that operation, including patches and deletes. A resolution without an
  expected version also rejects changes since the conflict was recorded.

## Tests

```bash
cd meetzo-server
npm run test:offline-sync   # ownership, isolation, batch CRUD, conflict, index, analytics
npm run test:migrations     # every migration applies, is idempotent, integrity ok
```
