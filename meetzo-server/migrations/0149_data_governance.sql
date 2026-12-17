-- Migration 0149: Data Governance & Compliance
-- Consent history ledger, DSAR lifecycle, retention policies, legal hold, audit trails

-- Consent History Ledger (append-only, never modified)
CREATE TABLE IF NOT EXISTS consent_history (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  consent_type TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT NOT NULL,
  version TEXT NOT NULL,
  change_reason TEXT, -- user_action, admin_action, expiry, legal_requirement, policy_change
  changed_by TEXT, -- uid of actor, or 'system'
  metadata_json TEXT NOT NULL DEFAULT '{}', -- ip, user_agent, jurisdiction, policy_version, etc.
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_consent_history_uid ON consent_history(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consent_history_type ON consent_history(consent_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consent_history_actor ON consent_history(changed_by, created_at DESC);

-- DSAR (Data Subject Access Request) Lifecycle
CREATE TABLE IF NOT EXISTS dsar_requests (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK(request_type IN ('access', 'rectification', 'erasure', 'restriction', 'portability', 'objection', 'automated_decision')),
  status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted', 'verified', 'in_progress', 'completed', 'rejected', 'withdrawn', 'escalated')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low', 'normal', 'high', 'urgent')),
  jurisdiction TEXT, -- GDPR, CCPA, LGPD, etc.
  verification_method TEXT, -- email_code, identity_document, session_auth, admin_override
  verification_token_hash TEXT,
  verification_expires_at TEXT,
  requested_scope_json TEXT NOT NULL DEFAULT '{}', -- { categories: [], date_range: {}, specific_data: [] }
  response_data_json TEXT, -- encrypted response data reference
  response_format TEXT DEFAULT 'json', -- json, csv, pdf
  assigned_to TEXT, -- admin uid
  sla_deadline TEXT NOT NULL,
  completed_at TEXT,
  rejection_reason TEXT,
  admin_notes TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dsar_uid ON dsar_requests(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_dsar_status ON dsar_requests(status, sla_deadline);
CREATE INDEX IF NOT EXISTS idx_dsar_assigned ON dsar_requests(assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_dsar_sla ON dsar_requests(sla_deadline) WHERE status IN ('submitted', 'verified', 'in_progress');

-- DSAR Communication Log
CREATE TABLE IF NOT EXISTS dsar_communications (
  id TEXT PRIMARY KEY,
  dsar_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('inbound', 'outbound')),
  channel TEXT NOT NULL CHECK(channel IN ('email', 'in_app', 'postal', 'phone')),
  sender_uid TEXT,
  recipient_uid TEXT,
  subject TEXT,
  body TEXT,
  attachments_json TEXT DEFAULT '[]',
  created_at TEXT NOT NULL,
  FOREIGN KEY (dsar_id) REFERENCES dsar_requests(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_dsar_comm_dsar ON dsar_communications(dsar_id, created_at);

-- Retention Policies Registry
CREATE TABLE IF NOT EXISTS retention_policies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  category TEXT NOT NULL CHECK(category IN ('messages', 'chat_media', 'call_recordings', 'analytics', 'logs', 'audit', 'billing', 'verification', 'safety', 'marketing', 'legal', 'custom')),
  scope_json TEXT NOT NULL DEFAULT '{}', -- { tables: [], conditions: {} }
  retention_days INTEGER NOT NULL,
  retention_type TEXT NOT NULL DEFAULT 'fixed' CHECK(retention_type IN ('fixed', 'event_based', 'consent_based', 'legal_hold_aware')),
  event_trigger TEXT, -- e.g., 'account_deletion', 'consent_withdrawn', 'legal_hold_lifted'
  legal_basis TEXT, -- GDPR Art. 6, CCPA, etc.
  applies_to_regions TEXT DEFAULT 'global', -- comma-separated or 'global'
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT, -- admin uid
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_retention_category ON retention_policies(category, is_active);
CREATE INDEX IF NOT EXISTS idx_retention_active ON retention_policies(is_active);

-- Retention Policy Assignments (which policy applies to which data)
CREATE TABLE IF NOT EXISTS retention_assignments (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  column_name TEXT, -- if null, applies to whole table
  condition_json TEXT, -- e.g., { status: 'deleted', older_than_days: 30 }
  priority INTEGER NOT NULL DEFAULT 0, -- higher = more specific override
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_id) REFERENCES retention_policies(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_retention_assign_table ON retention_assignments(table_name);
CREATE INDEX IF NOT EXISTS idx_retention_assign_policy ON retention_assignments(policy_id);

-- Legal Hold (preserves data beyond retention)
CREATE TABLE IF NOT EXISTS legal_holds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  hold_type TEXT NOT NULL CHECK(hold_type IN ('litigation', 'regulatory', 'investigation', 'audit', 'custom')),
  scope_json TEXT NOT NULL DEFAULT '{}', -- { uids: [], tables: [], conditions: {} }
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'lifted', 'expired')),
  issued_by TEXT NOT NULL, -- admin/legal uid
  authority_reference TEXT, -- case number, regulator reference
  effective_from TEXT NOT NULL,
  effective_until TEXT, -- null = indefinite
  lifted_by TEXT,
  lifted_at TEXT,
  lift_reason TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_legal_hold_status ON legal_holds(status, effective_from);
CREATE INDEX IF NOT EXISTS idx_legal_hold_scope ON legal_holds(status) WHERE status = 'active';

-- Legal Hold Affected Entities (for audit)
CREATE TABLE IF NOT EXISTS legal_hold_entities (
  id TEXT PRIMARY KEY,
  hold_id TEXT NOT NULL,
  entity_type TEXT NOT NULL, -- 'user', 'table', 'record'
  entity_id TEXT NOT NULL,
  table_name TEXT,
  record_id TEXT,
  preserved_at TEXT NOT NULL,
  FOREIGN KEY (hold_id) REFERENCES legal_holds(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_legal_hold_entities_hold ON legal_hold_entities(hold_id);
CREATE INDEX IF NOT EXISTS idx_legal_hold_entities_entity ON legal_hold_entities(entity_type, entity_id);

-- Data Processing Register (Article 30 GDPR)
CREATE TABLE IF NOT EXISTS processing_register (
  id TEXT PRIMARY KEY,
  activity_name TEXT NOT NULL,
  purpose TEXT NOT NULL,
  legal_basis TEXT NOT NULL,
  controller TEXT NOT NULL,
  processor TEXT,
  data_categories_json TEXT NOT NULL DEFAULT '[]',
  data_subject_categories_json TEXT NOT NULL DEFAULT '[]',
  recipient_categories_json TEXT NOT NULL DEFAULT '[]',
  international_transfers_json TEXT NOT NULL DEFAULT '[]',
  retention_period_days INTEGER,
  security_measures_json TEXT NOT NULL DEFAULT '[]',
  dpia_required INTEGER NOT NULL DEFAULT 0,
  dpia_reference TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived', 'under_review')),
  owner_uid TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_processing_status ON processing_register(status);

-- Compliance Audit Trail (append-only)
CREATE TABLE IF NOT EXISTS compliance_audit_log (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL, -- consent_change, dsar_submitted, dsar_completed, retention_applied, hold_placed, hold_lifted, policy_created, policy_updated, export_generated, deletion_executed
  actor_uid TEXT, -- user or admin
  actor_role TEXT, -- 'user', 'admin', 'system', 'legal'
  target_uid TEXT, -- affected user (if applicable)
  resource_type TEXT, -- 'consent', 'dsar', 'retention_policy', 'legal_hold', 'processing_activity'
  resource_id TEXT,
  action TEXT NOT NULL, -- created, updated, deleted, completed, expired, lifted
  before_json TEXT, -- state before
  after_json TEXT, -- state after
  legal_basis TEXT,
  ip_address TEXT,
  user_agent TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compliance_audit_actor ON compliance_audit_log(actor_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compliance_audit_target ON compliance_audit_log(target_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compliance_audit_type ON compliance_audit_log(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_compliance_audit_resource ON compliance_audit_log(resource_type, resource_id);

-- Data Export Jobs (for DSAR portability and user exports)
CREATE TABLE IF NOT EXISTS data_export_jobs (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  request_type TEXT NOT NULL CHECK(request_type IN ('user_export', 'dsar_portability', 'dsar_access', 'admin_export')),
  dsar_id TEXT, -- if from DSAR
  scope_json TEXT NOT NULL DEFAULT '{}',
  format TEXT NOT NULL DEFAULT 'json' CHECK(format IN ('json', 'csv', 'pdf', 'html')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'processing', 'completed', 'failed', 'expired')),
  file_path TEXT, -- R2 object key
  file_size_bytes INTEGER,
  expires_at TEXT, -- signed URL expiry
  error_message TEXT,
  requested_by TEXT, -- uid
  processed_by TEXT, -- admin uid or 'system'
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_data_export_uid ON data_export_jobs(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_data_export_status ON data_export_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_data_export_dsar ON data_export_jobs(dsar_id);

-- Consent Preferences (current state, denormalized for quick lookup)
CREATE TABLE IF NOT EXISTS consent_preferences (
  uid TEXT PRIMARY KEY,
  data_processing INTEGER NOT NULL DEFAULT 1,
  marketing_emails INTEGER NOT NULL DEFAULT 0,
  push_notifications INTEGER NOT NULL DEFAULT 1,
  location_tracking INTEGER NOT NULL DEFAULT 1,
  analytics INTEGER NOT NULL DEFAULT 1,
  ai_profiling INTEGER NOT NULL DEFAULT 1,
  chat_recording INTEGER NOT NULL DEFAULT 0,
  video_call_recording INTEGER NOT NULL DEFAULT 0,
  photo_analysis INTEGER NOT NULL DEFAULT 0,
  third_party_sharing INTEGER NOT NULL DEFAULT 0,
  research_participation INTEGER NOT NULL DEFAULT 0,
  matchmaking INTEGER NOT NULL DEFAULT 1,
  safety_features INTEGER NOT NULL DEFAULT 1,
  emergency_contacts INTEGER NOT NULL DEFAULT 1,
  version TEXT NOT NULL DEFAULT '1.0',
  updated_at TEXT NOT NULL,
  jurisdiction TEXT DEFAULT 'global'
);

-- Retention Execution Log (what was deleted/archived when)
CREATE TABLE IF NOT EXISTS retention_executions (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL,
  table_name TEXT NOT NULL,
  records_affected INTEGER NOT NULL DEFAULT 0,
  bytes_freed INTEGER NOT NULL DEFAULT 0,
  execution_time_ms INTEGER,
  status TEXT NOT NULL CHECK(status IN ('completed', 'partial', 'failed', 'skipped_hold')),
  error_message TEXT,
  dry_run INTEGER NOT NULL DEFAULT 0,
  executed_by TEXT, -- 'system' or admin uid
  created_at TEXT NOT NULL,
  FOREIGN KEY (policy_id) REFERENCES retention_policies(id)
);
CREATE INDEX IF NOT EXISTS idx_retention_exec_policy ON retention_executions(policy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_retention_exec_table ON retention_executions(table_name, created_at DESC);

-- Migration tracking
INSERT OR IGNORE INTO _cf_migrations (name, applied_at)
VALUES ('0149_data_governance.sql', datetime('now'));