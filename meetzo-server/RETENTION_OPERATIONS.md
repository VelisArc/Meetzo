# Retention operations

Administrators can preview a policy with
`POST /api/admin/retention/execute/:policyId/dry-run`. The result reports the
number of matching records across assignments. A preview never deletes data.
The execute endpoint processes up to 1,000 records per assignment per run.
Repeat a partial execution to drain the remaining records.

Assignments must name an existing ordinary table, a date column and optional
scalar equality filters using actual column names. Invalid identifiers, malformed
filters and unresolved template variables fail closed. Governance records,
profiles and payment ledgers are protected from this deletion mechanism.

An active hold covering a table prevents its deletion. Holds with only user
scope or an unrecognized scope conservatively protect all tables. Explicit
table entries in `legal_hold_entities` also protect their tables. The hold
check and deletion share a database transaction.

Permanent account erasure checks active holds before deleting media or records.
It also checks participants in shared matches, group matches and couple spaces
whose records would be removed. A hold on any affected participant pauses the
entire erasure until staff resolve the hold. Member and internal deletion routes
use the same erasure service.
User-scoped holds preserve the named accounts. Ambiguous scopes and explicit
record or table holds conservatively pause erasure. Held requests stay pending
and the deletion worker revisits them after the hold is lifted.

The worker runs active legal-hold-aware policies at most hourly after a
completed, failed or held run. Partial runs can continue on the next sweep.
Review failed executions before editing their assignments.
