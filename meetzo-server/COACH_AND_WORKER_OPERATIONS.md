# Member coaching and worker operations

## Durable job recovery

The reliability panel can retry jobs that exhausted attempts after a temporary
delivery or media deletion failure. Cancelled schedules, invalid payloads and
unavailable conversations remain terminal. A failed scheduled message is
restored to scheduled in the same transaction as its job is queued. The worker
checks the conversation and schedule again before delivery.

Bulk recovery processes up to 500 eligible jobs per request. Repeat the action
to drain a larger backlog. Staff can inspect remaining dead-letter reasons in
the reliability panel. Recovery actions are recorded in the admin audit log.

## Coaching suggestions

`GET /api/coach/insights` refreshes suggestions from the signed-in member's
profile. The current rules cover bio detail, photo count and interests. They
use profile data only and do not inspect conversations. Suggestions are stored
per member in `member_coach_insights`. An unchanged suggestion retains its
read state. A resolved rule is removed and can appear again if the profile
changes. Existing member-specific entries from the legacy library are copied
by migration 0160 and retained independently of the generated rules.

`PATCH /api/coach/insights/:id/read` marks an owned suggestion as read.
The optional `unread=true` query filters the list. The web coach and Android
profile coach consume the same endpoints. Member data exports include the
stored suggestions, and the profile foreign key removes them on deletion.
Coach session submissions also verify ownership of the referenced session.

## Worker operations

The periodic ecosystem sweep waits for every task to settle. Each task records
its processed count, duration and degradation status in the run's
`details_json`. A task exception records its error class without exposing
payloads or raw errors, and other tasks still finish. Manual runs record their outcome and retain the
existing aggregate response and audit trail.

Staff can inspect the breakdown in the web ecosystem Reliability tab and run
a sweep or individual worker using the audited worker endpoint. Failed or dead durable jobs can be
retried individually from the same tab. A degraded result indicates that at
least one task reported degradation or failed. Review its breakdown and the
existing worker logs before retrying.

Full sweeps acquire a renewable database lease shared by API instances.
Overlapping full sweeps return `busy`. Individual jobs retain their own claims.
Scheduled-message and push jobs fence completion and retry writes against the
claim timestamp. A worker whose lease was taken over cannot overwrite the
new owner's job result. Delivery itself remains at least once.
Successful run history is retained for seven days and failed or degraded runs
for thirty days. The retention task deletes at most 500 records per sweep.
The Reliability tab supports status filtering and cursor-based browsing of
older runs through the staff-only worker-runs endpoint.

Apply migrations before deploying the server and clients. Migration 0160 adds
the member table and worker details column. Migration 0163 adds the worker
lease and history index. The public readiness endpoint
reports migration readiness without exposing database paths or error details.
