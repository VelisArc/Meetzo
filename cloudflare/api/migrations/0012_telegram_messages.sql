-- Offline in-bot chat queue: when a match partner hasn't opened the Telegram
-- bot, messages are stored here and delivered the moment they do.
-- Apply: cd cloudflare/api && npx wrangler d1 migrations apply meetzo-db --remote

CREATE TABLE IF NOT EXISTS telegram_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  match_id TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  sender_name TEXT NOT NULL DEFAULT '',
  recipient_uid TEXT NOT NULL,
  sender_chat_id INTEGER,
  message_id INTEGER,
  text TEXT DEFAULT '',
  has_photo INTEGER DEFAULT 0,
  delivered INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_telegram_messages_recipient ON telegram_messages(recipient_uid, delivered);
