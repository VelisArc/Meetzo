import { Context } from "hono";
import { nowIso } from "../shared/common.js";
import { checkRateLimit, corsHeaders, getDB } from "./env.js";

type ExportContext = Context<{ Variables: { user?: { uid: string; email?: string } } }>;

type Collection = {
  name: string;
  sql: string;
  params: unknown[];
  limit?: number;
  transform?: (rows: Record<string, unknown>[]) => unknown[];
};

const DEFAULT_COLLECTION_LIMIT = 10_000;
const EXPORT_QUERY_BATCH_SIZE = 10;
const EXPORT_PAGE_SIZE = 500;

type ExportFormat = "json" | "csv";

function csvRecord(collection: string, value: unknown): string {
  const quote = (cell: string) => `"${cell.replace(/"/g, '""')}"`;
  return `\r\n${quote(collection)},${quote(JSON.stringify(value ?? null))}`;
}

/**
 * Stream a complete export in bounded database pages. This reads live data,
 * so concurrent edits may change the result while the download is in progress.
 * A query failure errors the stream instead of returning a successful partial file.
 */
function completeExportStream(
  profile: Record<string, unknown> | null,
  collections: Collection[],
  format: ExportFormat,
): ReadableStream<Uint8Array> {
  async function* chunks(): AsyncGenerator<string> {
    const db = getDB();
    const counts: Record<string, number> = { profile: profile ? 1 : 0 };
    yield format === "json"
      ? `{"profile":${JSON.stringify(profile)}`
      : "collection,record" + (profile ? csvRecord("profile", profile) : "");
    for (const collection of collections) {
      let offset = 0;
      let first = true;
      counts[collection.name] = 0;
      if (format === "json") yield `,${JSON.stringify(collection.name)}:[`;
      for (;;) {
        const result = await db.prepare(`${collection.sql}\nLIMIT ? OFFSET ?`)
          .bind(...collection.params, EXPORT_PAGE_SIZE, offset)
          .all<Record<string, unknown>>();
        const rows = result.results || [];
        const values = collection.transform ? collection.transform(rows) : rows;
        for (const value of values) {
          if (format === "json") {
            yield (first ? "" : ",") + JSON.stringify(value);
            first = false;
          } else {
            yield csvRecord(collection.name, value);
          }
        }
        counts[collection.name] += rows.length;
        offset += rows.length;
        if (rows.length < EXPORT_PAGE_SIZE) break;
      }
      if (format === "json") yield "]";
    }
    const manifest = {
      format: "meetzo-account-export",
      schemaVersion: 6,
      generatedAt: nowIso(),
      collectionCounts: counts,
      truncatedCollections: [],
      consistency: "live-paginated",
      omittedSecrets: ["password hashes", "session and push tokens", "legacy chat key backup", "API key hashes and signing secrets", "OAuth tokens", "private safety evidence"],
    };
    yield format === "json"
      ? `,"exportManifest":${JSON.stringify(manifest)}}`
      : csvRecord("exportManifest", manifest);
  }
  const iterator = chunks();
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        // Coalesce small records to avoid a network write for each row.
        let chunk = "";
        while (chunk.length < 32_768) {
          const next = await iterator.next();
          if (next.done) {
            if (chunk) controller.enqueue(encoder.encode(chunk));
            controller.close();
            return;
          }
          chunk += next.value;
        }
        controller.enqueue(encoder.encode(chunk));
      } catch (error) {
        controller.error(error);
      }
    },
    async cancel() {
      await iterator.return(undefined);
    },
  });
}

function sanitizeWebhookSubscriptions(rows: Record<string, unknown>[]): unknown[] {
  return rows.map(({ url, ...subscription }) => {
    let endpointOrigin: string | null = null;
    if (typeof url === "string") {
      try {
        const parsed = new URL(url);
        if (parsed.protocol === "http:" || parsed.protocol === "https:") {
          endpointOrigin = parsed.origin;
        }
      } catch {
        // A malformed legacy endpoint is represented as configured, without
        // copying its raw value into a portable file.
      }
    }
    return { ...subscription, endpointConfigured: typeof url === "string" && url.length > 0, endpointOrigin };
  });
}


function accountExportCollections(uid: string): Collection[] {
  return [
    { name: "matches", sql: "SELECT m.* FROM matches m WHERE m.id IN (SELECT mp.match_id FROM match_participants mp WHERE mp.uid = ?) ORDER BY m.created_at DESC", params: [uid], limit: 2_000 },
    { name: "messages", sql: "SELECT id, match_id, sender_uid, COALESCE(content, encrypted_content, '') AS content, timestamp, read, edited FROM messages WHERE match_id IN (SELECT mp.match_id FROM match_participants mp WHERE mp.uid = ?) AND (deleted_by IS NULL OR NOT EXISTS (SELECT 1 FROM json_each(CASE WHEN json_valid(deleted_by) THEN deleted_by ELSE '[]' END) WHERE value = ?)) ORDER BY timestamp, id", params: [uid, uid], limit: 2_000 },
    { name: "telegramMessages", sql: "SELECT id, match_id, sender_uid, sender_name, recipient_uid, text, has_photo, delivered, created_at FROM telegram_messages WHERE sender_uid = ? OR recipient_uid = ? ORDER BY created_at DESC", params: [uid, uid], limit: 2_000 },
    { name: "likes", sql: "SELECT * FROM likes WHERE from_uid = ? OR to_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "swipes", sql: "SELECT * FROM swipes WHERE swiper_uid = ? OR target_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "savedProfiles", sql: "SELECT target_uid, created_at FROM saved_profiles WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "swipeRewindUsage", sql: "SELECT utc_day, rewinds, updated_at FROM swipe_rewind_usage WHERE uid = ?", params: [uid], limit: 1 },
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
    { name: "accountActivity", sql: "SELECT id,type,timestamp,details,ip_address,user_agent,platform,created_at FROM account_activity WHERE uid=? ORDER BY created_at DESC,id DESC", params: [uid] },
    // Device-local edits and unresolved conflicts belong to the account too.
    // Export only the requesting account's records, including deletion tombstones.
    { name: "offlineEntities", sql: "SELECT id,entity_type,entity_data,version,updated_at,is_deleted,device_id,metadata FROM offline_entities WHERE uid=? ORDER BY id", params: [uid] },
    { name: "offlineConflictProposals", sql: "SELECT device_id,entity_key,server_version,operation,data,updated_at FROM offline_conflict_proposals WHERE uid=? ORDER BY device_id,entity_key", params: [uid] },
    { name: "offlineOperationReceipts", sql: "SELECT device_id,operation_id,entity_key,result_json,created_at FROM offline_operation_receipts WHERE uid=? ORDER BY created_at,device_id,operation_id", params: [uid] },
    { name: "syncOperations", sql: "SELECT id,client_operation_id,entity_type,entity_id,operation,payload,vector_clock,client_id,timestamp FROM sync_operations WHERE owner_uid=? ORDER BY timestamp,id", params: [uid] },
    { name: "syncClientState", sql: "SELECT client_id,last_sync_timestamp,vector_clock FROM sync_client_state WHERE owner_uid=? ORDER BY client_id", params: [uid] },
    { name: "syncEntityVersions", sql: "SELECT entity_type,entity_id,vector_clock FROM sync_entity_versions WHERE owner_uid=? ORDER BY entity_type,entity_id", params: [uid] },
    { name: "memberCoachInsights", sql: "SELECT id,rule_key,insight_type,title,content,strength,is_read,created_at,updated_at FROM member_coach_insights WHERE uid=? ORDER BY updated_at DESC,id DESC", params: [uid] },
    { name: "events", sql: "SELECT name, page, locale, data, created_at FROM events WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "privacyPreferences", sql: "SELECT discoverable, location_visibility, chat_retention_days, updated_at FROM user_privacy_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "datingPauses", sql: "SELECT id, status, reason, note, duration_days, notice_to_matches, matches_notified, starts_at, ends_at, ended_at, ended_by, created_at, updated_at FROM dating_pauses WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "datingPauseNotices", sql: "SELECT pause_id, match_id, recipient_uid, kind, created_at FROM dating_pause_notices WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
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
    { name: "experimentAssignments", sql: "SELECT experiment_id, variant_id, assigned_at FROM experiment_assignments WHERE uid = ? ORDER BY assigned_at DESC", params: [uid] },
    { name: "experimentEvents", sql: "SELECT experiment_id, event_key, variant, created_at FROM experiment_events WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "scheduledMessages", sql: "SELECT id, sender_uid, recipient_uid, match_id, message_id, content, deliver_at, status, created_at, delivered_at FROM scheduled_messages WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid], limit: 2_000 },
    { name: "pushRegistrations", sql: "SELECT id, kind, platform, created_at, last_seen_at FROM push_devices WHERE uid = ? ORDER BY last_seen_at DESC", params: [uid] },
    { name: "knownDevices", sql: "SELECT device_id, platform, first_seen, last_seen FROM profile_devices WHERE uid = ? ORDER BY last_seen DESC", params: [uid] },
    { name: "matchRequestEmailDays", sql: "SELECT utc_day, claimed_at FROM match_request_email_daily WHERE recipient_uid = ? ORDER BY utc_day DESC", params: [uid] },
    // Chat interaction metadata is exported by account ownership. Message
    // bodies remain in `messages`; these collections preserve the actions and
    // preferences around those messages without exposing another member's
    // independent reactions, read state, or edits.
    { name: "messageReactions", sql: "SELECT id, message_id, emoji, created_at FROM message_reactions WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "messageReplies", sql: "SELECT id, message_id, parent_message_id, match_id, created_at FROM message_replies WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "messageEdits", sql: "SELECT id, message_id, previous_content, edited_at, edit_reason FROM message_edits WHERE edited_by_uid = ? ORDER BY edited_at DESC", params: [uid] },
    { name: "messageReadReceipts", sql: "SELECT message_id, read_at FROM message_read_receipts WHERE uid = ? ORDER BY read_at DESC", params: [uid] },
    { name: "messageMentions", sql: "SELECT id, message_id, mentioned_uid, mentioned_by_uid, created_at FROM message_mentions WHERE mentioned_uid = ? OR mentioned_by_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "disappearingMessagePreferences", sql: "SELECT match_id, enabled, duration_seconds, enabled_by_uid, enabled_at, updated_at FROM disappearing_messages_config WHERE match_id IN (SELECT match_id FROM match_participants WHERE uid = ?) ORDER BY updated_at DESC", params: [uid] },
    { name: "chatFolders", sql: "SELECT id, name, color, icon, sort_order, is_system, created_at, updated_at FROM chat_folders WHERE uid = ? ORDER BY sort_order, name", params: [uid] },
    { name: "chatFolderMembers", sql: "SELECT folder_id, match_id, added_at FROM chat_folder_members WHERE folder_id IN (SELECT id FROM chat_folders WHERE uid = ?) ORDER BY added_at DESC", params: [uid] },
    { name: "pinnedMessages", sql: "SELECT id, match_id, message_id, pinned_at, expires_at FROM pinned_messages WHERE pinned_by_uid = ? ORDER BY pinned_at DESC", params: [uid] },
    { name: "chatThemes", sql: "SELECT id, match_id, theme_name, background_type, background_value, bubble_colors_json, font_family, font_size, is_default, created_at, updated_at FROM chat_themes WHERE uid = ? ORDER BY updated_at DESC", params: [uid] },
    { name: "voiceMessageMetadata", sql: "SELECT vm.message_id, vm.duration_seconds, vm.waveform_data_json, vm.transcription, vm.transcription_language, vm.translation_json, vm.transcription_status, vm.processed_at FROM voice_message_metadata vm INNER JOIN messages m ON m.id = vm.message_id WHERE m.match_id IN (SELECT match_id FROM match_participants WHERE uid = ?) ORDER BY vm.processed_at DESC", params: [uid] },
    // `file_url` is intentionally omitted because chat export links may be
    // signed, temporary download credentials.
    { name: "chatExportRequests", sql: "SELECT id, match_id, format, status, expires_at, requested_at, completed_at FROM chat_exports WHERE uid = ? ORDER BY requested_at DESC", params: [uid] },
    { name: "aiProfileAnalyses", sql: "SELECT id, analysis_type, score, insights_json, recommendations_json, model_version, created_at, expires_at FROM ai_profile_analyses WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "aiPhotoAnalyses", sql: "SELECT id, photo_url, photo_index, quality_score, authenticity_score, attractiveness_score, safety_flags_json, detected_objects_json, face_analysis_json, model_version, created_at FROM ai_photo_analyses WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "aiPersonalityAssessment", sql: "SELECT big_five_json, mbti_type, attachment_style, love_language, communication_style, conflict_resolution, values_priorities_json, assessment_version, completed_at, expires_at FROM ai_personality_assessments WHERE uid = ?", params: [uid], limit: 1 },
    { name: "aiCoachingSessions", sql: "SELECT id, session_type, status, context_json, advice_json, user_feedback, started_at, completed_at, model_version FROM ai_coaching_sessions WHERE uid = ? ORDER BY started_at DESC", params: [uid] },
    { name: "aiNotificationPreferences", sql: "SELECT optimal_send_times_json, preferred_channels_json, frequency_preference, quiet_hours_start, quiet_hours_end, timezone, personalized_content, updated_at FROM ai_notification_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "aiConversationStarters", sql: "SELECT id, match_id, starter_text, starter_type, context_json, ai_model, confidence_score, used_at, created_at FROM ai_conversation_starters WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "profilePromptAnswers", sql: "SELECT a.id,a.prompt_id,p.category,p.prompt_text,a.answer_text,a.display_order,a.status,a.created_at,a.updated_at FROM profile_prompt_answers a JOIN profile_prompts p ON p.id=a.prompt_id WHERE a.uid=? ORDER BY a.display_order,a.updated_at DESC", params: [uid] },
    { name: "privateAlbums", sql: "SELECT id,title,description,status,grant_expiry_hours,created_at,updated_at,archived_at FROM photo_albums WHERE uid=? ORDER BY created_at DESC", params: [uid] },
    { name: "privateAlbumItems", sql: "SELECT i.id,i.album_id,i.caption,i.position,i.created_at FROM photo_album_items i JOIN photo_albums a ON a.id=i.album_id WHERE a.uid=? ORDER BY i.album_id,i.position", params: [uid] },
    { name: "privateAlbumGrants", sql: "SELECT id,album_id,grantee_uid,status,requested_by,decided_at,expires_at,view_count,last_viewed_at,created_at,updated_at FROM photo_album_grants WHERE owner_uid=? OR grantee_uid=? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "privateAlbumAccessHistory", sql: "SELECT l.album_id,l.action,l.granted_id,l.created_at FROM photo_album_access_log l JOIN photo_albums a ON a.id=l.album_id WHERE a.uid=? OR l.actor_uid=? ORDER BY l.created_at DESC", params: [uid, uid] },
    { name: "icebreakerUsage", sql: "SELECT u.icebreaker_id,u.match_id,u.got_reply,u.created_at FROM icebreaker_uses u WHERE u.uid=? ORDER BY u.created_at DESC", params: [uid] },
    { name: "icebreakerRatings", sql: "SELECT icebreaker_id,verdict,created_at FROM icebreaker_feedback WHERE uid=? ORDER BY created_at DESC", params: [uid] },
    { name: "spotlightSessions", sql: "SELECT status,duration_min,coins_spent,impressions,taps,started_at,ends_at,ended_at,created_at FROM spotlight_sessions WHERE uid=? ORDER BY created_at DESC", params: [uid] },
    { name: "spotlightDaily", sql: "SELECT utc_day,impressions,taps,sessions,coins_spent,updated_at FROM spotlight_daily WHERE uid=? ORDER BY utc_day DESC", params: [uid] },
    { name: "aiCompatibilityScores", sql: "SELECT CASE WHEN uid_a = ? THEN uid_b ELSE uid_a END AS other_member_uid, overall_score, dimensions_json, personality_match, values_alignment, lifestyle_compatibility, communication_style_match, attraction_indicators, long_term_potential, model_version, computed_at, expires_at FROM ai_compatibility_scores WHERE uid_a = ? OR uid_b = ? ORDER BY computed_at DESC", params: [uid, uid, uid] },
    { name: "aiMatchPredictions", sql: "SELECT CASE WHEN uid_a = ? THEN uid_b ELSE uid_a END AS other_member_uid, match_probability, conversation_quality_score, date_likelihood, long_term_potential, key_factors_json, model_version, computed_at, expires_at FROM ai_match_predictions WHERE uid_a = ? OR uid_b = ? ORDER BY computed_at DESC", params: [uid, uid, uid] },
    { name: "advancedMatchPreferences", sql: "SELECT preferred_big_five_json, preferred_mbti_types_json, preferred_attachment_styles_json, preferred_love_languages_json, required_values_json, preferred_values_json, deal_breaker_values_json, lifestyle_compatibility_weight, preferred_communication_styles_json, conflict_resolution_preference, relationship_goals_json, relationship_timeline, min_question_match_percentage, max_enemy_percentage, require_verified, require_photo_count, min_profile_completeness, response_time_preference, chat_initiation_preference, updated_at FROM advanced_match_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "discoveryFeedPreferences", sql: "SELECT weight_mutual_intent, weight_compatibility, weight_recency, weight_distance, weight_popularity, weight_boost, diversity_enabled, diversity_strength, exploration_rate, age_range_min, age_range_max, distance_max_km, genders_json, show_only_verified, show_only_premium, hide_incomplete_profiles, auto_learn_preferences, learned_preferences_json, updated_at FROM discovery_feed_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "matchAnswers", sql: "SELECT question_id, answer_ids_json, own_importance, acceptable_answers_json, acceptable_importance, explanation, is_public, answered_at, updated_at FROM user_match_answers WHERE uid = ? ORDER BY updated_at DESC", params: [uid] },
    { name: "personalityResults", sql: "SELECT assessment_id, answers_json, raw_scores_json, normalized_scores_json, percentile_scores_json, result_type, result_description, confidence_score, completed_at, expires_at FROM user_personality_results WHERE uid = ? ORDER BY completed_at DESC", params: [uid] },
    { name: "questionMatchScores", sql: "SELECT CASE WHEN uid_a = ? THEN uid_b ELSE uid_a END AS other_member_uid, total_questions_compared, match_percentage, enemy_percentage, dimension_scores_json, top_aligned_questions_json, top_conflicting_questions_json, computed_at, expires_at FROM question_match_scores WHERE uid_a = ? OR uid_b = ? ORDER BY computed_at DESC", params: [uid, uid, uid] },
    { name: "groupMatches", sql: "SELECT id, name, type, initiator_uid, member_uids_json, status, planned_activity, planned_location, planned_at, budget_per_person_cents, group_chat_match_id, created_at, updated_at FROM group_matches WHERE initiator_uid = ? OR EXISTS (SELECT 1 FROM json_each(group_matches.member_uids_json) member WHERE member.value = ?) ORDER BY created_at DESC", params: [uid, uid], limit: 2_000 },
    { name: "communityGroupMemberships", sql: "SELECT group_id, role, status, joined_at, invited_by, notifications_enabled, last_read_at, updated_at FROM community_group_members WHERE uid = ? ORDER BY joined_at DESC", params: [uid], limit: 5_000 },
    { name: "communityGroupInvitations", sql: "SELECT id, group_id, CASE WHEN inviter_uid = ? THEN 'sent' ELSE 'received' END AS direction, inviter_uid, invitee_uid, status, message, created_at, responded_at FROM group_invitations WHERE inviter_uid = ? OR invitee_uid = ? ORDER BY created_at DESC", params: [uid, uid, uid], limit: 5_000 },
    { name: "groupMatchInvitations", sql: "SELECT id, group_match_id, CASE WHEN inviter_uid = ? THEN 'sent' ELSE 'received' END AS direction, inviter_uid, invitee_uid, role, status, message, invited_at, responded_at, expires_at FROM group_match_invitations WHERE inviter_uid = ? OR invitee_uid = ? ORDER BY invited_at DESC", params: [uid, uid, uid] },
    { name: "videoSpeedDatingEventsHosted", sql: "SELECT id, title, description, category, tags_json, status, scheduled_at, registration_opens_at, registration_closes_at, started_at, ended_at, max_participants, round_duration_seconds, break_duration_seconds, is_premium_only, created_at, updated_at FROM video_speed_dating_events WHERE host_uid = ? ORDER BY scheduled_at DESC", params: [uid] },
    { name: "videoSpeedDatingParticipation", sql: "SELECT event_id, status, check_in_at, current_round, matches_made_json, feedback_json, rating, joined_at, updated_at FROM video_speed_dating_participants WHERE uid = ? ORDER BY joined_at DESC", params: [uid] },
    { name: "videoSpeedDatingRounds", sql: "SELECT event_id, round_number, CASE WHEN uid_a = ? THEN uid_b ELSE uid_a END AS other_member_uid, started_at, ended_at, status, CASE WHEN uid_a = ? THEN uid_a_interest ELSE uid_b_interest END AS my_interest, CASE WHEN uid_a = ? THEN uid_a_feedback ELSE uid_b_feedback END AS my_feedback FROM video_speed_dating_rounds WHERE uid_a = ? OR uid_b = ? ORDER BY started_at DESC", params: [uid, uid, uid, uid, uid] },
    { name: "videoProfiles", sql: "SELECT id, video_url, thumbnail_url, duration_seconds, display_order, caption, status, moderation_flags_json, views_count, likes_count, created_at, updated_at, approved_at FROM video_profiles WHERE uid = ? ORDER BY display_order, created_at DESC", params: [uid] },
    { name: "videoProfileLikes", sql: "SELECT video_id, created_at FROM video_profile_likes WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "stories", sql: "SELECT id, media_url, media_type, thumbnail_url, duration_seconds, caption, background_color, text_overlays_json, stickers_json, music_json, location_text, location_lat, location_lon, visibility, custom_viewers_json, status, created_at, expires_at, deleted_at FROM stories WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "storyCloseFriends", sql: "SELECT friend_uid, created_at FROM story_close_friends WHERE owner_uid = ? ORDER BY created_at, friend_uid", params: [uid] },
    { name: "storyViews", sql: "SELECT story_id, viewed_at FROM story_views WHERE viewer_uid = ? ORDER BY viewed_at DESC", params: [uid] },
    { name: "storyReplies", sql: "SELECT id, story_id, message_text, message_type, media_url, match_id, created_at, read_at FROM story_replies WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "storyHighlights", sql: "SELECT id, title, cover_media_url, story_ids_json, display_order, visibility, created_at, updated_at FROM story_highlights WHERE uid = ? ORDER BY display_order", params: [uid] },
    { name: "liveStreamsHosted", sql: "SELECT id, co_host_uids_json, title, description, category, tags_json, status, playback_url, thumbnail_url, scheduled_at, started_at, ended_at, max_viewers, total_unique_viewers, chat_enabled, recording_enabled, recording_url, is_private, invited_uids_json, ticket_price_cents, created_at, updated_at FROM live_streams WHERE host_uid = ? ORDER BY scheduled_at DESC", params: [uid] },
    { name: "liveStreamViews", sql: "SELECT stream_id, joined_at, left_at, is_host, is_moderator FROM live_stream_viewers WHERE viewer_uid = ? ORDER BY joined_at DESC", params: [uid] },
    { name: "liveStreamMessages", sql: "SELECT id, stream_id, message, message_type, metadata_json, is_pinned, is_highlighted, created_at FROM live_stream_chat WHERE sender_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "liveStreamGifts", sql: "SELECT id, stream_id, sender_uid, recipient_uid, gift_id, gift_name, gift_value_coins, message, created_at FROM live_stream_gifts WHERE sender_uid = ? OR recipient_uid = ? ORDER BY created_at DESC", params: [uid, uid] },
    { name: "gamificationActivity", sql: "SELECT action, source_id, occurred_at FROM gamification_activity_events WHERE uid = ? ORDER BY occurred_at DESC", params: [uid] },
    { name: "achievements", sql: "SELECT achievement_id, earned_at, progress_json, notified FROM user_achievements WHERE uid = ? ORDER BY earned_at DESC", params: [uid] },
    { name: "challengeProgress", sql: "SELECT challenge_id, progress, completions, last_completed_at, claimed_rewards_json, started_at, updated_at FROM user_challenge_progress WHERE uid = ? ORDER BY updated_at DESC", params: [uid] },
    { name: "streaksAndExperience", sql: "SELECT login_streak, login_streak_best, last_login_date, swipe_streak, swipe_streak_best, last_swipe_date, chat_streak, chat_streak_best, last_chat_date, match_streak, match_streak_best, last_match_date, event_streak, event_streak_best, last_event_date, total_xp, level, xp_to_next_level, updated_at FROM user_streaks WHERE uid = ?", params: [uid], limit: 1 },
    { name: "badges", sql: "SELECT badge_id, earned_at, earned_reason, is_displayed, display_order, expires_at FROM user_badges WHERE uid = ? ORDER BY earned_at DESC", params: [uid] },
    { name: "wallet", sql: "SELECT coins_balance, gems_balance, total_coins_earned, total_coins_spent, total_gems_purchased, total_gems_spent, last_daily_bonus_at, daily_bonus_streak, updated_at FROM user_wallets WHERE uid = ?", params: [uid], limit: 1 },
    { name: "walletTransactions", sql: "SELECT id, type, currency, amount, balance_after, description, reference_id, reference_type, metadata_json, created_at FROM wallet_transactions WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "shopPurchases", sql: "SELECT id, shop_item_id, quantity, currency, amount_paid, status, expires_at, activated_at, created_at FROM user_purchases WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "leaderboardHistory", sql: "SELECT leaderboard_id, rank, score, previous_rank, score_breakdown_json, computed_at FROM leaderboard_entries WHERE uid = ? ORDER BY computed_at DESC", params: [uid] },
    { name: "claimedRewards", sql: "SELECT reward_id, claimed_at, cost_paid_json FROM user_claimed_rewards WHERE uid = ? ORDER BY claimed_at DESC", params: [uid] },
    { name: "seasonProgress", sql: "SELECT season_id, tier, xp, has_premium_pass, claimed_tiers_json, weekly_challenges_completed, updated_at FROM user_season_progress WHERE uid = ? ORDER BY updated_at DESC", params: [uid] },
    { name: "virtualGiftInventory", sql: "SELECT gift_id, quantity, updated_at FROM user_virtual_gift_inventory WHERE uid = ? ORDER BY gift_id", params: [uid] },
    // Safety exports contain only records owned by this member. Verification
    // tokens, raw biometric analysis, moderator notes, and temporary media
    // links are excluded while outcomes and user-entered safety data remain.
    { name: "videoVerificationHistory", sql: "SELECT id, status, verification_type, scheduled_at, started_at, completed_at, result, rejection_reason, expires_at, created_at, updated_at FROM video_verifications WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "emergencyContacts", sql: "SELECT id, name, phone, email, relationship, priority, can_receive_location, can_receive_sos_alerts, is_verified, verified_at, created_at, updated_at FROM emergency_contacts WHERE uid = ? ORDER BY priority, created_at", params: [uid] },
    { name: "sosAlerts", sql: "SELECT id, trigger_type, latitude, longitude, accuracy_meters, location_address, status, alert_level, message, responders_notified_json, emergency_services_contacted, emergency_services_reference, resolved_at, resolved_by, resolution_notes, created_at, updated_at FROM sos_alerts WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "dateLocationShares", sql: "SELECT id, date_safety_plan_id, match_id, share_type, trusted_contact_ids_json, share_start_at, share_end_at, actual_end_at, status, location_updates_json, check_in_schedule_json, missed_checkins, auto_sos_on_missed_checkins, created_at, updated_at FROM date_location_shares WHERE uid = ? ORDER BY share_start_at DESC", params: [uid] },
    { name: "dateCheckins", sql: "SELECT id, date_safety_plan_id, scheduled_at, checkin_type, status, responded_at, location_lat, location_lon, location_accuracy, response_method, battery_level, network_type, notes, created_at FROM date_checkins WHERE uid = ? ORDER BY scheduled_at DESC", params: [uid] },
    { name: "backgroundCheckHistory", sql: "SELECT check_type, status, result, cost_cents, requested_at, completed_at, expires_at, created_at FROM background_checks WHERE uid = ? ORDER BY requested_at DESC", params: [uid] },
    { name: "safetyResourceInteractions", sql: "SELECT resource_id, interaction_type, time_spent_seconds, completed_at FROM user_safety_interactions WHERE uid = ? ORDER BY completed_at DESC", params: [uid] },
    { name: "safetyScore", sql: "SELECT overall_score, verification_score, behavior_score, engagement_score, community_score, safety_training_completed, last_incident_at, incident_count, positive_feedback_count, updated_at FROM user_safety_scores WHERE uid = ?", params: [uid], limit: 1 },
    { name: "consentHistory", sql: "SELECT id, consent_type, status, version, granted_at, denied_at, withdrawn_at, expires_at, ip_address, user_agent, jurisdiction, metadata_json, created_at, updated_at FROM consent_records WHERE uid = ? ORDER BY updated_at DESC", params: [uid] },
    // Data Governance ledger: every consent transition, the denormalized
    // current preferences, the member's own DSAR requests (without admin notes
    // or verification tokens), and their export-job history.
    { name: "consentLedger", sql: "SELECT id, consent_type, previous_status, new_status, version, change_reason, created_at FROM consent_history WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "retentionEvents", sql: "SELECT id, event_name, occurred_at, created_at FROM retention_trigger_events WHERE uid = ? ORDER BY occurred_at DESC", params: [uid] },
    { name: "retentionJurisdictions", sql: "SELECT id, code, effective_at, expires_at, revoked_at, created_at FROM retention_jurisdictions WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "consentPreferences", sql: "SELECT data_processing, marketing_emails, push_notifications, location_tracking, analytics, ai_profiling, chat_recording, video_call_recording, photo_analysis, third_party_sharing, research_participation, matchmaking, safety_features, emergency_contacts, version, updated_at, jurisdiction FROM consent_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "dsarRequests", sql: "SELECT id, request_type, status, priority, jurisdiction, requested_scope_json, response_format, sla_deadline, completed_at, rejection_reason, created_at, updated_at FROM dsar_requests WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "dsarCommunications", sql: "SELECT c.id, c.dsar_id, c.direction, c.channel, c.subject, c.body, c.created_at FROM dsar_communications c INNER JOIN dsar_requests d ON d.id = c.dsar_id WHERE d.uid = ? ORDER BY c.created_at ASC", params: [uid], limit: 2_000 },
    { name: "dataExportJobs", sql: "SELECT id, request_type, dsar_id, scope_json, format, status, file_size_bytes, created_at, completed_at FROM data_export_jobs WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "accessibilityPreferences", sql: "SELECT high_contrast_mode, high_contrast_theme, color_blind_mode, font_scale, font_family, reduced_motion, reduced_transparency, focus_indicator_style, cursor_size, screen_reader_optimized, screen_reader_verbosity, announce_notifications, announce_live_regions, mono_audio, caption_enabled, caption_language, caption_size, caption_style, audio_description_enabled, voice_control_enabled, voice_control_language, switch_control_enabled, touch_accommodations_json, keyboard_navigation_only, sticky_keys, slow_keys, simplified_ui, reduced_content_density, reading_mode, text_to_speech_enabled, text_to_speech_voice, text_to_speech_rate, text_to_speech_pitch, distraction_free_mode, auto_play_media, sign_language_enabled, preferred_sign_language, sign_language_avatar_style, custom_css, preset_profile, updated_at FROM user_accessibility_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "contentAccessibilityMetadata", sql: "SELECT content_id, content_type, alt_text, ai_generated_alt_text, alt_text_language, alt_text_confidence, transcript, transcript_language, transcript_confidence, captions_url, captions_language, audio_description_url, audio_description_language, sign_language_video_url, sign_language_type, wcag_level, accessibility_score, issues_json, reviewed_at, status, created_at, updated_at FROM content_accessibility_metadata WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "inclusiveLanguageFeedback", sql: "SELECT id, content_type, content_id, flagged_text, rule_id, suggested_replacement, user_action, created_at FROM user_inclusive_language_feedback WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "connectedIntegrations", sql: "SELECT id, provider, provider_user_id, token_expires_at, scopes_json, sync_enabled, sync_frequency, last_sync_at, last_sync_status, is_active, data_json, created_at, updated_at FROM third_party_integrations WHERE uid = ? ORDER BY provider, created_at DESC", params: [uid] },
    { name: "developerApiKeys", sql: "SELECT id, name, key_prefix, scopes_json, rate_limit_per_minute, rate_limit_per_day, is_active, last_used_at, expires_at, created_at, updated_at FROM api_keys WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "webhookSubscriptions", sql: "SELECT id, url, events_json, is_active, retry_policy_json, failure_count, last_failure_at, last_success_at, created_at, updated_at FROM webhook_subscriptions WHERE uid = ? ORDER BY created_at DESC", params: [uid], transform: sanitizeWebhookSubscriptions },
    { name: "webhookDeliveries", sql: "SELECT id, subscription_id, event_type, payload_json, response_status, response_body, attempt, status, next_retry_at, delivered_at, created_at, last_error FROM webhook_deliveries WHERE subscription_id IN (SELECT id FROM webhook_subscriptions WHERE uid = ?) ORDER BY created_at DESC", params: [uid] },
    { name: "oauthAuthorizations", sql: "SELECT id, client_id, scopes_json, expires_at, refresh_expires_at, last_used_at, revoked_at, created_at FROM oauth_access_tokens WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "lifecycleHistory", sql: "SELECT id, event_type, previous_state, new_state, metadata_json, occurred_at FROM user_lifecycle_events WHERE uid = ? ORDER BY occurred_at DESC", params: [uid] },
    { name: "analyticsEvents", sql: "SELECT event_name, category, session_id, properties_json, user_properties_json, platform, app_version, os_version, device_type, country, city, referrer, utm_source, utm_medium, utm_campaign, utm_content, utm_term, timestamp, received_at FROM analytics_events WHERE uid = ? ORDER BY timestamp DESC", params: [uid] },
    { name: "adminDashboardLayout", sql: "SELECT layout_json, updated_at FROM admin_dashboard_layouts WHERE uid = ?", params: [uid], limit: 1 },
    { name: "notificationInbox", sql: "SELECT id, category, kind, title, body, url, image_url, actor_uid, entity_type, entity_id, priority, metadata_json, read_at, seen_at, archived_at, expires_at, created_at FROM notifications WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "notificationPreferences", sql: "SELECT in_app_json, push_json, email_json, digest_frequency, digest_hour, last_digest_at, created_at, updated_at FROM notification_preferences WHERE uid = ?", params: [uid], limit: 1 },
    { name: "meetupPlans", sql: "SELECT id, match_id, proposer_uid, recipient_uid, venue_label, venue_address, venue_url, scheduled_at, duration_minutes, activity, note, status, decline_reason, safety_plan_id, version, responded_at, completed_at, cancelled_by, created_at, updated_at FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ? ORDER BY scheduled_at DESC", params: [uid, uid] },
    { name: "meetupPlanHistory", sql: "SELECT id, proposal_id, actor_uid, action, from_status, to_status, scheduled_at, venue_id, venue_label, note, created_at FROM meetup_proposal_revisions WHERE actor_uid = ? OR proposal_id IN (SELECT id FROM meetup_proposals WHERE proposer_uid = ? OR recipient_uid = ?) ORDER BY created_at DESC", params: [uid, uid, uid] },
    { name: "meetupFeedback", sql: "SELECT id, proposal_id, rating, vibe_rating, safety_rating, would_meet_again, note, created_at FROM meetup_feedback WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "meetupAvailability", sql: "SELECT weekday, start_minute, end_minute, timezone, created_at, updated_at FROM meetup_availability WHERE uid = ? ORDER BY weekday, start_minute", params: [uid] },
    { name: "meetupVenueFavorites", sql: "SELECT venue_id, created_at FROM meetup_venue_favorites WHERE uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "meetupVenueSuggestions", sql: "SELECT id, name, description, category, address, city, country, latitude, longitude, price_level, photo_url, website, tags_json, status, created_at, updated_at FROM meetup_venues WHERE created_by_uid = ? ORDER BY created_at DESC", params: [uid] },
    { name: "meetupCalendarFeedSettings", sql: "SELECT created_at, last_used_at, revoked_at FROM meetup_calendar_tokens WHERE uid = ?", params: [uid], limit: 1 },
    { name: "coupleSpaces", sql: "SELECT s.id, s.match_id, s.status, s.title, s.theme, s.timezone, s.anniversary_on, s.requested_by, s.activated_at, s.ended_at, s.ended_by, s.created_at, s.updated_at FROM couple_spaces s JOIN couple_members m ON m.space_id = s.id WHERE m.uid = ? ORDER BY s.created_at DESC", params: [uid] },
    { name: "coupleSpaceMembers", sql: "SELECT m.space_id, m.uid, m.consent, m.consented_at, m.created_at, m.updated_at FROM couple_members m WHERE m.space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) ORDER BY m.created_at", params: [uid] },
    { name: "coupleMilestones", sql: "SELECT id, space_id, title, description, category, happened_on, is_anniversary, recurrence, created_by_uid, created_at, updated_at FROM couple_milestones WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) ORDER BY happened_on DESC", params: [uid] },
    { name: "coupleMemories", sql: "SELECT id, space_id, title, body, memory_on, mood, place, photo_url, tags_json, created_by_uid, created_at, updated_at FROM couple_memories WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) ORDER BY memory_on DESC", params: [uid] },
    { name: "coupleGoals", sql: "SELECT id, space_id, title, description, category, status, target_on, completed_at, created_by_uid, created_at, updated_at FROM couple_goals WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) ORDER BY created_at DESC", params: [uid] },
    { name: "coupleCheckins", sql: "SELECT id, space_id, uid, week_key, mood, connection_score, note, created_at, updated_at FROM couple_checkins WHERE uid = ? ORDER BY week_key DESC", params: [uid] },
    // Pulse check-ins are member-owned. Export the requester's own rows,
    // including the private note they entered for themselves. A partner's
    // check-in is intentionally not exported through this collection.
    { name: "couplePulseCheckins", sql: "SELECT id, space_id, uid, period_key, connection, communication, trust, support, fun, growth, gratitude, concern, private_note, share_with_partner, created_at, updated_at FROM couple_pulse_checkins WHERE uid = ? ORDER BY period_key DESC, updated_at DESC", params: [uid] },
    // Shared Pulse actions are exportable only while the same two accepted
    // members still explicitly share that period. This mirrors the live API
    // privacy rule and prevents an export from resurrecting joint intelligence
    // after either member has withdrawn sharing.
    { name: "couplePulseActions", sql: "SELECT a.id, a.space_id, a.period_key, a.category, a.title, a.description, a.assigned_to, a.status, a.completed_by, a.completed_at, a.created_at, a.updated_at FROM couple_pulse_actions a WHERE a.space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) AND (SELECT COUNT(*) FROM couple_members m WHERE m.space_id = a.space_id AND m.consent = 'accepted') = 2 AND (SELECT COUNT(*) FROM couple_members m JOIN couple_pulse_checkins c ON c.space_id = m.space_id AND c.uid = m.uid AND c.period_key = a.period_key AND c.share_with_partner = 1 WHERE m.space_id = a.space_id AND m.consent = 'accepted') = 2 ORDER BY a.period_key DESC, a.created_at DESC", params: [uid] },
    { name: "couplePromptAnswers", sql: "SELECT a.id, a.space_id, a.prompt_id, a.uid, a.answer, a.answer_date, a.created_at, a.updated_at FROM couple_prompt_answers a WHERE a.uid = ? ORDER BY a.answer_date DESC", params: [uid] },
    { name: "coupleTimeline", sql: "SELECT id, space_id, actor_uid, action, entity_type, entity_id, summary, created_at FROM couple_activity WHERE space_id IN (SELECT space_id FROM couple_members WHERE uid = ?) ORDER BY created_at DESC", params: [uid] },
    { name: "coupleReminders", sql: "SELECT id, space_id, kind, entity_type, entity_id, due_at, sent_at, created_at FROM couple_reminders WHERE uid = ? ORDER BY due_at DESC", params: [uid] },
    { name: "coupleCalendarFeedSettings", sql: "SELECT created_at, last_used_at, revoked_at FROM couple_calendar_tokens WHERE uid = ?", params: [uid], limit: 1 },
  ];

}

export function accountExportNames(): string[] {
  return ["profile", ...accountExportCollections("").map((collection) => collection.name)];
}

/** Account data export used by the web and native privacy control centers. */
export async function handleAccountExport(
  c: ExportContext,
  options?: { complete?: boolean; format?: ExportFormat; names?: string[] },
): Promise<Response> {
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
  const collectionsToRead = accountExportCollections(uid).filter((collection) =>
    !options?.names || options.names.includes(collection.name));
  if (options?.complete) {
    const format = options.format || "json";
    return new Response(completeExportStream(!options.names || options.names.includes("profile") ? profile : null, collectionsToRead, format), {
      headers: {
        "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="meetzo-data-${uid.slice(0, 8)}.${format}"`,
        "Cache-Control": "no-store, private",
        "X-Content-Type-Options": "nosniff",
        ...corsHeaders(origin),
      },
    });
  }

  const collectionCounts: Record<string, number> = {};
  const collectionLimits: Record<string, number> = {};
  const truncatedCollections: string[] = [];
  const collections: Record<string, unknown[]> = {};
  for (let offset = 0; offset < collectionsToRead.length; offset += EXPORT_QUERY_BATCH_SIZE) {
    const batch = collectionsToRead.slice(offset, offset + EXPORT_QUERY_BATCH_SIZE);
    const statements = batch.map((collection) => {
      const limit = collection.limit ?? DEFAULT_COLLECTION_LIMIT;
      collectionLimits[collection.name] = limit;
      return db.prepare(`${collection.sql}\nLIMIT ?`)
        .bind(...collection.params, limit + 1);
    });
    const results = await db.batch<Record<string, unknown>>(statements);
    batch.forEach((collection, index) => {
      const limit = collectionLimits[collection.name];
      const rows = results[index]?.results || [];
      const selectedRows = rows.slice(0, limit);
      collections[collection.name] = collection.transform
        ? collection.transform(selectedRows)
        : selectedRows;
      collectionCounts[collection.name] = selectedRows.length;
      if (rows.length > limit) truncatedCollections.push(collection.name);
    });
  }

  const data = {
    exportManifest: {
      format: "meetzo-account-export",
      schemaVersion: 5,
      generatedAt: nowIso(),
      collectionCounts: { profile: 1, ...collectionCounts },
      rowLimitPerCollection: DEFAULT_COLLECTION_LIMIT,
      collectionLimits,
      truncatedCollections,
      includedDataCategories: ["profile and preferences", "discovery and compatibility", "matches and chat activity", "relationship prompts, Couple Pulse check-ins, shared actions and private albums", "spotlight sessions and conversation-starter activity", "events and communities", "video, stories and live activity", "gamification, purchases and rewards", "safety, consent and data governance", "accessibility", "connected integrations", "support and account history"],
      omittedSecrets: ["password hashes", "Meetzo access and refresh tokens", "push provider tokens", "legacy chat key backup", "Telegram login and bot session state", "API key hashes and webhook signing secrets", "webhook endpoint paths, query strings, and embedded credentials", "OAuth access and refresh token hashes", "third-party integration access and refresh tokens", "temporary signed chat export URLs", "private safety recording URLs", "one-time and contact verification hashes", "anti-fraud IP hashes and referral risk evidence", "raw safety investigations, biometric analysis, and moderator notes"],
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
