-- Content moderation engine (policies, cases, enforced actions, authority reports)
-- Migration 0106
--
-- These tables used to be created lazily at runtime by contentModeration.ts,
-- which meant a process that never mounted the moderation routes had no
-- schema at all and the first moderation request failed. The runtime DDL stays
-- for compatibility, but this migration is the durable source of truth.
--
-- Tables are prefixed with cm_ because older migrations already own
-- moderation_actions (0018) and moderation_policies (0107) with unrelated
-- shapes. Sharing those names silently skipped the CREATE TABLE IF NOT EXISTS
-- and then failed on the first index of a column that did not exist.

CREATE TABLE IF NOT EXISTS cm_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  action TEXT NOT NULL,
  auto_enforce INTEGER NOT NULL,
  threshold INTEGER NOT NULL,
  languages TEXT NOT NULL,
  patterns TEXT NOT NULL,
  keywords TEXT NOT NULL,
  contexts TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  is_active INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cm_policies_active
  ON cm_policies(is_active, category);

CREATE TABLE IF NOT EXISTS cm_cases (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  content_uid TEXT NOT NULL,
  reporter_uid TEXT,
  policy_id TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  confidence INTEGER NOT NULL,
  matched_patterns TEXT NOT NULL,
  ai_analysis TEXT NOT NULL,
  human_decision TEXT,
  appeal TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_cm_cases_status ON cm_cases(status);
CREATE INDEX IF NOT EXISTS idx_cm_cases_content_uid ON cm_cases(content_uid);
CREATE INDEX IF NOT EXISTS idx_cm_cases_policy_id ON cm_cases(policy_id);
CREATE INDEX IF NOT EXISTS idx_cm_cases_priority
  ON cm_cases(status, priority, created_at);

CREATE TABLE IF NOT EXISTS cm_actions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  target_content_id TEXT NOT NULL,
  duration INTEGER,
  reasoning TEXT NOT NULL,
  moderator_uid TEXT NOT NULL,
  executed_at TEXT NOT NULL,
  expires_at TEXT,
  is_active INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cm_actions_target_uid ON cm_actions(target_uid);
CREATE INDEX IF NOT EXISTS idx_cm_actions_is_active ON cm_actions(is_active);
CREATE INDEX IF NOT EXISTS idx_cm_actions_case ON cm_actions(case_id);

-- Audit trail for reports sent to authorities (NCMEC and similar). The
-- content itself is never copied here; only identifiers a report needs.
CREATE TABLE IF NOT EXISTS cm_authority_reports (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  target_uid TEXT NOT NULL,
  target_content_id TEXT NOT NULL,
  reported_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted',
  external_reference TEXT,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_cm_authority_reports_case ON cm_authority_reports(case_id);
CREATE INDEX IF NOT EXISTS idx_cm_authority_reports_status ON cm_authority_reports(status, reported_at DESC);
