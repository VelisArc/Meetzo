-- One-time, short-lived bridge from the trusted browser OAuth callback to the
-- native app. Only a SHA-256 hash is stored; the raw 256-bit code travels in
-- the registered Android URI callback and is PKCE-bound and consumed once.
CREATE TABLE IF NOT EXISTS google_oauth_handoffs (
  code_hash   TEXT PRIMARY KEY CHECK (length(code_hash) = 64),
  uid         TEXT NOT NULL,
  code_challenge TEXT NOT NULL CHECK (length(code_challenge) = 43),
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_google_oauth_handoffs_expiry
  ON google_oauth_handoffs (expires_at);
