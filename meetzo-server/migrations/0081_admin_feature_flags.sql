-- Separate typed admin feature flags from the legacy rollout table.
CREATE TABLE IF NOT EXISTS admin_feature_flags (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  category TEXT NOT NULL CHECK(category IN ('ui', 'matching', 'chat', 'calls', 'billing', 'safety', 'ai', 'gamification', 'social', 'admin', 'experimental')),
  type TEXT NOT NULL DEFAULT 'boolean' CHECK(type IN ('boolean', 'string', 'number', 'json', 'percentage')),
  default_value_json TEXT NOT NULL,
  targeting_rules_json TEXT NOT NULL DEFAULT '{}',
  variants_json TEXT NOT NULL DEFAULT '[]',
  dependencies_json TEXT NOT NULL DEFAULT '[]',
  conflicts_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  is_archived INTEGER NOT NULL DEFAULT 0 CHECK(is_archived IN (0,1)),
  owner_uid TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_feature_flags_category
  ON admin_feature_flags(category, is_active, is_archived);
