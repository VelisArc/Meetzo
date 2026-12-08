-- Advanced AI Content Moderation System (Expansion)
-- Migration 0105

-- Expansion Moderation Rules
CREATE TABLE IF NOT EXISTS expansion_moderation_rules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  patterns_json TEXT DEFAULT '[]',
  regex_patterns_json TEXT DEFAULT '[]',
  ai_prompt TEXT,
  action TEXT NOT NULL CHECK (action IN ('flag','block','shadow_ban','escalate')),
  enabled INTEGER DEFAULT 1,
  applies_to_json TEXT DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_rules_category ON expansion_moderation_rules(category);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_rules_enabled ON expansion_moderation_rules(enabled);

-- Expansion User Moderation Profiles
CREATE TABLE IF NOT EXISTS expansion_user_moderation_profiles (
  uid TEXT PRIMARY KEY,
  trust_score INTEGER DEFAULT 100 CHECK (trust_score BETWEEN 0 AND 100),
  violation_count INTEGER DEFAULT 0,
  warning_count INTEGER DEFAULT 0,
  shadow_banned INTEGER DEFAULT 0,
  banned_until TEXT,
  last_violation_at TEXT,
  violation_history_json TEXT DEFAULT '[]',
  auto_moderation_level TEXT DEFAULT 'standard' CHECK (auto_moderation_level IN ('strict','standard','lenient')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_profile_trust ON expansion_user_moderation_profiles(trust_score);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_profile_shadow ON expansion_user_moderation_profiles(shadow_banned);

-- Expansion Moderation Audit Log
CREATE TABLE IF NOT EXISTS expansion_moderation_audit (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  uid TEXT NOT NULL,
  action TEXT NOT NULL,
  categories_json TEXT NOT NULL,
  confidence REAL NOT NULL,
  reasoning TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_audit_uid ON expansion_moderation_audit(uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_audit_content ON expansion_moderation_audit(content_id);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_audit_action ON expansion_moderation_audit(action);

-- Expansion Moderation Queue (for human review)
CREATE TABLE IF NOT EXISTS expansion_moderation_queue (
  id TEXT PRIMARY KEY,
  content_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  uid TEXT NOT NULL,
  content TEXT, -- Encrypted or truncated for privacy
  ai_result_json TEXT NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending','reviewed','escalated')),
  priority INTEGER DEFAULT 5,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  assigned_to TEXT,
  reviewed_at TEXT,
  review_decision TEXT,
  review_notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_queue_status ON expansion_moderation_queue(status, priority DESC, created_at);
CREATE INDEX IF NOT EXISTS idx_expansion_mod_queue_uid ON expansion_moderation_queue(uid);
