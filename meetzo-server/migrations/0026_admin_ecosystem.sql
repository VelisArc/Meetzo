-- 0026 — admin console ecosystem.
--
-- The console grew from a single moderation screen into a full operations
-- surface. These tables hold the parts that must survive a reload and be
-- enforced server-side: business settings, per-role permission overrides,
-- reusable email templates, the admin audit trail and editable coupons.
--
-- Settings are stored as one JSON document per section so a new field never
-- needs a migration. Permission rows are only overrides; the built-in matrix
-- in src/server/adminEcosystem.ts remains the default and the owner role is
-- always full-access.

CREATE TABLE IF NOT EXISTS admin_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  allowed INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

CREATE INDEX IF NOT EXISTS idx_admin_permissions_role
  ON admin_permissions (role);

CREATE TABLE IF NOT EXISTS admin_email_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'broadcast',
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_email_templates_category
  ON admin_email_templates (category);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_uid TEXT NOT NULL,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_created
  ON admin_audit_log (created_at);
CREATE INDEX IF NOT EXISTS idx_admin_audit_action
  ON admin_audit_log (action);
CREATE INDEX IF NOT EXISTS idx_admin_audit_actor
  ON admin_audit_log (actor_uid);

CREATE TABLE IF NOT EXISTS admin_coupons (
  code TEXT PRIMARY KEY,
  discount_percent INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  min_amount_paise INTEGER,
  plan_types TEXT,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- The original hard-coded promotion keeps working after the switch to the
-- database: same code, same window, same discount.
INSERT OR IGNORE INTO admin_coupons
  (code, discount_percent, description, min_amount_paise, plan_types, expires_at, active, created_by, created_at, updated_at)
VALUES
  ('WELCOME2026', 20, '20% off on all plans and packs', NULL, NULL, '2026-12-31T23:59:59.000Z', 1, NULL, datetime('now'), datetime('now'));

-- Slightly wider moderation queue indexes: the console filters by status and
-- orders by recency on every page load.
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports (status, created_at);
CREATE INDEX IF NOT EXISTS idx_appeals_status_created ON appeals (status, created_at);
CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON feedback (status, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_created ON payments (created_at);
