import { Context } from "hono";
import { nowIso } from "../shared/common.js";
import { checkRateLimit, corsHeaders, getDB } from "./env.js";

type ExportContext = Context<{ Variables: { user?: { uid: string; email?: string } } }>;

type Collection = {
  name: string;
  sql: string;
  params: unknown[];
  limit?: number;
};

const DEFAULT_COLLECTION_LIMIT = 10_000;

/** Account data export used by the web and native privacy control centers. */
export async function handleAccountExport(c: ExportContext): Promise<Response> {
  const auth = c.get("user");
  if (!auth) return c.json({ error: "Unauthorized" }, 401);

  const origin = c.req.header("origin");
  const db = getDB();
  const rate = await checkRateLimit(db, `export:${auth.uid}`, 5, 3_600_000);
  if (!rate.allowed) {
    return c.json({ error: "Too many export requests — try again later." }, 429, corsHeaders(origin));
  }

  // Do not use SELECT * here. The profiles table also contains password
  // verifiers, session state, push credentials, and a legacy private-key
  // backup which are not needed to move a member's profile data.
  const profileColumns = [
    "uid", "email", "full_name", "age", "gender", "looking_for", "age_min", "age_max", "bio",
    "location", "city", "latitude", "longitude", "height", "occupation", "education", "interests",
    "photos", "verified", "verified_photo_url", "incognito", "referral_code", "referred_by",
    "smoking", "drinking", "exercise", "diet", "chronotype", "kids", "politics", "religion",
    "ethnicity", "languages", "zodiac", "favorites", "verified_photo", "plan_tier", "premium_status",
    "premium_expires_at", "boost_active", "boost_expires_at", "moderation_status", "likes_remaining",
    "daily_likes_reset", "super_likes_remaining", "super_likes_reset", "compliments_remaining",
    "last_seen_at", "locale", "notification_prefs", "icebreaker_question", "icebreaker_answer",
    "created_at", "updated_at", "matches_used_month", "matches_reset_at", "provider", "telegram_id",
    "telegram_username", "telegram_visible", "last_platform", "voice_intro_url", "voice_intro_mime", "voice_intro_updated_at",
  ];
  const profile = await db.prepare(`SELECT ${profileColumns.join(", ")} FROM profiles WHERE uid = ?`)
    .bind(auth.uid).first<Record<string, unknown>>();
  if (!profile) return c.json({ error: "Account data is no longer available." }, 404, corsHeaders(origin));

  const uid = auth.uid;
  const collectionsToRead: Collection[] = [
    { name: "matches", sql: "SELECT m.* FROM matches m WHERE m.id IN (SELECT mp.match_id FROM match_participants mp WHERE mp.uid = ?) ORDER BY m.created_at DESC", params: [uid], limit: 2_000 },
    { name: "messages", sql: "SELECT id, match_id, sender_uid, content, encrypted_content, encrypted_key, iv, timestamp, read, edited, deleted_by FROM messages WHERE match_id IN (SELECT mp.match_id FROM match_participants mp WHERE mp.uid = ?) ORDER BY timestamp, id", params: [uid], limit: 2_000 },
    { name: "telegramMessages", sql: "SELECT id, match_id, sender_uid, sender_name, recipient_uid, text, has_photo, delivered, created_at FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ? ORDER BY created_at DESC", params: [uid, uid], limit: 2_000 },
    { name: "likes", sql: "SELECT * FROM likes WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "swipes", sql: "SELECT * FROM swipes WHERE swiper_uid = ? OR target_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "blocks", sql: "SELECT * FROM blocks WHERE blocker_uid = ? OR blocked_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "reports", sql: "SELECT id, reporter_uid, reported_uid, reason, details, status, created_at, resolved_at FROM reports WHERE reporter_uid = ? ORDER BY created_at DESC", params: [uid] },
    // Reports can contain another member's private narrative. Include the
    // moderation outcome without exposing the reporter or their report text.
    { name: "reportsAboutMe", sql: "SELECT id, status, created_at, resolved_at FROM reports WHERE reported_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "dateSafetyPlans", sql: "SELECT id, owner_uid, partner_uid, match_id, scheduled_at, venue_label, status, checked_in_at, trusted_contact_id, trusted_contact_approved, escalation_sent_at, share_expires_at, reminder_sent_at, created_at, updated_at FROM date_safety_plans WHERE owner_uid = ? ORDER BY scheduled_at DESC", params: [uid], limit: 2_000 },
    { name: "trustedContacts", sql: "SELECT id, name, email, accepted_at, revoked_at, invite_expires_at, created_at, updated_at FROM trusted_contacts WHERE owner_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "compliments", sql: "SELECT * FROM compliments WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "profileViewsSent", sql: "SELECT viewer_uid, target_uid, viewed_at FROM profile_views WHERE viewer_uid = ? ORDER BY viewed_at DESC", params: [uid] },
    { name: "profileViewsReceived", sql: "SELECT viewer_uid, target_uid, viewed_at FROM profile_views WHERE target_uid = ? ORDER BY viewed_at DESC", params: [uid] },
    { name: "unmatches", sql: "SELECT from_uid, to_uid, created_at FROM unmatch_events WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "loginLogs", sql: "SELECT device, ip, country, created_at FROM login_logs WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "events", sql: "SELECT name, page, locale, data, created_at FROM events WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "privacyPreferences", sql: "SELECT discoverable, location_visibility, chat_retention_days, updated_at FROM user_privacy_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "circleMemberships", sql: "SELECT circle_id, uid, role, status, joined_at, updated_at FROM circle_members WHERE uid = ? ORDER BY joined_at DESC", params: [uid] },
    { name: "circles", sql: "SELECT c.id, c.slug, c.name, c.description, c.topic, c.tags, c.owner_uid, c.visibility, c.status, c.member_limit, c.created_at, c.updated_at FROM circles c WHERE c.owner_uid = ? OR EXISTS (SELECT 1 FROM circle_members cm WHERE cm.circle_id = c.id AND cm.uid = ?) ORDER BY c.created_at DESC", params: [uid, uid] },
    { name: "communityEvents", sql: "SELECT e.id, e.circle_id, e.host_uid, e.title, e.description, e.starts_at, e.ends_at, e.timezone, e.venue_type, e.venue_label, e.venue_url, e.ticket_url, e.capacity, e.status, e.created_at, e.updated_at FROM community_events e WHERE e.host_uid = ? OR EXISTS (SELECT 1 FROM event_rsvps r WHERE r.event_id = e.id AND r.uid = ?) ORDER BY e.starts_at DESC", params: [uid, uid] },
    { name: "eventRsvps", sql: "SELECT event_id, uid, status, created_at, updated_at, checked_in_at FROM event_rsvps WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "eventMessages", sql: "SELECT id, event_id, sender_uid, content, created_at, edited_at FROM event_messages WHERE event_id IN (SELECT r.event_id FROM event_rsvps r WHERE r.uid = ? UNION SELECT e.id FROM community_events e WHERE e.host_uid = ?) ORDER BY created_at, id", params: [uid, uid], limit: 2_000 },
    { name: "eventInterestVotes", sql: "SELECT event_id, from_uid, to_uid, choice, created_at FROM event_interest_votes WHERE from_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "speedDateSessions", sql: "SELECT s.id, s.event_id, s.host_uid, s.starts_at, s.round_seconds, s.status, s.current_round, s.round_started_at, s.created_at, s.updated_at FROM speed_date_sessions s WHERE s.host_uid = ? OR EXISTS (SELECT 1 FROM speed_date_participants p WHERE p.session_id = s.id AND p.uid = ?) ORDER BY s.starts_at DESC", params: [uid, uid] },
    { name: "speedDateParticipants", sql: "SELECT p.session_id, p.uid, p.status, p.joined_at FROM speed_date_participants p WHERE p.session_id IN (SELECT s.id FROM speed_date_sessions s WHERE s.host_uid = ? UNION SELECT sp.session_id FROM speed_date_participants sp WHERE sp.uid = ?) ORDER BY p.joined_at", params: [uid, uid] },
    { name: "speedDateRounds", sql: "SELECT session_id, round_no, uid_a, uid_b, starts_at, ends_at, status, call_match_id FROM speed_date_rounds WHERE session_id IN (SELECT s.id FROM speed_date_sessions s WHERE s.host_uid = ? UNION SELECT sp.session_id FROM speed_date_participants sp WHERE sp.uid = ?) ORDER BY session_id, round_no, starts_at", params: [uid, uid] },
    { name: "speedDateVotes", sql: "SELECT session_id, round_no, uid, choice, created_at FROM speed_date_votes WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "compatibilityFeedback", sql: "SELECT uid, target_uid, feedback, reason_code, created_at FROM compatibility_feedback WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "supportTickets", sql: "SELECT id, category, subject, status, priority, created_at, updated_at, resolved_at FROM support_tickets WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "supportMessages", sql: "SELECT m.id, m.ticket_id, m.author_role, m.message, m.created_at FROM support_ticket_messages m INNER JOIN support_tickets t ON t.id = m.ticket_id WHERE t.uid = ? ORDER BY m.created_at, m.id", params: [uid], limit: 2_000 },
    { name: "appeals", sql: "SELECT id, email, reason, details, status, admin_reply, action, created_at, updated_at, resolved_at FROM appeals WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "feedback", sql: "SELECT id, subject, message, image_url, status, admin_reply, created_at, updated_at FROM feedback WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "payments", sql: "SELECT id, order_id, rzp_payment_id, amount, currency, plan_id, plan_name, status, created_at, paid_at, provider, refund_of, refund_reason, entitlement_revoked FROM payments WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "payuOrders", sql: "SELECT txnid, plan_id, amount_paise, discount_percent, coupon_code, locale, status, mihpayid, created_at, updated_at FROM payu_orders WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "refundRequests", sql: "SELECT id, payment_id, plan_id, provider, amount, currency, reason, status, admin_note, decided_at, refund_ledger_id, created_at, updated_at FROM refund_requests WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "referrals", sql: "SELECT id, CASE WHEN referrer_uid = ? THEN 'referrer' ELSE 'invitee' END AS role, CASE WHEN referrer_uid = ? THEN referred_uid ELSE referrer_uid END AS other_member_uid, code, status, platform, created_at, updated_at, qualified_at, rejected_at, reward_id FROM referrals WHERE referrer_uid = ? OR referred_uid = ? ORDER BY created_at DESC", params: [uid, uid, uid, uid] },
    { name: "referralRewards", sql: "SELECT id, kind, threshold, granted_at, expires_at, seen_at FROM referral_rewards WHERE uid = ? ORDER BY granted_at DESC", params: [uid] },
    { name: "verificationRequests", sql: "SELECT id, kind, challenge, status, reviewer_note, created_at, updated_at FROM profile_verification_requests WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "moderationHistory", sql: "SELECT source, status, created_at, reviewed_at FROM moderation_signals WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "experimentAssignments", sql: "SELECT experiment_id, variant, assigned_at FROM experiment_assignments WHERE uid = ? ORDER BY assigned_at DESC", params: [uid] },
    { name: "experimentEvents", sql: "SELECT experiment_id, event_key, variant, created_at FROM experiment_events WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "scheduledMessages", sql: "SELECT id, sender_uid, recipient_uid, match_id, message_id, content, deliver_at, status, created_at, delivered_at FROM scheduled_messages WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid], limit: 2_000 },
    { name: "pushRegistrations", sql: "SELECT id, kind, platform, created_at, last_seen_at FROM push_devices WHERE uid = ? ORDER BY last_seen_at DESC", params: [uid] },
    { name: "knownDevices", sql: "SELECT device_id, platform, first_seen, last_seen FROM profile_devices WHERE uid = ? ORDER BY last_seen DESC", params: [uid] },
    { name: "matchRequestEmailDays", sql: "SELECT utc_day, claimed_at FROM match_request_email_daily WHERE recipient_uid = ? ORDER BY utc_day DESC", params: [uid] },
  ];

  const collectionCounts: Record<string, number> = {};
  const collectionLimits: Record<string, number> = {};
  const truncatedCollections: string[] = [];
  const collections: Record<string, unknown[]> = {};
  for (const collection of collectionsToRead) {
    const limit = collection.limit ?? DEFAULT_COLLECTION_LIMIT;
    const result = await db.prepare(`${collection.sql}\nLIMIT ?`)
      .bind(...collection.params, limit + 1).all<Record<string, unknown>>();
    const rows = result.results || [];
    collections[collection.name] = rows.slice(0, limit);
    collectionCounts[collection.name] = collections[collection.name].length;
    collectionLimits[collection.name] = limit;
    if (rows.length > limit) truncatedCollections.push(collection.name);
  }

  const data = {
    exportManifest: {
      format: "meetzo-account-export",
      schemaVersion: 2,
      generatedAt: nowIso(),
      collectionCounts: { profile: 1, ...collectionCounts },
      rowLimitPerCollection: DEFAULT_COLLECTION_LIMIT,
      collectionLimits,
      truncatedCollections,
      omittedSecrets: ["password_hash", "access and refresh tokens", "push provider tokens", "legacy chat key backup", "Telegram login and bot session state", "anti-fraud IP hashes, referral risk flags and rejection reasons", "internal safety signal details", "share and invitation token hashes"],
    },
    profile,
    ...collections,
  };

  return new Response(JSON.stringify(data, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="meetzo-data-${uid.slice(0, 8)}.json"`,
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
      ...corsHeaders(origin),
    },
  });
}
