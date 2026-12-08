-- Marketplace Platform
-- Buy/sell goods, listings, orders, reviews, escrow

CREATE TABLE IF NOT EXISTS marketplace_listings (
  id TEXT PRIMARY KEY,
  seller_uid TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'used' CHECK(condition IN ('new','like_new','good','fair','used')),
  price REAL NOT NULL CHECK(price > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  location TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','sold','paused','removed','sold_out')),
  quantity INTEGER NOT NULL DEFAULT 1,
  tags TEXT NOT NULL DEFAULT '[]',
  views_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (seller_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_seller ON marketplace_listings(seller_uid);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_category ON marketplace_listings(category, status);

CREATE TABLE IF NOT EXISTS marketplace_orders (
  id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  buyer_uid TEXT NOT NULL,
  seller_uid TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL CHECK(unit_price > 0),
  total_price REAL NOT NULL CHECK(total_price > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','shipped','delivered','cancelled','refunded')),
  shipping_address TEXT NOT NULL DEFAULT '{}',
  tracking_number TEXT,
  paid_at TEXT,
  shipped_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (listing_id) REFERENCES marketplace_listings(id) ON DELETE CASCADE,
  FOREIGN KEY (buyer_uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (seller_uid) REFERENCES users(uid) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_buyer ON marketplace_orders(buyer_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_orders_seller ON marketplace_orders(seller_uid, created_at DESC);

CREATE TABLE IF NOT EXISTS marketplace_reviews (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  buyer_uid TEXT NOT NULL,
  seller_uid TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  FOREIGN KEY (buyer_uid) REFERENCES users(uid) ON DELETE CASCADE,
  FOREIGN KEY (seller_uid) REFERENCES users(uid) ON DELETE CASCADE,
  UNIQUE(order_id, buyer_uid)
);

CREATE TABLE IF NOT EXISTS marketplace_escrow (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'held' CHECK(status IN ('held','released','refunded')),
  released_at TEXT,
  refunded_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (order_id) REFERENCES marketplace_orders(id) ON DELETE CASCADE,
  UNIQUE(order_id)
);
