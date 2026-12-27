# Cross-platform sync

The authenticated `/api/sync` endpoint exchanges operations for the supported
profile, settings and notification records. It is separate from the Room-oriented
offline entity API described in [OFFLINE_SYNC.md](OFFLINE_SYNC.md).

## Pulling changes

Call `GET /api/sync?clientId=DEVICE&cursor=0` for the first page. The response
contains `operations`, `nextCursor`, `hasMore`, `vectorClock` and
`serverTimestamp`. Apply the operations before saving `nextCursor`, and
continue while `hasMore` is true. The server omits operations from the calling
device. Store cursors per signed-in account, device and filter selection.
Changing `entityTypes` requires starting again at cursor 0.

The optional comma-separated `entityTypes` filter accepts `profile`,
`settings` and `notification`. The legacy `since` timestamp query remains
available for older callers. It cannot provide sequence-based pagination and
cannot be combined with `cursor`.

For a resource refresh check, use `cursor=latest` with the desired filter.
This returns the current high-water mark without fetching operations. Read it
before loading the canonical resource, then compare it on resume or during a
visible refresh interval. The web and Android notification screens use this
check and fall back to a full notification reload when it is unavailable.

## Pushing changes

POST a JSON object containing `clientId`, `operations`, an optional
`vectorClock`, and an optional `cursor`. Each operation has an `id`,
`entityType`, `entityId`, `operation`, `payload`, `vectorClock`,
`timestamp` and `checksum`. The checksum is the first 16 hex characters of
SHA-256 over the UTF-8 JSON serialization of the payload. The response includes
per-operation results and the next page of changes as `newOperations`.

Operation IDs are scoped to the authenticated account and device. Retrying an
identical operation is safe. Reusing its ID with different contents returns an
error. Domain writes, the operation record and the change sequence are committed
in one transaction. A stale or equal vector clock cannot overwrite a newer
operation. Concurrent operations use the existing timestamp and clock-sum
tie-breaker. Accepted clocks are merged and retained in the database.
Each client operation must include a positive clock entry for its client ID.
The reserved `server` clock entry is supplied by the journal and cannot be
advanced by clients. Client timestamps more than five minutes ahead are rejected.

## Deployment and retention

Apply migration `0161_cross_platform_sync_feed.sql` before deploying the server.
It backfills ownership for legacy rows associated with existing profiles and
builds a sequence feed. Unattributable legacy rows remain inaccessible. The
feed is retained until account deletion. Existing account deletion paths remove
the account's sync history and device state through the profile deletion trigger.

Migration `0162_sync_canonical_changes.sql` also journals changes made through
the normal profile and notification APIs. Profile changes cover name, bio,
city, location, occupation, education, interests, languages, favorites and
incognito status. Notification changes cover creation, deletion, and read, seen
and archived timestamps. Notification journal entries carry status information
and serve as invalidation signals for the canonical notification API.
Sync writes are journaled once. Other fields and resources require their
normal resource refresh. The feed is not a complete database change stream.

Run `npm --prefix meetzo-server run test:cross-platform-sync` for the focused
contract checks.
