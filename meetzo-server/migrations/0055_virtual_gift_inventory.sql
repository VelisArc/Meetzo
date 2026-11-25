CREATE TABLE IF NOT EXISTS user_virtual_gift_inventory (
  uid TEXT NOT NULL,
  gift_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY(uid, gift_id)
);
CREATE INDEX IF NOT EXISTS idx_user_virtual_gift_inventory_uid
  ON user_virtual_gift_inventory(uid, gift_id);
