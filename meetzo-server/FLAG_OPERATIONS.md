# Platform flag operations

The ecosystem admin page manages platform flags and displays their last 30
changes. Each change records its actor, timestamp and previous and current
settings. Restoring a revision creates a new revision with a required reason.

The admin API accepts an `expectedRevision` for edits and rejects stale writes
with HTTP 409. Creating a flag with `createOnly` rejects an existing key.
Omitted rules are preserved. Rules must be a JSON object of at most 2,000
characters. The current platform evaluator recognizes `disabled: true` as a
kill switch and also checks provider readiness for translation and transcription.
Rollout assignment remains stable for each flag and member.

Use `GET /api/admin/ecosystem/flags/:key/history` to inspect changes and
`POST /api/admin/ecosystem/flags/:key/restore` with `revision`,
`expectedRevision` and `reason` to restore. Mutation requires admin access.
