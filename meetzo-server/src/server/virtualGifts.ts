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
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";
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

// Sticker catalog shared by both clients.
const GIFT_CATALOG: VirtualGift[] = [
  {
    id: "gift_heart",
    name: "Red Heart",
    description: "A classic red heart to show you care",
    imageUrl: "/gifts/heart.png",
    priceCredits: 25,
    rarity: "common",
    emoji: "❤️",
    availableFor: "any",
  },
  {
    id: "gift_rose",
    name: "Red Rose",
    description: "A romantic red rose",
    imageUrl: "/gifts/rose.png",
    priceCredits: 75,
    rarity: "uncommon",
    emoji: "🌹",
    availableFor: "romance",
  },
  {
    id: "gift_smile",
    name: "Smiling Face",
    description: "A cheerful smiling face",
    imageUrl: "/gifts/smile.png",
    priceCredits: 15,
    rarity: "common",
    emoji: "😊",
    availableFor: "any",
  },
  {
    id: "gift_star",
    name: "Shooting Star",
    description: "Make a wish with a shooting star",
    imageUrl: "/gifts/star.png",
    priceCredits: 125,
    rarity: "rare",
    emoji: "⭐",
    availableFor: "any",
  },
  {
    id: "gift_fireworks",
    name: "Fireworks",
    description: "Celebrate with spectacular fireworks",
    imageUrl: "/gifts/fireworks.png",
    priceCredits: 250,
    rarity: "epic",
    emoji: "🎆",
    availableFor: "celebration",
  },
  {
    id: "gift_flower_bouquet",
    name: "Flower Bouquet",
    description: "A beautiful bouquet of mixed flowers",
    imageUrl: "/gifts/bouquet.png",
    priceCredits: 150,
    rarity: "rare",
    emoji: "💐",
    availableFor: "romance",
  },
  {
    id: "gift_moon",
    name: "Crescent Moon",
    description: "A peaceful crescent moon",
    imageUrl: "/gifts/moon.png",
    priceCredits: 100,
    rarity: "uncommon",
    emoji: "🌙",
    availableFor: "any",
  },
  {
    id: "gift_cake",
    name: "Birthday Cake",
    description: "Celebrate a special birthday",
    imageUrl: "/gifts/cake.png",
    priceCredits: 175,
    rarity: "uncommon",
    emoji: "🎂",
    availableFor: "birthday",
  },
  {
    id: "gift_champagne",
    name: "Champagne",
    description: "Pop the cork! A toast to happiness",
    imageUrl: "/gifts/champagne.png",
    priceCredits: 200,
    rarity: "uncommon",
    emoji: "🍾",
    availableFor: "anniversary",
  },
  {
    id: "gift_gift_box",
    name: "Gift Box",
    description: "A mysterious wrapped gift",
    imageUrl: "/gifts/box.png",
    priceCredits: 50,
    rarity: "common",
    emoji: "🎁",
    availableFor: "any",
  },
  {
    id: "gift_kiss",
    name: "Gentle Kiss",
    description: "A sweet smooch",
    imageUrl: "/gifts/kiss.png",
    priceCredits: 60,
    rarity: "uncommon",
    emoji: "💋",
    availableFor: "romance",
  },
  {
    id: "gift_comet",
    name: "Comet",
    description: "Make a wish as it passes by",
    imageUrl: "/gifts/comet.png",
    priceCredits: 150,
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
    "SELECT MAX(0, COALESCE(p.virtual_credits, 0)) + MAX(0, COALESCE(w.coins_balance, 0)) AS balance FROM profiles p LEFT JOIN user_wallets w ON w.uid = p.uid WHERE p.uid = ?"
  ).bind(uid).first<{ balance: number }>();
  return row?.balance ?? 0;
}

/**
 * Send a virtual gift
 */
export async function sendGift(
  c: AppContext,
  giftId: string,
  recipientUid: string,
  matchId?: string,
  options: { message?: string; requestId?: string; expectedPrice?: number } = {}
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
  if (options.requestId !== undefined && (typeof options.requestId !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(options.requestId))) {
    return err("Invalid gift request", 400);
  }
  const message = typeof options.message === "string" ? options.message.trim().slice(0, 280) || null : null;
  if (normalizedRecipientUid === auth.uid) return err("Cannot send gifts to yourself", 400);

  const gift = GIFT_CATALOG.find(g => g.id === normalizedGiftId);
  if (!gift) return err("Gift not found", 404);

  const db = getDB();
  const limited = await checkRateLimit(db, "gift-send:" + auth.uid, 30, 60_000, true);
  if (!limited.allowed) return err("Too many gift attempts. Try again in a minute.", 429);
  const timestamp = nowIso();
  const transactionId = crypto.randomUUID();

  try {
    const tx = db.raw.transaction(() => {
      if (options.requestId) {
        const previous = db.raw.prepare(`
          SELECT id, recipient_uid, gift_id, match_id, message, credits_spent, sent_at
          FROM gift_transactions WHERE sender_uid = ? AND request_id = ?
        `).get(auth.uid, options.requestId) as
          { id: string; recipient_uid: string; gift_id: string; match_id: string | null; message: string | null; credits_spent: number; sent_at: string } | undefined;
        if (previous) {
          if (previous.recipient_uid !== normalizedRecipientUid || previous.gift_id !== normalizedGiftId ||
              previous.message !== message) {
            throw new Error("gift_request_conflict");
          }
          return { previous };
        }
      }
      if (options.expectedPrice !== undefined && options.expectedPrice !== gift.priceCredits) throw new Error("gift_price_changed");

      const profiles = db.raw.prepare(`
        SELECT p.uid, p.full_name, p.virtual_credits, p.incognito, p.moderation_status, COALESCE(w.coins_balance, 0) AS coins
        FROM profiles p LEFT JOIN user_wallets w ON w.uid = p.uid WHERE p.uid IN (?, ?)
      `).all(auth.uid, normalizedRecipientUid) as Array<{
        uid: string; full_name: string | null; virtual_credits: number | null; coins: number; incognito: number; moderation_status: string;
      }>;
      const sender = profiles.find((p) => p.uid === auth.uid);
      const recipient = profiles.find((p) => p.uid === normalizedRecipientUid);
      if (!sender) throw new Error("gift_sender_not_found");
      if (!recipient || recipient.incognito || recipient.moderation_status === "banned") throw new Error("gift_recipient_not_found");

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

      const legacyBalance = Math.max(0, sender.virtual_credits ?? 0);
      const senderCredits = legacyBalance + Math.max(0, sender.coins);
      const recipientCredits = Math.max(0, recipient.virtual_credits ?? 0) + Math.max(0, recipient.coins);
      if (senderCredits < gift.priceCredits) throw new Error(`gift_insufficient_credits:${senderCredits}`);
      if (!Number.isSafeInteger(recipientCredits + gift.priceCredits)) throw new Error("gift_balance_limit");

      const legacySpent = Math.min(legacyBalance, gift.priceCredits);
      const coinsSpent = gift.priceCredits - legacySpent;
      if (legacySpent > 0) {
        db.raw.prepare("UPDATE profiles SET virtual_credits = virtual_credits - ? WHERE uid = ?").run(legacySpent, auth.uid);
        db.raw.prepare("UPDATE profiles SET virtual_credits = COALESCE(virtual_credits, 0) + ? WHERE uid = ?").run(legacySpent, normalizedRecipientUid);
      }
      if (coinsSpent > 0) {
        db.raw.prepare(`UPDATE user_wallets SET coins_balance = coins_balance - ?, total_coins_spent = total_coins_spent + ?,
          updated_at = ? WHERE uid = ?`).run(coinsSpent, coinsSpent, timestamp, auth.uid);
        db.raw.prepare(`
          INSERT INTO user_wallets (uid, coins_balance, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(uid) DO UPDATE SET coins_balance = coins_balance + excluded.coins_balance, updated_at = excluded.updated_at
        `).run(normalizedRecipientUid, coinsSpent, timestamp);
        const record = db.raw.prepare(`
          INSERT INTO wallet_transactions (id, uid, type, currency, amount, balance_after, description, reference_id, reference_type, created_at)
          VALUES (?, ?, ?, 'coins', ?, ?, ?, ?, 'gift', ?)
        `);
        record.run(crypto.randomUUID(), auth.uid, "gift_sent", -coinsSpent, sender.coins - coinsSpent, `Sent ${gift.name}`, transactionId, timestamp);
        record.run(crypto.randomUUID(), normalizedRecipientUid, "gift_received", coinsSpent, recipient.coins + coinsSpent, `Received ${gift.name}`, transactionId, timestamp);
      }

      db.raw.prepare(`
        INSERT INTO gift_transactions
          (id, sender_uid, recipient_uid, gift_id, match_id, credits_spent, sent_at, message, request_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(transactionId, auth.uid, normalizedRecipientUid, normalizedGiftId, normalizedMatchId || null,
        gift.priceCredits, timestamp, message, options.requestId ?? null);

      db.raw.prepare(`
        INSERT INTO gift_inventories (uid, gift_id, quantity, acquired_at)
        VALUES (?, ?, 1, ?)
        ON CONFLICT(uid, gift_id) DO UPDATE SET quantity = quantity + 1, acquired_at = excluded.acquired_at
      `).run(normalizedRecipientUid, normalizedGiftId, timestamp);

      const senderName = sender.full_name?.trim() || "Someone";

      return {
        senderName,
        senderCredits: senderCredits - gift.priceCredits,
        recipientCredits: recipientCredits + gift.priceCredits,
      };
    });

    const balances = tx.immediate();
    if ("previous" in balances && balances.previous) {
      const previous = balances.previous;
      return json(c, {
        ok: true,
        id: previous.id,
        transactionId: previous.id,
        gift: { ...gift, priceCredits: previous.credits_spent },
        senderCredits: await getGiftBalance(auth.uid),
        timestamp: previous.sent_at,
      });
    }

    await createNotification({
      uid: normalizedRecipientUid,
      category: "social",
      kind: "gift_received",
      title: `You received a ${gift.name}`,
      body: `${gift.emoji} Gifted by ${balances.senderName}`,
      url: "/gifts",
      actorUid: auth.uid,
      entityType: "virtual_gift",
      entityId: transactionId,
      dedupeKey: `gift_received:${transactionId}`,
    }).catch(() => {});

    void recordGamificationActivity(auth.uid, "gift_sent", transactionId).catch(() => {});
    return json({
      ok: true,
      id: transactionId,
      transactionId,
      gift,
      senderCredits: balances.senderCredits,
      recipientCredits: balances.recipientCredits,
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
      return err(`You need ${gift.priceCredits} credits. Your balance is ${current}.`, 402);
    }
    if (reason === "gift_price_changed") return err("This gift's price has changed. Close the dialog and refresh.", 409);
    if (reason === "gift_request_conflict") return err("This gift request has already been used", 409);
    if (reason === "gift_balance_limit") return err("This recipient has reached their credit limit", 409);
    return err("Gift could not be sent. Please try again.", 500);
  }
}

function parseFirstProfilePhoto(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && typeof arr[0] === "string" && arr[0].trim()) {
      return arr[0].trim();
    }
  } catch { /* ignore */ }
  return null;
}

export async function getGiftHistorySummary(uid: string) {
  const row = await getDB().prepare(`
    SELECT
      COUNT(*) AS total_transactions,
      SUM(CASE WHEN sender_uid = ? THEN 1 ELSE 0 END) AS sent_count,
      SUM(CASE WHEN recipient_uid = ? THEN 1 ELSE 0 END) AS received_count,
      COALESCE(SUM(CASE WHEN sender_uid = ? THEN credits_spent ELSE 0 END), 0) AS credits_spent,
      COALESCE(SUM(CASE WHEN recipient_uid = ? THEN credits_spent ELSE 0 END), 0) AS credits_received
    FROM gift_transactions
    WHERE sender_uid = ? OR recipient_uid = ?
  `).bind(uid, uid, uid, uid, uid, uid).first<{
    total_transactions: number;
    sent_count: number;
    received_count: number;
    credits_spent: number;
    credits_received: number;
  }>();
  return {
    totalTransactions: Number(row?.total_transactions ?? 0),
    sentCount: Number(row?.sent_count ?? 0),
    receivedCount: Number(row?.received_count ?? 0),
    creditsSpent: Number(row?.credits_spent ?? 0),
    creditsReceived: Number(row?.credits_received ?? 0),
  };
}

/**
 * Get gift transaction history
 */
export async function getGiftHistory(uid: string, limit = 50, direction: "all" | "sent" | "received" = "all") {
  const whereClause =
    direction === "sent"
      ? "gt.sender_uid = ?"
      : direction === "received"
        ? "gt.recipient_uid = ?"
        : "(gt.sender_uid = ? OR gt.recipient_uid = ?)";
  const whereParams = direction === "all" ? [uid, uid] : [uid];

  const rows = await getDB().prepare(`
    SELECT gt.id, gt.gift_id, gt.sender_uid, gt.recipient_uid, gt.sent_at, gt.match_id, gt.message, gt.credits_spent,
      p.uid AS partner_uid, p.full_name AS partner_name, p.photos AS partner_photos,
      p.age AS partner_age, p.city AS partner_city, p.location AS partner_location, p.verified AS partner_verified
    FROM gift_transactions gt
    LEFT JOIN profiles p ON p.uid = CASE WHEN gt.sender_uid = ? THEN gt.recipient_uid ELSE gt.sender_uid END
    WHERE ${whereClause}
    ORDER BY gt.sent_at DESC, gt.id DESC LIMIT ?
  `).bind(uid, ...whereParams, limit).all<{
    id: string; gift_id: string; sender_uid: string; recipient_uid: string; sent_at: string; match_id: string | null;
    message: string | null; credits_spent: number;
    partner_uid: string | null; partner_name: string | null; partner_photos: string | null;
    partner_age: number | null; partner_city: string | null; partner_location: string | null; partner_verified: string | null;
  }>();

  return (rows.results || []).map((row) => {
    const gift = GIFT_CATALOG.find((item) => item.id === row.gift_id);
    const isSent = row.sender_uid === uid;
    const partnerUid = row.partner_uid || (isSent ? row.recipient_uid : row.sender_uid) || null;
    const partnerPhoto = parseFirstProfilePhoto(row.partner_photos);
    const partnerVerified = row.partner_verified === "verified" || row.partner_verified === "true" || row.partner_verified === "1";
    return {
      id: row.id,
      transactionId: row.id,
      fromUid: row.sender_uid,
      toUid: row.recipient_uid,
      recipientUid: row.recipient_uid,
      recipient: isSent ? row.partner_name : null,
      partnerUid,
      partnerName: row.partner_name,
      partnerPhoto,
      partnerAge: typeof row.partner_age === "number" ? row.partner_age : null,
      partnerCity: row.partner_city || null,
      partnerLocation: row.partner_location || null,
      partnerVerified,
      direction: isSent ? "sent" as const : "received" as const,
      giftId: row.gift_id,
      giftName: gift?.name ?? row.gift_id,
      giftEmoji: gift?.emoji ?? "🎁",
      giftRarity: gift?.rarity ?? "common",
      giftCategory: gift?.availableFor ?? "any",
      gift,
      message: row.message,
      matchId: row.match_id,
      createdAt: row.sent_at,
      sentAt: row.sent_at,
      creditsSpent: Number(row.credits_spent ?? gift?.priceCredits ?? 0),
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
      currency: "credits",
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
      currency: "credits",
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
  
  app.get("/api/gifts/recipients", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    const uid = auth.uid;
    const rows = await getDB().prepare(`
      WITH connected(uid, match_id) AS (
        SELECT partner.uid, m.id FROM match_participants own
        JOIN matches m ON m.id = own.match_id
        JOIN match_participants partner ON partner.match_id = m.id AND partner.uid != own.uid
        WHERE own.uid = ?
        UNION ALL
        SELECT addressee_uid, NULL FROM friend_connections WHERE requester_uid = ? AND status = 'accepted'
        UNION ALL
        SELECT requester_uid, NULL FROM friend_connections WHERE addressee_uid = ? AND status = 'accepted'
      )
      SELECT p.uid, p.full_name AS name, p.photos, MAX(connected.match_id) AS matchId
      FROM connected JOIN profiles p ON p.uid = connected.uid
      WHERE p.uid != ? AND COALESCE(p.incognito, 0) = 0 AND COALESCE(p.moderation_status, 'clear') != 'banned'
        AND NOT EXISTS (
          SELECT 1 FROM blocks b WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid)
                                      OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)
        )
      GROUP BY p.uid ORDER BY p.full_name COLLATE NOCASE, p.uid
    `).bind(uid, uid, uid, uid, uid, uid).all<{ uid: string; name: string | null; photos: string | null; matchId: string | null }>();
    const recipients = (rows.results ?? []).map((r) => {
      let photo: string | null = null;
      try {
        const arr = JSON.parse(r.photos || "[]");
        if (Array.isArray(arr) && typeof arr[0] === "string") photo = arr[0];
      } catch { /* ignore */ }
      return { uid: r.uid, name: r.name, matchId: r.matchId, photo };
    });
    return json(c, { recipients });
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
      const name = catalog?.name || row.gift_name || row.gift_id;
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
          emoji: catalog?.emoji || "🎁",
          price: unitValue,
          availableFor: catalog?.availableFor || "any",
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
    if (!(await isProfileSetupComplete(auth.uid))) {
      return c.json(profileIncompletePayload(), 403);
    }
    
    const body = await c.req.json().catch(() => ({})) as { 
      toUid?: string; 
      recipientUid?: string;
      giftId?: string; 
      matchId?: string; 
      message?: string;
      requestId?: string;
      expectedPrice?: number;
    };
    const recipientUid = body.toUid || body.recipientUid;
    
    if (!body.giftId || !recipientUid) {
      return err("giftId and toUid required", 400);
    }
    
    return sendGift(c, body.giftId, recipientUid, body.matchId, body);
  });
  
  // Gift history
  app.get("/api/gifts/history", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, Math.floor(Number(c.req.query("limit")) || 50)));
    const rawDir = (c.req.query("direction") || "all").trim().toLowerCase();
    const direction = rawDir === "sent" || rawDir === "received" ? rawDir : "all";
    const [history, summary] = await Promise.all([
      getGiftHistory(auth.uid, limit, direction),
      getGiftHistorySummary(auth.uid),
    ]);
    
    return json({ transactions: history, summary });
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
      SELECT gt.*, g.name as gift_name, g.image_url, g.emoji as db_emoji, g.rarity as db_rarity,
        p.full_name as sender_name, p.photos as sender_photos, p.age as sender_age, p.verified as sender_verified
      FROM gift_transactions gt
      LEFT JOIN virtual_gifts g ON g.id = gt.gift_id
      LEFT JOIN profiles p ON p.uid = gt.sender_uid
      WHERE gt.id = ? AND gt.recipient_uid = ?
    `).bind(transactionId, auth.uid).first<Record<string, unknown>>();
    
    if (!row) return err("Gift not found", 404);
    const catalog = giftMap.get(String(row.gift_id || ""));
    const senderPhoto = parseFirstProfilePhoto(typeof row.sender_photos === "string" ? row.sender_photos : null);
    
    return json({
      id: transactionId,
      giftId: row.gift_id,
      giftName: catalog?.name || row.gift_name || row.gift_id,
      giftEmoji: row.db_emoji || catalog?.emoji || "🎁",
      giftRarity: row.db_rarity || catalog?.rarity || "common",
      creditsSpent: Number(row.credits_spent ?? catalog?.priceCredits ?? 0),
      fromUid: row.sender_uid,
      toUid: row.recipient_uid,
      partnerUid: row.sender_uid,
      partnerName: row.sender_name || null,
      partnerPhoto: senderPhoto,
      partnerAge: typeof row.sender_age === "number" ? row.sender_age : null,
      partnerVerified: row.sender_verified === "verified" || row.sender_verified === "true" || row.sender_verified === "1",
      createdAt: row.sent_at,
      message: row.message,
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
