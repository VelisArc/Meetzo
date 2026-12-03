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
  
  const db = getDB();
  const gift = GIFT_CATALOG.find(g => g.id === giftId);
  
  if (!gift) return err("Gift not found", 404);
  
  // Verify recipient exists and is not blocked
  const blocked = await db.prepare(`
    SELECT 1 FROM blocks 
    WHERE (blocker_uid = ? AND blocked_uid = ?) OR (blocker_uid = ? AND blocked_uid = ?)
  `).bind(auth.uid, recipientUid, recipientUid, auth.uid).first();
  
  if (blocked) return err("Cannot send gifts to blocked users", 403);
  
  // Check gift balance
  const senderRow = await db.prepare(
    "SELECT uid, virtual_credits FROM profiles WHERE uid = ?"
  ).bind(auth.uid).first<Record<string, unknown>>();
  
  if (!senderRow) return err("Profile not found", 404);
  
  const currentCredits = typeof senderRow.virtual_credits === "number" 
    ? senderRow.virtual_credits 
    : 0;
  
  if (currentCredits < gift.priceCredits) {
    return err(`Insufficient credits. You need ${gift.priceCredits} but have ${currentCredits}`, 400);
  }
  
  // Execute gift transaction
  const timestamp = nowIso();
  const transactionId = crypto.randomUUID();
  
  await db.batch([
    db.prepare("UPDATE profiles SET virtual_credits = virtual_credits - ? WHERE uid = ?")
      .bind(gift.priceCredits, auth.uid),
    db.prepare(`
      INSERT INTO gift_transactions 
      (id, sender_uid, recipient_uid, gift_id, match_id, credits_spent, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).bind(transactionId, auth.uid, recipientUid, giftId, matchId || null, gift.priceCredits, timestamp),
    db.prepare("UPDATE profiles SET virtual_credits = COALESCE(virtual_credits, 0) + ? WHERE uid = ?")
      .bind(gift.priceCredits, recipientUid),
    db.prepare(`
      INSERT INTO notifications (uid, category, kind, title, body, url, created_at)
      VALUES (?, 'social', 'gift_received', ?, ?, ?, ?)
    `).bind(recipientUid, `You received a ${gift.name}`, `${gift.emoji} Gifted by ${auth.uid}`, `/gifts/${transactionId}`, timestamp),
  ]);
  
  return json({ 
    ok: true, 
    transactionId,
    gift,
    senderCredits: currentCredits - gift.priceCredits,
    recipientCredits: currentCredits + gift.priceCredits,
    timestamp,
  });
}

/**
 * Get gift transaction history
 */
export async function getGiftHistory(uid: string, limit = 50): Promise<Array<{
  transactionId: string;
  gift: VirtualGift;
  recipient: string;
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
    return {
      transactionId: row.transactionId as string,
      gift,
      recipient: row.recipient as string,
      sentAt: row.sent_at as string,
      matchId: row.matchId as string | undefined,
    };
  });
}

/**
 * Register virtual gifts routes
 */
export function registerVirtualGiftsRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Get available gifts
  app.get("/api/gifts", async (c) => {
    const auth = c.get("user");
    const gifts = await getAvailableGifts();
    
    // Get user's inventory if authenticated
    const userInventory: Record<string, number> = {};
    if (auth) {
      const db = getDB();
      const rows = await db.prepare(`
        SELECT gift_id, SUM(quantity) as quantity
        FROM gift_inventories
        WHERE uid = ?
        GROUP BY gift_id
      `).bind(auth.uid).all<{ gift_id: string; quantity: number }>();
      
      for (const row of (rows.results || [])) {
        userInventory[row.gift_id] = row.quantity;
      }
    }
    
    const result = gifts.map(gift => ({
      id: gift.id,
      name: gift.name,
      description: gift.description,
      rarity: gift.rarity,
      price: gift.priceCredits,
      currency: "coins",
      userOwned: userInventory[gift.id] || 0
    }));
    
    return json({ gifts: result });
  });
  
  // Get gift catalog (detailed)
  app.get("/api/gifts/catalog", async (c) => {
    const auth = c.get("user");
    const gifts = await getAvailableGifts();
    
    const result = gifts.map(gift => ({
      id: gift.id,
      name: gift.name,
      description: gift.description,
      rarity: gift.rarity,
      price: gift.priceCredits,
      currency: "coins",
      userOwned: 0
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
      SELECT gi.gift_id, gi.quantity, gi.acquired_at, g.name as gift_name, g.rarity
      FROM gift_inventories gi
      JOIN virtual_gifts g ON g.id = gi.gift_id
      WHERE gi.uid = ?
      ORDER BY g.rarity DESC, gi.quantity DESC
    `).bind(auth.uid).all<{ 
      gift_id: string; 
      quantity: number; 
      acquired_at: string;
      gift_name: string;
      rarity: string;
    }>();
    
    const inventory = [];
    const rarityCounts: Record<string, number> = {};
    
    for (const row of (rows.results || [])) {
      inventory.push({
        giftId: row.gift_id,
        quantity: row.quantity,
        gift: {
          id: row.gift_id,
          name: row.gift_name,
          rarity: row.rarity,
          description: ""
        },
        value: row.quantity * 10 // Simplified value calculation
      });
      
      rarityCounts[row.rarity] = (rarityCounts[row.rarity] || 0) + row.quantity;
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
      giftId?: string; 
      matchId?: string; 
      message?: string;
    };
    
    if (!body.giftId || !body.toUid) {
      return err("giftId and toUid required", 400);
    }
    
    return sendGift(c as AppContext, body.giftId, body.toUid, body.matchId);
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
    
    const balance = await getGiftBalance(auth.uid);
    
    return json({
      totalGifts: balance,
      collectedTypes: 0,
      rarityCounts: {}
    });
  });
  
  // Receive gift notification (internal)
  app.get("/api/gifts/receive/:transactionId", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const transactionId = c.req.param("transactionId");
    const db = getDB();
    
    const row = await db.prepare(`
      SELECT gt.*, g.name as gift_name, g.image_url, p.full_name as sender_name
      FROM gift_transactions gt
      JOIN virtual_gifts g ON g.id = gt.gift_id
      JOIN profiles p ON p.uid = gt.sender_uid
      WHERE gt.id = ? AND gt.recipient_uid = ?
    `).bind(transactionId, auth.uid).first<Record<string, unknown>>();
    
    if (!row) return err("Gift not found", 404);
    
    return json({
      gift: {
        id: row.gift_id,
        name: row.gift_name,
        imageUrl: row.image_url,
        emoji: "", // Would be from gifts table
      },
      sender: row.sender_name,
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
