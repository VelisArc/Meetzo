-- Compliments (super like + free-text note, industry standard)
CREATE TABLE IF NOT EXISTS compliments (
  id TEXT PRIMARY KEY,
  from_uid TEXT NOT NULL,
  to_uid TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_compliments_from ON compliments(from_uid);
CREATE INDEX IF NOT EXISTS idx_compliments_to ON compliments(to_uid);
