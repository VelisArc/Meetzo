/**
 * Ecosystem Expansion Module
 * 
 * Advanced ecosystem features for platform growth including:
 * - Virtual gifts and celebrations
 * - AI-powered matching enhancements
 * - Advanced analytics and insights
 * - Mobile-first ecosystem features
 */

import crypto from "node:crypto";
import { Hono } from "hono";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

// ---------------------------------------------------------------------------
// Virtual Gifts System
// ---------------------------------------------------------------------------

export interface VirtualGift {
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
  created_at?: string;
  updated_at?: string;
}

export interface GiftTransaction {
  id: string;
  sender_uid: string;
  recipient_uid: string;
  gift_id: string;
  match_id?: string;
  credits_spent: number;
  sent_at: string;
}

const VIRTUAL_GIFTS: VirtualGift[] = [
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
];

/**
 * Get available virtual gifts
 */
export async function getVirtualGifts(): Promise<VirtualGift[]> {
  // In production, this would query the gifts table
  // For now, return the static list
  return VIRTUAL_GIFTS;
}

/**
 * Send a virtual gift
 */
export async function sendVirtualGift(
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
    return err("A valid gift and recipient are required", 400);
  }
  if (normalizedMatchId.length > 128) return err("Invalid match", 400);
  if (normalizedRecipientUid === auth.uid) return err("Cannot send gifts to yourself", 400);

  const gift = VIRTUAL_GIFTS.find((item) => item.id === normalizedGiftId);
  if (!gift) return err("Gift not found", 404);

  const db = getDB();
  const timestamp = nowIso();
  const transactionId = crypto.randomUUID();

  try {
    // A single immediate transaction serializes concurrent spends, verifies
    // both accounts and relationship safety, and commits the balances,
    // history, and inbox notification together.
    const transaction = db.raw.transaction(() => {
      const profiles = db.raw.prepare(
        "SELECT uid, virtual_credits FROM profiles WHERE uid IN (?, ?)"
      ).all(auth.uid, normalizedRecipientUid) as Array<{ uid: string; virtual_credits: number }>;
      const sender = profiles.find((profile) => profile.uid === auth.uid);
      const recipient = profiles.find((profile) => profile.uid === normalizedRecipientUid);
      if (!sender) throw new Error("gift_sender_not_found");
      if (!recipient) throw new Error("gift_recipient_not_found");

      const senderCredits = Number(sender.virtual_credits);
      const recipientCredits = Number(recipient.virtual_credits);
      if (!Number.isSafeInteger(senderCredits) || senderCredits < 0) throw new Error("gift_sender_balance_invalid");
      if (!Number.isSafeInteger(recipientCredits) || recipientCredits < 0) throw new Error("gift_recipient_balance_invalid");
      if (recipientCredits > Number.MAX_SAFE_INTEGER - gift.priceCredits) throw new Error("gift_balance_overflow");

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

      const debit = db.raw.prepare(`
        UPDATE profiles SET virtual_credits = virtual_credits - ?
        WHERE uid = ? AND virtual_credits >= ?
      `).run(gift.priceCredits, auth.uid, gift.priceCredits);
      if (Number(debit.changes) !== 1) throw new Error("gift_insufficient_credits");

      const credit = db.raw.prepare(`
        UPDATE profiles SET virtual_credits = virtual_credits + ? WHERE uid = ?
      `).run(gift.priceCredits, normalizedRecipientUid);
      if (Number(credit.changes) !== 1) throw new Error("gift_recipient_not_found");

      db.raw.prepare(`
        INSERT INTO gift_transactions
          (id, sender_uid, recipient_uid, gift_id, match_id, credits_spent, sent_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        transactionId,
        auth.uid,
        normalizedRecipientUid,
        normalizedGiftId,
        normalizedMatchId || null,
        gift.priceCredits,
        timestamp,
      );
      db.raw.prepare(`
        INSERT INTO notifications
          (id, uid, category, kind, title, body, url, actor_uid, entity_type, entity_id, dedupe_key, created_at)
        VALUES (?, ?, 'social', 'gift_received', ?, ?, ?, ?, 'virtual_gift', ?, ?, ?)
      `).run(
        crypto.randomUUID(),
        normalizedRecipientUid,
        `You received a ${gift.name}`,
        `${gift.emoji} Someone sent you a gift`,
        `/gifts/${transactionId}`,
        auth.uid,
        transactionId,
        `gift_received:${transactionId}`,
        timestamp,
      );

      return {
        senderCredits: senderCredits - gift.priceCredits,
        recipientCredits: recipientCredits + gift.priceCredits,
      };
    });
    const balances = (transaction as unknown as {
      immediate: () => { senderCredits: number; recipientCredits: number };
    }).immediate();

    return json({ ok: true, transactionId, gift, ...balances, timestamp });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    if (reason === "gift_sender_not_found") return err("Profile not found", 404);
    if (reason === "gift_recipient_not_found") return err("Recipient not found", 404);
    if (reason === "gift_blocked") return err("Cannot send gifts to blocked users", 403);
    if (reason === "gift_match_invalid") return err("That match does not include both members", 403);
    if (reason === "gift_insufficient_credits") return err(`Insufficient credits. You need ${gift.priceCredits}`, 400);
    if (reason === "gift_balance_overflow") return err("Recipient credit balance is at its limit", 409);

    console.error("[enterprise_gift_send]", error instanceof Error ? error.name : "unknown");
    return err("Gift could not be sent. Please try again.", 503);
  }
}

// ---------------------------------------------------------------------------
// AI Matching Enhancements
// ---------------------------------------------------------------------------

interface AIMatchingSignal {
  uid: string;
  mutualInterestScore: number;
  conversationEngagement: number;
  responseTimeAvg: number;
  swipePattern: "quick" | "deliberate" | "selective";
  peakActiveHours: number[];
  preferredCategories: string[];
  communicationStyle: "direct" | "thoughtful" | "playful" | "reserved";
  updated_at: string;
}

function safeStringArray(value: unknown): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Analyze user's matching behavior for AI-enhanced suggestions
 */
export async function analyzeMatchingBehavior(uid: string): Promise<AIMatchingSignal | null> {
  const db = getDB();

  const [row, swipeRows, msgStats, activityHours] = await Promise.all([
    db.prepare(`
      SELECT 
        uid,
        AVG(mutual_interest_score) as mutualInterestScore,
        AVG(conversation_engagement) as conversationEngagement,
        AVG(response_time_avg) as responseTimeAvg,
        (SELECT latest.preferred_categories FROM ai_matching_signals latest
          WHERE latest.uid = signals.uid ORDER BY latest.created_at DESC, latest.id DESC LIMIT 1) AS preferred_categories,
        MAX(created_at) AS updated_at
      FROM ai_matching_signals signals
      WHERE signals.uid = ?
      GROUP BY signals.uid
    `).bind(uid).first<Record<string, unknown>>(),
    db.prepare(`
      SELECT COUNT(*) as total, SUM(CASE WHEN action IN ('like', 'super_like', 'superlike', 'right') THEN 1 ELSE 0 END) as rightSwipes
      FROM swipes WHERE swiper_uid = ?
    `).bind(uid).first<{ total: number; rightSwipes: number | null }>(),
    db.prepare(`
      SELECT AVG(LENGTH(content)) as avgLen, COUNT(*) as count
      FROM messages WHERE sender_uid = ?
    `).bind(uid).first<{ avgLen: number | null; count: number }>(),
    db.prepare(`
      SELECT CAST(strftime('%H', timestamp) AS INTEGER) as hr, COUNT(*) as cnt
      FROM messages
      WHERE sender_uid = ? AND timestamp IS NOT NULL
      GROUP BY hr
      ORDER BY cnt DESC
      LIMIT 3
    `).bind(uid).all<{ hr: number; cnt: number }>(),
  ]);

  if (!row) return null;

  const totalSwipes = Number(swipeRows?.total || 0);
  const rightSwipes = Number(swipeRows?.rightSwipes || 0);
  const rightRatio = totalSwipes > 0 ? rightSwipes / totalSwipes : 0.4;
  const swipePattern: "quick" | "deliberate" | "selective" =
    rightRatio > 0.65 ? "quick" : rightRatio < 0.35 ? "selective" : "deliberate";

  const avgLen = Number(msgStats?.avgLen || 0);
  const communicationStyle: "direct" | "thoughtful" | "playful" | "reserved" =
    avgLen > 0 && avgLen < 45 ? "direct" : avgLen > 180 ? "reserved" : avgLen >= 100 ? "playful" : "thoughtful";

  const peakActiveHours = (activityHours.results || [])
    .map((r) => Number(r.hr))
    .filter((h) => Number.isInteger(h) && h >= 0 && h < 24);

  return {
    uid: row.uid as string,
    mutualInterestScore: Number(row.mutualInterestScore || 0),
    conversationEngagement: Number(row.conversationEngagement || 0),
    responseTimeAvg: Number(row.responseTimeAvg || 0),
    swipePattern,
    peakActiveHours,
    preferredCategories: safeStringArray(row.preferred_categories),
    communicationStyle,
    updated_at: row.updated_at as string,
  };
}

/**
 * Get AI-powered matching suggestions
 */
export async function getAIMatchingSuggestions(
  viewerUid: string,
  limit: number = 10
): Promise<Array<{
  uid: string;
  score: number;
  reasons: string[];
  aiConfidence: number;
  suggestedInteractions: string[];
}>> {
  const db = getDB();
  const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 50);
  const [viewer, viewerStats] = await Promise.all([
    db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(viewerUid).first<Record<string, unknown>>(),
    db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(viewerUid).first<Record<string, unknown>>(),
  ]);

  if (!viewer) return [];

  const viewerInterests = new Set(safeStringArray(viewer.interests).map((i) => i.toLowerCase()));
  const viewerCity = typeof viewer.city === "string" ? viewer.city.trim().toLowerCase() : "";
  const ageMin = typeof viewer.age_min === "number" ? viewer.age_min : 18;
  const ageMax = typeof viewer.age_max === "number" ? Math.min(60, viewer.age_max) : 60;

  const candidates = await db.prepare(`
    SELECT p.uid, p.full_name, p.age, p.bio, p.city, p.location, p.interests, p.verified
    FROM profiles p
    WHERE p.uid != ?
      AND p.moderation_status = 'clear'
      AND COALESCE(p.incognito, 0) = 0
      AND (p.age IS NULL OR (p.age >= ? AND p.age <= ?))
      AND NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid)
           OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)
      )
      AND NOT EXISTS (
        SELECT 1 FROM swipes s WHERE s.swiper_uid = ? AND s.target_uid = p.uid
      )
    ORDER BY p.last_seen_at DESC
    LIMIT 100
  `).bind(viewerUid, ageMin, ageMax, viewerUid, viewerUid, viewerUid).all<Record<string, unknown>>();

  const baseActivityBonus = Number(viewerStats?.matches_total || 0) > 0 ? 5 : 0;

  const scored = (candidates.results || []).map((cand) => {
    const reasons: string[] = [];
    const suggestedInteractions: string[] = [];
    let score = 40 + baseActivityBonus;

    const candInterests = safeStringArray(cand.interests);
    const shared = candInterests.filter((i) => viewerInterests.has(i.toLowerCase()));
    if (shared.length > 0) {
      score += Math.min(35, shared.length * 12);
      reasons.push(`Shares interests: ${shared.slice(0, 3).join(", ")}`);
      suggestedInteractions.push(`Ask about ${shared[0]}`);
    }

    const candCity = typeof cand.city === "string" ? cand.city.trim().toLowerCase() : "";
    if (viewerCity && candCity && viewerCity === candCity) {
      score += 15;
      reasons.push("Located in the same city");
      suggestedInteractions.push("Recommend a favorite spot nearby");
    }

    if (cand.verified === "verified") {
      score += 10;
      reasons.push("Verified profile");
    }

    if (typeof cand.bio === "string" && cand.bio.trim().length >= 40) {
      score += 5;
    }

    if (reasons.length === 0) reasons.push("Fresh profile to discover");
    if (suggestedInteractions.length === 0) suggestedInteractions.push("Send an authentic hello");

    return {
      uid: String(cand.uid),
      score: Math.min(100, score),
      reasons,
      aiConfidence: Number((Math.min(0.95, 0.45 + reasons.length * 0.15)).toFixed(2)),
      suggestedInteractions,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, safeLimit);
}

// ---------------------------------------------------------------------------
// Advanced Analytics Routes
// ---------------------------------------------------------------------------

export function registerEnterpriseRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Virtual Gifts
  app.get("/api/enterprise/gifts", async (c) => {
    const gifts = await getVirtualGifts();
    return json({ gifts });
  });

  app.post("/api/enterprise/gifts/:giftId/send/:recipientUid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const giftId = c.req.param("giftId");
    const recipientUid = c.req.param("recipientUid");
    const matchId = c.req.query("matchId");
    
    return sendVirtualGift(c as AppContext, giftId, recipientUid, matchId);
  });

  // AI Matching
  app.get("/api/enterprise/ai-analysis/:uid", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const targetUid = c.req.param("uid");
    if (targetUid !== auth.uid) {
      // Check permissions for viewing others' data
      return err("Unauthorized to view this data", 403);
    }
    
    const analysis = await analyzeMatchingBehavior(auth.uid);
    return json({ analysis });
  });
}

// ---------------------------------------------------------------------------
// Export constants and types
// ---------------------------------------------------------------------------

export type { AIMatchingSignal };

export const VIRTUAL_GIFTS_MODULE = {
  version: "1.0.0",
  description: "Virtual gifts system for social interactions",
  defaultGifts: VIRTUAL_GIFTS.length,
};

export const _ecosystemExpansionModule = {
  virtualGifts: VIRTUAL_GIFTS_MODULE,
  aiMatching: "1.0.0",
};

export const registerEcosystemExpansionRoutes = registerEnterpriseRoutes;
