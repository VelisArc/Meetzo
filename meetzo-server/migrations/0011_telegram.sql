-- Meetzo Telegram chat-bot support.
-- Apply: cd cloudflare/api && npx wrangler d1 migrations apply meetzo-db --remote
-- Then redeploy: npx wrangler deploy

-- Link a Meetzo profile to a Telegram account so matches can connect
-- directly (t.me/<username>) and the bot can notify in chat.
ALTER TABLE profiles ADD COLUMN telegram_id TEXT;
ALTER TABLE profiles ADD COLUMN telegram_username TEXT;
ALTER TABLE profiles ADD COLUMN telegram_visible INTEGER DEFAULT 1;

-- One lookup index for bot-side resolution (bot -> profile, match -> contact).
CREATE INDEX IF NOT EXISTS idx_profiles_telegram_id ON profiles(telegram_id);

-- Durable conversation state for the chat bot (onboarding step, drafts,
-- cached ID token, last suggestion, login flow). Keyed by Telegram user id.
CREATE TABLE IF NOT EXISTS telegram_state (
  telegram_id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT DEFAULT (datetime('now'))
);
