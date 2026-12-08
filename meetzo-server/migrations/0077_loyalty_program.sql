-- Loyalty program tables for tiered rewards system

CREATE TABLE IF NOT EXISTS loyalty_balances (
    uid TEXT PRIMARY KEY,
    points INTEGER DEFAULT 0,
    tier TEXT DEFAULT 'bronze',
    last_points_update TEXT,
    anniversary_streak INTEGER DEFAULT 0,
    total_lifetime_points INTEGER DEFAULT 0,
    monthly_earnings INTEGER DEFAULT 0,
    last_login_date TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS loyalty_transactions (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    amount INTEGER NOT NULL,
    type TEXT NOT NULL,
    description TEXT,
    metadata_json TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS loyalty_achievements (
    id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    achievement_key TEXT NOT NULL,
    points_awarded INTEGER NOT NULL,
    claimed_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (uid) REFERENCES profiles(uid) ON DELETE CASCADE,
    UNIQUE(uid, achievement_key)
);

CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_uid ON loyalty_transactions(uid);
CREATE INDEX IF NOT EXISTS idx_loyalty_transactions_created_at ON loyalty_transactions(created_at);
CREATE INDEX IF NOT EXISTS idx_loyalty_achievements_uid ON loyalty_achievements(uid);
CREATE INDEX IF NOT EXISTS idx_loyalty_balances_tier ON loyalty_balances(tier);
