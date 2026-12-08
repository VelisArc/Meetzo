/**
 * Marketplace Routes
 * Buy/sell goods, listings, orders, reviews, escrow.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

export function registerMarketplaceRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  app.get("/api/marketplace/listings", async (c) => {
    const category = c.req.query("category");
    const status = c.req.query("status") || 'active';
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const offset = parseInt(c.req.query("offset") || "0");
    const query = `SELECT * FROM marketplace_listings WHERE status = ?${category ? " AND category = ?" : ""} ORDER BY created_at DESC LIMIT ? OFFSET ?`;
    const params: unknown[] = category ? [status, category, limit, offset] : [status, limit, offset];
    const rows = await getDB().prepare(query).bind(...params).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/marketplace/listings/:id", async (c) => {
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM marketplace_listings WHERE id = ?`).bind(id).first();
    if (!row) return err("Listing not found", 404, c.req.header("origin"));
    await getDB().prepare(`UPDATE marketplace_listings SET views_count = views_count + 1 WHERE id = ?`).bind(id).run();
    return json(row, 200, c.req.header("origin"));
  });

  app.post("/api/marketplace/listings", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const ok = await checkRateLimit(getDB(), `marketplace:list:${uid}`, 20, 60 * 60 * 1000);
    if (!ok.allowed) return err("Rate limit exceeded", 429, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { title, description, category, condition, price, currency, location, images, tags, quantity } = body;
    if (!title || !description || !category || !price) return err("title, description, category, price required", 400, c.req.header("origin"));
    const now = nowIso();
    const id = `listing_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO marketplace_listings (id, seller_uid, title, description, category, condition, price, currency, location, images, tags, quantity, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, uid, title, description, category, condition || 'used', price, currency || 'USD', location || null, JSON.stringify(images || []), JSON.stringify(tags || []), quantity || 1, now, now).run();
    return json({ id, seller_uid: uid, status: 'active', created_at: now }, 201, c.req.header("origin"));
  });

  app.patch("/api/marketplace/listings/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const id = c.req.param("id");
    const listing = await getDB().prepare(`SELECT * FROM marketplace_listings WHERE id = ? AND seller_uid = ?`).bind(id, uid).first();
    if (!listing) return err("Listing not found or not yours", 404, c.req.header("origin"));
    const fields: string[] = [];
    const params: unknown[] = [];
    for (const [key, val] of Object.entries(body)) {
      if (['title','description','category','condition','price','currency','location','images','tags','quantity','status'].includes(key)) {
        fields.push(`${key} = ?`);
        params.push(val);
      }
    }
    if (fields.length === 0) return err("No updatable fields", 400, c.req.header("origin"));
    params.push(nowIso(), id);
    await getDB().prepare(`UPDATE marketplace_listings SET ${fields.join(', ')}, updated_at = ? WHERE id = ?`).bind(...params).run();
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  app.delete("/api/marketplace/listings/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const listing = await getDB().prepare(`SELECT * FROM marketplace_listings WHERE id = ? AND seller_uid = ?`).bind(id, uid).first();
    if (!listing) return err("Listing not found or not yours", 404, c.req.header("origin"));
    await getDB().prepare(`DELETE FROM marketplace_listings WHERE id = ?`).bind(id).run();
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  app.get("/api/marketplace/my-listings", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM marketplace_listings WHERE seller_uid = ? ORDER BY created_at DESC LIMIT 50`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/marketplace/orders", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { listing_id, quantity, shipping_address } = body;
    if (!listing_id) return err("listing_id required", 400, c.req.header("origin"));
    const listing = await getDB().prepare(`SELECT * FROM marketplace_listings WHERE id = ? AND status = 'active'`).bind(listing_id).first();
    if (!listing) return err("Listing not found or not active", 404, c.req.header("origin"));
    if (listing.seller_uid === uid) return err("Cannot buy your own listing", 400, c.req.header("origin"));
    const qty = quantity || 1;
    const unit_price = Number(listing.price);
    const total_price = unit_price * qty;
    const now = nowIso();
    const id = `order_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO marketplace_orders (id, listing_id, buyer_uid, seller_uid, quantity, unit_price, total_price, currency, status, shipping_address, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`).bind(id, listing_id, uid, listing.seller_uid, qty, unit_price, total_price, listing.currency, JSON.stringify(shipping_address || {}), now, now).run();
    await getDB().prepare(`INSERT INTO marketplace_escrow (id, order_id, amount, currency, status, created_at) VALUES (?, ?, ?, ?, 'held', ?)`).bind(`escrow_${id}`, id, total_price, listing.currency, now).run();
    return json({ id, listing_id, buyer_uid: uid, seller_uid: listing.seller_uid, total_price, status: 'pending', created_at: now }, 201, c.req.header("origin"));
  });

  app.get("/api/marketplace/my-orders", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM marketplace_orders WHERE buyer_uid = ? ORDER BY created_at DESC LIMIT 50`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.get("/api/marketplace/my-sales", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM marketplace_orders WHERE seller_uid = ? ORDER BY created_at DESC LIMIT 50`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.patch("/api/marketplace/orders/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { status, tracking_number } = body;
    const id = c.req.param("id");
    const order = await getDB().prepare(`SELECT * FROM marketplace_orders WHERE id = ?`).bind(id).first();
    if (!order) return err("Order not found", 404, c.req.header("origin"));
    if (order.seller_uid !== uid && order.buyer_uid !== uid) return err("Not authorized", 403, c.req.header("origin"));
    const fields: string[] = [];
    const params: unknown[] = [];
    if (status) { fields.push(`status = ?`); params.push(status); }
    if (tracking_number) { fields.push(`tracking_number = ?`); params.push(tracking_number); }
    if (status === 'shipped') { fields.push(`shipped_at = ?`); params.push(nowIso()); }
    if (status === 'delivered') { fields.push(`delivered_at = ?`); params.push(nowIso()); }
    params.push(nowIso(), id);
    await getDB().prepare(`UPDATE marketplace_orders SET ${fields.join(', ')}, updated_at = ? WHERE id = ?`).bind(...params).run();
    return json({ ok: true, id }, 200, c.req.header("origin"));
  });

  app.post("/api/marketplace/reviews", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { order_id, rating, comment } = body;
    if (!order_id || !rating) return err("order_id and rating required", 400, c.req.header("origin"));
    const order = await getDB().prepare(`SELECT * FROM marketplace_orders WHERE id = ? AND buyer_uid = ? AND status = 'delivered'`).bind(order_id, uid).first();
    if (!order) return err("Order not found, not delivered, or not yours", 404, c.req.header("origin"));
    const now = nowIso();
    const id = `review_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO marketplace_reviews (id, order_id, buyer_uid, seller_uid, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(id, order_id, uid, order.seller_uid, rating, comment || null, now).run();
    return json({ id, order_id, rating, created_at: now }, 201, c.req.header("origin"));
  });
}
