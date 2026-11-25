-- Repair schema gaps in the newly added ecosystem modules. This additive
-- migration also covers databases that already recorded migrations 0044-0053.

ALTER TABLE webhook_deliveries ADD COLUMN last_error TEXT;

ALTER TABLE user_wallets
  ADD COLUMN total_gems_earned INTEGER NOT NULL DEFAULT 0;

ALTER TABLE job_executions
  ADD COLUMN run_at TEXT NOT NULL DEFAULT '';
UPDATE job_executions SET run_at = queued_at WHERE run_at = '';
CREATE INDEX IF NOT EXISTS idx_job_executions_due
  ON job_executions(status, run_at, priority DESC);

ALTER TABLE sos_alerts ADD COLUMN acknowledged_at TEXT;

-- Migration 0038 created the shared platform experiment table with a `variant`
-- column. Migration 0051's CREATE TABLE IF NOT EXISTS cannot replace it, while
-- the analytics experiment API needs the richer assignment columns.
ALTER TABLE experiment_assignments
  ADD COLUMN variant_id TEXT NOT NULL DEFAULT '';
ALTER TABLE experiment_assignments
  ADD COLUMN exposure_event_logged INTEGER NOT NULL DEFAULT 0 CHECK(exposure_event_logged IN (0, 1));
UPDATE experiment_assignments SET variant_id = variant WHERE variant_id = '';
CREATE INDEX IF NOT EXISTS idx_experiment_assignments_variant_id
  ON experiment_assignments(experiment_id, variant_id);

-- Existing global themes use NULL match_id, so normalize it in the unique
-- index to make the upsert treat NULL and the global scope consistently.
DELETE FROM chat_themes
WHERE id IN (
  SELECT older.id
  FROM chat_themes AS older
  WHERE EXISTS (
    SELECT 1
    FROM chat_themes AS newer
    WHERE newer.uid = older.uid
      AND IFNULL(newer.match_id, '') = IFNULL(older.match_id, '')
      AND newer.theme_name = older.theme_name
      AND (
        newer.updated_at > older.updated_at
        OR (newer.updated_at = older.updated_at AND newer.created_at > older.created_at)
        OR (newer.updated_at = older.updated_at AND newer.created_at = older.created_at AND newer.id > older.id)
      )
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_themes_scope_name
  ON chat_themes(uid, IFNULL(match_id, ''), theme_name);

-- Consent rows represent each user's current choice by consent type. Keep the
-- most recently updated choice before enforcing the one-row contract.
DELETE FROM consent_records
WHERE id IN (
  SELECT older.id
  FROM consent_records AS older
  WHERE EXISTS (
    SELECT 1
    FROM consent_records AS newer
    WHERE newer.uid = older.uid
      AND newer.consent_type = older.consent_type
      AND (
        newer.updated_at > older.updated_at
        OR (newer.updated_at = older.updated_at AND newer.created_at > older.created_at)
        OR (newer.updated_at = older.updated_at AND newer.created_at = older.created_at AND newer.id > older.id)
      )
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_consent_records_uid_type
  ON consent_records(uid, consent_type);
