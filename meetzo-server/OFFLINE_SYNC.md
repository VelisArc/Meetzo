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
| `POST /api/sync/offline/conflict` | `{ deviceId, entityType, entityId, resolution, mergedData? }` | resolved `SyncEntity` |
| `POST /api/sync/offline/search-index` | `{ deviceId, updates[] }` | `{ updated }` |
| `POST /api/sync/offline/analytics` | `{ deviceId, sessionId, events[] }` | `{ accepted }` |

A batch operation is
`{ id, entityType, entityId, operation: "create"|"update"|"delete"|"patch", data?, version, timestamp, checksum? }`.
Requests are bounded (500 batch operations, 500 index updates, 500 analytics
events, 2000 delta entities) so one client cannot enqueue unbounded work.

## Conflict rules

- Delta sync reports a `concurrent_update` conflict when the device's local
  version is newer than the stored entity.
- A batch write reports a conflict (instead of applying) when the local version
  is newer than the operation's timestamp, except for deletes.
- `POST /api/sync/offline/conflict` resolves explicitly with `local_wins`,
  `remote_wins` or `merge` (optionally with client-supplied `mergedData`).

## Tests

```bash
cd meetzo-server
npm run test:offline-sync   # ownership, isolation, batch CRUD, conflict, index, analytics
npm run test:migrations     # every migration applies, is idempotent, integrity ok
```
