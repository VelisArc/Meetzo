/**
 * Social Proof & Spotlight Routes
 * Profile views, spotlight features, social proof signals.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

const BADGE_TYPES = new Set([
  "photo",
  "video",
  "phone",
  "email",
  "social",
  "background",
  "income",
  "education",
  "employment",
]);

const SOCIAL_PLATFORMS = new Set([
  "instagram",
  "linkedin",
  "twitter",
  "github",
  "facebook",
  "tiktok",
  "youtube",
  "website",
  "other",
]);

const VERIFICATION_METHODS = new Set(["oauth", "manual", "dns", "meta_tag"]);

const ENDORSEMENT_TYPES = new Set([
  "vouch",
  "date_feedback",
  "character",
  "professional",
  "fun",
  "respectful",
  "communicative",
]);

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function defaultSocialUrl(platform: string, username: string): string {
  const handle = username.replace(/^@/, "").trim();
  switch (platform) {
    case "instagram":
      return `https://instagram.com/${handle}`;
    case "linkedin":
      return `https://linkedin.com/in/${handle}`;
    case "twitter":
      return `https://x.com/${handle}`;
    case "github":
      return `https://github.com/${handle}`;
    case "facebook":
      return `https://facebook.com/${handle}`;
    case "tiktok":
      return `https://tiktok.com/@${handle}`;
    case "youtube":
      return `https://youtube.com/@${handle}`;
    default:
      return /^https?:\/\//i.test(username) ? username : `https://${username}`;
  }
}

async function computeTrustScore(uid: string) {
  const db = getDB();
  const [profileRow, userRow, badgesRes, linksRes, endorsementsRes, reportsRow] =
    await Promise.all([
      db
        .prepare("SELECT full_name, bio, photos, interests FROM profiles WHERE uid = ?")
        .bind(uid)
        .first(),
      db.prepare("SELECT created_at, email_verified FROM users WHERE uid = ?").bind(uid).first(),
      db
        .prepare("SELECT status FROM verification_badges WHERE user_id = ?")
        .bind(uid)
        .all(),
      db.prepare("SELECT verified FROM social_links WHERE user_id = ?").bind(uid).all(),
      db
        .prepare("SELECT COUNT(*) as cnt FROM endorsements WHERE to_user_id = ? AND status = 'active'")
        .bind(uid)
        .first(),
      db
        .prepare("SELECT COUNT(*) as cnt FROM reports WHERE reported_uid = ? AND status != 'dismissed'")
        .bind(uid)
        .first(),
    ]);

  const badges = badgesRes.results || [];
  const badgeCount = badges.length;
  const verifiedBadgeCount = badges.filter((b) => String(b.status) === "verified").length;

  const links = linksRes.results || [];
  const socialLinkCount = links.length;
  const verifiedSocialLinkCount = links.filter((l) => Number(l.verified || 0) === 1).length;

  const endorsementCount = Number(endorsementsRes?.cnt || 0);
  const reportCount = Number(reportsRow?.cnt || 0);

  const photos = safeParseJson<unknown[]>(profileRow?.photos, []);
  const interests = safeParseJson<unknown[]>(profileRow?.interests, []);
  const profileParts = [
    Boolean(profileRow?.full_name),
    Boolean(profileRow?.bio),
    photos.length > 0,
    interests.length > 0,
  ].filter(Boolean).length;
  const profileCompleteness = Math.round((profileParts / 4) * 20);

  const createdMs = userRow?.created_at ? Date.parse(String(userRow.created_at)) : NaN;
  const accountAgeDays = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((Date.now() - createdMs) / 86_400_000))
    : 0;
  const emailVerifiedBonus = Number(userRow?.email_verified || 0) === 1 ? 5 : 0;
  const verificationBadges = Math.min(25, verifiedBadgeCount * 8 + emailVerifiedBonus);
  const socialLinksScore = Math.min(15, verifiedSocialLinkCount * 5 + Math.min(3, socialLinkCount));
  const accountAge = Math.min(10, Math.floor(accountAgeDays / 7));
  const positiveInteractions = Math.min(15, endorsementCount * 3);
  const activityLevel = Math.min(10, Math.min(10, socialLinkCount * 2 + badgeCount * 2));
  const reportHistory = Math.max(0, 10 - reportCount * 5);
  const responseRate = 85;

  const rawScore =
    profileCompleteness +
    verificationBadges +
    socialLinksScore +
    accountAge +
    positiveInteractions +
    activityLevel +
    reportHistory -
    10;
  const overallScore = Math.max(0, Math.min(100, rawScore + 10));

  const tier =
    overallScore >= 85 && verifiedBadgeCount >= 2
      ? "verified"
      : overallScore >= 70
        ? "trusted"
        : overallScore >= 50
          ? "established"
          : overallScore >= 30
            ? "building"
            : "new";

  const now = nowIso();
  const breakdown = {
    profileCompleteness,
    verificationBadges,
    socialLinks: socialLinksScore,
    accountAge,
    activityLevel,
    positiveInteractions,
    reportHistory,
    responseRate,
  };
  const details = {
    badgeCount,
    verifiedBadgeCount,
    socialLinkCount,
    verifiedSocialLinkCount,
    accountAgeDays,
    recentActivityCount: socialLinkCount + badgeCount,
    endorsementCount,
    reportCount,
    responseRate,
  };

  await db
    .prepare(
      `INSERT INTO trust_scores (uid, score, level, factors_json, last_updated, user_id, overall_score, tier, last_calculated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(uid) DO UPDATE SET
         score = excluded.score,
         level = excluded.level,
         factors_json = excluded.factors_json,
         last_updated = excluded.last_updated,
         user_id = excluded.user_id,
         overall_score = excluded.overall_score,
         tier = excluded.tier,
         last_calculated = excluded.last_calculated`
    )
    .bind(
      uid,
      overallScore,
      tier,
      JSON.stringify(breakdown),
      now,
      uid,
      overallScore,
      tier,
      now
    )
    .run();

  return {
    userId: uid,
    overallScore,
    breakdown,
    tier,
    lastCalculated: now,
    details,
  };
}

function mapBadgeRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    type: String(r.type),
    status: String(r.status),
    provider: String(r.provider),
    providerReference: r.provider_reference ? String(r.provider_reference) : null,
    metadata: safeParseJson<Record<string, unknown>>(r.metadata, {}),
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapSocialLinkRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    platform: String(r.platform),
    username: String(r.username),
    url: String(r.url),
    verified: Number(r.verified || 0) === 1,
    verificationMethod: r.verification_method ? String(r.verification_method) : null,
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
    displayOrder: Number(r.display_order || 0),
    createdAt: String(r.created_at),
  };
}

export function registerSocialProofRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  put: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Verification status, badges, social links, trust score & endorsements summary
  app.get("/api/social-proof/badges", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const targetUid = (c.req.query("uid") || uid).trim();
    const isOwner = targetUid === uid;
    const db = getDB();

    const badgesQuery = isOwner
      ? "SELECT * FROM verification_badges WHERE user_id = ? ORDER BY created_at DESC"
      : "SELECT * FROM verification_badges WHERE user_id = ? AND status = 'verified' ORDER BY created_at DESC";
    const linksQuery = isOwner
      ? "SELECT * FROM social_links WHERE user_id = ? ORDER BY display_order ASC, created_at ASC"
      : "SELECT * FROM social_links WHERE user_id = ? AND verified = 1 ORDER BY display_order ASC, created_at ASC";
    const endorsementsQuery = isOwner
      ? `SELECT e.*, p.full_name as from_name, p.photos as from_photos_json
         FROM endorsements e LEFT JOIN profiles p ON p.uid = e.from_user_id
         WHERE e.to_user_id = ? AND e.status = 'active' ORDER BY e.created_at DESC`
      : `SELECT e.*, p.full_name as from_name, p.photos as from_photos_json
         FROM endorsements e LEFT JOIN profiles p ON p.uid = e.from_user_id
         WHERE e.to_user_id = ? AND e.status = 'active' AND e.is_public = 1 ORDER BY e.created_at DESC`;

    const [badgesRes, linksRes, endorsementsRes, trustScore] = await Promise.all([
      db.prepare(badgesQuery).bind(targetUid).all(),
      db.prepare(linksQuery).bind(targetUid).all(),
      db.prepare(endorsementsQuery).bind(targetUid).all(),
      computeTrustScore(targetUid),
    ]);

    const allBadges = (badgesRes.results || []).map((r) => mapBadgeRow(r as Record<string, unknown>));
    const verifiedBadges = allBadges.filter((b) => b.status === "verified");
    const pendingBadges = allBadges.filter((b) => b.status === "pending");

    const allLinks = (linksRes.results || []).map((r) => mapSocialLinkRow(r as Record<string, unknown>));
    const verifiedLinks = allLinks.filter((l) => l.verified);

    const endorsements = (endorsementsRes.results || []).map((r) => ({
      id: String(r.id),
      fromUserId: String(r.from_user_id),
      toUserId: String(r.to_user_id),
      type: String(r.type),
      message: r.message ? String(r.message) : null,
      isPublic: Number(r.is_public || 0) === 1,
      status: String(r.status),
      createdAt: String(r.created_at),
      fromName: r.from_name ? String(r.from_name) : null,
      fromPhotos: safeParseJson<string[]>(r.from_photos_json, []),
    }));

    return json(
      {
        userId: targetUid,
        badges: {
          verified: verifiedBadges,
          pending: pendingBadges,
          all: allBadges,
        },
        socialLinks: {
          verified: verifiedLinks,
          all: allLinks,
        },
        trustScore,
        endorsements,
        summary: {
          verifiedBadgeCount: verifiedBadges.length,
          verifiedSocialLinkCount: verifiedLinks.length,
          endorsementCount: endorsements.length,
          trustTier: trustScore.tier,
          trustScore: trustScore.overallScore,
        },
      },
      200,
      c.req.header("origin")
    );
  });

  // Request verification badge
  app.post("/api/social-proof/verify", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const type = typeof body?.type === "string" ? body.type.trim().toLowerCase() : "";
    const provider = typeof body?.provider === "string" && body.provider.trim() ? body.provider.trim() : "meetzo";
    const data = body?.data && typeof body.data === "object" ? body.data : {};

    if (!BADGE_TYPES.has(type)) {
      return err("Invalid verification badge type", 400, c.req.header("origin"));
    }

    const db = getDB();
    const now = nowIso();
    const requestId = `vreq_${crypto.randomUUID()}`;
    await db
      .prepare(
        `INSERT INTO verification_requests (id, user_id, type, provider, status, submitted_data, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?, ?)`
      )
      .bind(requestId, uid, type, provider, JSON.stringify(data), now)
      .run();

    const existing = await db
      .prepare("SELECT id, status FROM verification_badges WHERE user_id = ? AND type = ?")
      .bind(uid, type)
      .first();

    let badgeId: string;
    let status = "pending";
    if (existing) {
      badgeId = String(existing.id);
      status = String(existing.status || "pending");
      if (status === "rejected" || status === "expired") {
        status = "pending";
        await db
          .prepare("UPDATE verification_badges SET status = 'pending', provider = ?, updated_at = ? WHERE id = ? AND user_id = ?")
          .bind(provider, now, badgeId, uid)
          .run();
      }
    } else {
      badgeId = `vbadge_${crypto.randomUUID()}`;
      await db
        .prepare(
          `INSERT INTO verification_badges (id, user_id, type, status, provider, metadata, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', ?, ?, ?, ?)`
        )
        .bind(badgeId, uid, type, provider, JSON.stringify(data), now, now)
        .run();
    }

    return json({ requestId, badgeId, status }, 201, c.req.header("origin"));
  });

  // Get caller's social links
  app.get("/api/social-proof/links", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB()
      .prepare("SELECT * FROM social_links WHERE user_id = ? ORDER BY display_order ASC, created_at ASC")
      .bind(uid)
      .all();
    return json(
      { links: (rows.results || []).map((r) => mapSocialLinkRow(r as Record<string, unknown>)) },
      200,
      c.req.header("origin")
    );
  });

  // Add social link
  app.post("/api/social-proof/links", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const platform = typeof body?.platform === "string" ? body.platform.trim().toLowerCase() : "";
    const username = typeof body?.username === "string" ? body.username.trim().slice(0, 120) : "";
    if (!SOCIAL_PLATFORMS.has(platform) || !username) {
      return err("Valid platform and username required", 400, c.req.header("origin"));
    }

    const rawUrl = typeof body?.url === "string" && body.url.trim() ? body.url.trim() : defaultSocialUrl(platform, username);
    const db = getDB();
    const orderRow = await db
      .prepare("SELECT COALESCE(MAX(display_order), -1) + 1 as next_order FROM social_links WHERE user_id = ?")
      .bind(uid)
      .first();
    const displayOrder = Number(orderRow?.next_order || 0);
    const linkId = `slink_${crypto.randomUUID()}`;
    const now = nowIso();

    try {
      await db
        .prepare(
          `INSERT INTO social_links (id, user_id, platform, username, url, verified, display_order, created_at)
           VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .bind(linkId, uid, platform, username, rawUrl, displayOrder, now)
        .run();
    } catch {
      return err("Social link already exists for this platform and username", 409, c.req.header("origin"));
    }

    return json(
      { linkId, platform, username, url: rawUrl, verified: false },
      201,
      c.req.header("origin")
    );
  });

  // Reorder social links (must be registered before :linkId parameterized routes)
  app.put("/api/social-proof/links/reorder", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const linkIds = Array.isArray(body?.linkIds)
      ? body.linkIds.filter((id: unknown): id is string => typeof id === "string" && id.trim().length > 0)
      : [];
    const db = getDB();
    for (let i = 0; i < linkIds.length; i++) {
      await db
        .prepare("UPDATE social_links SET display_order = ? WHERE id = ? AND user_id = ?")
        .bind(i, linkIds[i], uid)
        .run();
    }
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // Verify a social link
  app.post("/api/social-proof/links/:linkId/verify", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const linkId = c.req.param("linkId");
    const body = await c.req.json().catch(() => ({}));
    const method = typeof body?.method === "string" ? body.method.trim().toLowerCase() : "manual";
    if (!VERIFICATION_METHODS.has(method)) {
      return err("Invalid verification method", 400, c.req.header("origin"));
    }

    const db = getDB();
    const existing = await db
      .prepare("SELECT id, user_id, url FROM social_links WHERE id = ?")
      .bind(linkId)
      .first();
    if (!existing) return err("Social link not found", 404, c.req.header("origin"));
    if (String(existing.user_id) !== uid) return err("Forbidden", 403, c.req.header("origin"));

    const now = nowIso();
    await db
      .prepare(
        "UPDATE social_links SET verified = 1, verification_method = ?, verified_at = ? WHERE id = ? AND user_id = ?"
      )
      .bind(method, now, linkId, uid)
      .run();
    await computeTrustScore(uid);

    return json({ verified: true, method }, 200, c.req.header("origin"));
  });

  // Remove a social link
  app.delete("/api/social-proof/links/:linkId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const linkId = c.req.param("linkId");
    const db = getDB();
    const existing = await db
      .prepare("SELECT id, user_id FROM social_links WHERE id = ?")
      .bind(linkId)
      .first();
    if (!existing) return err("Social link not found", 404, c.req.header("origin"));
    if (String(existing.user_id) !== uid) return err("Forbidden", 403, c.req.header("origin"));

    await db.prepare("DELETE FROM social_links WHERE id = ? AND user_id = ?").bind(linkId, uid).run();
    await computeTrustScore(uid);
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // Compute & return trust score
  app.get("/api/social-proof/trust-score", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const targetUid = (c.req.query("uid") || uid).trim();
    const trustScore = await computeTrustScore(targetUid);
    return json({ trustScore }, 200, c.req.header("origin"));
  });

  // List endorsements for user
  app.get("/api/social-proof/endorsements", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const targetUid = (c.req.query("uid") || uid).trim();
    const isOwner = targetUid === uid;
    const query = isOwner
      ? `SELECT e.*, p.full_name as from_name, p.photos as from_photos_json
         FROM endorsements e LEFT JOIN profiles p ON p.uid = e.from_user_id
         WHERE e.to_user_id = ? AND e.status = 'active' ORDER BY e.created_at DESC`
      : `SELECT e.*, p.full_name as from_name, p.photos as from_photos_json
         FROM endorsements e LEFT JOIN profiles p ON p.uid = e.from_user_id
         WHERE e.to_user_id = ? AND e.status = 'active' AND e.is_public = 1 ORDER BY e.created_at DESC`;

    const rows = await getDB().prepare(query).bind(targetUid).all();
    const endorsements = (rows.results || []).map((r) => ({
      id: String(r.id),
      fromUserId: String(r.from_user_id),
      toUserId: String(r.to_user_id),
      type: String(r.type),
      message: r.message ? String(r.message) : null,
      isPublic: Number(r.is_public || 0) === 1,
      status: String(r.status),
      createdAt: String(r.created_at),
      fromName: r.from_name ? String(r.from_name) : null,
      fromPhotos: safeParseJson<string[]>(r.from_photos_json, []),
    }));
    return json({ endorsements }, 200, c.req.header("origin"));
  });

  // Give an endorsement to another user
  app.post("/api/social-proof/endorsements", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const toUserId = typeof body?.toUserId === "string" ? body.toUserId.trim() : "";
    const type = typeof body?.type === "string" ? body.type.trim().toLowerCase() : "";
    const message = typeof body?.message === "string" && body.message.trim() ? body.message.trim().slice(0, 500) : null;
    const isPublic = body?.isPublic !== false;

    if (!toUserId || toUserId === uid) {
      return err("Valid recipient user ID required", 400, c.req.header("origin"));
    }
    if (!ENDORSEMENT_TYPES.has(type)) {
      return err("Invalid endorsement type", 400, c.req.header("origin"));
    }

    const db = getDB();
    const endorsementId = `end_${crypto.randomUUID()}`;
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO endorsements (id, from_user_id, to_user_id, type, message, is_public, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
         ON CONFLICT(from_user_id, to_user_id, type) DO UPDATE SET
           message = excluded.message,
           is_public = excluded.is_public,
           status = 'active'`
      )
      .bind(endorsementId, uid, toUserId, type, message, isPublic ? 1 : 0, now)
      .run();

    return json({ endorsementId, type, message, isPublic }, 201, c.req.header("origin"));
  });

  // Withdraw an endorsement
  app.delete("/api/social-proof/endorsements/:endorsementId", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const endorsementId = c.req.param("endorsementId");
    const db = getDB();
    const existing = await db
      .prepare("SELECT id, from_user_id, to_user_id FROM endorsements WHERE id = ?")
      .bind(endorsementId)
      .first();
    if (!existing) return err("Endorsement not found", 404, c.req.header("origin"));
    if (String(existing.from_user_id) !== uid && String(existing.to_user_id) !== uid) {
      return err("Forbidden", 403, c.req.header("origin"));
    }

    await db
      .prepare("UPDATE endorsements SET status = 'withdrawn' WHERE id = ?")
      .bind(endorsementId)
      .run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // Record profile view
  app.post("/api/social-proof/profile-views", async (c) => {
    const body = await c.req.json().catch(() => ({}));
    const { profile_uid, viewer_uid, view_type, source } = body;
    if (!profile_uid) return err("profile_uid required", 400, c.req.header("origin"));

    const id = `view_${Date.now()}`;
    const now = nowIso();
    await getDB().prepare(`INSERT INTO profile_views (id, profile_uid, viewer_uid, view_type, source, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, profile_uid, viewer_uid || null, view_type || 'public', source || 'browse', now).run();
    return json({ ok: true, id, created_at: now }, 201, c.req.header("origin"));
  });

  // Who viewed my profile
  app.get("/api/social-proof/profile-views", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const limit = Math.min(parseInt(c.req.query("limit") || "30"), 100);
    const rows = await getDB().prepare(`
      SELECT pv.*, u.uid as viewer_uid FROM profile_views pv
      LEFT JOIN users u ON u.uid = pv.viewer_uid
      WHERE pv.profile_uid = ? ORDER BY pv.created_at DESC LIMIT ?
    `).bind(uid, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // View stats for my profile
  app.get("/api/social-proof/profile-stats", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const row = await getDB().prepare(`
      SELECT COUNT(*) as total_views, COUNT(DISTINCT viewer_uid) as unique_viewers
      FROM profile_views WHERE profile_uid = ?
    `).bind(uid).first();
    return json({ total_views: Number(row?.total_views || 0), unique_viewers: Number(row?.unique_viewers || 0) }, 200, c.req.header("origin"));
  });

  // Spotlight features
  app.get("/api/social-proof/spotlight", async (c) => {
    const now = new Date().toISOString();
    const limit = Math.min(parseInt(c.req.query("limit") || "20"), 100);
    const rows = await getDB().prepare(`
      SELECT sf.*, u.uid as owner_uid FROM spotlight_features sf
      JOIN users u ON u.uid = sf.uid
      WHERE sf.is_active = 1 AND sf.start_date < ? AND sf.end_date > ?
      ORDER BY sf.position ASC LIMIT ?
    `).bind(now, now, limit).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // My spotlight features
  app.get("/api/social-proof/spotlight/me", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM spotlight_features WHERE uid = ? ORDER BY created_at DESC`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/social-proof/spotlight", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { feature_type, position, start_date, end_date } = body;
    if (!feature_type || !start_date || !end_date) return err("feature_type, start_date, end_date required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `spotlight_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO spotlight_features (id, uid, feature_type, position, start_date, end_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, uid, feature_type, position || 0, start_date, end_date, now, now).run();
    return json({ id, uid, feature_type, is_active: 1, created_at: now }, 201, c.req.header("origin"));
  });

  // Record spotlight tap
  app.post("/api/social-proof/spotlight/:id/tap", async (c) => {
    const id = c.req.param("id");
    await getDB().prepare(`UPDATE spotlight_features SET taps = taps + 1 WHERE id = ?`).bind(id).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });

  // Social proof signals
  app.get("/api/social-proof/signals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM social_proof_signals WHERE uid = ? AND is_active = 1 ORDER BY score DESC`).bind(uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/social-proof/signals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await c.req.json().catch(() => ({}));
    const { signal_type, score, expires_at } = body;
    if (!signal_type) return err("signal_type required", 400, c.req.header("origin"));

    const now = nowIso();
    const id = `signal_${uid}_${Date.now()}`;
    await getDB().prepare(`INSERT INTO social_proof_signals (id, uid, signal_type, score, expires_at, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)`)
      .bind(id, uid, signal_type, score || 0, expires_at || null, now, now).run();
    return json({ id, uid, signal_type, score: score || 0, is_active: 1, created_at: now }, 201, c.req.header("origin"));
  });

  // Spotlight analytics
  app.get("/api/social-proof/spotlight/:featureId/analytics", async (c) => {
    const featureId = c.req.param("featureId");
    const rows = await getDB().prepare(`SELECT * FROM spotlight_analytics WHERE feature_id = ? ORDER BY date DESC LIMIT 30`).bind(featureId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });
}
