-- Feature-flag overrides backing table.
--
-- NOTE: the virtual_currencies columns virtualEconomy.getCurrencies()
-- selects (code, description, decimals, convertible, transferable,
-- max_balance, daily_earn_limit, icon_url, color, display_order,
-- is_active, updated_at) were already added by
-- 0135_schema_reconciliation.sql and 0140_ecosystem_catalog_seed.sql.
-- An earlier draft of this migration re-added them and failed on a fresh
-- database with "duplicate column name: code" (test:migrations).

CREATE TABLE IF NOT EXISTS flag_overrides (
  id TEXT PRIMARY KEY,
  flag_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  variant_key TEXT NOT NULL,
  reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  UNIQUE(flag_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_flag_overrides_user ON flag_overrides(user_id);
CREATE INDEX IF NOT EXISTS idx_flag_overrides_flag ON flag_overrides(flag_key);
