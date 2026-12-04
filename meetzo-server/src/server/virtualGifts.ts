/**
 * Virtual Gifts Module
 * 
 * Social expression system allowing users to send digital gifts to each other
 * within matches and conversations.
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { recordGamificationActivity } from "./gamification.js";

type AppContext = Context<{ Variables: AppVariables }>;

interface VirtualGift {
  id: string;
  name: string;
  description: string;
  imageUrl: string;
  priceCredits: number;
  rarity: "common" | "uncommon" | "rare" | "epic" | "legendary";
  emoji: string;
  animationUrl?: string;
  effect?: string;
  availableFor: "chat" | "match" | "birthday" | "anniversary" | "any" | "romance" | "celebration";
  createdAt?: string;
  updatedAt?: string;
}

interface GiftTransaction {
  id: string;
  senderUid: string;
  recipientUid: string;
  giftId: string;
  matchId?: string;
  creditsSpent: number;
  sentAt: string;
}

// Static gift catalog - in production this would be in database
const GIFT_CATALOG: VirtualGift[] = [
  {
    id: "gift_heart",
    name: "Red Heart",
    description: "A classic red heart to show you care",
    imageUrl: "/gifts/heart.png",
    priceCredits: 5,
    rarity: "common",
    emoji: "❤️",
    availableFor: "any",
  },
  {
    id: "gift_rose",
    name: "Red Rose",
    description: "A romantic red rose",
    imageUrl: "/gifts/rose.png",
    priceCredits: 15,
    rarity: "uncommon",
    emoji: "🌹",
    availableFor: "romance",
  },
  {
    id: "gift_smile",
    name: "Smiling Face",
    description: "A cheerful smiling face",
    imageUrl: "/gifts/smile.png",
    priceCredits: 3,
    rarity: "common",
    emoji: "😊",
    availableFor: "any",
  },
  {
    id: "gift_star",
    name: "Shooting Star",
    description: "Make a wish with a shooting star",
    imageUrl: "/gifts/star.png",
    priceCredits: 25,
    rarity: "rare",
    emoji: "⭐",
    availableFor: "any",
  },
  {
    id: "gift_fireworks",
    name: "Fireworks",
    description: "Celebrate with spectacular fireworks",
    imageUrl: "/gifts/fireworks.png",
    priceCredits: 50,
    rarity: "epic",
    emoji: "🎆",
    availableFor: "celebration",
  },
  {
    id: "gift_flower_bouquet",
    name: "Flower Bouquet",
    description: "A beautiful bouquet of mixed flowers",
    imageUrl: "/gifts/bouquet.png",
    priceCredits: 30,
    rarity: "rare",
    emoji: "💐",
    availableFor: "romance",
  },
  {
    id: "gift_moon",
    name: "Crescent Moon",
    description: "A peaceful crescent moon",
    imageUrl: "/gifts/moon.png",
    priceCredits: 20,
    rarity: "uncommon",
    emoji: "🌙",
    availableFor: "any",
  },
  {
    id: "gift_cake",
    name: "Birthday Cake",
    description: "Celebrate a special birthday",
    imageUrl: "/gifts/cake.png",
    priceCredits: 35,
    rarity: "uncommon",
    emoji: "🎂",
    availableFor: "birthday",
  },
  {
    id: "gift_champagne",
    name: "Champagne",
    description: "Pop the cork! A toast to happiness",
    imageUrl: "/gifts/champagne.png",
    priceCredits: 40,
    rarity: "uncommon",
    emoji: "🍾",
    availableFor: "anniversary",
  },
  {
    id: "gift_gift_box",
    name: "Gift Box",
    description: "A mysterious wrapped gift",
    imageUrl: "/gifts/box.png",
    priceCredits: 10,
    rarity: "common",
    emoji: "🎁",
    availableFor: "any",
  },
  {
    id: "gift_kiss",
    name: "Gentle Kiss",
    description: "A sweet smooch",
    imageUrl: "/gifts/kiss.png",
    priceCredits: 12,
    rarity: "uncommon",
    emoji: "💋",
    availableFor: "romance",
  },
  {
    id: "gift_comet",
    name: "Comet",
    description: "Make a wish as it passes by",
    imageUrl: "/gifts/comet.png",
    priceCredits: 30,
    rarity: "rare",
    emoji: "☄️",
    availableFor: "any",
  },
];

/**
 * Get available virtual gifts
 */
export async function getAvailableGifts(): Promise<VirtualGift[]> {
  return GIFT_CATALOG;
}

/**
 * Get user's gift balance
 */
export async function getGiftBalance(uid: string): Promise<number> {
  const db = getDB();
  const row = await db.prepare(
    "SELECT virtual_credits FROM profiles WHERE uid = ?"
  ).bind(uid).first<{ virtual_credits: number }>();
  
  return row?.virtual_credits || 0;
}

/**
 * Send a virtual gift
 */
export async function sendGift(
  c: AppContext,
  giftId: string,
  recipientUid: string,
  matchId?: string
): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return err("Unauthorized", 401);

  const normalizedGiftId = typeof giftId === "string" ? giftId.trim() : "";
  const normalizedRecipientUid = typeof recipientUid === "string" ? recipientUid.trim() : "";
  const normalizedMatchId = typeof matchId === "string" ? matchId.trim() : "";
  if (!normalizedGiftId || normalizedGiftId.length > 128 || !normalizedRecipientUid || normalizedRecipientUid.length > 128) {
    return err("giftId and toUid required", 400);
  }
  if (normalizedMatchId.length > 128) return err("Invalid match", 400);
  if (normalizedRecipientUid === auth.uid) return err("Cannot send gifts to yourself", 400);

  const gift = GIFT_CATALOG.find(g => g.id === normalizedGiftId);
  if (!gift) return err("Gift not found", 404);

  const db = getDB();
  const timestamp = nowIso();
  const transactionId = crypto.randomUUID();

  try {
    const tx = db.raw.transaction(() => {
      const profiles = db.raw.prepare(
        "SELECT uid, full_name, virtual_credits FROM profiles WHERE uid IN (?, ?)"
      ).all(auth.uid, normalizedRecipientUid) as Array<{ uid: string; full_name: string | null; virtual_credits: number | null }>;
      const sender = profiles.find((p) => p.uid === auth.uid);
      const recipient = profiles.find((p) => p.uid === normalizedRecipientUid);
      if (!sender) throw new Error("gift_sender_not_found");
      if (!recipient) throw new Error("gift_recipient_not_found");

      const blocked = db.raw.prepare(`
        SELECT 1 FROM blocks
        WHERE (blocker_uid = ? AND blocked_uid = ?)
           OR (blocker_uid = ? AND blocked_uid = ?)
        LIMIT 1
      `).get(auth.uid, normalizedRecipientUid, normalizedRecipientUid, auth.uid);
      if (blocked) throw new Error("gift_blocked");

      if (normalizedMatchId) {
        const match = db.raw.prepare(`
          SELECT 1 FROM matches m
          WHERE m.id = ?
            AND EXISTS (
              SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END)
              WHERE value = ?
            )
            AND EXISTS (
              SELECT 1 FROM json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END)
              WHERE value = ?
            )
          LIMIT 1
        `).get(normalizedMatchId, auth.uid, normalizedRecipientUid);
        if (!match) throw new Error("gift_match_invalid");
      }

      const senderCredits = Number(sender.virtual_credits ?? 0);
      const recipientCredits = Number(recipient.virtual_credits ?? 0);
      if (!Number.isFinite(senderCredits) || senderCredits < gift.priceCredits) {
        throw new Error(`gift_insufficient_credits:${Math.max(0, Math.trunc(senderCredits))}`);
      }

      const debit = db.raw.prepare(
        "UPDATE profiles SET virtual_credits = COALESCE(virtual_credits, 0) - ? WHERE uid = ? AND COALESCE(virtual_credits, 0) >= ?"
      ).run(gift.priceCredits, auth.uid, gift.priceCredits);
      if (Number(debit.changes) !== 1) {
        throw new Error(`gift_insufficient_credits:${Math.max(0, Math.trunc(senderCredits))}`);
      }

      db.raw.prepare(
        "UPDATE profiles SET virtual_credits = COALESCE(virtual_credits, 0) + ? WHERE uid = ?"
      ).run(gift.priceCredits, normalizedRecipientUid);

      db.raw.prepare(`
        INSERT INTO gift_transactions
          (id, sender_uid, recipient_uid, gift_id, match_id, credits_spent, sent_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(transactionId, auth.uid, normalizedRecipientUid, normalizedGiftId, normalizedMatchId || null, gift.priceCredits, timestamp);

      db.raw.prepare(`
        INSERT INTO gift_inventories (uid, gift_id, quantity, acquired_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = quantity + 1, acquired_at = excluded.acquired_at
      `).run(normalizedRecipientUid, normalizedGiftId, timestamp);

      const senderName = sender.full_name?.trim() || "Someone";
      db.raw.prepare(`
        INSERT INTO notifications
          (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, dedupe_key, created_at)
        VALUES (?, ?, 'social', 'gift_received', ?, ?, ?, ?, 'virtual_gift', ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        normalizedRecipientUid,
        `You received a ${gift.name}`,
        `${gift.emoji} Gifted by ${senderName}`,
        `/gifts/${transactionId}`,
        auth.uid,
        transactionId,
        `gift_received:${transactionId}`,
        timestamp
      );

      return {
        senderCredits: senderCredits - gift.priceCredits,
        recipientCredits: recipientCredits + gift.priceCredits,
      };
    });

    const balances = (tx as unknown as {
      immediate: () => { senderCredits: number; recipientCredits: number };
    }).immediate();

    return json({
      ok: true,
      id: transactionId,
      transactionId,
      gift,
      ...balances,
      timestamp,
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    if (reason === "gift_sender_not_found") return err("Profile not found", 404);
    if (reason === "gift_recipient_not_found") return err("Recipient not found", 404);
    if (reason === "gift_blocked") return err("Cannot send gifts to blocked users", 403);
    if (reason === "gift_match_invalid") return err("That match does not include both members", 403);
    if (reason.startsWith("gift_insufficient_credits:")) {
      const current = reason.split(":")[1] || "0";
      return err(`Insufficient credits. You need ${gift.priceCredits} but have ${current}`, 400);
    }
    return err("Gift could not be sent. Please try again.", 500);
  }
}

/**
 * Get gift transaction history
 */
export async function getGiftHistory(uid: string, limit = 50): Promise<Array<{
  transactionId: string;
  gift: VirtualGift;
  recipient: string;
  recipientUid: string;
  sentAt: string;
  matchId?: string;
}>> {
  const db = getDB();
  
  const rows = await db.prepare(`
    SELECT gt.id as transactionId, gt.gift_id, gt.recipient_uid, gt.sent_at, gt.match_id, p.full_name
    FROM gift_transactions gt
    JOIN profiles p ON p.uid = gt.recipient_uid
    WHERE gt.sender_uid = ?
    ORDER BY gt.sent_at DESC
    LIMIT ?
  `).bind(uid, limit).all<Record<string, unknown>>();
  
  const giftMap = new Map(GIFT_CATALOG.map(g => [g.id, g]));
  
  return (rows.results || []).map((row) => {
    const gift = giftMap.get(row.gift_id as string) || GIFT_CATALOG[0];
    const recipientUid = String(row.recipient_uid || "");
    const recipientName = typeof row.full_name === "string" && row.full_name.trim()
      ? row.full_name.trim()
      : recipientUid;
    return {
      transactionId: String(row.transactionId || ""),
      gift,
      recipient: recipientName,
      recipientUid,
      sentAt: String(row.sent_at || ""),
      matchId: typeof row.match_id === "string" && row.match_id ? row.match_id : undefined,
    };
  });
}

/**
 * Register virtual gifts routes
 */
export function registerVirtualGiftsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  const giftMap = new Map(GIFT_CATALOG.map(g => [g.id, g]));

  const loadUserInventoryMap = async (uid: string | undefined): Promise<Record<string, number>> => {
    const map: Record<string, number> = {};
    if (!uid) return map;
    const rows = await getDB().prepare(`
      SELECT gift_id, SUM(quantity) as quantity
      FROM gift_inventories
      WHERE uid = ?
      GROUP BY gift_id
    `).bind(uid).all<{ gift_id: string; quantity: number }>();
    for (const row of (rows.results || [])) {
      map[row.gift_id] = Number(row.quantity || 0);
    }
    return map;
  };

  // Get available gifts
  app.get("/api/gifts", async (c) => {
    const auth = c.get("user");
    const category = (c.req.query("category") || "").trim().toLowerCase();
    const gifts = (await getAvailableGifts()).filter(
      (g) => !category || g.availableFor === category || g.rarity === category
    );
    const userInventory = await loadUserInventoryMap(auth?.uid);
    
    const result = gifts.map(gift => ({
      id: gift.id,
      name: gift.name,
      description: gift.description,
      rarity: gift.rarity,
      price: gift.priceCredits,
      emoji: gift.emoji,
      availableFor: gift.availableFor,
      currency: "coins",
      userOwned: userInventory[gift.id] || 0
    }));
    
    return json({ gifts: result });
  });
  
  // Get gift catalog (detailed)
  app.get("/api/gifts/catalog", async (c) => {
    const auth = c.get("user");
    const category = (c.req.query("category") || "").trim().toLowerCase();
    const gifts = (await getAvailableGifts()).filter(
      (g) => !category || g.availableFor === category || g.rarity === category
    );
    const userInventory = await loadUserInventoryMap(auth?.uid);
    
    const result = gifts.map(gift => ({
      id: gift.id,
      name: gift.name,
      description: gift.description,
      rarity: gift.rarity,
      price: gift.priceCredits,
      emoji: gift.emoji,
      imageUrl: gift.imageUrl,
      availableFor: gift.availableFor,
      currency: "coins",
      userOwned: userInventory[gift.id] || 0
    }));
    
    return json({ gifts: result });
  });
  
  // Get user balance
  app.get("/api/gifts/balance", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const balance = await getGiftBalance(auth.uid);
    return json({ credits: balance });
  });
  
  // Get gift inventory
  app.get("/api/gifts/inventory", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const db = getDB();
    const rows = await db.prepare(`
      SELECT gi.gift_id, gi.quantity, gi.acquired_at, g.name as gift_name, g.rarity, g.description
      FROM gift_inventories gi
      LEFT JOIN virtual_gifts g ON g.id = gi.gift_id
      WHERE gi.uid = ? AND gi.quantity > 0
      ORDER BY gi.quantity DESC
    `).bind(auth.uid).all<{ 
      gift_id: string; 
      quantity: number; 
      acquired_at: string;
      gift_name: string | null;
      rarity: string | null;
      description: string | null;
    }>();
    
    const inventory = [];
    const rarityCounts: Record<string, number> = {};
    
    for (const row of (rows.results || [])) {
      const catalog = giftMap.get(row.gift_id);
      const rarity = row.rarity || catalog?.rarity || "common";
      const name = row.gift_name || catalog?.name || row.gift_id;
      const description = row.description || catalog?.description || "";
      const unitValue = catalog?.priceCredits ?? 10;
      inventory.push({
        giftId: row.gift_id,
        quantity: Number(row.quantity || 0),
        gift: {
          id: row.gift_id,
          name,
          rarity,
          description,
        },
        value: Number(row.quantity || 0) * unitValue,
      });
      
      rarityCounts[rarity] = (rarityCounts[rarity] || 0) + Number(row.quantity || 0);
    }
    
    return json({
      uid: auth.uid,
      inventory,
      collection: {
        totalGifts: inventory.reduce((sum, i) => sum + i.quantity, 0),
        collectedTypes: inventory.length,
        rarityCounts
      }
    });
  });
  
  // Send a gift
  app.post("/api/gifts/send", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({})) as { 
      toUid?: string; 
      recipientUid?: string;
      giftId?: string; 
      matchId?: string; 
      message?: string;
    };
    const recipientUid = body.toUid || body.recipientUid;
    
    if (!body.giftId || !recipientUid) {
      return err("giftId and toUid required", 400);
    }
    
    return sendGift(c as AppContext, body.giftId, recipientUid, body.matchId);
  });
  
  // Gift history
  app.get("/api/gifts/history", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(Number(c.req.query("limit") || 50), 100);
    const history = await getGiftHistory(auth.uid, limit);
    
    return json({ transactions: history });
  });
  
  // Get collection progress
  app.get("/api/gifts/collection", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const [rows, balance] = await Promise.all([
      getDB().prepare(`
        SELECT gi.gift_id, gi.quantity, g.rarity
        FROM gift_inventories gi
        LEFT JOIN virtual_gifts g ON g.id = gi.gift_id
        WHERE gi.uid = ? AND gi.quantity > 0
      `).bind(auth.uid).all<{ gift_id: string; quantity: number; rarity: string | null }>(),
      getGiftBalance(auth.uid),
    ]);

    const rarityCounts: Record<string, number> = {};
    let totalGifts = 0;
    const collectedIds = new Set<string>();
    for (const row of rows.results || []) {
      const qty = Number(row.quantity || 0);
      if (qty <= 0) continue;
      collectedIds.add(row.gift_id);
      totalGifts += qty;
      const rarity = row.rarity || giftMap.get(row.gift_id)?.rarity || "common";
      rarityCounts[rarity] = (rarityCounts[rarity] || 0) + qty;
    }

    return json({
      totalGifts,
      collectedTypes: collectedIds.size,
      totalCatalogTypes: GIFT_CATALOG.length,
      rarityCounts,
      credits: balance,
    });
  });
  
  // Receive gift notification (internal)
  app.get("/api/gifts/receive/:transactionId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const transactionId = c.req.param("transactionId");
    const db = getDB();
    
    const row = await db.prepare(`
      SELECT gt.*, g.name as gift_name, g.image_url, g.emoji as db_emoji, g.rarity as db_rarity, p.full_name as sender_name
      FROM gift_transactions gt
      LEFT JOIN virtual_gifts g ON g.id = gt.gift_id
      LEFT JOIN profiles p ON p.uid = gt.sender_uid
      WHERE gt.id = ? AND gt.recipient_uid = ?
    `).bind(transactionId, auth.uid).first<Record<string, unknown>>();
    
    if (!row) return err("Gift not found", 404);
    const catalog = giftMap.get(String(row.gift_id || ""));
    
    return json({
      gift: {
        id: row.gift_id,
        name: row.gift_name || catalog?.name || String(row.gift_id || "Gift"),
        imageUrl: row.image_url || catalog?.imageUrl || "",
        emoji: row.db_emoji || catalog?.emoji || "🎁",
        rarity: row.db_rarity || catalog?.rarity || "common",
      },
      sender: row.sender_name || row.sender_uid,
      sentAt: row.sent_at,
    });
  });
}

// Export types
export type { VirtualGift, GiftTransaction };

export const VIRTUAL_GIFTS_MODULE = {
  version: "1.0.0",
  description: "Virtual gifts system for social expression",
  defaultGifts: GIFT_CATALOG.length,
  rarities: ["common", "uncommon", "rare", "epic", "legendary"] as const,
  categories: ["chat", "match", "birthday", "anniversary", "any"] as const,
};

export const _virtualGiftsModule = VIRTUAL_GIFTS_MODULE;
