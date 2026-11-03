-- Super likes quota tracking:
-- Free tier: 1 super like per 24 hours
-- Paid plans (weekly/monthly/yearly): 5 super likes per 7 days
--
-- Both columns live in the squashed 0001 schema already. Keeping ALTERs here
-- would make a fresh `d1 migrations apply` fail on "duplicate column name",
-- so this migration is intentionally a no-op for new deployments and remains
-- in history for databases that applied it before the squash.
SELECT 1;
