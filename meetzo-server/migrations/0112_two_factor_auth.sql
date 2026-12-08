-- Migration 0106: Two-factor authentication (RFC 6238 TOTP) and account security events.
--
-- Secrets are stored encrypted (AES-256-GCM) by the application; this table never
-- holds plaintext TOTP secrets. Backup codes are stored as SHA-256 hashes and are
-- single-use. `two_factor_challenges` tracks short-lived, single-use tickets issued
-- after a successful password check when the account has 2FA enabled.
-- `security_events` is an append-only, member-visible audit trail for sensitive
-- account actions (2FA lifecycle, backup codes, password changes, session revocations).

CREATE TABLE IF NOT EXISTS user_two_factor (
  uid TEXT PRIMARY KEY REFERENCES profiles(uid) ON DELETE CASCADE,
  secret_encrypted TEXT,
  pending_secret_encrypted TEXT,
  pending_expires_at TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  backup_code_hashes TEXT NOT NULL DEFAULT '[]',
  backup_codes_remaining INTEGER NOT NULL DEFAULT 0,
  enabled_at TEXT,
  disabled_at TEXT,
  last_verified_at TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS two_factor_challenges (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  token_ver INTEGER NOT NULL DEFAULT 0,
  purpose TEXT NOT NULL DEFAULT 'password_login',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_uid ON two_factor_challenges (uid, created_at);
CREATE INDEX IF NOT EXISTS idx_two_factor_challenges_expiry ON two_factor_challenges (expires_at);

CREATE TABLE IF NOT EXISTS security_events (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL REFERENCES profiles(uid) ON DELETE CASCADE,
  type TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
