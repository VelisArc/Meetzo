# Retention operations

Retention policies assign a date column and optional equality filters to a table. Dry runs count eligible rows without deleting them. Execution deletes at most 1,000 rows per assignment per run. Automatic runs apply to active `legal_hold_aware` policies and revisit partial runs. Active table and user holds conservatively prevent deletion from the affected table.

Use `POST /api/admin/retention/execute/{policyId}/dry-run` to preview and `POST /api/admin/retention/execute/{policyId}` to execute. Results include an execution ID and per-assignment outcomes. `GET /api/admin/retention/executions` lists aggregate history; `GET /api/admin/retention/executions/{id}/details` returns the cutoff, count, and outcome for each assignment. Both history endpoints require admin access. Older executions may have no detail rows.

Review assignments and legal holds before enabling automatic deletion. Assign only tables whose data can safely be deleted directly, and use the dedicated account, media, and billing lifecycles for data requiring coordinated cleanup.

Policy scope supports `tables` and equality `conditions`. Assignment filters must agree with policy conditions. Unknown scope rules fail closed. A user entity hold conservatively pauses table deletion across the policy engine.

Regional policies use comma-separated jurisdiction codes in `applies_to_regions`, such as `EU,DE`. Their target tables must contain `uid` or `user_id`. Only subjects with a current explicit assignment matching at least one code are eligible. Unclassified, expired and revoked assignments do not match. Codes are never inferred from profile location.

Administrators can list assignments with `GET /api/admin/retention/jurisdictions?uid=...`, create one with `POST` to the same path using `uid`, `code`, `sourceReference` and optional `expiresAt`, or revoke it with `DELETE /api/admin/retention/jurisdictions/{id}`. Assignments retain their history until account erasure. Establish jurisdiction from an authoritative source before assigning it.

Active `consent_based` policies run automatically with an `event_trigger` such as `consent_withdrawn:analytics`. The target must contain `uid` or `user_id`. Only records created at or before the member's withdrawal become eligible after `retention_days` have elapsed. A subsequent grant prevents deletion.

For `event_based` policies, use a trigger such as `event:case.closed`. An administrator can record a subject event with `POST /api/admin/retention/events` and JSON containing `eventName`, `uid`, `sourceId`, and `occurredAt`. Repeating the same event and time is idempotent. A conflicting timestamp returns 409. Records for that subject created through the event time become eligible after `retention_days`. Only record events from an authoritative source. Account erasure removes the subject's trigger events.
